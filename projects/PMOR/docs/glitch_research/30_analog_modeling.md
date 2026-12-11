# 30 — Analog oscillator + filter modeling for a Pi 5 VA engine

Target: C++ synth core, Raspberry Pi 5 (Cortex-A76, 2.4 GHz nominal, 128-bit NEON, 2 ASIMD pipes), 48 kHz, 64-frame blocks.
Budget anchor: 1 sample frame = 20 833 ns per core; 1 block = 1.333 ms. At ~50% of one core and 16 voices that is ~650 ns per voice-sample for everything (2 osc + filter + VCA + env + FX share).

## Provenance rules used in this doc

- **[V]** = I fetched the primary text/source and read the cited part.
- **[S]** = secondary or search-result-level only (forum, blog, abstract page). Treat as a lead, not a fact.
- **[M]** = mine: derived or recommended by me, not in a source. Equations marked [M] were derived here and need a unit test before trust.
- **ns/sample numbers are ESTIMATES from op-count/latency reasoning (A76 ~0.42 ns/cycle). Nothing here was measured.** I did not run a benchmark: during research `uptime` showed load average 9.8 on this board (isolcpus=3 is the audio core), so numbers would have been noise and the run risked the live engine. A harness plan is at the end. Scalar numbers are latency-bound (feedback loops); 4-voice NEON lanes cost about the same latency, so the per-voice amortized figure is roughly scalar/3.5.

---

## 0. The five-line summary

1. Build one **ZDF/TPT core**: one-pole, SVF, and a 4-stage ladder with the Zavalishin instantaneous-gain solve. Almost every target filter is a voicing of these three plus one nonlinearity placement.
2. Nonlinearity placement is the character. Where the tanh sits (ladder input, per stage, feedback only, integrator input) is what separates Moog / Juno / MS-20 / 303 / SEM. Oversample 2x around any tanh; use ADAA only on memoryless shapers.
3. Oscillators: polyBLEP (2-pt and 4-pt) + BLAMP for corners; wavetable mips only for complex waves. Juno and Moog "character" is a waveshape + EQ job, not a different anti-alias scheme.
4. Per-voice slop = fixed random offsets (static) + slow bounded random drift. Not white jitter.
5. The BBD chorus rates and HPF steps found online disagree by source. Pick one table, make it data, tune by ear on the rig.

---

## 1. Shared math (verified)

### 1.1 ZDF / TPT one-pole lowpass [V: Zavalishin ch.3; same form in sst-filters `K35Filter.h doLpf`, stmlib `OnePole`]
```
g = tan(pi*fc/fs)          // prewarped, cutoff exact at fc
G = g/(1+g)                // instantaneous gain, 0<G<1
v = (x - s)*G
y = v + s
s = y + v                  // state update (trapezoid)
// instantaneous response: y = G*x + s*(1-G) = G*x + s/(1+g)
```
State is independent of g, so g may change every sample with no click or instability (Zavalishin; KR-106 doc says the same). Cost of `tanf` per sample is the real cost: use block-rate g with linear interpolation of g, or the stmlib `FREQUENCY_FAST` tan approximation (stmlib `OnePole::tan<>`, file `dsp/filter.h`, exact/accurate/fast/dirty variants) [V].

### 1.2 Cytomic / Simper SVF [V: Cytomic SvfLinearTrapOptimised2.pdf, nodal derivation read; coefficient forms standard and match stmlib `Svf`]
```
g = tan(pi*fc/fs);  k = 1/Q = 2 - 2*res
a1 = 1/(1 + g*(g+k));  a2 = g*a1;  a3 = g*a2
per sample:
  v3  = v0 - ic2eq
  v1  = a1*ic1eq + a2*v3          // bandpass
  v2  = ic2eq + a2*ic1eq + a3*v3  // lowpass
  ic1eq = 2*v1 - ic1eq;  ic2eq = 2*v2 - ic2eq
  LP=v2  BP=v1  HP=v0 - k*v1 - v2
  notch = LP+HP,  allpass = LP+HP-k*BP,  peak = LP-HP
```
stmlib's Svf (Mutable Instruments, MIT) is the same solve: `hp=(in - r*s1 - g*s1 - s2)*h; bp=g*hp+s1; s1=g*hp+bp; lp=g*bp+s2; s2=g*bp+lp; h=1/(1+r*g+g*g)` [V, raw file read].
Nonlinear SVF: Lazzarini+Timoney place tanh() waveshapers on the two integrator inputs (y=g^-1 tanh(g x)); this stays stable because tanh limits [V: Maynooth CMJ paper, comj_a_00599, eq.17 and Fig.11 read].

### 1.3 4-pole TPT ladder, zero-delay feedback [V: Zavalishin sec 5.3, eq 5.8]
Four identical TPT one-poles with instantaneous responses f_n(x) = G*x + o_n, o_n = s_n*(1-G). Chain: `y4 = G^4*u + S`, `S = G^3 o1 + G^2 o2 + G o3 + o4`. Negative feedback `u = x - k*y4` gives the closed form
```
u = (x - k*S) / (1 + k*G^4)        // linear, exact, no delay
```
- Self-oscillation at **k = 4** (each pole -45 deg at cutoff, |H|=(1/sqrt2)^4=1/4) [V, sec 5.2/5.3].
- Instantaneous loop gain is -k*G^4 with 0<G<1, so it never goes unstable for k >= -1 [V].
- Nonlinear: put the saturator at the first stage input and solve for u at the saturator input: `u = x - k*(G^4*tanh(u) + S)`. Zavalishin sec 6.6 approximations, in order of cost [V]:
  - linearize at zero (tanh u ~ u) = one Newton step from 0 (closed form above, then pass u through tanh and run the poles);
  - linearize at previous operating point: `tanh u ~ t0 + (u-u0)(1-t0^2)`, usually better, can be worse at high cutoff + high k + high level;
  - secant through origin and (u0,tanh u0): in between.
  - error grows with k*G^4; shrinks as fs grows (G monotone in wc*T) => oversampling helps this too.
  - full Newton–Raphson (sec 6.5): tanh' = 1 - tanh^2 is free; 2–3 iterations is the "exact" reference.
- Per-stage tanh (Huovilainen style, 4–5 tanh) needs a multinonlinear solve (sec 6.10) or the cheap predictive form Vital uses (below).

### 1.4 Why resonance loses bass [V: Zavalishin 5.2–5.4; Stinchcombe sec 2.3, Fig 13]
DC loop: H(0)=1/(1+k). k=4 gives 1/5 = **-14 dB** at DC (Stinchcombe measures "approximately -14 dB at the y-axis" for k=4). The poles at the resonant pair pull apart and the surface "sags" between them: a passband droop. Stinchcombe's field test: open the cutoff, feed a passband tone, raise resonance; a level drop means transistor-ladder or diode-ladder type (diode ladders droop too).
Fixes, all verified in source:
1. Boost input by (1+k) (Zavalishin 5.4; he boosts the input, not the output, for the same reason cutoff gains go before integrators).
2. Highpass in the feedback path (Zavalishin Fig 5.6/5.7): static-cutoff 1-pole HP kills resonance below its corner at any master cutoff. Warning from the same section: other filters in the feedback path move the 180-degree point and the self-oscillation k; a 1-pole LP in feedback can destabilize an otherwise stable filter.
3. Surge: `gComp = 0.5` (Huovilainen model, `in - resquad*(delay5 - gComp*in)`) and -0.5 in the 2010 variant [V: sst-filters VintageLadders.h].
4. Juno-6/IR3109 does it in hardware: BA662 OTA feeds back the output and raises the filter input level (Electric Druid). The Moog does not compensate; "loses bass" is the Moog sound. Make it a switch, default per voicing.

### 1.5 Saturators and tanh approximations
Zavalishin sec 6.2 lists [V]: `tanh`; `x/sqrt(1+x^2)`; parabolic `x(1-|x|/4)` for |x|<=2 (C1, three 2nd-derivative discontinuities); `x/(1+|x|)` (one discontinuity); `asinh` and `2x/(1+sqrt(1+|4x|))` as unbounded variants. 2nd-derivative discontinuities are audible as character; usually avoid except for speed.
Implementation choices on A76:
- **Pade [3/2]**: `x*(27+x^2)/(27+9*x^2)`, clamp |x|<=3 (output |y|<=1); this is KR-106's choice [V: kr106 DSP_ARCHITECTURE.md]. ~1 divide (or `vrecpe` + 1 Newton). Cheapest decent tanh; error grows beyond |x|~2.5, so clamp.
- Surge `fasttanhSSEclamped` (rational, SSE; port to NEON via simde or hand) [V: referenced in VintageLadders.h, body not read].
- LUT + linear interp: 1024 entries over [-8,8] cuts error vs Pade at the cost of a gather (NEON has no gather; scalar lookups kill 4-lane SIMD). Prefer Pade/rational in SIMD, LUT only for scalar paths. [M]
- Use `x*(1 - x^2/3)` cubic clip (Surge RK `clip`) only inside the RK model: it saturates hard at |x|=1.

### 1.6 Oversampling [V where noted]
- Huovilainen uses 2x (88.2 kHz) and notes oversampling is required because of the nonlinearity; 2x also moves the unit-delay phase error out of band [V: DAFx-04 paper, sec 4.1, 5.3].
- Parker/Zavalishin/Le Bivic Table 1: hard clipper, input gain 10: no AA needs 12x (529.2 kHz) for 46.7 dB SNR; with 1st-order ADAA rectangular kernel 4x gives 46.3 dB; triangular kernel 3x gives 46.6 dB [V]. tanh gain-5 example shows large reduction at 44.1 and 88.2 kHz [V].
- KR-106 runs its ladder at 2x with a 12-coefficient polyphase allpass half-band IIR (same coefficients as Laurent de Soras' HIIR) [V: kr106 doc]. IIR half-band: ~12 mult-add per direction per sample, nonlinear phase but fine inside a voice. Linear-phase FIR half-band (31 tap, polyphase) ~16 MAC per output; use only where phase matters (shared FX bus).
- Rule [M]: no OS for linear ZDF filters; 2x for any tanh at moderate drive; 4x for high-gain resonant self-oscillation or hard drive; ADAA only for memoryless waveshapers (folders, clippers), and it does not fix a nonlinearity inside a feedback loop unless using the delay-elimination form of Parker et al. sec 6.

---

## 2. FILTERS

Cost model: scalar ns on A76, then amortized per voice with 4 voices in NEON lanes. ESTIMATES.

### 2.1 Moog 4-pole transistor ladder
- **Character:** warm, bass droop at high Q, soft self-oscillation, strong input-level dependence ("warmth is determined by the input amplitude", Huovilainen).
- **Circuit:** four transistor-pair stages, each stage a differential pair + capacitor; resonance feedback to the input pair [V: Huovilainen sec 2; Stinchcombe sec 2].
- **Equations (Huovilainen) [V]:** per stage `dVc/dt = (Ictl/C)(tanh(Vin/2Vt) - tanh(Vc/2Vt))` (eq 10). Euler: `y_a(n)=y_a(n-1)+(2 Vt)·g·... ` in normalized form:
  ```
  g = 1 - exp(-2*pi*fc/fs)                       (eq 21, scaled impulse invariant)
  ya(n) = ya(n-1) + 2Vt*g*( tanh((x - 4r*yd(n-1))/2Vt) - Wa(n-1) )   eq 13/22
  yb(n) = yb(n-1) + 2Vt*g*( Wa(n) - Wb(n-1) )   ... yc, yd likewise (eq 14-16)
  Wk(n) = tanh(yk(n)/2Vt)                        eq 17: only 5 tanh/sample (state reuse)
  ```
  r in (0,1]; feedback factor is 4r. Unit delay in the feedback adds phase `4*pi*f/fs`-ish and detunes resonance; Huovilainen averages two successive output samples (half-sample delay) so total phase is ~180 deg at cutoff up to ~fs/4; at 2x OS tuning error <10% below 22 kHz of 88.2; a small residual table fixes the rest [V, sec 5.2–5.3, Fig 4–5].
- **References:** Huovilainen DAFx-04 [V]; Stilson&Smith ICMC 1996 (search only [S]); Stinchcombe 2008 [V] (large-signal derivation, accuracy section 2.4); D'Angelo&Välimäki "Generalized Moog Ladder" Part I (linear, N-pole, output mixing gives LP/BP/HP) [V: Aalto postprint read to abstract; Part II delay-free-loop method [S: abstract]]; Zavalishin ch.5 [V]; Danish/Bilbao/Ducceschi port-Hamiltonian non-iterative scheme (stable, cheaper than iterative) [V: abstract read].
- **Open-source implementations read [V]:**
  - Surge `Huov`: Huovilainen explicit, 2x OS, tanh scale 1/70, polynomial tuning fits `fcr`,`acr` (cubic in fc), `tune=(1-exp(-2*pi*f*fcr))/thermal`, half-sample averaging `delay5=(stage3+delay4)*0.5`. Reso clamp is cutoff-dependent (heuristic).
  - Surge `Huov2010`: no OS; one tanh before the chain, 4 one-poles (each a lightly smoothed 2-tap input then `omega` polynomial gain), resonance gain polynomial in omega; gain comp -0.5; drive 4.0.
  - Surge `RK`: Miller Puckette's Runge-Kutta ladder, 4x extra oversample, cubic clip, 4 derivative evals/step. Expensive, mostly a reference.
  - Vital `LadderFilter`: single `tanh(drive*in - res*filterState)` at the loop input where `filterState` is a prediction from each stage's "next saturated state" weighted by g1,g2,g3 (cheap approximate delay-free solve), stages with their own saturation; mode mixing by stage_scales_ [V: vital ladder_filter.cpp tick()]. GPLv3.
- **Recommended:** ZDF sec 1.3 with linearization-at-operating-point + optional per-stage tanh softening via Vital-style predicted states; 2x OS; HP-in-feedback option; outputs from all 4 taps for 6/12/18/24 dB (D'Angelo mixing, Surge `LP6..LP24`).
- **OS:** 2x. **Cost (est.):** ZDF linear 4-pole ~25 ns scalar; ZDF + 1 tanh (operating-point) ~45 ns; with 2x OS and HB filters ~95 ns scalar, ~28 ns/voice in NEON. Huovilainen explicit 2x ~110 ns scalar (stage chain depends on fresh previous stage; 5 tanh). Surge RK4x ~400–600 ns: do not ship.

### 2.2 Roland Juno-60/106 IR3109 OTA 4-pole
- **Character:** Moog-like pole structure but gentler: resonance is compensated, output saturation by clipping diodes, resonance softer and rounder.
- **Topology:** IR3109 = four OTA integrators in a row, 4-pole 24 dB/oct, **no on-chip resonance**; Juno-6 feeds back the output through a BA662 OTA and raises the filter input to offset the passband loss [S: Electric Druid article]. Clipping diodes limit self-oscillation level [S: search result]. (The IR3109 datasheet itself was not fetched.)
- **Model in the wild [V: KR-106 doc, a third-party plugin, not a measurement]:** 4 cascaded TPT one-poles; each stage solves `y = s + g*tanh(x - y)` with one Newton step from the linear TPT estimate; Pade tanh; `k = res*4.5`; input comp `comp = 1 + res^2*0.5`, `u=(in*comp - k*tanh(S))/(1+k*G)`; resonance tapers above 0.7 normalized frequency; 2x OS; adaptive thermal-noise injection to seed self-oscillation; cutoff law `log f` with env 0.73 / LFO 0.2 / key tracking. License of that repo was not checked.
- **Recommended:** the Moog ZDF engine (2.1) with the "Juno voicing": per-stage OTA tanh (one Newton step), input comp, resonance cap, noise-seeded oscillation. Per-voice cutoff +-5% (see 6.1).
- **Caveat [S]:** a KVR thread reports that earlier ZDF models of this topology still do not match hardware accurately; I did not verify the claim.
- **OS 2x. Cost est.:** ~80–110 ns scalar, ~30 ns/voice NEON.

### 2.3 Roland Jupiter-8
- IR3109 4-pole LP with a separate 1-pole/2-pole HPF section, 12/24 dB switch (tap 2 or 4) [S: Electric Druid lists Jupiter-8 among IR3109 users; the 12/24 switch and HPF are from my memory, [M], not verified]. Model = 2.2 with `tap2`/`tap4` selectable plus a TPT 1-pole HP before it. Jupiter-6 reportedly uses half an IR3109 for resonance control [S: Electric Druid]. No academic Jupiter-8 paper found.

### 2.4 Oberheim SEM 2-pole state-variable (and OB-X/OB-Xa)
- **Character:** open, vocal, 12 dB/oct, LP/BP/HP with a notch by summing LP+HP; LP→notch→HP via a single morph knob.
- **Topology [S]:** state-variable, OTA-integrators (a Georgia Tech course page says OTAs replace the resistors in the variable-gain integrators); notch = LP+HP without inverter [S: sound-au.com, Studio Electronics page]. OB-Xa 2-pole mode built from CEM3320 per an arXiv SVF paper; the 4-pole LP uses CEM3320 too, chip counts conflict across sources (8 vs 16 per OB-Xa) [S].
- **Implementation [V]:** `OBXDFilter.h` (from OB-Xd): 2-pole TPT with Newton-Raphson ZDF, `multimode` 0..1 crossfade (notch at 0.5), "diodePairResistanceApprox" polynomial for a slightly mismatched diode pair in the feedback term, atan damping on first stage state in the 4-pole path; 4-pole taps morph/LP6..LP24; Xpander modes (Oberheim Xpander multi-tap).
- **Recommended:** Cytomic SVF (1.2) with a morph mixer and a gentle `tanh` on the BP integrator input (Lazzarini placement). Add OB-Xd-style diode asymmetry later if the A/B says so.
- **OS:** none at low drive, 2x with drive. **Cost est.:** SVF linear ~7 ns scalar; nonlinear SVF 2x ~35 ns; OB-Xd-style Newton ~45 ns.

### 2.5 Sequential Prophet-5 SSM2040 / CEM3320
- Rev 1/2 used SSM2040, Rev 3 used CEM3320 (five chips) [S: presetpatch article, sdiy wiki results]. Both are OTA 4-pole lowpass chips with on-chip resonance (CEM3320 "on-chip voltage controllable resonance" per Curtis page snippet) [S]. No circuit-level derivation fetched. The IR3109 note applies: the SSM2040 "similarly didn't have any on-chip resonance control" per Electric Druid [S], which conflicts with the CEM3320 statement for the later chip; they are different parts.
- **Recommended:** same ladder core as 2.2 with a different voicing set: resonance law, passband compensation 0 (likely loses bass), tanh drive. No evidence to separate voicings beyond ear-tuning; this is a **"by playing, not debating"** item.
- **OS 2x; cost as 2.2.**

### 2.6 Korg MS-20 Sallen-Key (both versions)
- **Character:** aggressive, "screaming" resonance, unstable-feeling self-oscillation, two filters in series (HP then LP, both 12 dB), 1978 (original Korg-35, rev 1) vs 1980 later (rev 2, different resonance-clipping behaviour). **I did not find a primary-source description of the two revisions' circuit differences.** [unverified]
- **Topology [V]:** Korg35 = 2-pole Sallen-Key (transposed forms possible), OTA-based per Danish et al. [V abstract]. Zavalishin sec 5.8 covers SK and transposed SK as 2-pole ladder variants; linear TPT SK solution included; nonlinear versions "are important" because of their nonlinear forms [V text read]. Huovilainen's MS-20 nonlinear model exists as an MSc thesis (Aalto 2010, "Design of a scalable polyphony-MIDI synthesizer for a low cost DSP"), cited in Pekonen et al. [V reference line]; I did not retrieve the thesis.
- **Implementation [V]:** Surge `K35Filter.h` (from Odin 2): Pirkle-style TPT, LP and HP variants. Coefficients: `g=tan(pi f/fs)`, `G=g/(1+g)`, `k=reso*1.96` clamped [0.01,1.96]; `alpha = 1/(1 - k*G + k*G^2)`; LP: `y1=LP1(x); s35 = lb*z_lp2 + hb*z_hp1 (lb=(k-k*G)/(1+g), hb=-1/(1+g)); u=alpha*(y1+s35); u=tanh(sat*u) blended; y = k*LP2(u); HP1 update from y; out=y/k`. One tanh, in the feedback junction.
- Also see WDF Sallen-Key analysis (Verasani/Bernardini/Sarti) [V: PDF fetched, abstract/intro read] and Danish port-Hamiltonian Korg35 scheme [V abstract]; Rest "Korg MS-50 diode bridge WDF model" DAFx17 [S].
- **Recommended:** Surge-style K35 core + selectable tanh placement (feedback junction vs input) to get both revisions; k to 1.96; 2x OS at high sat; HP+LP in series. **Cost est.:** ~35 ns scalar linear+tanh; 2x OS ~85 ns scalar.

### 2.7 TB-303 diode ladder
- **Character:** 18 dB-ish squelch (4 poles but one stage works as half, resonance lowers apparent slope), bass droop, snappy resonance.
- **Topology [V: Stinchcombe sec 3.1]:** the TB-303 core is the diode-ladder family with **one** diode (it is a transistor, analytically equivalent) on top and the bottom capacitor **halved**. EMS = three diodes, equal caps (the A-102 differs, bottom cap halved). Later EMS and Roland 100 are **five-pole** (with a 100 ohm resistor adding a transfer-function zero, sec 3.6). Passband droop with resonance applies to diode ladders as well.
- **Zavalishin sec 5.10 [V]:** ODE `y1'=wc((x+y2)-y1); y2'=wc((y1+y3)/2 - y2); y3'=wc((y2+y4)/2-y3); y4'=wc(y3/2-y4)`; transfer `1/T4(s+1)` with 4th-order Chebyshev denominator; **real poles at -1 +- 1/2 +- sqrt2/2 style locations, all on (-2,0)**; self-oscillation at **k = 17** [V: "occurs at k = 17"]. In the linear case the whole thing can be replaced by four serial 1-poles with those pole cutoffs (his sec 8.2).
- **Implementation [V]:** Surge `DiodeLadder.h` (from Odin 2): TPT with per-stage coefficients `G4=0.5g/(1+g); G3=0.5g/(1+g-0.5g*G4); G2 =0.5g/(1+g-0.5g*G3); G1=g/(1+g-g*G2)`, `gamma=G4G3G2G1`, `k<=16`, comp `(1+0.3k)*in`, `u=(comp - k*sigma)/(1+k*gamma)`; outputs 6/12/18/24 dB taps. **It is linear (no tanh)**; add a tanh at `u` for the 303 voicing. The per-sample `reci()` calls are avoidable with block-rate coefficients.
- **Recommended:** Zavalishin 5.10 structure with Stinchcombe diode count + bottom-cap ratio as parameters; tanh at u; 2x OS. 303 envelope has its own click and accent circuit, not filter work.
- **Cost est.:** ~45 ns scalar linear, ~120 ns scalar with tanh + 2x OS.

### 2.8 EMS (VCS3 / Synthi) diode
- Same family, three-diode, equal caps (above) [V: Stinchcombe]. Civolani&Fontana DAFx-08 "nonlinear digital model of the EMS VCS3 VCF": large-signal ODE model [S: abstract search result; core.ac.uk PDF did not download]. Use 2.7 with d=3, equal caps, optional 5-pole variant. Resonance and drive law untested.

### 2.9 Yamaha CS-80 IG00156
- **No formal analysis found.** Forum-level: two 2-pole sections per VCF, one HPF and one LPF each 12 dB, independent resonances (MOTM-480 clone = two SVFs in series); the IG00156 chip has sharper resonance than IG00155 [S: synth-diy archive, ss30m blog]. Model = two Cytomic SVFs in series, independent cutoff/res, light tanh. Treat as a placeholder. **Do not claim accuracy.**

### 2.10 Steiner-Parker
- Lazzarini+Timoney (Maynooth) give the topology: multimode 2-pole with **three inputs** (LP/BP/HP gains) and **one output**; three parallel FIR sections in the linear digital version (Csound `spf` opcode implements the linear one) [V: PDF read]. Nonlinear version: tanh at the OTA-saturation positions identified from the analog circuit (Fig 11, eq 17) [V]. Linear/nonlinear designs: place `tanh` on yhp and ybp integrator inputs. Implement as SVF + 3-input mixer (+ cheap tanh).
- **OS:** 2x under drive. **Cost est.:** ~45 ns scalar.

### 2.11 Polivoks
- **No primary-source model found** in this pass (DAFx and general searches returned Wasp/VCS3/Korg35/MS-50 only). Circuit facts from memory [M]: 2-pole SVF-like with OTA-type elements, strong nonlinearity and asymmetry. Do not build until someone supplies a schematic or a paper. The Köper Wasp method below is the template.

### 2.12 EDP Wasp (included because it's the best published OTA/CMOS template)
- DAFx-22 (Köper, Holters, Esqueda, Parker) [V: full PDF read for structure]: 2nd-order SVF with OTA cutoff cells and CMOS inverters as op-amps on a unipolar +5 V supply; white-box circuit simulation with extended OTA models (rail-bounded OTA with `tanh(gamma_H(vout - dv_H))` terms, eq 38/39) and PyTorch parameter fitting; a "simple OTA" model without output bounding misses dynamics that the "rail OTA" model captures (Fig 10/11).
- Cytomic ships a VCV "Wasp" module using a non-linear SVF with OTA stages and CMOS buffers (high-detail mode) [S: VCV page snippet]. CPU numbers: not in the paper.
- **Recommended:** later-phase; nonlinear state-space solver + Newton. **Cost est.:** 200–600 ns scalar. Not for 16 voices unless made block-rate.

### 2.13 Buchla 292 lowpass gate (vactrol)
- **Character:** gentle roll-off, attenuates as it filters (VCA+LPF coupled), vactrol is fast on rise, slow on fall; a struck-object envelope from a short pulse [V: Parker/D'Angelo DAFx-13 intro].
- **Audio path [V]:** passive/active 2-pole network with Rf = vactrol resistance (PerkinElmer VTL5C3/2); modes Both/VCA/Lowpass.
- **Control path [V]:** input shelving filter -> log-amp-ish stage with zener -> LED current If (Shockley diode, IS=2.7551 nA, n=3.9696, VT=26 mV; Lambert-W approximated by a piecewise-cubic spline, xi=600, k=(146.8, 0.492, 4.167e-4, 7.391e-9)) -> `Rf = A*If^-1.4 + B`, A=3.464, B=1136.212 ohm (the sign of the exponent was lost in text extraction; check the paper) with If clamped to 10 uA..40 mA -> vactrol memory.
- **Vactrol memory [V]:** one-integrator lowpass whose response time switches by sign of input derivative: **~12 ms rising, ~250 ms falling**, and speeds up at higher output (datasheet effect). This heuristic is the part to copy.
- **Recommended:** vactrol-lag state + `Rf = A*If^-1.4 + B` mapping + ZDF 2-pole (SVF with Rf-driven g) + tanh on audio. **OS** 2x. **Cost est.:** ~70–100 ns scalar.

### 2.14 Formant / comb
- Comb [M, standard DSP]: feedback delay line with fractional delay (4-pt Lagrange/Hermite or allpass-Thiran for tuned combs), 1-pole damping in the loop (ZDF LP), feedforward/feedback mix; per-voice delay ~ 1/f. Cost ~15 ns + memory.
- Formant [M]: 3–5 parallel Cytomic SVF bandpasses with vowel formant tables (F1..F5, bandwidths, amplitudes) interpolated by morph; or Zavalishin's SVF-bank. Cost = N x 7 ns.
- Surge/Vital both have comb and formant filters (Vital: `comb_filter`, `formant_filter` in `src/synthesis/filters/`) but I did not read them.

### 2.15 Method comparison

| Method | Strengths | Weakness | Use here |
|---|---|---|---|
| TPT/ZDF + linearized nonlinearity (Zavalishin) | cheap, stable, parameter-modulation-safe, topology-preserving | 1–2 nonlinearities approximated; error grows with k*G^4 | **default**: ladder, SVF, K35, diode |
| Explicit Euler + OS (Huovilainen) | each stage tanh, trivial code | 2x OS needed, tuning/phase fixes, resonance detune | reference + "Moog character" A/B |
| Newton-Raphson ZDF | exact for 1–2 nonlinearities | per-sample iteration; branchy | OBXD-style 2-pole; fallback near edge cases |
| Wave digital filters (chowdsp_wdf, BSD-3, C++14, diode via Wright-omega, R-type adaptors need a matrix multiply [V]) | physical parameters, passive networks, one nonlinear root | multiple nonlinearities (OTA ladder) need R-type/multi-port solvers; SK WDF paper exists [V] | Buchla LPG, passive tone stacks; not ladder |
| Nodal DK / nonlinear state space (Wasp paper white-box) | any circuit, accurate | Newton per sample, matrix ops, tuning to schematic | Wasp, Polivoks, anything with CMOS/OTA detail |
| Port-Hamiltonian discrete gradient (Danish/Bilbao/Ducceschi) | zero-input stable, non-iterative, cheaper than iterative [V abstract] | research code, not packaged | worth reading for Korg35/Moog |
| Neural black box (LSTM/TCN/SSM) | captures what is not in the schematic | LPF "no tested model emulated it effectively" in Simionato&Fasciani comparison [V abstract]; time-varying conditioning gives noise artifacts (DAFx26 paper, [S]); cost ~0.4 µs/sample at 32-hidden LSTM [M est.] | **no**, until the white-box set is done; maybe for amp/FX |

### 2.16 Open-source reference matrix (what to read, license)

| Project | What | License | Verified |
|---|---|---|---|
| surge-synthesizer/sst-filters | VintageLadders (Huov, Huov2010, RK), K35, DiodeLadder, OBXD, CytomicSVF, CutoffWarp, TriPole; header-only, raw SSE | **GPLv3** | files read |
| Mutable stmlib `dsp/filter.h` | OnePole, Svf (ZDF), tan approximations | MIT | read |
| Vital | Ladder (above), diode, "dirty", comb, formant, phaser filters | **GPLv3** (non-GPL by contacting licensing@vital.audio) | ladder read |
| chowdsp_utils | SVF, ARP 1047, Werner filter, ADAA clippers + tanh, Buchla 259-style folder; per-module licenses (filters/waveshapers/oscillators GPLv3; math, simd BSD) | mixed | README read |
| chowdsp_wdf | WDF library | BSD-3-Clause | README read |
| KR-106 (kayrockscreenprinting/ultramaster_kr106) | Juno-106 full voice model | not checked | doc read |
| Raffel BBD model | echo.cpp (STK), BBDfilter.m | not checked | abstract page |
| Cytomic notes | SVF derivation, free | n/a | read |

**Licensing:** GPLv3 code (Surge, Vital, chowdsp filters) cannot be ported verbatim into a non-GPL tree. EMGOR's work is open source by default, so license-compatibility is his call; copy ideas, formulas, and constants from papers, not code, unless the PMOR tree is GPLv3.

---

## 3. OSCILLATORS

### 3.1 Anti-aliasing methods

| Method | What | Cost (est., ns/sample scalar) | Notes |
|---|---|---|---|
| Naive saw + OS | 4–8x OS + decimator | 30–100 | wasteful |
| **PolyBLEP, 2-point** | correct 2 samples across each step | 2–4 | Table I N=1 Lagrange/B-spline; sawtooth residual `2d - d^2 - 1` scaled by jump [V] |
| **PolyBLEP, 4-point** | 4 samples, N=3 Lagrange (Table III) or 3rd-order B-spline | 6–9 | Välimäki/Pekonen/Nam JASA 2012: integrated 3rd-order B-spline gives "perceptually aliasing-free sawtooth up to f0 = 7.8 kHz at 44.1 kHz" [V] |
| minBLEP | table-based minimum-phase BLEP, overlap-add buffer | 10–20 | Brandt ICMC 2001 "Hard sync without aliasing" [S: citation; PDF not fetched]; DC offset/frequency-dependent DC issue noted in a competing patent [S] |
| BLAMP | corrections for slope discontinuities (triangle, clip, rectify) | 3–6 | Esqueda/Välimäki/Bilbao DAFx-16: up to 50 dB less aliasing, +20 dB SNR vs oversampling [V abstract]; derivation below [M] |
| DPW / PTR / FD filters | differentiated polynomial waveforms; 4–5 muls | 3–5 | Nam et al TASLP 2010 low-order fractional delay: "DPW and DPW-2X: several mult+adds per sample" [V] |
| Wavetable mip + interp | prefilter bandlimited tables per octave | 4–6 (linear), 10 (Hermite) | for complex/non-geometric waves |
| ADAA (1st/2nd order) | antiderivative of the nonlinearity | 10–40 (tanh needs log-cosh) | only for memoryless shapers (folders, clippers); Parker/Zavalishin/Le Bivic [V], Bilbao/Esqueda/Parker/Välimäki SPL 2017 [S abstract] |

Notes:
- 2-point polyBLEP (verify by test): with t in [0,1) and dt=f/fs: `if t<dt: x=t/dt; r=2x-x*x-1; elif t>1-dt: x=(t-1)/dt; r=x*x+2x+1; else 0`. The residual for a unit-height step is `-(1-x)^2` after and `(x+1)^2` before; for a saw with a jump of -2 at the wrap, subtract `r` (sign depends on your saw direction). Matches JASA Table I (`-d^2/2 + d - 1/2` times 2) [V relation, code is [M]].
- BLAMP residual (2-point) **derived here by integrating the above, unverified**: before corner (x in [-1,0)): `dt*(x+1)^3/3`, after (x in [0,1)): `dt*(1-x)^3/3`, times the slope change. Unit-test against a long reference (4x OS) before use.
- Aliasing audibility: polyBLEP 2-pt is audible above ~2–3 kHz fundamentals at 48 kHz with bright filters; 4-pt is "perceptually clean" to ~7–8 kHz fundamentals (JASA [V]). Low notes with the filter open are the common case on a synth, so 2-pt + 2x OS filter is usually acceptable; use 4-pt for the upper range or for unison.
- The BLEP corrections must be applied **before** the filter (so the filter sees the intended corrected step); keep them in the oscillator.

### 3.2 Juno DCO (saw + pulse + sub, PWM)
Facts [V: blog.thea.codes "The Design of the Roland Juno oscillators", read]:
- Core is an op-amp **integrator** charging a capacitor from a DAC-set current; a transistor discharges it each period via a differentiator on the clock edge. Juno-106: 200 kΩ × 1 nF integrator (max ~5 kHz), reset transistor on ~5.3 µs (about 1.35% of the 5 kHz period), NPN reset and **rising** ramp; Juno-6/60: PNP, **falling** edge, positive input.
- Pitch is set by CPU-programmed timers; Juno-106 uses 8 MHz crystal timers; **frequency only changes at the end of each cycle** [S: Atosynth blog result] (so there is no analog FM drift; pitch is digital-stable, ~quantized per period).
- Sub: D flip-flop /2. Pulse: comparator on the ramp against the PWM level. Amplitude compensation via DAC and switched integrator resistor (100k/200k/399k) so level is roughly constant across notes.
- Reset not instantaneous: the capacitor leaves ~9% of its voltage if the transistor alone discharges; op-amp and DAC speed it up. Low frequencies can clip the op-amp.
Plugin-level characterization (third-party, **not measurements**) [V: KR-106 doc]: ramp curvature `pos*(1 + 0.15*(1-pos))`, discharge undershoot blip amp 0.1 decaying 0.5/sample, pulse width compensated for curvature `effPW = pw/(1+0.15(1-pw))`, sub filtered by a passive RC (~4.2 kHz), noise LCG with ~8 kHz tilt, mix `saw*0.5 + pulse*0.5 + sub*0.67 + noise`; switch gain ramps 1/64 per sample; PWM range [0.52,0.98].
**Recommended:** phase accumulator + polyBLEP (both edges of the pulse) + curvature shaping applied as a mild nonlinearity (cheap polynomial) + sub flip-flop with BLEP + RC. PolyBLEP on a curved ramp is slightly wrong (jump magnitude depends on position); apply the curvature after BLEP or accept it. **OS:** none. **Cost est.:** ~18 ns scalar per voice for saw+pulse+sub.

### 3.3 Moog VCO character
[V: Pekonen/Lazzarini/Timoney/Kleimola/Välimäki, EURASIP JASP 2011, read intro/model sections] Minimoog Voyager oscillator recorded at the module output (16-bit, 44.1 kHz). The waveform is not a ramp: older ad-hoc model = scaled/shifted quarter of a sine starting at -1 and reset on reaching +1 (model from earlier Välimäki work), which aliases like trivial sampling unless corrected. Two f0-dependent models:
1. **Phase-distortion** (PD) synthesis, one parameter P fitted per f0 (polynomial/table fit across 86 Hz–8.3 kHz). Earlier model = special case with `phi_mod(t) = -7*pi*t/4 + Delta(t)`.
2. **Post-EQ**: a first-order IIR (gain g, zero b, pole a, polynomial in f0) applied to a 4th-order B-spline BLEP saw to match the analog spectrum. "Best match = PD model and post-equalised 4th-order B-spline BLEP sawtooth."
Recommendation: build polyBLEP saw (3.1) + the post-EQ 1-pole/1-zero with coefficients vs f0 (fit your own from a Minimoog recording or from the paper's polynomial fits). The "Moog VCO" is mostly the post-EQ tilt + gentle rounding; it is cheap. **Cost +5 ns.** Oscillator drift and the filter/oscillator interactions matter more audibly than waveshape.

### 3.4 Hard sync, soft sync
- Hard sync: master phase wrap resets the slave phase; the slave's value jumps by `(value_before - value_after)` at the fractional sample of the reset; apply BLEP at that fractional time with the jump magnitude and BLAMP for the slope change (Brandt minBLEP [S citation]). With polyBLEP: compute `frac = master_phase_after_wrap / master_inc` to get sub-sample time, evaluate slave waveform before and after, add scaled residual at that time. Two-edge cases (reset and slave wrap in the same sample) need ordering. Cost +4–6 ns. Verified references: Brandt ICMC 2001 (citation only), NI "sine sync" paper (URL 404 on my try). **Implementation detail is [M].**
- Soft sync: master wrap reverses the slave's direction (or retunes) rather than resetting; discontinuity is in the slope; use BLAMP. [M]

### 3.5 Through-zero FM
- Phase accumulator with a **signed** increment (carrier + modulation); direction reverses when instantaneous frequency <0. polyBLEP/minBLEP must use `|dt|` and treat the step sign by travel direction; BLAMP at the direction reversal for ramp/triangle. [M]
- Forum evidence (VCV Rack) that oversampling + first-order ADAA on the waveshaper gave the cleanest TZFM result at low CPU [S]; no paper found for polyBLEP with negative phase increments, so this is a unit-test-driven item.
- Recommended: linear TZFM in the phase accumulator at 2x OS for sine/triangle; analog-style saw TZFM at 2x OS with 4-pt polyBLEP; limit modulation index so |inc| < 0.4 of Nyquist per OS rate.

### 3.6 Drift, slop, per-voice variance
- **Static per-voice variance (component tolerance):** fixed random offsets from a deterministic seed per voice (so one "unit" sounds consistent). KR-106 values for its Juno-106 emulation [V, third-party choices]: VCF cutoff ±5%, pitch ±3 cents, envelope timing ±8%, VCA gain ±0.5 dB. Argument for modeling fixed offsets rather than re-randomizing (Sequential "Vintage Knob") [S: PresetPatch article].
- **Dynamic drift:** anecdotal accounts: direction-biased with temperature, shared vs independent per oscillator disputed; "~10 cents over 30 minutes" (KVR post); Behringer Deepmind approach = pick random target around pitch and slew to it; one patent describes a deterministic per-voice warm-up from an initial deviation to a target over a set time [S, all forum/patent-level; no measured spectrum/1/f data found].
- **Recommended model [M]:** per voice `drift = shared_thermal + own`, each an Ornstein-Uhlenbeck process: `x += (-x/tau)*dt + sigma*sqrt(dt)*randn`, tau 5–60 s, sigma set so std ≈ 1–3 cents (VCO) and ≈ 1–2% (filter cutoff); `shared_thermal` has tau ~ minutes. Update at control rate (e.g. every 32 samples) and linearly interpolate; cost negligible. For Juno-like DCO emulation keep drift ~0 (digital timing) and put the slop into the analog parts: filter cutoff, envelope timing, VCA gain.

---

## 4. OTHER

### 4.1 Juno BBD chorus (I, II, I+II)
- **Hardware [S: florian-anwander.de, KVR, groups.io]:** Juno-60 = two MN3009 256-stage BBDs (+ MN3101 clock) in two identical circuits, one triangle LFO, inverted for the right channel; mono-to-stereo. Delay formula for a two-phase BBD: `t = N/(2*f_clk)` [M, textbook].
- **Measured values [S: pendragon-andyh/Juno60 Chorus README, read]:** from recordings (Sonic Visualizer; a Python tool by jpcima): I = **0.513 Hz**, II = **0.863 Hz**, I+II = **9.75 Hz** (author counted 34 cycles in 3.49 s); delay min/max 1.66 ms / 5.35 ms for I and II, **3.3 ms / 3.7 ms** for I+II; effective BBD sampling ~70 kHz; right-channel modulation inverted; I and II stereo, I+II mono; 12 dB pre-BBD lowpass per a KVR claim; no compander seen in the schematics.
- **Conflicting data [S]:** Juno-60 service notes 0.5, 0.83, ~1 Hz (author suspects "1 Hz" is a typo for 10 Hz); Juno-6 service notes 0.4, 0.67, 8.06 Hz; Anwander gives ~1 Hz sine-like at 8% depth for I+II. **I+II rate is disputed.**
- **KR-106 [V third-party]:** center 3.5 ms, mode I ±0.5 ms at 0.513 Hz, II ±1.1 ms at 0.863 Hz, I+II both; 4-pt Hermite BBD interpolation; pre/post 15 kHz LP; BBD bandwidth LP at `256/(4*delay)`; charge saturation above ±0.7; `1.2*(0.4*dry + 0.6*wet)`.
- **BBD modeling paper:** Raffel & Smith DAFx-10 "Practical modeling of bucket-brigade device circuits" [S: page abstracts; PDF not fetched; DAFx PDF URL 404]: model each element (anti-alias and reconstruction filters, clock, companding), software at colinraffel.com/software/bbdmodeling (echo.cpp for STK, BBDfilter.m for filter coefficients) [V: page read]. Holters/Parker DAFx-18 combined BBD + I/O filter model [S: title only].
- **Recommended:** time-varying delay with 4-pt Hermite, LP pre and post (switch to a proper Raffel filter order if the pre-echo darkness is not right), triangle LFO with inverted right channel, delay data in a table (below), noise floor + soft charge saturation. Do not simulate clock-by-clock charge transfer. **Cost est.:** ~100 ns per stereo sample (global, not per voice).

| Mode | LFO Hz (pendragon / alt) | Delay ms |
|---|---|---|
| I | 0.513 / 0.5 | 1.66–5.35 |
| II | 0.863 / 0.8 | 1.66–5.35 |
| I+II | 9.75 / ~1 or ~8–10 | 3.3–3.7 |

### 4.2 VCAs and OTA saturation
- OTA differential pair: `Iout = Ibias*tanh(Vdiff/2Vt)`; Moog differential pair equation `I1 - I2 = I tanh(...)` [V: Huovilainen eq 1]. As a VCA: `y = tanh(drive*x) * gain`, drive low (0.5–2) unless a deliberate VCA-distortion mode. Juno-6 VCA = BA662 OTA [S: KR-106 doc; Electric Druid]. For clean VCAs, no OS; at drive >2, use 2x or ADAA.
- Per-voice gain ±0.5 dB tolerance (above).

### 4.3 Envelope curves
- **RC charge:** `V(t)=Vmax(1-e^{-t/RC})`; exponential rise toward a target above the comparator threshold gives a rounded onset. Attack time to reach 1.0 when aimed at target T: `t = tau*ln(T/(T-1))`; T=1.5 gives `t = tau*ln 3 = 1.0986 tau` [M, derived].
- **Juno-106 [V: KR-106 doc, author model]:** linear attack (overshoots ~2–3% at fast settings), exponential decay and release, sustain tracked smoothly; time constants set to reach -60 dB at the knob time.
- **Juno-6/60 [V: KR-106 doc]:** attack `env += (1.5 - env)*coeff` (RC toward 1.5, comparator at 1.0, IR3R01 chip) so attack starts fast and decelerates; separate time LUTs; ±8% per-voice timing.
- **Minimoog [S: KVR, ebolatone blog]:** "overshooting" envelope: RC attack can exceed nominal maximum; minimum attack ~1 ms; retrigger stacking from capacitor lag. Moog ADSR is RC-exponential in all three slopes, decay/release share a time law. Unverified in detail.
- **Recommended:** one envelope class with per-segment curve: `linear | RC-toward-target(T)`, decay/release as `y += (target - y)*(1-exp(-1/(tau fs)))` with `tau` from a time-to-60dB mapping; rates as data per synth; interpolate between samples at control rate with 64-sample block and 1-pole smoothing to avoid steps.

### 4.4 Noise
- White: LCG/xorshift per voice (KR-106 uses an LCG with a spectral-tilt LP ~8 kHz coeff 0.7 to approximate Juno's pinkish source) [V third-party]. Actual Juno source: reverse-biased transistor junction noise [M, general knowledge]. Pink: Voss-McCartney or Paul Kellet 3-pole filter [M]. Cost ~2 ns. Use noise to seed filter self-oscillation (KR-106 adaptive 1e-3/(1+energy*1000)) and for thermal drift inputs.

### 4.5 Juno-106 high-pass filter steps
- **4-position switch, labeled 0/1/2/3** [S: Sweetwater/Roland spec lists]. Plugin-level values [V third-party KR-106]: 0 = low-shelf boost +10 dB below 150 Hz; 1 = flat; 2 = 1-pole HP 240 Hz; 3 = 1-pole HP 720 Hz. **I could not verify these against the service manual** (not fetched). Treat as defaults and tune by measurement on the real unit if available. Implementation: TPT 1-pole HP; shelf = `x + 3.16*LP(150)`-ish [M]. Cost ~4 ns, applied to the voice sum.

---

## 5. ns/sample estimate table (A76 @ 2.4 GHz, ESTIMATES, unmeasured)

Scalar = single voice. Lane = per-voice with 4 voices in NEON lanes (latency shared). OS cost includes two half-band filters.

| Block | OS | Scalar ns | ~Lane ns | Note |
|---|---|---|---|---|
| ZDF 1-pole | – | 3–5 | 1 | |
| Cytomic SVF linear | – | 6–8 | 2 | tan at block rate |
| SVF nonlinear (2 tanh) | 2x | 35–45 | 12 | |
| Moog ZDF linear | – | 20–25 | 7 | |
| Moog ZDF + tanh (operating point) | 2x | 90–110 | 28 | recommended |
| Huovilainen explicit | 2x | 100–120 | 32 | 5 tanh |
| Surge RK4 | 4x | 400–600 | 150 | reference only |
| IR3109/Juno voicing | 2x | 90–120 | 32 | per-stage Newton |
| K35 (MS-20) + tanh | 1x/2x | 30/85 | 10/25 | |
| Diode ladder linear / +tanh | 1x/2x | 45/120 | 14/35 | |
| OB-Xd 2-pole Newton | – | 40–50 | 14 | |
| Steiner SVF nl | 2x | 45 | 14 | |
| Wasp nonlinear state-space | 1x–2x | 200–600 | 80–150 | |
| Buchla LPG (vactrol+SVF+tanh) | 2x | 70–100 | 25 | |
| Comb (frac delay + damp) | – | 15 | 5 | |
| Formant (5 BP) | – | 35 | 10 | |
| Neural LSTM H=32 | – | ~440 | ~120 | 4.6k MAC, ~9k FLOP; 16 voices ≈ 7 µs/sample |
| PolyBLEP saw (2-pt / 4-pt) | – | 3 / 8 | 1.2 / 3 | |
| Juno DCO (saw+pulse+sub+noise) | – | 18 | 6 | |
| Moog VCO (4-pt + post EQ) | – | 14 | 5 | |
| Hard sync (+) | – | +5 | – | |
| Wavetable mip linear / Hermite | – | 5 / 10 | 2 / 4 | |
| ADAA tanh (1st order) | – | 25–40 | – | log-cosh |
| BBD chorus stereo (global) | – | ~100 | – | per frame, not per voice |
| Drift OU (control rate) | – | <1 | – | |

Example voice (Juno): 2x DCO (36) + Moog-ladder IR3109 2x (100) + VCA/env (10) = ~150 ns scalar; 16 voices scalar = 2.4 µs/sample = 12% of a core; NEON 4-lane grouping drops it to ~4%. The budget is comfortable; the risk is per-voice branchiness and denormals (set FTZ/DAZ in FPCR, or bias filter states).

### Benchmark harness plan (do before committing to any number)
1. Single TU, `-O3 -mcpu=cortex-a76 -fno-math-errno`, pin to a non-isolated core, `nice 19`, ask EMGOR first (the audio core is `isolcpus=3`; avoid core 3).
2. 64-frame blocks, 1e6 blocks, input = white noise at -12 dBFS + sweeping cutoff + resonance ramp, measure cycles via `cntvct_el0`/`clock_gettime`.
3. Report ns/sample + max over denormal-prone tails; run each model scalar and NEON-4.
4. Do this when the board is quiet; `uptime` load >1 invalidates the run.

---

## 6. VA CORE SPEC

### Build order
**Filters (phase 1)**
1. `Svf` (Cytomic TPT) — covers SEM 2-pole, CS-80 (x2), Steiner (3-input), formant bank, notch/peak/allpass; optional tanh at integrator inputs.
2. `LadderZdf` — Zavalishin ZDF 4-pole, nonlinear via operating-point linearization, taps for 6/12/18/24, HP-feedback + input-boost for bass loss; **voicings**: Moog (no comp), Juno/IR3109 (per-stage Newton, `1+0.5res^2` comp, res cap), Prophet (TBD by ear).
3. `DiodeLadderZdf` — Zavalishin sec 5.10 / Surge structure, params: diode count + bottom-cap ratio (303, EMS), tanh at u, k to 17.
4. `K35Zdf` — Pirkle/Odin form (MS-20 LP/HP), k<=1.96, tanh placement selectable.
5. `Comb` + formant (parallel SVF).
Reference implementation (test-only, not shipped): Huovilainen explicit 2x, to A/B the ZDF ladder against the paper.

**Filters (phase 2):** Buchla LPG (vactrol heuristic + SVF), Steiner nonlinear mixer, Wasp (Köper), EMS 5-pole with zero, Polivoks (needs source), neural (experimental).

**Oscillators (phase 1)**
1. `PhaseOsc` (uint32 or double phase, fractional-sample reset times).
2. `PolyBlepSaw/Pulse` 2-pt and 4-pt selectable by pitch; sub flip-flop with BLEP; BLAMP triangle.
3. `JunoDco` voicing: curvature + blip + pulse comparator + sub RC + noise.
4. `MoogVco` voicing: Pekonen post-EQ on 4-pt BLEP saw.
5. Hard sync via BLEP + BLAMP; TZFM at 2x OS.
6. `DriftSlop` (static per-voice offsets + OU drift).

**Oscillators (phase 2):** wavetable mips, minBLEP table for sync-heavy patches, ADAA folders/waveshapers.

### Shared building blocks
- `ZdfOnePole` (LP/HP/AP), block-rate `g` with interpolation.
- `fast_tan` (stmlib `FREQUENCY_FAST` form, scalar and NEON) — **no `tanf` in the audio loop**.
- `tanh_pade` (clamped [3/2] Pade) + `tanh_lut` for scalar paths; NEON-friendly rational tanh.
- `PolyBlep2/4` + `PolyBlamp2/4` (generated and unit-tested against a 16x-oversampled reference).
- `Oversampler2x/4x` IIR half-band polyphase (HIIR-style, 12 coefficients) per voice; FIR for FX bus.
- `Noise` (xorshift32) + pink; `Ou` random walk for drift.
- Voice-lane abstraction: 4 voices per `float32x4_t`, branchless cores, FTZ set once at thread start.
- Parameter smoother (1-pole, 5–10 ms) and block-rate control.
- Env generator with per-segment curve type (linear / RC-toward-T / exponential).

### Test checklist before trust
- Unit-impulse and sweep tests vs. reference (4x OS Huovilainen): cutoff accuracy, Q peak vs k, self-oscillation k (ladder 4, diode ~17, K35 ~2).
- Resonance bass droop = -14 dB at k=4 (linear case).
- Alias floor: saw sweep up to 4 kHz at 48 kHz, polyBLEP 2-pt vs 4-pt, spectrum < -60 dB aliases.
- Block-size independence; no denormal stalls after note-off.
- Hard sync and TZFM spectrograms.

---

## 7. Sources

Fetched and read (primary):
- Zavalishin, *The Art of VA Filter Design* rev 2.1.2 — https://www.discodsp.net/VAFilterDesign_2.1.2.pdf (sec 5.2–5.4 ladder, 5.8 Sallen-Key, 5.10 diode ladder, 6.2 saturators, 6.5–6.6 Newton/approximate methods, 6.13 AA of waveshaping)
- Huovilainen, "Non-linear digital implementation of the Moog ladder filter," DAFx-04 — https://www.dafx.de/paper-archive/2004/P_061.PDF
- Simper/Cytomic, "Solving the continuous SVF equations using trapezoidal integration and equivalent currents" (SvfLinearTrapOptimised2) — https://cytomic.com/files/dsp/SvfLinearTrapOptimised2.pdf
- Stinchcombe, "Analysis of the Moog Transistor Ladder and Derivative Filters," 2008 — https://www.timstinchcombe.co.uk/synth/Moog_ladder_tf.pdf
- Parker, Zavalishin, Le Bivic, "Reducing the aliasing of nonlinear waveshaping using continuous-time convolution," DAFx-16 — https://dafx16.vut.cz/dafxpapers/20-DAFx-16_paper_41-PN.pdf
- Parker & D'Angelo, "A digital model of the Buchla lowpass-gate," DAFx-13 — https://www.dafx.de/paper-archive/2013/papers/44.dafx2013_submission_56.pdf
- Välimäki, Pekonen, Nam, "Perceptually informed synthesis of bandlimited classical waveforms using integrated polynomial interpolation," JASA 2012 — https://mac.kaist.ac.kr/pubs/ValimakiPeknenNam-jasa2012.pdf
- Nam, Välimäki, Abel, Smith, "Efficient antialiasing oscillator algorithms using low-order fractional delay filters," IEEE TASLP 2010 — https://mac.kaist.ac.kr/pubs/jnam-taslp2010.pdf
- Pekonen, Lazzarini, Timoney, Kleimola, Välimäki, "Discrete-time modelling of the Moog sawtooth oscillator waveform," EURASIP JASP 2011 — https://mural.maynoothuniversity.ie/4185/1/VL_Discrete-time.pdf is a 404; the paper PDF I read was fetched via the search result for Hindawi/EURASIP 785103 (the text starts "Hindawi Publishing Corporation, EURASIP JASP Volume 2011, Article ID 785103"); stable ref: doi:10.1155/2011/785103
- Köper, Holters, Esqueda, Parker, "A virtual analog model of the EDP Wasp VCF," DAFx20in22 — https://dafx2020.mdw.ac.at/proceedings/papers/DAFx20in22_paper_34.pdf
- Lazzarini & Timoney, "Linear and nonlinear digital filters: from the analog and beyond" (Steiner) — https://mural.maynoothuniversity.ie/id/eprint/19872/1/comj_a_00599.pdf
- Danish, Bilbao, Ducceschi, "Applications of port Hamiltonian methods to non-iterative stable simulations of the Korg35 and Moog 4-pole VCF" — https://cris.unibo.it/bitstream/11585/836874/1/dafx_2021_PHS.pdf
- Verasani, Bernardini, Sarti, "Modeling Sallen-Key audio filters in the wave digital domain" — https://re.public.polimi.it/retrieve/e0c31c0c-459c-4599-e053-1705fe0aef77/WDSallenKeyFIlters_ResearchGate.pdf
- D'Angelo & Välimäki, "Generalized Moog ladder filter: Part I" (Aalto postprint) — https://aaltodoc.aalto.fi/server/api/core/bitstreams/f87d5b89-72b1-4b8a-85bd-e8ef9511937d/content
- Esqueda, Välimäki, Bilbao, "Rounding corners with BLAMP," DAFx-16 (abstract page only) — https://dafx.de/paper-archive/details/xRM0GiuF-JmeN0_aaP9VNg
- Simionato & Fasciani, "Comparative study of state-based neural networks for virtual analog audio effects modeling" (abstract) — https://arxiv.org/abs/2405.04124
- Code read: sst-filters `VintageLadders.h`, `K35Filter.h`, `DiodeLadder.h`, `OBXDFilter.h` — https://github.com/surge-synthesizer/sst-filters/tree/main/include/sst/filters ; Mutable stmlib `dsp/filter.h` — https://github.com/pichenettes/stmlib/blob/master/dsp/filter.h ; Vital `ladder_filter.cpp` — https://github.com/mtytel/vital/blob/main/src/synthesis/filters/ladder_filter.cpp ; KR-106 `docs/DSP_ARCHITECTURE.md` — https://github.com/kayrockscreenprinting/ultramaster_kr106/blob/main/docs/DSP_ARCHITECTURE.md
- Juno DCO — https://blog.thea.codes/the-design-of-the-juno-dco/ ; Juno chorus analysis — https://github.com/pendragon-andyh/Juno60/blob/master/Chorus/README.md ; Juno DCO requirements wiki — https://www.github.com/dzannotti/junox/wiki/Juno60-DCO-Requirements
- chowdsp_wdf — https://github.com/Chowdhury-DSP/chowdsp_wdf ; chowdsp_utils — https://github.com/Chowdhury-DSP/chowdsp_utils ; Raffel BBD page — https://colinraffel.com/software/bbdmodeling ; Electric Druid IR3109 — https://www.electricdruid.net/?p=97905

Search-result level only (not opened; treat as leads): Stilson & Smith ICMC 1996; Brandt "Hard sync without aliasing" ICMC 2001 (cs.cmu.edu/~eli/papers/icmc01-hardsync.pdf per KVR thread); Välimäki & Huovilainen IEEE SPM 2007 (DOI 10.1109/MSP.2007.323276); Bilbao, Esqueda, Parker, Välimäki SPL 2017 (DOI 10.1109/LSP.2017.2675541); D'Angelo & Välimäki Part II (DOI 10.1109/TASLP.2014.2352495); Raffel & Smith DAFx-10; Civolani & Fontana DAFx-08 (VCS3); Rest DAFx-17 (MS-50); Florian Anwander Roland chorus page; Presetpatch CEM3320 and voice component articles; sdiy.info; VCV/KVR forums for drift and TZFM.

Not found / unverified in this pass: Polivoks circuit/model, CS-80 IG00156 analysis, Jupiter-8 filter details, Prophet-5 SSM2040/CEM3320 resonance behavior, Juno-106 HPF Hz values vs service manual, MS-20 rev1 vs rev2 circuit differences, any published CPU numbers for the above.
