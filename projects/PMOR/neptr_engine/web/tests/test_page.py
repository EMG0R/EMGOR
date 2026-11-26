"""Runs page_check.js (node) against the real web server + a fake engine: python3 web/tests/test_page.py"""
import os
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, HERE)
import server  # noqa: E402
from fake_engine import FakeEngine  # noqa: E402

eng = FakeEngine()
hub, srv = server.build("127.0.0.1", 0, "127.0.0.1:%d" % eng.port)
threading.Thread(target=srv.serve_forever, daemon=True).start()
end = time.time() + 8
while time.time() < end and not (hub.link.up and hub.schema and hub.values):
    time.sleep(0.05)
r = subprocess.run(["node", os.path.join(HERE, "page_check.js"), "http://127.0.0.1:%d" % srv.server_address[1]], timeout=120)
srv.shutdown()
eng.stop()
sys.exit(r.returncode)
