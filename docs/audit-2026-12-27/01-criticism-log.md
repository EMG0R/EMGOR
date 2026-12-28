# NO MANS GOR - criticism log and priorities (2026-12-27)

Basis: every owner quote, ask and decision about the game found in docs/HANDOFF.md (dated passes + the 'EMORY'S ASKS' ledger), docs/audit-2026-12-07/backlog-candidates.md, docs/audit-2026-11-25/*, docs/planet-aesthetic-audit.md, docs/feel-plan.md, docs/next-stage-plan.md, docs/mashup-plan.md, docs/ship-mode.md, docs/GORCAVE-QUEUE.md / -LOG.md, docs/TWINK-QUEUE.md / -LOG.md / -BUILD-HANDOFF.md, the EMORY memory files for this repo, and the verbatim owner messages of session 3edcfa80 (2026-11-26 .. 2026-12-27; message queue entries included). 246 entries: 178 verbatim, 33 condensed-in-source, 29 doc paraphrases (his words not preserved), 6 decisions.

Caveat: session transcripts before 2026-11-26 no longer exist, so earlier quotes come from the docs that recorded them. Three consequences: (1) ledger quotes (HANDOFF) are verbatim but undated (compiled ~2026-10-07..13) and sit in the undated block; (2) entries marked 'condensed in source' come from backlog-candidates.md, which elided his words with '...' and scrubbed third-party names to working names (the raw `user-notes.txt` it cites is gone); (3) 'doc paraphrase' entries record an ask the doc attributes to him without his wording. Dates: session timestamps are UTC as extracted (his 2026-11-28 05:xx messages are the evening of 2026-11-27 local, which the docs call the 2026-11-27 spine cut); doc-sourced dates are the doc's own. Quotes keep his typos. Lines containing third-party names carry `banned-ok` so tools/banned-names.sh stays clean.

Severity (sev) per entry: 1 plain ask, 2 complaint or repeat ('still', 'never', 'guarantee', 'does not work', 'sucks'), 3 profanity or compounded emphasis. Score (Part 3) = sum over entries of kind weight (verbatim 1.0, condensed 0.8, paraphrase 0.5, decision 0) x sev x recency (0.25 at 2026-08-12 rising to 2.0 at 2026-12-27) x 0.05 if the ledger marks the ask done.

Non-game messages from the same sessions (papers, reels, cod app, PMOR, octonoid, spacing of paper diagrams, emulator in cod, tubescreamer) were skipped. docs/playtest-1.md and playtest-2.md are agent playtests, not owner statements; they are not logged here.

---

## PART 1 - THE LOG (chronological, oldest first)

- **2026-08-12** "i want lots of agents just making it look good" - [process] [site] [aesthetic] - memory/projects/EMGOR_ONLINE/site-work-style.md - sev 1
- **2026-08-12** (doc paraphrase, no verbatim) priority order he stated: organization + functionality + looks first; documentation and write-ups later - [process] [site] - memory/projects/EMGOR_ONLINE/site-work-style.md - sev 1
- **2026-08-12** "i fucking said that before" - [site] [process] [aesthetic] - memory/projects/EMGOR_ONLINE/site-work-style.md (about generated/rendered visuals of his hardware; second time, emphatic; render agent killed mid-task) - sev 3
- **2026-08-12** "none of this is done... shipped is bad name" - [site] [process] - memory/projects/EMGOR_ONLINE/site-work-style.md (rejected a 'SHIPPED' flagship planet that called in-progress projects done) - sev 2
- **2026-08-14** "make them ACTUALLY LOOK LIKE PLANETS FROM NO MANS SKY" - [aesthetic] [planet-gen] [site] - memory/projects/EMGOR_ONLINE/planet-overhaul-2026-08.md - sev 2
- **2026-08-14** [decision] Art direction locked with him: ~10 curated soft-saturated duotone/tritone palettes, never muddy; children inherit the parent's palette family with re-rolled hues (his requirement); near-black violet background; look-only change - [decision] [colours] [subplanets] [aesthetic] - memory/projects/EMGOR_ONLINE/planet-overhaul-2026-08.md - sev 1
- **2026-08-14** (doc paraphrase, no verbatim) feedback after first overhaul: sub-planets too big, black hole too flat/white, planets too bright/washed - [aesthetic] [scale] [colours] - memory/projects/EMGOR_ONLINE/planet-overhaul-2026-08.md - sev 1
- **2026-09-30** (doc paraphrase, no verbatim) Rev 2 after his first flight: mouse has latency he does not want (direct, no smoothing) - [flight] - docs/ship-mode.md Rev 2 - sev 1
- **2026-09-30** (doc paraphrase, no verbatim) Rev 2: ship must be much smaller next to planets and much more detailed - [scale] [flight] [aesthetic] - docs/ship-mode.md Rev 2 - sev 1
- **2026-09-30** (doc paraphrase, no verbatim) Rev 2: planets should take noticeably longer to reach - [scale] [flight] - docs/ship-mode.md Rev 2 - sev 1
- **2026-09-30** (doc paraphrase, no verbatim) Rev 2: drop the infinite procedural generation for now (bounded space, can get pretty far) - [planet-gen] - docs/ship-mode.md Rev 2 - sev 1
- **2026-09-30** (doc paraphrase, no verbatim) Rev 2: priority is ENEMIES with a difficulty curve, and death -> restart - [combat] [fun] - docs/ship-mode.md Rev 2 - sev 1
- **2026-10-01** "why is there still a NO MANS GOR planet? it should be a much larger ship that I can click on, then it zooms into it and the perspective shifts." - [flight] [aesthetic] [site] - docs/ship-mode.md Rev 8 - sev 2
- **2026-10-01** (doc paraphrase, no verbatim) Rev 9 brief: ramp difficulty 4x faster; enemies must flee after enough hits so they cannot be killed head-on - [combat] - docs/ship-mode.md Rev 9 - sev 1
- **2026-10-01** (doc paraphrase, no verbatim) Rev 9 brief: Shift/Space work in reverse; speed vignette far subtler, add Star Wars star streaks - [flight] [aesthetic] - docs/ship-mode.md Rev 9 - sev 1
- **2026-10-01** (doc paraphrase, no verbatim) Rev 9 brief: real propulsion exhaust and bolts with depth, cheap; camera shake on hit and a touch on fire - [combat] [flight] [aesthetic] - docs/ship-mode.md Rev 9 - sev 1
- **2026-10-01** (doc paraphrase, no verbatim) Rev 9 brief: ship weight back to an exponential curve (heavier than now, faster than NMS); research NMS combat criticisms and beat them - [flight] [combat] [fun] - docs/ship-mode.md Rev 9 - sev 1
- **2026-10-01** (doc paraphrase, no verbatim) Rev 18: landing still isn't right; needs a smoother transition, a guaranteed entrance below the atmosphere, different flying logic with lots of air above the surface, and big, interesting, GUARANTEED stable surfaces - [flight] [ground] - docs/ship-mode.md Rev 18 - sev 2
- **2026-10-02** (doc paraphrase, no verbatim) summary panels on a planet with subplanets do not work in the galaxy UI; he asked for this to be noted (papers get their own leaf child planet) - [subplanets] [site] - memory/projects/EMGOR_ONLINE/no-summary-on-parent-planets.md - sev 1
- **2026-10-02** (doc paraphrase, no verbatim) Rev 19 play report: landing failed on the orange planet; ground was see-through on a jellyfish planet; never found the way out of the ship; wave 20 spawned 3 bosses on top of each other that did not approach; bolts slower than the ship and not hitting bosses; bosses should be abstract and scary; entry/exit vibration far too strong - [ground] [flight] [combat] - docs/ship-mode.md Rev 19 - sev 2
- **2026-10-03** "combat is so boring i need the game to be more fun" - [combat] [fun] - docs/HANDOFF.md ledger (Combat), rev 20-21 era; date = Rev 21 'make it FUN' section docs/ship-mode.md - sev 2
- **2026-10-06** (doc paraphrase, no verbatim) Brawl rules: NO items in fights (remove the item spawner); the stage is ALWAYS where the fighters were standing in the world (terrain line through both players, that planet's sky); no hand-made stages in-world - [brawl] - docs/ship-mode.md 'Brawl rules (Emory, 2026-10-06)' - sev 1
- **2026-10-06** (doc paraphrase, no verbatim) Rev 29: 7/11 + Burger House redo with correct colours/shapes (7/11 white box, orange/green/red stripe, glass front; Burger House 1950s red/white stand), interior scale x2.5, tall ceilings for the jetpack - [buildings] [scale] - docs/ship-mode.md Rev 29 - sev 1
- **2026-10-06** (doc paraphrase, no verbatim) Rev 29: foot movement walk = old run speed, run (Shift) = 2x, never through the ground; jetpack flight: hold Space 2 s -> FLIGHT mode, orientation follows the mouse like the ship - [jetpack] [controls] [ground] - docs/ship-mode.md Rev 29 - sev 1
- **2026-10-06** (doc paraphrase, no verbatim) Rev 29: orbits freeze while in the game (planets stand still like real life) - [flight] [planet-gen] - docs/ship-mode.md Rev 29 - sev 1
- **2026-10-06** (doc paraphrase, no verbatim) Rev 30: everything from the mashup/smash plans is IN the main game; inventory = accurate Minecraft survival inventory with a CHARACTER tab - [mashup] [economy] [hud] - docs/ship-mode.md Rev 30 - sev 1 <!-- banned-ok -->
- **2026-10-06** (doc paraphrase, no verbatim) 'Multiplayer is a requirement, not a feature': every new system ships with its two-window test or it does not ship - [multiplayer] [process] - docs/ship-mode.md Rev 30 (2026-10-06) - sev 2
- **2026-10-07** (doc paraphrase, no verbatim) POKEMANS ask: every planet creature becomes a catchable, fully procedural species; weaken it (foot weapon/melee) then throw a gor ball; ONE active at a time follows you and fights beside you; trainers; PvP over the relay; 'NOT in Brawl for now' - [catch] [fun] - docs/mashup-plan.md 'POKEMANS (added 2026-10-07, Emory)' - sev 1
- **2026-10-07** (doc paraphrase, no verbatim) Villages (his 'latest ask' in the 10-13 handoff): houses NOT destroyable; village guardians like iron golems (big slow protectors that fight mobs and anyone who hits a villager); villagers with homes, day/night routines, trader, elder quests - [village] [mobs] [npc] - docs/HANDOFF.md 'Emory's standing rules' + 'Villages' spec (written 2026-10-13) - sev 1
- **2026-10-14** "NPCs can all hit fight button ... win u get some money" (condensed in source; his words elided/scrubbed by the doc) - [npc] [brawl] [economy] - docs/audit-2026-12-07/backlog-candidates.md A12 - sev 1
- **2026-10-14** "back to website menu ... doesn't affect colors differently" (condensed in source; his words elided/scrubbed by the doc) - [colours] [subplanets] - docs/audit-2026-12-07/backlog-candidates.md A26 - sev 1
- **2026-10-14** "can't find space station intergalactic 7/11" (condensed in source; his words elided/scrubbed by the doc) - [station] - docs/audit-2026-12-07/backlog-candidates.md A25 - sev 2
- **2026-10-14** "jetpack activates by holding space bar" (condensed in source; his words elided/scrubbed by the doc) - [jetpack] [controls] - docs/audit-2026-12-07/backlog-candidates.md A19 - sev 1
- **2026-10-14** "just can't find NPC" (condensed in source; his words elided/scrubbed by the doc) - [npc] - docs/audit-2026-12-07/backlog-candidates.md A24 - sev 2
- **2026-10-14** "structures ... move under my feet ... orbit should be undetectable" (condensed in source; his words elided/scrubbed by the doc) - [ground] [village] - docs/audit-2026-12-07/backlog-candidates.md A36 (also 'need real surface of plannet vibe') - sev 2
- **2026-10-14** "need real surface of plannet vibe" (condensed in source; his words elided/scrubbed by the doc) - [ground] [aesthetic] - docs/audit-2026-12-07/backlog-candidates.md A36 - sev 1
- **2026-10-14** "when im far from plannet rendering is painfully bad" (condensed in source; his words elided/scrubbed by the doc) - [perf] [aesthetic] - docs/audit-2026-12-07/backlog-candidates.md A35 - sev 2
- **2026-10-14** (doc paraphrase, no verbatim) Jetpack, mid-pass ask: climb ramps 1x -> 3.5x over 1.2 s of Space; Shift in the air dives; FLIGHT-mode Shift alone pulls down; landing crouch + dust + thump - [jetpack] - docs/HANDOFF.md 2026-10-14 structures pass ('Jetpack (Emory mid-pass ask)') - sev 1
- **2026-10-14** (doc paraphrase, no verbatim) Plan item recorded as his: ship ~4-5 H long (it was ~11 H at H_RATIO 0.09; H = 0.09 L hard-coded in ~90 places) - [scale] - docs/HANDOFF.md 2026-10-14 surface pass 'NOT done: ship ~4-5 H long' - sev 1
- **2026-10-15** (doc paraphrase, no verbatim) HEALING: NO potions / upgrade consumables; a POKEMANS that survives is auto-healed; one that faints is DEAD until revived at a POKEMANS CVS (pharmacy look) with a REVIVE counter and a free HEAL counter 'for the vibe' - [catch] [decision] [economy] - docs/next-stage-plan.md A3 'HEALING (Emory 2026-10-15)'; backlog F 'Upgrade potions (owner said no, 2026-10-15)' - sev 1
- **2026-10-15** "each character totally different" (condensed in source; his words elided/scrubbed by the doc) - [mashup] [decision] - docs/audit-2026-12-07/backlog-candidates.md F (void after the 2026-11-27 cut) - sev 1
- **2026-10-15** "N64 MARO exact mechanics" (condensed in source; his words elided/scrubbed by the doc) - [mashup] [decision] - docs/audit-2026-12-07/backlog-candidates.md F (void after the 2026-11-27 cut) - sev 1
- **2026-10-15** "fractal block craft / ant man" (condensed in source; his words elided/scrubbed by the doc) - [mashup] [decision] [planet-gen] - docs/audit-2026-12-07/backlog-candidates.md F; docs/next-stage-plan.md B 'as you get smaller there are more planets' (cut 2026-11-27) - sev 1
- **2026-11-01** "guarantee NPCs are accessible and able to interact with how I want, easily" - [npc] - docs/GORCAVE-QUEUE.md Q29 (backlog A24 dates the same ask 2026-11-02, condensed 'guarantee NPC are accessible and able to interact') - sev 2
- **2026-11-02** "where is my space station 7/11 with docking sequence" - [station] - docs/GORCAVE-QUEUE.md Q30 (backlog A25 dates it 2026-11-02) - sev 2
- **2026-11-06** "feels like shit, feels vibecoded, clunky." - [fun] [aesthetic] [camera] - docs/feel-plan.md header ('Owner verdict after playing 3e8d68b') - sev 3
- **2026-11-06** "characters and ships feel too small" (condensed in source; his words elided/scrubbed by the doc) - [scale] - docs/audit-2026-12-07/backlog-candidates.md A20 - sev 2
- **2026-11-06** "characters look like roblox ... more round and chill" (condensed in source; his words elided/scrubbed by the doc) - [aesthetic] [scale] - docs/audit-2026-12-07/backlog-candidates.md A20 - sev 2
- **2026-11-06** "could not catch POKEMANS with the balls" (condensed in source; his words elided/scrubbed by the doc) - [catch] - docs/audit-2026-12-07/backlog-candidates.md A07 - sev 2
- **2026-11-06** "cpus can't beat me ... feels awful" (condensed in source; his words elided/scrubbed by the doc) - [brawl] - docs/audit-2026-12-07/backlog-candidates.md A10 - sev 2
- **2026-11-06** "make gravity normal ... bigger stage" (condensed in source; his words elided/scrubbed by the doc) - [brawl] - docs/audit-2026-12-07/backlog-candidates.md A10 - sev 1
- **2026-11-06** "bigger stage / smaller characters" (condensed in source; his words elided/scrubbed by the doc) - [brawl] - docs/audit-2026-12-07/backlog-candidates.md A11 - sev 1
- **2026-11-06** "game got all zoomed in idk why" (condensed in source; his words elided/scrubbed by the doc) - [camera] - docs/audit-2026-12-07/backlog-candidates.md A34 - sev 2
- **2026-11-06** "platform outside the store still walk throughable" (condensed in source; his words elided/scrubbed by the doc) - [ground] [buildings] - docs/audit-2026-12-07/backlog-candidates.md A14 - sev 2
- **2026-11-06** "still no actual ground in the stores" (condensed in source; his words elided/scrubbed by the doc) - [ground] [buildings] - docs/audit-2026-12-07/backlog-candidates.md A15 - sev 2
- **2026-11-06** "text over screen telling you what to do suck aesthetically" (condensed in source; his words elided/scrubbed by the doc) - [hud] [aesthetic] - docs/audit-2026-12-07/backlog-candidates.md A21 - sev 2
- **2026-11-06** "way stronger aesthetic and feel in general" (condensed in source; his words elided/scrubbed by the doc) - [aesthetic] [fun] - docs/audit-2026-12-07/backlog-candidates.md A21 - sev 1
- **2026-11-06** (doc paraphrase, no verbatim) Round 2/3 'owner playtest complaints' (manager summary): pad discs/grounding, scale retune (walk 6/run 13, H_RATIO 0.27), POKEMANS real ball + aim assist + catch floors, HUD tokens, store/hut floors as foot solids, jetpack for all styles, round capsule rigs, GOR BRAWL overhaul (constant gravity, 12 H stage, utility CPU hard) - [ground] [scale] [catch] [hud] [jetpack] [brawl] [aesthetic] - docs/GORCAVE-LOG.md 'MANAGER ROUND 2 + 3 - 2026-11-06' - sev 1
- **2026-11-12** "platform outside the 711 and burger house is STILL off the ground" (condensed in source; his words elided/scrubbed by the doc) - [ground] [buildings] - docs/audit-2026-12-07/backlog-candidates.md A14; docs/GORCAVE-QUEUE.md Q55 ('STILL off the ground after fc2daef (g23 passes, owner sees a gap)') - sev 3
- **2026-11-12** "GUARANTEE the ground of the stores is the actual ground" (condensed in source; his words elided/scrubbed by the doc) - [ground] [buildings] - docs/audit-2026-12-07/backlog-candidates.md A15 - sev 3
- **2026-11-12** "have to battle a POKEMANS to catch it" (condensed in source; his words elided/scrubbed by the doc) - [catch] - docs/audit-2026-12-07/backlog-candidates.md A07 - sev 1
- **2026-11-12** "fight sequence or deal aren't working" (condensed in source; his words elided/scrubbed by the doc) - [npc] [brawl] - docs/audit-2026-12-07/backlog-candidates.md A12; docs/GORCAVE-QUEUE.md Q57 ('not working for the owner') - sev 2
- **2026-11-12** "jetpack too loud" (condensed in source; his words elided/scrubbed by the doc) - [jetpack] - docs/audit-2026-12-07/backlog-candidates.md A19; docs/GORCAVE-QUEUE.md Q59 - sev 1
- **2026-11-12** "make burger house enterable ... recreate that inside and out" (condensed in source; his words elided/scrubbed by the doc) - [buildings] - docs/audit-2026-12-07/backlog-candidates.md A33; docs/GORCAVE-QUEUE.md Q61 (modelled on the real Burger House on Mockingbird Lane, Dallas) - sev 1
- **2026-11-12** "ship moves too fast when on planet ... too easy to miss 711" (condensed in source; his words elided/scrubbed by the doc) - [flight] [station] - docs/audit-2026-12-07/backlog-candidates.md A32; docs/GORCAVE-QUEUE.md Q58 - sev 1
- **2026-11-12** "ship should break trees apart that it hits" (condensed in source; his words elided/scrubbed by the doc) - [flight] [fun] - docs/audit-2026-12-07/backlog-candidates.md A31; docs/GORCAVE-QUEUE.md Q56 - sev 1
- **2026-11-12** "beacon towards other players that is colored to them ... multi player works" (condensed in source; his words elided/scrubbed by the doc) - [multiplayer] [hud] - docs/audit-2026-12-07/backlog-candidates.md A18 - sev 2
- **2026-11-12** "ceilings too high" - [buildings] [scale] - docs/audit-2026-11-25/audit-buildings.md ('Q60 owner request'); docs/GORCAVE-QUEUE.md Q60 (door 1.2 H, ceiling 1.6-1.8 H). Reversed 2026-11-26: he now wants bigger. - sev 1
- **2026-11-20** "the planet vibe is too Roblox basic; I need way more minimalist and flowy." - [aesthetic] [planet-gen] [colours] - docs/planet-aesthetic-audit.md line 3 ('Owner's verdict'); backlog A22 condensed 'way more minimalist and flowy ... too roblox basic' - sev 3
- **2026-11-21** "more rounded edges with a more minimal aesthetic" (condensed in source; his words elided/scrubbed by the doc) - [aesthetic] [buildings] - docs/audit-2026-12-07/backlog-candidates.md A13/A23 (also condensed 'more rounded edges ... minimal') - sev 2
- **2026-11-24** "never seen a village ... beacon toward villages" (condensed in source; his words elided/scrubbed by the doc) - [village] - docs/audit-2026-12-07/backlog-candidates.md A17 - sev 2
- **2026-11-26** 01:50Z "the game looks fucked up, platform goes through the 7/11, i have never been able to catch a pokemon or battle them, going into villlager house doesn't adjust camera at all to see inside i want buildings to feel bigger and plushier in general and be more interactive, full audit the game it totally sucks rn also the smashbors game is not fun to play i want faster motion and the cpus to actually be hard to beat they are easy rn havent done pokemon battle yet so much of it is trash dogshit vibecoded ivbes i need full audit and huge overhauls / ifxes to guarantee strong plushy / rounded / smooth / minimalist asthetics w well proportioned buildings use what we have as referecne and where possible but subagents sonnet only to audit gameplay vibe and to fix it audit first on areas to improve, make suggestions in general" - [ground] [catch] [camera] [buildings] [brawl] [aesthetic] [fun] [village] [process] [scale] - owner-msgs.md (session 3edcfa80) - sev 3 <!-- banned-ok -->
- **2026-11-26** 01:53Z "just the catching mechanism stragiht up does not wrok for pokemons" - [catch] - owner-msgs.md (session 3edcfa80) - sev 3 <!-- banned-ok -->
- **2026-11-26** 01:57Z "you should have to fight the pokemon with your blaster to be able to catch it, then when you get it low on health it is more likely to be caught by ball jsut like real pokemon when u do this ur current 1 pokemon should hop out and help u. you can catch many pokemon but the item in pack is just pokedex which lets u infinitely select which pokemon u use type shit and that one can get out and walk around w you on your ship etc. also i want a variety in size but pokmeon closer to human height generally and more variation in them" - [catch] [scale] [fun] - owner-msgs.md (session 3edcfa80) - sev 2 <!-- banned-ok -->
- **2026-11-26** 01:58Z "use max 2 subagents now" - [process] - session jsonl queue-operation (queued while a builder ran; also in context summary 1) - sev 1
- **2026-11-26** 02:00Z "go u can use 3 subagents" - [process] - owner-msgs.md (session 3edcfa80) - sev 1
- **2026-11-26** 04:05Z "i hve more spcae now right? continue and push" - [process] - owner-msgs.md (disk had been full, 607 MB free) - sev 1
- **2026-11-26** 04:07Z "bruh when i fly jetpack it like glitches out i need focus on total like fast feeling, simple feeling wayy more simple in general asthetically and build wise on plannets especially, and is there a way for every planet to be generatively developed or like how can we make the game actually fun to play in the long term" - [jetpack] [aesthetic] [planet-gen] [fun] [buildings] - owner-msgs.md (session 3edcfa80) - sev 2
- **2026-11-27** [decision] ONE spine. CUT, never resurrect: mashup movement styles (MARO/JOSHI/STEEV/SONIK, /char), STEEV blocks, crew pods + mission board, convoys/derelicts, fractal depth dive. (GOR BRAWL keeps its own fighters.) - [decision] [mashup] - docs/HANDOFF.md top note ('2026-11-27 spine cut'); docs/TWINK-BUILD-HANDOFF.md 'Owner decisions that bind you (2026-11-27, final)'; docs/audit-2026-11-25/changes-spine.md - sev 2
- **2026-11-27** [decision] KEEP: subplanets, several night mobs, ship interior with the instant F toggle, POKEMANS catch loop (blaster fight -> low HP -> GOR BALL), GOR BRAWL, 7/11 + Burger House + CVS + village + hub + station, the 10 original planet colour families - [decision] [subplanets] [mobs] [interior] [catch] [brawl] [village] [station] [colours] - docs/HANDOFF.md top note ('2026-11-27 spine cut'); docs/TWINK-BUILD-HANDOFF.md 'Owner decisions that bind you (2026-11-27, final)'; docs/audit-2026-11-25/changes-spine.md - sev 2
- **2026-11-27** [decision] Aesthetic: plushy / rounded / smooth / minimalist, big well-proportioned buildings, high ceilings, full visibility (never a pad plate, wall or roof across the camera), slow generative vibe. Two materials + one accent per structure. Clutter is a bug. - [decision] [aesthetic] [buildings] [camera] - docs/HANDOFF.md top note ('2026-11-27 spine cut'); docs/TWINK-BUILD-HANDOFF.md 'Owner decisions that bind you (2026-11-27, final)'; docs/audit-2026-11-25/changes-spine.md - sev 2
- **2026-11-27** [decision] Names: POKEMANS, GOR BALL, GOR BRAWL, gorCoin. No third-party character/game names anywhere (banned-names.sh stays clean). Short, factual docs; no hype words in commits or logs. - [decision] [process] - docs/HANDOFF.md top note ('2026-11-27 spine cut'); docs/TWINK-BUILD-HANDOFF.md 'Owner decisions that bind you (2026-11-27, final)'; docs/audit-2026-11-25/changes-spine.md - sev 1
- **2026-11-27** [decision] Next pass announced (planet = level): seeded structure set per planet (max 3 structure types, 2 materials + 1 accent), planet-specific POKEMANS family, dex completion per planet, gorCoin -> ship range -> farther planets, daily event planet - [decision] [planet-gen] [fun] [catch] [economy] - docs/audit-2026-12-07/backlog-candidates.md A01-A06 ('announced next pass 2026-11-27'); context summary 1 - sev 1
- **2026-11-28** 05:16Z "what is the cut list what do u need from me" - [process] [decision] - owner-msgs.md (session 3edcfa80) - sev 1
- **2026-11-28** 05:28Z "there need to be subplannets for my menu structure thing, also colors got changed of plannets sometime recently need them back to where they were i liked them before, i want multipe night mobs the rest can probably cut i just want cool ship interior still but easy to switch between flying and exploring the shipt" - [subplanets] [colours] [mobs] [interior] [decision] - owner-msgs.md (session 3edcfa80) - sev 2
- **2026-11-28** 05:29Z "make sure it is all one spine tho and ENSSURE when going itto 7/11 and stuff there is no plaftorm goin across the vision this is an old bug we need to be fine i want full visibility and cool vibes like again total asthetic redesign into minialist movement and visual, nice big proportions high celings etc and yea vibe" - [camera] [ground] [buildings] [aesthetic] [scale] [decision] [fun] - session jsonl queue-operation + context summary 2 (not in owner-msgs.md) - sev 3
- **2026-12-07** 13:15Z "i want a huge like backlog completion plan and everything, testing, all my notes that have gone unfufilled audit it and find what there is left to do, then  i want a massive like agent on twink neptr to be launched to handle everything for it overnight while computer is asleep then i can wake up and transfer back to you and see my game working fully how it should, include rigorous test suite that is toekn efficient works long not fast but sturdy and efficient" - [test] [process] [fun] - owner-msgs.md (session 3edcfa80) - sev 2
- **2026-12-07** 13:21Z "i need to get off the mac asap pass it off to twink to work on all night asap" - [process] - owner-msgs.md (session 3edcfa80) - sev 1
- **2026-12-07** 13:22Z "do u need to install chromium claude extention or something" - [process] [test] - session jsonl queue-operation - sev 1
- **2026-12-07** 13:26Z "pass off to twink so you just come back when it is done" - [process] - owner-msgs.md (session 3edcfa80) - sev 1
- **2026-12-08** 21:46Z "it failed just do it all yourself now no twink" - [process] - owner-msgs.md (session 3edcfa80) - sev 2
- **2026-12-08** 22:37Z "close all the tests stop them for now pause" - [process] [test] - owner-msgs.md (session 3edcfa80) - sev 1
- **2026-12-08** 22:37Z "close their tabs too" - [process] [test] - session jsonl queue-operation - sev 1
- **2026-12-12** 00:07Z "continue working on here backlog right" - [process] - owner-msgs.md (session 3edcfa80) - sev 1
- **2026-12-12** 00:09Z "make ure test stuff tabs are always muted in chrome" - [process] [test] - session jsonl queue-operation - sev 1
- **2026-12-12** 04:46Z "stop now" - [process] - owner-msgs.md (session 3edcfa80) - sev 1
- **2026-12-27** 23:48Z "do u hve backlog? i want a file to be generated from all of the criticism i have ever given into a priorities list then i want you to personally audit the game and find areas where it does not meet my specifications and create an action plan to guarantee all of the functionality and asthetic i want is present, digging depe into the flaws" - [process] [fun] - owner-msgs.md (session 3edcfa80) - sev 2
- **2026-12-27** 23:50Z "like huge log of our convo vibe for the criticism" - [process] - session jsonl queue-operation - sev 1

### Undated (HANDOFF ledger, compiled ~2026-10-07..13, and standing rules)

Ledger quotes are his dictation with typos kept; the bracket at the end of each source is the ledger's own status (done / not done). Section order = ledger order.

- **undated** "a space ship you can click on and when you do, it transforms the site into a full web game level game. completely based on the space ship mechanics / controls of no mans sky" - [flight] [site] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [done] - sev 1
- **undated** "fly around my galaxy" - [flight] [site] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [done] - sev 1
- **undated** "when you hit escape it will toggle in and out of the ship based on wherever you are" - [flight] [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [done] - sev 1
- **undated** "share the exact mechanics of the main site with the game part" - [site] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [done] - sev 1
- **undated** "no time in between… site to load immediately" - [site] [perf] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [done] - sev 1
- **undated** "if it detects ur on a phone it wont load it" - [controls] [site] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [done; mobile/touch version still owed] - sev 1
- **undated** "let's get mac version working first" - [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [mobile/touch OWED, Tier 4] - sev 1
- **undated** "procedurally generate as you fly away so there is no edge" - [planet-gen] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [not done; later superseded] - sev 1
- **undated** "screw the procedurally generated thing for now" - [planet-gen] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [bounded space with soft edge] - sev 1
- **undated** "could we do the landing on planets too" - [flight] [ground] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [done] - sev 1
- **undated** "refer to the name as no mans gor" - [site] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Core concept [done] - sev 1
- **undated** "mouse movement has latency… I don't want" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "too light, split the difference… more weight" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "exponential curve to the weigth of the ship more like how it was originally just also faster than no mans sky" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done (MOUSE_WEIGHT 5.5)] - sev 1
- **undated** "ship much more detailed and much smaller relative to the plannets" - [scale] [flight] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "scaling is wrong… orders of magnitude bigger… match no mans sky" - [scale] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done after several passes] - sev 2
- **undated** "10x scale of plannets" - [scale] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "overall scale not just landing" - [scale] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "space bar start a lot faster" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "longer u hold space… exponentially faster" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "max speed 150% with the space bar then shift is a 50% boost" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "make the ship top speed 2x faster" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "when im in reverse i need space and left shift to go that fast in the other direction" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "I don't like the bloom… when I go faster… a lot more subtle… Star Wars style… stars trailing" - [aesthetic] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "fire animation coming out of the back… space propulsion" - [flight] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "blasters… more depth" - [combat] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "shaking when u get hit, and slightly less every time the blaster fires" - [combat] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "vibration from entering and exiting atmosphere should be like 15% as intense" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "my shots are not affecting the bosses" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 2
- **undated** "blaster should have infinite range" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "equally fast away from me" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done (bolts inherit ship velocity)] - sev 1
- **undated** "stars rotate along with all page rotation… realistic" - [aesthetic] [site] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "particles coming off the black hole… far more subtle, and stars way in background more prominent" - [aesthetic] [site] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "black hole needs to be way bigger / not flythroughable in flight mode" - [flight] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "planets are orbitting so fast… when you enter the game the orbit slows down to not moving… rotation is secretly an illusion" - [flight] [planet-gen] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done (orbits frozen at T0)] - sev 1
- **undated** "ensure that the ship does not apear offscreen before it is clicked… prime spot but not conflicting w the plannets" - [site] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "when i spin the univers around… the ship does not move with it, ensure it does" - [site] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "ship before u click on it is half the size, less detail and stays farther away" - [site] [scale] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "ship that you fly INTO… zooms into it and the perspective shifts" - [flight] [site] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Flight feel [done] - sev 1
- **undated** "enemies to start appearing and it gets harder and harder and when u die it restarts. first enemy is easy to avoid, health regens… second is significantly harder, then chill" - [combat] [fun] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "difficulty of wave12 should be wave3" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done (ramp x4)] - sev 1
- **undated** "enemies fly away super fast after enough hits so they cannot be killed head on" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done (FLEE)] - sev 1
- **undated** "enemies… alien hybrid alive ships" - [combat] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "bigger and bigger… giant alien monsters w health bars" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "titans… push plannets around" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "throw plannets towards you… die instantly" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "bosses… static… I can fly around them" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "when i fly away from them they stay same distance" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "way more static… don't approach me" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "formation and slowly get closer" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "bosses… swing arms / tentacles around more than shooting, then the other ships it spawns shoot u" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "more shaking less red when you get hit" - [combat] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "bosses more obscure / abstract and scary" - [combat] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "if i fly directly into an enemy it should do massive damage" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "enemies dive bomb you" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "never stays in same place… to sides… trying to evade you" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "auto focus… when you are pretty close to pointing at them" - [combat] [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "allies… flying in front of me across my vision" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "allies are beating all the enemies, make their ships weaker and not shoot until i do" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "enemies… way bigger and slower especially at first" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "way more health, make them even bigger" - [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "look into no mans sky space combat criticisms" - [combat] [fun] [process] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "what makes the combat fun" - [combat] [fun] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [done] - sev 1
- **undated** "enemies… chase them through the plannets / into atmosphere and back out" - [combat] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Combat [built, not visually confirmed] - sev 1
- **undated** "guaranteed entrance bellow atmosphere" - [flight] [ground] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 2
- **undated** "lot of space in the air" - [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "big interesting, guaranteed STABLE surfaces" - [ground] [planet-gen] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 2
- **undated** "planets are hollow" - [ground] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "transition from the atmosphere… ground being deeper" - [flight] [ground] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "ground kept being transparent. Make sure you can never see through the ground" - [ground] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 2
- **undated** "some plannets i land and it is all like water… if it only has 1 then it is all land" - [planet-gen] [ground] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "once i get in atmosphere it gets super hazy / weird" - [aesthetic] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "landmasses look weird" - [aesthetic] [planet-gen] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "no phantom sun… the shadow of other planets and the black hole is there" - [aesthetic] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "no gas giants every plannet should be landable" - [planet-gen] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "I didn't see an option to get out of the ship" - [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "same button as no mans sky… get out of your ship and can run around" - [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done; E = inventory, F = land/exit/board/interact] - sev 1
- **undated** "if those r the same button prioritize Minecraft menu" - [controls] [hud] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1 <!-- banned-ok -->
- **undated** "humanoid character get out and walk around, jump run etc" - [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "jetpack that has infinite time and is fast and make the run 2x faster" - [jetpack] [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "the character when it get's out of ship jitters a lot and would walk through ground" - [ground] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 2
- **undated** "player normal walk the run speed, then run is double speed" - [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "jetpack goes up but also when you move forward orientation changes… like piloting a ship… hold space for 2 seconds" - [jetpack] [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done then CUT (FLIGHT mode removed 2026-11-25)] - sev 1
- **undated** "arrow pointing like no mans sky guidance to the burger house and 7/11" - [hud] [station] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "arrows show symbols not words to declutter" - [hud] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "remove all the like entering orbit, cant land bc of water titles… keep the boss name stuff" - [hud] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "beauty that is procedurally generated" - [aesthetic] [planet-gen] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "burning / atmosphere entry effect" - [aesthetic] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "land button like in no mans sky" - [controls] [flight] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done (hold F, later Z)] - sev 1
- **undated** "trees / creatures moving around… none of it loads… until u get close enough… consistent w how the planet looks from above" - [planet-gen] [aesthetic] [perf] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Planets, landing, on foot [done] - sev 1
- **undated** "7/11 stores on every plannet with the NPCs" - [buildings] [npc] [economy] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "intergalactic 7/11 is it's name" - [buildings] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "7/11 look cartoonish accurate like aisles… wider… super high cielings… jetpack on top of isles and npcs walking around" - [buildings] [scale] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "7/11 and burger house need correct coloring / shapes… bigger scale interior" - [buildings] [scale] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done (redone rev 29)] - sev 1
- **undated** "drug dealers and just like funny characters all procedurally generated text from basic sentence recombination not ai vibe low processing" - [npc] [economy] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "crack infused gardettos or fent big gulp… procedural generated combination of drug infused 7-11 foods" - [economy] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "scroll menu for items" - [hud] [economy] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "hit q [→ E] and it opens infinte menu… as many slots as items player has… minecraft style" - [hud] [economy] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1 <!-- banned-ok -->
- **undated** "right click on a food you can eat it then your vision is blurred / affected… 15s to 4 minutes" - [economy] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "each item needs a pixely actual drawn representation" - [hud] [economy] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "minecraft inventory… match exactly to the minecraft aesthetic… hitting escape escapes that menu, u have to hold escape for 3s to escape back to main website" - [hud] [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1 <!-- banned-ok -->
- **undated** "the minecraft menu (which needs to look and feel more accurate to the minecraft menu check that shi) make a section to see and change ur character" - [hud] [mashup] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done; character tab later cut] - sev 1 <!-- banned-ok -->
- **undated** "burger house… dallas burger house… only serve fries. fries make you glow light blue for 45 real minutes" - [buildings] [economy] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "money, call it gorCoin… NPCs will mention gorCoin" - [economy] [npc] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "CRAFTING… 3x3 crafting table… buy flux capacitors etc… combining machine parts and fent burger style stuff… infinite crafting of things you craft into other things… into weapons / ship upgrades" - [economy] [fun] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "procedurally generated weapon generation" - [economy] [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "/user (yournamehere) so users can pick their ship, start getting upgrades… save their ship configurations" - [multiplayer] [economy] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "expandable data system… doesn't break anyones info" - [multiplayer] [process] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done (versioned migrate)] - sev 1
- **undated** "user named claude… orange" - [multiplayer] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "every player should have a central color… theme" - [multiplayer] [aesthetic] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "we will go through and modularly create a huge list of ships to customize… starting based on all the no mans sky ones" - [economy] [flight] [fun] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [NOT done: only hauler/fighter/explorer exist] - sev 2
- **undated** "shops u can land and interact with NPCs and buy weapons" - [economy] [npc] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Economy, stores, items [done] - sev 1
- **undated** "when u get out of ship make it like 10x bigger than the no mans sky ship… inside your ship is your base" - [interior] [scale] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Ship is your base [done] - sev 1
- **undated** "take creatures from plannets and bring them in your ship… little home… pens" - [interior] [catch] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Ship is your base [done; he has NOT seen it] - sev 1
- **undated** "recruit allies every once and a while at burger house, then they live in your ship and have little pods and will go on missions for you… increase your gorCoin and bring u other resources" - [interior] [economy] [mashup] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Ship is your base [done then CUT 2026-11-27] - sev 1
- **undated** "procedurally generated npc conversation especially in ways that feel like alien language" - [npc] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / NPCs / dialog [done] - sev 1
- **undated** "I haven't seen the space station 7/11 or any NPC yet, any NPC dialog get it all happening" - [npc] [station] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / NPCs / dialog [done after push] - sev 2
- **undated** "each player running the simulation locally… server just be informing the ships" - [multiplayer] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done] - sev 1
- **undated** "another ship to appear… amount of ships per all the people that are on at once" - [multiplayer] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done] - sev 1
- **undated** "friendly fire is on between player" - [multiplayer] [combat] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done] - sev 1
- **undated** "simulations are in line with each other" - [multiplayer] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done (shared orbital clock)] - sev 1
- **undated** "arrow of whatever color of the player's ship" - [multiplayer] [hud] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done] - sev 1
- **undated** "/color changes main color… default random color" - [multiplayer] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done] - sev 1
- **undated** "/gorcave 'text'… sandbox version of the full model… nerfed… can't change my lights" - [multiplayer] [process] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done] - sev 1
- **undated** "fuck that [API key], use same mechanism that the gorcave server used" - [process] [multiplayer] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done (Pi Claude CLI, zero tools)] - sev 3
- **undated** "make sure multi player is tight in all of this" - [multiplayer] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done in code; real two-device test of fights/mobs/villages NOT done] - sev 2
- **undated** "we need money… remember progress across refreshes" - [economy] [multiplayer] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Multiplayer [done locally; cross-device built, not used by him] - sev 1
- **undated** "make sure my FPS stays super high" - [perf] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Performance / organization [done] - sev 1
- **undated** "optimization… run super well even on chrome book… hella elegant, well organized" - [perf] [process] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Performance / organization [done; module split of ship.js still open] - sev 1
- **undated** "procedurally generated 3d asset vibes… asset components modularly combined" - [aesthetic] [planet-gen] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Performance / organization [done] - sev 1
- **undated** "token preservation mode… no haiku… 2 builders" - [process] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Performance / organization [done] - sev 1
- **undated** "a way to play super smash bros on the website" - [brawl] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [done: GOR BRAWL at /smash.html] - sev 1 <!-- banned-ok -->
- **undated** "smash is 2d and ill mimic some main characters, yoshi, mario, steve… classic smash… 12 of them… in moves and behavior and feel" - [brawl] [mashup] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [done (13 archetypes)] - sev 1 <!-- banned-ok -->
- **undated** "no items in smash" - [brawl] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [done] - sev 1
- **undated** "stage is wherever characters were in the world" - [brawl] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [done] - sev 1
- **undated** "I want them all in the same game… when u get out of ship" - [mashup] [fun] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [partially; styles later cut] - sev 1
- **undated** "switch your character… thier movement style… n64 mario… sonic" - [mashup] [controls] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [done then CUT 2026-11-27] - sev 1 <!-- banned-ok -->
- **undated** "minecraft… creepers and endermen and zombies and skelletons on the plannets randomly" - [mobs] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [done (night mobs); not seen by him at the time] - sev 1 <!-- banned-ok -->
- **undated** "certain areas 1 per plannet are like the mob hub… minecraft dungeons 3d fighting vibe" - [mobs] [buildings] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [module built, wired later] - sev 1 <!-- banned-ok -->
- **undated** "the minecraft villages, this is huge aspect i want, not destroyable houses, iron golumns etc." - [village] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [built later; he never saw one (see 2026-11-24)] - sev 2 <!-- banned-ok -->
- **undated** "pokemon… call them pokemans… full procedurally generated… catch… 1 at a time… follow you around" - [catch] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [planned at ledger time; built Q11-Q25; reworked 2026-11-25] - sev 1 <!-- banned-ok -->
- **undated** "don't bring them into smash yet" - [catch] [brawl] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [honoured] - sev 1
- **undated** "call them different names like maro, joshi, steev" - [process] [mashup] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [working names; banned-names guard built] - sev 1
- **undated** "find the decompiled smash melee… decompiled n64 mario for mechanics" - [mashup] [process] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [DECLINED for code (legal); he accepted] - sev 1 <!-- banned-ok -->
- **undated** "no genuine copyright infringement" - [process] - docs/HANDOFF.md 'EMORY'S ASKS - complete ledger' / Smash / mashup [accepted the decline] - sev 1
- **undated** (doc paraphrase, no verbatim) Black hole: keep the existing lava.js black hole shader exactly as-is, 'user likes it' (early 3D-space overhaul plan, mid-2026) - [aesthetic] [site] - memory/projects/EMGOR_ONLINE/3d-space-overhaul.md - sev 1
- **undated** (doc paraphrase, no verbatim) Standing rules in the 2026-10-13 handoff: 'Symbols not words on HUD markers. Minecraft inventory must stay pixel-accurate.'; builders are Sonnet only, he caps at TWO (sometimes 5-6 then decay to 3), never haiku; 'He was explicit about token spend'; no experimenting/playing in the browser; no API key ever ('he refuses raw API costs') - [hud] [process] - docs/HANDOFF.md 'Emory's standing rules' / 'Session rules that were added' (recorded 2026-10-13) - sev 1 <!-- banned-ok -->
- **undated** (doc paraphrase, no verbatim) Mobile/touch controls, photo mode + share link, discovery UI, leaderboard, module split of ship.js: listed as 'Still owed from early asks' - [controls] [perf] [fun] - docs/HANDOFF.md ledger 'Still owed' - sev 1

---

## PART 2 - THEMES

Mentions = entries carrying the tag (an entry with several tags counts once per tag). 'open' = mentions not marked done in the ledger. First/last use dated entries only.

### [process] - 33 mentions (28 open, 5 ledger-done), first 2026-08-12, last 2026-12-27, undated 10
- Strongest: "use max 2 subagents now" (2026-11-26, sev 1)
- What he specified:
  - Sonnet subagents only, max 2-3 at once, disjoint ownership; builders never commit; token spend matters; twink handoff failed 2026-12-08 so everything runs on the Mac.

### [aesthetic] - 46 mentions (23 open, 23 ledger-done), first 2026-08-12, last 2026-11-28, undated 24
- Strongest: "the planet vibe is too Roblox basic; I need way more minimalist and flowy." (2026-11-20, sev 3)
- What he specified:
  - Plushy / rounded / smooth / minimalist; "flowy" planets; never "Roblox basic" (rounded edges, round and chill characters, 2026-11-06/20/21/26).
  - Two materials + one accent per structure; clutter is a bug (2026-11-27 decision). Planet look from the per-planet ramp; dark violet bold-minimal house style; slow generative / lava-lamp motion.
  - Total aesthetic redesign "into minimalist movement and visual" (2026-11-28): movement is part of the aesthetic, not only the models.
  - Text over the screen must be minimal and well-designed (2026-11-06); pixel-accurate Minecraft inventory is the one standing exception (ledger). <!-- banned-ok -->
  - Hard site rules that touch the game: no generated/rendered visuals of his physical hardware; credit forks; never label WIP as shipped (memory site-work-style, 2026-08-12).
  - Reference direction on 2026-08-14: planets that actually look like No Man's Sky planets, soft-saturated curated palettes, not muddy. <!-- banned-ok -->

### [fun] - 21 mentions (17 open, 4 ledger-done), first 2026-09-30, last 2026-12-27, undated 7
- Strongest: "feels like shit, feels vibecoded, clunky." (2026-11-06, sev 3)
- What he specified:
  - "Feel" is the bar: not clunky, not "vibecoded" (2026-11-06). Fast feeling and simple feeling (2026-11-26).
  - The game must be fun in the long term; every planet generatively developed (2026-11-26): planet = generated level with visible seed axes, planet-specific POKEMANS family, dex completion per planet, gorCoin -> range, daily event planet (the announced 2026-11-27 pass; max 3 structure types, 2 materials + accent).
  - First minutes: land -> 7/11 -> ball -> catch -> fight, every step with a visible prompt and a reward beat (feel-plan F8).
  - Anything half-shipped (dead key, placeholder, unbound `E . TRADE` label) counts against feel (feel-plan F10).

### [buildings] - 18 mentions (13 open, 5 ledger-done), first 2026-10-06, last 2026-11-28, undated 6
- Strongest: "the game looks fucked up, platform goes through the 7/11, i have never been able to catch a pokemon or battle them, going into villlager house doesn't adjust camera at all to see inside i want buildings to feel bigger and plushier in general and be more interactive, full audit the game it totally sucks rn also the smashbors game is not fun to play i want faster motion and the cpus to actually be hard to beat they..." (2026-11-26, sev 3) <!-- banned-ok -->
- What he specified:
  - Bigger, plushier, rounded, more interactive (2026-11-26); "nice big proportions high ceilings" (2026-11-28). Note the reversal: 2026-11-12 "ceilings too high" (door 1.2 H / ceiling 1.6-1.8 H) -> 2026-11-26/28 "bigger", "high ceilings". Current spec in docs: 7/11 ceiling 4.2 H, door 1.4x2.4 H; huts 3.4 H ceiling, door 1.3x2.2 H; hub rooms 4.1 H.
  - Interactive: bell, well, seats, bed REST, daily chest, doors (changes-world, changes-world2).
  - Burger House: enterable, a faithful low-poly recreation of the real Burger House on Mockingbird Lane (Dallas), inside and out (2026-11-12).
  - Hub dungeon rooms and station deck get the same rounded/plush treatment (2026-11-21; backlog A23).
  - Well-proportioned relative to the player (H = one human height); 7/11 door 2.4 H vs Burger door 1.6 H vs hut door 2.1 H is an unresolved inconsistency (TWINK-LOG B-A20).

### [ground] - 20 mentions (12 open, 8 ledger-done), first 2026-10-01, last 2026-11-28, undated 8
- Strongest: "platform outside the 711 and burger house is STILL off the ground" (2026-11-12, sev 3)
- What he specified:
  - "Ground inside stores is the real ground": feet = visible floor everywhere inside the 7/11, Burger House, CVS, huts, hub rooms (2026-11-06, 11-12). Tolerance in the docs: <= 0.03 H (feel-plan F6), <= 0.01-0.02 H (TWINK-QUEUE B-A14/B-A15).
  - The platform / apron / parking pad outside the 7/11 and Burger House is flush with the terrain, solid, no gap, never walk-through, never "off the ground" (2026-11-06, 11-12 STILL, 11-26 "platform goes through the 7/11").
  - Nothing platform-shaped may sit across the camera view (2026-11-28 "old bug").
  - Never see through the ground; no jitter / walk-through when stepping out of the ship; stable guaranteed landing surfaces (ledger, 2026-10-01/02).
  - Structures do not drift under your feet; orbit/spin undetectable on the surface (2026-10-14).

### [scale] - 20 mentions (12 open, 8 ledger-done), first 2026-08-14, last 2026-11-28, undated 8
- Strongest: "characters and ships feel too small" (2026-11-06, sev 2)
- What he specified:
  - Characters and ships must not feel small (2026-11-06); ship ~4-5 H long (plan item 2026-10-14; measured 3.7 H nominal / 5.0-6.6 H mesh on 2026-12-12; his decision still pending, "do NOT resize").
  - Ship much smaller relative to planets but much more detailed (2026-09-30); planets 10x; "scaling is wrong ... match no mans sky" (ledger).
  - Buildings and interiors read as big against a 1 H player (see buildings).
  - Wild POKEMANS: roughly human height (~1 H, log-normal 0.5-2 H, rare 3.5 H) with variety (2026-11-26).

### [catch] - 13 mentions (13 open, 0 ledger-done), first 2026-10-07, last 2026-11-27, undated 3
- Strongest: "just the catching mechanism stragiht up does not wrok for pokemons" (2026-11-26, sev 3) <!-- banned-ok -->
- What he specified:
  - Catching works (4 reports: 2026-11-06, 11-12, 11-26 x2): fight the wild with your blaster; low HP -> more likely caught by the ball "just like real pokemon" (HANDOFF numbers: ~5 % at full HP, ~70-90 % at low HP). <!-- banned-ok -->
  - Your current partner "hops out and helps" during the fight (never takes the wild below 5 %).
  - You can catch many; the only pack item is a single POKEDEX that lets you select (uncapped) which one is active; the active one walks with you, rides on your ship, appears in the ship interior (2026-11-26).
  - Size variety, "closer to human height generally and more variation" (2026-11-26); 6 body plans in code.
  - No upgrade potions; survivors auto-heal, fainted ones are revived at a POKEMANS CVS (2026-10-15). No pixel battle screen: real-time.
  - Trainers/elders fight on the GOR BRAWL engine; PvP deferred; not in Brawl "yet" (2026-10-07). <!-- banned-ok -->

### [camera] - 5 mentions (5 open, 0 ledger-done), first 2026-11-06, last 2026-11-28, undated 0
- Strongest: "make sure it is all one spine tho and ENSSURE when going itto 7/11 and stuff there is no plaftorm goin across the vision this is an old bug we need to be fine i want full visibility and cool vibes like again total asthetic redesign into minialist movement and visual, nice big proportions high celings etc and yea vibe" (2026-11-28, sev 3)
- What he specified:
  - Entering a villager house must adjust the camera so you can see inside (2026-11-26): wall/roof pull-in, indoor mode (boom <= 2.2 H, FOV +8..10), lens >= 0.4 H over the floor.
  - When going into the 7/11 and similar: full visibility, no platform/wall/roof across the vision (2026-11-28 "old bug").
  - FOV must not creep ("game got all zoomed in idk why", 2026-11-06): FOV table per mode, foot 55, nothing else writes it.
  - One camera system, no pops; mode blend <= 0.4 s, monotone (feel-plan F4/F5).

### [brawl] - 14 mentions (10 open, 4 ledger-done), first 2026-10-06, last 2026-11-27, undated 5
- Strongest: "cpus can't beat me ... feels awful" (2026-11-06, sev 2)
- What he specified:
  - GOR BRAWL must be fun: faster motion, CPUs genuinely hard to beat (an idle player must lose), normal gravity, bigger stage / smaller fighters (2026-11-06, 11-26).
  - No items; in-world stage = terrain where the fighters stood (2026-10-06).
  - NPCs reachable with F; a win pays money + a "good game" line (2026-10-14); fight sequence must actually trigger (2026-11-12).
  - Fighters follow the classic 64-era platform-fighter archetypes in moves and feel (ledger); hand-feel test vs hard CPU by him (feel-plan F9) has never happened.

### [flight] - 45 mentions (15 open, 30 ledger-done), first 2026-09-30, last 2026-11-12, undated 33
- Strongest: "why is there still a NO MANS GOR planet? it should be a much larger ship that I can click on, then it zooms into it and the perspective shifts." (2026-10-01, sev 2)
- What he specified:
  - Weighted exponential mouse, faster than NMS, no latency; space/shift speed model; reverse works (ledger).
  - Landing: smooth, guaranteed entrance, lots of air above the surface, "same button as NMS".
  - Near the surface the ship must be slow enough to aim at stores (Space to boost off) (2026-11-12); ship breaks trees it hits and they regrow (2026-11-12).
  - The docked/menu ship is a big thing you click and fly INTO (2026-10-01).

### [decision] - 13 mentions (13 open, 0 ledger-done), first 2026-08-14, last 2026-11-28, undated 0
- Strongest: ONE spine. CUT, never resurrect: mashup movement styles (MARO/JOSHI/STEEV/SONIK, /char), STEEV blocks, crew pods + mission board, convoys/derelicts, fractal depth dive. (GOR BRAWL keeps its own fighters.) (2026-11-27, sev 2)
- What he specified:
  - See entries tagged [decision].

### [planet-gen] - 17 mentions (9 open, 8 ledger-done), first 2026-08-14, last 2026-11-27, undated 10
- Strongest: "bruh when i fly jetpack it like glitches out i need focus on total like fast feeling, simple feeling wayy more simple in general asthetically and build wise on plannets especially, and is there a way for every planet to be generatively developed or like how can we make the game actually fun to play in the long term" (2026-11-26, sev 2)
- What he specified:
  - Every planet generatively developed (2026-11-26): seeded structure set (max 3 types), 2 materials + 1 accent, planet-specific POKEMANS family, deterministic across clients.
  - No gas-giant dead ends: every planet landable; land/water balance (ledger); no edge was dropped (2026-09-30/ledger).
  - Orbits frozen while piloting so planets stand still (ledger).

### [village] - 6 mentions (6 open, 0 ledger-done), first 2026-10-07, last 2026-11-27, undated 1
- Strongest: "never seen a village ... beacon toward villages" (2026-11-24, sev 2)
- What he specified:
  - A village he can actually find and reach: beacon toward villages, "never seen a village" (2026-11-24); walkable straight from the pad (~25 L).
  - Houses NOT destroyable; golum guardians; villagers with day/night routines, trader, elder quests (2026-10-07).
  - Villagers by day outside, greet within 3 H; huts human-scale, interior with bed/chest/table/lamp.

### [test] - 5 mentions (5 open, 0 ledger-done), first 2026-12-07, last 2026-12-12, undated 0
- Strongest: "i want a huge like backlog completion plan and everything, testing, all my notes that have gone unfufilled audit it and find what there is left to do, then  i want a massive like agent on twink neptr to be launched to handle everything for it overnight while computer is asleep then i can wake up and transfer back to you and see my game working fully how it should, include rigorous test suite that is toekn efficie..." (2026-12-07, sev 2)
- What he specified:
  - A "rigorous test suite that is token efficient works long not fast but sturdy" (2026-12-07); test tabs always muted (2026-12-12); measurable feel gates over harness-only numbers (feel-plan).

### [colours] - 6 mentions (6 open, 0 ledger-done), first 2026-08-14, last 2026-11-28, undated 0
- Strongest: "there need to be subplannets for my menu structure thing, also colors got changed of plannets sometime recently need them back to where they were i liked them before, i want multipe night mobs the rest can probably cut i just want cool ship interior still but easy to switch between flying and exploring the shipt" (2026-11-28, sev 2)
- What he specified:
  - Planet colours back "to where they were" (the 10 pre-2026-11-23 families) because he "liked them before" (2026-11-28); menu/galaxy colours must not be changed by in-game state (2026-10-14).

### [npc] - 11 mentions (5 open, 6 ledger-done), first 2026-10-07, last 2026-11-12, undated 6
- Strongest: "guarantee NPCs are accessible and able to interact with how I want, easily" (2026-11-01, sev 2)
- What he specified:
  - NPCs "accessible and able to interact" "easily", no hunting (2026-11-01): >= 70 % outside by day, prompt within 3 H naming both keys, marker + distance, V-scan list.
  - F twice = fight; win pays money; T talks. "Fight sequence or deal aren't working" (2026-11-12).

### [combat] - 38 mentions (7 open, 31 ledger-done), first 2026-09-30, last 2026-10-03, undated 32
- Strongest: "combat is so boring i need the game to be more fun" (2026-10-03, sev 2)
- What he specified:
  - Space combat that is fun (ledger "combat is so boring i need the game to be more fun"); he never confirmed it is fun yet.

### [jetpack] - 8 mentions (6 open, 2 ledger-done), first 2026-10-06, last 2026-11-26, undated 2
- Strongest: "bruh when i fly jetpack it like glitches out i need focus on total like fast feeling, simple feeling wayy more simple in general asthetically and build wise on plannets especially, and is there a way for every planet to be generatively developed or like how can we make the game actually fun to play in the long term" (2026-11-26, sev 2)
- What he specified:
  - Hold Space activates it (2026-10-14); fast, simple, constant burn, no glitching (2026-11-26); quiet ("too loud", 2026-11-12); infinite time, run 2x walk (ledger).

### [multiplayer] - 16 mentions (4 open, 12 ledger-done), first 2026-10-06, last 2026-11-12, undated 14
- Strongest: "make sure multi player is tight in all of this" (undated, sev 2)
- What he specified:
  - Multiplayer must be tight in everything: local simulation, relay only informs ships; two-window test for every system; beacons coloured per player; /user profiles; shared orbital clock (ledger, 2026-10-06, 2026-11-12).
  - Real two-device test of fights/mobs/villages has never been done (ledger).

### [hud] - 15 mentions (5 open, 10 ledger-done), first 2026-10-06, last 2026-11-12, undated 11
- Strongest: "text over screen telling you what to do suck aesthetically" (2026-11-06, sev 2)
- What he specified:
  - Symbols not words on markers (ledger); one clear instruction at a time; text over screen must be aesthetically strong and minimal (2026-11-06); declutter (ledger); beacon toward other players coloured to them (2026-11-12).
  - Minecraft inventory stays pixel-accurate with pixel item icons (ledger); the unification with a rounded card skin was decided without him (backlog C18 pending). <!-- banned-ok -->

### [site] - 20 mentions (9 open, 11 ledger-done), first 2026-08-12, last 2026-10-02, undated 13
- Strongest: "i fucking said that before" (2026-08-12, sev 3)
- What he specified:
  - Site-level rules visible in the game: no generated imagery of his hardware, credit third-party tools, never call WIP shipped.

### [mashup] - 12 mentions (8 open, 4 ledger-done), first 2026-10-06, last 2026-11-27, undated 7
- Strongest: "each character totally different" (2026-10-15, sev 1)
- What he specified:
  - (Void after 2026-11-27 cut.) Mashup movement styles / "each character totally different" / N64 mechanics / fractal ant-man world.

### [mobs] - 5 mentions (5 open, 0 ledger-done), first 2026-10-07, last 2026-11-28, undated 2
- Strongest: "there need to be subplannets for my menu structure thing, also colors got changed of plannets sometime recently need them back to where they were i liked them before, i want multipe night mobs the rest can probably cut i just want cool ship interior still but easy to switch between flying and exploring the shipt" (2026-11-28, sev 2)
- What he specified:
  - Multiple night mobs, distinct and killable (2026-11-28; 7 kinds now); one mob hub dungeon per planet (ledger).

### [station] - 6 mentions (4 open, 2 ledger-done), first 2026-10-14, last 2026-11-27, undated 2
- Strongest: "where is my space station 7/11 with docking sequence" (2026-11-02, sev 2)
- What he specified:
  - The space station 7/11 must be findable (marker from anywhere) and have a real docking sequence (Z DOCK, glide, clunk, DOCKED) (2026-11-02, 10-14).
  - Deck 7/11 with shelves (GOR BALL tiers, fries, parts), CVS counters; launch ~2 s (spec) with control at 3 R.

### [economy] - 20 mentions (6 open, 14 ledger-done), first 2026-10-06, last 2026-11-27, undated 16
- Strongest: "we will go through and modularly create a huge list of ships to customize… starting based on all the no mans sky ones" (undated, sev 2)
- What he specified:
  - gorCoin, 7/11 items (78 foods x 96 infusions), 3x3 crafting, weapon generator (ledger, done). Still owed: a modular catalogue of ships to customise based on the NMS ones (only hauler/fighter/explorer exist).

### [subplanets] - 5 mentions (5 open, 0 ledger-done), first 2026-08-14, last 2026-11-28, undated 0
- Strongest: "there need to be subplannets for my menu structure thing, also colors got changed of plannets sometime recently need them back to where they were i liked them before, i want multipe night mobs the rest can probably cut i just want cool ship interior still but easy to switch between flying and exploring the shipt" (2026-11-28, sev 2)
- What he specified:
  - Subplanets are his menu structure ("there need to be subplannets for my menu structure thing", 2026-11-28): every parent exposes enterable children; no summary panel on a parent planet (2026-10-02); children inherit parent palette family with re-rolled hues (2026-08-14, locked) -- code currently does NOT inherit (TWINK-LOG B-A27 FOUND).

### [interior] - 5 mentions (3 open, 2 ledger-done), first 2026-11-27, last 2026-11-28, undated 3
- Strongest: "there need to be subplannets for my menu structure thing, also colors got changed of plannets sometime recently need them back to where they were i liked them before, i want multipe night mobs the rest can probably cut i just want cool ship interior still but easy to switch between flying and exploring the shipt" (2026-11-28, sev 2)
- What he specified:
  - Keep a cool ship interior, easy to switch between flying and exploring the ship (2026-11-28): instant F toggle, ship coasts/stops at 3 L; pens + POKEDEX companion; crew pods/mission board cut.

### [controls] - 17 mentions (5 open, 12 ledger-done), first 2026-10-06, last 2026-10-14, undated 15
- Strongest: "if it detects ur on a phone it wont load it" (undated, sev 1)
- What he specified:
  - Keys: Z ship, F interact/fight, T talk, E inventory; hold Space jetpack; mobile/touch version owed after the Mac version (ledger).

### [perf] - 6 mentions (3 open, 3 ledger-done), first 2026-10-14, last 2026-10-14, undated 5
- Strongest: "when im far from plannet rendering is painfully bad" (2026-10-14, sev 2)
- What he specified:
  - FPS stays super high, runs on a Chromebook (ledger); far-planet rendering not "painfully bad" (2026-10-14).

---

## PART 3 - PRIORITIES

Ranked by score (see header). 'process', 'decision', 'site' and 'mashup' are excluded from the ranking (not game defects). Adjacent themes cluster in practice: ground + buildings + camera are one bug family (the view and floor inside and around structures); catch + brawl + npc are the fight/capture loop; aesthetic + scale + hud are the look.

#### 1. [aesthetic] - score 39.0
- Score reasoning: 46 mentions (23 not ledger-done), last 2026-11-28, 13 open at sev>=2, 5 at sev 3, 3 with still/never/guarantee/ensure language.
- Spec:
  - Plushy / rounded / smooth / minimalist; "flowy" planets; never "Roblox basic" (rounded edges, round and chill characters, 2026-11-06/20/21/26).
  - Two materials + one accent per structure; clutter is a bug (2026-11-27 decision). Planet look from the per-planet ramp; dark violet bold-minimal house style; slow generative / lava-lamp motion.
  - Total aesthetic redesign "into minimalist movement and visual" (2026-11-28): movement is part of the aesthetic, not only the models.
  - Text over the screen must be minimal and well-designed (2026-11-06); pixel-accurate Minecraft inventory is the one standing exception (ledger). <!-- banned-ok -->
  - Hard site rules that touch the game: no generated/rendered visuals of his physical hardware; credit forks; never label WIP as shipped (memory site-work-style, 2026-08-12).
  - Reference direction on 2026-08-14: planets that actually look like No Man's Sky planets, soft-saturated curated palettes, not muddy. <!-- banned-ok -->
- Doc claims: GORCAVE-QUEUE Phase 12 A1-A14 all `[x]` (2026-11-20/21: sky dome, fog, terrain bands, prop families, slow motion, bloom, post, night pass); HANDOFF 2026-11-25 "toon look module `js/ship-look.js`"; backlog B10: "shipped, never reviewed by owner"; TWINK-LOG B-A21 2026-12-12 HUD "one skin, one instruction line"; B-A13 2026-12-12 "Plush hub + station deck, cutaway roofs". Palette ramps (A1) were reverted on request 2026-11-27.
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE. His 2026-11-28 "total asthetic redesign" came after the 11-20/21 planet pass, i.e. the pass did not satisfy him; the 11-25/27/12-12 work has not been looked at by him.

#### 2. [fun] - score 36.6
- Score reasoning: 21 mentions (17 not ledger-done), last 2026-12-27, 9 open at sev>=2, 3 at sev 3, 3 with still/never/guarantee/ensure language.
- Spec:
  - "Feel" is the bar: not clunky, not "vibecoded" (2026-11-06). Fast feeling and simple feeling (2026-11-26).
  - The game must be fun in the long term; every planet generatively developed (2026-11-26): planet = generated level with visible seed axes, planet-specific POKEMANS family, dex completion per planet, gorCoin -> range, daily event planet (the announced 2026-11-27 pass; max 3 structure types, 2 materials + accent).
  - First minutes: land -> 7/11 -> ball -> catch -> fight, every step with a visible prompt and a reward beat (feel-plan F8).
  - Anything half-shipped (dead key, placeholder, unbound `E . TRADE` label) counts against feel (feel-plan F10).
- Doc claims: feel-plan 2026-11-06: "Features are frozen until the feel bar below is met" (F1-F10 gates); TWINK-QUEUE P01-P05 (planet = level) `[x]` 2026-12-08; B-A19 "feel gates (D07)" 2026-12-12. TWINK-LOG P02 OPEN: "materials a/b/accent not wired ... shrine/tower/well not built".
- Status flag: PARTIAL. Feel gates are headless numbers; the exact failure mode he named on 2026-11-06 (tests pass, hand feels wrong). The planet-as-level pass is only partly wired (materials, 3 of 8 structure kinds). No owner confirmation of "fun".

#### 3. [buildings] - score 30.8
- Score reasoning: 18 mentions (13 not ledger-done), last 2026-11-28, 9 open at sev>=2, 4 at sev 3, 6 with still/never/guarantee/ensure language.
- Spec:
  - Bigger, plushier, rounded, more interactive (2026-11-26); "nice big proportions high ceilings" (2026-11-28). Note the reversal: 2026-11-12 "ceilings too high" (door 1.2 H / ceiling 1.6-1.8 H) -> 2026-11-26/28 "bigger", "high ceilings". Current spec in docs: 7/11 ceiling 4.2 H, door 1.4x2.4 H; huts 3.4 H ceiling, door 1.3x2.2 H; hub rooms 4.1 H.
  - Interactive: bell, well, seats, bed REST, daily chest, doors (changes-world, changes-world2).
  - Burger House: enterable, a faithful low-poly recreation of the real Burger House on Mockingbird Lane (Dallas), inside and out (2026-11-12).
  - Hub dungeon rooms and station deck get the same rounded/plush treatment (2026-11-21; backlog A23).
  - Well-proportioned relative to the player (H = one human height); 7/11 door 2.4 H vs Burger door 1.6 H vs hut door 2.1 H is an unresolved inconsistency (TWINK-LOG B-A20).
- Doc claims: HANDOFF 2026-11-25 "every building box rounded by default ... ceilings 2.8 H, doors 1.0x1.6 H, huts 3.5x3 H"; changes-world3 2026-11-27 "7/11 ceiling 4.2 H, door 1.4x2.4 H ... huts 4.5x4 H floor, 3.4 H ceiling"; TWINK-LOG B-A13 2026-12-12 hub/deck plush pass; Burger House enterable Q61 `[x]`.
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE (backlog 2026-12-07: "Nothing from 2026-11-25..27 was ever seen by the owner's eye"). Open: legacy station 7/11 has no roof cutaway; 7/11 door 2.4 H vs Burger 1.6 H vs hut 2.1 H inconsistent (TWINK-LOG B-A20).

#### 4. [ground] - score 26.9
- Score reasoning: 20 mentions (12 not ledger-done), last 2026-11-28, 9 open at sev>=2, 4 at sev 3, 7 with still/never/guarantee/ensure language.
- Spec:
  - "Ground inside stores is the real ground": feet = visible floor everywhere inside the 7/11, Burger House, CVS, huts, hub rooms (2026-11-06, 11-12). Tolerance in the docs: <= 0.03 H (feel-plan F6), <= 0.01-0.02 H (TWINK-QUEUE B-A14/B-A15).
  - The platform / apron / parking pad outside the 7/11 and Burger House is flush with the terrain, solid, no gap, never walk-through, never "off the ground" (2026-11-06, 11-12 STILL, 11-26 "platform goes through the 7/11").
  - Nothing platform-shaped may sit across the camera view (2026-11-28 "old bug").
  - Never see through the ground; no jitter / walk-through when stepping out of the ship; stable guaranteed landing surfaces (ledger, 2026-10-01/02).
  - Structures do not drift under your feet; orbit/spin undetectable on the surface (2026-10-14).
- Doc claims: HANDOFF 2026-11-25 "7/11 moved off the landing pad (offset from the real pad radius)"; GORCAVE-QUEUE Q55 `[x]`: "STILL off the ground after fc2daef (g23 passes, owner sees a gap)"; TWINK-LOG B-A14+B-A15 2026-12-08: "browser g25 g27 g28 g22 g23 PASS 3 runs in a row", VERIFY BY EYE: "stand on the CVS lot and the 7/11 apron at the slab lip"; OPEN: "Burger House not exercised ... Hub rooms not covered".
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE, and the claim pattern has already failed three times: tests passed at fc2daef yet he saw a gap (2026-11-12); 2026-11-06 R3 "store/hut floors as foot solids + g22" yet 2026-11-12 "GUARANTEE the ground"; 2026-11-25 "7/11 moved off the pad" yet 2026-11-28 "no platform goin across the vision this is an old bug". Tests measure the registered rect/groundTruth, not the rendered mesh he sees.

#### 5. [scale] - score 21.8
- Score reasoning: 20 mentions (12 not ledger-done), last 2026-11-28, 5 open at sev>=2, 2 at sev 3, 2 with still/never/guarantee/ensure language.
- Spec:
  - Characters and ships must not feel small (2026-11-06); ship ~4-5 H long (plan item 2026-10-14; measured 3.7 H nominal / 5.0-6.6 H mesh on 2026-12-12; his decision still pending, "do NOT resize").
  - Ship much smaller relative to planets but much more detailed (2026-09-30); planets 10x; "scaling is wrong ... match no mans sky" (ledger).
  - Buildings and interiors read as big against a 1 H player (see buildings).
  - Wild POKEMANS: roughly human height (~1 H, log-normal 0.5-2 H, rare 3.5 H) with variety (2026-11-26).
- Doc claims: TWINK-LOG B-A20 2026-12-12 (measure only): "SHIP: L / H = 3.70 ... Mesh bounding box 5.0-6.6 H longest"; H_RATIO 0.27 since 2026-11-06; HANDOFF 2026-10-14 "NOT done: ship ~4-5 H long".
- Status flag: OPEN, his decision pending ("do NOT resize"). H_RATIO retune is claimed done and unconfirmed by eye.

#### 6. [catch] - score 20.7
- Score reasoning: 13 mentions (13 not ledger-done), last 2026-11-27, 5 open at sev>=2, 2 at sev 3, 1 with still/never/guarantee/ensure language.
- Spec:
  - Catching works (4 reports: 2026-11-06, 11-12, 11-26 x2): fight the wild with your blaster; low HP -> more likely caught by the ball "just like real pokemon" (HANDOFF numbers: ~5 % at full HP, ~70-90 % at low HP). <!-- banned-ok -->
  - Your current partner "hops out and helps" during the fight (never takes the wild below 5 %).
  - You can catch many; the only pack item is a single POKEDEX that lets you select (uncapped) which one is active; the active one walks with you, rides on your ship, appears in the ship interior (2026-11-26).
  - Size variety, "closer to human height generally and more variation" (2026-11-26); 6 body plans in code.
  - No upgrade potions; survivors auto-heal, fainted ones are revived at a POKEMANS CVS (2026-10-15). No pixel battle screen: real-time.
  - Trainers/elders fight on the GOR BRAWL engine; PvP deferred; not in Brawl "yet" (2026-10-07). <!-- banned-ok -->
- Doc claims: HANDOFF 2026-11-25 "POKEMANS is a real-time on-foot loop now ... blaster damages them, they fight back, catch chance rises as HP drops (5% full -> ~70-90% low), partner hops out and assists, GOR BALL reach 40 H ... single POKEDEX item"; HANDOFF "Known open": "code-complete but NOT play-tested in a browser"; TWINK-LOG B-A07 2026-12-12: "`--only catch,g24,gP2,gE2` PASS twice ... catch alone 20/20 first-try passes"; B-A08 2026-12-11 follower + assist `[x]`.
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE. Falsified history: Q11-Q25 "done" (2026-11-04) -> 2026-11-06 "could not catch POKEMANS with the balls" -> 11-12 -> 11-26 x2 "does not wrok". Passing now only under synthetic keyboard/mouse in headless Chrome. Open: grafts not visible on the 3D follower (C06), no elder GRAFT counter (C07), trainer mons do not heal (C09).

#### 7. [camera] - score 15.9
- Score reasoning: 5 mentions (5 not ledger-done), last 2026-11-28, 5 open at sev>=2, 3 at sev 3, 2 with still/never/guarantee/ensure language.
- Spec:
  - Entering a villager house must adjust the camera so you can see inside (2026-11-26): wall/roof pull-in, indoor mode (boom <= 2.2 H, FOV +8..10), lens >= 0.4 H over the floor.
  - When going into the 7/11 and similar: full visibility, no platform/wall/roof across the vision (2026-11-28 "old bug").
  - FOV must not creep ("game got all zoomed in idk why", 2026-11-06): FOV table per mode, foot 55, nothing else writes it.
  - One camera system, no pops; mode blend <= 0.4 s, monotone (feel-plan F4/F5).
- Doc claims: HANDOFF 2026-11-27 "Camera LOS pass on foot (wall/roof pull-in)"; changes-world3 2026-11-27 "LOS probes every 0.15 H ... lens >= 0.4 H above floor ... NEAR_FADE dither"; TWINK-LOG B-A16+H01 2026-12-08 "gW3,gW4,g10,g22,g28 PASS x2"; B-A13 2026-12-12 cutaway roofs.
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE. 2026-11-06 camera/FOV state machine and 2026-11-25 wall pull-in were each followed by a new complaint (11-26, 11-28). Open: hub dungeon camera `hubFootStep` in ship.js not covered (TWINK-LOG B-A13 OPEN); hub ceiling dither shows planet underside.

#### 8. [brawl] - score 14.6
- Score reasoning: 14 mentions (10 not ledger-done), last 2026-11-27, 4 open at sev>=2, 1 at sev 3, 1 with still/never/guarantee/ensure language.
- Spec:
  - GOR BRAWL must be fun: faster motion, CPUs genuinely hard to beat (an idle player must lose), normal gravity, bigger stage / smaller fighters (2026-11-06, 11-26).
  - No items; in-world stage = terrain where the fighters stood (2026-10-06).
  - NPCs reachable with F; a win pays money + a "good game" line (2026-10-14); fight sequence must actually trigger (2026-11-12).
  - Fighters follow the classic 64-era platform-fighter archetypes in moves and feel (ledger); hand-feel test vs hard CPU by him (feel-plan F9) has never happened.
- Doc claims: HANDOFF 2026-11-25 "FAST physics preset default (CLASSIC selectable), sim 1.15x local, dash burst + dash dance ... 9-level bot ladder"; GORCAVE-LOG 2026-11-06 "utility CPU hard 20/20 vs dummy"; TWINK-LOG B-A10 2026-12-08 node sims, new smash-fun tests.
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE. The 2026-11-06 "CPU hard" claim was followed by 2026-11-26 "cpus easy rn". Tests are bot-vs-bot / scripted-player sims; his hand test vs a hard CPU (feel-plan F9) never happened. Open (TWINK-LOG): stage vs 1/8 fighter size conflict.

#### 9. [flight] - score 14.3
- Score reasoning: 45 mentions (15 not ledger-done), last 2026-11-12, 4 open at sev>=2, 0 at sev 3, 3 with still/never/guarantee/ensure language.
- Spec:
  - Weighted exponential mouse, faster than NMS, no latency; space/shift speed model; reverse works (ledger).
  - Landing: smooth, guaranteed entrance, lots of air above the surface, "same button as NMS".
  - Near the surface the ship must be slow enough to aim at stores (Space to boost off) (2026-11-12); ship breaks trees it hits and they regrow (2026-11-12).
  - The docked/menu ship is a big thing you click and fly INTO (2026-10-01).
- Doc claims: Ledger: nearly all marked done (weighted mouse, speed, landing, atmosphere entry); Q56 trees, Q58 near-ground speed `[x]` 2026-11-12; TWINK-LOG B-VERIFY 2026-12-12 "verify PASS x5".
- Status flag: MOSTLY CONFIRMED by him through the Sep-Oct beta loop; the 2026-11-12 asks (slow near surface, tree breaking) are CLAIMED DONE, NEVER CONFIRMED BY EYE.

#### 10. [planet-gen] - score 12.5
- Score reasoning: 17 mentions (9 not ledger-done), last 2026-11-27, 3 open at sev>=2, 1 at sev 3, 0 with still/never/guarantee/ensure language.
- Spec:
  - Every planet generatively developed (2026-11-26): seeded structure set (max 3 types), 2 materials + 1 accent, planet-specific POKEMANS family, deterministic across clients.
  - No gas-giant dead ends: every planet landable; land/water balance (ledger); no edge was dropped (2026-09-30/ledger).
  - Orbits frozen while piloting so planets stand still (ledger).
- Doc claims: TWINK-QUEUE P01-P05 `[x]` 2026-12-08 (planetSpec, structure placement, POKEMANS family, range tiers, event planet).
- Status flag: PARTIAL: TWINK-LOG P02 OPEN "materials a/b/accent not wired ... shrine/tower/well not built (46 % of planets list >= 1)"; backlog A02 siteDir per client (placement not identical across clients). Never seen by him.

#### 11. [village] - score 11.4
- Score reasoning: 6 mentions (6 not ledger-done), last 2026-11-27, 5 open at sev>=2, 1 at sev 3, 2 with still/never/guarantee/ensure language.
- Spec:
  - A village he can actually find and reach: beacon toward villages, "never seen a village" (2026-11-24); walkable straight from the pad (~25 L).
  - Houses NOT destroyable; golum guardians; villagers with day/night routines, trader, elder quests (2026-10-07).
  - Villagers by day outside, greet within 3 H; huts human-scale, interior with bed/chest/table/lamp.
- Doc claims: HANDOFF 2026-10-14 "6-10 villagers always out by day"; TWINK-LOG B-A17 2026-12-11 "browser `--only village,gE2,g10,g22` PASS twice ... village centre 25-60 L from the pad, house marker, column mesh visible".
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE. Villages existed since 2026-10-13 yet 2026-11-24 "never seen a village".

#### 12. [test] - score 10.6
- Score reasoning: 5 mentions (5 not ledger-done), last 2026-12-12, 1 open at sev>=2, 0 at sev 3, 0 with still/never/guarantee/ensure language.
- Spec:
  - A "rigorous test suite that is token efficient works long not fast but sturdy" (2026-12-07); test tabs always muted (2026-12-12); measurable feel gates over harness-only numbers (feel-plan).
- Doc claims: TWINK-QUEUE T01 runner `tools/test-browser.mjs`, B-D12, B-VERIFY `[x]`; context summary 3: "node suite currently 451 pass / 0 fail".
- Status flag: PARTIAL: B-FLAKES, H02, H04 (final full run + green gate) still `[ ]` in the queue. The 12-08 twink handoff failed; work ran on the Mac.

#### 13. [colours] - score 8.8
- Score reasoning: 6 mentions (6 not ledger-done), last 2026-11-28, 3 open at sev>=2, 1 at sev 3, 1 with still/never/guarantee/ensure language.
- Spec:
  - Planet colours back "to where they were" (the 10 pre-2026-11-23 families) because he "liked them before" (2026-11-28); menu/galaxy colours must not be changed by in-game state (2026-10-14).
- Doc claims: HANDOFF 2026-11-27 "Ship colours restored to the 10 original families" (the cut note says ship; changes-colors.md says planets); changes-colors.md; TWINK-LOG B-A27+B-A28 2026-12-08 "10 families pinned ... test fails if the table is copied back" (js/galaxy-pal.js).
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE (TWINK-LOG VERIFY BY EYE: the 5 colours look the same as before the flight). Adjacent: A26 "menu colours independent of game state" (RS0/rsRestore) never seen.

#### 14. [npc] - score 8.2
- Score reasoning: 11 mentions (5 not ledger-done), last 2026-11-12, 3 open at sev>=2, 0 at sev 3, 1 with still/never/guarantee/ensure language.
- Spec:
  - NPCs "accessible and able to interact" "easily", no hunting (2026-11-01): >= 70 % outside by day, prompt within 3 H naming both keys, marker + distance, V-scan list.
  - F twice = fight; win pays money; T talks. "Fight sequence or deal aren't working" (2026-11-12).
- Doc claims: GORCAVE-QUEUE Q29 `[x]` (reachability >= 70 % outside), Q49 relocation 2026-11-05; TWINK-LOG B-A12 + B-A24 2026-12-12 "npc PASS x2 ... gP1 / g18 / g19 PASS", gP1 rewritten to real keys.
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE. 2026-11-12 "fight sequence or deal aren't working" came after Q29/Q49/Q57 were marked done.

#### 15. [combat] - score 7.0
- Score reasoning: 38 mentions (7 not ledger-done), last 2026-10-03, 2 open at sev>=2, 0 at sev 3, 1 with still/never/guarantee/ensure language.
- Spec:
  - Space combat that is fun (ledger "combat is so boring i need the game to be more fun"); he never confirmed it is fun yet.
- Doc claims: Ledger: "he has not confirmed it's fun yet -- FEEL TUNING BY HIM IS OPEN".
- Status flag: OPEN: never confirmed.

#### 16. [jetpack] - score 7.0
- Score reasoning: 8 mentions (6 not ledger-done), last 2026-11-26, 1 open at sev>=2, 0 at sev 3, 0 with still/never/guarantee/ensure language.
- Spec:
  - Hold Space activates it (2026-10-14); fast, simple, constant burn, no glitching (2026-11-26); quiet ("too loud", 2026-11-12); infinite time, run 2x walk (ledger).
- Doc claims: HANDOFF 2026-11-25/26 commit bb93f2f "jetpack push-out fix ... 0.22 -> 39.14 H climb"; TWINK-LOG B-A19 2026-12-12 "JET = RAMP 0.18 s, VMAX 10 H/s ... gF4 FAIL (4 clauses, all waiting on NEEDS ship.js) ... with both ship.js diffs applied PASS"; Q59 loudness `[x]`.
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE. 2026-11-06 "jetpack for all styles" -> 2026-11-12 "too loud" -> 2026-11-26 "glitches out" -> rewritten twice since. A B-A19 regression (rest-on-top) needed a manager fix 2026-12-12.

#### 17. [multiplayer] - score 6.8
- Score reasoning: 16 mentions (4 not ledger-done), last 2026-11-12, 3 open at sev>=2, 1 at sev 3, 0 with still/never/guarantee/ensure language.
- Spec:
  - Multiplayer must be tight in everything: local simulation, relay only informs ships; two-window test for every system; beacons coloured per player; /user profiles; shared orbital clock (ledger, 2026-10-06, 2026-11-12).
  - Real two-device test of fights/mobs/villages has never been done (ledger).
- Doc claims: TWINK-LOG B-A18 2026-12-08 "relay-two-client.test.mjs 9 pass"; reload race fixed with `gen`; beacon exists.
- Status flag: PARTIAL: "REDEPLOY (live relay on gorcave, by hand, not run)"; two real tabs / two devices never run; peer beacons never seen by him.

#### 18. [hud] - score 6.6
- Score reasoning: 15 mentions (5 not ledger-done), last 2026-11-12, 2 open at sev>=2, 0 at sev 3, 0 with still/never/guarantee/ensure language.
- Spec:
  - Symbols not words on markers (ledger); one clear instruction at a time; text over screen must be aesthetically strong and minimal (2026-11-06); declutter (ledger); beacon toward other players coloured to them (2026-11-12).
  - Minecraft inventory stays pixel-accurate with pixel item icons (ledger); the unification with a rounded card skin was decided without him (backlog C18 pending). <!-- banned-ok -->
- Doc claims: GORCAVE-QUEUE Q04 HUD declutter `[x]`; HANDOFF 2026-11-25 "one HUD font"; TWINK-LOG B-A21 2026-12-12 "HUD one skin, one instruction line ... hud,g10,gH1 PASS x2".
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE; TWINK-LOG OPEN lists remaining overlaps (ribbon over marker cluster, check-line toast).

#### 19. [mobs] - score 5.7
- Score reasoning: 5 mentions (5 not ledger-done), last 2026-11-28, 2 open at sev>=2, 0 at sev 3, 1 with still/never/guarantee/ensure language.
- Spec:
  - Multiple night mobs, distinct and killable (2026-11-28; 7 kinds now); one mob hub dungeon per planet (ledger).
- Doc claims: HANDOFF 2026-11-27 "7 night mob kinds"; context summary 2 "runMobs 12/12".
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE (backlog B12).

#### 20. [station] - score 5.6
- Score reasoning: 6 mentions (4 not ledger-done), last 2026-11-27, 3 open at sev>=2, 0 at sev 3, 0 with still/never/guarantee/ensure language.
- Spec:
  - The space station 7/11 must be findable (marker from anywhere) and have a real docking sequence (Z DOCK, glide, clunk, DOCKED) (2026-11-02, 10-14).
  - Deck 7/11 with shelves (GOR BALL tiers, fries, parts), CVS counters; launch ~2 s (spec) with control at 3 R.
- Doc claims: GORCAVE-QUEUE Q30 `[x]`; TWINK-LOG B-A25 2026-12-08 "C01 deck shelves ... launch <= 2.5 s ... g19,g10 PASS"; VERIFY BY EYE: dock tube not a laser, launch hand-over.
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE. Legacy station 7/11 roof cutaway open.

#### 21. [economy] - score 5.4
- Score reasoning: 20 mentions (6 not ledger-done), last 2026-11-27, 1 open at sev>=2, 0 at sev 3, 0 with still/never/guarantee/ensure language.
- Spec:
  - gorCoin, 7/11 items (78 foods x 96 infusions), 3x3 crafting, weapon generator (ledger, done). Still owed: a modular catalogue of ships to customise based on the NMS ones (only hauler/fighter/explorer exist).
- Doc claims: Ledger: done except the ship catalogue. TWINK-QUEUE P04 range tiers 2026-12-08.
- Status flag: Ship catalogue OPEN since the ledger ("only hauler/fighter/explorer exist").

#### 22. [subplanets] - score 4.6
- Score reasoning: 5 mentions (5 not ledger-done), last 2026-11-28, 2 open at sev>=2, 0 at sev 3, 1 with still/never/guarantee/ensure language.
- Spec:
  - Subplanets are his menu structure ("there need to be subplannets for my menu structure thing", 2026-11-28): every parent exposes enterable children; no summary panel on a parent planet (2026-10-02); children inherit parent palette family with re-rolled hues (2026-08-14, locked) -- code currently does NOT inherit (TWINK-LOG B-A27 FOUND).
- Doc claims: TWINK-LOG B-A27 2026-12-08 "8 tests ... all 9 parents expose their children"; subplanet browser test PASS 2 runs.
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE. FLAG: "colour inheritance does NOT hold" (TWINK-LOG FOUND) contradicts his 2026-08-14 locked requirement and the queue spec; owner decision requested, not made.

#### 23. [interior] - score 4.3
- Score reasoning: 5 mentions (3 not ledger-done), last 2026-11-28, 2 open at sev>=2, 0 at sev 3, 1 with still/never/guarantee/ensure language.
- Spec:
  - Keep a cool ship interior, easy to switch between flying and exploring the ship (2026-11-28): instant F toggle, ship coasts/stops at 3 L; pens + POKEDEX companion; crew pods/mission board cut.
- Doc claims: HANDOFF 2026-11-27 "Interior toggle is instant: F in flight enters, F at the cockpit leaves"; "ship-interior-tests run() 23/23 in Chrome".
- Status flag: CLAIMED DONE IN CODE, NEVER CONFIRMED BY EYE (backlog B01).

#### 24. [controls] - score 4.3
- Score reasoning: 17 mentions (5 not ledger-done), last 2026-10-14, 0 open at sev>=2, 0 at sev 3, 0 with still/never/guarantee/ensure language.
- Spec:
  - Keys: Z ship, F interact/fight, T talk, E inventory; hold Space jetpack; mobile/touch version owed after the Mac version (ledger).
- Doc claims: Ledger: mobile/touch "OWED"; Q36 touch controls code-only.
- Status flag: OPEN / unverified (backlog C21).

#### 25. [perf] - score 3.3
- Score reasoning: 6 mentions (3 not ledger-done), last 2026-10-14, 1 open at sev>=2, 0 at sev 3, 0 with still/never/guarantee/ensure language.
- Spec:
  - FPS stays super high, runs on a Chromebook (ledger); far-planet rendering not "painfully bad" (2026-10-14).
- Doc claims: TWINK-LOG H03 + B-B13 2026-12-12; backlog B13 "p95 <= 8 ms uncontended not established".
- Status flag: PARTIAL, not established.

### Cross-cutting findings

### Falsified claims (claimed done, then contradicted by his next message)
| claim (doc, date) | his next words |
|---|---|
| GORCAVE-LOG 2026-11-06 R3: "store/hut floors as foot solids + g22" | 2026-11-12 "GUARANTEE the ground of the stores is the actual ground" |
| GORCAVE-QUEUE Q55 (fc2daef, "g23 passes") | 2026-11-12 "platform outside the 711 and burger house is STILL off the ground" |
| HANDOFF 2026-11-25 "7/11 moved off the landing pad ... camera pull-in" (commits 8109e19/d17d18f/765d02f pushed 2026-11-26) | 2026-11-28 "ENSSURE when going itto 7/11 and stuff there is no plaftorm goin across the vision this is an old bug" |
| HANDOFF 2026-11-25 pass 1 jetpack/FLIGHT rewrite | 2026-11-26 04:07 "bruh when i fly jetpack it like glitches out" |
| GORCAVE-LOG Q11-Q25 POKEMANS "done" (2026-11-04) + 2026-11-06 "POKEMANS real ball + swept hit + aim assist + catch floors" | 2026-11-06 "could not catch POKEMANS with the balls"; 2026-11-26 "does not wrok" |
| GORCAVE-LOG 2026-11-06 GOR BRAWL "utility CPU hard 20/20 vs dummy" | 2026-11-26 "the smashbors game is not fun ... cpus easy rn" |
| GORCAVE-QUEUE Q29/Q49 NPC accessibility `[x]` (2026-11-05) | 2026-11-12 "fight sequence or deal aren't working" |
| villages built 2026-10-13 (f00bafd) | 2026-11-24 "never seen a village" |
| 2026-11-20/21 planet aesthetic pass A1-A14 `[x]` (incl. A1 violet 6-family palettes, commit cdcc583 2026-11-23) | 2026-11-28 "colors got changed of plannets ... need them back" and "total asthetic redesign" |

Root pattern (feel-plan 2026-11-06, his own diagnosis is the doc's): every system was verified by a harness number, none by a hand. Every game fix since 2026-11-25 shares the same status: `node` + headless Chrome pass, "by eye" unconfirmed (docs/audit-2026-12-07/backlog-candidates.md header: "Nothing from 2026-11-25..27 was ever seen by the owner's eye").

### Contradictions in his own specs (need his ruling, do not guess)
1. Ceilings: 2026-11-12 "ceilings too high" (Q60: ceiling 1.6-1.8 H) vs 2026-11-26/28 "bigger", "nice big proportions high celings". Current build follows the later ask (7/11 4.2 H).
2. Subplanet colour inheritance: 2026-08-14 locked "children inherit parent's palette family" vs 2026-11-28 "colors ... back to where they were" (the pre-2026-11-23 families, which roll each node from its own id). Code today: no inheritance.
3. Pixel-accurate Minecraft inventory (ledger, standing rule) vs "way stronger aesthetic ... plushy / rounded" (HUD card skin pass B-A21/C18). <!-- banned-ok -->
4. "Ship ~4-5 H" (2026-10-14) vs "characters and ships feel too small" (2026-11-06): the same direction has two numbers; measured 5.0-6.6 H mesh.
5. Mashup styles: 2026-10-06 "everything ... IN the main game" / 2026-10-15 "each character totally different" vs 2026-11-27 cut. Cut is final; entries stay for the record.
 <!-- banned-ok -->
### Process asks that bind any follow-up work

- Sonnet subagents only; max 2-3 at once (2026-11-26); builders never commit; disjoint file ownership; no experimenting in the browser; token spend matters (HANDOFF standing rules).
- Binding decisions 2026-11-27: one spine; cut list and keep list as in Part 1; two materials + one accent; no third-party names; short factual docs.
- 2026-12-08 "it failed just do it all yourself now no twink": work runs on the Mac, not twink.
- 2026-12-12 "make ure test stuff tabs are always muted in chrome": test Chrome runs with --mute-audio.

(Next step per his 2026-12-27 request: a personal audit of the game against these specs and an action plan; not part of this file.)
