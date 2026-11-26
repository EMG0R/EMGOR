# pmor-engine on NEPTR: activation (written 2026-11-26)

Status: BUILT, TESTED OFFLINE, files installed, NOT in live.conf, NOT STARTED. Nothing below has been run against the live graph. Activation needs EMGOR's go and an audio restart (NEPTR asks).
rtpmidid is NOT in trixie / Pi OS repos (`apt-cache policy rtpmidid` empty after `apt-get update`): the neuralgrid link has no initiator yet (section 6).

## 1. What runs
`pmor-engine run` = one Demiurge chain stage: JACK client `pmor_engine` (ports `out_0`, `out_1`, 48 kHz, any quantum; renders pmor_core's native 64-frame blocks inside the callback) +
ALSA-seq client `pmor_engine` that reads the shared MIDI pool (`Midi Through` 14:0) and never transmits. The launcher wires both (audio edge to `out`, `aconnect "Midi Through" <-> pmor_engine:0`)
because the seq/JACK client name = the stage file's basename. The engine never opens the sound card and never calls jack_connect.
Optional (conf): PMOR CDC host (`cdc = auto`: HELLO STUDIO, params, sample pulls; PMOR matched by USB vendor cafe only, flock single owner) and an OSC port.

## 2. Channel table (who transmits what on the pool; from code, 2026-11-26)
| source | channel | messages | engine reaction |
|---|---|---|---|
| PMOR (STUDIO/EDIT) | 1 | notes 36+pad | drum pad |
| PMOR | 2 | synth notes (exact pitch), pitch bend | synth voice (+bend) |
| PMOR | 3 | notes 36+slot | sampler |
| PMOR | 4 | CC1-6 sensors, CC110-113 seed (28 bit, on 113) | g.fsr.. / reseed |
| PMOR | 5 | CC id = FX engage | FX on/off |
| PMOR | 6 | CC1-12, 16-39 (FX/perform) | pmorhc applyFxCc |
| PMOR (NEPTR mode) | 16 + realtime | F8/FA/FB/FC/F2, CC112 tap, 116, 117, 119, 120, 121 | ignored (see 4) |
| neuralgrid (contract v2) | 9 | notes 36..51 = 36+pad (KICK A/B 44,45, SNARE 46,47, HAT 38,39, PERC 36,37) | drum pad |
| neuralgrid | 11 | notes (C3..C5 region), Program Change 0-7 | synth voice; PC = algo THIEF FM WAVE PLUCK SUPER CZ FOLD ADD; CC123 on ch9/ch11 = release that channel |
| neuralgrid | 15 | CC0-63 FX slot (127/0), CC64 FSR, CC112-115 macros | FX via `pmor_fxmap.tsv`; FSR (CC64, last writer; the grid already puts a touched softpot into CC64); macros (crossfade). NOTE: the brief's "CC20-27 raw softpot" cannot coexist with FX slots 20-27 on the same channel, so the engine treats ch15 CC20-27 as FX slots (as PMOR_REMOTE.md lists no raw-softpot CC); needs neuralgrid's confirmation |
| neuralgrid | 10, 12, 13, 14 | dropped by contract v2 | ignored |
| NEPTR body (Teensy bridge) | 1 | CC only (enc 20-26, 70-76, 60-68, 77, 27-36, 78/79), no notes | ignored by the engine (ch1 CCs) |
| NEPTR body | 16 | CC113 arcade tap | ignored |
| DUODECIMUS | 7 | CC 14/15, 20-31, 102-117 | ignored |
| demiurge_clock | realtime + 16 | F8, FA/FB/FC, CC114/116/117/119/120/121 | FA = grid re-anchor, ch16 CC120+121 = tempo (canonical wire), FC = release held notes. F8/FB/F2 ignored |
| csound | 16 | CC118, CC115 (midiout) | ignored |
| hyperguitar link, demiurge_web | none | OSC only / CCs written to the pool | n/a |
Conflicts by number are resolved by CHANNEL: PMOR ch4 CC112 = seed byte, neuralgrid ch15 CC112 = stutter macro, PMOR/NEPTR ch16 CC112 = tap. Tested (test_router).
Only channels 1-6 / 9 / 11 / 15 are ever acted on; everything else is dropped in `Router::in`.

## 3. Pool consumer audit (READ-ONLY; nothing was edited). Live orc: ~/NEPTR_phase4/csound/midi_handler.orc (csound reads only `-M 14:0`)
HIT 1 (REQUIRED before activation). `midi_handler.orc:631` passes ANY CC with `kCh != 7` into channel-agnostic dispatch (nav 70/73, toggles 71-76, rotary 20-26, expr 29, looper 71-76, menus 71-76, poly-delay 110/111). Consequences once the new sources share the pool:
 - neuralgrid ch15 FX slots 20-26 and 29 (and 60-63 etc.) are plain CCs on ch15: CC20-26 would turn NEPTR's rotary handlers, CC29 the expression handler.
 - PMOR ch5 CCs are FX ids (20-26, 29, 70-76, 110, 111 all occur) -> toggles/rotaries/poly-delay fire.
 - PMOR ch4 CC110/111 (seed) and ch6 CC20-26 hit the same handlers.
 Proposed fix (one line, deny-list so every current sender keeps working; kCh is 1-based as in the existing `kCh != 7`):
```
-  if (kMoreCtl == 1 && kSt >= 176 && kSt < 192 && kCh != 7 && kHrDrop == 0) then
+  if (kMoreCtl == 1 && kSt >= 176 && kSt < 192 && kCh != 7 && kCh != 4 && kCh != 5 && kCh != 6 && kCh != 9 && kCh != 11 && kCh != 15 && kHrDrop == 0) then
```
 (an allow-list `(kCh == 1 || kCh == 16 || kFromOsc == 1)` is stricter but changes behaviour for any other sender: only use it if the web UI / demiurge-io maps are confirmed to be ch1/ch16.)
HIT 2 (likely, unverified: read from source, csound's default routing): no `massign`/`pgmassign` anywhere, so a PMOR ch1 NOTE-ON would spawn csound instr 1 (the always-on signal chain, started by `i1 0 z`, neptrPhase4.csd:194) as a MIDI-triggered copy. ch9-15 notes would hit instr 9-15, which do not exist: safe. Fix, top of the orchestra in neptrPhase4.csd after sr/ksmps: `massign 0, 0` (no default channel->instr routing; `midiin` is unaffected).
Soft effect: `midiin` (midi_handler.orc:459) takes one message per k-block (~375/s at KSMPS 128), notes/PC use slots too: a dense ch15 FX burst + PMOR traffic can delay CCs a few ms. Not a conflict.
SAFE: demiurge-io (reads only mapped (ch,cc): 1/29, 7/14, 7/15), arcade_supervisor (ch1 CC only; PMOR sends no ch1 CCs), NEPTR serial bridge / hyperguitar link / demiurge_web (do not read the pool), pmor-clock-relay (forwards only realtime + ch16 sync CCs to PMOR), demiurge-midi-connect (wires only kernel card clients: rtpmidid and pmor_engine are user clients, so the launcher / explicit aconnect do it).

## 4. PMOR ch1 notes vs Teensy ch1
The Teensy/bridge sends ch1 CCs only (no notes); PMOR ch1 is notes 36-51 only. csound's dispatch takes CCs only, so the sole collision is HIT 2 (default instr-1 routing), closed by `massign 0, 0`. The engine takes ch1 NOTES only and ignores ch1 CCs, so Teensy CCs cannot trigger anything in it. Nothing in PMOR or the Teensy changes.

## 5. Clock: one master
- Engine side: it never transmits MIDI, so it cannot become a master. It follows Demiurge: tempo from ch16 CC120+CC121 (the 14-bit canonical wire demiurge_clock broadcasts), FA re-anchors its own grid, FC releases held notes. F8, FB, SPP, CC116/117/118 and everything on ch15 are ignored. Its grid phase is NOT locked to Demiurge's bar (no F8 PLL), only tempo + start. Matters only for FX stutter timing; sequences come from neuralgrid. `follow_clock = off` in the conf disables even that.
- demiurge_clock side: it reads only ch16 CCs + realtime from the pool; ch9-15 can never touch it (`demiurge-clock.cpp:1069` drops non-ch16 CCs; role flips need ch16 CC116). The pool strips the sender, so a stray F8/FA/FB/FC from ANY client counts: F8 feeds ext-clock detection in every role and drives PLL/transport only in follower role (needs PMOR present + CC117 playing to elect follower). Guard: neuralgrid must never send realtime or ch16 (contract: only ch9/11/15, no clock, no SysEx) and its own `demiurge_clock` (neuralgrid runs one) must NOT be forwarded to PRIME: connect neuralgrid-in ONE WAY only (below). The daemon cannot filter by source.
- Clock to neuralgrid: `aconnect demiurge_clock:0 neuralgrid-in:0` (direct, NOT via the pool, so csound/Teensy/DUODECIMUS traffic never goes to neuralgrid). Check the port with `aconnect -l`.

## 6. rtpmidid (blocked)
Not packaged. neuralgrid is the AppleMIDI RESPONDER (UDP 5004/5005, Python inside neuralgrid-app), so something on PRIME must INVITE it. Options: (a) EMGOR/NEPTR allow building upstream rtpmidid (davidmoreno) on twink and installing the binary (I did not: brief said report); (b) a ~150 line AppleMIDI initiator on PRIME (can be added to this tree). Config prepared, unverified syntax: `rtpmidid/neuralgrid.ini` (invite 192.168.8.190:5004, ALSA name `neuralgrid-in`). Wiring after it is up (inbound only):
`aconnect neuralgrid-in:0 "Midi Through":0` and `aconnect demiurge_clock:0 neuralgrid-in:0`. Never `aconnect "Midi Through" neuralgrid-in`.
Presence: the engine rescans the seq graph on every client/port exit and every 2 s; neuralgrid = any client or port named *neuralgrid*, PMOR = USB vendor cafe card or a client named *pmor*. Present -> absent releases that source's notes/FX/FSR (tested).

## 7. Install (DONE by the builder 2026-11-26, files only) and the exact live.conf stanza (needs the go)
Built on twink (Pi 5, aarch64, `taskset -c 0-2`, -j2; an earlier first compile of the same tree was on gorcave before the host rule changed). Binary sha256 80f567e4c409...; rendered bit-identical on PRIME and twink.
Installed: `/opt/demiurge/bin/pmor-engine` (no previous file, so no .bak), `~/demiurge/stages/pmor_engine` (copy of the binary, newer than its stub) + `~/demiurge/stages/pmor_engine.cpp` (stub; the launcher treats a `.cpp` stage whose sibling binary is newer as built and runs the binary: do NOT touch/edit the stub afterwards), `~/demiurge/pmor_fxmap.tsv`, `~/demiurge/pmor_engine.conf` (all keys commented = defaults), `~/demiurge/pmor_rtpmidid.ini`, `~/.config/systemd/user/pmor-engine.service` (disabled, inactive). Source of the binary: `~/EMGOR/projects/PMOR/neptr_engine/bin/pmor-engine` (untracked).
To redo by hand: `sudo install -m 755 bin/pmor-engine /opt/demiurge/bin/pmor-engine; cp data/fxmap.tsv ~/demiurge/pmor_fxmap.tsv; sleep 1; install -m 755 /opt/demiurge/bin/pmor-engine ~/demiurge/stages/pmor_engine` (binary must stay newer than the .cpp).
live.conf: add a SECOND, parallel chain block (blocks run in parallel and all feed `out`; csound's block is untouched):
```
chain =
  ~/demiurge/stages/pmor_engine.cpp
```
Do not use the systemd unit (`systemd/pmor-engine.service`, installed disabled) at the same time: two `pmor_engine` JACK clients would collide. It exists as the stand-alone fallback only.

## 8. Activation (EMGOR's go + audio restart; NEPTR performs)
1. Apply HIT 1 and HIT 2 to the csound files (NEPTR; proposals above) BEFORE the restart.
2. Edit live.conf (stanza above). Restart per the usual NEPTR procedure (`sudo systemctl restart demiurge`).
3. Verify: `journalctl -u demiurge -n 50 | grep -i pmor`; `cat ~/.demiurge/logs/pmor_engine.log` (a stats line every 10 s: `cb= overrun= worst=% of budget xrun= midi_events= dropped_ev= pmor= ng=`); `aconnect -l | grep -A3 pmor_engine` (Midi Through both ways); `pw-link -l | grep pmor_engine` (out_0/out_1 into the sink).
4. First sound check by ear, PMOR hardware only (ch1-5). Then bring neuralgrid in (section 6) and check drums ch9 / synth ch11 / FX ch15.
5. CPU placement: default floats; to pin the MIDI thread set `cpu = N` in `~/demiurge/pmor_engine.conf`. Measure beside csound before choosing core 2 vs 3 (RAM bandwidth, not cores, is the risk: pmor_core's delay/reverb buffers add to csound's).
6. CDC (PMOR param sync + samples): set `cdc = auto` in the conf, restart the engine stage only after a first clean listen.

## 9. Rollback
Remove the added `chain =` block from live.conf and restart demiurge: the engine is gone and nothing else changed. Files: `rm ~/demiurge/stages/pmor_engine*` (stage), `sudo mv /opt/demiurge/bin/pmor-engine.bak-20261126 /opt/demiurge/bin/pmor-engine` if a previous binary existed. Revert HIT 1 / HIT 2 only if they caused a problem (they are no-ops for current senders).
