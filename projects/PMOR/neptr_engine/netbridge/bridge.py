"""neptr-netbridge: PRIME <-> neuralgrid MIDI over AppleMIDI, wired into the Demiurge ALSA-seq graph.

  inbound  (neuralgrid -> pool): ch9/ch11/ch15 channel messages only (+CC123 on them) -> seq client `neuralgrid-in` port 0 -> Midi Through 14:0.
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

ALLOWED_CH = (8, 10, 14)                       # ch9, ch11, ch15 (0-based)
RT_OUT = (0xF8, 0xFA, 0xFB, 0xFC, 0xF2)

DEFAULTS = {
    "peers": "192.168.8.190:5004, 100.85.249.105:5004",
    "local_port": "5004", "bind": "0.0.0.0", "session_name": "PRIME-neptr",
    "client_name": "neuralgrid-in", "pool_client": "Midi Through", "clock_client": "demiurge_clock",
    "share_pool": "off", "share_exclude": "demiurge_clock, neuralgrid-in, Midi Through, System",
    "backoff_min": "2", "backoff_max": "10", "ck_interval": "2", "ck_misses": "3", "refresh_s": "10",
    "rescan_s": "2",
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
        clk = self._find(self.cfg["clock_client"])
        self.clock_id = clk.client_id if clk else None
        if clk:                                              # demiurge_clock:* -> neuralgrid-in:0 directly (never via the pool)
            for p in self._ports(clk.client_id):
                if p.capability & PortCaps.READ and p.capability & PortCaps.SUBS_READ:
                    self._sub(Address(clk.client_id, p.port_id), Address(me, self.out_port.port_id))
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
    # On a real UP -> DOWN edge the bridge injects the same release the peer sends on (re)connect: CC123 on ch11/ch9, CC0 on ch15 slots 0-63, macros CC112-115 = 64 (neutral), CC64 = 0.
    RELEASE = ([bytes([0xBA, 123, 0]), bytes([0xB8, 123, 0])] + [bytes([0xBE, s, 0]) for s in range(64)] + [bytes([0xBE, c, 64]) for c in range(112, 116)] + [bytes([0xBE, 64, 0])])

    def _net_state(self, st: str, peer) -> None:               # net thread
        if st == "connected": self._was_up = True
        elif st == "down" and getattr(self, "_was_up", False):
            self._was_up = False; self.stats["release"] = self.stats.get("release", 0) + 1
            self.log("netbridge: link lost: releasing neuralgrid's held notes/FX/macros")
            for m in self.RELEASE: self._net_midi(m)

    # -- events
    def on_net_midi(self, m: bytes) -> None:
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
        try: self.client.event_output(bytes_to_ev(m), port=self.out_port); self.client.drain_output()   # event_output_direct alone does not flush in alsa-midi 1.0.4
        except am.ALSAError as e: self.stats["out_err"] = self.stats.get("out_err", 0) + 1; self.log(f"netbridge: output: {e} (a subscriber left mid-drain; event dropped)")

    def on_seq_event(self, ev) -> None:
        dst_port = getattr(ev, "dest", None).port_id if getattr(ev, "dest", None) is not None else -1
        src = ev.source
        b = ev_to_bytes(ev)
        if b is None: return
        if dst_port == self.share_port.port_id:
            if not self.share or (src.client_id, src.port_id) not in self.shared_src or src.client_id in (self.client.client_id, self.pool_id) or not share_ok(b):
                self.stats["share_rej"] += 1; return
            if self.net and self.net.send(b): self.stats["share_out"] += 1
            return
        if b[0] in RT_OUT and src.client_id == getattr(self, "clock_id", None):
            if self.net and self.net.send(b): self.stats["clock_out"] += 1
        else:
            self.stats["clock_rej"] += 1                     # port 0 accepts the demiurge_clock client's realtime and nothing else

    def run(self) -> None:
        """Single thread owns the seq handle: poll(seq fd, wake pipe), drain inbound events, drain the net->seq queue, rescan on a timer.
        (alsa-midi's asyncio client lost events here; the sync client + poll is exact and simple.)"""
        cfg = self.cfg
        self.client = am.SequencerClient(cfg["client_name"])
        self.out_port = self.client.create_port("out", PortCaps.READ | PortCaps.SUBS_READ | PortCaps.WRITE | PortCaps.SUBS_WRITE, PortType.MIDI_GENERIC | PortType.APPLICATION)
        self.share_port = self.client.create_port("share", PortCaps.WRITE | PortCaps.SUBS_WRITE, PortType.MIDI_GENERIC | PortType.APPLICATION)
        self.clock_id = self.pool_id = None
        self.wake_r, self.wake_w = os.pipe(); os.set_blocking(self.wake_r, False)
        self.net = Initiator(parse_peers(cfg["peers"]), name=cfg["session_name"], local_port=int(cfg["local_port"]), bind=cfg["bind"],
                             on_midi=self._net_midi, on_state=self._net_state, log=self.log,
                             backoff_min=float(cfg["backoff_min"]), backoff_max=float(cfg["backoff_max"]), ck_interval=float(cfg["ck_interval"]),
                             ck_misses=int(cfg["ck_misses"]), refresh_s=float(cfg["refresh_s"]))
        self.rescan(); self.net.start()
        if threading.current_thread() is threading.main_thread():
            for s in (signal.SIGINT, signal.SIGTERM): signal.signal(s, lambda *_: self.stop())
        rescan_s = float(cfg["rescan_s"]); nxt = time.monotonic() + rescan_s
        ignore = (am.ClientStartEvent, am.ClientExitEvent, am.PortStartEvent, am.PortExitEvent, am.PortSubscribedEvent, am.PortUnsubscribedEvent, am.ClientChangeEvent, am.PortChangeEvent)
        fds = [self.client._fd, self.wake_r]
        while not self._stop.is_set():
            select.select(fds, [], [], max(0.0, min(0.25, nxt - time.monotonic())))
            try: os.read(self.wake_r, 4096)
            except (BlockingIOError, OSError): pass
            while True:                                       # inbound from the net
                try: m = self.inq.get_nowait()
                except queue.Empty: break
                self.on_net_midi(m)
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
