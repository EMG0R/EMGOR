// ship-npc-tests.js — browser scenario B-A12 / B-A24: every village NPC is reachable, shows the F / T prompt, talks, and fights, with REAL keys only.
//   const m = await import('./js/ship-npc-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)
// Same contract as ship-interior-tests.js. The harness lands, builds the village and puts the player 2 H in front of an NPC (ship.dbg.gotoNpc); everything after is a
// synthetic KeyboardEvent on window: T (talk), Esc / T (close), F, F (ask + start GOR BRAWL), and a scripted basic player (the logic of tests/node/smash-sim.mjs basicPlayer:
// walk toward, jab in range, jump when hit, shield ~20 %) that presses A / D / J / Space / L. Rematch cooldowns are Date.now()-based: the test shifts the clock (+61 s) instead
// of waiting. The harness hands a starter POKEMANS mon where the XP line / trainer battle need an active mon (the catch loop is B-A07's test).
import { makeHarness } from './ship-planet-tests.js';

var SENS = 0.0019 * 1.3;      // rad per mouse px on foot (ship.js MOUSE_SENS x 1.3)
var B = { L: 1, R: 2, U: 4, D: 8, A: 16, K: 32, S: 64, G: 128, J: 256 };
var KEYOF = [[B.L, 'KeyA'], [B.R, 'KeyD'], [B.A, 'KeyJ'], [B.J, 'Space'], [B.S, 'KeyL']];
// W4d-L: fixed-dt sync steps on purpose (clauses count frames x 0.016 s: prompt clocks, walk budgets, fight frames). --live rewrites T.step into real-dt rAF frames; draw skipped inside (runtime flag, as --soak).
function sstep(n, dt) { var nr = window.EMGOR_NORENDER; window.EMGOR_NORENDER = 1; try { for (var i = 0; i < n; i++) window.EMGOR_GALAXY.step(dt || 0.016); } finally { window.EMGOR_NORENDER = nr; } }
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
function rng(seed) { var a = seed | 0; return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// tests/node/smash-sim.mjs basicPlayer, state-driven: S = the live sim, f = my fighter (slot 0), n = my own frame counter
function basicPlayer(seed) {
    var r = rng(seed * 7919 + 13), shieldT = 0, lastState = '';
    return function (S, f, n) {
        var o = S.fighters[1 - f.i]; if (!o || o.stocks <= 0 || S.phase !== 'play') return 0;
        var dx = o.x - f.x, d = dx > 0 ? 1 : -1;
        if (!f.grounded && (Math.abs(f.x) > S.stage.half || f.y > 20)) return (f.x > 0 ? B.L : B.R) | (f.vy > 0 && f.jumps > 0 && (n & 1) ? B.J : 0);
        if (f.state === 'hit' && lastState !== 'hit') { lastState = 'hit'; return B.J; }
        lastState = f.state;
        if (shieldT > 0) { shieldT--; return B.S; }
        if (n % 20 === 0 && r() < 0.2) { shieldT = 14; return B.S; }
        if (!f.grounded) return f.x > 0 ? B.L : B.R;
        if (Math.abs(dx) > 40 || Math.abs(o.y - f.y) > 50) return d > 0 ? B.R : B.L;
        return (n & 7) < 2 ? B.A : 0;
    };
}

export async function run(engine, ship, opts) {
    opts = opts || {};
    var T = makeHarness(engine, ship, opts), THREE = engine.THREE, res = { pass: true, checks: {}, planets: {}, rates: {} }, dt = 0.016, plName = '';
    function chk(name, ok, info) { name = plName + name; res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    var plDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'pointerLockElement');      // a real browser reports pointer lock while playing; headless has none
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: function () { return document.body; } });
    var realNow = Date.now, clockOff = 0; Date.now = function () { return realNow.call(Date) + clockOff; };
    function done() { try { delete document.pointerLockElement; } catch (e) { /* ignore */ } Date.now = realNow; T.clearKeys(); }
    var held = {};
    function key(code, on) { if (!!held[code] === on) return; held[code] = on; if (on) T.kd(code); else T.ku(code); }
    function tap(code, frames) { T.kd(code); sstep(frames || 1, dt); T.ku(code); }
    function releaseAll() { Object.keys(held).forEach(function (c) { if (held[c]) key(c, false); }); }
    function prompt() { return T.text('.gor-prompt').replace(/\s+/g, ' '); }
    function mouse(dx, dy) { window.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy, bubbles: true })); }
    function gor() { var pf = ship.dbg.profile(); return pf ? (pf.gor | 0) : 0; }
    function fightOn() { return document.body.classList.contains('sh-fight'); }
    var ctx = { T: T, ship: ship, chk: chk, dt: dt };

    try {
        await T.setup();
        var pl = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5; });
        var starter = pl.filter(function (n) { return /metagor$/.test(String(n.id)); })[0];
        var order = (starter ? [starter] : []).concat(pl.filter(function (n) { return n !== starter && T.reachable(n); }));
        var ok = await onePlanet(order[0], true);
        chk('metagor village exercised', ok);
        if (ok) await auditOthers(order.slice(1));
    } catch (e) { res.pass = false; res.error = String(e && e.stack || e); }
    releaseAll(); done();
    return res;

    async function landOn(node) {
        for (var tr = 0; tr < 3 && ship.gmode !== 'foot'; tr++) {
            await T.pause(); T.fly(); T.near(node);
            var d = T.landDir(node); if (!d) return false;
            T.hoverAt(node, d, 2); sstep(40); T.kd('KeyZ'); T.ku('KeyZ'); sstep(3);
            for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) sstep(1);
            sstep(180); T.kd('KeyZ'); T.ku('KeyZ'); sstep(8);
        }
        return ship.gmode === 'foot';
    }
    function roster() {      // [{ i (dbg.npcs index), id, name, role, trainer, reachable }] for the village's villagers, by day
        var ns = ship.dbg.npcs(), vs = ship.village.v.villagers, out = [];
        for (var i = 0; i < ns.length; i++) {
            if (ns[i].kind !== 'villager') continue;
            var v = vs.filter(function (q) { return q.id === ns[i].id; })[0]; if (!v) continue;
            out.push({ i: i, id: v.id, name: v.name, role: v.role, trainer: !!v.trainer, reachable: ns[i].reachable });
        }
        return out;
    }
    function approach(r) {      // face r from 2 H (harness), then walk up by W until the prompt names it (a closer neighbour owns the prompt); returns { txt, walked, named }
        var o = { txt: '', walked: 0, named: false, faced: 0 };
        // W4d-L: villagers walk (ring -> door), so the neighbour that shadowed r at the first 2 H spot is often gone or behind it a second later: re-face r from its CURRENT spot up to 3 times (not a looser clause: the prompt must still name r)
        for (var at = 0; at < 3 && !o.named; at++) {
            if (!face(r)) return o; o.faced++;
            if (at) {      // a neighbour 1-2 m in front of r on the pad -> r line stays the nearer one at equal angle (the game picks the nearer): come in from the side instead, 70 deg round r per attempt, alternating
                var hm = ship._g.hum, nq = ship.dbg.npcs().filter(function (q) { return q.id === r.id; })[0];
                if (nq) { var up = new THREE.Vector3().fromArray(nq.pos).normalize(), Q = new THREE.Quaternion().setFromAxisAngle(up, (at % 2 ? 1 : -1) * 70 * Math.PI / 180); hm.pos.applyQuaternion(Q); hm.hf.applyQuaternion(Q); hm.face.copy(hm.hf); sstep(20, dt); o.side = at; }
            }
            for (var w = 0; w < 16; w++) {
                sstep(8, dt); o.txt = prompt(); if (o.txt.indexOf(String(r.name).toUpperCase()) >= 0) { o.named = true; break; }
                T.kd('KeyW'); sstep(5, dt); T.ku('KeyW'); o.walked++;
            }
        }
        return o;
    }
    function promptAudit(R) {      // every villager: reachable flag, and the prompt names it with the right keys
        var bad = [], walked = 0;
        for (var a = 0; a < R.length; a++) {
            var r = R[a]; if (!r.reachable) { bad.push(r.role + ':unreachable ' + JSON.stringify(ship.dbg.npcs()[r.i]).slice(0, 160)); continue; }
            var ap = approach(r), txt = ap.txt; if (!txt) { bad.push(r.role + ':goto'); continue; }
            if (ap.walked) walked++;
            var want = r.trainer ? 'BATTLE' : 'FIGHT';
            var okP = ap.named && txt.indexOf('F · ' + want) >= 0 && txt.indexOf('T · TALK') >= 0 && (r.role !== 'trader' || /TRADE/.test(txt));
            if (!okP) bad.push(r.role + ' ' + r.name + ' tr=' + r.trainer + ' named=' + ap.named + ' walked=' + ap.walked + ': ' + txt.slice(0, 90) + ' | ' + ship.village.v.villagers.map(function (q) { return q.name.slice(0, 4) + '@' + q.x.toFixed(1) + ',' + q.z.toFixed(1) + (q.inside ? 'I' : ''); }).join(' '));
        }
        return { bad: bad, walked: walked };
    }
    function wallsAudit() {      // no outdoor villager inside a hut / fence / well wall box (village metres, read-only), and the village's own placement report
        var v = ship.village.v, out = [], rep = v.placement ? v.placement({ maxRadius: 1e9 }) : null;
        for (var i = 0; i < v.villagers.length; i++) {
            var q = v.villagers[i]; if (q.inside) continue;
            for (var j = 0; j < v.walls.length; j++) { var w = v.walls[j]; if (q.x > w.min.x && q.x < w.max.x && q.z > w.min.z && q.z < w.max.z && (q.y == null || (q.y <= w.max.y && q.y + 2 >= w.min.y))) { out.push(q.role + ' in ' + (w.name || j)); break; } }
        }
        return { inWalls: out, placement: rep ? { n: rep.n, outside: rep.outside, inside: rep.inside.length, unreachable: rep.unreachable.length, badSpawn: rep.badSpawn.length, pass: rep.pass } : null };
    }
    async function auditOthers(order) {      // B-A24: two more lush / rocky planets whose planetSpec lists a village: same reachability + prompt + wall checks
        var done2 = 0, tried = 0, skipped = [];
        for (var oi = 0; oi < order.length && done2 < 2 && tried < 24; oi++) {
            var node = order[oi]; tried++; T.reset(); ship.village.night(-1);
            if (!(await landOn(node))) { skipped.push(String(node.id).split('.').pop() + ':noland'); try { T.fly(); } catch (e) { /* ignore */ } continue; }
            sstep(60, dt);
            var sp = ship.dbg.planetSpec(); if (!(sp && sp.spec.structures.indexOf('village') >= 0)) { skipped.push(String(node.id).split('.').pop() + ':nospec'); T.fly(); sstep(10, dt); continue; }
            var key = String(node.id).split('.').pop(), Q = { id: String(node.id) }, look = ''; try { look = ship.ps.lookOf(node); } catch (e) { /* ignore */ }
            if (look !== 'lush' && look !== 'rocky') { skipped.push(key + ':' + look); T.fly(); sstep(10, dt); continue; }      // the village builder only builds on lush / rocky (spec village elsewhere is a no-op, P02)
            res.planets[key] = Q; plName = key + ': ';
            var made = ship.village.make(); for (var mk = 0; mk < 8 && !made; mk++) { sstep(60, dt); await T.pause(); made = ship.village.make(); }      // the village builds itself a few frames after landing (villageLife); the hook only helps it along
            chk('village built', made); if (!made) { plName = ''; T.fly(); continue; }
            ship.village.night(0); ship.village.goto(0, 11); sstep(300, dt);
            var R2 = roster(); Q.n = R2.length; Q.roles = R2.map(function (r) { return r.role; }).join(',');
            var pa2 = promptAudit(R2), wa = wallsAudit(); Q.walls = wa;
            chk('NPCs >= 4', R2.length >= 4, Q.roles);
            chk('every NPC reachable + prompt within 3 H', !pa2.bad.length, pa2.bad);
            chk('no outdoor NPC inside a hut / fence wall', !wa.inWalls.length && !!wa.placement && wa.placement.inside === 0 && wa.placement.unreachable === 0, wa);
            plName = ''; done2++; T.fly(); sstep(10, dt);
        }
        chk('two more village planets audited (B-A24)', done2 === 2, { tried: tried, done: done2, skipped: skipped, of: order.length });
    }
    function face(r) {      // harness: 2 H in front of NPC r, facing it
        var ns = ship.dbg.npcs(), ix = -1; for (var i = 0; i < ns.length; i++) if (ns[i].id === r.id) ix = i;
        if (ix < 0 || !ship.dbg.gotoNpc(ix)) return false; sstep(20, dt); return true;
    }
    async function onePlanet(node, first) {
        var P = { id: String(node.id) }; res.planets[P.id.split('.').pop()] = P;
        T.reset();
        if (!(await landOn(node))) { chk('landed on foot', false, ship.gmode); return false; }
        sstep(60, dt);
        var spec = ship.dbg.planetSpec(); chk('metagor spec lists a village', !!(spec && spec.spec.structures.indexOf('village') >= 0), spec && spec.spec.structures);
        if (!ship.village.make()) { chk('village built', false); return false; }
        ship.village.night(0); ship.village.goto(0, 11); sstep(300, dt);
        var sa = ship.dbg.siteAudit();      // W4d: the village site never depends on build order, and keeps off the Burger lot
        if (sa) { P.site = { sameDir: sa.sameDir, burger: sa.burger, distBurgerL: sa.distBurgerL, lots: sa.lots }; chk('village site identical predicted before / re-searched after the world build', sa.sameDir, P.site); chk('village site >= 24 L from the built Burger House (when one stands)', !sa.burger || sa.distBurgerL >= 24, P.site); }
        var R = roster();
        chk('village has >= 5 NPCs', R.length >= 5, P.roles);

        // ── (a) reachable + the F / T prompt names each NPC ──
        var pa = promptAudit(R), bad = pa.bad, walked = pa.walked;
        P.walkedUp = walked; var wa0 = wallsAudit(); P.walls = wa0;
        chk('no outdoor villager inside a hut / fence wall', !wa0.inWalls.length && !!wa0.placement && wa0.placement.inside === 0 && wa0.placement.unreachable === 0, wa0);
        chk('every villager reachable + prompt names it with F · FIGHT/BATTLE and T · TALK (trader TRADE)', !bad.length, bad);
        // within 60 deg: yaw 50 deg off an NPC and the prompt stays
        var vl = ship.village.v.villagers, gapOf = function (q) { var a = vl.filter(function (z) { return z.id === q.id; })[0], g = 1e9; if (a) vl.forEach(function (z) { if (z !== a) g = Math.min(g, Math.hypot(z.x - a.x, z.z - a.z)); }); return g; };
        var r0 = R.filter(function (q) { return q.role === 'farmer'; }).sort(function (a, b) { return gapOf(b) - gapOf(a); })[0] || R[0];      // W4d-L: the farmer with the most room (a neighbour 1.6 m in front of the 50 deg / talk targets shadows the prompt: game-side, see log)
        face(r0); sstep(10, dt); mouse(Math.round(50 * Math.PI / 180 / SENS), 0); sstep(12, dt);
        chk('prompt holds 50 deg off axis', prompt().indexOf(String(r0.name).toUpperCase()) >= 0, prompt().slice(0, 80));
        mouse(-Math.round(50 * Math.PI / 180 / SENS), 0); sstep(12, dt);

        // ── (b) T opens a talk line within 2 frames; Esc / T close; the mouse is locked while it is open ──
        face(r0); sstep(10, dt);
        var ft0 = ship.footTarget().kind + '/' + prompt().slice(0, 60);
        T.kd('KeyT'); T.ku('KeyT'); sstep(2, dt);
        chk('T opens a talk line within 2 frames', !!ship.rev28.dlg.open && /\S/.test(ship.rev28.dlg.text), [ft0, ship.rev28.dlg]);
        var hf0 = ship._g.hum.hf.clone(); mouse(400, 0); sstep(6, dt);
        chk('mouse look is locked while the talk line is open', ship._g.hum.hf.distanceTo(hf0) < 1e-6, ship._g.hum.hf.distanceTo(hf0));
        T.kd('Escape'); T.ku('Escape'); sstep(3, dt);
        chk('Esc closes the talk line', !ship.rev28.dlg.open);
        sstep(40, dt); T.kd('KeyT'); T.ku('KeyT'); sstep(2, dt); var o2 = ship.rev28.dlg.open;
        sstep(40, dt); T.kd('KeyT'); T.ku('KeyT'); sstep(2, dt);
        chk('T again closes it (re-open then T)', o2 && !ship.rev28.dlg.open, [o2, ship.rev28.dlg.open]);
        mouse(0, 0); sstep(30, dt);

        // ── (c) F, F -> GOR BRAWL; the scripted basic player beats a villager (L2-4) >= 60 % of 5; the card pays; a loss pays nothing; the rematch cooldown counts down ──
        var givePf = ship.dbg.profile(), PKF = await import('./pokemans-fighter.js');
        if (!givePf.pokemans.length) { var mon0 = PKF.trainerTeam('npc-test', 11, 'villager', 1)[0]; givePf.pokemans.push(mon0); givePf.party = [mon0.id]; givePf.activeMon = mon0.id; }      // harness: a starter mon (XP goes to it)
        var plain = R.filter(function (q) { return !q.trainer && (q.role === 'farmer' || q.role === 'kid'); });
        chk('village has non-trainer fighters', plain.length >= 2, P.roles);
        var wins = 0, fights = [], card0 = null;
        for (var fi = 0; fi < (opts.nV != null ? opts.nV : 5) && plain.length; fi++) {
            var vr = plain[fi % plain.length], g0 = gor(), xp0 = givePf.pokemans[0].xp | 0;
            var out = await fightOnce(vr, basicPlayer(100 + fi), fi === 0);
            var f1 = { role: vr.role, lvl: out.cpuLevel, won: out.won, frames: out.frames, coin: out.coin, gor: gor() - g0, xp: out.xp, line: !!out.line, ask: out.ask, started: out.started };
            fights.push(f1); if (out.won) wins++;
            if (out.won && !card0) card0 = out;
            clockOff += 61000;      // the 60 s rematch cooldown is wall-clock: step the clock instead of waiting
        }
        res.rates.villager = wins + '/' + fi; P.fights = fights;
        chk('villager CPU level is 2-4', fights.length && fights.every(function (x) { return x.lvl >= 2 && x.lvl <= 4; }), fights.map(function (x) { return x.lvl; }));
        chk('villager: scripted player wins >= 60 % of 5', wins >= 3, fights);
        chk('F, F: the ask opened then GOR BRAWL started every time', fights.every(function (x) { return x.ask && x.started; }), fights.map(function (x) { return [x.ask, x.started]; }));
        chk('a win pays: coin > 0 on the card AND in the bag, an XP line, a good-game line', fights.filter(function (x) { return x.won; }).every(function (x) { return x.coin > 0 && x.gor === x.coin && x.xp > 0 && x.line; }), fights.filter(function (x) { return x.won; }));

        // a loss (idle player): card shows no coin, the bag is unchanged, and the prompt counts down the rematch
        var vL = plain[0], gL = gor(); var lost = await fightOnce(vL, null, false);
        chk('idle player loses to a villager', !lost.won && lost.over, { won: lost.won, over: lost.over, frames: lost.frames });
        chk('a loss pays nothing (no coin on the card, bag unchanged)', lost.coin === 0 && gor() === gL && !lost.hasPay, { coin: lost.coin, gor: gor() - gL, card: lost.card });
        approach(vL); sstep(10, dt);
        chk('loss cooldown shows on the prompt (REMATCH n S)', /REMATCH \d+ S/.test(prompt()), prompt().slice(0, 100));
        clockOff += 11000; approach(vL); sstep(10, dt);
        chk('cooldown over: F · FIGHT is back', /F · FIGHT/.test(prompt()) && !/REMATCH/.test(prompt()), prompt().slice(0, 100));
        // the win cooldown: beat one, immediately look at the prompt
        var wv = plain[1 % plain.length], w2 = null;
        for (var tr2 = 0; tr2 < 3 && !(w2 && w2.won); tr2++) { w2 = await fightOnce(wv, basicPlayer(300 + tr2), false); if (!w2.won) clockOff += 11000; }
        approach(wv); sstep(10, dt);
        var cd0 = /REMATCH (\d+) S/.exec(prompt());
        chk('win cooldown: prompt counts down from ~60 s', !!(w2 && w2.won) && !!cd0 && +cd0[1] >= 50 && +cd0[1] <= 60, cd0 && cd0[0]);
        clockOff += 61000; approach(wv); sstep(10, dt);
        chk('after 61 s F · FIGHT is back', /F · FIGHT/.test(prompt()), prompt().slice(0, 100));

        // ── (e) the elder is L8 and beats the scripted player >= 60 % (no active mon: you fight as yourself) ──
        var keepParty = givePf.party.slice(), keepAct = givePf.activeMon; givePf.party = []; givePf.activeMon = null;
        var eld = R.filter(function (q) { return q.role === 'elder'; })[0], eWins = 0, eRows = [];
        if (!eld) chk('village has an elder', false, P.roles);
        for (var ei = 0; eld && ei < (opts.nE != null ? opts.nE : 5); ei++) {
            var eo = await fightOnce(eld, basicPlayer(500 + ei), false);
            eRows.push({ lvl: eo.cpuLevel, won: eo.won, frames: eo.frames, stocks: eo.stocks }); if (eo.over && !eo.won) eWins++;
            clockOff += 61000;
        }
        res.rates.elder = eWins + '/5 elder wins'; P.elder = eRows;
        chk('elder is CPU level 8', eRows.length && eRows.every(function (x) { return x.lvl === 8; }), eRows);
        chk('elder beats the scripted player >= 60 % of 5', eWins >= 3, eRows);

        // ── (d) a trainer: F -> BATTLE puts the active mon in as the fighter; a win pays gorCoin x team, XP, a PART ──
        givePf.party = keepParty; givePf.activeMon = keepAct;
        var trn = R.filter(function (q) { return q.trainer && q.role !== 'elder'; })[0] || R.filter(function (q) { return q.role === 'elder'; })[0];
        chk('village has a trainer villager', !!trn, P.roles);
        var tw = null, tRows = [];
        for (var ti = 0; trn && ti < 4 && !(tw && tw.won); ti++) {
            tw = await fightOnce(trn, basicPlayer(700 + ti), false); tRows.push({ party: tw.party, ids: tw.ids, st: tw.stocks, won: tw.won, mon: tw.monMe, foe: tw.foeMon, frames: tw.frames, coin: tw.coin, part: tw.part, xp: tw.xp }); clockOff += 61000;
        }
        P.trainer = tRows; res.rates.trainer = tRows.filter(function (x) { return x.won; }).length + '/' + tRows.length;
        chk('BATTLE: the active mon is your fighter', tRows.length && tRows.every(function (x) { return x.mon; }), tRows);
        chk('trainer win pays coin, XP and a PART', !!(tw && tw.won && tw.coin > 0 && tw.xp > 0 && tw.part), tRows);
        return true;
    }

    // one F, F fight against roster entry r with `player` (null = idle). Returns what the card showed.
    async function fightOnce(r, player, checkOverlay) {
        var o = { won: false, over: false, started: false, ask: false, frames: 0, coin: 0, xp: 0, line: false, hasPay: false, card: '' };
        releaseAll(); sstep(10, dt);
        var ap = approach(r); if (!ap.named) { o.error = 'prompt never named ' + r.name + ': ' + ap.txt.slice(0, 60); return o; }
        tap('KeyF', 2);      // 1st F: loads the ring (async) then opens the 4 s ask
        for (var i = 0; i < 60 && !/AGAIN/.test(prompt()); i++) { await sleep(80); sstep(3, dt); }
        o.ask = /AGAIN/.test(prompt());
        tap('KeyF', 2);      // 2nd F inside the window
        for (i = 0; i < 200 && !fightOn(); i++) { sstep(1, dt); if (i % 20 === 0) await sleep(10); }
        o.started = fightOn(); if (!o.started) return o;
        var sess = ship._gb.fightSess; sstep(2, dt);
        o.cpuLevel = sess.cfg.players[1].tier; o.monMe = !!(sess.cfg.players[0].def && sess.cfg.players[0].def.mon); o.foeMon = !!(sess.cfg.players[1].def && sess.cfg.players[1].def.mon); o.stocks = sess.cfg.players.map(function (q) { return q.stocks; }).join('/'); o.party = !!ship._gb.party; o.ids = sess.cfg.players.map(function (q) { return q.def && q.def.id; }).join('/');
        if (checkOverlay) {
            var ov = document.querySelector('.smw');
            o.overlay = !!(ov && ov.style.display !== 'none'); o.phase0 = sess.state.phase;
            chk('overlay is up and the count-in runs', o.overlay && sess.state.phase === 'count', [o.overlay, sess.state.phase]);
        }
        var n = 0, mx = 14000;
        while (fightOn() && sess.state.phase !== 'over' && n < mx) {
            if (player) { var S = sess.sim, f = S.fighters[0], m = player(S, f, n); for (var k = 0; k < KEYOF.length; k++) key(KEYOF[k][1], !!(m & KEYOF[k][0])); }
            sstep(1, dt); n++; if (n % 30 === 0) await T.pause();
        }
        releaseAll(); o.frames = n; var rs = sess.state.result; o.over = !!rs; o.won = !!(rs && rs.winner === 0);
        for (i = 0; i < 260 && fightOn(); i++) {      // real-time pacing: the game closes the ring 2.6 s after the result; read the card while it is up
            sstep(1, dt); await sleep(14);
            var rw = document.querySelector('.smw .sm-rwd');
            if (rw && rw.textContent.length > 3) { o.card = rw.textContent; var cn = /\+(\d+) gorCoin/.exec(o.card), xp = /\+(\d+) XP/.exec(o.card); o.coin = cn ? +cn[1] : 0; o.xp = xp ? +xp[1] : 0; o.line = !!rw.querySelector('.line'); o.part = !!rw.querySelector('.part'); }
            else if (!o.card && document.querySelector('.smw .sm-res.on, .smw .sm-results.on')) o.card = '(card, no reward block)';
        }
        o.hasPay = o.coin > 0 || o.xp > 0 || !!o.part;
        for (i = 0; i < 60 && fightOn(); i++) { sstep(2, dt); await sleep(30); }
        sstep(60, dt); releaseAll();
        return o;
    }
}

// ── C4 shared helper (js/ship-planet-tests.js gE1 / gE2): the villager fight with REAL keys, no obWon() injection ──
// On foot on a planet with a village: build it, day, put the player 2 H in front of a human villager (the harness stands in for the walk), W until the prompt names it,
// F (loads the ring, asks AGAIN), F (starts GOR BRAWL, body.sh-fight), then the scripted basic player presses A / D / J / Space / L until the sim reports a result. Up to `tries`
// villagers (a loss shifts the rematch clock +61 s). Returns { started, asked, won, tries, frames, rows[] }; the quest chain advances by the game's own fightResult().
export async function villagerFight(T, ship, o) {
    o = o || {};
    var dt = 0.016, held = {}, out = { asked: false, started: false, won: false, tries: 0, frames: 0, rows: [] }, clockOff = 0;
    var realNow = Date.now; Date.now = function () { return realNow.call(Date) + clockOff; };
    var plDesc = Object.getOwnPropertyDescriptor(document, 'pointerLockElement');
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: function () { return document.body; } });
    function key(code, on) { if (!!held[code] === on) return; held[code] = on; if (on) T.kd(code); else T.ku(code); }
    function releaseAll() { Object.keys(held).forEach(function (c) { if (held[c]) key(c, false); }); }
    function prompt() { return ((document.querySelector('.gor-prompt') || {}).textContent || '').replace(/\s+/g, ' '); }
    function fightOn() { return document.body.classList.contains('sh-fight'); }
    function tap(code, frames) { T.kd(code); sstep(frames || 1, dt); T.ku(code); }
    try {
        if (ship.gmode !== 'foot') { out.error = 'not on foot (' + ship.gmode + ')'; return out; }
        if (!ship.village.v) { ship.village.make(); sstep(10); }
        if (!ship.village.v) { out.error = 'no village on this planet'; return out; }
        ship.village.night(0); ship.village.goto(0, 11); sstep(300);      // day, player at the well: nobody is indoors
        var vs = ship.village.info().villagers.filter(function (v) { return v.role !== 'elder' && v.role !== 'golum' && !v.inside; });
        if (!vs.length) { out.error = 'no human villager'; return out; }
        vs.sort(function (x, y) { return (x.role === 'trader' ? 1 : 0) - (y.role === 'trader' ? 1 : 0); });      // the trader out-fights the scripted player (0/3 so far): other roles first
        for (var a = 0; a < vs.length && a < (o.tries || 4) && !out.won; a++) {
            var ns = ship.dbg.npcs(), ix = -1; for (var k = 0; k < ns.length; k++) if (ns[k].kind === 'villager' && ns[k].id === vs[a].id) ix = k;
            if (ix < 0 || !ship.dbg.gotoNpc(ix)) continue;
            sstep(30, dt); releaseAll();
            for (var w = 0; w < 6 && ship.footTarget().kind !== 'villager'; w++) { tap('KeyW', 4); sstep(4, dt); }
            if (ship.footTarget().kind !== 'villager') { out.rows.push({ role: vs[a].role, why: 'never faced it' }); continue; }
            out.tries++;
            tap('KeyF', 2); sstep(8, dt);
            for (var i = 0; i < 60 && !/AGAIN/.test(prompt()); i++) { await new Promise(function (r) { setTimeout(r, 80); }); sstep(3, dt); }
            var asked = /AGAIN/.test(prompt()); out.asked = out.asked || asked;
            tap('KeyF', 2);
            for (i = 0; i < 400 && !fightOn(); i++) { sstep(1, dt); if (i % 20 === 0) await T.pause(); }      // the ring module loads async
            if (!fightOn()) { out.rows.push({ role: vs[a].role, asked: asked, why: 'no sh-fight' }); clockOff += 61000; continue; }
            out.started = true;
            var sess = ship._gb.fightSess, player = basicPlayer(900 + a), n = 0;
            sstep(2, dt);
            while (fightOn() && sess.state.phase !== 'over' && n < 14000) {
                var S = sess.sim, f = S.fighters[0], m = player(S, f, n);
                for (var q = 0; q < KEYOF.length; q++) key(KEYOF[q][1], !!(m & KEYOF[q][0]));
                sstep(1, dt); n++; if (n % 30 === 0) await T.pause();
            }
            releaseAll(); var rs = sess.state.result, won = !!(rs && rs.winner === 0);
            out.frames += n; out.rows.push({ role: vs[a].role, asked: asked, frames: n, won: won });
            for (i = 0; i < 260 && fightOn(); i++) { sstep(1, dt); await new Promise(function (r) { setTimeout(r, 14); }); }      // the game closes the ring 2.6 s after the result
            sstep(60, dt); out.won = won; clockOff += 61000;
        }
    } catch (e) { out.error = String(e && e.stack || e); }
    releaseAll(); T.clearKeys(); Date.now = realNow;
    try { if (plDesc) Object.defineProperty(document, 'pointerLockElement', plDesc); else delete document.pointerLockElement; } catch (e2) { /* ignore */ }
    return out;
}
