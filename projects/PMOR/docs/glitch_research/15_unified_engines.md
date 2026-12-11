# 15 - Unified drum + synth engines: survey and STEAL FOR EMGOR

Goal: merge PMOR's synth engine and drum-synth engine into one voice type. Source quality note: this survey used web search snippets plus one fetched page (the Plaits manual). Elektron's own manual, the Korg SDK repo, Nord and AAS docs were NOT read. Anything marked (unverified) comes from retailer/review snippets. All CPU numbers in section 3 are estimates, not measurements; measure on the Pi 5 before committing.

## 1. Survey

### Elektron Syntakt (machines)
- 12 tracks: 8 digital, 4 analog (3 drum + 1 cymbal). Each track is assigned a "Machine", a tone generator type. Digital tracks offer about 10 machines each, mostly drum-oriented, and the drum machines are primarily FM. Counts vary by source (30-39). (unverified: retailer/review text)
- 128 patterns, up to 64 steps, per-track length, parameter locks per step. Machine selection is not p-lockable; you change it through Sound Pool / Sound Lock instead. Sound Pool holds 128 sounds (library 2048). (unverified)
- Synth machines are monophonic apart from a chord machine. Tracks can also be MIDI tracks.
- Takeaway: "any track can be any voice" is done by making the machine a track attribute (swapped via sound recall), while every machine exposes the same fixed set of macro knobs. Parameter locks work uniformly because the parameter page is the same shape for every machine.
- https://perfectcircuit.com/signal/elektron-syntakt
- https://www.musicradar.com/news/elektron-unveils-syntakt-drum-computer-synth

### Sonic Charge Microtonic / Bitspeek
- Per channel (8 channels): oscillator + noise generator + mixer with per-channel distortion and EQ. All synthetic, no samples.
- Oscillator: 3 waveforms, pitch modulation modes: decaying sweep (rate = time to fall to base), sine modulation (FM-like inharmonic), filtered-noise modulation.
- Noise: multimode filter (LP/BP/HP), stereo uncorrelated mode, envelope shapes exponential / linear / "modulated" (clap-like bursts). Oscillator and noise have separate amp envelopes.
- Takeaway: the whole kick/snare/hat/clap family is osc + pitch env + noise + two envelopes + a shaper. This is the cheapest complete drum topology and it also yields bass, zaps, plucks.
- https://manualmachine.com/soniccharge/microtonic/1791604-user-manual
- https://www.manualsdir.com/manuals/349731/sonic-charge-microtonic.html?page=4

### Korg drumlogue and volca drum
- drumlogue: 4 analog drum parts + 7 digital parts (6 sample, 1 synthesis "Multi-Engine"). Multi-Engine takes up to 24 user synth units from the logue SDK, C/C++ with ARMv7-A NEON, played from its own sequencer lane or MIDI, true polyphony only via MIDI, 32 MB user storage (conflicting statements from Korg, unverified).
- volca drum: 6 parts, each with 2 layers; each layer picks one of 5 oscillator waveforms (or both layers identical for thickness). Shaping chain: overdrive, wave folder, bit reduction. Waveguide resonator (tube / strings modes, physical-model based) with a per-part Send. Motion sequencing records 69 parameters; any parameter automatable.
- Takeaway: layer pair + shaper chain + shared waveguide with per-voice send. The shared resonator is the key trick: one expensive resonator, six sends.
- https://www.korg.com/us/products/drums/drumlogue/sdk.php
- https://www.soundonsound.com/reviews/korg-drumlogue
- https://www.soundonsound.com/reviews/korg-volca-drum
- https://www.korg.com/us/products/dj/volca_drum/index.php

### Mutable Instruments Plaits (and Rings, Peaks lineage)
Fetched manual facts:
- 16 models per the manual (24 after firmware 1.2 "ORANGE" additions, via search snippets; MIT-licensed source in pichenettes/eurorack, plus a Rust port sourcebox/mi-plaits-dsp-rs).
- Three macro knobs only: HARMONICS, TIMBRE, MORPH, plus FM and MORPH/TIMBRE attenuverters, a trigger, a LEVEL (accent) and model select.
- Model groups: 1-11 oscillator models (VA, waveshaper/wavefolder, 2-op FM, formant, additive, wavetable, chords, speech, swarm, filtered noise, dust); 12-13 physical (Mini-Rings string and modal resonator); 14-16 drums (bridged-T kick with pulse exciter, multi-mode drum with band-pass noise, square-osc metallic/noise hat).
- Drum models: MORPH = decay in all three. HARMONICS/TIMBRE change meaning per model: 14 attack sharpness+overdrive / brightness; 15 harmonic-vs-noise / balance of drum modes; 16 metallic-vs-noise / HP cutoff.
- Physical/drum models use their own decay envelope and disable the internal LPG. LEVEL acts as accent on percussive models.
- Polyphony limited by CPU: 3 voices in inharmonic string mode, 1 voice with 24 partials in modal mode on Plaits' hardware (an STM32F37x, far weaker than a Pi 5).
- Takeaway: the same three knobs mean "tone amount / spectrum shape / time" across everything. Normalising meaning (decay on MORPH) is what makes a unified UI feel coherent. Rings is the modal/string resonator; Peaks' drum models (BD/SD/HH, analog-style) became Plaits 14-16 territory.
- https://pichenettes.github.io/mutable-instruments-documentation/modules/plaits/manual/
- https://github.com/pichenettes/eurorack/tree/master/plaits
- https://github.com/sourcebox/mi-plaits-dsp-rs
- https://cdm.link/learn-mutable-instruments-plaits/

### Nord Drum 3P
- 6 channels, each synthesised in real time with selectable tone categories: resonant (physical/modal-like), subtractive, FM, ring mod. Resonant synthesis generates harmonics dependent on strike strength. Whether Nord's resonant engine is strictly modal was NOT confirmed by any source found.
- Takeaway: velocity changes spectrum, not just level (needed for pads that feel like drums).
- https://www.nordkeyboards.com/products/nord-drum-3p/
- https://www.soundonsound.com/reviews/clavia-nord-drum-3p

### Arturia DrumBrute Impact / MiniBrute
Not researched in this pass (no fetch made). Do not rely on this document for them. Known only from general knowledge: DrumBrute Impact is analog per-part circuits, so it is not a unified-engine reference.

### Phase Plant / Bitwig Polymer (one-voice architecture)
- Phase Plant: 3 parallel effects lanes with one instance per voice (polyphonic FX), 30+ effects usable per voice. Bitwig Polymer is built from Grid modules; voice stacking available. Polymer's internal generator/modulator/FX layout was not confirmed by sources found.
- Takeaway: per-voice FX slots are normal in modern one-voice-architecture synths, but cost scales with voice count. Pick which FX are per-voice (cheap shapers) and which are shared (reverb, delay, resonators).
- https://kilohearts.com/docs/phase_plant
- https://www.bitwig.com/polymer/

### Physical modelling: Chromaphone, Collision, Corpus; Digitone FM
- Collision: two exciters (hammer/stick/mallet type) feeding two resonators from a set: beam, marimba, string, membrane, plate, pipe (open/closed). Corpus reuses the resonator section on audio input.
- Chromaphone: exciter into coupled resonators (resonator coupling per an academic paper). Not read directly.
- Digitone: 4-operator FM, per-operator envelopes; FM is well suited to percussion (MusicRadar). No detailed drum recipe found.
- Takeaway: exciter + resonator is the unifying physical idea. A kick is a low-Q membrane struck once; a pad is a high-Q resonator driven continuously. Same topology, different exciter and decay.
- https://www.ableton.com/en/packs/collision/
- https://www.musicradar.com/how-to/how-to-make-electronic-drum-sounds-using-alternative-synthesis-methods

## 2. Patterns extracted
1. One voice type, many "machines"; a fixed macro surface across all machines (Syntakt, Plaits).
2. Core drum topology: oscillator + pitch envelope + noise (filtered, separate envelope) + shaper (Microtonic, volca, Plaits 14-16).
3. Exciter -> resonator as the universal sound source (Collision, Rings, Chromaphone, Plaits 12-15). Excitation can be an impulse, noise burst, or sustained oscillator.
4. Normalise macro semantics: one knob always "time/decay", one "brightness", one "spectrum/balance" (Plaits MORPH/TIMBRE/HARMONICS).
5. Shared expensive resources (waveguide resonator, reverb) with per-voice sends (volca drum).
6. Any parameter lockable per step; uniform parameter page makes this free (Syntakt p-locks, volca motion, 69 params).
7. Mono drum voices, limited poly synth voices; polyphony is a CPU budget decision (Plaits, drumlogue).

## 3. STEAL FOR EMGOR: unified PMOR voice

### 3.1 Voice building blocks (one struct, all always present, bypassable)
Signal flow per voice:

```
 trig/gate/vel/pitch/pad-pos
     |
 [ENV bank: amp, pitch, noise, aux] (all exponential-segment, shared code)
     |
 [EXCITER]  A: osc pair (saw/sq/tri/sine + sub, 2 layers à la volca, hard sync + FM from layer 2)
            B: noise (white/crackle) -> multimode SVF (LP/BP/HP)
            C: impulse/click (1-sample + 1-pole LP; the "mallet")
     |  mix (osc / noise / click)
     v
 [RESONATOR]  bank of N modal bandpass/2-pole sections (N = 1..8, tuned by ratio table)
              OR bypass (N=0). Q controls ring; high Q = pitched body or pad
     |
 [SHAPER]  fold -> drive (tanh) -> bit/SR reduce; order fixed, each amount 0 = skipped
     |
 [FILTER]  SVF (LP/BP/HP) with key-track and env amount
     |
 [VCA] amp env x velocity -> pan -> send A (shared FX bus), send B (shared resonator/reverb)
```
- Pitch env: exponential sweep, depth in semitones/octaves, time in ms, applied to osc A, osc B and resonator tuning. This one block makes kick, tom, zap and laser.
- Noise path with its own envelope (Microtonic). "Modulated" mode = 3-4 retriggers (clap).
- Mod matrix: fixed small slots (e.g. 6 sources: env2, env3, LFO, velocity, pad-pressure, random; 8 destinations). Fixed layout keeps p-lock vector constant.
- Gate behaviour per voice: one-shot (decay-only, ignores gate off) vs gated (ADSR sustain). A flag, not a separate class. This is what lets a pad both thump and sustain.

### 3.2 Macro set: 8 knobs (every parameter page identical for every voice)
Normalised 0..1, each is a mapping function onto many internal parameters (Plaits-style). The 8 macros also match 8 encoders or 8 FSR/softpot/lidar assignments on neuralgrid.

| # | Macro | Meaning (consistent across kick/snare/hat/pad) |
|---|---|---|
| 1 | PITCH | base pitch (note for synth; fundamental for drum) |
| 2 | BODY | decay/ring time of resonator + amp env (Plaits MORPH = time). Low = click, high = sustained |
| 3 | SWEEP | pitch env depth x time (0 = static pitch/pad, 1 = deep fast kick drop) |
| 4 | NOISE | noise level + noise env length + filter tilt (0 = tonal, 1 = hat/snare wires) |
| 5 | TONE | filter cutoff + exciter brightness (Plaits TIMBRE) |
| 6 | SPREAD | harmonic/inharmonic spread: osc detune + resonator ratio inharmonicity (metal vs wood vs membrane vs chord-like) |
| 7 | GRIT | shaper: fold/drive/crush blend |
| 8 | ATTACK/ENV | envelope shape morph: click-percussive -> gated-sustained (sets one-shot/gated flag at threshold, attack time, and sustain level) |

Per-voice sends (SEND A, SEND B) and pan sit outside the 8 macros as mixer params, also p-lockable. Expose advanced (non-macro) parameters on a second page for sound design, but sequencing and performance use the 8.

Machines (like Syntakt/Plaits models) are presets of the *mapping tables*, not different code paths: KICK, SNARE, HAT, CLAP, TOM, METAL, PLUCK (resonator+impulse), PAD (gated, low sweep, detuned saw), BASS, FM (layer 2 as modulator). Switching machine remaps macro -> internal parameters; all voices stay the same struct. Name stored per track/pad.

### 3.3 One grid pad as kick or pad
- Pad stores: machine, 8 macro values, gate mode, velocity curve. A pad is just a voice patch.
- Same pad, two roles by macros alone: kick = SWEEP high, BODY low-mid, NOISE low, ATTACK click, gate mode one-shot. Pad = SWEEP 0, BODY high, SPREAD mid (detune), ATTACK slow, gated, filter TONE mid.
- Intermediate region is useful (bass hit, tonal tom, plucked thing); there is no hard mode switch, only the one-shot/gated threshold on macro 8.
- neuralgrid mapping: pad strike velocity -> excitation level and exciter brightness (Nord idea: velocity changes spectrum). FSR pressure -> TONE/GRIT aftertouch. Softpot -> PITCH or SPREAD. Lidar -> SWEEP or BODY on held pads. Hold = gated release; if one-shot, hold does nothing so kicks stay safe.
- Pitch behaviour: grid pad rows can be chromatic (pitch = note, synth) or drum-fixed (pitch = patch value). A per-track `pitched` flag; kick pitch macro only moves when pitched, otherwise sequencer note doesn't retune.

### 3.4 CPU budget per voice on Cortex-A76 (estimates, not measured)
Assumptions: Pi 5 at 2.4 GHz, 48 kHz, block 64 samples, float32, NEON 4-wide, one core for engine (leave NEPTR/Csound cores alone), target <=50% of that core worst case to hold quantum 64 (EMGOR measured xruns from memory-heavy neighbours, see memory: agent-memory-bandwidth-vs-live-audio).
- Budget: 2.4e9 cycles/s x 50% / 48000 = ~25,000 cycles per sample frame for ALL voices. Per voice at 16 voices: ~1,500 cycles/sample as ceiling. Realistic target per voice: 150-400 cycles/sample (est.), i.e. ~3-8 voices per percent point... meaning 16 voices ~ 3-6k cycles/sample, ~12-25% of the core.
- Rough per-block costs (cycles/sample, scalar-ish estimate, drop ~2-4x if NEON-vectorised across voices or oscillators):
  - 2 band-limited oscillators (PolyBLEP): ~40
  - noise + SVF: ~25
  - 4 envelopes: ~20
  - modal resonator, 8 biquad bandpass: ~8 x 10 = ~80 (this is the heavy block; 4 modes = 40)
  - shaper chain: ~30 (fold+tanh via polynomial approx; avoid libm tanh)
  - filter + VCA + pan + sends: ~30
  - total: ~225/sample/voice with N=8 modes; ~150 with N=0..2.
- Mitigations: control-rate params (macros -> internals) every 16-32 samples, not per sample; skip blocks at zero amount (GRIT=0, NOISE=0, N modes by BODY); denormal flush (FTZ); 2x oversampling only on the shaper when GRIT > threshold; resonator modes sorted by amplitude and cut when below -80 dB.
- Shared FX (reverb, delay, 60 FX): outside voice budget; fed by sends. Resonator send B = volca-style shared waveguide: one instance, not per voice.
- Validation: write an offline harness that renders 16 voices x worst-case patch, report cycles/sample with `perf stat`/chrono, per Emory's "measure, don't guess". Test while NEPTR is running, not isolated.

### 3.5 Voice stealing
- Pool of 16-24 voice structs, preallocated, no heap in the audio thread.
- Allocation: track-based first. Drum-style tracks are monophonic per track (retrigger the same voice with a fast 2-5 ms de-click fade; choke groups for open/closed hat via group id). Poly tracks (pads/chords) draw from the shared pool.
- Steal order when the pool is full: (1) free voices, (2) released voices (in release stage) by lowest amplitude, (3) one-shot voices past 90% of decay, (4) oldest voice in the lowest-priority track, never the voice triggered in the current block, never the voice with the highest velocity if equal age.
- Stolen voice gets a 64-sample linear fade to zero before reuse (declick); the new note's start is delayed by that fade (or the stolen voice moves to a ghost slot that finishes its fade while the new voice starts in a free slot, costs 1 extra slot).
- Track priority: kick/snare high, hats low, pad lowest.
- Plaits limits itself to 1-3 poly; here the Pi 5 allows 16+ because the budget above is ~200 cycles per voice (estimate).

### 3.6 Sequencing and p-locks across drums and synths
- A step = (note/pitch, velocity, gate length, probability/condition, up to K p-locks). Identical for every track since every track drives the same voice struct.
- A p-lock = (parameter id, value) where parameter id is in the single flat voice parameter table: 8 macros + 2 sends + pan + level + advanced params (~40 floats). Because all machines share the table, one p-lock encoding fits all tracks; no per-machine special cases.
- Not lockable (follows Syntakt): machine type. Machine change goes through a Sound recall (preset slot) which can itself be locked as "sound index" at a step, copying macros then applying the remaining locks. This gives Syntakt Sound-Lock behaviour for free.
- Per-step lock storage: small fixed array of (u8 id, f32 value) pairs, e.g. 8 per step; allocated in a flat pool to avoid heap.
- Locks apply at note-on as an overlay on the track's base patch, and optionally slide (volca motion style "motion" locks interpolated across the step) for macros 3, 5, 7.
- neuralgrid performance recording: grid presses write note + velocity; FSR/softpot/lidar motion over a held step records into macros as motion locks, the same data type as hand-entered p-locks.
- Per-track: pitched flag, length, swing, mute, choke group, send levels. Clock source exists already (grid-derived MIDI clock to NEPTR).

### 3.7 Migration plan (merge two engines)
1. Define the flat parameter table and 8 macro maps in one header; keep old drum and synth engines compiled behind it as "machines" initially (adapter layer), no rewrites.
2. Implement the unified voice with Microtonic topology first (osc + pitch env + noise + shaper). This reproduces existing drums; verify A/B against current drum output via offline render diff, by ear (EMGOR hears the rig).
3. Add resonator (modal bank) and gate-mode flag; absorb the synth (saw/FM/filter/ADSR) as machine PAD/BASS.
4. Retire the two old engines only after A/B passes. One mechanism per job (EMGOR rule: don't ship two).
5. Commit and push each step to the PMOR repo on gorcave; do not deploy to the running audio rig without direct permission each time (hard rule).

## 4. Open questions and risks
- Nord 3P, Chromaphone, Polymer internals, DrumBrute Impact: not verified. Read primary docs before claiming how they work.
- Modal resonator CPU is the dominant cost; measure on the Pi before fixing N.
- Whether 8 macros suffice for hats vs pads without losing character is a by-ear question; machine mapping tables are where to tune it.
- Macro 8 (gate flag threshold) creates a discontinuity at the threshold; consider hysteresis or separate toggle.
