"""neptr-netbridge: PRIME <-> neuralgrid MIDI over AppleMIDI, wired into the Demiurge ALSA-seq graph.

  inbound  (neuralgrid -> pool): ch9/ch11/ch15 channel messages only (+CC123 on them) -> seq client `neuralgrid-in` port 0 -> Midi Through 14:0.
  inbound clock (EMGOR 2026-12-07, grid PMOR mode = clock MASTER): F8/FA/FC (nothing else) from the session never enter the pool. ClockGate elects the session as master and
    emits them, plus ch16 CC116 role flips (1 = demiurge_clock follows, 2 = master again), on port 2 `clock` of `neuralgrid-in`, subscribed DIRECTLY to demiurge_clock's `in`
    port and (by the clock relay) to the loopback tempo meter. The pool strips the sender, so a pool F8 could not be told from hardware PMOR / our own echo and would reach
    pmor-clock-relay's hardware forward (double clock). While the grid is master PRIME's own clock is not sent to it (loop guard).
  grid tempo (EMGOR 2026-12-07, NEPTR = tempo authority): inbound ch16 CC118/119 (BPM x10, exact) is decoded here and, while the grid is master, sent to demiurge_clock as ch16 CC120/121
    on the `clock` port (never the pool), refreshed every 1 s; also the free-run tempo. Outbound: NEPTR's BPM menu (pool CC104) and the looper steer (pool CC118, 7 bit) -> grid CC118/119.
  link port: port `neuralgrid-link` exists on the client only while the AppleMIDI session is UP (the client itself stays in the graph while the peer is gone);
    pmor-engine treats that port as "neuralgrid present" and is OFF without it.
  outbound (PRIME -> neuralgrid): ONLY demiurge_clock's realtime (F8 FA FB FC F2), subscribed straight from the demiurge_clock client (not via the pool).
  share_pool (default off): PRIME's local pool sources' channel messages -> peer. See POOL_SHARING.md.
Everything else is dropped. Pure helpers (inbound_ok, ev_to_bytes, bytes_to_ev) are unit-tested without sockets.
"""
from __future__ import annotations
import configparser, os, queue, select, signal, sys, threading, time
from typing import Callable, Dict, List, Optional, Set, Tuple
import alsa_midi as am
from alsa_midi import PortCaps, PortType, Address
from initiator import Initiator
from jitter import ClockJitter, TempoFit

ALLOWED_CH = (8, 10, 14)                       # ch9, ch11, ch15 (0-based)
RT_OUT = (0xF8, 0xFA, 0xFB, 0xFC, 0xF2)

DEFAULTS = {
    "peers": "192.168.8.190:5004, 100.85.249.105:5004",
    "local_port": "5004", "bind": "0.0.0.0", "session_name": "PRIME-neptr",
    "client_name": "neuralgrid-in", "pool_client": "Midi Through", "clock_client": "demiurge_clock",
    "share_pool": "off", "share_exclude": "demiurge_clock, neuralgrid-in, Midi Through, System",
    "backoff_min": "2", "backoff_max": "10", "ck_interval": "2", "ck_misses": "3", "refresh_s": "10",
    "rescan_s": "2",
    "clock_master": "on",                        # off = F8/FA/FC from the session are dropped as before
    "clock_claim_ticks": "12", "clock_silence_s": "1.0", "clock_lockout_s": "10",
    "link_port": "neuralgrid-link",
    "jitter_buffer": "on",                       # de-jitter the CLOCK only (F8/FA/FC re-timed from the sender's RTP stamps); notes/CCs always pass on arrival
    "playout_ms": "auto",                        # auto = adaptive (p99 of lateness + headroom) or a fixed number of ms
    "playout_max_ms": "60",                      # cap: a clock packet later than ts+offset+cap is delivered at once and counted `capped`
    "jitter_log_s": "10",
    "peer_probe": "on",                          # several peers = priority list: a higher one is used only while it answers a ping; exactly one session at a time
    "peer_probe_s": "5",
    "jitter_drums": "on",                        # ch9 (drums) rides the same stamped timeline as the clock; ch11/ch15 stay on arrival
    "clock_ride": "on",                          # hold the clock master through a short gap: free-run the last fitted tempo, no release/FC/FA; session loss alone does not release
    "exact_hold_s": "60",                        # the grid's exact BPM (CC118/119) is trusted this long: free-run tempo, and refreshed to demiurge_clock as CC120/121 while the grid is master
    "wire_refresh_s": "1.0",                     # demiurge_clock treats CC120/121 as the tempo for 3 s only (then its PLL estimate takes over): refresh well inside that
    "steer_guard_bpm": "1.5",                    # a looper steer within this of the grid's own exact BPM is quantisation (2.83 BPM steps), not a change: not forwarded
    "link_hold_s": "8",                          # keep the `neuralgrid-link` port this long after the session drops (a WiFi blip must not put the engine OFF)
}


def load_config(path: Optional[str]) -> Dict[str, str]:
    cfg = dict(DEFAULTS)
    if path and os.path.exists(path):
        cp = configparser.ConfigParser(inline_comment_prefixes=("#",))
        with open(path) as f: cp.read_string("[bridge]\n" + f.read())
        cfg.update({k: v.strip() for k, v in cp["bridge"].items()})
    return cfg


def parse_peers(s: str) -> List[Tuple[str, int]]:
    out = []
    for p in s.split(","):
        p = p.strip()
        if not p: continue
        h, _, port = p.partition(":"); out.append((h, int(port or 5004)))
    return out


def on(v: str) -> bool: return v.strip().lower() in ("1", "on", "true", "yes")


# ---- pure filters -----------------------------------------------------------------------------
def inbound_ok(m: bytes) -> bool:
    """Peer -> pool. Complete 3/2-byte channel messages on ch9/11/15 only. No realtime, no system, no SysEx."""
    if not m: return False
    st = m[0]
    if st < 0x80 or st >= 0xF0 or (st & 15) not in ALLOWED_CH: return False
    need = 2 if (st & 0xF0) in (0xC0, 0xD0) else 3
    if len(m) != need: return False
    return all(b < 0x80 for b in m[1:])


class GridTempo:
    """The grid's exact tempo (EMGOR 2026-12-07, NEPTR is the tempo authority, the grid runs its own sequencer clock and reports its BPM): ch16 CC118 (MSB) + CC119 (LSB)
    = BPM x 10, 14 bit. Pure (time passed in). The pair applies when the LSB arrives; the wire to demiurge_clock is the canonical CC120/121, v = round((bpm-40)*16383/360)."""
    def __init__(self): self.msb: Optional[int] = None; self.bpm: Optional[float] = None; self.t = -1e9
    def on_cc(self, cc: int, val: int, now: float) -> Optional[float]:
        if cc == 118: self.msb = val; return None
        if cc != 119 or self.msb is None: return None
        bpm = ((self.msb << 7) | val) / 10.0; self.msb = None
        if not (40.0 <= bpm <= 400.0): return None
        self.bpm, self.t = bpm, now; return bpm
    def exact(self, now: float, hold_s: float) -> Optional[float]:
        return self.bpm if self.bpm is not None and now - self.t <= hold_s else None
    @staticmethod
    def wire(bpm: float) -> Tuple[int, int]:
        v = max(0, min(16383, int(round((bpm - 40.0) * 16383.0 / 360.0)))); return v >> 7, v & 127


def steer_bpm(v: int) -> float:
    """The looper's ch16 CC118 'BPM steer' (chase_bliss_clock.orc): 7 bit, bpm = 40 + v*360/127 (2.83 BPM steps)."""
    return 40.0 + v * 360.0 / 127.0


CLOCK_IN = (0xF8, 0xFA, 0xFC)                  # the only realtime bytes that come in from the session


class ClockGate:
    """Is the neuralgrid session the clock master right now? Pure (time is passed in); returns actions for the bridge to emit on the `clock` port.
    claim   FA (grid PMOR mode started: bar 1), or a run of `claim_ticks` F8 with gaps < 0.25 s (we joined mid-song). -> ('role', 1), then the byte is forwarded.
    master  F8/FA/FC are forwarded; ('role', 1) is refreshed every 2 s (a restarted demiurge_clock comes up as master/follower from sync.conf and must hear it again).
    release FC (forwarded first, then ('role', 2)); F8 silence > silence_s or the link going down -> ('role', 2) only (no FC: the grid did not stop, we lost it).
    echo guard: a claim that dies by SILENCE within 5 s is what a reflection of our own clock looks like (the stream stops the moment we stop sending ours, which the
    master state does), so claims are locked out for `lockout_s`. FC and link loss are not strikes."""
    SHORT_CLAIM_S = 5.0
    def __init__(self, claim_ticks: int = 12, silence_s: float = 1.0, lockout_s: float = 10.0, ride: bool = False):
        self.ride = ride                                  # True: a lost session alone does not release the claim (the bridge free-runs; silence_s still does)
        self.claim_ticks, self.silence_s, self.lockout_s = claim_ticks, silence_s, lockout_s
        self.master = False; self.since = 0.0; self.last_f8: Optional[float] = None; self.streak = 0
        self.lockout_until = 0.0; self.last_role = 0.0; self.claims = 0; self.strikes = 0; self.refused = 0

    def _claim(self, now: float) -> list:
        self.master = True; self.since = now; self.last_role = now; self.claims += 1
        return [("role", 1)]

    def _release(self, now: float, strike: bool) -> list:
        self.master = False; self.streak = 0
        if strike: self.strikes += 1; self.lockout_until = now + self.lockout_s
        return [("role", 2)]

    def on_rt(self, b: int, now: float) -> list:
        act: list = []
        if b == 0xF8:
            self.streak = self.streak + 1 if (self.last_f8 is not None and now - self.last_f8 < 0.25) else 1
            self.last_f8 = now
            if not self.master and self.streak >= self.claim_ticks:
                if now < self.lockout_until: self.refused += 1; return []
                act += self._claim(now)
        elif b == 0xFA and not self.master:
            if now < self.lockout_until: self.refused += 1; return []
            act += self._claim(now)
        if not self.master: return act
        act.append(("send", b))
        if b == 0xFC: act += self._release(now, False)
        return act

    def tick(self, now: float) -> list:
        if not self.master: return []
        ref = max(self.last_f8 if self.last_f8 is not None else 0.0, self.since)
        if now - ref > self.silence_s: return self._release(now, strike=(now - self.since) < self.SHORT_CLAIM_S)
        if now - self.last_role >= 2.0: self.last_role = now; return [("role", 1)]
        return []

    def link_down(self, now: float) -> list:
        if self.ride: return []
        self.streak = 0; self.last_f8 = None
        return self._release(now, False) if self.master else []


def share_ok(m: bytes) -> bool:
    """Pool-share export: any complete channel message; never realtime / system / SysEx."""
    if not m: return False
    st = m[0]
    if st < 0x80 or st >= 0xF0: return False
    need = 2 if (st & 0xF0) in (0xC0, 0xD0) else 3
    return len(m) == need and all(b < 0x80 for b in m[1:])


def ev_to_bytes(ev) -> Optional[bytes]:
    t = type(ev)
    if t is am.NoteOnEvent: return bytes([0x90 | ev.channel, ev.note, ev.velocity])
    if t is am.NoteOffEvent: return bytes([0x80 | ev.channel, ev.note, ev.velocity & 127])
    if t is am.KeyPressureEvent: return bytes([0xA0 | ev.channel, ev.note, ev.velocity & 127])
    if t is am.ControlChangeEvent: return bytes([0xB0 | ev.channel, ev.param & 127, ev.value & 127])
    if t is am.ProgramChangeEvent: return bytes([0xC0 | ev.channel, ev.value & 127])
    if t is am.ChannelPressureEvent: return bytes([0xD0 | ev.channel, ev.value & 127])
    if t is am.PitchBendEvent:
        v = ev.value + 8192; return bytes([0xE0 | ev.channel, v & 127, (v >> 7) & 127])
    if t is am.ClockEvent: return b"\xf8"
    if t is am.StartEvent: return b"\xfa"
    if t is am.ContinueEvent: return b"\xfb"
    if t is am.StopEvent: return b"\xfc"
    if t is am.SongPositionPointerEvent: return bytes([0xF2, ev.value & 127, (ev.value >> 7) & 127])
    return None


def bytes_to_ev(m: bytes):
    k, c = m[0] & 0xF0, m[0] & 15
    if k == 0x90: return am.NoteOnEvent(note=m[1], channel=c, velocity=m[2])
    if k == 0x80: return am.NoteOffEvent(note=m[1], channel=c, velocity=m[2])
    if k == 0xA0: return am.KeyPressureEvent(note=m[1], channel=c, velocity=m[2])
    if k == 0xB0: return am.ControlChangeEvent(channel=c, param=m[1], value=m[2])
    if k == 0xC0: return am.ProgramChangeEvent(channel=c, value=m[1])
    if k == 0xD0: return am.ChannelPressureEvent(channel=c, value=m[1])
    if k == 0xE0: return am.PitchBendEvent(channel=c, value=((m[2] << 7) | m[1]) - 8192)
    return None


# ---- the bridge ------------------------------------------------------------------------------
LINK_DOWN = object()                           # queue sentinel: the net thread saw UP -> DOWN


class Bridge:
    def __init__(self, cfg: Dict[str, str], log: Callable[[str], None] = print):
        self.cfg, self.log = cfg, log
        self.share = on(cfg["share_pool"])
        self.exclude = {x.strip().lower() for x in cfg["share_exclude"].split(",") if x.strip()}
        self.exclude.add(cfg["client_name"].lower()); self.exclude.add(cfg["pool_client"].lower())
        self.note_off = {}
        self.stats = {"in_pass": 0, "in_drop": 0, "clock_out": 0, "share_out": 0, "clock_rej": 0, "share_rej": 0}
        self.client = None; self.out_port = None; self.share_port = None
        self.shared_src: Set[Tuple[int, int]] = set()
        self.net: Optional[Initiator] = None
        self._stop = threading.Event()
        self.inq: queue.Queue = queue.Queue()
        self.gate = ClockGate(int(cfg["clock_claim_ticks"]), float(cfg["clock_silence_s"]), float(cfg["clock_lockout_s"]), ride=on(cfg["clock_ride"]) and on(cfg["jitter_buffer"]))
        self.clock_master = on(cfg["clock_master"])
        self.up = False                                      # session UP (net thread writes, main thread reads)
        self.clock_port = None; self.link_port = None; self.clk_dst: Set[Tuple[int, int]] = set()
        self.stats.update({"clk_in": 0, "clk_out": 0, "clk_sup": 0, "clk_sched": 0})
        self.jit: Optional[ClockJitter] = None
        if on(cfg["jitter_buffer"]):
            po = cfg["playout_ms"].strip().lower()
            self.jit = ClockJitter(playout_ms=None if po in ("auto", "") else float(po), max_ms=float(cfg["playout_max_ms"]))
        self.queue = None; self._jit_log_at = 0.0; self._last_rel = 0.0; self._burst = 0; self._burst_log_at = 0.0
        self.drums = on(cfg["jitter_drums"]); self.ride = on(cfg["clock_ride"]) and self.jit is not None
        self.link_hold = float(cfg["link_hold_s"])
        self.gt = GridTempo(); self.exact_hold = float(cfg["exact_hold_s"]); self.wire_every = float(cfg["wire_refresh_s"]); self.steer_guard = float(cfg["steer_guard_bpm"])
        self.wire_last = 0.0; self.wire_bpm: Optional[float] = None; self.steer_last: Optional[int] = None
        self.stats.update({"gt_in": 0, "wire_out": 0, "steer_out": 0, "steer_skip": 0})
        self.fit = TempoFit(); self.free: Optional[dict] = None; self._f8_rel = 0.0; self._down_since: Optional[float] = None; self.drop_until = 0.0
        self.stats.update({"clk_free": 0, "clk_dup": 0, "drum_sched": 0})

    # -- seq graph helpers
    def _clients(self):
        c = self.client.query_next_client(); out = []
        while c is not None:
            out.append(c); c = self.client.query_next_client(c)
        return out

    def _find(self, name: str):
        for c in self._clients():
            if c.name.lower() == name.lower() and c.client_id != self.client.client_id: return c
        return None

    def _ports(self, cid: int):
        p = self.client.query_next_port(cid); out = []
        while p is not None:
            out.append(p); p = self.client.query_next_port(cid, p)
        return out

    def _sub(self, src: Address, dst: Address) -> None:
        try: self.client.subscribe_port(src, dst)
        except Exception as e:
            if not any(k in str(e).lower() for k in ("exist", "busy")): self.log(f"netbridge: subscribe {src}->{dst}: {e}")

    def rescan(self) -> None:
        me = self.client.client_id
        pool = self._find(self.cfg["pool_client"])
        if pool:                                             # neuralgrid-in:0 -> pool (idempotent)
            self._sub(Address(me, self.out_port.port_id), Address(pool.client_id, 0))
            self._sub(Address(pool.client_id, 0), Address(me, self.tempo_port.port_id))   # pool -> tempo (only ch16 CC104 is used)
        clk = self._find(self.cfg["clock_client"])
        self.clock_id = clk.client_id if clk else None
        if clk:                                              # demiurge_clock:* -> neuralgrid-in:0 directly (never via the pool)
            for p in self._ports(clk.client_id):
                if p.capability & PortCaps.READ and p.capability & PortCaps.SUBS_READ:
                    self._sub(Address(clk.client_id, p.port_id), Address(me, self.out_port.port_id))
        if clk and self.clock_master:                        # neuralgrid-in:clock -> demiurge_clock:in (direct: the daemon sees the SOURCE client, not a pool echo)
            for p in self._ports(clk.client_id):
                if p.capability & PortCaps.WRITE and p.capability & PortCaps.SUBS_WRITE:
                    self._sub(Address(me, self.clock_port.port_id), Address(clk.client_id, p.port_id))
        want: Set[Tuple[int, int]] = set()
        if self.share and pool:
            for c in self._clients():
                if c.client_id in (me, 0, pool.client_id) or c.name.lower() in self.exclude: continue
                for p in self._ports(c.client_id):
                    if not (p.capability & PortCaps.READ and p.capability & PortCaps.SUBS_READ): continue
                    subs = self.client.list_port_subscribers(Address(c.client_id, p.port_id), am.SubscriptionQueryType.READ)
                    if any(s.addr.client_id == pool.client_id for s in subs): want.add((c.client_id, p.port_id))
        for a in want - self.shared_src: self._sub(Address(*a), Address(me, self.share_port.port_id))
        for a in self.shared_src - want:
            try: self.client.unsubscribe_port(Address(*a), Address(me, self.share_port.port_id))
            except Exception: pass
        self.shared_src = want
        self.pool_id = pool.client_id if pool else None

    # -- link loss: what a vanished neuralgrid left held must be released. The seq client `neuralgrid-in` stays in the graph while the LINK is down, so the engine's
    # own presence scan (client left the graph) never fires: a ch11 note held at the moment the WiFi dropped sounded until the peer returned, and a held FX slot stayed engaged.
    # On a real UP -> DOWN edge the bridge injects the same release the peer sends on (re)connect: CC123 on ch11/ch9, CC0 on ch15 slots 0-63, macros CC112-115 = 64 (neutral), CC64 = 0, CC116 = 64 (TIME WARP neutral: csound's looper has no presence logic, a REV/HALF/DBL held when the link dropped stayed warped forever; the engine resets it itself via sourceGone).
    RELEASE = ([bytes([0xBA, 123, 0]), bytes([0xB8, 123, 0])] + [bytes([0xBE, s, 0]) for s in range(64)] + [bytes([0xBE, c, 64]) for c in range(112, 116)] + [bytes([0xBE, 64, 0]), bytes([0xBE, 116, 64])])

    def _net_state(self, st: str, peer) -> None:               # net thread
        self.up = (st == "connected")
        if st == "connected": self._was_up = True
        elif st == "down" and getattr(self, "_was_up", False):
            self._was_up = False; self.stats["release"] = self.stats.get("release", 0) + 1
            self.log("netbridge: link lost: releasing neuralgrid's held notes/FX/macros")
            for m in self.RELEASE: self._net_midi(m)
            self.inq.put(LINK_DOWN)                            # main thread: ClockGate.link_down (release the master claim)
            try: os.write(self.wake_w, b"x")
            except OSError: pass

    # -- events
    # -- clock master path (ClockGate): everything goes out of the `clock` port; nothing here touches the pool
    def _emit_clock(self, acts: list, ts: Optional[int] = None, arrival: Optional[float] = None) -> None:
        """ts/arrival (RTP stamp units, local monotonic) re-time the F8/FA/FC of this packet: ALSA seq queue, event released at ts + offset + playout.
        Role events (CC116) keep their place in the order: released no earlier than the last scheduled event."""
        for a, v in acts:
            if a == "role":
                ev = am.ControlChangeEvent(channel=15, param=116, value=v)
                if self.stats.get("clk_role") != v: self.log("netbridge: clock: neuralgrid session is MASTER (demiurge_clock follows)" if v == 1 else "netbridge: clock: neuralgrid released the clock (PRIME clock is master)")
                self.stats["clk_role"] = v
            else:
                ev = {0xF8: am.ClockEvent, 0xFA: am.StartEvent, 0xFC: am.StopEvent}[v]()
                self.stats["clk_out"] += 1
            now = time.monotonic(); rel = now
            if self.jit is not None and self.queue is not None:
                if a == "role": rel = max(now, self.jit.last_release, self._last_rel)
                elif ts is not None and arrival is not None:
                    rel = self.jit.feed(ts, arrival)[0]
                    if v == 0xF8:
                        self.fit.add(self.jit.last_ts_s)
                        nom = self.jit.last_nominal; per = self._period() or 0.0139
                        if self.free is not None and nom >= now - 0.5 * per:      # a LIVE tick (not backlog): stop generating; ticks up to what was already generated are still dups
                            self.drop_until = self.free["last"]; self.free = None
                            self.log(f"netbridge: clock: grid back after free-run ({self.stats['clk_free']} ticks generated)")
                        cov = self.free["last"] if self.free is not None else self.drop_until
                        if cov and nom <= cov + 0.5 * per: self.stats["clk_dup"] += 1; self.stats["clk_out"] -= 1; self._f8_rel = max(self._f8_rel, cov); continue
                        self.drop_until = 0.0
                        self._f8_rel = self.jit.last_nominal                  # the grid slot (not the possibly late-clamped release): free-run continues ON this grid
            self._out(ev, self.clock_port, rel, now)

    def _out(self, ev, port, rel: float, now: float, ordered: bool = True) -> None:
        """Send now, or through the seq queue at monotonic time `rel` (kernel releases it; absolute stamp from a bracketed queue-clock reading). Strictly ordered.
        A subscriber that vanishes mid-fanout makes the write fail with ENODEV AFTER the kernel already delivered the event to every other subscriber (deliver_to_subscribers
        saves the first error and carries on). alsa-lib then KEEPS the event in its output buffer, so every later drain re-sent it (duplicates to the good subscribers) and
        failed again, and everything queued behind it never left: 373 errors / 5 s of dropped drums and clock when DUODECIMUS re-enumerated. Fix: on error drop_output() (the
        failed event is not retried, the rest of the stream is untouched) and log the destinations once per burst."""
        try:
            if self.queue is not None and ordered:
                if self._last_rel > now: rel = max(rel, self._last_rel + 0.00005)         # strictly ordered in the kernel queue (relative stamps differ by a few us)
                if rel - now > 0.0002 or self._last_rel > now:
                    self._last_rel = rel
                    m0 = time.monotonic(); st = self.queue.get_status(); m1 = time.monotonic()
                    qt = st.real_time.seconds + st.real_time.nanoseconds * 1e-9
                    ev.relative = False; ev.time = am.RealTime(max(qt, rel + qt - (m0 + m1) / 2))
                    self.client.event_output(ev, queue=self.queue, port=port); self.client.drain_output(); self.stats["clk_sched"] += 1; return
            self.client.event_output(ev, port=port); self.client.drain_output()
        except am.ALSAError as e:
            try: self.client.drop_output()
            except Exception: pass
            self.stats["out_err"] = self.stats.get("out_err", 0) + 1; self._burst += 1
            t = time.monotonic()
            if t - self._burst_log_at > 2.0:
                self._burst_log_at = t
                try:
                    me = self.client.client_id; subs = []
                    for pn, pt in (('out', self.out_port), ('clock', self.clock_port)):
                        for sb in self.client.list_port_subscribers(Address(me, pt.port_id), am.SubscriptionQueryType.READ): subs.append(f"{pn}->{sb.addr.client_id}:{sb.addr.port_id}")
                    names = {c.client_id: c.name for c in self._clients()}
                    subs = [f"{x.split('->')[0]}->{names.get(int(x.split('->')[1].split(':')[0]), '?')}({x.split('->')[1]})" for x in subs]
                except Exception as e2: subs = [f"(subscriber query failed: {e2})"]
                self.log(f"netbridge: output ENODEV-type error on port {port.port_id}: {e}; failed event dropped (the others already got it), stream continues; destinations now: {', '.join(subs)}; errors so far {self.stats['out_err']}")

    def _is_drum(self, m: bytes) -> bool: return self.drums and self.jit is not None and self.queue is not None and (m[0] & 15) == 8

    def _period(self) -> Optional[float]:
        """Tick period for free-run: the grid's exact BPM when it reported one recently, else the fit of its F8 stamps."""
        e = self.gt.exact(time.monotonic(), self.exact_hold)
        return 60.0 / 24 / e if e else self.fit.period()

    def _wire_tempo(self, now: float, force: bool = False) -> None:
        """While the grid is master: the exact BPM goes to demiurge_clock on the canonical wire (ch16 CC120 MSB, CC121 LSB) from the `clock` port (never the pool): on change and every
        wire_refresh_s (the daemon lets the number win over its PLL for 3 s). Not master = nothing (PRIME's own clock is the tempo; never echo)."""
        if not (self.clock_master and self.gate.master): self.wire_last = 0.0; self.wire_bpm = None; return
        e = self.gt.exact(now, self.exact_hold)
        if e is None: return
        if not (force or e != self.wire_bpm or now - self.wire_last >= self.wire_every): return
        msb, lsb = GridTempo.wire(e)
        self._out(am.ControlChangeEvent(channel=15, param=120, value=msb), self.clock_port, now, now)
        self._out(am.ControlChangeEvent(channel=15, param=121, value=lsb), self.clock_port, now, now)
        if e != self.wire_bpm: self.log(f"netbridge: tempo: grid exact {e:.1f} BPM -> demiurge_clock CC120/121 ({msb},{lsb})")
        self.wire_last, self.wire_bpm = now, e; self.stats["wire_out"] += 1

    def _free_run(self, now: float) -> None:
        """Master, and the release timeline has run dry (the next tick is due and no real F8 covered it: a WiFi gap longer than the playout): tick on the fitted tempo, on the
        grid's own timeline, no role flip, no FC/FA. Real ticks that arrive later for the part already generated are dropped as dups; the first one beyond it ends the free-run.
        Normal operation never gets here: real ticks are scheduled playout ahead of now."""
        g = self.gate
        if not (self.ride and self.clock_master and g.master and self.queue is not None and g.last_f8 is not None and self._f8_rel > 0): self.free = None; return
        per = self._period()
        if per is None: return
        base = self.free["last"] if self.free is not None else self._f8_rel
        if base + per + 0.003 > now: return                      # dry only when the next tick is overdue by 3 ms (a real tick still gets its chance: the playout is p99 lateness; a late real one is dropped as a dup)
        if self.free is None:
            self.free = {"last": base, "period": per}
            self.log(f"netbridge: clock: no F8 for {now - g.last_f8:.2f} s: FREE-RUN at {60.0/24/per:.1f} BPM (master held, no release)")
        f = self.free; f["period"] = per
        while f["last"] + f["period"] <= now + 0.03:                 # scheduled ahead through the seq queue at the exact slot time (the loop wakes every 10 ms)
            f["last"] += f["period"]; self.stats["clk_free"] += 1; self.stats["clk_out"] += 1
            self._out(am.ClockEvent(), self.clock_port, max(f["last"], now), now)

    def on_net_midi(self, m: bytes, ts: Optional[int] = None, arrival: Optional[float] = None) -> None:
        if len(m) == 1 and m[0] in CLOCK_IN and self.clock_master:
            self.stats["clk_in"] += 1; self._emit_clock(self.gate.on_rt(m[0], time.monotonic()), ts, arrival); return
        if len(m) == 3 and m[0] == 0xBF and m[1] in (118, 119) and m[2] < 0x80:        # the grid's exact tempo: decoded here, never into the pool (118/119 mean other things there)
            now = time.monotonic()
            if self.gt.on_cc(m[1], m[2], now) is not None: self.stats["gt_in"] += 1; self._wire_tempo(now)
            return
        if not inbound_ok(m): self.stats["in_drop"] += 1; return
        # Redundant note-off guard: neuralgrid was seen sending ~4000 pkt/s of repeated identical note-offs (2026-11-26), which overran every pool reader
        # (arcade supervisor, csound). A note-off whose previous event on that (ch, note) was already a note-off changes nothing downstream: drop it.
        # Unknown state (first event after start) passes, so a note held across a bridge restart still gets its off.
        kind = m[0] & 0xF0
        if kind in (0x80, 0x90):
            key = (m[0] & 15, m[1]); off = kind == 0x80 or m[2] == 0
            if off and self.note_off.get(key): self.stats["dup_off"] = self.stats.get("dup_off", 0) + 1; return
            self.note_off[key] = off
        self.stats["in_pass"] += 1
        try:
            ev = bytes_to_ev(m); now = time.monotonic(); rel = now
            if self.drums and self.jit is not None and self.queue is not None and (m[0] & 15) == 8:       # ch9 = drums: same stamped timeline as the clock
                if ts is not None and arrival is not None: rel = self.jit.feed(ts, arrival)[0]
                else: rel = max(now, self.jit.last_release, self._last_rel)                                 # (the link-loss release set): after everything pending
                self.stats["drum_sched"] += 1
            self._out(ev, self.out_port, rel, now, ordered=(rel > now or self._is_drum(m)))
        except Exception as e: self.log(f"netbridge: note path error: {e!r}")

    def on_seq_event(self, ev) -> None:
        dst_port = getattr(ev, "dest", None).port_id if getattr(ev, "dest", None) is not None else -1
        src = ev.source
        b = ev_to_bytes(ev)
        if b is None: return
        if dst_port == self.tempo_port.port_id:
            if len(b) == 3 and b[0] == 0xBF and b[1] == 104:
                self.menu_bpm = 40.0 + b[2] * (260.0 / 127.0); self._send_tempo("menu")
            elif len(b) == 3 and b[0] == 0xBF and b[1] == 118:                    # looper BPM steer (only sent while the loop is the tempo authority)
                bpm = steer_bpm(b[2]); e = self.gt.exact(time.monotonic(), 30.0)
                # EMGOR 2026-12-07: while the grid sequencer runs (grid = clock master) the looper never sets tempo; only the BPM menu does.
                if self.gate.master or b[2] == self.steer_last or (e is not None and abs(bpm - e) <= self.steer_guard): self.stats["steer_skip"] += 1; self.steer_last = b[2]; return
                self.steer_last = b[2]; self.menu_bpm = bpm; self.stats["steer_out"] += 1; self._send_tempo("looper steer")
            return
        if dst_port == self.share_port.port_id:
            if not self.share or (src.client_id, src.port_id) not in self.shared_src or src.client_id in (self.client.client_id, self.pool_id) or not share_ok(b):
                self.stats["share_rej"] += 1; return
            if self.net and self.net.send(b): self.stats["share_out"] += 1
            return
        if b[0] in RT_OUT and src.client_id == getattr(self, "clock_id", None):
            if self.gate.master: self.stats["clk_sup"] += 1          # the grid is master: our clock is not sent to it (it ignores it; this makes a loop impossible)
            elif self.net and self.net.send(b): self.stats["clock_out"] += 1
        else:
            self.stats["clock_rej"] += 1                     # port 0 accepts the demiurge_clock client's realtime and nothing else

    def _send_tempo(self, why: str) -> None:
        if self.menu_bpm is None or not (self.up and self.net): return
        v = max(0, min(16383, int(round(self.menu_bpm * 10))))
        ok = self.net.send(bytes((0xBF, 118, v >> 7))) and self.net.send(bytes((0xBF, 119, v & 127)))
        self.log(f"netbridge: BPM {why} -> grid {self.menu_bpm:.1f}{'' if ok else ' SEND FAILED'}")

    def run(self) -> None:
        """Single thread owns the seq handle: poll(seq fd, wake pipe), drain inbound events, drain the net->seq queue, rescan on a timer.
        (alsa-midi's asyncio client lost events here; the sync client + poll is exact and simple.)"""
        cfg = self.cfg
        self.client = am.SequencerClient(cfg["client_name"])
        self.out_port = self.client.create_port("out", PortCaps.READ | PortCaps.SUBS_READ | PortCaps.WRITE | PortCaps.SUBS_WRITE, PortType.MIDI_GENERIC | PortType.APPLICATION)
        self.share_port = self.client.create_port("share", PortCaps.WRITE | PortCaps.SUBS_WRITE, PortType.MIDI_GENERIC | PortType.APPLICATION)
        self.clock_port = self.client.create_port("clock", PortCaps.READ | PortCaps.SUBS_READ, PortType.MIDI_GENERIC | PortType.APPLICATION)   # emit-only
        # NEPTR BPM menu -> grid (EMGOR 2026-12-07): the UI's master-BPM slider writes ch16 CC104 (40 + v*260/127 BPM) into the pool; we read it here and send the grid
        # its tempo as ch16 CC118 (MSB) + CC119 (LSB) of BPM x10 over the RTP session only (the grid's wire; never into PRIME's pool, where 118/119 mean other things).
        self.tempo_port = self.client.create_port("tempo", PortCaps.WRITE | PortCaps.SUBS_WRITE, PortType.MIDI_GENERIC | PortType.APPLICATION)
        self.menu_bpm = None; self._tempo_sent_up = False
        self.clock_id = self.pool_id = None
        self.wake_r, self.wake_w = os.pipe(); os.set_blocking(self.wake_r, False)
        self.net = Initiator(parse_peers(cfg["peers"]), name=cfg["session_name"], local_port=int(cfg["local_port"]), bind=cfg["bind"],
                             on_midi=self._net_midi, on_state=self._net_state, log=self.log,
                             backoff_min=float(cfg["backoff_min"]), backoff_max=float(cfg["backoff_max"]), ck_interval=float(cfg["ck_interval"]),
                             ck_misses=int(cfg["ck_misses"]), refresh_s=float(cfg["refresh_s"]),
                             on_midi_ts=self._net_midi_ts, probe=on(cfg["peer_probe"]), probe_s=float(cfg["peer_probe_s"]))
        if self.jit is not None:
            self.queue = self.client.create_queue("neuralgrid-clock"); self.queue.start(); self.client.drain_output()
        try: self.rescan()
        except Exception as e: self.log(f"netbridge: first rescan: {e}")      # a client vanishing mid-scan must not kill the bridge thread; the 2 s timer repeats it
        self.net.start()
        if threading.current_thread() is threading.main_thread():
            for s in (signal.SIGINT, signal.SIGTERM): signal.signal(s, lambda *_: self.stop())
        rescan_s = float(cfg["rescan_s"]); nxt = time.monotonic() + rescan_s
        ignore = (am.ClientStartEvent, am.ClientExitEvent, am.PortStartEvent, am.PortExitEvent, am.PortSubscribedEvent, am.PortUnsubscribedEvent, am.ClientChangeEvent, am.PortChangeEvent)
        fds = [self.client._fd, self.wake_r]
        while not self._stop.is_set():
            select.select(fds, [], [], max(0.0, min(0.01 if (self.ride and self.gate.master) else 0.25, nxt - time.monotonic())))
            try: os.read(self.wake_r, 4096)
            except (BlockingIOError, OSError): pass
            while True:                                       # inbound from the net
                try: m = self.inq.get_nowait()
                except queue.Empty: break
                if m is LINK_DOWN:
                    self._emit_clock(self.gate.link_down(time.monotonic()))
                    if self.jit is not None and not self.ride: self.jit.reset("link down")
                elif isinstance(m, tuple): self.on_net_midi(*m)
                else: self.on_net_midi(m)
            if self.clock_master:
                self._emit_clock(self.gate.tick(time.monotonic()))
                if self.ride: self._free_run(time.monotonic())
            self._wire_tempo(time.monotonic())
            self._sync_link_port()
            if self.up and not self._tempo_sent_up: self._tempo_sent_up = True; self._send_tempo("session up")
            elif not self.up: self._tempo_sent_up = False
            if self.jit is not None and time.monotonic() >= self._jit_log_at:
                if self._jit_log_at and self.jit.n: self.log("netbridge: " + self.jit.report(time.monotonic()))
                self._jit_log_at = time.monotonic() + float(self.cfg["jitter_log_s"])
            while self.client.event_input_pending(True):      # events from the seq graph
                ev = self.client.event_input(timeout=0.01)
                if ev is None or isinstance(ev, ignore): continue
                try: self.on_seq_event(ev)
                except Exception as e: self.log(f"netbridge: event error: {e!r}")
            if time.monotonic() >= nxt:
                nxt = time.monotonic() + rescan_s
                try: self.rescan()
                except Exception as e: self.log(f"netbridge: rescan: {e}")
        self.net.stop(); self.client.close()

    def _sync_link_port(self) -> None:
        """Port `neuralgrid-link` exists only while the AppleMIDI session is UP, plus link_hold_s after it drops (a WiFi blip must not send pmor-engine OFF: it would decay its tails
        and drop the clock lock). Creating/deleting it announces PORT_START/PORT_EXIT to the graph; pmor-engine keys on it."""
        now = time.monotonic()
        if self.up:
            self._down_since = None
            if self.link_port is None:
                self.link_port = self.client.create_port(self.cfg["link_port"], PortCaps.READ | PortCaps.SUBS_READ, PortType.MIDI_GENERIC | PortType.APPLICATION)
                self.log("netbridge: session UP: link port created")
        elif self.link_port is not None:
            if self._down_since is None: self._down_since = now; self.log(f"netbridge: session DOWN: link port held {self.link_hold:.0f} s")
            if now - self._down_since >= self.link_hold:
                try: self.link_port.close()
                except Exception as e: self.log(f"netbridge: link port close: {e}")
                self.link_port = None; self._down_since = None; self.log("netbridge: session DOWN: link port removed")

    def _net_midi_ts(self, m: bytes, ts: int, arrival: float) -> None:   # net thread: arrival was stamped at recv, before any queueing here
        self.inq.put((m, ts, arrival))
        try: os.write(self.wake_w, b"x")
        except OSError: pass

    def _net_midi(self, m: bytes) -> None:                    # net thread
        self.inq.put(m)
        try: os.write(self.wake_w, b"x")
        except OSError: pass

    def stop(self) -> None:
        self._stop.set()
        try: os.write(self.wake_w, b"x")
        except Exception: pass


def main(argv=None) -> int:
    path = (argv or sys.argv[1:] or [os.path.expanduser("~/demiurge/netbridge.conf")])[0]
    cfg = load_config(path)
    print(f"neptr-netbridge: peers={cfg['peers']} share_pool={cfg['share_pool']} client={cfg['client_name']}", flush=True)
    Bridge(cfg, log=lambda s: print(s, flush=True)).run(); return 0


if __name__ == "__main__":
    sys.exit(main())
