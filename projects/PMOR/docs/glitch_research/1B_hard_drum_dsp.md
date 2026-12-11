# 1B: Hard, chaotic, algorithmic drum DSP + prototyping path

Date 2026-12-10. Target: PMOR C++ engine on Pi 5 (Cortex-A76, 4 cores, NEON), merged synth+drum voice, 48 kHz.

Evidence labels used below:
- [F] = page fetched and read; the fact comes from it.
- [S] = search-result snippet only (page not read).
- [K] = my own DSP knowledge / derivation, not sourced. All C++ below is [K] unless it says otherwise. Treat numeric ranges marked [K] as starting points to tune by ear, not measured facts.
- Nothing here has been run on the Pi. CPU numbers are estimates.

## 0. Fetch ledger (what was actually read)

Fetched and read:
- https://raw.githubusercontent.com/pichenettes/eurorack/master/grids/pattern_generator.cc
- https://raw.githubusercontent.com/pichenettes/eurorack/master/grids/pattern_generator.h
- https://raw.githubusercontent.com/pichenettes/eurorack/master/grids/resources/lookup_tables.py (node 0 data, Euclid table generator)
- https://raw.githubusercontent.com/pichenettes/eurorack/master/grids/resources/resources.py
- https://musicradar.com/reviews/soma-laboratory-pulsar-23
- https://www.vintagesynth.com/soma_laboratory/pulsar-23
- https://bastl-instruments.com/instruments/kastle-drum
- https://www.matrixsynth.com/2020/12/kastle-drum-every-feature-explained.html
- https://forum.renoise.com/t/perfect-gabber-kicks/29816
- https://attackmagazine.com/technique/synth-secrets/how-to-make-your-own-kick-drums-using-thorn
- https://musicradar.com/how-to/make-analogue-style-kick
- https://www.soundonsound.com/reviews/elektron-analog-heat
- https://www.manualsdir.com/manuals/349728/sonic-charge-permut8.html?page=3
- https://csound.com/docs/manual/pluck.html
- https://csound.com/docs/manual/opcode.html
- https://cycling74.com/products/rnbo
- https://cycling74.com/forums/updated-license-terms-for-max-generated-code-for-export
- https://faustdoc.grame.fr/manual/faq
- https://faustdoc.grame.fr/manual/architectures/ (first 100k of 147k chars only)

Fetch failed or unusable (do not treat as read):
- https://bastl-instruments.com/content/files/manual-kastle-drum-web.pdf : binary PDF, text not extractable (pdftotext absent). Saved at `/home/gorpi7v5/.claude/projects/-home-gorpi7v5/55414f00-193f-4f72-bdfd-2d1524e5b0e0/tool-results/webfetch-1796969976054-xlxdp3.pdf`; it is an image-heavy InDesign layout, probably not worth OCR.
- support.cycling74.com license article: 403. perfectcircuit.com (Pulsar-23, kick synthesis): 403. manualmachine.com Bitspeek manual: 403. mikemorenodsp.github.io KS drums: 404. Cardiff KS PDF: redirected away.

Search snippets only (cited as [S], not read): Bitspeek is an LPC codec (manualmachine / manualsdir search listing); RNBO license text: dual license Cycling '74 license or GPLv3, engine MIT, support.cycling74.com/hc/en-us/articles/10730031661587 and 10730637742483; OTT crossover 88.3 Hz (docs.slatedigital.com/MO-TT/MO-TT.html); Analog Heat reviews (ra.co, musicradar).

---

# PART A. Chaotic and algorithmic drum voices

## A1. Soma Pulsar-23 "organismic" architecture

Fetched facts [F] (musicradar review, vintagesynth):
- 4 voices: bass drum, bass (monosynth that flips to percussion), snare, hi-hat/metallic. 23 semi-modular modules, 100+ patch points, 55 knobs, 11 switches. Built on the non-linear module-interaction principle of the Lyra-8.
- Bass drum: tunable TRIANGLE oscillator + adjustable pitch sweep, two extra patch points ("WTF?", "OMG!"). Can run long/melodic.
- Bass: resonant LPF, "Shape" (initial osc shape), "Warp" (waveshaping).
- Snare: noise; mix between pink noise and a "spectral noise" mode; "Clap" staggers the attack into multiple bursts.
- Hat: metallic synth + resonant HPF, "Warp" shifts noise spectrum toward shaker/tambourine, AR amp env.
- Loopers (x4): record trigger taps, overdub, 3 velocity levels, quantise to 16-step, each with own clock divider => polyrhythm.
- "Shaos" shapers: pseudo-random generator, name = shift register + chaos. Loops of 16, 63 or 217 pulses; 1-bit and 2-bit outputs plus 1-bit and 3-bit sample-and-hold outputs; clock can run at audio rate and be modulated.
- Clock and LFO can be repurposed as sound sources. Internal outputs feed other modules' CV (the "organism": everything modulates everything).
- Not found in any fetched page: component-level schematic of the kick/snare. Do not claim it.

Steal as DSP [K]:

1. Triangle-core kick with warp. Triangle phase ramps, pitch envelope on increment, soft-fold the triangle (tanh of drive*tri) so the sweep changes harmonic content as well as pitch.
```cpp
// triangle kick core
float ph;                       // 0..1
float f = f_end + (f_start - f_end) * penv;   // penv: exp decay 1->0
ph += f * invSR; ph -= floorf(ph);
float tri = 4.f * fabsf(ph - 0.5f) - 1.f;      // -1..1
float y = tanhf(drive * tri);                  // warp = drive 1..8
```
2. Shaos as a chaotic trigger/CV source: a 16/63/217-length shift register (LFSR with feedback taps; 63 = 6-bit maximal LFSR, 217 is not 2^n-1 so it is a custom/modified register [K guess]). Implement an N-bit register fed by XOR of tap bits with a probability `p_flip` that inverts the feedback bit (1-bit chaos). Output bit0 = gate, top 2-3 bits = DAC value, sample-and-hold on clock.
```cpp
struct Shaos {
  uint32_t reg = 0xACE1u; int len = 16;            // 16, 63 (6-bit LFSR period), custom
  float flip = 0.f;                                // 0 = periodic loop, >0 = drift/chaos
  uint32_t step(float rnd01){
    uint32_t fb = ((reg >> (len-1)) ^ (reg >> (len-2))) & 1u;   // taps: tune per len
    if (rnd01 < flip) fb ^= 1u;
    reg = ((reg << 1) | fb) & ((1u<<len)-1);
    return reg;
  }
};
```
Clock it at audio rate (1-8 kHz) and you get a noise/buzz oscillator; feed bits 0..2 as an 8-level quantised stepped CV to pitch/decay/filter.
3. Looper-as-sequencer: record tap timestamps in tick units, loop length arbitrary per voice, quantise optional (3 velocity levels = {0.33,0.66,1}). PMOR grid pressure maps cleanly to 3-level velocity.

## A2. Bastl Kastle Drum

Fetched facts [F] (bastl product page, matrixsynth):
- 8 drum synthesis styles chosen with DRUM; separate NOISES output (trigger on envelope or pitch mod).
- "Dynamic acceleration charged envelope": a decay envelope whose rate changes during its life; Bastl claims lots of dynamic rhythm from little modulation. Controls: DRUM, DECAY, PITCH (offset + CV), DRUM MOD, PITCH MOD, DECAY MOD.
- Pattern: VC clock (square + triangle out) drives a stepped voltage generator with three loop modes: random, 8-step, 16-step. Triangle LFO. Patch to feed any I/O back into any other.
- Not in fetched pages: the chip, the 8 algorithms, a "rungler". A Wonkystuff clone doc in search snippets [S] says the pattern generation uses a rungler; unverified for the original.
- The "chaos" in Kastle Drum is therefore mostly patch feedback plus an accelerating envelope, not a named chaotic oscillator.

Steal [K]:
1. Accelerating envelope = exponential whose time constant shrinks (or grows) as it runs. Implement as a state-variable decay with a rate that depends on the state:
```cpp
// e: 1 -> 0. accel>0 = starts slow, falls faster (charge-up feel); accel<0 = punchy then lingering
float step_env(float& e, float rate, float accel){
  e -= e*rate*(1.f + accel*(1.f - e)); // rate ~ 1/(tau*SR)
  return e;
}
```
2. Rungler (Rob Hordijk, [K], not sourced here): 8-bit shift register clocked by oscillator B, data input = comparator of oscillator A, with the data bit XOR'd/held per a "chaos/loop" switch; 3 register bits through a small DAC give a stepped CV that modulates both oscillators back. Cheap (1 op/sample) and produces locked-yet-wandering patterns. Use it as the generator for tone-percussion pitch and ratchet-count.
3. Feedback patching: allow voice output envelope follower -> own DRUM MOD/PITCH MOD. In a C++ engine this is just a 1-sample-delayed modulation matrix slot; keep it bounded (clamp to +-1) to avoid runaway.

## A3. Mutable Grids

Fetched facts [F] (pattern_generator.cc/.h, lookup_tables.py):
- kNumParts = 3 (BD, SD, HH). kStepsPerPattern = 32. kPulsesPerStep = 3 (24 PPQN in, so 8 steps per quarter note by the header's own constants; I did not verify how that maps to bars).
- 5x5 grid of "nodes"; each node = 96 uint8 = 3 instruments x 32 steps, level 0..255 (node 0 verified: BD block starts `255,0,0,0,0,0,145,0, 0,0,0,0,218,0,0,0, 72,0,36,0,182,0,0,0, 109,0,0,0,72,0,0,0`; SD block next 32 values; HH block last 32).
- X,Y 8-bit. Cell: i = x>>6, j = y>>6 (4x4 cells of the 5x5 nodes). Fractional position inside the cell = (x<<2) for the low 6 bits => 0..255. Bilinear blend of four corner nodes:
  `level = U8Mix(U8Mix(a,b,x<<2), U8Mix(c,d,x<<2), y<<2)` with corners drum_map[i][j], [i+1][j], [i][j+1], [i+1][j+1] at index `instrument*32 + step`.
- Randomness: at step 0, per part `perturb[i] = U8U8MulShift8(rand8, randomness>>2)`; level += perturb with saturate-to-255 (comment says it matches Anushri's "weird clipping rule"). Randomness is disabled when swing is on.
- Hit rule: `threshold = ~density[i]` (255 - density); hit if `level > threshold`. Accent if `level > 192`.
- Swing amount = randomness*43/256, sign alternates with (step & 2).
- Euclid mode: table `lut_res_euclidean[(length-1)*32 + density5bit]`, length = (len>>3)+1 (1..32), density = d>>3 (0..31); pattern bitmask per (steps, round(notes/31*steps)); hit when bit `step` set. Reset bit when step==0; evaluated every second pulse step.
- License: GPLv3 for the source file (copyright Emilie Gillet 2011). Table data derived from it inherits GPL. Re-deriving your own maps is clean; copying the 25 nodes verbatim into PMOR makes PMOR GPLv3-bound.
- Note on timing: header says 24 PPQN and 3 pulses/step so a step is an eighth-of-beat unit in Grids' own clock numbering; treat as "32 steps per pattern" and let the PMOR clock decide step length.

C++ port, minimal [K derived from F]:
```cpp
inline uint8_t mix8(uint8_t a,uint8_t b,uint8_t t){ return a + (((int)b-(int)a)*t >> 8); }
uint8_t readMap(const uint8_t map[5][5][96], int step,int inst,uint8_t x,uint8_t y){
  int i=x>>6, j=y>>6, o=inst*32+step; uint8_t fx=(x<<2)&255, fy=(y<<2)&255;
  uint8_t a=map[i][j][o], b=map[i+1][j][o], c=map[i][j+1][o], d=map[i+1][j+1][o];
  return mix8(mix8(a,b,fx), mix8(c,d,fx), fy);
}
// per step, per part:
//  lvl = min(255, readMap(...) + perturb[part]);  hit = lvl > (255-density[part]); accent = lvl > 192;
```
Steal for PMOR (beyond Grids):
- Use the hit LEVEL, not just the gate: level -> velocity -> drive amount and pitch-env depth. Grids throws this away apart from accent.
- Make the map 3D: add Z = grid pressure, interpolate between two XY maps.
- Per-part density = row of pads / ribbon; X,Y = lidar.
- Generate your own node set (fitting a hardcore/breakcore/jungle/techno vocabulary) so no GPL carry-over.

## A4. Elektron Analog Heat-style drive stages

Fetched facts [F] (SOS review):
- 8 discrete stereo distortion circuits: Clean Boost, Saturation, Enhancement, Mid Drive, Rough Crunch, Classic Distortion, Round Fuzz, High Gain. Not a linear drive scale; each has its own EQ profile (Hi/Lo EQ per circuit). Drive + Wet Level + Dry/Wet. "Dirt" = pre-filter gain pushing the filter into distortion. Seven filter modes. Drive can be modulated by envelope follower, AR/AD envelope, LFO (LFO mult up to audio rate), ranges +-127.
- [S] Gain stage 1 before distortion, stage 2 before filter. No component-level topology found anywhere. Do not claim a circuit.

Steal [K], eight flavours as waveshapers (all pre-emphasis, shaper, de-emphasis, with oversampling 2x-4x for the hard ones):
| Flavour | Shaper |
|---|---|
| Clean boost | `y = x*g` soft knee `x/(1+|x|/lim)` |
| Saturation (tape) | `tanhf(x)` + 1st-order HF loss, mild LF bump |
| Enhancement (valve) | asymmetric: `y = tanh(x + 0.15)`, subtract DC; adds even harmonics |
| Mid drive | pre-HPF 200 Hz, tanh, post-LPF; mid-forward |
| Rough crunch | hard-ish `x/ (1+|x|)` cascaded twice, with 3.5 kHz presence |
| Classic distortion | symmetric hard clip at +-0.6 after 20 dB gain, LPF 6 kHz |
| Round fuzz | asymmetric diode: `x>0 ? 1-exp(-x) : -(1-exp(x))*0.7`, high bias, gate-ish at low level |
| High gain | 2 cascaded stages: tanh -> HPF 120 Hz -> hard clip |
Per-flavour EQ curve = two shelf biquads (the Heat's per-circuit EQ response). Drive envelope: follower or the voice amp env -> drive depth (positive = bite on transient, negative = distorts the tail).

## A5. Hard techno / hardcore / gabber kick recipes

Fetched facts [F]:
- Renoise forum: original gabber kick = a 909 sample driven hard into a mixer until it distorts (anecdote). Microtonic recipe: OSC 100-130 Hz, pitch mod about +30 (Microtonic units), pitch mod rate ~580 ms, Distort maxed, EQ +20; then external distortion. Chains from forum members: EQ -> overdrive -> distortion (multiple instances) -> cabinet sim at end; layering a clean sub with the distorted buzz via sends; bitcrusher (Lofimat) in the chain; sidechain duck for other elements. No exact clip thresholds given on that page.
- Attack/Thorn: sine, amp env fast decay, pitch env decay SHORTER than amp env, pitch mod 20-40% of the range (their UI), more pitch mod + shorter amp = 909 thump, longer release + less pitch = 808; click layer from noise; filter drive for weight; EQ cut sub/mid mud, boost ~40 Hz, boost air for click.
- MusicRadar analogue kick: 808 tuned to 56 Hz (E0 to C1); short A/D pitch env; too-long pitch decay = "bouncy", too-short = "clicky".

Synthesis of the above plus [K] practice. Three-layer voice:

| Layer | Source | Envelope | Level (pre-bus) | Notes |
|---|---|---|---|---|
| Transient/click | 1-3 ms noise burst or 1.5-2.5 kHz sine ping, HPF 1.5 kHz | amp 1-4 ms exp | -6 dBFS | Disable at high pitch-env; gives separation after clipping |
| Body | sine or triangle, fast pitch drop | amp 80-250 ms (hard techno 150-300 for body; gabber 200-450 ms before clip) | 0 dBFS before clip | Pitch env drives the thump |
| Tail/sub | sine at end frequency, 40-55 Hz | amp 150-600 ms | -3 dBFS | Hardstyle kick tails are tuned to track; gabber tail IS the distorted body |

Pitch envelope curves [K] (frequency f(t) = f_end + (f_start - f_end) * e^(-t/tau)):
| Style | f_start | f_end | tau (pitch) | amp decay |
|---|---|---|---|---|
| 808 sub | 120-180 Hz | 45-55 Hz | 30-60 ms | 400-1000 ms |
| 909 house/techno | 250-400 Hz | 48-60 Hz | 15-35 ms | 150-350 ms |
| Hard techno | 400-900 Hz | 45-55 Hz | 10-25 ms | 200-450 ms |
| Gabber (pre-clip) | 600-1500 Hz | 40-60 Hz | 8-30 ms (two-stage: 3 ms + 40 ms) | 250-600 ms |
| Hardstyle "reverse bass" | 400-600 Hz | 50-60 Hz | 20-40 ms, tail tuned | 400-700 ms |
| Glitch/zap | 3-8 kHz | 80-200 Hz | 2-8 ms | 60-200 ms |
Depth in octaves: log2(f_start/f_end) = 3 to 5 octaves for hard, 6 to 7 for glitch zaps. Two-stage curve: `f = f_end + A1*exp(-t/t1) + A2*exp(-t/t2)`, t1 = 2-5 ms (click), t2 = 15-60 ms (punch). Exponential is standard; power curve `penv^k` with k 1-3 gives a snappier shape. Integrate frequency into phase (do not multiply time by frequency).

Gabber distortion chain [K], per kick:
1. Body osc (sine) at 0 dBFS with `drive` stage 1: gain +12 to +24 dB into tanh (1 oversampled stage).
2. Hard clip at -6 dBFS after a post gain of +6 dB (clip adds a flat-topped plateau; this is the "gabber sound": the kick becomes a square-ish wave whose fundamental sweeps).
3. Optional wavefolder (sine fold `sin(k*x)` k 1.5-4) for aliasing-adjacent harmonics.
4. HPF 25-30 Hz (DC and sub-sonic from asymmetric clip), LPF 8-12 kHz (de-fizz), tilt EQ.
5. Second stage: tanh drive again +6 dB, cab/band-limit (parametric peak +4 dB at 90-150 Hz, +3 dB at 3-4 kHz).
6. Output ceiling -0.3 dBFS; bus then clips again (see Part C).
Key point [K]: distort THEN filter; pitch-env depth interacts with the clip (deep sweep = more spectral movement through the nonlinearity, so sweep depth is a timbre control, not just a pitch control).

Loudness: hardcore kicks routinely sit at -4 to -7 LUFS-S short-term in the mix, peaks to -0.1 dBFS; hard-techno -6 to -9 LUFS-I mix. [K, genre practice; unmeasured here.]

## A6. Bitspeek and lo-fi aliasing as a feature

Fetched facts [F] (Permut8 manual page): Permut8 aliasing is "different from what you normally encounter in software DSP", tuned by a clock-frequency knob unrelated to host sample rate; the delay is a 12-bit core with variable sample rate "0 to 352 kHz"; the clean stages (saturation) are heavily anti-aliased. So: lo-fi aliasing is a DELIBERATE separate module while the rest of the chain is clean.
Bitspeek [S]: a real-time pitch-excited linear-prediction codec effect, runs its calculation at a fixed internal rate (8, 11, 22, 44/48 kHz) regardless of host rate, analyses audio in "frames". Not a plain bit/sample reducer. Its page could not be fetched; details below are [K] on LPC.

Steal [K]:
1. Sample-rate reducer with true aliasing (no anti-alias filter), fractional rate:
```cpp
// zero-order hold at fractional rate, aliasing on purpose
float phase=0, hold=0;
float srr(float x, float ratio /*0..1 of SR*/){
  phase += ratio; if(phase>=1.f){ phase-=1.f; hold = x; } return hold;
}
```
Rate may be audio-rate modulated by the voice pitch env (rate follows pitch: `ratio = clamp(f*k)`), giving "pitch-tracking aliasing": the downward kick sweep produces inharmonic foldback that moves.
2. Bit depth reduction with dither off: `y = floorf(x*Q+0.5f)/Q`, Q = 2^(bits-1), bits 3-12; add noise-shaped option; use mid-tread. Bits modulated by envelope.
3. LPC/Bitspeek-like: per frame (e.g. 20 ms at 8 kHz), compute LPC order 10 via Levinson-Durbin (autocorrelation of windowed frame), quantise reflection coefficients coarsely (3-5 bits), excite with a pulse train at detected pitch or noise. With drums, drive excitation from the voice's own click burst. Costs about 11 MACs x order per sample for the synthesis lattice, trivial. Gives "robot" smear on rolls.
4. Aliasing as feature switch: per-voice `alias` selects (a) clean oversampled path or (b) naive path; naive-path saw/pulse and naive FM at high index produce the glitch character. Cost-free to implement: skip the polyBLEP.

## A7. Audio-rate ratchets and drum rolls into tone

[K]. A ratchet is N sub-triggers in one step; accelerate N until sub-trigger rate enters the audio range (>20 Hz), where the retriggered envelope becomes a tone (amplitude modulation / sync).
```cpp
// per voice, in the step handler
float roll_rate_hz;               // rate during step; sweeps e.g. 8 -> 600 Hz across the step
float roll_phase = 0.f;
// per sample:
roll_phase += roll_rate_hz*invSR;
if(roll_phase >= 1.f){ roll_phase -= 1.f; voice.retrigger(vel*roll_decay); }
// accelerating roll:  roll_rate_hz = r0 * powf(r1/r0, t_in_step)   // exponential accel
```
- Below ~25 Hz you hear clicks; 25-80 Hz = machine-gun/buzz; above 100 Hz you hear pitch = rate. Quantise `roll_rate_hz` to a musical note when `tone_lock` is on: `rate = noteFreq(scale[degree])`.
- Retrigger must reset the amp env but NOT the oscillator phase, or you get pops, and retrigger of a pitch env gives a repeated zap: that IS the "tone".
- Cap retrigger rate below SR/8 to keep the voice allocator sane; ratchets of one voice must not allocate new voices (reuse one voice, hard-retrigger).
- Probabilistic ratchets: Grids-style: ratchet count N = 1 + (level>>5) so higher hit level = more sub-hits; use Shaos bit for per-substep skip.
- Roll into tone ties the sequencer and synth engines together: the step clock and the audio oscillator become one continuum (same phase accumulator type), which supports the "merge synth and drum engines" goal.

## A8. FM, ring-mod and cross-mod percussion

[K] derived practice:
```cpp
// 2-op FM drum, carrier follows pitch env, index follows its own env
float mod = sinf(2*pi*phM);  phM += fc*ratio*invSR;
float car = sinf(2*pi*phC + idx*mod); phC += fc*invSR;
// ratios: kick 1:1 / 1:2, snare 1:1.4-1.6 (inharmonic), tom 1:1.5, metallic 1:1.41 / 1:2.76 / 1:5.4
// index: 0.5-3 body, 4-12 metallic/zap, envelope idx(t) = idx0*exp(-t/tau_idx), tau_idx 5-40 ms
```
- Ring mod: `y = a*b` of two oscillators (ratio inharmonic, e.g. 1 : 1.4142 : 2.7568) gives sum and difference sidebands; metallic noise = ring-mod of 3-6 square/pulse oscillators (909 hat style, six squares at ~205.3, 304.4, 369.6, 522.7, 540.0, 800 Hz [K, widely cited from 808 hat analysis], summed through bandpass 7-10 kHz then HPF).
- Cross-mod: voice A output -> voice B frequency, B -> A amplitude (through a 1-sample delay); clamp. Chaos arises when index > ~3 with feedback > 0.5. Feed back the ENV follower rather than raw audio to stay stable.
- Soft sync / hard sync with swept slave ratio from 1 -> 8 in 30 ms is a cheap "zap" body for a hard kick top.
- Feedback FM (op self-modulation `beta` 0-1.2): sine -> saw-like -> noise as beta rises; good for snare noise body with no noise source.

## A9. Waveguide / Karplus-Strong percussion

Fetched facts [F] (csound pluck manual): method 4 = "stretched drum": roughness factor 0..1 (0 plucked string; 1 = polarity of every sample reversed, octave-down odd harmonics; ~0.5 is a snare-like value) combined with a stretch factor >= 1 that lengthens the smoothing time. Not fetched: the original Karplus-Strong 1983 paper; blend-factor description is from search snippet [S] (Cardiff notes): blend probability b in 0..1, b = 0.5 most random (best snare), near 0 string-like.

C++ [K], drum KS:
```cpp
// delay line length N = SR/f. 'b' is the blend (sign-flip probability), 'S' the stretch (>=1)
float ks_drum(float* buf,int N,int& w,float b,float S,float rnd01 /* per-sample */){
  int r = (w+1)%N;                // one-sample-lag neighbour
  float avg = 0.5f*(buf[w]+buf[r]);
  float y   = (rnd01 < b) ? avg : -avg;           // drum mode: sign-flip with prob b
  // stretch: only update every S-th pass (decay time*S)
  if (stretchCounter++ >= (int)S) { buf[w]=y; stretchCounter=0; } else { buf[w]=buf[w]; }
  w=(w+1)%N; return y;
}
```
- Excite with a 1-2 ms noise burst (or the click layer), pitch = tom/snare body (80-250 Hz).
- Hard variant: add a clipper/tanh inside the loop (before write) so the loop saturates and rings with a limit-cycle; filter coefficient in loop 0.5 (avg) is the damping; lower N via fractional delay (allpass tuner, first order).
- A stable "tuned snare": b 0.3-0.5, S 1-4. Metal/glass hits: b small, loop LPF opened, excitation = filtered noise 4-9 kHz.
- 2-D membrane (rectilinear waveguide mesh): 4-neighbour scattering junction per node, N x N mesh (N = 8-16), cost N^2*~8 flops/sample; 12x12 = ~1.2 kFLOP/sample = ~55 MFLOP/s per voice at 48 kHz: fine on Pi 5 for 2-4 voices, but too heavy to put in every voice. Not sourced [K].

---

# PART B. Prototyping path: gen~ / RNBO / Faust / Csound UDOs

Decision up front: Prototype in Faust (best fit), use Max gen~/RNBO only if you want to patch live inside Max, keep Csound UDOs for NEPTR-side use, port winning voices to hand-written C++ for PMOR.

## B1. Licensing (fetched)

RNBO [F] (cycling74.com forum "Updated License Terms", released with Max 8.5.3 / RNBO 1.1.0):
- Exported code dual-licensed: Cycling '74 License for Max-Generated Code for Export, OR GPLv3.
- Automatic commercial licence when use does NOT involve selling, sublicensing or commercially distributing software containing the code (so a personal performing instrument is fine).
- Automatic licence for entities with revenue/funding under $200k even when selling/sublicensing/distributing.
- cycling74.com/products/rnbo [F]: "generates source code that you can use however you want"; Raspberry Pi export and C++ source for "any C++ or Web Audio project" are listed; terms page not at that URL.
[S] (not read): RNBO engine source is MIT; Cycling '74 license text restricts to non-commercial unless the above grants apply, with licensing@cycling74.com for others; "do not have to pay fees for code generated with RNBO 1.X"; they reserve the right to change terms for later versions; closed-source use needs the Cycling '74 license (GPLv3 option forces GPL on PMOR). The primary licence page returned 403, so re-read it before shipping a product.
Implication for EMGOR: "all my work is public" (_EMORY.md) => GPLv3 is acceptable, but GPLv3 contaminates the whole PMOR binary. The Cycling '74 licence under the automatic grants is cleaner. Also needs an authorised Max + RNBO to export at all (trial disables saving, [F]).

Faust [F] (faustdoc FAQ + architectures): the compiler's licence does not apply to generated code; generated code's licence depends only on the licences of the input files; libraries and architecture files used unmodified are generally compatible with proprietary use. [S] some architecture files are GPL-3+ with a "FAUST exception"; the `stdfaust.lib` libraries are mostly MIT/STK-compatible/LGPL variants: check each library header used. Raw `-lang cpp` output with a minimal `miniarch.cpp`-style architecture has no extra constraint.

Csound [K]: LGPL 2.1. UDOs are Csound source, run in the Csound engine inside NEPTR; they are not exported as standalone C++.

## B2. CPU and integration

| | gen~ / RNBO C++ | Faust | Csound UDO |
|---|---|---|---|
| Output | C++ class, RNBO runtime lib (MIT) | single C++ class derived from `dsp`, header-only | none (runs in Csound) |
| API | `prepareToProcess`, `process`, param indices, event/message ports | `init(sr)`, `compute(n,in,out)`, `buildUserInterface` (UI visitor) | not C++ |
| Pi 5 build | needs the RNBO C++ source drop, builds on-device; compile is slow with big patches | `faust -lang cpp -vec? -single` -> one .cpp/.h; compile fast | n/a |
| Dependencies | RNBO runtime (heavy template code, STL), dynamic allocations at init | none beyond std math | Csound |
| Realtime safety | good once prepared, parameter messages go through queues | very good; `-mem` option moves arrays to your allocator [F]; `-inpl` safe in-place [F]; `-json` metadata [F] | n/a |
| SIMD | decent; generic loops | scalar by default, `-vec`/`-vs` and auto-vectorisation on A76 [K] | n/a |
| Per-voice state | instances as objects | instance = `new mydsp()` per voice, `-cn` renames the class [F] | opcode instances |
| Debug loop | Max patching is the fastest visual loop | text editor + `faust2plot`, `faust2jaqt` etc. | cs file reload |
| Polyphony | `voices` handled by RNBO | write voice = class, engine mixes N | `schedule` / UDO instances |

Measured numbers: none (no benchmark was run). Estimates [K]: a per-sample voice with 2 oscillators, 1 tanh, 3 biquads is ~80-150 cycles/sample scalar. At 48 kHz: 48e3 * 120 = 5.8 Mcycles/s per voice = ~0.25% of one A76 core at 2.4 GHz. 16 voices ~4%. The expensive items: 4x-oversampled shapers (4x cost + 2 halfband filters), the waveguide mesh above, LPC, FFT multiband.
RNBO's generated C++ is typically 1.5-3x slower than hand-written for equivalent ops [K, folklore, unmeasured]; Faust output approaches hand-written for plain DSP graphs [K].

Recommendation:
1. Faust for voice and FX prototypes: text-based and git-friendly (matches the "commit early" rule), same code compiles to C++ for PMOR, to Csound (`faust2csound`) for NEPTR, to Pd/SC/Max externals for the DEMIURGE engines (each is an architecture file; this is exactly the multi-engine hub). This covers the multi-engine goal with ONE source.
2. gen~ is best for exploratory ear-first design and graphs of feedback/cross-mod because patching gives immediate scope views. Use it only to find the sound; then re-implement in Faust or C++ (gen~ code export of the older Gen path has the same Cycling '74 licence). RNBO adds a licence dependency for no gain on a Pi, except when a patch needs Max-only behaviours.
3. Csound UDOs: keep for NEPTR (already Csound); use them as the reference implementation for chaotic/feedback voices where Csound's `pluck`, `ftgen`, `vco2`, `rungler`-style opcodes exist; they are not a path to PMOR's C++.
4. Final production code: hand-written C++ for the 6-8 hottest voices and the bus chain (full control over denormals, oversampling, SIMD), Faust-generated for the rest.
5. Keep the per-voice prototype contract identical: `process(float*in, float*out, int n)`, params as a flat float array with fixed ranges, so a Faust prototype swaps for the C++ rewrite without touching the engine.

---

# STEAL FOR EMGOR: the HARD chain

Layout: per voice -> per-voice HARD -> mixed into drum bus -> bus HARD -> master. Everything under 48 kHz, 128-sample blocks, float32.

## C1. Per-voice HARD (order matters)
1. Transient shaper (before saturation so clipping sees the shaped attack).
2. Saturation (flavour select, 8 above).
3. Clipper.
4. Tone (tilt EQ or 2 shelves) and DC blocker (1-pole HPF 15 Hz).
5. Level trim to voice target.

Transient shaper [K], two-envelope differential (SPL-style):
```cpp
// fast follower (att 0.5 ms, rel 20 ms) vs slow follower (att 20 ms, rel 150 ms)
float ef = follow(|x|, fa=0.5ms, fr=20ms), es = follow(|x|, sa=20ms, sr=150ms);
float diff = 20*log10f((ef+1e-6f)/(es+1e-6f));          // dB, +ve during attack
float gain_dB = attack_amt * clamp(diff,0,12)/12 * +9    // attack boost up to +9 dB
              + sustain_amt * clamp(-diff,0,12)/12 * +6; // sustain boost/cut +-6 dB
float g = powf(10.f, gain_dB/20.f); y = x*g;
```
- HARD defaults: attack +4 to +9 dB, sustain -6 to +3 dB (negative sustain tightens the tail before clipping). Cost: 2 followers + 1 log + 1 pow per sample; use 8-sample control-rate updates = ~10 cycles/sample.

Saturation: 8 flavours in A4, with 2x oversampling (cascaded half-band 31-tap) for flavours 5-8, 1x for 1-4. Cost: 1x tanh (fast rational approx `x*(27+x²)/(27+9x²)`) is ~8 cycles; 2x OS adds ~45 cycles. Per voice 60-100 cycles/sample with OS.

The clipper [K], three types:
- Hard clip `clamp(x,-c,c)`: harshest, maximum aliasing; use with 4x OS or none (by design = glitch).
- Soft clip: `x - x^3/3` for |x|<1 else +-2/3; or `tanh`.
- Wave-fold / fold-back: `y = fabsf(fmodf(x+1,4)-2)-1`, shows more harmonics as gain grows; use for glitch voices.
- Clipper ceiling per voice: -1 dBFS (0.89) for kicks, -3 dBFS for others (headroom for the bus).
- Look-ahead isn't needed; clip + short 0.5 ms linear-phase smoothing is NOT recommended (adds pre-ring).

## C2. Pitch-env depth ranges (per voice, exposed to grid pressure)
| Voice | start Hz range | end Hz range | depth (oct) | tau |
|---|---|---|---|---|
| Kick HARD | 300-1500 | 38-65 | 3-5 | 6-40 ms |
| Kick glitch/zap | 1000-8000 | 60-200 | 4-7 | 1-10 ms |
| Tom | 220-600 | 80-220 | 1.5-2.5 | 15-60 ms |
| Snare body | 350-700 | 160-260 | 1-1.5 | 5-25 ms |
| Hat/metal | n/a (no pitch env), FM index env 5-12 -> 1 | | | 2-10 ms |
| Tone voice (synth side) | 1-2 oct above, 20-100 ms | | | |
Map: velocity -> depth +-1 oct; accent (Grids level > 192) -> +1 oct, +6 dB drive.
Exponential in frequency domain (shown above), update every sample; the pitch env must be integrated to phase.

## C3. Per-bus HARD (drum bus)
Chain: glue compressor -> OTT-style multiband -> bus saturator -> bus clipper -> limiter.

OTT-style multiband [F: concept via search snippet only; crossover 88.3 Hz seen in docs.slatedigital.com search result; thresholds NOT found]. [K] design:
- 3 bands, Linkwitz-Riley 4th order crossovers at 88.3 Hz and 2.5 kHz (the first from the snippet; second is a standard OTT-recipe value from memory, unverified).
- Each band does BOTH: downward compression above threshold T_hi and upward compression below T_lo (T_lo = T_hi - 30 to 40 dB window). Ratios 4:1 up, 4:1 to inf down in extreme; attack/release: low 20/100 ms, mid 10/75 ms, high 2/50 ms (very fast on the highs).
```cpp
// per band, in dB domain
float over  = max(0, lvl_dB - T_hi);  float under = max(0, T_lo - lvl_dB);
float g_dB = -over*(1-1/Rdown) + under*(1-1/Rup);   // gains
g_dB = clamp(g_dB, -24, +24);
band *= db2lin(smooth(g_dB, atk, rel));
```
- Output makeup +3 to +9 dB; depth knob = mix of wet (parallel) 0.3-0.7 to keep the transients. Per band gain sliders: low +2 dB, mid -1 dB, high +4 dB typical "OTT" curve (the V-shaped curve).
- CPU: 6 LR filters (12 biquad sections) + 3 followers + 3 gain computers per sample = ~250-350 cycles/sample stereo = about 1.5% of a core at 48 kHz [K]. Run in stereo on the drum bus only, not per voice.
- Hard-drum use: smaller depth on the low band (kick punch kept) to avoid pumping; high band hits max.

Bus saturator: flavour 2 (Saturation) or 4 (Mid Drive) at 1-4x OS, drive 3-9 dB. Bus clipper: soft/hard blend at -1.5 dBFS, 4x OS. Limiter: look-ahead 1.5 ms, release 40 ms, ceiling -0.3 dBFS (true-peak aware needs 4x OS).
Parallel path: 50/50 dry/wet "NY" blend after the OTT.

## C4. Targets
Loudness [K, unmeasured on the rig; verify with a meter on a rendered loop, not by ear]:
- Per voice, post HARD: kick body -10 dBFS RMS short-term, peaks -1 dBFS; snare -14 RMS, peaks -3; hat -22, peaks -6.
- Drum bus out: -9 to -7 LUFS-S short term for "hard", peak -0.3 dBFS; compose 3-4 dB of headroom into the master for the synth bus.
- Gabber extreme: up to -5 LUFS-S, crest factor 5-6 dB (a flat-topped kick).
CPU on Pi 5 (A76 2.4 GHz, single audio core; estimates, no benchmark run) at 48 kHz, 128 block:
| Block | cycles/sample | % of one core |
|---|---|---|
| Voice core (osc + envs) x 8 voices | 8 * 120 | 4% |
| Per-voice HARD (transient + 2x OS saturator + clip + EQ) x 8 | 8 * 250 | 8% |
| Rolls/ratchets, Shaos, Grids logic | negligible | <0.5% |
| KS drum (1 voice) | ~60 | 0.3% |
| FM / ring mod (4 voices) | 4 * 100 | 1.6% |
| OTT multiband (stereo) | 300 | 1.5% |
| Bus saturator 4x OS + clipper 4x OS + limiter | 600 | 3% |
| Total, 8 voices full chain | ~3,300 | ~14% |
Rules for the live rig: never allocate in the callback; denormals off (FTZ/DAZ via fpcr on aarch64); fixed block 128; the CPU budget leaves more than 80% free for DEMIURGE's other engines. The memory-bandwidth lesson in the EMGOR memory index (agent memory bandwidth vs live audio) is the real risk, not these cycles: keep per-voice state small and in cache.

## C5. What to do next (order)
1. Faust prototype of the hard kick (3 layers + 2-stage pitch env + gabber chain) and the A7 roll-to-tone, compile with `faust -lang cpp -single -cn HardKick` on the Pi, bench offline with a CLI harness (no audio device use; the hard rule bans audio tests without Emory's permission).
2. Write own 5x5x(3 voices) node set; port Grids' interpolation (above) with level-as-velocity.
3. Hand-write the transient shaper + saturator + clipper in C++; Faust only for the OTT.
4. Re-read the Cycling '74 licence page directly (it 403'd) before using any RNBO export in a public repo.
