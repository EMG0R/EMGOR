#!/usr/bin/env bash
# tools/test-all.sh - node suite summary + headless browser runner (args go to test-browser.mjs; default --smoke).
cd "$(dirname "$0")/.."
rc=0
bash tools/test-node.sh 2>&1 | grep -E '^(# |ℹ )(pass|fail|todo) '
[ "${PIPESTATUS[0]}" -eq 0 ] || rc=1
node tools/test-browser.mjs "$@" || rc=1
exit $rc
