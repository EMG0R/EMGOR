# pmor-web: the web UI for the local NEPTR pmor-engine

**URL: http://gorpi7v5.local:8092/** (LAN, or the tailnet name/IP of this board, port 8092; no auth, EMGOR's default). Phone and desktop (Chrome/Safari).
It controls the **local NEPTR engine only** (`pmor-engine`, the one in the Demiurge graph). It is not the browser PMOR port (`~/EMGOR/PMOR.html`, `pmor/ui.js`: a different project with its own JS engine; untouched). Sequencing stays on neuralgrid.

## Parts
```
browser --HTTP/SSE--> web/server.py (:8092, pmor-web.service, stdlib, venv) --TCP 127.0.0.1:8093--> pmor-engine (src/control.h, its own thread, never the RT thread)
```
* `src/control.h` + wiring in `run_rt.h`: the engine's control interface. Loopback only. Line protocol (header of control.h is the reference): `schema`, `values`, `set`, `fx`, `macro`, `fsr`, `audition`, `presets`, `preset_save`, `preset_load`, `samples`, `load_sample`, `status`, `sub`.
* `web/server.py`: no frameworks, no CDN. Keeps a model of the engine (page load is one GET), fans engine events out over Server-Sent Events, relays writes as POSTs. It talks only to the engine socket: never MIDI, the sound card or PMOR's USB.
* `web/static/{index.html,app.js,style.css}`: one page, custom-drawn canvas knobs, schema-driven (the engine sends every param with name/range/default/group; the page places and draws them).
* Engine conf keys (`data/pmor_engine.conf`): `ctl_port` (8093, `off` disables), `web_to_pmor` (off), `presets`, `samples`.

## Sections
| tab | controls |
|---|---|
| SYNTH | sub-tab per algo (THIEF FM WAVE PLUCK SUPER CZ FOLD ADD; the live algo is underlined): osc knobs, ENVELOPE, FILTER, PITCH, WIDTH; a 25-key audition strip. VOICE + LFO: ALGO, VOLUME, LFO. |
| DRUMS | 4x4 pad grid (press = audition hit, selects that pad); per pad: PAD (LENGTH PITCH TONE REV VOL SOUND with the real sound names) and every layer of its engine (KICK/SNARE/HAT/PERC: PITCH TIME RES OSC NOISE ... PAN, ~64-87 params). GROUPS + DEEP: group levels, FX sends, engine depth, deep recipe multipliers. |
| SAMPLER | 16 slot pads (audition), per-slot params (PITCH FORMANT CUTOFF REVERSE START END LOOP ATTACK RELEASE), load a `.aud` file from the engine samples dir into the slot, loaded length. |
| FX | MACROS (the four continuous macros CC112-115 + AMOUNT/FSR, 64 = neutral = bit-dry; double-click = neutral / release), BANK 1-8: 16 momentary pads each (hold = effect on, release = off) + the bank's AMOUNT/LIDAR/MIX params, FX COMMON. |
| MASTER | master levels strip (synth, drums, group volumes), CLOCK, OUTPUT, SCALE, METRO, SEQUENCER params (the engine is notes-only: sequencer params are stored, not played). |
| PATCHES | engine presets/patches: save (scope all/synth/drums/sampler/fx/seq) and load. Files in `~/demiurge/state/pmor_presets/*.pre` (text, atomic write, an overwrite keeps `.bak`). Never PMOR's SD. Tempo/clock/scale (global) params and FX engage are never stored. |
| STATUS | transport, bpm, clock lock + ferr, callbacks / overruns / xruns / worst %, PMOR + neuralgrid presence, CDC state, MIDI events, drops, queue, state writes, held FX, sampler slot lengths, the last 60 param writers. |

Header chips: engine link, BPM (green = running), LOCK/FREE, worst callback %, PMOR, NEURALGRID, CDC state, FINE toggle, output peak meter.
Every param in the schema has exactly one home (1853 params + 128 FX pads; the headless check proves it). Nothing is hidden or sampled-down.

## Controls
Drag a knob up/down; Shift or the FINE chip = 5.5x finer; double-click / double-tap = default; click the number to type a value. Enums are chips, 0/1 params are toggles. FX pads are momentary: they release on pointer-up, tab hide, window blur, page close, and (server side) when the browser's stream drops; the engine also drops a web connection's holds with it and caps any hold at 120 s.
**Live movement + who touched it:** every change from PMOR, neuralgrid, OSC, a preset or another browser moves the control and flashes it in the writer's colour (cyan PMOR, amber neuralgrid, violet web, pink OSC, green preset); a dot in the corner of each control keeps the last writer.

## Precedence (the rules)
* One funnel: every param write (PMOR CDC push, neuralgrid Program Change, OSC, restored state, presets, web) goes through `EngineCore::queue`. **Last writer wins**; the engine records source + client id per param.
* **Never echoed to the sender:** a browser's own write comes back from the engine tagged (web, its cid) and the server does not forward it to that browser (other browsers see it). PMOR's CDC pushes are never sent back to PMOR (unchanged).
* **Remembered state is never pushed to PMOR.** A web SET is *not* forwarded to PMOR hardware by default (`web_to_pmor = off`): on the PMOR a SET_PARAM marks the patch dirty and PMOR autosaves to its SD. Turn it on only deliberately.
* FX holds are a third source next to PMOR ch5 and neuralgrid slots: an effect is on while ANY source holds it; releasing one does not release another's hold.
* Tempo (BPM param) is Demiurge's: refused with `tempo-owned`. FX engage ids cannot be set as values (use the pads).
* Rate limits (engine, per connection, token bucket): set 1500/s burst 300; fx/macro/fsr 400/s burst 100; audition 20/s burst 10; other requests 50/s burst 20. The page coalesces drags to ~33 writes/s per param. The change stream to the page is coalesced to ~15 Hz.
* Idle engine = silent stream: no events while nothing changes, no timers or animation frames in the page (the STATUS tab polls `/api/status` every 1.5 s only while it is open).

## Run / stop
```
systemctl --user status pmor-web        # enabled, linger on; Restart=always, CPUQuota 25%
systemctl --user stop|start pmor-web    # safe any time: it never touches audio
journalctl --user -u pmor-web -n 30
cd web && ./run_tests.sh                # server tests (fake engine socket) + headless page check (node, DOM shim); venv: web/venv (stdlib only, no pip packages)
```
Unit file: `systemd/pmor-web.service` (copy of `~/.config/systemd/user/pmor-web.service`). Port 8092 (8080 Demiurge web and 8091 NEPTR web are taken; 8093 = engine control, loopback).

## Needs the engine swap
The page is **offline / read-only until `bin/pmor-engine.next` replaces `/opt/demiurge/bin/pmor-engine`**: the running binary has no control interface, so the page shows "engine offline" and retries every few seconds (it connects by itself once the new engine is up). NEPTR does the swap (an audio restart, EMGOR's go). No conf change is needed: `ctl_port` defaults to 8093. `web_to_pmor` stays off.

## Tests (2026-11-26)
* `tests/test_control.cpp` (in check.sh): the real EngineCore + Router + Control, offline. Schema round trip of all entries, set/clamp/quantise, last-writer src/cid, echo rule, PMOR forwarding off unless wired, precedence PMOR-CDC-thread vs neuralgrid-MIDI (real router) vs web incl. a concurrent hammer, FX holds (web + neuralgrid union, drop on disconnect), macros/FSR, audition sounds, presets (save/load/.bak/traversal/scope), samples, rate limits, loopback-only, idle silence, ring overflow -> resync.
* `web/tests/test_server.py`: server vs a fake engine socket (echo rule between two browsers, hold release when a tab closes, 429/503/413/400, offline + automatic recovery, idle stream silent).
* `web/tests/page_check.js` via `test_page.py`: placement of every schema param, rendering of every section and sub-tab through a DOM shim, live movement + highlight, drag/double-click, momentary pads, banner, zero idle timers/frames.
* `tests/ctl_serve.cpp`: the real control.h with no audio device, used for the end-to-end run of web/server.py on twink (schema 1853 params, values, set, fx, presets, SSE).
Not verified: a real browser (no browser on this board or twink; layout and touch feel are unseen), the page against the real engine inside the Demiurge graph (never run `run` on PRIME), `web_to_pmor = on` against real hardware.
