# 17. Live coding: expansiveness for a hardware grid

Question: how does a pressure/lidar/ribbon grid get the expansiveness of Tidal/Strudel (transformations, not steps) as live gestures, and where does the pattern engine live (C++ in PMOR vs Strudel over OSC/MIDI)?

Evidence tags: **[V]** read this session from the cited page. **[K]** from prior knowledge of the source code or papers, not re-verified here, check before building on it. **[G]** a gap: the page did not cover it.

---

## 1. The pattern algebra (what "expansive" means)

Core idea in both Tidal and Strudel: a pattern is a **function from a time span to events** (haps with `whole` and `part`), not a list of steps. Because it is a function, every transform is a function-to-function map and they compose. Arguments are themselves patterns, so a parameter can be a number, a pattern, or a continuous signal. [V] https://strudel.cc/technical-manual/internals/ (queryArc, whole/part, `withQuerySpan`, `withHapSpan`); [V] https://tidalcycles.org/docs/reference/time ("Many arguments can themselves be patterns").

Each transform acts on one of four axes. This grouping drives the gesture design in section 6.

### 1.1 Time-warp (moves/reshapes events)
| fn | semantics | source |
|---|---|---|
| `fast(n)` / `slow(n)` (`*` `/`) | speed up/slow down; n can be a pattern | [V] https://strudel.cc/learn/time-modifiers/ |
| `early/late(t)`, `rotL/rotR` | shift in time | [V] same, [V] https://tidalcycles.org/docs/reference/time |
| `off(t, f)` | layer a time-shifted, transformed copy over the original | [V] tidalcycles.org/docs/reference/time |
| `superimpose(f)` | stack original with `f(original)` | [K] |
| `rev` | reverse each cycle | [V] |
| `iter(n)` / `iterBack` | cut into n parts, start one part later each cycle | [V] strudel time-modifiers |
| `palindrome` | forward/backward alternating cycles | [V] |
| `ply(n)` | repeat every event n times inside its own slot (ratchet/roll) | [V] |
| `segment(n)` | sample a continuous signal n times per cycle into discrete events | [V] |
| `compress/zoom/linger/fastGap` | squeeze into sub-span / play a sub-span stretched / loop first fraction | [V] |
| `inside(n,f)` / `outside(n,f)` | apply f as if the pattern were slowed/sped by n, then undo | [V] |
| `swingBy(x,n)` | delay 2nd half of each of n slices by x | [V] |
| `press/pressBy`, `ghost`, `echo`, `rolled` | slot-position delay, ghost notes, repeats, strum | [V] tidalcycles.org/docs/reference/time |

### 1.2 Structure / rhythm generators
- `euclid(p,s)`, `euclidRot(p,s,rot)`, `euclidLegato(p,s)` (hold each onset to the next), negative pulses invert. Mini-notation form `bd(3,8,2)`. [V] strudel time-modifiers; [V] https://strudel.cc/learn/mini-notation/
- `struct(p)` imposes a rhythm on a value pattern; `mask(p)` silences where mask is 0/`~`. [V] https://strudel.cc/learn/conditional-modifiers/
- Orca `U` does euclid on a grid. [V] https://github.com/hundredrabbits/Orca
- Sonic Pi `spread(k,n)` is the same euclid. [K] (the tutorial page fetched did not cover it: [G] https://sonic-pi.net/tutorial.html)

### 1.3 Conditional / cycle-scheduled transforms
- `every(n,f)`, `firstOf(n,f)`, `lastOf(n,f)`: apply f on one cycle in n. [V] (firstOf/lastOf) https://strudel.cc/learn/conditional-modifiers/. `every` and `whenmod(a,b,f)` (apply when cycle mod a >= b): [K], page did not list them.
- `when(binpat, f)`: apply while a boolean pattern is true. [V] This is the single most important primitive for hardware: **a pad is a boolean pattern.**
- `chunk(n,f)`: apply f to one of n parts, moving each cycle (a "sweeping glitch window"). `chunkBack`, `fastChunk`. [V]
- `within(a,b,f)`: apply f only to a time sub-span. [V] tidalcycles.org/docs/reference/time

### 1.4 Probabilistic
- `degradeBy(x)` removes events with probability x; `undegradeBy` keeps exactly the complement; `degrade` = 0.5. [V] https://strudel.cc/learn/random-modifiers/
- `sometimesBy(p,f)` applies f to events with probability p (p can be a pattern); `someCyclesBy` decides per cycle. Aliases often 0.75, rarely 0.25, almostNever 0.1, almostAlways 0.9. [V] same page; [V] https://tidalcycles.org/docs/reference/randomness/
- `rand` continuous 0..1; `perlin` smooth noise, new value per cycle; `choose`, `wchoose`, `chooseCycles/randcat`, `wrandcat`. [V] both pages above. `shuffle`/`scramble`: [G] not on the fetched pages.
- Mini-notation `?` / `?0.1` (random drop), `|` (random choice). [V] strudel mini-notation page.
- **Randomness is deterministic [K]:** `rand` is a pure function of time (seeded from the event's cycle position), so replaying a cycle gives the same result. Tidal docs only say "pseudo-random" [V], seeding is [G] in the docs. Design consequence in 6.2: for a fixed pattern, raising `degradeBy` removes a strict **superset** of events (each event has a fixed `r`, kept iff `r >= x`). That makes a pressure sweep musically smooth and reversible. Verify in `signal.mjs` before relying on it (the raw GitHub path I tried 404'd).

### 1.5 Stereo / layering
- `jux(f)` applies f to the right channel only, `juxBy(amt,f)` narrows the image. [V] tidalcycles.org/docs/reference/time. `superimpose`, `stack`, `layer`, `spin`, `weave`. [V]/[K]

### 1.6 Sample slicing (the glitch core)
[V] https://tidalcycles.org/docs/reference/sampling/
- `chop(n)`: each event becomes n sequential parts (sample-by-sample).
- `striate(n)`: n passes; pass k plays the k-th part of **every** event, so parts interleave across events.
- `striateBy(n, len)`: parts of length `len` (fraction of sample); long parts overlap into stutter.
- `slice(n, idxpat)`: play slice indices in the order given. `splice` is `slice` plus pitch/speed fit to the slot. `randslice(n)`: one random slice per cycle. `loopAt(c)`: fit sample to c cycles. `chew`: `bite` plus speed change.
- The `begin`/`end` controls these set are what a hardware sampler engine needs to implement.

### 1.7 Mini-notation (the embeddable language)
Strudel [V] https://strudel.cc/learn/mini-notation/ and Tidal [V] https://tidalcycles.org/docs/reference/mini_notation/:

| token | meaning |
|---|---|
| `a b c` | sequence, equal steps in one cycle |
| `[a b]` | subsequence in one step |
| `<a b c>` | one per cycle (alternation); = `[a b c]/3` |
| `*n` `/n` | fast/slow (decimals allowed) |
| `!n` | replicate as new steps (does not speed up) |
| `@w` / `_` | weight/elongate a step |
| `~` or `-` | rest |
| `,` | stack (simultaneous) |
| `a(3,8,2)` | euclid with rotation |
| `?` `?p` | random drop, default 0.5 |
| `a \| b` | random choice |
| `{a b c, d e}` | **polymeter**: all layers share the step count of the first (Tidal docs: shorter patterns wrap) |
| `{a b c}%8` | polymeter with explicit steps-per-cycle |
| `a .. b` ranges | [G] not documented on either fetched page |

Strudel-only: **stepwise** functions (`stepcat`, `pace`, `take`, `drop`, `expand`, `contract`, `shrink`, `grow`, `^` to mark the counted sub-pattern) treat the step, not the cycle, as the unit, so patterns of different lengths stay step-aligned. Experimental. [V] https://strudel.cc/learn/stepwise/. This is the closest match to a grid, where a cell is a step.

---

## 2. Sonic Pi
- `live_loop` is a named, re-evaluable thread; edits apply the next time the loop runs; loops run concurrently with independent `sleep`. [V] https://sonic-pi.net/tutorial.html
- `sleep` is virtual time: it delimits sections of a virtual timeline, work done between sleeps does not drift the timeline; events are scheduled a fixed amount **ahead** of real time (`set_sched_ahead_time!`, `use_sched_ahead_time`; the Pi 1 needed 500 ms). [V] search result https://in-thread.sonic-pi.net/t/what-does-time-mean-in-sonic-pi/4509, https://www.cs.kent.ac.uk/people/staff/dao7/publ/farm14-sonicpi.pdf
- `cue`/`sync`: threads rendezvous on named events, even if started at different times. Gotcha: `sync` only catches cues sent after it blocks. [V] https://sources.debian.org/src/sonic-pi/3.2.2~repack-8/etc/doc/tutorial/10.2-Sync.md (via search)
- `ring`, `tick`/`look`, `spread`: [G] not retrieved. [K]: `tick` is a per-thread counter that indexes a ring (wrapping); `look` reads it without advancing; `spread` = euclid; `rand` is seeded and deterministic per thread (`use_random_seed`).
- Takeaway for the grid: the **counter-indexes-ring** model (Mercury also: each instrument keeps an internal counter advanced per trigger and indexes a list [V] https://iclc.toplap.org/2019/papers/paper67.pdf) is how you get different-length lists to phase against each other. Cheap in C++, and it is the polymeter engine.

## 3. SuperCollider patterns / JITLib
- Patterns are stateless descriptions; streams (`asStream`) hold position; many streams can come from one pattern. [V] https://doc.sccode.org/Tutorials/A-Practical-Guide/PG_01_Introduction.html. `Pbind`, `Pseq`, `Prand`, `Pwrand`, `Pn`, `Pstutter`, `Pfunc`, `Pchain`: [G] (not on the fetched page), standard SC; `Pbind` binds keys to value streams and emits events.
- **Pdef**: global key to pattern; re-assigning the source replaces it live in every player. Changes are scheduled on a `quant` grid `[quant, phase, timingOffset, outset]`; `condition` can gate the switch (`count(n)` after n events); `fadeTime` crossfades beats-long if synths take `\amp`; `set` edits the default event; `Pdefn` is the non-event version. [V] https://doc.sccode.org/Classes/Pdef.html
- **Ndef**: replace a node-proxy source while it plays, `fadeTime` crossfades, `set`/`xset` change params, `map` patches one Ndef's output into another's parameter. [V] https://doc.sccode.org/Classes/Ndef.html
- Takeaways: (a) **quantized swap with crossfade** is the correct semantics for any "latch" gesture, (b) `condition: count(n)` is a natural "apply after this event" gesture, (c) `Ndef.map` is the model for binding a sensor to a transform parameter.

## 4. Other systems
- **Orca** (grid, closest cousin). Operands are base-36 chars on a 2D grid; **uppercase operators run every frame, lowercase only when banged**; `*` bangs neighbours; movement ops `N E S W` move or bang; `H` halts the cell south; `#` comments out the rest of a line; `:` MIDI note, `%` mono MIDI, `!` CC, `?` pitchbend, `;` UDP, `=` OSC; UDP/OSC lock eastward cells they read. Rhythm ops: `C` clock, `D` delay, `U` euclid, `I` increment; read/write ops `G O Q X P T V K` let the grid rewrite itself; `Z` lerp. [V] https://github.com/hundredrabbits/Orca. Evaluation order within a frame: [G]. Lessons: **spatial adjacency is the syntax**, bang propagation is a gate, and self-modifying grids (`X`, `G`, `P`) give evolving structure without text. Variants: Orca-c terminal version, Norns port. [V] search https://github.com/hundredrabbits/Orca-c
- **Sardine** (Python, SuperCollider/SuperDirt, MIDI, OSC; "time-aware" asynchronous scheduling; own pattern language plus Ziffers and Vortex). [V] https://sardine.raphaelforment.fr/ . Vortex is a Python port of the Tidal pattern core [K], proof that the query-function core fits in a small dependency-free library.
- **Mercury** (Timo Hoogland; Max then browser): instruments loop automatically, lists are rings indexed by a per-instrument counter, list generators such as `euclid`, `coin`; `new synth`, `set tempo`. [V] https://tmhglnd.github.io/mercury/docs/reference/syntax, https://iclc.toplap.org/2019/papers/paper67.pdf
- **Gibber**: browser, `.seq()` with pattern methods; gibberwocky `rotate.seq`, `reverse.seq` on Ableton. [V partial] https://nime.org/proc/croberts2017 . Euclid/transform details: [G].
- **Bespoke Synth**: live-patchable modular environment, Python script modules, OSC/MIDI mapping. [V] https://github.com/BespokeSynth/BespokeSynth . Its note-chance and grid modules: [G]. Lesson: **patch cords as the transform chain**; patching is already a tree edit gesture.
- **Hydra** (visuals): chained transforms `osc().rotate().modulate().out()`, four buffers, params may be functions of time; audio reactivity via `a.fft[i]` (0..1) which can be passed as `() => a.fft[0]*4`. [V] https://github.com/hydra-synth/hydra . The same shape (sources, chained transforms, function-valued params) is the visual twin of a pattern tree; PMOR could send transform-state to Hydra over OSC for the live-code-style display.
- **Kabelsalat** (Roos, Forment): JS DSL to signal-flow graph, compiled to JS or C; proposed as a future Strudel audio engine. [V] https://iclc.toplap.org/2025/catalogue/paper/kabelsalat-live-coding-audio-visual-graphs-on-the-web-and-beyond.html . C output is notable for a Pi build.
- **Glicol** (Lan): graph-oriented language in Rust, runs via WASM/AudioWorklet and on Bela, DAWs, VST. [V] https://github.com/chaosprint/glicol . Embeddable Rust DSP graph; heavier than needed.
- **Strudel**: JS port of Tidal; patterns query-based; audio via Web Audio "superdough" plus Kabelsalat later; also MIDI out, OSC out via `pnpm run osc` bridge to SuperDirt. [V] https://strudel.cc/learn/input-output/ ; paper: https://zenodo.org/records/7842142/files/mclean_roos_strudel.pdf [G] (PDF not text-extractable in my fetch).

---

## 5. How live coders do drill / glitch
Recipe vocabulary (all [K] as composed idioms; the primitives are [V] in section 1; I found no single authoritative tutorial, so treat the combinations as common practice, not citations):
1. **Ratchet / roll**: `ply "<2 4 8 3>"` on hats or snares; making it probabilistic: `sometimesBy 0.3 (ply 4)`; or per-cycle `someCyclesBy`.
2. **Local fast windows**: `within (0.75,1) (fast 2)` or `chunk 4 (fast 2)`: a window that sweeps one quarter per cycle.
3. **Drill snare**: euclid-offbeat structure + `ply` on the last events + `rolled`/`press`; pitch ramp on the roll (`speed` or `note` ramp across the ply).
4. **Granular chop**: `chop 32` on a sample; `striate 16` interleaves; `striateBy 32 (1/16)` overlaps into a stutter. [V] https://tidalcycles.org/docs/reference/sampling/ and [V] https://userbase.tidalcycles.org/Manipulating_samples.html (chop 32 "granular" example via search)
5. **Random re-slicing**: `slice 8 "7 6 5 4 3 2 1 0"` (= reverse); `slice 8 (irand 8)` / `randslice 8` with `fast 4` for per-event random slices; `splice` to keep the pitch fit.
6. **Gated sparse**: `degradeBy` with a signal (`degradeBy (slow 4 sine)`) so density breathes; `struct` / `mask` with a euclid for hard gating.
7. **Rev/iter confusion**: `every 4 rev`, `iter 4`, `palindrome` for non-repeating-but-predictable variation. Cheap.
8. **Feedback layering**: `off 0.125 (|+ note 7)`, `superimpose (fast 2)`, `jux rev` for width.
The expressive ingredient is that **every parameter above can be a pattern or signal**, so the rig modulates its own structure.

---

## 6. Core design: transformations as gestures

### 6.1 Principle
In a step grid, a pad = a note. In a pattern grid, a pad = a **node in an expression tree**: either a source or a transform with 0 to 2 parameters. Sensors do not write notes; they write **arguments** (the thing Tidal/Strudel already allow to be a signal).

Three kinds of gesture, with Tidal analogues:
| gesture | hardware | pattern analogue |
|---|---|---|
| Latch/toggle a transform | tap pad | `when(boolpat, f)`, the on/off of a layer |
| Momentary (apply while held, revert on release) | hold pad | `when("1")` held, SC `Pdef condition` gate |
| Continuous argument | pressure, ribbon, lidar | `f(signal)`: `degradeBy sig`, `fast sig`, `juxBy sig` |
| Scheduled | tap + quantize | `every n f`, `firstOf`, `Pdef quant` |

### 6.2 Worked examples (as requested)
1. **Pad = `every 3 (fast 2)`.** The pad cell holds `(every, n=3, f=fast 2)`. Tap latches. Pad's *row* selects the target track, *column* position selects composition order. Hold = momentary `fast 2` on this cycle only. Ribbon = n (2..8), snapped. Counter semantics: `every n` needs the cycle counter, so the engine owns a **global cycle count** (resets on a downbeat gesture, like Pdef's phase).
2. **Pressure -> `degradeBy`.** Per-pad pressure p in 0..1 maps to x. Because rand is a deterministic function of time ([K], 1.4), pass **the event's `r` along with the event** and apply the threshold **at trigger time**: keep iff `r >= x(t)`. Result: monotone nested thinning, reversible, no re-query, latency = one control tick. Per-event `r` is cheap to attach in a C++ engine. Contrast `undegradeBy`: pressure on a second pad keeps the complement, a free "fill what the first pad dropped" voice. Same trick works for `sometimesBy(p, f)`: pre-render both the plain and `f` branches and choose per event on `r < p` at fire time.
3. **Lidar -> `jux rev` mix.** Render both branches (`id` and `rev`) always and make the mix a **gain/pan law at fire time**: `juxBy`'s amount = lidar distance. The expensive part (querying `rev`) is done once per cycle; the gesture is a pure gain. Near = mono, far = full width, or invert.

Rule of thumb: **evaluate structure early, parameters late.** A parameter that is a continuous signal should be bound at the trigger, never baked into a query that was computed a bar ago. Structure changes (`fast`, `ply`, `chop`) have to wait for the next query window, so quantize them (to 1/16, beat or cycle) and signal "armed" on the LEDs.

### 6.3 Which transform fits which sensor
| sensor | good targets | why |
|---|---|---|
| Pressure (FSR) | `degradeBy`, `ply` count (snapped 1,2,3,4,6,8), gain, `striate` n (snapped), swing amount | continuous and per-pad, reversible |
| Ribbon (softpot) | cycle length `n` of `every`/`iter`/`chunk`, `slow`/`fast` factor snapped to a ratio list (1/2, 2/3, 1, 3/2, 2, 3, 4), slice start window, euclid pulses | absolute position selects among discrete options |
| Lidar | `juxBy`, `off` time, `echo` feedback, filter-style `range` | non-contact, hand-in-air, best for wet/dry-like mixes |
| Tap/hold | which transform, on/off, momentary | boolean |
| Velocity at tap | `sometimesBy` probability, ply count | one-shot argument |
| Two-pad chord | composition `.` of two transforms (`rev . fast 2`) | order = press order |

Snapping continuous inputs to musical sets (ratios, 1/2/3/4/6/8) is what keeps this musical. Use `range` + `segment` style quantization and a hysteresis band so a noisy FSR does not chatter between values.

### 6.4 The grid as an expression-tree editor
- Columns = pipeline stages (source -> transform A -> transform B -> sink), rows = tracks. Left-to-right order **is** function composition, so non-commuting transforms (`rev` before or after `every`) feel physical. This is Orca's adjacency-as-syntax with a fixed direction.
- Each cell is a node `(op, args[2], binding)`; binding = constant | pad-pressure | ribbon | lidar | LFO | `perlin`/`rand`.
- Edit gestures: tap = toggle, hold + tap another = swap/copy, hold + ribbon = set argument, two-finger = insert a node, drag cell onto cell = compose. A "freeze" gesture snapshots the currently modulated args into constants (the Pdef `set` equivalent).
- Display: serialize the tree into **mini-notation / Strudel-like text** on the OLED and to the web UI, e.g. `s("bd(3,8)").every(3, fast(2)).degradeBy(p1).jux(rev)`. This (a) is the save format, (b) lets him paste a live-code line into a track slot (the hybrid path), and (c) is readable in performance like a live coder's screen.
- Polymeter for free: each track holds a length in steps; tracks index with their own counter (Mercury/Sonic Pi `tick`), and `{a b c}%n`-style semantics emerge when lengths differ. A 3-against-4 gesture is "set this track length".
- Self-modification (Orca `G/X/P`): allow a node whose argument is another track's current value. That is `Ndef.map`, giving the "grid plays itself" feel.

### 6.5 Expansiveness without text
Treat the "vocabulary" like a pad bank: ~24 transforms in 3 banks: **time** (fast, slow, rev, iter, palindrome, ply, off, swing, linger, chunk), **structure** (euclid, every, whenmod, struct, mask, polymeter length), **chance** (degradeBy, sometimesBy, someCyclesBy, shuffle/scramble, rand-range), **slice** (chop, striate, slice, splice, randslice, reverse), **space** (jux, juxBy, superimpose, echo). Each pad's *position inside the bank* is stable (muscle memory), arguments vary with sensors. Number of reachable states is combinatorial (order x args x bindings), which is where the expansiveness comes from.

---

## 7. Architecture proposal

```
 grid / sensors / ribbons / lidar
        |  (MIDI/serial/i2c, ~1 kHz sensor sample)
        v
 [Gesture layer]  tap/hold/continuous -> Tree edits (discrete) + Signal bindings (continuous)
        |
 [Expression tree]  nodes: op, args, binding; serialize <-> mini-notation text
        |
 [Pattern core]  query(span) -> haps {whole, part, value, r, branch_id}
        |  evaluated one window ahead (~1/16 to 1 beat), re-queried when structure changes at a quant boundary
 [Scheduler]  clock = PMOR master tick (or Link/MIDI clock slave), per-event late-binding of args (r threshold, jux gain, ply gain)
        |
 [Engines]  PMOR voices/sampler/ratchet, MIDI out (clock/SPP/notes to NEPTR), OSC out to Hydra/other engines
```

Two modes in one design (no second mechanism for one job, per EMGOR's rule): the **same tree** can be authored from the grid or from text; the grid is the live editor of the same structure.

### 7.1 Option A: C++ embedded pattern engine in PMOR
- Implementation shape: `Pattern<T>` = `std::function<std::vector<Hap<T>>(Span)>`; `fast`, `slow`, `rev`, `ply`, `every`, `off`, `degradeBy`, `euclid`, `stack`, `cat`, `slowcat`, `fastcat`, `segment`, `range`, `jux` are each 5-30 lines. Strudel's core is ~ a few thousand lines of JS, Vortex (Python) is a precedent. [K] mini-notation parser: a small recursive-descent parser for `[] <> {} * / ! @ _ ~ ? , (k,n,r)` is a weekend, ranges `..` optional.
- Timing: query once per control tick or per 1/16-step window, schedule events on the sample/frame clock: **sub-ms jitter, deterministic**, can slave to MIDI clock/SPP or Link in the same process (PMOR already derives clock from grid and bar-locks to NEPTR per the current-state note). Gesture latency = control tick (1-5 ms) for late-bound params; one quant window for structure.
- Cost: you re-implement and keep parity with Tidal semantics yourself (whole/part handling, `appLeft/Right/Both` for patterned args, cycle-boundary splitting). Allocation in the audio thread: query on a non-RT thread into a lock-free ring of timestamped haps; RT thread only pops. Strudel's `splitQueries`, cycle-bound queries [V] internals page, help.
- Unknown: CPU for deep trees with `chop 32` x `ply 8` x polymeter on the Pi 5 beside the DEMIURGE graph. Measure; memory-bandwidth contention is a known hazard on that box (see the memory note in EMGOR_SKILLS).

### 7.2 Option B: Strudel (Node) as a sidecar, driven over OSC/MIDI
- Strudel itself schedules from a JS timer with lookahead/overlap [K: interval 50 ms, overlap ~100 ms; not verified, [G] source fetch failed], so its timing is tied to a **non-realtime JS event loop**; Strudel's MIDI out adds `latencyMs` default 34 and `noteOffsetMs` 10 to align with its Web Audio. [V] https://strudel.cc/learn/input-output/. Bottom line: ~30-150 ms from "pattern decision" to "sound", and jitter set by Node's timer, not by audio hardware.
- Clock lock: Strudel owns its own `cps`; it can **send** MIDI clock (`midicmd("clock*48,<start stop>/2")`) [V], i.e. Strudel as master. Slaving to Link/MIDI clock is not a first-class path in what I read [G]. Workaround: run `queryArc(begin, end)` yourself from PMOR's phase [V internals page gives queryArc] and ignore Strudel's scheduler. That means Strudel is just a pattern *evaluator*, which is Option C.
- Gesture path: pad -> OSC -> sidecar -> reevaluate JS with new args -> events return as MIDI/OSC: round-trip adds one JS reeval + a lookahead window. Continuous parameters would mean re-evaluating a pattern function per sensor change; Strudel supports signals as args, but a hardware-sampled "live" signal reference [K: `ref(() => x)`/`signal(t => ...)`, verify] makes the evaluation late-bound at query time, so effective gesture latency = query lookahead (50-100 ms), **too slow for pressure-to-gate feel**, fine for structure changes.
- Pros: the full real algebra and mini-notation, including `chunk`, `striate`, `stepcat`, `perlin`, new functions as upstream adds them, and EMGOR's own Strudel fork. Cons: GC pauses, Node on a Pi 5 competing with audio (memory-bandwidth note), clock not locked to PMOR sample clock.

### 7.3 Option C (recommended): hybrid, C++ is the clock + scheduler + late-binding; Strudel is an optional evaluator
1. **Phase 1, C++ core with a text-addressable tree.** Implement the ~25 transforms in 6.5 plus a mini-notation subset. Grid edits the tree. Serialize to Strudel-compatible text. Full real-time control, sample-accurate, clock-locked to PMOR's master and Link/MIDI clock out to DEMIURGE/NEPTR.
2. **Phase 2, Strudel as a *hap server*.** Sidecar receives (tree text, phase, cps, current args) over OSC (or a Unix socket) and returns **haps for the next window (e.g. 1 bar) with timestamps and the `r` value**, not audio. PMOR receives, schedules at its own clock, applies late-bound thresholds (`degradeBy`, `jux` mix). Jitter of the sidecar is absorbed by the lookahead; gesture response stays C++-fast. A track marked "text" is evaluated by Strudel; a track marked "native" by C++; both feed the same scheduler (this is one scheduler, two evaluators, not two mechanisms).
3. Transport: ride PMOR's clock; send Strudel `phase = beats/cycle_len` each tick, so it never free-runs. Don't try to "slave Strudel" from MIDI clock.

### 7.4 Comparison
| axis | C++ embedded | Strudel over OSC/MIDI (stand-alone) | Hybrid hap-server |
|---|---|---|---|
| pattern-to-sound latency | scheduler tick (~1-5 ms) | ~35-150 ms, JS timer jitter [V latencyMs 34] | C++ side unchanged; adds lookahead window only for text tracks |
| gesture latency (pressure etc.) | one control tick | lookahead-bound (50-100+ ms) | one control tick via late binding |
| clock lock | sample-locked, can slave MIDI/Link | Strudel is master; slave not first-class [G] | PMOR master, phase sent down |
| determinism | full control of `r` seeding | deterministic [K] | `r` shipped with each hap |
| algebra coverage | what you port | complete, upstream grows, EMGOR's fork | complete for text tracks, subset native |
| dev cost | medium (core + parser + tests) | low | medium-high, but phased |
| CPU/memory on Pi 5 | small | Node + GC beside audio | sidecar can be paused or run on twink-style off-box (build-host rule: not gorcave) |
| live-coding feel | grid only unless text added | full text | both |

### 7.5 What would make it flagship
- A true **gesture-to-text round trip**: a performance recorded as a tree-edit log is also a runnable Strudel file, and a Strudel line pasted in becomes pads. Public repo material (open source by default).
- **Quantized swap with crossfade** (Pdef `quant` + `fadeTime` semantics [V]) for every structural edit, with an LED countdown.
- **Arm-then-fire** meta-gesture: tree edits stage invisibly, a single pad commits them on the bar, like `Pdef` source replacement.
- Visual feedback via Hydra-style transform chain [V] showing the tree as a chain of operators with live arguments.
- A "freeze/lock/undo" stack (50 tree edits) since gestures are lossy.

### 7.6 Risks and unknowns
- Whole/part semantics when composing time-warps with chop/ply on sample-slicing events: easy to get wrong in C++; port Strudel's tests rather than re-deriving.
- `every n` and polymeter depend on a global cycle counter; define reset gestures and bar-lock behaviour relative to NEPTR's SPP.
- Deterministic `rand` makes a "re-roll" gesture necessary (change the seed offset) or the variation never changes; Tidal's `rand` is time-keyed [K].
- Pressure sensors drift (FSR0/1 rest offsets already noted for neuralGrid): calibrate and apply hysteresis before binding to `degradeBy`.
- The gaps flagged [G] above: Strudel `cyclist.mjs`/`signal.mjs` (raw GitHub paths 404'd), Orca evaluation order, Sonic Pi `tick`/`spread` text, Bespoke note-chance module, Gibber euclid, Tidal clock internals (Tidal repo has moved to https://codeberg.org/uzu/tidal per the archived GitHub repo https://github.com/tidalcycles/Tidal). Resolve with source reading before locking numbers.

---

## 8. Source list
- Strudel: https://strudel.cc/learn/time-modifiers/ , https://strudel.cc/learn/mini-notation/ , https://strudel.cc/learn/random-modifiers/ , https://strudel.cc/learn/conditional-modifiers/ , https://strudel.cc/learn/stepwise/ , https://strudel.cc/learn/input-output/ , https://strudel.cc/technical-manual/internals/ , paper https://zenodo.org/records/7842142/files/mclean_roos_strudel.pdf , https://iclc.toplap.org/2023/catalogue/paper/strudel-live-coding-patterns-on-the-web.html
- Tidal: https://tidalcycles.org/docs/reference/time , https://tidalcycles.org/docs/reference/sampling/ , https://tidalcycles.org/docs/reference/randomness/ , https://tidalcycles.org/docs/reference/mini_notation/ , https://tidalcycles.org/docs/configuration/MIDIOSC/osc/ , https://hackage.haskell.org/package/tidal-link , https://club.tidalcycles.org/t/olatency-positive-or-negative-value/4812 , https://userbase.tidalcycles.org/Manipulating_samples.html , https://club.tidalcycles.org/t/week-3-lesson-4-chop-and-striate/534
- Sonic Pi: https://sonic-pi.net/tutorial.html , https://in-thread.sonic-pi.net/t/what-does-time-mean-in-sonic-pi/4509 , https://www.cs.kent.ac.uk/people/staff/dao7/publ/farm14-sonicpi.pdf
- SuperCollider: https://doc.sccode.org/Classes/Pdef.html , https://doc.sccode.org/Classes/Ndef.html , https://doc.sccode.org/Tutorials/A-Practical-Guide/PG_01_Introduction.html
- Orca: https://github.com/hundredrabbits/Orca , https://github.com/hundredrabbits/Orca-c
- Sardine: https://sardine.raphaelforment.fr/ ; Mercury: https://tmhglnd.github.io/mercury/docs/reference/syntax , https://iclc.toplap.org/2019/papers/paper67.pdf ; Gibber: https://nime.org/proc/croberts2017 ; Bespoke: https://github.com/BespokeSynth/BespokeSynth ; Hydra: https://github.com/hydra-synth/hydra ; Kabelsalat: https://iclc.toplap.org/2025/catalogue/paper/kabelsalat-live-coding-audio-visual-graphs-on-the-web-and-beyond.html ; Glicol: https://github.com/chaosprint/glicol
