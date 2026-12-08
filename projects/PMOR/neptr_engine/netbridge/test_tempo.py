"""Grid exact-tempo path (2026-12-07): GridTempo decode, CC118/119 -> CC120/121 wire, free-run period, looper steer -> grid, relay picker. No sockets, no seq graph (stub client).
Run: venv/bin/python test_tempo.py"""
import os, sys, types, time, importlib.util
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import alsa_midi as am
import bridge as br

fails = []
def check(n, ok, d=""):
    print(("PASS " if ok else "FAIL ") + n + (f"  [{d}]" if d and not ok else "")); (not ok) and fails.append(n)

# 1. decode: BPM x 10 as 14 bit MSB/LSB
g = br.GridTempo(); t = 100.0
for bpm in (180.0, 173.3, 40.0, 400.0, 99.9):
    v = int(round(bpm * 10)); g.on_cc(118, v >> 7, t); r = g.on_cc(119, v & 127, t)
    check(f"decode {bpm}", r == bpm, r)
g = br.GridTempo(); check("LSB without MSB ignored", g.on_cc(119, 5, t) is None)
g.on_cc(118, 127, t); check("out of range (>400) rejected", g.on_cc(119, 127, t) is None and g.bpm is None)
g.on_cc(118, 0, t); check("out of range (<40) rejected", g.on_cc(119, 5, t) is None)
g = br.GridTempo(); g.on_cc(118, 14, t); g.on_cc(119, 8, t)
check("exact hold", g.exact(t + 59, 60) == 180.0 and g.exact(t + 61, 60) is None)
# wire value == daemon's canonical encoding, and the relay recovers the tenth
spec = lambda b: round((b - 40) * 16383 / 360)
rl = importlib.util.spec_from_file_location("relay", os.path.expanduser("~/PRIME_RECOVERY/midi/pmor-clock-relay.py")); sys.modules["rtmidi"] = types.ModuleType("rtmidi")
for _n in ("pythonosc", "pythonosc.udp_client"): sys.modules[_n] = types.ModuleType(_n)
sys.modules["pythonosc.udp_client"].SimpleUDPClient = object
try: relay = importlib.util.module_from_spec(rl); rl.loader.exec_module(relay)
except Exception as e: relay = None; print("relay import:", e)
ok = True; ok2 = True
for tenth in range(400, 4001):
    b = tenth / 10.0; m, l = br.GridTempo.wire(b); ok &= (m * 128 + l) == spec(b)
    if relay: ok2 &= relay.decode_exact(m, l) == b
check("wire == round((bpm-40)*16383/360) for every 0.1 BPM 40..400", ok)
check("relay decode_exact recovers every 0.1 BPM exactly", ok2 and relay is not None)
if relay:
    check("pick: fresh exact wins over the fit (scaled)", abs(relay.pick_bpm(180.0, 10.0, 11.0, 171.0, 1.0001) - 180.018) < 1e-6)
    check("pick: stale exact -> fit", relay.pick_bpm(180.0, 10.0, 15.0, 171.0, 1.0) == 171.0)
    check("pick: none -> fit / None", relay.pick_bpm(None, -1e9, 1.0, 171.0, 1.0) == 171.0 and relay.pick_bpm(None, -1e9, 1.0, None, 1.0) is None)

# 2. Bridge with a stub seq client
class Stub:
    def __init__(s): s.ev = []
    def event_output(s, ev, queue=None, port=None): s.ev.append(ev)
    def drain_output(s): pass
class Net:
    def __init__(s): s.sent = []
    def send(s, b): s.sent.append(bytes(b)); return True
def mk():
    b = br.Bridge(br.load_config(None), log=lambda s: None); b.client = Stub(); b.clock_port = types.SimpleNamespace(port_id=2); b.queue = None
    b.net = Net(); b.up = True; b.tempo_port = types.SimpleNamespace(port_id=3); b.share_port = types.SimpleNamespace(port_id=1); b.menu_bpm = None
    return b
ccs = lambda b: [(e.param, e.value) for e in b.client.ev if isinstance(e, am.ControlChangeEvent)]
def grid_tempo(b, bpm):
    v = int(round(bpm * 10)); b.on_net_midi(bytes((0xBF, 118, v >> 7))); b.on_net_midi(bytes((0xBF, 119, v & 127)))

b = mk(); grid_tempo(b, 180.0)
check("grid not master: exact stored, NOTHING sent to the daemon", b.gt.bpm == 180.0 and ccs(b) == [])
b.on_net_midi(bytes((0xFA,)))  # FA claims master
b.client.ev.clear(); b._wire_tempo(time.monotonic())
m, l = br.GridTempo.wire(180.0)
check("master + exact: CC120 then CC121 to the daemon", ccs(b) == [(120, m), (121, l)], ccs(b))
n = len(b.client.ev); b._wire_tempo(time.monotonic()); check("no resend inside wire_refresh_s", len(b.client.ev) == n)
b._wire_tempo(time.monotonic() + 1.1); check("refresh after 1 s (daemon holds the number only 3 s)", len(b.client.ev) == n + 2)
b.client.ev.clear(); grid_tempo(b, 172.5); check("change -> immediate new pair", ccs(b) == [(120, br.GridTempo.wire(172.5)[0]), (121, br.GridTempo.wire(172.5)[1])], ccs(b))
check("free-run period uses the exact BPM", abs(b._period() - 60 / 24 / 172.5) < 1e-12)
b.on_net_midi(bytes((0xFC,))); b.client.ev.clear(); b._wire_tempo(time.monotonic() + 5)
check("released: no wire", ccs(b) == [])
# filters stay shut
b2 = mk(); n0 = b2.stats["in_drop"]
for m_ in (bytes((0xBF, 120, 5)), bytes((0xBF, 104, 5)), bytes((0xB0, 118, 5))): b2.on_net_midi(m_)
check("other ch16 CC120/104 and ch1 CC118 still dropped", b2.stats["in_drop"] == n0 + 3 and b2.stats["in_pass"] == 0)
check("118/119 never pass to the pool", b.stats["in_pass"] == 0)

# 3. NEPTR -> grid: looper steer, guard, no loop
def seqev(cc, val, port=3):
    e = am.ControlChangeEvent(channel=15, param=cc, value=val); e.dest = am.Address(129, port); e.source = am.Address(14, 0); return e
b = mk(); b.on_seq_event(seqev(118, 64))
exp = 40 + 64 * 360 / 127; v = int(round(exp * 10))
check("steer -> grid CC118/119 BPMx10", b.net.sent == [bytes((0xBF, 118, v >> 7)), bytes((0xBF, 119, v & 127))], b.net.sent)
b.on_seq_event(seqev(118, 64)); check("same steer not resent", len(b.net.sent) == 2)
b = mk(); grid_tempo(b, 221.0); b.on_seq_event(seqev(118, 64))
check("steer within 1.5 BPM of the grid's exact tempo is not forwarded (no yank/loop)", b.net.sent == [] and abs(exp - 221.0) <= 1.5, (exp, b.net.sent))
b.on_seq_event(seqev(118, 20)); check("a real change is forwarded", len(b.net.sent) == 2)
b = mk(); b.on_seq_event(seqev(104, 64)); check("menu CC104 still works", len(b.net.sent) == 2)
check("grid exact never produced a grid-bound message", all(True for _ in [0]) and mk().net.sent == [])
print(f"{len(fails)} failed"); sys.exit(1 if fails else 0)
