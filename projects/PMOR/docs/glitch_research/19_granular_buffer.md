# 19. Record-and-mangle / granular instruments, and a live-resample engine for PMOR

Compiled 2026-12-10. Scope: Morphagene, Mimeophon, Lupa, Mutable Beads + Clouds, Qu-Bit Nebulae, Roland SP-404MKII, 1010music Bitbox MK2 / Blackbox.
Goal: glitchier, harder drums; generative live system. Ends with STEAL FOR EMGOR.

## 0. Sources actually fetched (and what was not)

Fetched and read (primary):
- Clouds source, MIT: https://raw.githubusercontent.com/pichenettes/eurorack/master/clouds/dsp/granular_processor.cc , granular_sample_player.h , grain.h , audio_buffer.h , looping_sample_player.h , wsola_sample_player.h
- Beads source, MIT: https://raw.githubusercontent.com/pichenettes/eurorack/master/beads/dsp/granular_player.h , grain_envelope.h , processor.cc , trigger_generator.cc , randomized_parameter.h ; directory listing https://api.github.com/repos/pichenettes/eurorack/contents/beads/dsp
- Beads manual: https://pichenette.readthedocs.io/en/latest/modules/beads/
- Beads release news: https://synthanatomy.com/2026/10/mutable-instruments-beads-is-now-open-source-the-clouds-reinvention.html
- Mimeophon manual (PDF, extracted locally): https://cdn.shopify.com/s/files/1/0234/8001/files/mimeophon-manual.pdf?98
- Nebulae v2.1.2 manual (PDF, extracted locally): https://static1.squarespace.com/static/56feccc7a3360c08ffa34ed4/t/661ff2f863c3c8288c2e5dea/1713369849272/Nebulae_v2.1.2.pdf
- Morphagene secondary: https://signalflux.org/morphagene , https://www.soundonsound.com/reviews/make-noise-morphagene
- SP-404MKII: reference manual v5.50 PDF (extracted locally) https://static.roland.com/assets/media/pdf/SP-404mk2_v550_reference_eng04_W.pdf ; looper page https://static.roland.com/manuals/sp-404mk2_reference_v550/en-US/8584103589852939.html ; https://articles.roland.com/sp-404-djfx-looper-and-how-to-use-it ; https://www.soundonsound.com/reviews/roland-sp-404-mkii ; https://www.roland.com/global/products/sp-404mk2/
- Bitbox MK2 2.1 manual (PDF, extracted locally): https://1010music.com/wp-content/uploads/2023/03/bitbox-mk2-2.0-user-manual-2023-03-01-clean.pdf

Not verified, treat as gaps:
- **Lupa**: two searches found no Make Noise module by that name. Nothing below is claimed about it. Possibly a misremembered name (Phonogene? Mimeophon's sibling?). Ask Emory which module he means.
- Morphagene manual direct URL: 404 / 403. Morphagene facts come from signalflux and SOS plus the search-result snippet of the manual. **Morphagene's time-stretch algorithm is not documented in anything fetched**; the implementation section below is inferred and marked so.
- Blackbox / Blackbox Pro: no manual fetched. Bitbox MK2 manual used as proxy (same firmware lineage). "Mutate" is not a term in the Bitbox manual; closest real features are Slice Seq, Stagger, Scatter, per-param modulation.
- Beads files not read: grain.h, delay_grain.h, wavetable_*; Clouds spectral/phase vocoder files. Beads buffer sizes are not stated in processor.cc.

---

## 1. Make Noise Morphagene

**Mechanism (as documented).**
- Reel = up to ~2.9 min stereo 48 kHz 32-bit float on SD (SOS says 32 reels; secondary snippets say 300 splices per reel max). The reel is cut into **Splices** (marker list). Splice = the "loop".
- **Gene Size**: fully CCW = play whole splice straight. Turning CW shrinks the looping window ("Gene", a grain) inside the splice.
- **Slide**: start offset of the Gene inside the splice. Dead when Gene Size is full CCW (signalflux, search snippet).
- **Morph**: spacing/overlap of successive Genes. Min = one Gene with a gap; rising = stutter, then overlap; roughly 10 to 2 o'clock = 2 to 4 overlapping Genes; fully CW = per-Gene random pitch and pan (SOS, signalflux). With a clock patched, Morph below ~10 o'clock = **Gene Shift** (playhead steps to the next Gene each clock pulse), above = **Time Stretch** (Genes warped to clock rate, pitch unchanged; SOS: stretch does not track 1V/oct so vari-speed becomes pure pitch).
- **Organize**: selects the splice. CV it from a sequencer/random to pick hits. Shift + clock advances splices.
- **Vari-Speed**: +12 st forward, +26 st reverse, centre = stopped. SOS: overdub with pitch shift accumulates transposition each pass.
- **SOS** (sound-on-sound) knob: crossfades input vs own playback into the record path = feedback/overdub.
- Outputs: envelope follower, end-of-gene trigger (EOSG), end-of-splice.
- Splice workflow: Splice button drops a marker at playhead; Rec+Splice starts a new splice and records into it; Shift+Splice deletes; patch EOSG into Splice input with short Genes while scrubbing Slide to auto-generate many markers (signalflux).

**Implementation reading (inferred, not documented).** Gene = (splice_start + slide*splice_len, len = gene_size*splice_len), read with varispeed ratio; Morph sets `hop = gene_len * (1 - overlap)` for Gene starts; up to 4 concurrent voices with equal-power window; Time Stretch = advance the *gene start* at the clock-derived rate while each Gene is read at pitch ratio 1 (i.e. granular stretch, same family as Clouds `stretch` mode in section 4).

**Workflow.** Record a take, slice at hits, perform by CV-selecting splices (Organize) while Gene Size / Slide / Morph move. The splice is the unit, not a time grid. Hits are stored as splices; gene shift steps *inside* a hit.

**Sound.** Tape-splice collage: stutters at small Morph, jitter-buzz, sustained tones where Genes overlap, stereo smear from random pan/pitch at max Morph. Never loses the original attack unless you shrink it.

## 2. Make Noise Mimeophon (multi-zone repeater, Tom Erbe firmware)

Mechanism (from the manual):
- Input is written continuously into **8 nested Zones** (all written at once; larger Zone contains smaller; repeats of small Zones are also written into large ones). Rate ranges: Z0 1.3-20.4 ms, Z1 20.4-81.6 ms, Z2 81.6-326.5 ms, Z3 163-653 ms, Z4 326-1306 ms, Z5 653 ms-2.6 s, Z6 1.3-5.2 s, Z7 2.6-41.8 s. Zone switching = instant large time jump with **no Doppler** (crossfade).
- **Rate** = continuous delay time inside a Zone (changing it makes tape-style pitch drag). **microRate** input = dedicated Doppler modulation (1V/oct in Z0, linear elsewhere).
- **Tempo input**: Rate quantizes to divisions/multiples of the clock via a "slew-less crossfade" (jump, no Doppler). Ratio set across the knob: x2, x1 3/4, x1 2/3, x1 1/2, x1 1/3, x1 1/4, 1/1 (~12:30), then /1 1/4, /1 1/3, /1 1/2, /1 2/3, /1 3/4, /2; Zone changes multiply by powers of two. Clock range 0.25-50 Hz. Two pulses establish tempo (tap).
- **Skew**: left and right Rates move in opposite directions. **Ping-pong** swaps feedback paths.
- **Repeats** = feedback, to beyond infinite. **Hold**: stops writing, freezes the loop non-destructively; Repeats then sets the **start point** within the zone. **Flip**: reverse read; in Z0/Z1 flipping every ~70 samples = "Total Protonic Reversal" distortion (audio-rate Flip modulation is a timbre source).
- **Color** (filter/saturation in feedback; BBD-to-tape-to-digital), **Halo** (diffuse smear injected into feedback).
- Rate Out: pulse at repeat rate (OR of L/R).

Workflow: sequence Zone from the sequencer ("Repeater Eater"): each step a different repeat character (Karplus, flange, echo, phrase loop). Hold + Zone 7 + Repeats knob = browse minutes of history.
Sound: from Karplus/comb/flange up to phrase looping within one control; clean rhythmic interlock because zones relate by powers of 2.

Portable idea: **nested power-of-two zones fed in parallel + clock-ratio table + crossfade (no slew) on ratio change.** That is the glitch idiom: jump, don't glide.

## 3. Lupa
Not found (see section 0). Skipped.

## 4. Mutable Instruments Clouds (MIT, read)

Files: `clouds/dsp/{granular_processor.cc, granular_sample_player.h, grain.h, audio_buffer.h, looping_sample_player.h, wsola_sample_player.h}`.

**Buffer** (`audio_buffer.h`):
- Ring buffer template `<Resolution>`: 16-bit int16, 8-bit dithered (error-feedback), 8-bit mu-law (`Lin2MuLaw`; silence = 127 not 0), 8-bit plain.
- `kInterpolationTail = 8`: first 8 samples mirrored past the end so interpolating readers never branch on wrap.
- Read interpolation: ZOH, linear, Hermite (cubic); position is 16.16 fixed point (`phase>>16` index, low 16 bits fraction).
- Freeze: `WriteFade(in, size, stride, write)`. While frozen the main buffer is not written; a 256-sample `tail_` keeps recording so on unfreeze it crossfades (`kCrossFadeSize = 256`). Reviewer note: possible off-by-one on `tail_[256 - counter]` at counter 0.
- `granular_processor.cc`: mono = large buffer ~120 k samples (+FX workspace), stereo 64 k + 64 k. 8/16-bit and `low_fidelity_` (downsample factor via `src_down_/src_up_`). Grain count `(mono ? 40 : 32) * (low_fi ? 23 : 16) >> 4` = 40/32 (normal), 57/46 (lo-fi).

**Four playback modes** (switch in `ProcessGranular`): GRANULAR, STRETCH (WSOLA), LOOPING_DELAY, SPECTRAL (phase vocoder; does not write to the buffer).

**Grain scheduler** (`granular_sample_player.h`), per sample:
```
overlap = overlap^3;                         // cubed: sparse low end
target_num_grains = max_num_grains * overlap;
p = target_num_grains / grain_size_hint;     // per-sample start probability
space_between_grains = grain_size_hint / target_num_grains;
seed_probabilistic  = rand() < p && target_num_grains > num_grains_;
seed_deterministic  = grain_rate_phasor >= space_between_grains;  // phasor resets on start
seed = seed_probabilistic || seed_deterministic || seed_trigger;
```
- `use_deterministic_seed` (set when density < 0.5) forces p=-1 so only the phasor path fires = **regular, clockable grains**. Otherwise phasor is reset to -1000 each call = probabilistic cloud. Density has a dead zone 0.47-0.53 (overlap zero) so centre = off.
- External trigger input consumed by the first grain started in the block (= a drum-hit-triggered grain).
- Free-slot list built each block (`FillAvailableGrainsList`); grain started only if a slot exists.
- Grain size from LUT `lut_grain_size[size]`, forced even; shortened when pitching up (`min(size, buffer*0.25/pitch_ratio)`); smoothed hint coeff 0.1.
- Position: `start = buffer_head - (position * available + eaten_by_play_head)`, `available = buffer_size - grain_size*pitch_ratio - eaten_by_record_head` (reads only the part of the ring not about to be overwritten).
- Pitch: `phase_increment = ratio * 65536` (16.16).
- Pan: `0.5 + spread*(rand-0.5)`; mono = sine LUT equal-power, stereo = linear law.
- Gain compensation: `1/sqrt(num_grains-1)` (fast carmack rsqrt) smoothed (0.9 / 0.2 slope, then 0.01 one-pole); extra `window_gain` correction `1+2*window_shape`.
- Quality by slot: last quarter of the pool drops to MEDIUM interpolation (`num_midfi_grains = 3/4 * max`).

**Grain** (`grain.h`): `Start(pre_delay, buffer_size, start, width, phase_increment, window_shape, gain_l, gain_r, quality)`. `pre_delay` lets a grain start mid-block (sample-accurate scheduling). Envelope phase advances `2/width`, folded into a triangle; `window_shape >= 0.5` blends triangle to LUT window (smoothness), `< 0.5` = triangle * slope clamped to 1 (trapezoid/rectangle-ish). Phase 2.0 writes `-1` sentinel = grain done. Rendered into a scratch envelope buffer first, then buffer read x gain, `OverlapAdd` into output.

**Looping delay / freeze** (`looping_sample_player.h`): unfrozen = delay line (read delay glides with coeff 0.00005); frozen = loop of `loop_duration = (0.01 + 0.99*size^3) * max_delay` starting at `position * max_delay * 15/16`; 64-sample crossfade on every loop wrap (`kCrossfadeDuration`, capped by pitch). **Tap tempo**: trigger measures interval; if > 128 samples it becomes `tap_delay`, `synchronized_ = true`, loop length = tap period, pitch forced to 1 (this is the clock-lock hook).

**WSOLA stretch** (`wsola_sample_player.h`): window up to 4096 samples (`kMaxWSOLASize`), size range 1/32-1 of that; sign-bit packed correlator (`ReadSignBits`, 1 bit/sample) searches ~2 windows around target for best splice point; two overlapped `Window` objects; pitch smoothed max 12 st per window.

**Feedback / freeze / reverb** (`granular_processor.cc`): feedback signal `fb_` = output **before reverb**, HP at `(20 + 100*fb^2)/sr`, added to input through soft limiter x `fb_gain = feedback * (1 - freeze_lp_)`. `freeze_lp_` one-pole 0.0005 so freeze fades feedback and (with freeze) boosts reverb `feedback*(2-feedback)*freeze_lp_`. Diffuser after grains: amount `(texture-0.75)*4` in granular mode.

**Sound:** the "cloud" is dense overlap-add with equal-power gain; Texture at low = hard rectangular-ish grains = gritty rhythmic chatter; lo-fi/mu-law modes add noise floor and aliasing; freeze + feedback = infinite smears.

## 5. Mutable Instruments Beads (MIT, read)

Beads is Clouds' successor. Repo `beads/dsp/` (32 files; delay_grain, delay_granular_player, delay_controller, granular_player, granular_processor, trigger_generator, randomized_parameter, grain_envelope, multitap_delay, wavetable_*, synth, processor).

**Quality ("media") modes** (`processor.cc`): DIGITAL 48 kHz clean; VINTAGE_DIGITAL 32 kHz, dry quantised to 12 bit (`x*4096/4096`); CLEAN_TAPE 24 kHz; DIRTY_TAPE 24 kHz, mu-law round trip on dry + wow/flutter. Manual: record time 4 s (48k/16b stereo) to 32 s (24k mu-law mono). Non-digital modes = "caveman" reverb tuning.

**Trigger generator** (`trigger_generator.cc`, density -> trigger stream, this is the scheduler):
- Density knob in 3 zones: `< 0.48` periodic train, rate = `130.81 Hz * 2^(-density*16 oct) * fm` (16 octaves, down below 1 Hz), regularity 1; `> 0.52` **randomized train**, same law but each interval multiplied by a random ratio `-1/ln(0.1 + 0.9*rand)` (exponential-like), regularity 0; 0.48-0.52 dead zone.
- **Clocked mode** (external gate + seed locked): `RenderDivider`. Below 0.48 density picks a division from `{1,2,3,4,6,8,12,16}` (`density*2.15` through a quantizer). Above 0.52 clock passes through with probability rising with density: accept if `rand < probability && (pulse_count % division) == 0`. Accepted pulses retarget the free-running phasor so output tracks tempo. If clocks faster than 48 Hz it becomes audio-rate phasor tracking. 4 s timeout resyncs.
- Outputs per sample: trigger, gate, `fractional_sample` (sub-sample timing), regularity, phase.
- Seed button/external gate OR'd = burst trigger in gated mode; tapped seed button = tap tempo for delay.

**Attenurandomizer** (`randomized_parameter.h`): per-grain parameter (time, size, shape, pitch) = base + CV + random. Knob negative = randomization depth; with CV, only negative side randomizes with depth `cv*|a|`. Distributions: `CenteredUniform = 2u-1`; `PseudoGaussian = 4u^3 - 6u^2 + 4u - 1` (cheap bell); blend factor `a>0 ? a : min(1, a*rand*-3)`; a random-walk object (SmoothStep between uniform targets, rate 0.25x/4x) for coherent drift. Pitch range +/-24 st via SemitonesToRatio.

**Grain player** (`granular_player.h`):
- `kInstantCrossfadeTime = 5 ms`, `kSimpleSchedulerThreshold = 25 ms`, `kPreemptiveCrossfadeTime = 100 ms`, `max_grain_duration = 4 s`.
- Duration: `2^(-shortness*108/12) * max_duration` (108 st = factor 512; min ~7.8 ms).
- Amplitude `1/sqrt(active+1)`; pan spread `0.5 * active * total_spread`.
- **Voice stealing**: fixed array, priority list; when a new grain starts, 4 likely victims are `FadeOut`'d. Mono mode rotates front to back with fade `min(interval, 5 ms)`. Poly fast arrivals (<25 ms): steal the front, fade times `{interval+1, instant, instant, preemptive}`; slower: `partial_sort` by least remaining time, fades `{instant, instant, interval, preemptive}`. Never clicks, never exceeds the pool.

**Grain envelope** (`grain_envelope.h`): single `shape` 0..1 morphs Square -> Decay -> Bell -> Reverse via (attack, sustain, release) fractions:
```
sustain = max(1-3s, 0); s' = max((s-1/3)*1.5, 0);
attack  = s'<0.5 ? 4 s'^3 : s';  release = (1-attack)*(1-sustain);
smoothness = attack<0.5 ? 2*attack : 2-2*attack;
value = lerp(base, SmoothStep(t), smoothness)  // attack base=t, release base=t^4
```
(shape 0 square, 1/3 decay (instant attack, quartic release = a percussive hit), 2/3 bell, 1 reverse swell).

**Sound:** more articulate than Clouds: "Decay" envelope with short size gives tickly hi-hat/click grains; "Reverse" gives reverse-snare swells; clocked division/probability gives rhythmic dropouts locked to tempo; tape modes dirty it.

**Beads license/trademark**: code MIT, hardware CC BY-SA 3.0 (secondary report, German page via search; synthanatomy confirms MIT). "Mutable Instruments" name is trademarked; do not use it in product naming. Keep copyright notice in copied files.

## 6. Qu-Bit Nebulae v2 (manual read)

- **Two engines**: phase-vocoder (time-stretch/freeze, spectral) and granular, crossfaded by **Blend**. File mode (samples from USB) and Live mode (record input into a buffer, 5 min stereo 48 kHz 24-bit).
- Controls: **Speed** (time-stretch independent of pitch), **Pitch**, **Start** (offset), **Size** (loop length; relative), **Density** (min = one grain every few seconds, max = audio rate "sample-reduced copy"), **Overlap** (grain size from 1% to 600% of grain period; when "secondary freeze" and density min, size is fixed 500 us - 2 s), **Window** (7 types blended, soft left to hard right), **Freeze** (latching; pauses position and holds spectral content), Reset, Record, Pulse out (loop reset).
- **Secondary functions (hold Source)** = the randomization layer: Blend=granular FM index; Pitch=random pitch deviation +/-2 oct; Start=probability grains come from a random loop position instead of the playhead; Size=random pan; Density=random **time displacement** per grain up to 10 s, independent L/R; Overlap=random size deviation +/-100% L/R; Window=**random grain muting** 0-99% (stochastic masking, independent L/R).
- Hold Source + Freeze = Freeze gate becomes a **grain trigger input**; with Density at min, the internal clock stops and only external triggers make grains ("burst generator", "rapid explosions").
- Circular Record mode: continuous overwrite recording (no loop end), Blend = input level. Recording locks speed/start/size to compute buffer length.

Sound: pad-like granular wash and spectral freeze at high Blend; at high density + short Overlap = sample-rate-reduced grit; random mute + trigger-in = stuttering gated textures.

Take: **random grain muting (stochastic masking), time displacement, and trigger-in bursts** are the cheapest high-value glitch ideas here.

## 7. Roland SP-404MKII (manual 5.50 read)

- **Bus architecture**: BUS 1 and BUS 2 are performance buses driven by 6 FX buttons + CTRL 1-3 (BUS FX button toggles which bus the knobs address). Routing Type A = serial, Type B = parallel. BUS 1/2 feed BUS 3/4 in series (master FX; "favorite" snapshots). DRY bus bypasses BUS1/2 and can be placed after BUS 4 or before BUS 3. Each sample is assigned to BUS1 / BUS2 / DRY by pad. Side-chain compression available from any bus. MUTE BUS (Shift+BUS FX) cuts input into BUS1/2 so reverb/delay tails ring out. EFX effect parameters are persistent across projects (SOS).
- **DJFX Looper** (manual appendix): `LENGTH 0.230-0.012 s` (12-230 ms loop!), `SPEED -100..100` (negative = reverse, 0 = stop, positive = forward; a turntable-style varispeed on the loop), `LOOP SW` on/off. CTRL 1 = length, CTRL 2 = speed/direction, CTRL 3 = on/off per Roland article. Mechanism = continuous capture into a tiny ring, loop switch freezes the last LENGTH ms and replays at SPEED. This is a **beat-repeat/stutter/scratch** primitive.
- **Scatter** effect: swaps the loop playback in steps, "altering playback direction and gate length"; TYPE 1-10, DEPTH 10-100, SPEED single/double. **Downer**: cyclic slow-down depth/rate (2/1 .. 1/32), optional pitch compensation. **Vinyl Sim** (303/404 variants): COMP, NOISE, WOW/FLUT, FREQUENCY; **Cassette Sim**: TONE HISS AGE DRIVE WOW/FLUT CATCH. **Lo-fi**: PRE FILT, LOFI TYPE 1-9, TONE.
- **Resampling**: RESAMPLE button samples playback incl. effects (Routing Mix) for 1-32 measures or infinity; pattern resample re-records the pattern. **Skip-back sampling**: always-on rolling buffer of LINE OUT (default 25 s, max 40 s; starts when level exceeds Auto-Trig; pauses after 3 s below it). **Looper** (MARK key mode): record up to 16 s, MEAS Free/1/2/4 measures, overdub with RESAMPLE lit, Feedback Rate 0-100 %, BPM 40-200, Play-rate 1-199 %, BUS can be DRY/BUS1/BUS2/LOOPER (LOOPER = effects bypassed on looper playback).
- Sequencer: 480 ticks/quarter, 1-64 bars, Roll button, Motion recording of effect params.
- Beatmaker live flow (SOS, Roland): trigger samples/patterns through BUS FX, play CTRL knobs, snapshot good passages with skip-back to a pad, rebuild the set from resampled pads. SOS: sampling length cannot be preset/synced to tempo (except bounce). Resampling is the compositional loop.

Sound: lo-fi, compressed, wobbly "dusty" grit; fast reverse/stutter chops; pitch-down glue (Downer, Vinyl wow).

## 8. 1010music Bitbox MK2 / Blackbox (Bitbox manual read; Blackbox not fetched)

- **Pad modes**: Sample, Clip, Slicer, Granular, NewRec, NewMulti.
- **Slicer**: slice from Auto Scan (threshold = transient sensitivity), manual Split/Join, or Slice-to-grid. Per-trigger **SliceSeq**: None, Forward, Backwards, **Random**, **Stagger** (forward a few, back a couple, repeat). `Slice` parameter is a modulation target (MIDI, CV, LFO, EXT). `PlayThru` (play past slice end) and `Loop Mode`.
- **Clip mode / clip launcher**: `QuantSize` None...1/64...1 bar...2 bars quantizes **start and stop** to the grid; `Sync` re-aligns playback to clock increments while a note sustains (clip jumps ahead/back "to the next selected sync increment"; stutter if BPM differs a lot); `BeatCount` Auto/1..512 (detects from ACID tag, else assumes 4/4 and power of two beats, tempo near clock).
- **Granular pad**: grains of ~10-200 ms: `GrainSize` 0-100 % (~20 ms-1 s), `Density` (below 50 % sparse, 50 % ~3 grains, above constant overlap), `Scatter` (distribution evenness when density < 50 %), `Speed` 0-200 % (traversal through file, modulation target), `Window` (read window around playhead, 0 = same point, 100 % = few seconds), `PanRnd`. Primary use: loop crossfading and texture from a sample.
- Every pad param can take up to 3 mod sources; LFO per pad (2.0).
- RecQuant (rec start/stop quantised 1/16 etc.), MIDI-triggered recording (2.1).

Workflow: chop breaks to slices, trigger/random-walk the slice index from MIDI/CV, quantize launches to bar, resample out. Sound: tight, controlled "chopped break" glitch.

---

## 9. Cross-instrument synthesis

| Idea | Who | Why it matters for hard drums |
|---|---|---|
| Parallel nested power-of-two zones + ratio table + crossfade on change | Mimeophon | Repeats always in time; jump not glide |
| Slice markers on a captured buffer, index selected by CV/random | Morphagene Organize, Bitbox SliceSeq (Stagger) | Re-sequence the same hits |
| Gene Shift (advance the playhead by one grain per clock) | Morphagene | Hard, tempo-locked machine-gun stutter |
| Density-zone split: deterministic / dead zone / random | Clouds, Beads | One knob goes grid-locked to chaos |
| Per-grain random: pitch, pan, size, time displacement, start position, mute | Nebulae, Beads attenurandomizer | Controlled generativity |
| Percussive grain envelope (Decay shape), 7-20 ms grains | Beads grain_envelope | Click/chatter rather than pad wash |
| DJFX loop LENGTH 12-230 ms + SPEED negative/zero | SP-404 | Tape-stop/reverse/scratch of a 1-bar loop |
| Skip-back always-on buffer, capture AFTER the good part happened | SP-404 | No "hit record" lag |
| Bus routing: wet/dry/serial/parallel + MUTE BUS tail-ring | SP-404 | Performance mixing |
| Mu-law 8-bit / lowered rate quality tiers | Clouds, Beads | Free grit; also cuts memory/CPU |

---

# STEAL FOR EMGOR: GRAINBUS (working name)

A live-resample granular + splice engine that always records the drum bus and re-sequences it, clock-locked to PMOR's sequencer. Target host: `engine/` (C++ on Pi 5). Same module should drop into NEPTR as a Csound UDO / C opcode later (NEPTR does 8ch FX + looper, so it can sit as a "drum-bus mangle" FX on a send).

## 9.1 Buffer architecture

1. **Always-on capture ring** (the SP-404 skip-back idea + Clouds ring).
   - Stereo float32 at 48 kHz. Length 16 s default = 16*48000*2*4 = 6.1 MB; a **bar-quantized length** is better: `ring_len = N bars * samples_per_bar` re-evaluated on BPM change *only at bar boundaries* (to avoid a seam). Use 8-bar rings to start (128 steps).
   - Write head = free-running, never stops. **Freeze = stop writing** (Clouds `WriteFade` pattern): while frozen, a 256-sample tail keeps recording and crossfades back on release.
   - Copy Clouds' `kInterpolationTail = 8` mirrored samples so every interpolated read skips wrap branching.
   - Store a parallel **transient log**: per sequencer step (ticks from `clock.cpp`) write `(ring_write_index, step_index, voice_mask, velocity)`. This is the key: the buffer is not an anonymous waveform, each drum hit has a known sample offset, so **slices are free** (no scan needed). Bitbox needs Auto Scan, you don't.
2. **Optional per-voice capture** (kick, snare, hats separately, 3-4 stems): same ring format; lets the player mangle hats without the kick (you can then solo the stem going into grains). Feeds from the drum voices before the mixer. Start with a single drum-bus tap, add stems after.
3. **Freeze snapshot banks**: 4 slots x (up to 1 bar to 4 bars) copied from the ring on demand (memcpy of a range, bar-aligned), so the ring keeps rolling while a snapshot is performed from. This is "Morphagene reel/splice" without SD (RAM is plentiful on Pi 5). Optionally dump snapshot to disk as WAV (user-sample compatibility with `sampler.cpp`).
4. **Quality tiers** (Beads media): 32-bit float clean; 16-bit; 12-bit/24 kHz drop; mu-law 8-bit. Implementation: a "bit reducer" applied on *write* to a second ring (cheap) so dirty-mode is genuine quantization, not a post-FX.
5. **Memory/CPU**: Pi 5 can run 64 Hermite grains easily; copy Clouds' quality-by-slot (top quarter of the pool uses linear instead of Hermite). Keep audio thread allocation-free; pools sized at init.

## 9.2 Modes (one engine, four read behaviours)

| Mode | Algorithm | Portable from |
|---|---|---|
| **RETRIG** (stutter) | Loop segment of ring of length `L = clock_div * step`, restart on grid; crossfade 64 samples on each wrap; speed/reverse/stop = DJFX-style | Clouds `looping_sample_player.h` (loop crossfade, tap-synced loop length), SP-404 DJFX |
| **SLICE-SEQ** | Slice = start offset of a logged hit; next slice chosen by Forward/Back/Random/Stagger/Markov/pattern; played as a 1-voice grain with percussive window | Bitbox SliceSeq; Morphagene Organize; Beads grain envelope |
| **GRAIN CLOUD** | Clouds/Beads scheduler (density, deterministic vs probabilistic, pre_delay sample-accurate start) | Clouds `granular_sample_player.h`, Beads `granular_player.h` |
| **STRETCH** | Time-stretch the last bar to a fraction of speed while keeping drum pitch: WSOLA or gene-shift | Clouds `wsola_sample_player.h`; Morphagene Gene Shift |

## 9.3 Grain scheduling clocked to the sequencer

Use the sequencer's tick counter (PMOR clock is 480 ppqn? confirm in `engine/clock.h`; SP-404 uses 480) as the master time. Per audio block:

1. Compute `tick_of_sample[i]` by linear interp from the clock state. Any event that lands in block gets a **sample-accurate `pre_delay`** (Clouds `Grain::Start` pre_delay) so trigger jitter is zero.
2. **Rate law (Beads density zones, clock-aware)**: knob `d` in [0,1]:
   - `d < 0.48`: **grid mode**. Choose from a division table (Beads `{1,2,3,4,6,8,12,16}` plus triplets: 1/4, 1/8, 1/8T, 1/16, 1/16T, 1/32, 1/32T, 1/64). Fire a grain each division. Deterministic, perfectly locked.
   - `0.48 .. 0.52`: dead zone (grains off). Also a palatable "kill" for the performer.
   - `d > 0.52`: **probability mode**. Per grid slot (at the finest division), fire with probability `p(d)` from 0 to 1 (Beads `RenderDivider` upper branch: `rand < p && pulse_count % div == 0`). Use a seeded PRNG per pattern step (Clouds `use_deterministic_seed`: reproducible chaos) with a "lock" button to hold the seed (repeatable generative loops) and "unlock" to vary.
   - Extra: **Euclidean(k, n)** and **Stagger** index walk as alternatives to division/probability.
3. **Grain length** (Beads `ComputeGrainDuration`): `len = max_len * 2^(-shortness*9)` (108 st = 9 octaves; 4 s -> 7.8 ms). Give two modes: *free* (ms) and *sync* (a note value: 1/16, 1/32 ... so a grain exactly equals a step; avoids phasing against the groove).
4. **Window**: Beads shape morph (Square -> Decay -> Bell -> Reverse) is the default; for drums lean Decay (instant attack, t^4 release = natural drum envelope) and Square (hard gate = digital chop). The code in section 5 is directly reusable.
5. **Read position (where in the capture)**: modes:
   - `playhead`: ring write head minus `k` steps (what just happened),
   - `slice`: start of the hit from the transient log (hit index chosen by SliceSeq),
   - `bar-lock`: same step in the previous bar(s) (read at `now - N*bar`), good for call-and-response variations of the groove,
   - `random` within window (Nebulae "Start probability", Bitbox "Window").
6. **Per-grain randomizers** (Beads attenurandomizer: uniform/pseudo-gauss, random walk for drift): pitch (+/-12 st in semitone steps or 0 ), pan, size, position, reverse-probability, **mute probability** (Nebulae random muting), **time displacement** (Nebulae: grain fired at the grid but heard later by 0..N sixteenths, i.e. micro-timing swing / ghost-flam).
7. **Burst mode** (Nebulae trigger-in + Beads gated): a pad press fires `n` grains at ratio r (ratchet roll with ramping density or pitch) then stops.
8. **Voice management**: fixed pool 32/64 grains, Beads steal policy (fade-out victims 5/25/100 ms) so overload never clicks. Normalise `1/sqrt(active+1)`.
9. **Quantize recompute only at bar boundary** for anything that changes ring length or rate base, to avoid seam artefacts.

## 9.4 Feedback and routing (re-sequencing the drum bus)

```
drums -> [drum bus] ----------------------------> dry mix
            |                                       ^
            +--> ring writer (capture, freeze)      |
                       |                            |
                 GRAINBUS reader (modes) -> wet fx -> wet mix --+--> out
                       ^                       |
                       +---- feedback (HP, softclip, x(1 - freeze)) <--+
```
- Feedback tap taken **before** the reverb/FX send (Clouds comment; avoids runaway reverb tails) with HP at `(20 + 100 fb^2)/sr` and a soft limiter (copy `granular_processor.cc` fb path).
- Write source switch: (a) dry drums only (clean re-sequencing, no feedback), (b) drums + wet feedback (SOS, Morphagene/Mimeophon style evolving), (c) **post-bus resample** (pattern resample, SP-404). All three are bus routing flags, as in SP BUS A/B.
- Two buses (SP-404 idea): GRAINBUS-1 = clock-locked grid chop; GRAINBUS-2 = free cloud. Selectable per-drum-voice send (kick dry, snare+hat to bus).
- **Mute bus / tail ring**: gate the input to the feedback loop while the tail rings out. A "dump" gesture.
- Output stage: quality tier (mu-law/12-bit), optional wow/flutter or vinyl, then drum mix glue (the SP-404 "compressor" feel).

## 9.5 Gesture mapping (neuralgrid: 4 FSR, 4 softpot ribbons, 4 lidar, 8x8 grid)

Principle (Emory): change by playing; one gesture = one audible axis; no menus.

**FSR (4 pressure pads) = bursts and holds** (hits, momentary)
- FSR1: **Stutter/Retrig**: pressure maps to loop length (light = 1/4, hard = 1/32 or ratchet density), hold = loop running, release = out. Latch on a threshold flick.
- FSR2: **Freeze / capture** (squeeze to freeze ring; harder squeeze = nested hold longer; release crossfades back). "Freeze + feedback" like Clouds.
- FSR3: **Burst/ratchet** grain roll (pressure = density and pitch ramp up).
- FSR4: **Reverse / tape-stop / Downer** (pressure = speed from +1 -> 0 -> -1, SP-404 SPEED knob).

**Ribbons (4 softpots) = position-like absolute axes**
- R1: **Slice select** (position along ribbon = slice index; slide gives Stagger-like scrub; drag fast = machine gun slicing).
- R2: **Slide / window position** inside the bar (Morphagene Slide).
- R3: **Grain size** (left short click, right long) with unit snap to note values on a toggle.
- R4: **Pitch** quantised to scale; or **feedback** amount.

**Lidar (4 distance)** = continuous no-touch macros:
- L1: **density / probability** (d knob law; near = dead zone, far or near ends = chaos (choose which)).
- L2: **grain random depth** (all attenurandomizer amounts together).
- L3: **window shape morph** (Square -> Decay -> Bell -> Reverse).
- L4: **mix / feedback / quality tier** (hand away = dry; hand close = lo-fi + wet).

**Grid (8x8)**: rows = `division` (1/4 .. 1/64) or mode; columns = snapshot slot / slice index (8 slices of a bar = 8 columns); a held cell sets the loop. The grid's free axes make it a **Slicer launcher** (Bitbox QuantSize launch: press quantized to bar/beat).

Mapping rules: lidar has no zero, so combine with an FSR "gate" (macro active only while a pad is held) to avoid spurious chaos; slew all continuous controls (one pole at ~10 ms, except the FSR retrig which should be tick-quantized).

## 9.6 Stages to build

1. Ring + transient log + RETRIG (loop length by division, speed/reverse via DJFX law, 64-sample crossfade). Verify clock lock with a click track via `tests/`.
2. SLICE-SEQ with Forward/Back/Random/Stagger and drum-hit logging.
3. Beads grain scheduler (density/prob/division zones), sample-accurate `pre_delay`.
4. Randomizers + mute + time displacement.
5. Feedback + freeze + bus routing, quality tiers.
6. Gesture map and persistence (seed lock, snapshot banks) in `store/`.
7. NEPTR port (Csound opcode wrapping the same C++ class).

## 9.7 What is directly portable from Mutable (MIT)

License: Clouds/Beads source is MIT, Copyright Emilie Gillet; hardware design files under CC BY-SA 3.0 in places. Rule: keep the copyright + MIT notice in every file that contains copied code; do not use the "Mutable Instruments" name or Clouds/Beads trademark in the product name or UI.

**Directly usable (self-contained, minor changes):**
- `clouds/dsp/audio_buffer.h`: ring buffer with interpolation tail, ZOH/linear/Hermite reads, mu-law/8-bit/16-bit storage, `WriteFade` freeze crossfade. Needs `stmlib` (`Lin2MuLaw`, `MuLaw2Lin`) copied too.
- `clouds/dsp/grain.h` + `granular_sample_player.h`: grain object with `pre_delay`, 16.16 phase, per-quality interpolation, window shape; scheduler (probabilistic + deterministic + trigger) and `1/sqrt` gain normalisation.
- `beads/dsp/granular_player.h`: voice-steal priority list with fade times (5 / 25 / 100 ms). Cleaner than Clouds' "free slot only" policy.
- `beads/dsp/grain_envelope.h`: the shape morph (Square/Decay/Bell/Reverse). Extremely useful for drums: tiny and dependency-light (needs `SmoothStep`).
- `beads/dsp/trigger_generator.cc`: density zones, division table, probability divider, audio-rate clock tracking; replace its clock input with PMOR's tick events.
- `beads/dsp/randomized_parameter.h`: attenurandomizer incl. pseudo-gaussian and random walk.
- `clouds/dsp/looping_sample_player.h`: loop + crossfade-on-wrap, tap-tempo-driven loop length.
- `clouds/dsp/wsola_sample_player.h`: only if you need real STRETCH; correlator is sign-bit packed (cheap on Pi). Needs `clouds/dsp/correlator.h` (not fetched).

**Needs adaptation:**
- stmlib dependencies (`SemitonesToRatio`, `Random`, `SmoothStep`, `SLOPE`, `CONSTRAIN`, LUTs `lut_grain_size`, `lut_xfade_*`): copy needed pieces or reimplement (small).
- Fixed-point 16.16 reads and `int16_t` ring: fine on Pi 5, but you can use float positions with double for phase if you want >24-bit accuracy over long rings (a 16 s ring = 768 k samples; 16.16 gives max 65 k samples per index reach in some paths, so check `phase >> 16` int32 overflow if you enlarge the ring beyond a few seconds - Clouds buffers are small).
- Clouds quality-by-slot logic and `kMaxNumGrains = 64`: keep.
- Hard-coded STM32 assumptions: `PROGMEM`, CCM section attributes, block size assumptions (`kMaxBlockSize`), hardware codec rate constants.
- Beads' hardware-tuned dry/wet and reverb: skip; use PMOR's own FX.

**Do not port:** Clouds spectral/phase-vocoder (heavy, not needed for drums), the diffuser/reverb unless PMOR FX lacks a suitable one (`engine/fx_v2.cpp` already has FX).

## 9.8 Risks / open questions
- PMOR clock resolution (ppqn) and ability to expose a per-block tick->sample map: check `engine/clock.h`/`transport_link.cpp`.
- Real-time safety: pools preallocated; ring size recomputation only on bar boundary.
- Drum-bus feedback can run away: keep soft limiter + HP; add a hard `kill` gesture (FSR5 or a grid key) that zeros feedback and mutes input to the loop.
- Time-stretch parts are not verified against Morphagene's real algorithm; use WSOLA from Clouds as the reference.
- Lupa unidentified (ask).
- This document's Mimeophon / Nebulae / SP-404 / Bitbox numbers come from the manuals as extracted by pypdf/WebFetch; cross-check before quoting in a paper.
