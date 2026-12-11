# 35 - Csound opcodes as extraction sources for the portable core

Scope: which Csound opcodes are worth lifting into a standalone C++ engine (Pi 5 ARM64, Daisy Seed Cortex-M7, Max/M4L external).
Licence analysis dropped per EMGOR (everything open source, GPL fine). Licence lines are still recorded per file.
Method: WebFetch of raw files on `csound/csound` `develop` (Csound 7) plus one `csound6` check; WebSearch for file locations; local `/usr/share/doc/csound/copyright` (Debian package). No Csound source tree exists locally, only `/usr/include/csound` headers. No Csound run, no audio touched.

Caveat on method: WebFetch answers come from a small summarizer model reading the raw file. Header text, opcode tables and alloc calls are reliable to about "read it, don't trust it blindly". Anything marked UNVERIFIED was not found. Re-read the file before porting any item.

## 0. Findings that apply to everything

- **develop = Csound 7.** It has no `MYFLT`. It uses `cs_float` (build-wide sample type) and `cs_double`. The `csound6` branch still uses `MYFLT` (confirmed in `newfils.c`: `MYFLT freq = *p->freq; double *delay = p->delay;`). Local `/usr/include/csound/sysdep.h` defines `MYFLT` as float or double by build. Port from Csound 7 files: types are already explicit.
- **Filter state is double almost everywhere** (`newfils.c`, `wpfilters.c`, `eqfil.c`, `squinewave.c`: I/O `cs_float`, state `cs_double`). The Cortex-M7 has a double-precision FPU (Daisy's STM32H750), but DP ops are slower and not auto-vectorised. Plan: template the kernels on a `Real` type, run state in `float` on Daisy, `double` on Pi/Max. Ladder/ZDF filters need a listening check at float with high resonance. Phase accumulators (squinewave, gbuzz, syncgrain, partikkel) should stay `double` or use 32-bit integer phase.
- **Tangle with the runtime is shallow in the DSP loops.** The CSOUND* dependence is the init/perf plumbing: `OPDS h` header in each struct, `csound->AuxAlloc`, `FTFind`, `InitError/PerfError`, `CS_KSMPS`, `CS_ESR`/`CS_TPIDSR`, `Get0dBFS`, `Rand31`/`RandMT`, `FL()` literals. The inner loop is plain C on struct fields. Extraction recipe: struct -> class, replace `p->field` with members, `CS_KSMPS` with block size arg, `AuxAlloc` with caller-supplied buffer (static SDRAM array on Daisy), `FTFind` with a `const float* table, size_t len` argument.
- **Heap:** every dynamic opcode here uses a single `AuxAlloc` block sized at init. That maps cleanly to one preallocated arena per instance. Exceptions (Malloc/Free during init): `vco2init`, `partikkel` default tables, `wgpluck` excitation temp (`pluckShape`), `phaser*`, `pvslock`/`pshifter` FFT-setup cache. Nothing allocates in the perf loop in what was read.
- **f-tables:** the interface is `ftp->ftable`, `flen`, `lobits`, `lenmask`. Opcodes with a power-of-two fast path (fixed-point phase) and a float-phase fallback: buzz/gbuzz, fof, grain, oscbnk. For the core, require power-of-two tables and drop the fallback.
- **FFT backend:** Csound 7 `OOps/pffft.c` is Julien Pommier's PFFFT (Debian copyright: `other-fftpack`), reached through `csound->RealFFT/RealFFTSetup`; `ptrack`/`hilbert2` use `ComplexFFT`. The pvs opcodes themselves never name the library. Csound 6 uses `fftlib.c` / `mxfft.c` (UNVERIFIED which is default). For the core: one `FFT` interface, implemented by CMSIS-DSP `arm_rfft_fast_f32` on Daisy, PFFFT (NEON) on Pi, anything on Max.
- **RNG:** `OOps/random.c` = MT19937 (Matsumoto/Nishimura BSD-style, Debian: `other-random`) and `csoundRand31` (LCG, multiplier 742938285 mod 2^31-1). Opcodes call `Rand31` or MT. On Daisy use a 32-bit xorshift or the Rand31 LCG (3 lines). `granule` has its own 16-bit LCG (`int16 grnd`), audible as low-quality randomness.
- **Effort scale:** S < 0.5 day, M 1-2 days, L 3-5 days, XL > 1 week. Single engineer, kernel only, no tests.
- **Daisy RAM:** 64 MB SDRAM for delay/grain/source buffers; ~512 KB AXI SRAM, 128 KB DTCM for state and hot tables. Anything with `AuxAlloc` of more than ~100 KB goes to SDRAM (cache-miss cost on granular/delay reads).

## 1. Licence lines (as read)

Default for nearly every file below: "The Csound Library is free software; ... GNU Lesser General Public License ... version 2.1 ... or (at your option) any later version" = **LGPL-2.1+**. Debian copyright (`/usr/share/doc/csound/copyright`) lists the bulk as LGPL-2.1+. Exceptions and notable lines:

| File | Line / copyright | Note |
|---|---|---|
| `Opcodes/reverbsc.c` | "Copyright 1999, 2005 Sean Costello and Istvan Varga"; "C implementation (C) 2005 Istvan Varga"; LGPL-2.1+ | Costello is in the Debian LGPL-2.1+ author list; no separate permissive grant found in the file |
| `Opcodes/ugsc.c` | "Copyright (C) 1999 Sean Costello", LGPL-2.1+ | svfilter, hilbert, resonr/z, lowpass2, phaser1/2 |
| `Opcodes/freeverb.c` | "Copyright (C) 2005 Istvan Varga (based on public domain C++ code by Jezar)"; LGPL-2.1+ | upstream Jezar is public domain |
| `Opcodes/newfils.c` | "Copyright (c) Victor Lazzarini, 2004, Gleb Rogozinsky, 2020"; LGPL-2.1+ | `bob` is a port of Pd bob~ (Stilson, Stinchcombe, Huovilainen, Puckette); mvclpf "filter designs by Fons Adriaensen" |
| `Opcodes/wpfilters.c` | "Copyright (C) 2017 Steven Yi"; LGPL-2.1+ | "Based on code by Will Pirkle"; trapezoidal integrator by Zavalishin |
| `Opcodes/partikkel.c` | "Copyright (C) 2006-2016 Oeyvind Brandtsegg, Torgeir Strand Henriksen, ..."; LGPL-2.1+ | |
| `Opcodes/squinewave.c` | "Released under the Csound license, GNU LGPL version 2.1. Copyright (C) 2017, 2024 rasmus ekman" | |
| `Opcodes/oscbnk.c` | "Copyright (C) 2002, 2005 Istvan Varga"; LGPL-2.1+ | holds vco2, oscbnk, grain2/3, rbjeq |
| `Opcodes/physmod.c` | "Copyright (C) 1996, 1997 Perry Cook, John ffitch"; LGPL-2.1+ | file does not mention STK; Cook credited in comments |
| `Opcodes/fm4op.c` | "Copyright (C) 1998 Perry Cook, John ffitch"; LGPL-2.1+; "by Perry R. Cook, 1995-96; recoded John ffitch 97/98" | |
| `Opcodes/phisem.c` | "Copyright (C) 1997, 2000 Perry Cook, John ffitch"; LGPL-2.1+ | |
| `Opcodes/pluck.c` | "Copyright Michael A. Casey and John ffitch (1994, 2000)" (MIT Media Lab); LGPL-2.1+ | registers `wgpluck` only |
| `Opcodes/repluck.c` | "Copyright 1996 John ffitch and 1998 Victor Lazzarini"; LGPL-2.1+ | wgpluck2, repluck, streson |
| `Opcodes/bilbar.c` | "Copyright (C) 2006 by Stefan Bilbao and John ffitch"; LGPL-2.1+ | barmodel, prepiano |
| `Opcodes/syncgrain.c` | "Copyright (c) Victor Lazzarini, 2004"; LGPL-2.1+ | |
| `Opcodes/grain4.c` | "Copyright Allan S C Lee and John ffitch (1994, 1995)"; LGPL-2.1+ | granule only |
| `Opcodes/grain.c` | "Copyright (C) 1994 Paris Smaragdis and John ffitch"; LGPL-2.1+ | grain only |
| `Opcodes/sndwarp.c` | "Copyright 1997 Richard Karpen and John ffitch"; LGPL-2.1+ | |
| `Opcodes/pvlock.c` | "Copyright (C) 2009 V Lazzarini"; LGPL-2.1+ | mincer, temposcal, filescal, pshifter, pvslock |
| `Opcodes/pvsbasic.c` | Victor Lazzarini 2004, John ffitch 2007; LGPL-2.1+ | |
| `OOps/pvsanal.c` | Richard Dobson 2002; ffitch + Dobson 2007 (SDFT); CARL pvoc by Mark Dolson | |
| `Opcodes/pitchtrack.c` | "Copyright Victor Lazzarini (2007)", "based on M Puckette's pitch tracking algorithm" (ptrack); plltrack 2012 after Zoelzer et al.; LGPL-2.1+ | |
| `Opcodes/pitch.c` | LGPL-2.1+ (header copyright holders not read) | pitchamdf, hsboscil, clip, lpf18db, adsynt, medfilt, waveset |
| `Opcodes/biquad.c` | "Copyright (C) 1998, 1999, 2001 by Hans Mikelson, Matt Gerassimoff, Jens Groh, John ffitch, Steven Yi"; LGPL-2.1+ | biquad, moogvcf/2, rezzy, bqrez, distort1, vco, tbvcf, mode, pareq, nestedap |
| `Opcodes/eqfil.c` | Victor Lazzarini 2007; LGPL-2.1+ | |
| `Opcodes/flanger.c` | "Copyright (C) 1998 Gabriel Maldonado, John ffitch"; LGPL-2.1+ | flanger, wguide1, wguide2 |
| `Opcodes/harmon.c` | "Copyright (C) 1996 Barry Vercoe"; LGPL-2.1+ | harmon2/3/4 (pulse harmonizer) |
| `Opcodes/ugens7.c` | LGPL-2.1+; fof by J. Michael Clarke 1995 (CHANT-derived); float-phase version Lazzarini 2024 | fof, fof2, `harmon` (autocorrelation) |
| `Opcodes/bbcut.c` | "Copyright (C) 2001 Nick Collins"; LGPL-2.1+ | |
| `Opcodes/seqtime.c` | "Copyright (C) 2000 Gabriel Maldonado"; LGPL-2.1+ | |
| `Opcodes/uggab.c` | Gabriel Maldonado + John ffitch 1998; LGPL-2.1+ | |
| `Opcodes/gab/vectorial.c` | "gab library ... Copyright (C) 2002-2004 Gabriel Maldonado"; LGPL-2.1+ | |
| `OOps/ugens4.c` | Barry Vercoe + John ffitch 1991; LGPL-2.1+ | buzz, gbuzz, pluck, randh/randi |
| `OOps/random.c` | "Copyright (C) 1997 - 2002, Makoto Matsumoto and Takuji Nishimura", BSD-style | MT19937, Rand31 |
| `OOps/pffft.c` | Julien Pommier 2013 (Debian: `other-fftpack`) | FFT backend |
| `csound/plugins` repo | LGPL-2.1 | see section 5 |

## 2. Opcode survey

Columns: file | what/sound | ftables | precision | heap | tangle | Daisy effort.
"State dbl" = I/O `cs_float`, state `cs_double`.

### 2.1 Filters

| Opcode | File | Sound | Ftables | Precision | Heap | Tangle | Daisy |
|---|---|---|---|---|---|---|---|
| moogladder, moogladder2 | `newfils.c` | Huovilainen-model 4-pole ladder, tanh nonlinearity, self-oscillating, warm drive. moogladder2 = variant | none | state dbl | none (fixed state) | low | S |
| mvclpf1-4, mvchpf24 (impl names `mvclpf24`, `mvclpf24_4`, `mvchpf24`) | `newfils.c` | Fons Adriaensen Moog-style LP (1-4 variants differ in nonlinearity/pole count) and HP | none | state dbl | none | low | S |
| bob | `newfils.c` | port of Pd bob~: Stilson/Huovilainen Moog ladder with saturation; thick, loud | none | state dbl | none | low | S |
| statevar, fofilter, vps, vcfnl, vcf, spf, skf | `newfils.c` | statevar = multimode SVF; fofilter = formant-style filter; skf = Sallen-Key; spf = state-variable-ish; vcfnl = nonlinear VCF | vcfnl/svn use an internal `::TANH::` table via CreateGlobalVariable; svn optional ifn/inm | state dbl | none | low | S (replace TANH table with `tanhf` or small LUT) |
| svn | `newfils.c` | state-variable with table nonlinearity (user shapes the saturation) | optional nonlinearity + normalisation tables | state dbl | none | low | S |
| zdf_1pole(_mode), zdf_2pole(_mode), zdf_ladder, diode_ladder, K35_lpf, K35_hpf (now zdf1pole, zdf2pole, zdfladder, diodeladder, k35lpf, k35hpf) | `wpfilters.c` | zero-delay-feedback trapezoidal filters (Pirkle/Zavalishin): clean tracking at any cutoff, stable under modulation. diode ladder = TB-303-like, K35 = Korg35 screamy HP/LP | none | state dbl | none | low | S (best modulation behaviour in the list) |
| moogvcf, moogvcf2, rezzy, bqrez, vco, tbvcf, mode, pareq, distort1, nestedap | `biquad.c` | moogvcf = older Moog; rezzy/bqrez = resonant LP with harsher resonance; tbvcf = 303 filter; mode = resonant mode (modal/bell); vco = analog-style osc with delay buffer | only `vco` (sine table) | `cs_float`/`cs_double` | `vco`, `nestedap` AuxAlloc | low | S each |
| svfilter, resonr, resonz, lowpass2, phaser1/2, hilbert | `ugsc.c` | Costello SVF, constant-gain resonators, 2-pole LP with resonance, allpass phasers, Hilbert | none | `cs_float` | phaser only | low | S |
| lpf18db | `pitch.c` | 3-pole Moog-ish with distortion (the opcode registered here is `lpf18db`; plain `lpf18` not seen) | none | `cs_float` | none | low | S |
| eqfil | `eqfil.c` | parametric peak EQ (Lazzarini) | none | state dbl | none | low | S |
| rbjeq | `oscbnk.c` | RBJ cookbook EQ, 5 modes | none | coeffs float, math dbl | none | low | S |
| vclpf, svfilter-as-"statevar" mix-ups | n/a | `vclpf` NOT FOUND in `biquad.c`, `newfils.c` or `ugsc.c` (UNVERIFIED anywhere else; treat as nonexistent) | | | | | |

### 2.2 Oscillators

| Opcode | File | Sound | Ftables | Precision | Heap | Tangle | Daisy |
|---|---|---|---|---|---|---|---|
| vco2, vco2init, vco2ft, vco2ift | `oscbnk.c` (Istvan Varga, Sep 2002) | band-limited saw/square/pulse/triangle via a table per octave band; low aliasing, very clean | generates its own table set; can also analyse a user table through FFT | `cs_float`, `uint32` phase | `vco2init` Malloc/Calloc/ReAlloc; FTAlloc when base ftable given | medium (table generator is the entangled part) | M. Generate the table set offline into a const header (or at boot into SDRAM). Table set size scales with `ipmul` (default 1.05 partial-count multiplier); budget it |
| squinewave | `squinewave.c` (Rasmus Ekman 2017/2024) | morphing sine/square/pulse/saw with hard sync and through-zero FM; distinct, musical | none (computes `cos()`) | I/O float, phase/sweep/sync double | none, struct only | very low | S. Replace `cos` with a LUT or fast approximation |
| hsboscil | `pitch.c` | Hans Mikelson-style ring of octave-spaced partials with Gaussian-ish brightness window; shimmering, organ/shepard-like | wave table + mix table | `cs_float` | none | low | S |
| poscil3 | not located (UNVERIFIED file; `OOps/oscils.c`/`ugtabs.c` probable) | cubic-interp table oscillator | table | | | | S; trivial to rewrite from scratch anyway |
| oscbnk | `oscbnk.c` | bank of oscillators with random modulation, optional EQ stage; chorus/swarm | osc table, LFO tables, EQ tables | float, float phase for non-pow2 | AuxAlloc state array | medium | M |
| vco | `biquad.c` | virtual analog saw/pulse/tri with PWM | sine table | `cs_float` | AuxAlloc delay | low | S |
| buzz, gbuzz | `ugens4.c` | band-limited harmonic stack (cos table); gbuzz adds spectral rolloff (lowest-harmonic and multiplier) | cos table | gbuzz phase double | none | low | S |

### 2.3 FM instruments

All four are Perry Cook (1995-96) models recoded by ffitch, in `fm4op.c` (impl names `tubebell`=fmbell, `rhode`=fmrhode, `wurley`=fmwurlie, `heavymet`=fmmetal, `hammondB3`=fmb3, `FMVoice`=fmvoice, `percflute`=fmpercfl; mapping inferred, registration table not read). 4-operator FM with ADSRs, a TwoZero filter and a vibrato table. Sound: classic STK-flavoured Rhodes, tubular bell, B3, Wurlitzer; slightly dated but immediately musical.
- Ftables: vibrato table (`vifn`, required) + 4 wave tables (`ifn0`-`ifn3`): 4 x sine (bell), 3 sine + `fwavblnk` (rhodes/wurley/metal/percflute).
- Precision `cs_float`; `FMVoice` formant ratios use double. No alloc.
- Tangle: the 4-op struct is self-contained; table binding via `FM4Op_loadWaves`. Low.
- Daisy: **M** for the family (write one 4-op class, instruments are parameter sets). `fwavblnk` is a Cook raw wave (not in the file; UNVERIFIED shipping as a GEN or data file), substitute your own wavetable.

### 2.4 Granular

| Opcode | File | Sound | Ftables | Precision | Heap | Tangle | Daisy |
|---|---|---|---|---|---|---|---|
| partikkel | `partikkel.c` (Brandtsegg et al, ~640 lines by estimate) | the deep one: grain scheduler with hard/soft sync, distribution table time-scatter (capped 10 s), per-grain wave A-D mix, FM, trainlet (DSF) grains, freq sweeps, masks, channel masks, per-grain pan; plus `partikkelsync`/`partikkelget`/`partikkelset` | many: 4 waves + cosine, distribution, gain mask, channel mask, wave freq start/end mult, FM index, wave amps, FM env, attack/decay/env2, pan; negative arg selects built-in default tables | phases/timing double, audio float | AuxAlloc: grain pool `max_grains * sizeof(NODE)` + mix buffer; Calloc/Malloc default tables + sync table; global registry keyed by opcode id | medium-high (~60 CSOUND call sites by estimate: mostly FTFind + errors + global registry; `RandMT`) | L-XL. Kernel is separable; table-driven parameter surface is the real work. CPU bound by max_grains; budget 32-64 grains at 48 kHz |
| syncgrain, syncloop, diskgrain | `syncgrain.c` | synchronous granular with pitch/time independence; syncloop adds loop points; very clean time-stretch/freeze | source + envelope table | indices double | AuxAlloc small state; diskgrain reads file (drop it) | low | M (source in SDRAM) |
| fof, fof2 | `ugens7.c` | CHANT-style formant wave-function synthesis: vocal/vowel, resonant pulsed tones | formant wave + rise/decay env | float; float phase if non-pow2 | AuxAlloc overlap list from `iolaps` | low | M |
| granule | `grain4.c` | random granular with pitch-shift modes, thresholding; textural | source (+ optional env) table | `int16` RNG, double sample math | none | low (note: thresholding mutates the source table in place) | S-M |
| grain, grain2, grain3 | `grain.c`, `oscbnk.c` | grain = Smaragdis granular cloud on a table; grain2/3 = Varga grain clouds with random pitch/pos | waveform + envelope tables | float; grain3 double phase | grain: one aux block `2*sr*imkglen + 3*ksmps`; grain3: overlap array + double phase buffer | low | M |
| fog | not found in `ugens7.c`/`grain.c`/`oscbnk.c` (UNVERIFIED location) | FOF with granular source | | | | | defer |
| sndwarp, sndwarpst | `sndwarp.c` (Karpen) | windowed time-warp/resample with random window jitter; classic sndwarp smear | source + window table; stereo interleaved | float, `Rand31` | AuxAlloc `ioverlap` sections | low | M |
| mincer, temposcal, filescal, pshifter, pvslock | `pvlock.c` (Lazzarini 2009) | phase-locked vocoder time-stretch/pitch-shift, much cleaner than sndwarp on tonal material; pshifter = realtime pitch shift with ring buffer | mincer/temposcal read a table; filescal reads a file | `USE_FLOAT` switch (float path uses fixed-point pitch ticks, 25 fractional bits) | many AuxAlloc buffers + Malloc for pshifter FFT cache | medium (FFT plumbing) | L (needs FFT interface + SDRAM source) |

### 2.5 Spectral (pvs*)

- `pvsanal`/`pvsynth` (`OOps/pvsanal.c`, Dobson 2002, Dobson+ffitch 2007): analysis/resynthesis via `RealFFTSetup`/`RealFFT`/`GetInverseRealFFTScale`; sliding-DFT variants `pvssanal`/`pvssynth` skip the FFT. AuxAlloc, `USE_FLOAT`/`USE_DOUBLE` switch. **M** for the pair.
- `pvsblur`, `pvsfreeze`, `pvsmooth`, `pvsfilter`, `pvshift`, `pvscale`, `pvswarp`, `pvsmix`, `pvsgain`, `pvstencil`, `pvsinit`, `pvsosc`, `pvsbin` (all in `pvsbasic.c`): each operates on a PVS frame (`cs_float32` bins: amp/freq pairs), one AuxAlloc output frame (+ delay ring for blur, state for freeze/smooth), no ftables except pvstencil (mask), pvstanal (source). Sound: freeze = infinite spectral hold, blur = spectral smear/time average, smooth = amp/freq smoothing (washed-out), shift/scale = formant-preserving transposition (cepstrum). **S each once the PVS frame struct and the analysis/synthesis pair exist.** Frame structure carries overlap/winsize/format; the frame header is the only CSOUND-flavoured part.
- `pvscross`, `pvsmorph`, `pvsmaska`: not in the 100 KB window of `pvsbasic.c` that was read (truncated; probably in `pvs_ops.c` UNVERIFIED). Cross-synthesis and morph are the high-value ones.
- FFT sizes: 1024/256-hop is standard. Daisy M7: 1024-pt real FFT ~0.1-0.2 ms with CMSIS-DSP; analysis + synthesis + one effect fits in a 48-sample block budget only if FFT hop is decoupled from block size (process on hop boundaries, spread over blocks).

### 2.6 Physical models

| Opcode | File | Sound | Ftables | Precision | Heap | Tangle | Daisy |
|---|---|---|---|---|---|---|---|
| pluck | `ugens4.c` (Vercoe/ffitch) | Karplus-Strong with decay modes, init from table or noise | init table (or noise if 0) | float | AuxAlloc `npts+1` | low | S |
| wgpluck (registered; impl "wgpluck") | `pluck.c` (Casey/ffitch) | Casey's waveguide plucked string with pick shaping | none | float | AuxAlloc rails + temp Malloc (`pluckShape`) | low | S-M |
| wgpluck2, repluck, streson | `repluck.c` (ffitch, Lazzarini) | wgpluck2 = Jaffe-Smith plucked string with pickup/pick position; repluck = re-pluck a ringing string (excitation input); streson = string resonator, turns any input into a Karplus-like resonance (great on drums/noise) | none | double for period/pickup | AuxAlloc | low | S |
| wguide1, wguide2 | `flanger.c` (Maldonado) | 1- and 2-delay waveguide with filter in loop; flangy comb/string | none | float + double position | AuxAlloc delay | low | S |
| wgbow, wgflute, wgclar, wgbrass, wgbowedbar | `physmod.c` (Cook 96/97, ffitch) | STK-lineage waveguide instruments (bow, flute, clarinet, brass, bowed bar) | vibrato tables | float (FL()), a couple of doubles | AuxAlloc in `make_DLineA`; DLineL alloc not read | medium (STK-style object graph) | M each, shared DLine/ReedTable/LipFilt kit |
| mandol, voice, shaker, marimba, vibes, gogobel, moog | `physmod.c` | modal/FM/physical STK-lineage instruments | wave/vibrato tables | | | | M |
| mode | `biquad.c` | resonant mode (modal ringing from impulse) | none | float | none | low | S; the cheapest route to a marimba/bell/membrane drum voice |
| barmodel | `bilbar.c` (Bilbao, ffitch) | finite-difference stiff bar with strikes and boundary conditions; metallic, bell-ish, geeky | none | grids double | AuxAlloc 3 x (N+5) doubles | low | M (grid size N sets CPU; use float on Daisy and test stability) |
| prepiano | `bilbar.c` | Bilbao prepared-piano model: strings + hammer + rattles/rubbers (tables describe the preparation) | optional rattle/rubber tables | float with double init | AuxAlloc per-string | medium | L |
| bamboo, sekere, cabasa, guiro, tambourine, dripwater, sleighbells, crunch, sandpaper, stix | `phisem.c` (Cook 97/2000) | PhISEM: stochastic particle-collision percussion; noise events through resonant filters with decay | **none** | float (FL()); trig for filter coefficients | **none** | **very low**: `Rand31` + `CS_TPIDSR` + `Get0dBFS` only | **S each**; ideal for a drum engine's shaker/perc section |
| dripwater | `phisem.c` | water-drop particle model | none | | none | very low | S |

STK itself: `phisem.c`, `physmod.c`, `fm4op.c` do not mention STK in the headers; the lineage is Perry Cook's 1995-97 code recoded by ffitch. The separate `STK*` opcodes (about 30, e.g. STKSitar, STKFlute) live in the **plugins** repo vendored STK (`csound/plugins`, LGPL-2.1 repo; STK own licence is a separate file there, not read). Heavy and a vendored library, not worth extracting piecemeal.

### 2.7 FX

| Opcode | File | Sound | Ftables | Precision | Heap | Tangle | Daisy |
|---|---|---|---|---|---|---|---|
| reverbsc | `reverbsc.c` | 8-line FDN, scattering-junction feedback matrix, per-line random-modulated length with cubic interp, 1-pole LP damping; dense, lush, long, the standard "good" Csound reverb. `reverbsc2` linear-interp variant | none | `cs_float` + double in loop (read; types `cs_float`/`cs_double`, no MYFLT) | single AuxAlloc block holding 8 line records + buffers | low-medium (`SC_REVERB` has `OPDS h`; calls InitError/PerfError) | S-M. Buffers are small (tens of ms per line); SRAM/DTCM feasible with a sample-rate-dependent length table |
| freeverb | `freeverb.c` | Jezar Freeverb (8 comb + 4 allpass per channel), metallic but cheap | none | float I/O, double intermediates | one AuxAlloc: 16 combs + 8 allpasses + tmp `2*ksmps` | low | S |
| nreverb | NOT in `ugens6.c`; not located (UNVERIFIED; `reverb` is there) | Vercoe/Schroeder-Moorer nested reverb | | | | | defer |
| flanger | `flanger.c` | feedback flanger with delay-in-control signal | none | | AuxAlloc | low | S |
| harmon2/3/4 | `harmon.c` (Vercoe 1996) | pitch-synchronous 1-4 voice harmonizer (pulse-copy, zero-crossing period finder) | none (inline sigmoid) | mixed (periods double; 16-bit fractional phase) | one AuxAlloc | low | M. Characteristic glitchy "pulse-copy" harmony: strong for glitch work |
| harmon (in `ugens7.c`) | `ugens7.c` | autocorrelation pitch-tracking harmonizer, min 64 Hz | none | | AuxAlloc | low | M |
| pitchamdf | `pitch.c` | AMDF pitch tracker with median smoothing | none | | AuxAlloc | low | S |
| ptrack, pitchac, plltrack | `pitchtrack.c` (Lazzarini 2007, Puckette algo) | FFT harmonic-histogram pitch tracker; pitchac autocorrelation; plltrack PLL | none | float with double bits | AuxAlloc | medium (ComplexFFT) | M |
| distort1 | `biquad.c` | shape-controlled waveshaper with pre/post gain | none | | none | very low | S |
| clip | `pitch.c` | soft clip (Bram de Jong curve) | none | | none | very low | S |
| bbcutm, bbcuts | `bbcut.c` (Nick Collins 2001) | BBCut breakbeat cutter: phrases of 1..N bars, odd-numbered unit lengths, random repeats, stutter near phrase end, exponential fade envelopes. The glitch-stutter reference | none | float | one AuxAlloc: bar*bps buffer (x2 stereo) | very low | **S-M**; buffer = one bar of audio at tempo: SDRAM |
| lpslot, lpinterp | NOT vector synthesis: these are LPC (linear predictive coding) opcodes; file not located (UNVERIFIED, likely `lpred.c` or `ugnorman.c`) | LPC analysis/resynth voice morph | | | | | defer |
| loopxseg, loopseg, lpshold, looptseg | `uggab.c` (Maldonado) | looping breakpoint sequencers/envelopes (loopxseg = exponential) | none | | none | low | S |

### 2.8 Random / generative

| Opcode | File | Notes | Daisy |
|---|---|---|---|
| jspline, rspline | `uggab.c` | smooth random splines (jspline: `amp`, `cpsMin`, `cpsMax`); handy modulators | S |
| randomi, randomh, random, jitter, jitter2, urd, duserrnd | `uggab.c` | interpolated / S&H randoms; `cuserrnd`/`duserrnd` draw from a table distribution (cuserrnd continuous, duserrnd discrete) using `FTFind` | S |
| trandom | NOT in `uggab.c` or `random.c` (UNVERIFIED; probably `Opcodes/emugens` or `OOps/ugens...`) | triggered random | S |
| seqtime, seqtime2 | `seqtime.c` | time-interval sequencer driven by a table; seqtime2 validates start/loop/index; k-rate output (trigger); no alloc | S |
| trigseq | NOT registered in `seqtime.c`/`uggab.c` (UNVERIFIED; may live in `gab/` or `tl/`) | | defer |
| `RandMT`, `Rand31` | `OOps/random.c` | RNG sources | S (replace with xorshift) |

## 3. Daisy-specific hazards

- **No heap in audio path:** every kernel above fits the "init allocates one block" shape. Replace with arenas sized at compile time (templated capacity) or carved from an SDRAM bump allocator at boot. Never call `AuxAlloc` equivalents in the callback.
- **Double precision:** M7 double is slower; use the float template. Check at float: moogladder resonance near 4, zdfladder, diodeladder at low cutoffs (state runs away on denormals: add FTZ with `FPSCR.FZ`).
- **tanh/cos/exp/log/pow:** `phisem.c` (`COS`, `LOG`), squinewave (`cos`), moogladder (tanh), phaser, reverbsc. On M7 use fast approximations or LUTs; budget the libm calls per block.
- **Table reads from SDRAM:** granular and source-table opcodes (syncgrain, partikkel, sndwarp, mincer) read randomly from big tables; SDRAM random read is the CPU cost, not the DSP. Cache-friendly access: keep envelopes in DTCM, sources in SDRAM.
- **Block size:** Csound loops are written `for (n = offset; n < nsmps; n++)` with `early`/`offset` handling (`CS_KSMPS`, `offset`, `early`). Strip to a fixed block loop.
- **Non-power-of-two tables** trigger the float-phase fallbacks; ban them.
- **Debian licence note:** the package copyright groups nearly everything as LGPL-2.1+, so one blanket attribution notice covers these files if the ported source keeps Csound headers. Record per-file copyright in a `THIRD_PARTY.md` in the core.

## 4. Ranked: top 25 extractions (sound value per effort, Daisy portability)

Order is by value/effort with Daisy feasibility as the tie-break. Effort in parentheses.

1. **moogladder / moogladder2** (S): workhorse resonant LP; one struct, no tables, no heap.
2. **zdfladder + diodeladder + k35lpf/hpf + zdf1pole/2pole** (S): modulation-stable character filters from one file; covers 303, Korg35, Moog-ZDF.
3. **mvclpf1-4 / mvchpf24** (S): Adriaensen ladders, matching HP; cheap.
4. **reverbsc** (S-M): the reverb to port first; one aux block, fixed topology.
5. **squinewave** (S): unique morphing osc with sync and through-zero FM; zero tables, zero heap.
6. **PhISEM set: bamboo, sekere, cabasa, guiro, tambourine, dripwater, sleighbells, crunch, sandpaper, stix** (S each, S for the file): percussion textures, no tables, no heap; direct hit for a drum engine.
7. **bob** (S): thick saturated ladder.
8. **bbcutm / bbcuts** (S-M): the glitch/stutter machine; one SDRAM bar buffer.
9. **syncgrain / syncloop** (M): clean, controllable granular/freeze/stretch.
10. **pluck + wgpluck2 + repluck + streson** (S-M, one effort for four): strings, plus streson as a resonator on any input.
11. **mode** (S): modal resonator; marimba/bell/membrane drum voice from impulses.
12. **svn / statevar / skf / spf / fofilter / vcfnl** (S): multimode and nonlinear filters with a table-shaped saturation.
13. **vco2 (+ vco2init)** (M): best-quality band-limited classic waveforms; pregenerate tables.
14. **pvsanal/pvsynth + pvsfreeze/pvsblur/pvsmooth + pvshift/pvscale** (M for the base, S per effect): spectral freeze/smear; FFT via CMSIS.
15. **partikkel** (L-XL): the flagship granular engine; separable kernel, huge parameter surface; Pi first, Daisy with a reduced grain pool.
16. **mincer / temposcal / pshifter** (L): phase-locked-vocoder time-stretch/pitch-shift.
17. **fof / fof2** (M): formant/vowel synthesis, CHANT-style.
18. **FM4: fmbell, fmrhode, fmwurlie, fmmetal, fmb3, fmvoice** (M for the family).
19. **harmon2/3/4** (M): pulse-copy harmonizer, characteristic glitch harmony.
20. **barmodel** (M): finite-difference bar; metallic percussion/mallet.
21. **hsboscil** (S): shimmering octave-ring oscillator; two small tables.
22. **granule + grain3 + sndwarp** (M): granular clouds; `granule` has poor RNG but a distinctive texture.
23. **distort1 + clip + lpf18db + eqfil + rbjeq** (S): small, immediately useful FX/EQ block.
24. **jspline / rspline / randomi / randomh / cuserrnd / duserrnd / loopxseg / seqtime2** (S): generative control layer.
25. **ptrack / pitchamdf** (M): pitch tracking for an input-following voice (only needed if the core takes live audio in).

Not ranked: prepiano (L, high value, low priority), flanger + wguide1/2 (S, good but rank 26-27), freeverb (S, redundant with reverbsc), buzz/gbuzz (S, plain), vclpf/nreverb/lpslot/lpinterp/trigseq/trandom/fog (not found or not what the name implies).

## 5. csound/plugins (github.com/csound/plugins)

Repository: "Csound 7 plugins ... plugins that need external dependencies, plus new third-party plugins", licence LGPL-2.1 (as read). Contents: chua (`chuap`, needs Eigen), fluidOpcodes (FluidSynth), dssi4cs (`src/dssi4cs/`, DSSI/LADSPA host), faust (libfaust), image (libpng), hdf5, linear_algebra (`la_*` family), py (Python), websockets, wiimote, p5glove, CUDA (cudasynth, cudanal, cudasliding, cudaconv, cudapconv), OpenCL (`cladsyn`), STK (~30 `STK*` instrument opcodes, vendored STK, built for WASM as `stkops`). Nothing here is a good extraction target for Daisy: dependency-heavy, host-oriented. STK instruments are the one item of interest, but a vendored library; reach for the Cook-lineage opcodes in `physmod.c`/`fm4op.c`/`phisem.c` instead.

## 6. Recommended plan

- Port in this order: filters (1,2,3,7,12) in one header-only `filters.hpp`, then `reverbsc`, `squinewave`, `phisem` set, `bbcut`, `pluck/repluck/streson/mode`, `syncgrain`, then the FFT layer and pvs set, then `partikkel` as a Pi-first module.
- Copy the C struct fields into a class, keep the opcode math verbatim, keep a `// from csound Opcodes/<file>.c (LGPL-2.1+, <authors>)` header on each file.
- Verify each port against Csound on the Pi by rendering the same input offline and diffing (needs Emory's permission each time per NEPTR rules; not done here).

## Sources fetched

- https://github.com/csound/csound/tree/develop/Opcodes (directory listing)
- https://sources.debian.org/src/csound/1:6.18.1+dfsg-4/Opcodes/ and https://sources.debian.org/src/csound/1:6.18.1+dfsg-4/OOps/ (listings)
- https://github.com/csound/plugins
- https://raw.githubusercontent.com/csound/csound/develop/Opcodes/ : reverbsc.c, pitch.c, biquad.c, ugsc.c, freeverb.c, newfils.c, wpfilters.c, partikkel.c, oscbnk.c, squinewave.c, syncgrain.c, grain4.c, grain.c, physmod.c, phisem.c, pluck.c, repluck.c, bilbar.c, fm4op.c, pvlock.c, pvsbasic.c, sndwarp.c, flanger.c, harmon.c, bbcut.c, seqtime.c, uggab.c, gab/vectorial.c, ugens7.c, pitchtrack.c, eqfil.c
- https://raw.githubusercontent.com/csound/csound/develop/OOps/ : pvsanal.c, pffft.c, random.c, ugens4.c, ugens6.c
- https://raw.githubusercontent.com/csound/csound/csound6/Opcodes/newfils.c (MYFLT check)
- Search hits: https://sources.debian.org/src/csound/1:6.18.1+dfsg-4/Opcodes/reverbsc.c, https://csound.com/manual/vco2init.html, https://csound.com/manual/reverbsc.html
- Local: `/usr/share/doc/csound/copyright`, `/usr/include/csound/sysdep.h`
