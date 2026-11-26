#!/usr/bin/env python3
"""pmor-web: the web UI for the local NEPTR pmor-engine.

Stdlib only (http.server + Server-Sent Events). Run it with the venv interpreter:  web/venv/bin/python web/server.py
It talks ONLY to the engine's control socket (127.0.0.1:8093, src/control.h). It never opens MIDI, the sound card or PMOR's USB port.
Bound 0.0.0.0:8092 (LAN + tailnet, no auth: EMGOR's default).

  GET  /                      the page            GET /app.js /style.css
  GET  /api/schema            engine schema + names (data/meta.json)
  GET  /api/state             values (id -> [v, src, cid]), status, fx, meters, engine up/down
  GET  /api/events?cid=N      SSE: param changes (this browser's own writes are NOT echoed back), fx, status, meters, hits
  POST /api/set {id,v,cid}  /api/fx {id,on,cid}  /api/macro {k,v}  /api/fsr {v}  /api/audition {kind,n,vel,ms}
  GET  /api/presets  POST /api/preset/save {name,scope}  /api/preset/load {name,cid}   GET /api/samples  POST /api/sample/load {slot,file}
  GET  /api/health
"""
import argparse
import json
import os
import queue
import re
import select
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = {"/": ("index.html", "text/html; charset=utf-8"), "/index.html": ("index.html", "text/html; charset=utf-8"),
          "/app.js": ("app.js", "application/javascript; charset=utf-8"), "/style.css": ("style.css", "text/css; charset=utf-8")}


class EngineLink:
    """One persistent TCP connection to the engine's control socket, reconnecting forever. Requests are tagged; events fan out to listeners."""

    def __init__(self, host, port, on_event=None, on_state=None):
        self.addr = (host, port)
        self.on_event, self.on_state = on_event, on_state
        self.sock = None
        self.up = False
        self.lock = threading.Lock()            # serialises sends
        self.pending = {}                        # tag -> (Event, [reply])
        self.tagn = 0
        self.cid = 0
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.stop = False

    def start(self):
        self.thread.start()

    def _run(self):
        backoff = 0.5
        while not self.stop:
            try:
                s = socket.create_connection(self.addr, timeout=2)
                s.settimeout(None)
                s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                self.sock = s
                self.up = True
                backoff = 0.5
                threading.Thread(target=self._after_connect, daemon=True).start()
                self._read(s)
            except OSError:
                pass
            self.up = False
            self.sock = None
            for tag, (ev, box) in list(self.pending.items()):
                box.append(None)
                ev.set()
            self.pending.clear()
            if self.on_state:
                self.on_state(False)
            time.sleep(backoff)
            backoff = min(5.0, backoff * 1.7)

    def _after_connect(self):
        h = self.request("hello", timeout=3)
        if h and h.get("ok"):
            self.cid = h.get("cid", 0)
            self.request("sub", timeout=3)
            if self.on_state:
                self.on_state(True)

    def _read(self, s):
        buf = b""
        while True:
            chunk = s.recv(262144)
            if not chunk:
                return
            buf += chunk
            while True:
                i = buf.find(b"\n")
                if i < 0:
                    break
                line, buf = buf[:i].decode("utf-8", "replace"), buf[i + 1:]
                if line.startswith("R "):
                    _, tag, js = (line.split(" ", 2) + [""])[:3]
                    ent = self.pending.pop(tag, None)
                    if ent:
                        try:
                            ent[1].append(json.loads(js))
                        except ValueError:
                            ent[1].append({"err": "badjson"})
                        ent[0].set()
                elif line.startswith("E ") and self.on_event:
                    try:
                        self.on_event(json.loads(line[2:]))
                    except ValueError:
                        pass

    def request(self, cmd, timeout=3.0):
        """Returns the reply dict, or None when the engine is down / does not answer."""
        s = self.sock
        if not s or not self.up and cmd != "hello":
            return None
        with self.lock:
            self.tagn += 1
            tag = "w%d" % self.tagn
            ev, box = threading.Event(), []
            self.pending[tag] = (ev, box)
            try:
                s.sendall((tag + " " + cmd + "\n").encode())
            except OSError:
                self.pending.pop(tag, None)
                return None
        if not ev.wait(timeout):
            self.pending.pop(tag, None)
            return None
        return box[0] if box else None


class Hub:
    """Server-side model of the engine (so a page load is one fast GET) and the SSE fan-out."""

    def __init__(self, link_host, link_port, meta_path):
        with open(meta_path) as f:
            self.meta = json.load(f)
        self.schema = None
        self.values = {}                         # id -> [v, src, cid]
        self.status = {}
        self.fx = {}
        self.meter = [0, 0]
        self.clients = {}                        # cid -> queue
        self.holds = {}                          # cid -> set(fx ids) held by that browser
        self.lock = threading.Lock()
        self.rev = 0
        self.link = EngineLink(link_host, link_port, self.on_event, self.on_state)

    # ---- engine -> hub
    def on_state(self, up):
        if up:
            threading.Thread(target=self.refresh, daemon=True).start()
        else:
            self.broadcast({"e": "engine", "up": False})

    def refresh(self):
        sc = self.link.request("schema", timeout=10)
        if sc and sc.get("ok"):
            self.schema = sc
        vs = self.link.request("values", timeout=10)
        if vs and vs.get("ok"):
            with self.lock:
                self.values = {row[0]: row[1:] for row in vs["v"]}
        st = self.link.request("status")
        if st and st.get("ok"):
            self.status = st
        fx = self.link.request("fxstate")
        if fx and fx.get("ok"):
            self.fx = fx
        self.broadcast({"e": "engine", "up": True})
        self.broadcast({"e": "resync"})

    def on_event(self, ev):
        k = ev.get("e")
        if k == "p":
            with self.lock:
                for id_, v, src, cid in ev["c"]:
                    self.values[id_] = [v, src, cid]
        elif k == "s":
            self.status = ev
        elif k == "f":
            self.fx = ev
        elif k == "m":
            self.meter = [ev["l"], ev["r"]]
        elif k == "resync":
            threading.Thread(target=self.refresh, daemon=True).start()
            return
        self.broadcast(ev)

    # ---- hub -> browsers
    def broadcast(self, ev):
        with self.lock:
            targets = list(self.clients.items())
        for cid, q in targets:
            out = ev
            if ev.get("e") == "p":                       # the echo rule: a browser is not told about its own writes (src 3 = web, cid = its id)
                rows = [r for r in ev["c"] if not (r[2] == 3 and r[3] == cid)]
                if not rows:
                    continue
                out = {"e": "p", "c": rows}
            try:
                q.put_nowait(out)
            except queue.Full:                           # a stuck browser: drop its backlog and make it re-read everything
                try:
                    while True:
                        q.get_nowait()
                except queue.Empty:
                    pass
                q.put_nowait({"e": "resync"})

    def add_client(self, cid):
        q = queue.Queue(maxsize=2000)
        with self.lock:
            self.clients[cid] = q
        return q

    def drop_client(self, cid, q):
        with self.lock:
            if self.clients.get(cid) is q:
                del self.clients[cid]
            held = self.holds.pop(cid, set())
        for fid in held:                                 # a browser that vanished never leaves an FX stuck
            self.link.request("fx %d 0 %d" % (fid, cid))

    def track_hold(self, cid, fid, on):
        with self.lock:
            s = self.holds.setdefault(cid, set())
            (s.add if on else s.discard)(fid)


_TOK = re.compile(r"[^A-Za-z0-9_.\-]")


def tok(x, default=""):
    """One safe token for the engine's line protocol. Control-socket commands are newline separated and space split: a name carrying \n, \t or a space would
    inject a second command (e.g. a preset called "x\nset 1280 3 0"). Everything outside [A-Za-z0-9_.-] becomes "_", length capped at 64."""
    return _TOK.sub("_", str(x if x is not None else default))[:64] or default


def num(x, default=None):
    try:
        v = float(x)
        return v if v == v and abs(v) < 1e30 else default
    except (TypeError, ValueError):
        return default


def make_handler(hub, static_dir):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "pmor-web"

        def log_message(self, *a):
            pass

        def _send(self, code, body, ctype="application/json", extra=None):
            if isinstance(body, (dict, list)):
                body = json.dumps(body, separators=(",", ":"))
            if isinstance(body, str):
                body = body.encode()
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _engine(self, cmd, timeout=3.0):
            r = hub.link.request(cmd, timeout)
            if r is None:
                self._send(503, {"err": "engine-offline"})
                return None
            if r.get("err"):
                self._send(429 if r["err"] == "rate" else 400, r)
                return None
            return r

        def do_GET(self):
            u = urlparse(self.path)
            p = u.path
            if p in STATIC:
                fn, ct = STATIC[p]
                try:
                    with open(os.path.join(static_dir, fn), "rb") as f:
                        return self._send(200, f.read(), ct)
                except OSError:
                    return self._send(404, {"err": "missing"})
            if p == "/api/health":
                return self._send(200, {"ok": 1, "engine": bool(hub.link.up), "clients": len(hub.clients)})
            if p == "/api/schema":
                if not hub.schema:
                    return self._send(503, {"err": "engine-offline", "meta": hub.meta})
                return self._send(200, {"schema": hub.schema["params"], "meta": hub.meta, "up": hub.link.up})
            if p == "/api/state":
                with hub.lock:
                    vals = {str(k): v for k, v in hub.values.items()}
                return self._send(200, {"up": bool(hub.link.up), "values": vals, "status": hub.status, "fx": hub.fx, "meter": hub.meter})
            if p == "/api/status":
                r = self._engine("status")
                return r and self._send(200, r)
            if p == "/api/presets":
                r = self._engine("presets")
                return r and self._send(200, r)
            if p == "/api/samples":
                r = self._engine("samples")
                return r and self._send(200, r)
            if p == "/api/events":
                return self._sse(parse_qs(u.query))
            return self._send(404, {"err": "not-found"})

        def _peer_gone(self):
            try:
                r, _, _ = select.select([self.connection], [], [], 0)
                return bool(r) and self.connection.recv(1, socket.MSG_PEEK) == b""
            except (OSError, ValueError):
                return True

        def _sse(self, qs):
            cid = int(num((qs.get("cid") or ["0"])[0], 0)) & 0xFFFF
            if cid == 0:
                cid = 1
            q = hub.add_client(cid)
            try:
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Connection", "keep-alive")
                self.send_header("X-Accel-Buffering", "no")
                self.end_headers()
                self.wfile.write(b"retry: 1500\nevent: hello\ndata: {\"cid\":%d,\"up\":%s}\n\n" % (cid, b"true" if hub.link.up else b"false"))
                self.wfile.flush()
                last = time.time()
                while True:
                    try:
                        ev = q.get(timeout=1)
                    except queue.Empty:
                        if self._peer_gone():                        # a closed tab is noticed within ~1 s (its FX holds are released at once)
                            return
                        if time.time() - last >= 15:
                            last = time.time()
                            self.wfile.write(b": hb\n\n")           # keeps proxies/phones from dropping the stream; the page ignores it (no repaint)
                            self.wfile.flush()
                        continue
                    last = time.time()
                    self.wfile.write(b"data: " + json.dumps(ev, separators=(",", ":")).encode() + b"\n\n")
                    self.wfile.flush()
            except (OSError, ValueError):
                pass
            finally:
                hub.drop_client(cid, q)
            self.close_connection = True

        def do_POST(self):
            try:
                n = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                n = -1
            if n < 0 or n > 4096:
                self.close_connection = True                     # the unread body must not be parsed as the next keep-alive request
                return self._send(413 if n > 4096 else 400, {"err": "too-big" if n > 4096 else "length"})
            try:
                body = json.loads(self.rfile.read(n) or b"{}")
                assert isinstance(body, dict)
            except (ValueError, AssertionError):
                return self._send(400, {"err": "json"})
            p = urlparse(self.path).path
            cid = int(num(body.get("cid"), 0) or 0) & 0xFFFF
            if p == "/api/set":
                i, v = num(body.get("id")), num(body.get("v"))
                if i is None or v is None:
                    return self._send(400, {"err": "arg"})
                r = self._engine("set %d %.9g %d" % (int(i), v, cid))
                if r is not None:
                    with hub.lock:                               # our own write is not echoed by the engine to this browser: keep the model current ourselves
                        hub.values[int(i)] = [r.get("v", v), 3, cid]
                    self._send(200, r)
                return
            if p == "/api/fx":
                i, on = num(body.get("id")), 1 if body.get("on") else 0
                if i is None:
                    return self._send(400, {"err": "arg"})
                r = self._engine("fx %d %d %d" % (int(i), on, cid))
                if r is not None:
                    hub.track_hold(cid, int(i), bool(on))
                    self._send(200, r)
                return
            if p == "/api/macro":
                k, v = num(body.get("k")), num(body.get("v"))
                if k is None or v is None:
                    return self._send(400, {"err": "arg"})
                r = self._engine("macro %d %d" % (int(k), int(v)))
                return r is not None and self._send(200, r)
            if p == "/api/fsr":
                v = num(body.get("v"))
                if v is None:
                    return self._send(400, {"err": "arg"})
                r = self._engine("fsr %d" % int(v))
                return r is not None and self._send(200, r)
            if p == "/api/audition":
                kind, nn, vel = str(body.get("kind", "")), num(body.get("n")), num(body.get("vel"), 0.8)
                if kind not in ("drum", "synth", "smp") or nn is None:
                    return self._send(400, {"err": "arg"})
                r = self._engine("audition %s %d %.4g%s" % (kind, int(nn), vel, (" %d" % int(num(body.get("ms"), 400))) if kind == "synth" else ""))
                return r is not None and self._send(200, r)
            if p == "/api/preset/save":
                r = self._engine("preset_save %s %s" % (tok(body.get("name")), tok(body.get("scope"), "all")))
                return r is not None and self._send(200, r)
            if p == "/api/preset/load":
                r = self._engine("preset_load %s %d" % (tok(body.get("name")), cid))
                return r is not None and self._send(200, r)
            if p == "/api/sample/load":
                s, f = num(body.get("slot")), tok(body.get("file"))
                if s is None:
                    return self._send(400, {"err": "arg"})
                r = self._engine("load_sample %d %s" % (int(s), f))
                return r is not None and self._send(200, r)
            return self._send(404, {"err": "not-found"})

    return H


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def build(host, port, engine, meta_path=None, static_dir=None):
    eh, ep = engine.rsplit(":", 1)
    hub = Hub(eh, int(ep), meta_path or os.path.join(HERE, "data", "meta.json"))
    srv = Server((host, port), make_handler(hub, static_dir or os.path.join(HERE, "static")))
    hub.link.start()
    return hub, srv


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=8092)
    ap.add_argument("--engine", default="127.0.0.1:8093")
    a = ap.parse_args()
    hub, srv = build(a.host, a.port, a.engine)
    print("pmor-web on %s:%d -> engine %s" % (a.host, a.port, a.engine), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
