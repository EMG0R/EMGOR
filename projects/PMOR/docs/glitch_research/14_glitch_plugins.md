# 14. Glitch plugins: mechanisms, uniqueness, live use, and what to steal

Scope: Stutter Edit 2, Sugar Bytes (Effectrix 2, Turnado, Looperator), dblue Glitch 2, Gross Beat, Output Movement, Unfiltered Audio (BYOME, Sandman Pro), Ableton (Beat Repeat, Buffer Shuffler 2, Granulator III, Live 12 MIDI Tools, CV Tools), Bitwig Grid, Glitchmachines.
Target: PMOR (C++ engine, Pi 5) played from neuralgrid (8x8 pads, 4 FSR, 4 softpot, 4 lidar, MIDI out), with NEPTR as the Csound sibling.

Evidence grading used below:
- [M] = read in the vendor manual or page.
- [R] = from a review or secondary page.
- [?] = not verified; do not build on it.

Gaps, stated up front:
- Turnado **2** features were not found. Everything on Turnado is from the v1.8 product page and a review. The Dictator mechanism is described in outline only.
- The Effectrix2, Looperator, Fracture and Hysteresis PDF manuals came back as compressed binary (no pdftotext on this box). Their detail comes from reviews and the vendor page.
- Bitwig's Grid module list was not retrievable (the page was a table of contents). The Bitwig section is a design suggestion, not a verified module reference.
- Quadrant (Glitchmachines) was not researched beyond one line from search results.

---

## 1. iZotope / BT Stutter Edit 2

Source: [Stutter Edit 2 help](https://s3.amazonaws.com/izotopedownloads/docs/stutteredit2/en/print/index.html) [M]. Also [Learn in 10 minutes](https://www.izotope.com/en/learn/learn-stutter-edit-in-10-minutes) and [Why upgrade](https://www.izotope.com/en/learn/why-upgrade-to-stutter-edit-2).

### Mechanism
- **Gesture** = one timeline that bundles every processing parameter plus the rhythm. One MIDI note triggers one Gesture. A **Bank** is a set of Gestures laid out on keys. Factory banks are read-only; edits save to user banks.
- **Gesture Length**: one global dropdown, 13 values from a 16th-note triplet to 2 bars (8 beats), including dotted and triplet. This is the time base for every sweep.
- **Range per parameter**: every parameter has a min and a max (the "Range"). While the Gesture plays, the parameter moves between them along a curve.
- **TVM (Time-Variant Modifier) curve**: a tempo-synced, retriggerable multi-node envelope with bendable segments, attached to any parameter. Three modes per control:
  - Locked: one value.
  - Split: two handles with a direction, so the parameter sweeps from A to B over the Gesture Length.
  - Custom: full curve editor.
  - A Speed control scales the curve from 0.25x to 4x. Reverse and Reset buttons exist. 12 premade curves ship. Per-parameter offsets let different parameters sweep at rates related to the Gesture Length (polyrhythmic motion inside one Gesture).
- **Stutter module** (the repeat engine):
  - Stutter Rate has a low and a high note value (example: 1/8 to 1/128). With Quantize off, the repeat length glides continuously between them (a pitch-like rise as the loop shortens).
  - With Quantize on, a Step setting says how long each rate is held. Quantize Mode picks the next rate:
    - Free: nearest to the curve, can sound atonal.
    - Closest: only among selected values.
    - Walk: up one per step.
    - Skip: up two, down one.
    - Stagger: up one, up one, down one.
    - Random.
  - Gate: Width (1.00 = full repeat length, lower = shorter, choppier) and Tail (release).
- **Buffer module**:
  - Buffer Position has left and right nodes. Left lower than right plays forward, higher plays backward. Extra nodes and curved segments change speed inside the buffer.
  - Reverse buttons flip direction instantly.
  - Movement: Slider (smooth), Grid (snaps to the last grid point), or Random.
  - Grid slices the buffer into rhythmic segments.
  - Jitter: rate 1 to 9, type Pitch (plus or minus 24 semitones, with separate sharp and flat depth) or Rhythm, with offset depth automatable by a TVM, switchable per channel.
  - Pan spreads alternating repeats across the stereo field (Width and Center).
- **FX chain** (each with its own dry/wet, Range and TVM on most controls): Distort (1 or 2 bands, 19 types), Lo-Fi (sample-rate and bit-depth), Chorus, Flanger, Phaser, Comb, Reverb, Delay, Lowpass, Highpass, Tapestop. A limiter at the output has a modulatable threshold and gain (used for pumping).
- **Triggering**:
  - Grid (input quantize): nine values; a note played slightly early still starts on the grid point.
  - Release modes: On Grid, Full Gesture, Latch, Instant, Stick (latch, then freeze at the timeline's end).
  - Palindrome: the Gesture reverses at its end instead of restarting.
  - Freeze: captures a duration-length slice and repeats it while held.
  - Global Filter (default pitch bend, any controller via learn): one performance control.
  - Play Mode: MIDI or Auto (fires on transport start).
- Not documented in the pages read: note velocity and mod wheel as Gesture sources.

### What is unique
- The unit of play is a **curated, time-shaped, multi-parameter move**, not a knob. Every parameter's curve, the rhythm, the buffer motion and the FX are authored together, then fired by one key.
- Time is the first-class axis: everything is relative to Gesture Length, so one move always lands on the grid.
- The release behavior (On Grid / Full Gesture / Latch / Instant / Stick) means finger-up is also a designed event.

### Live use [R, iZotope article]
- Play Gestures from pads or keys while the track runs. Pick Gestures to suit the moment. Short Gestures with Instant release for fills, Latch or Full Gesture for risers and build-ups.
- Bank layout matters: related Gestures (e.g. all "build" moves) sit together so the hand learns the map.
- Played notes can be recorded to MIDI clips and edited later.

---

## 2. Sugar Bytes

### 2.1 Turnado (v1.x; v2 not verified)
Sources: [Sugar Bytes Turnado](https://sugar-bytes.de/turnado) [R-grade vendor page], [Rekkerd review](https://rekkerd.org/review-sugar-bytes-turnado-multi-effect-plugin-for-real-time-audio-manipulation/) [R]. The user manual host (manualmachine.com) returned HTTP 403.

Mechanism:
- 24 effects (groups Classic: Delay, Reverb, Amplifier, Filter; Hi-Tech: Modulation, Transformation, Loops and DJ), up to **8 slots**. Serial in slot order, or **Dynamic Signal Flow** (per preset), which puts the most recently switched-on effect first.
- Each slot has **one main knob**. Zero = effect off. Turning it up engages the effect and sweeps its parameters.
- Edit page per slot: 4 effect-specific params plus a dry/wet. Each param has an **amount range** (how far the main knob drives it) and a **transformation curve** (24 curve shapes). So one knob maps to up to 5 params, each with its own range and curve. This is the same "range + curve" idea as Stutter Edit, applied to a knob position instead of time.
- Two LFOs (with a 16-step drawable sequencer, one-shot or loop, host or free sync, quantize) and an envelope follower per slot.
- **Dictator**: a single fader that drives all 8 main knobs. Per knob you choose **when** and **how much** it moves along the fader travel. The fader moves through 16 steps; each of 8 lanes holds recorded or drawn behavior. Each lane has a randomize button, plus one for all lanes. Presets are included as examples. The iPad listing says one fader can drive 8 effects and "hundreds" of parameter changes. [R]
- Randomize button: re-assigns slots and parameters but keeps results usable (not every param is touched).
- MIDI: all main knobs MIDI-learnable; a "MIDI CC lock" keeps learned mappings across preset changes.

Unique:
- Dictator = a **position-to-everything map**. One fader is one axis, and the 8 lanes are 8 time-shaped envelopes over that axis. Drawn per-lane "when and how much" is exactly the curated macro.
- Slot-main-knob-from-zero gives live "engage" semantics: effect is off until you bring it in.

Live use: map the Dictator fader (or XY) to a controller. Pull it up for a build, down to clear. Preset the Dictator per section, then ride it. Randomize Dictator lanes between songs for new moves.

### 2.2 Effectrix 2
Source: [MusicRadar review](https://musicradar.com/reviews/sugar-bytes-effectrix2-review) [R]; manual [PDF](https://downloads.sugar-bytes.de/manuals/Effectrix2.pdf) (not text-extractable here).

Mechanism:
- 14 effect modules: Looper A, Looper B, Grain, Ring, Vinyl, Spectrum, Tonalizer, Crush, Filter, Phase, Modulation, Delay, Reverb, Level. Reorderable, each with dry/wet.
- **Effect sequencer**: a grid, time divisions across the top (dotted, triplet, swing), color-coded effects down the side. You paint which effect is active on which step. Effects overlap, so you can stack Looper + Crush + Filter on step 5.
- **Modulation sequencer**: a lane below the grid gives each step a parameter value. Modulators include envelope follower, randomiser, step sequencers, LFOs, curves, custom envelopes. Assigned per sequence.
- Each preset stores up to 12 sequences. Sequences triggered by MIDI notes for live use. Randomisers per lane, per effect, or global at three levels.

Unique: effects are **time-sliced across a grid** rather than always on. Looper A/B work as stutter/loop slicers (grab and repeat); everything else paints around them. The audio is processed in real time, not pre-cut.

Live use: store 12 sequences per preset, trigger from keys to switch pattern on the beat. Randomise a lane for variation.

### 2.3 Looperator
Source: [SOS review](https://www.soundonsound.com/reviews/sugar-bytes-looperator) [R]; manual [PDF](https://downloads.sugar-bytes.de/manuals/Looperator.pdf) (not text-extractable here).

Mechanism:
- 16-step sequencer. Six lanes processed top to bottom per step: **Slice, Loop, Env, Filter, FX1, FX2**. Lanes can be reordered and have per-lane wet/dry.
- Each lane has 20 effect types plus four user slots (U1 to U4). FX1: delay, tape stop, distortion, tonal delay. FX2: reverb, vinyl, stretch, phaser.
- **Slice lane** picks which of 16 slices plays on each step. In plug-in mode, slicing is live: a step can reference a slice from "later" in the sequence by using the previous cycle's audio (flagged with a warning mark).
- Step length = 1/2, 1/4 or 1/8 of a bar, so a 16-step pattern spans 8, 4 or 2 bars.
- Per-lane and per-step randomisation with limits set in Settings. A Remote List maps presets to MIDI notes for live switching. Pattern loops until host stop or MIDI note-off.

Unique: it is a **live slicer with a per-step effect matrix**, not an effect with a sequencer attached. The "reference previous cycle for a future slice" trick is how it does look-ahead stutters on live audio.

Live use: preset-per-key via the Remote List, hold a note for a pattern, release to stop.

---

## 3. dblue Glitch 2 (illformed)
Source: [Glitch v2.1 User Guide](https://manualzilla.com/doc/5870201/user-guide) [M, partial copy].

Mechanism:
- Eleven modules: Randomizer (silent, weights set how often each effect is picked; 0% excludes), Modulator (ring mod with sine carrier; envelope follower can add FM-like motion), Tape Stop (4 play modes), Retrigger (repeats a captured slice, speed can slide from initial to final), Reverser (ping-pong between two loop points in a buffer), Stretcher (granular time-stretch, grain size, jitter, envelope-driven grain modulation), Lofi (bitcrush, signed/unsigned, SR reduction), Distortion (Razor, Shape, Fold, Shift), Gater (16-step volume sequencer with smoothing), Delay (tempo-synced with slew, stereo spread), Shuffler (records to a buffer, plays random slices in new orders with per-slice repeat and reverse chance).
- **Shared pattern editor**: each effect has a lane; you draw blocks with click-drag. Pattern length 1 to 8 beats, 2 to 8 divisions per beat (4 per beat = 1/16). Blocks move, resize, split/join, erase.
- **Program** = pattern + module states. A program holds up to **128 scenes**, mapped to the 128 MIDI notes. Note-on triggers a scene. Trigger modes: Host (follows transport), Gate (plays while note held), Latch (plays until stop). Quantize snaps incoming notes. Loop per scene. Scene Lock ignores notes while you edit.
- Timing modes on tempo modules: Free, Even, Triplet (2/3), Dotted (3/2).
- Randomization: Scene Rand (seed, module states, pattern, beat settings), Scene Mutate (small changes), Sequence Rand (left-click single layer, right-click adds a layer for density). **Seed is reset every time a scene triggers, so a scene is repeatable.**

Unique: **MIDI note = whole scene** (pattern plus all module settings), with a seeded random so a "random" glitch scene recalls identically. Weighted randomizer (per-effect probability) shapes the style of the generated patterns.

Live use: scenes on keys; Gate mode to play a glitch only while holding; Mutate to evolve a scene; seed to keep a take you liked.

---

## 4. Image-Line Gross Beat
Source: [Gross Beat envelope panel](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/GrossBeat_EnvelopePanel.htm) [M], [Gross Beat time settings](https://www.image-line.com/support/FLHelp/html/plugins/GrossBeat_TimeSettings.htm).

Mechanism:
- Audio is held in a **2-bar rolling buffer**. Two kinds of drawn envelope, 36 slots each:
  - **Time envelope** = sample offset from real time. Top of the panel is real time; lower is further back in the buffer (scale in beats). Horizontal = normal speed. Slope up = faster, slope down = slower. A slope that matches the **Safety Line** = playback paused. Steeper = reverse. Hold-type steps = jumps back or forward. This one curve gives stutter (staircase), tape stop (decaying slope), reverse, scratch, and repeat.
  - **Volume envelope** = gate/duck, top 100%, bottom silence, with Attack 0 to 500 ms and Release 0 to 1000 ms smoothing.
- Snap 1/16 to 1/3 beat. Trigger Sync (when a slot starts, to a bar) and Position Sync (where in the envelope it starts). Key-Held keeps a slot active while its MIDI key is held. One-Shot returns to slot 1. Hold button: Off, Last (replay last stored bar), Next (buffer and replay next bar while held).
- Safety line caveat: if the time curve reads below what has been buffered, you get silence. The buffer is only full after 2 bars.

Unique: **the time envelope is the whole trick**. One drawn curve of "where in the last 2 bars am I reading from" covers repeat, reverse, scratch, tape stop, and variable-rate beat jumps.

Live use: 36 slots on keys, key-held for "while I hold it", with trigger sync so it always starts on a beat. Hold: Last = "replay what you just heard".

---

## 5. Output Movement
Sources: [Output Movement User Guide](https://output.com/app/uploads/2020/06/Movement_User_Guide.pdf) (404 on fetch; details from search snippets), [Splice feature guide](https://splice.com/blog/output-movement-feature-guide/), [MusicRadar](https://musicradar.com/reviews/tech/output-movement-641014) [R, from snippets only].

Mechanism (from snippets; the full guide was not read):
- Modulation-first multi-FX. Four independent rhythm sources assigned by dragging a numbered icon onto a knob, with a slider for depth. Source types: step sequencer, LFO with 12 waveshapes, sidechain input, and Output's "Flux" mode. [?]
- X/Y pad with macros: right-click a knob to attach it to the pad, so one gesture moves a group of parameters. [R]
- Parameter-count discrepancy (38 in the manual vs 152 elsewhere); treat counts as unverified.

Unique: modulation sources are **rhythmic objects dropped onto any parameter**, plus an XY pad as manual overlay.

Live use: XY pad as the performance surface; rhythm sources give the self-moving background.

---

## 6. Unfiltered Audio

### 6.1 BYOME
Source: [MusicRadar](https://www.musicradar.com/reviews/unfiltered-audio-byome) [R].
- 44 modules in 8 categories (Delays, Distortions, Dynamics, Filters, Granular, Mixing, Modulation, Reverbs), reusing algorithms from other Unfiltered plugins. Single serial chain, no limit on module count, per-module dry/wet. No parallel routing.
- **Modulation Manager**: drag a cable from a source to any control, set depth. Sources: LFOs, envelopes, randomisers, XY pad, step and gate sequencers, math functions, Spectral Follower (brightness, darkness, noisiness, tonalness), Meta (manual). **8 Macros**, each assignable to any number of targets; also the route for DAW automation.
- Glitch-relevant: Glitch Shifter delay, Reverse delay, Granulator (2 to 1000 ms grains), Frequency Shifter, sample-rate reduction.
- Time-based modulators are limited to 1/16 synced or 20 Hz free (reviewer's complaint).

Unique: modulation patching onto anything, with 8 macros each fanning to many targets. Spectral Follower modulates from timbre, not just level.
Live: macros are the performance surface; the review does not describe live workflows.

### 6.2 Sandman Pro
Source: [MusicRadar](https://www.musicradar.com/reviews/tech/unfiltered-audio-sandman-pro-643871) [R].
- Delay modes: Classic Tape, Multi-Tap (16 taps), Reverse, Modern Instant (instant delay-time change), Pitch Shifter (granular), Glitch Shifter, No Echo (input straight to the Sleep buffer, delay-free stutters). [R, partly from search]
- **Sleep**: freezes and loops the delay buffer. Then the rest of the controls act on a looping grain: Reverse, Smooth, Sleep Filter, Start/End range. Waveform display shows the playhead.
- Independent or Offset L/R times, Feedback and X-Feed, Diffuse, HP and LP, global Sample Rate knob (affects delay times and pitch).
- Up to 6 modulation sources (LFOs, envelope follower, S+H noise, Macro) patched by cable; one source to many targets; sources modulate each other.

Unique: **Sleep** turns a delay into a freezable loop capture with a movable window (stutter from a held buffer).
Live: freeze on a transient, then modulate start/end and pitch.

---

## 7. Ableton Live

### 7.1 Beat Repeat
Source: [Live 12 manual, audio effect reference](https://www.ableton.com/en/manual/live-audio-effect-reference/) [M].
- **Interval** (how often a capture starts, 1/32 to 4 bars) and **Offset** (shifts it later within the interval). **Chance** (probability the trigger fires). **Gate** (total length of all repeats in 16ths, from Interval+Offset). **Grid** (size of each repeated slice; this is the repeat rate). Repeat button: bypass the schedule and capture now.
- **Variation**: randomises the Grid, with modes Trigger (new size per trigger), 1/4, 1/8, 1/16 (regular), Auto (after each repeat). No Triplets button.
- **Pitch** (repeats pitched down by resampling, so slices lengthen) and **Pitch Decay** (each repeat lower than the last). **Filter** (combined LP/HP with center and width), **Decay**, **Volume**. Mix modes: Mix, Insert (mute original during repeat), Gate (repeats only).
- Unique: **probabilistic scheduling** (Interval/Offset/Chance/Gate) plus Variation. It is a clock-quantised, chance-gated repeater, not a manual one. Gate shorter than Grid does nothing (SOS).
- Live: hit Repeat for instant manual stutter; set Interval 1 bar with Chance 50% for automatic glitch bar; automate Grid downward for rolls (Grid 1/4 to 1/32 gives the classic stutter-roll).

### 7.2 Max for Live
- **Buffer Shuffler 2.0** ([Ableton](https://www.ableton.com/en/packs/max-live-buffer-shuffler/), [Ask.Audio](https://ask.audio/articles/exploring-max-for-lives-buffer-shuffler), [Cycling '74 videos](https://cycling74.com/tutorials/buffer-shuffler-2-0-video-series)) [R]. 1.0 is a legacy device: records to a buffer, plays pieces back in a chosen order, each stereo channel can have its own pattern, "dice" randomizes the pattern at each bar crossing, smoothing for clicks. 2.0 has several effects each with an independent step sequencer, plus Reset / Auto / Dice variation and per-sequencer length (so polymetric). [R] Known issue: Auto/Dice writes automation and pollutes Undo.
- **Granulator III** ([Robert Henke](https://roberthenke.com/technology/granulator3.html)) [M]. Modes: Classic (2 overlapping grains per channel, flexible envelope), Loop (crossfaded sampler-like, random position modulation, reverse chance), Cloud (up to 20 unsynced grains per note). Params: Position, Scan (ramp from note-on to an end point, Distance), Grain Size (2 ms to 2 s), Shape, Variation (per-grain random position/size/volume/pitch), Transpose, Spread. Modulation: key, velocity, MPE (slide, press, bend), LFO (beat-synced, free or audio-rate), Envelope 2. 8 voices, Hold, **Capture** (record the last few seconds of input as the source). Use: capture a loop, play position on a pad.
- **Live 12 MIDI Tools** ([manual](https://www.ableton.com/en/live-manual/12/midi-tools/), [SOS](https://www.soundonsound.com/techniques/ableton-live-12-midi-generators)) [R]. Generators: Rhythm (patterns), Seed (random melodic), Shape (line from drawn curve), Stacks (chords), Euclidean (Max for Live). Transformations: 12, including Arpeggiate and Velocity Shaper (apply a velocity curve across notes). These are **offline clip tools**, not real-time glitch. The relevant lesson: generation and transformation of **note data** (ratchet, Euclidean, velocity curves) is how a groovebox glitches without audio buffers.
- **CV Tools** ([pack](https://www.ableton.com/en/packs/cv-tools/)) [R]. Ten devices: CV Instrument, CV Triggers, CV Utility (automation curves as control signals, add/multiply/shift), CV Clock In/Out, CV In, CV Shaper, CV Envelope Follower, CV LFO, **Rotating Rhythm Generator** (MIDI effect for rhythms and polyrhythms). Relevant: Rotating Rhythm Generator and CV Utility's curve-math, not the CV I/O.

---

## 8. Bitwig Grid
Sources: [User guide: The Grid devices](https://www.bitwig.com/userguide/latest/the_grid_devices) (table of contents only), [Welcome to The Grid](https://www.bitwig.com/userguide/latest/welcome_to_the_grid).
- Patchable, modular environment where audio and modulation both flow on cables. Module categories seen: Logic, Shaper, Random, Filter, Delay/FX, LFO. The module-level behavior was not retrievable [?].
- Also listed: Note FX Note Repeats, Stepwise, Ricochet, Quantize, Latch, Randomize, Strum, Note Delay, Note Length; audio Gate, Comb, Pitch Shifter, Bit-8, Delay-1/2/4, Sampler; a Step MOD modulator.
- Design lesson, not a verified recipe: a stutter in Grid is built from a **delay line whose feedback is re-triggered by a clock, with a hold/latch on the write head**. This is the same buffer-read-index idea as Gross Beat's time envelope. Community patches exist (e.g. [DIY Step/Stutter FX](https://www.skool.com/empowered-artistry-6401/diy-step-stutter-fx)) but were not opened.

---

## 9. Glitchmachines
Sources: [Fracture guide](https://glitchmachines.com/wp-content/uploads/FRACTURE_User_Guide.pdf) (not text-extractable here), [Hysteresis guide](https://glitchmachines.com/wp-content/uploads/HYSTERESIS_User_Guide.pdf) (not read), [Synthtopia on Hysteresis](https://www.synthtopia.com/content/2014/06/30/free-glitch-delay-plugin-for-mac-windows-glitchmachines-hysteresis/) [R].
- **Fracture**: free; a buffer module (loop/chop style glitch), a filter module and a delay module. Internals unverified [?].
- **Hysteresis**: free; a delay whose **feedback path contains stutter, a lowpass and modulation**. [R] Each repeat is stuttered, darkened and modulated again, which compounds into robotic artifacts.
- **Quadrant**: modular effects processor, 50 modules with patch cables, in Quadrant 2 (from a search result; not examined).
- Unique (Hysteresis): glitch inside the feedback loop, so the damage accumulates per repeat, rather than as one pass.

---

## 10. Cross-cutting mechanisms to implement

| Mechanism | Where it appears | Implementation in PMOR (C++) |
|---|---|---|
| Capture-and-repeat with a clock-quantised grab | Beat Repeat, Stutter Edit, Glitch Retrigger | Ring buffer per bus (about 2 bars); on trigger, latch the write index; read a loop of length L (note value in samples). |
| Read-position curve (time envelope) | Gross Beat, Stutter Edit buffer position | Read pointer = write pointer minus an offset(t), where offset is a stored curve. Staircase = stutter, slope = tape stop/scratch, negative slope = reverse. |
| Quantised rate walk | Stutter Edit (Walk/Skip/Stagger/Random) | A small state machine stepping through note values from a lookup table, one step per N ticks. |
| Chance-gated scheduling | Beat Repeat (Interval/Offset/Chance/Gate), Glitch Randomizer weights | Per-bar RNG roll against chance; weighted pick of which effect. Seed the RNG per trigger for recall (Glitch 2). |
| Per-step effect lanes | Effectrix, Looperator, Glitch pattern editor | 16 to 32 step grid, each lane = one effect, step carries on/off + one param. |
| Scene on a note | Glitch 2, Stutter Edit, Looperator | Map 128 notes to scene structs {pattern, per-effect state, seed}. |
| Main knob to N params with range and curve | Turnado, Stutter Edit, Output XY, BYOME macros | Section 11. |
| Release semantics | Stutter Edit (On Grid / Full Gesture / Latch / Instant / Stick) | Section 11. |
| Delay feedback with damage | Hysteresis, Sandman | Put the glitch FX inside a delay feedback loop. |
| Freeze + window | Sandman Sleep, Stutter Edit Freeze, Granulator Capture | Freeze the buffer, expose Start/End as modulatable. |

---

## 11. STEAL FOR EMGOR: one grid gesture drives a curated glitch move

Premise: Stutter Edit's real idea is **one input = one authored multi-parameter move, time-aligned to the clock**. Turnado's real idea is **one axis = per-param range + curve ("when and how much")**. Combine them: a pad selects the move; an FSR or lidar picks the position along the move's axes.

Everything below is a design for PMOR, not something to claim as built.

### 11.1 Data model

```
Move {
  id, name
  length      : Gesture Length in beats (1/4, 1/2, 1, 2, 4 ... 8)
  release     : OnGrid | Full | Latch | Instant | Stick
  inQuant     : grid for trigger start (1/16, 1/8, 1/4, bar)
  palindrome  : bool
  params[]    : { target, min, max, curve_time(TVM), curve_amt(axis map), offset, speed }
  rate        : { lo, hi, quantMode(Free|Closest|Walk|Skip|Stagger|Random), step }
  gate        : { width, tail }
  seed        : u32   // reset on trigger -> same random move every time
}
```

Each parameter has TWO curves, one each for the two inputs:
- `curve_time`: shape of the parameter over the Move's length (Stutter Edit TVM). Clock-driven.
- `curve_amt`: shape of the parameter over the **gesture amount** 0..1 (Turnado per-knob transformation curve). FSR or lidar-driven.
- Final value = min + (max - min) * mix(curve_time(t), curve_amt(a)), where `mix` is chosen per param: multiply (amount scales the time sweep), add, or replace. Multiply is the default: amount = "how hard to push the move".

### 11.2 Input mapping on neuralgrid
- **Pad press (8x8)** = which Move. Layout idea: rows are families (rows 1-2 repeat/stutter, 3 tape-stop/reverse, 4 pitch/bend, 5 filter/sweep, 6 crush/distort, 7 gate/chop, 8 scenes); columns are intensity/length variants within a family (short to long Gesture Length). Pad press = note-on of the Move.
- **FSR under the same pad (or the 4 FSRs as global)** = gesture amount `a`. Pressure continuously scales the Move's `curve_amt` dimension. Light touch = subtle (wet low, rate slow), hard press = brutal (rate high, crush down, wet up).
- **Lidar distance (4 sensors)** = a second axis. Suggested split: lidar 1 = rate-lo to rate-hi position of the stutter (low = long note value, high = 1/64); lidar 2 = Global Filter-equivalent (Stutter Edit's pitch-bend slot); lidar 3 = buffer position/offset; lidar 4 = dry/wet or Move-intensity master.
- **Softpots (4)**: scrub the buffer read-position (Gross Beat time-curve by hand), or scrub which of N Moves in a bank is active.
- **Release behavior** is set per Move but the finger can override: a long hold converts On Grid to Latch (hold > 1 bar), a double-tap on the same pad = Stick.

### 11.3 Clock sync
- PMOR is the MIDI clock master (grid-derived clock) and bar-locks. Reuse the same tick counter for every Move; no free-running timers.
- **Trigger quantise**: pad-down arms the Move; it begins at the next `inQuant` boundary (Stutter Edit "Grid", Gross Beat "Trigger Sync"). Play early and it lands on the beat. Optional "immediate" for fills.
- **Move time** is measured in clock ticks (24 or 96 PPQN), so Gesture Length, curve_time sweeps and stutter note values all derive from the same integer, with no drift against the sequencer.
- **Release quantise**: On Grid ends at the next boundary after pad-up; Full plays through; Instant ends now; Latch holds until the next press of that pad.
- **Seeded randomness**: reset the Move's RNG seed on each trigger (Glitch 2 behavior) so a random Move (Random quant mode, Jitter) repeats identically each press. A "re-roll" pad changes the seed.

### 11.4 Move examples (curated, 6 to 8 params each)
1. **Roll-up** (1 bar, Instant): stutter rate walks 1/4 to 1/32 (Walk), gate width 1.0 to 0.4, highpass 80 Hz to 2 kHz, pitch jitter depth up, wet 0 to 100, reverb send up in the last 1/8. FSR scales end rate and wet.
2. **Tape-stop drop** (1/2 bar, On Grid): read-pointer slope from 1.0 to 0 on a curve, lowpass closes, bit depth falls 16 to 8, then a hard cut back to dry on the grid.
3. **Reverse bite** (1/4 bar, Full): read pointer reverses over a 1/8 buffer, pan alternates per repeat, short decay. Lidar sets buffer offset.
4. **Crush choke** (2 beats, Latch): sample-rate and bit depth ramp down with FSR, drive up, gate width narrows, kick sidechain depth up.
5. **Beat-skip** (1 bar, Stick): Skip quant mode over 1/8 slices, random per-slice reverse chance (Glitch Shuffler style), freeze at end.
6. **Dictator pad**: one Move whose `curve_amt` is the whole-instrument map, like Turnado's Dictator: FSR 0 to 1 = off > roll > crush > full chaos across 8 params, each with its own entry point ("when") and depth ("how much"). Make this the "one pressure axis plays the whole set" move.

### 11.5 Authoring and randomisation
- Moves are data (JSON on the SD, per bank); web UI edits curves. Do not hardcode.
- "Dictator randomise" per lane and global (Turnado), weighted-effect randomise with per-effect probabilities including 0% exclude (Glitch 2), and "mutate" (small perturbation of a Move) for performance evolution.
- A "learn" mode: hold a pad, move FSR and lidars through a gesture for N beats, record each target's trajectory into `curve_amt` or `curve_time` (the Turnado Dictator record path; Turnado's recording workflow is not documented in what I read, so this is design, not copying).

### 11.6 Cost and safety notes
- Budget: capture buffers per bus cost RAM, not CPU; one shared 2-bar ring per stereo bus is enough. The FX already exist in the 60-FX set; Moves only drive parameters.
- Per-parameter smoothing (about 5 to 10 ms slew) on every Move-driven control to avoid zipper noise when FSR jitters.
- Cap total simultaneous Moves (e.g. 4) and define priority (newest wins on the same target).
- Do not change the existing MIDI map without checking neuralgrid's mode layout. Whether PMOR's engine currently uses the FSR/lidar CCs was not checked in this pass.

### 11.7 What NEPTR can contribute
NEPTR has an 8-channel Csound chain and a looper. A Move could also send a lane of parameters to NEPTR as OSC/MIDI, but coordinate on the bus; this research did not check how NEPTR exposes parameters.

---

## 12. Quick comparison

| Tool | Core trick | Control surface for live | Steal |
|---|---|---|---|
| Stutter Edit 2 | Gesture = timed multi-param move | Notes/pads, Release modes, Global Filter | Move data model, release semantics, quant modes |
| Turnado | Main knob + per-param range/curve; Dictator fader | Dictator fader, MIDI-learned knobs | `curve_amt` per param, record or draw "when and how much" |
| Effectrix 2 | Effects painted on a step grid; 12 sequences per preset | MIDI note per sequence | Effect-lane grid |
| Looperator | Live slice + per-step 6-lane matrix | Remote List: note = preset | Previous-cycle look-ahead slice |
| Glitch 2 | Scene per MIDI note, seeded RNG | 128 notes, Gate/Latch/Host | Seeded recall, weighted randomizer |
| Gross Beat | Time envelope = read pointer | 36 slots on keys, Hold Last/Next | Read-pointer-offset curve |
| Movement | Rhythm sources onto any knob; XY macros | XY pad | XY macro |
| BYOME | Cable modulation, 8 macros | Macros | Macro fan-out |
| Sandman Pro | Sleep: freeze + window | Sleep button | Freeze + start/end |
| Beat Repeat | Interval/Offset/Chance/Gate/Grid/Variation | Repeat button | Probabilistic scheduler |
| Buffer Shuffler 2 | Independent step sequencers per effect | Dice/Auto | Polymetric lane lengths |
| Granulator III | Capture, grain cloud, Scan | Pads/MPE | Capture + position scrub |
| Hysteresis | Stutter/LP/mod inside the feedback loop | Knobs | Damage in the loop |

---

## Sources
- https://s3.amazonaws.com/izotopedownloads/docs/stutteredit2/en/print/index.html
- https://www.izotope.com/en/learn/learn-stutter-edit-in-10-minutes
- https://www.izotope.com/en/learn/why-upgrade-to-stutter-edit-2
- https://sugar-bytes.de/turnado
- https://rekkerd.org/review-sugar-bytes-turnado-multi-effect-plugin-for-real-time-audio-manipulation/
- https://musicradar.com/reviews/sugar-bytes-effectrix2-review
- https://downloads.sugar-bytes.de/manuals/Effectrix2.pdf (unreadable here)
- https://www.soundonsound.com/reviews/sugar-bytes-looperator
- https://downloads.sugar-bytes.de/manuals/Looperator.pdf (unreadable here)
- https://manualzilla.com/doc/5870201/user-guide (Glitch v2.1 guide)
- https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/GrossBeat_EnvelopePanel.htm
- https://output.com/app/uploads/2020/06/Movement_User_Guide.pdf (404), https://splice.com/blog/output-movement-feature-guide/, https://musicradar.com/reviews/tech/output-movement-641014
- https://www.musicradar.com/reviews/unfiltered-audio-byome
- https://www.musicradar.com/reviews/tech/unfiltered-audio-sandman-pro-643871
- https://www.ableton.com/en/manual/live-audio-effect-reference/
- https://www.ableton.com/en/packs/max-live-buffer-shuffler/ , https://ask.audio/articles/exploring-max-for-lives-buffer-shuffler , https://cycling74.com/tutorials/buffer-shuffler-2-0-video-series
- https://roberthenke.com/technology/granulator3.html
- https://www.ableton.com/en/live-manual/12/midi-tools/ , https://www.soundonsound.com/techniques/ableton-live-12-midi-generators
- https://www.ableton.com/en/packs/cv-tools/
- https://www.bitwig.com/userguide/latest/the_grid_devices , https://www.bitwig.com/userguide/latest/welcome_to_the_grid
- https://glitchmachines.com/wp-content/uploads/FRACTURE_User_Guide.pdf , https://glitchmachines.com/wp-content/uploads/HYSTERESIS_User_Guide.pdf , https://www.synthtopia.com/content/2014/06/30/free-glitch-delay-plugin-for-mac-windows-glitchmachines-hysteresis/
