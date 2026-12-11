# 11. Teenage Engineering: glitch, punch-in, generative mechanics

Researched 2026-12-10. Sources are the official TE guides plus community wikis. Where the official guide gives only labels and not behaviour, that is flagged "(label only)". Nothing here was run on hardware.

Target translation: PMOR engine (drums, 4-voice synth, sampler, ~60 FX, sequencer) played from neuralgrid (8x8 pads, 4 FSR, 4 softpots, 4 lidar) over MIDI, next to NEPTR (Csound 8ch, looper).

---

## 1. OP-Z

Sources: [step components](https://teenage.engineering/guides/op-z/step-components), [punch-in effects](https://teenage.engineering/guides/op-z/punch-in-effects), [master](https://teenage.engineering/guides/op-z/master), [tracks](https://teenage.engineering/guides/op-z/tracks), [parameter pages / LFO](https://teenage.engineering/guides/op-z/parameter-pages), [community wiki: punch-in FX and performance track](https://github.com/windowbed/op-z/wiki/Punch%E2%80%90in-FX-&-the-Performance-Track).

### What is unique
- Per-step *components*: behaviour attached to a step, not to a track. A step can carry several.
- Sparks: components that fire only on some passes of the pattern (a probability/cycle-count gate per step).
- Punch-in FX recorded to a dedicated Performance Track (13) that has its own length, so the glitch loop and the beat loop drift against each other.
- Master track that transposes and re-keys other tracks, and can run at a different speed.

### Performance workflow
- Select steps, hold Shift, press a piano key to choose the component, press a value key 1-0. Shift held lets you stack components. Tap an applied component to remove it. Shift+Stop clears all components on the track.
- Punch-in: Shift + piano key. Low octave = current track, high octave = whole group (drum or synth). With REC (or record lock) the gesture is written to the Performance Track and stays fully editable.
- Master: program chords as steps; hold track+shift and a value key to change master speed (4 = four-bar loop). Choose which tracks follow by Shift+track button. Transposing only the drums is the documented quick fill.

### Precise mechanics

Step components (from the guide chart; most values are not explained by TE, so semantics marked * are inferred from names):

| Component | Values |
|---|---|
| Pulse | count 1-9, random (*retrigger count within the step) |
| Pulse hold | 1-9, random |
| Multiply | X1-X8 (*repeats the step) |
| Broken chord | no values (label only) |
| Velocity | -4..-1, default, +1..+3, mute, random |
| Ramp up / down / random | 2-6 steps over 1 octave, 2-6 steps over 3 octaves |
| Portamento | glide 1-8, direct, random |
| Sweep | filter up/down, synth up/down, pan, plus "long" versions |
| Tonality | ignore chord progression, transpose only, offset octave/fifth/third, chromatic up/down, quantize 1-3 |
| Jump | to start, 2/4, 3/4, 4/4, forward, back, random, stay, align to global track, gate step |
| Parameter spark | 1, 1-2, 1-3 ... 1-8 sequence counts, random, reset counter |
| Component spark | same values |
| Trigger spark | same values |

- Spark values read as "fire on pass N of a cycle of length M"; 9 = random, 0 = reset counter. The guide says combine sparks with note components. This is the origin of OP-Z's evolving patterns: a step with Pulse + a 1-4 component spark only ratchets every fourth bar.
- Jump is the glitch core: random jump, jump back, "stay" (hold position), "gate step". One step can reorder playback.

Punch-in FX (official key map plus wiki values):

| Key | Effect | Mechanism (wiki) |
|---|---|---|
| F | duck | sets engine parameter 16 to 0 (mute) |
| G | loop 1 | repeats the last key touched as 16ths |
| A | loop 2 | same as 32nds |
| B | follow / echo | other tracks in group play only while active track plays (wiki unsure) |
| C | ramp up / fill 1 | rising pitch: P1 on drums, note on synths |
| D | ramp down / fill 2 | falling pitch |
| E | random | random pitch |
| F# | filter sweep | param 3 ~25 to ~50, param 4 low values |
| G# | stereo | pan (param 15) alternates 16 and 110 rapidly |
| A# | pitch | affects params 1, 3, 4 (wiki unsure) |
| C# | short | drums: start 7, attack 0, sustain 10, release 20, FX1 send 31 |
| D# | long | drums: start 0, attack 63, decay 0, release 63 |

- Performance Track length and step count set how often recorded punch-ins repeat. MIDI CC 60 / 61 are track step count / step length ([MIDI chart](https://teenage.engineering/guides/op-z/midi), table garbled in extraction, verify before relying on it).
- Per-track step count and length are independent, giving polymetre. Not found in the fetched pages as prose; stated by TE marketing and consistent with the CCs. Treat as likely, not verified here.
- Performance Track polyphony: 6 triggers per step across all tracks. It fires slightly after the other tracks, so to hit step 1 the target note must be nudged late.
- Punch-ins send CCs because they change parameters, so they work on external gear.
- Master track: free vs latch note style (latch quantizes, notes held to bar end; free keeps micro-timing).
- LFO rate: tempo-synced 1/64 to 2/1, or free past the end of the dial.

### Limitations
- Guide gives names, not curves. Real ranges only from community reverse engineering.
- 6-trigger cap on the Performance Track.
- No pressure sensitivity on punch-ins (piano keys).
- Master track explanation does not state its step count; only "speed" scaling.

### STEAL FOR EMGOR
1. **Spark = cycle-gated step.** Each step gets `(fire_on_pass k of n)`. On the grid: hold a step pad, FSR pressure sets n (1-8), a softpot sets k. A lidar hand-height could act as the "random" setting (probability = height). Costs one counter per step in the sequencer, no audio cost.
2. **Jump components as playhead glitch.** Add step types: jump random / jump back / stay / jump to 1/4,2/4,3/4. Grid: a row of 8 pads along the bottom = "jump to pos N/8" while held; FSR 0 = "stay" latch, FSR 1 = random jump with pressure = probability.
3. **Performance track with its own length.** A separate glitch lane (record the punch-ins, loop at a length coprime to the pattern, e.g. 12 or 20 steps against 16). This alone gives self-evolving glitch with no generative code. Maps directly to the PMOR "record punch-in gestures" feature.
4. **Group vs single track octave split.** Pad row A = hit one track, row B = hit all drums. Same gesture, two scopes.
5. **Ramp component.** Per-step pitch/param ramp over N sub-steps (2-6) at 1 or 3 octaves. Cheap, very audible glitch. Pressure sets the span.
6. **Master transposition of drums only** as a fill generator: one softpot = transpose offset of drum pitch params for the bar.
7. **Short / long envelope punch-ins** that rewrite amp envelope for as long as held (chop vs smear). Lidar distance = envelope length continuous rather than two states.

---

## 2. OP-1 / OP-1 field

Sources: [sequencers](https://teenage.engineering/guides/op-1/original/sequencers), [tape mode](https://teenage.engineering/guides/op-1/original/tape-mode), [drum mode](https://teenage.engineering/guides/op-1/original/drum-mode), [LFO](https://teenage.engineering/guides/op-1/original/lfo), [module list](https://teenage.engineering/products/op-1/original/modules), [community tips](https://github.com/ratbag98/op1tips). Guides are for the original OP-1; the field adds nudge-able tape speed per community sources. Verify field specifics against the field manual.

### What is unique
- Four-track tape as the central object: everything is recorded, cut, lifted and dropped as audio. Editing a performance is physical.
- Six sequencers that are different *instruments*, not different views of one grid.
- Sound modulation by gesture (g-force, crank, tombola physics).
- Hand-operated "crank" mode: speed becomes a controller.

### Performance workflow
- Play synth/drum, record to tape, chop with split, lift to memory, drop into the sampler or back to tape, repeat. One loop evolving through resampling.
- Sequencers are picked per patch (Shift + sequencer key, blue encoder to choose).

### Precise mechanics

Tape:
- Speed: white encoder, also while recording; Shift+white = fixed steps. Reverse: Shift+Play, or the reverse trick key while rolling.
- Loop in/out/toggle; while a loop plays, Shift+Rewind/FF slides the looped section across the tape. Break stops tape output while the loop keeps running in the background so it re-enters in time.
- Split divides a take; Shift+Split joins with nearest neighbour. Region lift uses loop points. Lift/drop copies takes to memory and pastes repeatedly; Shift+Lift lifts all tracks.
- Scrub on blue; Shift+blue slides a take until it meets another.
- CHOP: tempo-locked repeat (label only, no mechanics in the guide).
- Tape tricks are bound to sound keys 1-8 (mapping not stated by the guide).
- Community: tip to slow the metronome for drones; chop tape, slide pieces to build a kit in under 20 s, join, lift, drop into the sampler.

Sequencers:
- **Endless**: Shift+key writes notes, up to 128. White = pattern mask, Shift+white rotates it. Orange hold; Shift+orange direction forward / reverse / random. Blue time signature, green swing. Crank = manual music-box playback.
- **Pattern**: 16-step grid; white sets length; Shift+white moves the played section for fill-ins; Shift+green rotates all notes; live mode inserts at the cursor.
- **Finger**: each white key holds its own pattern; hold to play; a second key joins (layers), replaces (on release) or fill-ins, set by Shift+orange. Two sequences play together.
- **Sketch**: draw pitch contour with two encoders; divider /4 to x16; shake to erase; Shift+blue anticlockwise traces backward while erasing.
- **Arpeggio**: held notes distributed over time; trigger mode none / once / each / all / trig; trigger pattern with dots and dashes (skip or pause); type 0-3 add octave up, octave up/down, +7/+9/-5, or 2/4/5/7/9.
- **Tombola**: notes dropped into a rotating container bounce. Orange bounciness (harder impact = louder), green gravity, white release (opens the container), blue speed and direction. Open at high speed = random echo-like effect. Crank works on it.

Drum sampler:
- 12 s record. Notes are slices: blue pitch, green in, white out, orange play mode (to end / loop / once). Copy slice: hold source key + LIFT, hold destination + DROP. Dynamic envelope on T2. Tricks: several keys mapped to different parts of one sample for fills, keys mapped to silent regions to mute.

LFOs: element (g-force, external input, synth envelope, level as source), random, tremolo (shapes sine/saw/exp/square/blip, negative inverts), value (one parameter), crank (hand-driven), MIDI (up to 4 incoming channels become LFOs). FX list: punch, nitro, delay, spring, CWO, phone, grid. Engines include dsynth, dbox (drum synth), voltage and others per the module page (full list and behaviours not verified).

### Limitations
- 128-note Endless cap, 12 s drum sample, 4 tape tracks, 6 s synth sample.
- Shifted functions everywhere; hard to learn, no per-step parameter locks in pattern sequencer.
- Guide does not explain tape trick bindings or CHOP.

### STEAL FOR EMGOR
1. **Tombola as a generative layer.** A simulated container, notes dropped by grid presses, gravity/bounce/speed on softpots, release on an FSR. Output = MIDI notes to the PMOR synth or sampler. Collision velocity = hit velocity. This is the lowest-effort true generative-performance object here, runs in the neuralgrid Python or PMOR.
2. **Endless pattern mask + rotate.** Record N notes, then play with a rotating on/off mask (white encoder). A softpot rotates the mask; FSR scrubs mask density. Instant ever-changing rhythm from fixed notes.
3. **Direction modes: forward / reverse / random** on every sequencer lane; lidar bands pick the direction.
4. **Finger sequencer layering.** Each pad on a row = a pattern; holding one plays it; second pad joins/replaces/fills per a mode toggle. Built for a pad matrix: rows of patterns, hold = layer, release = replace.
5. **Break with background loop** (tape break): kill output, loop keeps counting, release re-enters on grid. This is the single best "drop out and slam back in" gesture; map to one big FSR or lidar "hand away" gate. Same idea on NEPTR's looper.
6. **Loop slide**: while a loop plays, a softpot slides the loop window across the buffer in tempo steps (same as EP-133 SHIFT+TEMPO loop X knob). Cheap for PMOR's sampler and NEPTR's looper.
7. **Tape speed + reverse as live control on sampler.** Softpot = speed (with fixed-step mode), pad = reverse.
8. **Slice map to silent regions** to build muting into fills; one pad = "mute slice."
9. **Crank**: treat a softpot as a crank, its velocity as LFO rate/phase source.
10. **MIDI-as-LFO** already fits: lidar and FSR as LFOs onto any PMOR parameter. Use g-force-style "element" idea: audio envelope of one lane modulates another (sidechain-as-LFO).

---

## 3. EP-133 K.O. II

Sources: [guide index](https://teenage.engineering/guides/ep-133), [effects](https://teenage.engineering/guides/ep-133/effects), [modes](https://teenage.engineering/guides/ep-133/modes), [functions](https://teenage.engineering/guides/ep-133/functions), [play and record](https://teenage.engineering/guides/ep-133/play-and-record), [pad cheat sheet (joeyh.org)](https://ep133.joeyh.org/), [OS 2.5 technical guide](https://technobeatscloud.com/en/magazine/guia-tecnica-teenage-engineering-ep-133-ko-ii-os-2-5), [Engadget review](https://www.engadget.com/teenage-engineerings-ko-ii-sampler-review-150038528.html).

### What is unique
- 12 punch-in FX on the pads, pressure-sensitive, combinable, plus group solo (FX + A-D).
- Mute groups (choke) per group; sidechain triggered by note, not by audio.
- Tick-level (1/96 beat) nudging and "live quantize while holding a pad".
- Fader that records automation latching onto steps.

### Performance workflow
- Hold FX, press pads; release to return. FX+group pad = momentary solo. Hold TIMING+pad = note repeat. SHIFT+TEMPO = momentary loop at tempo with X sliding and Y length.
- Guide advice (OS 2.5 article): FX+B/C to isolate layers, FX+1 or FX+6 on the last two beats before a scene change.

### Precise mechanics

Punch-in FX (joeyh cheat sheet; names/pad numbers vary by firmware, the official page confirms only "pressure sensitive, combinable" and does not list them):

| Pad | Effect | Adjust |
|---|---|---|
| 1 | Beat repeat | down = shorter repeat |
| 2 | Tape stop | down = slower; also slows MIDI clock |
| 3 | LPF tremolo | up = faster |
| 4 | LPF | down = lower cutoff |
| 5 | HPF | up = higher cutoff |
| 6 | Master FX send boost | up = more |
| 7 | Mute slicer | up = faster chop |
| 8 | Octave down | up = back toward original |
| 9 | Bit redux | down = lower bit depth |
| . | Pitch mod | up = more random |
| 0 | Pad random | randomizes pads |
| ENT | Stutter | |

- OS 2.5 article says only 7, 8, 9 are pressure sensitive; the official guide says punch-ins are pressure sensitive generally. Conflict: unresolved.
- Mute group: pads in a group cut each other, last pressed wins. Play modes: oneshot (mono), key (poly), legato (mono, continues from the previous playhead position when changing note while holding).
- Time stretch: BPM or BAR mode, reverse.
- Chop: auto-chop (equal length or attack/transient mode, MINUS/PLUS changes slice count) or live chop (slice where you press while the sample plays).
- Note repeat: hold TIMING + pad; held repeat with SHIFT; with velocity on, repeat responds to pressure; oneshot/legato sounds repeat as arpeggio in press order in KEYS mode.
- Timing correct: SHIFT+TIMING; hold a pad while playing to quantize notes played during that hold; offset all notes on a pad.
- Pattern length up to 99 bars per group; double-length duplicates content; length changeable while playing (hold RECORD, MINUS/PLUS).
- Step data: velocity (SHIFT+knob X) and duration (SHIFT+knob Y, one tick to one bar) per step. No per-step components.
- Nudge in ticks (1/96 beat, step resolution 24 ticks).
- Fader parameters per pad: level, pitch, time, LPF, HPF, FX send, attack, release, pan, tune, velocity, mod. Recording the fader latches (not momentary) onto steps.
- Sidechain: X = duck length, Y = shape; triggered by notes so a silent trigger can pump a group.

### Limitations
- Per-step control is velocity + duration only; no ratchet/probability.
- Punch-in list not stated in the official guide text; ranges not documented.
- 12 effects, one pressure point per pad (no X/Y per pad).

### STEAL FOR EMGOR
1. **FX layer on the grid**: a dedicated 3x4 pad block, each pad = one glitch FX, **FSR-style pressure = depth**, combine by holding several. Use the 12 names as a starting set: beat repeat, tape stop, LPF tremolo, LPF, HPF, send boost, mute slicer, octave down, bit crush, pitch random, pad random, stutter. PMOR already has ~60 FX; the steal is the *interface*: pressure + latch + combine.
2. **Tape stop that also slows MIDI clock** - hard stop gesture that drags the whole system (NEPTR looper and PMOR clock) down together. Needs Link/clock cooperation: PMOR already drives grid-derived MIDI clock, so ramp the BPM float down and send it.
3. **Mute slicer**: gate multiplier chopping the master at 1/16..1/64 with pressure = rate. Very cheap, very hard.
4. **Live quantize while holding** and **tick-level nudge**: record loose, then hold a pad to snap just those notes; or the opposite, a softpot to push swing/offset on a lane in ticks for human-wrong "falling" feel.
5. **Momentary solo / isolate by group** (FX + group): hold one pad column to solo that track for as long as pressed. Combined with scene change, the "FX last two beats before the change" trick becomes an auto-fill: sequencer fires punch-in on beats 3-4 of the last bar.
6. **Note-triggered sidechain**: a silent trigger lane that ducks any target, with length and shape on two controls. Use as a rhythmic gate instead of a compressor.
7. **Mute group (choke) with a silent slice**, plus legato mode: pressing a new note continues from the previous playhead (instead of restarting). Legato retrigger is useful for glitchy smearing of sample slices.
8. **Chop modes**: equal vs attack; live-chop by tapping while sample plays. Lidar distance sweeps slice index, FSR triggers.
9. **Note repeat with pressure as velocity and rate chosen by timing button**: FSR pressure to rate (1/8 to 1/64), a classic roll.

---

## 4. Pocket Operators (PO-33, PO-32, PO-12 and the family)

Sources: [PO-33 guide](https://teenage.engineering/guides/po-33/en), [PO-32 guide](https://teenage.engineering/guides/po-32/en), [PO-12 guide](https://teenage.engineering/guides/po-12/en), [PO-33 hidden features blog](https://cubeleco.blogspot.com/2019/05/po-33-ko-hidden-features.html), [PO-33 cheat sheet](https://dbroesch.github.io/cheat-sheets/po33-cheatsheet.pdf), [PO-32 cheat sheet](https://dbroesch.github.io/cheat-sheets/po32-cheatsheet.pdf). Cheat sheet PDFs could not be text-extracted here, so claims rest on the guides and the blog. The PO-12 page returned an FX list that includes bit crush, delay, filter sweeps and note shuffle; I did not verify that page is the PO-12 rather than another model, so treat that list as "PO-family, unconfirmed model".

### What is unique
- One button (FX) plus 16 keys. Effects are triggered per press while the pattern keeps running, and they can be written into the pattern (write + FX + key).
- Step multiplier / re-trig: the step itself is subdivided.
- Parameter locks with two knobs (hold write and turn A/B to record changes over time).
- Pattern chaining up to 128 patterns (PO-33) / 64 (PO-32) / 16 (PO-12 guide).

### Performance workflow
- Hold FX, press 1-16; effects stack/replace (mutual exclusivity not stated in the guide; cheat sheet claims some are exclusive). Hold FX alone (rec mode) clears; FX+16 in write mode clears saved effects.
- Hold write + pattern + number = copy; chain by holding pattern and pressing a sequence of patterns (1,1,1,4 plays 1 three times, then 4).

### Precise mechanics

PO-33 K.O! FX (1-16): loop 16, loop 12, loop short, loop shorter, unison, unison low, octave up, octave down, stutter 4, stutter 3, scratch, scratch fast, 6/8 quantise, retrigger pattern (key 14), reverse, no effect. Write mode + FX saves the effect into the pattern.

PO-33 tricks (hidden-features blog):
- Retrigger: in write mode on a drum track, hold step + BPM to cycle retriggers 1, 2, 3, 4, 6, 8 per step.
- Melodic tracks: hold a step + knob A (note) and knob B (note length in steps).
- Parameter reset: record + knob A/B.
- Loud sample trick: record hot, then use the volume parameter as distortion.
- Drum length cannot change within a pattern; use a trimmed copy or a silent slice as a choke.
- Live swapping: copies run on release, so you can swap sounds live. Only 4 sounds play simultaneously; step length changes can bring all 16 slots in and out.
- Known bug: adjusting trim and quickly playing another slice can copy the value to the second slice (treat as a glitch tool or avoid).
- Hold step + BPM for multiplier (guide wording is "hold step 1-16 + m to set multiplier"; the guide also lists 2/4/8/16 cycling for the PO-family page).

PO-32 tonic (Microtonic engine) FX (1-16): half rate, distortion, squash, echo fade, pitch LFO, EQ sweep, mega morph, pitch bend up, punch, 6/8 quantise, beat-repeat, beat-repeat faster, FM, granular, reverse, bouncing ball. Effects here are triggers, not always-on. Per step: hold write and turn knobs to lock; knob A = pitch, knob B = morph in the Microtonic engine. Re-trig and multiplier not detailed in the PO-32 guide.

PO-12 (per the family FX list from the fetched page): low sample rate, distortion, bit crush, delay, LP filter, LP sweep, HP filter, HP sweep, stutter 4, stutter 3, repeat 8, repeat 6, note shuffle, feedback, parameter LFO, vibrato. Re-trig: hold step + BPM; multiplier cycles 2/4/8/16. Guide notes an inconsistency between "stutter 4/3" and "stutter 3/8".

### Limitations
- 16 steps fixed, one effect at a time (or limited stacking).
- No pressure or X/Y; binary gestures.
- Per-step ratchet count limited to {1,2,3,4,6,8}.
- Guide contradictions on stutter names and multiplier method.

### STEAL FOR EMGOR
1. **Ratchet set {1,2,3,4,6,8}** per step, with 3 and 6 = triplets: musical because it mixes straight and tuplet subdivisions. Grid: hold step + FSR pressure picks the index; releasing writes it. Lidar over a row = scrub ratchet across all steps while playing (live, not written).
2. **Step multiplier as global glitch**: hold-and-drag = 2/4/8/16 repeat of the current step (beat-repeat 8/6/4/3). Lidar distance = divider. Hand close = fast.
3. **Note shuffle** (PO-family): randomize which step plays which note, preserving the set. On grid: pressing a "shuffle" pad permutes the step contents among the 16; another pad restores. Strong cheap fill generator.
4. **Mega morph / bouncing ball / pitch bend up**: single-key, time-structured macros. Bouncing ball = repeat trigger with decaying interval and pitch. Cheap to write as an envelope-driven retrigger; maps to a pad with pressure = bounce count.
5. **Unison / octave**: layering pitch-shifted copies of a hit (+/-12). One FSR = amount.
6. **Loop 16 / 12 / short / shorter**: loop-length FX. For polymetre: pad row choosing loop length 16/12/8/4/3 steps live; softpot = loop start.
7. **Write FX into the pattern** (write + FX + key): record punch-in gestures per pattern; on replay they happen automatically. Pair with OP-Z Performance Track length trick for drift.
8. **Retrigger pattern (K.O! fx14)**: restart pattern from step 1 on every key press: a "re-sync" gesture for DJ-style phase resets.
9. **Parameter lock via held-knob recording** (hold write + turn): simple mental model for recording softpot gestures as per-step locks.
10. **Hot sample as distortion / bit crush / half rate**: low-effort hard-drum stack: half rate + distortion + squash on hit.

---

## 5. Cross-device synthesis: ranked "steal list"

Ordered by glitch/hard payoff per implementation cost.

| # | Mechanic | Origin | Grid mapping |
|---|---|---|---|
| 1 | Pressure-driven FX layer, combine by holding | EP-133 | FX pad block, FSR depth, latch on a pad |
| 2 | Per-step ratchet {1,2,3,4,6,8} | PO-33/32/12, OP-Z pulse | hold step + FSR; lidar live scrub |
| 3 | Cycle-gated step (spark) | OP-Z | hold step + softpot sets k of n |
| 4 | Jump/stay/random-jump playhead | OP-Z | bottom row = jump to N/8; FSR = random probability |
| 5 | Performance lane with different length | OP-Z | record punch-ins, loop at 12 or 20 steps |
| 6 | Tape stop with clock drag | EP-133 | FSR ramp to BPM 0, also NEPTR looper |
| 7 | Break with background loop | OP-1 tape | one big gate; loop keeps counting, re-enter on grid |
| 8 | Loop slide + mute slicer | EP-133 + OP-1 | softpot slides loop, pressure sets chop rate |
| 9 | Tombola generator | OP-1 | pads drop notes, softpots gravity/speed, FSR release |
| 10 | Note shuffle + rotating mask | PO + OP-1 endless | one pad permutes, softpot rotates |
| 11 | Sidechain lane triggered by silent notes | EP-133 | trigger lane with length/shape knobs |
| 12 | Live quantize while held, tick nudge | EP-133 | hold pad snaps recorded notes in that window |

Generative live-performance angle: items 3, 4, 9 and 10 are the only ones that act without a hand on the grid. A suggested minimum system: tombola feeding the sampler lane, sparks on every step defaulting to 1-4, a Performance lane at an odd length, and lidar as the "chaos" dial.

## 6. Gaps and verification list
- OP-Z step count / step length per track: not in the fetched prose; CC 60 / 61 only; verify on hardware or the OP-Z manual PDF.
- OP-Z spark semantics: inferred from value list, not explained in the guide.
- EP-133 punch-in names: from a community cheat sheet; official page was incomplete. OS 2.5 article contradicts "all pads pressure sensitive". Verify on device.
- PO-33/32 cheat sheet PDFs could not be extracted.
- PO-12 page content could not be confirmed as PO-12.
- OP-1 field specifics (nudge-able speed) not checked on the field manual; sources describe the original OP-1.
- PO-family guides disagree on stutter labels and on step multiplier method.
