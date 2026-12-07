"""AppleMIDI (RTP-MIDI) INITIATOR for PRIME -> neuralgrid.

neuralgrid runs the RESPONDER (netmidi.py, copied from its repo). This adds the half it lacks, reusing netmidi's pure
wire functions. One thread, two UDP sockets (control = N, data = N+1), stdlib only.

Handshake: IN ctrl -> OK, IN data -> OK, CK0 -> CK1 -> CK2, then CONNECTED.
Liveness: CK0 every ck_interval; no datagram from the peer for ck_misses*ck_interval -> DOWN, re-invite after 0.2 s. BY from the peer -> DOWN.
Re-invite: backoff 2 s doubling to 60 s (+-10 % jitter) between failed CYCLES; one cycle tries each peer once
(LAN first, tailnet second). Never more than one IN per peer per cycle step, so it cannot flood.
refresh_s: while connected, re-send IN (ctrl+data) so a peer that restarted and forgot us re-adds us; the OK is ignored.
NOTE neuralgrid's responder sends MIDI to <our ip>:<its own data port> (5005), so our data socket must be bound to 5005
(local_port = 5004) when the peer is neuralgrid. Standard peers (Mac) use the actual source port.
"""
from __future__ import annotations
import random, select, socket, struct, subprocess, threading, time
from typing import Callable, List, Optional, Tuple
import netmidi as nm

Addr = Tuple[str, int]


def ping_ok(host: str) -> bool:
    """One ICMP echo, 1 s. Used ONLY to learn whether a higher-priority path exists; it does not touch the AppleMIDI peer table (an IN would add a second session)."""
    try: return subprocess.run(["ping", "-c", "1", "-W", "1", host], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3).returncode == 0
    except Exception: return False
DOWN, CTRL, DATA, SYNC, UP = "down", "inviting-control", "inviting-data", "syncing", "connected"


class Initiator:
    def __init__(self, peers: List[Addr], name: str = "neptr", local_port: int = 5004, bind: str = "0.0.0.0",
                 ssrc: Optional[int] = None, on_midi: Optional[Callable[[bytes], None]] = None,
                 on_state: Optional[Callable[[str, Optional[Addr]], None]] = None,
                 step_timeout: float = 1.5, backoff_min: float = 2.0, backoff_max: float = 60.0,
                 ck_interval: float = 5.0, ck_misses: int = 3, refresh_s: float = 30.0, log=print,
                 on_midi_ts: Optional[Callable[[bytes, int, float], None]] = None, probe: bool = False, probe_s: float = 5.0,
                 probe_fn: Optional[Callable[[str], bool]] = None):
        self.peers, self.name, self.local_port, self.bind = peers, name, local_port, bind
        self.ssrc = ssrc if ssrc is not None else random.getrandbits(32) or 1
        self.on_midi, self.on_state, self.log = on_midi, on_state, log
        self.on_midi_ts = on_midi_ts                  # (msg, RTP timestamp units, local monotonic arrival); used instead of on_midi when set
        self.probe, self.probe_s, self.probe_fn = probe, probe_s, probe_fn or ping_ok
        self.reach: dict = {}                         # host -> (ok, checked_at): only filled by the probe thread
        self._holdoff: dict = {}                      # host -> not before (a switch to it that did not end UP backs off)
        self._switching: Optional[Addr] = None
        self.switches = 0
        self.step_timeout, self.backoff_min, self.backoff_max = step_timeout, backoff_min, backoff_max
        self.ck_interval, self.ck_misses, self.refresh_s = ck_interval, ck_misses, refresh_s
        self.state, self.peer = DOWN, None            # peer = (ip, control_port) of the connected/attempted peer
        self.attempts = 0                             # IN packets sent on control (observable: no flooding)
        self.connects = 0
        self.offset_us = 0                            # peer clock offset from CK exchange (information)
        self._t0 = time.monotonic()
        self._seq = 0
        self._token = 0
        self._stop = threading.Event()
        self._th: Optional[threading.Thread] = None
        self._ctl = self._dat = None
        self._cycle: List[Addr] = []
        self._backoff = backoff_min
        self._next = 0.0                              # next action time
        self._deadline = 0.0
        self._ck_sent = 0.0; self._ck_out = 0; self._refresh_at = 0.0
        self._alive = 0.0                             # last time anything arrived from the peer (CK1 answer or RTP-MIDI)
        self._peer_ssrc = 0

    # ---- lifecycle
    def start(self) -> None:
        self._ctl = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); self._dat = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        for s in (self._ctl, self._dat): s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self._ctl.bind((self.bind, self.local_port)); self._dat.bind((self.bind, self.local_port + 1))
        self._stop.clear(); self._th = threading.Thread(target=self._run, daemon=True, name="appleMIDI"); self._th.start()
        if self.probe and len(self.peers) > 1: threading.Thread(target=self._probe_loop, daemon=True, name="appleMIDI-probe").start()

    def stop(self, bye: bool = True) -> None:
        if bye and self.state != DOWN and self.peer:
            self._send_by()
        self._stop.set()
        if self._th: self._th.join(2)
        for s in (self._ctl, self._dat):
            try: s.close()
            except Exception: pass
        self._set(DOWN)

    @property
    def connected(self) -> bool: return self.state == UP

    # ---- sending MIDI (any thread). One message per RTP packet (netmidi.build_rtp_midi has no delta times).
    def send(self, msg: bytes) -> bool:
        if self.state != UP or not self.peer: return False
        ts = nm.timestamp_units(time.monotonic() - self._t0)
        self._seq = (self._seq + 1) & 0xFFFF
        try: self._dat.sendto(nm.build_rtp_midi(msg, self._seq, ts, self.ssrc), (self.peer[0], self.peer[1] + 1)); return True
        except OSError: return False

    # ---- internals
    def _set(self, st: str) -> None:
        if st != self.state:
            self.state = st
            if self.on_state:
                try: self.on_state(st, self.peer)
                except Exception: pass

    def _tx(self, sock, data: bytes, addr: Addr) -> None:
        try: sock.sendto(data, addr)
        except OSError: pass

    def _send_by(self) -> None:
        pkt = nm.build_exchange("BY", self._token, self.ssrc, None)
        self._tx(self._ctl, pkt, self.peer); self._tx(self._dat, pkt, (self.peer[0], self.peer[1] + 1))

    def _now(self) -> float: return time.monotonic()

    def _fail(self, why: str, quick: bool = False) -> None:
        self.log(f"netbridge: {why}")
        self.peer = None; self._set(DOWN)
        if quick:                                         # lost a LIVE session: re-invite at once (one IN per peer per step, cannot flood)
            self._next = self._now() + 0.2
        elif self._cycle:                                   # try the next peer of this cycle after a short pause
            self._next = self._now() + 0.5
        else:
            self._next = self._now() + self._backoff * random.uniform(0.9, 1.1)
            self._backoff = min(self._backoff * 2, self.backoff_max)

    def _begin_attempt(self) -> None:
        if not self._cycle:
            self._cycle = list(self.peers)
            if self.probe and len(self._cycle) > 1:                  # wired-first: a higher-priority peer is only tried when the probe saw it answer
                self._cycle = [p for i, p in enumerate(self._cycle) if i == len(self._cycle) - 1 or self.reach.get(p[0], (False, 0))[0]]
        self.peer_cfg = self._cycle.pop(0)
        try:                                                # names (neuralgrid.local = mDNS) resolve per attempt, so the list works on any LAN
            ip = socket.getaddrinfo(self.peer_cfg[0], None, socket.AF_INET, socket.SOCK_DGRAM)[0][4][0]
        except OSError:
            self.peer = self.peer_cfg; self._fail(f"{self.peer_cfg[0]}: does not resolve"); return
        self.peer = (ip, self.peer_cfg[1])
        self._token = random.getrandbits(32); self._set(CTRL)
        self.attempts += 1
        self._tx(self._ctl, nm.build_exchange("IN", self._token, self.ssrc, self.name), self.peer)
        self._deadline = self._now() + self.step_timeout

    def _ck0(self) -> None:
        ts = nm.timestamp_units(time.monotonic() - self._t0)
        pkt = nm.APPLEMIDI_SIGNATURE + b"CK" + struct.pack(">IBxxx", self.ssrc, 0) + struct.pack(">QQQ", ts, 0, 0)
        self._tx(self._dat, pkt, (self.peer[0], self.peer[1] + 1)); self._ck_sent = self._now()

    def _run(self) -> None:
        while not self._stop.is_set():
            now = self._now()
            if self.state == DOWN:
                if now >= self._next: self._begin_attempt()
            elif self.state in (CTRL, DATA, SYNC):
                if now > self._deadline: self._fail(f"{self.peer[0]}: no answer in state {self.state}")
            elif self.state == UP:
                # DOWN = nothing heard for ck_misses * ck_interval (time based, measured from the last answer, not from the
                # CK schedule: the old count-based test needed one extra interval, 12 s instead of 9 s).
                if now - self._alive >= self.ck_interval * self.ck_misses:
                    self._cycle = []; self._fail(f"{self.peer[0]}: peer silent ({now - self._alive:.1f} s, {self._ck_out} CK unanswered)", quick=True); continue
                if now - self._ck_sent >= self.ck_interval: self._ck_out += 1; self._ck0()
                if self.probe and self._maybe_switch(now): continue
                if self.refresh_s and now >= self._refresh_at:
                    self._refresh_at = now + self.refresh_s
                    tk = random.getrandbits(32)
                    self._tx(self._ctl, nm.build_exchange("IN", tk, self.ssrc, self.name), self.peer)
                    self._tx(self._dat, nm.build_exchange("IN", tk, self.ssrc, self.name), (self.peer[0], self.peer[1] + 1))
            r, _, _ = select.select([self._ctl, self._dat], [], [], 0.05)
            for s in r:
                try: data, addr = s.recvfrom(4096)
                except OSError: continue
                self._rx(s, data, addr)

    # ---- wired-first priority. peers are in priority order. EXACTLY ONE session at a time: the old one is closed with BY before the better peer is invited, and
    # datagrams from any address other than the current peer are ignored (_from_peer), so a stale session on the old path cannot double anything.
    def _probe_loop(self) -> None:
        while not self._stop.is_set():
            for h in {p[0] for p in self.peers[:-1]}:
                ok = False
                try: ok = bool(self.probe_fn(h))
                except Exception: pass
                self.reach[h] = (ok, time.monotonic())
            self._stop.wait(self.probe_s)

    def _maybe_switch(self, now: float) -> bool:
        pc = getattr(self, 'peer_cfg', None)
        cur = self.peers.index(pc) if pc in self.peers else len(self.peers)
        for p in self.peers[:cur]:
            ok, at = self.reach.get(p[0], (False, 0.0))
            if ok and now - at < 3 * self.probe_s and now >= self._holdoff.get(p[0], 0.0):
                self.log(f"netbridge: higher-priority peer {p[0]} answers: closing session to {self.peer[0]}, switching")
                self._holdoff[p[0]] = now + 60.0                    # if the switch does not end UP, do not try this peer again for 60 s
                self._send_by(); self._cycle = [p] + [q for q in self.peers if q != p]; self.peer = None; self._set(DOWN); self._next = now + 0.2; self.switches += 1
                return True
        return False

    def _from_peer(self, addr: Addr) -> bool:
        return self.peer is not None and addr[0] == self.peer[0]

    def _rx(self, sock, data: bytes, addr: Addr) -> None:
        if not self._from_peer(addr): return
        ex = nm.parse_exchange(data)
        if ex is None:
            if self.state == UP: self._alive = self._now()          # RTP-MIDI from the peer proves it is there
            if self.state == UP and (self.on_midi or self.on_midi_ts):
                arr = self._now()                                   # taken before parsing: the arrival stamp of the de-jitter
                ts = struct.unpack(">I", data[4:8])[0] if len(data) >= 8 else 0
                for m in nm.parse_rtp_midi(data) or []:
                    try:
                        if self.on_midi_ts: self.on_midi_ts(m, ts, arr)
                        else: self.on_midi(m)
                    except Exception: pass
            return
        if ex.command == "OK":
            if ex.token != self._token: return                 # refresh answers and stale tokens
            if self.state == CTRL and sock is self._ctl:
                self._peer_ssrc = ex.ssrc; self._set(DATA); self._deadline = self._now() + self.step_timeout
                self._tx(self._dat, nm.build_exchange("IN", self._token, self.ssrc, self.name), (self.peer[0], self.peer[1] + 1))
            elif self.state == DATA and sock is self._dat:
                self._set(SYNC); self._deadline = self._now() + self.step_timeout; self._ck0()
        elif ex.command == "NO":
            if self.state in (CTRL, DATA) and ex.token == self._token: self._fail(f"{self.peer[0]}: invitation refused (NO)")
        elif ex.command == "BY":
            if self.state != DOWN: self._cycle = []; self._fail(f"{self.peer[0]}: peer said BY")
        elif ex.command == "CK" and len(data) >= 36:
            ssrc, count = struct.unpack(">IB", data[4:9]); t1, t2, t3 = struct.unpack(">QQQ", data[12:36])
            now_u = nm.timestamp_units(time.monotonic() - self._t0)
            if count == 1 and self.state in (SYNC, UP):         # our CK0 answered: close with CK2
                ck2 = nm.APPLEMIDI_SIGNATURE + b"CK" + struct.pack(">IBxxx", self.ssrc, 2) + struct.pack(">QQQ", t1, t2, now_u)
                self._tx(self._dat, ck2, (self.peer[0], self.peer[1] + 1))
                self.offset_us = ((t2 - (t1 + now_u) // 2)) * 100
                self._ck_out = 0; self._alive = self._now()          # OK/BY/refresh answers deliberately do NOT count: a peer that
                if self.state == SYNC:                                # answers INs but not CKs must still be declared silent
                    self.connects += 1; self._cycle = []; self._backoff = self.backoff_min
                    self._ck_sent = self._alive = self._now(); self._refresh_at = self._now() + (self.refresh_s or 0)
                    self.log(f"netbridge: connected to {self.peer[0]}:{self.peer[1]}"); self._set(UP)
            elif count == 0 and self.state in (SYNC, UP):       # peer-initiated sync: answer
                reply = nm.APPLEMIDI_SIGNATURE + b"CK" + struct.pack(">IBxxx", self.ssrc, 1) + struct.pack(">QQQ", t1, now_u, 0)
                self._tx(self._dat, reply, addr)
