# pmor-engine on NEPTR: activation (written 2026-11-26)

Status: BUILT, TESTED OFFLINE, files installed, NOT in live.conf, NOT STARTED. Nothing below has been run against the live graph. Activation needs EMGOR's go and an audio restart (NEPTR asks).
UPDATE 2026-11-26 (later): the engine stage is now LIVE (EMGOR approved; live.conf parallel chain, stage = sh wrapper, section 10). Binary changes go to `bin/pmor-engine.next` and NEPTR swaps them in (section 11). rtpmidid is NOT in trixie: replaced by `netbridge/` (section 6), installed disabled, never started against the live pool.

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
- Engine side: it never transmits MIDI, so it cannot become a master. It follows Demiurge: tempo from ch16 CC120+CC121 (the 14-bit canonical wire demiurge_clock broadcasts), FC releases held notes. NEXT BINARY (`bin/pmor-engine.next`, not live yet): grid PHASE LOCK (`src/clock_lock.h`, conf `clock_lock = on`, `clock_lead_ms`): F8 count + F2 SPP + FA/FB/FC taken ONLY from the `demiurge_clock` seq client (port `clock` subscribed straight to it, rescanned every 2 s; realtime that arrives through the pool is ignored when the lock is on). It is a port of PMOR's own follower (one-way-delay phase estimator, cold snap then err/4 slew, FA/FB re-anchor at the stamp, mid-run SPP applied at the next tick, join without Start picks the nearest tick). Offline measurement vs the real pmor_core clock, 124 BPM stream, engine started at 120: phase error |mean| 89 us clean / 105 us with 0.5 ms late-only jitter / 389 us with 1 ms jitter / 284 us with bunching (p99 191 / 391 / 2260 / 2066 us), tempo within 0.12 BPM, join without Start 119 us; FA lands on step 0, SPP 8 + Continue on step 8, mid-run SPP 3 on step 3, Continue without SPP at the stop position. NOT verified against the live demiurge_clock (the wall-clock to sample stamp path in `EngineCore::clockIn` is only exercised live): watch the `lock=on ... ferr_us=mean/p99/max` line in the engine log; `clock_lead_ms` is by ear. `follow_clock = off` disables the lock and tempo follow.
- demiurge_clock side: it reads only ch16 CCs + realtime from the pool; ch9-15 can never touch it (`demiurge-clock.cpp:1069` drops non-ch16 CCs; role flips need ch16 CC116). The pool strips the sender, so a stray F8/FA/FB/FC from ANY client counts: F8 feeds ext-clock detection in every role and drives PLL/transport only in follower role (needs PMOR present + CC117 playing to elect follower). Guard: neuralgrid must never send realtime or ch16 (contract: only ch9/11/15, no clock, no SysEx) and its own `demiurge_clock` (neuralgrid runs one) must NOT be forwarded to PRIME: connect neuralgrid-in ONE WAY only (below). The daemon cannot filter by source.
- Clock to neuralgrid: `aconnect demiurge_clock:0 neuralgrid-in:0` (direct, NOT via the pool, so csound/Teensy/DUODECIMUS traffic never goes to neuralgrid). Check the port with `aconnect -l`.

## 6. neuralgrid link: `netbridge/` (replaces rtpmidid; built 2026-11-26, DISABLED, NOT STARTED)
`netbridge/bridge.py` (+ `initiator.py` AppleMIDI INITIATOR around neuralgrid's own `netmidi.py`, copied unmodified with its origin credited). User unit `neptr-netbridge.service` is installed in `~/.config/systemd/user/`, disabled and inactive; config `~/demiurge/netbridge.conf` (defaults; copy of `netbridge/netbridge.conf`); venv `netbridge/venv` (alsa-midi 1.0.4; gitignored).
- Peer: `192.168.8.190:5004` first, `100.85.249.105:5004` second, per cycle; backoff 2 s doubling to 10 s between failed cycles, one IN per peer per step (cannot flood); CK sync every 2 s (conf `ck_interval`), 6 s of silence (3 intervals, measured from the last answer) or a BY = down, new IN 0.2 s later (2026-11-26 audit: was 12 s + 2 s); an IN refresh every 30 s so a restarted neuralgrid re-adds us. neuralgrid's responder sends MIDI to `<our ip>:5005`, so keep `local_port = 5004`.
- ALSA: seq client `neuralgrid-in` port 0 -> `Midi Through` (the shared pool). Inbound filter: only ch9/ch11/ch15 channel messages (+CC123 on them); clock/realtime/F2/SysEx/other channels dropped. Outbound: demiurge_clock's F8 FA FB FC F2 only, subscribed directly to the client (events from any other client on that port are rejected). `share_pool = off` (default): see `netbridge/POOL_SHARING.md` for the design neuralgrid mirrors.
- Test: `netbridge/venv/bin/python netbridge/test_netbridge.py` = 28/28 (loopback responder on 127.0.0.1, private seq clients nbt_*, never the live pool): invite/sync, BY and peer-drop re-invite (<= 8 IN in 4 s while the peer is gone), 22 inbound filter cases + order, clock out, rejection of non-clock F8, share off/on, loop guard.
- Wiring done by the bridge itself at start; the engine sees the client as `neuralgrid-in` (name match) and tracks presence.
- ACTIVATE (EMGOR's go; needs the neuralgrid side up): `systemctl --user start neptr-netbridge` then check `journalctl --user -u neptr-netbridge -n 20` ("connected to 192.168.8.190:5004"), `aconnect -l | grep -A3 neuralgrid-in`. Boot-enable only after a clean first session: `systemctl --user enable neptr-netbridge`.
- ROLLBACK: `systemctl --user disable --now neptr-netbridge` (the client vanishes; the engine releases neuralgrid's notes/FX on the next presence scan). Nothing else was changed.
- neuralgrid side note: its responder's `on_midi` is unset in `NetworkMidiServer`, so clock sent to it is accepted and ignored until neuralgrid consumes it.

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

## 9b. REV gate (next binary; conf `rev_gate = on`, default on in `run`, off in offline/golden paths)
neuralgrid slot 26 = FX id 4 = PMOR FX bank 1 pad REV. Firmware/pmor_core: REV replays the capture ring (the last beat up to the last 16th); the ring fills only while REV is NOT held. REV pressed with a silent last beat renders pure silence on the PMOR hardware as well (`fx_v2.cpp`, tests/test_fxmidi note); it only seemed broken because nothing had just played. The engine now passes such a press DRY (the FX_ON is not forwarded, the release is harmless). REV with audio in the last beat is bit-identical to the core (tested). Window = the same `step_ms*192` samples the core reads, judged from the engine's own output peaks (-80 dBFS). `rev_gated=N` in the log counts passes. Behavioural difference from the hardware, on purpose: hardware gives silence in that case.

## 9c. State persistence (next binary; conf `state`, default `~/demiurge/state/pmor_engine_state.json`)
Remembers neuralgrid's ch15 slot latches, macros CC112-115, CC64 and the last value of every HE_PARAM (synth algo from PC ch11, engine/OSC/CDC params). Writer thread, <= 1 write per 2 s, tmp+fsync+atomic rename, never the audio thread; restored before the first callback. Anything arriving later (neuralgrid's full resend, PMOR's CDC sync) overwrites; PMOR hardware state (ch5 holds) is never remembered and the host never pushes remembered params to PMOR. Tested: restarted process renders bit-identical next blocks, truncated/out-of-range files refused. CAVEAT: neuralgrid's resend of "CC127 per latched slot" does not turn OFF a slot that the file remembers as latched; neuralgrid should send CC0 for unlatched slots on connect (or delete the file) or a stale latch survives until it toggles that slot. `state = off` disables.

## 9. Rollback
Remove the added `chain =` block from live.conf and restart demiurge: the engine is gone and nothing else changed. Files: `rm ~/demiurge/stages/pmor_engine*` (stage), `sudo mv /opt/demiurge/bin/pmor-engine.bak-20261126 /opt/demiurge/bin/pmor-engine` if a previous binary existed. Revert HIT 1 / HIT 2 only if they caused a problem (they are no-ops for current senders).

## 10. LIVE STATE (2026-11-26, EMGOR approved; done by NEPTR/coordinator, recorded here)
live.conf has a parallel chain `~/demiurge/stages/pmor_engine.cpp`. The launcher execs the stage file with NO arguments, so `~/demiurge/stages/pmor_engine` is a 3-line sh wrapper (copy: `stage/pmor_engine.sh`): `exec /opt/demiurge/bin/pmor-engine run "$@"`. The next binary also defaults to `run` with no arguments (the wrapper stays valid). Measured live by NEPTR: cb ok, worst 1.4 % of budget, 0 xrun, 34 us/cycle. Never overwrite `/opt/demiurge/bin/pmor-engine` or `~/demiurge/stages/pmor_engine*` from a build.
PMOR presence (`pmor=1` with no PMOR plugged in) was the engine's own client name `pmor_engine` and the clock relay `pmor-relay-in` matching a `*pmor*` rule: the next binary detects PMOR by USB vendor cafe only. The launcher also wires `pmor_engine:0 -> Midi Through`; the engine never transmits (checked in check.sh: no seq output calls in src/).

## 11. Swapping in the next binary (NEPTR; restart needs EMGOR's go)
`bin/pmor-engine.next` (untracked, sha256 in STATUS.md) contains REV gate, clock lock, state persistence, PMOR presence fix, default `run`. Swap = `sudo install -m 755 bin/pmor-engine.next /opt/demiurge/bin/pmor-engine` (keep the old as `.bak-<date>` first) then the usual engine restart. Conf keys are all optional (`rev_gate`, `clock_lock`, `clock_lead_ms`, `state`); an empty conf = the defaults. Verify in `~/.demiurge/logs/pmor_engine.log`: `pmor=0` without PMOR, `lock=on running=1 ferr_us=<~100-400>/..`, `state_writes` > 0 after the first neuralgrid message, `state restored from` at the start of the second run. Rollback: put the `.bak` binary back and restart.

## 12. PMOR body + neuralgrid on one engine (2026-11-26)
See `PMOR_BODY.md` (control map, gaps, conflict rules, questions). `bin/pmor-engine.next` now also has BodySync (TEMPO/JOIN/guard), cross-source coalescing, FSR max, PMOR-gone perform reset, burst budgets, `cdc = auto` default, BPM param drop, CLKLEAD. New conf keys `coalesce_ms`, `body_sync`.


## 13. neuralgrid is the clock MASTER while its PMOR mode is on; no session = engine OFF (EMGOR 2026-12-07)
EMGOR: "the looper is fucking up the pmor drums ... pmor drums needs to be master like bpm changes it but looper adapts ... if neuralgrid is not detected then digital pmor is just off".
**Root cause.** The grid's drums are timed by its own clock; PRIME's looper locks to hardware PMOR only: `pmor-clock-relay`'s tempo meter opens a port named OpGorator/Daisy/PMOR (none here) and only sends `/clk/bpm` + `/clk/beat` (what `gkLpB` and the LOOP RE-LOCK in midi_handler.orc consume) for that device, the netbridge dropped every F8/FA/FC from the session, and demiurge_clock stayed master (clock.log `role=master`). So grid drums ran on the grid's BPM, the looper on PRIME's: drift, and a BPM change on the grid moved nothing here. (Engine log earlier that day: `lock=on running=0 bpm=119.37 dem_running=0`.)
**Wire (one mechanism, the hardware-PMOR one).** neuralgrid sends FA at PMOR-mode start (bar 1), 24 ppqn F8, FC on leave. `neptr-netbridge` ClockGate (netbridge/bridge.py) elects the session master and emits on port 2 `clock` of client `neuralgrid-in` (NOT the pool: the pool strips the sender, so a pool F8 is indistinguishable from hardware PMOR / our own echo and pmor-clock-relay would forward it to hardware PMOR as a second clock):
- claim: FA (at once) or 12 F8 in a row with gaps < 0.25 s (joined mid-song). Emits ch16 CC116=1 (exactly what hardware PMOR / `demiurge-sync` use: demiurge_clock becomes FOLLOWER), then the byte. While master it forwards F8/FA/FC and refreshes CC116=1 every 2 s (a restarted daemon hears it again).
- release: FC (forwarded, then CC116=2); F8 silence > 1 s, or link loss (CC116=2 only). demiurge_clock then reclaims master and re-seeds its own tempo; its own 5 s follower-reclaim stays as the backstop.
- the port is subscribed directly to demiurge_clock:`in` (the daemon is NOT changed: its follower path = PLL on F8 + FA/FC transport, exactly the PMOR-master path) and by `pmor-clock-relay` (`ng_thread`, `neuralgrid-in:clock`) which runs a second TempoMeter in `fit_only` mode (no PMOR tempo number: the tick fit is the tempo) and sends the same `/clk/bpm`, `/clk/beat`, `/clk/bar` to csound. Hardware PMOR master is untouched; while the grid is master the hardware OSC is suppressed (one source at a time).
- the looper therefore needs no change: `gkClkExtLive` follows `/clk/bpm`, the LOOP RE-LOCK follows `/clk/beat` (bar-locked to the grid's FA = bar 1). pmor-engine's `clock_lock` follows demiurge_clock's re-emitted F8/FA as it always did.
- loop guard: while the grid is master PRIME's own clock is NOT sent to it (it ignores it anyway); a claim that dies of silence within 5 s counts as a reflection of our own stream and locks claims out for 10 s.
- election rule in one line: the grid is master iff ClockGate holds the claim (FA or a 12-tick run, not locked out) and F8 keep arriving < 1 s apart; everything downstream keys on the bridge's CC116/`clock` port, so nothing needs to know the sender.
**Engine OFF gate.** `neptr-netbridge` creates the seq port `neuralgrid-link` on `neuralgrid-in` only while the AppleMIDI session is UP and removes it on loss (the client stays in the graph, so the old client-name presence could not see a lost link). `pmor-engine` (conf `ng_gate = on`, default) treats that port as "neuralgrid present": without it the router drops every pool message, the clock lock and the PMOR-body TEMPO/JOIN are not fed, the callback renders `off_tail_ms` (4000) so tails decay, then outputs exact zeros and does no DSP (~0.0x us per callback), only HE_PARAM keep being applied (state file, web UI, CDC). It never transmits MIDI, so there is no transport claim to release beyond the above. The session returning re-opens it by itself (presence scan on PORT_START, <= 2 s). Boot: starts OFF. `ng_gate = off` restores always-on. Log: `gate=on active=0 asleep=1` in the 10 s status line; web status `ng` now means "session live".
**Not covered.** Hardware PMOR plugged in AND the grid master at the same time: both clock sources would feed the daemon (undefined); EMGOR's rule is one master. Tempo number: the grid sends none, so the daemon uses its PLL and the relay the tick fit (about 3 s to follow a BPM step, 4 beats from cold); Wi-Fi jitter on the session decides how good that is, measure it live.

## 9c. TIME WARP + grid-locked stutter (2026-12-07, next binary)
- ch15 CC116 (64 normal, 32 HALF, 96 DBL, 0 REV; deduped, resent on FA) -> EX_WARP. Sampler voices (pmor_core sampler.cpp, `samplerSetWarp`): a side read head per voice, real backwards/half/double read; the voice itself keeps advancing as the shadow so release lands exactly on it (7 ms crossfades). A hit that starts under REV plays from the sample's end. Drum hits that START under REV use the pad's own REVERSE mode (`g_drums_warp_rev`, drums.cpp XOR) - drums are synthesised, there is no playhead to run backwards. While warp is off-normal the output tape-shifter HALF/DBL pads are suppressed so rates do not stack. Defaults (warp 1) are bit-identical: goldens unchanged.
- Stutter (post_fx.h): the engine-owned stutter/LOOP now arms from the core clock grid (abs16, next_step_whole/frac), not the CC arrival. Starts on the first sample of the next cell boundary (ST4 = beat, ST8 = 8th, ST16 = 16th, ST32 = 32nd), loops the slice that ENDED on that boundary, re-locks to the cell edge every cell. A press 1 sample..min(30 ms, half a cell) after a boundary snaps back to it (ring slice, phase advanced). Release = 5 ms fade. Engage fade 1.5 ms. Tests: test_stutter_grid (168 presses), test_warp, router CC116 cases.
- Swing: beat boundaries assumed swing-free (the core publishes beats on even steps); with swing > 0 the 16th grid inside a beat is approximate.
