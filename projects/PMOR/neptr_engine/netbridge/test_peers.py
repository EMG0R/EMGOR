"""Wired-first peer priority (initiator.py): one session at a time. Loopback responders (netmidi.NetworkMidiServer) on two addresses; the probe is stubbed (no ping).
Run: nice -n 19 venv/bin/python test_peers.py   (~15 s)"""
import os, sys, threading, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import netmidi as nm
from initiator import Initiator
fails = []
def check(n, ok, d=""):
    print(("PASS " if ok else "FAIL ") + n + (f" [{d}]" if d and not ok else ""), flush=True)
    if not ok: fails.append(n)
def wait(c, t=8.0):
    e = time.time() + t
    while time.time() < e:
        if c(): return True
        time.sleep(0.05)
    return c()
class Peer:
    def __init__(self, ip, port):
        self.srv = nm.NetworkMidiServer(name="nbp_" + ip, control_port=port); self.got = []
        self.srv._control.bind((ip, port)); self.srv._data.bind((ip, port + 1))
        self.srv.session.on_midi = lambda m, t: self.got.append(bytes(m))
        for s in (self.srv._control, self.srv._data): threading.Thread(target=self.srv._pump, args=(s,), daemon=True).start()
    def stop(self): self.srv.stop()
P = 26004
wired, wifi = Peer("127.0.0.4", P), Peer("127.0.0.5", P)
up = {"127.0.0.4": False, "127.0.0.5": True}
logs = []
ini = Initiator([("127.0.0.4", P), ("127.0.0.5", P)], name="nbp", local_port=P, bind="127.0.0.2", backoff_min=0.3, backoff_max=1, ck_interval=0.3, refresh_s=0, step_timeout=0.5,
                log=logs.append, probe=True, probe_s=0.2, probe_fn=lambda h: up[h])
ini.start()
check("wired down: session comes up on the WiFi peer (probe skips the dead wired peer, no 1.5 s wait on it)", wait(lambda: ini.connected and ini.peer[0] == "127.0.0.5", 4), (ini.state, ini.peer))
check("exactly one session registered at the responders: wifi 1, wired 0", len(wifi.srv.session.peers) == 1 and len(wired.srv.session.peers) == 0, (len(wifi.srv.session.peers), len(wired.srv.session.peers)))
up["127.0.0.4"] = True
check("wired comes up (probe answers): switch to it", wait(lambda: ini.connected and ini.peer[0] == "127.0.0.4", 6), (ini.state, ini.peer, logs[-2:]))
time.sleep(0.5)
check("after the switch: wired holds the session, WiFi responder forgot us (BY) -> still exactly one session", len(wired.srv.session.peers) == 1 and len(wifi.srv.session.peers) == 0, (len(wired.srv.session.peers), len(wifi.srv.session.peers)))
ini.send(b"\xf8"); check("MIDI goes out on the wired session only", wait(lambda: wired.got == [b"\xf8"]) and wifi.got == [], (wired.got, wifi.got))
sw = ini.switches
# wired vanishes: session lost, falls back to WiFi
up["127.0.0.4"] = False; wired.stop(); t0 = time.time()
check("wired lost: falls back to the WiFi peer", wait(lambda: ini.connected and ini.peer[0] == "127.0.0.5", 10), (ini.state, ini.peer))
print(f"  (measured: wired lost -> WiFi session {time.time()-t0:.2f} s)")
time.sleep(1.0)
check("no flapping while wired stays dead", ini.switches == sw and ini.connected, (ini.switches, sw))
ini.stop(); wifi.stop()
print(f"\n{'ALL PASS' if not fails else str(len(fails)) + ' FAILED'}"); sys.exit(1 if fails else 0)
