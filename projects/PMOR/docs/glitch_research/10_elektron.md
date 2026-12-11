# 10 - Elektron family: glitch, hard, generative, and what to steal

Research date 2026-12-10. Confidence tags: [M] = read in the Analog Rytm MKII OS1.70 manual text (primary source, extracted locally); [S] = secondary source (review/forum, URL given); [K] = from general knowledge, NOT verified this session (Digitakt II manual PDFs would not extract; Octatrack manual sites returned 403). Treat [K] as "check before building".

Sources
- Rytm MKII manual OS1.70: https://elektron.se/wp-content/uploads/2024/09/AnalogRytmMKIIUserManual_ENG_OS1.70_231122.pdf
- Digitakt II review (Sound On Sound): https://www.soundonsound.com/reviews/elektron-digitakt-ii?amp
- Digitakt II Tips & Tricks (Elektronauts): https://www.elektronauts.com/t/digitakt-ii-tips-tricks/212556?page=4
- Digitakt II manual (hosted copy, did not extract): https://www.analoguehaven.com/elektron/digitakt-ii/manual.pdf
- Retrig LEN thread: https://www.elektronauts.com/t/retrig-setup-menu-len/192471
- Retrigs + parameter slides: https://www.elektronauts.com/t/retrigs-parameter-slides/155046
- Octatrack live set threads: https://www.elektronauts.com/t/are-there-octatrack-live-performers-around-how-do-you-build-your-live-set/122457?page=2 ; https://www.elektronauts.com/t/octatrack-livesets/29729?page=3
- Octatrack pickup threads: https://www.elektronauts.com/t/why-do-people-not-like-pickup-machines/123825?page=2 ; https://www.elektronauts.com/t/pickup-machines-and-pitch-tempo-changes-how-do-you-approach-the-dub-aborted-problem/189633 ; https://www.elektronauts.com/t/to-pickup-or-not-to-pickup/120721 ; https://www.elektronauts.com/t/destructive-looping-with-octatrack/138935
- Octatrack concepts sheet (Wolkenhauer): https://sbi.uni-rostock.de/files/Members/wolkenhauer/Elektron%20Octatrack%20Concepts%20Guide.pdf
- Octatrack MKII quick guide: https://www.elektron.se/wp-content/uploads/2024/09/Ocatrack-MKII-Quick-Guide_ENG.pdf
- Syntakt reviews: https://www.synthtopia.com/content/2022/04/21/elektron-syntakt-in-depth-review/ ; https://www.musictech.net/reviews/hardware-instruments/elektron-syntakt-review/ ; bugs thread https://www.elektronauts.com/t/syntakt-bugs-thread/173511?page=15
- Rytm performance/scene tutorial: https://barry-greaves.github.io/machine-learning/tutorial-rytm.html

---------------------------------------------------------------------

## 0. The Elektron core idea (shared by all)

One sequencer, 16 steps per page, and every step is a bundle: note trig + parameter locks (p-locks) + condition + probability + micro-timing + retrig. The instrument stays simple; the *step* carries the complexity. Glitch comes from layering cheap per-step properties (a condition here, a retrig there, a sample lock there), not from a glitch effect.

Rytm manual facts [M]:
- p-locks, trigless "lock trigs" (a step that changes params without triggering), sound locks, conditional locks, FILL, trig mute, accent, swing, parameter slide are all per-step.
- Micro timing: hold a trig + arrow LEFT/RIGHT; live-recorded trigs are placed micro-timed; GLOBAL and TRK QUANTIZE (0-127) pull micro-timed trigs back toward the grid by degrees. That 0-127 "how much grid" dial is itself a performance parameter.
- Parameter slide: a locked value on one step glides toward the unlocked/next value; slide speed is tempo-relative, finishes at the next trig; several params at once.
- Trig mute: mask layer, separate from note trigs; "mute last 8 steps of the bass line to build suspense" is the manual's own live tip.
- MUTE mode master mutes override trig mutes and song mutes; FUNC-hold preselects mutes, applied on release (quantised group mute).

---------------------------------------------------------------------

## 1. Digitakt II

### Unique
- 16 stereo audio tracks, 128-step patterns, 400 MB RAM, 66 s sampling, 8 banks x 128 live samples so any step can sample-lock [S, SoS review].
- Machines: OneShot, Werp, Repitch, Grid (old Slice, regular bar divisions only), Stretch (granular, follows tempo) [S].
- Three LFOs per track with single- and half-cycle modes that act as extra envelopes [S]. Trig modes (LFO restart behaviour): FRE / TRG / HLD / ONE / HLF [K].
- Separate Probability, Fill and Condition slots per step (SoS) [S]. Euclidean generator per track, plus Page Loop and Song mode [S].
- Trig modes: Grid, Live, Euclid-style, Velocity (one track, velocity-selected), Retrig (note repeat, 16 rates), Preset (spreads the preset pool across trigs) [S].
- Kit Perform: keep sound/mix settings across pattern change so only sequences change; Temp Save/Reload to revert after a build/breakdown; Control All applies a knob move to every track, with per-track exclusion (keep kick fixed) [S].

### Performance workflow
- Pre-build patterns with pages (Page Loop parks variations on separate pages, jump live) [S].
- Hold Control All and sweep filter/LFO depth across the whole kit; exclude kick/bass [S].
- Temp Save before a build, sweep, drop, Reload to snap back [S].
- Resample-to-track trick: resample main out to a muted Grid track, mangle it, switch between mangled and clean with Prep Mutes; LFO3 +/-0.01 on the resample track vs the others, then Control All on LFO3 depth gives a crossfader between "clean" and "mangled" [S, Elektronauts tips p4].
- Infinite-loop resample, mute everything, change pattern: the loop survives the pattern change while you re-set tracks underneath [S].
- FILL / first-time condition on the next pattern's trigs fires a transition only on the way in [S].

### Glitch and hard mechanics (precise)
- Conditions: probability X%, FILL / not-FILL, PRE / not-PRE (result of previous evaluated condition on the same track), NEI / not-NEI (neighbour track, the track before), 1ST / not-1ST, A:B (A-th pass of every B) [M, Rytm; DT2 identical family; DT2 adds /LAST-style "last/not last" and A:B variants per [S]]. Conditions, probability and FILL must all be true for a trig to play; track-level probability does not seem to interact, lock it on the trig [S, tips p4].
- Retrig: 16 rates (Rytm list: 1/1 ... 1/80 incl. 1/12, 1/24 triplets), LENGTH = duration of the velocity envelope (not the number of repeats), VEL CURVE -128..+127 (negative fade-out, positive fade-in) [M, Rytm; DT retrig behaviour is the same family: see https://www.elektronauts.com/t/retrig-setup-menu-len/192471]. Per-step retrig overrides the track's retrig. If a new trig arrives before rate+length completes the retrig is cut [S, DT1 notes]. Positive retrig VEL curve can be defeated by a low trig VEL [S].
- p-locks on retriggered steps: lock sample-start/slice/pitch/filter on the step, retrig makes the *same* locked value repeat; use parameter slide (Rytm-style) to make it ramp across the burst [S, retrig+slide thread].
- Euclidean per track: pulses, length, rotation (parameter names [K]). Locks stay on their step number, so locking pulses 3 and 6 to a retrig makes a roll that rotates with the pattern [S]. Euclid off but values stored, then switch on live (or through Control All) = instant fill [S].
- Euclid to grid: hold FUNC and turn the ENC param off, blue trigs become red grid trigs (bake and edit) [S].
- Sample locks anywhere: a step swaps to another of 128 samples in the bank; with Grid machine, LFO to slice-select gives tracker-like slice scramble; factory wavetables play without pops in Grid [S].
- LFO modes as glitch: ONE/HLF turn an LFO into an envelope per trig; HLD/TRG re-seed phase per trig so a free-running LFO becomes a per-hit random-ish offset [K].
- Polymeter: per-track length and speed multiplier (Elektron standard) [K]. With A:B conditions on tracks of different lengths, A:B counts the *track* loops when the track is shorter than the pattern [M].

### Complaints
- No battery, no USB host [S]. Modulation destination list long and slow to scroll [S]. Werp crude [S]. Grid cannot be hand-chopped [S]. Conditions only gate trigs, no generative pitch/value randomness [S]. No direct jump (Rytm has it) [S]. Sound edits must be saved to kit and reloaded across patterns [S]. Overbridge multitrack still beta at review time [S]. Missing OT features: true slicing, input routing, resampling loops, snapshot crossfade [S].

### STEAL FOR EMGOR
1. Retrig as a pressure gesture. Any pad hold = ratchet; FSR pressure maps to retrig rate through the Rytm list (light = 1/16, medium = 1/32, hard = 1/64 / 1/80), and the same press sets velocity-curve sign (rising pressure = fade-in, release = fade-out). Rytm does this with "retrig lock" on; do it per-pad with the FSR next to it so the hand picks rate by force.
2. Probability from lidar height. Lidar 1 = global condition dial: hand high = p 100%, hand lowered = p 25%, applied to a chosen track set (Control All style). Hand at a fixed height latches (FSR tap to latch).
3. Control All = a grid row/column held. Hold the "ALL" corner pad, then drag softpot = same param on all tracks; excluded tracks are the pads you pre-muted with a held modifier.
4. Temp Save/Reload: one corner pad snapshots kit + pattern state; second pad snaps back after a lidar-driven wreck. Cheap, the engine only needs a state copy.
5. A:B conditions on PMOR tracks of different lengths with lidar-selected "B" (2, 3, 4, 7): hand height chooses how rare an event is (4:7 style drift) so the groove evolves without new patterns.
6. Euclid with rotation under a softpot: softpot position = rotation (0..length-1), second softpot = pulses. Slide your finger and the pattern walks. Per-step locks stay at step index, so lock retrig onto steps 3 and 6 and the roll migrates with the rotation (documented Euclid behaviour above).
7. Sample lock per step with grid glitch: while a pad is held, step-lock to a random pool sample (press on step = "stamp random sample on this step"). FSR pressure picks the slice index within the Grid machine.
8. LFO restart modes as pad modes: pad toggles ONE/HLF on the filter LFO per track = an envelope per hit; FRE = free wobble. One column of the grid = LFO mode per track.

---------------------------------------------------------------------

## 2. Analog Rytm MkII

### Unique
- 12 drum tracks (+ FX track) with sample + analog layers; per-kit retrig settings; Sound pool; the pads are pressure sensitive and the manual builds features on pressure [M].
- **Performance macros [M]: 12 macros, one per pad (green). Pressing a pad modulates assigned params *relative to pressure*; gently increasing pressure sweeps through every intermediate value of the lock range, from one extreme of depth to the other. Up to 48 parameter locks total across the 12 macros, any parameter from any of the 13 tracks (incl. FX track), stackable (several macros on one pad "additive layers"). FUNC+QPER mutes all macros. Macros and scenes cannot be p-lock recorded on the sequencer ("live only"). Stored in the kit.**
- **Scenes [M]: 12 scenes, one per pad, static ON/OFF set of fixed values ("instant makeover"). Max 48 locked params across all scenes per kit. Only one active at a time. Stored in kit.**
- Sound locks [M]: any sound in the project Sound pool per step (hold trig + TRACK LEVEL knob). Incompatible sounds marked (!). TRACK SOUND = default.
- Conditional locks [M]: see section 1 list; PRE/NEI cross-track logic is unique to the Elektron family and is the closest thing to generative rule-chaining.
- Song mode with per-pattern song mutes [M]; MUTE mode as master override [M]. Kit-level QPER AMOUNT knob scales macro depth [M].

### Performance workflow
- Pads in PERF: left hand holds 2-3 macros with varying pressure (filter sweep + delay send + sample-start shift), right hand plays mutes or one-handed retrig with RTRG + pad. Manual explicitly lists one-handed retrigging, scene change, macro deploy [M].
- Scenes for hard cuts (verse vs destroyed kit), macros for gestures [M, tutorial https://barry-greaves.github.io/machine-learning/tutorial-rytm.html].
- FILL cued with FUNC+FILL for one pattern cycle, or held for any duration, or latched (FUNC double-press) [M]. Conditional "FILL" trigs only play then, so the fill is a pre-written second sequence on the same track [M].
- MUTE with FUNC-preselect: stage mutes, release FUNC, all take effect together [M].

### Glitch and hard mechanics (precise, all [M])
- Retrig rates: 1/1, 1/2, 1/3, 1/4, 1/5, 1/6, 1/8, 1/10, 1/12, 1/16 (nominal), 1/20, 1/24, 1/32, 1/40, 1/48, 1/64, 1/80. Length 0.125 to INF. Vel curve -128..127. ALWAYS ON locks retrig on. Retrigs record in grid and live mode; pressure changes are recorded as trigless trigs. Per-trig retrig overrides per-track.
- A:B counting: 1:2 = passes 1,3,5; 2:4 = 2,6,10; 4:7 = 4,11,18.
- PRE chains: "T1 50%: true -> T2 PRE true -> T3 PRE not -> T4 PRE true" (the result of the *last evaluated condition* propagates). Build a self-correcting random: one coin flip decides four steps.
- NEI: track N conditional on the evaluated condition on track N-1. Kick fires -> snare NEI mutes it. Ghost-note logic across tracks with one probability.
- Swing 51-80% on selected trigs (not whole pattern, per-step swing mask); parameter slide per step.
- Trig mute mask (separate from note trigs): live-edit hole-punching.
- Sound locks + retrig: per-step kit-piece swap with a ratchet on it = machine-gun of a different drum.
- Micro timing + quantize 0-127: dial toward 0 for loose human/drunk feel, 127 snaps tight.

### Complaints [S]
- Kits stored separately from patterns; kit changes affect every pattern that uses it (manual warns [M]). Scenes/macros cannot be recorded as p-locks, only played live [M]. Only 48 locks total across 12 macros [M]. Direct Jump exists on Rytm only (not DT2) [S].

### STEAL FOR EMGOR
1. The pressure macro is the most direct steal. Each of the 64 grid pads (or the 8 pads in a "macro row") has a macro: each pad's neuralgrid FSR does not exist per pad (4 FSRs only), so use the NeoTrellis pad velocity-less press as ON/OFF and the 4 FSRs as *shared pressure axes*: hold pad X (selects macro), squeeze FSR N = depth. Depth scaling like QPER AMOUNT = softpot 4.
2. Up to 48 locks per macro bank: define as "scene file" JSON on PMOR; stack several (the manual's "additive layers") so a pad adds to the same param another pad also drives. Additivity is simple float sum in engine.
3. Scene vs macro split: scene = latch (pad tap, instant cut, 1 active), macro = gesture (needs continuous depth). Keep two pad rows: row 1 scenes, row 2 macros.
4. Retrig lock + pressure: "ALWAYS ON" retrig as a mode, pressure changes recorded as trigless trigs. Record FSR pressure as a lock lane on a trigless step, so the *gesture* replays.
5. NEI/PRE logic as generative graph: expose per-track "listen to track k" and "listen to previous condition". Lidar 2 sets the base probability of the head-of-chain track; every dependent track follows. One hand = a whole self-consistent random variation.
6. Mute staging: hold FUNC pad, tap tracks, release = commit quantised to the bar. Matches OT-style fader logic but needs no hardware beyond the grid.
7. Swing/trig-mute masks as grid layers: a second overlay of the 8x8 (long-press switches) edits steps' mute, accent, swing, slide as colored lights, as Rytm lights trigs per layer.

---------------------------------------------------------------------

## 3. Syntakt

### Unique [S]
- 12 tracks: 6 digital + 6 analog machines, FX track (digital FX: sequenced like a track, p-lockable), analog filter/overdrive per track, global FX, Overbridge multi-track USB [S, synthtopia/musictech reviews].
- Digital machines like drum/FM/noise/sample playback (sample playback added OS 1.40 [S, magneticmag]); analog machines (BD, SD, CP, HH, etc.) [K for list].
- The FX track plus p-locks sequencing effect settings alongside or apart from the sounds is the central performance idea [S, reviews].
- Per-track scale and length (polymeter) and the Elektron conditional trigs apply here too [K].

### Glitch and hard
- FX-track p-locks: a trigless lock on the FX track changes delay/reverb/chorus/comp parameters on one step only; multiple tracks' sends feed it; "FX track = a sequenced insert" [S].
- Retrig and micro-timing work as above; micro-timing: hold step + left/right (also confirmed by video commenters at https://www.synthtopia.com/content/2022/04/21/elektron-syntakt-in-depth-review/ ) [S].
- Retrigs used as workaround for triplet timing (no triplet grid) [S].
- Overbridge: 12 channels into DAW for post-processing; users report retrigs resetting after parameter changes and p-lock/automation loss in the bugs thread (https://www.elektronauts.com/t/syntakt-bugs-thread/173511?page=15) [S].

### Complaints [S]
- No song mode (users ask for pattern chain saving). Only two audio outs without Overbridge. No compressor (reported in Thomann reviews). MIDI tracks eat a digital or analog track. Global swing only, no exact triplet setting (per video commenters; unverified for Syntakt). Dependence on Overbridge for multi-out.

### STEAL FOR EMGOR
- PMOR already has about 60 FX: expose an "FX track" in the sequencer. A lane that p-locks FX parameters per step with its own length and condition. Grid overlay row = FX lane steps; lidar = lane probability; softpot = value being locked while holding a step (hold step + slide softpot = write the lock, like hold + turn knob).
- Same-FX-bus design: all sends feed one FX unit that is sequenced; glitch comes from stepping its delay time / feedback / freeze on steps rather than adding more effects.
- Use trigless trigs ("lock trigs") to place parameter changes between hits, which fits the engine as event type "lock only".

---------------------------------------------------------------------

## 4. Octatrack MkII

### Unique [S unless tagged]
- 8 stereo audio + 8 MIDI tracks, 2 FX slots per track, 4-part x 16-pattern per bank, 16 scenes, A/B crossfader, arranger [Concepts sheet, sbi.uni-rostock.de: "Scene 1-16", "Part 1-4", "Scene slot A/B", "Scene parameter locks", "Track recorder 1-8, buffer ~16 s", "Flex slots ~64 MB", Machines: Flex, Static, Thru, Neighbor, Pickup].
- The crossfader morphs between two scenes (scene A on the left, scene B on the right): every parameter locked in the scenes moves continuously, incl. filter, FX, volume, sample start, LFO depth [S].
- Sequencing records: track recorder trigs capture input or other tracks into the track's own buffer on a step (quantised to the pattern) [Concepts sheet: "Recorder trigs", "Track recorder trigs"].
- Pickup machine: the looper. AUDIO REC A/B starts, C/D ends, loops automatically, overdub with REC A/B; first pickup is the master; FUNC+UP multiplies loop length [S, manual excerpt via search].
- Neighbor machine: process the track left of it, Thru: pass through external input with FX [Concepts sheet].
- Slicing, timestretch, real audio editing. Flex machine = memory-loaded samples; Static = streamed from card.
- Tempo/length per pattern and per track scale (Per-track, Perf) with time signature per part.

### Performance workflow
- Pre-assign scenes per bank so every bank has two or three quick fader moves ("assign scenes to every bank") [S, Elektronauts live performer threads].
- Run controller-driven (Launch Control XL) as a dub mixer: mute/level/FX sends per track [S, https://www.elektronauts.com/t/are-there-octatrack-live-performers-around-how-do-you-build-your-live-set/122457/49 ].
- Record into a Pickup, then play back via Flex; mute the Flex with a scene while recording and fade it in with the crossfader [S].
- Plan slices for performance in advance: slice workflow is slow in the room [S].
- Song = pattern change in a single project: one project, many tunes [S].
- Conditional trig mutes and trigless locks: "trigless locks do not trig machines, LFOs or FX envelopes; trigless trigs trig LFOs and FX envelopes but not the machine" [Concepts sheet] (this is how you do an LFO-restart-only event).

### Glitch and hard mechanics
- Scene crossfade of sample start + playback rate + retrig fields: the Concepts sheet shows RTRG and RTIM (retrig number and time) on the playback setup page (RTRG 1, RTIM 1/2) plus LEN, RATE, STRT in the playback page, all locks/scene targets [Concepts sheet] -> a scene can move the retrig count while the fader is moved = a crossfade into a stutter.
- Recorder trigs on steps: record the last N steps of the main output into the track buffer, then play the recorded slice with retrigs and scenes.
- Pickup + scene: pickup length multiply and "dub aborted" behaviour after pitch change is a known failure mode [S: https://www.elektronauts.com/t/pickup-machines-and-pitch-tempo-changes-how-do-you-approach-the-dub-aborted-problem/189633].
- Neighbor machine feeding a Flex machine: re-sample a neighbour in realtime then glitch it (the OT answer to the DT2 resample trick).
- Parameter locks, slide trigs, one-shot trigs, swing trigs, sample trigs as separate trig kinds [Concepts sheet].

### Complaints
- Learning curve; pickup machines disliked [S: https://www.elektronauts.com/t/why-do-people-not-like-pickup-machines/123825?page=2]. "P1 DUB ABORTED" after pitch changes. Slicing slow (20 min for one chop in one report). Menu depth. Needs a plan before the gig. (Octatrack MkII bugs thread: https://www.elektronauts.com/t/octatrack-mkii-mk2-2nd-gen-specific-bugs-thread/45843?page=3)

### STEAL FOR EMGOR
1. Crossfader = lidar. The OT scene morph is the biggest idea: define two parameter snapshots (A, B) over all PMOR/NEPTR targets; lidar 1 distance (e.g. 5-40 cm) is the crossfader. Hand near = scene A, far = scene B. Because scene locks cover the retrig count and sample-start, moving the hand sweeps the drum machine from clean to stutter continuously. Latch with FSR.
2. Scene slots on the grid: bottom row = 8 scene slots; tap = load into A (hold FUNC corner for B). Then a four-corner interpolation (A, B, C, D via two lidar axes) is an extension OT does not have.
3. Track recorder trig: a grid step in "REC" colour tells the engine: "capture the last N steps of master into this track's buffer". Next loop the captured slice plays from the pad with slice index under FSR pressure. Direct DT2/OT-hybrid; NEPTR looper can be the buffer.
4. Neighbor machine: a PMOR track that re-processes the previous track's output (CC-assignable). With NEI conditions this gives a track that only listens when the one before fired.
5. Trigless locks vs trigless trigs: add a step kind that updates LFO/FX envelopes without sounding the sample (cheap in the engine, powerful for gesture-based glitch).
6. Pickup-style looper: single pad = start/stop/overdub (record-A / end-C / overdub-A) with a master loop length that other loops follow; multiply = pad + FUNC. Let NEPTR's looper do it and sync via MIDI clock.

---------------------------------------------------------------------

## 5. Optional: Analog Four, Model:Cycles

Not researched in depth. What is distinct and worth a note [K, unverified]: Analog Four's per-step *chord/arp-like* parameter locks on up to 4 voices and CV/gate tracks; Model:Cycles is Elektron's cheapest: 6 FM tracks, sequencer with p-locks and conditions. Neither adds a mechanic missing above.

---------------------------------------------------------------------

## 6. Ranked shortlist: what to build first

1. Pressure macros (Rytm) with additive layers and a depth knob, driven by FSR + softpot; 12 macros, 48 lock slots. Cheap to build, fits the existing MIDI CC surface.
2. Scene A/B crossfade on lidar (OT). Parameter snapshot interpolation; most dramatic live effect per line of code.
3. Retrig with rate list + length + velocity curve, per-step override, "always on" latch. Rate = FSR pressure bins, curve sign = pressure slope.
4. Conditions: probability, A:B, FILL, PRE, NEI, 1ST as a per-step byte; lidar sets global probability / B.
5. Euclid per track with rotation under a softpot; locks stay on step index so rolls migrate.
6. FX lane (Syntakt FX track): p-locked FX sequencing, trigless locks.
7. Recorder trigs: capture master into track buffer on a step.
8. Temp Save/Reload and Control All with excludes.

### Open items / gaps
- DT2 Euclid parameter names, LFO trig mode names and DT2-specific condition list are [K]: confirm against the DT2 manual (PDF here would not extract; fliphtml5 copy returned 403).
- No YouTube transcripts were reachable this session.
- OT MkII manual (manualmachine.com) returned 403; scene counts come from the Wolkenhauer concepts sheet only.
