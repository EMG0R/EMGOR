#!/usr/bin/env bash
# bench_rt.sh BUILD_DIR : worst-case render cost table (256 frames). Run on twink (or any spare Pi 5), never on the live rig: niced, one core.
B="${1:-build}"; run() { nice -n19 taskset -c 2 "$B/bench_rt" "$@"; }
for s in idle play slots all "macros:0" "macros:1"; do run "$s"; done
echo "--- per slot (play + one ch15 slot held), sorted by max"
for n in $(seq 0 63); do run "slot:$n"; done | sort -k5 -n -r | head -12     # column 5 = mean us
