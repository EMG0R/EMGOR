"""A fake pmor-engine control socket (same line protocol as src/control.h) for the web tests. Schema comes from max/devices/schema.json."""
import json
import os
import socket
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEMA_JSON = os.path.join(HERE, "..", "..", "..", "max", "devices", "schema.json")


class FakeEngine:
    def __init__(self):
        with open(SCHEMA_JSON) as f:
            self.schema = json.load(f)["schema"]
        self.vals = {r[0]: [r[4], 0, 0] for r in self.schema}
        self.srv = socket.socket()
        self.srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.srv.bind(("127.0.0.1", 0))
        self.srv.listen(8)
        self.port = self.srv.getsockname()[1]
        self.conns = []
        self.subs = set()
        self.log = []            # every command received
        self.lock = threading.Lock()
        self.fx_held = set()
        self.refuse = set()      # commands answered with rate
        self.running = True
        self.nid = 0
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self):
        while self.running:
            try:
                c, _ = self.srv.accept()
            except OSError:
                return
            self.nid += 1
            with self.lock:
                self.conns.append(c)
            threading.Thread(target=self._serve, args=(c, self.nid), daemon=True).start()

    def _send(self, c, s):
        try:
            c.sendall((s + "\n").encode())
        except OSError:
            pass

    def _serve(self, c, cid):
        buf = b""
        while True:
            try:
                d = c.recv(65536)
            except OSError:
                d = b""
            if not d:
                break
            buf += d
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                a = line.decode().split()
                if len(a) < 2:
                    continue
                self.log.append(" ".join(a[1:]))
                self._send(c, "R %s %s" % (a[0], json.dumps(self._cmd(c, cid, a[1], a[2:]), separators=(",", ":"))))
        with self.lock:
            if c in self.conns:
                self.conns.remove(c)
            self.subs.discard(c)
        # engine releases a dropped connection's holds
        self.fx_held.clear()

    def _cmd(self, c, cid, cmd, a):
        if cmd in self.refuse:
            return {"err": "rate"}
        if cmd == "hello":
            return {"ok": 1, "proto": 1, "engine": "fake", "count": len(self.schema), "rate": 48000, "to_pmor": 0, "cid": cid}
        if cmd == "sub":
            self.subs.add(c)
            return {"ok": 1}
        if cmd == "schema":
            return {"ok": 1, "proto": 1, "count": len(self.schema), "params": [[r[0], r[1], r[2], r[3], r[4], r[5], r[6]] for r in self.schema]}
        if cmd == "values":
            return {"ok": 1, "v": [[i, v[0], v[1], v[2]] for i, v in self.vals.items()]}
        if cmd == "status":
            return self.status()
        if cmd == "fxstate":
            return self.fxstate()
        if cmd == "set":
            i, v = int(a[0]), float(a[1])
            cidw = int(a[2]) if len(a) > 2 else 0
            if i not in self.vals:
                return {"err": "unknown"}
            self.vals[i] = [v, 3, cidw]
            self.emit({"e": "p", "c": [[i, v, 3, cidw]]})
            return {"ok": 1, "v": v}
        if cmd == "fx":
            (self.fx_held.add if int(a[1]) else self.fx_held.discard)(int(a[0]))
            self.emit(self.fxstate(True))
            return {"ok": 1}
        if cmd in ("macro", "fsr"):
            return {"ok": 1}
        if cmd == "audition":
            return {"ok": 1}
        if cmd == "presets":
            return {"ok": 1, "dir": "/fake", "presets": [{"name": "p1", "scope": "all", "n": 3, "t": 0}]}
        if cmd == "preset_save":
            return {"ok": 1, "name": a[0], "n": 5}
        if cmd == "preset_load":
            return {"ok": 1, "name": a[0], "applied": 5}
        if cmd == "samples":
            return {"ok": 1, "dir": "/fake", "slots": [0] * 16, "files": [["k.aud", 4800]]}
        if cmd == "load_sample":
            return {"ok": 1}
        return {"err": "unknown-cmd"}

    def status(self, ev=False):
        d = {"ok": 1, "bpm": 120.0, "running": 1, "lock": 1, "ferr": [1, 2, 3], "cb": 10, "overrun": 0, "xrun": 0, "worst": 12.5, "pmor": 1, "ng": 1, "cdc": "READY", "midi": 5, "dropped": 0, "pending": 0, "state_writes": 1, "blocks": 9, "body_sync": 1, "slots": [0] * 16}
        if ev:
            d.pop("ok")
            d["e"] = "s"
        return d

    def fxstate(self, ev=False):
        d = {"held": sorted(self.fx_held), "web": sorted(self.fx_held), "macro": [64, 64, 64, 64], "fsr": -1, "notes": 0}
        d["e" if ev else "ok"] = "f" if ev else 1
        return d

    def emit(self, ev):
        with self.lock:
            subs = list(self.subs)
        for c in subs:
            self._send(c, "E " + json.dumps(ev, separators=(",", ":")))

    def inject(self, i, v, src=1, cid=0):
        self.vals[i] = [v, src, cid]
        self.emit({"e": "p", "c": [[i, v, src, cid]]})

    def kill_connections(self):
        with self.lock:
            cs, self.conns = list(self.conns), []
            self.subs.clear()
        for c in cs:
            try:
                c.shutdown(socket.SHUT_RDWR)
                c.close()
            except OSError:
                pass

    def stop(self):
        self.running = False
        self.kill_connections()
        try:
            self.srv.close()
        except OSError:
            pass
