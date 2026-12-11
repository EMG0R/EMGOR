# 18 - Artists, performance setups, and generative rhythm research

Status: research notes, 2026-12-10. Not committed.

Evidence tags: [S] = stated in a source fetched this session (URL given). [K] = from model background knowledge, NOT verified this session; treat as lead, check before citing in a paper. Web search returned thin results for several artists; gaps are listed in section 3.

---------------------------------------------------------------------
## PART A - ARTISTS AND TECHNIQUES

### Autechre
- Setup [S]: two laptops running Max/MSP, an iPad, two basic MIDI controllers, an audio recorder. Booth (RA 2016): bought no new gear in ~5 years, "just use MaxMSP now, because in Max I can generally build the thing I need". Sets mutate nightly; they want to "change, at the last minute, any detail or any event".
  - https://www.musicradar.com/news/autechre-classic-interview
  - https://www.tinymixtapes.com/features/autechre
  - https://aepages.org/wiki/Autechre:_elseq_et_al,_June_2016
  - https://www.soundonsound.com/people/autechre
- Method [S, partial]: generative systems that emit sequences/patterns inside pre-defined limits, which they then steer live. Confield came from Max experiments "not really applicable in a club environment".
- Technique leads [K]: rule-driven pattern generators with hard-coded constraints (rules = which events may co-occur), long-cycle polymeter drift between layers, per-hit parameter jitter on drum synth voices (decay, pitch, filter), events routed through shared stochastic processes so hits "cause" each other. No official patch description exists; do not claim specifics.
- Steal: the limits are the composition. Author the constraint set, then perform parameters of the generator, not notes.

### Aphex Twin
- Drill'n'bass origin [S]: mid-90s IDM x breakbeat/jungle; Hangable Auto Bulb EPs (1995). https://wikipedia.com/wiki/Drill_and_bass
- Technique [K]: hyper-fast breaks cut into sub-hit slices, snare rolls with pitch/amplitude ramps, odd-length bars, drum patterns as sequenced sample-slice indices rather than hits; 2010s sets (Syro era) use Elektron/modular/Kyma-style hardware sequencing with heavy live pattern mutation. Verify before citing.

### Squarepusher
- Early drill'n'bass (Conumber E:P 1995) [S, Wikipedia-level]. https://en.wikipedia.com/wiki/Squarepusher
- Technique [K]: sequenced breaks played "like a drummer" with fills and syncopation, live bass played over machine drums; later live rig with Shobaleader One band; Feed Me Weird Things era tracker/sampler programming. Verify.

### Venetian Snares
- Known for polyrhythmic drums and unusual time signatures plus classical instruments [S, general guide]. https://www.masterclass.com/articles/breakcore-guide , https://orphiq.com/resources/what-is-breakcore
- Technique [K]: breaks chopped below single-hit length (truncates kick decay, loses weight but gains speed [S, orphiq]), Rossz Csillag-style 7/4 bars with break in 4/4 sliced to fit, Renoise tracker slice-index programming, Amen resequenced per-step. Time-signature claims not confirmed by fetched sources.

### Amon Tobin
- [K] Sample-based: source recordings (jazz, field audio) cut into micro-fragments, heavy per-slice processing and resynthesis; ISAM-era live show = projection-mapped cube with custom performance software. Nothing retrieved this session; verify.

### SOPHIE
- [S] Synthesized drums with metallic/rubber/latex timbres; thought in frequency/texture rather than kick-snare arrangement; Elektron Monomachine used heavily.
  - https://sites.brown.edu/music-spring-2021/files/2021/04/MD_Completed-Capstone_Synthesizing-The-Real-Matthew-Davis.pdf
  - https://www.billboard.com/?p=6221915
  - https://crackmagazine.net/article/profiles/sophie-elektron-monomachine-book-extract-2/2
- Steal: drums as pitched, modulated synth voices (FM/physical-ish) so every hit is a sound-design event, not a sample.

### Arca
- [S] Treats the DAW as a laboratory; Kick series. https://www.anothermag.com/design-living/17429/arca-interview-another-magazine-autumn-winter-2026 , https://sonicstate.com/news/2026/11/06/arca-interview-/ (details not retrieved).
- [K] Distorted, pitch-bent, rubbery low-end hits; rhythm via stretched/elastic timing rather than grid. Verify.

### Jlin and footwork
- [S] Gary, Indiana; Dark Energy (2015, Planet Mu) put footwork on a global stage. https://en.wikipedia.org/wiki/Jlin , https://en.wikipedia.org/wiki/Footwork_(genre)
- [K] Footwork = ~160 BPM, 3-against-2 / 3+3+3+3+4 style accent grouping (Euclid-like E(9,16)-flavoured), half-time feel, short chopped vocal samples as rhythmic hits, kicks on off-grid grouping, TR-808 toms/claps. Jlin's work leans on polymetric clusters in a DAW (Ableton/FL). Verify.

### Machinedrum, Four Tet
- Nothing retrieved. [K] Machinedrum: Elektron Machinedrum + Monomachine hardware, live pattern switching and parameter locks, plus laptop. Four Tet: Ableton + hardware, long live-looped layers, heavy delay/filter performance, subtle per-hit swing and micro-timing. Verify before use.

### Daedelus (monome)
- [S] Highly energetic button-driven live sets on monome; uses MLR (a sample-slicing monome app) with it.
  - https://djtechtools.com/2014/03/27/button-fetish-daedelus-journey-from-4-track-to-monome/
  - https://equipboard.com/daedelus
  - https://cdm.link/tilt-smack-mash-tweak-ableton-live-jam-with-monome-nanokontrol/
- Steal: MLR model = loop sliced into N columns, each button re-triggers the slice, row = sample source; hold/chain to play phrases. Direct match for the 8x8 grid.

### Alva Noto, Oval
- Oval [S]: Markus Popp marked CDs with non-permanent marker so the laser skipped, building a library of skip sounds and sequences; later archived tens of thousands of tiny sound files on a PowerBook and moved to software ("Ovalprocess"). Core effect = non-linear playback: pauses, jumps, repetitions.
  - https://www.kvraudio.com/forum/viewtopic.php?p=7800749
  - https://daily.bandcamp.com/lists/oval-album-guide
  - https://www.avclub.com/oval-ovalprocess-1798194559
- Alva Noto: nothing retrieved. [K] sine/click pulses, strict grid, data-driven minimalism, rhythm from precise clicks and noise bursts with exact numeric structure. Verify.
- Steal (Oval): "skip" = a playhead that jumps to a random earlier position and repeats a tiny window, then continues. Easy buffer op.

### Rian Treanor (grid/footwork glitch)
- [S] Makes MIDI patterns in Max, records into Ableton timeline, then processes them; described as "generative elements"; formulaic parts (drums, bass, synths) are separate event streams distributed over time; custom Max/MSP devices.
  - https://www.musicradar.com/news/ataxia-interview
  - https://publicpressure.org/articles/crafting-unpredictability-with-rian-treanor
  - https://djmag.com/longreads/studio-selections-rian-treanor
  - https://mixmag.net/feature/rian-treanor-impact-mix-planet-mu
  - https://shapeplatform.eu/2020/rian-treanor-being-creative-is-also-about-not-being-happy-with-how-things-are/
- Steal: generate in Max-like code, render to MIDI, THEN edit. Keep generator output as editable data, not opaque audio.

### Kid606, Errorsmith, Lorenzo Senni
- Nothing retrieved. [K] Kid606: breakcore/glitch plunderphonics, laptop performance. Errorsmith: precise, bright, hard-synthesised drums (Monoplugs / Erasure-style plug-ins), tight tuned percussion. Senni: "pointillistic trance" - trance arpeggio gates and supersaw stabs chopped to rhythmic rhythmic points, loop-and-strip (remove the drop). Verify all.

### Cross-artist technique inventory (for the engine, [K]+[S])
1. Per-hit start-offset modulation into a sliced break (Aphex, VS, Daedelus/MLR).
2. Sub-beat ratchets: 2/3/4/6/8 repeats per step, with decay/pitch ramps; at audio rate (>~20 Hz repeat) it becomes a tone (granular/buzz).
3. Playhead skip/stutter window (Oval).
4. Tempo-locked buffer shuffle: slice a bar into N, play a permutation, quantised to step edges.
5. Odd cycle lengths per layer (poly-length loops that realign: 7 vs 16 etc.).
6. Synth drums with per-hit modulation (SOPHIE, Errorsmith).
7. Grouped accents 3+3+3+3+4 (footwork/Jlin).
8. Generator output is editable data (Treanor); constraints are authored (Autechre).

---------------------------------------------------------------------
## PART B - GENERATIVE RHYTHM RESEARCH

### Euclidean rhythms
- Toussaint, "The Euclidean Algorithm Generates Traditional Musical Rhythms", Bridges 2005. E(k,n): k onsets in n steps as evenly as possible (Bjorklund's neutron-accelerator timing algorithm). Matches 40+ world timelines.
  - https://cgm.cs.mcgill.ca/~godfried/publications/banff.pdf
  - https://en.wikipedia.org/wiki/Euclidean_rhythm
  - https://arxiv.org/pdf/0705.4085 (distance geometry of music)
  - https://ar5iv.labs.arxiv.org/html/2206.12421 (Euclidean algorithm without recursion)
- Cost: ~20 lines. Weakness: too even; fix with rotation, nested layers, per-step probability, and "evenness break" (move k onsets by +-1).

### Markov and probabilistic step models
- Markov Rhythm Generator on MIDI drum corpora: https://www.ismir2015.uma.es/LBD/LBD38.pdf
- NIME 2016 interactive stylistic drum generator trained on drum tracks: https://zenodo.org/records/1176048/files/nime2016_paper0071.pdf
- Rock drum thesis: plain Markov chain insufficient; two-level (structure chain + content chain): https://publications.aston.ac.uk/id/eprint/21483/1/L_heveder_Loic_2000_reduced_4334528.pdf
- Beatback: variable-length Markov built from the player's own input (taxonomy: https://arxiv.org/pdf/1812.04186).
- Newer: MaskBeat, transformer loop generation (ISMIR 2025): https://arxiv.org/html/2507.03395v1
- Practical: order-1/2 Markov over step-states (kick/snare/hat bitmask per step) + per-step probability; learn from Groove MIDI Dataset or from EMGOR's own played patterns.

### Grids-style topographic drum generation
- [S] Grids: 3-channel algorithmic pattern generator "based on data and models extracted from actual drum loops"; a map of typical drum patterns laid out by similarity. Quickstart: https://pichenettes.github.io/mutable-instruments-documentation/modules/grids/downloads/grids_quickstart.pdf ; module page https://mutable-instruments.net/modules/grids ; clone doc https://valleyaudio.github.io/rack/topograph
- [K] Mechanism: a 5x5 map of nodes, each holding 32-step intensity values for kick/snare/hat (0-255). X,Y position bilinearly interpolates the 4 surrounding nodes; per-channel DENSITY sets a threshold: a step fires when its interpolated intensity > threshold (so low density = only strongest steps = backbone; high = ghost notes appear); RANDOMNESS adds noise to the intensity before the compare. Code is open (pichenettes/eurorack, grids/resources). Also an Euclidean mode. Verify against source code before porting.
- This is the best fit to a 2D control surface: the finger position IS the genre/pattern coordinate.

### Magenta GrooVAE / Drumify; RAVE and neural drum synthesis
- GrooVAE (Gillick et al., ICML 2019): inverse sequence transformations - humanize, tap2drum, drum infilling; Groove MIDI Dataset 13.6 h, 1,150 files.
  - https://magenta.tensorflow.org/groovae
  - https://arxiv.org/pdf/1905.06118
  - https://magenta.tensorflow.org/datasets/groove
  - https://magenta.tensorflow.org/studio/standalone (Drumify, Groove plugins)
- Pi 5 feasibility [K]: GrooVAE is small enough to run offline/precompute, not RT-safe in the audio thread. Use it to learn a micro-timing/velocity profile table (per-step offsets) and apply that table in C++, instead of running the net live.
- RAVE (Caillon & Esling, IRCAM): real-time variational audio model; neural timbre transfer. [K] Not retrieved; RT on Pi 5 CPU is marginal. Verify (https://github.com/acids-ircam/RAVE).

### Interactive evolutionary rhythm
- [S, via ISMIR 2015 LBD38] GA evolving patterns toward a target, scored by rhythmic similarity; Hamming distance tracked perceived similarity best.
- [K] Interactive GA: user rates/selects (here: pressure-"keep" gesture) among N candidate patterns; mutate/crossover. Fitness = distance to a "target" pattern the performer is drawing, or user selection. Cheap with 16-step bitmasks.

### Cellular automata sequencers
- Dorin, "Boolean networks for the generation of rhythmic structure" (ACMA 2000): https://users.monash.edu/%7Ealand/PAPERS/ACMA2000forWWW.pdf ; liquiPrism ICAD 2002: https://www.csse.monash.edu/~aland/PAPERS/liquiPrism_ICAD2002.pdf
- NIME 2009 Ogawa, Life Game Orchestra (pitch/scale mapping): https://nime.org/proc/nime2009_ogawa/
- Survey: https://web2.qatar.cmu.edu/~gdicaro/15382/additional/generative-music-ca-review.pdf ; VIE: https://econtact.ca/16_2/he-etal_vie.html ; ECA manual: https://ccrma.stanford.edu/~gns/256a/hw3
- Practical: 1D elementary CA (rule 30/90/110) with each generation = one bar row; 2D Life on 8x8 grid where rows = voices, columns = steps. Seeds from performer pad presses make it interactive.

### "Intentional" generative ideas
- Constraint-based: authored rules (e.g. "never kick and snare on the same step", "snare on 2/4 of the group unless ratchet fill active", "max N hits per beat"). Generate-and-reject or repair. Autechre = authored limits + steered parameters [S via sources above].
- Tension curves [K]: a scalar T(t) 0..1 (performer-drawn on ribbon or auto-rising across bars) drives density, ratchet probability, pattern-mutation rate, filter/pitch ramps. Release = drop to low T with a one-bar silence/fill. Not retrieved as a paper this session; I found no explicit "rhythmic tension" source.
- Call-and-response: record 1-2 bars of performer input, generator answers by transforming it (rotate, invert, thin, ratchet) - Beatback-like [taxonomy link above].
- Phrase-level structure: A-A'-A-B plans; mutation allowed only at phrase boundaries; fills at bar 4/8 (the two-level Markov structure idea above).

---------------------------------------------------------------------
## STEAL FOR EMGOR - 10 generative algorithms, ranked by payoff / effort

Grid assumed 8x8 (row = voice or slice, col = step or pattern coord), per-pad pressure, distance (lidar/ToF), 2 ribbons (softpots). Gesture assignments are proposals; EMGOR to play-test.

1. **Probability + density gate per step (Grids threshold).** Per-voice 16-step intensity array; fire if intensity*(1+noise) > threshold. Effort: trivial. Payoff: huge (one knob goes from backbone to blizzard). Gesture: ribbon 1 = density (all voices), ribbon 2 = randomness; pad pressure on a voice row adds to that voice's density live; distance sets noise amount.
2. **Ratchets with ramps (sub-step repeats).** Per step, repeat count r in {1,2,3,4,6,8}, optional pitch/decay ramp; r>=~20 Hz effective rate -> audio-rate buzz. Effort: low. Gesture: pad pressure maps to r (soft=1, hard=8) on the pressed step at trigger; distance chooses ramp direction.
3. **Topographic map (Grids 5x5 interpolation).** Ship the 25 nodes (from open source, verify licence: Grids is MIT/GPL-ish per repo, check) or author your own for glitch/footwork/jungle. Effort: low-medium. Gesture: a held pad's (x,y) picks map coords (or distance + ribbon 1 as x,y); pressure = density.
4. **Euclid + rotation + nesting.** E(k,n) per voice, rotation offset, layers with different n (3/5/7/11/13) for polymeter drift. Effort: low. Gesture: row = voice; column pressed = k; pressure-hold + ribbon = rotation; distance = n.
5. **Slice shuffle (tempo-locked MLR / Daedelus).** Break in N=8/16 slices; the grid's columns are slices; sequence = permutation with per-step start offset jitter. Effort: low-medium (needs slice player with step-quantised triggers). Gesture: press column to retrigger slice; ribbon 1 = shuffle amount (permutation distance from original), ribbon 2 = start-offset jitter; pressure = slice reverse/pitch.
6. **Oval skip / stutter window.** On trigger, playhead jumps to a random earlier position in the buffer (within X ms) and loops a tiny window W for k repeats. Effort: low. Gesture: distance (hand height) = W (long to micro), pressure = repeat count, ribbon = window position.
7. **Constraint-repair generator (authored rules).** Generate raw pattern from 1 or 3, then run rule filters (no kick+snare collision, max-hits per beat, guarantee a downbeat anchor, groove group 3+3+3+3+4). Effort: medium. Gesture: dedicated rule-toggle pads in a corner; holding a toggle with pressure strengthens it (probabilistic enforcement).
8. **Tension curve driver.** Scalar T drives (1)-(6) simultaneously: density, ratchet prob, mutation rate, buffer-skip prob; release = a 1-bar drop. Effort: medium. Gesture: ribbon 1 position = T directly; ribbon 2 = ramp rate; a pressure peak = trigger "release/drop".
9. **Call-and-response / mirror-and-mutate.** Record the performer's bar from the pads; next bar the machine answers with a transform (rotate, invert, thin by half, ratchet the last beat). Effort: medium. Gesture: pressing "answer" pad cycles transforms; distance sets how far the transform strays (Hamming budget).
10. **Cellular automaton / evolutionary mutation of patterns.** 1D CA (rules 30/90/110) or 2D Life on an 8x8 grid, rows = voices, columns = steps, advancing once per bar, seeded by pad presses (pressure = cell survival bonus); interactive GA: show 4 candidate mutations, pad pressure on one = select/crossover. Effort: medium-high; payoff: evolving long-form variation; needs guards (min-density and max-density clamps) or it dies/blobs. Gesture: ribbon 1 = CA rule number bank, ribbon 2 = mutation rate, distance = how much new CA row is blended into the live pattern.

Suggested build order: 1 -> 2 -> 4 -> 6 -> 5 -> 3 -> 7 -> 8 -> 9 -> 10. Items 1, 2, 4, 6 are an afternoon each in C++ and cover most of the "glitchier, harder" brief; 3, 5 give the footwork/jungle vocabulary; 7-9 give the intentionality; 10 is the long-term bet.

Design principle (from Autechre + Treanor sources): do not perform notes, perform the generator's limits; keep generator output as editable data so good bars can be frozen and saved.

---------------------------------------------------------------------
## OPEN GAPS (not verified this session)
- No primary source for Aphex Twin, Squarepusher, Amon Tobin, Machinedrum, Four Tet, Alva Noto, Kid606, Errorsmith, Senni technique; all [K].
- Grids internals ([K]) should be confirmed in https://github.com/pichenettes/eurorack (grids/).
- RAVE Pi 5 realtime cost untested.
- No explicit "rhythmic tension" paper found; suggested follow-up searches: "Ó Nuanáin target-based rhythm generation", "rhythmic complexity syncopation Longuet-Higgins Lee / Witek groove".
