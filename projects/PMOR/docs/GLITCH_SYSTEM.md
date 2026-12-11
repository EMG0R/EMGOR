# GLITCH SYSTEM: research index and the design it produced (2026-12-10)

EMGOR's brief, in his words:

- "drum machine to be able to be glitchier / harder … audit of fx … did u bring over every pmor effect … deep research … best electronic performance glitchy drum machines and synths … my own system … generative live performance / sequencing in intentional ways based around neuralgrid and neptr … merging my synthesis and drum synthesis engines is a requirement … expansiveness of livecoding."
- Then: "i need a new synth … do all the classical shit and have many different UIs for the one synthesis engine … deep but also accessible to my humanity starting with web ui … deep preset system for performance modes … AI implementation of all of humanity's best synthesis methods … hella analog oscillator and filter tracing like juno, moog and ob … bring me everything."

Twenty-three research and audit documents sit in `glitch_research/`. The build plan with goalposts is `PMOR_UPGRADE_ROADMAP.md`.

**Evidence quality.** Every document tags its claims: [M] manual, [V] or [S] fetched source, [K] model knowledge, unverified. The master list (00) and the artist half of 18 are mostly [K]. 10, 13, 19, 1A, 30, 31 and 35 are mostly fetched primary sources. CPU figures marked "est." have not been measured.

## Audits: the state of PMOR today

- **[20] FX port.** The firmware has 128 effects and the engine has the DSP for all of them, but neuralgrid reaches only 64.
  - 9 effects were rewritten engine-side and differ from the firmware: the stutters, BZZ, HALF, DBL, STOP and LOOP.
  - 16 only sound because the router fakes FSR or lidar.
  - BND± and DETUN are weak.
  - DRONE replays its first bed forever. This bug is in the firmware too.
  - Lost: the sequencer, generative, arp, swing, FX automation, the sampler path from the grid, the IMU tilt and lidar.
- **[21] FX render, measured on twink.** All 64 slots are alive.
  - CC116 warp is inert above 0 and kills HALF and DBL.
  - CC114-high and DIST carry DC of -0.19 and -0.09.
  - CC114-low crush is weak.
  - The FSR floor of 0.6 is too low for FREEZ, LPF, DSTRY, OCT± and ISO-LO.
  - LPF collapses to mono.
- **[22] Engines.**
  - Drums are already one unified `SuperVoice` with 136 params.
  - The drum voice cap is 4, a Daisy legacy limit.
  - There is no drum-bus dynamics stage, the hats skip the saturator, and the default kick is "chill".
  - Velocity only scales the exciter, and per-hit variation is almost absent.
  - The synth has 8 algorithms, ignores velocity, and stores `glide_out` without applying it.
  - The core sequencer is disabled in notes-only mode.
- **[23] Interfaces.**
  - The grid is the sequencer (one bar, 16 steps) and the clock master. Its pads are on/off only. It has 4 FSR, 4 softpots and 4 lidar, but lidar is unmapped in PMOR mode and drum velocity is fixed at 100.
  - PMOR audio enters NEPTR after the looper and the glitch block, so it is never looped or glitched.
  - Free channel-15 CCs are 65-111 and 117-119.

## Research findings, by document

| doc | subject | key findings to steal |
|---|---|---|
| 00 | master list (50 instruments, [K]) | Octatrack, Digitakt II, Stutter Edit 2, Tidal, Torso T-1, Hapax, Rytm, Perkons, SP-404, OP-Z top the list. Gaps were filled by 19, 1A and 1B. |
| 10 | Elektron | Rytm pressure macros (one pad sweeps up to 48 locks, by pressure), the Octatrack A/B scene crossfader, the retrig rate list with velocity curve, conditions (%, A:B, FILL, PRE, NEI, 1ST; PRE/NEI chain one coin flip), Euclid with rotation, an FX track with per-step locks, Temp Save/Reload. |
| 11 | Teenage Engineering | OP-Z step components and sparks (fire on pass k of n), the Performance track at odd length (glitch drifts against the beat), EP-133 tape-stop that also slows the clock, OP-1 tombola and endless sequencers, the PO step multiplier. |
| 12 | Perkons, Torso, Polyend | T-1 roller (repeats, Pace accelerating or decelerating, Time, Choke/Tail), TEMP shadow layer, Perkons "odds", Play+ Chance (non-destructive) versus Fill/Randomize (destructive), the Tracker+ 6 roll shapes, the microGranny frozen grain loop. |
| 13 | glitch FX hardware | Always-listening capture (MOOD, Habit, Data Bender), **BendBreak** (dice per clock division: reverse, octave, tape stop, jump, repeat, silence), Blooper dropper and scrambler (random on one side of the knob, seeded on the other), Eventide StutterBurst, Thyme Robots as modulators. |
| 14 | glitch plugins | The **Move** model from Stutter Edit (a gesture is data: length, release mode, quantize, seed, and per-parameter curves over time and over amount), the Turnado one-knob-to-many plus Dictator, Glitch 2's RNG reseeded per trigger, Gross Beat's time curve, the Beat Repeat parameter set. |
| 15 | unified engines | Syntakt machines share one parameter page, Microtonic topology, Plaits HARMONICS/TIMBRE/MORPH, exciter→resonator (Collision, Chromaphone), **8 cross-voice macros**, a kick and a pad from one voice. |
| 16 | grid instruments | Kria bottom-row navigation, re-press for a sub-page, hold-to-view, Meadowphysics counters, 4 brightness levels, generate-then-edit, coprime lengths. Three 8x8 layouts: stutter/loop-cut, steps+pads+probability, generative counters. |
| 17 | live coding | The Tidal/Strudel transform catalogue, plus the rule **structure evaluated early, parameters bound late**: structure changes wait for a boundary, pressure and lidar apply at fire time. The grid can act as a pattern-tree editor with a Strudel text round trip. A C++ pattern core with about 25 transforms is recommended, with Strudel as an optional sidecar. |
| 18 | artists and generative research | Autechre's rule-systems (perform the generator's limits), Oval skip, Treanor's Max-generated material, ratchets and per-hit start offset. Ten algorithms ranked by payoff per effort: density gate, ratchets, Euclid, skip, slice shuffle, topographic map, constraint repair, tension curve, call-and-response, CA or evolution. |
| 19 | granular and buffer | Clouds and Beads internals (MIT, portable), Morphagene gene/slide/morph, Mimeophon zones, SP-404 bus FX and skip-back, the Bitbox slicer. The **GRAINBUS** design: an always-on ring plus a transient log, so slices come free. |
| 1A | sequencers and Scatter | Cirklon aux events and accumulators, MC-707 Scatter (16 cells: SEQ reorder, size, hold, retrig, reverse, mute), TR-8S sub-steps and flam, Metropolix ratchet modes and accumulator, René Seek/Sleep. A C++ **step struct at 960 PPQN with a 10-stage evaluation pipeline**. |
| 1B | hard drum DSP | Kick sweep tables by style (hard techno, gabber, glitch zap), the 3-layer kick, the gabber chain, Grids map mechanics (GPL, so we write our own nodes), Pulsar-23 Shaos, the per-voice and drum-bus HARD chain (target -9 to -7 LUFS-S, about 14 % of a core for 8 voices est.). Faust is the prototyping path to C++, Csound and Max. |
| 30 | analog modelling | ZDF ladder solve, Moog bass loss and its fixes, diode ladder (303 bottom cap halved), K35, SEM SVF, Juno OTA, Buchla LPG, polyBLEP/BLAMP, ADAA, the Juno DCO, Juno chorus rates. **VA core spec**: which models first and which shared blocks. |
| 31 | synthesis methods | All 14 families at implementation depth: VA, FM (DX7/msfa), wavetable, additive and spectral, PD (CZ), LA, vector, West Coast (folders, LPG), granular, physical (KS, waveguide, modal, PhISEM), formant, sample, chaotic, neural (DDSP feasible per core on a Pi 5; RAVE experimental; NSynth baked offline). The **Cell voice**: 3 generators plus an exciter, then 2 filters, a shaper and a VCA/LPG, with a 64-route mod matrix and cross-method macros. |
| 32 | lenses and AI | One schema (id, range, curve, doc, tags, mutate) on one WebSocket/OSC bus, with the engine as authority. Lenses: panel, macro, lanes, patch graph, gene/evolve, latent map, performance, teach, AI prompt. **AI tiers**: an LLM from the schema docs, then an LLM plus a CLAP-scored loop, then an inverse model trained on rendered patches. |
| 33 | presets and performance | Kronos SST, Octatrack Parts, Rytm scenes and performance, Live 12 macro variations. The layered state model is Engine > Patch > Kit > Pattern > Scene > Mode > Set, with quantized immutable-snapshot recall, scenes stored as sparse deltas morphed by pressure, and JSON in git. Four default modes. |
| 34 | open-source code | Mutable (MIT), msfa (Apache), DaisySP, Signalsmith, Airwindows, RTNeural, PFFFT. Surge, Vital and OB-Xf are GPL-3, which is fine per EMGOR. Avoid RAVE (non-commercial licence), OB-Xd (freeware) and RubberBand. |
| 35 | Csound opcodes | Extraction is easy (plain C on structs). Top picks: moogladder, the zdf/diode/K35 filters, mvclpf, reverbsc, squinewave, PhISEM percussion, bob, bbcut, syncgrain, the string family, mode. partikkel is the hardest to port. |

## The system: EMGOR's own

These principles are drawn from all of the above:

1. **Split.**
   - **PMOR makes sound.** That means the voices, the sequencer and the in-voice filters.
   - **NEPTR processes.** That means the effects, the looper and the glitch.
   - neuralgrid is the hands. The web UI and other lenses are the eyes.
2. **One voice for everything.** The Cell voice holds every synthesis method in generator slots. Drums are presets of it, not a second engine. Analog-modelled filters are shared by every generator. The PMOR synth and drums converge into it at S6.
3. **Perform the generator, not the notes.**
   - The C++ sequencer holds steps, conditions, ratchets, locks, accumulators and scatter.
   - Pattern transforms are gestures.
   - Structure changes land on boundaries, while pressure and distance bind late.
   - Everything is seeded, so a good bar can be frozen, saved and recalled exactly.
4. **Gestures are curated macros.** Stutter Edit's Moves, Rytm's pressure macros and Turnado's one-knob-to-many all share an idea: one pad plus pressure drives a designed multi-parameter gesture, synced to the clock, and a plain press must already sound big.
5. **Capture after it happened.** An always-listening ring sits on the PMOR bus, so glitch effects work on the bar that just played (BendBreak, Scatter, GRAINBUS).
6. **One schema, many lenses.** Every parameter has a description, a range and a mutate rule, so the panel, macros, gene breeding, maps, AI prompts and the grid are all views of one truth.
7. **A layered state model** for performance: patch, kit, pattern, scene, mode, set, with seamless quantized switching.
8. **Portable core.** The engine runs on the Pi 5 first. A float, allocation-free C++ core can be pulled back into Daisy and M4L builds. Faust is the prototyping path.

The build order and goalposts are in `PMOR_UPGRADE_ROADMAP.md`. Sections S1-S3 are building now.
