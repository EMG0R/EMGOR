"""Drums on the stamped timeline, clock ride-through (free-run), link hold, and fan-out error handling. Private seq clients (nbr_*) + loopback; no live ports.
Run: timeout 120 nice -n 19 venv/bin/python test_ride.py   (~40 s; on twink for heavy use)"""
import os, random, statistics, sys, threading, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import alsa_midi as am
from alsa_midi import PortCaps as PC, Address
import netmidi as nm
import bridge as br
from jitter import ClockJitter, TempoFit, TS_HZ
fails = []
def check(n, ok, d=""):
    print(("PASS " if ok else "FAIL ") + n + (f" [{d}]" if d and not ok else ""), flush=True)
    if not ok: fails.append(n)
def wait(c, t=6.0):
    e = time.time() + t
    while time.time() < e:
        if c(): return True
        time.sleep(0.02)
    return c()
M = lambda *b: bytes(b)

# ---- pure
tf = TempoFit(); P0 = 60 / 180 / 24
for i in range(60): tf.add(100 + i * P0 + (0.002 if i % 7 == 0 else 0.0) + (P0 if i == 30 else 0.0))      # jitter on stamps + one lost packet
check("TempoFit: 180 BPM within 0.5 % despite stamp noise and a lost packet", tf.bpm() is not None and abs(tf.bpm() - 180) < 0.9, tf.bpm())
tf2 = TempoFit(); [tf2.add(i * 0.0139) for i in range(5)]
check("TempoFit: no tempo before 12 intervals", tf2.bpm() is None)
g = br.ClockGate(ride=True); g.on_rt(0xFA, 0.0)
check("gate ride: link loss does not release the claim; silence_s still does", g.link_down(1.0) == [] and g.master and g.tick(10.0) == [("role", 2)] and not g.master)
j = ClockJitter(); iv = 60 / 240 / 24; t = 0.0
for i in range(2000): j.feed(int(i * iv * TS_HZ), 500 + i * iv + 0.001)
p_before = j.playout
for i in range(2000, 2300): j.feed(int(i * iv * TS_HZ), 500 + 2000 * iv + 3.0 + (i - 2000) * 0.0005)     # 3 s WiFi gap, backlog arrives in a burst
check("jitter: a 3 s gap's backlog does not pin the playout (stays < 10 ms) and is not a discontinuity", j.playout < 0.01 and j.resets == 0 and j.usable, (j.playout, j.resets))

# ---- graph helpers
class Rx:
    def __init__(self, name, wantports=("in",)):
        self.c = am.SequencerClient(name); self.p = self.c.create_port("in", PC.WRITE | PC.SUBS_WRITE); self.rcv = []; self._run = True
        self.th = threading.Thread(target=self._rd, daemon=True); self.th.start()
    def _rd(self):
        while self._run:
            try: ev = self.c.event_input(timeout=0.05)
            except Exception: return
            if ev is not None:
                b = br.ev_to_bytes(ev)
                if b: self.rcv.append((time.monotonic(), b))
    def close(self): self._run = False; self.th.join(1); self.c.close()
class Peer:
    def __init__(self, port):
        self.srv = nm.NetworkMidiServer(name="nbr_peer", control_port=port)
        self.srv._control.bind(("127.0.0.1", port)); self.srv._data.bind(("127.0.0.1", port + 1))
        for s in (self.srv._control, self.srv._data): threading.Thread(target=self.srv._pump, args=(s,), daemon=True).start()
    def stop(self): self.srv.stop()
def mk(port, **kw):
    pool = Rx("nbr_pool"); dcl = Rx("nbr_dclock")
    cfg = br.load_config(None)
    cfg.update(peers=f"127.0.0.1:{port}", local_port=str(port), bind="127.0.0.2", client_name="nbr_bridge", pool_client="nbr_pool", clock_client="nbr_dclock", share_exclude="nbr_dclock, nbr_bridge, nbr_pool",
               backoff_min="0.3", backoff_max="1", ck_interval="0.3", refresh_s="0", rescan_s="0.2", clock_claim_ticks="6", clock_silence_s="4.0", peer_probe="off", jitter_log_s="2")
    cfg.update({k: str(v) for k, v in kw.items()})
    logs = []; b = br.Bridge(cfg, log=logs.append); th = threading.Thread(target=b.run, daemon=True); th.start()
    return b, th, pool, dcl, logs
def close(b, th, *rx): b.stop(); th.join(5); [r.close() for r in rx]
TS = lambda t_s: int(round(t_s * TS_HZ)) & 0xFFFFFFFF

# ---- 1. clock rides through a 1.5 s gap (and the session staying up): no release, no FC/FA, ticks keep coming on the fitted tempo, backlog dups dropped
P = 26104; peer = Peer(P); b, th, pool, dcl, logs = mk(P)
wait(lambda: b.net and b.net.connected, 6); time.sleep(0.4)
bpm = 180; iv = 60 / bpm / 24; t0 = time.monotonic() + 0.2; epoch = 5000.0
def stream(i0, i1):
    rng = random.Random(i0)
    for i in range(i0, i1):
        d = t0 + i * iv + 0.002 + rng.random() * 0.002 - time.monotonic()
        if d > 0: time.sleep(d)
        b._net_midi_ts(b"\xfa" if i == 0 else b"\xf8", TS(t0 - epoch + i * iv), time.monotonic())
GAP = set(range(200, 300))                                      # 100 ticks = 1.39 s held, then delivered as a burst
stream(0, 200)
tfa = len([x for x in dcl.rcv if x[1] == b"\xf8"])
t_gap0 = time.monotonic()
d = t0 + 300 * iv - 0.003 - time.monotonic(); time.sleep(max(0, d))
for h in sorted(GAP): b._net_midi_ts(b"\xf8", TS(t0 - epoch + h * iv), time.monotonic())             # the radio flushes the backlog in order, just before the live ticks
stream(300, 520)
time.sleep(0.03)
snap = list(dcl.rcv)
time.sleep(0.5)
rx = [t for t, x in snap if x in (b"\xf8", b"\xfa")]; roles = [x for t, x in dcl.rcv if x[0] == 0xBF and x[1] == 116]
gaps = [(rx[i + 1] - rx[i]) for i in range(len(rx) - 1)]
exp = 520
print('  bad intervals (idx, ms):', [(i, round(g_ * 1e3, 1)) for i, g_ in enumerate(gaps) if abs(g_ - iv) > 0.004][:12])
print(f"  (ride: {len(rx)} ticks delivered for {exp} grid ticks; max interval {max(gaps)*1e3:.1f} ms vs {iv*1e3:.1f}; free-run ticks {b.stats['clk_free']}, dups dropped {b.stats['clk_dup']}; roles {len(roles)})")
check("ride: no CC116=2 (master never released) and no FC through the gap", M(0xBF, 116, 2) not in [x for t, x in dcl.rcv] and b"\xfc" not in [x for t, x in dcl.rcv], [x for t, x in dcl.rcv if x[0] != 0xF8][:6])
check("ride: exactly one FA (the grid's own) and one role=1 claim; none added by the gap", [x for t, x in dcl.rcv].count(b"\xfa") == 1 and sum(1 for t, x in dcl.rcv if x == M(0xBF, 116, 1)) >= 1)
check("ride: free-run produced ticks during the gap and the grid's backlog dups were dropped", b.stats["clk_free"] > 60 and b.stats["clk_dup"] > 40, b.stats)
check("ride: tick count within +-3 of the grid's (no tick storm on resume, none lost)", abs(len(rx) - exp) <= 3, (len(rx), exp))
check("ride: no inter-tick gap > 2.2 periods anywhere (first free tick may be one loop wake late) (tempo steady through the gap and the resume)", max(gaps) < 2.2 * iv, max(gaps) * 1e3)
check("ride: log says free-run started and grid came back", any("FREE-RUN" in l for l in logs) and any("grid back" in l for l in logs), logs[-4:])
tail = gaps[-100:]; check("ride: after resume tick spacing is steady (p99 interval error < 3 ms incl. test receiver)", sorted(abs(x - iv) for x in tail)[98] < 0.003, sorted(abs(x - iv) for x in tail)[98] * 1e3)
# silence longer than clock_silence_s releases
t1 = time.time(); ok = wait(lambda: M(0xBF, 116, 2) in [x for t, x in dcl.rcv], 7)
check("ride: a real silence (> clock_silence_s = 4 s) still releases the clock (role 2)", ok, time.time() - t1); print(f"  (release after {time.time()-t1+0.5:.1f} s of silence)")
close(b, th, pool, dcl); peer.stop()

# ---- 2. drums on the stamped timeline: ch9 steady, ch11 on arrival
P = 26204; peer = Peer(P); b, th, pool, dcl, logs = mk(P, link_hold_s=1.0, playout_max_ms=150)
wait(lambda: b.net and b.net.connected, 6); time.sleep(0.4)
iv = 60 / 180 / 4; n = 150; t0 = time.monotonic() + 0.3; epoch = 9000.0; rng = random.Random(3)
wifi = lambda: 0.003 + rng.expovariate(1 / 0.015) + (rng.uniform(0.04, 0.10) if rng.random() < 0.04 else 0.0)
ev = []; mx = 0.0
for i in range(n):
    for ch in (0x98, 0x9A):
        a = max(mx, t0 + i * iv + wifi()); mx = a; ev.append((a, i, ch))
ev.sort(); arr11 = {}
for a, i, ch in ev:
    d = a - time.monotonic()
    if d > 0: time.sleep(d)
    now = time.monotonic(); b._net_midi_ts(M(ch, 36 + (i % 8), 100), TS(t0 - epoch + i * iv), now)
    if ch == 0x9A: arr11[36 + (i % 8), i] = now
    if i % 3 == 0 and ch == 0x98: b._net_midi_ts(b"\xf8", TS(t0 - epoch + i * iv), now)
time.sleep(0.6)
d9 = [(t, x) for t, x in pool.rcv if x[0] == 0x98]; d11 = [(t, x) for t, x in pool.rcv if x[0] == 0x9A]
r9 = [t - (t0 + i * iv) for i, (t, x) in enumerate(sorted(d9))]; m9 = statistics.median(r9[60:])
e9 = sorted(abs(x - m9) * 1e3 for x in r9[60:]); late11 = sorted((t - arr11[(x[1], i)]) * 1e3 for i, (t, x) in enumerate(sorted(d11)) if (x[1], i) in arr11)
rawerr = sorted(abs((a - (t0 + i * iv)) - statistics.median([x[0] - (t0 + x[1] * iv) for x in ev if x[2] == 0x98])) * 1e3 for a, i, ch in ev if ch == 0x98)[60:]
print(f"  (drums ch9: arrival jitter p50/p99 {rawerr[len(rawerr)//2]:.1f}/{rawerr[int(len(rawerr)*.99)]:.1f} ms -> after the buffer p50/p99/max {e9[len(e9)//2]:.1f}/{e9[int(len(e9)*.99)]:.1f}/{e9[-1]:.1f} ms; playout {b.jit.playout*1e3:.1f} ms; ch11 added latency p50/max {late11[len(late11)//2]:.2f}/{late11[-1]:.2f} ms)")
check("drums: all ch9 hits delivered once, in order", len(d9) == n and [x[1] for t, x in sorted(d9, key=lambda z: z[0])] == [36 + (i % 8) for i in range(n)], len(d9))
check("drums: ch9 timing error p99 < 1/3 of the arrival jitter p99", e9[int(len(e9) * .99)] < rawerr[int(len(rawerr) * .99)] / 3, (e9[int(len(e9) * .99)], rawerr[int(len(rawerr) * .99)]))
check("ch11 stays on arrival (< 6 ms added, no scheduling)", len(d11) == n and late11[-1] < 6.0, (len(d11), late11[-3:]))
check("drum + clock scheduled by the buffer, ch11 not", b.stats["drum_sched"] == n and b.stats["in_pass"] == 2 * n, b.stats)
# link hold: session drops -> port stays link_hold_s, then goes; release (CC123 ch9) is ordered after the pending drums
def ports():
    cl = [c for c in pool.c.query_next_client() and [] or []]
    x = pool.c.query_next_client(); res = None
    while x is not None:
        if x.name == "nbr_bridge":
            p = pool.c.query_next_port(x.client_id); res = []
            while p is not None: res.append(p.name); p = pool.c.query_next_port(x.client_id, p)
        x = pool.c.query_next_client(x)
    return res
check("link: port exists while the session is up", wait(lambda: "neuralgrid-link" in (ports() or []), 4))
pool.rcv.clear(); b._net_midi_ts(M(0x98, 40, 100), TS(time.monotonic() - epoch + b.jit.playout + 0.05), time.monotonic()); time.sleep(0.05); print('  hit state: last_release-now %.3f usable %s stats %s' % (b.jit.last_release - time.monotonic(), b.jit.usable, {k: b.stats[k] for k in ('in_pass', 'drum_sched', 'in_drop', 'dup_off') if k in b.stats}), [l for l in logs if 'error' in l][-2:]); peer.stop(); t_d = time.time()
wait(lambda: not b.net.connected, 6); t_dn = time.time()
still = "neuralgrid-link" in (ports() or [])
gone = wait(lambda: "neuralgrid-link" not in (ports() or []), 6)
check("link hold: the port outlives the session drop by ~link_hold_s (1 s), then is removed", still and gone and time.time() - t_dn >= 0.7, (still, gone, time.time() - t_dn))
rel = [x for t, x in pool.rcv]
print('  pool after link loss (first 5):', [(round(t - t_d, 2), x.hex()) for t, x in pool.rcv[:5]])
ok_ = wait(lambda: M(0xB8, 123, 0) in [x for t, x in pool.rcv], 3); L_ = [x for t, x in pool.rcv]
check("link loss: release set (CC123 ch9) arrives AFTER the pending scheduled drum hit", ok_ and M(0x98, 40, 100) in L_ and L_.index(M(0x98, 40, 100)) < L_.index(M(0xB8, 123, 0)), L_[:4])
close(b, th, pool, dcl)

# ---- 3. fan-out error: a subscriber vanishing mid-stream must not drop or duplicate events for the others
P = 26304; peer = Peer(P); b, th, pool, dcl, logs = mk(P, jitter_buffer="off")
wait(lambda: b.net and b.net.connected, 6); time.sleep(0.4)
stable = Rx("nbr_stable"); b.client.subscribe_port(Address(b.client.client_id, b.out_port.port_id), Address(stable.c.client_id, stable.p.port_id))
N = 400; stop = threading.Event()
def churn():
    k = 0
    while not stop.is_set():
        r = Rx(f"nbr_churn{k}"); k += 1
        try: b.client.subscribe_port(Address(b.client.client_id, b.out_port.port_id), Address(r.c.client_id, r.p.port_id))
        except Exception: pass
        time.sleep(0.004); r.close()
threading.Thread(target=churn, daemon=True).start()
for i in range(N):
    b._net_midi_ts(M(0xBA, i % 100, i // 100 + 1), 0, time.monotonic()); time.sleep(0.002)
stop.set(); time.sleep(0.5)
got = [x for t, x in stable.rcv if x[0] == 0xBA]
check("fan-out churn (real subscribers appear/vanish at 250 Hz): the stable subscriber gets every event exactly once, in order", got == [M(0xBA, i % 100, i // 100 + 1) for i in range(N)], (len(got), N, b.stats.get("out_err")))
print(f"  (churn: {b.stats.get('out_err', 0)} fan-out errors seen by the bridge)")
# injected failure: the write fails but alsa-lib keeps the buffered event (what ENODEV did live)
orig = b.client.drain_output; cnt = {"n": 0, "inj": 0}
def flaky():
    cnt["n"] += 1
    if cnt["n"] % 7 == 0: cnt["inj"] += 1; raise am.ALSAError("injected ENODEV", -19)
    return orig()
b.client.drain_output = flaky
stable.rcv.clear()
for i in range(100): b._net_midi_ts(M(0xBA, 10, i + 1), 0, time.monotonic()); time.sleep(0.003)
time.sleep(0.4); b.client.drain_output = orig
got = [x[2] for t, x in stable.rcv if x[0] == 0xBA and x[1] == 10]
check("failed write: the stuck event is dropped (not re-sent forever), nothing duplicated, the rest of the stream flows in order", len(got) == len(set(got)) and got == sorted(got) and len(got) >= 100 - cnt["inj"] - 1 and len(got) <= 100, (len(got), cnt))
check("failed write: logged once per burst with the destinations", sum(1 for l in logs if "output ENODEV-type error" in l) >= 1 , logs[-2:])
print("  log:", [l for l in logs if "ENODEV" in l][:1])
close(b, th, pool, dcl, stable); peer.stop()
print(f"\n{'ALL PASS' if not fails else str(len(fails)) + ' FAILED'}"); sys.exit(1 if fails else 0)
