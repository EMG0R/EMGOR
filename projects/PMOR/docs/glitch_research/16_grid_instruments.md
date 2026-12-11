# 16. Grid instruments: UI patterns to steal for neuralgrid glitch mode

Status 2026-12-10. Research pass, web only. Evidence tags: [V] = read on the cited page this session; [K] = from general knowledge, not re-verified; [GAP] = could not be fetched. Several vendor sites (Novation userguides, Perfect Circuit) returned 403, and the Cheat Codes 2 / mlre / Hapax details did not load, so those rows lean on [K].

## 1. What each instrument does with a grid

### monome / norns / ansible
- **Kria (ansible)** [V] https://monome.org/docs/ansible/kria/
  - Bottom row is the whole nav: keys 1-4 track select, 6-9 Trigger/Note/Octave/Duration, 11-13 Loop/Time/Probability modifiers, 15 Scale, 16 Pattern.
  - Press a parameter key again = sub-page (Trigger -> ratchet, Note -> alt note, Octave -> glide). Key blinks while inside.
  - Hold a modifier = its view shows only while held (Time, Probability). Hold Loop + tap track key = mute.
  - Pattern: tap loads, hold stores (LED pulses on save). Hold Pattern + row-7 key = meta-pattern (64 steps of pattern chain).
  - Probability: each column is a 4-row fader, 100/50/25/0 %. Cheap, readable, no menus.
  - Time: top row picks division 1-16 per track. Direction modes: fwd, rev, triangle, drunk, random.
  - Scale page: bottom row root, each row up adds semitones. Hold a step + press another key in its row = temporary live note adjust.
  - LED: dim = inactive/default, bright = active/primary; current setting is the bright block among dim blocks.
- **Meadowphysics** [V] https://monome.org/docs/ansible/meadowphysics/
  - Each row is an independent counter running right-to-left; event fires when the lit position falls off the left edge. Press a key to set the count (2-16). Hold one key + press another in the row = range (count steps through it).
  - Right half of the grid = speed (clock division). Hold left two keys = rules screen: per-row rules inc/dec/min/max/rand/pole/stop applied to position, speed, or both. Rows can reset other rows.
  - Generative engine that is entirely readable from the grid. Strongest model for "rules that mutate other rows".
- **norns grid conventions** [V] https://monome.org/docs/norns/grid-recipes
  - Brightness 15 full / 8 half / 0 off. Dirty-flag redraw, 30 fps clock loop.
  - Long press (0.25-0.5 s) toggles an alt state. Used for modifiers and half/full brightness toggles.
  - "Range" gesture: hold one key, press another in the same row. "Switches": one lit key per column = step sequencer base. "Meters": vertical bars.
- **Patchwork** (gist) [V] https://gist.github.com/dndrks/946abb619bbce2761936a612f3c83fcf : hold key 1 > 1 s flips EDIT/COMMANDS pages. Playhead brighter than pattern values.
- **mlr / mlre** [K, partly V] https://cdm.link/2022/08/mlre-is-an-expanded-version-of-the-classic-monomer-mlr-focused-on-performance/ [V: macros, transpose, LFO, auto-length pattern recording locked to clock]. Classic mlr layout [K]: top row nav/pattern/recall, middle rows each a track = a playhead across a looped buffer; tap a column to jump playhead (cut), hold two keys on a row to set loop window. Gridful doc for the Workshop Computer port confirms: nav on top row, "hold a top/bottom key then press pattern/recall to clear" https://raw.githubusercontent.com/TomWhitwell/Workshop_Computer/430d70caea80fe5923fd81a4bc02c9297d07267e/releases/15_MLRws/docs/Gridful.md
- **Cheat Codes 2** [K; docs not retrieved] https://github.com/dndrks/cheat_codes_2 : 3 banks x 16 pads on a 128 grid, per-bank live loop, grid patterns (record gesture replay), arp, step-seq of pad recalls, "random" per bank. Take: the pad IS the gesture; the gesture recorder (pattern) is a separate layer you can overdub.
- **earthsea / awake / flora / arcologies** [K, grid-recipes confirms earthsea momentary press-to-light] : earthsea = pitch keyboard with gesture recording (pattern record/replay); awake = two looping step strings, one the note pointer, one the octave modifier, different loop lengths = phasing; flora = L-system growth where the grid shows and edits the plant; arcologies = cellular-ish block field where tiles emit/react to neighbours. Common thread: two mismatched loop lengths and/or rules produce slow-evolving material from a tiny state.
- **midigrid** (run norns grid scripts on Launchpads) [V, via search] https://github.com/jaggednz/midigrid . Useful: holding a modifier across a page flip keeps it held.

### Ableton Push 3 / Live 12 [V] https://ableton.com/en/release-notes/push-12
- Layout button cycles layouts; hold = menu. Layouts include 16 Pitches (drum rack/slices played melodically in key), XYZ (X, Y, Z=pressure via MPE; pressure only acts past a threshold, off by default), Macro Variations on pads.
- Step edit: hold Accent + slide a step = velocity; diagonal slide over steps draws a velocity curve.
- Rhythm Generator (drum racks): 4 sliders: length (<=16), density, variation, shift (<=8 steps). Generate, then hand-edit.
- Follow Action chance A/B sliders per clip, probability on notes, grouped notes share edits. On standalone, Delete + encoder tap resets a value.
- Live 12 MIDI Transformations/Generators (arpeggiate, connect, ornament, recombine, shape velocity, etc.) [K, not in the fetched notes]: non-destructive "apply then edit" tools. Idea to steal: generative ops are a one-shot you commit, not a running process.
- Live 12.3 XYZ: https://www.ableton.com/en/blog/live-12-3-is-coming/ (via search, [V] title only).

### Novation
- **Circuit Rhythm** [V via search snippets] https://userguides.novationmusic.com/hc/en-gb/articles/26207066285074-Mixing-and-performing-on-your-Circuit-Rhythm (page 403 on fetch). 32-pad performance area; pads 1-16 are steps, pads 17-32 the slice keyboard in 16-slice mode; Keyboard/Slice toggle on pads 31/32; step-hold + sample pad = assign sample to that step; 7 customisable live performance FX (Grid FX templates in Components).
- **Launchpad Pro MK3** [V via search] https://us.novationmusic.com/articles/launchpads-custom-modes-expand-your-horizons : 8 custom modes on Track Select buttons; Note mode has chromatic/scale layouts and a Drum mode classic 4x4 pad layout; with Ableton Drum Rack selected, Note mode mirrors the rack. Custom modes built from widgets (faders, pads, etc.) in Components.
- The Launchpad "drum 4x4 + steps" layout [K]: lower-left 4x4 = drum pads, remaining 48 pads = steps for the selected drum. Same idea Circuit uses.

### Squarp Hapax / Pyramid [V via search; manuals not read] https://manuals.online/squarp-instruments/recording-equipment/hapax/user-manual/18uar , https://manualmachine.com/squarpinstruments/pyramidsequencer/20201556-user-manual
- Per-track effect chain (Pyramid: 4 per track; Hapax: rack). Hapax FX at release: Mod Matrix, Arpeggiator, Chance, Euclidean, Note Filtering, Harmonizer, LFO, Randomizer, Scaler, Swing, Envelope. Scaler after random FX keeps results in key.
- Pyramid: EFFECTS stepmode = per-step FX param locks; EUCLID stepmode auto-fills steps.
- Take: FX that transform the note stream (not audio) are the algorithmic layer; order matters (random -> scaler).

### Akai Force / MPC Live 3 [V via search] https://www.soundonsound.com/reviews/akai-force , https://www.soundonsound.com/reviews/akai-mpc-live-iii
- Force 8x8 pads cycle Launch / Note / Step Sequencer modes. In step mode clip pads become step buttons; melodic mode puts four note rows below the steps. Note Event FX / Note Seq details [GAP].
- Take: one physical 64 re-purposed by an explicit mode button with a clear colour change.

### Polyend Medusa [V via search, launch-era] https://musicradar.com/reviews/dreadbox-and-polyend-medusa , https://cdm.link/2019/06/polyend-medusa-review/
- 64 pads, two modes: Notes (pads = keyboard, chord shapes) and Grid (each pad = one step, steps can hold parameter data). Reviewers flag weak visual feedback. Lesson: a dense 8x8 grid needs colour coding or it is unlearnable.
- Polyend Tracker performance mode [V via search] https://www.engadget.com/polyend-tracker-groovebox-sampler-review-170118746.html : punch-in FX (beat repeat, LPF, transpose) on all or single tracks. Direct glitch precedent.

### Ableton Note app, Circuit Tracks details [GAP] not retrieved.

## 2. Extracted design patterns

**Page / mode switching on 64 pads**
1. Reserve one edge (bottom row, kria) or one corner for nav; keep it identical on every page. 8 keys is enough for 4 tracks + 4 views.
2. Re-press the active page key = sub-page; it blinks. Halves page count with no extra keys.
3. Held modifier shows a transient view; release returns. Add a long-press (0.25-0.5 s) to latch it.
4. Mode key recolours the whole grid (Force, Circuit). Pick a colour per mode and never reuse it.
5. Hold a modifier across a page flip (midigrid) so a modified action can span pages.

**Hold-modifier gestures**
- Hold step + tap another in row = range / alt value (kria, meadowphysics, grid-recipes "range").
- Hold step + press param = per-step lock (Circuit, Pyramid).
- Hold Accent + slide = velocity draw (Push).
- Hold X + tap track = mute; hold pattern key = store; hold + tap = clear.
- Hold two corner keys = hidden rules / config screen (meadowphysics).

**Visual feedback**
- 3-4 brightness levels maximum: off, dim (exists/default), mid (in pattern), full (playhead/active). Playhead is always the brightest or a unique hue.
- Blink = "you are in a sub-page / pending / cued". Pulse = saved.
- One hue per function, one hue per track; value as brightness.
- Dirty-flag redraw at ~30 fps; never redraw idle (matches the zero-idle-CPU rule).

**Pressure**
- Push XYZ: pressure acts only past a threshold, and is opt-in per mapping.
- Pressure for velocity on trigger, and aftertouch-style continuous after (K). Use as a sustained gate: while held, effect on; pressure = depth.

**64 pads for steps and pads together**
- Split: 4x4 drum pads + 48 steps (Launchpad drum mode); 16 steps + 16 keys (Circuit).
- Time-multiplex with a mode key (Force) when the screen has no room.
- Rows as tracks, columns as time (kria, mlr): 8 rows x 8 steps; use a page toggle for 16-64.
- Generative state lives in rows: counters (meadowphysics), loop lengths (awake).

**Generative**
- Rules mutate state at events (meadowphysics rules, Hapax Chance/Randomizer FX), then a quantiser (Scaler) pulls it back in key.
- Probability as a per-step fader, 4 levels (kria).
- Generate-then-edit (Push Rhythm Generator): density, variation, shift, length sliders. Great fit for softpots.
- Two loop lengths coprime = long phasing from short patterns (awake, kria loops/time).

## 3. STEAL FOR EMGOR: three 8x8 glitch layouts

Controls assumed: FSR1-4 = four pressure pads, SP1-4 = softpot ribbons, LID1-4 = lidar distances. Pad coordinates r1 (top) .. r8 (bottom), c1..c8. Nav = bottom row r8 in all three; r8 c1-c3 are the three layouts, c4 = SHIFT (hold), c5 = FREEZE (latch), c6-c8 = track/bank select. All three share the same nav so you can swap mid-bar.

### Layout A: STUTTER / LOOP-CUT (mlr + Polyend punch-in)
Rows are 6 playheads over a captured buffer; columns are positions. Tap = cut playhead to that column. Hold two keys in a row = loop window.

```
      c1 c2 c3 c4 c5 c6 c7 c8
r1 |  K1 K1 K1 K1 K1 K1 K1 K1 |  KICK/drum lane loop buffer (playhead bright)
r2 |  S1 S1 S1 S1 S1 S1 S1 S1 |  SNARE lane
r3 |  H1 H1 H1 H1 H1 H1 H1 H1 |  HATS lane
r4 |  P1 P1 P1 P1 P1 P1 P1 P1 |  PERC/sample lane
r5 |  SY SY SY SY SY SY SY SY |  SYNTH capture lane
r6 |  NE NE NE NE NE NE NE NE |  NEPTR looper tap-in lane
r7 |  R2 R3 R4 R6 R8 RV HF ST |  glitch punch-ins: ratchet x2,3,4,6,8, reverse, half-speed, stutter-hold
r8 |  A  B  C  SH FZ T1 T2 T3 |  nav
```
- FSR1 = depth of the held r7 punch-in (pressure -> repeat rate / retrigger count). FSR2 = wet of NEPTR FX send for the tapped lane. FSR3 = bit-crush/decimate. FSR4 = master drive.
- SP1 = loop window slide (scrub start of the active row). SP2 = playback rate/pitch (centre = 1x, ends = +-oct). SP3 = repeat window size (1/32 .. 1/4). SP4 = filter cutoff of the lane.
- LID1 = low-pass sweep (hand height). LID2 = stutter probability 0-100 %. LID3 = reverb/delay send. LID4 = global glitch amount (scales every random event).
- SHIFT + row key = mute lane (kria); SHIFT + r7 = latch that punch-in; FREEZE = grab the last 1 bar as a new buffer.

### Layout B: STEP + PAD + PROBABILITY (Launchpad drum 4x4 + kria probability)
Top-left 4x4 = drum pads (live play, always available); right half and bottom half = steps for the selected pad; probability and ratchet as held views.

```
      c1 c2 c3 c4 | c5 c6 c7 c8
r1 |  D1 D2 D3 D4 | s1 s2 s3 s4 |  D = drum pads, s = steps 1-8 of selected voice
r2 |  D5 D6 D7 D8 | s5 s6 s7 s8 |  steps 9-16 (s5-s8 row = steps 5-8 of lane; see below)
r3 |  D9 DA DB DC | s9 sA sB sC |
r4 |  DD DE DF DG | sD sE sF sG |  steps 1-16 laid 4x4 (right block); playhead = brightest
r5 |  p1 p1 p1 p1 | p1 p1 p1 p1 |  per-step probability (hold PROB: each col a 4-level fader)
r6 |  rt rt rt rt | rt rt rt rt |  per-step ratchet count (hold RATCH)
r7 |  ev ev ev ev | ev ev ev ev |  euclid fill: column = pulses, hold + col = rotate
r8 |  A  B  C  SH FZ PR RT EU |  nav + held views: PR=probability, RT=ratchet, EU=euclid
```
- Fixing the ambiguity: right 4x4 block (r1-4, c5-8) is the 16 steps of the selected drum voice; r5-r7 are the three "lane views" active only while their nav key (r8 c6-c8) is held, otherwise they show a tiny 8-step mini-overview of the neighbouring lanes.
- FSR1-4 = velocity/accent for the last 4 drum pads touched (FSR i maps to lane i of the held voice group). Pressing the FSR while a step is held = per-step velocity lock (Push Accent).
- SP1 = swing / groove template amount. SP2 = pattern length (1-16 steps) as a ribbon. SP3 = density of the Rhythm-Generator fill (Push slider). SP4 = variation = how much random replaces programmed steps.
- LID1 = probability offset added to every step (hand up = chaos). LID2 = fill-in rate on beats 4. LID3 = ratchet scale. LID4 = pitch-bend/detune of the synth lane.

### Layout C: GENERATIVE ENGINE (meadowphysics + awake + Hapax FX chain)
Rows are independent counters with different lengths; events fire voices; rule columns change neighbours; FX chain bar along the right.

```
      c1 c2 c3 c4 c5 c6 c7 c8
r1 |  .  .  .  .  .  .  c1 c1 |  row 1 counter, c1-c6 = length; c7-c8 = clock div
r2 |  .  .  .  .  .  .  c2 c2 |  row 2
r3 |  .  .  .  .  .  .  c3 c3 |  row 3
r4 |  .  .  .  .  .  .  c4 c4 |  row 4
r5 |  .  .  .  .  .  .  c5 c5 |  row 5
r6 |  .  .  .  .  .  .  c6 c6 |  row 6
r7 |  RU RU RU RU RU RU RU RU |  rule select (hold row + pick: inc, dec, rand, stop, reset-other)
r8 |  A  B  C  SH FZ T1 T2 T3 |  nav
```
- Columns c1-c6 per row show the counter position (lit = current). Press = set length 2-6 with coprime rows (5,7,3,4,6,2 style) so the pattern phases; hold two keys = length range that steps.
- Each row's event fires a voice (kick, snare, hat, perc, synth chord, NEPTR FX trigger). Rule row r7 mutates other rows' length or division after the event (meadowphysics rules), followed by a Scaler quantiser for pitched voices.
- FSR1 = event density (hold to raise rule application chance). FSR2 = probability each event actually fires. FSR3 = rule strength (how far a rule moves the length). FSR4 = sacrifice: while held, rules jump to rand + stop others (a panic glitch burst).
- SP1 = global clock division. SP2 = swing. SP3 = scale/mode root (ribbon = semitones, kria scale row). SP4 = mutation rate (how often rules run).
- LID1 = glitch FX amount, LID2 = FX type scan across a 4-position chain (stutter, shuffle, crush, reverse), LID3 = send to NEPTR looper, LID4 = tempo nudge +-10 % (hand distance).
- SHIFT + row key = freeze that row (stop counter); FREEZE latches the entire state to a snapshot slot (kria pattern store: hold to save, tap to recall).

## 4. Implementation notes
- 64 pads, 4 brightness levels (0/dim/mid/bright). Colour per function; blink = sub-page/cued.
- Hold-latch threshold 0.3 s; two-key range gesture on a row.
- Redraw only on dirty flag, 30 fps cap, matching the zero-idle-CPU rule.
- All three layouts keep the same bottom nav so the performer swaps layouts without losing the held modifiers (midigrid behaviour).
- Pressure/lidar normalised 0-1 with threshold gate (Push XYZ) so resting sensors (FSR0/1 rest offsets, per memory) do not trigger anything.

## 5. Sources
- https://monome.org/docs/ansible/kria/
- https://monome.org/docs/ansible/meadowphysics/
- https://monome.org/docs/norns/grid-recipes
- https://gist.github.com/dndrks/946abb619bbce2761936a612f3c83fcf
- https://github.com/dndrks/cheat_codes_2
- https://cdm.link/2022/08/mlre-is-an-expanded-version-of-the-classic-monomer-mlr-focused-on-performance/
- https://raw.githubusercontent.com/TomWhitwell/Workshop_Computer/430d70caea80fe5923fd81a4bc02c9297d07267e/releases/15_MLRws/docs/Gridful.md
- https://github.com/jaggednz/midigrid
- https://ableton.com/en/release-notes/push-12
- https://userguides.novationmusic.com/hc/en-gb/articles/26207066285074-Mixing-and-performing-on-your-Circuit-Rhythm
- https://us.novationmusic.com/articles/launchpads-custom-modes-expand-your-horizons
- https://manuals.online/squarp-instruments/recording-equipment/hapax/user-manual/18uar
- https://manualmachine.com/squarpinstruments/pyramidsequencer/20201556-user-manual
- https://www.soundonsound.com/reviews/akai-force
- https://www.soundonsound.com/reviews/akai-mpc-live-iii
- https://musicradar.com/reviews/dreadbox-and-polyend-medusa
- https://cdm.link/2019/06/polyend-medusa-review/
- https://www.engadget.com/polyend-tracker-groovebox-sampler-review-170118746.html
