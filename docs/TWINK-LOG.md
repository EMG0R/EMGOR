# TWINK LOG — overnight builder runs (2026-12-07)

Morning summary: (H04 writes it here)


## P01 Planet seed axes — 2026-12-08T21:49Z — uncommitted (Mac builder)
DONE: js/ship-planet-gen.js (pure, FNV-1a + mulberry as in pokemans-gen.js; hashStr copied, not exported there). Exports planetSpec, structureSet, familyOf, describeSpec, accentName, STRUCTURE_KINDS, MOB_KINDS, MOTIFS, SIZE_BANDS. Gas = no structures; store711 forced on lush/rocky; village+hub dropped hub 70 %. Mob sets and SIG_PARTS copied from ship-enemies.js / pokemans-gen.js (not exported).
TESTS: node 339 pass / 0 fail (329 before, +10 in tests/node/planet-gen.test.mjs); browser: n/a (pure module, not wired yet)
VERIFY BY EYE: none (no runtime consumer until P02/P03).
OPEN: banned-names.sh flags docs/audit-2026-12-07/backlog-candidates.md (pre-existing, not P01). Palette in galaxy3d is THREE.Color; pass node.pal.ramp / node.pal.acc directly (getHex accepted).


## P02 Structure placement reads planetSpec — 2026-12-08 — uncommitted (Mac builder)
DONE: ship.js specOf(node)/specHas() (cached per id + starter flag; look = ps.lookOf(node) + node.pal) -> PGEN.applySpecRules(planetSpec(...)). Starter (/metagor$/ or starterPick()) is forced to store711 + village, capped at 3 kinds. ship.dbg.planetSpec() -> { id, spec, line (describeSpec), unbuilt }.
CHANGED PER KIND (trace failures here):
- village: villageMake() returns (VG.fail=true) and sitesTick skips villageSite() when spec has no village -> no village, no site pad/beacon/marker. Hut count = max(4, round(base * density)) via createVillage opts.density (ship-village.js nHuts; rng draw count unchanged, density 1 = old layout). Floor is 4 not 3: createVillage returns null under 4 huts.
- hub: hubMake() returns (HB.fail=true) and sitesTick skips hubSpot() when spec has no hub -> no arch pad/beacon/marker/dungeon. (dbg hub.enter on a hubless planet now yields no hub.)
- burger: ship-world createWorld mods.structuresFor(node); buildBurger skipped when 'burger' not listed (world.burgerHouse null, layoutBurger guarded by `burger`). No hook = old behaviour.
- cvs: cvsEnsure returns when spec lacks cvs AND store711 (hasStructure rule). Existing icy exclusion kept.
- store711: NOT gated. Stores are one per outpost pad (ps outposts/columns/landing pads in ship-planet.js, not mine); removing them breaks pads. OPEN P02b. Spec-level store711 still drives the CVS rule.
- Pure helpers in ship-planet-gen.js: applySpecRules, hasStructure, scaledHutCount, UNBUILT_KINDS, unbuiltIn. Tests: tests/node/planet-spec-wiring.test.mjs (+5).
OPEN: materials a/b/accent not wired (no palette/tint arg in ship-village/hub/world; village uses ship-look TONES) -> P02b. shrine/tower/well not built: 3000 sampled seeds across 6 biomes, 1395 (46 %) list >=1 (shrine 697, tower 545, well 457); nothing substituted, so those planets simply have fewer buildings. Village only builds on lush/rocky (existing biome gate) so spec village on icy/lava/sea is a no-op. No V-scan hook found; describeSpec exposed only via dbg.
TESTS: node 341 pass / 3 fail; the 3 fails are tests/node/smash-bot.test.mjs (ladder table, L9 KO, low-vs-high tiers) from an uncommitted js/smash-bot.js edit by someone else, not P02. Browser g10 g17 g22 g23 gW3: not run (manager). banned-names: only the pre-existing backlog-candidates.md hits.
VERIFY BY EYE: planets missing a village/hub/burger; starter planet still has 7/11 + village; CVS beacon only where spec lists cvs or store711; small hut counts on low-density planets.

## T01 Headless browser runner — 2026-12-08T21:56Z — (uncommitted, Mac builder)
DONE: `tools/test-browser.mjs` (zero npm deps: node http static server + raw CDP over global WebSocket; Chrome = NMG_CHROME / Google Chrome.app / chromium; swiftshader relaunch if engine not ready in 60 s). `tools/test-all.sh` (node summary + browser). Render guard: `js/galaxy3d.js` frameStep `if (window.EMGOR_NORENDER) {} else if (composer && bloomOn)` (render call skipped, sim runs). Runner sets EMGOR_NORENDER=1 except g9 g25 g26 gH1 (`--render` = all). One runAll call per id (true per-test seconds), batches <= 4, fresh Chrome process per batch (a shared process leaked state: interior failed after gW3), interior always its own batch, failed id retried solo (pass = FLAKY). docs/HANDOFF.md "How to test" updated.
TESTS: node 342 pass / 2 fail (smash ladder table, HARNESS L9 KO; pre-existing, not touched); browser --only g1 PASS 2.4 s; --smoke g1 2.3 / g10 2.2 / gW3 1.2 / interior 4.8 s, total 14.9 s, 0 console errors; g9 PASS 53 s (render); g25 FAIL 5 s with and without rendering (worst_H 0, rows 7/11 points; a real test result, not the runner).
VERIFY BY EYE: none (tooling only).
OPEN: g25 fails on the Mac (see above). `--full` not run. test-node.sh output on node 26 prints `ℹ pass N` not `# pass N`; test-all.sh greps both, the handoff's `^# (pass|fail)` grep prints nothing on node 26.


## P03 POKEMANS family per planet — 2026-12-08 — uncommitted (Mac builder)
DONE: pokemans-gen.js: species() 3rd arg may be the family ({types,sizeBand,motif}) or opts.pokemansFamily; own rng stream (sd^0xfa31) so no-family output is byte-identical. Family adds: pair roll 0.85 (either order), motif roll 0.75 (added to sig, replaces last if 2 full), sizeK in band (small .6-.9, mid .9-1.2, large 1.2-1.6) multiplying bodyRecipe.h (before stat bias); sp.sizeK only present with a family. New exports planetRoster(seed, family, n=8) (ceil 75 % carry pair, ceil 70 % motif, slots seeded; kinds 'wild0..'), rosterSize(density) 6-10, SIZE_BAND_K.
pokemans-dex.js: noteRoster, completion(ids, caughtIds), planetProgress, claimDone (pf.dexDone[], pays once), DEX_REWARD 300.
ship.js: CHANGED WILD-SPAWN CALL = ptSpeciesOf(node, kind, tier) (~9417), used by gbMon (wild mon + catch) and dexSight. When specOf(node).pokemansFamily exists it now returns a CLONE of ptRoster(node)[hash25(nid:kind:tier) % n] instead of PKG.species(nid, kind, {biome, tier}); wild tier no longer changes the species stats (roster species carry own tier; level still 1 + sp.tier*2). Clone because gbMon rewrites bodyRecipe. dexRoster(pf,node) writes pf.dex.rosters[planetLabel] at first sight (dexSight) and at catch (gbCatch); dexDoneCheck(pf) at end of gbCatch -> toast 'DEX COMPLETE · <planet>' + addUnits(300). DEX tab header per planet shows 'caught / total' (+ check) (~6998). Profile field o.dexDone=[] in ensureProfile (~617); old saves load clean.
TESTS: node 350 pass / 2 fail (both tests/node/smash-bot.test.mjs, other builder); tests/node/pokemans-family.test.mjs 8 pass. banned-names: only pre-existing backlog-candidates.md. Browser not run (manager g24).
VERIFY BY EYE: wild creatures on one planet look alike (same motif part, similar scale) and show the same two types in the DEX; a creature met on another planet differs.
VERIFY BY EYE: DEX tab planet header reads e.g. 'PLANET · 3 / 8'; catching the last roster species shows one 'DEX COMPLETE · <planet>' toast and +300 gorCoin, not repeated on later catches.
OPEN: roster species caught before P03 have different ids, so old catches do not count toward a roster. Completion counts pf.pokemans (capped at PARTY_MAX; released/trimmed mons un-count, reward already paid stays). Guardian wilds (tier+1) also draw from the roster. The 'seen' creature kind -> species is now hash-picked, so two kinds can share a species.
