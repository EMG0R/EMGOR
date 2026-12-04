# OCTANOID print set (from octo1, audit 3, 2026-11-23)

Quantity is in each filename (`_x8` = print 8). Units mm. PETG.

| File | Qty | Notes |
|---|---|---|
| TOP_SHELL | 1 | 327 x 327 x 69. Needs a bed of at least 320 mm when turned 22.5 deg (Prusa XL, H2D at its limit, or a print service). Print top face down; support the leg cups and the USB cove. |
| FACE_EYE_1/2, FACE_MOUTH | 1 each | Second color; inlays into the top. |
| BOTTOM_LID | 1 | 12 countersunk M3 into heat-set inserts in the posts. |
| LEG | 8 | |
| REEL_FRAME / SPOOL / PAWL / RELEASE_BUTTON / SPRING_CAP | 8 each | One reel = one of each. |
| SLIPRING_SPACER_1mm / 2mm | 8 each | Only if the slip-ring capsule is longer than 15 mm: spacer thickness = extra length, under the flange. |

## Verified in CAD (audit 3)
- Interference with everything in place: only the pawl tip in the ratchet, the pawl spring preload, and the spring nub inside the spring.
- Spool turned a full 360 deg (fine steps across one tooth): touches only the pawl.
- Release: the pawl clears the teeth at -14 deg. Button travel 6 mm gives -16 deg; the hard stop at 8 mm gives about -21 deg. Pawl swings free to -24 deg.
- All STLs watertight. The thinnest walls left are sharp corners only (tooth crests, slot edges).

## Parts checks before assembly
- Pawl spring: OD 5 mm or less, ID at least 3 mm (it sits on a dia 2.8 nub). Free length 11-12 mm; solid length must be under 4.5 mm.
- Pawl pin: 3 x 14 mm steel dowel.
- Measure the slip-ring capsule length and add spacers to suit.
