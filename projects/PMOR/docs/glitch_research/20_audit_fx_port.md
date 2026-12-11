# 20. Audit: PMOR FX port to pmor-engine (2026-12-10)

Question (EMGOR): did every PMOR effect come over?
Answer: no. The DSP of all 128 effects is in the engine (pmor_core is the firmware's own `fx_v2.cpp`), but neuralgrid can reach only 64 of them. 9 of the 64 are re-implemented engine-side and sound different from the firmware. Read-only audit by code reading plus the existing `FX_AUDIT.md` (2026-11-26) and the 2026-12-10 commit message. Nothing was run, built or rendered. "Audited ok" below means FX_AUDIT's offline diff vs dry > 1e-6, not that it sounds musical. The 64 unmapped effects were never audited.

Sources read: `/home/gorpi7v5/MCU/src/PMOR_V3/engine/{fx.h,fx.cpp,fx_v2.cpp,fx_host.h}` (firmware), `PMOR/pmor_core/{fx.cpp,fx_v2.cpp,fx_midi.cpp,render.cpp,params.cpp}`, `PMOR/neptr_engine/{src/ng_router.h,src/post_fx.h,src/engine_core.h,data/fxmap.tsv,FX_AUDIT.md,PMOR_BODY.md,WEB_UI.md,STATUS.md}`, `PMOR/docs/CONTROLS.md`, git log of `~/EMGOR`.

## 0. Counts

| item | count |
|---|---|
| effects in firmware (8 banks x 16 pads) | 128 |
| bank-0 host effects needing firmware scheduler (ST4/8/16/32, BZZ, HALF, DBL, STOP) | 8 |
| DSP identical firmware vs pmor_core (diff = per-bank AMOUNT/LIDAR/MIX floors, reseed, notes-only guards) | 128 |
| mapped to a neuralgrid slot (ch15 CC0-63) | 64 |
| NOT mapped, unreachable from neuralgrid | 64 (FX1 0, FX2 8, FX3 7, FX4 12, FX5 9, FX6 6, FX7 12, FX8 10) |
| mapped and engine-owned replacements (differ from firmware) | 9 (ST4 ST8 ST16 ST32 BZZ HALF DBL STOP LOOP) |
| mapped, core DSP, audited ok (the next two rows are subsets of this one) | 55 (incl. MUTE silent by design, WASH 4.3 s tail) |
| mapped, only audible because the router floors FSR 0.6 / lidar 0.7 | 16 (ISO-LO ISO-MD ISO-HI OCT+ OCT- SHUF FREEZ(85) DSTRY LPF HAAS PONG DIST CRUSH VIBRA WASH + DRONE) |
| mapped but weak at FSR 0 and not floored | 3 (BND+ BND- DETUN) |
| duplicate display names (different DSP) | PAN/TREM/PUMP (FX3 vs FX7), FREEZ (FX4 vs FX6), SUB (FX3 vs FX6), GLCH (FX5 vs FX8), HALF/DBL (FX1 speed vs FX8 gate) |

Controls on the hardware (`docs/CONTROLS.md`): pad hold = engage; joystick L/R = bank FX1-FX8; FSR = depth `s` of every held FX (the "F=" below); lidar = `lid` for 8 effects (the "L=" below); IMU accel X = one global tilt filter (300 Hz-12 kHz) active only on the FX page; joystick click-hold = record FX automation. No effect reads the gyro or accel Y/Z.

neuralgrid supplies: ch15 CC0-63 momentary slots, CC64 = FSR, CC112-115 macros, CC116 time warp. It supplies no lidar, no IMU, no joystick. `ng_router.h:216-220`.

## 1. Table of every effect

Columns: firmware id (= bank*16 + pad), name, bank and pad, what it does, parameters (F = FSR depth, L = lidar), hardware control, neuralgrid slot, port status. Name list from `fx_v2.cpp:46-55`; behaviour from `fx_v2.cpp` and `fx.cpp`.

| id | name | bank | what | params | hardware | ng slot | status |
|---|---|---|---|---|---|---|---|
| 0 | ST4 | FX1 pad 0 | Retrigger of the last-played notes every 4 steps (grid-locked, fresh envelope per hit) | none | pad | CC18 | ENGINE-OWNED replacement (post_fx.h), differs from firmware |
| 1 | ST8 | FX1 pad 1 | Same, every 2 steps | none | pad | CC19 | ENGINE-OWNED replacement (post_fx.h), differs from firmware |
| 2 | ST16 | FX1 pad 2 | Same, every step | none | pad | CC20 | ENGINE-OWNED replacement (post_fx.h), differs from firmware |
| 3 | ST32 | FX1 pad 3 | Same, every half step | none | pad | CC21 | ENGINE-OWNED replacement (post_fx.h), differs from firmware |
| 4 | REV | FX1 pad 4 | Clean reverse loop of the last 4 steps from the capture ring, 10 ms edge fades | none | pad | CC26 | OK (audited, core DSP verbatim) |
| 5 | CHOR | FX1 pad 5 | Full-mix chorus with feedback | F=depth + regen (fb 0.55-0.97) | pad + FSR | CC27 | OK (audited, core DSP verbatim) |
| 6 | PAN | FX1 pad 6 | Hard autopan | F=speed 0.5-8 Hz | pad + FSR | CC28 | OK (audited, core DSP verbatim) |
| 7 | CRUSH | FX1 pad 7 | Sample-hold + bit quantise, last in chain | F=hold 4-24 samples, 24-6 levels | pad + FSR | CC29 | OK via router FSR floor 0.6 |
| 8 | HALF | FX1 pad 8 | Varispeed 0.5: slows sequencer clock + sampler pitch (shadow clock) | none | pad (also drives sequencer clock) | CC34 | ENGINE-OWNED replacement (post_fx.h), differs from firmware |
| 9 | DBL | FX1 pad 9 | Varispeed 2x (shadow clock) | none | pad (also drives sequencer clock) | CC35 | ENGINE-OWNED replacement (post_fx.h), differs from firmware |
| 10 | BZZ | FX1 pad 10 | Retrigger with random division 1/2,1/3,1/4,1/6,1/8 of a step per step | F=biases to faster divisions | pad + FSR | CC36 | ENGINE-OWNED replacement (post_fx.h), differs from firmware |
| 11 | MUTE | FX1 pad 11 | Clean mute, 4 ms-ish ramp | none | pad | CC37 | OK, silent by design (slot 37) |
| 12 | FLT | FX1 pad 12 | Resonant band-pass DJ sweep 200 Hz-3.5 kHz (triangle LFO) | F=LFO speed | pad + FSR | CC42 | OK (audited, core DSP verbatim) |
| 13 | WASH | FX1 pad 13 | Forces long blurry release on every synth voice (syn.wash_coef) | F=longer tail | pad + FSR | CC43 | OK via router FSR floor 0.6 |
| 14 | DIST | FX1 pad 14 | Asymmetric tanh distortion, drive 4-14 | F=drive | pad + FSR | CC44 | OK via router FSR floor 0.6 |
| 15 | STOP | FX1 pad 15 | Varispeed 0.06 (tape stop) via shadow clock | none | pad (also drives sequencer clock) | CC45 | ENGINE-OWNED replacement (post_fx.h), differs from firmware |
| 16 | DUB | FX2 pad 0 | Mono dub echo with saturating feedback | F=feedback 0.45-1.05 (runaway); L=time 80-680 ms | pad + FSR + lidar | CC3 | OK (audited, core DSP verbatim) |
| 17 | GVERB | FX2 pad 1 | 4-comb reverb gated by an envelope | F=gate hold length | pad + FSR | CC2 | OK (audited, core DSP verbatim) |
| 18 | TGATE | FX2 pad 2 | 16-step tempo trance gate (0xB6D6) | F=depth; F>0.6 = double time | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 19 | FLANG | FX2 pad 3 | Flanger, jet sweep | F=centre 6->0.6 ms, depth, rate (exp) | pad + FSR | CC47 | OK (audited, core DSP verbatim) |
| 20 | RING | FX2 pad 4 | Ring mod, carrier 40 Hz-1.5 kHz (exp), ordered chain before DIST/FLT/CRUSH | F=carrier + mix (mix 0 at F=0); L=carrier wobble | pad + FSR + lidar | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 21 | FOLD | FX2 pad 5 | Sine wavefolder | F=gain 1-7 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 22 | COMB | FX2 pad 6 | Tuned comb resonator | L=pitch (8-note pentatonic 131-330 Hz); F=feedback 0.8-0.99 | pad + FSR + lidar | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 23 | VOWEL | FX2 pad 7 | 2 band-pass formant morph U-A-I | F=formants 300-1000 / 900-2600 Hz | pad + FSR | CC25 | OK (audited, core DSP verbatim) |
| 24 | ISO-LO | FX2 pad 8 | Kills band below ~200 Hz (3-band split) | F=kill depth (gain 1-F) | pad + FSR | CC32 | OK via router FSR floor 0.6 |
| 25 | ISO-MD | FX2 pad 9 | Kills 200 Hz-3 kHz | F=kill depth | pad + FSR | CC33 | OK via router FSR floor 0.6 |
| 26 | ISO-HI | FX2 pad 10 | Kills above ~3 kHz | F=kill depth | pad + FSR | CC40 | OK via router FSR floor 0.6 |
| 27 | PHONE | FX2 pad 11 | Telephone band-pass + quantise grit | F=tighter band, coarser (8->3 levels) | pad + FSR | CC41 | OK (audited, core DSP verbatim) |
| 28 | GRAIN | FX2 pad 12 | Granular loop from the capture ring, Hann window | F=grain size 120 ms-1.2 ms; L=scrub position in ring | pad + FSR + lidar | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 29 | WOW | FX2 pad 13 | Vinyl wow/flutter + crackle | F=depth (nothing at F=0) | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 30 | DOWN | FX2 pad 14 | Sample-rate reducer | F=hold 2-42 samples | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 31 | SCAT | FX2 pad 15 | Beat-repeat scatter, 16 slices from the ring | F=chaos (prob 20-90 %); off when F<=0.05 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 32 | PLATE | FX3 pad 0 | 4-comb + allpass plate | F=decay 0.74-0.95 | pad + FSR | CC0 | OK (audited, core DSP verbatim) |
| 33 | SHIMR | FX3 pad 1 | Shimmer: octave-up feedback in the plate buffer | F=octave amount | pad + FSR | CC1 | OK (audited, core DSP verbatim) |
| 34 | PONG | FX3 pad 2 | Ping-pong 1.5-step stereo delay | F=mix 0.3-0.9; L=feedback 0.35-0.95 | pad + FSR + lidar | CC4 | OK via router FSR floor 0.6 |
| 35 | SLAP | FX3 pad 3 | Slapback 60-250 ms | F=time | pad + FSR | CC5 | OK (audited, core DSP verbatim) |
| 36 | PHASE | FX3 pad 4 | 4-stage allpass phaser | F=rate 0.08-1.7 Hz | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 37 | WAH | FX3 pad 5 | Envelope-follower auto-wah | F=sensitivity | pad + FSR | CC24 | OK (audited, core DSP verbatim) |
| 38 | TREM | FX3 pad 6 | Tempo tremolo 1/4 or 1/8 | F=depth; F>0.6 = 1/8 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 39 | HAAS | FX3 pad 7 | Haas stereo spread | F=delay 8-30 samples + width | pad + FSR | CC6 | OK via router FSR floor 0.6 |
| 40 | VIBRA | FX3 pad 8 | Vibrato, 5.5 Hz mono | F=depth 4-26 ms | pad + FSR | CC46 | OK via router FSR floor 0.6 |
| 41 | DIMEN | FX3 pad 9 | Dimension chorus, 2 quadrature taps | F=depth | pad + FSR | CC7 | OK (audited, core DSP verbatim) |
| 42 | SPRNG | FX3 pad 10 | Spring-style allpass tank on the slap buffer | F=feedback | pad + FSR | CC8 | OK (audited, core DSP verbatim) |
| 43 | SIREN | FX3 pad 11 | Sine siren added to the mix | L=pitch 180-1080 Hz; F=vibrato + level | pad + FSR + lidar | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 44 | WARM | FX3 pad 12 | Tanh warmth | F=drive 1-5 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 45 | SUB | FX3 pad 13 | Octave-down sub from low-passed envelope | F=level | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 46 | AIR | FX3 pad 14 | High-frequency exciter | F=amount | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 47 | PUMP | FX3 pad 15 | Sidechain duck on the beat (tempo-locked) | F=depth 0.3-0.95 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 48 | OCT+ | FX4 pad 0 | Octave up by rectification | F=mix (0 at F=0) | pad + FSR | CC22 | OK via router FSR floor 0.6 |
| 49 | OCT- | FX4 pad 1 | Octave down by flip-flop | F=mix (0 at F=0) | pad + FSR | CC23 | OK via router FSR floor 0.6 |
| 50 | DSTRY | FX4 pad 2 | Decimate + bit-crush | F=hold 1-31, 8-1 bits (8-bit at F=0) | pad + FSR | CC63 | OK via router FSR floor 0.6 |
| 51 | REPT | FX4 pad 3 | Random slice repeat from a 1 s ring | F=trigger probability | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 52 | RGRN | FX4 pad 4 | Retro-grain loop from the ring | F=grain size | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 53 | FREEZ | FX4 pad 5 | Freeze last slice of the ring | F=slice length (shorter with F) | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 54 | METAL | FX4 pad 6 | 4-comb metallic resonator | F=comb scale 0.6-1.4 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 55 | FRMNT | FX4 pad 7 | Formant pair, band-pass | F=formant shift | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 56 | FSHFT | FX4 pad 8 | Frequency shifter (quadrature) | F=shift 20 Hz-920 Hz (F^2) | pad + FSR | CC30 | OK (audited, core DSP verbatim) |
| 57 | FUZZ | FX4 pad 9 | Asymmetric fuzz | F=gain 2-20 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 58 | GSEQ | FX4 pad 10 | Random 16-step gate pattern, re-rolled each bar | F=opens more steps | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 59 | SRAMP | FX4 pad 11 | Accelerating sample ramp-up repeat per step | F=acceleration | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 60 | VSTOP | FX4 pad 12 | Varispeed tape-stop read of the ring | F=speed 0.4-2.9 + damping | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 61 | RADIO | FX4 pad 13 | AM radio band-pass with hiss | F=carrier 60-260 Hz + hiss | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 62 | NGATE | FX4 pad 14 | Noise gate | F=threshold 0.02-0.52 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 63 | SHMOD | FX4 pad 15 | Random S&H amplitude modulation | F=rate | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 64 | RPT2 | FX5 pad 0 | 1/2-step slice repeat | F=slice length 0.4-1.0 | pad + FSR | CC48 | OK (audited, core DSP verbatim) |
| 65 | RPT6 | FX5 pad 1 | ~3/4-step repeat | F=length 0.5-1.5 step | pad + FSR | CC49 | OK (audited, core DSP verbatim) |
| 66 | SHUF | FX5 pad 2 | Offbeat swing gate (mutes first part of odd steps) | F=gate length (F*1/3 step) | pad + FSR | CC50 | OK via router FSR floor 0.6 |
| 67 | Q6/8 | FX5 pad 3 | Triplet tremolo-gate | F=depth (nothing at F=0) | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 68 | PUNCH | FX5 pad 4 | Transient pump (tanh, env-dependent gain) | F=gain | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 69 | FILL | FX5 pad 5 | Accelerating retrigger burst | F=rate | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 70 | BUILD | FX5 pad 6 | Riser: high-pass + chopping | L=position (HP cutoff, rate 4-44 Hz, duty) | pad + lidar | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 71 | BALL | FX5 pad 7 | Bouncing-ball accelerating decaying retrigger | F=restart period | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 72 | LPF | FX5 pad 8 | Two-pole low-pass kill | F=closes (fc 0.53->0.03) | pad + FSR | CC16 | OK via router FSR floor 0.6 |
| 73 | HPF | FX5 pad 9 | One-pole high-pass kill | F=opens | pad + FSR | CC17 | OK (audited, core DSP verbatim) |
| 74 | SQUSH | FX5 pad 10 | Limiter/clip squash | F=gain 1-11 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 75 | SCRTC | FX5 pad 11 | Vinyl scratch jog | F=speed + throw | pad + FSR | CC62 | OK (audited, core DSP verbatim) |
| 76 | SCRTF | FX5 pad 12 | Faster scratch | F=speed | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 77 | GLCH | FX5 pad 13 | Random slice repeat glitch | F=probability of new slice | pad + FSR | CC61 | OK (audited, core DSP verbatim) |
| 78 | BLIND | FX5 pad 14 | Hard shutter tremolo 8-68 Hz | F=rate | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 79 | S&H | FX5 pad 15 | Random-rate sample-and-hold | F=rate (faster with F) | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 80 | DELAY | FX6 pad 0 | Tempo 1/8 stereo delay | F=feedback 0.2-0.75 | pad + FSR | CC9 | OK (audited, core DSP verbatim) |
| 81 | PNGPG | FX6 pad 1 | Cross-feedback ping-pong 1/8 | F=feedback 0.3-0.85 | pad + FSR | CC10 | OK (audited, core DSP verbatim) |
| 82 | FADE | FX6 pad 2 | Echo whose feedback ramps up while held | F=time 1-3 steps | pad + FSR | CC11 | OK (audited, core DSP verbatim) |
| 83 | FBACK | FX6 pad 3 | Resonant short-loop howl | F=pitch + feedback 0.85-0.98 | pad + FSR | CC12 | OK (audited, core DSP verbatim) |
| 84 | DRONE | FX6 pad 4 | Captures a 250 ms bed then loops it | L=wet mix (0 = nothing) | pad + lidar | CC13 | OK via router lidar=0.7 (audited ok); firmware bed-latch bug |
| 85 | FREEZ | FX6 pad 5 | Holds a 167 ms slice with feedback | F=freeze amount | pad + FSR | CC14 | OK via router FSR floor 0.6 |
| 86 | UNI | FX6 pad 6 | Detuned doubling up (+1.2 % max) | F=detune | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 87 | UNILO | FX6 pad 7 | Detuned doubling down (-2 % max) | F=detune | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 88 | DETUN | FX6 pad 8 | 2-voice chorus-detune | F=depth 250 samples | pad + FSR | CC31 | audited 'ok' but WEAK at FSR 0 |
| 89 | PLFO | FX6 pad 9 | Vibrato wobble 6 Hz | F=depth | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 90 | BND+ | FX6 pad 10 | Pitch glide up while held | F=target speed 1-2 | pad + FSR | CC38 | audited 'ok' but WEAK at FSR 0 |
| 91 | BND- | FX6 pad 11 | Pitch dive while held | F=target speed 1-0.4 | pad + FSR | CC39 | audited 'ok' but WEAK at FSR 0 |
| 92 | WARBL | FX6 pad 12 | Fast tape flutter 7-19 Hz | F=depth + rate | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 93 | 5TH | FX6 pad 13 | Harmony grain, read rate 0.5 (an octave down, not a fifth) | F=mix | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 94 | SUB | FX6 pad 14 | Zero-cross sub generator | F=level | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 95 | LOOP | FX6 pad 15 | Capture and loop a bar (core version is pass-through) | F=length 0.25-1 bar | pad + FSR | CC15 | ENGINE-OWNED replacement (post_fx.h), differs from firmware |
| 96 | GATE4 | FX7 pad 0 | 50 % gate, 4 steps/cycle, grid-locked | none | pad | CC51 | OK (audited, core DSP verbatim) |
| 97 | GATE8 | FX7 pad 1 | gate, 2 steps/cycle | none | pad | CC52 | OK (audited, core DSP verbatim) |
| 98 | GAT16 | FX7 pad 2 | gate, 1 step/cycle | none | pad | CC53 | OK (audited, core DSP verbatim) |
| 99 | TRNCE | FX7 pad 3 | 16-step trance gate 0xB3A6 | none | pad | CC54 | OK (audited, core DSP verbatim) |
| 100 | TREM | FX7 pad 4 | 1/8 sine tremolo | F=depth 0.4-0.95 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 101 | PAN | FX7 pad 5 | 1/4 autopan | F=width | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 102 | PUMP | FX7 pad 6 | Sidechain duck on the beat | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 103 | SWELL | FX7 pad 7 | Reverse swell into each beat | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 104 | NOISE | FX7 pad 8 | Vinyl noise overlay | F=level 0.02-0.08 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 105 | WIDE | FX7 pad 9 | Haas widener (R delayed 360 samples) | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 106 | MONO | FX7 pad 10 | Mono sum | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 107 | BRITE | FX7 pad 11 | Bright tilt (add highs) | F=amount 0.6-1.6 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 108 | DARK | FX7 pad 12 | Dark tilt (low-pass) | F=cutoff | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 109 | DRIVE | FX7 pad 13 | tanh drive | F=drive 1-5 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 110 | SGATE | FX7 pad 14 | Soft 1/8 pulsing gate | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 111 | KILL | FX7 pad 15 | Hard silence | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 112 | RAT2 | FX8 pad 0 | Ratchet gate 1/2 step | none | pad | CC55 | OK (audited, core DSP verbatim) |
| 113 | RAT3 | FX8 pad 1 | Ratchet 1/3 step | none | pad | CC56 | OK (audited, core DSP verbatim) |
| 114 | RAT4 | FX8 pad 2 | Ratchet 1/4 step | none | pad | CC57 | OK (audited, core DSP verbatim) |
| 115 | RAT8 | FX8 pad 3 | Ratchet 1/8 step | none | pad | CC58 | OK (audited, core DSP verbatim) |
| 116 | STRUM | FX8 pad 4 | Rising ramp over each 1/8 | none | pad | CC59 | OK (audited, core DSP verbatim) |
| 117 | TRNC2 | FX8 pad 5 | Alt 16-step trance 0xC5B2 | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 118 | STAB | FX8 pad 6 | Pluck decay each step | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 119 | RINGL | FX8 pad 7 | Ring mod 90 Hz | F=mix 0.4-0.95 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 120 | RINGH | FX8 pad 8 | Ring mod 360 Hz | F=mix 0.4-0.95 | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 121 | VIBR | FX8 pad 9 | Fast amp vibrato | F=depth | pad + FSR | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 122 | CHOP | FX8 pad 10 | Random S&H gate per step (25 % off) | none | pad | CC60 | OK (audited, core DSP verbatim) |
| 123 | HALF | FX8 pad 11 | Half-note gate (a gate, not a speed change) | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 124 | DBL | FX8 pad 12 | Two pulses per step (gate) | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 125 | GLCH | FX8 pad 13 | Random short-burst gate on 1/2 steps | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 126 | REVG | FX8 pad 14 | Reverse envelope swell per step | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |
| 127 | SIL | FX8 pad 15 | Hard silence | none | pad | - | UNREACHABLE from neuralgrid (no slot). Web UI / PMOR ch5 only. Never audited. |

Status key: "UNREACHABLE" = `fxmap.tsv` has no slot for it (64 slots, 128 ids), so a neuralgrid pad cannot engage it. They are reachable from the web UI (`control.h:228-232`, `Router::webFx` accepts ids 0-127) and from a PMOR body on ch5 (`ng_router.h:181`), where the bank AMOUNT/LIDAR params (`params.cpp:123-124`) stand in for the missing sensors.

## 2. Reachability and function, summary by bank

| bank | mapped slots (CC) | unmapped ids |
|---|---|---|
| FX1 (0-15) | all 16: 18-21, 26-29, 34-37, 42-45 | none |
| FX2 (16-31) | DUB 3, GVERB 2, FLANG 47, VOWEL 25, ISO-LO 32, ISO-MD 33, PHONE 41 | TGATE 18, RING 20, FOLD 21, COMB 22, GRAIN 28, WOW 29, DOWN 30, SCAT 31 |
| FX3 (32-47) | PLATE 0, SHIMR 1, PONG 4, SLAP 5, WAH 24, HAAS 6, VIBRA 46, DIMEN 7, SPRNG 8 | PHASE 36, TREM 38, SIREN 43, WARM 44, SUB 45, AIR 46, PUMP 47 |
| FX4 (48-63) | OCT+ 22, OCT- 23, DSTRY 63, FSHFT 30 | REPT, RGRN, FREEZ, METAL, FRMNT, FUZZ, GSEQ, SRAMP, VSTOP, RADIO, NGATE, SHMOD |
| FX5 (64-79) | RPT2 48, RPT6 49, SHUF 50, LPF 16, HPF 17, SCRTC 62, GLCH 61 | Q6/8, PUNCH, FILL, BUILD, BALL, SQUSH, SCRTF, BLIND, S&H |
| FX6 (80-95) | DELAY 9, PNGPG 10, FADE 11, FBACK 12, DRONE 13, FREEZ 14, DETUN 31, BND+ 38, BND- 39, LOOP 15 | UNI, UNILO, PLFO, WARBL, 5TH, SUB |
| FX7 (96-111) | GATE4 51, GATE8 52, GAT16 53, TRNCE 54 | TREM, PAN, PUMP, SWELL, NOISE, WIDE, MONO, BRITE, DARK, DRIVE, SGATE, KILL |
| FX8 (112-127) | RAT2 55, RAT3 56, RAT4 57, RAT8 58, STRUM 59, CHOP 60 | TRNC2, STAB, RINGL, RINGH, VIBR, HALF-gate, DBL-gate, GLCH-gate, REVG, SIL |

Macros CC112-115 are engine-owned continuous blends (stutter, tape slow/chorus, crush/distortion, speed), not firmware features; the `macro` lines at the end of `fxmap.tsv` (69-72) are now dead data (the router no longer uses them for FX engage).

## 3. MISSING and unreachable effects

M1. 64 effects have no neuralgrid slot (list in section 2). Root cause: `neptr_engine/data/fxmap.tsv:4-67` defines 64 `slot` lines, `ng_router.h:216` only accepts CC < 64, and ch15 CC64 is taken by FSR, CC112-116 by macros/warp. 128 ids cannot fit 64 slots. Notable losses: every FX7 live gate except GATE4/8/16/TRNCE, all FX8 melodic gates except RAT/STRUM/CHOP, the whole FX3 modulation set (PHASE, TREM, WARM, SUB, AIR, PUMP, SIREN), GRAIN, SCAT, RING, COMB, FOLD, TGATE, FX4 glitch core (REPT, RGRN, FREEZ, VSTOP, SRAMP, METAL, FUZZ, GSEQ), BUILD, FILL, BALL, PUNCH.
M2. Real firmware retrigger and speed behaviour was not ported, only approximated (section 4).
M3. No effect that needs lidar can be driven from neuralgrid: nothing sends it (`ng_router.h` has no lidar path; only `HE_CTL 2 = 0.7` for DRONE at `ng_router.h:240`). Affected: DUB time (fixed 80 ms), PONG feedback (fixed 0.35), GRAIN, COMB, SIREN, BUILD, RING wobble (all unmapped anyway).
M4. FX automation (hold-record a loop of effects + FSR) is disabled: `fx.cpp:179,223` (`g_render_notes_only`).

## 4. BROKEN / WEAK, with root cause

B1. ST4 ST8 ST16 ST32 BZZ (slots 18-21, 36), HALF DBL STOP (34, 35, 45), LOOP (15): the core versions are no-ops in this engine and were replaced by `post_fx.h`. They sound different from hardware.
- Firmware stutter re-fires the last played notes (`fx.cpp:43-76`, `last_masks`, fresh drum/synth/sampler envelopes) and suppresses the sequencer; with `g_render_notes_only` it returns at `fx.cpp:50`. Engine substitute loops captured OUTPUT audio (includes tails and other FX, no new voice triggers).
- BZZ in firmware picks a random division {2,3,4,6,8} per step and biases it with FSR (`fx.cpp:56-62`). Engine BZZ is a fixed 0.5-step loop, identical to ST32 (`post_fx.h:11`). The random pattern and the FSR dependence are lost.
- HALF/DBL/STOP in firmware slow the sequencer clock and pitch sampler voices (`fx.cpp:279-282`, `fx_host.h`). Engine substitute is a two-tap tape shifter on the whole output (pitch changes on everything including FX tails). A separate TIME WARP (CC116) does real sampler playhead rate; the output shifter is turned off while it is engaged (`post_fx.h` `setWarpOwned`).
- LOOP: `fx_v2.cpp:860-866` writes `f6loopL[pp]` then reads the same slot, a pass-through in the firmware too (inherited v2 bug). Engine owns it (`post_fx.h`, `ng_router.h:225`); firmware hardware LOOP is still broken.
B2. DRONE (slot 13): `fx_v2.cpp:799-805` latches `static int frozen` and never clears it. After the first hold, every later press replays the first-captured 250 ms bed instead of capturing a new one (also on hardware). Wet mix = lidar, so it needed the router lidar 0.7 (`ng_router.h:240`).
B3. BND+ / BND- (slots 38, 39; `fx_v2.cpp:834-843`): read speed target is `1+F` / `1-0.6F`. At FSR 0 it is 1.0, so read rate equals write rate: a constant delay, no pitch glide, output summed to mono. Not in the router's FSR-floor list (`ng_router.h:238`), so FX_AUDIT's "ok" only means "differs from dry". Fix: add ids 90, 91 to `needF`.
B4. DETUN (slot 31; `fx_v2.cpp:821-827`): depth = `250*F*sin`; at FSR 0 it is a static ~6 ms comb with no modulation. Same fix.
B5. Side effect of the FSR floor: while any `needF` pad is held, every other held effect also sees FSR >= 0.6 (`ng_router.h:243-246`, FX_AUDIT note 3). FSR is one global value, so two pads held together change each other.
B6. SHUF (slot 50): gate window = `0.33 * F` step on odd steps (`fx_v2.cpp:703-708`), at floor 0.6 about 0.2 step with a 1 %-per-sample slew: subtle. 5TH (id 93, unmapped): read rate 0.5 = an octave down, not a fifth (`fx_v2.cpp:850-854`), misnamed in firmware.
B7. DUB (slot 3): time = 80 ms at lidar 0 (`fx_v2.cpp` DUB block), feedback 0.45; works but locked to its shortest time.
B8. WASH (slot 43) only lengthens synth voice release (`fx.cpp:238`); it does nothing to drums or sampler.
B9. Unmapped effects that would be inert or weak if mapped at FSR 0 (by code reading, unmeasured): WOW (nothing at F=0, `fx_v2.cpp:366-382`), Q6/8 (depth F), SCAT (off for F<=0.05), RING (mix F*0.9), PLFO and WARBL (depth F*k), UNI and UNILO (static delay), BUILD and SIREN (lidar). Mapping them needs the same floor treatment.
B10. Staleness: `bin/pmor-engine.next` (a019af63...) was built 2026-12-07 03:23. The 2026-12-10 router changes (FSR floor for DSTRY/LPF/HAAS/PONG/DIST/CRUSH/VIBRA/WASH, CC114 x0.9) are in source (`ng_router.h:229-240`, mtime 18:05). `/opt/demiurge/bin/pmor-engine` has sha e7c9a402... and mtime 12-10 18:06, which is not the `.next` hash; I could not verify from here which source it was built from. Commit e412213 (stutter/LOOP grid snap) is marked UNBUILT/untested in its message, and 7ea2134 marks the stutter bound test as STAGED. Treat DSTRY, LPF, HAAS, PONG, DIST, CRUSH, VIBRA, WASH as "needs a bench listen" until confirmed built.
B11. Hygiene: `ng_router.h` still loads `mlo_/mhi_` macro table lines that nothing reads; `fxmap.tsv:69-72` comments (ST4 .. ST16, HALF .. CHOR) no longer describe what the macros do (see `post_fx.h:5-12`).

## 5. Non-FX performance features of the firmware that did not make it over

Engine runs `pmor_core` with `g_render_notes_only = true` (`engine_core.h:123`): it plays notes it receives, it generates nothing. neuralgrid is the sequencer.

| feature (firmware) | in engine | where it stops |
|---|---|---|
| Sequencer: 3 lane sets (drums/synth/sampler), bars 1-16, steps/bar, MANUAL/PLAY/GEN modes, probability, density, polyphony, oct amount/prob, arp | not run | `render.cpp:114,129` skip `seqFire` in notes-only; web UI can edit the params, nothing plays them |
| Live record, "wait for first hit", start offset, step editor, hand sequencer | no | UI + seq, not in engine |
| Swing (GLOBALS SWING, up to 1/3 step) | exists in clock (`clock.cpp:242`), not driven; grid timing comes from neuralgrid | |
| Generative rhythm/melody, scale/key quantise, ROTATE, METRO | no (notes arrive already composed) | |
| Stutter/BZZ note retrigger with live-latch (`fxNoteLive`, `last_masks`) | audio loop substitute | B1 |
| HALF/DBL/STOP clock slowdown | output tape shifter substitute | B1 |
| Fills | no sequencer fill exists; FX FILL (id 69) and BUILD (70) are audio effects and unmapped | M1 |
| Sampler: record into slot, 16 slots, per-pad pitch/formant/cutoff/reverse (2-circle gesture), pool browser, reorder | plays only | neuralgrid has NO sampler note path: ch12-14 are dropped (`ng_router.h:84-86`); sampler only plays from a PMOR body (ch3) with slots pushed over CDC. Only CC116 TIME WARP touches sampler voices (REV/HALF/DBL) |
| Drum perf throws (joystick UP spring reverb, RIGHT 1/8 delay, DOWN distortion, LEFT bitcrush on the drum/sampler perf bus, DISTALG choice) | code present (`fx.cpp:fxProcessPerf`) but amounts `perf_up/right/down/left` come only from PMOR ch6 CC8-11 | neuralgrid cannot set them; they are not schema params so the web UI cannot either (DISTALG is a param) |
| Synth perf: joystick Y octave, X generative probability, U/D release x1.25/0.8, chord memory | octave and env macro only via PMOR ch6 CC3/CC4 | no neuralgrid CC |
| IMU tilt mapping: accel X to a 300 Hz-12 kHz tilt filter on the FX page; accel X also drives the synth env macro on the PERFORM card; accel Y compiled out (`PERF_ACCEL_FILTER 0`); Z/gyro display only | filter is permanently bypassed (`fx.tilt_t = 1` at `fx.cpp:162`) | `g.on_fx_page` is set only by firmware nav (`ui/nav.cpp:994`), never by the engine, so accel X cannot move it. With a PMOR body ch6 CC2 can write `tilt_t` directly; from neuralgrid nothing can |
| Lidar and FSR as live controllers | FSR: CC64 yes. Lidar: no | M3 |
| FX bank view / joystick bank flick | not needed (flat slots) | |
| FX automation record/replay | no | M4 |
| Patches (4 pages x 16), patch save/delete, sound browser presets 1-32 per algorithm, user presets | PMOR patch pull over CDC; ASSIGN_SAMPLE, preset apply/save have no engine entry (`PMOR_BODY.md` "not closed") | neuralgrid has only synth Program Change 0-7 = algorithm (`ng_router.h:203`) |
| Scenes | no scene concept exists in the firmware or the engine | |
| MIDI clock master / transport out | engine cannot emit clock by design; neuralgrid is master | |
| Mix tricks: per-pad volume, MIX/WIDTH/POLY menus | web UI params only | |

## 6. What to do (ordered)

1. Mapping: free slot space for the 64 missing effects. Options that do not collide with CC64/112-116: use ch15 CC65-111 and CC117-127 (59 numbers) for the highest-value 59, or a bank-select CC (`bank*16 + pad`) so the 4 unused physical sets are reachable. Decision is EMGOR's.
2. Add ids 90, 91, 88 (BND+, BND-, DETUN) to the FSR-floor set (`ng_router.h:238`); add the unmapped FSR-gated effects (WOW, Q6/8, SCAT, RING, PLFO, WARBL, UNI, UNILO) the same way when they get slots.
3. Restore real BZZ (random 2/3/4/6/8 division, FSR bias) in `post_fx.h`; decide whether stutter should be audio loop (now) or a note retrigger with voice envelopes (hardware behaviour, needs the router to remember last notes).
4. Lidar: add a CC for lidar (or reuse bank LIDAR floor via a ch15 CC) so DUB, COMB, GRAIN, SIREN, BUILD, DRONE are playable from the grid.
5. Fix the DRONE latch (`fx_v2.cpp:800`) in pmor_core only with goldens regenerated; it changes sound on hardware too. This is a core edit, so it needs EMGOR's go.
6. Confirm which source the live `/opt/demiurge/bin/pmor-engine` was built from (B10); rebuild on twink per the build-host rule if the 12-10 router changes are not in it.
7. Bench-listen the 16 floor-dependent effects at FSR 0 and 127: the audit measures difference, not musicality.
