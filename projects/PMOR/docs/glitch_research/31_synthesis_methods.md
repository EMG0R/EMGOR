# 31 Synthesis methods: catalogue and unified engine (Pi 5, C++)

Scope: every major synthesis method at implementation depth, then one voice architecture that hosts all of them plus drums. Analog filter/oscillator circuit modeling is covered by another agent and skipped here.

## 0. Evidence status (read first)

**Fetched and verified this session** (cited inline as [F#]):
- [F1] Rings resonator.cc, MIT, (c) 2015 Emilie Gillet: https://raw.githubusercontent.com/pichenettes/eurorack/master/rings/dsp/resonator.cc
- [F2] Clouds granular_processor.cc, MIT, (c) 2014 Gillet: https://raw.githubusercontent.com/pichenettes/eurorack/master/clouds/dsp/granular_processor.cc
- [F3] Plaits engine directory listing (17 engine file pairs): https://github.com/pichenettes/eurorack/tree/master/plaits/dsp/engine
- [F4] stmlib polyblep.h, MIT, (c) 2017 Gillet: https://raw.githubusercontent.com/pichenettes/stmlib/master/dsp/polyblep.h
- [F5] Dexed README: Dexed GPLv3, msfa engine stays Apache 2.0: https://github.com/asb2m10/dexed
- [F6] music-synthesizer-for-android (msfa origin), Apache-2.0, archived 2023-01-27: https://github.com/google/music-synthesizer-for-android
- [F7] DDSP, Apache-2.0, TensorFlow, no real-time claims on page: https://github.com/magenta/ddsp
- [F8] RAVE repo: `raspberry` config "compatible with realtime RaspberryPi 4 inference", `--streaming` export needed for real time, no CPU numbers: https://github.com/acids-ircam/RAVE
- [F9] nn~: Max/PD externals, 64-bit Pi supported "lighter models may be needed", Pi support not in v1.6.0, license not stated on page: https://github.com/acids-ircam/nn_tilde
- [F10] Surge XT, GPL-3.0: https://github.com/surge-synthesizer/surge
- [F11] Vital, GPL-3.0, commercial license on request, no App Store, presets not redistributable: https://github.com/mtytel/vital
- [F12] Signalsmith DSP, MIT: https://github.com/Signalsmith-Audio/dsp
- [F13] Faust libraries (oscillators.lib, physmodels.lib, pinktrombone.lib, dx7 folder; license per `licenses` folder, not confirmed): https://github.com/grame-cncm/faustlibraries
- [F14] JOS Physical Audio Signal Processing, waveguide overview (prose only): https://ccrma.stanford.edu/~jos/pasp/Digital_Waveguide_Models.html
- [S1] Search result, not opened in full: Esqueda, Pontynen, Parker, Bilbao, "Virtual analog models of the Lockhart and Serge wavefolders", Applied Sciences 2017, doi 10.3390/app7121328, https://acris.aalto.fi/ws/portalfiles/portal/16820117/esqueda_et_al_applsci_07_01328_v2_1.pdf (full fetch exceeded 10 MB limit). Also search-listed: DAFx17 Buchla 259 wavefolder (https://dafx.de/paper-archive/details/zmNQ8s5sZVhM_ObMB_D8tg), ADAA notes (https://ccrma.stanford.edu/~jatin/Notebooks/adaa.html), Parker/Zavalishin/Le Bivic DAFx16, Bilbao/Esqueda/Parker/Valimaki IEEE SPL 2017.

**Failed fetches** (404 on raw paths): Dexed `msfa/*.cc`, msfa `jni/*.cc`. DX7 table values below come from my own knowledge of msfa and must be re-checked against source before copying. Nothing in this file about DX7 rate tables is verified from a fetched page.

**Not measured.** Every "CPU/voice" figure is an estimate for one Cortex-A76 core at ~2.4 GHz, 48 kHz, block 64, NEON float, from op counts. No benchmark was run (rule: no audio tests without Emory's permission). Treat as +/- 2x. Budget: 4 cores, but audio thread(s) should stay under ~60 percent of one core each; "voices per core" = 0.6 x 2.4e9 / (cycles per sample x 48000). 1 percent of a core = 24 Mcycles/s = 500 cycles/sample at 48k.

**Pi 5 real-time neural figures:** no published RAVE/DDSP number for Pi 5 was found (search returned only YOLO and TFLite numbers: YOLO26n ~67 ms/frame NCNN on Pi 5 A76 per Ultralytics, https://www.ultralytics.com/blog/raspberry-pi-object-detection). Estimates in section 12 are op-count derived.

---

## 1. FM / PM

**Does well:** bright evolving bell, EP, bass, metallic percussion from 2 to 6 sines; cheap per partial; dynamic spectra from envelopes on index.

**Instruments:** Yamaha GS1/DX7/TX81Z/FS1R, Elektron Digitone (4-op, 8 algorithms, ratio sets, harmonics, feedback), Korg Opsix (6-op with 40 algorithms, operator modes: ratio/fixed, plus "Mix", "Filter", "Folding" operator tweaks), Elektron FM drum machines (Digitone/Syntakt FM drum machine = FM voice with fixed ratios and pitch envelope), Volca FM, Plaits fm_engine [F3].

**Core algorithm.** Phase modulation as Yamaha actually does it:
```
op_i: y = A_i(t) * sin(2*pi*phase_i + mod_in + fb*y_prev_avg)
phase_i += f_i / sr ;  f_i = ratio*f0  or  fixed_hz
mod_in = sum of other op outputs routed by algorithm
```
DX7 specifics (my recollection of msfa/Dexed, UNVERIFIED this session, re-check):
- 32 algorithms encoded as a small table of per-operator flags: bus-in, bus-out, add-to-output, feedback. Ops processed 6 to 1. msfa renders each op into a 64-sample buffer (N=64) and chains by buses; the modulator input is a buffer of Q24 ints.
- Sine and exp are table-driven in the log domain: log-sine table (1024 entries, interpolated) returns attenuation in 1/256-octave (Q8) units; level arithmetic is additions in the log domain; `Exp2` table (1024 entries) turns it back to linear. A multiply (envelope x sine) is therefore one add plus one table lookup.
- Envelope: 4 rates (R1..R4, 0-99), 4 levels (L1..L4, 0-99). Level maps to log-amplitude units via a lookup (levels 0-19 compressed, ~0.75 per step above); rate converts to a per-sample increment via `qrate = rate*41/64` (scaled by sample rate ratio), with a rising/falling asymmetric curve: attack is exponential-ish fast approach (non-linear in the log domain), decay is linear in the log (dB) domain. Rate scaling (keyboard) adds to qrate. Key-off jumps to stage 4 (release).
- Output level 0-99 maps to log units via the same table (`scaleoutlevel`); velocity and key level scaling add in log units. Feedback: op6 own output averaged over the last two samples multiplied by `2^(fb-7)`-style shift (fb 0-7).
- Frequency: coarse ratio 0-31 (0 = 0.5), fine 0-99 multiplies by (1+fine/100), detune +/-7 ~ 0.0-ish Hz offsets. Fixed mode in Hz.
- Hardware quirks to decide: 12-bit DAC/log-sin resolution, MSB-first "phase_mod" carries (Dexed has a DX7 vs "modern" compatibility mode); DX7 rate scale `sample rate 49096 Hz`.

**Key parameters:** algorithm (1-32), per op: ratio coarse/fine or fixed Hz, detune, output level, 4R/4L envelope, velocity sens, key level scale (breakpoint, curves, depths), rate scale, feedback, LFO PMD/AMD/sensitivity. Digitone adds per-op harmonic (ratio tables), "A/B mix", op level envelopes (ADSR + delay), feedback and "mix". Opsix: operator modes plus per-op "waveform shape", ratio, "fold".

**Float re-implementation (recommended for the engine):**
```
for n in block:
  for op in [6..1]:      // from algo table
    ph[op] += inc[op];
    m = sum(prev_out[j] for j in mods[algo][op]) + (op==fbop ? fb*0.5*(y1+y2) : 0);
    y = env[op] * sinLUT(ph[op] + m)      // 2048-pt LUT + linear interp, or poly sine
```
Alias control: PM index above ~ pi at high freq folds; options are 2x oversampling of the modulator only, or bandwidth-limit index with note pitch (Elektron does this: "index scaling by pitch").

**CPU/voice (A76 estimate):** per op ~12 cycles/sample scalar (LUT+interp+env). Vectorise 4 voices x ops with NEON: ~4 to 5 cycles/op/sample. 6-op voice scalar ~80 cycles = 0.16 percent core/voice (~370 voices per core theoretical; practical 100+ with envelopes). Digitone 4-op voice ~50 cycles.

**Open source:** Dexed engine msfa (Apache-2.0) [F5][F6]; Dexed UI/plugin shell GPLv3; Faust `dx7` folder in faustlibraries [F13] (license check needed); Plaits fm_engine MIT [F3]; Csound `foscili`, `fmpian` etc. (LGPL). Prefer msfa (Apache, permissive) as the DX7 reference; rewrite in float.

---

## 2. Wavetable

**Does well:** huge timbre space from morphing tables; cheap; good for pads/basses/digital grit.

**Instruments:** PPG Wave 2.x (64 waves x 128 samples, 8-bit, no interpolation, "stepping" aliasing is part of the sound), Waldorf Microwave/Wave/Blofeld, Serum, Vital [F11], Surge XT WT oscillator [F10], Plaits wavetable_engine [F3], Ableton Wavetable, Hydrasynth.

**Core algorithm.**
```
position p in [0,N_tables-1]; phase ph in [0,1)
table k = floor(p), frac = p - k
read both tables at ph with interpolation (linear or cubic on mip level m)
y = (1-frac)*T[k][m](ph) + frac*T[k+1][m](ph)
```
- **Mipmapping:** each table stored at levels per octave (e.g. 2048, 1024, ..., 64 samples, band-limited by FFT low-passing so harmonics < sr/2 at the highest note for that level). Choose m = ceil(log2(f / f_base)). Crossfade between m levels for smooth pitch glides, or use 2x oversampled lookups. Memory: 256 frames x 2048 x 4 B x ~1.33 = ~3 MB per table set; precompute at load from single-cycle frames via FFT (zero upper bins, iFFT).
- **Warp modes (Serum/Vital style)**: all are phase or amplitude maps applied before/after table lookup:
  - Phase warps: bend (ph' = ph^g or piecewise linear), sync (ph' = frac(ph*r)), mirror (ph' = |2*ph-1| style), asym, PWM-ish "remap".
  - Spectral warps (FFT on the frame at load or per-block): "spectral freeze/shift" (shift bins by k, multiply by k with interpolation), vocode/formant (scale spectral envelope), "harmonic stretch".
  - FM from a second osc/self, AM/RM, quantize (bit/sample), "flip". 
  - Spectral ones require per-note FFT unless baked into extra frames; Vital computes spectral warps on the wavetable frame in a background thread and pushes tables.
- **Morph modes:** linear xfade; spectral morph (interpolate magnitude and phase per bin, avoids phase cancellation, costs an iFFT per block).
- PPG "wavetable sweep + 64 positions with a 2-bit "vector" of oscillator mix; filter is analog (skip)".

**Key parameters:** table, position (0-1), warp1/warp2 (mode + amount), unison voices, detune, spread, phase randomisation, mip bias, interpolation quality.

**CPU/voice:** one table osc ~ 25 to 40 cycles/sample (2 table reads x 2-tap lerp + xfade + phase), 8-voice unison ~ 250. ~0.5 percent core per 8-unison voice. Spectral warps on the fly: iFFT 2048 per frame update ~ 30 kcycles (~0.1 ms), only when the warp param changes.

**Open source:** Surge XT (GPL-3.0) [F10], Vital (GPL-3.0, commercial option on request) [F11], Plaits wavetable_engine (MIT) [F3] (Plaits uses 8 banks x 8x8 tables of 128 samples, 8-bit with interpolation by cubic Hermite), Signalsmith DSP MIT for FFT/resample helpers [F12]. For commercial/closed code avoid GPL: Plaits (MIT) is the safe reference. EMGOR's work is public, so GPL is acceptable if the engine tree goes GPL; decision flagged in section 14.

---

## 3. Additive and spectral

**Does well:** exact spectral control, morphing, resynthesis from analysis, evolving pads, bells, organ, vocal.

**Instruments:** Kawai K5000 (up to 128 harmonics per source, 2 sources "S" + "W", 11 formant-filter bands, harmonic envelopes), Synclavier II (additive + FM), Hammond (drawbar, 9 partials), Harmor, Razor, Alchemy additive, Camel Audio, Kyma, Loris/SPEAR resynthesis, Plaits additive_engine [F3].

**Core algorithm.**
```
y(t) = sum_{k=1}^{K} a_k(t) * sin(2*pi * k * f0 * t * (1 + inh(k)) + phi_k)
```
- Implementation: bank of oscillators (phasor + sine LUT or recursive resonator `s[n]=2cos(w)s[n-1]-s[n-2]`) or inverse FFT synthesis per frame (overlap-add 2048/512 hop; one iFFT regardless of K).
- **Band-limit:** drop partials above sr/2 (cull k > floor(sr/2/f0)).
- **Resynthesis:** STFT analysis (peak picking, partial tracking, McAulay-Quatieri), store (freq, amp) tracks per frame; synth by oscillator bank or iFFT with phase propagation.
- **Spectral freeze/morph:** hold magnitude of one STFT frame, advance phase by `omega_k * hop` (phase vocoder) -> sustained drone; morph = lerp magnitudes (+ lerp phase increments) between two frames/sounds; spectral blur/smear = averaging magnitude over time.
- K5000 style: harmonic level table (128 values) per source with 6 harmonic envelopes (group envelopes), and "formant filter" = 128-band gain curve.

**Key parameters:** partial count K, per-partial amp table, inharmonicity/stretch, partial decay tilt, odd/even balance, spectral tilt, freeze, morph amount, frame hop.

**CPU/voice:** oscillator bank 64 partials: ~64 x 8 cycles (NEON phasor+sin poly) ~ 512 c/sample = ~1 percent core. iFFT approach 2048-pt per 512 hop: ~35 kcycles per hop / 512 = ~70 c/sample regardless of K (cheaper above ~10 partials), but needs window and overlap. Resynth with 256 partials via iFFT ~ ~0.3 percent core.

**Open source:** Plaits additive_engine (MIT, harmonic oscillator bank via fast Chebyshev/Sine recursion) [F3]; Loris (GPL), SPEAR (not open), Signalsmith DSP STFT/FFT (MIT) [F12]; Csound `adsyn`, `pvs*` (LGPL), Csound `pvsfreeze`, `pvsmorph`. Use FFTW (GPL) or pffft (BSD) for the iFFT; Signalsmith or pffft for permissive.

---

## 4. Phase distortion (Casio CZ)

**Does well:** resonant-filter-like timbres from just a sine, cheap, sync-like sweeps, CZ bass/brass.

**Instruments:** Casio CZ-101/1000/3000/5000, CZ-1; Bitwig Phase-4 style; VCV/Kilpatrick Phase Plant "distortion".

**Core algorithm.** Read a cosine with a nonlinearly warped phase:
```
y = cos(2*pi * g(ph, d))     // g is monotone piecewise-linear, g(0)=0,g(1)=1
saw:        g(ph) = ph < d ? ph*0.5/d : 0.5 + (ph-d)*0.5/(1-d)
square:     like saw with plateaus
resonant:   y = cos(2*pi*ph_phase * k) * window(ph)  // k=resonant multiplier, window=falling saw/triangle/trapezoid
```
- CZ waves: saw, square, pulse, "double sine", "saw-pulse", "resonance I/II/III" (the latter use ph*(1+res*N) windowed by saw/tri/trapezoid).
- DCW (digitally controlled wave) envelope = d(t) from "1" (pure sine) to 0 (full distortion); DCA = amplitude; two lines per voice can be ring-modded.

**Key parameters:** waveform pair (CZ has two lines), DCW depth + 8-stage envelope, DCA 8-stage envelope, DCO pitch envelope, detune, ring/noise mod between lines.

**CPU/voice:** ~15 to 25 cycles/sample (branchless phase map + cos LUT). ~0.04 percent core/voice; thousands per core; 2-line unison ~50 c.

**Open source:** cz-101-in-Pd / "Cassette" community code, VCV Rack "Phase distortion" modules (check per-module license), Plaits waveshaping/FM engines are related; trivial to implement from equations (no copyrightable reference needed). Not verified this session: no repo fetched. Alias note: DCW > 0.8 gets aliased; use PolyBLEP-like correction on the kink (see polyblep.h MIT [F4]) or 2x oversample.

---

## 5. LA synthesis (Roland D-50)

**Does well:** realistic attack transient (PCM) glued to a smooth synth sustain (subtractive/ring-mod body); signature "Fantasia", "Digital native dancer".

**Instruments:** Roland D-50, D-10/D-20, MT-32, JV/XP (successor "SA" romplers), Korg M1 hybrid concept.

**Core algorithm.**
```
partial P = PCM_attack(note) [one-shot, ~300 ms] -> crossfade -> synth_loop(saw/square/pulse + resonant filter + TVA) 
tone = P1 + P2 (structure 1..7: partial2 may ring-mod/AM/ via structure map)
patch = upper tone + lower tone (split / stack)
```
- Partial = (waveform/PCM select) -> TVF (filter w/ 4-stage env) -> TVA (env). Structure: {mix, ring(P1xP2), ...}.
- PCM attack played without looping then PCM loop (for sustain) or synth waveform.

**Key parameters:** partial wave (synth wave 1-2 or PCM 1-n), PWM (width, LFO, env), filter cutoff/res/envelope/KF, TVA env with level, structure, ring mod level, detune.

**CPU/voice:** PCM voice 15 c (lerp) + synth saw 30 c + SVF ~25 c + 2 env 10 c; ~100 c/partial, 2 partials/tone 2 tones ~ 400 c = 0.8 percent core.

**Open source:** Munt (Roland MT-32 emulator, GPL-2/LGPL-2.1 splitter) implements LA, not fetched here. Own implementation: sample player + crossfade into any generator slot, which is trivial in the architecture of section 14 (see "sample attack slot" -> "body slot").

---

## 6. Vector and wave sequencing

**Does well:** evolving timbres across 4 sources by an XY pad/joystick; sequences of waves; pads that breathe.

**Instruments:** Sequential Prophet VS (4 oscillators, joystick vector mix with vector envelope), Korg Wavestation (wave sequencing: ordered list of waves with crossfade times; vector synthesis), Korg Wavestate (wave sequencing 2.0 + Wavestation "Mod sequencer"), Yamaha SY22/TG33 vector.

**Core algorithm.**
```
vector: x,y in [0,1]^2: gains  A=(1-x)(1-y)  B=x(1-y)  C=(1-x)y  D=xy   (bilinear); or equal-power sqrt for loudness
vector envelope: list of (x,y,time) points -> segments, loop point
wave sequence: [(wave_i, duration_i, xfade_i, pitch_i, level_i)...] w/ loop, tempo sync
```
- Implementation: 4 generator slots (any method) + bilinear mixer driven by an envelope generator with N points and a loop; crossfade only between adjacent wave steps.

**Key parameters:** x,y, vector env points (level, time, loop start/end), step list, tempo sync, crossfade curve, step randomization (Wavestate probability).

**CPU/voice:** generators x4 + 4 multiplies; envelope ~10 c. 4x the generator cost (4 simple wavetable osc ~160 c).

**Open source:** None canonical. Trivial. A wave-seq is a sequencer (step -> param snapshot) driving the generator slot params (see section 14 "snapshot modulation").

---

## 7. West Coast: Buchla 259, wavefolding, LPG, AM/RM

**Does well:** harmonically rich from a sine without filtering; dynamic "bongo/ping" voices; metallic, bell-like, folded saw/triangle; organic.

**Instruments:** Buchla 259/259e (complex oscillator: primary + modulation osc, timbre via wavefolder+symmetry), Buchla 292 (quad LPG), 281 function generator, Serge Wave Multiplier / DUSG, Make Noise Optomix, Strymon/Verbos, Intellijel Quad VCPO, Moog MF-101-like; Plaits waveshaping_engine (Gillet MIT) [F3].

**Core algorithm.**
- **Wavefolding.** Sine fold (Serge-like): `y = sin(k*x)` for x in [-1,1], k = fold gain. Triangle fold: `y = tri(k*x)`, `fold(x)=|((x*k + 1) mod 4) - 2| - 1`. Lockhart (Esqueda 2017) closed-form via Lambert W: `y = L * W( (R_L I_s / (n V_T)) * exp(vin/ (n V_T)) ... )` summed across stages (see S1 for equations; not verified, needs paper). Buchla 259: parallel bank of 5 clipping/gain stages with sum of piecewise-linear segments, produces the same shape as a Chebyshev-like polynomial-ish fold; in digital use a LUT of the transfer function.
- **ADAA (antiderivative antialiasing)**, first order (Parker et al. 2016, Bilbao 2017; S1):
```
y[n] = (F1(x[n]) - F1(x[n-1])) / (x[n] - x[n-1])    // F1 = antiderivative of the nonlinearity f
if |x[n]-x[n-1]| < eps: y[n] = f((x[n]+x[n-1])/2)
```
 Second order uses F2 and divided differences; costs ~2x. For triangle fold, F1 is piecewise quadratic (exact); for sine fold, F1 = -cos(kx)/k exactly. Combined with 2x oversampling gives very low alias at high fold counts.
- **Lowpass gate (Buchla 292 / vactrol).** One control (CV) drives both VCA gain and filter cutoff; vactrol = asymmetric slow/fast RC (fast attack ~ ms, release slower and nonlinear, "photocell"). Model:
```
c' = (cv > c) ? c + (cv-c)*a_atk : c + (cv-c)*a_rel(c)    // a_rel smaller at low c (long tail)
fc = fc_min + c^p*(fc_max-fc_min)   // one-pole LP, g=tan(pi*fc/sr)
y = lp(x, fc) * c^q
```
  The vactrol dynamics (and DSP of "LPG") are not a "filter circuit model", they are an envelope shape; included because it is the core of West Coast percussion and plucks.
- **AM/RM:** `y = a*b` (ring), `y = a*(1+m*b)` (AM). Complex osc: primary + modulator FM/AM/sync; "ring-mod with a 2:1 ratio" gives odd/even inharmonic sidebands.

**Key parameters:** fold gain/fold count, symmetry (DC offset before fold), fold shape (sine/tri/Lockhart), LPG: response (vactrol speed/tail), mode (VCA, LPF, combo), FM/AM index, mod osc ratio, sync, ADAA order.

**CPU/voice:** sine fold with ADAA1: 2 cos/sin + divide ~ 40 c/sample (vectorised sinf approx ~ 12 c); with 2x oversampling ~ 100 c. 0.2 percent core. LPG ~ 30 c.

**Open source:** Plaits waveshaping_engine (MIT) [F3] (uses fold + ADAA-free "wavefolder LUT" and anti-alias by LUT frequency attenuation); Faust `misceffects.lib` / `oscillators.lib` [F13]; RackBelow VCV modules, Surge XT waveshapers incl. fold/ADAA (GPL-3.0) [F10]; Esqueda et al.'s MATLAB code (supplementary, license unknown). For ADAA: Jatin Chowdhury's ADAA notebook (https://ccrma.stanford.edu/~jatin/Notebooks/adaa.html, listed by search, not opened) and chowdsp_utils (BSD-3) provide ADAA helpers (not fetched).

---

## 8. Granular and pulsar

**Does well:** clouds, texture, time-stretch, freezing, stutter, pitch shift, glitch (very relevant to this project folder); also works as a synthesis oscillator from a single-cycle or sampled buffer.

**Instruments:** Mutable Instruments Clouds/Beads (Gillet MIT) [F2], Ableton Granulator II, Output Portal, Roads (Microsound 2001) paradigm, iZotope Iris, Roland Aira Grain, Elektron Digitakt/Tonverk (sample start micro-loop), Plaits grain_engine/particle_engine [F3], Pulsar: Curtis Roads PulsarGenerator, Supercollider `GrainBuf`/`TGrains`, Csound `grain`, `partikkel`.

**Core algorithm.**
```
grain = window(i/L) * buffer[pos + i*rate]          // L=grain length (5-200 ms)
scheduler: next_grain_time += 1/density (+/- jitter);  pos from `position +/- spray`; rate from pitch (+/- jitter)
out = sum_active_grains grain * pan(p)
```
- Clouds [F2] facts (fetched): 32 grains stereo / 40 mono (46/57 low fidelity); density knob centre (0.47-0.53) = no overlap, outward increases overlap, density <0.5 = deterministic seeding; texture = window shape; 8 or 16-bit buffer; recorded buffer 64k samples (stereo large) / 120k mono; four modes: granular, stretch (WSOLA-like correlator), looping delay, spectral (phase vocoder, 4096-sample sine window); diffuser + reverb after.
- **Pulsar synthesis (Roads 2001):** a train of pulsarets: `pulse = w_env(t) * f(t)` with period P and duty d, where the pulsaret waveform runs at formant frequency f_f and fundamental = 1/P. Spectra shows a formant at f_f independent of the pulse rate; masking (burst masks) drops pulsarets with a pattern; "pulsaret" = single cycle of any waveform times a short window. It is FOF without a decay (see 9) and is a granular special case: grain = pulsaret, period = pulse rate, with variable window.
- **Time-stretch:** WSOLA/PSOLA via grains of fixed overlap; phase vocoder for spectral stretch (see 3).

**Key parameters:** position, size, density, pitch/rate (+jitter), texture/window shape, spray/random, pan spread, reverse probability, freeze, feedback; pulsar: rate, formant, duty, mask pattern, waveform.

**CPU/voice:** per active grain ~20 c/sample (lerp read + window LUT + pan); 32 grains = ~640 c/sample = 1.3 percent core (one Clouds-like instance). Pulsar: 1 to 3 overlapping pulsarets ~ 60 c.

**Open source:** Clouds/Beads (MIT) [F2], Plaits grain/particle engines (MIT) [F3], Signalsmith DSP (MIT) for resampling [F12], Csound/SuperCollider UGens (GPL).

---

## 9. Physical modeling

### 9a. Karplus-Strong and extended KS
**Does well:** plucked strings, mutes, drum-ish tones; extremely cheap.
```
y[n] = x[n]  (burst, length N=sr/f0)   then   buf[n] = g * 0.5*(buf[n-N] + buf[n-N-1])
Extended (Jaffe-Smith): fractional delay via allpass (a=(1-d)/(1+d)), pick-position comb (1 - z^-(beta*N)), dynamics lowpass, string-stiffness dispersion allpass chain, decay stretch, "drum": random-sign sign-flip with prob b.
```
CPU: ~12 c/sample w/ allpass tuning ~ 18 c: 0.04 percent core. Open source: Plaits string_engine (MIT, `string.cc` is KS with dispersion "inharmonic") [F3], Faust `physmodels.lib` [F13], Csound `wgpluck2` (LGPL).

### 9b. Digital waveguides, strings and winds (Yamaha VL1)
Bidirectional delay lines with loss/dispersion filters at the terminations [F14].
```
// string: two rails; nut = rigid (-1), bridge = lowpass reflection
y_r[n] = -H(y_l...)       // loop filter H = g*(a0 + a1 z^-1)
// bowed: nonlinearity at the bow point: v_rel = v_bow - v_string; force = mu(v_rel) (friction curve) -> inject both rails
// wind (clarinet): reed table  p_out = Reed(p_mouth - p_bore)  ;  bore = delay loop with reflection lowpass; bell = high-pass reflection
```
VL1: pipe + reed/lip excitation "controllers" (pressure, embouchure) with a real-time nonlinear exciter. Parameters: delay length, loop gain/damping, dispersion, excitation position, bow speed/pressure, reed stiffness/offset, breath, bore/bell filter, tone-hole model (Scavone). CPU: ~30 to 60 c/sample plus excitation; 0.1 percent core. Open: STK (MIT-ish, Cook/Scavone) and Faust physmodels [F13], Plaits string/ modal engines [F3]. STK was not fetched this session.

### 9c. Modal synthesis (Rings, Chromaphone, Nord Modular)
Fetched [F1]: Rings resonator = up to `kMaxModes` band-pass filters in parallel, each excited by the input and weighted; frequency spacing: harmonic series stretched by a `stiffness` factor (inharmonic), Q per mode = base (damping) x loss factor per successive mode (higher partials decay faster) plus correction for the highest partials; odd modes to main out, even to aux; modes limited < 0.49 sr.
```
mode_k: 2-pole resonator  y_k[n] = x[n]*b0 + a1*y_k[n-1] + a2*y_k[n-2]    a1=2r cos(w_k), a2=-r^2, r=exp(-pi*bw_k/sr)
y = sum_k amp_k * y_k
```
Parameters: modal count, frequency ratios table (bar/plate/membrane/string/bell), damping and tilt (brightness), position (excitation/pickup weighting by `sin(k*pi*pos)` for beam), structure (inharmonicity). CPU: 2-pole mode ~ 4 c; 64 modes ~ 260 c = 0.5 percent core, NEON-vectorised 4 modes/lane ~ 90 c. Open source: Rings (MIT) [F1], Plaits modal_engine (MIT) [F3], Faust `modalmodels` folder [F13], Modartt/Chromaphone closed.

### 9d. Mass-spring networks
Mass-interaction (CORDIS-ANIMA / miPhysicalModeling): masses M_i (position x_i), springs/dampers links between; per sample:
```
F_i = sum_links ( -k (x_i - x_j) - z (v_i - v_j) )   ;   x_i[n+1] = 2 x_i[n] - x_i[n-1] + F_i/M_i * dt^2   (Verlet, stable for k dt^2/M < 4)
```
Great for strings under tension with nonlinear (hard-collision) links, membranes, "unphysical" topologies; pluck/bow = force injection. CPU: ~8 c per mass + 6 per link: a 64-mass 2D patch ~ 1000 c = 2 percent core: heavier than modal; use for 1 to 4 voices (or in a drum "morphing membrane"). Open source: miPhysicalModeling (Faust/Max), GENESIS/mimesis (not opened this session: fetch 404, license unverified).

### 9e. Plucks, bows, blows (exciters)
Pluck = shaped noise burst or table + comb for position; bow = stick-slip friction nonlinearity (above); blow = reed/jet nonlinear + breath noise. All exciters feed the same resonator (waveguide or modal) -> one "exciter slot + resonator slot" pair.

---

## 10. Formant and vocal

**Does well:** vowels, choir, talking, singing, "robot" speech.
- **FOF (Rodet):** train of damped sine bursts per fundamental period: `fof(t) = A * exp(-alpha*t) * sin(2*pi*f_c*t + phi) * (1 - exp(-beta*t))` for 0 <= t <= duration (rise via beta), one burst per period at fundamental f0; 5 formants = 5 parallel FOF generators summed; formant freq/bandwidth/amp from vowel tables (5 formants x 5 vowels x bass/tenor/alto/soprano as in Csound's `fof` tables). Cost per active burst: exp + sin ~ 15 c; overlapping bursts ~ 4 per formant.
- **VOSIM (Kaegi/Tempelaars):** train of N squared-sine pulses `sin^2(pi t/T)` decaying by factor b each, then a silent gap M; fundamental = 1/(N T + M), formant ~ 1/T. Very cheap (~10 c/sample): good for voice and drums.
- **LPC:** all-pole filter `y[n] = x[n] - sum a_k y[n-k]` order 10-16, coefficients per 10-20 ms frame from autocorrelation + Levinson-Durbin (in lattice form to interpolate stably); excitation = buzz+noise or LPC residual (talk-box/vocoder, "robot voice"; cross-synthesis by running one sound's residual through another's envelope). Cost: order 12 ~ 36 c/sample.
- **Talk-box style filters / vowel filters:** parallel band-passes at formants F1..F3 (+F4,F5), or "formant filter" morph between vowel tables, as in Plaits speech_engine (SAM-based + LPC + formants) [F3]. Pink Trombone (waveguide vocal tract) in Faust `pinktrombone.lib` [F13] (physical vocal-tract model, 44 tube segments). 

Key parameters: f0, vowel/formant freqs, bandwidths, amplitude, skirt width (FOF), breathiness, vibrato, vowel morph, LPC order/frame rate, excitation mix. Open: Csound `fof/fof2/vosim/lpread` (LGPL), Plaits speech engine (MIT), Faust libs, "formant" in Mutable Braids (MIT).

---

## 11. Noise-based, velvet noise, chaotic and nonlinear

- **Subtractive noise:** white/pink/brown/blue (Voss-McCartney or IIR 1/f), narrowband resonant noise ("pitched noise": noise into high-Q BP at f0 -> breath/flute/wind), crackle/dust (random impulse train with Poisson density -> Plaits particle_engine [F3]). Cost: xorshift 3 c + filter 10 c.
- **Velvet noise (Jarvelainen/Karjalainen):** sparse ternary +/-1 impulses at ~ 2000 per s with random positions per grid cell: `pos_m = floor(m*Td + r1*(Td-1))`, sign = 2*round(r2)-1. Used for decorrelation, fast reverb (convolve with sparse sequence at O(nonzeros)), and "dust"-like textures; CPU: tiny (a few c/sample), convolve with 100 taps ~ 100 MAC/sample: <1 percent core. Reference: Velvet-Noise Decorrelator (Schlecht/Alary/Valimaki DAFx 2017; not opened).
- **Chaotic and nonlinear oscillators:** iterative maps and flows: logistic `x' = r x (1-x)`, Henon, Lorenz (RK2 at audio rate), Chua, Duffing, Rossler, Rulkov, coupled map lattice; "feedback nonlinear" = FM with feedback > 1 (chaos in DX7 feedback), Plaits swarm/ "chaos" (not in the fetched list) ; Mutable Braids "CRSH", "TOY*", Make Noise "Wogglebug"; sync'd Lorenz "Lorenz Attractor" for VCV. Parameters: r / sigma,rho,beta, integration rate (pitch), mix, saturate. CPU: Lorenz RK2 ~ 30 c; map 5 c. Open: Plaits/Braids (MIT), Faust. Hazards: DC drift, blow-ups; clip + DC blocker.

---

## 12. Sample-based and neural

### 12a. Sample-based
ROMplers (Korg M1, Roland JV, Emulator, Akai MPC), multisample (key/velocity layers + round-robin), loop + crossfade, time-stretch (phase vocoder, WSOLA, granular as 8), slicing (onset detect / manual grid + per-slice env), "beat-repitch". Engine: sample reader with 4-point Hermite or windowed-sinc (8 tap) interpolation, per-voice varispeed, loop crossfade, one-shot with ADSR. Cost: Hermite 4-tap ~ 14 c/sample/channel; 8-tap sinc ~ 25 c; streaming from SD/NVMe via an IO thread (not RT). Parameters: start/end/loop, pitch/rate, reverse, slice index, stretch mode+ratio, sample rate emu (crush), velocity layer. Open: sfizz (BSD-2) SFZ player, liquidsfz, TiMidity++ (GPL) [not fetched], Signalsmith Stretch (MIT; companion to F12, https://github.com/Signalsmith-Audio/signalsmith-stretch, not fetched).

### 12b. Neural: DDSP, RAVE, NSynth, neural wavetables; Pi 5 CPU feasibility

| Model | Mechanism | Pi 5 real-time feasibility (my op-count estimates, NOT measured) |
|---|---|---|
| DDSP (Magenta, Apache-2.0 [F7]) | f0 + loudness -> small GRU/MLP -> harmonic amplitudes + noise filter magnitudes -> additive + filtered noise synth | The net runs at frame rate (e.g. 250 Hz, one inference per 4 ms). Original timbre-transfer GRU ~ 512 units: ~ 1.5 MFLOP per frame x 250 = ~0.4 GFLOP/s => well within a single A76 core with fp32 (A76 ~ 20-30 GFLOP/s sustained NEON). The additive/noise back-end ~ 1 percent core. Real time: yes, 1 voice mono comfortably on one core; model needs port to ONNX/C++ (RTNeural, MIT; not fetched). Original page has no real-time claims [F7]. |
| RAVE (IRCAM [F8]) | convolutional VAE on waveform, multiband PQMF decoder; `--streaming` cached-convolution export for real time | Repo states `raspberry` config is "compatible with realtime RaspberryPi 4 inference" [F8]; no CPU numbers on the page. Standard v2 models: ~ 10s of GFLOP/s needed (estimate) -> not feasible on Pi; `raspberry` config probably 1 voice at ~ 50-100 percent of a Pi 5 core (estimate, UNMEASURED). Latency: block size 2048 samples typical (~ 43 ms) plus model delay. Must benchmark. nn~ for PD on Pi: 64-bit supported, "lighter models may be needed", Pi packaging not in v1.6.0 [F9]. |
| NSynth (Magenta, WaveNet autoencoder) | autoregressive WaveNet decoder sample by sample | Not real time anywhere (minutes per second of audio on CPU/GPU), the "NSynth Super" precomputes a wavetable grid. Use offline only: bake morph tables then play as Wavetable (2). |
| Neural wavetable generation (e.g. DDSP wavetable, WTGAN/ "Neural Wavetable", NSynth-baked) | train on single-cycle frames, generate or interpolate frames offline | Feasible: generate tables offline on a Mac/GPU, load as wavetable (cost is only 2). Real-time latent interpolation of a tiny 1D decoder (a few k params -> 2048 samples per frame at ~ 50 Hz) costs ~ 10 MFLOP/s: trivial. |
| NAM (neural amp models, already in the NEPTR project) | WaveNet/LSTM per sample | Already known on this project (NAM rows); real-time at 48 kHz on Pi 5 feasible for "feather"/standard models, ~ 15 to 40 percent of a core (known from project; not remeasured here). Counts as an FX, not a generator. |

Conclusion: implement DDSP-style harmonic+noise decoder as a generator slot (the net via RTNeural or hand-rolled GRU, f0/loud frame rate 125 to 250 Hz), put RAVE behind a "Neural slot" flagged experimental with a measured budget, bake NSynth/neural wavetables offline. Don't plan more than 1 neural voice per core.

---

## 13. Drum synthesis

**Does well:** transient-rich percussive sounds with tight parameters; the same primitives (sine+pitch env, noise, bandpass, FM) cover kicks, snares, hats, toms, claps, cymbals.

- **TR-808 (circuits):** bass drum = bridged-T oscillator (decaying sine ~ 55 Hz, pitch env small up-sweep) + click; snare = two bridged-T tones (~ 180 and 330 Hz) + noise via HP/BP; toms = bridged-T with sweep; hats = 6 square oscillators (205.3, 369.4, 304.4, 522.7, 540, 800 Hz, 808's metal set: hi-hat via 6 squares: 205.3, 369.4, 304.4, 522.7, 359.4, 254.3, and 909 uses 6 detuned squares at ~ 540/ 800...) -> BP/HP -> VCA with two decays (open/closed). My recollection of frequency sets is not verified this session; check with a schematic before copying. Clap = 4 noise bursts + tail.
- **TR-909:** kick = sine + pitch env + click + sat; snare = 2 tones + noise; hats/cymbals from 12-bit PCM samples (the ROM portion is sample-based: use sample slot); toms analog.
- **Digital copies of the circuit (decaying sine + noise envelopes):** `kick: y = sin(phi)*env_a ; f = f0 + df*env_f ; add click = HP(noise)*env_c ; soft-clip`.
- **Modal drums:** bars/membranes as a small modal bank (Rings-like) excited by a short noise burst or an impulse: toms/membranes with mode ratios (1, 1.59, 2.14, 2.30, 2.65, 2.92... circular membrane Bessel zeros), glass/woodblock bank; per-mode decay; Plaits modal_engine [F3].
- **Noise bursts:** clap/snare body: noise through BP w/ exponential or "gated" multi-burst envelope; hats: shaped HP noise + metallic FM pair.
- **FM percussion:** 2-op FM with fixed non-integer ratio and fast index envelope (e.g. ratio 1.41, index decays in 30 ms) -> metal hat/clave/tom; Elektron Syntakt "Digital drum" family and Digitone FM drum; Plaits bass_drum/snare_drum/hi_hat engines (MIT; incl. 808 and 909-flavoured versions) [F3] are the best open reference.
- **Mass-spring or waveguide membrane / shell + snare wires:** coupled resonators for realism.

Key parameters: pitch, pitch-env amount/time, decay, tone/colour, noise level/BP freq, click level, drive, snap/attack, tuning ratio set, hat open/closed choke group. CPU/voice: kick ~ 40 c, snare ~ 90 c, hat (6 squares + filter) ~ 100 c, modal tom (24 modes) ~ 100 c: all < 0.25 percent core; a full 16-voice kit < 3 percent of a core.

**Open source:** Plaits drum engines (MIT) [F3]; Mutable Braids; Faust `physmodels` / `misceffects` [F13]; Csound drum opcodes; "Drumlogue"-class code of Korg (BSD) for unit SDK (not fetched).

---

## 14. Unified architecture: the "Cell" voice

Design target: one voice type that is a synth voice AND a drum voice. A drum is just a voice with no pitch tracking, a short amp env, and an exciter that fires a trigger; a synth voice is the same voice with a gated sustain. No separate drum engine.

### 14.1 Voice graph (per voice, fixed topology, switchable slots)
```
        +-----------+  +-----------+  +-----------+
trig -> | GEN A     |->|           |
        | GEN B     |->|  MIX/ring |-> FILT 1 -> FILT 2 -> SHAPER -> VCA/LPG -> pan/send -> FX buses
        | NOISE/EXC |->|  (3-4 in) |      ^  (serial/parallel/split)
        +-----------+  +-----------+      |
            ^ FM/PM bus (A<->B ops, "mod in")      mod matrix: N sources -> M dests
```
- **Generator slots (3 + noise/exciter):** each hosts any `Generator` class from the catalogue (1 FM6/FM4, 2 WT, 3 Additive/Spectral, 4 CZ-PD, 5 LA (PCM+synth), 6 Vector/WaveSeq (meta: owns 4 children), 7 West Coast (complex osc + folder), 8 Granular/Pulsar, 9 PhysMod (KS, waveguide, modal, mass-spring, + exciter), 10 Formant/Vocal (FOF, VOSIM, LPC, vowel), 11 Noise/Chaos, 12 Sample/Slicer, 13 Neural (DDSP, RAVE, wavetable), 14 DrumKit primitives (BD/SD/HH/Tom/Clap) = sine+env, modal, 808/909 models). Interface:
```
struct Generator {
  virtual void prepare(sr, maxBlock);
  virtual void noteOn(float pitch, float vel, uint32_t seed);
  virtual void noteOff();
  virtual void setParams(const float p[16]);         // 16 normalized "slot params" (universal parameter space, 14.3)
  virtual void process(const float* modIn, float* out, int n);   // modIn for PM/FM/ring from neighbor slot (nullable)
  virtual float costEstimate();                      // cycles/sample for the voice allocator
};
```
- Slot switching: pre-allocate a union (placement-new into 4 KB aligned arena) and crossfade 5-10 ms when swapping; no allocation in audio thread; heavy tables (wavetables, samples, DDSP weights) are shared read-only and mapped by id.
- **Filter slots (2):** digital SVF, ladder-ish (digital, nonlinear), comb, formant (vowel morph), LPG (section 7), allpass phaser, none. (Analog-circuit filter modeling is another agent's job: plug their modules in as Filter classes with the same `process(in,out,n)` API.)
- **Shaper:** fold (sine/tri/Lockhart + ADAA1) / tanh / chebyshev / bitcrush / asym clip / rectifier / ring / none; order selectable pre- or post-filter. 2x oversample optional.
- **VCA:** amp env (ADSR or multi-stage DX/CZ-style 8-segment env, loop), velocity, LPG mode ties VCA+filter.
- **FX:** per-voice send to global buses (delay, reverb, chorus, glitch/grain FX from the neighbouring docs); outside the voice.
- Voice has **voice-local params** (~16 per slot x 3 + 12 filter + 8 shaper + env ~ 120 params); everything float, block rate (64 samples) with per-sample interpolation for pitch/amp/fm index only.

### 14.2 Mod matrix, N sources
- **Sources (examples, N ~ 32):** env1 (amp), env2, env3 (multi-stage, loopable), LFO1-3 (shapes incl. S&H, random walk), velocity, key/pitch, aftertouch/pressure, mod wheel, CC x 8, MPE/touch x/y/z (grid pad), step-sequencer lane x 2, vector joystick x/y, noise/random per-note, other-voice (unison index), audio-rate generator output (for FM/ring from slot A to B), sensor inputs (lidar/FSR/IMU if mapped by PMOR), macro 1-8, MIDI clock-phase.
- **Destinations (M ~ 150):** any slot parameter, filter cutoff/res, shaper amount, pitch of each generator, amp, pan, FX sends, other mod amounts (depth-of-depth).
- **Matrix:** sparse list of up to 64 routings per voice (src, dst, amount (bipolar), curve (lin/exp/S/stepped), optional via-source scaling (src2 x amount)), evaluated at block rate; audio-rate destinations (pitch, FM index, wavefold, cutoff) get per-sample linear interpolation of the block value or true per-sample from audio-rate sources. Cost: ~64 MAC/block = negligible; audio-rate paths ~ 5 c/sample each.
- **Global vs per-voice sources:** LFO and sequencer lanes can be global (shared phase), per-voice (retrigger) or "random per note".

### 14.3 One parameter space, presented as macros
Problem: 14 methods have different parameter semantics. Solution: every `Generator` exposes up to 16 normalized parameters with a fixed role map:
```
P0 pitch fine/coarse  P1 "timbre"  P2 "colour/formant"  P3 "harmonic motion (morph/index)"  P4 "noise/roughness"
P5 "inharmonic/detune/stretch"  P6 "excitation / attack shape"  P7 "decay / damping"  P8 ... method-specific (8)
```
Roles are conventions (same as Plaits: harmonics/timbre/morph), with per-method names shown in UI. Then:
- **Macro layer:** 8 macros (M1..M8) each a vector of weighted offsets across all params (macro -> param map: list of (param id, depth, curve, range)) - this is just a mod-matrix with the macro as source, so no second mechanism. A "preset" = slot types + params + matrix + macro maps.
- **Meta-macros that cross methods:** BRIGHTNESS (FM index / WT position / spectral tilt / filter cutoff / fold amount / noise HP), BODY (low partials gain, pitch env, sub), SNAP (attack click level, env attack time, transient shaper), DECAY, MOTION (LFO/mod depths), CHAOS (random, feedback, nonlinear gain), SPACE (FX sends). Same macro names work on a kick and a pad because each generator declares its own mapping of the meta role to its params (virtual `macroTarget(role)` returning (param, scale)).
- **Drum / synth unification:** a drum hit = noteOn with (pitch fixed, short env, trigger-only exciter); "synth" = gate-held. Voice mode flag: ONESHOT (env ignores noteOff), GATED, LOOP. Drum params map into the same 16: P0 tune, P1 tone, P3 pitch-env amount, P6 click/snap, P7 decay. The 808-kick generator is `Generator` #14 with sub-type; but also reachable as: sine-gen + pitch env (matrix) + noise slot + shaper with no new code. Choke groups = voice-allocation property (kill voice group on trigger). Same for FM drum (2-op FM with fixed ratio is Generator #1 with `algo=2op, ratio fixed`).
- **Randomise/morph:** because everything is normalised floats, two presets morph by lerp (slot types must match or crossfade) = Wavestate-style snapshot morphing.

### 14.4 Real-time scheduling on Pi 5 (4 x A76 @ 2.4 GHz)
- 1 audio thread per core for voice groups (e.g. 2-3 cores), 1 core for UI/OSC/MIDI/disk (isolate; cf. memory note: memory-heavy agent work caused underruns, bandwidth isolation matters).
- Voice allocator uses `costEstimate()` budget (cycles) instead of a flat count: reject/steal oldest when sum > budget (e.g. 0.6 x 2.4e9 / 48000 = ~ 30,000 c/sample per core).
- NEON: voices of the same slot type batched (SoA) to run 4 voices per instruction (FM, WT, CZ, modal: all trivially SIMD across voices).
- Typical budget at 48 kHz, block 64 (1.33 ms): 32 voices of (FM6 + WT + SVF + fold) = 32 x ~ 600 c = ~ 19 kc/sample = ~ 63 percent of one core. A 16-voice drum kit ~ 3 percent. One Clouds-class granular ~ 1.3 percent. One DDSP voice ~ 5 to 15 percent (estimate).

### 14.5 Licensing path
Permissive reference code to port directly: Plaits/Rings/Clouds/stmlib (MIT) [F1][F2][F3][F4], msfa (Apache-2.0) [F5][F6], Signalsmith DSP (MIT) [F12], DDSP (Apache-2.0) [F7]. Copyleft (GPLv3): Vital [F11], Surge XT [F10], Dexed shell [F5]: read for ideas; copying makes the engine GPLv3 (acceptable for open-source-by-default per Emory 2026-11-12, but decide before merging). Preserve copyright notices when porting MIT/Apache.

### 14.6 Suggested build order
1. Voice skeleton + mod matrix + macro layer with 3 generators (WT, FM4, modal).
2. Drum primitives as presets of those (kick, snare, hat) -> proves unified voice.
3. KS/waveguide, granular, CZ-PD, fold/ADAA shaper, LPG.
4. Additive/spectral + formant (FOF/VOSIM).
5. Vector/wave-seq meta-generator; LA (sample slot + body).
6. DX7 6-op exact mode (after verifying msfa tables against source).
7. Neural slot (DDSP first), measured on the Pi with Emory's permission.

## 15. Open questions / unverified
- DX7 rate/level tables, algorithm bytes and exact msfa quantisation: fetch failed; verify from a local Dexed checkout before bit-matching.
- Lockhart/Serge equations: cited from search metadata only [S1].
- 808/909 oscillator frequency sets and exact circuit values: from memory, verify with schematics.
- All CPU figures are estimates; no benchmark run.
- RAVE/DDSP on Pi 5: no published real-time numbers found; needs a measured test (needs Emory's audio-test permission).
- Licenses not confirmed: nn~, faustlibraries, Munt, STK, miPhysicalModeling (fetch 404), RTNeural, chowdsp_utils, sfizz, Signalsmith Stretch.
