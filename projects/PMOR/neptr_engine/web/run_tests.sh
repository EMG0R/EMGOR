#!/usr/bin/env bash
# web UI tests: server vs a fake engine socket, then the headless page check (node, DOM shim). No audio, no engine, no internet.
set -e
cd "$(dirname "$0")"
[ -x venv/bin/python ] || python3 -m venv venv
./venv/bin/python -W ignore tests/test_server.py
./venv/bin/python -W ignore tests/test_page.py
