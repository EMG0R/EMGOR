"""Adaptive de-jitter for the CLOCK path of the netbridge (EMGOR 2026-12-07).

Notes/CCs are NOT touched (they pass on arrival, zero added latency). Only F8/FA/FC are re-timed.

neuralgrid stamps every RTP-MIDI packet with the SCHEDULED time of its tick (sender monotonic clock, AppleMIDI 10 kHz units, 32 bit).
  offset   = min(arrival_local_monotonic - ts_sender) over a sliding window (the lowest-delay packets show the true clock offset + minimum path delay),
             slew-limited so a step of the window minimum never becomes a step in the output tick spacing; a big jump snaps (baseline shift / session restart).
  lateness = (arrival - ts) - offset >= 0 : how much later than the best packets this one came (WiFi queueing, retries).
  playout  = a high percentile of lateness over a longer window + headroom, floor, cap. Fast to grow (instantly), slow to shrink, with a hysteresis band.
  release  = ts + offset + playout  (monotonic seconds, never earlier than the previous release: order is kept)
A packet whose release is already past is delivered at once and counted (`late`; `capped` when it also exceeds the playout cap).
Fallback: timestamps that are not monotonic, do not advance at the local clock's rate (ratio outside 1 +- 2 %) or are constant => `usable = False`, release = arrival
(deliver-on-arrival, exactly the pre-jitter behaviour) until two clean checks in a row bring it back. Reset on session restart or a timestamp discontinuity.
Pure (time is passed in), no sockets, no ALSA.
"""
from __future__ import annotations
from collections import deque
from typing import Deque, List, Optional, Tuple

TS_HZ = 10000.0                      # AppleMIDI RTP timestamp units per second
WRAP = 1 << 32


def pct(sorted_vals: List[float], p: float) -> float:
    if not sorted_vals: return 0.0
    i = min(len(sorted_vals) - 1, max(0, int(round(p * (len(sorted_vals) - 1)))))
    return sorted_vals[i]


class ClockJitter:
    def __init__(self, playout_ms: Optional[float] = None, max_ms: float = 60.0, floor_ms: float = 1.0, offset_window_s: float = 2.0,
                 lateness_window_s: float = 10.0, percentile: float = 0.99, headroom_ms: float = 1.0, shrink_ms_per_s: float = 1.5,
                 slew_us: float = 100.0, start_ms: float = 8.0, check_s: float = 4.0):
        self.fixed = playout_ms                       # None = auto
        self.max_s, self.floor_s = max_ms / 1e3, floor_ms / 1e3
        self.offset_win, self.late_win, self.p, self.headroom = offset_window_s, lateness_window_s, percentile, headroom_ms / 1e3
        self.shrink_rate, self.slew, self.start_s, self.check_s = shrink_ms_per_s / 1e3, slew_us / 1e6, start_ms / 1e3, check_s
        self.resets = 0; self.usable = True; self.fallbacks = 0
        self.reset("init", log=False)
        self.reset_count_log: List[str] = []
        self.late = self.capped = self.n = 0            # cumulative
        self._ilate = self._icapped = self._in = 0      # interval (since last report)
        self._ilat: List[float] = []

    # -- state --------------------------------------------------------------------------------
    def reset(self, why: str, log: bool = True) -> None:
        self.last_ts: Optional[int] = None; self.ext = 0                       # extended (unwrapped) ts in units
        self.minq: Deque[Tuple[float, float]] = deque()                        # monotonic-min deque of (arrival, d)
        self.applied: Optional[float] = None                                   # applied offset (s)
        self.lat: Deque[Tuple[float, float]] = deque()                         # (arrival, lateness) over late_win
        self.lat_sorted: List[float] = []; self._lat_dirty = 0
        self.playout = self.fixed / 1e3 if self.fixed is not None else self.start_s
        self.last_release = 0.0; self.last_arrival: Optional[float] = None; self.last_ts_s = 0.0; self.last_nominal = 0.0
        self._bad_run = 0; self._nonmono = 0; self._cnt = 0
        self._chk_t: Optional[float] = None; self._chk_ext = 0; self._good_checks = 0
        if log: self.resets += 1; self.reset_count_log.append(why)

    # -- per packet -----------------------------------------------------------------------------
    def feed(self, ts32: int, arrival: float) -> Tuple[float, str]:
        """-> (release time in the same clock as `arrival`, state) with state in ok | late | capped | raw (fallback / warm-up: release == arrival)."""
        ts32 &= 0xFFFFFFFF
        if self.last_ts is None:
            self.ext = ts32
        else:
            delta = (ts32 - self.last_ts) & 0xFFFFFFFF
            if delta >= WRAP // 2: delta -= WRAP                                # signed, handles the 32-bit wrap
            if delta < -0.5 * TS_HZ: self._disc("ts jumped back %.2f s (sender restarted)" % (-delta / TS_HZ), arrival, True); self.ext = ts32
            else:
                if delta < 0: self._nonmono += 1
                self.ext += delta
        self.last_ts = ts32; self._cnt += 1
        ts_s = self.ext / TS_HZ; self.last_ts_s = ts_s
        d = arrival - ts_s
        # window minimum. Time stands still while the link is dead: a gap > 0.5 s shifts the stored arrivals forward, so the pre-gap minimum survives it (otherwise the window empties
        # and the backlog that follows -- late by the gap length -- becomes the "true" offset)
        if self.last_arrival is not None and arrival - self.last_arrival > 0.5:
            g = arrival - self.last_arrival
            self.minq = deque((a_ + g, d_) for a_, d_ in self.minq); self._gap_until = arrival + 0.5
        while self.minq and self.minq[-1][1] >= d: self.minq.pop()
        self.minq.append((arrival, d))
        while self.minq[0][0] < arrival - self.offset_win: self.minq.popleft()
        raw = self.minq[0][1]
        if self.applied is None: self.applied = raw
        else:
            diff = raw - self.applied
            if abs(diff) > 0.05: self.applied = raw; self.reset_soft(); self._disc("offset jumped %.0f ms" % (diff * 1e3), arrival, False)          # baseline shift / big jump: snap
            else: self.applied += max(-self.slew, min(self.slew, diff))
        late = max(0.0, d - self.applied)
        # discontinuity: far later than the offset for many packets in a row = new sender epoch (arrival is moving, ts is not)
        self._bad_run = self._bad_run + 1 if late > 10.0 else 0              # (a WiFi gap's backlog is late by the gap length, 1-5 s: not a discontinuity)
        if self._bad_run >= 8: self._disc("lateness > 10 s for 8 packets", arrival, True); self.last_release = max(self.last_release, arrival); return arrival, "raw"
        self.last_arrival = arrival
        if late > self.max_s or arrival < self._gap_until: self._chk_t = None      # backlog after a gap: the stamps are old by design, not a rate error; the rate check restarts on the first on-time packet
        else: self._check(arrival)
        # lateness window
        if self._gap_until and arrival < self._gap_until: pass                           # the backlog burst right after a gap is not path jitter
        elif late <= self.max_s: self.lat.append((arrival, late)); self._lat_dirty += 1    # beyond the cap = gap backlog / hopeless: counted late+capped, kept out of the p99 (it would pin the playout at the cap)
        while self.lat and self.lat[0][0] < arrival - self.late_win: self.lat.popleft(); self._lat_dirty += 1
        self._ilat.append(late)
        self._adapt()
        self.n += 1; self._in += 1
        if not self.usable: self.last_release = max(self.last_release, arrival); return arrival, "raw"
        self.last_nominal = ts_s + self.applied + self.playout                  # this tick's slot on the release timeline (before the late clamp)
        rel = max(self.last_nominal, self.last_release)
        state = "ok"
        if rel < arrival:
            self.late += 1; self._ilate += 1; state = "late"
            if arrival - (ts_s + self.applied) > self.max_s: self.capped += 1; self._icapped += 1; state = "capped"
            rel = max(arrival, self.last_release)
        self.last_release = rel
        return rel, state

    def _disc(self, why: str, arrival: float, hard: bool) -> None:
        """A timestamp discontinuity. One is a sender restart / path change and is absorbed (hard = full reset, soft = the offset already snapped). Three inside 10 s means the
        stamps are not a usable clock (constant, wrong rate, garbage): fall back to deliver-on-arrival until two clean checks."""
        if hard: self.reset(why)
        else: self.resets += 1; self.reset_count_log.append(why); self._chk_t = None; self._good_checks = 0
        self.marks = [t for t in getattr(self, "marks", []) if arrival - t < 10.0] + [arrival]
        if len(self.marks) >= 3 and self.usable: self.usable = False; self.fallbacks += 1; self.fb_reason = f"{len(self.marks)} discontinuities in 10 s ({why})"

    def reset_soft(self) -> None:                                              # keep the playout, drop the lateness history (it was measured against the old offset)
        self.lat.clear(); self.lat_sorted = []; self._lat_dirty = 0

    def _adapt(self) -> None:
        if self.fixed is not None: return
        if self._lat_dirty >= 16 or not self.lat_sorted:
            self.lat_sorted = sorted(v for _, v in self.lat); self._lat_dirty = 0
        if len(self.lat_sorted) < 24: return                                   # too few samples to trust a p99: keep the start value
        p = pct(self.lat_sorted, self.p)
        target = min(self.max_s, max(self.floor_s, p + max(self.headroom, 0.25 * p)))
        t_now = self.last_arrival or 0.0
        if target > self.playout * 1.05 + 0.0003: self.playout = target; self._below_since = None   # fast: at once (small deadband, no creep)
        elif target < self.playout - max(0.001, 0.15 * self.playout):           # hysteresis band: must stay below it for shrink_hold_s, then slow slew by elapsed time
            if self._below_since is None: self._below_since = t_now
            if t_now - self._below_since >= self.hold_s:
                dt = 0.0 if self._prev_adapt is None else max(0.0, t_now - self._prev_adapt)
                self.playout = max(target, self.playout - self.shrink_rate * min(dt, 0.5))
        else: self._below_since = None
        self._prev_adapt = self.last_arrival

    _prev_adapt: Optional[float] = None
    _below_since: Optional[float] = None
    hold_s = 6.0

    def _check(self, arrival: float) -> None:
        """Every check_s: do the stamps advance at the local rate and in order? Two clean checks to come back, one bad one to give up."""
        if self._chk_t is None: self._chk_t, self._chk_ext, self._nonmono, self._cnt = arrival, self.ext, 0, 0; return
        span = arrival - self._chk_t
        if span < self.check_s: return
        ratio = ((self.ext - self._chk_ext) / TS_HZ) / span
        bad = abs(ratio - 1.0) > 0.02 or self._nonmono > 0.05 * max(1, self._cnt)
        if bad:
            self._good_checks = 0
            if self.usable:
                self.usable = False; self.fallbacks += 1; self.fb_reason = f"ts rate x{ratio:.3f} nonmono {self._nonmono}/{self._cnt}"
        else:
            self._good_checks += 1
            if not self.usable and self._good_checks >= 2: self.usable = True; self.fb_reason = ""
        self._chk_t, self._chk_ext, self._nonmono, self._cnt = arrival, self.ext, 0, 0

    fb_reason = ""
    _gap_until = 0.0

    # -- reporting -------------------------------------------------------------------------------
    def report(self, now: float) -> str:
        v = sorted(self._ilat); self._ilat = []
        s = (f"jitter: n={self._in} offset={(self.applied or 0.0):.4f}s playout={self.playout*1e3:.1f}ms late={self._ilate} capped={self._icapped} "
             f"lateness p50={pct(v, .5)*1e3:.1f}ms p99={pct(v, .99)*1e3:.1f}ms max={(v[-1] if v else 0.0)*1e3:.1f}ms resets={self.resets} "
             f"mode={'on' if self.usable else 'FALLBACK(' + self.fb_reason + ')'}")
        self._ilate = self._icapped = self._in = 0
        return s


class TempoFit:
    """Period of the grid's F8 stream on the SENDER's timeline (stamps), median of the last `n` consecutive differences: robust to a lost packet (a 2x gap) and to
    jitter (stamps are scheduled times). Used to free-run the clock through a short WiFi gap. Valid range 20-300 BPM."""
    def __init__(self, n: int = 48):
        self.n = n; self.d: Deque[float] = deque(maxlen=n); self.last: Optional[float] = None
    def add(self, ts_s: float) -> None:
        if self.last is not None:
            dt = ts_s - self.last
            if 0.5 * 60.0 / 300 / 24 <= dt <= 2.5 * 60.0 / 20 / 24: self.d.append(dt)
            else: self.d.clear()                                  # discontinuity: forget
        self.last = ts_s
    def period(self) -> Optional[float]:
        if len(self.d) < 12: return None
        v = sorted(self.d); m = v[len(v) // 2]
        return m if 60.0 / 300 / 24 <= m <= 60.0 / 20 / 24 else None
    def bpm(self) -> Optional[float]:
        p = self.period(); return None if p is None else 60.0 / 24 / p
