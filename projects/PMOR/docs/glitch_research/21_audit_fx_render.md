# 21 - FX / macro render audit at HEAD 7ea2134 (2026-12-10)

Scope: all 64 neuralgrid ch15 slots (CC0-63), macros CC112-116, via the offline harness `tests/fx_audit.cpp` (Router -> EngineCore -> pmor_core, notes-only, 48 kHz, 9 s, 120 BPM, drums ch9 + two-note arp ch11, engaged 2.0-4.0 s).
Host: twink (`~/work/audit21/PMOR/neptr_engine`, rsync of `~/EMGOR/projects/PMOR` at 7ea2134, `~/EMGOR` clean and level with origin/main; Release build, `nice -n19 taskset -c 0-2`). Nothing built or rendered on PRIME. Nothing applied, committed or pushed.
`fx_audit selftest`: **0 failed** (59+ checks). Scripts used: `a21.sh` (table), `a21b.sh` (engaged peak/DC), `a21c.sh` (band split) in that twink dir; output in `a21*.out`.

## Verdict
- Zero IDENTICAL, zero NaN, zero CLIP among the 64 slots on a plain pad press. SILENT: slot 37 MUTE (by design). The earlier IDENTICAL set (stutters, HALF/DBL/STOP, ISO, OCT, SHUF, FREEZ, DRONE, LOOP) is fixed at this HEAD.
- Macros CC112-115: continuous, monotonic, 64 = bit-dry. CC114 high has a **DC offset of -0.19** and +7.5 dB gain (defect). CC114 low is **weak** (diff 0.03-0.12).
- **CC116 TIME WARP: values 16..127 are bit-identical to dry (0 samples differ at 127)**; only 0 (REV) does anything. HALF/DBL can never be heard from neuralgrid's own notes (sampler-only), and while CC116 is off-normal it also **disables the HALF/DBL pads** (slots 34/35).
- DC offset on the bus: DIST pad (slot 44) -0.093, CC114 high -0.189, PHONE -0.025, GLCH -0.027, STOP +0.031.
- Pad strength still under-delivers at the router FSR floor (0.6) for FREEZ, LPF, DSTRY, OCT+/-, ISO-LO (CC64=127 gives 1.5-3x the diff).
- Weak/subtle at a plain press: WASH 0.046, ISO-HI 0.050, ISO-MD 0.131, LPF 0.121, CRUSH 0.17, DSTRY 0.179, HAAS 0.203, VIBRA 0.216, DIMEN 0.220, PLATE 0.258, SHUF 0.292, FREEZ 0.308.
Metric caveats: `diff` = rms(fx-dry)/rms(dry) over 2.25-4.0 s and is dominated by the kick (84 % of the dry energy is < 200 Hz, 8 % each in 200 Hz-3 kHz and > 3 kHz), so HF effects read low; the band columns below normalise per band. The engine bus peaks at 0.285 in every dry/FX render, so the harness `peak` column cannot show clipping above it; the "engaged peak" column is the 2.0-4.0 s peak. Band diff was measured on the L+R mono mix, so PAN (slot 28) reads low by construction (not a defect).

## Findings with root cause (file:line) and proposed fix (not applied)
1. **CC114 high (DIST) DC -0.189, +7.5 dB, peak 0.849** (slot 44 DIST pad: DC -0.093). `neptr_engine/src/post_fx.h:112` calls `fxDistSample(DIST_TANH_ASYM, x, 8)` x0.9; `pmor_core/fx.cpp:128-131` removes the bias only for x = 0 (`dc = tanh(0.08*drive)*0.62`), so any loud signal into the asymmetric tanh leaves a mean offset. The pad path has the same formula inline at `pmor_core/fx_v2.cpp:998-1001`. Fix: one-pole DC blocker (y = x - x1 + 0.995 y1, or HPF ~10 Hz) after the tanh in both places, and trim the macro make-up so CC127 is not +7.5 dB over dry (e.g. 0.9 -> 0.6). Offset eats headroom and thumps on engage/release.
2. **CC116 TIME WARP 16-127 inert, and it kills HALF/DBL pads.** `engine_core.h:281-283` quantises v to -1/0.5/1/2 and calls `samplerSetWarp`, which only affects `SmpVoice` (`pmor_core/sampler.cpp:334-337, 528`); neuralgrid's ch9 drums and ch11 synth never go through the sampler (router has no sampler route), so 32 (HALF) and 96 (DBL) change nothing. 0 (REV) works via `g_drums_warp_rev` (`drums.cpp:276`, 191616 samples differ, bit-dry 137 ms after release). Side effect: `engine_core.h:283` `post_.setWarpOwned(m != 1.f)` makes `post_fx.h:194` (`pad_[P_HALF] && !warpOwned_`) skip the output tape-shifter, so slots 34/35 go dead while CC116 is off-normal (by code, not rendered). Fix: when no sampler voice is active (or always for HALF/DBL), keep the post_fx tape shifter live: `setWarpOwned` true only when `samplerActiveVoices() > 0`, and drive the CC116 32/96 positions through the same shifter (rate 0.5/2) so the wire does something on synth/drum material.
3. **CC114 low (CRUSH) too subtle (diff 0.031 at 48 -> 0.124 at 0).** `post_fx.h:110` uses `fxDistSample(DIST_CRUSH, x, 12)`: `fx.cpp:140-143` gives bits = 16-(12-1)*14/19 = 7.9 bit, q = 240 steps on a signal whose bus peak is 0.285 (step 0.004, about -48 dB): inaudible grit; hold of 3 samples = 16 kHz. Fix: drive 19 (2 bit) is too harsh at wet = 1, so scale: bits from 7 down to 3 as d goes 0 -> 1 (feed `drive = 6 + 13*d`), and raise the hold to 6 samples at d = 1.
4. **FSR floor 0.6 still weak for some pads** (`ng_router.h:236-241`, `fsrSync` 244). plain vs CC64=127 diff: FREEZ 0.308/0.997 (`fx_v2.cpp:805-810`: wet = `s`, freeze loop gain 0.9+0.099 s), LPF 0.121/0.402 (`fx_v2.cpp:732-734`: fc = 0.03+0.5(1-s): at s 0.6 fc = 0.23 = ~2.2 kHz, nearly open; also `oR = z2` collapses to mono), DSTRY 0.179/0.449, OCT+ 0.807/1.31, OCT- 0.969/1.50, ISO-LO 0.558/0.968, HAAS 0.203/0.283. Fix: per-pad floors instead of one 0.6: LPF/FREEZ/DSTRY 0.85-0.9, LPF fc curve (1-s)^2 so 0.6 -> ~1 kHz, and keep the stereo in LPF/HPF (`fx_v2.cpp:733,736`: process R separately; it currently writes `oL=oR=...` and shares one static state).
5. **ISO-HI 0.050, ISO-MD 0.131 (weak with this material).** `fx_v2.cpp:328-340`: one-pole crossovers (6 dB/oct, 200 Hz / 3 kHz, `a1=0.026, a2=0.30`), gain 1-s; at s 0.6 only 60 % kill. HF band diff is 0.47 (works as designed) but the band holds 8 % of the energy. Fix: floor 0.9 for the three ISO pads (they are mutes by design: "squeeze = full kill") and steeper filters (two cascaded one-poles) so the mid kill is not leaky.
6. **WASH 0.046, tail 4277 ms.** `pmor_core/fx.cpp:238` only sets `syn.wash_coef`, a release-coefficient override on synth voices (`synth.cpp:555,590`): it changes only notes that END while held; nothing happens to drums or sustained notes. Audible only on legato play; wet diff 0.046 on this arp. Fix: also add an engine-owned reverb-style smear on the bus, or document as note-release-only.
7. **PHONE (slot 41) DC -0.025.** `fx_v2.cpp:350-351`: `floorf(x*q)/q` quantiser has a half-step negative bias (q = 5 at s 0.6: -0.1 before the x1.4 gain and band filter). Fix: `roundf`. CRUSH core pad `fx_v2.cpp:1022` (`(int)` truncation = dead zone, symmetric but loses small signals).
8. **GLCH (slot 61) DC -0.027, STOP (slot 45) +0.031**: GLCH `fx_v2.cpp:753+` random slice repeat of non-zero-mean slices; STOP = tape shifter rate 0.06 freezing a waveform at non-zero amplitude (`post_fx.h:92-98`). Minor; DC block on the master (`outputInit` path) fixes all of 1, 7, 8 at once.
9. **SHUF (slot 50) 0.292, weak in every band** (0.29/0.21/0.08). `fx_v2.cpp:703-707`: at s 0.6 a 25 ms duck on odd steps, 2 ms slew; a click-like ghost, not a swing. Fix: scale the duck to ~step_ms*0.5 and depth with s.
10. **MUTE (slot 37)** SILENT by design (-29.7 dB over the window, not zero: engaged peak 0.264); not bit-exact to dry again within the render (-106 dB residual in the last 0.5 s). Fine; leave.
11. Others in the weak list (HAAS 0.203, VIBRA 0.216, DIMEN 0.220, PLATE 0.258, CRUSH 0.17): spatial / modulation effects where rms vs a kick-heavy mono mix understates the change (HAAS/DIMEN are stereo widening: invisible in L+R mean and in rms vs a mostly-mono kick). Not defects; ear check needed. CRUSH (core pad, `fx_v2.cpp:1021-1022`, qs = 24-18 fs) at fs 0.6 quantises to ~13 levels per full scale, but the bus sits at 0.285 so effective levels ~4: audible grit but diff only 0.17-0.22.
12. FSR/lidar gating: FSR-gated pads (ISO x3, OCT+/-, SHUF, FREEZ, LOOP, DSTRY, LPF, HAAS, PONG, DIST, CRUSH, VIBRA, WASH) are driven by the router floor (verified: `slotf s 0` equals plain for all 64; CC64=127 raises them). DRONE (slot 13) is lidar-gated: router sets lidar 0.7 (`HE_CTL 2`) and diff 1.24 = same at CC64 127. No slot is inert without sensors at HEAD. Ids not floored but FSR-sensitive (diff +0.15..0.4 with CC64=127): SLAP 0.437->0.536, SPRNG 0.464->0.674, CHOR 1.086->1.449. They already work at 0.

## Macros CC112-116 (measured, value then diff vs dry, engaged peak)
| CC | below 64 | above 64 |
|---|---|---|
| 112 stutter | 0:1.127 16:.845 32:.563 48:.120 (ok, monotonic) | 80:.285 96:.568 112:.852 127:1.118 (ok) |
| 113 slow / chorus | tape slow: 0:1.348 16:1.011 32:.674 48:.337 (ok) | chorus: 80:.269 96:.539 112:.808 127:1.061, peak 0.34 (ok) |
| 114 crush / dist | crush: 0:.124 16:.093 32:.062 48:.031 **weak** | dist: 80:.461 96:.922 112:1.382 127:1.814, peak 0.849, DC -0.189 **defect** |
| 115 speed | 0:1.359 .. 48:.331 (ok) | 80:.348 .. 127:1.356 (ok) |
| 116 warp | 0 (REV): 1.006 ok, bit-dry 137 ms after release; 16/32/48: **IDENTICAL** | 80/96/112/127: **IDENTICAL** |
Each macro release returns bit-dry within 3-11 ms (CC116 REV 137 ms).

## Per-slot table (plain pad press, no CC64; band diff = lo(<200 Hz)/mid/hi(>3 kHz) of (fx-dry) over dry band, L+R mono)
| slot | id | name | status | diff plain | diff CC64=127 | engaged peak | rms vs dry dB | DC | band diff lo/mid/hi | bit-dry after release ms |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 32 | PLATE | ok | 0.258 | 0.286 | 0.282 | -1.8 | 0.0029 | 0.24/0.72/0.80 | 0 |
| 1 | 33 | SHIMR | ok | 0.820 | 0.800 | 0.284 | -2.2 | 0.0004 | 0.81/0.74/1.97 | 0 |
| 2 | 17 | GVERB | ok | 1.140 | 1.140 | 0.285 | -1.7 | 0.0037 | 1.14/1.08/1.18 | 0 |
| 3 | 16 | DUB | ok | 0.656 | 0.678 | 0.285 | -2.6 | 0.0014 | 0.65/0.86/0.97 | 0 |
| 4 | 34 | PONG | ok | 0.557 | 0.750 | 0.285 | 0.3 | 0.0012 | 0.55/0.72/0.65 | 0 |
| 5 | 35 | SLAP | ok | 0.437 | 0.536 | 0.285 | -3.4 | 0.0013 | 0.43/0.58/0.70 | 0 |
| 6 | 39 | HAAS | ok | 0.203 | 0.283 | 0.285 | 0.0 | 0.0007 | 0.09/0.86/0.82 | 0 |
| 7 | 41 | DIMEN | ok | 0.220 | 0.228 | 0.285 | 1.3 | 0.0008 | 0.20/0.62/0.66 | 0 |
| 8 | 42 | SPRNG | ok | 0.464 | 0.674 | 0.285 | 2.0 | 0.0008 | 0.45/0.86/1.05 | 0 |
| 9 | 80 | DELAY | ok | 0.480 | 0.415 | 0.285 | -2.5 | 0.0013 | 0.48/0.57/0.59 | 0 |
| 10 | 81 | PNGPG | ok | 0.461 | 0.422 | 0.285 | -2.4 | 0.0014 | 0.46/0.58/0.60 | 0 |
| 11 | 82 | FADE | ok | 0.436 | 0.493 | 0.285 | -1.0 | 0.0010 | 0.43/0.56/0.80 | 0 |
| 12 | 83 | FBACK | ok | 0.912 | 0.931 | 0.223 | -11.7 | 0.0014 | 0.91/0.95/1.08 | 0 |
| 13 | 84 | DRONE | ok | 1.240 | 1.240 | 0.285 | 0.2 | 0.0015 | 1.24/1.26/0.87 | 0 |
| 14 | 85 | FREEZ | ok | 0.308 | 0.997 | 0.278 | -0.7 | 0.0030 | 0.29/0.88/0.64 | 0 |
| 15 | 95 | LOOP | ok | 1.463 | 0.644 | 0.285 | -0.7 | 0.0025 | 1.46/1.58/1.29 | 5 |
| 16 | 72 | LPF | ok | 0.121 | 0.402 | 0.285 | -0.0 | 0.0007 | 0.04/0.51/1.00 | 0 |
| 17 | 73 | HPF | ok | 0.953 | 0.996 | 0.285 | -9.3 | 0.0001 | 0.96/0.58/0.46 | 0 |
| 18 | 0 | ST4 | ok | 0.478 | 0.478 | 0.285 | -2.4 | -0.0005 | 0.44/1.30/1.53 | 5 |
| 19 | 1 | ST8 | ok | 1.127 | 1.127 | 0.268 | -4.3 | 0.0007 | 1.12/1.40/1.17 | 5 |
| 20 | 2 | ST16 | ok | 1.122 | 1.122 | 0.204 | -5.4 | 0.0046 | 1.12/1.14/1.01 | 5 |
| 21 | 3 | ST32 | ok | 1.118 | 1.118 | 0.188 | -5.9 | -0.0046 | 1.12/1.15/1.01 | 5 |
| 22 | 48 | OCT+ | ok | 0.807 | 1.310 | 0.285 | -3.2 | -0.0000 | 0.78/1.71/1.55 | 0 |
| 23 | 49 | OCT- | ok | 0.969 | 1.498 | 0.285 | -1.4 | -0.0008 | 0.82/0.99/0.97 | 0 |
| 24 | 37 | WAH | ok | 0.720 | 0.720 | 0.285 | 3.4 | 0.0010 | 0.66/3.07/0.95 | 0 |
| 25 | 23 | VOWEL | ok | 0.956 | 0.817 | 0.285 | 3.6 | 0.0014 | 0.88/4.07/0.98 | 0 |
| 26 | 4 | REV | ok | 0.548 | 0.548 | 0.285 | -2.5 | -0.0020 | 0.52/1.32/1.49 | 0 |
| 27 | 5 | CHOR | ok | 1.086 | 1.449 | 0.285 | -0.3 | 0.0018 | 0.82/1.05/0.83 | 0 |
| 28 | 6 | PAN | ok | 0.469 | 0.438 | 0.285 | -1.3 | 0.0006 | 0.24/0.30/0.34 | 0 |
| 29 | 7 | CRUSH | ok | 0.170 | 0.221 | 0.285 | -0.3 | 0.0008 | 0.08/1.12/1.06 | 0 |
| 30 | 56 | FSHFT | ok | 1.238 | 1.232 | 0.285 | -0.6 | -0.0005 | 1.01/1.17/1.30 | 0 |
| 31 | 88 | DETUN | ok | 0.744 | 0.654 | 0.280 | -3.2 | 0.0006 | 0.74/0.76/0.73 | 0 |
| 32 | 24 | ISO-LO | ok | 0.558 | 0.968 | 0.281 | -6.0 | 0.0005 | 0.56/0.37/0.27 | 0 |
| 33 | 25 | ISO-MD | ok | 0.131 | 0.220 | 0.285 | -0.2 | 0.0007 | 0.12/0.45/0.18 | 0 |
| 34 | 8 | HALF | ok | 1.348 | 1.348 | 0.284 | -0.9 | 0.0006 | 1.35/1.07/1.09 | 11 |
| 35 | 9 | DBL | ok | 1.351 | 1.351 | 0.285 | -0.9 | 0.0009 | 1.35/1.84/1.23 | 11 |
| 36 | 10 | BZZ | ok | 1.118 | 1.118 | 0.188 | -5.9 | -0.0046 | 1.12/1.15/1.01 | 5 |
| 37 | 11 | MUTE | SILENT | 1.000 | 1.000 | 0.264 | -29.7 | 0.0002 | 1.00/1.00/1.00 | 5000 |
| 38 | 90 | BND+ | ok | 1.577 | 1.415 | 0.281 | 1.2 | -0.0006 | 1.58/1.64/1.06 | 0 |
| 39 | 91 | BND- | ok | 1.577 | 1.447 | 0.281 | 1.2 | -0.0006 | 1.58/1.64/1.06 | 0 |
| 40 | 26 | ISO-HI | ok | 0.050 | 0.083 | 0.285 | -0.0 | 0.0007 | 0.01/0.13/0.47 | 0 |
| 41 | 27 | PHONE | ok | 0.998 | 1.106 | 0.285 | -11.6 | -0.0248 | 1.01/0.89/0.81 | 0 |
| 42 | 12 | FLT | ok | 1.009 | 1.004 | 0.253 | -17.2 | 0.0001 | 1.00/1.44/0.95 | 0 |
| 43 | 13 | WASH | ok | 0.046 | 0.070 | 0.285 | 0.0 | 0.0007 | 0.01/0.45/0.03 | 4277 |
| 44 | 14 | DIST | ok | 0.667 | 0.764 | 0.261 | -1.4 | -0.0929 | 0.84/1.96/0.99 | 0 |
| 45 | 15 | STOP | ok | 1.356 | 1.356 | 0.280 | -1.0 | 0.0307 | 1.38/1.24/1.00 | 11 |
| 46 | 40 | VIBRA | ok | 0.216 | 0.242 | 0.285 | -0.0 | 0.0007 | 0.14/1.14/1.28 | 0 |
| 47 | 19 | FLANG | ok | 1.194 | 1.199 | 0.285 | -3.1 | 0.0024 | 1.19/1.40/1.14 | 0 |
| 48 | 64 | RPT2 | ok | 1.403 | 1.501 | 0.285 | 0.1 | -0.0135 | 1.41/1.14/1.01 | 0 |
| 49 | 65 | RPT6 | ok | 1.495 | 1.440 | 0.285 | 0.3 | -0.0183 | 1.50/1.59/1.06 | 0 |
| 50 | 66 | SHUF | ok | 0.292 | 0.394 | 0.285 | -0.5 | 0.0007 | 0.29/0.21/0.08 | 0 |
| 51 | 96 | GATE4 | ok | 0.708 | 0.708 | 0.285 | -2.2 | -0.0006 | 0.71/0.62/0.38 | 0 |
| 52 | 97 | GATE8 | ok | 0.669 | 0.669 | 0.285 | -2.7 | 0.0015 | 0.67/0.48/0.22 | 0 |
| 53 | 98 | GAT16 | ok | 0.677 | 0.677 | 0.285 | -2.8 | 0.0003 | 0.68/0.63/0.30 | 0 |
| 54 | 99 | TRNCE | ok | 0.650 | 0.650 | 0.285 | -2.5 | -0.0012 | 0.65/0.59/0.70 | 0 |
| 55 | 112 | RAT2 | ok | 0.691 | 0.691 | 0.285 | -2.9 | 0.0007 | 0.69/0.88/0.41 | 0 |
| 56 | 113 | RAT3 | ok | 0.688 | 0.688 | 0.285 | -3.0 | 0.0014 | 0.69/1.11/0.46 | 0 |
| 57 | 114 | RAT4 | ok | 0.692 | 0.692 | 0.285 | -3.1 | 0.0011 | 0.69/1.21/0.52 | 0 |
| 58 | 115 | RAT8 | ok | 0.683 | 0.683 | 0.285 | -3.2 | 0.0015 | 0.67/1.56/0.56 | 0 |
| 59 | 116 | STRUM | ok | 0.592 | 0.592 | 0.285 | -4.8 | -0.0002 | 0.58/0.89/0.91 | 0 |
| 60 | 122 | CHOP | ok | 0.519 | 0.519 | 0.285 | -1.7 | -0.0018 | 0.51/0.79/0.90 | 0 |
| 61 | 77 | GLCH | ok | 1.489 | 1.461 | 0.285 | 0.1 | -0.0267 | 1.50/1.53/1.05 | 0 |
| 62 | 75 | SCRTC | ok | 1.171 | 1.170 | 0.285 | -2.8 | 0.0007 | 0.87/8.04/1.97 | 0 |
| 63 | 50 | DSTRY | ok | 0.179 | 0.449 | 0.285 | 0.0 | -0.0077 | 0.10/1.16/1.07 | 0 |

## Raw harness output (a21.out, `fx_audit cmp` rows; "slot" = plain press, "slotF127" = CC64 127 sent before the press, "slotF0" = CC64 0 sent before; macro 116 appended by running `run macro 4 V`)
```
## PLAIN PRESS (no CC64)
slot  0  ok        diff=  0.258 rms_dry=0.1743 rms_fx=0.1430 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot  1  ok        diff=  0.820 rms_dry=0.1743 rms_fx=0.1397 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot  2  ok        diff=  1.140 rms_dry=0.1743 rms_fx=0.1473 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot  3  ok        diff=  0.656 rms_dry=0.1743 rms_fx=0.1244 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot  4  ok        diff=  0.557 rms_dry=0.1743 rms_fx=0.1898 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot  5  ok        diff=  0.437 rms_dry=0.1743 rms_fx=0.1119 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot  6  ok        diff=  0.203 rms_dry=0.1743 rms_fx=0.1749 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot  7  ok        diff=  0.220 rms_dry=0.1743 rms_fx=0.2051 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot  8  ok        diff=  0.464 rms_dry=0.1743 rms_fx=0.2251 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot  9  ok        diff=  0.480 rms_dry=0.1743 rms_fx=0.1168 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 10  ok        diff=  0.461 rms_dry=0.1743 rms_fx=0.1194 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 11  ok        diff=  0.436 rms_dry=0.1743 rms_fx=0.1515 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 12  ok        diff=  0.912 rms_dry=0.1743 rms_fx=0.0409 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 13  ok        diff=  1.240 rms_dry=0.1743 rms_fx=0.1793 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 14  ok        diff=  0.308 rms_dry=0.1743 rms_fx=0.1751 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 15  ok        diff=  1.463 rms_dry=0.1743 rms_fx=0.1725 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slot 16  ok        diff=  0.121 rms_dry=0.1743 rms_fx=0.1737 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 17  ok        diff=  0.953 rms_dry=0.1743 rms_fx=0.0580 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 18  ok        diff=  0.478 rms_dry=0.1743 rms_fx=0.1346 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slot 19  ok        diff=  1.127 rms_dry=0.1743 rms_fx=0.1110 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slot 20  ok        diff=  1.122 rms_dry=0.1743 rms_fx=0.0981 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slot 21  ok        diff=  1.118 rms_dry=0.1743 rms_fx=0.0930 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slot 22  ok        diff=  0.807 rms_dry=0.1743 rms_fx=0.1220 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 23  ok        diff=  0.969 rms_dry=0.1743 rms_fx=0.1497 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 24  ok        diff=  0.720 rms_dry=0.1743 rms_fx=0.2697 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 25  ok        diff=  0.956 rms_dry=0.1743 rms_fx=0.2757 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 26  ok        diff=  0.548 rms_dry=0.1743 rms_fx=0.1397 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 27  ok        diff=  1.086 rms_dry=0.1743 rms_fx=0.1794 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 28  ok        diff=  0.469 rms_dry=0.1743 rms_fx=0.1511 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 29  ok        diff=  0.170 rms_dry=0.1743 rms_fx=0.1670 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 30  ok        diff=  1.238 rms_dry=0.1743 rms_fx=0.1638 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 31  ok        diff=  0.744 rms_dry=0.1743 rms_fx=0.1217 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 32  ok        diff=  0.558 rms_dry=0.1743 rms_fx=0.0860 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 33  ok        diff=  0.131 rms_dry=0.1743 rms_fx=0.1709 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 34  ok        diff=  1.348 rms_dry=0.1743 rms_fx=0.1576 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
slot 35  ok        diff=  1.351 rms_dry=0.1743 rms_fx=0.1591 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
slot 36  ok        diff=  1.118 rms_dry=0.1743 rms_fx=0.0930 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slot 37  SILENT    diff=  1.000 rms_dry=0.1743 rms_fx=0.0000 peak=0.285 settle80dB=34blk(45ms) bitexact=3750blk(5000ms) tail_last0.5s=-106dB
slot 38  ok        diff=  1.577 rms_dry=0.1743 rms_fx=0.2096 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 39  ok        diff=  1.577 rms_dry=0.1743 rms_fx=0.2096 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 40  ok        diff=  0.050 rms_dry=0.1743 rms_fx=0.1740 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 41  ok        diff=  0.998 rms_dry=0.1743 rms_fx=0.0509 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 42  ok        diff=  1.009 rms_dry=0.1743 rms_fx=0.0246 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 43  ok        diff=  0.046 rms_dry=0.1743 rms_fx=0.1744 peak=0.285 settle80dB=246blk(328ms) bitexact=3208blk(4277ms) tail_last0.5s=-200dB
slot 44  ok        diff=  0.667 rms_dry=0.1743 rms_fx=0.1802 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 45  ok        diff=  1.356 rms_dry=0.1743 rms_fx=0.1609 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
slot 46  ok        diff=  0.216 rms_dry=0.1743 rms_fx=0.1741 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 47  ok        diff=  1.194 rms_dry=0.1743 rms_fx=0.1209 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 48  ok        diff=  1.403 rms_dry=0.1743 rms_fx=0.1787 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 49  ok        diff=  1.495 rms_dry=0.1743 rms_fx=0.1871 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 50  ok        diff=  0.292 rms_dry=0.1743 rms_fx=0.1648 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 51  ok        diff=  0.708 rms_dry=0.1743 rms_fx=0.1225 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 52  ok        diff=  0.669 rms_dry=0.1743 rms_fx=0.1285 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 53  ok        diff=  0.677 rms_dry=0.1743 rms_fx=0.1264 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 54  ok        diff=  0.650 rms_dry=0.1743 rms_fx=0.1321 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 55  ok        diff=  0.691 rms_dry=0.1743 rms_fx=0.1244 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 56  ok        diff=  0.688 rms_dry=0.1743 rms_fx=0.1241 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 57  ok        diff=  0.692 rms_dry=0.1743 rms_fx=0.1228 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 58  ok        diff=  0.683 rms_dry=0.1743 rms_fx=0.1211 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 59  ok        diff=  0.592 rms_dry=0.1743 rms_fx=0.0985 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 60  ok        diff=  0.519 rms_dry=0.1743 rms_fx=0.1490 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 61  ok        diff=  1.489 rms_dry=0.1743 rms_fx=0.1809 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 62  ok        diff=  1.171 rms_dry=0.1743 rms_fx=0.1415 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slot 63  ok        diff=  0.179 rms_dry=0.1743 rms_fx=0.1746 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
## SLOTF FSR=127
slotF127  0  ok        diff=  0.286 rms_dry=0.1743 rms_fx=0.1417 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127  1  ok        diff=  0.800 rms_dry=0.1743 rms_fx=0.1504 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127  2  ok        diff=  1.140 rms_dry=0.1743 rms_fx=0.1473 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127  3  ok        diff=  0.678 rms_dry=0.1743 rms_fx=0.1456 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127  4  ok        diff=  0.750 rms_dry=0.1743 rms_fx=0.2027 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127  5  ok        diff=  0.536 rms_dry=0.1743 rms_fx=0.1306 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127  6  ok        diff=  0.283 rms_dry=0.1743 rms_fx=0.1759 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127  7  ok        diff=  0.228 rms_dry=0.1743 rms_fx=0.2049 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127  8  ok        diff=  0.674 rms_dry=0.1743 rms_fx=0.2260 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127  9  ok        diff=  0.415 rms_dry=0.1743 rms_fx=0.1336 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 10  ok        diff=  0.422 rms_dry=0.1743 rms_fx=0.1377 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 11  ok        diff=  0.493 rms_dry=0.1743 rms_fx=0.1672 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 12  ok        diff=  0.931 rms_dry=0.1743 rms_fx=0.0677 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 13  ok        diff=  1.240 rms_dry=0.1743 rms_fx=0.1793 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 14  ok        diff=  0.997 rms_dry=0.1743 rms_fx=0.0189 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 15  ok        diff=  0.644 rms_dry=0.1743 rms_fx=0.1742 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF127 16  ok        diff=  0.402 rms_dry=0.1743 rms_fx=0.1683 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 17  ok        diff=  0.996 rms_dry=0.1743 rms_fx=0.0162 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 18  ok        diff=  0.478 rms_dry=0.1743 rms_fx=0.1346 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF127 19  ok        diff=  1.127 rms_dry=0.1743 rms_fx=0.1110 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF127 20  ok        diff=  1.122 rms_dry=0.1743 rms_fx=0.0981 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF127 21  ok        diff=  1.118 rms_dry=0.1743 rms_fx=0.0930 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF127 22  ok        diff=  1.310 rms_dry=0.1743 rms_fx=0.1485 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 23  ok        diff=  1.498 rms_dry=0.1743 rms_fx=0.2052 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 24  ok        diff=  0.720 rms_dry=0.1743 rms_fx=0.2699 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 25  ok        diff=  0.817 rms_dry=0.1743 rms_fx=0.2769 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 26  ok        diff=  0.548 rms_dry=0.1743 rms_fx=0.1397 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 27  ok        diff=  1.449 rms_dry=0.1743 rms_fx=0.2020 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 28  ok        diff=  0.438 rms_dry=0.1743 rms_fx=0.1499 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 29  ok        diff=  0.221 rms_dry=0.1743 rms_fx=0.1588 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 30  ok        diff=  1.232 rms_dry=0.1743 rms_fx=0.1639 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 31  ok        diff=  0.654 rms_dry=0.1743 rms_fx=0.1341 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 32  ok        diff=  0.968 rms_dry=0.1743 rms_fx=0.0475 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 33  ok        diff=  0.220 rms_dry=0.1743 rms_fx=0.1699 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 34  ok        diff=  1.348 rms_dry=0.1743 rms_fx=0.1576 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
slotF127 35  ok        diff=  1.351 rms_dry=0.1743 rms_fx=0.1591 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
slotF127 36  ok        diff=  1.118 rms_dry=0.1743 rms_fx=0.0930 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF127 37  SILENT    diff=  1.000 rms_dry=0.1743 rms_fx=0.0000 peak=0.285 settle80dB=34blk(45ms) bitexact=3750blk(5000ms) tail_last0.5s=-106dB
slotF127 38  ok        diff=  1.415 rms_dry=0.1743 rms_fx=0.1770 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 39  ok        diff=  1.447 rms_dry=0.1743 rms_fx=0.1791 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 40  ok        diff=  0.083 rms_dry=0.1743 rms_fx=0.1739 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 41  ok        diff=  1.106 rms_dry=0.1743 rms_fx=0.0940 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 42  ok        diff=  1.004 rms_dry=0.1743 rms_fx=0.0242 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 43  ok        diff=  0.070 rms_dry=0.1743 rms_fx=0.1745 peak=0.285 settle80dB=255blk(340ms) bitexact=3208blk(4277ms) tail_last0.5s=-200dB
slotF127 44  ok        diff=  0.764 rms_dry=0.1743 rms_fx=0.1856 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 45  ok        diff=  1.356 rms_dry=0.1743 rms_fx=0.1609 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
slotF127 46  ok        diff=  0.242 rms_dry=0.1743 rms_fx=0.1742 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 47  ok        diff=  1.199 rms_dry=0.1743 rms_fx=0.2089 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 48  ok        diff=  1.501 rms_dry=0.1743 rms_fx=0.1885 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 49  ok        diff=  1.440 rms_dry=0.1743 rms_fx=0.1866 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 50  ok        diff=  0.394 rms_dry=0.1743 rms_fx=0.1585 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 51  ok        diff=  0.708 rms_dry=0.1743 rms_fx=0.1225 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 52  ok        diff=  0.669 rms_dry=0.1743 rms_fx=0.1285 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 53  ok        diff=  0.677 rms_dry=0.1743 rms_fx=0.1264 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 54  ok        diff=  0.650 rms_dry=0.1743 rms_fx=0.1321 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 55  ok        diff=  0.691 rms_dry=0.1743 rms_fx=0.1244 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 56  ok        diff=  0.688 rms_dry=0.1743 rms_fx=0.1241 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 57  ok        diff=  0.692 rms_dry=0.1743 rms_fx=0.1228 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 58  ok        diff=  0.683 rms_dry=0.1743 rms_fx=0.1211 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 59  ok        diff=  0.592 rms_dry=0.1743 rms_fx=0.0985 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 60  ok        diff=  0.519 rms_dry=0.1743 rms_fx=0.1490 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 61  ok        diff=  1.461 rms_dry=0.1743 rms_fx=0.1887 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 62  ok        diff=  1.170 rms_dry=0.1743 rms_fx=0.1417 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF127 63  ok        diff=  0.449 rms_dry=0.1743 rms_fx=0.1776 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
## SLOTF FSR=0 (explicit CC64=0)
slotF0  0  ok        diff=  0.258 rms_dry=0.1743 rms_fx=0.1430 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0  1  ok        diff=  0.820 rms_dry=0.1743 rms_fx=0.1397 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0  2  ok        diff=  1.140 rms_dry=0.1743 rms_fx=0.1473 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0  3  ok        diff=  0.656 rms_dry=0.1743 rms_fx=0.1244 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0  4  ok        diff=  0.557 rms_dry=0.1743 rms_fx=0.1898 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0  5  ok        diff=  0.437 rms_dry=0.1743 rms_fx=0.1119 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0  6  ok        diff=  0.203 rms_dry=0.1743 rms_fx=0.1749 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0  7  ok        diff=  0.220 rms_dry=0.1743 rms_fx=0.2051 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0  8  ok        diff=  0.464 rms_dry=0.1743 rms_fx=0.2251 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0  9  ok        diff=  0.480 rms_dry=0.1743 rms_fx=0.1168 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 10  ok        diff=  0.461 rms_dry=0.1743 rms_fx=0.1194 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 11  ok        diff=  0.436 rms_dry=0.1743 rms_fx=0.1515 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 12  ok        diff=  0.912 rms_dry=0.1743 rms_fx=0.0409 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 13  ok        diff=  1.240 rms_dry=0.1743 rms_fx=0.1793 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 14  ok        diff=  0.308 rms_dry=0.1743 rms_fx=0.1751 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 15  ok        diff=  1.463 rms_dry=0.1743 rms_fx=0.1725 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF0 16  ok        diff=  0.121 rms_dry=0.1743 rms_fx=0.1737 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 17  ok        diff=  0.953 rms_dry=0.1743 rms_fx=0.0580 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 18  ok        diff=  0.478 rms_dry=0.1743 rms_fx=0.1346 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF0 19  ok        diff=  1.127 rms_dry=0.1743 rms_fx=0.1110 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF0 20  ok        diff=  1.122 rms_dry=0.1743 rms_fx=0.0981 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF0 21  ok        diff=  1.118 rms_dry=0.1743 rms_fx=0.0930 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF0 22  ok        diff=  0.807 rms_dry=0.1743 rms_fx=0.1220 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 23  ok        diff=  0.969 rms_dry=0.1743 rms_fx=0.1497 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 24  ok        diff=  0.720 rms_dry=0.1743 rms_fx=0.2697 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 25  ok        diff=  0.956 rms_dry=0.1743 rms_fx=0.2757 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 26  ok        diff=  0.548 rms_dry=0.1743 rms_fx=0.1397 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 27  ok        diff=  1.086 rms_dry=0.1743 rms_fx=0.1794 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 28  ok        diff=  0.469 rms_dry=0.1743 rms_fx=0.1511 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 29  ok        diff=  0.170 rms_dry=0.1743 rms_fx=0.1670 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 30  ok        diff=  1.238 rms_dry=0.1743 rms_fx=0.1638 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 31  ok        diff=  0.744 rms_dry=0.1743 rms_fx=0.1217 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 32  ok        diff=  0.558 rms_dry=0.1743 rms_fx=0.0860 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 33  ok        diff=  0.131 rms_dry=0.1743 rms_fx=0.1709 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 34  ok        diff=  1.348 rms_dry=0.1743 rms_fx=0.1576 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
slotF0 35  ok        diff=  1.351 rms_dry=0.1743 rms_fx=0.1591 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
slotF0 36  ok        diff=  1.118 rms_dry=0.1743 rms_fx=0.0930 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
slotF0 37  SILENT    diff=  1.000 rms_dry=0.1743 rms_fx=0.0000 peak=0.285 settle80dB=34blk(45ms) bitexact=3750blk(5000ms) tail_last0.5s=-106dB
slotF0 38  ok        diff=  1.577 rms_dry=0.1743 rms_fx=0.2096 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 39  ok        diff=  1.577 rms_dry=0.1743 rms_fx=0.2096 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 40  ok        diff=  0.050 rms_dry=0.1743 rms_fx=0.1740 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 41  ok        diff=  0.998 rms_dry=0.1743 rms_fx=0.0509 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 42  ok        diff=  1.009 rms_dry=0.1743 rms_fx=0.0246 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 43  ok        diff=  0.046 rms_dry=0.1743 rms_fx=0.1744 peak=0.285 settle80dB=246blk(328ms) bitexact=3208blk(4277ms) tail_last0.5s=-200dB
slotF0 44  ok        diff=  0.667 rms_dry=0.1743 rms_fx=0.1802 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 45  ok        diff=  1.356 rms_dry=0.1743 rms_fx=0.1609 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
slotF0 46  ok        diff=  0.216 rms_dry=0.1743 rms_fx=0.1741 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 47  ok        diff=  1.194 rms_dry=0.1743 rms_fx=0.1209 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 48  ok        diff=  1.403 rms_dry=0.1743 rms_fx=0.1787 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 49  ok        diff=  1.495 rms_dry=0.1743 rms_fx=0.1871 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 50  ok        diff=  0.292 rms_dry=0.1743 rms_fx=0.1648 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 51  ok        diff=  0.708 rms_dry=0.1743 rms_fx=0.1225 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 52  ok        diff=  0.669 rms_dry=0.1743 rms_fx=0.1285 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 53  ok        diff=  0.677 rms_dry=0.1743 rms_fx=0.1264 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 54  ok        diff=  0.650 rms_dry=0.1743 rms_fx=0.1321 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 55  ok        diff=  0.691 rms_dry=0.1743 rms_fx=0.1244 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 56  ok        diff=  0.688 rms_dry=0.1743 rms_fx=0.1241 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 57  ok        diff=  0.692 rms_dry=0.1743 rms_fx=0.1228 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 58  ok        diff=  0.683 rms_dry=0.1743 rms_fx=0.1211 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 59  ok        diff=  0.592 rms_dry=0.1743 rms_fx=0.0985 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 60  ok        diff=  0.519 rms_dry=0.1743 rms_fx=0.1490 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 61  ok        diff=  1.489 rms_dry=0.1743 rms_fx=0.1809 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 62  ok        diff=  1.171 rms_dry=0.1743 rms_fx=0.1415 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
slotF0 63  ok        diff=  0.179 rms_dry=0.1743 rms_fx=0.1746 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
## MACROS
macro 112   0  ok        diff=  1.127 rms_dry=0.1743 rms_fx=0.1110 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
macro 112  16  ok        diff=  0.845 rms_dry=0.1743 rms_fx=0.0980 peak=0.285 settle80dB=3blk(4ms) bitexact=3blk(4ms) tail_last0.5s=-200dB
macro 112  32  ok        diff=  0.563 rms_dry=0.1743 rms_fx=0.1082 peak=0.285 settle80dB=2blk(3ms) bitexact=2blk(3ms) tail_last0.5s=-200dB
macro 112  48  ok        diff=  0.120 rms_dry=0.1743 rms_fx=0.1613 peak=0.285 settle80dB=1blk(1ms) bitexact=1blk(1ms) tail_last0.5s=-200dB
macro 112  80  ok        diff=  0.285 rms_dry=0.1743 rms_fx=0.1336 peak=0.285 settle80dB=1blk(1ms) bitexact=1blk(1ms) tail_last0.5s=-200dB
macro 112  96  ok        diff=  0.568 rms_dry=0.1743 rms_fx=0.0992 peak=0.285 settle80dB=2blk(3ms) bitexact=2blk(3ms) tail_last0.5s=-200dB
macro 112 112  ok        diff=  0.852 rms_dry=0.1743 rms_fx=0.0832 peak=0.285 settle80dB=3blk(4ms) bitexact=3blk(4ms) tail_last0.5s=-200dB
macro 112 127  ok        diff=  1.118 rms_dry=0.1743 rms_fx=0.0930 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
macro 113   0  ok        diff=  1.348 rms_dry=0.1743 rms_fx=0.1576 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
macro 113  16  ok        diff=  1.011 rms_dry=0.1743 rms_fx=0.1260 peak=0.285 settle80dB=6blk(8ms) bitexact=6blk(8ms) tail_last0.5s=-200dB
macro 113  32  ok        diff=  0.674 rms_dry=0.1743 rms_fx=0.1176 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
macro 113  48  ok        diff=  0.337 rms_dry=0.1743 rms_fx=0.1366 peak=0.285 settle80dB=2blk(3ms) bitexact=2blk(3ms) tail_last0.5s=-200dB
macro 113  80  ok        diff=  0.269 rms_dry=0.1743 rms_fx=0.1377 peak=0.298 settle80dB=2blk(3ms) bitexact=2blk(3ms) tail_last0.5s=-200dB
macro 113  96  ok        diff=  0.539 rms_dry=0.1743 rms_fx=0.1095 peak=0.312 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
macro 113 112  ok        diff=  0.808 rms_dry=0.1743 rms_fx=0.0970 peak=0.327 settle80dB=6blk(8ms) bitexact=6blk(8ms) tail_last0.5s=-200dB
macro 113 127  ok        diff=  1.061 rms_dry=0.1743 rms_fx=0.1049 peak=0.341 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
macro 114   0  ok        diff=  0.124 rms_dry=0.1743 rms_fx=0.1741 peak=0.286 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
macro 114  16  ok        diff=  0.093 rms_dry=0.1743 rms_fx=0.1739 peak=0.285 settle80dB=6blk(8ms) bitexact=6blk(8ms) tail_last0.5s=-200dB
macro 114  32  ok        diff=  0.062 rms_dry=0.1743 rms_fx=0.1739 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
macro 114  48  ok        diff=  0.031 rms_dry=0.1743 rms_fx=0.1740 peak=0.285 settle80dB=2blk(3ms) bitexact=2blk(3ms) tail_last0.5s=-200dB
macro 114  80  ok        diff=  0.461 rms_dry=0.1743 rms_fx=0.2396 peak=0.428 settle80dB=2blk(3ms) bitexact=2blk(3ms) tail_last0.5s=-200dB
macro 114  96  ok        diff=  0.922 rms_dry=0.1743 rms_fx=0.3119 peak=0.572 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
macro 114 112  ok        diff=  1.382 rms_dry=0.1743 rms_fx=0.3874 peak=0.715 settle80dB=6blk(8ms) bitexact=6blk(8ms) tail_last0.5s=-200dB
macro 114 127  ok        diff=  1.814 rms_dry=0.1743 rms_fx=0.4597 peak=0.849 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
macro 115   0  ok        diff=  1.359 rms_dry=0.1743 rms_fx=0.1606 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
macro 115  16  ok        diff=  1.009 rms_dry=0.1743 rms_fx=0.1282 peak=0.285 settle80dB=6blk(8ms) bitexact=6blk(8ms) tail_last0.5s=-200dB
macro 115  32  ok        diff=  0.688 rms_dry=0.1743 rms_fx=0.1169 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
macro 115  48  ok        diff=  0.331 rms_dry=0.1743 rms_fx=0.1389 peak=0.285 settle80dB=2blk(3ms) bitexact=2blk(3ms) tail_last0.5s=-200dB
macro 115  80  ok        diff=  0.348 rms_dry=0.1743 rms_fx=0.1352 peak=0.285 settle80dB=2blk(3ms) bitexact=2blk(3ms) tail_last0.5s=-200dB
macro 115  96  ok        diff=  0.682 rms_dry=0.1743 rms_fx=0.1188 peak=0.285 settle80dB=4blk(5ms) bitexact=4blk(5ms) tail_last0.5s=-200dB
macro 115 112  ok        diff=  1.038 rms_dry=0.1743 rms_fx=0.1277 peak=0.285 settle80dB=6blk(8ms) bitexact=6blk(8ms) tail_last0.5s=-200dB
macro 115 127  ok        diff=  1.356 rms_dry=0.1743 rms_fx=0.1591 peak=0.285 settle80dB=8blk(11ms) bitexact=8blk(11ms) tail_last0.5s=-200dB
macro 116   0  ok        diff=  1.006 rms_dry=0.1743 rms_fx=0.0220 peak=0.285 settle80dB=67blk(89ms) bitexact=103blk(137ms) tail_last0.5s=-200dB
macro 116  16  IDENTICAL diff=  0.000 rms_dry=0.1743 rms_fx=0.1743 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
macro 116  32  IDENTICAL diff=  0.000 rms_dry=0.1743 rms_fx=0.1743 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
macro 116  48  IDENTICAL diff=  0.000 rms_dry=0.1743 rms_fx=0.1743 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
macro 116  80  IDENTICAL diff=  0.000 rms_dry=0.1743 rms_fx=0.1743 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
macro 116  96  IDENTICAL diff=  0.000 rms_dry=0.1743 rms_fx=0.1743 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
macro 116 112  IDENTICAL diff=  0.000 rms_dry=0.1743 rms_fx=0.1743 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
macro 116 127  IDENTICAL diff=  0.000 rms_dry=0.1743 rms_fx=0.1743 peak=0.285 settle80dB=0blk(0ms) bitexact=0blk(0ms) tail_last0.5s=-200dB
```
