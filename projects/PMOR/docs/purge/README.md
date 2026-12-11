# PMOR purge review: audio catalogue (2026-12-10)

`catalogue.json` + `audio/` = renders of the live code (EMGOR repo main, `projects/PMOR`, HEAD 358e265) for judging every drum sound and every FX one at a time.
Nothing here is committed; `board.html` (if present) is not part of this render set.

## Contents
- 96 drum sounds (KICK, SNARE, HAT, PERC x 24 presets): `audio/drums/<GROUP>/<NN>_oneshot.ogg` (vel 0.8 = MIDI 102, 1.5 s minimum, tail to -50 dB up to 3 s) and `<NN>_context.ogg` (2 bars at 125 BPM, 3.84-5 s, the sound in its role over a quiet default kit).
- 128 FX ids: `audio/fx/<ID>_fsr0.ogg` and `_fsr127.ogg`. Loop: dry 0-2 s, effect held 2-6 s, released 6-7 s, input = the fx_audit input (kick/snare/hats ch9 + two-note arp ch11, 120 BPM). FSR = CC64 sent just before the press.
- Encoding: Ogg Vorbis, stereo, 48 kHz, 96 kbps (libvorbis). 448 files, 27 MB.
- Level: every file has the same +9 dB review gain (the engine bus is clamped at 0.285 FS, -11 dBFS) and a 40 ms end fade, `alimiter` at 0.95 as a guard. Relative levels between files are the engine's own. Raw peaks are in the notes.
- `catalogue.json`: `{meta, items[]}`, item = `{id, kind: drum|fx, name, group_or_bank, slot, files{oneshot,context | fsr0,fsr127}, notes}` plus `index`, `duration_s` (drums) or `measured`/`engine_owned`/`pad` (fx). `slot` is the neuralgrid ch15 CC (0-63) or null for the 64 ids with no grid slot. Names come from the source (`DRUM_SOUND_NAMES`, `fxName`).

## How the renders are made
Real engine path as in `neptr_engine/FX_AUDIT.md`: Router -> EngineCore -> pmor_core, notes-only, 48 kHz, 64-frame blocks, rev_gate, 8 ms coalesce. One render per process.
- Drums: `drums.pad[pad].sound` is set to the preset, one note on ch9 (pad 8 kick, 10 snare, 2 hat, 0 perc: first pad of each group). No engine defaults and no param edits, so KSUB is the raw preset; live note 44 plays the "chill" kick variant (FX_AUDIT.md, kick).
- Context backing (other groups' default sounds, vel 0.55 kick/snare, 0.4 hats) is the same on every item of a group; roles: kick quarters, snare 2 and 4, closed hats 8ths with accent, open hats off-beat 8ths, cymbals one per bar, shaker 16ths, toms/congas a 9-hit figure, other perc off-beat accents.
- FX: every id is engaged with `Router::webFx(id)` (the web-UI path), including the 64 with no grid slot and the 9 engine-owned ones (they go through the same pad path as a grid press). Consequence: for the 16 ids in the router's FSR-floor list (`ng_router.h` fxSync) the FSR 0 render is a 0.6 squeeze, and DRONE has lidar 0.7; the notes say so per item.
- The notes' "measured" figures are `purge_render cmp` against the dry render over 2.25-6 s (same definition as `fx_audit cmp`): diff = rms(fx - dry)/rms(dry), DC, side/dry. Audit findings come from `docs/glitch_research/20_audit_fx_port.md`, `21_audit_fx_render.md`, `22_audit_engines.md`.

## Re-render (twink only; never PRIME, never gorcave)
```
rsync -a --exclude build --exclude build_repo --exclude renders --exclude stage ~/EMGOR/projects/PMOR/ twink_neptr:work/purge/PMOR/
ssh twink_neptr
cd ~/work/purge/PMOR/neptr_engine
cp ../docs/purge/tools/purge_render.cpp tests/
cat >> CMakeLists.txt <<'X'
add_executable(purge_render tests/purge_render.cpp)
target_include_directories(purge_render PRIVATE ${SRC} ${V})
target_link_libraries(purge_render pmor_core Threads::Threads)
target_compile_definitions(purge_render PRIVATE NEPTR_FXMAP="${CMAKE_CURRENT_SOURCE_DIR}/data/fxmap.tsv")
X
mkdir -p build && cd build && cmake .. -DCMAKE_BUILD_TYPE=Release && nice -n19 make -j4 purge_render
cd ~/work/purge && python3 -m venv venv
venv/bin/python PMOR/docs/purge/tools/purge_build.py PMOR PMOR/neptr_engine/build/purge_render ~/work/purge/raw ~/work/purge/out all
rsync -a twink_neptr:work/purge/out/ ~/EMGOR/projects/PMOR/docs/purge/
```
Phases can be run alone: `render` (1154 small files in `raw/`, ~25 s on 4 cores; a render is skipped if its `.txt` exists, delete `raw/` to redo), `encode`, `catalogue`.
The harness (`tools/purge_render.cpp`) is a copy that lives only in the twink build tree; the repo's `neptr_engine/` is untouched. Single render: `purge_render drum G S OUT.f32 oneshot|context`, `purge_render fx ID FSR OUT.f32`, `purge_render fxdry OUT.f32`, `purge_render names`.

## Known limits
- Offline renders, not heard by the author. Nothing was played on PRIME.
- Random drum voices (GEN1-3, BLIP, COSMO, PM_TOMDEG toms, PERC pan, random FX slices) are one draw per render.
- Context hat pad 2 / perc pad 0 / kick pad 8 / snare pad 10 give the pan of that pad.
