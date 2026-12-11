# 12 - Perkons HD-01, Torso T-1 / S-4, Polyend Play+ / Tracker+, Bastl microGranny 2

Research date 2026-12-10. Sources are reviews, official Torso docs and Polyend forum/blog pages. Several official PDFs returned 404/403 (Erica manual, Play+ manual, Torso OS 2.0 guidebook), so items marked (UNVERIFIED) come from a single secondary source or a search snippet. Tracker+ FX are taken from the original Tracker FX table; Tracker+ shares the FX system but check its own manual before copying names.

---

## 1. Erica Synths Perkons HD-01

### What is unique
- 4 digital voices, each with 3 algorithms x 3 modes (36 variants), then an analog multimode filter (LP/BP/HP, no resonance) and an analog overdrive per voice. The sound is aggressive and slightly digital by design. Voice 1/2 tonal (kick, toms), voice 3 snare/clap/tom (noise, ratcheting, FM, Karplus-Strong), voice 4 hats/metal/noise.
- No screen, no menus. Everything is 2-3 button chords. Four 16-step tracks, each independent.
- Per-voice send/return jacks (external FX per voice). Mono only.

### Performance workflow
- Real-time record from 4 trigger pads (909-style), MIDI, or analog triggers. Pattern/kit banks of 64 on SD.
- Per-step parameter locks, automation recording, per-step algorithm change, optional glide between locked values.
- Kit/pattern changes happen immediately, not on the "one" (reviewers flag this as a timing hazard live).
- LFO can modulate Drive.

### Glitch and hard mechanics (precise)
- Ratchet: per-step x2 to x5 repeats.
- Probability: per step, only 10 / 25 / 50 / 90 percent.
- Odds: per step, plays on a cycle ratio (1/2 = once every two sequence cycles; conditions like every 4th pass). This is the Elektron-style trig condition.
- Accent: optional mode, two velocity levels per step.
- Per-track clock divide/multiply, loop points, playback direction forward / reverse / ping-pong / random.
- Four groove templates per voice (3 preset + 1 random), plus 16th shuffle (preset percentages only).
- Hardness: reviewer tip is to keep Drive pushed high and use the master compressor hard; subtle settings disappoint. Decay automation can sweep a voice in and out of drone mode.

### Limitations
- Probability has only 4 values. No microtiming. No fill, no randomize function found in any source (Future Music, SOS, Engadget). Randomness is limited to probability, odds, random direction and the random groove.
- Mono. Not chromatic over MIDI. Master delay/comp/LFO have no MIDI CC. No filter resonance. EUR 1,700+.
- Button-order traps (pattern/ratchet press before step hold switches pattern instead).

### STEAL FOR EMGOR (8x8 + FSR + lidar + softpot)
1. Odds as a second probability axis. Add `cond = n/m` per step (play on pass n of m) alongside percent chance. On the grid: hold step, softpot selects ratio ladder 1/2, 1/3, 1/4, 3/4, 2/4... Cheap to implement in the sequencer, yields evolving non-random variation that does not re-roll identically each bar.
2. FSR = ratchet depth. Pressure on a held step maps to x2..x5 (or more: x8, x16 since PMOR has no 5-limit). Live version: pressing a pad while playing sets ratchet count for that trigger only. Perkons caps at 5; go to 12 with velocity ramp (see Tracker Rv/RV, Torso Ramp).
3. Voice-level Drive on a performance axis. Lidar distance above a track = Drive amount (hand closer = harder), compressor makeup follows. This copies the "drive high + compressor" tip as a continuous hand gesture. Keep drive pre-filter like the Perkons so the filter tames it.
4. Per-track divide/multiply and direction as pad toggles: row of 4 pads per track = div, mult, reverse, random-direction. Quantize changes to the bar (fixes the Perkons "not on the one" flaw).
5. Three-slot algorithm switch per voice mapped to softpot: sliding the softpot through 9 algorithm/mode variants on a held track, applied as a p-lock on record.

---

## 2. Torso Electronics T-1 (and S-4)

### What is unique
- Algorithmic sequencer, 16 tracks, each Euclidean drum / mono or poly note / arp. MIDI + CV/gate, Ableton Link, USB.
- Every parameter has a random-modulation amount (CW adds, CCW subtracts, scaled by a "Random Rate" unit). "Random modulation on every parameter" is the core idea: the pattern is a generator, not a list of steps.
- Cycles (Euclidean patterns) can be chained, up to 16, to evolve over time.

### Performance workflow
- Value buttons (VB1-16) + knobs. Hold CTRL on a knob for the secondary function.
- TEMP button: hold to make temporary parameter changes that revert on release. Reviewers call it ideal for live.
- CLEAR + VALUE resets a parameter and clears its randomization.

### Algorithmic mechanics (from docs.torsoelectronics.com)
- Steps: cycle length. Pulses: number of hits distributed Euclidean-style over the steps. Rotate: shifts where the cycle starts.
- Repeats: 0 to 48 extra triggers per pulse, full CW = infinite. Ramp (CTRL + Repeats): velocity slope across repeats, CW builds, CCW fades.
- Repeater modes: Choke (each new pulse cuts earlier repeats) vs Tail (new repeats layer over old, overlapping arps/chords).
- Time: spacing of repeats; VB1-7 straight, VB11-15 triplet, VB8 snap to step division, VB16 free division. Random on Time: CW varies within the chosen tuplet; CCW also picks random tuplets.
- Pace (CTRL + Time): spacing changes across the repeats; centered = even, CW decelerates, CCW accelerates (bouncing-ball or machine-gun roll).
- Voicing (+ Style): order/style of inserted pitches (rotating, climb etc.). Choke: affects pulses and repeats; Tail: repeats only.
- Phrase (CTRL on Range): sources disagree. Docs: modulation shape (LFO/cadence). OS 2.0 guidebook: one of 8 melodic phrase templates. (UNVERIFIED which is current.)
- Accent and sustain (note length) are sequenceable parameters. Docs did not give ranges (UNVERIFIED detail).

### S-4 (sculpting sampler) - relevance moderate
- 4 stereo tracks, each Material (tape up to 6 min, or poly sample player) > Granular "Mosaic" (4 s buffer, up to 128 grains, pitch +/-36 st, scale quantize) > Filter "Ring" (48-band resonator) > Color "Deform" (distortion, compression, bit-crush, noise) > Space "Vast" (delay/reverb). Track sends route any track into any other or itself (feedback).
- Glitch: Stretch mode with Freeze + Density/Shift/Pitch is highly disruptive; varispeed to 3x, reverse. OS 2.0 added macros, scenes, perform, temp, varispeed.
- Limitations: 4 GB no SD slot, reviews call it feature-incomplete at launch (SOS review predates scenes/perform), bugs reported.
- For EMGOR this is NEPTR-side (8ch Csound + looper) inspiration: the Mosaic-into-Ring-into-Deform chain with cross-track feedback sends.

### Limitations (T-1)
- Sequencer only, no sound. No MIDI controller functions. EUR 525. Random is per-parameter, so it is easy to randomize into mush; Torso mitigates with CLEAR+VALUE and TEMP.

### STEAL FOR EMGOR
1. Repeats + Ramp + Time + Pace as a single "roller" object per pad. Pad press = start roller; FSR pressure sets Repeats count (0..48, max = infinite until release), a softpot sets Pace (center even, ends accelerate/decelerate), lidar distance sets Time (near = 1/64, far = 1/4, snapped to straight/triplet with a zone toggle). One gesture gives bouncing-ball, machine-gun, stutter-stop.
2. Choke vs Tail as a global per-track flag: Tail layers retriggers over each other (needs voice-polyphony cap in PMOR to protect CPU), Choke is the hard gate-cut. Choke = hard techno, Tail = washy glitch.
3. TEMP: hold a corner pad; every grid/FSR/lidar change while held is a shadow layer that snaps back on release. Implement as a second param set overlaid on the pattern, no writes to the pattern. Highest-value item for live safety.
4. Euclid triple on a track: two softpots for Pulses and Rotate (softpot A = pulses, softpot B = rotate) with Steps fixed per track. Live morphing of rhythms without touching steps.
5. Per-parameter random amount: p-lock-style `rand` field per param with CW/CCW sign (add vs subtract) mapped to a pad's FSR sign. Plus CLEAR+pad to reset.
6. Chain of up to 16 Euclid cycles = the generative layer: a lane of Euclid "phrases" the lidar advances through (distance = phrase index).
7. S-4 idea: feed PMOR track outputs into NEPTR with cross-track send-to-self feedback, Freeze mapped to FSR hold.

---

## 3. Polyend Play+

### What is unique
- Sequencer-centric "assisted" groovebox: Fill + Randomize + Chance + Perform are the main instrument. Per-step: each step can hold its own MIDI note, sample or synth slot, and effects. Tracks have independent length and direction (polymeter).
- Play+ adds 4 synth engines on top of the sample tracks: ACD (mono analog style, saw/square/sub), FAT (3-osc Moog-style VA, 3 style controls, Oberheim filter modes), VAP (2-osc polysynth, 3 envelopes, 2 LFOs, 6-slot mod matrix), WTFM (2-op FM with wavetable oscillators). Project holds 3 synth slots.

### Performance workflow
- Perform mode turns the pad grid into color-coded real-time FX: Tuning, Filtering, Distortion, Arrangement (rearranger), Repeat (beat repeat), Delay, Reverb, Loop; includes step rearrangement, transpose, stutter. Non-destructive. Synth/MIDI tracks excluded except Stutter on the main mix.
- Fill: generates patterns from templates, Euclid or randomness; multitrack drum builds from categorised sound folders; for synths Chord / Bass / both (1 track = melody, 2-4 = chords, 5 = adds bass). Writes into the pattern.
- Randomize: percentage + type chooses which step parameters change; writes into the pattern, so you can find a start point and keep it.
- Chance: runs while the pattern plays (non-destructive). Per-step skip|play ratios (Skip 1|Play 1, Play 3|Skip 1, Skip 3|Play 1) plus a percentage. Actions: Humanize, Random Sample Start, Random Sample End, Play Step, Rnd Sample (random from folder), Random Note (scale-filtered, within +/-1 octave), Random Repeat.

### Glitch mechanics (from Polyend's "10 ways" post)
- Random Sample End with start at 50 percent: sample sometimes reverses. Random Sample Start with end mid-sample: reverses when start lands after end. This is the "random reverse by crossing the points" trick.
- Glitchy turnaround: 64-step hat track, bar 8 set to Skip 1|Play 1 with Random Repeat so the fill differs every pass.
- Layer: duplicate a track, give the copy Random Start, pan/offset it.

### Limitations
- Chance does one action per step (Polyend said it plans to rework it; forum request for combining). No audio input/sampling, no USB storage mode, no CV, no Link (MusicRadar). USB audio 44.1 kHz and bypasses Perform FX (SOS). Synth editing is menu-heavy, synth params cannot be driven from external MIDI, and there are no per-step sound locks for synths: patch change affects every step using that slot. Limited MIDI resolution (Bonedo, UNVERIFIED).
- GBP 699 / USD 799.

### STEAL FOR EMGOR
1. Chance with Skip|Play ratios per bar position: the "fill that only fires on bar 8" idiom. Row 8 of the grid = bar-position conditions; pressing a pad toggles that bar's behaviour (Skip n|Play m) so the turnaround is built by tapping, not editing.
2. Random start/end crossing for reverse glitch on PMOR sampler: add RndStart / RndEnd actions with a +/- window; FSR sets the window width (harder press = wilder), softpot sets center.
3. Make Chance multi-action (Polyend's known gap): each step carries a small action list with independent probabilities (rnd start 30 percent, rnd repeat 20 percent, rnd note 10 percent). Cheap to do since PMOR is C++ and not locked to a hardware UI.
4. Perform as a bottom-row/side-column macro bank with 8 categories: Tune, Filter, Drive, Rearrange, Repeat, Delay, Reverb, Loop. Hold category pad then use the 8x8 body as the FX selector; FSR = intensity, lidar = a second dimension (e.g. repeat division).
5. Rearranger: pad press reorders the playing step order (reverse, shuffle, rotate, double-time) for one bar. Non-destructive, quantized.
6. Fill vs Chance split: write-once generation (Fill/Randomize, destructive, undo-able) versus live generation (Chance, never written). Keep both and label which is which in the UI; this is the cleanest model of the lot.
7. Fill-as-instrument: Euclid + template + random with track count meaning (1 = melody, 2-4 chords, 5 + bass), triggered from one pad hold with softpot choosing density.

---

## 4. Polyend Tracker+ (step FX / performance)

### What is unique
- Tracker grid: each step has note, instrument and two FX columns. FX commands are letter + value, and the FX is where all glitch lives. Tracker+ adds 16 tracks and synth engines; 8 MB sample memory on the original Tracker (48 instrument slots).

### Step FX relevant to glitch (original Tracker FX table, backstage.polyend.com)
- C Chance 0-100 percent: probability the step plays.
- R Roll 0-16 divider; types R regular, Rv decreasing volume, RV increasing volume, Rn decreasing note, RN increasing note, RR random note. SOS: RV12 plays 12 notes per step, "heading into glitch territory"; a roll continues until the next non-empty step.
- A Arp (tempo divider, up/down/random over a chord), 0 MIDI chord.
- n Random Note (+/-0..100, in-scale), i Random Instrument (+/-47), f Random FX value (+/-255), v Random Volume (+/-100): each re-rolls every pass.
- r Reverse (<<< / >>>), p Position (sample start/wavetable/granular pos), S Slice 1-48, m Micro-move 0-100 percent (nudges step start), q Gate Length, T Tempo 10-400 BPM per step, I Swing 25-75.
- LFO FX: g volume, h pan, j filter, k position, l finetune (tempo-synced rates 6 to 1/64).
- D Overdrive 0-100, E Bit Depth 4-16, L/B/H filter cutoffs, s/t delay/reverb sends, U Tune +/-24, F/J slide up/down, G glide, a-f MIDI CC.
- Combining: Slice + Random FX value (f) = random slice per hit; Position + Random FX gives scrub-glitch; Chance + Roll gives probabilistic stutter.

### Performance mode
- Real-time FX triggered from the grid (12 effect slots per the manual snippet). Tracker+ list (retailer): Volume, Panning, Tune, LP/HP/BP cutoff, Delay Send, Reverb Send, Sample Position, Sample End, Sample Playback, Volume/Panning/Finetune/Filter LFO speed; step repeater and bit depth appear in the same listing (UNVERIFIED whether they are Perform FX). Green mode = safe, Red = edit FX with Rec. Performance is recordable into pattern and reflected in per-channel USB audio, but only affects the first 8 channels. Tune Perform FX now work on MIDI notes. Updates added Arp, Slide, Gate Length, Swing step FX.

### Limitations
- Pads are not velocity- or pressure-sensitive (SOS). Per-step two FX columns only. Perform affects first 8 channels. Documentation on FX is thin (MusicTech).

### STEAL FOR EMGOR
1. Roll with type enum (R, Rv, RV, Rn, RN, RR) as the ratchet model for PMOR, selected by lidar zones or pad: FSR press = divider (1..16), enum selects shape (flat, decay, rise, pitch-fall, pitch-rise, random pitch). Directly addresses "glitchier, harder".
2. Per-pass re-randomizers (n, i, f, v). Implement a generic `±range` jitter on any step param, evaluated at trigger time, with an in-scale option. Pair with Position/Slice so the sampler scrubs differently each pass.
3. Step Micro-move (m 0-100 percent nudge) as a per-step timing offset: softpot dragging across a held step slides it in time. Perkons has no microtiming, so this is a differentiator.
4. Per-step Bit Depth (E) and Overdrive (D) as p-locks: instant per-hit crush/drive. Map FSR on a held pad to E (harder = fewer bits), lidar to D.
5. Pressure on the grid is what Tracker lacks. EMGOR's FSRs give you velocity and aftertouch, so "Roll divider = pressure" is a real upgrade.

---

## 5. Wildcard: Bastl microGranny 2 (chosen over Therapsid, Blackbox/Bluebox)
- Reason: Blackbox/Bluebox searches yielded nothing glitch-specific (sequencer criticised, mixer/recorder focus). Twisted Electrons not researched in depth. microGranny is the most direct glitch mechanism.
- Mechanics (SOS): grain loop = short section moving through the sample forward/backward; granular starts when loop size > 0; grain shift speed 0 freezes the grain loop; raising it scans through the sample; random shift flips direction constantly. Sync to MIDI clock quantises grain loop and sample end to clock intervals (very fast note repeats up to looping patterns); a Scribd copy says grain is one beat = 24 clocks (UNVERIFIED). Crush = 8-bit "crude and crunchy". Sample rate knob in semitones with tuning on (chromatic about 3.5 octaves) or free ~5 octaves where each key starts at a different sample position; with granular on, the keys select individual grains. All knobs MIDI CC.
- Limits: mono, 8-bit around 22 kHz, no per-sample gain, a velocity bug, no onboard sequencer.
- STEAL FOR EMGOR:
  1. Clock-quantised grain loop: loop length = pad row (1/32..1/2 beat), loop frozen while the pad is held, FSR scans the shift speed (0 = freeze, up = scan). Press = stutter-freeze; release = resume.
  2. Keys-as-grains: with the sampler in grain mode, the 8 columns of a row select 8 grain start positions across the sample, so a row is a scrubbable chop kit with no slicing step.
  3. Random shift direction toggle on a long-press: constant direction flips for textures.
  4. Crush at the end of the grain chain as the hard-edge element.

---

## Cross-cutting summary for PMOR
| Mechanic | Source | PMOR input |
|---|---|---|
| Odds (n/m cycle conditions) | Perkons | softpot ladder per held step |
| Ratchet depth beyond x5 | Perkons, Tracker Roll | FSR pressure |
| Roll shape enum | Tracker | lidar zones |
| Repeats + Ramp + Time + Pace roller | Torso | FSR / softpot / lidar |
| Choke vs Tail | Torso | per-track flag |
| TEMP shadow layer | Torso | corner pad hold |
| Chance with multiple actions + Skip/Play per bar | Play+ | row 8 of grid |
| Write-once Fill/Randomize vs live Chance | Play+ | UI separation |
| Random start/end crossing = reverse | Play+ | FSR window width |
| Per-pass jitter on any param | Tracker | per-param `rand` |
| Micro-move step timing | Tracker | softpot drag |
| Grain freeze + scan | microGranny | FSR |

Order of build value for "glitchier and harder": (1) roller with ramp/pace, (2) roll type enum + FSR ratchet, (3) TEMP shadow layer, (4) multi-action chance with odds, (5) per-step bit-depth/drive p-locks, (6) Fill/Randomize generator.

## Sources
- Erica Synths manuals (search listing; direct fetch failed): https://www.ericasynths.lv/media/PERKONS_manual_26_05.pdf
- SOS Perkons HD-01: https://www.soundonsound.com/reviews/erica-synths-perkons-hd-01
- Future Music Perkons: https://futuremusic.com/?p=15386
- Engadget Perkons: https://www.engadget.com/erica-synths-perkons-thunderous-drum-machine-review-140012827.html
- Torso docs Repeats/Ramp: https://docs.torsoelectronics.com/t1/parameter-reference/shape/repeats-ramp/
- Torso docs Time/Pace: https://docs.torsoelectronics.com/t1/parameter-reference/shape/time-pace/
- MusicRadar T-1 review: https://musicradar.com/reviews/torso-electronics-t-1-algorithmic-sequencer
- T-1 OS 2.0 guidebook (not fetched, cited via search snippet): https://www.bhphotovideo.com/lit_files/976203.pdf
- SOS S-4: https://www.soundonsound.com/reviews/torso-electronics-s-4
- SOS Play+: https://www.soundonsound.com/reviews/polyend-play-0
- MusicRadar Play+: https://www.musicradar.com/reviews/polyend-play-review
- Polyend "10 ways Chance/Action": https://polyend.com/whats-up/polyend-play-10-ways-to-get-creative-using-chance-action/
- Polyend Tracker step FX list: https://backstage.polyend.com/t/what-step-effects-are-available-in-the-polyend-tracker/262
- SOS Tracker: https://www.soundonsound.com/reviews/polyend-tracker
- Tracker+ performance mode thread: https://backstage.polyend.com/t/tracker-plus-performance-mode-and-recording-via-usb-audio/20107
- Tracker manual (not fetched): https://polyend.com/wp-content/uploads/2023/11/Tracker_Manual_Rev1.pdf
- SOS microGranny 2: https://www.soundonsound.com/reviews/bastl-instruments-microgranny-2
