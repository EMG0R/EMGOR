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
