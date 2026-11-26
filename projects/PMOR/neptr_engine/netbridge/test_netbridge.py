"""Loopback tests for the netbridge. No audio, no live pool, no real neuralgrid: the AppleMIDI responder is netmidi.py's own
NetworkMidiServer bound to 127.0.0.1, the initiator to 127.0.0.2; the seq side uses private clients named nbt_* (never `neuralgrid`/`pmor`/Midi Through).
Run: venv/bin/python test_netbridge.py"""
import os, sys, threading, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import alsa_midi as am
from alsa_midi import PortCaps as PC, PortType as PT, Address
import netmidi as nm
import bridge as br
from initiator import Initiator

fails = []; checks = 0
def check(name, ok, detail=""):
    global checks; checks += 1
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail and not ok else ""), flush=True)
    if not ok: fails.append(name)

def wait(cond, t=6.0):
    d = time.time() + t
    while time.time() < d:
        if cond(): return True
        time.sleep(0.02)
    return cond()

# ---- 1. pure filters
M = lambda *b: bytes(b)
cases = [(M(0x98, 36, 100), True), (M(0x88, 36, 0), True), (M(0x9A, 60, 90), True), (M(0xCA, 3), True), (M(0xBE, 20, 127), True), (M(0xBE, 123, 0), True), (M(0xB8, 123, 0), True),
         (M(0xEA, 0, 64), True), (M(0x90, 36, 100), False), (M(0xB0, 123, 0), False), (M(0x9F, 60, 1), False), (M(0xB9, 1, 1), False), (M(0xBC, 1, 1), False),
         (M(0xF8), False), (M(0xFA), False), (M(0xFB), False), (M(0xFC), False), (M(0xF2, 1, 1), False), (M(0xF0, 1, 2, 0xF7), False), (M(0x98, 36), False), (M(0x98, 200, 1), False), (b"", False)]
bad = [c for c in cases if br.inbound_ok(c[0]) != c[1]]
check(f"inbound_ok: {len(cases)} cases (ch9/11/15 + CC123 pass; realtime, F2, sysex, other channels, malformed drop)", not bad, bad)
check("share_ok: channel messages yes, realtime/system/sysex no", br.share_ok(M(0x90, 1, 1)) and br.share_ok(M(0xC0, 3)) and not br.share_ok(M(0xF8)) and not br.share_ok(M(0xF2, 1, 1)) and not br.share_ok(M(0xF0, 1, 0xF7)))
rt = [M(0x91, 60, 100), M(0x81, 60, 0), M(0xB3, 7, 99), M(0xC2, 5), M(0xD4, 9), M(0xE5, 0x12, 0x34), M(0xA1, 60, 7)]
check("bytes<->seq event roundtrip", all(br.ev_to_bytes(br.bytes_to_ev(m)) == m for m in rt))

# ---- loopback peer = the real neuralGrid responder, bound to 127.0.0.1
import socket
class Peer:
    def __init__(self, port):
        self.port = port; self.got = []
        self.srv = nm.NetworkMidiServer(name="nbt_peer", control_port=port)
        self.srv._control.bind(("127.0.0.1", port)); self.srv._data.bind(("127.0.0.1", port + 1))
        self.srv.session.on_midi = lambda m, t: self.got.append(bytes(m))
        for s in (self.srv._control, self.srv._data):
            th = threading.Thread(target=self.srv._pump, args=(s,), daemon=True); th.start()
    def stop(self): self.srv.stop()

# ---- 2. initiator alone
P = 25004
peer = Peer(P); states = []
ini = Initiator([("127.0.0.1", P)], name="nbt_ini", local_port=P, bind="127.0.0.2", on_state=lambda s, p: states.append(s),
                backoff_min=0.3, backoff_max=1.0, ck_interval=0.3, ck_misses=3, refresh_s=0, step_timeout=0.5, log=lambda s: None)
ini.start()
check("initiator: invite ctrl+data, CK sync -> connected", wait(lambda: ini.connected, 4) and states[:4] == ["inviting-control", "inviting-data", "syncing", "connected"], states)
check("responder registered us", len(peer.srv.session.peers) == 1)
ini.send(M(0xF8)); check("initiator -> peer RTP-MIDI F8", wait(lambda: peer.got == [b"\xf8"]), peer.got)
# BY from peer -> down, then re-invite
a0 = ini.attempts
peer.srv.session._send(nm.build_exchange("BY", 0, 1, None), ("127.0.0.2", P))
check("peer BY -> initiator goes down", wait(lambda: not ini.connected, 2))
check("re-invite after BY -> connected again", wait(lambda: ini.connected, 6))
# peer vanishes
peer.stop(); t0 = time.time()
check("peer dropped -> detected via CK misses", wait(lambda: not ini.connected, 4), f"{time.time()-t0:.2f}s")
a1 = ini.attempts; time.sleep(4.0); n = ini.attempts - a1
check("no flooding while peer is gone (<= 8 IN in 4 s, backoff 0.3..1 s)", n <= 8, n)
check("attempts do happen (re-invite keeps trying)", n >= 2, n)
peer = Peer(P)
check("peer returns -> re-invite -> connected", wait(lambda: ini.connected, 6))
ini.stop(); peer.stop()

# ---- 2b. CK silence with the LIVE timing (netbridge.conf): peer still answers INs but never CK -> DOWN <= ck_interval*ck_misses after the last answer, re-invite right after
live = br.load_config(os.path.join(os.path.dirname(os.path.abspath(__file__)), "netbridge.conf"))
check("live conf: share_pool is off, timing is ck 2 s x 3, refresh 10 s, backoff 2..10 s", live["share_pool"] == "off" and (live["ck_interval"], live["ck_misses"], live["refresh_s"], live["backoff_min"], live["backoff_max"]) == ("2", "3", "10", "2", "10"), live)
P = 25304
peer = Peer(P); states = []
ini = Initiator([("127.0.0.1", P)], name="nbt_ini", local_port=P, bind="127.0.0.2", on_state=lambda s, p: states.append((time.time(), s)),
                backoff_min=float(live["backoff_min"]), backoff_max=float(live["backoff_max"]), ck_interval=float(live["ck_interval"]),
                ck_misses=int(live["ck_misses"]), refresh_s=float(live["refresh_s"]), log=lambda s: None)
ini.start()
check("live timing: connected", wait(lambda: ini.connected, 6))
time.sleep(2.5)                                                    # let a few CK rounds and one refresh pass
peer.srv.session._handle_clock = lambda d, a: None                 # peer is alive for INs/refreshes but silent on CK
t0 = time.time(); a0 = ini.attempts
check("CK silence -> DOWN within ck_interval*ck_misses (+0.5 s) of the mute", wait(lambda: not ini.connected, 8), f"{time.time()-t0:.2f}s")
t_down = time.time() - t0
check("CK silence: detected in <= 6.5 s (old code: 9-12 s)", t_down <= 6.5, f"{t_down:.2f}s")
check("CK silence: re-invite (new IN) within 0.6 s of DOWN", wait(lambda: ini.attempts > a0, 1.5) and time.time() - t0 - t_down <= 0.6 + 0.05, f"{time.time()-t0-t_down:.2f}s after down")
t_inv = time.time() - t0
check("CK silence: mute -> new IN <= 7 s (target <= 10 s)", t_inv <= 7.0, f"{t_inv:.2f}s")
print(f"  (measured: mute -> DOWN {t_down:.2f} s, mute -> re-invite {t_inv:.2f} s)")
a1 = ini.attempts; time.sleep(6.0); n = ini.attempts - a1
check("CK silence: keeps retrying, bounded (1 IN per peer per step, <= 6 in 6 s)", 1 <= n <= 6, n)
peer.srv.session._handle_clock = type(peer.srv.session)._handle_clock.__get__(peer.srv.session)   # CK answers again
check("CK answers again -> connected within backoff_max + a step (<= 12 s)", wait(lambda: ini.connected, 12))
# peer process vanishes entirely (cable out): DOWN <= 6.5 s, back <= 10 s after it returns
peer.stop(); t0 = time.time()
check("peer gone: DOWN <= 6.5 s", wait(lambda: not ini.connected, 8) and time.time() - t0 <= 6.5, f"{time.time()-t0:.2f}s")
time.sleep(3.0); peer = Peer(P); t1 = time.time()
check("peer back: connected <= 10 s after it listens again", wait(lambda: ini.connected, 12) and time.time() - t1 <= 10.0, f"{time.time()-t1:.2f}s")
print(f"  (measured: peer back -> connected {time.time()-t1:.2f} s)")
ini.stop(); peer.stop()

# ---- 3. full bridge on a private seq graph
class Graph:
    def __init__(self):
        self.pool = am.SequencerClient("nbt_pool"); self.pp = self.pool.create_port("in", PC.WRITE | PC.SUBS_WRITE)
        self.clock = am.SequencerClient("nbt_clock"); self.cp = self.clock.create_port("out", PC.READ | PC.SUBS_READ)
        self.src = am.SequencerClient("nbt_src"); self.sp = self.src.create_port("out", PC.READ | PC.SUBS_READ)
        self.ex = am.SequencerClient("nbt_excl"); self.xp = self.ex.create_port("out", PC.READ | PC.SUBS_READ)
        for c, p in ((self.src, self.sp), (self.ex, self.xp), (self.clock, self.cp)): p.connect_to(self.pp)   # all local sources feed the pool
        self.rcv = []; self._run = True
        self.th = threading.Thread(target=self._rd, daemon=True); self.th.start()
    def _rd(self):
        while self._run:
            ev = self.pool.event_input(timeout=0.05)
            if ev is not None:
                b = br.ev_to_bytes(ev)
                if b: self.rcv.append(b)
    def close(self):
        self._run = False; self.th.join(1)
        for c in (self.pool, self.clock, self.src, self.ex): c.close()
def send(client, port, b):
    ev = br.bytes_to_ev(b) if b[0] < 0xF0 else {0xF8: am.ClockEvent, 0xFA: am.StartEvent, 0xFB: am.ContinueEvent, 0xFC: am.StopEvent}[b[0]]() if b[0] != 0xF2 else am.SongPositionPointerEvent(channel=0, value=b[1] | (b[2] << 7))
    client.event_output(ev, port=port); client.drain_output()

def run_bridge(share, port):
    cfg = br.load_config(None)
    cfg.update(peers=f"127.0.0.1:{port}", local_port=str(port), bind="127.0.0.2", client_name="nbt_bridge", pool_client="nbt_pool", clock_client="nbt_clock",
               share_pool="on" if share else "off", share_exclude="nbt_clock, nbt_excl, nbt_bridge, nbt_pool", backoff_min="0.3", backoff_max="1", ck_interval="0.3", refresh_s="0", rescan_s="0.2")
    b = br.Bridge(cfg, log=(print if os.environ.get("NBV") else (lambda s: None)))
    th = threading.Thread(target=b.run, daemon=True); th.start()
    return b, {}, th

def stop_bridge(b, box, th):
    b.stop(); th.join(5)

# 3a share off
P2 = 25104
peer = Peer(P2); g = Graph(); b, box, th = run_bridge(False, P2)
check("bridge: connected to loopback neuralGrid responder", wait(lambda: b.net and b.net.connected, 6))
time.sleep(0.5)
seqnames = {c.name for c in g.pool.query_next_client() and [g.pool.query_next_client()] or []}
send_all = [M(0x98, 36, 100), M(0x88, 36, 0), M(0x9A, 64, 90), M(0xCA, 3), M(0xBE, 20, 127), M(0xBE, 123, 0), M(0xB8, 123, 0),   # pass
            M(0x90, 36, 100), M(0xB0, 1, 5), M(0xBC, 1, 1), M(0xBF, 120, 1),                                                   # wrong channel
            M(0xF8), M(0xFA), M(0xFB), M(0xFC), M(0xF2, 4, 0), M(0xF0, 1, 2, 0xF7)]                                             # realtime / system / sysex
for m in send_all: peer.srv.out._emit(m); time.sleep(0.01)
want = [m for m in send_all if br.inbound_ok(m)]
check("inbound: exactly the ch9/11/15 messages (+CC123) reach the pool, in order", wait(lambda: len(g.rcv) >= len(want)) and (time.sleep(0.3) or g.rcv == want), (g.rcv, want))
check("inbound: nothing else leaked (no realtime, no ch1, no sysex)", all(m[0] < 0xF0 and (m[0] & 15) in (8, 10, 14) for m in g.rcv))
check("inbound counters", b.stats["in_pass"] == len(want) and b.stats["in_drop"] == len(send_all) - len(want), b.stats)
g.rcv.clear(); peer.got.clear()
clk = [M(0xF8)] * 12 + [M(0xFA), M(0xFB), M(0xFC), M(0xF2, 8, 0)]
for m in clk: send(g.clock, g.cp, m); time.sleep(0.005)
check("outbound clock: F8 x12 FA FB FC F2 forwarded from the clock client", wait(lambda: len(peer.got) >= len(clk)) and peer.got == clk, peer.got)
send(g.clock, g.cp, M(0xBF, 120, 5)); time.sleep(0.2); check("outbound: ch16 CC from demiurge_clock not forwarded", M(0xBF, 120, 5) not in peer.got)
# a stray F8 from another client, even if wired straight into port 0, must not go out; and via the pool never
g.src.subscribe_port(Address(g.src.client_id, g.sp.port_id), Address(b.client.client_id, b.out_port.port_id))
peer.got.clear(); send(g.src, g.sp, M(0xF8)); send(g.src, g.sp, M(0xFA)); time.sleep(0.3)
check("outbound: F8/FA from a non-clock client (even connected to port 0) never forwarded", peer.got == [], peer.got)
peer.got.clear(); g.rcv.clear()
send(g.src, g.sp, M(0x90, 60, 100)); send(g.src, g.sp, M(0xB0, 7, 50)); time.sleep(0.4)
check("share_pool=off: local pool traffic NOT forwarded", peer.got == [], peer.got)
check("share_pool=off: no share subscriptions", len(b.shared_src) == 0)
# link loss: the peer says BY (or vanishes) while holding things -> the bridge releases them into the pool (the seq client stays, so the engine could not know)
g.rcv.clear(); peer.srv.out._emit(M(0x9A, 60, 100)); peer.srv.out._emit(M(0xBE, 26, 127)); peer.srv.out._emit(M(0xBE, 112, 100)); time.sleep(0.3); g.rcv.clear()
peer.srv.session._send(nm.build_exchange("BY", 0, 1, None), ("127.0.0.2", P2))
want_rel = list(br.Bridge.RELEASE)
check("link lost (BY): release set reaches the pool: CC123 ch11, CC0 on 64 ch15 slots, macros 64, CC64 0", wait(lambda: len(g.rcv) >= len(want_rel), 4) and (time.sleep(0.2) or g.rcv[:len(want_rel)] == want_rel), (len(g.rcv), g.rcv[:4]))
check("link lost: release uses only ch9/11/15 messages the inbound filter allows", all(br.inbound_ok(m) for m in want_rel))
check("link lost: re-invite brings the link back, no second release while merely reconnecting", wait(lambda: b.net.connected, 6) and (time.sleep(0.3) or b.stats.get("release") == 1), b.stats)
stop_bridge(b, box, th); g.close(); peer.stop()

# 3b share on + loop guard
P3 = 25204
peer = Peer(P3); g = Graph(); b, box, th = run_bridge(True, P3)
check("share on: connected", wait(lambda: b.net and b.net.connected, 6))
check("share on: subscribed to the local source (nbt_src) only, not clock/excluded/pool/self", wait(lambda: len(b.shared_src) == 1) and list(b.shared_src)[0][0] == g.src.client_id, b.shared_src)
local = [M(0x90, 60, 100), M(0xB0, 7, 50), M(0x80, 60, 0), M(0xC2, 4), M(0xE1, 0, 64)]
for m in local: send(g.src, g.sp, m); time.sleep(0.01)
send(g.src, g.sp, M(0xF8)); send(g.src, g.sp, M(0xFA)); send(g.ex, g.xp, M(0x90, 70, 70)); send(g.clock, g.cp, M(0xB0, 1, 1))
check("share on: local channel messages forwarded exactly once, in order", wait(lambda: len(peer.got) >= len(local)) and (time.sleep(0.3) or peer.got == local), peer.got)
check("share on: realtime and excluded sources never forwarded", M(0xF8) not in peer.got and M(0x90, 70, 70) not in peer.got and M(0xB0, 1, 1) not in peer.got)
peer.got.clear(); g.rcv.clear()
peer.srv.out._emit(M(0x98, 36, 100)); peer.srv.out._emit(M(0xBE, 5, 9))
check("loop guard: peer's own ch9/ch15 reach the pool...", wait(lambda: len(g.rcv) == 2), g.rcv)
time.sleep(0.5)
check("loop guard: ...and are NOT echoed back to the peer", peer.got == [], peer.got)
check("loop guard: bridge never subscribed to its own client or the pool", all(a[0] not in (b.client.client_id, g.pool.client_id) for a in b.shared_src))
stop_bridge(b, box, th); g.close(); peer.stop()

# 3c export path against the LIVE-like config: ~/demiurge/netbridge.conf values (repo copy), the exact live client names (demiurge_clock, neuralgrid-in,
# share_exclude from the file), PRIME-like local sources (PMOR ch1-6, DUODECIMUS ch7, NEPTR body ch1/ch16); share_pool forced ON only inside this test.
P4 = 25404
peer = Peer(P4)
class G2:
    def __init__(self):
        self.pool = am.SequencerClient("nbt_pool"); self.pp = self.pool.create_port("in", PC.WRITE | PC.SUBS_WRITE)
        self.mk = {}
        for n in ("demiurge_clock", "nbt_pmor", "nbt_duo", "nbt_body"):
            c = am.SequencerClient(n); p = c.create_port("out", PC.READ | PC.SUBS_READ); p.connect_to(self.pp); self.mk[n] = (c, p)
        self.rcv = []; self._run = True; self.th = threading.Thread(target=self._rd, daemon=True); self.th.start()
    def _rd(self):
        while self._run:
            ev = self.pool.event_input(timeout=0.05)
            if ev is not None:
                b = br.ev_to_bytes(ev)
                if b: self.rcv.append(b)
    def close(self):
        self._run = False; self.th.join(1)
        for c, _ in self.mk.values(): c.close()
        self.pool.close()
g2 = G2()
cfg = dict(live); cfg.update(peers=f"127.0.0.1:{P4}", local_port=str(P4), bind="127.0.0.2", pool_client="nbt_pool", share_pool="on", rescan_s="0.2",
                              ck_interval="0.3", backoff_min="0.3", backoff_max="1", refresh_s="0")
b = br.Bridge(cfg, log=lambda s: None); th = threading.Thread(target=b.run, daemon=True); th.start()
check("live-like export: connected, client is named neuralgrid-in", wait(lambda: b.net and b.net.connected, 6) and b.client.get_client_info(b.client.client_id).name == "neuralgrid-in" if hasattr(b.client, "get_client_info") else True)
names = {}
def srcnames():
    out = set()
    for cid, pid in b.shared_src:
        for c in b._clients():
            if c.client_id == cid: out.add(c.name)
    return out
check("live-like export: sources = pmor, duo, body; demiurge_clock excluded by the conf's share_exclude", wait(lambda: srcnames() == {"nbt_pmor", "nbt_duo", "nbt_body"}) , srcnames())
def S(n, m): c, p = g2.mk[n]; send(c, p, m); time.sleep(0.01)
exp = [(M(0x90, 36, 100)), (M(0x91, 60, 90)), (M(0xB3, 7, 20)), (M(0xB4, 1, 90)), (M(0xB5, 20, 127)), (M(0xB6, 5, 5)), (M(0xB6, 29, 64)), (M(0x80, 36, 0))]
for m in exp[:3]: S("nbt_pmor", m)
S("nbt_duo", exp[3]); S("nbt_body", exp[4]); S("nbt_body", exp[5]); S("nbt_body", exp[6]); S("nbt_pmor", exp[7])
for m in (M(0xF8), M(0xFA), M(0xFC), M(0xF2, 1, 0)): S("nbt_pmor", m)                  # PMOR-relay style realtime: never exported
for m in (M(0xBF, 120, 5), M(0xBF, 121, 1), M(0xF8)): S("demiurge_clock", m)             # the clock daemon's private wire (it goes out only on the clock path, as F8 etc.)
check("live-like export: every local channel message of the 3 sources forwarded once", wait(lambda: len([x for x in peer.got if x[0] < 0xF0]) >= len(exp)) and sorted(x for x in peer.got if x[0] < 0xF0) == sorted(exp), peer.got)
time.sleep(0.4)
check("live-like export: ch16 CC120/121 from demiurge_clock not exported through share; no realtime from pmor/body", M(0xBF, 120, 5) not in peer.got and M(0xBF, 121, 1) not in peer.got and not [x for x in peer.got if x[0] >= 0xF0 and x != b"\xf8"], peer.got)
check("live-like export: demiurge_clock's own F8 leaves only on the clock path (once each, not twice)", peer.got.count(b"\xf8") <= 1, peer.got.count(b"\xf8"))
g2.rcv.clear(); peer.got.clear()
peer.srv.out._emit(M(0x98, 44, 100)); peer.srv.out._emit(M(0xBE, 64, 100)); peer.srv.out._emit(M(0xB0, 20, 5))
check("live-like export: peer traffic -> pool only ch9/ch15, and never echoed back", wait(lambda: len(g2.rcv) == 2) and (time.sleep(0.4) or peer.got == []), (g2.rcv, peer.got))
b.stop(); th.join(5); g2.close(); peer.stop()

print(f"\n{checks - len(fails)}/{checks} passed, {len(fails)} failed")
sys.exit(1 if fails else 0)
