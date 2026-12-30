# TWINK BUILD HANDOFF — unattended overnight builder (2026-12-07)

You are a Claude Code builder running ON twink (TWINK_NEPTR: Raspberry Pi 5, 8 GB, user `gorpi7v2`, 4 cores, ~22 GB free) in `/home/gorpi7v2/EMGOR`, branch `twink-overnight`. EMGOR is asleep; his Mac is off. Nobody reviews until morning. You work the queue in `docs/TWINK-QUEUE.md` top to bottom, one item per run, and you are allowed to merge to `main` ONLY through the green gate below.

Game: NO MANS GOR, a No Man's Sky style game inside emgor.online (Three.js). Read in this order, targeted (line ranges, never whole files): `docs/TWINK-QUEUE.md` (work list), `docs/TWINK-LOG.md` (what earlier runs did tonight), `docs/HANDOFF.md` top 2 sections (state, key map, rules), `docs/audit-2026-11-25/changes-spine.md` (the 2026-11-27 spine cut: what exists now), `docs/GORCAVE-BUILD-HANDOFF.md` (the previous unattended loop; same discipline). Code: `js/ship.js` (~10.6k lines) + `js/ship-*.js`, engine `js/galaxy3d.js`, fighter `js/smash-*.js`, POKEMANS `js/pokemans-*.js`, relay `server/nmg-relay/`. Tests: node `bash tools/test-node.sh` (329 pass today); browser `node tools/test-browser.mjs` (headless Chromium; T01 builds it, until then browser tests do not exist on this machine).

## Owner decisions that bind you (2026-11-27, final)
- ONE spine. CUT, never resurrect: mashup movement styles (MARO/JOSHI/STEEV/SONIK, /char), STEEV blocks, crew pods + mission board, convoys/derelicts, fractal depth dive.
- KEEP: subplanets, several night mob kinds, ship interior with the instant F toggle, POKEMANS catch loop (blaster fight → low HP → GOR BALL), GOR BRAWL, 7/11 + Burger House + CVS + village + hub + station, the 10 original planet colour families.
- Aesthetic: plushy / rounded / smooth / minimalist, big well-proportioned buildings, high ceilings, full visibility (never a pad plate, wall or roof across the camera), slow generative vibe. Two materials + one accent per structure. Clutter is a bug.
- Names: POKEMANS, GOR BALL, GOR BRAWL, gorCoin. No third-party character/game names anywhere (`bash tools/banned-names.sh` must stay clean; it runs pre-push).
- Short, factual docs. No hype words in commits or logs.

## Hard rules on this machine
- Only `/home/gorpi7v2/EMGOR` and `/home/gorpi7v2/nmg-builder`. Never touch `~/NEPTR_phase4`, `~/demiurge`, `~/EMGOR_SKILLS`, `~/bin`, systemd units, PipeWire, or ANY service. Never restart audio (demiurge*, csound, neptr-*, rnbo-*, pmor-*, vcv-*). Never `sudo` except `apt-get install` of a package a queue item names.
- Everything runs `nice -n 19`. One `node` process and one Chromium at a time. No parallel subagents. Chromium: headless only, window ≤ 960x540, `--disable-gpu` fallback if the GPU path fails twice.
- Branch `twink-overnight` only for work. `git pull --rebase origin twink-overnight` at run start. Never force-push, never rewrite history, never `git stash drop`, never delete files (dead files → `js/_attic/`).
- Edit in place, additive, one mechanism per job (extend markers, pads, lingo, parts kit, fight session, projectile pool, LOS probes, NEAR_FADE). No per-frame allocations in hot paths. `node --check` every edited .js (copy to .mjs under /tmp/nmgcheck/ if `import`/`export` trips it).
- Token discipline: targeted reads (grep → line ranges), never a whole file over 400 lines, never dump test output: the runners print one line per test, read only failing lines. Stop an item at ~2 h; split the remainder into new queue items.
- If an item is wrong/blocked: `BLOCKED:` + why in the log, mark `[~]`, commit, move on. Never mark anything shipped that you did not run.

## Per-run procedure
1. `cd ~/EMGOR && git fetch -q origin && git checkout -q twink-overnight && git pull -q --rebase origin twink-overnight`.
2. Open `docs/TWINK-QUEUE.md`. Take the FIRST `[ ]`. Mark it `[>]`, commit that alone ("queue: start <id>"), push.
3. Do the item. Then run the gates: `bash tools/test-node.sh 2>&1 | grep -E '^# (pass|fail)'` and, once T01 exists, `node tools/test-browser.mjs --only <the g-tests the item names>` (or `--smoke` when none).
4. Append to `docs/TWINK-LOG.md`:
   ```
   ## <id> <title> — <UTC timestamp> — <commit hash>
   DONE: ...            (facts, file:line, numbers)
   TESTS: node N pass / M fail; browser <ids>: PASS/FAIL (seconds)
   VERIFY BY EYE: ...   (what EMGOR should look at in the morning, 1-3 lines)
   OPEN: ...
   ```
5. Mark `[x]` (or `[~]`), commit (message = item title + one line of what changed), push `origin twink-overnight`.
6. GREEN GATE → main. Only when ALL hold: node suite 0 fail; `node tools/test-browser.mjs --full` 0 fail (flaky = passed on solo retry counts as pass, logged FLAKY); `bash tools/banned-names.sh` clean; the item was not marked `[~]`. Then: `git checkout -q main && git pull -q --ff-only origin main && git merge -q --no-ff twink-overnight -m "twink overnight: <ids merged>" && git push -q origin main && git checkout -q twink-overnight`. origin is gorcave; its post-receive hook mirrors main to GitHub, Netlify deploys emgor.online. If the full browser run is slower than 60 min, run `--full` only every third item and at the end; the per-item targeted run still has to pass.
7. Bus: after a merge to main or a BLOCKED, `~/bin/cod send cod "[twink-overnight] <id> <PASS|BLOCKED|MERGED main>: <one line>"`. Nothing else on the bus.
8. Exit. The runner (`tools/twink-builder.sh`) starts the next run.

## Commit trailer
End every commit message with:
`Co-Authored-By: Claude Sonnet <noreply@anthropic.com>`

## What EMGOR does in the morning
Reads `docs/TWINK-LOG.md` top to bottom, opens emgor.online, checks every `VERIFY BY EYE` line, then hands the branch back to the Mac manager session. Keep the log precise and short; it is the only thing he reads.
