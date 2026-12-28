# NO MANS GOR - hands-on audit (2026-12-27)

Who/how: the manager session played the current build (branch `twink-overnight`, HEAD 69adf75) in a visible Chrome tab on the Mac, served from the local no-store server on :8123, rendering ON at 1512x861. Poses came from the runner's `--shots` page script (`window.__P`), movement from the test harness keys (`T.kd/T.ku`, which dispatch real key events), screenshots by eye. Numbers are from the live page. Specs quoted are from `01-criticism-log.md` Part 2.

Headline: the game runs, lands, walks, docks and brawls without a console error, and the headless suite is 455 node / 45 browser green. Against his words it still fails on the things he repeats most: the look is flat and muddy rather than plush, the two buildings that matter are sharp-edged boxes (one of them 400 L away), the camera still leaves the building when he stands in the 7/11, the ship and the golum are blocky against the rounded player, and nothing he asked for has been confirmed by his eye. Three live-play defects were found that the headless tests never see.

## A. Live defects (tests pass, play fails)

| # | What happened in play | Spec it breaks | Evidence | Severity |
|---|---|---|---|---|
| L1 | Standing between the 7/11 counter and its door (the `seven` pose, `inside=true`), the camera sat OUTSIDE the store wall looking back in through the dithered roof; the player was drawn half through the wall. | 2026-11-28 "ENSSURE when going itto 7/11 ... no plaftorm goin across the vision"; camera [7] | screenshot: purple wall on the left edge, pad apron and pagoda tower in the middle of the frame, player at the right edge inside the dither | high |
| L2 | F in flight did nothing on the first three presses after lift-off (three sessions); `rev25.enterInteriorFlight()` returned false while `rev25.int` was still null; 200 frames later the same key entered the interior. From `landed` and from `foot`, F never toggles (by design: Z there). | 2026-11-28 "easy to switch between flying and exploring the ship"; HANDOFF "F in flight enters, instantly" | `enterInteriorFlight()` guard list `js/ship.js:8201` (resumePend / boarding / lazy `ensureInt`) | high (first impression of the one interior feature he kept) |
| L3 | After ~40 min of play and an exit from the ship interior (`ifoot`), the galaxy menu came back EMPTY: starfield + ship icon, no planets, no labels. Fresh-load exits from `fly`, `landed`, `foot` were fine (4 tries). Not reproduced on demand; the headless `subplanet` suite failed the same way in the 12-12 full run ("galaxy-view colours ... after: [0,0,0]"). | 2026-10-14 "back to website menu ... doesn't affect colors"; A26 | screenshot (black menu), `~/nmg-builder/browser-2026-12-12T*` subplanet clause | high, intermittent |
| L4 | Pose restore put the player inside the 7/11 with the SHIP marker reading 498 L while the ship was 0.45 L away (`hum.pos` to `land.sPos`). The pad marker on a wild landing reads 418 L (expected: the pad is the outpost, that one is fine). | markers must be trustworthy; A17/A24 "findable" | `dbg.markers()` vs measured | medium |
| L5 | Burger House on emgor-synth sits 405 L from the landing pad (village on metagor: 41 L; 7/11: on the apron). A player cannot see it from the pad and the walk is ~6 minutes. | 2026-11-12 Burger House "faithful ... enterable"; findable structures | `world.burgerHouse.pos` distance | medium |
| L6 | Z at the ship toggles between `landed` and `ifoot` depending on state (same key, two results in two sessions); the prompt says "Z · ENTER SHIP · HOLD LIFT OFF" both times. | one spine, predictable controls | observed twice | low |

## B. Aesthetic audit by spot (his spec: plushy / rounded / smooth / minimalist, big proportions, two materials + accent, clutter is a bug, "flowy", never "Roblox basic")

| Spot | Seen | Verdict vs spec |
|---|---|---|
| Galaxy menu (fresh) | 7 labelled parent planets with moons, violet black hole centre, soft palettes. | Meets the 2026-08-14 direction. The only part of the product he has approved. |
| Orbit (WEB SYNTHS) | A huge matte cream disc with a jagged polygon silhouette and a thin green rim; the pale sub-planets cluster within one radius. | The silhouette reads low-poly, not soft. Rim glow fine. |
| Landed noon, metagor | Flat olive plain, olive hills, olive lollipop trees on thin trunks, olive domes for rocks, lavender haze. Single hue across ground, flora, hills: nothing separates near from far except fog. | "Two materials" taken to the whole planet: it reads muddy, not minimal. His word for this in August was "muddy", the thing to never be. Fails. |
| Ground props | Large pale, almost white, flat "stone slab" shapes lie everywhere, including under the pad, inside the hut doorway, at the Burger House. They float a little above the terrain and look like paper cut-outs. | Clutter + a wrong material. The slab inside the hut is a placement bug. Fails. |
| Player | Rounded blob human, planet-tinted (olive on metagor, mint on emgor-synth), soft limbs. | Plush, round, chill. Meets. |
| Ship beside player | 5-6 H long, red/orange, boxy hull with greebles, turret, exposed legs, one leg in a dip so it sits tilted. | The one hard-edged, busy object next to a plush player. Scale is at his 4-5 H plan already; the LOOK is the gap. Fails the aesthetic, meets the size. |
| Village (10 huts) | White cube huts with big dark-violet rounded roofs, violet market canopy, maroon bench, pale paths, tiny villagers. | Close: rounded roofs + two tones + accent. Walls are still sharp cubes. Mostly meets. |
| Golum | A dark grey blocky monolith robot, taller than a hut, square eyes. | The most "Roblox" object in the game. Fails. |
| Hut interior | Camera inside the room, lavender walls, hanging lamp, table, bed with blue cover, dark door frame. Player fills a third of the frame and stands in front of everything; a pale slab clips through the doorway. | Camera adjusts (his 2026-11-26 ask): meets. Composition: the player blocks the room, the boom is too short. Partial. |
| 7/11 exterior (emgor-synth) | Big pale lavender box, flat roof, orange trim band, sign, glass front showing aisles, two NPCs by the door. Beside it a dark green asphalt apron with a visible straight lip above the ground, and a pagoda "tower" with a beacon. | Size: right. Shape: a sharp box, no rounding, no overhang softness. Apron lip is exactly "platform off the ground" by eye even if the collider is flush. Fails look, suspect on ground. |
| 7/11 interior | Lavender floor, cream shelves with NO goods on them, cashier counter, 2 shoppers, roof dithered open from above. | Shelves empty = the store reads dead; "shelves you grab from" show nothing to grab. The roof cutaway works. Partial. |
| Burger House exterior | A white shed with red trim and a flat dark roof, door 1.6 H, 405 L from the pad. | Smallest building in the game, box, not a recreation of the Dallas Burger House, not findable. Fails all three asks. |
| Ship interior | A flat teal rectangle floating in violet space with the partner creature glowing on a teal table, crates far away, purple far wall with a doorway. | Reads as a placeholder slab. "Cool ship interior" is not met. Fails. |
| Night + rain | Grey-violet dark sky, long white rain streaks, beacon columns glowing, mob tag "VAIVRAIBIAL L5" over the tower. Darkness is real. | Mood works; rain streaks are long and harsh (clutter). No mob was seen near the player in 400 frames. Partial. |
| HUD | Bottom marker row (icon + distance), one prompt pill, lingo chat line bottom-left, coin count bottom-right, profile chip top-left. | Minimal and legible. Meets. |
| GOR BRAWL | Pixel-art fighters, Plateau stage, timer; CPU L6 took an idle player from 0 to 116 % and three stocks in ~50 s. | Visual: coherent and nice. Difficulty: an idle player loses, so the 2026-11-26 "cpus easy" claim is not reproducible against a dummy; a hand test by him vs L8-9 is still the only valid check. |

## C. Numbers

| Measure | Value |
|---|---|
| Jetpack climb, hold Space 3 s | 8.4 H at 1 s, 18.0 H at 2 s, 27.6 H at 3 s; 0 negative frames, 0 acceleration jumps, FOV fixed at 55 |
| Jetpack fall from 27.6 H | 22.2 H left at 1 s, 1.7 H at 2 s, grounded at 3 s |
| Ship length / H | 3.7 (hull), 5.0-6.6 (mesh) |
| Doors | 7/11 2.39 H, hut 2.14 H, Burger House 1.6 H |
| Distances from pad | village 41 L (metagor), Burger House 405 L (emgor-synth), CVS 78 L (metagor) |
| Brawl idle test | CPU L6: 116 % dealt, 3 KOs, ~50 s |
| Galaxy exit | fine from fly/landed/foot on a fresh load (4/4); black once from ifoot after a long session |

## D. What the headless suite does not measure (why "green" and "sucks" coexist)

1. Camera placement is tested as "no wall between lens and head" and "boom <= 2.2 H", not "the lens is inside the room". L1 passes the LOS test and fails the eye.
2. Ground tests compare feet to the registered floor, not to the rendered apron lip he sees from 2 H away.
3. Material/colour tests count materials; nothing scores contrast between ground, flora and hills, so a whole-planet single hue passes.
4. Props are placed against terrain and structure footprints; nothing checks "prop inside a doorway" or "prop under the pad".
5. Interior toggle is tested after `T.step(60)` of flight with the module forced on; the first-press-after-lift-off path (L2) is never exercised.
6. Nothing exercises "exit to galaxy after 30+ minutes of state" (L3).
7. Every by-eye gate in TWINK-LOG ("VERIFY BY EYE") is still unchecked by him; 12-07 audit header still true: nothing since 2026-11-25 seen by the owner.
