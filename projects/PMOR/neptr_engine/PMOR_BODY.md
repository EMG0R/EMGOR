# PMOR body + neuralgrid driving one pmor-engine (2026-11-26)

Status: built and tested offline (twink, `check.sh` ALL PASS, `test_body` 97/97, goldens bit-exact). In `bin/pmor-engine.next` (sha256 7303384c457f...), NOT swapped in, nothing run against real PMOR / real neuralgrid / the live graph.
Goal (EMGOR): PMOR's physical body drives the engine 1:1 like the Max device (PMOR speakers muted, STUDIO), neuralgrid drives the same engine at the same time.

## 1. What PMOR sends in STUDIO (docs/PROTOCOL.md 7, 15) and who handles it
| PMOR output | engine (Router / CDC) |
|---|---|
| ch1 notes 36+pad | drum pad (HE_DRUM) |
| ch2 notes (resolved pitch) + 14-bit bend | synth voice at exact Hz; bend = key microtuning |
| ch3 notes 36+slot | sampler |
| ch4 CC1-6 sensors (FSR, lidar, accel XY, joy XY), CC7 fader ignored, CC110-113 seed | g.* sensors; reseed on 113; fader via exact P push |
| ch5 CC id = effective FX engage (hold or PMOR loop or MIDI-in) | FX on/off, refcounted with neuralgrid |
| ch6 CC1 amount, 2 tilt, 3+35 octave, 4 env, 8-11 throws, 12 engine, 16-39 bank floors/mix | pmorhc applyFxCc |
| CDC `P id v`, `PATCH_CHANGED`, resync, `SEQ_CHANGED` (ignored: engine generates nothing) | HE_PARAM; patch pull; samples via pmor_cache + pmor_slotsync |
| clock | none in STUDIO (firmware: role pinned follower, `tick_on = !s_studio`, ch16 ignored) |
| host -> PMOR | HELLO STUDIO, PING, TEMPO, JOIN. Never SET_PARAM from remembered state. |
Everything the Max device reacts to is reached by the same code (`pmor_hostctl.h` decode/apply, `pmor_host.h` Client, `pmor_cache.h`, `pmor_slotsync.h`, `pmor_slotload.h`, verbatim).

## 2. Gaps found vs the Max device, and status
| # | gap | status |
|---|---|---|
| G1 | TEMPO never sent (only via OSC) | closed: Demiurge wire -> `TEMPO` (BodySync) |
| G2 | JOIN when PMOR connects while Demiurge plays (PMOR stays running=0) | closed: JOIN at a 16th, joinPrep one 16th before; CdcHost eventfd wake (a bare 10 ms poll could miss the half-tick window) |
| G3 | PMOR BPM P-push/resync value would call clockSetBpm and fight the grid lock | closed: dropped while follow_clock on |
| G4 | PMOR CLKLEAD had no effect on the engine grid | closed: added to clock_lead_ms |
| G5 | ch6 perform state (tilt, octave, env, throws, engine, FSR amount) stayed latched after unplug | closed: EX_PERFRESET to boot defaults |
| G6 | ch6 CC1 and neuralgrid CC64 both wrote fx.ext_fsr; when neuralgrid let go it zeroed PMOR's | closed: amount = max of both |
| G7 | patch load = 1853 params + 16 sample slots applied in one block: measured 2.75 ms block (budget 1.33) = xrun on every patch load | closed: 128 params + 1 slot per block; worst block 276 us, burst drained in 21 ms. Queue 2048 -> 8192 |
| G8 | `cdc` default off: PMOR neither muted nor synced | default now `auto` (`cdc = off` to leave PMOR alone) |
| G9 | no STATUS visibility / clock-mode guard | closed: log line every 10 s, warning if policy MASTER/INTERNAL in a session |
| G10 | port finder: any cafe device | closed: if several, prefer ones naming themselves PMOR/Pocket/OpGorator |
| G11 | same pad/note struck by both controllers | closed: rule C3 |
Not closed (editor functions, not body control): pool delete/recycle, preset apply/save, ASSIGN_SAMPLE, STORE_RETRY, AUDITION have no engine entry (OSC has param/tempo/join/drum only); belongs to NEPTR menu 22. Perform CCs have no baseline at session arm (same as Max): engine starts at defaults until PMOR's control moves.

## 3. Conflicts and the rule chosen
- C1 Clock. Demiurge is the only master. The engine has no seq output call (grep-gated), so it cannot be one. PMOR in STUDIO is a silent follower IF its clock mode is AUTO/FOLLOW; the host never writes CLOCKMODE (persisted PMOR setting) and never writes CC116 (demiurge-sync only). BodySync warns on MASTER/INTERNAL. PMOR BPM is never taken (G3). Demiurge sends no SPP: JOIN position = 16ths since the last Start/Continue it sent; if the engine started mid-song, transport is unknown and nothing is joined.
- C2 Precedence. Last writer wins on shared params. Synth algo: PMOR knob and neuralgrid PC both write ALGO; a PMOR patch load replaces it (PMOR's decision), neuralgrid's next PC takes it back. FX engage is never written by the param dump, so a PMOR patch load does not drop neuralgrid latches. neuralgrid changes are engine-local and never pushed to PMOR. State file: restored first, anything arriving later overwrites; PMOR hardware state is never remembered.
- C3 Double trigger. PMOR's sequencer and neuralgrid's both play the same 16 drum pads and one synth voice set (the engine's own sequencer is off). Same pad or same synth note from different sources within `coalesce_ms` (8) = one hit; same-source repeats never touched; synth note stays held until both release. Bank 1 FX: ch5 hold OR ch15 latch, one engage, off when the last holder lets go (as PMOR).
- C4 FSR amount = max(PMOR ch6 CC1, neuralgrid CC64/macros). Raw sensors CC1 (g.fsr) are maxed by the core already.
- C5 Hot-plug. Either source vanishing releases its notes/FX and (PMOR) resets perform state; the other keeps playing. 4000-block random stress with both coming and going ends silent, finite, 0 queue drops. Synth voices (16 tags) and the pad bend are shared: neuralgrid notes inherit PMOR's microtonal bend.
- C6 USB. PMOR matched by VID cafe (+name if ambiguous), flock, never the Teensy (16c0, decoy test). Residual: `demiurge_io` fallback `resolve_port` picks the lowest ttyACM not named Bela/DUODECIMUS when no Teensy by-id exists, i.e. PMOR's CDC if the body is unplugged. Proposal for the NEPTR owner (not applied, /opt is not mine): add "Pocket_OpGorator" and "EMGOR_SYNTH_Pocket" to `_NOT_BODY` in `/opt/demiurge/src/demiurge-io/demiurge_io/sources/teensy.py`.
- C7 Firmware proposals (not built, not flashed): (a) PMOR claims clock master after a 2.5 s boot-listen and HELLO answers `booting=1` during slow storage boot, so a hot-plug can put PMOR on the pool as master for seconds before STUDIO; suggest: a host HELLO (even booting) suppresses the master claim. (b) CLOCKMODE honoured only in STANDALONE/NEPTR; STUDIO always follower.

## 4. Tests (neptr_engine/tests/test_body.cpp, in check.sh)
97 checks: coalescing (13), perf reset, FSR max, BPM/CLKLEAD, algo/patch/latch precedence, 4000-block two-source stress with plug/unplug, BodySync (TEMPO dedup, JOIN conditions/position/retry, guard), burst timing, and against pmor_sim_pty over a pty: TEMPO reaches PMOR, JOIN spp16=1 left in <1 ms, PMOR BPM 99 ignored, knob edit arrives and is not echoed, remembered state replaced by PMOR's with 0 SET_PARAM through connect/patch load/unplug/replug, Teensy decoy untouched. Goldens (217 + 80) bit-exact.

## 5. Unverified
Real PMOR over CDC on this Pi; JOIN against the real relay path (does PMOR receive F8 from the relay in STUDIO: check `rx=` in STATUS); wall-clock stamp path; burst timing under csound load; real neuralgrid.

## QUESTIONS FOR EMGOR
1. Swap `pmor-engine.next` in? It defaults `cdc = auto`: plugging PMOR mutes its speakers and the engine plays it. Recommend yes (that is the ask); `cdc = off` in the conf reverts per box.
2. When PMOR's patch load changes the synth algo, should neuralgrid's last PC win instead? Recommend no: patch load is an explicit act on PMOR; neuralgrid re-sends PC on its next pattern.
3. Same pad from both controllers within 8 ms collapses to one hit. Recommend keep; set `coalesce_ms = 0` if you want them to stack.
4. If PMOR's clock mode is MASTER/INTERNAL, warn only (current) or let the host set AUTO via EDIT? Recommend warn only; set it once on the device, it persists.
5. OK to send the PMOR firmware proposal C7(a) and the demiurge_io name exclusion C6 to their owners?
