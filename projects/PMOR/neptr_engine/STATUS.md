# neptr_engine STATUS (2026-11-26)

`pmor-engine` = pmor_core (verbatim, ../pmor_core) as a native aarch64 Demiurge chain stage. Activation: ACTIVATE.md (channel table, pool audit + proposed csound fixes, clock, live.conf stanza, rollback).

Code: src/engine_core.h (event queue, any-nframes `process()`, FSR crossfade), src/ng_router.h (pool stream -> events, partitioned by channel, per-source note/FX bookkeeping), src/pool_in.h (ALSA-seq pool reader + presence), src/run_rt.h (JACK stage, deadline accounting, optional CDC/OSC), src/cdc_host.h + slotwire.h (PMOR CDC host, reuses max/pmor_host.h, max/pmor_slotsync.h), data/fxmap.tsv (neuralgrid FX slot table), tests/.
Build: `cmake -S neptr_engine -B neptr_engine/build -DCMAKE_BUILD_TYPE=Release && cmake --build ... -j2`; gate: `neptr_engine/check.sh` (niced, cores 0,1). If dev headers are absent: -DNEPTR_RT_DEPS=<dir with include/{jack,alsa,lo}>.
Result (twink, 2026-11-26): check.sh ALL PASS: pmor-engine scn == pmor_render, 217 + 80 scenarios sha256 bit-exact; pmor_render vs the x86-captured manifest within 1e-5 except 2 known aarch64 libm cases (drumv_snare_rev, seq_generative); test_hostclient, notepad, cache, slotload, compat, recycle, savepreset, boottempo, slotsync; takes (text == SMF twin == direct reference); test_cdc 38/38 against the pty sim; test_router.
Not verified: anything against the live graph / real PMOR / real neuralgrid; `pmor-engine run` has never been started (JACK/ALSA paths compile and link only).
vendor/ is the old stale snapshot of max/ (macbert/max 1e7f75f): no longer used (CMake uses ../max and ../tests).

## 2026-11-26 follow-up (second build)
Next binary `bin/pmor-engine.next` (sha256 8cc48e02f3f42cd8..., built on twink, check.sh ALL PASS incl. goldens bit-exact; the live `/opt/demiurge/bin/pmor-engine` is untouched). Adds: REV gate (`rev_gate`), grid phase lock to demiurge_clock (`clock_lock`, `clock_lead_ms`; src/clock_lock.h), state persistence (`state`; src/state_store.h), PMOR presence by USB vendor cafe only, default `run` with no args, stage wrapper copy in stage/pmor_engine.sh.
Network MIDI bridge: netbridge/ (AppleMIDI initiator + ALSA seq client neuralgrid-in, POOL_SHARING.md, user unit installed disabled, 28/28 loopback checks). Tests added to check.sh: revgate, clocklock x6, state x2, no-transmit grep; netbridge test runs from netbridge/venv on PRIME.
Not verified live: the wall-clock stamp path of the phase lock, the bridge against the real neuralgrid (no handshake was sent), `run` of the next binary.

## 2026-11-26 third build (PMOR body)
`bin/pmor-engine.next` sha256 7303384c457f..., check.sh ALL PASS (test_body 97/97, goldens bit-exact). Details and questions: PMOR_BODY.md. Not verified live.

2026-11-26 (late): `bin/pmor-engine.next` rebuilt (twink): engine-owned stutter / speed (post_fx.h), continuous macros CC112-115 (64 = bit-dry), momentary pads with no persisted latches, FSR/lidar floors for FSR-gated pads, ng presence fix (nonblocking seq), chill kick defaults. FX_AUDIT.md has the per-slot table and the measurements. NOT swapped in: NEPTR installs it. Persisted state now holds only the synth algo + engine params.

## 2026-11-26 (web UI build)
`bin/pmor-engine.next` rebuilt on twink with the control interface (src/control.h, loopback :8093) + web UI (web/, WEB_UI.md, `pmor-web.service` on :8092, running; shows "engine offline" until the swap). check.sh ALL PASS (goldens bit-exact; test_control 71 checks). Router now takes a mutex and has a web hold source; EngineCore records per-param source/cid and output peaks (no audio-path change). NOT swapped in: NEPTR installs it.

## 2026-11-26 (audit pass, README.md)
`bin/pmor-engine.next` rebuilt on twink, sha256 431ecaf44a1345d9168468439c8b95fe1e8e50696d314b749548f19af806c2e5 (the live binary is cfdf9a42...; the old candidate is kept as bin/pmor-engine.live-cfdf9a42). Adds: engine-owned LOOP (slot 15), NaN/inf event refusal, state-write retry. check.sh ALL PASS (goldens bit-exact, test_state, test_router, test_body, test_control, netbridge 47/47, LOOP, RT cost). Netbridge (file edit, live after its restart): link-loss detection 6 s (was 12 s), re-invite 0.2 s after, release of neuralgrid's held notes/FX on link loss, CK-silence + pool-share export tests. Web: command-injection fix for preset/sample names, 413 closes the connection; pmor-web restarted (the running process predated /api/status). Consolidated README.md.

## 2026-12-07 (neuralgrid master clock + OFF gate)
Source only; NOT live. netbridge ClockGate + `clock`/`neuralgrid-link` ports, pmor-clock-relay `ng_thread` (PRIME_RECOVERY/midi), engine OFF gate (src/engine_core.h gate, pool_in.h presence, ng_router.h door, conf `ng_gate`, `off_tail_ms`), test_gate + test_presence gate cases. Design and go-live: ACTIVATE.md section 13. `bin/pmor-engine.next` rebuilt (sha in the commit message / report).

2026-12-07b: next binary rebuilt on twink (TIME WARP on sampler voices, grid-locked stutter, ch15 CC116): sha256 a019af63d8ff947b9db533e1dbd5b192266d43f9d88c67561e00c61cc4e6074e. check.sh all PASS except 'netbridge loopback' (venv copied to a scratch path, unrelated). Previous .next kept as bin/pmor-engine.next.bak-20261207b.
