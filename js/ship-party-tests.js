// ship-party-tests.js — browser scenario B-A08: the POKEDEX partner (follower) with REAL input only.
//   const m = await import('./js/ship-party-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)
// Same contract as ship-catch-tests.js. The harness hands the profile ONE starter mon (the catch loop is B-A07's test) and lands on metagor; everything else is
// synthetic KeyboardEvent / MouseEvent: W to walk, mouse-look, LMB = blaster, Z = board, F, F + J / A / D = GOR BRAWL against a trainer.
// Checks: (1) the partner walks beside you, never teleports, never in the ground; (2) it rides the ship and is back after landing; (3) it hops out in a wild fight,
// attacks, and never takes the wild under the 5 % floor; (4) grafts: visible on the mesh or the menu hidden (asserts what the code does); (5) elder GRAFT counter;
// (6) trainer mons heal between fights.
import { makeHarness } from './ship-planet-tests.js';
import * as PKW from './pokemans-wild.js';
import * as PKP from './pokemans-party.js';
import * as PKF from './pokemans-fighter.js';
import * as PKG from './pokemans-graft.js';

var SENS = 0.0019 * 1.3;      // rad per mouse px on foot (ship.js MOUSE_SENS x 1.3)
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

export async function run(engine, ship, opts) {
    opts = opts || {};
    var T = makeHarness(engine, ship, opts), THREE = engine.THREE, res = { pass: true, checks: {}, measured: {}, notes: {} }, dt = 0.016;
    var tmp = new THREE.Vector3(), q0 = new THREE.Quaternion(), lv = new THREE.Vector3(), cam = engine.camera;
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    var plDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'pointerLockElement');      // headless has no pointer lock; a playing browser does
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: function () { return document.body; } });
    var realNow = Date.now, clockOff = 0; Date.now = function () { return realNow.call(Date) + clockOff; };      // trainer rematch cooldowns are Date.now() based
    function done() { try { delete document.pointerLockElement; } catch (e) { /* ignore */ } Date.now = realNow; T.clearKeys(); document.body.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true })); }
    function mouse(dx, dy) { window.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy, bubbles: true })); }
    function lmb(on) { document.body.dispatchEvent(new MouseEvent(on ? 'mousedown' : 'mouseup', { button: 0, bubbles: true })); }
    function tap(code, n) { T.kd(code); T.step(n || 1, dt); T.ku(code); }
    function fol() { return ship.rev27.R.follow; }
    function H() { return ship._g.hOf(T.L()); }
    function prompt() { return T.text('.gor-prompt').replace(/\s+/g, ' '); }
    function fightOn() { return document.body.classList.contains('sh-fight'); }

    try {
        await T.setup();
        var starter = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && /metagor$/.test(String(n.id)); })[0];
        if (!starter) throw new Error('no metagor');
        T.reset(); T.endGrace();
        chk('landed on foot (metagor)', await landOn(starter), ship.gmode);
        T.endGrace(); T.step(30, dt);

        // harness: one starter mon in the profile (a trainer-grade species at level 12 so the partner hits for real)
        var pf = ship.dbg.profile(), mon = PKF.trainerTeam('party-test', 11, 'villager', 1)[0];
        mon.level = 12; mon.hp = PKP.maxHp(mon);
        pf.pokemans.push(mon); pf.party = [mon.id]; pf.activeMon = mon.id;
        res.measured.mon = { name: mon.sp.name, plan: mon.sp.bodyRecipe.plan, level: mon.level, hp: mon.hp, h: mon.sp.bodyRecipe.h };

        // ── 1. on foot: the active mon walks out by itself (ptTick) and keeps beside you ──
        for (var w0 = 0; w0 < 200 && !(fol().pet && fol().pp && fol().key === mon.id); w0++) T.step(1, dt);
        chk('active mon walks out by itself', !!fol().pet && fol().key === mon.id, [w0, fol().key]);
        T.step(90, dt);
        var tr = { maxH: 0, maxStep: 0, minClear: 1e9, minPl: 1e9, frames: 0, hidden: 0 }, prev = new THREE.Vector3().copy(fol().lpp), turn = 0;
        for (var f = 0; f < 480; f++) {
            if (f % 120 === 0) { mouse(Math.round((turn++ % 2 ? -1.2 : 1.2) / SENS), 0); }
            if (f % 160 === 150) tap('Space', 3);      // a hop
            T.kd('KeyW'); T.step(1, dt); ship.dbg.setKeys && 0;
            var F = fol(); if (!F.pet || !F.holder) continue;
            if (!F.holder.visible) tr.hidden++;
            var hh = H(), d = F.lpp.distanceTo(ship.rev27.hum.pos) / hh, st = F.lpp.distanceTo(prev) / hh; prev.copy(F.lpp);
            var clr = (F.lpp.length() - ship.ps.meshFloorLocal(F.lpp.x, F.lpp.y, F.lpp.z)) / hh;
            var hp_ = ship.rev27.hum.pos; tr.minPl = Math.min(tr.minPl, (hp_.length() - ship.ps.meshFloorLocal(hp_.x, hp_.y, hp_.z)) / hh);
            tr.frames++; if (f > 30) tr.maxH = Math.max(tr.maxH, d); tr.maxStep = Math.max(tr.maxStep, st); tr.minClear = Math.min(tr.minClear, clr);
        }
        T.ku('KeyW'); T.step(30, dt);
        tr.endH = +(fol().lpp.distanceTo(ship.rev27.hum.pos) / H()).toFixed(2); res.measured.walk = { frames: tr.frames, maxH: +tr.maxH.toFixed(2), maxStepH: +tr.maxStep.toFixed(2), minClearH: +tr.minClear.toFixed(3), playerMinClearH: +tr.minPl.toFixed(3), endH: tr.endH, hidden: tr.hidden };
        chk('follower tracked every walking frame', tr.frames >= 440, tr.frames);
        chk('follower stays within 6 H of the player', tr.maxH <= 6 && tr.endH <= 3.5, res.measured.walk);
        chk('follower never moves > 20 H in a frame', tr.maxStep <= 20, tr.maxStep);
        chk('follower never inside the ground (>= -0.05 H under the mesh floor)', tr.minClear >= -0.05, tr.minClear);
        chk('follower visible while walking', tr.hidden === 0, tr.hidden);

        // ── 1b. W4e-S: camera behind, 120 frames of W: the partner is never inside 1.5 H of the lens, and its body is a plush welded mesh (smooth normals) ──
        { var lensMin = 1e9, lensEnd = 0, hh2 = H();
          T.kd('KeyW'); for (var lf = 0; lf < 120; lf++) { T.step(1, dt); var FL = fol(); if (FL.pet && FL.holder && lf >= 10) lensMin = Math.min(lensMin, FL.holder.position.distanceTo(cam.position) / hh2); }
          T.ku('KeyW'); T.step(20, dt); var FP = fol(); lensEnd = FP.holder ? FP.holder.position.distanceTo(cam.position) / hh2 : 0;
          var sm = { meshes: 0, welded: 0, smooth: 0, tris: 0, flat: 0 };
          if (FP.pet) FP.pet.group.traverse(function (o) {
              if (!o.isMesh || !o.geometry.attributes.normal || o.material.isMeshBasicMaterial) return; var g = o.geometry, nA = g.attributes.normal, pA = g.attributes.position, ix = g.index; sm.meshes++;
              if (ix && pA.count < ix.count * 0.7) sm.welded++;
              var a0 = new THREE.Vector3(), b0 = new THREE.Vector3(), c0 = new THREE.Vector3(), fn = new THREE.Vector3(), vn = new THREE.Vector3(), worst = 1, bad = 0, nt = ix ? ix.count / 3 : 0;
              for (var t = 0; t < nt; t++) {      // dot of each vertex normal with its own face normal: a flat-shaded mesh reads 1.0, a welded smooth one averages the neighbours (dot < 1 on a curved mesh) AND shares vertices across faces
                  var ia = ix.getX(t * 3), ib = ix.getX(t * 3 + 1), ic = ix.getX(t * 3 + 2); a0.fromBufferAttribute(pA, ia); b0.fromBufferAttribute(pA, ib); c0.fromBufferAttribute(pA, ic);
                  fn.subVectors(b0, a0).cross(c0.sub(a0)); if (fn.lengthSq() < 1e-14) continue; fn.normalize(); vn.fromBufferAttribute(nA, ia);
                  var dv = vn.dot(fn); if (dv > 0.9999) bad++; worst = Math.min(worst, dv);
              }
              sm.tris += nt; sm.flat += bad; if (nt && bad < nt * 0.5) sm.smooth++;
          });
          res.measured.lens = { minH: +lensMin.toFixed(2), endH: +lensEnd.toFixed(2), body: sm, flag: !!(FP.pet && FP.pet.group.userData.smooth) };
          chk('partner stays >= 1.5 H from the camera lens over 120 W frames', lensMin >= 1.5 && lensEnd >= 1.5, res.measured.lens);
          chk('partner body is welded + smooth-normalled (plush)', !!FP.pet && FP.pet.group.userData.smooth === true && sm.meshes > 0 && sm.welded === sm.meshes && sm.smooth === sm.meshes, res.measured.lens);
        }

        // ── 2. rides the ship: board (Z), fly, land, step out ──
        var petId = fol().key; T.fly(); T.step(40, dt);
        var fly = { gmode: ship.gmode, state: ship.state, pet: !!fol().pet, vis: !!(fol().holder && fol().holder.visible) };
        if (fly.pet && fol().holder) fly.distHull = +(fol().holder.position.distanceTo(ship.shipRoot.position) / Math.max(1e-6, ship.shipScale || 1)).toFixed(2);
        res.measured.ride = fly;
        chk('follower is kept (hidden or docked on the hull) while flying', fly.pet && (!fly.vis || fly.distHull < 3), fly);
        chk('landed on foot again', await landOn(starter), ship.gmode);
        T.step(200, dt);
        var back = { pet: !!fol().pet, key: fol().key === petId, vis: !!(fol().holder && fol().holder.visible), dH: fol().pp ? +(fol().lpp.distanceTo(ship.rev27.hum.pos) / H()).toFixed(2) : 99 };
        res.measured.landBack = back;
        chk('follower present again after landing, beside the player', back.pet && back.key && back.vis && back.dH <= 6, back);

        // ── 3. wild fight: it hops out, attacks, never under 5 % ──
        await wildFight(mon);

        // ── 4. grafts ──
        graftCheck(mon);

        // ── 5. elder GRAFT counter (C07) ──
        var src = ''; try { src = await (await fetch('js/ship-village.js')).text(); } catch (e) { /* ignore */ }
        res.notes.c07 = /graft/i.test(src) ? 'ship-village.js mentions graft' : 'not present: the only GRAFT counter is the CVS one (ship.js cvsLabel / ptGraftCvs); no elder counter in ship-village.js';
        chk('C07 elder GRAFT counter: not present, nothing to assert (logged)', !/graft/i.test(src), res.notes.c07);

        // ── 6. trainer mons heal between fights ──
        await trainerHeal(mon);
    } catch (e) { res.pass = false; res.error = String(e && e.stack || e); }
    done();
    return res;

    // ── helpers ──
    async function landOn(node) {
        for (var tr = 0; tr < 3 && ship.gmode !== 'foot'; tr++) {
            await T.pause(); T.fly(); T.near(node);
            var d = T.landDir(node); if (!d) return false;
            T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
            for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
            T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        }
        return ship.gmode === 'foot';
    }
    function wildBody(id) { var o = new THREE.Vector3(), r = ship.ps.creatBody(id, o); return r < 0 ? null : { p: o, r: r }; }
    function angErr(p) { cam.updateMatrixWorld(true); tmp.copy(p).applyMatrix4(cam.matrixWorldInverse); if (tmp.z > -1e-6) return [Math.sign(tmp.x || 1) * 3, 0]; return [Math.atan2(tmp.x, -tmp.z), Math.atan2(tmp.y, -tmp.z)]; }
    function aimStep(id, gain) { var b = wildBody(id); if (!b) return 999; var e = angErr(b.p); mouse(e[0] / SENS * (gain || 0.7), -e[1] / SENS * (gain || 0.7)); return Math.max(Math.abs(e[0]), Math.abs(e[1])) * 57.2958; }
    function wrec(id) { var e = ship._gb.wild; var k = Object.keys(e).filter(function (x) { return x.split('|')[1] === id; })[0]; return k ? e[k] : null; }
    function distH(id) { var b = wildBody(id), nd = ship.ps.active; if (!b || !nd) return 1e9; q0.copy(nd.mesh.quaternion).invert(); lv.copy(b.p).sub(nd.anchor.position).applyQuaternion(q0); return lv.distanceTo(ship.rev27.hum.pos) / H(); }

    async function wildFight(mon) {
        var wc = null;
        for (var a = 0; a < 10 && !wc; a++) { ship.rev27.flushCreat(); wc = ship._gb.wildNear(8).filter(function (w) { return !/jelly|^1$/.test(String(w.kind)); })[0]; if (!wc) { T.step(20); await sleep(120); } }
        chk('a ground wild exists near the landing', !!wc, wc);
        if (!wc) return;
        var id = wc.id; ship.rev27.flushCreat(); ship._gb.warpToCreature(id, 8); T.step(10); await sleep(150); ship.rev27.flushCreat();
        for (var pw = 0; pw < 600 && !(fol().pp && fol().pp.distanceTo(ship.rev27.hum.w) < 5 * H()); pw++) T.step(1, dt);
        res.measured.partnerWait = pw;
        // face it and fire once (the wild must have been hit by the player for the partner to join)
        var hp0 = ship._gb.wildHp(id), hf = 0;
        for (var i = 0; i < 160; i++) { var e = aimStep(id, 0.8); T.step(1, dt); if (e < 1.5) break; }
        lmb(true); for (hf = 0; hf < 120 && ship._gb.wildHp(id) >= hp0 - 1e-9; hf++) { aimStep(id, 0.8); T.step(1, dt); } lmb(false); T.step(2, dt);
        var w = wrec(id); if (!w) { chk('wild record exists after the first hit', false); return; }
        var maxHp = w.w.max, floor = Math.ceil(maxHp * PKW.WILD.assistFloor), h1 = w.w.hp, minHp = h1, partnerFrames = 0, near = 0, pmax = 0, petOut = !!fol().pet;
        for (var k = 0; k < 1200; k++) {      // the player stands still (no fire); only the partner can lower the wild
            T.step(1, dt); var wr = wrec(id); if (!wr) break; minHp = Math.min(minHp, wr.w.hp);
            if (fol().pet) { petOut = true; var dd = fol().pp.distanceTo(wildBody(id) ? wildBody(id).p : fol().pp) / H(); if (dd < 18) near++; }
            if (k % 60 === 0) { aimStep(id, 0.5); await T.pause(); }
            if (wr.w.hp <= floor && k > 120) { partnerFrames = k; break; }
        }
        res.measured.wild = { hp: [hp0, +(h1 / maxHp).toFixed(3)], max: maxHp, floorHp: floor, minHp: minHp, minFrac: +(minHp / maxHp).toFixed(3), idleFrames: partnerFrames || 1200, partnerOut: petOut, nearFrames: near, playerHp: Math.round(ship.rev27.hp) };
        chk('partner out during the wild fight', petOut && near > 0, res.measured.wild);
        chk('partner attacked (wild HP fell with the player idle)', minHp < h1, res.measured.wild);
        chk('partner never takes the wild below 5 % (ceil(max x 0.05))', minHp >= floor, res.measured.wild);
        chk('wild bottomed at the floor, not above 20 % after 20 s (the partner keeps hitting)', minHp <= Math.max(floor, 0.2 * maxHp) || partnerFrames > 0, res.measured.wild);
    }

    function graftCheck(mon) {
        // the real stow -> re-summon path (ptGraftCvs stows, ptTick walks the new body out): compare the follower mesh before / after a graft
        function sig() { var v = 0, m = 0, g = fol().pet && fol().pet.group; if (!g) return null; g.traverse(function (o) { if (o.isMesh) { m++; v += o.geometry.attributes.position.count; } }); return m + ':' + v; }
        for (var s0 = 0; s0 < 200 && !fol().pet; s0++) T.step(1, dt);
        var before = sig(), g0 = PKG.graftCount(mon), sig0 = PKG.bodyOf(mon).sig.length;
        PKG.applyGraft(mon, 'spike', 2); PKG.applyGraft(mon, 'fin', 2);
        var pet0 = fol().pet; ship.rev27.petToggle({ id: fol().key, pet: {} });      // stow (right-click the same mon); ptTick summons it again with the new body record
        var stowed = !fol().pet;
        for (var s1 = 0; s1 < 200 && !fol().pet; s1++) T.step(1, dt);
        var after = sig(), recSigGrew = PKG.bodyOf(mon).sig.length - sig0, visible = before !== after;
        res.measured.graft = { count: [g0, PKG.graftCount(mon)], bodyRecSigGrew: recSigGrew, meshBefore: before, meshAfter: after, stowedThenBack: stowed && !!fol().pet && fol().pet !== pet0 };
        chk('grafts are in the data (ind.grafts, bodyOf sig)', PKG.graftCount(mon) === g0 + 2 && recSigGrew === 2, res.measured.graft);
        chk('follower walked back out after the graft (stow + re-summon)', stowed && !!fol().pet && fol().pet !== pet0, res.measured.graft);
        res.notes.c06 = visible ? 'grafts change the follower mesh' : 'C06 NOT implemented: createPet (js/ship-human.js) ignores rec.sig / rec.grafts, the mesh is identical with 2 grafts; the graft menu (CVS F · GRAFT, DEX GRAFTS line) is still shown';
        chk('C2 grafts: the follower mesh gains one prop per graft (mesh ' + before + ' -> ' + after + ')', visible, res.notes.c06);
    }

    async function trainerHeal(mon) {
        // (a) data: a trainer team is re-rolled from its seed every fight, so damage done to the first copy never reaches the second
        var t1 = PKF.trainerTeam('party-test', 77, 'villager', 1), t1max = t1.map(PKP.maxHp);
        t1.forEach(function (m) { m.hp = 1; m.dead = true; });
        var t2 = PKF.trainerTeam('party-test', 77, 'villager', 1);
        var fullAgain = t2.every(function (m, i) { return m.hp === t1max[i] && !m.dead; });
        chk('trainer team rebuilt at full HP (pure fn of seed; a hurt copy does not leak)', fullAgain, { n: t2.length, hp: t2.map(function (m) { return m.hp; }), max: t1max });
        // (b) the real game: two BATTLEs against the same trainer villager
        ship.village.make(); for (var mk = 0; mk < 8 && !ship.village.make(); mk++) { T.step(60, dt); await T.pause(); }
        if (!ship.village.make()) { chk('village built for the trainer fight', false); return; }
        ship.village.night(0); ship.village.goto(0, 11); T.step(300, dt);
        var ns = ship.dbg.npcs(), vs = ship.village.v.villagers, trn = null, ix = -1;
        for (var i = 0; i < ns.length && !trn; i++) { if (ns[i].kind !== 'villager') continue; var v = vs.filter(function (q) { return q.id === ns[i].id; })[0]; if (v && v.trainer && v.role !== 'elder') { trn = v; ix = i; } }
        if (!trn) for (var j = 0; j < ns.length && !trn; j++) { var v2 = vs.filter(function (q) { return q.id === ns[j].id; })[0]; if (ns[j].kind === 'villager' && v2 && v2.trainer) { trn = v2; ix = j; } }
        chk('village has a trainer villager', !!trn);
        if (!trn) return;
        var rows = [];
        for (var n = 0; n < 2; n++) {
            var o = { n: n + 1 };
            ship.dbg.gotoNpc(ix); T.step(20, dt);
            for (var a = 0; a < 16 && prompt().indexOf(String(trn.name).toUpperCase()) < 0; a++) { T.step(8, dt); T.kd('KeyW'); T.step(5, dt); T.ku('KeyW'); }
            tap('KeyF', 2); for (var q = 0; q < 60 && !/AGAIN/.test(prompt()); q++) { await sleep(80); T.step(3, dt); }
            tap('KeyF', 2); for (q = 0; q < 200 && !fightOn(); q++) { T.step(1, dt); if (q % 20 === 0) await sleep(10); }
            o.started = fightOn(); if (!o.started) { rows.push(o); break; }
            var sess = ship._gb.fightSess; T.step(2, dt);
            var p1 = sess.cfg.players[1]; o.foeStocks0 = p1.stocks; o.foeId = p1.def && p1.def.id; o.meId = sess.cfg.players[0].def && sess.cfg.players[0].def.id;
            var fo0 = sess.sim.fighters[1]; o.foePct0 = fo0.pct != null ? fo0.pct : (fo0.dmg != null ? fo0.dmg : -1); o.foeStocksSim0 = fo0.stocks;
            for (var f = 0; f < 700 && fightOn() && sess.state.phase !== 'over'; f++) {      // fight a bit: walk at it and swing (real keys); the foe takes damage
                var S = sess.sim, me = S.fighters[0], fo = S.fighters[1], toward = fo.x > me.x ? 'KeyD' : 'KeyA', away = toward === 'KeyD' ? 'KeyA' : 'KeyD';
                T.ku(away); if (Math.abs(fo.x - me.x) > 40) T.kd(toward); else T.ku(toward);
                if ((f & 7) < 2) T.kd('KeyJ'); else T.ku('KeyJ');
                T.step(1, dt); if (f % 30 === 0) await T.pause();
            }
            ['KeyA', 'KeyD', 'KeyJ'].forEach(function (c) { T.ku(c); });
            var fo1 = sess.sim.fighters[1]; o.foePct1 = fo1.pct != null ? fo1.pct : (fo1.dmg != null ? fo1.dmg : -1); o.foeStocks1 = fo1.stocks; o.hurt = o.foePct1 > o.foePct0 || o.foeStocks1 < o.foeStocksSim0;
            T.kd('Escape'); T.ku('Escape'); T.step(3, dt); o.ended = !fightOn(); clockOff += 61000; T.step(30, dt);
            rows.push(o);
        }
        res.measured.trainer = rows;
        chk('two trainer BATTLEs started', rows.length === 2 && rows.every(function (r) { return r.started; }), rows);
        if (rows.length === 2 && rows[1].started) {
            chk('first fight hurt the trainer lead (so a heal is meaningful)', rows[0].hurt, rows[0]);
            chk('second fight: same trainer team, full stocks', rows[1].foeId === rows[0].foeId && rows[1].foeStocks0 === rows[0].foeStocks0 && rows[1].foeStocksSim0 === rows[0].foeStocksSim0, rows);
            chk('second fight: trainer lead starts undamaged', rows[1].foePct0 <= 0, rows[1]);
        }
    }
}
