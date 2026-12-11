# 22. Engine audit: PMOR drums / synth / sampler / sequencer (2026-12-10)

Read-only audit on PRIME NEPTR. Nothing built, rendered, restarted or committed. All paths relative to `/home/gorpi7v5/EMGOR/projects/PMOR/`.
Scope: `pmor_core/` (the live source; the neptr_engine build globs it, `neptr_engine/CMakeLists.txt`), `neptr_engine/src`, `neptr_engine/web`. `engine/` is an OLDER firmware-era copy (it has no `drum_super.cpp`/`events.cpp`/`params.cpp`; its `drums.cpp` differs); it is not what runs on NEPTR and is not used below except where stated.
CPU numbers are only what the repo already records; none were measured here.

---------------------------------------------------------------------------------------------------

## 0. Headline findings

1. The drum engine is already ONE unified "super voice" (`SuperVoice`/`SuperDef`, `pmor_core/drum_super.{h,cpp}`): ~136 float parameters, layered (resonators, glitch bursts, oscillators A/B, noise, clap, metal, cowbell, FM), each layer gated by a level so unused layers cost nothing. The 96 named sounds are only preset rows (`SoundDef`, `drum_sounds.cpp`) mapped into a `SuperDef` by `superFromDef()` (`drum_super.cpp:338`). A merge with the synth is therefore a question of how to host a second voice type behind that same param schema, not of unifying 16 voice classes.
2. On NEPTR nothing in pmor_core sequences. `boot(notesOnly=true)` (`neptr_engine/src/engine_core.h:118-123`, `run_rt.h:75`) sets `g_render_notes_only`, and `render.cpp:114,129` then zeroes every `seqFire()` mask. neuralgrid is the sequencer; the engine only plays notes it receives. All pmor_core sequencer features (GEN dice, arp, swing-aware step grid, start offset, FX auto-loop, stutter retrig) are dead code on NEPTR except the global clock/swing.
3. neuralgrid reaches the drum engine only through note-on + velocity (ch9 notes 36..51, `ng_router.h:200-203`). No drum synthesis parameter, no per-hit modulation, no sampler trigger and no synth-param path exists on the MIDI side. Parameter access is web UI / OSC / PMOR CDC only (`WEB_UI.md`, `pmor_engine.cpp:6`).
4. "Soft" has three concrete causes: a hard 4-voice drum polyphony cap, no dynamics stage anywhere in the drum or master path (soft clipper only), and a deliberately softened kick default shipped as engine default (`engine_defaults.h:12-23`). Velocity changes level by at most 2:1 (`accent = 0.5 + 0.5*vel`, `drum_super.cpp:17`).
5. Per-hit variation exists in only three narrow places (GENFM re-roll, noise-level jitter on VK_NOISE only, random pan/random pitch on a few presets). Everything else retriggers bit-identically.

---------------------------------------------------------------------------------------------------

## 1. DRUM ENGINE

### 1.1 Topology
- 16 pads, one `SuperVoice` per pad (`drums.cpp:21`, `DRUM_VOICES 16` `core_config.h:33`), one `SuperDef` per pad = the pad's live params, plus a reference copy to detect "custom" (`drums.cpp:22-23`).
- 4 groups = 4 "engines" by quadrant: PERC top-left, HAT top-right, KICK bottom-left, SNARE bottom-right (`drums.cpp:152-156`). neuralgrid note = 36 + pad (`ng_router.h:201`), so pad 8 = KICK A.
- 24 presets per group = 96 (16 "classic", frozen golden-exact, + 8 stage-2 `DRUM_SOUNDS 24`, `core_config.h:31-32`). Stale header comment still says 64 (`drum_sounds.cpp:1`).
- Default sound per pad: index 0..3 of each group (`drums.cpp:71-76`).
- Preset -> SuperDef at sound change (`ensureLoaded`/`loadPreset`, `drums.cpp:80-86`); at trigger the SuperDef is copied into the voice (`v.dd = SDEF(pad)`, `drums.cpp:113`) so edits never glitch a sounding hit.
- Retrigger of a sounding pad: 4 ms raised-cosine choke then restart (`drums.cpp:237-249`, `drum_super.cpp:326-333`).
- **Polyphony cap `DRUM_MAX_VOICES 4`** (`drums.cpp:25-27`, steal oldest with a 4 ms fade `drums.cpp:119-123`). Comment: "cpu_max 86 % at 4 on an otherwise idle rig, 114 % + overruns at 6" - that is a Daisy Seed (Cortex-M7) measurement, "one hit ~1.2-2.4k cycles per sample on the M7" (`drums.cpp:117`). Neither CMake overrides the macro, so the Pi 5 build is still capped at 4. The Pi has far more headroom (see 1.6).

### 1.2 Synthesis layers inside one voice (`SuperVoice::render`, `drum_super.cpp:~96-318`)
Each layer runs only if its level > 0.

| layer | method | file:line |
|---|---|---|
| RES (3 pinged resonators) | Biquad-style 2-pole resonator driven by a 0.3 ms exponential ping `pingExc` (`drum_super.h:142`); resonator 0 gets an "attack-FM bump" (freq*`RBUMP` -> freq over `RCLICKMS`) and self-FM "sigh" (`RSELF`, up to 8% by running env); res 1/2 at ratios `RF1/RF2` | `drum_super.cpp:~98-122` |
| GLITCH | N retriggered ping or noise-tick bursts, each `GMUL` quieter, gap `GGAPMS` scaled by LENGTH | `drum_super.cpp:~124-141` |
| OSC A/B | sine / "rounded" (swing-VCA soft-clipped sine) / square (integer-phase) core; pitch env start ratio `OSTARTR` (0.25..32) -> f0 over `OMS` (0.5..500 ms), exp<->log blend `OLOG`; AM, vibrato, partial add; osc B follows with its own start/ms; optional resonant SVF sweep `VCF*` and tracking LP `LPMIX` | `drum_super.cpp:~143-188` |
| FM | 2-op: carrier with optional pitch bump, modulator ratio `FRATIO`, index envelope `FIDX0 -> FIDX1` over `FMS`, scaled by TONE (0.5..1.5x); `FGEN` per-hit re-roll (see 1.5) | `drum_super.cpp:~190-200`, trigger `:38-52` |
| NOISE | shared LCG noise (one per block, `drums.cpp:290`) -> optional 1-pole HP -> Cytomic ZDF SVF (BP<->HP blend), env with attack/hold/T60, optional filter sweep, velocity depth `NVEL`, jitter `NJIT` | `drum_super.cpp:76-99, 202-206` |
| CLAP | band-passed noise, N bursts (`CN` 1..12, `CGAP` 1..60 ms, `CDUR`) + smooth tail | `drum_super.cpp:~208-222` |
| COWBELL | two squares -> two BPs -> swing VCA, two-stage env | `drum_super.cpp:~224-236` |
| METAL | shared 6-square 808 bank (`MetalBank`, `drums_priv.h:60-80`, ticked once per sample for all voices) -> BP1/BP2 -> HP, optional 2-band cymbal, shared-noise blend, bell ping pair, delayed 2nd hit (pedal chick) | `drum_super.cpp:~238-275` |

Output stage per voice (`drum_super.cpp:276-299`), every stage is a mix with 0 = off:
crush (sample-and-hold + bit quantise, `CRUSHMIX/CRBITS/CRHZ`) -> drive (`drumSwing` = g*s/(1+|s|), `DRIVE` 0..10, `DRVMIX`) -> 2-stage fold (`FOLDMIX`) -> DC block -> tone SVF (LP<->HP, TONE knob 400 Hz..~12.8 kHz, `toneHz` `drum_super.cpp:36`) -> `sTanh` saturator (`SATIN` 0.25..10, `SATMIX`) -> `GAIN` (0..16).
"Depth" stage after that (`applyExtras`, `drum_super.cpp:301-318`): XSNAP (filtered-noise transient, per-group decay 2-8 ms), XBODY (sub sine at fBase*ratio or fixed 4.2 kHz for hats, decays over 0.7*totalLen), XDRIVE (sTanh up to 7x), XCRUSH (hold 1..15 samples + 12 -> 4 bit). Per-group knobs add on top of the preset's own value (`drum_super.cpp:66-71`).
Pan: fixed per group; PERC pan 0.25 + random 0..0.5 per hit, hats alternate L/R (`superFromDef`, `drum_super.cpp:~359-361`).

### 1.3 Voice kinds (what each preset row actually is) - `drums_priv.h:144-199`, tables `drum_sounds.cpp:34-268`
- VK_RESON: 808/boom/deep/click/thump kicks, toms, conga, clave, bongo, wood, modal snare, rims.
- VK_DUAL: two tonal layers (ping or pitch-swept osc, `useOsc`) + noise layer. 909 kick/punch/dist, most snares, tom9.
- VK_SWEEP: sine/square pitch sweep + noise + optional crush/VCF/AM/vib. PHONE, SUB, TRAP, FOLD kicks; chirp, laser perc.
- VK_CLAP (clap9, clap8, flam), VK_NOISE (brush, noh, shake), VK_METAL (808/909 hats, crash, ride, ping hats), VK_FM (snare FM/glass, fmcym), VK_COWBELL, VK_GLITCH (kick GLICH, DUST), VK_GENFM (perc GEN1-3), VK_LEGACY (EMGOR v2: sine + partial, one-pole pitch drop, LCG noise, tanh; 32 of the classic sounds).

### 1.4 Preset inventory (24 per group, `drum_sounds.cpp:12-25`)
- KICK: KSUB KCLUB 808 909 KCK1 KCK2 KCK3 K808 K909 KHARD PHONE SUB BOOM DIST RUMBL GLICH | DEEP PUNCH TRAP TAPE CLICK THUMP FOLD DUST. 8 are VK_LEGACY. Saturation `satDrive` 1.8-7.2 on the non-legacy ones; legacy ones get fixed `satIn 3` (`drum_super.cpp:372`).
- SNARE: SNP1 808 GATE CLAP9 SNP2 SNRF CHOP CLAP ESNR RIM 909 CLAP8 TIGHT MODAL FM ZAPN | SNAP ROOM RIMS FLAM CRSH TRAPS BRUSH GLASS.
- HAT: HCL CH808 CRASH HOP HMD WASH EHAT1-3 ECYM OH808 CH909 OH909 RIDE NOH FMCYM | TICK SIZZL TRSH PEDAL SHAKE OPEN2 BELLH RING2. Only CH909/OH909/TRSH carry a crush.
- PERC: TOML CHIRP COWB CLAVE TOMM TOMH BELL BLIP LZTOM FMBEL MTL COSMO TOM9 CONGA LASER BONGO | GEN1 GEN2 GEN3 TOMLO TOMHI FUNK WOOD CONG2.
- Level trim `gain` per row is a measured level-match (2 - 12x, e.g. BRUSH 12.36, TICK 9.24), applied AFTER saturation (`drums_priv.h:224`).

### 1.5 Parameters and who can reach them
Exposed set = every SuperDef float, schema-driven (`SDEF_PARAMS` table `drum_super.cpp:~436-478`, static_assert `:480` that every float has an entry). Param ids: pad p in domain `PD_DRUMSYN0 + p/4`, index `(p%4)*256 + k` (`params.h:12-13`, `params.cpp:98`); per-pad page LENGTH PITCH TONE REV VOL SOUND (`drums.cpp:193-202`, `params.cpp:88-89`); group volumes (`params.cpp:101`); 4 engine depth knobs per group (`params.cpp:102`, names `drums.cpp:54-59`); 8 "DEEP" recipe multipliers per group PITCH DECAY LAYER2 NOISEF NOISEQ NOISEDEC SWEEP FM, range 0.25..4 log (`drums.cpp:60-66, 97-110, 216-217`).
Roughly 64-87 params per engine are shown after hiding unused fields (`sdefInitEngines`, `drum_super.cpp:~493`, `WEB_UI.md` DRUMS tab).

| reach | what |
|---|---|
| neuralgrid (MIDI pool) | drum note on ch9 note 36+pad, velocity only; FX slot holds ch15 CC0-63; macros CC112-115 (stutter / slow-chorus / crush-dist / speed); TIME WARP CC116 (`ng_router.h:200-221`). NO drum param, NO per-hit mod. |
| PMOR hardware (ch1) | drum note + vel (`ng_router.h:184`); params over CDC (`cdc_host.h`, `slotwire.h`). |
| Web UI :8092 | every param in the schema (1853 params + 128 FX pads), knobs, preset save/load, pad audition (`WEB_UI.md`, `control.h:243` audition). |
| OSC | `/pmor/param`, `/pmor/drum` if `osc_port` set in conf (`run_rt.h:6, 129`). |

Velocity: `accent = 0.5 + 0.5*vel` (`drum_super.cpp:17`) feeds the ping excitation (`drum_super.h:142`), `NVEL`/`OVEL` (legacy rows only set these to 1), `XSNAP`/`XBODY` amplitude. Net: vel 1 vs vel 0 is only 2:1 in the exciter, and many layers ignore it.

### 1.6 CPU cost (as recorded; none measured in this audit)
- M7 firmware: ~1.2-2.4k cycles/sample per voice, 4-voice cap needed (`drums.cpp:117`).
- Pi 5 engine, `tests/bench_rt.sh`, 256-frame callbacks (budget 5333 us): idle 12 us, "play" (drums ch9 + arp ch11) mean 90 us / max 193 us (1.7 % / 3.6 %), all 64 FX slots held 317 us, full stress 748 us mean / 1048 us max = 20 % (`neptr_engine/README.md`, Real-time safety section). Live log worst-case 4-4.5 % per 10 s (same file). So the 4-voice cap is a Daisy constraint carried over, not a Pi constraint.
- Per-sample cost is gated by layer levels, per-voice `age&7` coefficient update and `SvfC` memo (`drum_super.h:13-14`, `drum_super.cpp:~95`). Libm still in the hot loop: `sinf` on oscillators/FM/ping, `cosf` in the choke and attack env, `logf/expf` at trigger (`drum_super.cpp:29-32`).

### 1.7 Where it sounds soft / "not hard" (evidence)
1. **Voice cap 4** (`drums.cpp:26`): a busy glitch roll steals the oldest voice with a 4 ms fade, so hits cut each other instead of stacking.
2. **No dynamics anywhere**: no per-voice or bus compressor/limiter in the drum path; `outputProcess` has only a Fruity-style soft clipper at -4.4 dB (`output.cpp:60-83`, `core_config.h:45`) and a +-`MASTER_UNITY 0.2848` clamp (`core_config.h:44`). `fx_v2.cpp` has SQUASH (limiter/clip, `:738`) and PUMP (`:543,893`) but they are momentary FX pads, not a standing drum stage.
3. **Saturation is per-voice, soft, and fixed by preset**: `sTanh(u*SATIN)` (rational approximation, bounded at +-1, `drum_super.h:10`) with `SATIN` typically 2-7 on kicks, 1 (off) on most snares/hats (`satMix` is set only for non-metal non-legacy sounds, `drum_super.cpp:371`, so hats never saturate). `drumSwing` drive and fold are also off on most rows. XDRIVE exists (`drum_super.cpp:311`) but defaults 0 and only 5 presets set it.
4. **Transient shaping is one tool**: XSNAP (filtered noise burst, `:304`) and the RES click bump. No attack-time modulation per hit, no clipping of the first ms, no transient/sustain split. Preset attack is 0.4 ms cosine (`atkMs 0.4`, `drum_super.h:19`; `drum_super.h:~114` env), softened further on the shipped default kick to 4 ms.
5. **Pitch-envelope depth is capped at schema level but not low in absolute terms**: `OSTARTR` 0.25..32 over 0.5..500 ms, `RBUMP` 1..8 (`drum_super.cpp:~446,451`). Presets mostly use 1.5-4 (kicks 1.25-3.4, `drum_sounds.cpp`), 7 on legacy v2 kicks (`lDrop` 3-8 is a one-pole drop, different law). Real limits: only ONE pitch envelope per voice (osc A; B shares timing), exponential only (+log blend), no multi-stage or velocity-scaled sweep. 8 and 12 octave dives (x256+) are out of range (max start ratio 32 = 5 octaves).
6. **Shipped default kick is deliberately gentle**: `engine_defaults.h:12-23` ("more chill": attack 4 ms, click level 0.008, saturator 3.0 -> 2.2, sweep ratio 3 -> 2.2, round oscillator). Applied only if the param has not been set by another source (`engine_defaults.h:28`).
7. **Per-hit variation almost absent** (see 1.8).
8. **Master ceiling**: output is clamped at 0.2848 FS after a soft clip (`output.cpp:61, 75-80`; the PostFx macros also top out around +0.6 dBFS before the sink per `README.md` Proposed #1), so hard-hitting content has little headroom to be driven into.

### 1.8 Per-hit variation that exists
- GENFM (PERC GEN1/2/3, `gfChaos` 0.35/0.7/1.0): every hit re-rolls carrier (+-1.5 oct * chaos), ratio from an 8-entry table, index, decay and drop (`drum_super.cpp:41-52`). Also `FGEN` is a param: FM can be made generative on any sound with a FM layer.
- `NJIT` (noise level +-10 %, `drum_super.cpp:205`) - only set by VK_NOISE rows (`:406`).
- `RNDPITCH` / `rndMix` random 300..2400 Hz for legacy BLIP/COSMO (`drum_super.cpp:25, 348`); `PTOM` random scale degree + random octave for toms/chirp/perc (`:24`); `PANRND` perc pan (`:56`).
- Seeded LCG, reseedable (`pmorReseed`, `render.cpp:27`); `s_ctrlRnd` is the per-hit seed passed into `trigger()` (`drums.cpp:34, 114`).
- No round-robin, no velocity-to-timbre, no per-hit decay/sweep/drive randomisation on any classic preset.

---------------------------------------------------------------------------------------------------

## 2. SYNTH ENGINE

### 2.1 Structure
- `SYN_VOICES 12` (8 playable `SYN_MAX_POLY` + 4 releasing, `core_config.h:28-29`; "16 glitched the board"). One algorithm active at a time (`syn.algo`), 8 algorithms with a `SynPreset` each (`synth.h:9-33`). 5 factory presets per algorithm (INIT PLUCK PAD LEAD BASS) + 32 file slots (`synth.h:63-75`).
- Voice stealing: oldest note, 120 ms fade (`synth.cpp:109-148`).
- Output: per-voice SVF -> amp env -> sum; THIEF path sums into a stereo bus then `dl*2` tanh-approx then `*0.8*volume` (`synth.cpp:630-634`).
- Velocity is IGNORED: `(void)vel; // velocity is reserved for a future amp-scale hook` (`synth.cpp:171`). Sequencer fires fixed 0.8.

### 2.2 Algorithms (`synth_algos.cpp`; params named in `synth.cpp:~650-660`)
| # | algo | method | 4 knobs |
|---|---|---|---|
| 0 | THIEF | per-note re-rolled "patch": 40% harmonic 2-op FM pluck / 60% detuned tri stack (+-1.2%), per-note VCF snap env, random resonance, 15% swells, 10% glide notes, krell drift; ignores preset ADSR/filter pages (`synth_algos.cpp:70-118`) | CHARACTR GLIDEPCT SWELLPCT DRIFT |
| 1 | FM | 2-op, ratio, index env decay, feedback (`:120-126`) | RATIO INDEX IDXDECAY FEEDBK |
| 2 | WAVE | 8-table wavetable morph, 3-osc detune, env->morph (`:129-133, 212-232`) | TABLE MORPH DETUNE ENVMORPH |
| 3 | PLUCK | Karplus-Strong (`KP_LEN 900`) | DAMP BRIGHT PICKPOS DECAY |
| 4 | SUPER | 5-saw supersaw + sub | DETUNE SPREAD MIX SUB |
| 5 | CZ | phase distortion | DISTORT RESO ENVDIST SHAPE |
| 6 | FOLD | sine -> wavefolder | FOLD SYM ENVFOLD DRIVE |
| 7 | ADD | 8-partial additive, per-note drift | TILT ODDEVEN DECAYHI DRIFT |

### 2.3 Per-preset params and mod sources (`synth.h:24-33`, pages `synth.cpp:672-724`)
ADSR amp; cutoff (40..12000 Hz, keytracked sqrt(note/220), `synth.cpp:~536`) + resonance; filter ADSR + `FAMOUNT` (-1..1); pitch envelope `SEMIS` +-24 with `GLIDEIN` (`glide_out` stored but never applied in `synTriggerNote`); `WIDTH` x `WIDTHPRB` generative pan (`synth.cpp:88-103`).
Mod sources: (a) one global block-rate LFO, 0.05..20 Hz, SINE/TRI/SQUARE/S&H -> CUTOFF (+-2 oct) / PITCH (+-2 st) / AMP (down to 50 %), default depth 0 = off (`synth.h:49-59`, `synth.cpp:197-199, 489-505`); (b) per-voice filter env and amp env; (c) performance inputs `perf_octave`, `perf_env_macro` (plucky <-> ambient, THIEF), `perf_cutoff` (compile-disabled, `PERF_ACCEL_FILTER 0`, `core_config.h:13`), `wash_coef` (FX WASH override) (`synth.h:41-45`). None is routed from neuralgrid except algorithm select (Program Change on ch11 -> `PD_SYNTH 256`, `ng_router.h:205`) and the note stream (ch11); everything else is web/OSC/PMOR-CDC.
No LFO per voice, no mod matrix, no velocity, no key-aftertouch, no unison control beyond the per-algo detune.
- Exposed in web UI: SYNTH tab, sub-tab per algo + VOICE + LFO (`WEB_UI.md`).

### 2.4 Differences vs drums relevant to a merge
Voice model `Voice` (`synth_private.h:49-88`) is a scratch-bag (phase[5], ratio[5], aux[6], apart[8], iaux) with meaning per algorithm; the drum voice is a typed layered struct. Synth is sample-time free-running block render with a sum; drums are voice-major with shared noise/metal buses (`drums.cpp:283-306`). Synth params live in `SynPreset[8]` + `SynLfo`; drum params in `SuperDef[16]`.

---------------------------------------------------------------------------------------------------

## 3. SAMPLER

- 16 slots x 2 s mono float (`SMP_SLOTS 16`, `SMP_LEN 96000`, SDRAM/RAM `smp_buf`, `sampler.h:39`, `core_config.h:34-35`). Record from the line input starting on press with a fade-in (`sampler.cpp:~470-482`); files load via the slot mailbox (engine) from `.aud` (`neptr_engine/src/pool_in.h`/`slotwire.h`, web "load a .aud file").
- Voices: `SYN_MAX_POLY` = 8 (`sampler.cpp:~459`), oldest steal / same-slot choke 5 ms (`sampler.cpp:22,365-404`), generative pan with width/probability (`:273-290`).
- Per-slot: PITCH +-1 oct (varispeed `clk.varispeed`), FORMANT (two-grain windowed schedule with `GRAIN_HALF`; `plain` bit-transparent when pitch=formant=0, `sampler.cpp:292-310`), one-pole CUTOFF, REVERSE (`sampler.h:7-12`); ext: START, END, LOOP (ends on next hit or 8 s), ATTACK 1..2000 ms, RELEASE 1..4000 ms (`sampler.h:16-22`, pages `sampler.cpp:108-123`).
- Interpolation linear (`bufRead`, `sampler.cpp:181`). No ADSR beyond fade in/out, no filter envelope, no slicing/chop-by-grid, no per-hit randomisation of start/pitch.
- Glitch machinery: `samplerRetrig` stutter chops with a shadow playhead (`sampler.h:58-60`, `sampler.cpp:411-432`) - driven by the core's FX retrig scheduler, which is DISABLED in notes-only mode (see 4.3); `samplerSetWarp` TIME WARP real head speed -1/0.5/1/2 with 7 ms crossfades (`sampler.cpp:76-90, 334-340, 527-551`), driven from neuralgrid CC116 (`ng_router.h:219`, `engine_core.h:281-283`).
- Reach: PMOR ch3 notes only (`pmorhc::decode`, `max/pmor_hostctl.h:109`). **neuralgrid has no sampler route**: the router handles ch9 (drums), ch11 (synth), ch15 (ctl) only (`ng_router.h:200-221`). Params via web/OSC/CDC.

---------------------------------------------------------------------------------------------------

## 4. SEQUENCER and performance features

### 4.1 What exists in pmor_core (`sequencer.{h,cpp}`, `clock.{h,cpp}`, `render.cpp`)
| feature | status | cite |
|---|---|---|
| Steps | 16 bars x 16 steps = 256, each step a 16-bit lane mask (bit = pad); per ENGINE (drums, synth, sampler) | `core_config.h:17-19`, `sequencer.h:12-14` |
| Length | bars 1..16 and steps-per-bar 1..16 per engine, independent; grow tiles the loop, shrink keeps hidden data | `sequencer.h:14-15`, `sequencer.cpp:63` |
| Polymeter (loose) | YES in effect: each engine has its own loop length, step = `gstep % loopLen` (`sequencer.cpp:~321`); no per-lane length | `sequencer.cpp:321` |
| Start offset | per-engine rotation from first-hit record | `sequencer.cpp:14, 330` |
| Probability | NO per-step probability. One master `probability` x `density` per engine, only used in GEN mode | `sequencer.h:18-19`, `sequencer.cpp:337-` |
| Ratchet / retrig | NO per-step ratchet. Only the FX pad stutter (ST4..ST32, BZZ) retriggers the last masks via a callback (`fx.cpp:43-80`, `render.cpp:37-42`) | |
| Micro-timing | NO per-step offset. Only global swing | |
| Swing | YES, global: odd 16ths lengthened up to 34 % (`clk.swing*0.34`), average step preserved exactly | `clock.cpp:242-247` |
| p-locks | NO | |
| Conditional trigs (fill, 1:4, A:B) | NO | |
| Fills | NO | |
| Pattern chaining / song | NO in the sequencer. 64 patch slots (4 pages, `core_config.h:48-49`) hold whole states incl. sequence; no automatic chaining | |
| Generative | GEN mode: drums = monophonic (max ONE hit per 16th), density*prob*2.4 fire chance, then pad picked by weights: kick beats 1,3 (1.0 vs 0.25), snare 2,4, hats on 8ths (0.9 vs 0.2), perc 0.12; held pad = live roll (chance 0.35+0.65*prob, <=2 added); synth: held-chord arp with density/poly; sampler flat roll; dice re-roll on GENRATE subdivision (1/4..1/32 incl. triplets) | `sequencer.cpp:~228-300, 335-396`, `clock.cpp:20-22` |
| Arp | plain arpeggiator over held/sequenced notes, 1/16..1/4 | `sequencer.cpp:198, 327-333` |
| HALF / DBL / STOP shadow clock | remaps the sequencer step; DBL adds a mid-step event | `render.cpp:89-135` |
| Live record | quantised, "wait for first hit" | `sequencer.h:61-75` |
| Tap guard | drops a sequenced hit if the pad was hand-tapped within 0.45 step | `render.cpp:45-59`, `core_config.h:14` |
| Drum hit velocity from sequencer | fixed 1.0 (0.9 on retrig) | `render.cpp:119, 39` |
| Synth note velocity from sequencer | fixed 0.8, and velocity is ignored by the synth anyway | `synth.cpp:~436, 171` |
| FX auto-loop (record/replay pad holds) | exists | `fx.cpp:179, 223` |

### 4.2 Disabled in the engine's notes-only mode (`g_render_notes_only`)
- `render.cpp:35` declares it; `render.cpp:114` and `:129` force `masks[e] = 0` for every engine - **the whole sequencer and generative layer is off** (MANUAL/PLAY/GEN/arp/start-offset).
- `fx.cpp:50`: the retrigger scheduler (ST4..ST32, BZZ) returns early - stutter via the core is dead; reason in the source: "PMOR's own retrigger notes arrive over MIDI".
- `fx.cpp:179, 223`: FX auto-loop replay/record disabled.
- Consequence compensated engine-side: `neptr_engine/src/post_fx.h` re-implements stutter (ST4/8/16/32/BZZ), HALF/DBL/STOP, LOOP and macros as post-render audio effects (`post_fx.h:1-12`); TIME WARP handles sampler/drums-rev natively (`engine_core.h:281-283`). The engine-owned stutter is a parallel buffer FX, not a retrigger of voices, so it does not re-excite drum/synth voices.
- What stays alive in notes-only: clock/swing (the grid is the phase-locked `demiurge_clock`, `engine_core.h:228-232`), tap guard is irrelevant (no sequenced hits), the FX engine (pads), metronome silenced (`engine_core.h:221`).
- STATUS/WEB: "the engine is notes-only: sequencer params are stored, not played" (`WEB_UI.md`, MASTER tab). The `render --sequence` offline command boots with notesOnly=false (`pmor_engine.cpp:38`) - used only for offline renders/tests.

### 4.3 Who sequences now
**neuralgrid** (Pi 5, `septagraph`, over RTP-MIDI via `neptr-netbridge`), on ch9 drums, ch11 synth, ch15 control (`ng_router.h:3-7`). PMOR hardware (if plugged) sequences itself on ch1-6 and sends notes; both can drive the same engine at once, with a 8 ms cross-source double-trigger coalesce (`ng_router.h:9, 166-172`, `PMOR_BODY.md`). Demiurge owns tempo (ch16 CC120/121, `ng_router.h:248-252`); the engine can never transmit clock.
Engine OFF gate: with no neuralgrid session the engine goes silent after `off_tail_ms` (`engine_core.h:79-89, 240-255`).

---------------------------------------------------------------------------------------------------

## 5. ARCHITECTURE SEAMS

### 5.1 Threading and shared state
- Single audio thread: `EngineCore::process()` -> `renderBlock()` -> `pmorRenderBlock()` in 64-frame core blocks (`engine_core.h:181-237`, `BLOCK 64`). Producers (ALSA-seq MIDI thread, CDC, OSC, control/web thread) call `queue()` into one 8192-entry ring (`PQ`, `engine_core.h:60, 149-167`); producers share a spin flag; the consumer never locks. Events are `{type, id, float}`: `HE_PARAM, HE_DRUM, HE_SMP, HE_SYN_ON/OFF, HE_FX_ON/OFF, HE_CTL, HE_BEND, HE_FXCC` + `EX_*` (`max/pmor_hostctl.h:25`, `engine_core.h:38`). Drum hit = `drumsTrigger(pad, vel)` (`hostctl.h:89`).
- Budgets: <=128 params and 1 sample slot per block when `paramBudget/slotBudget` set (`engine_core.h:96-98, 209-212`).
- Param model: one flat schema, every param id -> `float*` (`params.cpp`), written from the queue in `apply_` via `pmorParamSet` (`engine_core.h:273-303`). Last-writer bookkeeping per id (`engine_core.h:41-49, 157`).
- Globals: `g` (`shared_state.h`: pad_engine, pads_held, tap_at, seq_hit_at, gstep, bar, bpm, fsr/lidar/accel), `clk` (clock), `seq`, `syn`, `drums`, `smp`, `fx`, `outp` - plain globals, no locks, single audio writer; the control plane writes floats directly (e.g. `drums.eng`, `drum_deep`). Voice state is private to each module.
- Render order per block (`render.cpp:137-176`): synthProcess -> drumsProcess -> samplerProcess (perf-bus variants for FX throws) -> `fxProcess` (bank FX, hold-based) -> metro -> `outputProcess` (soft clip + clamp) -> `PostFx::process` (engine macros / stutter) in `renderBlock` (`engine_core.h:233`). Drums and synth are summed BEFORE fx and master; the only separation is the "perf engine" bus (`render.cpp:142-169`).

### 5.2 Drum vs synth code paths today
| aspect | drums | synth |
|---|---|---|
| trigger | `drumsTrigger(pad, vel)` per pad, ISR-safe, pending retrigger after choke | `synthNoteOn/FireStep/RetrigLast`; MIDI note -> scale pad -> `synTriggerNote(degree, octave, vel)` (`hostctl.h:41-55`) |
| voice alloc | fixed: one per pad, cap 4 sounding | pool of 12, alloc/steal, poly 1..8 |
| params | `SuperDef` (136 floats) per pad | `SynPreset` per algorithm (24ish) + LFO |
| velocity | accent 0.5..1 into exciter | ignored |
| envelope | analytical exp env from `age`, tNow/tEff (supports REVERSE) | stateful one-pole / ADSR objects |
| filter | none global (per-layer SVFs) | Chamberlin SVF per voice, block-rate coeff |
| mod | none (only per-hit random) | one global LFO + filter env |
| noise | shared block noise + shared metal bank | per-voice LCG |

### 5.3 Plug-in points for a unified voice (candidates, not designs)
1. **Param schema is already generic**: `SDEF_PARAMS` + `PD_DRUMSYN0+p/4` ids (`params.h:12`, `params.cpp:98`). A "pad kind" selector (synth-note voice vs drum voice) can live behind the same per-pad id space; web UI is schema-driven (`WEB_UI.md`).
2. **`SuperVoice::render` layers** (`drum_super.cpp:96-318`): every layer is level-gated; the synth algorithms (FM, supersaw, CZ, fold, additive, wavetable, Karplus) can be added as further layers, or the drum layers (resonator, metal, clap) as new synth-algorithm cases. FM already exists in both with different code (`synth_algos.cpp:199` vs `drum_super.cpp:~190`).
3. **Output stage** (`drum_super.cpp:276-299`) is per-voice and generic (crush/drive/fold/tone/sat): the synth has none of these on its output; giving synth voices the same `crush..sat` chain is a direct re-use of the code.
4. **Trigger seam**: both end at `HE_DRUM` / `HE_SYN_ON` in `pmorhc::apply` (`hostctl.h:89-91`) and the router's `drumHit`/`noteOn` (`ng_router.h:156-173`); a unified event (pad + pitch + vel + per-hit param bag) could be one new `HE_*` or a velocity+aux in the existing event.
5. **Block-major mixing**: drums run voice-major with shared noise/metal buffers (`drums.cpp:283-306`); synth runs voice loop with per-voice noise. A unified renderer would need to pick one (voice-major with shared buses is cheaper).
6. **Choke/steal** are separate (`drums.cpp:119` vs `synth.cpp:109`); a unified pool needs one policy.
7. **Post stage** `PostFx` (`post_fx.h`) is already an engine-owned post-render stage with macro slews; a standing dynamics stage fits there without touching pmor_core goldens (the check gate requires bit-exact goldens, `STATUS.md`): "bit-transparent while every wet is 0" is the existing contract (`post_fx.h:5`).
8. **Golden constraint**: pmor_core is "verbatim" and golden-compared bit-exact (`STATUS.md`); any new voice must be additive with a default that leaves classic renders unchanged (the same discipline `SuperDef` uses: "every optional stage = a mix whose preset values are 0/1", `drum_super.h:~46`).

---------------------------------------------------------------------------------------------------

## 6. GAP LIST ranked toward glitchy / hard / generative

Rank = (impact on the target) / (distance from today's code). H = already half there.

1. **Raise the drum voice cap (H)** - `DRUM_MAX_VOICES 4` (`drums.cpp:26`) is an M7 limit; the Pi 5 bench shows ~2 % for a busy drum+synth pattern (`README.md`). One `#define` + a Pi bench. Biggest immediate "harder" (stacking, no stealing under rolls).
2. **Standing drum bus dynamics (compressor + clipper/limiter + parallel crush)** - none exists. Place in `PostFx` or just after `drumsProcess` (separate drum bus is not currently available: drums and synth are summed in `render.cpp:153-168`; only the PERF bus splits them). Level also boxed in by the 0.2848 master clamp (`output.cpp`).
3. **Per-hit variation system (generative core)** - turn the existing GENFM idea into a general `chaos`/spread per hit for pitch, decay, sweep depth, drive, noise, pan, start time; seedable per pad and reseed-able (the LCG plumbing exists, `drums.cpp:34, 114`; `drum_super.cpp:41-56`). Gap is a generic spread table, not new DSP.
4. **Velocity -> timbre** (accent only scales exciter, 2:1): map vel to drive, pitch-sweep depth, noise level, attack. Cheap in `trigger()` (`drum_super.cpp:17`) and the synth ignores velocity entirely (`synth.cpp:171`).
5. **Hit-level pitch/decay envelope depth** - OSTARTR max 32 (5 octaves) over a single stage, exp only; add multi-stage or bipolar/negative sweep, and make `RBUMP`/`OSTARTR` velocity-scalable. Also expose to the note path so neuralgrid can modulate per hit.
6. **A MIDI/control path for per-hit params from neuralgrid** - currently velocity only (`ng_router.h:201`). Needed for any "glitchy per step" idea (p-lock substitute). Could be velocity-as-macro or a CC-before-note convention on ch9/ch11/ch15; params already addressable by id.
7. **Engine-side retrig/ratchet (voice-level, sample-accurate)** - ST4..ST32/BZZ in notes-only is an audio-ring stutter (`post_fx.h`), not a retrigger; `fxRetrigTick` is disabled (`fx.cpp:50`). Re-enabling retrig of voices in notes-only mode needs a schedule inside the engine (grid is available: `clk.step_samples`, `engine_core.h:228`). Drum VK_GLITCH retrigs exist only inside two presets (`GLICH`, `DUST`, `drum_sounds.cpp:66, 84`).
8. **Transient shaper / clipper per voice as standing stages** - XSNAP/XDRIVE/XCRUSH default 0 and are only reachable via group knobs; make a per-pad "punch" with standing defaults for the hard kit; fix hats never getting `satMix` (`drum_super.cpp:371`).
9. **Merge synth into the pad-voice schema** (see 5.3): FM already duplicated; synth gains the drum output stage (crush/fold/tone/sat), drums gain pitched/sustained mode and the LFO/filter-env.
10. **Sampler hooks for glitch** - neuralgrid has no sampler route (`ng_router.h:200-221`), no slice/chop, linear interp, no per-hit start/pitch randomisation; stutter chops need the disabled retrig scheduler (`sampler.cpp:411`).
11. **Sequencer is absent on this box**: per-step probability, ratchet, micro-timing, p-locks, conditional trigs, fills, chaining do not exist in pmor_core and would have to be built where the notes originate (neuralgrid) or as a new engine-side sequencer. Existing GEN dice (`sequencer.cpp:232-300`) are monophonic for drums and global-probability only.
12. **Smaller issues**: synth `glide_out` never applied; synth velocity ignored; `drum_sounds.cpp:1` header says 64 sounds (96); `gain` trims are measured but marked pending in the header comment (`drum_sounds.cpp:27-33`, stale vs. the numbers in rows); `engine_defaults.h` softens kick A at the engine layer, so the web UI shows the same param values as presets until overridden (`paramIsSet`, `engine_defaults.h:28`).

---------------------------------------------------------------------------------------------------

## 7. Unverified / caveats
- Nothing was run. CPU figures are quoted from the repo (Daisy comment, README bench on twink), not measured here; the Pi 5 voice-cost per drum voice has no per-voice number in the repo.
- `engine/` (older copy) was not audited; the live path is pmor_core.
- Line numbers marked with `~` are approximate (read from long single-line regions); others were read directly.
- Whether the live binary on PRIME is `.next` or the older `cfdf9a42` (README) was not checked; descriptions assume source = what the next swap will contain.
