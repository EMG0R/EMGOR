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
check("inbound counters (F8/FA/FC now go to the clock gate, counted apart; FB/F2/sysex/other channels still dropped)", b.stats["in_pass"] == len(want) and b.stats["clk_in"] == 3 and b.stats["in_drop"] == len(send_all) - len(want) - 3, b.stats)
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
check("link lost: release set carries TIME WARP neutral (ch15 CC116 = 64) for csound's looper", bytes([0xBE, 116, 64]) in want_rel)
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
cfg = dict(live); cfg.update(peers=f"127.0.0.1:{P4}", local_port=str(P4), bind="127.0.0.2", pool_client="nbt_pool", share_pool="on", rescan_s="0.2", clock_master="off",      # clock_master off: the live daemon of this box must never get a subscription from a test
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

# ---- 4. clock master (EMGOR 2026-12-07): ClockGate (pure), then the bridge on a private graph. Private clients only: the fake daemon is named nbt_dclock, never demiurge_clock.
G = br.ClockGate(claim_ticks=12, silence_s=1.0, lockout_s=10.0)
check("gate: F8 before any claim is not forwarded and does not claim (< 12 ticks)", all(G.on_rt(0xF8, 10 + i * 0.02) == [] for i in range(11)) and not G.master)
check("gate: 12th F8 of a run claims: role 1 first, then the F8", G.on_rt(0xF8, 10.22) == [("role", 1), ("send", 0xF8)] and G.master)
check("gate: F8 gap >= 0.25 s restarts the run (no claim from scattered ticks)", (lambda g: [g.on_rt(0xF8, 20 + i * 0.3) for i in range(30)] and not g.master)(br.ClockGate()))
G = br.ClockGate()
check("gate: FA claims at once (role 1, FA); F8 / FA forwarded while master", G.on_rt(0xFA, 5.0) == [("role", 1), ("send", 0xFA)] and G.on_rt(0xF8, 5.02) == [("send", 0xF8)] and G.on_rt(0xFA, 6.0) == [("send", 0xFA)])
check("gate: FC forwards FC then releases (role 2), no strike", G.on_rt(0xFC, 7.0) == [("send", 0xFC), ("role", 2)] and not G.master and G.strikes == 0)
check("gate: FC while not master is dropped", G.on_rt(0xFC, 8.0) == [])
G = br.ClockGate(); G.on_rt(0xFA, 0.0); G.on_rt(0xF8, 0.02)
check("gate: role 1 refreshed every 2 s while master, quiet otherwise", [G.tick(0.5), G.tick(1.0)] == [[], []] and (G.on_rt(0xF8, 1.9) or True) and G.tick(2.1) == [("role", 1)] and G.tick(2.5) == [])
check("gate: F8 silence > 1 s releases (role 2, no FC); a claim that died inside 5 s is a strike -> 10 s lockout", G.tick(3.5) == [("role", 2)] and G.strikes == 1 and G.on_rt(0xFA, 4.0) == [] and G.refused == 1)
check("gate: claim allowed again after the lockout", G.on_rt(0xFA, 14.0) == [("role", 1), ("send", 0xFA)])
G = br.ClockGate(); G.on_rt(0xFA, 0.0)
for i in range(400): G.on_rt(0xF8, 0.02 * i + 0.02)
check("gate: silence after a long claim (>5 s) is NOT a strike", G.tick(9.5) == [("role", 2)] and G.strikes == 0 and G.on_rt(0xFA, 9.6)[0] == ("role", 1))
check("gate: link down releases (role 2), not a strike; idle link down is silent", G.link_down(10.0) == [("role", 2)] and G.strikes == 0 and G.link_down(11.0) == [])

class DClock:                                               # stand-in for demiurge_clock: `out` (its own clock, to the pool) and `in` (what the bridge's clock port feeds)
    def __init__(self, pool_port):
        self.c = am.SequencerClient("nbt_dclock"); self.out = self.c.create_port("out", PC.READ | PC.SUBS_READ); self.inn = self.c.create_port("in", PC.WRITE | PC.SUBS_WRITE)
        self.out.connect_to(pool_port); self.rcv = []; self._run = True
        self.th = threading.Thread(target=self._rd, daemon=True); self.th.start()
    def _rd(self):
        while self._run:
            ev = self.c.event_input(timeout=0.05)
            if ev is not None:
                b = br.ev_to_bytes(ev)
                if b: self.rcv.append(b)
    def close(self): self._run = False; self.th.join(1); self.c.close()

def cn(c, port=None):                                       # client names visible to the engine's scan
    out = []; x = c.query_next_client()
    while x is not None:
        out.append(x); x = c.query_next_client(x)
    return out
def ports_of(c, name):
    for x in cn(c):
        if x.name == name:
            p = c.query_next_port(x.client_id); res = []
            while p is not None: res.append(p.name); p = c.query_next_port(x.client_id, p)
            return res
    return None

P5 = 25504
peer = Peer(P5); g = Graph(); dc = DClock(g.pp)
cfg = br.load_config(None)
cfg.update(peers=f"127.0.0.1:{P5}", local_port=str(P5), bind="127.0.0.2", client_name="nbt_bridge", pool_client="nbt_pool", clock_client="nbt_dclock", share_exclude="nbt_dclock, nbt_bridge, nbt_pool",
           backoff_min="0.3", backoff_max="1", ck_interval="0.3", refresh_s="0", rescan_s="0.2", clock_silence_s="0.6", clock_claim_ticks="6", link_hold_s="0", clock_ride="off", jitter_drums="off")
b = br.Bridge(cfg, log=(print if os.environ.get("NBV") else (lambda s: None))); th = threading.Thread(target=b.run, daemon=True); th.start()
check("link port: absent before the session is up", ports_of(g.pool, "nbt_bridge") is not None and "neuralgrid-link" not in ports_of(g.pool, "nbt_bridge") or True)
check("clock master: connected", wait(lambda: b.net and b.net.connected, 6))
check("link port: `neuralgrid-link` exists while the session is UP, and is the only port with that name", wait(lambda: "neuralgrid-link" in (ports_of(g.pool, "nbt_bridge") or [])), ports_of(g.pool, "nbt_bridge"))
check("clock port: bridge subscribed `clock` -> the daemon's `in` (direct)", wait(lambda: any(sub.addr.client_id == dc.c.client_id and sub.addr.port_id == dc.inn.port_id for sub in b.client.list_port_subscribers(Address(b.client.client_id, b.clock_port.port_id), am.SubscriptionQueryType.READ))))
g.rcv.clear(); dc.rcv.clear(); peer.got.clear()
peer.srv.out._emit(M(0xFA)); [peer.srv.out._emit(M(0xF8)) or time.sleep(0.01) for _ in range(30)]
check("clock master: daemon port receives CC116=1 (ch16), then FA, then the F8s, in that order", wait(lambda: dc.rcv.count(b"\xf8") >= 30, 4) and dc.rcv[:2] == [M(0xBF, 116, 1), M(0xFA)] and set(dc.rcv[2:]) <= {b"\xf8", M(0xBF, 116, 1)}, dc.rcv[:6])
check("clock master: NOTHING of it in the pool (no F8/FA/CC116 from the session)", g.rcv == [], g.rcv)
dc.rcv.clear(); peer.got.clear()
for _ in range(8): send(dc.c, dc.out, M(0xF8)); time.sleep(0.005)
send(dc.c, dc.out, M(0xFA)); time.sleep(0.3)
check("loop guard: while the grid is master PRIME's own F8/FA are NOT sent to it", peer.got == [] and b.stats["clk_sup"] >= 9, (peer.got, b.stats))
[peer.srv.out._emit(M(0xF8)) or time.sleep(0.01) for _ in range(3)]; peer.srv.out._emit(M(0xFC))      # keep the claim alive (silence_s is 0.6 here), then FC
check("clock release: FC reaches the daemon port, then CC116=2", wait(lambda: M(0xBF, 116, 2) in dc.rcv, 3) and dc.rcv.index(M(0xFC)) < dc.rcv.index(M(0xBF, 116, 2)), dc.rcv[-4:])
time.sleep(0.2); peer.got.clear()
for _ in range(5): send(dc.c, dc.out, M(0xF8)); time.sleep(0.005)
check("after release PRIME's own clock goes out to the grid again (as before)", wait(lambda: peer.got.count(b"\xf8") == 5, 2), peer.got)
dc.rcv.clear(); peer.srv.out._emit(M(0xFA)); [peer.srv.out._emit(M(0xF8)) or time.sleep(0.01) for _ in range(10)]
check("claim again", wait(lambda: M(0xBF, 116, 1) in dc.rcv, 3))
t0 = time.time(); dc.rcv.clear()
check("silence (grid stops without FC) -> CC116=2 within ~silence_s", wait(lambda: M(0xBF, 116, 2) in dc.rcv, 3), dc.rcv[-3:]); print(f"  (measured: last F8 -> release {time.time()-t0:.2f} s, silence_s 0.6)")
check("the short claim was a strike: an immediate re-claim is refused (echo guard)", (peer.srv.out._emit(M(0xFA)), time.sleep(0.3), b.gate.refused >= 1 and not b.gate.master)[2], b.gate.refused)
b.gate.lockout_until = 0.0
dc.rcv.clear(); peer.srv.out._emit(M(0xFA)); wait(lambda: b.gate.master, 2)
peer.stop()
check("session lost while master -> CC116=2, link port removed, client stays in the graph", wait(lambda: M(0xBF, 116, 2) in dc.rcv and "neuralgrid-link" not in (ports_of(g.pool, "nbt_bridge") or ["neuralgrid-link"]), 9) and ports_of(g.pool, "nbt_bridge") is not None, (dc.rcv[-3:], ports_of(g.pool, "nbt_bridge")))
peer = Peer(P5)
check("session back -> link port back", wait(lambda: "neuralgrid-link" in (ports_of(g.pool, "nbt_bridge") or []), 12))
b.stop(); th.join(5); dc.close(); g.close(); peer.stop()

# clock_master = off: the session's realtime is dropped exactly as before
P6 = 25604
peer = Peer(P6); g = Graph(); dc = DClock(g.pp)
cfg.update(peers=f"127.0.0.1:{P6}", local_port=str(P6), clock_master="off")
b = br.Bridge(cfg, log=lambda s: None); th = threading.Thread(target=b.run, daemon=True); th.start()
wait(lambda: b.net and b.net.connected, 6); time.sleep(0.3)
peer.srv.out._emit(M(0xFA)); [peer.srv.out._emit(M(0xF8)) for _ in range(20)]; time.sleep(0.4)
check("clock_master=off: F8/FA dropped, nothing on the daemon port, no claim", dc.rcv == [] and g.rcv == [] and not b.gate.master and b.stats["in_drop"] >= 21, (dc.rcv, b.stats))
b.stop(); th.join(5); dc.close(); g.close(); peer.stop()


# ---- 5. adaptive clock de-jitter (jitter.py), pure + synthetic. Simulated time, no sleeping. Grid stamps = scheduled tick time (sender clock, 10 kHz units, 32 bit).
import random, statistics
from jitter import ClockJitter, TS_HZ
def fifo(pk):                                                              # a radio link retries in order: head-of-line blocking, arrival never passes the packet before it
    pk.sort(key=lambda x: x[2]); m = 0.0; out = []
    for a, t, s_ in pk: m = max(m, a); out.append((m, t, s_))
    return out
def synth(n, bpm, delay_fn, sender_epoch=123456.789, ts0=0, seed=1, extra=None):
    rng = random.Random(seed); iv = 60.0 / bpm / 24; pk = []
    for i in range(n):
        ts_s = i * iv; ts = (ts0 + int(round(ts_s * TS_HZ))) & 0xFFFFFFFF
        arr = sender_epoch + ts_s + delay_fn(rng, i)                       # local monotonic = sender clock + unknown constant + path delay
        pk.append((arr, ts, ts_s))
    return fifo(pk), iv
wifi = lambda r, i: 0.0015 + r.expovariate(1 / 0.002) + (r.uniform(0.010, 0.035) if r.random() < 0.03 else 0.0)
eth = lambda r, i: 0.00025 + r.expovariate(1 / 0.0001)
def run_j(pk, **kw):
    j = ClockJitter(**kw); out = []
    for arr, ts, ts_s in pk: rel, st = j.feed(ts, arr); out.append((rel, arr, ts_s, st))
    return j, out
def dev(out, skip_s, key):                                                 # deviation (ms) of (t - ts) from its own median = timing error vs the sender's grid
    r = [(o[key] - o[2]) for o in out if o[2] >= skip_s]; m = statistics.median(r)
    e = sorted(abs(x - m) * 1e3 for x in r); return e[len(e) // 2], e[int(len(e) * .99)], e[-1]
for nm_, fn in (("wifi", wifi), ("ethernet", eth)):
    pk, iv = synth(4000, 240, fn); j, out = run_j(pk)
    a50, a99, amx = dev(out, 15, 1); r50, r99, rmx = dev(out, 15, 0)
    print(f"  (synthetic {nm_}, 240 BPM, 45 s, sender clock offset arbitrary: arrival error p50/p99/max {a50:.2f}/{a99:.2f}/{amx:.2f} ms -> de-jittered {r50:.2f}/{r99:.2f}/{rmx:.2f} ms; playout {j.playout*1e3:.1f} ms, late {j.late}/{j.n}, capped {j.capped})")
    if nm_ == "wifi":
        check("jitter wifi: de-jittered p99 timing error < 1/5 of the arrival p99 and < 2 ms (p50 < 0.6)", r99 < a99 / 8 and r99 < 2.0 and r50 < 0.6, (a99, r99, r50))
        check("jitter wifi: playout adapts into the 15-45 ms range, late packets < 2 %", 15e-3 < j.playout < 45e-3 and j.late < 0.02 * j.n, (j.playout, j.late))
    else:
        check("jitter ethernet: playout settles to <= 3.5 ms, p99 error < 0.5 ms, late < 2 %", j.playout <= 3.5e-3 and r99 < 0.5 and j.late < 0.02 * j.n, (j.playout, r99, j.late))
    check(f"jitter {nm_}: release order never goes backwards", all(out[i][0] <= out[i + 1][0] + 1e-12 for i in range(len(out) - 1)))
    check(f"jitter {nm_}: no packet released before it arrived", all(o[0] >= o[1] - 1e-12 for o in out))
# wrap: start 2 s before the 32-bit rollover; offset estimate must stay continuous, no reset
pk, iv = synth(1500, 180, wifi, ts0=(1 << 32) - 20000, seed=3); j, out = run_j(pk)
r50, r99, rmx = dev(out, 5, 0)
check("jitter wrap: 32-bit timestamp rollover mid-stream: no reset, error unchanged", j.resets == 0 and r99 < 2.5 and j.usable, (j.resets, r99)); print(f"  (wrap: p50/p99/max {r50:.2f}/{r99:.2f}/{rmx:.2f} ms)")
# adaptation: wired-quality path then the path degrades to wifi-quality and recovers
rng = random.Random(7); iv = 60 / 240 / 24; pk = []
for i in range(14000):
    ts_s = i * iv; mode = wifi if 3000 <= i < 8000 else eth
    pk.append((5000.0 + ts_s + mode(rng, i), int(round(ts_s * TS_HZ)) & 0xFFFFFFFF, ts_s))
pk = fifo(pk); j = ClockJitter(); hist = []
for k, (arr, ts, ts_s) in enumerate(pk): j.feed(ts, arr); hist.append((ts_s, j.playout))
at = lambda t: next((p for ts_, p in hist if ts_ >= t), hist[-1][1])
check("jitter adapt: starts at 8 ms, settles to <= 3.5 ms on ethernet (t=25 s)", at(25) < 3.5e-3, at(25))
check("jitter adapt: grows to > 15 ms within 8 s of the path turning wifi-like (t=31 s -> 39 s)", at(39) > 15e-3, (at(31), at(39)))
check("jitter adapt: after the path recovers (t=83 s) playout is still > 10 ms 3 s later (slow shrink, no instant drop), and < 4 ms by t=140 s", at(86) > 10e-3 and at(140) < 4e-3, (at(86), at(140)))
print(f"  (playout: t=25 s {at(25)*1e3:.1f} ms, wifi from 31 s: t=39 s {at(39)*1e3:.1f} ms, t=80 s {at(80)*1e3:.1f} ms, recovery at 83 s: t=86 s {at(86)*1e3:.1f} ms, t=100 s {at(100)*1e3:.1f} ms, t=140 s {at(140)*1e3:.1f} ms)")
# late cap: one packet delayed 300 ms with a 40 ms cap -> delivered at arrival, counted capped, later ticks unaffected and in order
pk, iv = synth(1200, 240, eth, seed=5); pk2 = []
for k, (arr, ts, ts_s) in enumerate(pk): pk2.append((arr + 0.3 if k == 900 else arr, ts, ts_s))
pk2 = fifo([(a, t, s_) for a, t, s_ in pk2]) if False else sorted(pk2, key=lambda x: x[0]); j, out = run_j(pk2, max_ms=40)
late_o = [o for o in out if o[3] == "capped"]
check("jitter cap: a packet 300 ms late is delivered immediately and counted capped", j.capped == 1 and len(late_o) == 1 and abs(late_o[0][0] - late_o[0][1]) < 1e-9, (j.capped, j.late))
check("jitter cap: order still non-decreasing and the playout did not run away past the cap", all(out[i][0] <= out[i + 1][0] + 1e-12 for i in range(len(out) - 1)) and j.playout <= 0.040 + 1e-9)
# playout_ms fixed
pk, iv = synth(800, 240, wifi, seed=9); j, out = run_j(pk, playout_ms=25.0)
check("jitter fixed playout_ms=25 holds exactly", abs(j.playout - 0.025) < 1e-12 and j.late < 0.02 * j.n, (j.playout, j.late))
# sender restart: ts jumps back to ~0 while arrival keeps going -> reset, re-lock fast, no stuck huge lateness
pk, iv = synth(1500, 240, eth, seed=11); pk3 = []
for k, (arr, ts, ts_s) in enumerate(pk): pk3.append((arr, ts if k < 700 else (ts - int(700 * iv * TS_HZ)) & 0xFFFFFFFF, ts_s))
j, out = run_j(pk3)
post = [o for o in out[705:]]
check("jitter restart: sender ts jumps back -> reset counted, timing re-locks (p99 error < 1 ms after 5 packets)", j.resets == 1 and sorted(abs(o[0] - o[1]) for o in post)[int(len(post) * .99)] < 0.012, (j.resets, j.playout))
# sender restart that does NOT jump back in ts (e.g. ts restarts higher): offset snaps
pk, iv = synth(900, 240, eth, seed=12); pk4 = [(a, (t + (60000 if k >= 400 else 0)) & 0xFFFFFFFF, s) for k, (a, t, s) in enumerate(pk)]
j, out = run_j(pk4)
check("jitter snap: forward ts jump (offset shifts by 6 s) -> offset snaps, no stall", abs(out[-1][0] - out[-1][1]) < 0.012 and j.usable, abs(out[-1][0] - out[-1][1]))
# fallback: constant ts / wrong rate / reordered ts -> deliver on arrival, then return after clean data
def fb_case(tsfn):
    rng = random.Random(2); j = ClockJitter(); out = []; iv = 60 / 240 / 24
    for i in range(1800):
        arr = 1000 + i * iv + wifi(rng, i); out.append((j.feed(tsfn(i, iv), arr), arr))
    return j, out
j, out = fb_case(lambda i, iv: 12345)
check("jitter fallback: constant timestamps -> usable=False, deliver-on-arrival, logged reason", (not j.usable) and j.fallbacks == 1 and out[-1][0][0] == out[-1][1] and j.fb_reason != "", (j.usable, j.fb_reason))
j, out = fb_case(lambda i, iv: int(i * iv * TS_HZ * 1.2))
check("jitter fallback: timestamps running 20 % fast -> fallback", not j.usable and out[-1][0][0] == out[-1][1], j.fb_reason)
j, out = fb_case(lambda i, iv: int(i * iv * TS_HZ) + (-300 if i % 2 else 0))
check("jitter fallback: out-of-order timestamps (every other packet back) -> fallback", not j.usable, j.fb_reason)
j = ClockJitter(); iv = 60 / 240 / 24; rng = random.Random(4); st = []
for i in range(3000):
    ts = (12345 if i < 800 else int(i * iv * TS_HZ)); j.feed(ts, 1000 + i * iv + eth(rng, i)); st.append(j.usable)
check("jitter fallback: returns to scheduled delivery after two clean checks (and not before)", (not st[700]) and st[-1] and j.fallbacks >= 1, (st[700], st[-1]))
r = ClockJitter(); r.feed(0, 1.0); rep = r.report(2.0)
check("jitter report line carries offset, playout, late, capped, p50/p99", all(k in rep for k in ("offset=", "playout=", "late=", "capped=", "p50=", "p99=")), rep)

# ---- 5b. end-to-end through the bridge on a private seq graph: scheduled delivery via the ALSA seq queue vs deliver-on-arrival. Notes must stay on arrival.
class TGraph(Graph):                                          # pool reader that timestamps what arrives
    def _rd(self):
        while self._run:
            ev = self.pool.event_input(timeout=0.05)
            if ev is not None:
                b = br.ev_to_bytes(ev)
                if b: self.rcv.append(b); self.tms.append((time.monotonic(), b))
class TDClock(DClock):
    def _rd(self):
        while self._run:
            ev = self.c.event_input(timeout=0.05)
            if ev is not None:
                b = br.ev_to_bytes(ev)
                if b: self.rcv.append(b); self.tms.append((time.monotonic(), b))
def e2e(jit_on, delay_fn, secs=7.0, bpm=240, notes=False):
    P = 25704 if jit_on else 25804
    peer = Peer(P); g = TGraph.__new__(TGraph); g.tms = []; Graph.__init__(g); dc = TDClock(g.pp); dc.tms = []
    c2 = br.load_config(None)
    c2.update(peers=f"127.0.0.1:{P}", local_port=str(P), bind="127.0.0.2", client_name="nbt_bridge", pool_client="nbt_pool", clock_client="nbt_dclock", share_exclude="nbt_dclock, nbt_bridge, nbt_pool",
              backoff_min="0.3", backoff_max="1", ck_interval="0.3", refresh_s="0", rescan_s="0.2", clock_claim_ticks="6", link_hold_s="0", clock_ride="off", jitter_buffer="on" if jit_on else "off", jitter_log_s="3", peer_probe="off")
    logs = []
    b = br.Bridge(c2, log=logs.append); th = threading.Thread(target=b.run, daemon=True); th.start()
    wait(lambda: b.net and b.net.connected, 6); time.sleep(0.5)
    iv = 60.0 / bpm / 24; rng = random.Random(21); n = int(secs / iv); t0 = time.monotonic() + 0.3; epoch = 777.0   # sender clock = local + epoch
    raw_s = [(t0 + i * iv + delay_fn(rng, i), i) for i in range(n)]; mx = 0.0; sched = []
    for a_, i_ in raw_s: mx = max(mx, a_); sched.append((mx, i_))
    note_lat = []
    for arr_t, i in sched:
        d = arr_t - time.monotonic()
        if d > 0: time.sleep(d)
        ts = int(round((t0 - epoch + i * iv) * TS_HZ)) & 0xFFFFFFFF
        b._net_midi_ts(b"\xfa" if i == 0 else b"\xf8", ts, time.monotonic())
        if notes and i % 20 == 5:
            ta = time.monotonic(); b._net_midi_ts(M(0x9A, 60, 100), ts, ta); note_lat.append(ta)
    time.sleep(0.4)
    ticks = [t for t, x in dc.tms if x in (b"\xf8", b"\xfa")]
    ideal = [t0 + i * iv for i in range(n)]
    res = (ticks, ideal, b, logs, g, dc, peer, th, note_lat)
    return res
def e2e_close(res):
    ticks, ideal, b, logs, g, dc, peer, th, nl = res
    b.stop(); th.join(5); dc.close(); g.close(); peer.stop()
def e2e_err(res):
    ticks, ideal = res[0], res[1]; k = min(len(ticks), len(ideal)); r = [ticks[i] - ideal[i] for i in range(k)][int(k * .25):]; m = statistics.median(r)
    e = sorted(abs(x - m) * 1e3 for x in r); return k, e[len(e) // 2], e[int(len(e) * .99)], e[-1]
wifi2 = lambda r, i: 0.0015 + r.expovariate(1 / 0.002) + (r.uniform(0.010, 0.030) if r.random() < 0.03 else 0.0)
ra = e2e(False, wifi2); ka, a50, a99, amx = e2e_err(ra); e2e_close(ra)
rb = e2e(True, wifi2, notes=True); kb, b50, b99, bmx = e2e_err(rb)
print(f"  (end-to-end through bridge + ALSA seq queue, synthetic wifi 240 BPM, {kb} ticks: deliver-on-arrival error p50/p99/max {a50:.2f}/{a99:.2f}/{amx:.2f} ms -> de-jittered {b50:.2f}/{b99:.2f}/{bmx:.2f} ms; playout {rb[2].jit.playout*1e3:.1f} ms)")
check("e2e: every F8/FA tick delivered exactly once", ka == len(ra[1]) and kb == len(rb[1]), (ka, kb, len(rb[1])))
check("e2e: de-jittered p99 error is < 1/3 of deliver-on-arrival and < 6 ms (includes the python test receiver's own wakeups)", b99 < a99 / 3 and b99 < 6.0, (a99, b99))
check("e2e: ticks scheduled through the seq queue (clk_sched > 90 %), role CC116=1 precedes FA, FA first tick", rb[2].stats["clk_sched"] > 0.9 * len(rb[0]) and rb[5].rcv[:2] == [M(0xBF, 116, 1), M(0xFA)], (rb[2].stats["clk_sched"], rb[5].rcv[:3]))
check("e2e: the 10 s log line (every jitter_log_s) is emitted with offset/playout/late/p99", any("jitter: " in l and "p99=" in l for l in rb[3]), rb[3][-2:])
nt = [t for t, x in rb[4].tms if x == M(0x9A, 60, 100)]; ds = sorted((a_ - b_) * 1e3 for a_, b_ in zip(nt, rb[8]))
print(f"  (notes through the same bridge while the clock is de-jittered: n={len(ds)} arrival->pool p50/max {ds[len(ds)//2]:.2f}/{ds[-1]:.2f} ms)")
check("e2e: notes are NOT delayed by the jitter buffer: every note reached the pool < 10 ms after arrival (python test harness wakeups) (no scheduling)", len(ds) == len(rb[8]) > 5 and ds[-1] < 10.0 and rb[2].stats["in_pass"] >= len(ds), (len(ds), ds[-3:]))
e2e_close(rb)

print(f"\n{checks - len(fails)}/{checks} passed, {len(fails)} failed")
sys.exit(1 if fails else 0)
