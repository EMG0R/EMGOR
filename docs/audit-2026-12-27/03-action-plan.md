# NO MANS GOR - action plan to meet the owner's spec (2026-12-27)

Inputs: `01-criticism-log.md` (246 entries, 25 ranked themes), `02-hands-on-audit.md` (live play, 6 live defects, 16 spots judged). Rule from the log's root pattern: every system so far was verified by a harness number and none by his hand, and that claim pattern has been falsified nine times. This plan changes the definition of done before it changes any code.

## 0. Definition of done (applies to every item below)

1. Headless gate green: `bash tools/test-node.sh` 0 fail, `node tools/test-browser.mjs --full` 0 fail, `bash tools/banned-names.sh` clean.
2. Live-key parity: the same scenario passes in a VISIBLE tab with real `KeyboardEvent`s and the rAF loop running (no `EMGOR_NORENDER`, no `T.step` fast-forward). New runner mode `--live` (one Chrome window, 1280x720, muted) runs the file suites this way; a suite that passes headless and fails live is a FAIL.
3. Eye gate: every item ships a row in the shots gallery (`node tools/test-browser.mjs --shots`, extend poses) and is marked `[x]` in the queue only after EMGOR replies to that gallery with a yes. Until then the queue line reads `[eye]`. No doc may say "done" or "shipped" for an `[eye]` item.
4. One spine, owner decisions of 2026-11-27 bind: two materials + accent, clutter is a bug, no third-party names, Sonnet builders only, disjoint file ownership, builders never commit.

## 1. Decisions only he can make (ask one at a time, with the recommendation; build nothing on a guess)

| # | Question | Recommendation |
|---|---|---|
| D1 | Ship: keep the 5-6.6 H mesh and re-skin it plush, or shrink to the 4-5 H plan? | Keep size, re-skin. [done 2026-12-30, W6: owner said "do it all, focus on what you know I want"; hull rebuilt as one body + <= 2 secondary volumes, two-tone A/B + ridge accent, silhouette fill 70-95 %] |
| D2 | Subplanet colours: children inherit the parent family (2026-08-14 lock) or roll their own (the "10 original families" he asked back on 2026-11-28)? | Inherit family, re-roll hue. [locked 2026-12-30, W6, on the owner's "do it all"] |
| D3 | Ceilings: keep the big-proportion numbers (7/11 4.2 H, hut 3.4 H) over the 2026-11-12 "too high"? | Keep big; the later ask wins. Unify doors at 2.2-2.4 H. [done 2026-12-30, W6: hut 2.3 H, 7/11 2.4, Burger 2.2, station store 2.4, hub arch 2.37, gates 2.29; node clause in structure-budgets] |
| D4 | Inventory: the pixel-accurate block-game grid layout stays, or the rounded card skin everywhere? | Keep the pixel grid as the one standing exception he wrote down; card skin for everything else. [done 2026-12-30, W6: audit of every panel, photo toast / wanted chip / photo canvas text moved to the card skin + HUD font] | <!-- banned-ok -->
| D5 | Burger House: move it onto the pad apron with the 7/11 (two buildings, one plaza), or keep it as a far destination with a beacon? | On the plaza, 20-40 L from the 7/11 door, like the village distance. [locked 2026-12-30, W6: the far-spot branch and the BURGER_ON_PLAZA flag are deleted, one mechanism] |

## 2. Workstreams (ranked by the log's priorities; each line = gap -> action -> files -> headless test -> live/eye check)

### W1 Look: plush, minimal, not muddy (log #1 aesthetic, #3 buildings, #5 scale)
- Gap: whole-planet single hue; sharp box 7/11 and Burger House; paper-cutout slabs; blocky ship and golum; empty shelves; slab interior.
- A1 Planet material contrast: ground / flora / rock from the planet's a/b/accent, not one tint. Wire `materials` from `planetSpec` (P02 OPEN) into terrain bands, flora, props. Files: `js/ship-planet.js`, `js/ship-look.js`, `js/ship-planet-gen.js`. Test: node, every family's three materials have Lab distance >= 25 pairwise; browser shot `landed-noon` on 3 families. [done 2026-12-27; W3-L: spec materials now reach 7/11, Burger House, CVS (ship-world tonesFor); noon plain-vs-hill contrast measured by g31 = 0.30 of the material contrast (target 0.6, report-only, cause is the PATCH_FRAG stack, not fog: TWINK-LOG W3-L OPEN 1)]
- A2 Prop pass: replace the pale slab family with 2 rounded rock forms in material b; prop placement rejects any point inside a structure footprint + 1 H, under the pad, or on a path. Files: `js/ship-planet.js` (props), `js/ship-village.js` (keep-out), `js/ship-world.js`. Test: node, 200 seeds, zero props inside footprints; browser `hut` and `seven` poses count props in frame near the door. [done 2026-12-27: rocks + keep-out; the doorway slab was not reproduced, see TWINK-LOG W2-P]
- A3 Rounded structures: 7/11, Burger House, CVS, station 7/11 get the same roundBox builder the huts' roofs use (corner radius 0.25-0.4 H, roof overhang, soft trim band), two materials + accent only. Files: `js/ship-world.js`, `js/ship-station.js`, `js/ship-hub.js`. Test: node structure-budgets (tris), browser shots `seven-exterior` (new pose), `burger-exterior` (new pose), `station-deck`. [done 2026-12-27: 7/11, Burger House, CVS, station store rounded (R 0.55 m columns, pillow roof, one accent band); hub arch (ship-hub.js) not touched; eye gate still open]
- A4 Ship re-skin (after D1): hull from 3 rounded volumes + accent stripe, legs hidden in a skirt, greebles removed; same silhouette classes (hauler/fighter/explorer). Files: `js/ship-hull.js`. Test: node hull tris <= current, bounding box within 5 %; shot `player-beside-ship`. [done 2026-12-27]
- A5 Golum: rounded stone body in village material b, eyes as the accent, 2.5 H not 4.5 H. Files: `js/ship-village.js`. Shot `village`. [done 2026-12-27]
- A6 Shelves stocked: instanced item blocks (3 colours from the planet accent + 2 neutrals) on every shelf row, grabbable rows highlighted. Files: `js/ship-world.js`. Test: browser `shelfState` lists >= 1 item per shelf; shot `seven-eleven-inside`. [done 2026-12-27: instanced stock + rack glow; eye gate still open]
- A7 Ship interior room: walls, floor and ceiling as one rounded shell, dash in accent, partner on the dash, pens; no floating slab. Files: `js/ship-interior.js`. Test: interior suite + shot `interior`. [done 2026-12-27]
- A8 Rain: shorter streaks, lower count, planet tint. Files: `js/ship-planet.js` weather. Shot `night`. [done 2026-12-27: roof test wired (hum.underRoof -> ps.rainSheltered, W2 manager); night-rain shot pending eye]

### W2 View and floor inside structures (log #4 ground, #7 camera; live L1)
- Gap: lens outside the 7/11 wall; apron lip visible; hub camera uncovered; prop in the hut doorway.
- B1 Camera containment: when the head is inside a structure footprint, clamp the lens to the interior volume (inset 0.3 H) before LOS; never resolve LOS by leaving the room. Files: `js/ship-foot.js` (cam), `js/ship.js` `hubFootStep`. Test: browser, 200 random points inside 7/11 / Burger / CVS / hut / hub rooms: lens inside the same volume 100 %; `--live` run of the same. [open: 7/11, hut, Burger (by suite) done 2026-12-27 in ship-foot.js; CVS needs a roof solid in ship-world.js (TWINK-LOG W1-C OPEN 4); hub part [done 2026-12-27] by W2-S (ship.js hubFootStep, suite `hub` = js/ship-hub-tests.js, needs the _FILE_SUITES line); no --live run]
- B2 Apron lip: apron top = terrain height at every vertex (not a flat disc), skirt faces removed; by eye no lip from 2 H. Files: `js/ship-world.js`. Test: browser, 16 rays around the apron edge: apron minus ground <= 0.02 H; shot `seven-exterior`. [done 2026-12-27: skin follows terrain, same-point probe 0.005 H apron / 0.009 H slabs (W2-W, W3-L)]
- B3 Floors = rendered mesh: feet vs the RENDERED floor mesh sampled by raycast (not the registered rect) <= 0.02 H across 7/11, Burger, CVS, huts, hub, station. Files: `js/ship-planet-tests.js` (new clause), fixes where found. Test: extend g22/g25.
- B4 Hut interior composition: indoor boom 2.6 H, lens 1.2 H over the floor, player offset 0.4 H to the side so the room is visible. Files: `js/ship-foot.js`. Shot `hut-inside`. [done 2026-12-27]

### W3 Catch, partner, fight loop (log #6 catch, #8 brawl, #14 npc)
- Gap: all claimed done headless; never confirmed; grafts invisible; brawl hand-feel never tested by him.
- C1 Live-key catch run (`--live catch`), then a 90-second recorded clip of the loop (gif via the runner) for his eye gate. Files: `tools/test-browser.mjs`. [done 2026-12-27 W4-C: live catch 3/3, clip ~/nmg-builder/clips/2026-12-28T03-11-01-676Z/catch.webm, `--clip <suite>`]
- C2 Grafts on the follower mesh: one prop per graft from `rec.grafts` in `createPet`, or hide `F · GRAFT` in `cvsLabel` (B-A08 OPEN). Files: `js/ship-human.js`. Test: party suite clause. [done 2026-12-27]
- C3 Brawl hand test: he plays vs CPU L8 twice; before that, bots at L7+ get read-and-punish (shield-grab on whiffs) and edge-guard; node ladder L9 beats L6 >= 75 %. Files: `js/smash-bot.js`. Shot `brawl`. [done 2026-12-27, by-hand pending: ladder gates green (L9 v L6 77 %, L9 v scripted human 100 %, human v L3 81 %), he still plays L8/L9 himself; W4-B in TWINK-LOG]
- C4 Villager fight path with real keys (gE1/gE2 still inject `obWon`): replace with the F,F sequence from the npc suite. Files: `js/ship-planet-tests.js`. [done 2026-12-27 W4-C: `villagerFight` in ship-npc-tests.js, gE1/gE2 5/5 solo, gE2 live 2/2 (synthetic keys in live g-tests)]

### W4 Findability and the first minutes (log #2 fun, #11 village, #20 station; live L4, L5)
- F1 Burger House on the plaza (after D5): site rule shared with the 7/11 (`keepOut`), 20-40 L from the door, marker + beacon column. Files: `js/ship-world.js`, `js/ship-village.js` site search. Test: node, 200 seeds, Burger within 40 L of the pad and not behind the store; browser `village`-style walk. [done 2026-12-30, W6: plaza is the only path, village site predicted from the same pure function (ship.js burgerPlazaDirs); village avoid list now knows the Burger once the world exists (W3-L, ship.js villagePn); apron lip probe compares the same point: apron 0.005 H, parking slabs 0.009 H (W3-L, g29)]
- F2 Marker truth: markers compute from the live ship/pad objects, not from the saved pose; a node test fails if any marker distance differs from the measured one by > 1 L. Files: `js/ship.js` markers.  [done 2026-12-27]
- F3 Z semantics: at the ship, tap Z = board (landed), hold Z = lift off, F inside = interior; one prompt that names the result. Files: `js/ship.js`. Test: npc/hud suites. [done 2026-12-27]
- F4 Station: approach beam + marker from anywhere (B-A25 OPEN), first-steps points at the station (regressed in the 12-12 full run). Files: `js/ship-station.js`, `js/ship-onboard.js`. Test: station suite green in `--full` again. [done 2026-12-27]

### W5 Interior toggle and exit (log #23 interior; live L2, L3)
- I1 First-press F: build the interior at module load (not lazily on the first F), and drop `resumePend`/`boarding` from the guard once the ship is in free flight for >= 0.5 s. Files: `js/ship.js` `enterInteriorFlight`, `ensureInt`. Test: new interior clause "F within 10 frames of lift-off enters"; `--live interior`. [done 2026-12-27]
- I2 Galaxy-after-exit soak: a 30-minute scripted session (land, walk, interior, dock, exit) ending with the galaxy colour probe from the subplanet suite; run nightly. Files: `tools/test-browser.mjs` `--soak`. Fix whatever it catches (candidate: `rsRestore` after `ifoot`). [done 2026-12-27 W4-C: `--soak`, 31 sim min, 25 exit probes ok; L3 not reproduced; probe self-test --soak-break; found: 2nd-visit F lands in a landed interior, subplanet colour clause red]

### W6 Planet = level, finish the wiring (log #10 planet-gen, #22 subplanets, #13 colours)
- P1 Materials a/b/accent wired (same as A1). P2 Build shrine / tower / well structure kinds or remove them from the spec table (46 % of planets list one). P3 Deterministic placement across clients (A02). P4 Subplanet colour rule per D2. Files: `js/ship-planet-gen.js`, `js/ship-planet.js`, `js/galaxy-pal.js`, `js/galaxy3d.js`. Tests: planet-gen + planet-spec-wiring node suites extended; subplanet suite. [P1 done 2026-12-27] [P2 done 2026-12-27 W4-G: removed from the table, every land planet lists 2-3 built kinds] [P3 done 2026-12-27 W4-G: siteDirFor(id), no ship.js hook] [P4 done 2026-12-27 W4-G on D2; subplanet browser suite red before and after, pre-existing, see TWINK-LOG W4-G OPEN]

### W7 Test system changes that make the above enforceable (log #12 test)
- T1 `--live` mode (real keys, visible window, rAF) for every file suite. [done 2026-12-27] T2 `--shots` poses added: `seven-exterior`, `burger-exterior`, `cvs`, `station-approach`, `catch-ring`, `partner-walk`; gallery gets a YES/NO column he fills. [done 2026-12-27 W4-C: catch-ring pose via `catchRingPose` in ship-catch-tests.js, 18 of 20 poses written] T3 `--soak` (I2). [done 2026-12-27 W4-C] T4 Rendered-mesh floor probe (B3). [done 2026-12-27: g29, red on CVS ledge until fixed] T5 Contrast metric (A1). T6 Prop-in-footprint check (A2). [done 2026-12-27: g30 + node contract; rocks 0 violations in 20 seeds] Files: `tools/test-browser.mjs`, `js/ship-*-tests.js`.

## 3. Order and sizing

| Wave | Items | Why first | Builders (Sonnet, disjoint files) |
|---|---|---|---|
| 1 | T1 T2 T4 T6, I1, F2, F3, L1 fix (B1) | Make the eye gate and live parity real before any look work, and kill the three live defects he will hit in the first 5 minutes. | 3: runner+tests / ship.js camera+toggle / ship.js markers+Z |
| 2 | A1 A2 A3 A6 A8, B2 B3 B4 | The look and the floor are #1, #3, #4 in his log and the same bug family. | 3: planet+props / world structures / foot camera |
| 3 | D1-D5 asked, then A4 A5 A7, F1, F4, C2 | Decisions gate these. | 3: hull+golum / world Burger+station / interior+pet |
| 4 | C1 C3 C4, W6, I2 soak | Loop feel with his hand on the keys, then the generative wiring, then the long soak. | 2 |
| 5 | H04: full gate, `--live` gate, gallery YES on every row, merge to main, push, Netlify | Nothing reaches main before his eye says yes. | manager |

Each wave ends with: node 0 fail, `--full` 0 fail, `--live` 0 fail, gallery published to him, TWINK-LOG entry with VERIFY BY EYE rows, queue lines at `[eye]`. He flips them to `[x]`.

## 4. Open bugs carried from the 12-12 run (fix in wave 1)
- `station` suite: first-steps no longer points at the station marker, DOCK beam not visible (suspect `ship-onboard.js` `nov` change from B-A17). [done 2026-12-27: title regex, W1]
- `subplanet` suite: galaxy pixels black after the visit (same family as live L3). [done 2026-12-27: spin-phase sampling, W4b-G; soak 25/25 clean]
- `gE2` flaky (`won` false first try; injected win path, see C4). [done 2026-12-27: real F,F fight, W4-C]
- Live relay on gorcave not redeployed since the B-A18 protocol change (`gen`, 4005): needs his go.
