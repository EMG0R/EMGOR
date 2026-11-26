# FX audit: ch15 slots CC0-63, macros CC112-115, synth envelope, kick (2026-11-26)

Method: `tests/fx_audit.cpp` renders the real engine path (Router -> EngineCore -> pmor_core, the `run` configuration minus JACK/ALSA, notes-only core, rev_gate, coalesce 8 ms) offline at 48 kHz, one render per process (pmor_core is process-global).
Fixed input, 9 s, 120 BPM: ch9 kick (note 44) / snare (46) / hats (38), ch11 two-note arpeggio (C minor, one note ends with note-on vel 0). Slot or macro engaged at 2.0 s, released at 4.0 s.
Per run: diff = rms(fx - dry) / rms(dry) over 2.25-4.0 s; flags IDENTICAL (diff < 1e-6), SILENT, NAN, CLIP (peak >= 0.999); release = blocks (64 frames) until every later sample equals dry bit for bit.
Reproduce: `ssh twink_neptr`, `cd ~/work/pmor_build/PMOR/neptr_engine && ./audit.sh build out` (table), `build/fx_audit selftest` (contract tests). Built and run on twink (`taskset -c 0-2`, nice 19); PRIME ran no render except the goldens listed in STATUS.

## Root causes (all in engine wiring; pmor_core is unmodified)
1. **Stutter ST4/8/16/32 + BZZ (slots 18-21, 36; macro CC112)**: identical to dry. `fx.cpp fxRetrigTick` returns at once when `g_render_notes_only` (PMOR's own retrigger notes arrive over MIDI on the hardware); with neuralgrid as the only source nothing retriggers. Fix: engine-owned audio stutter in `src/post_fx.h` (captures the last N steps of the engine output at engage, N = step_samples x 4/2/1/0.5 from the Demiurge-locked clock, loops them with 2 ms seam fades).
2. **Speed HALF/DBL/STOP (slots 34, 35, 45; macros CC113 low, CC115)**: identical to dry. The shadow clock only remaps which SEQUENCER step fires (`render.cpp`) and pitches sampler voices; the sequencer is off in notes-only, so nothing audible changes. Fix: engine-owned two-tap Hann delay-line tape shifter (rate 0.5 / 2 / 0.06, 85 ms window, 30 ms rate slew).
3. **FSR-gated pads** (OCT+ OCT- ISO-LO ISO-MD ISO-HI SHUF FREEZ): strength = `max(FSR, bank amt)` (`fx_v2.cpp`); FSR is 0 until neuralgrid sends CC64, so a plain pad press is a bit-exact no-op (hardware: pad + squeeze). Fix: while one is held the router floors FSR at 0.6; neuralgrid's own CC64 wins when higher. Side effect: every other effect held at the same time also sees 0.6.
4. **DRONE (slot 13)**: wet amount is the LIDAR value (0). Router sets lidar 0.7 while held (and 0 on release).
5. **LOOP (slot 15, id 95)**: `E6_LOOP` writes `f6loopL[pp]` then reads the same slot: pass-through by construction (pmor_core defect, core untouched: goldens). FIXED engine-side (2026-11-26 audit pass): engine-owned pad P_LOOP in `post_fx.h` (the router no longer forwards id 95 to the core): the last 16 x (0.25 + 0.75 x FSR) steps are captured at the press and looped while held (seam fades 96 samples, same latch as the stutter); FSR floors at 0.6 like ISO/OCT. Measured: diff 1.46 vs dry (audible), bit-dry 8 blocks after release (check.sh step).
6. **Macros were on/off with a threshold** (engage at depth 0.06, FSR crossfade): measured jumps at the threshold (CC114 at 48 gave 15 % diff, at 80 53 %). Now continuous (below).
7. MUTE (slot 37) is SILENT by design. WASH (slot 43) tails 317 ms to -80 dB by design (long release coefficient).

## Macros (EMGOR 2026-11-26: "fade mix up into the effects, not binary")
`ng_router.h` forwards the raw CC value (`EX_MACRO`); `post_fx.h` owns the law. d = |CC-64| scaled to 0..1 at both ends; wet = d, linear-slewed per SAMPLE (10 ms full travel); out = dry + sum w_k (wet_k - dry). 64 -> every w = 0 -> output is the input bit for bit.
| CC | below 64 | above 64 | before |
|---|---|---|---|
| 112 | stutter wet = d, loop 4 steps (d<0.5) / 2 steps | stutter wet = d, 1 step (d<0.5) / 0.5 step | IDENTICAL all values |
| 113 | tape slow-down (rate 0.5) wet = d | stereo chorus wet = d | low IDENTICAL, high on/off |
| 114 | bit/rate crush wet = d | tanh distortion wet = d | on/off, jump at threshold |
| 115 | speed rate 2^((CC-64)/64) in [0.5, 2] (detent at 2/3 and 3/2, so triplet rates are passed), wet = d | same | IDENTICAL all values |
Tests (`fx_audit selftest`, 59 checks: 32 macro + pad, 24 synth, 3 kick and defaults; 0 failed): wet energy monotonic in |CC-64| on both sides of every macro (7 steps each); CC held at 64 = bit-identical to dry for the whole render; 127 or 0 then 64 = bit-dry within 8 blocks (limit 16, 11 ms); max sample step of (wet - dry) at CC 62..66 < 0.15 x the dry signal's own max step (measured 0.012-0.032 vs 0.43).

## Slots (before -> after; release = time until bit-identical to dry after the pad is released)
Momentary: neuralgrid sends CC<slot> 127 on press, 0 on release, 0 for all 64 on (re)connect; the router keeps no latch (pad state = current hold only, cleared when neuralgrid leaves the graph). Core effects are inserts: on release the effect is bypassed at once (no reverb/delay tail), as on the hardware; only WASH and MUTE leave a tail.
| slot | id | name | before | after | dry again | note |
|---|---|---|---|---|---|---|
| 0 | 32 | PLATE | ok | ok | dry in <=11 ms |  |
| 1 | 33 | SHIMR | ok | ok | dry in <=11 ms |  |
| 2 | 17 | GVERB | ok | ok | dry in <=11 ms |  |
| 3 | 16 | DUB | ok | ok | dry in <=11 ms |  |
| 4 | 34 | PONG | ok | ok | dry in <=11 ms |  |
| 5 | 35 | SLAP | ok | ok | dry in <=11 ms |  |
| 6 | 39 | HAAS | ok | ok | dry in <=11 ms |  |
| 7 | 41 | DIMEN | ok | ok | dry in <=11 ms |  |
| 8 | 42 | SPRNG | ok | ok | dry in <=11 ms |  |
| 9 | 80 | DELAY | ok | ok | dry in <=11 ms |  |
| 10 | 81 | PNGPG | ok | ok | dry in <=11 ms |  |
| 11 | 82 | FADE | ok | ok | dry in <=11 ms |  |
| 12 | 83 | FBACK | ok | ok | dry in <=11 ms |  |
| 13 | 84 | DRONE | IDENTICAL | ok | dry in <=11 ms | DRONE mix = LIDAR (0): router sets lidar 0.7 while held |
| 14 | 85 | FREEZ | IDENTICAL | ok | dry in <=11 ms | effect strength = FSR amount (fs = max(FSR, bank amt), fx_v2.cpp) = 0 without CC64: router floors FSR at 0.6 while held |
| 15 | 95 | LOOP | IDENTICAL | ok | dry in <=11 ms | engine-owned (post_fx.h P_LOOP): last bar captured at the press, looped while held; core E6_LOOP (pass-through by construction) is no longer engaged |
| 16 | 72 | LPF | ok | ok | dry in <=11 ms |  |
| 17 | 73 | HPF | ok | ok | dry in <=11 ms |  |
| 18 | 0 | ST4 | IDENTICAL | ok | dry in <=11 ms | notes-only core never runs the retrigger scheduler (fx.cpp fxRetrigTick returns when g_render_notes_only): engine-owned audio stutter (post_fx.h) |
| 19 | 1 | ST8 | IDENTICAL | ok | dry in <=11 ms | notes-only core never runs the retrigger scheduler (fx.cpp fxRetrigTick returns when g_render_notes_only): engine-owned audio stutter (post_fx.h) |
| 20 | 2 | ST16 | IDENTICAL | ok | dry in <=11 ms | notes-only core never runs the retrigger scheduler (fx.cpp fxRetrigTick returns when g_render_notes_only): engine-owned audio stutter (post_fx.h) |
| 21 | 3 | ST32 | IDENTICAL | ok | dry in <=11 ms | notes-only core never runs the retrigger scheduler (fx.cpp fxRetrigTick returns when g_render_notes_only): engine-owned audio stutter (post_fx.h) |
| 22 | 48 | OCT+ | IDENTICAL | ok | dry in <=11 ms | effect strength = FSR amount (fs = max(FSR, bank amt), fx_v2.cpp) = 0 without CC64: router floors FSR at 0.6 while held |
| 23 | 49 | OCT- | IDENTICAL | ok | dry in <=11 ms | effect strength = FSR amount (fs = max(FSR, bank amt), fx_v2.cpp) = 0 without CC64: router floors FSR at 0.6 while held |
| 24 | 37 | WAH | ok | ok | dry in <=11 ms |  |
| 25 | 23 | VOWEL | ok | ok | dry in <=11 ms |  |
| 26 | 4 | REV | ok | ok | dry in <=11 ms |  |
| 27 | 5 | CHOR | ok | ok | dry in <=11 ms |  |
| 28 | 6 | PAN | ok | ok | dry in <=11 ms |  |
| 29 | 7 | CRUSH | ok | ok | dry in <=11 ms |  |
| 30 | 56 | FSHFT | ok | ok | dry in <=11 ms |  |
| 31 | 88 | DETUN | ok | ok | dry in <=11 ms |  |
| 32 | 24 | ISO-LO | IDENTICAL | ok | dry in <=11 ms | effect strength = FSR amount (fs = max(FSR, bank amt), fx_v2.cpp) = 0 without CC64: router floors FSR at 0.6 while held |
| 33 | 25 | ISO-MD | IDENTICAL | ok | dry in <=11 ms | effect strength = FSR amount (fs = max(FSR, bank amt), fx_v2.cpp) = 0 without CC64: router floors FSR at 0.6 while held |
| 34 | 8 | HALF | IDENTICAL | ok | dry in <=11 ms | HALF/DBL/STOP only remap SEQUENCER steps (render.cpp), the sequencer is off in notes-only: engine-owned tape-speed shifter (post_fx.h) |
| 35 | 9 | DBL | IDENTICAL | ok | dry in <=11 ms | HALF/DBL/STOP only remap SEQUENCER steps (render.cpp), the sequencer is off in notes-only: engine-owned tape-speed shifter (post_fx.h) |
| 36 | 10 | BZZ | IDENTICAL | ok | dry in <=11 ms | notes-only core never runs the retrigger scheduler (fx.cpp fxRetrigTick returns when g_render_notes_only): engine-owned audio stutter (post_fx.h) |
| 37 | 11 | MUTE | SILENT | SILENT | 5000 ms | by design: MUTE |
| 38 | 90 | BND+ | ok | ok | dry in <=11 ms |  |
| 39 | 91 | BND- | ok | ok | dry in <=11 ms |  |
| 40 | 26 | ISO-HI | IDENTICAL | ok | dry in <=11 ms | effect strength = FSR amount (fs = max(FSR, bank amt), fx_v2.cpp) = 0 without CC64: router floors FSR at 0.6 while held |
| 41 | 27 | PHONE | ok | ok | dry in <=11 ms |  |
| 42 | 12 | FLT | ok | ok | dry in <=11 ms |  |
| 43 | 13 | WASH | ok | ok | 4276 ms |  |
| 44 | 14 | DIST | ok | ok | dry in <=11 ms |  |
| 45 | 15 | STOP | IDENTICAL | ok | dry in <=11 ms | HALF/DBL/STOP only remap SEQUENCER steps (render.cpp), the sequencer is off in notes-only: engine-owned tape-speed shifter (post_fx.h) |
| 46 | 40 | VIBRA | ok | ok | dry in <=11 ms |  |
| 47 | 19 | FLANG | ok | ok | dry in <=11 ms |  |
| 48 | 64 | RPT2 | ok | ok | dry in <=11 ms |  |
| 49 | 65 | RPT6 | ok | ok | dry in <=11 ms |  |
| 50 | 66 | SHUF | IDENTICAL | ok | dry in <=11 ms | effect strength = FSR amount (fs = max(FSR, bank amt), fx_v2.cpp) = 0 without CC64: router floors FSR at 0.6 while held |
| 51 | 96 | GATE4 | ok | ok | dry in <=11 ms |  |
| 52 | 97 | GATE8 | ok | ok | dry in <=11 ms |  |
| 53 | 98 | GAT16 | ok | ok | dry in <=11 ms |  |
| 54 | 99 | TRNCE | ok | ok | dry in <=11 ms |  |
| 55 | 112 | RAT2 | ok | ok | dry in <=11 ms |  |
| 56 | 113 | RAT3 | ok | ok | dry in <=11 ms |  |
| 57 | 114 | RAT4 | ok | ok | dry in <=11 ms |  |
| 58 | 115 | RAT8 | ok | ok | dry in <=11 ms |  |
| 59 | 116 | STRUM | ok | ok | dry in <=11 ms |  |
| 60 | 122 | CHOP | ok | ok | dry in <=11 ms |  |
| 61 | 77 | GLCH | ok | ok | dry in <=11 ms |  |
| 62 | 75 | SCRTC | ok | ok | dry in <=11 ms |  |
| 63 | 50 | DSTRY | ok | ok | dry in <=11 ms |  |

## Bugs in the same binary
- **ng=0 (fixed, tested)**: `pool_in.h` opened the seq client BLOCKING. After `poll()` the drain loop `while (snd_seq_event_input(...) >= 0)` blocked once the FIFO was empty, so the code after it (the rescan on announce events) and the 2 s timer never ran: presence was frozen at the first scan, `ng=0` whenever neuralgrid-in appeared after the engine started, and `sourceGone()` (release on unplug) never fired for either source. Fix: `snd_seq_nonblock(seq, 1)`. Test `tests/test_presence.cpp` (real alsa-seq on twink): no client ng=0 -> client `neuralgrid-in` appears ng=1 -> client closes ng=0; before the fix it failed (ng stayed 0) and the final join hung. Run it only off the live rig.
- **xrun=10**: `jack_set_xrun_callback` counts server-level xruns, i.e. graph-wide (any client / the card late), delivered to every client. It is not an engine counter. The engine's own deadline counter is `overrun=` (callback wall time > budget) and `worst=` (3.7 % of budget): the engine itself was never late. Not attributable to pmor-engine.
- **netbridge**: the installed `~/demiurge/netbridge.conf` is parsed by `bridge.py load_config` (configparser, inline `#` comments) and all four keys reach `Initiator` (`ck_interval`, `ck_misses`, `refresh_s`, `backoff_max`; also `backoff_min`). Timing from code: CK0 every 3 s, DOWN when 3 are unanswered = 9 s (up to 12 s depending on phase), then a new IN after `backoff_min` 2 s +-10 % => re-invite 11-14 s after the last answered CK, not 9 s. While UP, an IN is re-sent every 10 s (`refresh_s`), so a peer that restarted and forgot us re-adds us within 10 s without waiting for the CK path. Backoff doubles 2 -> 4 -> 8 -> 10 (cap). No code change; not restarted.

## Synth envelope (ch11 voice path, job 6)
`fx_audit selftest` + `run synth ALGO` / `run stress ALGO`. For all 8 algorithms the ch11 router path is **bit-identical** to pmor_core's own note path (PMOR ch2 decoder: same note-on / note-off / note-on vel 0 sequence), so the engine adds nothing to the envelope. Measured from the engine output (lone note C4 held 1.5 s, then off; THIEF default presets):
| algo | attack to 90 % | sustain after 1 s (re peak) | release to -40 dB |
|---|---|---|---|
| 0 THIEF | 2 ms | -0.4 dB | 235 ms |
| 1 FM | 9 ms | -5.5 dB | 662 ms |
| 2 WAVE | 15 ms | -8.6 dB | 747 ms |
| 3 PLUCK | 0 ms | dies during the hold (Karplus-Strong string: natural, flagged CUT by the probe) | decays on its own |
| 4 SUPER | 10 ms | -7.0 dB | 768 ms |
| 5 CZ | 4 ms | -11.4 dB | 459 ms |
| 6 FOLD | 12 ms | -6.6 dB | 824 ms |
| 7 ADD | 26 ms | -4.5 dB | 1303 ms |
Note-off (0x80) and note-on vel 0 give the same release (within the voice-random spread of THIEF). A 100 ms staccato note releases fully (rms at 8.8 s below -74 dB re peak, decaying). Stress (14 notes > poly 8 > 12 voices, staggered offs half as vel 0, same note re-struck without off, PMOR ch2 and neuralgrid ch11 on the same note 4 ms apart = one voice via the 8 ms coalesce, CC123 on ch11): finite, audible, silent tail (exactly 0) 3 s later for every algorithm: no stuck gate, no cut. Voice stealing = the core's 120 ms fade, not a hard cut. Source-gone release: covered by test_router / test_body (hot-plug stress, both sources gone -> silent). Glide: presets have `pitch_amt = 0` (no pitch envelope) so there is no glide unless a patch sets PITCH.AMT; nothing in the engine touches it.
Findings: nothing in the engine path breaks the envelope. What can: (a) `syn.perf_env_macro` != 0.5 (PMOR ch6 CC4 or a PMOR patch) scales attack/release/sustain, and `EX_PERFRESET` restores 0.5 only when PMOR leaves; (b) persisted HE_PARAM values restored at start (synth ADSR/PD_SYNTH params set by a PMOR patch push or the web UI live in `~/demiurge/state/pmor_engine_state.json` and override the preset on every start); (c) neuralgrid has no ADSR control in contract v2 (ch11 CCs are ignored by the router by design). If EMGOR heard a stuck or clipped envelope, check (a)/(b) first; remove the PD_SYNTH entries (domain 1) from the state file to return to the presets. UNVERIFIED by ear.

## Kick (job 7, "a more chill kick")
neuralgrid ch9 note 44 = pad 8 = KICK A (preset 0 KSUB). Done through engine default params (`src/engine_defaults.h`, applied by `run` after state restore only to ids nothing set, then persisted like every param; offline golden paths never apply them). pmor_core untouched.
| param | before | after | effect |
|---|---|---|---|
| TUNE | 0.9615 | 0.90 | -1.1 semitone |
| OSTARTR | 3.0 | 2.2 | smaller pitch-sweep chirp |
| OMS | 86.8 | 70 | shorter sweep |
| ATKMS | 0.4 | 4 | softer onset |
| NLVL | 0.03 | 0.008 | click/noise down |
| OROUND | 0 | 0.5 | rounder osc A |
| SATIN | 3.0 | 2.2 | less saturator edge |
| OT0 | 3.60 | 1.6 | boom decay |
| GAIN | 1.52 | 1.5 | |
Measured (single hit, vel 110): rms of the first 0.5 s -13.3 -> -16.4 dB (-3.1 dB); tail to -40 dB 2997 -> 1289 ms; peak -11.5 -> -11.6 dBFS (the first-5 ms peak did not drop: it is set by the saturated sweep onset; lowering GAIN lowered the body faster than the peak). Renders: `neptr_engine/renders/kick_before.wav`, `kick_after.wav` (32-bit float stereo, gitignored). KICK B (note 45, pad 9) is NOT changed. Pitch change by estimate only (zero-crossing f0 is unreliable on this sweep): listen.

## Audit pass 2026-11-26 (late): synth envelope vs persisted state / CC64
The live state file `~/demiurge/state/pmor_engine_state.json` holds `fx:[] macro:[64x4] cc64:-1` and 10 params: ALGO 0 plus the chill-kick set. No synth ADSR/PD_SYNTH param is overridden (checked against `/api/state` vs the schema defaults: the only non-default values are those 10 plus BPM). The earlier `cc64=127 persisted` note is stale: `Router::restore` is a no-op in this build and the file now carries -1. CC64/FSR cannot touch the synth anyway: `fx.ext_fsr` is read only by `fxEffective` (`fx.cpp`), which feeds the FX bus. Remaining suspects for a wrong-sounding envelope: `syn.perf_env_macro` (PMOR ch6 CC4 / a PMOR patch) and neuralgrid's note lengths; unverified by ear.
