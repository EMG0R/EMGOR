# 1A. Sequencers + scatter: mechanisms to steal for PMOR / neuralgrid / NEPTR

Status: researched 2026-12-10. Not committed. Source-of-truth rule used here: only things read in a fetched
manual are stated as fact. Anything inferred is tagged **[INFERRED]**. Gaps are listed in section 12.

## 0. Fetched sources (all read this session)

| Tag | URL | Notes |
|---|---|---|
| TR8S | https://static.roland.com/assets/media/pdf/TR-8S_Reference_eng04_W.pdf | Reference manual, text extracted locally |
| MC707 | https://static.roland.com/assets/media/pdf/MC-707_Reference_eng02_W.pdf | Reference manual, text extracted locally. MC-101 not fetched (same Scatter engine family; unverified) |
| P6 | https://static.roland.com/manuals/p-6/en-US/119759755144754443.html | Scatter TYPE 1-10 / DEPTH / SPEED table only |
| CK | https://cdn.shopify.com/s/files/1/0757/8429/0571/files/cirklon_operation_manual_1.22.pdf?v=1724663917 | Cirklon manual V1.22 (2024) |
| MX | https://intellijel.com/downloads/manuals/metropolix_manual_v1.6.5_2026.09.16.pdf | Metropolix manual v1.6.5; product page https://intellijel.com/shop/eurorack/metropolix/ |
| RENE | https://ddlab.au.dk/fileadmin/ddlab/billeder_video_hjemmesiden/ReneManual.pdf | **Classic René** manual (X/Y clock, 4x4, PGM pages). Not the 2018 René (Z axis, 64 States) manual |
| MOVE | https://www.ableton.com/en/move/manual/ and https://www.ableton.com/en/release-notes/move-1/ | Manual page read to offset 100000 + a second chunk; release notes read |
| ELK1 | https://davetron5000.github.io/synth-docs/synths/elektron-digitakt.html | Digitakt conditions + retrig menu summary |
| ELK2 | https://cdm.link/new-elektron-octatrack-os-trig-conditions-awesome/ | Octatrack condition set |
| ELK3 | https://www.elektronauts.com/t/nei-and-pre-trig-conditions/51959 | PRE/NOT PRE rules quoting Elektron manual 10.10.3 |
| POLY | https://backstage.polyend.com/t/a-b-conditions-for-each-sequencer-pass/909 | Polyend Play Chance/Action options (quoted from the Play manual by a forum post) |

Fetch failures (so not used as evidence): sequentix.com Cirklon 1.20 URL (404), manualmachine.com Cirklon/René (403),
B&H Metropolix + Digitakt PDFs (403 / returned HTML), Elektron official Digitakt manual (never obtained: ELK1-3 are
secondary summaries, not the manual itself).

---

## 1. Sequentix Cirklon (CK)

### 1.1 Mechanism

P3 pattern = 16 steps per bar. Per step: note, velocity, length (`s:tt`, whole steps + 48ths of a step, max 96:0 or
"hold"), delay (0-47 ticks at 192 ppqn), four aux values (A-D, each = MIDI CC or an aux **event**), and flags: gate,
tie, **skip** ("skip over this step to the next un-skipped step"), X (transpose defeat), plus per-aux on/off status.

An aux event dynamically modifies the played value; the stored pattern is never changed. Order of evaluation on a
step (from CK ch.13 "How Events Work"): read note, gate, aux values; apply each aux event **in order A,B,C,D**
(a later aux can be redirected from an earlier one); if gate still on, send note.

Event families (CK ch.13, all ranges as printed):
- **Randomize**: "Rndmz note/velo/leng/dlay/B/C/D" add rand(0..auxvalue) to the value. **Rnd mask** gate/tie/X/aux flags:
  step draws 1-100; if the stored aux value < draw, the flag is turned off. The value IS the percent probability.
  Masking can only turn off an active flag, never turn on a flag. Cirklon's "probability" = a rnd mask on gate.
- **Accumulators** (three per pattern: note, velocity, aux D). Events: `offset X abs` (0..127), `offset X rel`
  (-127..+127), `X acc defeat`, `set X acc lim`, `add dAcc to leng`, `add dAcc to dlay`. Per-accumulator config:
  limit and limit mode `rtz` / `clip` / `rvtz` (reverse to zero) / `rvbp` (reverse bipolar); out-of-range `clip|wrap`;
  pattern-level `RoPS` (reset on pattern select, default on) and `xDAcD` (decouple aux D accumulator from aux D value
  so it can be used as a pure counter). Worked example in manual: aux A = `offset note rel` +12 on step 1 of a 4-note
  arp: note accumulator 12,24,36, then rvtz reverses the offset sign and walks back down.
- **Accumulator masks** (this is the cycle counter): `Mask gate,dAcc>n` = defeat gate unless the aux D accumulator
  is > n (also `n>dAcc`, and for tie / xB / xC). `mute trk, dAcc>n` = deactivate the track when accumulator > n and
  reset it. Manual: with aux D incremented by 1 per loop, "certain steps [are] not activated until the pattern has
  played for up to 127 times." That is a per-step "play after N loops" condition, and it composes with rnd mask.
- **Knob masks**: `Mask gate/tie/auxB-D/nAcc/vAcc/dAcc, Kn>n | Kn~n (within +/-3) | Kn<n` with knob A/B or track
  knob1/knob2 as the live source. This is performer-driven probability/threshold gating (e.g. knob = density).
- **Knob grab**: `knob n to velo/leng/auxC/auxD`.
- **Set step value**: set note / velocity / length / delay, `xpose by n`, `add n to xC|xD`, `set midi chan`.
  Manual idea: combine with a mask for "pattern morph" (aux D accumulator rising makes steps switch from normal
  note to the `set note` value), or random flip between two notes.
- **Repeat events**: `rep*2/3/4 note+n | velo+n` split the step into 2/3/4 equal parts, each note a share of step
  length by the length value; offsets (+/-127) added **cumulatively per repeat** (C, C#, D, D#). `prepeat*` = same
  with negative delay so repeats start before the step (grace notes). `rep*n by length` repeats n times at an
  interval = step length value; `set rep*n note+`, `set rep*n velo+`; `rep*n tbase` sets the repeat time in tbase
  units while keeping length. **`step rep*n`**: replays the whole step up to 256 times before advancing (stretches
  the bar).
- **Redirect aux**: `aux B/C/D = cc #n | event n`, `auxes to trk n...` (re-route all following auxes to another
  track so you can stack more than four events or send more than four CCs per step).
- **Pattern control**: `set lstep abs` (1-16) / `rel` (+/-15) (changes pattern length from a step, i.e. a
  self-modifying loop length = polymeter control), `set norm tbase` (1,2,4,8,16,32,64), `set trplt tbase`
  (2T..64T), `set direction` (reverts at pattern end).
- **Global control**: `mute trk n`, `un-mute trk n` (1-32), `set tempo`, `set scene xpos`.
- **Directions** per pattern: forward, reverse A, reverse B, alternate, pendulum, random, **brownian** (next 50%,
  prev 25%, repeat 25%), eitherway (50% next / prev). Skip flags honored in all direction modes. Per-pattern
  tbase gives polymeter/polyrhythm (each track own length + tbase).

Skip / repeat at track level: Cirklon does it through events (`mute trk`, `set lstep`, `step rep*n`, `set direction`),
not through a dedicated track-skip lane. There is no "N of M loops" counter object: the accumulator + mask pair is
the counter. [Cycle/skip/repeat are therefore emulated, not first-class.]

### 1.2 How players use it
Documented in the manual itself: random mask at 75% on step 1 for "plays 3 of 4"; random note offset for
lead-line variation, forced to scale by FTS; accumulator walks that raise a four-note arp by an octave per loop and
reverse; masks keyed on a per-loop counter for slow pattern evolution; knob masks for live density control. The
design principle: **events are tiny programs attached to steps, composed in four slots, order-dependent.**

---

## 2. Roland TR-8S (TR8) and MC-707/MC-101 (MC707), SCATTER

### 2.1 TR-8S Scatter (what the manual actually says)

TR8 p.12: "Scatter adds a digital-feeling groove to the loop playback by exchanging individual steps within the loop
playback and also by changing the playback direction or gate length." Applies as a **fill-in** type
(`FILL IN Type = SCATTER`); pattern setting `ScatterType 1-10` and `ScatterDepth 1-10` (PTN SETTING screen). Depth is
live-adjustable by holding AUTO FILL IN [MANUAL TRIG] + VALUE knob. Fill is triggered manually (MANUAL TRIG) or
automatically every 32/16/12/8/4/2 measures (AUTO FILL IN knob). Scatter is applied to the MIX OUT signal path
(TR8 signal flow: "Apply SCATTER (if FILL IN is set to SCATTER, and using MIX OUT output)"). **Scatter does not apply
to the first cycle of the loop; it applies from the second and subsequent cycles** (TR8 p.12 note). That is the
tell that it works on **captured/recent loop material, not a prescient reordering of the pattern**.

Not documented in any fetched manual: the names/behaviour of the 10 types, and what "depth" scales. The TR-8S
Reference manual lists ScatterType 1-10 and ScatterDepth 1-10 with no further text; the Roland P-6 manual (P6) lists
TYPE 1-10, DEPTH 10-100 in tens, SPEED SnGL|dbL, SCATTER Off|On, and repeats the same one-sentence definition. For
the exact type recipes the only way is to audition the hardware. **[INFERRED]** depth = fraction/probability of the
loop slices that get substituted, shifted, reversed or gate-shortened; types = fixed recipes that bias which of those
three operations dominate, and SPEED (P-6) = slice length halves (dbL = double rate). Do not implement from this
inference: implement from the MC-707 model below, which is parametric.

### 2.2 MC-707 Scatter (parametric, fully documented)

MC707 p.38-40: signal flow = SCATTER -> SPLITTER (pan, dry, FX1/FX2, send/return). Scatter can be inserted at
`POS` = EXT, PC (USB), TRACK1-8, or MIXOUT (before the compressor). **It slices the incoming audio on the clock grid
and re-plays slices in a new order.** Global SET:
- `SPLIT 1/1..1/16`: width of the divisions when dividing the clip. With SCALE 1/16, LENGTH 16, MEASURE 1:
  SPLIT 1/16 = sixteenths, 1/12 = eighth triplets, 1/8 = eighths. Step numbers beyond SPLIT's division count are ignored.
- `SCALE 1/8,1/16,1/32,1/4T,1/8T,1/16T`, `LENGTH 1-16` (beats per measure), `MEASURE 1-8`: the captured window is
  `SCALE x LENGTH x MEASURE` long, so **the slice grid is locked to the sequencer clock** (a window of N measures
  of the tempo).
- `LOOP-HOLD OFF|ON`: loop the playback while holding the captured audio; "if you change the tempo, playback speed and
  pitch change simultaneously" (i.e. it is a captured buffer, not time-stretched).

Per **step** (16 steps) and per **pad** (16 pads) effect cell (SCATTER EDIT, MC707 p.38-40):
| Param | Range | Meaning |
|---|---|---|
| SEQ (step only) | Default, 1-16 | which slice plays at this step. This is the reorder/permute |
| GRAIN | Default, 1-16 | which grain (slice) is played for each step and its timing |
| SIZE | 1-16 | range of steps the effect covers (window length) |
| HOLD | OFF, x1-x16 | repeat the SIZE-range that many times; OFF = continue to end of available steps |
| RETRIG | 1-32 | repeat within the SIZE range n times (ratchet of the slice) |
| RETRIG GLD | 1/32..OFF..32, Inf | gradual change of the retrig count over time; set opposite to a paired param for big change |
| REVERSE | OFF/ON | play the slice backwards |
| MUTE | OFF/ON | silence the slice (gate it out) |
| MASK | OFF/ON | if a long SIZE/HOLD overlaps another step, the overlapped step is muted |
| PIT CHRM / FINE / BEND / GLD | -24..+24 st, +/-100 ct, 1-400%, -400..400% | pitch, with glide for tape-stop/rise |
| LEVEL / LEV GLD | 0-255, -255..+255 | level with glide |
| PAN, FX SEND (MFX1/2, send/return, DRY) | 0-255 | per-slice routing |
| ATK TIME / DCY TIME | 0-1000 ms | per-slice envelope (click-free slices) |
Modes: pad mode (pad applies its effect while held, or cyclically if SIZE/HOLD > 1, in which case it is applied
only "to the step at the moment you press the pad"), step mode via the SCATTER button: **MOMENTARY** (applied while
held, effects of the steps applied consecutively from step 1) or **ALTERNATE** (toggle). Pads can be recorded into
steps (hold step + press pad).

Reorder/reverse recipe, distilled: define the window as 16 slices of the last captured N beats. A "program" of 16
cells: cell i plays slice SEQ[i] (default i), optionally REVERSE, RETRIG-subdivided, held for SIZE slices, repeated
HOLD times, with MUTE/MASK to resolve overlaps, glide on pitch/level. Everything is quantized to the slice grid.

MC-101 shares the Roland Scatter/Step Loop family; **not fetched**, assume identical per Roland marketing but
unverified.

### 2.3 TR-8S sub-steps, flam, probability, motion, step loop, variation, fill (TR8)

- **Sub step** (p.19, 21-22): `[SUB]` + pad divides a step by 1/2, 1/3 or 1/4 (hold SUB + VALUE to pick); plays
  the divisions as a roll in the step. **Flam** alternates with SUB STEP on the same button (SHIFT+SUB) with pattern
  param `Flam Spacing 0-8`. Sub steps are per-step, per-track data.
- **Probability** (p.20): long-press a pad: `PROB` and `SUB PROB`. SUB PROB = "the ratio of sub steps that actually
  play back". `MstrProb -100..+100%` offsets all probabilities in the pattern (global chaos knob).
- **Weak beats, alternate inst, accent per step**: SHIFT+pad = weak beat (softer hit); ACCENT [STEP] marks accented
  steps with a global accent level; hold pad + ACCENT LEVEL = per-step velocity.
- **Variations A-H** (8 per pattern, selectable together; each has own last step) and **two Fill-in variations**;
  track-level **Last Step** per track (p.11) = polymeter. Scale per pattern: 8th(T), 16th(T), 16th, 32nd. Shuffle
  -128..+127 per pattern.
- **Motion** (p.9, 16-17): knob/switch movements recorded per step as motion: REVERB/DELAY (level, time,
  feedback), MASTER FX (ON, CTRL), and per-instrument TUNE, DECAY, CTRL. Hold a pad + turn a knob = **p-lock a value
  to one step** (the Elektron-like path). Clear per step/knob/track/variation. Motion plays only while MOTION [ON].
- **Step loop** (p.23): hold SHIFT + INST PLAY, then press a step pad: that step's sounds loop (all instruments on
  the step). Hold a track button while pressing a step pad to latch it. While looping a step, VALUE knob or SUB
  divides the loop into a roll: 1 -> 1/2 (duplet) -> 1/4 (quad). Releasing resets the division to 1.
- **Roll** (INST PLAY, p.22): hold pad 12 (16th) / 13 (32nd) / both (64th) + instrument pad. Held with INST PLAY.

### 2.4 How players use it
Hold the fill (MANUAL TRIG) at the end of 4/8 bars with depth up for a stuttering rearrange; auto-fill every N
measures; momentary scatter stabs on the MC-707 pads; pre-sequence scatter cells in steps for composed glitch;
step loop as a "freeze this hit" performance move; roll via pads 12/13; PROB < 100 plus MstrProb sweep for
generative drift. Scatter is deliberately a *performance* fill, not a compositional layer.

---

## 3. Ableton Move (MOVE)

Read from the manual (to offset 100000 + a second chunk) and the release notes. **No probability, no ratchet, no
step conditions, no polymeter, no random** in what was read (second part of the manual, chars 100000+, had only the
control reference). What Move actually has:
- Step grid default 1/16, triplet grids (1/16T drops every 4th step), higher denominators paginate. Loop length per
  clip, Loop Mode up to 16 bars, time signatures per Set (release notes 2.1.0).
- Per step: hold a step: velocity (encoder), **length** (wheel, 10% of a step per click), **nudge** (arrows, 10% of a
  step per press; Shift = 1%; long press = a full step) = micro-timing in 1% units. Per-step **parameter automation**
  (hold a step with a note, turn an encoder: steps after it light red to the next note = p-lock lane; multiple
  steps can be held, 1.4.0 shows active parameters at the step).
- Groove: Shift+Step 7, triplet 16th swing 0-100% (>100% exaggerates) set-wide.
- **Repeat / Note Repeat** (Shift+Step 11): rate-based retrigger while held; the **Arpeggiator** shares the menu
  (Arp Up/Down/Random, melodic only).
- Copy/paste with automation, Quantize, Loop mode editing a bar.

**Steal:** the hold-a-step + encoder gesture (parameter lock without a menu), 1%-resolution nudge, and note length as
a per-step percentage of a step. Everything generative has to come from elsewhere; do not look to Move for logic.

---

## 4. Trig conditions: Elektron vs Cirklon vs Polyend

Elektron (ELK1, ELK2, ELK3, secondary sources; not the primary Elektron manual):
- `X%` probability; `A:B` cycle: plays on loop A of every B loops (the CDM article: N:8 plays every eighth loop);
  `FILL` / `NOT FILL` (play only while fill is held/latched; Digitakt: fill = while the Page/Fill key is held);
  `1ST` / `NOT 1ST` (only on first pattern loop pass / every pass but the first); `PRE` / `NOT PRE`: result of the
  last **evaluated conditional** trig on the same track (trigs without a condition are not evaluated, and PRE/NOT PRE
  trigs are skipped, e.g. "Trig 1 50% True -> Trig 2 PRE- False -> Trig 4 PRE True"); `NEI` / `NOT NEI`: the
  last evaluated conditional on the **neighbour track** (the track before the active track). Parameter locks sit
  beside the condition on the same trig; micro-timing moves the trig inside its step.
- Retrig menu (ELK1, Digitakt): per-trig rate, length (time the roll lasts), and **velocity curve** (negative =
  fade out, positive = fade up). Constraint stated: a new trig arriving before rate/length finish stops the retrig.
  Sample slice locks "create linear / random locks" = bulk p-lock generator.

Cirklon: probability = rnd mask on any flag; cycle count = aux-D accumulator + mask threshold; no PRE/NEI, but
masks can read knobs live and any accumulator, and events act on values (not only on gate); events can be
chained across 4 aux slots in fixed order.

Polyend Play (POLY, Play manual quoted): Chance options: `Always`, random `10-90%`, `Group with last` (plays only
if the previous conditioned step on the track played, one dice roll for a linked group), `Play N / Skip M` and
`Skip N / Play M` loop counters. Play/Skip values behave as the first loop in a single pattern; chains behave
differently. Tracker has only %, and users on the forum asked for PRE/NEI/1ST. **Play N / Skip M is the cleanest
expression of cycle counting** (a single (n,m) pair beats A:B for arbitrary lengths).

Mapping: Elektron `PRE` = Polyend `Group with last` (similar, single-roll groups); Elektron `A:B` = Polyend
`Play A / Skip B-A` for contiguous plays; Cirklon needs accumulator + mask to emulate it.

Cross-track dependency (`NEI`) is the only genuinely inter-track logic across all of these. Worth stealing: it is
how you make a hat that only fires when the kick missed.

---

## 5. Intellijel Metropolix (MX)

Two tracks x 8 stages. All of the following are per-stage per-track:

- **Pulse count 1-8** (stage stays that many clock pulses); **Gate type** HOLD / MULTI / SINGLE / REST
  (HOLD ties across the stage; MULTI = a gate per pulse; SINGLE = a gate on first pulse only; REST = silent).
  Pulse hierarchy: track clock divider -> stage pulse count -> gate type -> ratchet.
- **Skip**: per-stage flag; treats the stage as non-existent, its pulse count removed from the sequence length
  ("does not count toward the total number of pulses in the sequence length"). The manual also has a tip about quickly swapping which steps are skipped (text truncated in my extraction; not relied on).
- **Ratchet 1-8** per stage. Gate Stretching OFF: subdivides one pulse into n gates. Gate Stretching ON: mode
  `Multiply` (n ratchets spread over the whole stage's PULSE COUNT x DIV time: repeat rate speeds/slows with stage
  length), `Pulse` (all n in a single pulse: classic ratchet, fixed rate), or `Gated` (n ratchets per pulse: rate
  fixed by n, count grows with gate length). Gate length for pulses and ratchets is a % (1-99) per stage, overriding
  the track gate length.
- **Probability** 0-100% per stage with **TARGET** `Stage` (one roll for the entire pulse run: all pulses play
  or none) or `Pulse` (independent roll per pulse). Long-press resets to 100%/Stage. ALT edits all stages at once.
- **Accumulator** (per-stage + per-track options): `TRANSPOSE AMOUNT` in scale degrees (default +/-7, range from
  the manual; limit range 1-28 degrees = 4 octaves for a 7-note scale). `TRANSPOSE TRIGGER`: **Stage** (once per
  stage visit), **Pulse** (once per pulse), **Ratchet** (once per ratchet). `LIM`: positive limit, negative limit,
  `Mode` stage-only vs entire track, `Order` pendulum / random ("drunken walk": 50% step in the set direction, 30%
  opposite, 20% no accumulation, distance random 1..amount) / hold (stick at limit) / (wrap noted for bipolar random:
  "accumulations wrap to the opposite limit"), `Polarity` bipolar (between both limits) / unipolar (between stage
  pitch and one limit), `Reset` Manual / Auto (resets whenever the sequence resets, incl. when LEN pulses count
  rolls) / Aux-Mod (only an Accum Reset from AUX or MOD lane resets). Interaction table: PROB-suppressed stage or
  pulse acts like REST: it does **not** advance the accumulator. GATE TYPE x TRIGGER table: Hold = once per stage
  play for any trigger; Multi: Pulse trigger = every pulse, Ratchet trigger = every ratchet of every pulse;
  Single: Pulse trigger = first pulse only, Ratchet trigger = ratchets in first pulse only; Rest = never. Ratchets
  do not accumulate when the trigger is Stage or Pulse.
- Also: per-track CV lane + gate-toggle lane (per-stage), track LEN/DIV (polyrhythm: tracks have independent length
  and divider "with some surprisingly complex patterns and polyrhythms"), MOD lanes, AUX inputs for accumulator reset.

How players use it: ratchet + accumulator in one stage = "root-3rd-5th arpeggio in a single pulse" (3 ratchets,
+4 degrees per ratchet, per the MusicRadar-style walkthrough surfaced in search; not primary), probability on `Pulse`
target for broken rolls, Aux resets to re-sync a drifting pitch walk.

## 6. Five12 Vector Sequencer

**Not fetched.** Search did not reach a primary Vector Sequencer manual in this session. Do not rely on any claim
here. The accumulator/stage-repeat concepts in the brief are covered by Metropolix (section 5) and Cirklon (section 1); Vector's
own page needs a follow-up fetch (see section 12).

## 7. Make Noise René (RENE, classic manual)

Mechanism (RENE p.5-14): 16 "locations" in a 4x4 grid. Two clock inputs: X-CLK drives an X counter 0-3, Y-CLK a Y
counter 0-3; the pair (x,y) is the next location (e.g. X=2, Y=3 -> location 14). There are no steps in the usual
sense: every location has a knob (CV) + two gate programmings (X gate page, Y gate page; gate output fires when a
location with gate ON is arrived at; width follows clock width and logic).
- **Counters** (X-FUN / Y-FUN): FWD (0..3 wrap), BWD, PEND (0,1,2,3,2,1,0...), Snake (X-CLK/X-CV scan one of 8
  memorized coordinate sets; Y-CLK/Y-CV select which set; gate per axis move), CLK RST (a pulse at X-MOD/Y-MOD resets
  that counter to 0), Glide (slew between X-axis steps when MOD is high).
- **ACCESS** page: grant/deny each of the 16 locations; the touch grid performs ACCESS live ("René will go to only the
  locations the performer is touching"; touch+release = new start point; PGM2 latches touched locations).
- **Seek/Sleep**: on arrival at an ACCESS-denied location, Seek jumps immediately to the next accessible location
  "FAST"; Sleep keeps counting and rests until the counters land on an accessible location. "Seek moves more, Sleep
  will rest more." This is the single best rest-generation trick in the set.
- **Logic**: three rows, on each axis: `CLK x MOD` (AND/OR/XOR; result drives the counter and gates), `GATE x MOD`
  (gates only), `GATE x opposing CLK` (derive gate from the other axis clock). The final stage is gate on/off
  per location: "Gate programming has top level control."
- Quantizer with stored scales and stored voltages; startup state save (hold PGM2 2s).
- **Not in the classic manual and not claimed:** 2018 René's Z axis and 64 States (that is search-result level only,
  not fetched).

How players use it: patch two clocks at different divisions so the X x Y beat produces a long, non-repeating
walk through 16 values; play the touch grid as a performance ACCESS mask; use the logic rows to make rests. Core
idea for PMOR: **two coprime counters walking a 2D table = long polymeter for free**.

---

## 8. What to steal, per feature

| Feature | Source | What to copy | PMOR/neuralgrid expression |
|---|---|---|---|
| Condition set A:B, PRE, NEI, 1ST, FILL, % | Elektron | semantics above | one `Cond` field per step |
| Play N / Skip M, Group with last | Polyend | cleaner loop counters, group dice | `Cond` variant |
| Rnd mask / probability on any flag | Cirklon | mask works on gate, tie, aux, accumulators | probability on lock lanes too |
| Accumulator + threshold mask (loop counter) | Cirklon | per-pattern counters usable as thresholds | `Accum` bank in track state |
| Accumulator with trigger scope (stage/pulse/ratchet), limits, order, polarity, reset | Metropolix | exact enum set and the PROB-does-not-advance rule | `AccumCfg` per track + per-step amount |
| Probability target stage vs pulse | Metropolix | one roll for a run vs a roll each | `ProbScope` |
| Ratchet modes multiply/pulse/gated, gate stretch | Metropolix | three timing policies | `RatchetCfg.mode` |
| Ratchet velocity curve, rate, length | Elektron Retrig | fade in/out curve | `RatchetCfg.velCurve` |
| rep*n offsets per repeat (note, velo), prepeat (negative delay), step rep*n (whole-step replay) | Cirklon | cumulative per-repeat offsets, grace notes | `RatchetCfg.pitchStep`, `preDelay`, `stepRepeat` |
| Sub-steps 1/2,1/3,1/4 + SUB PROB, flam spacing | TR-8S | | `Ratchet` + `flamTicks` |
| Micro-timing +/-1% of step, ticks | Move, Cirklon | 1% resolution or ticks | `int16 delayTicks` |
| Hold-a-step + knob = p-lock | TR-8S motion, Move, Elektron | | grid gesture |
| Last step per track, per-track divider | TR-8S, Metropolix, Cirklon `set lstep` | polymeter and self-modifying length | `Track.length`, `clockDiv` |
| Seek/Sleep + ACCESS | René | rests from skipped locations | `skipMask` + `restPolicy` |
| X/Y coprime counters | René | 2D walk | optional `Walker` track mode |
| Brownian direction | Cirklon | 50/25/25 | `Dir::Brownian` |
| Scatter (slice reorder, reverse, hold, retrig, glide, mask, grain) | MC-707 | full param table above | `ScatterCell` |
| Step loop (hold a step, subdivide into roll) | TR-8S | | grid gesture |
| MstrProb offset (-100..+100) | TR-8S | global chaos | `Pattern.mstrProb` |
| Knob mask (live threshold) | Cirklon | performer-driven density | a lidar/ribbon-fed variable |

---

## 9. STEAL FOR EMGOR: unified step/event data model (C++)

Design rules:
1. A step is **data**. Evaluation is a fixed pipeline over data with a per-track state struct. No per-step
   lambdas. Everything fits a flat POD so it can live in a double-buffered pattern array and be copied by the
   audio thread without allocation.
2. Time is ticks. Use PPQN = 960 (divides 1/3, 1/5, 1/4, 1/16, 1/64 cleanly; Cirklon's 192 is too coarse for 1%
   nudge at slow tempi). Micro-timing is signed ticks, not a percentage, converted from % at edit time.
3. Randomness is seeded and deterministic per (track, step, cycle, slot) so glitch can be repeated; a `reseed`
   gesture is a performance move. TR-8S says nothing of this; NEPTR already has a similar "tape randomness vs
   preset recall" note (project memory), so make seeding explicit.
4. Probability/conditions live on **every layer** (gate, each p-lock, ratchet, scatter), not only gate.
5. Post-stage: events pass into a Scatter stage which can reorder/reverse/retrig at **event level** (drum voices)
   and signal-level in NEPTR (audio ring buffer). Same cell struct, two backends.

```cpp
// ---------- time + ids ----------
constexpr int  kPPQN = 960;
using Tick    = int32_t;
using ParamId = uint16_t;          // engine-wide parameter ids (voice params, FX params, NEPTR macros)

// ---------- conditions (Elektron + Polyend + Cirklon, one evaluator) ----------
enum class CondKind : uint8_t {
  Always, Prob,            // Prob: pct in a
  Cycle,                   // a:b  (play on loop a of b)        [Elektron A:B]
  PlaySkip,                // Play a / Skip b loops             [Polyend]
  First, NotFirst,         // 1ST / !1ST                        [Elektron]
  Fill, NotFill,           // FILL / NOT FILL                   [Elektron]
  Pre, NotPre,             // result of last evaluated cond on same track
  Nei, NotNei,             // result of last evaluated cond on neighbour track
  GroupWithLast,           // share dice with previous conditioned step [Polyend]
  AccGt, AccLt,            // accumulator k > / < threshold      [Cirklon dAcc mask]
  KnobGt, KnobNear, KnobLt // live source (ribbon, lidar, FSR)  [Cirklon knob mask]
};
struct Cond {
  CondKind kind = CondKind::Always;
  uint8_t  a = 0, b = 0;       // pct | cycle a:b | play/skip | accumulator index
  uint8_t  src = 0;            // KnobXxx: which live source id (0 = ribbon0, 1 = lidar0, ...)
  uint8_t  invert = 0;         // optional global NOT
  int8_t   thresh = 0;         // 0..127 for Acc/Knob kinds
};

// ---------- ratchet / roll (Metropolix + Cirklon rep + Elektron retrig + TR-8S sub step) ----------
enum class RatchetMode : uint8_t { InStep, Multiply, Pulse, Gated };   // MX semantics when stretched
enum class ProbScope  : uint8_t { Stage, Pulse };                       // MX PROB target
struct VelCurve { int8_t slope; uint8_t shape; };   // Elektron: neg = fade out, pos = fade up; shape: lin/exp/ease
struct Ratchet {
  uint8_t   count    = 1;                 // 1..32 (MX 1..8, MC-707 RETRIG 1..32)
  RatchetMode mode   = RatchetMode::InStep;
  uint8_t   subProb  = 255;               // TR-8S SUB PROB: 255 = all play, else per-repeat percent (0..100 scaled)
  VelCurve  vel;                          // velocity curve across repeats
  int8_t    pitchStep = 0;                // semitones added cumulatively per repeat (Cirklon rep*n note+)
  int8_t    veloStep  = 0;                // additive velocity per repeat
  int16_t   preDelay  = 0;                // negative ticks = prepeat (grace notes before the step)
  int16_t   flamTicks = 0;                // TR-8S flam spacing (0 = no flam)
  uint8_t   stepRepeat = 1;               // Cirklon step rep*n: replay the WHOLE step (1..64) -> lengthens the bar
  uint8_t   accumTrigger = 0;             // 0 none, 1 per stage, 2 per pulse, 3 per ratchet (MX)
};

// ---------- p-lock lane (TR-8S motion, Elektron lock, Move step automation) ----------
struct Lock {
  ParamId id;
  float   value;
  uint8_t slide = 0;                      // 0 = hold, else glide ticks/ratio to next lock (MX-style slide / Move automation)
  Cond    cond;                           // lock can have its own probability/condition (Cirklon: mask on aux)
};
constexpr int kMaxLocks = 6;

// ---------- aux events (Cirklon, order-dependent slots) ----------
enum class AuxOp : uint8_t {
  None, RndAdd, RndMask, OffsetAbs, OffsetRel, SetValue, StepRepeat,
  SetLastStep, SetDir, MuteTrack, RedirectTrack, KnobGrab
};
struct Aux { AuxOp op; uint8_t target; int16_t value; };   // target = param/flag enum; up to 4 slots in order

// ---------- scatter cell (MC-707 SCATTER EDIT) ----------
struct ScatterCell {
  uint8_t  seq    = 0;       // 0 = default; else 1..16 which slice plays (reorder)
  uint8_t  grain  = 0;       // 0 = default; else slice alt grain / timing shift
  uint8_t  size   = 1;       // range of steps covered 1..16
  uint8_t  hold   = 0;       // 0 = off, else 1..16 repeats of the SIZE range
  uint8_t  retrig = 1;       // 1..32
  int8_t   retrigGld = 0;    // change of retrig over successive holds (-32..32), "Inf" = 127
  bool     reverse = false, mute = false, mask = false;
  int8_t   pitchChrm = 0;    // semitones -24..+24
  int16_t  pitchGld  = 0;    // -400..+400 percent
  int16_t  levelGld  = 0;    // -255..+255
  uint8_t  atkMs = 0, dcyMs = 0;     // per-slice envelope
  uint8_t  fxSend[3] {0,0,0};        // MFX1, MFX2, send/return
};
struct ScatterProgram {                      // = 16 pads/steps worth of cells
  ScatterCell cell[16];
  uint8_t  split = 16;                       // slice grid (SPLIT)
  uint8_t  scale = 1, length = 16, measure = 1;   // window = scale*length*measure of clock
  bool     loopHold = false;                 // freeze captured window, tempo shifts pitch (as MC-707 states)
  uint8_t  mode = 0;                         // 0 momentary 1 alternate 2 sequenced
  uint8_t  depth = 10;                       // 1..10 (TR-8S); scales cell activation probability [INFERRED]
};

// ---------- the step ----------
struct Step {
  uint8_t  flags = 0;        // gate, tie, skip, accent, weakBeat (Cirklon/TR-8S)
  uint8_t  voiceOrNote = 0;  // drum voice id or note
  uint8_t  velocity = 100;
  uint16_t length = 0;       // ticks, 0 = default; Cirklon "hold" = 0xFFFF
  int16_t  delay  = 0;       // micro-timing ticks, +/- (Move 1% / Cirklon 0..47)
  Cond     cond;             // step-level condition
  Ratchet  ratchet;          // ratchet / roll / flam / sub step
  Lock     locks[kMaxLocks]; // p-locks
  uint8_t  nLocks = 0;
  Aux      aux[4];           // event slots, order-dependent
  uint8_t  scatterCell = 0;  // index into ScatterProgram (0 = none): "sequenced scatter" per step
  uint8_t  accumAmount = 0;  // MX per-stage transpose amount, in scale degrees (signed in a union if needed)
  int8_t   probTarget = 0;   // ProbScope
};

// ---------- accumulator (MX + Cirklon, one engine) ----------
enum class AccOrder : uint8_t { Fwd, Pendulum, Random /* 50/30/20 walk */, Hold };
enum class AccReset : uint8_t { Manual, Auto, AuxOnly };
struct AccumCfg {
  int8_t   posLimit = 7, negLimit = -7;
  AccOrder order = AccOrder::Pendulum;
  bool     bipolar = true;
  bool     wrap = false;                // Cirklon out: clip|wrap
  bool     trackWide = false;           // MX Mode: stage-only vs track
  AccReset reset = AccReset::Auto;
  bool     resetOnPatternSelect = true; // Cirklon RoPS
};
struct AccumState { int16_t value = 0; int8_t dir = +1; };   // per accumulator

// ---------- track ----------
enum class Dir : uint8_t { Fwd, RevA, RevB, Alt, Pend, Rand, Brownian, EitherWay };
struct Track {
  uint8_t  length = 16;                 // TR-8S track Last Step, MX LEN, Cirklon lstep
  uint8_t  clockDivNum = 1, clockDivDen = 1;   // polymeter/polyrhythm per track
  Dir      dir = Dir::Fwd;
  uint16_t skipMask = 0;                // step skip bits; skipped steps do not count pulses (MX)
  uint8_t  restPolicy = 0;              // René Seek/Sleep on skipped/denied: 0 seek (jump), 1 sleep (silent)
  AccumCfg accCfg[3];                   // note, velocity, aux D (counter)
  Step     steps[64];
};
struct TrackState {                      // runtime
  uint32_t loopCount = 0;                // cycle for A:B, 1ST
  uint8_t  playSkipCounter = 0;
  bool     lastCondResult = true;        // PRE
  bool     lastCondValid  = false;
  AccumState acc[3];
  uint32_t rngCounter = 0;               // deterministic dice: hash(seed, track, step, loop, slot)
};

// ---------- pattern (variations, fills) ----------
struct Pattern {
  Track    track[16];
  ScatterProgram scatter;
  int8_t   mstrProb = 0;                 // TR-8S MstrProb -100..+100
  uint8_t  fillVariant[2];               // TR-8S fill-in 1/2
  uint8_t  variation = 0;                // A..H (8 stored; selected as bitmask for multi-play)
};
```

### 9.1 Evaluation pipeline (per track, per clock tick edge into a step)
1. **Step selection**: apply `dir`, `skipMask`, and `restPolicy`; Brownian uses the 50/25/25 rule; Rand uses RNG; a
   skipped step is removed from the pulse count (MX). `stepRepeat` stretches the bar (Cirklon).
2. **Counter update**: `loopCount++` on wrap (feeds A:B, 1ST). Aux-D accumulator may auto-increment on wrap
   (Cirklon "offset aux D rel" on step 1 idiom).
3. **Condition eval** (Cond): order Prob -> Cycle/PlaySkip -> Pre/Nei -> Fill/First -> Acc/Knob. Result stored in
   `lastCondResult` (PRE/NEI evaluate **only conditional steps**, per ELK3). `GroupWithLast` reuses the previous roll.
   `mstrProb` biases percent-type conditions (clamped 0..100). Probability scope Stage vs Pulse: one roll per
   visit or one per pulse/ratchet (MX).
4. **Aux events** in slot order 0..3: they can alter value fields (RndAdd, SetValue), flags (RndMask),
   accumulators, direction, length of the track (SetLastStep), mute other tracks, redirect later aux slots to
   another track (Cirklon). They run only if step passed step 3.
5. **Accumulators**: advance by `accumAmount` if the trigger scope says so (Stage / Pulse / Ratchet); suppress if
   the step or pulse was PROB-skipped or gate type is REST (MX rule); apply `order` (pendulum / random walk 50/30/20
   / hold), limits, polarity, wrap or clip; resolve reset policy.
6. **Ratchet expansion**: build the event list. `InStep`: subdivide step into `count` equal slices; `Multiply`,
   `Pulse`, `Gated` follow MX; each repeat gets velocity from `vel` curve (+`veloStep`), pitch from `pitchStep`,
   optional per-repeat `subProb`; `flamTicks` adds a grace hit; `preDelay` shifts the whole run earlier.
7. **P-locks**: per event, look up and apply locks, evaluating each lock's own `cond`. Slide = interpolate toward
   next lock.
8. **Micro-timing**: `delay` + groove/swing (Move triplet-swing 0..100+%; TR-8S shuffle) + humanize jitter; clamp so
   events are never reordered across step boundaries unless flagged.
9. **Scatter stage** (see 10).
10. **Emit** events to engine/NEPTR bus with absolute tick stamps.

### 9.2 Scatter implementation notes
- **Event backend (drum voices)**: keep the last N beats of *rendered events per track* in a ring; scatter picks cell
  `i` at each slice boundary, replays slice `seq[i]` from the ring with `reverse` = reverse event order and reverse
  sample playback on that voice, `retrig` subdividing the slice, `hold` repeating the SIZE range, `mask` muting
  overlapped slices, `mute` cutting. Respect the TR-8S rule: **do not scatter the first cycle** (nothing to
  recall); and the MC-707 one: **slice grid = SCALE x LENGTH x MEASURE of the clock, SPLIT divisions**, steps past
  SPLIT ignored.
- **Audio backend (NEPTR)**: capture the last window into a ring buffer; each slice read pointer is a
  clock-locked playhead, reverse = negative read direction, `retrig` and `hold` re-wind the read pointer, glide =
  per-slice rate ramp, atk/dcy = per-slice envelope (click-free). `loopHold` freezes capture; MC-707 states tempo
  change then changes speed+pitch together (acceptable for glitch; for tempo-locked mode, rewrite the window
  length per tempo).
- **Depth**: TR-8S exposes 1-10 with undocumented semantics. Implement `depth` as the probability that each cell
  deviates from default (per cell dice), so depth 0 = untouched, 10 = every cell active [INFERRED, flagged].
- **Slice clock sync**: cell boundaries are tick-quantized from the master PPQN; never free-run.

### 9.3 Polymeter
Per-track `length` and `clockDiv`; two coprime counters (René) are available as an alternative track mode: `Walker`
= (x,y) from two clock divisions indexing a 4x4/8x8 location table, with Seek/Sleep. Cirklon `SetLastStep` and
Metropolix pulse counts give modulation of length at run time. Pattern-level fill variants and A..H
variations, each with its own last step (TR-8S).

---

## 10. Mapping to the 8x8 grid (FSR pressure, ribbons, lidar)

| Mechanic | Gesture (suggested) | Why |
|---|---|---|
| Trig on/off | tap pad | baseline |
| Velocity | FSR pressure while holding the step (TR-8S "hold pad + ACCENT level", Move hold + encoder) | pressure = natural velocity |
| Probability | hold step + slide on ribbon 0 (value 0-100) | Metropolix per-stage amount; Elektron "hold + knob" |
| Condition kind | hold step + tap a condition row (A:B, PRE, NEI, 1ST, FILL) on a legend row; ribbon sets a/b | Elektron condition page folded into one row |
| Ratchet count | hold step + press N-th pad on a ratchet row (1..8) or pressure steps 1..8 | Metropolix RATCH lane, MC-707 RETRIG |
| Ratchet velocity curve | hold step + second ribbon slope (fade in / out) | Elektron retrig velocity curve |
| Micro-timing | hold step + drag left/right on a ribbon (1% resolution) | Move nudge 1%, Cirklon delay |
| P-lock | hold step + touch a macro column + ribbon value; FSR pressure = hold-to-record | TR-8S motion, Move step automation |
| Step loop / freeze hit | hold step with Shift row (momentary), pressure squeezes roll division 1, 1/2, 1/4 | TR-8S STEP LOOP |
| Scatter pad | dedicated row of 16 cells (two grid rows) = MC-707 scatter pads; momentary hold plays the cell | MC-707 pads |
| Scatter depth | lidar height or ribbon | TR-8S MANUAL TRIG + VALUE |
| Scatter reorder | drag one cell onto another: swap `seq`; lidar tilt toggles reverse | MC-707 SEQ + REVERSE |
| Accumulator amount | hold step + ribbon (signed) | Metropolix per-stage amount |
| Accumulator limit/order | page with 3 pads: pendulum/random/hold + ribbon limit | Metropolix LIM |
| Counter threshold mask | choose "Acc>n" in the condition row | Cirklon accumulator mask |
| Track length / polymeter | tap the last step of a track row (TR-8S Last Step) | direct visual |
| Track clock div | hold a track pad + ribbon | Metropolix DIV |
| Skip / rest | long-press a step to toggle skip; swap skip mask with one pad | MX skip tip |
| Seek / Sleep rest policy | one toggle pad per track | René |
| Direction | direction cycle pad (8 modes) | Cirklon directions |
| Chaos / MstrProb | lidar distance or a dedicated ribbon | TR-8S MstrProb -100..+100 |
| Cross-track dependency (NEI) | hold step + tap another track row | Elektron NEI |
| Fill / Fill hold | momentary pad (FILL) and latch pad | Elektron FILL, TR-8S fill-in |

Mechanics that do **not** map to gestures and should stay data/menu: accumulator order/polarity/reset, aux slot
programming, accumulator mask thresholds on the aux-D counter, redirect-aux, RNG seed, scatter SPLIT/SCALE/
LENGTH/MEASURE. Expose these through the web UI / a mode page, not the grid.

---

## 11. Priorities (implement order)
1. `Step` + `Cond` + `Ratchet` + micro-timing + p-locks (this alone gives Elektron-class hard drums).
2. Per-track length/div (polymeter) + directions + skip.
3. Accumulator engine with trigger scopes and PROB interaction.
4. Scatter (event backend first, audio backend in NEPTR second).
5. Aux events and Walker mode last (highest cost, lowest per-gesture payoff).

## 12. Gaps, uncertainties, and things I could not verify
- TR-8S Scatter **type names/recipes (1-10) and depth meaning are not in any manual I could fetch**. Hardware audition
  or a video transcript is needed. The depth description in 2.1/9.2 is inference.
- MC-101 manual not fetched; Scatter parameters are from the MC-707 manual.
- Five12 Vector Sequencer: **not researched** (no primary source fetched).
- Make Noise **René 2018 (Z axis, 64 states)** is not covered: the fetched manual is the classic René.
- Elektron condition semantics come from secondary pages (davetron5000, CDM, Elektronauts quotes of manual
  section 10.10.3), not the primary Elektron manual. `1ST` semantic differs slightly across pages (first loop only);
  NEI source is "neighbour track, the track before" per Elektronauts, but davetron5000 says "previous condition on
  track 1"; I use the Elektronauts meaning but that is unresolved.
- Polyend Play options are quoted from a forum post that cites the Play manual; verify against the manual PDF.
- Move: the second half of the manual was only partly returned by the fetch tool; I cannot rule out probability or
  advanced features added after the 2.x-era release notes read here.
- Metropolix "root-3rd-5th single pulse arpeggio" is from search-result text, not the manual. Use the manual's
  GATE TYPE x TRIGGER table instead.
- Cirklon V1.22 is a 2024 manual; the `rep*n tbase` event is described as "new to Cirklon" (not in P3).
- I did not check any performance/latency cost of the pipeline on Pi 5; pattern evaluation is O(events) and
  should be negligible, but the scatter audio backend needs ring-buffer bandwidth review (project memory
  "agent memory bandwidth vs live audio" applies).
