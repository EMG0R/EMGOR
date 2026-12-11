# 34. Reusable open-source DSP/synth code: survey + license strategy

Date 2026-12-10. Method: WebFetch of each repo page / LICENSE / source headers. Items marked (unverified) were not confirmed by a fetched page (fetch returned 404, or the page omitted it) and rest on prior knowledge; check the LICENSE file before vendoring.

## 1. Survey table

| Project | License (verified) | Worth taking | Deps | RT-safe | NEON | Extractable |
|---|---|---|---|---|---|---|
| Mutable `plaits` / `rings` / `clouds` / `elements` / `braids` (STM32F) | MIT, (c) Emilie Gillet; header of plaits/dsp/voice.h read | Plaits engines: virtual_analog, FM/six_op, wavetable, modal, string, bass/snare/hat, chord, swarm, grain, particle, noise, speech, wave_terrain, phase_distortion, string_machine, chiptune; `fx/low_pass_gate.h`; rings resonator/string/modal; clouds granular/diffuser; elements exciter+resonator | stmlib only; no OS | Yes (fixed buffers, `BufferAllocator`, no malloc in process) | No intrinsics, scalar float/fixed; compiler autovec | Yes: copy `plaits/dsp/**` + `stmlib/dsp/**` + `stmlib/utils/**` (MIT) |
| Mutable `grids`, `peaks`, `yarns`, `tides` v1 etc. (AVR) | GPL-3-or-later (grids/pattern_generator.h header read) | Grids drum topography (the 25-node map) | avrlib | Yes | n/a | **GPL**: reimplement the idea, do not copy |
| `stmlib` | MIT, (c) 2012 Gillet; third_party/STM has ST terms, programming/serial is GPL (Ivan A-R). Both of those: do not vendor | `dsp/filter.h` (SVF, one-pole), `dsp/units.h`, `dsp/polyblep.h`, `dsp/delay_line.h`, `dsp/parameter_interpolator.h`, `dsp/limiter.h`, `dsp/cosine_oscillator.h`, `fft/`, `utils/random.h` | none | Yes | No | Yes, take `dsp/`, `utils/`, `fft/` only |
| Mutable README caveat | "Mutable Instruments" is a registered trademark; rename derivatives; hardware cc-by-sa-3.0 | | | | | |
| Surge XT | GPL-3 | Whole synth; oscillators (Classic, Modern, Window, Wavetable, FM2/3, String, Twist, Alias), filter set, effects, tuning | JUCE 7, many submodules | Mostly | via simde | Not as a lib; take the sst-* parts |
| sst-filters | GPL-3, header-only, raw SSE (simde for non-x86); lineage includes OB-Xd and Odin 2 ports | Vector ladder, K35, OB-Xd 12/24 dB, diode ladder, comb, resonance warp, tri-pole, cutoff warp; `include/sst/filters.h` | simde (optional), CMake | Yes (templated, no alloc) | Only through simde, not native | Yes, but GPL |
| sst-waveshapers | GPL-3, header-only, raw SSE | The Surge waveshaper set (`waveshapers.h`) | simde | Yes | simde | Yes, GPL |
| sst-effects | GPL-3, header-only; only Reverb + Flanger refactored out as of the README (Apr 2023; may have grown) | Reverb, flanger templates | sst-basic-blocks, sst-filters, SSE/simde | Yes | simde | Yes, GPL |
| sst-basic-blocks | GPL-3 overall; **MIT for `LanczosResampler.h`, `HilbertTransform.h`, `EllipticBlepOscillators.h`**; bundles Signalsmith elliptic-blep (MIT) | Elliptic BLEP oscillators, Hilbert, Lanczos resampler, SSE block ops, param smoothing, envelopes/LFO | Catch2, elliptic-blep | Yes | SSE helpers via simde | Per-file: the three MIT headers can be taken under MIT |
| Vital | GPL-3 (commercial licence on request: licensing@vital.audio) | Wavetable osc + warp, spectral morph, unison, modulation matrix, effects | JUCE, third_party/ (unlisted) | Mostly | has NEON/SIMD paths (unverified) | Heavy, entangled; study not vendor |
| Dexed | GPL-3 | Wrapper only | JUCE | | | |
| msfa (inside Dexed `source/msfa`, origin: google/music-synthesizer-for-android) | **Apache-2.0** (Dexed README: msfa "stays on the Apache 2.0 license"; upstream repo is Apache-2.0, archived Jan 2023) | DX7 engine: `fm_core`, `fm_op_kernel`, `dx7note`, `env`, `lfo`, `exp2`, `sin`, `pitchenv`, `freqlut`, `patch` | none | Yes | Upstream has NEON kernels (fm_op_kernel_neon.s era) (unverified) | Yes, clean; keep Apache NOTICE |
| VCV Rack / Fundamental | Rack GPL-3 (verified); Fundamental plugin GPL-3 (unverified, prior knowledge) | Small simple modules | Rack API | | | GPL; low value |
| ChowDSP `chowdsp_utils` | Per module: `chowdsp_simd`, `chowdsp_math`, `chowdsp_presets`, many Common/Music = BSD; most DSP/GUI/plugin modules = GPL-3 (verified) | BSD modules only; `chowdsp_simd` wraps xsimd (BSD, NEON capable) | C++17; non-Common/DSP modules need JUCE | Yes | via xsimd | Per-module; check each module's header |
| BYOD | GPL-3 (CLA also allows BSD for iOS) | Guitar-effect models, tape, amp, wave-shaping circuits | JUCE, sst-cpputils, magic_enum | | | GPL |
| CHOW Tape (AnalogTapeModel) | GPL-3 (iOS: GPL+MPL2) | Hysteresis (Jiles-Atherton) + wow/flutter + loss filters, DAFx 2019 paper. The paper is the reusable thing: reimplement the maths | JUCE, GUI magic | | | Reimplement from paper if want non-GPL |
| Airwindows | MIT (LICENSE at repo root; text not shown but sidebar says MIT) | ~400 effects, tiny self-contained `process` kernels; `plugins/*` each holds a `.h` + `.cpp` | none besides VST SDK shell; kernels are plain C++ | Yes | none, scalar double | Yes, kernel copy under MIT. Great drum/FX source |
| Odin 2 | GPL-3; font SIL OFL | Oscillators (analog, wavetable, FM, chip, multi, noise, PM), 3 filters incl. diode/ladder/SEM-style, arps | JUCE (via libs submodules) | | no ARM claim on the page | GPL |
| OB-Xf | GPL-3 (continues last OB-Xd open release); Windows ARM64 builds | OB-X voice, filter, unison | JUCE, CMake | | | GPL |
| OB-Xd (reales/OB-Xd) | "Freeware" badge; last release 2.20 free; not a clean FOSS licence | Do not vendor. Use OB-Xf | | | | |
| Juno-60 emulations | **Hera** (jpcima) GPL-3; **Ultramaster KR-106** (JUCE, GPL-3 per Zynthian forum); Juno 6 (SourceForge) GPLv2; **TAL-U-NO-LX is commercial, closed**; "Junicorn" not found anywhere | Hera/KR-106 as reference for chorus + DCO + HPF | JUCE (KR-106) | | | GPL, use as reference |
| DaisySP | MIT | OnePole, Svf, Biquad, Adsr/Ar, Oscillator (BLEP), VariableSawOsc/VariableShapeOsc, FM2, Modal, KarplusStrong/String, Resonator, Overdrive, Wavefolder, Decimator, Phaser, Flanger, Chorus, Compressor/Limiter, Looper, Grain, Particle, Dust, Fractal noise, SynthBassDrum/SnareDrum/HiHat/AnalogBassDrum | none (CMSIS-DSP optional for some) | Mostly; some modules hold fixed arrays | Targets M7; plain C++ so also builds on AArch64 | Yes, per-file |
| DaisySP-LGPL | LGPL-2.1, "derived from Csound"; needs DaisySP; distribution clause: end users must be able to relink with replaced LGPL parts (script `gather_lgpl.sh`) | Moog ladder, diode ladder-class filters, etc. (module list not shown on the page; check `Source/`) | DaisySP | | | Static on a Seed is OK if you ship relinkable objects / source (you publish source, so satisfied) |
| Faust libraries | Mixed per-file: STK-4.3 licence + MIT + LGPL-variant (sfizz README confirms "STK-4.3 and a permissive LGPL variant"); faustdoc license page 404'd, so Faust-generated-code exception is (unverified) prior knowledge: generated code is not forced under the compiler's licence | `filters.lib` (SVF, ladders, Moog, Korg35), `oscillators.lib`, `reverbs.lib` (freeverb, jcrev, zita), `delays`, `physmodels.lib`, `vaeffects.lib` | faust compiler to emit C++ | Generated code: no alloc in compute | auto-vec / -vec flags | Yes: `faust -lang cpp` produces a standalone class |
| Csound opcodes | LGPL-2.1+ (verified) | moogladder, moogvcf, diode ladder, vco2, etc. Source in `Opcodes/` | Csound API | | | Copying code = LGPL obligations; DaisySP-LGPL already did this port work |
| Q (cycfi) | MIT, header-only, only cycfi infra | Biquads, SVF, Moog + OTA ladders, BACF pitch detector, peak/RMS followers, oscillators/FM/granular, envelopes, LFO, fast math; "runs on small microcontrollers" | C++20 compiler | Yes | n/a (scalar) | Yes, `q_lib` |
| Signalsmith `dsp` | MIT, header-only C++11 | `filters.h`, `delay.h`, `fft.h`, `mix.h`, `envelopes.h`, `curves.h`, `spectral.h`, `windows.h` | none | Yes | scalar | Yes |
| Signalsmith Stretch | MIT, single header `signalsmith-stretch.h` | Time-stretch + pitch-shift, polyphonic, good quality | Signalsmith Linear (FFT) | Block API, yes if buffers preallocated | NEON in Linear (unverified) | Yes |
| RubberBand | GPL-2+ or commercial; FFTW3 GPL; others BSD-like | R2/R3 stretch, `RubberBandLiveShifter` | FFTW / KissFFT / SLEEF / Speex etc. | R2 yes | via SLEEF | GPL, skip; use Signalsmith Stretch |
| sfizz | BSD-2-Clause; deps Abseil (Apache), atomic_queue (MIT), hiir (WTFPL), KISS FFT, cephes, pugixml, faust-libs; dr_libs by default | SFZ parser + sampler engine for a sample voice | CMake 3.19+, C++17 | Designed RT | upstream has NEON paths (unverified; page silent) | Library is separable (`sfizz-lib`); heavy for Seed |
| Helm | GPL-3; JUCE; `mopo` DSP lib GPL-3 (autotools) | Poly synth, ladder, unison | JUCE | | | GPL, superseded by Vital |
| Zyn / ZynAddSubFX | GPL-2-or-later | ADsynth/SUBsynth/PADsynth algorithms, FFTW-based PAD | FFTW, mxml, zlib, liblo | | | **GPL-2+**: v3 compatible via "or later" |
| Yoshimi | GPL-2+ (fork of Zyn 2.4.0) | same, Linux-only | | | | same |
| Monique | Dual GPL-3 + MIT per README (listings disagree); official binaries use GPL JUCE | Mono synth, morphing filters | JUCE 5.3 with patches | | | MIT option exists but the code is JUCE-entangled |
| Monark | Not found; no repository fetched. Treat as unavailable | | | | | |
| MDA plugins | Fetch of mda-lv2 and mda-plugins-juce 404'd. Prior knowledge: original MDA by Paul Kellett re-released MIT; mda-lv2 ports GPL-3 (unverified) | Piano, EPiano, DX10, JX10, Ambience, Bandisto, Combo, Overdrive etc. as compact reference | | | | Verify before use |
| DPF | ISC (DPF framework); plugin ports vary | Plugin wrapper, not DSP | | | | Not needed |
| DISTRHO ports | repo URL guessed wrong (404); `DISTRHO-Ports` page named JUCE ports with no license shown | Reference only | | | | |
| infamousPlugins | GPL-2.0 | Octolo, ewham pitch shift, stuck/power-cut, cheap distortion, cellular-automaton synth | LV2, ntk, cairo, zita-resampler, fftw3 | | | GPL-2 only? README says GPL-2.0; check "or later" before mixing with GPL-3 |
| RTNeural | BSD-3-Clause, header-only possible | Dense, GRU, LSTM, Conv1D/2D, BatchNorm; NAM/amp-style models | Eigen (default) or xsimd or STL | Built for RT audio; no alloc after construct | Page only mentions AVX; xsimd/Eigen backends support NEON in general (unverified for this build) | Yes |
| RAVE | **CC BY-NC 4.0** (LICENSE fetched) | Not usable in a commercial context; fine for non-commercial open source only if EMGOR accepts NC | PyTorch/TorchScript | | | NC is not open source by OSI. Avoid in engine |
| nn~ (nn_tilde) | **CC BY-NC 4.0** (LICENSE fetched) | Needs libtorch; v1.6.0 has no Pi support | libtorch | | | Avoid |
| libsamplerate | BSD-2-Clause, v0.2.2 | SRC (sinc best/medium/fastest) | none | Not RT-hostile (alloc at init) | scalar C | Yes |
| PFFFT (marton78 fork) | BSD-like | Fast real/complex FFT, NEON float+double on AArch64, scalar fallback (Cortex-M runs scalar) | none | Yes (aligned buffers) | Yes | Yes |
| KFR | GPLv2+ or commercial; header-only, NEON/AArch64 | FFT, FIR/IIR, resampling | C++20 (v7) or C++17 (v6) | Yes | Yes | GPL: only if GPL accepted; PFFFT is the permissive pick |

## 2. What GPL-3 code forces

- Anything linked into or derived into the engine binary makes the whole distributed work GPL-3. Source must be offered to every recipient with the binary, under GPL-3.
- Must retain notices, license text, and state changes. No added restrictions (no NC, no "personal use" clauses).
- GPL-3 is incompatible with GPL-2-only code (infamousPlugins says GPL-2.0 plain: check). Zyn/Yoshimi are "2 or later": compatible.
- GPL-3 is incompatible with Apache-2.0 only the reverse way: Apache-2.0 into GPL-3 is fine; GPL-3 into an Apache project is not. So msfa (Apache) can sit in a GPL-3 engine.
- A permissive-only engine can still run next to GPL code through a separate process (OSC/IPC); linking is the trigger.
- GPL-3 "installation information" clause only bites consumer products that lock the firmware; a published open Daisy/Pi image is unaffected.
- App-store distribution (iOS) conflicts with GPL; dual-licensing was why BYOD and Monique added CLAs. Irrelevant to Pi/Daisy.

## 3. Is a GPL-3 engine fine for EMGOR?

Yes technically: he publishes all work (EMGOR_SKILLS _EMORY.md, 2026-11-12), so source obligations are met by default. Costs:
- Locks every downstream user and any future commercial/closed hardware product out unless he relicenses; he cannot relicense the vendored GPL files without the upstream authors.
- Surge/sst-* GPL pulls in Surge-style SSE code that needs simde to compile on NEON (a translation layer, not native NEON).
- Contributors and code like Airwindows/Plaits (MIT) can be relicensed up into GPL-3 but never back down.

Recommendation: keep the engine **permissive-licensed (MIT/BSD/Apache)** so Daisy and any later hardware product stay free of copyleft obligations, and treat GPL-3 projects as read-only references. If a GPL-3 module is needed (a Surge filter), isolate it behind a compile flag as an optional Pi-only plugin; the core stays MIT.

## 4. What blocks a Daisy Seed build

- **GPL-3 / LGPL**: legally allowed, but LGPL-2.1 requires relinkability. DaisySP-LGPL is the Daisy-ecosystem answer (script `gather_lgpl.sh`).
- **Code needing x86 SSE** (sst-*): needs simde, which is heavy for Cortex-M7 flash/RAM. Avoid on Seed.
- **JUCE-based**: no. **Heap alloc, std::vector, FFTW, Eigen** in the audio path: avoid on the Seed (64 MB SDRAM, 480 MHz, no OS).
- **Float64** double paths (Airwindows uses double heavily; Seed M7 FPU is single precision for float, double is software or slow): port to float.
- **libtorch, RAVE/nn~, sfizz+Abseil, Rubber Band**: Pi-only.
- **PFFFT** on Cortex-M runs scalar (README); CMSIS-DSP's `arm_rfft_fast_f32` is the Seed alternative (Apache-2.0).

## 5. Recommended dependency set

Core (MIT/BSD/Apache, both targets):
1. **Plaits + stmlib** (MIT): voices, drums, resonators, LPG. Remove trademark naming in UI.
2. **DaisySP** (MIT): the shared Seed/Pi base; filters, drums, FX.
3. **msfa** (Apache-2.0): DX7-class 6-op FM.
4. **Q** (MIT) and **Signalsmith dsp** (MIT): filters (ladder/OTA/SVF), delay, envelope, windows, FFT helpers.
5. **sst-basic-blocks MIT headers only** (EllipticBlep, Hilbert, Lanczos): anti-aliased oscillators.
6. **Airwindows** (MIT): FX/saturation kernels, ported to float.
7. **Rings/Clouds/Elements** (MIT): resonator, granular, diffusion.

Pi-only, still permissive:
8. **RTNeural** (BSD-3) for NAM/neural amp / small models; benchmark xsimd vs Eigen on the Pi 5.
9. **Signalsmith Stretch** (MIT) for pitch/time.
10. **libsamplerate** (BSD-2) and **PFFFT** (BSD-like, NEON) for SRC and FFT.
11. **sfizz** (BSD-2) only if an SFZ sampler is wanted.

Optional flag-gated GPL-3 module (Pi build): sst-filters/sst-waveshapers for Surge-grade filters, plus Hera/KR-106 as a Juno chorus reference. Use as references and reimplement from the papers (Chow Tape hysteresis, Grids map idea) rather than copying.

Avoid: RAVE and nn~ (CC BY-NC), OB-Xd original (freeware), RubberBand and KFR (GPL/commercial, both have permissive substitutes), JUCE-bound synths as code sources.

## 6. Verified sources

- https://github.com/surge-synthesizer/surge
- https://github.com/surge-synthesizer/sst-filters
- https://github.com/surge-synthesizer/sst-waveshapers
- https://github.com/surge-synthesizer/sst-effects
- https://github.com/surge-synthesizer/sst-basic-blocks
- https://github.com/mtytel/vital
- https://github.com/pichenettes/eurorack
- https://raw.githubusercontent.com/pichenettes/eurorack/master/plaits/dsp/voice.h
- https://raw.githubusercontent.com/pichenettes/eurorack/master/grids/pattern_generator.h
- https://raw.githubusercontent.com/pichenettes/stmlib/master/LICENSE
- https://github.com/VCVRack/Rack
- https://github.com/Chowdhury-DSP/chowdsp_utils
- https://github.com/Chowdhury-DSP/BYOD and /blob/main/docs/Licensing.md
- https://github.com/jatinchowdhury18/AnalogTapeModel
- https://github.com/jatinchowdhury18/RTNeural
- https://github.com/electro-smith/DaisySP and /DaisySP-LGPL
- https://github.com/asb2m10/dexed
- https://github.com/google/music-synthesizer-for-android
- https://github.com/airwindows/airwindows
- https://github.com/TheWaveWarden/odin2 and raw LICENSE
- https://github.com/surge-synthesizer/OB-Xf
- https://github.com/reales/OB-Xd
- https://github.com/surge-synthesizer/monique-monosynth
- https://github.com/zynaddsubfx/zynaddsubfx, https://github.com/Yoshimi/yoshimi
- https://github.com/mtytel/helm, https://github.com/mtytel/mopo
- https://github.com/DISTRHO/DPF, https://github.com/DISTRHO/DISTRHO-Ports
- https://github.com/ssj71/infamousPlugins
- https://github.com/acids-ircam/RAVE and nn_tilde (raw LICENSE files)
- https://github.com/libsndfile/libsamplerate
- https://github.com/marton78/pffft
- https://github.com/kfrlib/kfr
- https://github.com/cycfi/Q
- https://github.com/Signalsmith-Audio/signalsmith-stretch and /dsp
- https://github.com/breakfastquay/rubberband
- https://github.com/sfztools/sfizz
- https://github.com/csound/csound
- https://github.com/grame-cncm/faustlibraries (licenses folder not read)
- Web search results on Hera / Ultramaster KR-106 / TAL-U-NO-LX / Monique (search snippets, not source pages)

Not fetched successfully (404/410): Bitbucket pffft, mda-lv2, mda-plugins-juce, faustdoc license page, DISTRHO-Plugin-Ports, tiagolr/monique, monoplug. Monark: no source found.
