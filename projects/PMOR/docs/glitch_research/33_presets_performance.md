# 33 - Presets, scenes and performance architecture

Research for the PMOR engine (C++ synth + drums, Pi 5, 8x8 pressure grid). Part 1 is prior art. Part 2 is the layered state model.

Verification key: **[F]** = fetched and read this session. **[S]** = search-result snippet or forum/user report only. **[U]** = not verified, from general knowledge. Anything marked [S] or [U] should be checked before it is relied on.

---

## Part 1. Prior art

### 1.1 Korg Kronos / Nautilus: Set Lists and Smooth Sound Transition (SST) [F]
Source: https://www.manualslib.com/manual/523469/Korg-Kronos.html?page=126

- SST lets the old sound and its effects ring out while the new sound is selected. The manual says you can keep holding notes (keys or sustain pedal) on the old sound while you play the new one.
- Hold Time: one global value (Basic page, default 5 s) and one per Set List Slot. It starts only after the notes on the old sound are released. Even at 0 s there is a roughly half-second fade to silence.
- Hard limit: two sounds at once. A third selection stops the oldest.
- Resource condition: SST needs enough DSP for both sounds' effects. If not, the older sound is silenced with its notes and effects. KARMA and the Drum Track stop on change; their already-sounding notes ring out.
- Set List Slots can point at Programs, Combinations or Songs [S, same search results].
- Takeaways for PMOR:
  - Recall must not kill voices.
  - Old and new state coexist for a bounded time.
  - A fixed cap (2) makes CPU cost predictable.
  - Per-slot tail time is a useful field.

### 1.2 Nord Stage 4 / Lead 4: Program, Live, Morph [F partial]
Source: https://www.nordkeyboards.com/products/nord-stage-4/specifications/

- Stage 4: 512 programs (8 banks x 8 pages x 8 locations), 8 Live Programs, 3 morph sources (mod wheel / swell pedal, control pedal, aftertouch). The page does not use the word "performance" and does not say what morph addresses.
- Lead 4 morph (one or more knob parameters driven by velocity and/or mod wheel / control pedal) comes only from a search snippet [S] (https://www.nordkeyboards.com/legacy-products/nord-lead-4/specifications). The Lead 4 Performance mode (slots A-D) was not verified; the manual fetch hit a size limit and a redirect.
- Stage 4 update history notes the Hint/Monitor shows "actual value for morphed parameters (knob setting + current morph addition)" [S] (https://www.nordkeyboards.com/update-history/nord-stage-4-update-history/).
- Takeaway: morph is stored per program as a delta on top of the knob position, driven by a performance gesture. This is the same shape as Elektron Rytm macros and PMOR "scene deltas".

### 1.3 Elektron [F where marked]
- **Octatrack Parts vs Patterns [F]**
  - Source: https://www.manualsdir.com/manuals/657165/elektron-octatrack.html?page=72
  - A Part stores "machine, sample and effect assignments along with track parameter settings and up to 16 scenes". Each bank has 4 Parts and up to 16 patterns. Each pattern points at exactly one Part, "one part is thus always active".
  - Scenes are parameter locks the crossfader moves between. Users' framing: patterns are sheet music, Parts are the orchestra [S] (https://www.elektronauts.com/t/parts/694?page=5, the fetch result matches).
  - Gotcha: Parts autosave, so you can only return to saved states, and editing a shared Part changes every pattern that uses it [S].
- **Digitakt / Syntakt [F + S]**
  - Digitakt pattern page [F] (https://davetron5000.github.io/synth-docs/synths/elektron-digitakt.html): almost everything is stored per pattern. Sound Pool: adding a sound to the pool enables sound locks, which flip the sound on a per-step basis. Quick save and revert: FUNC+YES sets a save point, FUNC+NO reverts to it (this is the "temp save").
  - Syntakt [F, forum] (https://www.elektronauts.com/t/im-trying-to-understand-kits-on-syntakt/172326): there is a sound pool, kit and pattern are tied together in practice, and a kit cannot be switched mid-pattern. Forum users call that a drawback and note the Analog Rytm has a "kit reload on change" option that Syntakt lacks (this comes from one thread, not the manual).
  - Kits [F, forum] (https://www.elektronauts.com/t/understanding-kits-tracks-and-sounds/6677?page=2): a kit holds the sounds for all tracks. Several patterns can share a kit, and editing a shared kit affects all of them.
  - Digitone II [S]: "Performance Kit" mode (FUNC + preset/kit button) decouples parameter changes from the pattern. A forum post says kit edits do not carry across patterns on the Digi line. Not confirmed against a manual because the Sweetwater page returned 403.
- **Analog Rytm Scene and Performance [F]**
  - Source: https://www.manualsdir.com/manuals/657159/elektron-analog-rytm.html?page=24
  - Scene mode: "turns the twelve pads into instant sound shifters". A scene is a fixed set of parameter values and "SCENE mode settings are stored to the active kit".
  - Performance mode: pads are performance macros. "A performance macro engages the assigned parameters in a dynamic way", modulated by pad pressure, and "PERFORMANCE mode settings are stored as part of a kit".
  - The search snippet adds 12 macros per kit and up to 48 parameters locked across them [S].
  - Takeaway: this is the nearest existing design to a pressure grid. Pad pressure sweeps the depth of a stored multi-parameter delta, and the delta lives with the kit.

### 1.4 Hydrasynth, Roland Zen-Core, Waldorf Quantum, Squarp Hapax [S/U]
Fetch attempts for the Hydrasynth, Hapax and Quantum manuals failed (403, binary PDF or size limit). Nothing here is read from a primary source.
- Hydrasynth [S]: a Multi mode with two layers exists (a Deluxe manual index lists it), and per-layer arpeggiators are Deluxe-specific. The Patch/Macro structure is [U]: 8 macros per patch with assignable destinations. Not verified.
- Roland [S]: the ZEN-Core Fantom family uses Scenes. "Studio Set" is the older Fantom-G name (https://www.sweetwater.com/sweetcare/articles/roland-fantom-tones-zones-and-scenes/ and https://static.roland.com/assets/media/pdf/FGWS10.pdf appeared in search, neither fetched). The ZEN-Core Tone/Scene mapping is not verified.
- Waldorf Quantum [S]: Favourites lists for "set-lists etc.", about 10,000 patch capacity, and a FAQ saying the Favorites list must be used for program change.
- Squarp Hapax [S]: two projects loaded at once, 16 tracks per project, 8 patterns per track. Pattern mode uses 128 pads, patterns group into sections, and sections chain into a song (Woodbrass PDF excerpt, manual dated July 2022, hapaxOS 1.10). Treat these figures as [S].
- Reported pattern is "project > tracks > patterns > chained sections", which maps to PMOR Set > Song > Pattern.

### 1.5 Ableton Live 12, MainStage [F]
- Racks, macros and variations [F] (https://www.ableton.com/en/live-manual/12/instrument-drum-and-effect-racks/):
  - A Rack has up to 16 Macro Controls (8 shown by default).
  - **New** stores the current macro state as a variation. There are buttons to launch and overwrite a variation.
  - A per-macro "Exclude Macro From Variations" option keeps that macro fixed across recalls.
  - **Rand** randomizes mapped macros, and a macro can be excluded from randomization. Volume macros in Instrument Rack presets are excluded by default.
  - Chain Select zones use a 0-127 selector. Non-overlapping zones give a preset bank, and overlapping zones with fade ranges give crossfades.
  - The page states no variation count limit. Forum posts say 16 and that variations cannot be triggered from a clip [S]. Variations are not automatable [S].
- Takeaway: the exclude flag (a per-parameter "hold on recall" lock) is worth copying. The Chain Select selector (one 0-127 scalar addressing a bank, with fades) maps directly onto a pressure axis.
- MainStage [F, table of contents only] (https://support.apple.com/guide/mainstage/lgsife1ea444/mac): Concert > Set > Patch, with channel strips at patch, set or concert level, plus Screen Controls, "Defer patch changes" and "Instantly silence the previous patch" entries. The page lists these without explaining them. The three-level hierarchy with shared channel strips at the higher levels is the useful part.

### 1.6 Morphing and interpolation
- Korg Wavestate [F partial] (https://www.soundonsound.com/reviews/korg-wavestate): Performance holds up to four Layers with a Vector Envelope; the review does not cover set lists or morph. A Korg page snippet says the Vector Envelope and joystick blend four Layers [S].
- Pigments, U-he, Bitwig: the searches turned up no documented "snapshot morph" feature. Pigments' wavetable "morph" is wavetable-position interpolation (Arturia product page [S]), not a preset-to-preset crossfade. Bitwig search results showed no preset morph. Treat "snapshot morph in Pigments" as unconfirmed.
- Practical interpolation design (own design, not a citation) is in 2.4.

### 1.7 History, A/B, tagging, set organisation
- Elektron temp save/revert [F] (davetron5000 link above): FUNC+YES then FUNC+NO is a one-slot checkpoint.
- Undo trees and A/B compare [U]: none were fetched. Section 2.7 is the proposed design, built on git.
- Bitwig browser [F] (https://bitwig.com/userguide/latest/common_browser_elements): Tags filter (4 columns, top 16 fixed, others by frequency, with match counts), Creator filter, Device filter, a Favorites star, and a Location filter. "Tags filter is special, helping narrow your search with various assigned keywords."
- NKS tagging [S] (NI manual and NI support pages from search results): Sound Type is hierarchical (top-level then sub-type), and Character is a separate independent filter. NI renamed "Modes" to Characters. A third-party reverse-engineered description gives the metadata as: types nested to 1 or 2 levels, modes/characters list, vendor, bank chain, author, comments.
- Setlist organisation: Kronos Set List slots with per-slot hold time [F]; Quantum Favourites [S]; MainStage Concert/Set/Patch [F ToC]; Hapax section chaining [S].

---

## Part 2. Design: layered state model for PMOR

Rule for every layer: **state is data, recall is an event on the audio-thread clock, never a rebuild.**

### 2.0 The layers

| Layer | Stores | Analog |
|---|---|---|
| Engine | Fixed DSP graph, voice pool, bus topology, global tuning. Never saved as a preset. | n/a |
| Voice patch | One synth/drum voice: all parameters, modulation routes, macro assignments | Hydrasynth/Nord patch |
| Kit | N tracks, each with a voice patch ref plus per-track overrides, mixer, FX sends | Elektron kit, Octatrack Part |
| Pattern | Steps, per-step param locks, length, swing, probability, generative seeds | Elektron pattern |
| Scene | A sparse delta: a list of (param, value or offset, depth, curve) over a kit | Rytm scene, Octatrack scene |
| Performance mode | The control layer: grid layout, sensor mapping, which scenes/pages are exposed, quantise rules | no direct analog (closest: MainStage screen controls) |
| Set | Ordered Songs. Song = ordered cues (kit, pattern chain, mode, scene bank) with transition rules | Kronos Set List, Hapax song |

Reference chain: Set > Song > Cue > (Kit, Pattern(s), Mode, Scene bank). A pattern references a kit by id, not by embedding it (Octatrack Parts and the Syntakt kit-pattern coupling both cause trouble when shared state is edited silently, see 1.3).

### 2.1 Cross-cutting rules
1. **Params are addressed by stable string paths** (`trk3.voice.filter.cutoff`), never by index. Presets stay valid across engine changes; a missing path is skipped and logged.
2. **Two-copy state**: UI/editor edits a working copy, the audio thread reads an immutable snapshot swapped at an event boundary (atomic pointer swap). Recall = swap, never a parse on the audio thread.
3. **Quantise tiers** for every recall: `now`, `beat`, `bar` (default for kit/pattern/mode), `phrase` (N bars, default for songs/cues). Grid shows a pending recall as a blinking pad until it fires.
4. **Voice tails survive recall (SST-style)**: a voice keeps the params it was started with until released. New notes use the new state. Cap two generations of each voice pool, with a per-cue `tail_ms` (Kronos per-slot hold time is the model). If DSP headroom is below a watermark, steal the oldest generation with a short fade, never a click.
5. **Parameters are classed** `continuous` (smoothed ramp 5-50 ms), `stepped` (applied at note-on), or `structural` (wavetable swap, effect type: applied only at a quiet boundary or via a crossfaded second instance).
6. **Per-parameter hold flag** (copied from Ableton "Exclude Macro From Variations"): a held param ignores recall at any layer. The grid performer can freeze, for example, the master filter across a whole set.
7. **Saves are JSON, one file per object**, sorted keys, stable ids, no volatile timestamps in the body (so git diffs are clean). Floats are written with a fixed precision. A `schema` integer plus a migration table.

### 2.2 Per-layer detail

**Voice patch**
- Stores: params, mod matrix, macro bindings (up to 8, each with a name and range), tags.
- Recall: applied to a *new* voice allocation. Live voices keep old values (tails). Structural params go through a staged second instance.
- Morph: linear in the param's native domain, log for freq and time, discrete params switch at 50%. Two patches can only be morphed if same engine type, otherwise crossfade by gain with both instances running (cost: 2x voice).
- Save: `patches/<tag-path>/<name>.json`.
- Grid: shift + pad recalls onto a selected track. Pressure on a pad does not recall, it modulates macro 1-8.

**Kit**
- Stores: track list with patch refs plus override deltas, mixer levels/pans/sends, FX chain and send settings, kit-level macros.
- Recall: bar-quantised. New kit starts at its first note. Old kit's voices finish under SST rules. FX tails run on the old FX instance for `tail_ms`, then it is released.
- Morph: per-track gain crossfade over N bars plus param interpolation on override deltas only. Do not morph patch swaps (use the gain crossfade).
- Save: `kits/<name>.json`. Patches are referenced by path+hash, with an optional "freeze" flag that embeds a copy so a kit survives a patch edit (Octatrack shared-Part lesson).
- Grid: top row of the kit page = 8 kit slots of the current Song.

**Pattern**
- Stores: per-track steps, locks (param path to value), micro-timing, probability, conditions, gen seeds, length, polyrhythm.
- Recall: bar-quantised, chain-able (A A B A, or Hapax-style sections).
- Morph: pattern "morph" = crossfade of step *probabilities* between A and B (generative, not interpolation of notes).
- Save: `patterns/<name>.json`. Deterministic generators store the seed, not the output, so a pattern stays small and diffable.
- Grid: pattern page with 8x8 = 8 tracks x 8 steps window, pressure = per-step velocity or lock depth.

**Scene (param deltas)**
- Stores: sparse list of `(path, mode: set|add|mul, value, depth_curve)` over a kit. Plus a `weight` default and a `fade_ms`.
- Recall: scene state = scalar `w` in 0..1 per scene. The engine computes `effective = base + sum(w_i * delta_i)`, so scenes layer and never overwrite base state (Rytm scenes are stored with the kit [F]; Octatrack scenes sit between crossfader positions [F]).
- Morph: this is the native morph unit. `w` driven by pad pressure, time ramp, or crossfader. Depth curves (lin/exp/S) per entry.
- Save: embedded in the kit file under `scenes[]` (matches the Rytm and Octatrack both storing them with their kit/Part).
- Grid: a scene bank occupies a row; pressure on the pad sets `w` continuously. Latch via double-tap.

**Performance mode**
- Stores: grid layout (what each of the 64 pads means per page), sensor routes (neuralgrid axes to targets), quantise defaults, which scene bank and macro set is exposed, LED theme, safety limits (max feedback, max gain).
- Recall: bar-quantised by default, with `now` for emergency. Switching mode swaps the *control map only*, not the audio state. Held params (2.1 rule 6) persist.
- Morph: none for the map itself. Modes can set a `crossfade_ms` for the LED/pad pressure curve to avoid a jump in values at the swap (pressure value is re-based so the first frame after the swap equals the last).
- Save: `modes/<name>.json`.
- Grid: reserved corner pads (neuralgrid four-corner menu) are identical in every mode so mode switching is muscle memory.

**Set**
- Stores: ordered songs, per-song cue list: `{kit, pattern_chain, mode, scene_bank, quantise, tail_ms, notes}`.
- Recall: next/prev cue on a pad or footswitch, quantised to phrase. Jump-to-cue is allowed but still quantised.
- Save: `sets/<name>.json`, plus a `set.lock` listing resolved file hashes of every referenced object, so a set can be proven reproducible.
- Grid: a "setlist page" with 8 songs on rows and cues across columns (Hapax-style pattern pad grid idea [S]).

### 2.3 Recall without glitches (summary)
- Atomic snapshot swap on a quantised event, applied by the audio thread between blocks.
- Per-param smoothing; structural changes staged on a second instance; two-generation voice pools; tails with `tail_ms`.
- A watchdog watermark: if CPU > 80%, new recalls degrade to hard-steal of the oldest generation with a 10 ms fade (Kronos silences the older sound on resource shortage [F]).
- An "armed" visual on the grid for every pending quantised recall.

### 2.4 Morph and interpolation design
- Scene weight morph is the primary mechanism (additive deltas). Cheap, never needs two instances.
- Preset-to-preset morph: only for same-engine voice patches. Interpolate continuous params, snap discrete ones at 0.5, optional per-param "morph curve".
- Corner morph (a 4-patch XY blend on a 2D pressure surface, vector-synth style) is a natural use of neuralgrid and builds on the Wavestate Vector Envelope idea [S]. Weights = bilinear, normalised.
- Randomize with exclude flags (Ableton Rand model [F]): a `humanize(amount, seed)` over non-held params, saved as a new scene so it can be recalled.

### 2.5 Default performance modes (shipping set)
Each is a JSON file. The mapping below is a starting point to be tuned by playing.

| Mode | Purpose | Grid mapping | Sensors (neuralgrid) | Quantise | Held by default |
|---|---|---|---|---|---|
| **GLITCH DRUMS** | Rhythmic destruction of the current kit | Rows 1-4: drum triggers (pressure = velocity + roll rate). Row 5: stutter/repeat divisions. Row 6: bit/sample crush scenes. Row 7: pattern jump. Row 8: kit-level scenes. | Softpot 1 = tape-stop/pitch drop, lidar = stutter window length, FSR = global slice probability | bar (pattern), now (stutter) | master out limiter, tempo |
| **PAD SCULPT** | Slow evolving synth pads | 8x8 = pitch lattice (scale-locked, rows = octaves). Pressure = filter/formant depth via scene `w`. Left column = macro latches. | Softpot = vibrato/detune, lidar = reverb size, FSR = brightness | phrase | scale, reverb tail |
| **GENERATIVE AMBIENT** | Self-playing piece, performer steers | Top 4 rows = generator density/mutation/register/mood (each a scene bank). Bottom rows = freeze, reseed, rewind, accent. Pads show live activity. | Lidar = density, softpot = mood axis, FSR = reseed accent | phrase (4-8 bars) | tempo, key, reverb |
| **LIVE CODE** | Text/REPL-driven (Strudel/Tidal-like) with grid as modifiers | Grid = 8 named "fx slots" toggled/depth by pressure, plus 8 pattern mute/solo. Code owns notes; grid owns macros. | Sensors mapped to named variables exposed to the code layer | bar | all code-owned params (grid cannot touch) |

- Authority rule per mode: each parameter has exactly one owner at a time (mode/pattern/code/scene). Avoid two mechanisms driving one control.
- Every mode keeps the same four corner pads: next mode, prev mode, panic (all-notes-off, scenes to w=0), and shift.

### 2.6 Tagging and search
- Tag model: two independent axes, copied from NKS and Bitwig: `type` (hierarchical, 1-2 levels, e.g. `Drums/Kick`) and `character` (flat, e.g. `dark, gritty, slow`) [S/F].
- Additional fields: `author`, `engine`, `created`, `rating`, `favorite`, `notes`.
- UI on Pi: filter by type then character with match counts (Bitwig-style counts [F]); favorites star; "recent". On the grid: tag chips on the top row, results on the rest, pressure = audition volume.
- Tags live in the object's JSON (so they travel with the file and diff cleanly, per the NKS forum claim that user tags travel with the patch [S]).

### 2.7 History, undo, A/B
- Each object file is in a git repo (per CLAUDE.md, commit early and push to gorcave). The device auto-commits on save with a message like `kit: foo (via grid)`.
- Working copy is one level above git: a ring of the last N edit deltas (undo/redo) and an **undo tree** (branch when editing after undo; nothing is lost) kept in RAM and checkpointed into `.history/` per session.
- A/B compare: hold two snapshots of the *same object* (A = saved, B = working), toggle between them at the quantise tier, each toggle being a normal recall. This generalises Elektron FUNC+YES / FUNC+NO temp save [F] from one slot to a named pair.
- Temp save is a RAM checkpoint; "save" writes the JSON and commits.

### 2.8 Open questions and risks
- **DSP budget for two generations of voices plus a second FX instance** is unmeasured on the Pi 5. Measure before locking the SST cap.
- Hydrasynth, Zen-Core, Quantum and Hapax details above are [S]/[U]. A fresh read from primary manuals is worth doing before copying any of them.
- Pigments / U-he / Bitwig "snapshot morph": no primary evidence found.
- Octatrack sources were not read from the PDF (binary, no `pdftotext` on the box); manualsdir mirror was used.
- Lock-in on the file format (paths as keys) is hard to reverse once presets exist. Decide the path naming before building content.

## Sources actually fetched
- https://www.manualslib.com/manual/523469/Korg-Kronos.html?page=126
- https://www.ableton.com/en/live-manual/12/instrument-drum-and-effect-racks/
- https://www.manualsdir.com/manuals/657165/elektron-octatrack.html?page=72
- https://www.elektronauts.com/t/parts/694?page=5
- https://davetron5000.github.io/synth-docs/synths/elektron-digitakt.html
- https://www.nordkeyboards.com/products/nord-stage-4/specifications/
- https://www.elektronauts.com/t/understanding-kits-tracks-and-sounds/6677?page=2
- https://www.elektronauts.com/t/im-trying-to-understand-kits-on-syntakt/172326
- https://www.manualsdir.com/manuals/657159/elektron-analog-rytm.html?page=24 and `?page=30`
- https://support.apple.com/guide/mainstage/lgsife1ea444/mac (table of contents only)
- https://www.soundonsound.com/reviews/korg-wavestate
- https://bitwig.com/userguide/latest/common_browser_elements
- Failed or unreadable: Octatrack PDF, Hydrasynth PDF, Quantum PDF (size), Nord Lead 4 PDF (redirect), Hapax and Hydrasynth manuals.online (403), Ableton help FAQ (403), Sweetwater Digitone II (403).
