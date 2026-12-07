# OCTANOID firmware

8x Adafruit 3992 solenoids on an Adafruit 6318 (MCP23017 @0x20, arms 1-8 = GPA0-7), Feather M4 Express over STEMMA QT.
Control page: `octanoid.html` (Chrome Web Serial, 115200). All settings autosave to flash 1.5 s after the last change.

## Files
| file | what |
|---|---|
| `octanoid_16ths.ino` | engine: 5 modes (RANDOM, SEQ, EUCLID, ORBIT, DRIFT), protection, serial self-update |
| `octanoid.html` | control page: manual panel on top (per-arm HIT + strength), sequencer below |
| `flash.py` | **the flasher. Use this, not arduino-cli upload.** |
| `settings_backup.json` | written by flash.py before every flash |
| `tuner.html` | old single-solenoid tuner (superseded) |

## Flashing (read this first)
```
cd ~/Documents/_EMGOR_SYNTH/______2026NEW/OCTANOID/firmware/octanoid_16ths
uv run -q --python 3.12 --with pyserial python flash.py            # compile + flash (~25 s)
uv run -q --python 3.12 --with pyserial python flash.py --no-build # flash existing build/
uv run -q --python 3.12 --with pyserial python flash.py --restore  # resend saved settings only
```
- Close the octanoid.html tab first (Web Serial holds the port; flash.py refuses and names the holder).
- How it works: the running firmware takes the image over its own USB serial (`U <len> <crc32>`), stages it at 0x40000,
  CRC-checks it, then a RAM-resident copier writes it to 0x4000 and resets. The UF2 bootloader (0x0000-0x3FFF) is never touched.
- Why: the Feather sits behind a USB extender + boost converter. App-mode USB works through it; the bootloader's
  1200-baud-touch re-enumeration does not (board vanishes, bossac "No device found"). `arduino-cli upload` fails there every time.
- flash.py reads settings first, saves them to `settings_backup.json`, restores after reboot, and checks the board reports the
  new `build` stamp. Restore commands are paced 0.12 s (faster gets dropped).
- If the board doesn't re-enumerate after a flash (happens sometimes through the extender): replug at the Mac end, then `--restore`.
- Recovery (bricked / pre-updater firmware): plug **direct** into the Mac, double-tap reset, then
  `arduino-cli upload -b "adafruit:samd:adafruit_feather_m4:usbstack=tinyusb" -p <port> .`
- The serial updater only exists in firmware that has it; any new sketch for this board must keep `update()` + `ramCopyAndReset()`
  (or flashing through the extender is gone until a direct flash).

## Strength
hit ms = **neutral[arm]** (5-100) + **situational[arm]** (-50..+50, mount/orientation) + **master bias** (0-50). Velocity spread never goes below neutral+situ.
Timing: hits are scheduled on the exact grid time (sub-microsecond step accumulator), I2C at 400 kHz, autosave waits for an 80 ms gap.
Typical good values 15-25 ms once the solenoid is clamped tight. A loose body (recoil) is the #1 cause of weak hits: pressing on top helps = mount problem.
Pulse length is not latency: the coil switches on at the same moment, strike lands ~10 ms in.

## Protection (3992: 6 ohm, 0.83 A @5 V; 6318: AO3406 3.6 A, flyback diodes)
- pulse 5-100 ms hard limit; >=30 ms off between hits per arm (`rate`); 25% sustained duty + 3 s burst (`thermal`);
  up to all 8 coils on at once incl. overlapping pulses (`poly` 1-8 caps it; was hard 3 until 2026-12-02); no re-fire mid-pulse (`busy`). Skips are reported `{"x":mask,"why":..}`.
- Non-blocking pulses: each arm has its own off-time serviced in loop(); no hit waits on another's pulse (measured: 2nd arm fires during a 100 ms pulse).
- Driver readback after switch-on: `{"lx":mask}` = output did not latch. 1 s watchdog. Never saves to flash while a coil is on.

## Serial protocol (115200, newline-terminated)
`s <key> <val>` keys: bpm div mode dens swing human vel mut rat poly len en run bias pulse(sets all neutrals) ·
`t <arm> <ms>` neutral · `u <arm> <ms>` situational · `h <arm> [ms]` manual hit · `q <arm> <hex16>` seq row ·
`e <arm> <k> <n> <rot>` euclid · `?` full cfg JSON (incl. `build`) · `d` defaults · `U <len> <crc32hex>` self-update.
Board emits `{"h":mask}` hits, `{"p":step}`, `{"st":1,"heat":[..]}` every 300 ms.

## Known
- First hit after a long idle sometimes sticks, then fine: static friction / lube stiffening in the plunger (mechanical). Fix: clean + dry PTFE lube, check bore clearance. Firmware wake boost covers it (see Timing).
- Solenoid power from a USB-fed boost converter sags under 0.83 A hits; a dedicated 5 V >=2 A rail on the 6318 (ground shared) is the real fix.

## Timing (v0105)
- Every sequenced hit is scheduled 40 ms ahead (`LOOKAHEAD_US`). Each arm launches **align[arm]** ms (0-40, default 10) before the
  grid strike time, so slow and fast arms land together. Tune: play a SEQ step with all 8 arms on, raise align on arms that land late.
  Whole rig is a constant 40 ms behind the step clock; when MIDI goes in, that's the fixed offset to send early.
- SEQ and EUCLID never drop programmed notes (poly only thins RANDOM/ORBIT/DRIFT). Notes due in the same loop pass go out in one I2C write.
- **Wake boost**: an arm idle longer than `wakeS` s gets `wake` ms extra on its next hit (static friction on rested plungers). Defaults 8 ms / 3 s.
- Settings from v0104 migrate on boot (tuning kept, new fields defaulted).
- Commands: `l <arm> <ms>` align · `s wake <0..30>` · `s wakeS <1..60>`.

## neuralgrid build (2026-12-02/07, -D- NEURALGRID, EMGOR's pick over the 946856e rebuild)
- USB-MIDI (TinyUSB composite CDC+MIDI): ch 12, notes 36-43 = arms 1-8. Velocity is NOT paired to the hit: every strike uses the arm's own strength from the page.
- Notes arriving within 3 ms share one strike time (chord snap). A rested arm (> `wakeS`) launches `wake` ms early as well as getting `wake` ms extra pulse.
- `poly` caps coils on at once in every mode incl. MIDI (default 3). Boots silent (run 0).
- Stuck-on guard: every coil-off is read back + retried; every 20 ms the driver is read and any output the firmware didn't switch on is forced off and reported `{"stuck":mask}`; no coil stays on past 120 ms.
- USB: re-enumerates if the host leaves it unconfigured 6 s (5 V sag on plug-in). Serial prints are skipped when the host isn't draining the port (a held-but-unread port used to block loop() past the 1 s watchdog -> reboot -> unsaved settings lost).
- flash.py: finds /dev/ttyACM* on Linux, fuser fallback for lsof, restore drains the board's cfg echo after each command.
