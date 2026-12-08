#!/usr/bin/env python3
"""verify_tempo.py: PASSIVE tempo-change verification (EMGOR 2026-12-07 "tempo change wise"). Sends NOTHING anywhere.
Run (live): venv/bin/python verify_tempo.py          then move NEPTR's BPM slider; Ctrl-C prints a summary.
Reads:  a private seq client `nbverify` with READ subscriptions only: neuralgrid-in:clock (F8/FA/FC, CC116, the exact tempo as CC120/121) and Midi Through (pool CC104 = the menu move,
        the daemon's own CC120/121 broadcast), ~/.demiurge/logs/clock.log ("BPM -> X"), `journalctl -f -u pmor-clock-relay` (/clk/bpm X change), ~/.demiurge/logs/pmor_engine.log (lock line bpm=).
Per change (t0 = the menu move, or a >0.3 BPM step of the grid's exact number when nobody moved the menu): ms from t0 to
   grid echo   first CC120/121 on the clock port at the target (the bridge decoded the grid's CC118/119 and handed it to demiurge_clock)
   daemon      first demiurge_clock tempo at the target (its own CC120/121 broadcast on the pool; clock.log line as a second reading)
   /clk/bpm    first relay line at the target (csound's tempo)
   engine      first pmor_engine lock-line bpm at the target (that log is slow: seconds)
 + steady-state error (F8-derived tempo over the last 3 s of the window vs target, ppm and BPM), worst 1-beat F8 tempo deviation after the echo (hunting), tempo-reversal count of the
 daemon stream (hunting), and any FA/FC seen in the window (a tempo change must not restart the transport).
Times are this process's monotonic clock at receipt (+-few ms; journal and log tails add up to ~50 ms). `--selftest` drives private fake clients (nbt_*) and checks the parser."""
import argparse, os, re, subprocess, sys, threading, time, queue, statistics
import alsa_midi as am
from alsa_midi import PortCaps, Address

Q: "queue.Queue" = queue.Queue()
def put(kind, val=None): Q.put((time.monotonic(), kind, val))

def snap(msb, lsb): return round((40 + (msb * 128 + lsb) * 360.0 / 16383.0) * 10) / 10.0

def seq_thread(clock_client, pool_client, name="nbverify"):
    c = am.SequencerClient(name); p = c.create_port("in", PortCaps.WRITE | PortCaps.SUBS_WRITE)
    subbed = {}; nxt = 0.0; msb = {"clock": None, "pool": None}
    def clients():
        out = []; x = c.query_next_client()
        while x is not None: out.append(x); x = c.query_next_client(x)
        return out
    def ports(cid):
        out = []; x = c.query_next_port(cid)
        while x is not None: out.append(x); x = c.query_next_port(cid, x)
        return out
    while True:
        if time.monotonic() >= nxt:
            nxt = time.monotonic() + 2.0
            for cl in clients():
                for want, nm in (("clock", clock_client), ("pool", pool_client)):
                    if cl.name == nm and cl.client_id != c.client_id:
                        for pt in ports(cl.client_id):
                            if pt.capability & PortCaps.READ and pt.capability & PortCaps.SUBS_READ and (want == "pool" or pt.name == "clock") and (cl.client_id, pt.port_id) not in subbed:
                                try: c.subscribe_port(Address(cl.client_id, pt.port_id), Address(c.client_id, p.port_id)); subbed[(cl.client_id, pt.port_id)] = want
                                except Exception: pass
        ev = c.event_input(timeout=0.25)
        if ev is None: continue
        src = subbed.get((ev.source.client_id, ev.source.port_id), "pool")
        if isinstance(ev, am.ClockEvent): put("f8") if src == "clock" else None
        elif isinstance(ev, am.StartEvent): put("fa", src)
        elif isinstance(ev, am.StopEvent): put("fc", src)
        elif isinstance(ev, am.ControlChangeEvent) and ev.channel == 15:
            if ev.param == 104 and src == "pool": put("menu", 40.0 + ev.value * 260.0 / 127.0)
            elif ev.param == 116 and src == "clock": put("role", ev.value)
            elif ev.param == 120: msb[src] = ev.value
            elif ev.param == 121 and msb[src] is not None: put("wire" if src == "clock" else "daemon", snap(msb[src], ev.value))

def tail_file(path, kind, rx):
    f = None
    while True:
        try:
            if f is None: f = open(path); f.seek(0, 2)
            ln = f.readline()
            if not ln:
                time.sleep(0.03)
                if os.path.getsize(path) < f.tell(): f = None
                continue
            m = rx.search(ln)
            if m: put(kind, float(m.group(1)))
        except OSError: f = None; time.sleep(1)

def journal_thread():
    pr = subprocess.Popen(["journalctl", "-f", "-n", "0", "-o", "cat", "-u", "pmor-clock-relay"], stdout=subprocess.PIPE, text=True)
    rx = re.compile(r"/clk/bpm ([\d.]+)")
    for ln in pr.stdout:
        m = rx.search(ln)
        if m and "change" in ln: put("relay", float(m.group(1)))

def f8_tempo(ticks, a, b):
    """bpm over ticks in [a,b] by line-fit-free mean interval (ticks are de-jittered by the bridge)."""
    t = [x for x in ticks if a <= x <= b]
    return None if len(t) < 12 else 60.0 / 24 / ((t[-1] - t[0]) / (len(t) - 1))

class Seg:
    def __init__(s, t0, target, origin): s.t0, s.target, s.origin = t0, target, origin; s.first = {}; s.ev = []; s.dtempo = []; s.fafc = []; s.last = t0
def report(seg, ticks, end, tol):
    r = lambda k: f"{(seg.first[k] - seg.t0) * 1000:7.0f} ms" if k in seg.first else "     n/a   "
    print(f"\n== change -> {seg.target:.1f} BPM ({seg.origin})")
    print(f"   grid echo (clock port CC120/121) {r('wire')}   daemon (pool CC120/121) {r('daemon')}   daemon clock.log {r('dlog')}")
    print(f"   /clk/bpm (relay)                 {r('relay')}   engine lock-line bpm   {r('engine')}")
    tt = f8_tempo(ticks, end - 3.0, end)
    if tt: print(f"   steady state (F8, last 3 s): {tt:.3f} BPM  err {tt - seg.target:+.3f} BPM ({(tt / seg.target - 1) * 1e6:+.0f} ppm)")
    else: print("   steady state: no F8 on the clock port (grid not master / no ticks)")
    if "wire" in seg.first:
        w = seg.first["wire"]; dev = []
        t = w
        while t + 60.0 / seg.target < end - 0.0:
            x = f8_tempo(ticks, t, t + 60.0 / seg.target)
            if x: dev.append(abs(x - seg.target))
            t += 60.0 / seg.target
        if dev: print(f"   worst 1-beat F8 tempo deviation after the echo: {max(dev):.2f} BPM over {len(dev)} beats")
    d = [v for v in seg.dtempo]
    rev = 0
    for i in range(2, len(d)):
        if (d[i] - d[i - 1]) * (d[i - 1] - d[i - 2]) < 0 and abs(d[i] - d[i - 1]) > 0.03: rev += 1
    if d: print(f"   daemon tempo stream: {len(d)} values, range {min(d):.2f}..{max(d):.2f}, reversals {rev}")
    print(f"   transport events in window: {seg.fafc if seg.fafc else 'none (phase kept)'}")

def main(argv=None):
    ap = argparse.ArgumentParser(); ap.add_argument("--clock-client", default="neuralgrid-in"); ap.add_argument("--pool-client", default="Midi Through")
    ap.add_argument("--clock-log", default=os.path.expanduser("~/.demiurge/logs/clock.log")); ap.add_argument("--engine-log", default=os.path.expanduser("~/.demiurge/logs/pmor_engine.log"))
    ap.add_argument("--window", type=float, default=8.0); ap.add_argument("--no-journal", action="store_true"); ap.add_argument("--seconds", type=float, default=0)
    a = ap.parse_args(argv)
    threading.Thread(target=seq_thread, args=(a.clock_client, a.pool_client), daemon=True).start()
    threading.Thread(target=tail_file, args=(a.clock_log, "dlog", re.compile(r"BPM -> ([\d.]+) \(external")), daemon=True).start()
    threading.Thread(target=tail_file, args=(a.engine_log, "engine", re.compile(r"lock=on .*? bpm=([\d.]+)")), daemon=True).start()
    if not a.no_journal: threading.Thread(target=journal_thread, daemon=True).start()
    ticks = []; seg = None; last_wire = None; start = time.monotonic(); segs = []
    print("verify_tempo: passive; move the BPM slider (Ctrl-C to stop)", flush=True)
    try:
        while True:
            try: t, k, v = Q.get(timeout=0.2)
            except queue.Empty: t = time.monotonic(); k = None
            if k == "f8": ticks.append(t); ticks = ticks[-4000:]
            elif k == "menu":
                if seg: report(seg, ticks, seg.last, 0); segs.append(seg)
                seg = Seg(t, round(v * 10) / 10.0, "NEPTR menu")
            elif k == "wire":
                if seg is None and last_wire is not None and abs(v - last_wire) > 0.3: seg = Seg(t, v, "grid-originated")
                last_wire = v
            if seg and k in ("wire", "daemon", "dlog", "relay", "engine"):
                tol = {"wire": 0.06, "daemon": 0.06, "dlog": 0.06, "relay": 0.4, "engine": 0.6}[k]
                if k == "daemon": seg.dtempo.append(v)
                if k not in seg.first and abs(v - seg.target) <= tol: seg.first[k] = t; seg.last = t
            if seg and k in ("fa", "fc", "role") and t - seg.t0 <= a.window: seg.fafc.append((k, v, f"+{(t - seg.t0) * 1000:.0f} ms"))
            if seg and t - seg.t0 > a.window: report(seg, ticks, t, 0); segs.append(seg); seg = None
            if a.seconds and t - start > a.seconds: break
    except KeyboardInterrupt: pass
    if seg: report(seg, ticks, time.monotonic(), 0); segs.append(seg)
    print(f"\nverify_tempo: {len(segs)} change(s)")
    return segs

def selftest():
    """Fake `nbt_clock`/`nbt_pool` clients stand in for neuralgrid-in:clock and Midi Through; fake log files stand in for the daemon/engine logs. Checks the pipeline end to end."""
    import tempfile
    d = tempfile.mkdtemp(); cl = os.path.join(d, "clock.log"); en = os.path.join(d, "eng.log"); open(cl, "w").close(); open(en, "w").close()
    fc = am.SequencerClient("nbt_clock"); fcp = fc.create_port("clock", PortCaps.READ | PortCaps.SUBS_READ)
    fp = am.SequencerClient("nbt_pool"); fpp = fp.create_port("out", PortCaps.READ | PortCaps.SUBS_READ)
    res = []; th = threading.Thread(target=lambda: res.extend(main(["--clock-client", "nbt_clock", "--pool-client", "nbt_pool", "--clock-log", cl, "--engine-log", en, "--no-journal", "--window", "3", "--seconds", "9"])))
    th.start(); time.sleep(3.0)                                      # let it subscribe (2 s scan)
    def cc(c, port, cch, val): c.event_output(am.ControlChangeEvent(channel=15, param=cch, value=val), port=port); c.drain_output()
    def wire(bpm): v = int(round((bpm - 40) * 16383 / 360)); cc(fc, fcp, 120, v >> 7); cc(fc, fcp, 121, v & 127)
    def dwire(bpm): v = int(round((bpm - 40) * 16383 / 360)); cc(fp, fpp, 120, v >> 7); cc(fp, fpp, 121, v & 127)
    stop = threading.Event(); bpm = [180.0]
    def ticker():
        t = time.monotonic()
        while not stop.is_set():
            t += 60.0 / 24 / bpm[0]; time.sleep(max(0, t - time.monotonic())); fc.event_output(am.ClockEvent(), port=fcp); fc.drain_output()
    tk = threading.Thread(target=ticker); tk.start(); time.sleep(0.5)
    cc(fp, fpp, 104, int(round((172.0 - 40) * 127 / 260)))           # menu move (-> 172.0 after the 0.1 snap of the decoded value; the script targets the CC104 value, see below)
    tgt = round((40.0 + int(round((172.0 - 40) * 127 / 260)) * 260.0 / 127) * 10) / 10.0
    time.sleep(0.08); bpm[0] = tgt; wire(tgt); time.sleep(0.05); dwire(tgt)
    with open(cl, "a") as f: f.write(f"clock: BPM -> {tgt:.3f} (external master, CC120/121)\n")
    time.sleep(1.0); wire(tgt); dwire(tgt)
    with open(en, "a") as f: f.write(f"pmor-engine: lock=on running=0 ferr_us=1/2/3 n=256 snaps=7 slews=7 starts=6 spp=0 drops=0 rev_gated=0 bpm={tgt:.2f} state_writes=2\n")
    time.sleep(5.5); stop.set(); tk.join(); th.join()
    ok = len(res) == 1 and all(k in res[0].first for k in ("wire", "daemon", "dlog", "engine")) and abs(res[0].target - tgt) < 1e-9 and 60 < (res[0].first["wire"] - res[0].t0) * 1000 < 400
    print("selftest:", "PASS" if ok else "FAIL", {k: round((v - res[0].t0) * 1000) for k, v in res[0].first.items()} if res else res); return 0 if ok else 1

if __name__ == "__main__":
    if "--selftest" in sys.argv: sys.exit(selftest())
    main()
