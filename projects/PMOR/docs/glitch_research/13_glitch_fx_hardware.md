# 13. Hardware glitch / buffer / granular FX: mechanisms and what to steal

Written 2026-12-10. Target: PMOR (C++ engine, Pi 5) played from neuralgrid (8x8 pads with pressure, 4 FSR, 4 softpot, 4 lidar), plus NEPTR/Csound.

Evidence labels used throughout:
- **[doc]** stated in a manual or vendor page I read (URL given).
- **[review]** stated by a reviewer.
- **[inferred]** my reconstruction of the mechanism; no vendor states it. Treat as design, not fact.
- **[gap]** I could not find it.

Corrections to the brief:
- **Eventide "Beat Divider" is not an Eventide product.** Searches return only a Tangible Waves clock-divider module and Eventide's DDL-500 "Tap Divider". Not covered. [gap]
- The nearest Eventide H90 material is the late-2025 granular set (Glitch, Stutter, GrainMod, Cosmic Web), covered below. "Even-Vibe-adjacent" I read as Prism Shift / Head Space / tape-style; only one-line descriptions found.
- **Count to Five is Montreal Assembly's pedal** (not Chase Bliss/Hologram).
- Morphagene reel is 87 s per reel and up to 100 splices per SoS review (not 174 s). Maximum splice count differs by source (some say 300 splices); the review figure is used.

Several vendor PDFs were machine-readable (MOOD MKII, Blooper, Microcosm, Data Bender). Octatrack, Tensor, Count to Five, Habit and Morphagene came from reviews and secondary pages, so their depth is lower.

---

## 0. Cross-cutting patterns (the actual lessons)

1. **Sample rate as a macro control.** MOOD, Thyme, Basil all vary the buffer clock. One knob changes loop length, pitch, aliasing and tone together. MOOD steps it in musical ratios (64k to 32k = exactly half speed = one octave down).
2. **Always-listening ring buffer, capture after the fact.** MOOD micro-looper, Habit (~60 s memory), Data Bender (writes outside the active window continuously; "sounds from up to a minute ago come back"). The player decides after the moment happened.
3. **Subdivide a buffer, then address slices.** Data Bender Repeats, MOOD Env/Stretch slices, Morphagene splices/genes, Octatrack slices. Slice index selection is where randomness lives.
4. **Randomness is gated per clock division, with a probability knob, plus pattern-vs-random split.** Data Bender Break/Bend roll dice each clock division. Blooper Dropper/Scrambler: counter-clockwise = random stream, clockwise = repeating pattern (deterministic seed). This random/pattern axis is the most reusable idea here.
5. **Speed quantised to musical intervals** (Blooper Stepped Speed: octaves and fifths, max 2 octaves up; MOOD Tape: .5x/1x/2x/4x; MOOD Slip: semitone steps; Count to Five: quantise table). Free speed is for drama, quantised for keeping the song.
6. **Windowing is a user control, not a hidden constant.** Data Bender Shift+Time = glitch windowing (off -> default minimal -> longer fades). Without it, slice boundaries click, and the click is part of the sound. Offer the click as a feature.
7. **Interrupt semantics.** H90 Glitch/Stutter "Interrupt": only wet plays while the glitch fires. Microcosm INTERRUPT: Mix 100% truly mutes dry. Glitch FX that sit under the dry signal read as reverb, not as damage.

---

## 1. Chase Bliss MOOD MKII

Sources: [MOOD MKII manual](https://www.chasebliss.com/s/MOOD-MKII_Manual_Pedal_Chase-Bliss.pdf), [MusicRadar](https://www.musicradar.com/news/chase-bliss-mood-mkii), [Gearnews](https://www.gearnews.com/the-chase-bliss-mood-mkii-is-here-with-an-array-of-new-features/). Manual read in full text. [doc]

**Architecture.** Two channels: Micro-Looper and Wet Channel, one shared CLOCK, a Routing toggle (IN / BOTH / MICRO into Wet) and Mix.

**CLOCK = sample rate [doc].** Sets sample rate of the whole pedal. It governs micro-loop length and resolution and wet quality and time. Lower = longer loops/delays, heavy aliasing. Steps are harmonic: "lowering from 64k to 32k will half-speed your micro-loop as well as your Wet Channel effect". MKII adds SMOOTH dip: non-stepped sweep for fluid detune. Because the fixed-size memory is read out at a changed rate, length = N_samples / fs. Overdubs stay in place while moving CLOCK (so harmonies at different speeds).

**Micro-Looper [doc].**
- Always listening: records continuously while bypassed; engaging it "sees what you get". No stop command, never really off. States: Recording, Playing, Overdubbing.
- Length is set by CLOCK position, not manually (LOOP LENGTH dip halves it). [doc]
- Overdub records the clean input only, not wet effects (avoids feedback). Wet is recorded only when the looper is in always-listening state ("trail catcher": engage briefly to resample reverb trails). FADE hidden option makes loops decay while overdubbing (looper becomes a delay).
- REPLACE trick: bypass starts erasing and re-recording immediately.
- Modes (LENGTH / MODIFY):
  - **Env**: chop the loop into slices (LENGTH = slice size, down to "microscopic grains"). Whenever input exceeds the sensitivity threshold (MODIFY) the current slice repeats until sound stops. Envelope-follower-gated freezing. "Time-stretching by touch."
  - **Tape**: speed/direction in octave steps, .5x/1x/2x/4x forward and reverse; LENGTH shrinks the loop.
  - **Stretch**: chop loop into slices, advance through them at MODIFY speed. MODIFY at noon = frozen on the current slice, LENGTH sets size of the repeating moment. Lower LENGTH = blurry/grainy, higher = repeating phrases.

**Wet Channel [doc].**
- Reverb: TIME = decay+size, MODIFY = smear (min = multitap, max = reverb).
- Delay: TIME changes without pitch-bending existing echoes (crossfaded/slewed read pointers). Max feedback = stable, becomes a looper. Turn TIME while feedback is 100% and the stretch is recorded into the loop ("self-stretch").
- **Slip**: "samples your input continuously and spits it back at a speed and direction of your choosing". TIME = sampling/refresh size (short = pitch shifter, long = harmonised trailing phrases); MODIFY = speed/direction in semitone steps. This is a classic dual-read-head pitch shifter (two heads playing at ratio r with a crossfade at pointer wrap). Bounce CLOCK in Slip for arpeggio-like flutter. [review]
- Freeze: hold bypass, repeats current sound infinitely.

**Ramping.** DIP switches enable per-parameter ramp or expression/CV. Ramp waveform morphs through Triangle, Square, Sine, Random, Smooth Random; the knob becomes the ramp speed. [doc]

**How it's played.** Catch a phrase retroactively, then sculpt with Stretch/Env while punching Slip in and out ("Looper remixer": rainbow of steppy glitches, chromatic key changes). Signature: gritty lo-fi ambient, aliased tails, time-warped phrases.

### STEAL FOR EMGOR: "Clock-as-sample-rate retro looper" (`ClockLoop`)
- **Algorithm.** Ring buffer of 2^N frames at a fixed internal rate, written always. A *read* clock ratio r ∈ {1, 1/2, 1/4...} (musical steps) with `smooth` option, read by fractional pointer with 4-point Hermite. Aliasing: decimate on write when r<1 (sample-and-hold, no AA filter) as the lo-fi option. On "capture" take loop_len = clock-dependent N and freeze write.
- **Env slicer.** Slice length L; envelope follower on input; while env > thresh, loop pointer is held in slice (repeat), else it advances. Crossfade 2-10 ms at slice joins.
- **Slip.** Two read heads at rate ρ, each a sawtooth-phase window over a delay of W samples, cos² crossfade (this is the standard delay-line pitch shifter). W = "refresh" size.
- **Grid mapping.** Pad pressure = Env sensitivity/threshold on the active slicer (hard press = lower threshold, more stutter). Softpot 1 = CLOCK (slide = detune/aliasing, smooth). Softpot 2 = Slip ratio quantised to semitones with a snap switch (grid row-select). Lidar A = slice length (hand height). Pad press-hold = Freeze. Pad row = ramp waveform select; a ramp LFO should be on a clock-division.

---

## 2. Chase Bliss Blooper

Sources: [Blooper manual](https://blooper.chasebliss.com/resources/docs/manual.pdf) (read in full text), [quick start](https://blooper.chasebliss.com/resources/docs/quick-start.pdf). [doc]

- Modes: **Normal** (modifiers act like post-effects, not imprinted on overdubs), **Additive** (modifiers imprinted into overdubs; if you can hear it, the recorder records it), **Sampler** (record, manually trigger, loop optional; each record replaces the previous).
- Layers knob = undo/redo stack. Repeats = layers fade at chosen rate **only while recording**; playback never fades.
- Modifiers (two banks, MOD A 1-3 and MOD B 4-6, neutral at noon):
  - **Smooth Speed**: up to 2x, down to stop, CCW = reverse.
  - **Stepped Speed**: octaves and fifths up to 2 octaves up, all in key.
  - **Dropper**: small pieces of the loop drop out, CCW random stream, CW repeating drop pattern (consistent position); max = "granular crumbling". Abrupt deep to smooth subtle.
  - **Trimmer**: shortens loop, CCW pulls end toward start, CW pulls start toward end; stepped = halve etc.
  - **Scrambler**: rearranges the loop, CCW random, CW repeating sequence; low = occasional jump, high = chopped to bits.
  - **Filter**: HPF/LPF, non-resonant.
- **Stability**: wow, flutter, noise, filtering. Intended for Additive: repeated overdubs "wear out" the loop like tape aging.
- Ramping via DIP (random movement, can sync ramp speed to loop length). [doc/quick start]
- **Performance.** Hold-left one-shot record imprints the modifier over exactly one pass; so you can "bake" a glitch into the loop, then keep it. Scrambler/Dropper in Sampler mode = stutter looper. Signature: decaying worn-out loops, deliberately imperfect repeats.

### STEAL: "Additive imprint" and "random/pattern axis"
- **Imprint.** Keep dry loop L and wet render W = fx(L). On "one-shot", write W into L over one pass (feedback-free by recording from the post-fx tap only for one revolution). This is the sound of Blooper; it lets glitches *accumulate* instead of being just an effect.
- **Dropper.** Per-slice (e.g. 1/32) gate with probability p; **bipolar knob**: negative uses RNG each time, positive uses a fixed seeded PRNG keyed to slice index (so pattern repeats each loop). Gate envelope 0.5-5 ms for "smooth" vs 0 for "abrupt".
- **Scrambler.** Permute slice order each loop using a seeded shuffle (positive) or fresh shuffle (negative); `k` = fraction of slices that move.
- **Grid mapping.** Pad pressure = Dropper depth p on the pressed lane. A pad's x position (columns) = seed (columns 0-7 = 8 stable patterns, recallable). FSR 1 = Stability (wear). Softpot = Trimmer (slide position = trimmed region; both ends from a two-finger gesture). Lidar = Stepped speed (distance bands = octave/fifth steps).

---

## 3. Chase Bliss Habit

Sources: [Premier Guitar review](https://www.premierguitar.com/gear/reviews/chase-bliss-habit), [Perfect Circuit](https://www.perfectcircuit.com/signal/chase-bliss-habit), [Guitar World](https://www.guitarworld.com/news/chase-bliss-audio-habit). No manual text obtained. [review]

- All input is written to an internal ~60 s memory (sources vary "one to three minutes"; Premier says about sixty seconds). Bypass dumps memory unless Collect/Always DIPs on; hold both footswitches to clear.
- **Scan**: auto mode = pulls random material from memory at random (glitchy, "the pedal decides"); manual DIP = scan acts like a dial through the stored history (reviewer's favourite).
- **Spread**: a secondary echo/tap, range extends to 60 s so long settings resurface forgotten material. **Size**: shortens the delay *without pitch change* (i.e. window length, not time), small = very short rhythmic gaps. **Modify** selects among six effects through two 3-way toggles: Stepped Speed, Stability, Trimmer, Smooth Speed, Filter, Dropper. (These are the Blooper modifiers; same family.) [review]
- 16 DIPs. Sound: mangled, unpredictable tape delay; echoes made of your older playing.

### STEAL: "Memory scan delay" (`HistoryDelay`)
- 60 s ring (48 kHz stereo = 23 MB float, trivial). Read head chooses *position in history* by `scan` (manual) or by an RNG that jumps to a new history offset every `jump` ms (auto), with a 5-20 ms cos² crossfade at each jump. Size = read-window (grain) length, played with the repeat feeding back into the ring if `collect`.
- **Grid mapping.** 8x8 grid is literally a time map: column = history offset (0 = now, 7 = 60 s ago, exponential), row = window size or speed step. Press = trigger a read from that history cell; pressure = level and feedback; hold = loop that cell. Softpot = manual scan with fine position. Gives immediate retroactive sampling of what NEPTR / drums just played.

---

## 4. Red Panda Tensor

Sources: [SoS review](https://www.soundonsound.com/reviews/red-panda-tensor), [GuitarPedalX roundup](https://www.guitarpedalx.com/news/gpx-blog/16-of-the-best-glitch-effects-pedals), [retail spec](https://www.zzounds.com/a--3979379/item--REDTENSOR). Manual itself not retrievable. [review]

- Digital "tape machine": real-time tape stop, slowdown, reverse, pitch shift ±2 octaves, time stretch 1:4 to 4:1 on loops, up to 4:1 in real time (no pitch change).
- **Speed** (centre = stopped, CW forward, CCW reverse; pitch-bends), **Time** (stretch), **Pitch**, **Rand** (randomisation adapts to knob settings), **Blend**. Dir switch: Forward / Reverse / Alternating. Combined with Speed, both-reversed = forward.
- Buffer 9.4 s mono, 4.7 s stereo; NXT splits the buffer in two (halves time). Hold footswitch: Rec / Ovr (sound-on-sound, first loop sets loop time) / Next. "Think in tape": overdubs capture current control settings.
- **Drift mode** (On switch): buffer plays in stretched time; Speed fully reversed + Blend at rear gives tape stop ending. 31 presets, MIDI.
- Sound: clicks and noise from time compression are "pleasing and musical" (review). Internal algorithm not documented. [gap]
- **My inference [inferred]:** time-stretch = overlap-add grains (WSOLA-type) at ~20-60 ms; pitch = resampling on top of the stretch; clicks come from the OLA seams, which is the reviewer's "musical" noise.

### STEAL: "Tape-stop / reverse / stretch brake" (`TapeBrake`)
- **Tape stop.** Read-rate ρ(t) slewed from 1 to 0 with an exponential or `1-t²` curve over τ ∈ [50 ms, 2 s]; pitch follows ρ for free because it is varispeed (resampling). Restart = slew back with a faster time constant (for "spin-up"). Optionally a LPF with cutoff ∝ ρ.
- **Stretch.** Granular OLA: grain 30-60 ms, hop = grain/2 *advance in the source at (stretch-rate)*, Hann window; or WSOLA with cross-correlation seam search (better for drums, costs more).
- **Rand.** Per-grain jitter on position (±x ms), reverse flag with probability p, pitch from a quantised table.
- **Grid mapping.** Pad pressure = brake depth (more pressure = longer/lower stop). Release = spin-up. One pad row = reverse, half-speed, double-speed, stop, stutter-in-place. Lidar = continuous speed (hand over sensor = vari-speed record scratch, centre = stopped). Softpot = stretch amount, centred at 1:1.

---

## 5. Hologram Microcosm (and Chroma Console)

Sources: [Microcosm manual](https://cdn.shopify.com/s/files/1/0920/2928/8752/files/MC_manual_WEB.pdf) (read in full text), [SoS review](https://www.soundonsound.com/reviews/hologram-electronics-microcosm), [Hologram](https://www.hologramelectronics.com/microcosm). **Chroma Console: no technical source read, not covered. [gap]** [doc]

**Four effect families, 11 algorithms, 4 variations each (A-D), 44 presets.** Controls: Activity, Shape (variation), Filter (resonant LPF at end of chain), Time, Repeats, Space (reverb, 4 modes), Loop level, Pitch Mod, tap tempo, 16 user presets, expression.

- **Micro Loop family.** *MOSAIC*: overlapping loops at half/normal/double/quad speed (−1 to +2 oct). *SEQ*: short looping samples rearranged into rhythmic sequences. *GLIDE*: short overlapping loops pitch-shift over time (Shape = glide pattern; Activity = glide rate; variations glide between 0.5/1/2 in each direction, A-D includes both directions at once). *HAZE*: clusters of grains; Activity = density/spread; mixes normal/double/half speed grains.
- **Granules family.** *TUNNEL*: cyclical micro-loops (drone), Activity = depth of each modifier (loop length compress/lengthen, sub-octave drone with filter sweeps, resonant BP, envelope-triggered length). *STRUM*: rhythmic chains of recent note onsets; Activity = pattern density; repeats most recent onset, phasing overlaps. *BLOCKS*: incoming audio triggers predictable glitches or random bursts of notes; Activity = variation.
- **Glitch family.** *INTERRUPT*: glitches interrupt the dry with pitch-shifted bursts and micro-montages; **Repeats = how often glitches trigger**; Mix 100% truly mutes dry. *ARP*: sequences samples of recent note *onsets* into arpeggios (Activity = number of steps; variations add speed shifts, random per-sample filters, bitcrush).
- **Multi delay.** *PATTERN* (4 rhythmic tap patterns; Activity = number of active taps), *WARP* (taps with envelope filter, resonant BP, pitch shift, double-speed grain crossfades).
- **Onset capture** is the trick behind STRUM/ARP/BLOCKS: an onset detector writes "recent note" markers into the ring buffer, and those become the slice table. [doc/inferred]
- **Hold Sampler**: captures and sustains the latest segment indefinitely; held sample is fed back into the effect section so effects process it. Phrase Looper: 60 s, overdub, playback speed via Shift+Time (Subdiv: fixed ratios; Tempo: continuous 1/4 to 4x), **Quantize** trims loop to nearest quarter note, Pre-FX routing, Burst mode (record only while held).
- Players use it: tempo-locked rhythmic micro-loops for beats, glacial ambient for pads, hold-sampling chords. Signature: shimmering, overlapping pitched loop clouds, digital sheen.

### STEAL: "Onset-slice arp / strum" (`OnsetSlicer`)
- Envelope-difference onset detector (fast/slow follower ratio, ~10 ms refractory). On onset, record index + a 100-400 ms slice into a ring of M=16 slots (`recent notes` list).
- Playback: step sequencer (clock division from PMOR's clock) selects slots by pattern: *Strum* (newest repeated), *Cascade* (descending list), *Arp* (round robin, per-step speed from {0.5, 1, 2}). Each slice gets a 2-5 ms attack/release; optional random HPF/LPF per step.
- **Interrupt trick.** Gate the dry path to 0 while the slice player is active (mix = 100% wet) so it truly replaces the input, as Microcosm does.
- **Grid mapping.** Pad = slice slot (column) x pattern type (row). Pressure = step density (Activity) and slice level. Lidar = pitch/speed shift. FSR = repeats. Softpot = filter.

---

## 6. Eventide H90 (and the granular update)

Sources: [Eventide: Exploring Granular Effects in the H90 and H9000](https://www.eventideaudio.com/?p=194822) (read), [H90 pitch algorithms manual](https://cdn.eventideaudio.com/manuals/h90/1.5.2/content/algorithms/pitch.html), [SoS](https://www.soundonsound.com/news/eventide-h90-h9000-granular-update). **No "Beat Divider" found.** Prism Shift / Head Space details are one-line only. [doc for the four granular algos, review for others]

- **Glitch** (three types, stackable): *Alias* (digital artifacts, can process the output of another glitch type), *Burst* (short groups of grains with pitch shifting, "classic granular stutter"), *Clock Jumps* (grains re-pitched to sample rates at musical intervals, **Clock Slew** adds pitch ramps). **Flux** randomises Alias Amount, Burst Density, Clock Target. **Interrupt** (only wet while triggered). "Glitch (M)" = momentary, runs only while the footswitch is held.
- **Stutter**: *Length* = overall burst duration, *Rate* = spacing between stutters, *Spread* = rhythmic/syncopated spacing, *Smear* = softens attacks (attack envelope). Triggering: **Chance** (probability per beat), footswitch, or envelope sensitivity. Retrigger resets the LFO.
- **GrainMod**: three LFOs (each: rate, depth, wave) targeting trigger rate, grain duration, and a switchable filter; a **square-wave direction mod** (forward/reverse/mixes). A grain cloud with modulated scheduling.
- **Cosmic Web**: two stereo voices, forward/reverse, pitch ±4 octaves, variable grain length, ping-pong, **Crystals** = pitch shift inside the feedback loop so every repeat drifts further from the source interval; dynamic retrigger when input crosses threshold.
- **Prism Shift**: three-part arpeggiated pitch shifter (SIFT polyphonic shifting) [review]. **Head Space**: four-head Space-Echo style tape delay. [review] Neither mechanism documented.
- **Sync:** the page documents no tempo sync for the granular set. [gap] (H90 itself has tempo/tap, but not verified for these.)
- Players: guitarists use Glitch (M) as a momentary stutter on beat 4; engineers automate Flux from expression.

### STEAL: "Stutter with Length/Rate/Spread/Smear/Chance" (`StutterBurst`)
- Capture buffer of the last 0.5-1 s. On trigger (pad / chance / env), emit N = Length/Rate grains of duration `g` (a subdivision, e.g. 1/16), start at the most recent `g` samples (or a stored point), spaced by `Rate`, with `Spread` as a deterministic swing/pattern offset applied to each onset (e.g. offset_i = Spread * pattern[i]). Smear = attack time of a per-grain trapezoid (0 = hard click, up to g/2).
- **Chance mode.** On each clock step, `if (rand() < p) fire`. Use a seeded xorshift so "pattern" mode can replay.
- **Clock Jumps (digital pitch).** Re-pitching by changing the *read* sample rate to ratios 2^(k/12) without interpolation filter → exact aliasing flavour. Cheap in C++: nearest-neighbour or linear interpolation at ratio r.
- **Cosmic-style Crystals.** `y = delay(x + fb * pitch(y, +7 semis))` with a limiter; each repeat climbs a fifth.
- **Grid mapping.** Pad pressure → Length (more pressure = longer burst) and Chance probability when held. Pad row = subdivision (1/4, 1/8, 1/16, 1/32, triplets...). Softpot = Spread. Lidar = Smear.

---

## 7. Bastl Thyme

Sources: [Thyme manual](https://bastl-instruments.github.io/thyme/manual.html) (read), [Thyme+ quickstart](https://bastl-instruments.com/content/files/manual-thyme-plus-short.pdf). [doc]

- **Tape speed = sample rate.** Slower = longer delay, more digital artifacts. Max delay 2.7 s @ 48 kHz to 108 s @ 1.2 kHz (same sample count, ~129,600 samples, [inferred]). LoFi Tape = no filtering, aliasing; HiFi Tape = lowpass before resample, linear interpolation. Pitchbend modulates speed over 1/3x to 3x. 1 V/oct on tape speed. Fn+Freeze halves speed, Fn+Sync doubles.
- **Four read heads**: one main (Delay Coarse/Fine) plus three extra moved together by **Spacing** (macro). **Levels** sets their contribution to feedback and output; last quarter gives loop gain > 1 (self-oscillation). **Feedback**: negative (odd harmonics) or positive (even) comb behaviour. **Filter**: bipolar LP/HP in the feedback+output path. **Link**: keeps the delay time constant when tape speed changes (compensates by moving the read head).
- **Freeze**: writes the clean input for the length of the main delay, then closes the loop. Used for drones, "lag", glitches.
- **Robots**: nine modulators (one per parameter except input gain), each independent. Modes: Triangle, Stepped Triangle, XOR Flopping Triangle, Stepped Ramp, Stepped Random, One-Shot Decay, Envelope follower, external CV. Amount/Rate/Shape, polarity, phase, stereo polarity, **Robot Sync** (quantise rate to tempo). Sequencer: pattern 8 steps x 4 substeps, 4 patterns per bank, 8 banks; clock from tap/analog/MIDI with 4 dividers.
- **Randomise**, three types, limited range around current values (tape params only / robots only / both). 8 Sounds + bypass.
- Players: set a Sound per song section, trigger sounds from the sequencer for "digital tape that's being played by robots". Signature: wobbly, aliased, tape-meets-DSP delay.

### STEAL: "Robots" modulators + speed-linked heads (`RobotMod`)
- Eight-mode LFO bank (tri, stepped tri, XOR-flop tri, stepped ramp, S&H random, one-shot decay, env follower) per FX parameter, with `amount/rate/shape/polarity/phase`, rate quantised to PMOR tempo (`rate = tempo / 2^k` or triplet). Cheap (one phase accumulator each), and the **stepped random** is what makes clocked glitch.
- **Limited-range randomise**: `p_new = clamp(p + N(0,σ)*range)`, one gesture button for "mutate". Never full-range, so the sound stays useful.
- **Link trick.** Read head delay time stays fixed while speed changes. Implement `delay_samples = delay_time * fs_internal / speed` so you hear pitch without timing drift.
- **Grid mapping.** Column = parameter lane, press = assign robot to it, pressure = robot Amount. Softpots = rate & shape of the selected robot. Lidar = Spacing of read heads.

---

## 8. Elektron Octatrack as an FX box

Sources: [Elektron Octatrack MKII](https://www.elektron.se/octatrack-mkii-ja/), [SoS review](https://www.soundonsound.com/reviews/elektron-octatrack-dps1), [Octatrack Concepts Guide](https://sbi.uni-rostock.de/files/Members/wolkenhauer/Elektron%20Octatrack%20Concepts%20Guide.pdf) (read, diagram only: track recorder buffers ~2.7 MB ≈ 16 s, 64 MB Flex RAM, 8 audio tracks). Remaining details are **[review + inferred from memory of the machine]**, not read from the manual.

- 8 audio tracks, each: machine (Flex, Static, **Thru**, **Neighbor**, **Pickup**), AMP, 2 FX slots, LFOs. FX list in the guide: MM Filter, Par EQ/DJ EQ, Phaser, Flanger, Chorus, Spatializer, Comb filter, Compressor, Lo-Fi collection, Delay, Plate/Dark/Spring reverb.
- **Thru** = live input through the track's FX. **Neighbor** = takes the previous track's output into its own 2 FX (double the FX). **Pickup** = looper; the first loop sets the master length, later pickups are multiples (sync'd). Track recorders (1-8): record from any input or track, with **trig-driven recording (Rec trigs)** that capture a bar-quantised segment from the current output; the recorded buffer is immediately playable by a Flex machine (**resample to slice**).
- **Flex retrig**: RTRG/RTIM retrigger of the playhead at a subdivision (Beat-Repeat-like), with slice locks (parameter locks per step choose slice, rate, start) allow stutters and re-orderings; plus per-step reverse, STRT, LEN, RATE, PTCH (guide shows PTCH, STRT, LEN, RATE, RTRG, RTIM in Playback Setup).
- Scenes + crossfader morph all parameters (plus FX) between two states; the performance trick is to put heavy glitch parameter-locks in Scene B and slam the crossfader.
- Player workflow: Thru input through a filter + delay, record 1-2 bars to a track recorder every pattern pass, play it back sliced with p-locks: "recorded in the last bar, played back re-ordered in the next." Signature: deterministic, rhythmic glitches locked to sequencer grid; precise and not random.

### STEAL: "Bar-synced capture then p-locked slice playback" (`BarCapture`)
- Always record the master out into a 2-bar ring. At bar boundary, snapshot the last bar into slot `n`. Slice into 16 equal steps. A step sequencer with per-step locks {slice index, rate ±, reverse, retrig count, probability}. This is the *deterministic* partner to Blooper's random scrambler; both should drive the same slice table.
- **Scene crossfader.** Store two complete FX parameter sets, interpolate with a single 0..1 value (use lidar or softpot as the crossfader).
- **Grid mapping.** The pad grid is the p-lock sequencer: row = slice (8), column = step (8 of 16 with page). Pressure on a held step = retrig count/probability of that step (hold + press, the Elektron "parameter lock" in physical form).

---

## 9. Make Noise Morphagene

Sources: [SoS review](https://www.soundonsound.com/reviews/make-noise-morphagene), search summary of the Make Noise manual (manual PDF not retrievable). [review]

- Storage: 4 GB microSD, up to 32 reels; stereo, 48 kHz, 32-bit float; ~87 s per reel; up to 100 splices per reel (reorder, insert, delete; seamless).
- **Gene-Size**: length of looping grain; CCW = whole splice, CW = shrinks to micro. **Slide**: where in the splice the gene starts (random access to the buffer when CV-modulated). **Morph**: overlap/stagger of genes: 1 gene with small gap early, ~2 o'clock four genes overlap, then the final stretch adds **random pitch and pan per gene**. **Vari-Speed**: speed and direction, +12/-26 semitones in the range reported; centre = stop. **Organize**: selects next splice (plays the current to its end first). **SOS** (sound on sound) blends input into playback to overdub; transposed overdubs accumulate pitch changes.
- With clock patched, Morph above the time-stretch threshold switches to *time-stretch* mode: vari-speed becomes pure pitch, gene shift becomes clocked progression through gene-sized chunks. Outputs: envelope follower, trigger per gene/splice end.
- Starting points from guides: Gene-size ~20-200 ms, Morph for 2-4 overlapping genes. [review]
- Players: record a phrase, mark splices at transients, sequence Organize from a sequencer for "sample-slicing" with Slide as a random scan; Morph at the random-pitch end for clouds. Signature: hi-fi granular, stutters, buzzy overlaps, stereo spray.

### STEAL: "Gene engine" (`GeneCloud`)
- State: buffer B, splice [a,b], gene length G, slide s, morph m ∈ [0,1], speed v.
- Voices: up to 4. Gene start position = a + s*(b-a-G); scheduler spawn interval = G*(1-overlap(m)), overlap(m) from 0 (gap) → 0.5 → up to 4 voices in last stretch. Grain window: Hann or trapezoid with fixed 5-10 ms fades (so the click-free default). Last stretch of m: per-grain pitch random from `{±1, ±5, ±7, ±12}` semitones and random pan.
- Playhead advance: in "gene shift" mode, `s += G * stepsize` each gene; in timestretch mode the read position advances at `v_time` independent from pitch ratio. Clock mode: G = clock subdivision.
- **Grid mapping.** Pad columns = splices (8 splices per bank = the 8 columns), rows = transposition. Pressure = Morph (more pressure = more overlap and randomness). Softpot 1 = Slide (scrub), Softpot 2 = Gene size. Lidar = Vari-speed (centre-zero). That mapping is the most "instrumental" of anything in this file.

---

## 10. Qu-Bit Data Bender

Sources: [Data Bender v1.4.4 manual](https://static1.squarespace.com/static/56feccc7a3360c08ffa34ed4/t/62f527a4793b4761fc670645/1660233638393/Data_Bender_v1.4.4.pdf) (read in full text). Best-documented glitch algorithm here. [doc]

- **Buffer.** 96 kHz, 24-bit, "over a minute of stereo". **Time** sets the sample period (the window of buffer being processed): internal clock mode 16 s (bottom) to 80 Hz (top), smooth; external clock: Time = divide/multiply (/8 /4 /2 x1 x2 x3 x4 x8 x16 ...). Buffer outside the current window is written in the background so old audio surfaces when Time grows.
- **Repeats**: divides the primary buffer into subsections; higher = more divisions, "faster" apparent audio; 1 = whole buffer. Clocked CV into Repeats = instant stutters; at audio rate = buffer as oscillator.
- **Macro mode (Bend / Break, automated per clock division):**
  - **Bend** (tape failure): zones along the knob accumulate: No bending → Reverse → Octaves → Tape stop → Slew → Everything. At low settings only a slight chance to reverse at normal speed; at max forward/backward at various intervals with slew.
  - **Break** (digital failure): zones: No break → 2 subsections → More subsections → Audio rate → Silence → Jumping → Everything. Lowest = slight chance to add repeats or move to a new subsection; max = can jump to any subsection with high likelihood, set repeats anywhere above the knob, add up to **90% silence** (duty cycle) to each repeat.
  - Each fires every clock division with probability tied to knob position; gate input toggles each.
- **Micro mode** (discrete): Bend = playback speed ±3 octaves, 1 V/oct, button toggles reverse. Break = Traverse (select which subsection) or Silence (duty cycle up to 90%).
- **Corrupt** (5 end-of-chain degraders): Decimate (bitcrush + downsample, fixed variations in random order), Dropout (fewer/longer to more/shorter), Destroy (soft saturation then hard clip), DJ filter, Vinyl sim. **Freeze**: stop writing. **Shift+Time = Glitch Windowing** (0%: hard cuts; more = fades). Stereo behaviours; stored settings.
- Play: clock into Repeats for beat-repeats at bar ends; use Break as a probabilistic stutter; Freeze at the right moment. Signature: skipping CD, stuck stutter with silences, tape stop. Sounds "broken" in a controlled way.

### STEAL: "Probabilistic Bend/Break engine" (`BendBreak`), the best match to "glitchier and harder drums"
Pseudocode (per clock division `d`):
```
// ring buffer R (96k/24-bit => use float at 48k), window length W = f(Time)
if (clock_tick) {
  // BREAK
  if (rand() < pBreak(knob))        { sub  = pick_subsection(Repeats, knob); }
  if (rand() < pBreak(knob))        { reps = max(reps, 1 + rand_int(knob)); }
  duty = silence_amount(knob) * 0.9;   // up to 90% silence
  // BEND
  if (rand() < pBend(knob)) {
      dir   = (rand() < pRev(knob)) ? -1 : +1;
      ratio = pick({1, 2, 0.5, 4, 0.25}, knob_zone);   // octaves
      tape_stop = (knob_zone >= TAPESTOP && rand() < p) ? slewTo(0, T) : none;
  }
}
// per sample: read R at start + ((pos * ratio * dir) mod len(sub)), repeat reps times,
// silence for the last (1-duty) of each repeat, window edges with fade w
```
Notes: keep `pBend/pBreak` as piecewise-linear zones (like the knob zones) so a single control sweeps from clean to chaos. Windowing w is a user parameter (0, 1 ms, 5 ms, 20 ms). Randomness must be gated by clock divisions of PMOR's sequencer clock (1/16, 1/8, 1/4, bar).
- **Grid mapping.** Pad pressure = Break amount (continuous: light = 1 slip, hard = full chaos). Two lidar sensors = Bend (speed ±3 oct, centre = 1x) and Time/Repeats. Softpot = window/Time. FSR 3 = Corrupt amount (cycle Corrupt type with a pad). A "bar-end" pad row sends a clocked gate to Repeats for 1/16-note repeats on the last beat.

---

## 11. Montreal Assembly Count to Five

Sources: [GuitarPedalX roundup](https://www.guitarpedalx.com/news/gpx-blog/16-of-the-best-glitch-effects-pedals), [Delicious Audio](https://delicious-audio.com/montreal-assembly-count-to-5-granular-delay/). Manual text not retrievable. [review]

- Three modes: **1 Delay** (read-head direction and speed, buffer length, feedback), **2 Slicing Looper** (4 s buffer: pitch/speed/direction, sample length, randomness), **3 Layers** (8 s: three dials set direction per layer: top, middle, bottom). Direction control is common to all modes; the other two dials depend on the mode.
- **Quantise** switch with six settings: none, chromatic, whole tone, diminished triad, augmented triad, fifths and octaves (harmonic pitch shifts). Expression pedal assignable. Left footswitch soft trigger and alt mode; right = hard bypass. Stock + "Nightly" firmware.
- Sound: random-sampling pitch-shifted delay, glitchy micro-looper. Internal algorithm (slice selection, windowing) not documented. [gap] [inferred] random slice start within the buffer on each trigger, pitch picked from the quantise table, played at that rate.

### STEAL: "Quantised random pitch slicer" (`QuantSlicer`)
- On trigger, pick slice start s ~ U(0, W-L), length L, pitch ratio = 2^(k/12) with k drawn from scale table (chromatic, whole tone, fifths+octaves, diminished, augmented), direction ±; play with 2-5 ms fades; optionally multiple layers (3 layers = three direction settings).
- **Grid mapping.** Row selects the scale table (8 rows = 6 tables + 2 spare); column selects the layer; pressure = randomness; softpot = slice length; lidar = pitch offset (stepped by the table). Slice trigger on pad down; momentary hold = loop.

---

## 12. Master list of algorithms to implement (priority order for harder drums)

| # | Name | Source idea | Cost (est., Pi 5) | Why for PMOR |
|---|------|------------|-------------------|--------------|
| 1 | BendBreak | Data Bender macro Bend/Break | very low: ring + pointer math | Probabilistic stutter/reverse/tape-stop/silence per clock division on the drum bus. Most direct "glitchier and harder". |
| 2 | StutterBurst | H90 Stutter/Glitch | low | Length/Rate/Spread/Smear/Chance burst trigger from pads. |
| 3 | ClockLoop retro looper | MOOD clock = sample rate | low | Capture last bar after the fact, detune/alias by a single knob. |
| 4 | Additive imprint + Dropper/Scrambler | Blooper | low | Glitches that accumulate on the loop (seeded pattern vs random). |
| 5 | GeneCloud | Morphagene | moderate (4 voices x grains) | Granular instrument from a splice of the drums; pad-per-splice. |
| 6 | TapeBrake | Tensor + Data Bender tape stop | low | Slewed read-rate stop/spin-up/reverse. |
| 7 | OnsetSlicer | Microcosm STRUM/ARP/BLOCKS | low (detector + ring) | Hits become an arpeggiated slice table. |
| 8 | HistoryDelay | Habit scan | low (memory 23 MB) | 60 s of retroactive taps, grid as a time map. |
| 9 | RobotMod | Thyme Robots | negligible | Stepped random/XOR/one-shot modulators on every FX param, tempo-quantised. |
| 10 | BarCapture p-lock slicer | Octatrack | low | Deterministic partner for #1; sequencer of slices with per-step locks. |
| 11 | QuantSlicer | Count to Five | low | Pitch-quantised random slices. |

**Engineering notes common to all (mine, [inferred]).**
- One shared **RingBuffer** (stereo float, 2^21-2^23 frames, power-of-two mask), shared by all of the above; freeze flag stops the write pointer.
- **Fractional read**: 4-tap Hermite for pitch work, linear or nearest for deliberate aliasing ("LoFi" flag, as Thyme).
- **Crossfade policy.** Every pointer jump gets a raised-cosine fade of `w` samples; make `w` a global "windowing" parameter (Data Bender's idea) with 0 allowed.
- **Randomness.** One xorshift32 per FX; `seed` stored per preset; `pattern` mode = reset the seed at the loop point. The sign of one knob picks random vs pattern (Blooper).
- **Clock.** All events quantised to PMOR's tick (MIDI clock/Link), with `divide/multiply` table /8..x16 (Data Bender, Thyme).
- **Interrupt/mute dry** at 100% wet (Microcosm/H90) must be a real dry mute, not a crossfade, to give the "damage" feel.
- **CPU:** none of these needs heavy DSP except WSOLA (stretch) and polyphonic grain clouds. Everything else is pointer math, so it fits on a Pi 5 well inside an audio callback; the cost is memory bandwidth (see memory note on agent bandwidth vs live audio), keep rings under a few tens of MB and in a single contiguous allocation.
- For NEPTR/Csound: the same ideas map to `tablew`/`table3` reading with `phasor`-driven pointers, `fof`/`partikkel` for GeneCloud, and `mincer`/`sndwarp` for the stretch path.

---

## 13. Master gesture map (neuralgrid)

Inputs available: 64 pads (pressure), 4 FSR, 4 softpots, 4 lidar. Suggested default "glitch page":

| Input | Control | Notes |
|---|---|---|
| Pad press (instant) | Trigger FX family (cols = family, rows = variation A-D) | Row 7 = "interrupt" (mute dry while held) |
| Pad pressure | Chaos amount of the selected FX (pBreak, Dropper depth, Morph) | Continuous; light = subtle, hard = full |
| FSR 1 | Stability/wear (aliasing, sample-rate drop) | MOOD CLOCK / Blooper Stability |
| FSR 2 | Corrupt amount (bit/rate reduction, vinyl) | Data Bender Corrupt; cycle type on a pad |
| FSR 3 | Feedback / repeats | |
| FSR 4 | Wet/dry or interrupt depth | |
| Softpot 1 | Window / slice size / Time | slide = continuous, release = hold |
| Softpot 2 | Scan position in history / Slide in splice | Habit scan, Morphagene Slide |
| Softpot 3 | Spread / pattern offset / filter | |
| Softpot 4 | Seed / pattern select (stepped) | recall a random pattern (Blooper positive side) |
| Lidar 1 | Playback speed, centre = 1x (bipolar, quantise to octaves/fifths) | Tape brake and scratch gesture |
| Lidar 2 | Pitch shift (quantised table) | Count to Five table |
| Lidar 3 | Repeats / subdivision (1, 2, 4, 8, 16) | Data Bender Repeats, stepped by hand height |
| Lidar 4 | Scene crossfader (A->B) | Octatrack scene morph |

Generative/auto layer (for the "generative live-performance" goal): wire Robots (RobotMod) to target the same parameters; hand input becomes an offset on top of the robot (`param = base + robot*amount + hand`). Set one-gesture "mutate" (limited-range randomise, Thyme) and "freeze" (all-engine capture, MOOD/Microcosm Hold).

---

## Source index

- MOOD MKII manual: https://www.chasebliss.com/s/MOOD-MKII_Manual_Pedal_Chase-Bliss.pdf
- MOOD MKII reviews: https://www.musicradar.com/news/chase-bliss-mood-mkii , https://www.gearnews.com/the-chase-bliss-mood-mkii-is-here-with-an-array-of-new-features/
- Blooper manual: https://blooper.chasebliss.com/resources/docs/manual.pdf ; quick start https://blooper.chasebliss.com/resources/docs/quick-start.pdf
- Habit: https://www.premierguitar.com/gear/reviews/chase-bliss-habit , https://www.perfectcircuit.com/signal/chase-bliss-habit , https://www.guitarworld.com/news/chase-bliss-audio-habit
- Tensor: https://www.soundonsound.com/reviews/red-panda-tensor , https://www.zzounds.com/a--3979379/item--REDTENSOR , https://www.guitarpedalx.com/news/gpx-blog/16-of-the-best-glitch-effects-pedals
- Microcosm: https://cdn.shopify.com/s/files/1/0920/2928/8752/files/MC_manual_WEB.pdf , https://www.soundonsound.com/reviews/hologram-electronics-microcosm , https://www.hologramelectronics.com/microcosm
- Eventide H90 granular: https://www.eventideaudio.com/?p=194822 , https://www.soundonsound.com/news/eventide-h90-h9000-granular-update , https://cdn.eventideaudio.com/manuals/h90/1.5.2/content/algorithms/pitch.html , https://www.perfectcircuit.com/signal/eventide-h90-harmonizer-review
- Bastl Thyme: https://bastl-instruments.github.io/thyme/manual.html , https://bastl-instruments.com/content/files/manual-thyme-plus-short.pdf
- Octatrack: https://www.elektron.se/octatrack-mkii-ja/ , https://www.soundonsound.com/reviews/elektron-octatrack-dps1 , https://sbi.uni-rostock.de/files/Members/wolkenhauer/Elektron%20Octatrack%20Concepts%20Guide.pdf
- Morphagene: https://www.soundonsound.com/reviews/make-noise-morphagene , https://manualmachine.com/makenoise/soundhackmorphagene/2523727-user-manual
- Data Bender: https://static1.squarespace.com/static/56feccc7a3360c08ffa34ed4/t/62f527a4793b4761fc670645/1660233638393/Data_Bender_v1.4.4.pdf
- Count to Five: https://delicious-audio.com/montreal-assembly-count-to-5-granular-delay/ , https://www.guitarpedalx.com/news/gpx-blog/16-of-the-best-glitch-effects-pedals

## Open items / gaps
- Chroma Console, H90 Prism Shift/Head Space internals, Tensor DSP internals, Count to Five internals, Habit manual, Octatrack manual-level FX parameters, and Morphagene's official manual were not retrieved; entries for those are review-level or inferred.
- Habit memory length is reported as ~60 s by Premier Guitar and as "three minutes" by Perfect Circuit/Guitar World; not reconciled.
- Next step if wanted: pull the Tensor and Habit manuals through a browser (several hosts returned 403 to the fetcher) and verify the [inferred] items by listening tests (only with Emory's permission on the rig).
