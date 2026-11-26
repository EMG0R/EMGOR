"""Web server tests against a fake engine socket: python3 web/tests/test_server.py   (venv python, stdlib only)"""
import http.client
import json
import os
import socket
import sys
import threading
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, HERE)
import server  # noqa: E402
from fake_engine import FakeEngine  # noqa: E402


def wait(cond, t=5.0):
    end = time.time() + t
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.02)
    return False


class SSE:
    def __init__(self, port, cid):
        self.c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        self.c.request("GET", "/api/events?cid=%d" % cid)
        self.sock = self.c.sock
        self.r = self.c.getresponse()
        self.events = []
        self.t = threading.Thread(target=self._rd, daemon=True)
        self.t.start()

    def _rd(self):
        ev = None
        try:
            while True:
                line = self.r.fp.readline()
                if not line:
                    return
                line = line.decode().rstrip("\n")
                if line.startswith("event: "):
                    ev = line[7:]
                elif line.startswith("data: "):
                    d = json.loads(line[6:])
                    d["_ev"] = ev or "message"
                    self.events.append(d)
                    ev = None
        except (OSError, ValueError):
            return

    def find(self, pred):
        return [e for e in list(self.events) if pred(e)]

    def close(self):
        try:
            self.sock.shutdown(socket.SHUT_RDWR)      # a real tab close: the FIN reaches the server even while the reader thread holds the file
            self.c.close()
        except OSError:
            pass


class T(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.eng = FakeEngine()
        cls.hub, cls.srv = server.build("127.0.0.1", 0, "127.0.0.1:%d" % cls.eng.port)
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        assert wait(lambda: cls.hub.link.up and cls.hub.schema and cls.hub.values), "hub did not connect"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.eng.stop()

    def get(self, path):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", path)
        r = c.getresponse()
        b = r.read()
        c.close()
        return r.status, b

    def post(self, path, body, raw=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("POST", path, raw if raw is not None else json.dumps(body), {"Content-Type": "application/json"})
        r = c.getresponse()
        b = r.read()
        c.close()
        try:
            return r.status, json.loads(b)
        except ValueError:
            return r.status, b

    def test_00_static_and_health(self):
        s, b = self.get("/")
        self.assertEqual(s, 200)
        self.assertIn(b"<canvas", b)
        for p, tok in (("/app.js", b"buildModel"), ("/style.css", b"--bg")):
            s, b = self.get(p)
            self.assertEqual(s, 200)
            self.assertIn(tok, b)
        self.assertEqual(self.get("/etc/passwd")[0], 404)
        self.assertEqual(self.get("/../server.py")[0], 404)
        s, b = self.get("/api/health")
        self.assertTrue(json.loads(b)["engine"])

    def test_01_schema_complete(self):
        s, b = self.get("/api/schema")
        j = json.loads(b)
        self.assertEqual(s, 200)
        self.assertEqual(len(j["schema"]), len(self.eng.schema))
        self.assertEqual([r[0] for r in j["schema"]], [r[0] for r in self.eng.schema])
        self.assertIn("synth_algos", j["meta"])

    def test_02_state_has_every_value(self):
        s, b = self.get("/api/state")
        j = json.loads(b)
        self.assertTrue(j["up"])
        self.assertEqual(len(j["values"]), len(self.eng.schema))
        self.assertEqual(j["status"]["cdc"], "READY")

    def test_03_set_reaches_engine_and_model(self):
        s, r = self.post("/api/set", {"id": 1032, "v": 3000, "cid": 11})
        self.assertEqual((s, r["v"]), (200, 3000))
        self.assertTrue(any(l.startswith("set 1032 3000 11") for l in self.eng.log))
        st = json.loads(self.get("/api/state")[1])
        self.assertEqual(st["values"]["1032"][:2], [3000, 3])

    def test_04_echo_rule(self):
        a, b = SSE(self.port, 101), SSE(self.port, 202)
        try:
            self.assertTrue(wait(lambda: a.find(lambda e: e["_ev"] == "hello") and b.find(lambda e: e["_ev"] == "hello")))
            a.events.clear(); b.events.clear()
            self.post("/api/set", {"id": 1033, "v": 0.7, "cid": 101})                 # browser A writes
            self.assertTrue(wait(lambda: b.find(lambda e: e.get("e") == "p")), "B must see A's write")
            time.sleep(0.2)
            self.assertFalse(a.find(lambda e: e.get("e") == "p"), "A must NOT get its own write back")
            a.events.clear(); b.events.clear()
            self.eng.inject(1033, 0.2, src=1, cid=0)                                   # PMOR writes: everyone, A included
            self.assertTrue(wait(lambda: a.find(lambda e: e.get("e") == "p") and b.find(lambda e: e.get("e") == "p")))
            self.eng.inject(1033, 0.4, src=3, cid=202)                                 # B's id again via the engine: only A sees it
            self.assertTrue(wait(lambda: a.find(lambda e: e.get("c") and e["c"][0][1] == 0.4)))
            time.sleep(0.2)
            self.assertFalse(b.find(lambda e: e.get("c") and e["c"][0][1] == 0.4))
            st = json.loads(self.get("/api/state")[1])
            self.assertEqual(st["values"]["1033"][0], 0.4)                            # the model follows engine-side changes (live movement)
        finally:
            a.close(); b.close()

    def test_05_fx_hold_released_when_browser_vanishes(self):
        a = SSE(self.port, 303)
        self.assertTrue(wait(lambda: a.find(lambda e: e["_ev"] == "hello")))
        self.post("/api/fx", {"id": 5, "on": True, "cid": 303})
        self.assertIn(5, self.eng.fx_held)
        self.assertTrue(wait(lambda: 5 in (self.hub.fx.get("held") or [])))
        a.close()
        self.assertTrue(wait(lambda: 5 not in self.eng.fx_held), "hold must be released when the browser's stream closes")
        self.assertTrue(any(l.startswith("fx 5 0 303") for l in self.eng.log))

    def test_06_other_writes_and_validation(self):
        self.assertEqual(self.post("/api/macro", {"k": 1, "v": 100})[0], 200)
        self.assertEqual(self.post("/api/fsr", {"v": 50})[0], 200)
        self.assertEqual(self.post("/api/audition", {"kind": "drum", "n": 3, "vel": 0.5})[0], 200)
        self.assertEqual(self.post("/api/audition", {"kind": "kazoo", "n": 3})[0], 400)
        self.assertEqual(self.post("/api/set", {"id": "x"})[0], 400)
        self.assertEqual(self.post("/api/set", None, raw="{nope")[0], 400)
        self.assertEqual(self.post("/api/set", None, raw=json.dumps({"id": 1, "v": 1, "pad": "x" * 5000}))[0], 413)
        self.assertEqual(self.post("/api/nothing", {})[0], 404)
        self.assertEqual(self.post("/api/set", {"id": 99999, "v": 1})[0], 400)             # engine says unknown
        self.assertEqual(json.loads(self.get("/api/presets")[1])["presets"][0]["name"], "p1")
        self.assertEqual(self.post("/api/preset/save", {"name": "my lead", "scope": "synth"})[1]["name"], "my_lead")
        self.assertEqual(self.post("/api/preset/load", {"name": "p1", "cid": 4})[1]["applied"], 5)
        self.assertTrue(json.loads(self.get("/api/samples")[1])["ok"])
        self.assertEqual(self.post("/api/sample/load", {"slot": 2, "file": "k.aud"})[0], 200)

    def test_06b_no_command_injection_through_names(self):
        n0 = len(self.eng.log)
        self.post("/api/preset/save", {"name": "x\nset 1280 3 0", "scope": "all\nfx 5 1 0"})
        self.post("/api/preset/load", {"name": "a\tb\r\nset 1 1 0", "cid": 2})
        self.post("/api/sample/load", {"slot": 1, "file": "k.aud\nset 1280 7 0"})
        new = self.eng.log[n0:]
        self.assertEqual(len(new), 3, new)                                                       # exactly one engine command per request, no injected second line
        self.assertTrue(all(not c.startswith(("set ", "fx ")) for c in new), new)
        # a negative / junk Content-Length is refused, and a 413 closes the connection (the unread body is never parsed as a request)
        self.assertEqual(self.post("/api/set", None, raw=json.dumps({"id": 1, "v": 1, "pad": "x" * 5000}))[0], 413)

    def test_07_engine_rate_limit_is_429(self):
        self.eng.refuse.add("set")
        try:
            self.assertEqual(self.post("/api/set", {"id": 1032, "v": 1})[0], 429)
        finally:
            self.eng.refuse.discard("set")

    def test_08_engine_offline_and_recovery(self):
        a = SSE(self.port, 404)
        self.assertTrue(wait(lambda: a.find(lambda e: e["_ev"] == "hello")))
        a.events.clear()
        self.eng.kill_connections()
        self.assertTrue(wait(lambda: not self.hub.link.up))
        self.assertEqual(self.post("/api/set", {"id": 1032, "v": 1})[0], 503)
        self.assertEqual(self.get("/api/presets")[0], 503)
        self.assertTrue(wait(lambda: a.find(lambda e: e.get("e") == "engine" and e["up"] is False)), "browsers are told the engine went away")
        s, b = self.get("/api/schema")
        self.assertIn(s, (200, 503))                                                    # cached schema may still be served; never a crash
        self.assertTrue(wait(lambda: self.hub.link.up, 10), "the link reconnects by itself")
        self.assertTrue(wait(lambda: a.find(lambda e: e.get("e") == "engine" and e["up"] is True)))
        self.assertTrue(wait(lambda: a.find(lambda e: e.get("e") == "resync")), "and the page is told to re-read everything")
        self.assertEqual(self.post("/api/set", {"id": 1032, "v": 2})[0], 200)
        a.close()

    def test_09_page_stays_quiet_when_nothing_changes(self):
        a = SSE(self.port, 505)
        self.assertTrue(wait(lambda: a.find(lambda e: e["_ev"] == "hello")))
        time.sleep(0.2)
        a.events.clear()
        time.sleep(1.5)
        self.assertEqual(a.events, [], "an idle engine produces no SSE data events")
        a.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
