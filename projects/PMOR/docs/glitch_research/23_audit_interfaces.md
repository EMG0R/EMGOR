# 23 — Interface audit for a generative glitch performance system

Audit date 2026-12-10. Read-only. Sources: neuralgrid Pi live tree `~/neuralGrid/septagraph/py/septagraph/pi/` (the running `neuralgrid-app`), `~/ng1/`, repo `EMGOR/projects/NEURALGRID`, `neptr_engine/src/ng_router.h`, `netbridge/bridge.py`, `~/NEPTR_phase4/csound`, `~/demiurge/live.conf` + `graph.conf`.

Caveat on sources: `NEURALGRID/HANDOFF.md` is dated 2026-09-03 and describes the Sept hardware state and the old Septagraph plan. The running behaviour is in the Pi's `septagraph/pi/*.py` and `~/neuralGrid/docs/PMOR_REMOTE.md`. Where they disagree, this file follows the Pi code. Nothing here was run or measured; live-state facts are marked.

---

## 1. NEURALGRID

### 1.1 Physical controls (as built, from HANDOFF + code)

| Control | Count | Detail |
|---|---|---|
| Pads | 8x8 = 64 | NeoTrellis, 4x 4x4 boards (I2C 0x2E-0x31). **Each pad is RGB-addressable** (`leds.py`, whole frames pushed from the Pi, ~20 fps LED loop, gamma 2.2, brightness 120). Press/release edges only: **no pad velocity or pressure in hardware**. |
| FSR | 4 | ADC channels 4-7. Force = deviation from a per-sensor tracked rest level (`FSR_REST` 2702/1952/0/341, deadband 150, range 1500 counts). |
| Softpot ribbons | 4 | ADC 0-3, 3.3 V supply, 82-100k pulldowns. hw channels sit at rot-0 W,S,N,E; `orientation.py` maps to logical top/bottom/right/left (PMOR code: SP_TOP 0, BOTTOM 1, RIGHT 2, LEFT 3). Touch threshold gating via `SoftpotHold`. |
| Lidar VL53L1X | 4 | N,S,E,W, 20 fps, range clamp 55-350 mm in `blank.py` (HW range to ~2 m). |
| Other | - | Nothing else on the grid: no encoders, no IMU, no audio input, no screen. Orientation is a software rotate gesture (hold two corners 0.8 s). A **monome serialosc shim** and a **generic OSC mode** expose the same sensors. A local OCTANOID USB-MIDI tee also exists. |

Sensor stream rates: analog (softpots+FSR) ~42 fps (I2C 400 kHz), lidar 20 fps, keys event-driven. Every value a mode sees is therefore a 24 ms / 50 ms sampled stream, not audio-rate.

### 1.2 Menu: the four-corner menu

Hold all four corners 0.6 s (`menu.CornerWatch`, clock from the last corner). The grid shows one lit pad per destination (`menu.MENU_SLOTS`, 2026-11-09/12-07):

| Pad (x,y) | Mode | Colour |
|---|---|---|
| (0,0) top-left | `direct_lab` (Machine Lab) | amber. **Never use: sends to 192.168.0.103.** |
| (1,0) | `ng1` (NG1 speech) | violet |
| (6,0) | `new` (empty slot: dark field, pad lights while held, **no MIDI/OSC**) | white |
| (7,0) top-right | `blank` (plain MIDI controller, the boot default) | light blue |
| (0,7) bottom-left | `pmor` (PMOR remote) | cyan-blue |
| (7,7) bottom-right | `octanoid` (8-arm sequencer) | violet |

Archived from the menu but still registered (web UI reachable): `osc`, `modulettes`, `encoder` (7-axis dimensional encoder, :8770), `monome`. `app_state.json` on disk says `"mode": "ng1"` (last saved; boot mode is `blank` per app.py comment: needs a check, see section 5).

PMOR sub-modes: DRUMS / SYNTH / FX. Corner hold 1.2 s switches: TL = DRUMS, TR = SYNTH, BR = FX; BL free. A corner is also a normal pad (tap acts at once, a 1.2 s hold undoes the tap and switches). Two corners down = rotate/menu chord, taps undone.

### 1.3 What each mode emits

**RTP-MIDI is the only musical wire to NEPTR.** `netmidi.NetworkMidiServer` (AppleMIDI responder, UDP 5004/5005). PRIME's `neptr-netbridge` is the initiator; it invites `169.254.99.3:5004` (Ethernet only, per `netbridge.conf` 2026-12-07).

**PMOR mode** (all through `GuardedMidi`: only channels 9, 11, 12, 15 (1-based); no SysEx; no CC120-127 except CC123; clock bytes only via the dedicated `realtime()` and only when master):

| Gesture | Message |
|---|---|
| DRUMS pattern step plays | note-on ch9, note 36+pad (pad = 0,2,10,8 for PERC,HAT,SNARE,KICK -> notes 36, 38, 46, 44), vel 100 (`drum_vel` setting, per voice) |
| Voice routed to OCTANOID (`oct_drums`, default [1] = HAT) | not sent to PRIME; each hit = one random arm, ch12 note 36+arm (never same arm twice) |
| SYNTH pattern step | note-on/off ch11, Lydian C 60,62,64,66,67,69,71,72 + transpose (+-12), vel 100 |
| SYNTH bottom softpot | Program Change ch11, 0-7 (engine algorithm: THIEF FM WAVE PLUCK SUPER CZ FOLD ADD) |
| SYNTH left softpot | transpose -12..+12 (grid side only, no wire message) |
| SYNTH right softpot | probability (**disabled**: `GENERATIVE = False`, 2026-12-07) |
| FX pad held (slot = y*8+x, 0-63) | ch15 CC(slot) = 127 on press, 0 on release. Momentary. |
| FX pads REV (slot 26), HALF (34), DBL (35) | no FX CC. Re-times the grid's own steps and sends **ch15 CC116**: 0 REV, 32 HALF, 96 DBL, 64 on release (resent on every FA) |
| FX mode, FSR (max of 4) | ch15 CC64 = force 0-127; a touched softpot overrides (any of the four) |
| DRUMS mode softpots (macros, 64 = neutral, send while touched, 64 on lift) | ch15 CC112 top (stutter), CC113 left (slow->chorus), CC114 right (crush->dist), CC115 bottom (speed). From code CC_DRUM_FX over logical idx top=0, bottom=1, right=2, left=3; matches PMOR_REMOTE.md. |
| Clock (master only, `is_master()`: mode active and `clock_master` true, default true) | F8 24 ppqn, FA at start, FC on leaving; RTP stamps = scheduled tick time |
| Tempo | ch16 CC118 (MSB) + CC119 (LSB) = 14-bit BPM x10: **grid RECEIVES this from NEPTR's BPM menu** (`CC_BPM_MSB/LSB`, handled in `on_midi`); it does not originate tempo while master. `midi.tempo()` is the helper that writes it. |
| Connect/enter | all 64 FX slots sent 0, macros 64, last Program Change resent |

The pattern is **one page, 16 sixteenths**: drums 4 voices x 2 rows x 8 columns; synth 8 degrees x 8 columns (loops twice per bar). State persisted at `~/.neuralgrid/pmor_pattern.json` and `pmor_state.json` (bpm 108, clock_master true, oct_drums [1], prob_default 0.2 on disk).

**OCTANOID mode** (`octanoid_mode.OctanoidMode(PmorMode)`): ch12 note-on 36-43 (arm 1-8), vel = bottom softpot 1-127. SEQ = 8 arms x 8 sixteenth columns; MANUAL (any corner 1.2 s hold) = pad strikes row arm at once. `CLOCK_OUT = False`: it follows the PMOR clock (never a second master). Also tees to a local USB OCTANOID.

**BLANK mode** (boot default; plain controller, ch2 / 0-based 1, also pool-bound over RTP-MIDI):
- Pad (x,y): note 36 + y*8 + x, vel = 64 + 63*max(FSR force) at press (so the FSRs give pad velocity), note-off on release. Pads are 36..99.
- Softpots: CC1-4 (value = raw/4095); FSR: CC16-19; Lidar: CC40-43 (55 mm = 0, 350 mm = 127, inverted from the usual near=127? code: near=0 at 55, far=127 at 350; comment says "Near = 127" but `lidar_value` returns (mm-55)/(295), so NEAR = 0, FAR = 127; the comment is stale); channel aftertouch = hardest FSR.
- Mirrors every message as OSC under `/neuralgrid/blank/{pad,ribbon,force,aftertouch,lidar}` to registered peers (`osc.py`; static peers file `osc_targets.json` is `[]`; routes file lists twink_neptr 169.254.99.2 first).
- **Collision risk:** ch2 CC1-4/16-19/40-43 pass through Csound's channel-agnostic CC handlers (kCh filter only excludes 4,5,6,7,9,11,15); CC40-51 are VOCAL page on ch16 only, but ch2 CC110/111 style handlers are channel-agnostic. Blank mode lidar CCs were moved to 40-43 (2026-11-09) to avoid NEPTR's CC20-36/60-79.

**NG1 mode:** no MIDI. Gesture recognizer (`~/ng1/ng1_run.py`) -> OSC `/neptr/speak ,sfi word conf pad` to 169.254.99.2:9000; NEPTR -> grid `/ng1/spoke` on :9001. Controlled by `~/ng1/runtime.json` (threshold, refractory_ms, model, gate, speak). Note NEPTR's side (parks Csound in "ng1" mode) is NOT the live configuration while the instrument runs the main chain.

**NEW mode:** nothing. Free slot.

**DIRECT_LAB:** Machine Lab OSC to 192.168.0.103:8001. Off limits for this project.

**Generic MIDI mode** (`modes.MidiMode`, not in the menu): note/CC per N,S,E,W softpot CC1-4, lidar CC74, FSR note-ons (36/38/42/46) with optional aftertouch, own `Sequencer` (4 tracks x 8 steps). Reachable from the web UI only.

### 1.4 Where does it sequence?

Yes. **neuralgrid is the step sequencer for PMOR and OCTANOID** (`pmor_mode.PmorMode._run`, thread `pmor-clock`, 1 ms-class wake, absolute-time accumulation). PRIME's pmor-engine is a pure renderer (notes in, audio out). A second, separate `sequencer.Sequencer` (4 tracks x 8 steps, swing, 40-240 BPM) belongs to `MidiMode`/`DirectLabMode`.

Sequencer FX: while REV/HALF/DBL is held, the grid re-times its **own steps** (rate -1, 0.5, 2) around a shadow clock and snaps back to the true position on release. Probability field exists but generative fill is off.

### 1.5 Clock role

- PMOR mode active and `clock_master` true (default): **grid is master**. Sends FA on start, F8 at 24 ppqn with RTP timestamps = scheduled tick time (`midi.stamp(nxt)`), FC on leaving PMOR. Incoming clock ignored. BPM source of truth is NEPTR's BPM menu: PRIME sends ch16 CC118/119 on menu change and on session up; the grid applies it (`CC_BPM_*`).
- OCTANOID mode: follower only (`CLOCK_OUT = False`).
- Without a PMOR/OCTANOID session the grid is silent on clock and runs an internal tempo after 2 s of no incoming clock (`ClockFollower`, internal fallback).
- PRIME side: `neptr-netbridge` ClockGate admits F8/FA/FC from the session only on port `neuralgrid-in:clock` straight to `demiurge_clock` (never into the pool; pool strips sender and would double with PMOR hardware). While the grid is master PRIME's own clock is not sent back (loop guard). Jitter de-buffer re-times only the clock from the RTP stamps (`playout_ms` auto, cap 120 on disk conf).

### 1.6 Latency path (grid -> sound)

pad/FSR/lidar -> ESP32 (I2C poll, 400 kHz) -> USB CDC serial (CP2102, COBS+CRC16) -> Pi 5 `LidarGridLink` reader thread -> `active_mode.on_key/on_analog` -> `GuardedMidi` -> RTP-MIDI UDP over direct Ethernet (169.254.99.3 -> .2, ~0.4 ms per `osc.py` comment; WiFi 4-80 ms; peers priority list wired-first) -> `neptr-netbridge` (Python, ALSA seq `neuralgrid-in`) -> pool `Midi Through 14:0` -> pmor-engine `Router.in` -> JACK/PipeWire `pmor_engine:out_0/1` -> `csound6:input3/4` -> mixer PMOR strip -> output. Notes and CCs pass on arrival; **only clock and, if `jitter_drums = on`, ch9 are held for `playout_ms`**. Disk conf has `jitter_drums = off` (ch9 not delayed; the netbridge.conf in the repo has it off, the bridge DEFAULTS has it on: confirm against `~/demiurge/netbridge.conf`).

Known per-stage numbers: analog stream period ~24 ms (42 fps), lidar 50 ms, FSR onset fires on the first sample crossing (no peak-wait). Audio quantum 256 @ 48 kHz = 5.3 ms, csound KSMPS 128. **No end-to-end pad-to-audio measurement exists in these sources**; the grid key path was never timed with a scope. Treat key latency as: serial + Python (a few ms, unmeasured) + ~0.4-1 ms wire + bridge Python + 5.3 ms quantum.

---

## 2. PMOR-ENGINE input map (`ng_router.h`)

Input is **one merged stream: the shared pool (Midi Through 14:0)**, partitioned by channel (sender is stripped). Presence gate: the engine is OFF (every message dropped at the door) without the `neuralgrid-link` seq port (exists only while the AppleMIDI session is up; held 8 s after a drop).

| Channel (1-based) | Source | Accepted |
|---|---|---|
| 1 | PMOR hardware | drum notes 36+pad (note-on only; CCs ignored: Teensy body owns ch1 CCs) |
| 2 | PMOR hardware | synth notes + pitch bend |
| 3 | PMOR hardware | sampler notes |
| 4 | PMOR hardware | CC1-6 sensors; **CC110-113 = 28-bit seed** (applied on 113) |
| 5 | PMOR hardware | CC id = FX engage (>= 64 = on) |
| 6 | PMOR hardware | FX/perform CCs |
| 7, 8, 10, 12, 13, 14 | - | ignored (counted) |
| **9** | neuralgrid drums | note-on 36-51 -> drum pad (note - 36), vel/127; note-off ignored; CC123/120 releases channel |
| **11** | neuralgrid synth | note-on/off -> synth voice (`octProb` default 0: octave shift already applied grid side); **Program Change 0-7 = synth algorithm** |
| **15** | neuralgrid control | CC0-63 = FX pad slots (>= 64 held); **CC64 = FSR modulation amount** (0-127 -> 0..1); **CC112-115 = macros** 112 stutter, 113 slow->chorus, 114 crush->dist, 115 speed (64 neutral, bit-dry); **CC116 = TIME WARP** (64 normal, 32 HALF, 96 DBL, 0 REV, deduped); other CCs ignored |
| **16** | Demiurge tempo wire | CC120 (MSB) + CC121 (LSB): bpm = 40 + w * 360 / 16383 (`followClock`). Other ch16 ignored. Note: Router index 15 only |
| Realtime | clock | FA = re-anchor engine grid (start), FC = release held synth notes; F8/FB/F2 ignored. Engine can never emit clock |

FX pad slot -> effect id is `data/fxmap.tsv` / `pmor_fx_map.SLOTS`: centre 4x4 (x,y 2-5) = PMOR bank 1 (ST4 ST8 ST16 ST32 / REV CHOR PAN CRUSH / HALF DBL BZZ MUTE / FLT WASH DIST STOP); 48 outer pads = picks from banks 2-8 grouped by family (top two rows UP space/time, bottom two rows DOWN rhythm/gate/glitch, left two columns LEFT filter/tone, right two columns RIGHT pitch/mod). Engine-owned pad effects (post_fx.h, ids 0,1,2,3,10,8,9,15,95: stutter, speed, LOOP etc.) are mapped to `EX_PAD`. Cross-source coalescing: same pad or note struck by ch1 and ch9 inside `coalesceMs` (8 ms with `run`) is one hit. FSR floor: FSR-gated pads (e.g. ISO, OCT+/-, SHUF, FREEZ, DSTRY, LPF, DIST, CRUSH, WASH...) get a minimum amount of 0.6 while held; DRONE (slot id 84) forces lidar 0.7.

Free CCs on ch15 within the router (ignored today, would be free for new meaning): **65-111, 117-127 (but 120-127 forbidden by the grid guard except 123)**. Free notes: drum ch9 outside 36-51; ch11 notes are all synth.

Other inputs: loopback control interface (:8093) and web UI (:8092), CDC to PMOR hardware (`cdc=disconnected`, `pmor=0` at audit time).

---

## 3. NEPTR (Csound, `~/NEPTR_phase4`)

### 3.1 How control gets in

- **MIDI**: `midiin` consumes ONE message per k-block (KSMPS 128 at 48 kHz = 375 msg/s ceiling).
- **OSC** on `$CTL_OSC_PORT` 7770 (loopback by default; check bind), drained in loops (many messages per k-cycle): `/cc ch cc val`, `/ccf ch cc float`, `/p id val01` (absolute expression target via `ExprSet`), `/st fx on`, `/sp fx p val`, `/sh`, `/shp`, `/fx id on` (preset apply), `/nam`, `/nam_byp`, `/clk/bpm f`, `/clk/beat i f`, `/mc`, `/mc_n`, `/bank_reload`. State goes back on 127.0.0.1:8000.
- **Rule: nothing may be sent from this audit toward NEPTR.** The map below is a design reference.
- Csound excludes ch4,5,6,7,9,11,15 CCs from its channel-agnostic dispatch (those belong to PMOR, DUODECIMUS, neuralgrid/pmor-engine), with the single exception **ch15 CC116 -> `gkWarp`**. Everything on ch16 is the utility channel (clock, VOCAL page CC40-55, presets 105-107, master vol CC103, manual BPM CC104).

### 3.2 Looper (instr 210-214, helper 209, `effects/looper.orc`, `handler/handler_looper.orc`)

5 end-of-chain loop channels. **Menu-gated**: gestures only act while `gkCurrentMenu == 12` (LOOPER menu). Slot buttons (logical CC): ch1 CC74, ch2 CC75, ch3 CC76, ch4 CC71, ch5 CC72 (press 127 / release 0 required; tap vs 0.4 s hold decides; double press clears); speed rotations CC24, CC25, CC26, CC21, CC22 (>64 CW, <64 CCW). States `gkLpState` 0 empty, 1 rec, 2 play, 3 overdub, 4 stopped. Loop length is pow-2 quantized against the first loop; with a clock (gkLpGridAvail) it snaps to whole beats of `gkGLITCH_bpm`.
Other looper channels: `lp_relock` (ch16 CC54, >= 64 = loops re-lock to the PMOR beat via `/clk/beat`), `lp_relock_ofs_ms` (+-50, chn only), master looper level (slot 0).
**CC116 looper warp** (ch15, live): `gkWarp` -> instr 209 quantises to `gkLpWarpM` (<16 REV -1, <48 HALF 0.5, <80 normal 1, else DBL 2). `LP_Warp` UDO per channel: side read head orbits the shadow position, 7 ms crossfade on every change, release = exact snap to the true position. Playback-only: never alters loop length, contents, record state or bar lock; overdub still writes dry. BLOOPER still reads true position. Clock never warps. Status per WARP_SPEC: built 2026-12-07, **live only after Csound restart** (needs EMGOR's go; I did not verify whether the running Csound has it).

### 3.3 Glitch block (post-looper, mangles loops + live; MIXER build)

Order after the looper: IMPULSE SYNTH (156) -> BBCUT (90) -> REPEAT (91) -> CHOP (92) -> RVRS (93). One shared tick generator instr 89 on `gkChaseBlissSubdivSec`, loop-phase anchored when a master loop plays, else a 120 BPM wall grid. All five fire in phase.

Contract: every effect is clocked (fires only on tick boundaries), probabilistic (`gk*_prob`, init 0.5), and **the expression pedal is the instant trigger** (`gk*_expr`: crossing 0.10 force-fires next tick, scaling with position, toe >= 0.95 = every tick; per-effect intensity scales with it).

| Effect | Toggle id | GLITCH menu slot / CC (menu 9/14) | Expr target via `/p id v` | Note |
|---|---|---|---|---|
| IMPULSE SYNTH | 48 | s0 / CC74, plain toggle | 48 -> `gkIMP_expr` | per-pick synth; params CC20 tone, CC23 decay |
| BBCUT | 20 | s1 / CC75 | 20 -> `gkBBcut_expr` | phrase cut sequences + stutter roll |
| REPEAT | 23 | s2 / CC76 | 23 -> `gkRPT_expr` | beat repeat |
| CHOP | 24 | s3 / CC71 | 24 -> `gkCHP_expr` | trance gate / dropouts |
| RVRS | 25 | s4 / CC72 | 25 -> `gkRVS_expr` | reverse stutter |

Press semantic: press (127) forces ON at 100% while held; release (0) classifies tap (< 0.3 s) = latched toggle vs hold = off. **Always send 0 on release.** Shared: CC29 (expression, ch1) -> the sticky "last toggled" effect's `_expr`; CC20 -> `gkGLITCH_bpm` (also slaved to the DEMIURGE clock ch16 CC119). Menu-gated to the GLITCH menu for CC74-style buttons; OSC `/p`, `/st` and `/fx` are **not menu-gated** (preferred path for an external generative system, subject to permission).

### 3.4 FX reachable by MIDI/OSC

~64 toggle IDs with `/st fx on`, `/sp fx p val` (absolute, clamped to registry), `/p id val` (the 36 registered expression targets), plus preset recall (ch16 CC106, slot 1-17) and capture/delete (CC105/107). Spectral "SOUNDMAGIC" rack `/st` 0-22. Rotation/param dispatch for most effects is "last toggled" (CC20/CC23 secondary/tertiary), so absolute `/sp` is safer than CC for a generative driver. Encoder/button physical maps: `docs/body_control_map.md`, `neptr_full_reference.md` sec 2, 5, 6.

### 3.5 PMOR audio into NEPTR (live.conf + graph.conf)

`live.conf`: chain = `neptrPhase4.csd` (csound embedded host, `sync_layer = on`, KSMPS 128, quantum 256, 48 kHz); `midi = ~/demiurge/stages/pmor_engine.cpp` (parallel stage, **spawned and on the MIDI bus but never wired to out**). `graph.conf` (EMGOR 2026-12-10): `pmor_engine:out_0 -> csound6:input3`, `pmor_engine:out_1 -> csound6:input4`. In Csound `inch 3,4` is the **PMOR strip** of the mixer (menu 22, the doc table still says inputs 7,8; the 2026-12-10 graph rewire moved it to 3,4 and `mixer_page.orc` MixerPost reads `inch 3,4`). Per 2026-11-18: guitar + trumpet + vocal are summed pre-looper (`MixerPre`), then looper, then glitch block; **PMOR is added after the glitch block (`MixerPost`) so it is never looped and never glitched** (dry). The old hardware capture AUX2/AUX3 line to input3/4 was replaced by the digital engine.
PMOR strip controls: `mx_pmr_vol` (0..1.5, unity 1.0, 0.025/detent), `mx_pmr_pan`, `mx_pmr_wid` (OSC `/mx_pmr_*`; stored in `giNeptrState` 337-339), meter `/ch_meter` lanes 7-8. **Consequence for a glitch design: the grid-played PMOR audio cannot be glitched or looped by NEPTR's looper/glitch block as wired.** Glitching PMOR needs either the pmor-engine's own FX (ch15 CC0-63, CC112-116, which are post-engine inside the engine), or a graph change (route PMOR into the pre-looper bus), which is an EMGOR/NEPTR decision and a Csound change.

---

## 4. Unused capacity

### Free MIDI numbers
- **Grid -> engine, ch15:** CC65-111 and 117-119 are unclaimed in `Router::ctl15` (ignored today). Remember `midi_allowed` blocks CC120-127 except 123. Adding new meaning needs a router change (engine rebuild on twink) plus the bridge allowlist (`ALLOWED_CH` already admits ch15).
- **Grid -> engine, ch9:** velocity is always 100 (`drum_vel` setting): the engine uses 0.5 + 0.5*vel accent, so velocity is an **unused dynamic dimension**. Notes 36-51 only used 36,38,44,46 of 16 pads (12 drum pads never struck by the sequencer).
- **Grid -> engine, ch11:** 8 degrees only; the engine accepts any note. Program Change 0-7 only.
- **ch10, 13, 14:** dropped by the engine; ch10/13/14 also blocked by the grid guard.
- **Csound:** ch2/ch3/ch8/ch10/ch12-14 CCs are channel-agnostic and mostly map to menu-dependent encoders (CC20-26, 70-76), so they are NOT safe. Use `/p`, `/sp`, `/st`, `/cc` over OSC with explicit ch/CC. ch16 CC30-39 and 56-100, 108-109, 112-113 appear unused by the handlers read here (CC40-55 VOCAL, 102-107 UI). **Verify before assigning: the sources read here were not an exhaustive grep.**

### Sensors and dimensions not mapped to anything
- **Lidar x4: unused in PMOR mode.** `PmorMode` and `OctanoidMode` define no `on_lidar`; `Mode.on_lidar` is a no-op. Only BLANK sends lidar (CC40-43 ch2) and the encoder mode consumes it. 4 continuous 20 fps controls are free in the performance mode.
- **FSR in DRUMS/SYNTH/OCTANOID:** forces are computed (`_force`) but only used in FX mode (CC64) and BLANK mode (velocity + CC16-19). Per-FSR (not max) values are never sent anywhere in PMOR. Four independent pressure axes are free.
- **Softpots in some PMOR subs:** FX mode uses all four as a single CC64 override; DRUMS uses all four for macros; SYNTH uses three (right disabled); OCTANOID uses bottom only (left, top, right free).
- **Pad velocity:** none in hardware; the FSRs-under-pad trick in BLANK is the only source.
- **Unused modes/slots:** menu slot `new` is empty and free; `ng1` is irrelevant to a performance system.
- **Septagraph/dimensional encoder (7-8 axes: freq, loud, harm, rate, scale, az, spread, dist)**: exists as `encoder` mode and `/sept` OSC schema, but nothing in the PMOR path consumes it. Gesture geometry (hand position over the lidar quad, softpot speed, pad-cluster shape) is computed in `dimensional/` and not exposed on any wire to PRIME. No onset/velocity/gesture-boundary detection feeds the PMOR mode.
- **PMOR pattern generativity:** `GENERATIVE = False`, probability field only drives nothing; `prob_default` 0.2 is stored but unused. Pattern is a single bar and fully manual.

### What the grid could reach but does not
- NEPTR's Csound **glitch block and looper are unreachable from the grid by design**: the grid is restricted to ch9/11/12/15, and Csound ignores ch9/11/15 CCs except CC116. Only CC116 warp reaches the looper. BBCUT/REPEAT/CHOP/RVRS probability and expression targets (`/p 20,23,24,25,48`) are reachable only via OSC /cc or /p into :7770, which the grid does not target (`osc_targets.json` is empty; static route file lists twink only).
- PMOR engine macros are reachable (CC112-115) but grid sends only softpot-driven ones in DRUMS; engine FX ids reachable via 64 slots (all mapped), but only momentary holds, no LFO/probabilistic trigger.
- The engine's **seed CC110-113 on ch4 (PMOR hardware channel, not owned by grid)**: reseeding the generative parts is unreachable from the grid.
- No path from the grid to loop record/overdub, loop speed, or looper level; no path to Csound's FX parameters beyond CC116.
- No NEPTR -> grid status other than CC118/119 tempo (and NG1's `/ng1/spoke`): the grid does not know loop state, level, or what NEPTR is doing.
- The Octanoid arm strike path (ch12) can trigger physical hits at pattern rate; ArmPicker randomises arms: a ready-made random/generative voice.

---

## 5. Constraints and fragilities

### CPU / headroom
- pmor-engine: README measure `play` 90-193 us/cycle (1.7-3.6 % of budget), worst single slot WASH 2.4 %; live NEPTR measurement 1.4 % worst, 34 us/cycle, 0 xrun. csound budget is 0.5-0.85 of the cycle in a separate callback; the two share RAM bandwidth, not cores. **Memory-heavy agent work caused 2,543 underruns once** (memory/projects/DEMIURGE): isolcpus does not isolate RAM. `load average` on PRIME was 4.5 at audit time (22:21): treat the box as busy.
- CPU 3 is the realtime core on both Pis (IRQ-isolated, SCHED_FIFO 85). neuralgrid: never pin work to core 3 (`taskset -c 0,2`); ng1 jobs used 0,2.
- Python MIDI clock: neuralgrid's tick thread has lateness tracking (`tick_late_ms`), WiFi jitter measured 24 ms mean offset which is why RTP stamps and the de-jitter exist. The clock ferr on PRIME in the log at audit time was 42 ms mean / 69 ms p99 with `running=0, snaps=2` (engine idle; not a playing measurement).
- ALSA seq / bridge is Python; any generative traffic burst through `neptr-netbridge` is bounded by that process (ENODEV fan-out bug was fixed 2026-12-07; check `out_err` counter).
- Csound message intake is 1 MIDI message / k-block: a dense generative CC stream (>375/s) must go over OSC `:7770`, not MIDI.

### Clock master
Grid is the sole clock master in PMOR mode; PRIME's `demiurge_clock` follows via ClockGate, NEPTR's BPM menu sets tempo (CC118/119 back to the grid), and loops re-lock to the grid's beat (`lp_relock`, `/clk/beat`). Without the PMOR mode active (or if the AppleMIDI session is down) PRIME falls back to its own clock after `clock_silence_s` 4 s (with `clock_ride` free-running the fitted tempo first). Do not add a second master. OCTANOID never sends clock.

### Fragilities
1. **neuralgrid USB drops:** CP2102 stops answering USB control requests (`failed set request 0x12 status -110`), the app's link watchdog exits every ~30 s; `ng-usb-heal.service` does a USBDEVFS_RESET per link-loss line (min gap 45 s) in the ~9 s before systemd restarts the app (EMGOR's one-device exception to "never software reset USB"). The journal shows the heal service restarting across **three boots in under 90 min tonight** (18:42, 19:03, 20:06); the ACTIVITY log shows peer mesh flips with `neuralgrid` down at 18:35. Treat the grid as likely to vanish mid-performance. `uptime` was 2h10m, throttled=0x0.
2. **Corrupted libstdc++ on neuralgrid (bus message 18:14):** `/usr/lib/aarch64-linux-gnu/libstdc++.so.6.0.33` md5 `048610..` vs dpkg `67aef3..`, from unclean power-offs; filesystem mounted with errors. The grid app is Python and was running, but any native extension, C++ tool or build on that Pi can crash or misbehave; do not compile there, and a `fsck` / reinstall of `libstdc++6` is pending EMGOR. NEPTR also noted it for the neuralgrid agent. (This is the "corrupted libstdc++ bridge" item: the bridge on PRIME is Python/alsa_midi, the corrupt file is on the grid side.)
3. Netbridge session: link loss detected at 6 s, grid-link port held 8 s after drop; held notes/FX released on loss. A WiFi blip puts the engine OFF only after 8 s; a cable pull drops clock after `clock_silence_s` 4 s.
4. NEPTR UDP 9000 / 9001 NG1 route and Machine Lab route share the grid app: `--lab 192.168.0.103:8001` is on the service command line. **Never select `direct_lab` while testing. Never target 192.168.0.103 / .124.** `--lab-gate mode` limits the lab sender to that mode; keep it.
5. Restart rules: do not restart `neuralgrid-app`, `demiurge`, Csound, neptr-ui, or `neptr-netbridge` without EMGOR's direct permission each time (CLAUDE.md hard rule). New Csound code (CC116 warp) is **not live until a Csound restart**.
6. Doc/code drift to resolve before building on it: (a) PMOR strip input pair 7,8 vs 3,4 in `mixer_page.md`; (b) BLANK lidar comment vs code polarity; (c) `jitter_drums` default on in code, off in repo conf, live value unknown; (d) `app_state.json` mode `ng1` vs boot mode `blank`; (e) `NEURALGRID/HANDOFF.md` is Sept and still lists LED/softpot assumptions that were changed (softpot supply, lidar rates).
7. Grid sensors are low-rate (42/20 fps) and the app is Python: sub-10 ms gestural timing is not available; design generative events to be **clocked and quantised on PRIME/engine** and use the grid for control-rate modulation and arming, not for sample-accurate triggering.
