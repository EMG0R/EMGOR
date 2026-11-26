# neptr_engine STATUS (WIP, paused by Emory 2026-11-12)

Branch: twink/neptr-engine, based on origin/macbert/batch 6071de3ddb07c0b0327f2143841bdad4b356f5c9.
Schema pinned: 648 entries, hash D5796435 (docs/PROTOCOL.md; old 612-entry hash 776F12EA re-derived by tests/test_schema.cpp).

## What it is
Standalone aarch64 project: pmor_core (verbatim from ../pmor_core, PMOR_HOST) rendered natively as `pmor-engine`
(offline render + CDC host), plus a JACK/ALSA-seq/OSC skeleton (src/pmor_engine_jack.cpp, optional, never run).

## Done
- CMakeLists.txt: pmor_core static lib, pmor-engine, pmor_sim_pty (firmware proto core behind a pty), test_engine_render,
  test_cdc, f32stat, 8 vendored Max-side tests (vendor/, source sha in vendor/SOURCE.txt). Flags match repo host build
  (-O2, -ffp-contract=off, no fast-math) for bit-exactness.
- Last full compile (check.sh phase build) reached 100%: pmor-engine, test_engine_render, all vendored tests built clean.
- check.sh phase 0 rewritten to build the repo's own host targets into neptr_engine/build_repo (git-ignored) and run
  test_schema, repo goldens (tests/test_golden.sh, 217 per MANIFEST) and drum-engine goldens (80).
- tests/test_cdc.cpp: added assertion pinning 648 entries / hash D5796435 on the flashed-schema path.

## Half-done / NOT verified
- The final check.sh run with the new phase 0 (repo goldens 217 + 80 engines, test_cdc, pty sims) was interrupted at the
  pause; no pass/fail numbers recorded for it. Treat all phases as unverified until re-run.
- build_repo/ was previously tracked by mistake on the base; removed from the index here (git rm --cached) and ignored.
- JACK skeleton compiled only on request (-DNEPTR_ENGINE_JACK=ON); poll.h/limits.h includes added, link not confirmed.

## Next step
cd ~/PMOR_V3/neptr_engine && ./check.sh   (add --nobuild to skip the repo build). Read the first failing step in build.check.log.

## Build / run
cmake -S neptr_engine -B neptr_engine/build -DCMAKE_BUILD_TYPE=Release
nice -n 19 ionice -c3 cmake --build neptr_engine/build -j2
check.sh is long and CPU heavy; run it niced, never alongside audio work. It writes only under neptr_engine/.
