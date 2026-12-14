# PMOR upgrade: roadmap and goalposts (EMGOR 2026-12-10)


> **ARCHIVED 2026-12-14 (EMGOR).** All of it is parked: PMOR engine work, the NEPTR grid FX bus (pmorfx) and this roadmap. The new synth replaces it. The default patch is standard NEPTR with no PMOR. The old setup is kept as DEMIURGE patch `pmor_archive`. Code is frozen at these tags:
> - `archive/pmorfx-20261214` (NEPTR_SYNC)
> - `archive/acid-20261214` (EMGOR)
> - `archive/acid-wip-prime-20261214-20261214` (EMGOR)
>
> Research in `glitch_research/` and `GLITCH_SYSTEM.md` stays live input for the new synth.
EMGOR's brief:

- "want this all implemented into the pmor system, everything we started on … we r gonna need goalposts bc ik ur gonna not get this right first … confirming when shit is rly working and iteration one section at a time after u get it started / done first pass."
- "acid bass filters should be in pmor but effect processing should be neptr."

The research behind every section is in `docs/glitch_research/` (index: `GLITCH_SYSTEM.md`).

## Decisions locked (EMGOR, 2026-12-10, his own window)

- **Split:**
  - PMOR = sound: voices, the sequencer, and in-voice filters such as the acid diode ladder.
  - NEPTR = effects processing.
- **Where it runs:** the Pi 5 first. The DSP core is portable, so a subset can run on Daisy later, and the code can be pulled back into M4L and Daisy builds.
- **New synth engine:** clean slate, with no compatibility with the old PMOR sounds. All of humanity's synthesis methods go into one engine, drums are the same voice as the synth, and it includes deep analog modelling (Juno, Moog, OB, MS-20, 303 and more).
- **AI:** lives inside the instrument as a way to play it: text to patch, audio to patch, evolve and breed, a neural voice, and a generative partner.
- **Sequencer:** lives in the C++ core. The engine becomes the clock master. neuralgrid becomes the controller and display.
- **FX page:** keep the centre 16 FX (PMOR bank 1). Replace the outer 48 with the coolest effects, processed in NEPTR.
- **Licensing:** not a concern, GPL is fine.
- **Other engines:** Csound, ChucK, SuperCollider, Strudel and Faust are reachable from the new build.

## How a section is confirmed: the goalpost ladder

Every section climbs the same five rungs, in order. A section is only DONE at G4, and G4 is EMGOR's word in his own window. A bus message never counts.

| rung | name | who checks | what it proves |
|---|---|---|---|
| **G0** | Spec | EMGOR skims it | The section's contract is written: behaviour, numbers, and the tests that will judge it. |
| **G1** | Machine tests | automated, on twink | Builds clean. The contract checks pass: no NaN, peaks, DC, bit-dry when idle, CPU budget, determinism. Nothing reaches PRIME before G1 passes. |
| **G2** | Listening pack | EMGOR's ears, on his phone | Offline renders, a WAV per feature at low, mid and high intensity, published as a page he can play. No live audio is touched. He marks each item good, meh or bad, and bad or meh sends it back to G1 with his note. |
| **G3** | Staged | EMGOR permits the restart | The new binary or orchestra is installed next to the live one, with a backup and a one-command rollback. It goes live only at a restart he permits. |
| **G4** | Played | EMGOR, at the rig | He plays it on the grid or NEPTR and says it works. Commit, push, and mark DONE in this file. |

The rules for running the ladder:

- **Iteration.** The first pass climbs every section to G1 and G2. After that we iterate one section at a time, and the next section starts only when the current one is at G4 or EMGOR parks it.
- **Rollback.** Every G3 keeps the previous artifact as `*.bak-<date>` and a single rollback line in `STATUS.md`.
- **No live testing.** Nothing is tested on PRIME's live audio. Renders run on twink, and PRIME only ever runs what passed G1 and G2.
- **Tracker.** The section table at the bottom is the single source of truth for status.

## Sections, in build order

### S1: PMOR FX bus in NEPTR, the outer 48 pads
- **Spec:** `NEPTR_phase4/docs/PMORFX_SPEC.md` (branch `pmorfx`).
- **G1:** every slot passes all of these:
  - diff ≥ 0.25 on a plain press
  - no NaN
  - peak ≤ 0.98
  - |DC| ≤ 0.01
  - bit-dry after release plus tail
  - idle cost < 1 %
  - a 4-pad stress test is clean
- **G2:** 48 × 3-intensity WAV pack.
- **G3:** Csound restart, which needs his OK. `fxmap.tsv` outer slots are set to `-` in the same release.
- **G4:** EMGOR plays all 48 from the grid.

### S2: centre-16 fixes in pmor-engine
- **Problems:**
  - HALF and DBL are dead from the grid, because CC116 32/96 only warps sampler voices.
  - CC114-high and DIST carry DC (-0.19 and -0.09).
  - The CC114-low crush is barely audible.
  - The FSR floor is too low for FREEZ, LPF, DSTRY, OCT± and ISO-LO.
  - LPF collapses to mono.
- **G1:** fx_audit shows every centre slot at diff ≥ 0.25 on a plain press, |DC| ≤ 0.01, HALF and DBL audible from CC116, and selftest at 0 failed.
- **G2:** a 16 × 3 pack.
- **G3/G4:** pmor-engine restart.

### S3: acid and analog filters in the PMOR voice
- **Spec:** an ACID synth algorithm with saw/square, a 303 diode ladder, env-mod, accent, slide and real glide, plus a filter-model selector on every algorithm: current, Moog ladder (ZDF), diode, MS-20 K35, OB SEM SVF and Juno OTA.
- **Default:** the current filter stays the default, so the goldens stay bit-exact.
- **G1:** goldens pass, each filter model is stable at maximum resonance across 20 Hz to 20 kHz cutoff, there is no NaN, and the self-oscillation pitch tracks within 20 cents.
- **G2:** an acid line pack per filter model.
- **G4:** played from the grid synth page. Program Change 8 selects ACID.

### S4: hard drums
- **Changes:**
  - Raise the drum voice cap from 4 to 16.
  - Add a per-voice transient shaper and a clipper.
  - Add the drum-bus chain: glue compressor, OTT-style multiband, saturation, clipper and limiter.
  - Add per-hit variation and velocity-to-timbre.
  - Add hard-kick recipes (three layers, pitch sweep tables).
- **G1:** the drum bus reaches -9 to -7 LUFS short-term on the test pattern, peaks stay ≤ -0.3 dBFS, there is no DC, CPU is ≤ 15 % of one core for 8 voices with the full chain, and per-hit variation is non-zero but deterministic per seed.
- **G2:** A/B pack against the current kit.

### S5: sequencer in the C++ core
- **Engine side:**
  - Step model: 960 PPQN, conditions (%, A:B, FILL, PRE/NEI, 1ST, play/skip), ratchets with velocity curves, micro-timing, p-locks, Euclid with rotation, Cirklon-style accumulators, polymeter, scatter cells, and a seeded RNG.
  - The engine becomes the clock master.
- **neuralgrid side:** the grid becomes controller plus display (LED state returns from the engine). The neuralgrid agent makes the changes to the grid app, briefed with the spec.
- **G1:** sample-accurate timing tests, determinism per seed, clock jitter under 0.1 ms in render, and every condition type covered by a test.
- **G2:** a pattern pack.
- **G4:** EMGOR sequences live from the grid.

### S6: the new unified voice (clean slate)
- **Voice:** a "Cell" voice with 3 generator slots plus an exciter. The generators cover VA (polyBLEP/BLEP), FM 6-op (msfa), wavetable, the Plaits models, physical (modal, KS, waveguide, PhISEM), granular, additive and phase distortion. After them come 2 filters from the S3 models, a shaper, a VCA/LPG and sends.
- **Shared parts:** the mod matrix and the cross-method macros (BRIGHTNESS, BODY, SNAP, DECAY, MOTION, CHAOS, SPACE). Drums are presets of the same voice.
- **G1:**
  - Every generator is alias-free to the spec, under 1 % of energy above Nyquist/2 folded back on a 10 kHz sweep.
  - A CPU table per generator, measured on twink.
  - Voice allocation stays within budget.
  - A kick and a pad come from the same voice by macros alone.
- **G2:** a pack per generator and a "classics" pack (Juno pad, Moog bass, OB brass, DX EP, 808/909, 303).

### S7: parameter schema, bus and web UI lenses
- **Bus:** one JSON schema, with id, range, curve, doc, tags and mutate fields. It travels over WebSocket and OSC, and the engine is the authority.
- **First lenses:** panel, macro, performance and gene/evolve.
- **G1:** a schema round-trip test and two clients editing at once without rubber-banding.
- **G4:** EMGOR designs a sound from the phone.

### S8: presets, scenes and performance modes
- **Layers:** Engine > Patch > Kit > Pattern > Scene > Performance mode > Set, stored as JSON in git.
- **Switching:** quantized recall with SST-style held-voice tails. Scenes morph under pressure.
- **Default modes:** GLITCH DRUMS, PAD SCULPT, GENERATIVE AMBIENT and LIVE CODE.
- **G1:** recall makes no click (no discontinuity above threshold), morph is continuous, and save, load and diff are lossless.

### S9: generative
- **Content:** Tidal-style transforms as grid gestures, Grids-style maps (our own node data), Euclid, tension curves, call-and-response, and an optional Strudel sidecar.
- **Other engines:** Csound, ChucK and SC become sequencer destinations.
- **G1:** every transform is deterministic per seed and every one has a test.
- **G2:** a generative pack.

### S10: AI lenses
- **Tiers:**
  - Tier A: LLM text-to-patch from the schema docs, with validation, diff and undo.
  - Tier B: an evolve loop.
  - Tier C: audio-to-patch, trained on rendered patches.
- **G1:** generated patches validate, and undo restores the exact state.

### S11: ports
- **Daisy:** a subset build, with a CPU table on the Seed.
- **M4L:** an external wrapping the core.

## Next milestone: PRIME playable demo (EMGOR 2026-12-10)

EMGOR: "on prime full neuralgrid sequencer and fx remove octonoid for now just all 4 primary engines w thief upgrades".

The demo contains:

- The neuralgrid sequencer as it is today, plus the 4 drum voices (kick, snare, closed hat, open hat) with the club/hard bank.
- THIEF with the S3 filter models, and ACID on Program Change 8.
- The fixed centre 16 (S2), plus the 48 new NEPTR pads (S1).
- OCTANOID hidden from the grid menu, which the neuralgrid agent will do.

Each piece deploys to PRIME as soon as it passes G1. EMGOR allowed live restarts for this, 2026-12-10.

Purge order, which waits for EMGOR's go: **drum sounds first**, then every FX judged over the kept drums. The purge lives in the PMOR web UI (:8092) when EMGOR starts it, not a separate page. Prototype `docs/purge/board.html` and `catalogue.json` (448 renders) are the source.

## Voice and performance design rules (EMGOR 2026-12-10)

- **One integrated voice.** Every pad uses the same macros. An engine selector is allowed where the synthesis truly differs. There are no kick, snare or hat preset lists; the only snapshots are kits (`machinelab1`, `club1`).
- **Everything is mappable and generative.** Every parameter, engine position included, takes base + per-hit variation (seeded) + drift + step lane + synced LFO. Any of these can be driven by the grid, FSR or lidar, and engines blend as it plays. The first test is a fully generative hat.
- **Live-coding-able and chill.** Macros are mapped per beat with lanes that can be recorded while performing: hold and twist, as on Elektron. A text pattern layer (mini-notation, e.g. `hat.metal <.2 .8>*4`) sits on top in S5 and S9. Everything defaults to off, so defaults sound good and nothing demands attention.

## Critic 01 rulings (2026-12-10, `docs/critic/2026-12-10_critic_01.md`)

**Order changed: improvisation before breadth.** After the demo, the build order is:

1. **S5-lite:** sequencer with conditions, ratchets, length per track, Euclid and seeded generative.
2. **S8-lite:** scenes and quantized recall.
3. **S9-lite:** transforms as gestures.
4. **S1b:** FX as operator × target × record.
   - Operator: a pad. A second tap latches it.
   - Target: a softpot picks kick, perc, synth or all. This needs drum and synth stems from pmor-engine to NEPTR.
   - Record: a held gesture records into a 1–8 bar FX lane that replays and mutates by seed.
5. **S6:** the Cell voice.

**Accepted fixes:**

- **Press gate.** The "press = big" gate is replaced by a perceptual metric. A bare delay scores 1.54 on the current gate, so the gate can be gamed. Listening packs render at Int 0, the plain press.
- **Effect fix pass.**
  - OTT becomes a real 3-band upward/downward compressor.
  - GABBER keeps its lows and is allowed to be louder.
  - JUNO gets a BBD model, and its plain press lands in mode I+II.
  - SUBDROP gets a real sub.
  - KARPLUS and HARMONY follow the global key and scale.
- **Stage safety.** A panic gesture (ch15 CC123/120) releases all pads and cuts tails within 50 ms. Link-loss release time is measured at deploy.
- **Purge board.** Tap targets of at least 44 px, dry/FX A/B playback, and auditioning works without signing in.

**Not accepted:**

- The bus filter and drive pads do not duplicate S3/S4. They are momentary throws over the whole bus, a different job.
- Duplicates among the reverbs and delays are left to EMGOR's purge rather than pre-cut.

## Status (single source of truth)

| section | G0 | G1 | G2 | G3 | G4 | note |
|---|---|---|---|---|---|---|
| S1 PMOR FX bus (NEPTR) | ✅ spec | ⏳ building | pack published, awaiting EMGOR verdicts | | | branch NEPTR `pmorfx` |
| S2 centre-16 fixes | ✅ (FX audit 21) | ✅ 2026-12-11 twink: fx_audit selftest 80/0 failed; all 16 slots diff >= 0.25 plain press (CRUSH 0.34, WASH 1.8, LPF 0.32), |DC| <= 0.005, CC116 HALF/DBL diff 1.2/1.3 | WAVs rendered (twink `~/EMGOR_WORK/listen/s2/`, 55 files + manifest.json), not yet on a page, not heard | | | branch EMGOR `acid` 17ed4f0; ACID/PRIME not touched |
| S3 acid / analog filters | ✅ | ✅ 2026-12-11 twink: goldens unchanged (297/297 engine == pmor_render, 2 known aarch64 libm cases), 5 models stable 20 Hz-20 kHz at max res, self-osc error <= 14.8 cents (moog +0.3 diode +14.8 k35 +1.0 sem +0.2 juno +0.2), ACID PC 8 accent/slide/glide tested | WAVs rendered (twink `~/EMGOR_WORK/listen/s3/`, 18 files + manifest.json), not yet on a page, not heard | | | branch EMGOR `acid` 48c4344; ACID preset not in the patch blob yet |
| S4 hard drums | research done | | | | | |
| S5 core sequencer | research done | | | | | needs neuralgrid agent |
| S6 unified voice | research done | | | | | |
| S7 schema + web lenses | research done | | | | | |
| S8 presets / modes | research done | | | | | |
| S9 generative | research done | | | | | |
| S10 AI lenses | research done | | | | | |
| S11 Daisy / M4L ports | | | | | | |
