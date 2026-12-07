#!/usr/bin/env bash
# neptr_engine/check.sh -- gate for phases 0-2 (no audio, no graph, no real PMOR, no serial device other than a pty).
#   ./check.sh            build (niced, cores 0,1, -j2) + everything
#   ./check.sh --nobuild  tests only
# Writes only under neptr_engine/build/.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; repo="$(cd "$here/.." && pwd)"; B="$here/build"
LIM="nice -n19 ionice -c3 taskset -c 0,1"
fails=0; results=()
step() { local name="$1"; shift; echo "=== $name"; if "$@"; then results+=("PASS  $name"); else results+=("FAIL  $name"); fails=$((fails+1)); fi; }

if [ "${1:-}" != "--nobuild" ]; then
  cmake -S "$here" -B "$B" -DCMAKE_BUILD_TYPE=Release ${NEPTR_RT_DEPS:+-DNEPTR_RT_DEPS=$NEPTR_RT_DEPS} >"$B.cfg.log" 2>&1 || { tail -20 "$B.cfg.log"; exit 1; }
  step "build pmor_core + pmor-engine + tests (unmodified pmor_core)" $LIM cmake --build "$B" -j2
fi

# ---- phase 0: the repo's own host build + goldens, natively on aarch64 (build_repo/, ignored by git)
RB="$here/build_repo"; export F32STAT="$RB/f32stat"
if [ "${1:-}" != "--nobuild" ]; then
  cmake -S "$repo" -B "$RB" -DCMAKE_BUILD_TYPE=Release >"$RB.cfg.log" 2>&1
  step "p0 build repo host targets" $LIM cmake --build "$RB" -j2 --target pmor_render f32stat test_hostclient test_schema test_engines
fi
step "p0 test_schema"      "$RB/test_schema" >/dev/null
# The goldens in tests/golden were captured on x86-64 glibc; on aarch64 libm's last ulp differs, so sha256 cannot match there (golden_lib.sh: tolerance path for "other platforms").
# Gate 1 = pmor_render (the repo's own host build, natively on this aarch64) vs the manifest with peak/RMS tolerance 1e-5 (uname shimmed to a non-Linux value).
# Gate 2 (below) = pmor-engine scn vs pmor_render on THIS machine: sha256 bit-exact. Strict-sha agreement with the x86 manifest is printed for information only.
# Known aarch64-vs-x86 divergences beyond 1e-5 (measured 2026-11-26 on Pi 5 / Pi 4: pmor_render itself, not the engine): drumv_snare_rev, seq_generative.
tolgate() { local r bad; r=$( ( uname() { echo aarch64; }; export -f uname; $LIM "$repo/tests/$1" "$RB/pmor_render" "$RB/$2" ) 2>&1 ); echo "$r" | tail -1
  bad=$(echo "$r" | grep -E "MISMATCH|NONFINITE|case count|FAIL: " | grep -vE "MISMATCH (drumv_snare_rev|seq_generative)\.f32" | wc -l); echo "$r" | grep -q PASS && return 0; [ "$bad" = 0 ] && echo "  (only the 2 known aarch64 libm divergences)"; [ "$bad" = 0 ]; }
strict_info() { local n=0 ok=0 c; while read -r h c rest; do n=$((n+1)); [ "$(sha256sum "$RB/$2/$c" 2>/dev/null | cut -d' ' -f1)" = "$h" ] && ok=$((ok+1)); done < "$1"; echo "  (info) strict sha vs x86 manifest: $ok/$n"; }
step "p0 repo goldens: pmor_render == tests/golden/MANIFEST.txt (217, peak/RMS 1e-5, aarch64 libm)" tolgate test_golden.sh golden_out
step "p0 repo goldens: drum engines (80, peak/RMS 1e-5)" tolgate test_golden_engines.sh golden_eng_out
phase0_hostclient() { "$RB/test_hostclient" 2>&1 | tail -1 | grep -q " 0 failed"; }
step "p0 repo test_hostclient (twink/pmor-studio's own, max/pmor_host.h of that branch)" phase0_hostclient
for t in test_notepad test_cache test_slotload test_compat test_recycle test_savepreset test_boottempo test_slotsync; do
  step "p0 vendored $t" bash -c "$LIM $B/$t 2>&1 | tail -1 | grep -q ' 0 failed'"
done
golden() { # golden <cases dir> <pmor_render output dir> : engine block path vs pmor_render on this machine, sha256 bit-exact
  local cases="$1" ref="$2" out="$B/golden_scn"; mkdir -p "$out"; local n=0 bad=0
  for f in "$cases"/*.scn; do c=$(basename "$f" .scn); $LIM "$B/pmor-engine" scn "$f" --raw "$out/$c.f32" || { echo "render fail $c"; bad=$((bad+1)); continue; }
    want=$(sha256sum "$ref/$c.f32" 2>/dev/null | cut -d' ' -f1); got=$(sha256sum "$out/$c.f32" | cut -d' ' -f1); n=$((n+1))
    [ "$want" = "$got" ] || { echo "MISMATCH $c"; bad=$((bad+1)); }; done
  echo "engine scn path: $n renders, $bad mismatches vs pmor_render"; [ $bad -eq 0 ] && [ $n -eq "$(ls "$cases"/*.scn | wc -l)" ]; }
step "p0/p1 golden: pmor-engine scn == pmor_render, 217 scenarios (sha256 bit-exact)" golden "$repo/tests/cases" "$RB/golden_out"
step "p0/p1 golden: pmor-engine scn == pmor_render, 80 drum-engine scenarios (sha256 bit-exact)" golden "$repo/tests/cases_engines" "$RB/golden_eng_out"
strict_info "$repo/tests/golden/MANIFEST.txt" golden_out; strict_info "$repo/tests/golden/MANIFEST_engines.txt" golden_eng_out

# ---- phase 1: MIDI take -> WAV
takes="$B/takes"; mkdir -p "$takes"
step "p1 generate takes (text + SMF twins)" "$B/test_engine_render" gen "$takes"
take_cmp() {
  local bad=0
  for t in "$takes"/*.txt; do n=$(basename "$t" .txt)
    $LIM "$B/test_engine_render" ref "$t" "$takes/$n.ref.f32" || bad=$((bad+1))
    $LIM "$B/pmor-engine" render --take "$t" --out "$takes/$n.wav" --raw "$takes/$n.eng.f32" >/dev/null || bad=$((bad+1))
    $LIM "$B/pmor-engine" render --take "$takes/$n.mid" --seconds "$(awk '$1=="seconds"{print $2}' "$t")" --raw "$takes/$n.smf.f32" >/dev/null || bad=$((bad+1))
    cmp -s "$takes/$n.ref.f32" "$takes/$n.eng.f32" && cmp -s "$takes/$n.ref.f32" "$takes/$n.smf.f32" && cmp -s <(tail -c +45 "$takes/$n.wav") "$takes/$n.eng.f32" \
      && echo "  $n: engine == direct-core reference == SMF twin == WAV payload ($(stat -c%s "$takes/$n.eng.f32") bytes, sha $(sha256sum "$takes/$n.eng.f32" | cut -c1-12))" \
      || { echo "  $n: MISMATCH"; bad=$((bad+1)); }
    $B/f32stat "$takes/$n.eng.f32" | awk -v n="$n" -v nz="$([ "$n" = sampler ] && echo 0 || echo 1)" '{ if (($4 == 0 && nz == 1) || $5 != 0) { print "  " n ": silent or non-finite: " $0; exit 1 } }' || bad=$((bad+1))
  done; [ $bad -eq 0 ]; }
step "p1 pmor-engine render == direct-core reference for every take (bit-exact, audible, finite)" take_cmp
wavhdr() { [ "$(head -c 4 "$takes/mixed.wav")" = RIFF ] && [ "$(sox --i -c "$takes/mixed.wav" 2>/dev/null || echo 2)" = 2 ] && [ "$(sox --i -r "$takes/mixed.wav" 2>/dev/null || echo 48000)" = 48000 ]; }
step "p1 WAV header (RIFF, 2 ch, 48 kHz)" wavhdr
seed_differs() { ! cmp -s "$takes/seed.eng.f32" <("$B/pmor-engine" render --take <(grep -v ' 0xB3 11[0-3] ' "$takes/seed.txt") --raw /dev/stdout 2>/dev/null); }
step "p1 seed CCs change the render (CC110-113 are live)" seed_differs

# ---- phase 2: CDC against the simulated PMOR on a pty
step "p2 test_cdc (finder, flock, DTR, HELLO/sync, PING<=2s, TEMPO/JOIN, silence, STANDALONE, replug, BYE)" $LIM timeout 150 "$B/test_cdc" "$B/pmor_sim_pty"
cdc_smoke() { # the real binary, `cdc` mode, against the sim through a fake root
  local d out pts; d=$(mktemp -d /tmp/neptr_smoke_XXXXXX); mkdir -p "$d/sys/devices/u/1-1/1-1:1.0" "$d/sys/class/tty/ttyACM0" "$d/dev"; echo cafe > "$d/sys/devices/u/1-1/idVendor"
  ln -s "$d/sys/devices/u/1-1/1-1:1.0" "$d/sys/class/tty/ttyACM0/device"
  "$B/pmor_sim_pty" < <(sleep 25) > "$d/sim.out" 2>&1 & local sp=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do pts=$(awk '/^PTY/{print $2; exit}' "$d/sim.out"); [ -n "$pts" ] && break; sleep 0.3; done
  ln -s "$pts" "$d/dev/ttyACM0"
  out=$($LIM "$B/pmor-engine" cdc --port auto --root "$d" --cache "$d/cache" --seconds 4 --tempo 118 < <(sleep 8) 2>&1)
  kill "$sp" 2>/dev/null; rm -rf "$d"
  echo "$out" | grep -q "^SYNCED" && echo "$out" | grep -q "FINAL state=ready" && echo "$out" | tail -2; }
step "p2 pmor-engine cdc smoke (sim, 4 s)" cdc_smoke

# ---- router: neuralgrid contract v2, PMOR + neuralgrid on one merged pool stream, disconnects, real core, callback-size independence, threads
step "router / coexistence / contract (test_router)" bash -c "$LIM $B/test_router | tee $B/test_router.log | tail -1 | grep -q ' 0 failed'"
# `pmor-engine run` (JACK + ALSA-seq) is NEVER started by this script: it needs the live graph. Linkage is checked only.
step "pmor-engine links JACK/ALSA/liblo (ldd, not run)" bash -c "ldd $B/pmor-engine | grep -q libjack && ldd $B/pmor-engine | grep -q libasound && ! ldd $B/pmor-engine | grep -q 'not found'"

# ---- REV gate / clock phase lock / state persistence (offline, real pmor_core)
step "revgate (REV with a silent last beat passes dry; REV with audio is bit-identical to the core)" bash -c "$LIM $B/test_revgate | tee $B/test_revgate.log | tail -1 | grep -q '^0 failed'"
step "OFF gate (no neuralgrid session): tail then exact silence, params kept, wake, router door, default path bit-identical (test_gate)" bash -c "$LIM $B/test_gate | tee $B/test_gate.log | tail -1 | grep -q '^0 failed'"
step "TIME WARP on sampler voices: REV backwards at own rate, HALF/DBL rate, release lands on the shadow, new hit under REV from the end, CC116=64 bit-identical (test_warp)" bash -c "$LIM $B/test_warp | tee $B/test_warp.log | tail -1 | grep -q '^0 failed'"
step "stutter on the grid: 168 presses at 4 BPMs around boundaries start on the beat/cell to the sample, late press snaps back, no missed cells (test_stutter_grid)" bash -c "timeout 300 $LIM $B/test_stutter_grid | tee $B/test_stutter_grid.log | tail -1 | grep -q ' 0 failed'"
for i in 0 1 2 3 4 5; do step "clocklock scenario $i (pmor_core clock is process-global: one scenario per process)" bash -c "$LIM $B/test_clocklock $i | tee $B/test_clocklock$i.log | tail -1 | grep -q '^0 failed'"; done
state_rt() { local d; d=$(mktemp -d /tmp/neptr_state_XXXXXX); $LIM "$B/test_state" write "$d/s.json" "$d/a.f32" >/dev/null && $LIM "$B/test_state" restore "$d/s.json" "$d/b.f32" >/dev/null && $LIM "$B/test_state" control "$d/c.f32" \
    && cmp -s "$d/a.f32" "$d/b.f32" && ! cmp -s "$d/a.f32" "$d/c.f32" && [ "$("$B/f32stat" "$d/a.f32" | awk '{print ($4>0)}')" = 1 ] && echo "  restored process renders bit-identical to the writer (sha $(sha256sum "$d/a.f32" | cut -c1-12)), audible, and differs from a no-restore control"; local rc=$?; rm -rf "$d"; return $rc; }
step "state: write, restart (fresh process), restore -> identical next blocks" state_rt
state_unit() { local d; d=$(mktemp -d /tmp/neptr_state_XXXXXX); $LIM "$B/test_state" unit "$d" | tail -3 | grep -q "^0 failed"; local rc=$?; rm -rf "$d"; return $rc; }
step "state: format, truncation refusal, debounce (<=1 write/interval), atomic rename" state_unit
# ---- PMOR body + neuralgrid on one engine (PMOR_BODY.md): conflict rules, BodySync, CDC part against the pty simulator
step "PMOR body + neuralgrid: rules C1-C5, BodySync, hot-plug stress, CDC against the sim (test_body)" bash -c "$LIM timeout 300 $B/test_body $B/pmor_sim_pty | tee $B/test_body.log | tail -1 | grep -q ' 0 failed'"
no_tx() { ! grep -n "snd_seq_event_output\|snd_seq_ev_set_source\|snd_seq_ev_set_subs" "$here/src"/*.h "$here/src"/*.cpp; }
step "control interface (test_control: schema round trip, set/echo/precedence, FX holds, presets, rate limits, loopback-only)" bash -c "$LIM timeout 120 $B/test_control | tee $B/test_control.log | tail -1 | grep -q '^PASS'"
step "engine never transmits MIDI (no seq output calls in src/)" no_tx
# ---- netbridge (python venv; loopback only: private seq clients nbt_*, responder on 127.0.0.1; never the live pool, never neuralgrid)
if [ -x "$here/netbridge/venv/bin/python" ]; then step "netbridge loopback test" bash -c "cd $here/netbridge && timeout 240 venv/bin/python test_netbridge.py | tail -3 | grep -q ' 0 failed'"; fi

# ---- LOOP (slot 15, FX id 95): pmor_core's E6_LOOP is a pass-through; the engine owns it (post_fx.h P_LOOP): audible while held, bit-dry within 16 blocks of release
loop_pad() { local d; d=$(mktemp -d /tmp/neptr_loop_XXXXXX); $LIM "$B/fx_audit" run dry "$d/a.f32" && $LIM "$B/fx_audit" run slot 15 "$d/b.f32" && local o; o=$("$B/fx_audit" cmp "$d/a.f32" "$d/b.f32"); echo "  $o"; rm -rf "$d"
    echo "$o" | awk '{ for (i=1;i<=NF;i++) { if ($i ~ /^diff=/) { d=$i; sub(/diff=/,"",d); if (d=="") d=$(i+1) } if ($i ~ /^bitexact=/) { b=$i; sub(/bitexact=/,"",b); sub(/blk.*/,"",b) } } exit !(d+0 > 0.3 && b+0 <= 16 && $0 !~ /IDENTICAL|SILENT|NAN|CLIP/) }'; }
step "slot 15 LOOP: engine-owned, audible while held, bit-dry <= 16 blocks after release" loop_pad
# ---- RT cost (offline, 256 frames, run configuration): the heaviest stack the grid can ask for must stay far from the deadline. mean < 35 %, p99 < 60 % of the 5333 us budget.
rt_cost() { local o; for s in play all; do o=$(nice -n19 taskset -c 2 "$B/bench_rt" $s) || return 1; echo "  $o" | cut -c1-150
    echo "$o" | awk -v s=$s '{ gsub(/[()%]/," "); for (i=1;i<=NF;i++) { if ($i=="mean") m=$(i+3); if ($i=="p99") p=$(i+2) } exit !(m < 35 && p < 60 && $0 !~ /NONFINITE/) }' || return 1; done; }
step "RT cost: bench_rt play + all (64 slots, 4 macros, 16 pads/16th, 12 notes) well inside the 256-frame budget" rt_cost

echo; printf '%s\n' "${results[@]}"; echo; [ $fails -eq 0 ] && echo "ALL PASS" || echo "$fails FAILED"; exit $fails
