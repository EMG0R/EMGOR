# 32. Lenses and AI: many views onto one engine

Goal (EMGOR): one deep C++ synthesis engine on a Pi 5, many UIs ("different angles to the same thing"), deep but accessible. UI order: web, then the 8x8 pressure/lidar/ribbon grid (neuralgrid), touch screen, NEPTR body.

Evidence labels: **[F]** = page fetched with WebFetch this session and the claim is on it. **[S]** = seen only in a WebSearch result snippet (not opened). **[U]** = general knowledge, not verified this session. Where a page did not support a claim I say so.

## 0. Findings that change the design

1. A lens is a **projection of the same parameter set**, not a separate feature. Kyma does exactly this: each Sound has its own Virtual Control Surface, remappable to MIDI/OSC, plus Capytalk to make parameters depend on each other [S]. Kyma Control is an iPad app that mirrors the VCS bidirectionally with multi-touch [S].
2. Every successful performance view is **few controls, each moving many parameters** (Hydrasynth macros, Pigments macros, Nord morph, Wavestate Mod Knobs). The deep model stays; the view is a small, named subset plus a mapping.
3. Learning-by-matching works (Syntorial). It needs the engine to render a target and compare, which the AI pipeline needs anyway. One mechanism, two lenses.
4. For text/audio-to-patch, the papers that work do so on **parameter vectors of a fixed, documented synth**. Your schema is therefore the AI interface. A flat, typed, ranged schema is the thing that makes the AI lens cheap.
5. Searched for "SynthGPT" and found no synth-patch product or paper by that name (results were unrelated code-synthesis tools). Treat it as unverified; do not cite it.
6. "Audio Imperia" is a sample-library company [U]; I found no latent-map UI by them. Not researched further.
7. No t-SNE preset map found for Vital or Dexed [S]. Real precedent for a map: NI Absynth 6 Preset Explorer (dot per preset, distance = sonic similarity) [S], and research on timbre-regularized VAEs for preset interpolation (Le Vaillant and Dutoit) [S]. XO's sample map not verified.

## 1. Paradigm survey

Cost scale: S = days, M = 1-2 weeks, L = a month+, XL = research risk. Web = browser UI. Grid = 8x8 (pressure per pad; 4 softpot ribbons, 4 lidar, 4 FSR as side inputs).

### 1.1 Classic panel (one knob per function): Minimoog, Juno, Prophet
- Insight: the layout is the documentation. Position and grouping teach signal flow; fast hands build muscle memory because a function never moves. [U] (not fetched; no panel source needed for the claim, but unverified).
- Cost: S. It is a direct render of the schema's groups.
- Web: SVG/canvas knobs and sliders, grouped by `group` (OSC, FILTER, ENV...). Zero-latency visual echo of engine state.
- Grid: weak. 64 pads cannot hold hundreds of knobs. Use pages: one row = one parameter, columns = 8 quantized steps or a pressure-sensitive fader; page by group. Good for **selected group, 8 parameters at once** (row = param, pad column or pressure = value).

### 1.2 Macro and performance views
- **Hydrasynth**: 8 macro knobs and buttons, each pushing up to 8 destinations positively or negatively; macros can be destinations too [S]. Polytouch keybed gives polyphonic aftertouch as a mod source; the ribbon is a mod-matrix source, can do theremin mode (trigger and pitch), pitch bend, or mod-only [S]. Mod matrix: 32 slots, source counts vary between sources (29-35 sources, 155-191 destinations) [S]. Sound On Sound found macros focused but slow to program [S].
- **Pigments**: 4 dynamic assignable macros; Play View is "optimized for expressive performance and preset browsing", audio-reactive, MPE-aware [F arturia.com].
- **Wavestate**: 8 programmable Mod Knobs customized per sound and saved with it; wheels and vector joystick; Mod Processors reshape modulation by quantization, smoothing, curvature [F korg.com].
- **Nord (Lead A1)**: hold Morph, turn any knob to set that parameter's morph amount; sources are mod wheel, velocity, pedal, CC1/CC11; firmware added mutate/randomize for assigning morph parameters [S].
- Insight: a macro is a **named vector of (target, curve, depth, bipolar)**. Deep engine, one-finger gesture. The designer's job (EMGOR's) is picking what is worth exposing.
- Cost: S-M. Needs the macro table in the schema (section 3.3) and a "learn" gesture (hold macro, move param) as Nord does.
- Web: 8 large macro sliders plus a per-macro "what does this touch" drawer.
- Grid: native fit. One pad column or one softpot per macro; pad pressure = macro depth live. This is the best-fit lens for neuralgrid.

### 1.3 Lanes (Wavestate Wave Sequencing 2.0)
- Fact: each "Lane" (timing, sample sequence, melody, shape, gate, step values) has its own step count and start/end/loop points; lanes combine each tick, so the same elements recombine differently each pass; step probability is 0-100% and modulatable [F korg.com]. The page does not use the phrase "motion sequencing".
- Insight: **independent loop lengths per aspect** gives long non-repeating evolution from short simple parts (polymeter on parameters, not just notes).
- Cost: M. Needs a parameter-lane sequencer in the engine (a modulation source, so it belongs in the engine, not the UI).
- Web: stacked rows of steps with different lengths. Grid: one pad row per lane, pads = steps, pressure = step value; native fit.

### 1.4 Node and patch views
- **Bitwig Grid**: 230+ modules, any output to any input, all signals stereo, polyphonic with 4x oversampled path; per-module interactive help that lets you adjust parameters; inspector shows a module's incoming/outgoing signals; 390+ factory presets [F bitwig.com].
- **Kyma**: Sound Browser (1000+ sounds; Kyma 7 can search by algorithm, controller type, parameter name, star rating, parameter contents), per-Sound VCS, Capytalk dependent-parameter language [S].
- Reaktor Blocks, VCV, Max: [U], not fetched.
- Insight: patch view is the **truth view**: it shows what the engine is, where other lenses show a slice. Interactive per-module help (Bitwig) is a teach lens living inside the graph.
- Cost: L if the engine is graph-patchable at runtime; S if the graph is fixed (draw it read-only, with live meters on the edges). Recommendation: draw the fixed graph first and make edge values live; editable routing comes with a modulation matrix only.
- Web: SVG/canvas node graph; modulation edges = rows in the matrix. Grid: not a editor. Use as a selector: tap a pad per module to bring its parameters to the other lens.

### 1.5 Gene and evolution views
- **Synplant 2**: you "listen your way through a forest" rather than turn dials; start from a random seed, existing patch or Genopatch result; the DNA Editor opens a seed's genetic data with graphics for envelopes, oscillators, filters; Genopatch generates patches from recordings using local AI, strands grow and get closer to the target; played notes and velocity yield variations [F soniccharge.com]. The page does not use the term "genetic tree" (the term in the brief is not confirmed by the page).
- **IEC for sound**: Dahlstedt, "Creating and Exploring Huge Parameter Spaces: Interactive Evolution as a Tool for Sound Generation", ICMC 2001: a listener repeatedly picks preferred sounds from an evolved population; makes huge parameter spaces explorable, enables custom sound engines too complex to control any other way, and can simplify design on standard hardware synths; working version program named MutaSynth [S, abstract only; PDF not read].
- Arturia ARP morphing and Dexed randomizers: not fetched [U].
- Insight: the human is a **fitness function**; they need only *taste*, not knowledge. Selection is cheaper than specification.
- Cost: S for mutate/cross-breed (operate on the schema vector, honoring ranges and curves); M for a good population UI; XL for Genopatch-style audio-targeted search (needs a fast offline render and a loss).
- Web: 3x3 or 4x4 tiles, each audible on click, pick two parents, breed; keep lineage as a tree. Grid: **very good fit**: the 8x8 is a 64-offspring grid or 8 parents x 8 mutations; tap = audition, pressure = mutation amount, long-press = keep as parent.
- Design rule from this paradigm: mutations must act at **normalized-value level with per-parameter mutation scale and a "locked" flag**, so evolution does not destroy gain staging.

### 1.6 Latent-space and map views
- **RAVE**: realtime audio VAE; exported models use PCA by default with selectable latent size, or the raw latent; other projections (ICA, SFA, PLS, CCA) can be fitted on your own audio; `temperature` controls sampling noise; the repo lists a lightweight configuration for real-time inference on a Raspberry Pi 4 via nn~ [F github.com/acids-ircam/RAVE]. Streaming export is required or Max clicks.
- **Neutone**: Neutone FX platform connects researchers with artists; Morpho is a real-time tone-morphing plugin [F neutone.jp]. The page says nothing about how model parameters appear as knobs; I did not verify that.
- **Absynth Preset Explorer**: preset map, distance = similarity [S]. Synplant 2 community browser has Find Similar [S]. Research: timbre-regularized VAE preset interpolation (Le Vaillant, Dutoit) and flow-based audio-to-parameter latent mapping (Esling et al.) [S]; "Neural Proxies for Sound Synthesizers: learning perceptually informed preset representations" arXiv 2509.07635 [S].
- XY morph pads (Vector synths, Kaoss, Wavestation joystick): [U], not fetched. The Wavestate keeps a "Vector Joystick" [F korg.com].
- Insight: a 2-D plane where **distance means timbral difference** turns "which parameters" into "which direction". It is the most accessible deep view, and the most expensive to make honest.
- Cost: two flavours. (a) Barycentric/corner-morph pad: S. Four stored presets at corners, bilinear blend in normalized parameter space. (b) Real map: L-XL. Render N random presets, embed audio with a pretrained audio model (see 1.8 "embedding"), reduce to 2-D (UMAP/t-SNE), serve dots; nearest-neighbor on tap. Needs an offline renderer and a few thousand renders; one-time batch, runs on a Mac, result is a JSON file the Pi serves.
- Web: canvas scatter with audition on hover. Grid: 8x8 = a coarse quantized map; pad pressure blends between neighbouring cells; ribbons as the 1-D axis.

### 1.7 Physical and gestural views
- **Osmose**: 49/61 keys, EaganMatrix engine, up to 24 voices, 580 presets; extended pressure shapes timbre and volume from first touch, deeper pressing adds high-resolution aftertouch revealing more layers; horizontal key motion = per-note bend and vibrato; MPE out; per-gesture sensitivity curves [F expressivee.com].
- **Haken Continuum**: per finger sensitive to pitch, pressure and front-to-back position; up to 12 Hall-effect sensors per finger; 500+ presets; EaganMatrix engine [F hakenaudio.com]. (x/y/z labelling is the page-reader's inference.)
- **LinnStrument 128**: 16x8 pads; per pad strike velocity, pressure (Z), left-right (X), front-back (Y), release velocity; default X = pitch, Y = timbre, remappable; one finger per pad, adjacent touches >= 5 mm apart; MPE [S].
- **Seaboard / MPE**: five dimensions (strike, press, glide, slide, lift) [U]; my fetch of the ROLI support page failed (DNS), so this is unverified here.
- **Buchla Easel / 218**: capacitive touchplates; harder press = more skin = more capacitance = higher control voltage; LEM218 v3 outputs 1V/oct pitch, 0-8 V pressure, strip voltage, gates [S].
- Insight: continuous, per-note, multi-axis control makes the body the mod matrix. The key design point shared by Osmose, Continuum and EaganMatrix: **one engine whose parameters are reached by gesture dimensions**, with sensitivity curves per gesture.
- Cost: M. The engine needs per-voice modulation inputs (pressure, x, y, strike, lift) with curves. The grid supplies pressure; lidar and ribbons add x/y-like axes.
- Web: touch canvas with multi-touch (pointer events) emulates the grid for desk use. Grid: this *is* the grid.

### 1.8 AI sound design: text-to-patch, parameter inference, LLM patches

Verified literature (all about estimating the parameters of a *fixed* synth):

| Work | What it is | Reference |
|---|---|---|
| InverSynth | strided CNN, spectrogram or raw audio to parameters of a subtractive synth (four FM oscillators, envelope, gater) | arXiv 1812.06349 [F] |
| Sound2Synth | multimodal pipeline plus Prime-Dilated Convolution; first to work in practice on Dexed (FM); IJCAI 2022 pp. 4921-4928 | arXiv 2205.03043 [S] (code: github.com/Sound2Synth) |
| DiffMoog | differentiable modular synth (oscillators, LFOs, filters, modulators, shapers; FM and subtractive); encoder predicts parameters; signal-chain loss; compares sounds directly so out-of-domain targets work | arXiv 2401.12570 [S] |
| Syntheon | pip package, `infer_params(audio, "vital")`; Vital supported, Dexed WIP; one forum user called it "harmonic resynthesis with an envelope"; pins torch 1.12.1 | PyPI/GitHub gudgud96/syntheon [S] |
| CTAG | MIT Media Lab, ICML 2024: iteratively optimizes parameters of a virtual modular synth (78 parameters) so the output matches a text prompt; sketch-like abstraction; results can be tweaked by hand; can generate datasets of sounds with their parameters and interpolate in parameter space | arXiv 2406.00294 [S] (no Vital link found) |
| LLM2Fx | LLM predicts audio-effect parameters (EQ, reverb) from text, zero-shot, system prompt + few-shot; reported to beat optimization-based approaches | arXiv 2505.20770 [S] |
| LLM4FM | LLM generates DX7 patches from text or audio; ICML 2026 listing only, no numbers read | icml.cc/virtual/2026/77367 [S] |
| AutoSynth | editable synth programs from audio and text; CLAP-based evaluation on 128 text prompts | arXiv 2610.10774 [S] |
| CTAG-FX | GPT-4o rewrites prompt for retrieval, CLAP ranking, optimizer builds synth config (LLM does not set parameters directly) | arXiv 2610.08182 [S] |
| Synplant 2 Genopatch | local AI search for settings fitting a sample | soniccharge.com/synplant [F] |

(Note: search snippets for the last four carry 2026-dated arXiv ids; I only read the search summaries, not the papers.)

Critical point from the evidence: the *good* tools are either (a) optimization against a score (CTAG, Genopatch, DiffMoog's differentiable proxy) or (b) trained regressors on one synth (InverSynth, Sound2Synth, Syntheon). Pure LLM output for patches is documented only for effects and DX7 (LLM2Fx, LLM4FM) and I could not read the evaluation of the latter. Expect LLM-direct to give plausible-but-bland first drafts and to need the loop below.

**Concrete pipeline for a custom C++ engine (three tiers, ship in this order):**

Tier A, LLM direct, no training (S, a day once the schema exists):
1. Export the schema as a compact prompt: `id, name, group, unit, min, max, default, one-line description, "what turning up does"`. This is the schema's `doc` field; invest here. Sparse output only: the model returns a JSON object of `{param_id: value_in_native_units}` and macros; absent = unchanged.
2. Server validates (id exists, clamp to range, snap to step), converts to normalized values, applies as one atomic bundle (section 3.5). Rejected keys are reported back, never applied.
3. Show a diff (old to new) in the AI lens; one-key undo is the revision log.
4. Few-shot with 10-20 of EMGOR's own presets, each with a text label. Same mechanism as LLM2Fx's few-shot prompting [S].

Tier B, LLM plus audio-scored loop (M; CTAG-like without gradients):
1. Text prompt to CLAP text embedding [S: CLAP used in CTAG-FX/AutoSynth evaluation]; engine renders a candidate offline (headless, 2 s note, fixed MIDI) in a separate process so the live audio is untouched (hard rule on this box: no audio tests without permission; offline render to file is not live audio but ask first on the Pi, run it on the Mac or twink otherwise).
2. Score = cosine(CLAP(audio), CLAP(text)). Search: LLM proposes N=8 patches, keep top-2, mutate (the same operator as the evolve lens, section 1.5), repeat 10-20 rounds. This reuses the gene lens, so it costs no new UI.
3. Output lands as a normal preset; the human edits it in any lens (CTAG's point: results must be hand-tweakable [S]).

Tier C, learned inverse model (XL, only if A/B are not enough):
1. Dataset: sample random parameter vectors from the schema (ranges, curves, constraints), render 1-2 s each offline, store (audio, vector). Millions are cheap on a Mac with a headless build of the engine. CTAG explicitly generates such datasets [S].
2. Train an encoder (InverSynth/Sound2Synth style) from mel spectrogram to normalized vector; or train a differentiable proxy and optimize (DiffMoog route; "neural proxies" paper). Needs the engine to be deterministic given (params, seed). Make that an engine requirement now.
3. Ship the model as ONNX to the Pi only if inference is cheap; otherwise run on the Mac and send the vector over the bus (the AI lens is a bus client, so where it runs does not matter).
- Audio-to-patch (Genopatch style): input = a recording from the web UI or the NEPTR ADC; same encoder or loop; the 8ch inputs make "sing at it" a first-class input.

Engine requirements the AI lens imposes (all cheap if decided now): deterministic render given seed, every parameter documented in the schema, parameters normalized-addressable, offline render entry point, and a CPU-light "preview" path.

### 1.9 Teaching and accessible views
- **Syntorial**: hear a target, recreate it on a built-in synth, no presets, game-style progression; lesson count given inconsistently on the page (190+, 197, 199); how answers are checked is not stated [F syntorial.com].
- **Ableton Learning Synths**: the fetch returned only a browser-compatibility notice, so nothing is verified; it is known to be interactive in-browser [U].
- **Explorable explanations** (Bret Victor): a written argument whose claims are backed by models the reader can interact with; "Most interactive widgets dump the user in a sandbox... Those are not explanations"; the interactive parts belong inside the explanation [F worrydream.com].
- Insight: teaching is **a constrained lens plus a goal**: show only the parameters in play, set a target, say whether you got there. The reader must be changing the *real* model, not a toy.
- Cost: M per lesson set, S for the mechanism. Mechanism: a lesson is a JSON script = `{visible_params, locked_defaults, target_preset, tolerance, hint text}`; the engine is the same one.
- Web: panel lens filtered to `visible_params`, with a "play target / play yours" A/B button and a distance meter (normalized parameter distance, not audio, for v1). Grid: the target is played, the player recreates it; row = parameter pad strip with LED showing target vs current.

### 1.10 Visual feedback
- **Vital**: animated controls, filter responses, waveforms, LFOs, oscilloscopes, spectrograms at 60 fps, GPU-optimized; drag-and-drop modulation with preview before commit; per-source modulation curve remapping [F vital.audio].
- **Pigments**: color-coded modulation; drag-and-drop; real-time animation of engine waveforms and envelope transients [F arturia.com].
- Insight: **seeing the modulation turns an opaque mod matrix into something you can aim**. A knob that visibly moves under LFO is also documentation.
- Cost: S-M on the web side; the engine must publish **meters** (below). Not a lens by itself; a layer every lens may subscribe to.
- Web: canvas scope/spectrum from a binary meter stream at 30-60 Hz; ring around each knob shows modulated value (base value vs effective value). Grid: pad LED color = effective value, brightness = activity. Pi 5 CPU budget: keep analysis in the engine (it already has the FFT) and send downsampled frames, never the raw audio.

## 2. Lens fit summary

| Lens | Best front-end | Cost | Grid role | Needs from engine |
|---|---|---|---|---|
| Panel | web | S | page of 8 params | all params addressable |
| Macro | grid, touch | S-M | primary | macro table |
| Performance (MPE-like) | grid, body | M | primary | per-voice mod inputs, curves |
| Lanes | grid, web | M | rows = lanes | lane sequencer as mod source |
| Patch graph | web | S (fixed) / L (edit) | selector | graph description, edge meters |
| Gene/evolve | grid, web | S-M | 64 offspring | seed, mutation operator |
| Latent map | web, grid | S (corner) / L (map) | coarse map | offline renderer, embeddings |
| Teach | web | M | A/B target | param distance, scripts |
| AI prompt | web | S-M | none (trigger only) | doc strings, offline render |
| Visual layer | web, touch | S-M | LED feedback | meter stream |

## 3. Architecture: one parameter model, one bus, many lenses

### 3.1 Principles
1. **The engine owns truth.** C++ engine holds the parameter store; lenses are clients. No lens keeps private state that changes sound.
2. **Every lens operates on normalized values (0..1)** and the engine maps to native units via the schema. Lenses that want units (panel) use the schema's `unit` and curve to display.
3. **Macros, morphs, lanes and gestures are server-side modulation sources**, not UI tricks. A macro dragged on the web and the same macro pressed on the grid must be the same code path. (Hydrasynth/Wavestate treat macros as parameters themselves [S, F].)
4. **A lens is a schema view**: a saved list of (param or macro refs, layout hints, visibility). Lenses can be data, not code, wherever possible.
5. Real-time safety: audio thread never allocates, locks or parses. Parameter writes go through a lock-free SPSC queue; audio thread applies and smooths.

### 3.2 Schema (JSON, served at `GET /schema`, also sent as the first WebSocket frame)

```jsonc
{
  "schema_version": 3,            // bump on any param add/remove/rename; lenses re-fetch
  "engine": "pmor-core",
  "groups": [
    {"id":"osc1","name":"Oscillator 1","parent":"voice","order":10,"tags":["sound"]}
  ],
  "params": [
    {
      "id": "osc1.wave",          // stable, dotted, lowercase; NEVER reused after removal
      "idx": 17,                  // dense integer for the binary path; stable per schema_version
      "name": "Wave",
      "group": "osc1",
      "kind": "float",            // float | int | enum | bool | trigger
      "unit": "",                 // "hz","db","ms","st","pct","bpm","" ...
      "min": 0, "max": 1,         // native range
      "default": 0.0,
      "curve": "lin",             // lin | log | exp | db | pow:<k> | table:<id>
      "step": null,               // quantization in native units, or enum labels
      "enum": null,               // ["sine","tri","saw"] for kind enum
      "smooth_ms": 8,             // audio-thread slew
      "scope": "voice",           // global | voice | fx | macro
      "mod": {"bipolar":true, "depth_range":[-1,1], "sources_allowed":"*"},
      "locked_by": [],            // filled at runtime when a macro/sensor owns it (see 3.6)
      "persist": true,            // saved in presets / across reboot
      "doc": "Morphs sine to saw. Higher = brighter, more harmonics.",   // AI + teach use this
      "tags": ["timbre","brightness"],
      "mutate": {"scale":0.15, "lock":false},   // gene lens
      "ui": {"widget":"knob","hint":"main","order":3}
    }
  ],
  "macros": [
    {
      "id": "macro.bright", "name": "Bright", "default": 0.3, "gestures": ["grid.col0","ribbon0"],
      "targets": [
        {"param":"filt.cut",  "amount":0.7,  "curve":"exp", "range":[0,1]},
        {"param":"osc1.wave", "amount":0.4,  "curve":"lin"},
        {"param":"fx.drive",  "amount":-0.2, "curve":"lin"}
      ]
    }
  ],
  "mod_sources": [
    {"id":"lfo1","kind":"lfo"}, {"id":"env1","kind":"env"},
    {"id":"press","kind":"gesture","dims":["pressure","x","y","strike","lift"]},
    {"id":"lane.timing","kind":"lane"}
  ],
  "mod_routes": [ {"id":"r1","src":"lfo1","dst":"filt.cut","amount":0.3,"curve":"lin"} ],
  "graph": {"nodes":[{"id":"osc1","type":"osc","params":["osc1.*"]}], "edges":[["osc1","filt"]]},
  "meters": [{"id":"out.rms","idx":0,"rate_hz":30}, {"id":"spec.64","idx":1,"rate_hz":30,"len":64}],
  "lenses": [
    {"id":"grid.macro","kind":"macro","refs":["macro.*"]},
    {"id":"panel.filter","kind":"panel","refs":["filt.*"]}
  ]
}
```

Notes:
- `id` strings are the human/OSC name; `idx` is the dense integer for compact binary frames. Both stable.
- `doc`, `tags` and `mutate` are what make the gene, teach and AI lenses nearly free. Writing `doc` well is the highest-leverage authoring work (the LLM prompt is built from it).
- `curve` + `min/max` define the single mapping function used everywhere (lens, preset import, AI output clamp). Implement it once in the engine, expose `native<->norm` in a tiny shared header; the web client ports the same curve table from the schema.
- A param that is a `trigger` carries no state; it is an event.
- `locked_by` follows the project rule that sensor-mapped params are locked in the UI (memory: fx-params-exposed-and-persisted).

### 3.3 Macros and morphs
Macro value `m` in 0..1; each target gets `base + amount * curve(m)` summed in normalized space and clamped; bipolar amounts allowed. Per-macro `gestures` bind hardware. Morph (Nord-style) = a macro created by "hold macro, move param", recording the param's current value as the end point and its value at learn-start as the start. Presets store macro tables; lens-local layout is not stored in presets.

### 3.4 Bus: one WebSocket (browser and anything with TCP) plus OSC/UDP (hardware lenses and other software)
Both front the same in-process **ParamBus** in the engine's control thread. No second mechanism: OSC and WS are two codecs of the same message set (per project rule: don't ship two mechanisms for one job; here they are two transports of one protocol).

**Message set (transport-independent):**

| Msg | Dir | Payload | Notes |
|---|---|---|---|
| `hello` | c->s | `{lens_id, kind, schema_version, rev}` | declares the lens |
| `schema` | s->c | full schema | on connect and on schema bump |
| `snapshot` | s->c | `{rev, values:{idx:norm}, locks, macros}` | on connect, on resync |
| `set` | c->s | `{idx or id, v (norm), t?, gesture?:bool}` | one param |
| `set_many` | c->s | `{items:[...], atomic:true}` | an OSC bundle with a timetag = one atomic apply |
| `delta` | s->c | `{rev, items:[{idx,v}], origin}` | broadcast to all other lenses; includes effective value if modulated |
| `begin` / `end` | c->s | `{idx}` | gesture grab/release; engine ignores echo and automation for that param meanwhile |
| `trigger` | c->s | `{id}` | events |
| `preset.load/save/list` | both | name or delta | sparse presets |
| `meter` | s->c | binary frame | `{meter_idx, floats[]}` at declared rate |
| `undo/redo` | c->s | | operates on the rev log |
| `ping` | both | | RTT, clock |

**OSC address map** (OSC 1.0: addresses start with `/`, wildcards `? * [] {}` match within a path part; bundles carry a 64-bit NTP time tag and messages inside a bundle apply atomically in order; no clock sync is provided [F opensoundcontrol.stanford.edu/spec-1_0.html]):
- `/p/<group>/<param> f` (norm) - set; query `/p/<group>/<param>` with no args replies with value.
- `/p/osc1/* f` is legal OSC wildcard fan-out; usable for "set all of a group", but reserve it for tools, not per-frame.
- `/macro/<id> f`, `/trig/<id>`, `/g/<voice>/<dim> f` (gesture dims: `press`, `x`, `y`, `strike`, `lift`), `/lens/hello`.
- A bundle with time tag "immediately" = one atomic `set_many`; use future tags only for sequenced recalls (note: OSC itself gives no clock sync, so tags are relative to the engine's clock; clients send offsets).
- Do NOT send OSC toward 192.168.0.103 or .124 (robot hosts; hard rule). Bind the bus to localhost + LAN interface only; the Machine Lab hosts are never peers.

**WebSocket:** `ws://<pi>:PORT/bus`. Text frames = JSON message above for control; binary frames = `[type:u8][len][payload]` for `set` batches (idx:u16, value:f32) and meters. JSON first, binary when profiling says so; the message set is identical. Subprotocol field carries `schema_version`.

**Rates:** gesture-class params (`gesture:true`) coalesced client-side to <= 120 Hz, engine-side last-writer-wins per idx per 2 ms block; non-gesture sets are never dropped. Meters 30 Hz (spectrum 64-128 bins). Delta broadcast coalesced to 60 Hz per lens, per idx.

### 3.5 Sync model
- **Single authority, monotonic `rev`.** Every accepted change increments a 64-bit `rev`; `delta` carries it. The engine keeps a ring log of the last N=4096 changes for resync and undo.
- **Optimistic UI with grab ownership.** On `begin(idx)` the lens owns the param: it shows its own value, ignores `delta` for that idx until `end`; engine ignores automation/macro writes to it unless the owner is a macro lens. On `end`, the engine sends one authoritative `delta` and the lens snaps to it. This avoids rubber-banding with two lenses on the same param (touch plus web).
- **Conflict rule:** last write wins at engine; `origin` field lets lenses show who moved it (color per lens). No CRDTs; there is one writer thread.
- **Reconnect/resync:** client sends last `rev`; if the log still holds it, server replays deltas, else sends a `snapshot`. Schema bump forces schema+snapshot.
- **Atomicity:** `set_many` is applied in one audio block (queue holds a batch marker). Preset load, AI patch apply and evolve-breed all use it. This is why OSC bundles map straight to the model.
- **Presets are sparse and schema-version-aware:** `{schema_version, params:{id:norm}, macros, mod_routes}`; ids not found on load are reported, never silently dropped; norm values mean presets survive range changes. Persistence default per `persist`; zero CPU at mix 0 stays an engine concern (project rule).
- **Lenses are stateless w.r.t. sound.** UI-only state (selected page, zoom) stays local or in the lens's own config file (`lenses[]` in the schema or `lens_state.json`).
- **Clock:** the engine's block counter is the clock; `t` fields are engine-relative. No wall-clock sync across devices needed for control rates; for LAN grid/touch/web, 1-3 ms jitter is below control audibility. (OSC itself provides no clock sync [F spec].)
- **Offline render** (AI/teach/map) uses the same engine in headless mode with an in-process bus; never the live process.

### 3.6 Locks, ownership and safety
- `locked_by` lists owners: sensor mapping, macro, lane, teach script. A locked param still displays and accepts changes only from its owner; others get a `nack{locked_by}`.
- AI lens writes only via `set_many` with validation; it cannot create params, routes outside `mod.sources_allowed`, or write `persist:false` internals. Any bus content, including AI output, is input, not authority (matches project bus rule).
- Rate limit per lens and cap on `set_many` size (e.g. 512 items).
- Hard rule on this box: no restarts or audio tests without Emory's permission; lens clients may connect and disconnect freely at any time; the bus must tolerate that (no engine state tied to a client).

### 3.7 Lens implementations (all clients of 3.4)

| Lens | Reads | Writes | Notes |
|---|---|---|---|
| Panel | schema groups, values, effective values | `set`, `begin/end` | knob ring shows base vs modulated |
| Macro | macros, locks | `/macro/<id>`, learn | the 8x8 and the touch screen's default |
| Patch graph | `graph`, `mod_routes`, edge meters | `mod_routes` edits (later) | read-only first |
| Gene/evolve | `mutate`, `doc`, presets | `set_many` (audition), preset save | population lives in the lens; offspring rendering by engine preview voice |
| Latent map | map JSON (precomputed), presets | `set_many` on tap/blend | map file generated offline; interpolation is in normalized space |
| Performance | `press/x/y` gesture targets | `/g/<voice>/<dim>`, strike events | pad pressure, lidar, ribbons, FSR mapped by a gesture table, not hard-coded in UI |
| Teach | lesson scripts | none (read) / `set_many` target audition | locks params to the script's `visible_params` |
| AI prompt | schema+docs, presets | `set_many` with diff and undo | runs on Pi or Mac; just a client |

### 3.8 Grid as lens: concrete mapping (neuralgrid, 8x8 pads, 4 softpots, 4 lidar, 4 FSR)
- Grid firmware stays dumb: it sends `/g/...` raw pad pressures and receives LED frames; mode logic (which lens, which page) lives in a small bridge on the Pi that is itself a bus client (hello kind `grid`). The ESP32 never learns the schema.
- Modes (four-corner menu already exists on neuralgrid): **Macro** (columns = 8 macros, row index = coarse value, pressure = fine/depth), **Gene** (64 offspring), **Map** (quantized plane), **Lanes** (row = lane, pads = steps), **Panel page** (row = param). Softpots = 4 macro ribbons or pitch/glide axes; lidar = 4 continuous mod sources (`mod_sources` of kind gesture); FSR = 4 extra pressure dims.
- Feedback: pad LED = effective (modulated) normalized value; brightness pulses with meters; locked params dim.
- Gesture table (data, in the schema or bridge config): `{input:"pad[r][c].pressure", dst:"/g/voice[r].press", curve:"pow:1.6", deadzone:0.03, smooth_ms:12}`. Curve per gesture follows Osmose's per-gesture sensitivity curves [F expressivee.com].
- Resolution caution: grid inputs are 12-bit or less in most hardware; always interpolate and smooth in the engine (`smooth_ms`), not in the grid.

### 3.9 Touch screen and NEPTR body
- Touch screen: same web client in kiosk mode (WebSocket to localhost), or a custom drawn UI (project taste: custom pixel UIs, zero idle CPU, no widget toolkits). Either way a bus client. Idle CPU goal: redraw on `delta`/meter only.
- NEPTR body (Teensy 4.1: encoders, arcade button, joystick, sensors): a gesture bridge identical to the grid's; encoders are `set` with `begin/end` around touch detection, joystick = two `/g` dims. DUODECIMUS CC29 expression pedal (ch1 CC29 reserved) maps to a macro through the bridge, not into the engine.

## 4. Build order (cheapest first, each ships)
1. Schema + ParamBus + WS + OSC codecs + snapshot/delta + rev log (engine side). Panel lens in browser. Macro table. (S-M)
2. Macro lens on web; gesture table; grid bridge in Macro and Panel-page modes. (M)
3. Meters + visual layer; read-only patch graph. (S-M)
4. Gene lens (mutation operator in engine, population in lens); grid 64-offspring mode. (S-M)
5. AI Tier A (LLM direct) using schema docs; diff + undo. (S)
6. Corner-morph XY, then real map from offline renders (needs headless render). (S, then L)
7. Lanes (engine modulation source) and lane lens. (M)
8. Teach scripts. (M)
9. AI Tier B (loop with embeddings), then Tier C only if needed. (M, XL)

## 5. Open questions and unknowns
- Which engine form: fixed graph or runtime-patchable? Decides whether "patch graph" is a view or an editor.
- Neutone parameter exposure and Ableton Learning Synths contents not verified (fetch gave nothing); MPE dimensions from ROLI not fetched.
- LLM direct patching quality on a custom engine is unmeasured here; the only supporting evidence is LLM2Fx on effects (reported zero-shot beating optimization baselines) [S]. Measure on a 20-prompt set before trusting it.
- Embedding model choice (CLAP vs others) and whether it runs acceptably on a Pi 5 are untested; plan to run it on the Mac.
- "SynthGPT" and a Vital/Dexed t-SNE map were searched for and not found.

## Sources
Fetched (pages opened and read):
- https://www.soniccharge.com/synplant
- https://arxiv.org/abs/1812.06349 (InverSynth)
- https://www.korg.com/us/products/synthesizers/wavestate/
- https://www.arturia.com/products/software-instruments/pigments/overview
- https://vital.audio/
- https://syntorial.com/
- https://github.com/acids-ircam/RAVE
- https://neutone.jp/
- https://www.bitwig.com/the-grid/
- https://www.expressivee.com/2-osmose
- https://www.hakenaudio.com/continuum
- https://opensoundcontrol.stanford.edu/spec-1_0.html
- https://worrydream.com/ExplorableExplanations/
Fetched but unusable: https://learningsynths.ableton.com/en/ (browser notice only), asmhydrasynth.com explorer (404), rolisupport.com (DNS fail), https://arxiv.org/abs/2406.15751 (wrong paper; not DiffMoog).

Search-result only (snippets read, pages not opened):
- Sound2Synth https://arxiv.org/abs/2205.03043 ; https://www.ijcai.org/proceedings/2022/682
- DiffMoog https://arxiv.org/abs/2401.12570
- Syntheon https://pypi.org/project/syntheon/ ; https://github.com/gudgud96/syntheon ; https://forum.vital.audio/t/has-anyone-tried-syntheon-for-vital-synplant-ai-for-vital/13617
- CTAG https://arxiv.org/abs/2406.00294 ; https://ctag.media.mit.edu
- LLM2Fx https://arxiv.org/abs/2505.20770 ; LLM4FM https://icml.cc/virtual/2026/77367 ; AutoSynth https://arxiv.org/pdf/2610.10774 ; CTAG-FX https://arxiv.org/pdf/2610.08182
- Dahlstedt IEC https://research.chalmers.se/en/publication/59128
- Neural proxies https://arxiv.org/html/2509.07635v1 ; Absynth Preset Explorer https://blog.native-instruments.com/absynth-preset-explorer/
- Hydrasynth https://www.soundonsound.com/reviews/asm-hydrasynth
- Nord Lead A1 https://nordkeyboards.com/products/nord-lead-a1
- Kyma https://kyma.symbolicsound.com/tag/vcs ; https://www.matrixsynth.com/2015/02/kyma-7the-cure-for-blank-screen-syndrome.html ; https://apps.apple.com/gb/app/kyma-control/id396557400
- LinnStrument https://www.soundonsound.com/reviews/roger-linn-design-linnstrument
- Buchla https://buchlausa.github.io/buchla_doc/docs/easel-family/218e-v3
