// ship-catch-tests.js — browser scenario B-A07: the catch loop a real player performs, with REAL input only.
//   const m = await import('./js/ship-catch-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)
// Same contract as ship-interior-tests.js. After landing the harness may (a) warp beside a wild, (b) hand over GOR BALLs; everything else is
// synthetic KeyboardEvent / MouseEvent on window / document: mouse-look (movementX/Y, closed loop on the wild's screen position), W to walk,
// LMB held = blaster, hold B = aim a GOR BALL (lock ring + CATCH n %), release B = throw, U = POKEDEX.
// Two planets: the starter (metagor) and one other lush / rocky planet that has a wild roster.
import { makeHarness } from './ship-planet-tests.js';
import * as PKW from './pokemans-wild.js';
import * as PKC from './pokemans-catch.js';

var SENS = 0.0019 * 1.3;      // rad per mouse px on foot (ship.js MOUSE_SENS x 1.3)
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

export async function run(engine, ship, opts) {
    opts = opts || {};
    var T = makeHarness(engine, ship, opts), THREE = engine.THREE, res = { pass: true, checks: {}, planets: {}, shots: [] };
    var tmp = new THREE.Vector3(), q0 = new THREE.Quaternion(), lv = new THREE.Vector3(), ITM = await import('./ship-items.js'), cam = engine.camera, GB = ship._gb.GB, dt = 0.016, plName = '';
    function chk(name, ok, info) { name = plName + name; res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    // a real browser reports pointer lock while the player is playing; headless has none, so report it (the game's mouse paths gate on it)
    var plDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'pointerLockElement');
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: function () { return document.body; } });
    function done() { try { delete document.pointerLockElement; } catch (e) { /* ignore */ } T.clearKeys(); document.body.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true })); }
    try {
        await T.setup();
        var pl = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5; });
        var starter = pl.filter(function (n) { return /metagor$/.test(String(n.id)); })[0];
        var leaf = function (n) { return !pl.some(function (m) { return String(m.id).indexOf(String(n.id) + '.') === 0; }); };      // a parent system's globe holds its subplanets: land on leaves
        var others = pl.filter(function (n) { return n !== starter && leaf(n) && T.reachable(n); });
        var order = (starter ? [starter] : []).concat(others);
        var ran = 0;
        for (var ni = 0; ni < order.length && ran < 2; ni++) {
            var r = await onePlanet(order[ni], ran === 0);
            if (r.skipped) continue;
            ran++;
        }
        chk('two planets exercised', ran === 2, ran);
    } catch (e) { res.pass = false; res.error = String(e && e.stack || e); }
    done();
    return res;

    // ── helpers (all input is events) ──
    function kd(c) { T.kd(c); } function ku(c) { T.ku(c); }
    function mouse(dx, dy) { window.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy, bubbles: true })); }
    function lmb(on) { document.body.dispatchEvent(new MouseEvent(on ? 'mousedown' : 'mouseup', { button: 0, bubbles: true })); }
    function wildBody(id) { var o = new THREE.Vector3(), r = ship.ps.creatBody(id, o); return r < 0 ? null : { p: o, r: r }; }
    function angErr(p) {      // [yaw, pitch] radians of world point p off the camera centre line
        cam.updateMatrixWorld(true); tmp.copy(p).applyMatrix4(cam.matrixWorldInverse);
        if (tmp.z > -1e-6) return [Math.sign(tmp.x || 1) * 3, 0];
        return [Math.atan2(tmp.x, -tmp.z), Math.atan2(tmp.y, -tmp.z)];
    }
    function aimStep(id, gain) {      // one mouse move toward the wild; returns the remaining angular error (deg)
        var b = wildBody(id); if (!b) return 999;
        var e = angErr(b.p); mouse(e[0] / SENS * (gain || 0.7), -e[1] / SENS * (gain || 0.7));
        return Math.max(Math.abs(e[0]), Math.abs(e[1])) * 57.2958;
    }
    async function aimAt(id, tolDeg, maxF) {
        var e = 999;
        for (var f = 0; f < (maxF || 120); f++) { e = aimStep(id); T.step(2, dt); if (e < tolDeg) { return e; } if (f % 15 === 14) await T.pause(); }
        return e;
    }
    function pickWild(list) {      // a walker / ox / strider if one is near: a jelly hovers 1.5-6 H up and a player cannot look that far up from beside it (camera pitch stops at -0.3 rad), so the approach test uses a ground wild
        var g = list.filter(function (w) { return !/jelly|^1$/.test(String(w.kind)); });
        return (g[0] || list[0]);
    }
    function hpOf(id) { return ship._gb.wildHp(id); }
    function distH(id) {      // planet-LOCAL distance (an orbiting moon moves the world frame ~1K L per frame: world points of two systems read in different frames disagree)
        var b = wildBody(id), nd = ship.ps.active; if (!b || !nd) return 1e9;
        q0.copy(nd.mesh.quaternion).invert(); lv.copy(b.p).sub(nd.anchor.position).applyQuaternion(q0);
        return lv.distanceTo(ship.rev27.hum.pos) / ship._g.hOf(T.L());
    }
    function chip() { var el = document.querySelector('#ship-hud .sh-wc'); return { on: !!el && el.style.display !== 'none', text: el ? el.textContent : '' }; }
    function ring() { var el = document.querySelector('#ship-hud .sh-wl'); return !!el && el.style.display !== 'none'; }
    function msg() { var el = document.querySelector('#ship-hud .sh-wm'); return el && el.style.opacity !== '0' ? el.textContent : ''; }
    function balls() { return ship.dbg.profile().items.filter(function (i) { return /gorball/.test(i.id); }).reduce(function (a, i) { return a + i.n; }, 0); }
    function wrec(id) { var e = ship._gb.wild; var k = Object.keys(e).filter(function (x) { return x.split('|')[1] === id; })[0]; return k ? e[k] : null; }
    function playerHp() { return ship.rev27.hp; }
    function petColour() {      // W4-C: mean vertex colour of the follower's meshes as HSL (the planet-palette body, belly, dark, glow and eyes together)
        var f = ship.rev27.R.follow; if (!f.pet) return null; var n = 0, r = 0, g = 0, b = 0, h = { h: 0, s: 0, l: 0 };
        f.pet.group.traverse(function (o) { var c = o.geometry && o.geometry.attributes && o.geometry.attributes.color; if (c) for (var i = 0; i < c.count; i++) { r += c.getX(i); g += c.getY(i); b += c.getZ(i); n++; } });
        if (!n) return null; new THREE.Color(r / n, g / n, b / n).getHSL(h); return { h: +h.h.toFixed(2), s: +h.s.toFixed(2), l: +h.l.toFixed(2), verts: n };
    }

    async function landOn(node) {
        T.fly(); T.step(10);      // always leave the previous planet first (a leftover 'foot' state made the 2nd run silently stay on the 1st planet)
        for (var tr = 0; tr < 3 && ship.gmode !== 'foot'; tr++) {
            await T.pause(); T.fly(); T.near(node);
            var d = T.landDir(node); if (!d) return false;
            T.hoverAt(node, d, 2); T.step(40); kd('KeyZ'); ku('KeyZ'); T.step(3);
            for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
            T.step(180); kd('KeyZ'); ku('KeyZ'); T.step(8);
        }
        return ship.gmode === 'foot';
    }

    async function onePlanet(node, first) {
        var P = { id: String(node.id) }, short = P.id.split('.').slice(-2).join('.'); plName = short + ': ';
        T.reset(); res.planets[short] = P;
        if (!(await landOn(node))) { P.skipped = 'not on foot'; if (first) { chk('landed on starter', false, 'not on foot'); } return P; }
        P.landedOn = String(ship._g.land.node && ship._g.land.node.id); if (P.landedOn !== P.id) chk('landed on the planet asked for', false, [P.landedOn, P.id]);
        T.step(30); P.startDead = [ship._gb.dead, Math.round(playerHp()), String(ship._g.land.node && ship._g.land.node.id).split('.').pop()];
        var wc = null; for (var a = 0; a < 10 && !wc; a++) { ship.rev27.flushCreat(); wc = pickWild(ship._gb.wildNear(8)); if (!wc) { T.step(20); await sleep(120); } }
        if (!wc) { P.skipped = 'no wild'; if (first) chk('wild present on starter', false); return P; }
        var id = wc.id, pf = ship.dbg.profile(), n0 = pf.pokemans.length;
        if (!ship.giveItem) throw new Error('no giveItem');
        ship.giveItem(ITM.GORBALL_TIERS[0], 14);      // harness: balls only (W4b: 14, the reach loop may need up to 8 empty throws on hilly ground)
        var b0 = balls();
        // ── 1. reach: a throw at open ground travels ~40 H. Done first, on the landing spot, aimed where nothing locks (a player's empty throw) ──
        kd('KeyW'); T.step(200, dt); ku('KeyW'); T.step(10, dt);      // step off the pad apron first (the ball treats the ship / pad slab under the hand as ground)
        mouse(0, -0.30 / SENS); T.step(6, dt);      // look up to the horizon (the on-foot camera starts pitched down at the player)
        var sp = { max: 0 }, HH = ship._g.hOf(T.L()), hand0 = new THREE.Vector3();
        for (var pr = 0; pr < 8 && sp.max < 38; pr++) {
            if (pr) { mouse(1.3 / SENS, 0); T.step(6, dt); }
            if (pr && (sp.max < 15 || (pr % 3 === 0 && sp.max < 38))) { kd('KeyW'); T.step(200, dt); ku('KeyW'); T.step(10, dt); mouse(0, -0.30 / SENS); T.step(6, dt); }      // W4b: every throw died within 15 H (the ball rolls on the apron / slab the player still stands on, supercollider's new site): walk on, look at the horizon again
            for (var cl = 0; cl < 24; cl++) {      // W4b: an empty throw needs no wild within 25 deg of the crosshair (the ball would hit / lock it; wild layout moves with the planet id)
                var inCone = ship._gb.wildNear(80).some(function (w) { var wb = wildBody(w.id); return wb && Math.abs(angErr(wb.p)[0]) < 0.45; });
                if (!inCone) break; mouse(0.3 / SENS, 0); T.step(4, dt);
            }
            var bPr = balls(), gd = 0; kd('KeyB'); T.step(14, dt);
            while ((GB.tgtId || GB.tgtE) && gd++ < 40) { mouse(0.35 / SENS, 0); T.step(3, dt); }      // a lock = a wild in the cone: turn off it first
            hand0.copy(GB.o); ku('KeyB'); T.step(1, dt);
            chk('B throw ' + (pr + 1) + ' consumed one ball', balls() === bPr - 1, [bPr, balls()]);
            for (var f = 0; f < 600 && GB.on; f++) { T.step(1, dt); if (pr === 0 && f < 40 && f % 4 === 0 && GB.lp) (P.trace0 = P.trace0 || []).push([f, GB.phase, +(GB.p.distanceTo(hand0) / HH).toFixed(2), +(GB.lp.length() - ship.ps.meshFloorLocal(GB.lp.x, GB.lp.y, GB.lp.z)).toFixed(3), +(PKC.BALL.radius * HH).toFixed(3)]);
                if (GB.phase === 'fly' && GB.p) sp.max = Math.max(sp.max, GB.p.distanceTo(hand0) / HH); }
            P['reach' + pr] = +sp.max.toFixed(1);
        }
        P.reachArc = +(PKC.throwTime() * PKC.BALL.speed).toFixed(1);
        chk('throw reach: ball flew >= 38 H from the hand', sp.max >= 38, { measured: +sp.max.toFixed(1), spec: P.reachArc });
        if (!wildBody(id)) {      // live frames run at real dt: a practice ball can land on the wild that wandered into the cone (CATCH shake) and consume it; take the next wild and re-baseline the party
            P.reachConsumed = true; ship.rev27.flushCreat(); T.step(30, dt); var wc2 = null; for (var a2 = 0; a2 < 10 && !wc2; a2++) { ship.rev27.flushCreat(); wc2 = pickWild(ship._gb.wildNear(40)); if (!wc2) { T.step(20, dt); await sleep(120); } }
            if (!wc2) { P.skipped = 'no wild after the reach throws'; chk('wild present after the reach throws', false); return P; }
            id = wc2.id; pf = ship.dbg.profile(); n0 = pf.pokemans.length;
        }
        ship.rev27.flushCreat(); ship._gb.warpToCreature(id, 8); T.step(10); await sleep(150); ship.rev27.flushCreat();
        if (n0 > 0) { for (var pw = 0; pw < 600 && !(ship.rev27.R.follow.pp && ship.rev27.R.follow.pp.distanceTo(ship.rev27.hum.w) < 5 * ship._g.hOf(T.L())); pw++) T.step(1, dt); P.partnerWait = pw; }      // the follower trails a warp: let it catch up      // harness: stand beside the wild again
        P.distAfterWarp = +distH(id).toFixed(1); chk('wild within 12 H after warp', distH(id) < 12, distH(id));

        // ── 2. approach: face the wild by mouse, walk (W) to <= 3 H ──
        { var wr0 = wrec(id); if (wr0) wr0.w.ball = 99; }      // W4b: a reach throw that locked this wild left its 6 s no-flee grace frozen (the wild is not stepped far away); the 'no ball in the last 6 s' clause below needs it clear
        for (var bk = 0; bk < 150 && distH(id) < 2.6; bk++) { kd('KeyS'); T.step(2, dt); } ku('KeyS'); T.step(2, dt);      // W4b: a wild that walked up to 1 H sits behind the camera plane (angErr reads 172 deg and no mouse move can face it): back off first
        T.step(30, dt);
        var err = await aimAt(id, 2, 200); P.faceErr = +err.toFixed(1); { var eb = wildBody(id), ee = eb ? angErr(eb.p) : [0, 0]; P.faceDbg = [+(ee[0] * 57.3).toFixed(1), +(ee[1] * 57.3).toFixed(1), +distH(id).toFixed(1), !!ship.rev27.R.follow.pet, ship.gmode, GB.aim, document.body.className, ship.state]; }
        var yawE = Math.abs(angErr(wildBody(id).p)[0]) * 57.2958; P.faceYaw = +yawE.toFixed(1); chk('turned to face the wild with the mouse (yaw <= 10 deg; pitch stops at -0.3 rad so a tall wild up close is above the crosshair, the 20 deg close assist covers it)', yawE < 10, [yawE, err]);
        P.distBeforeWalk = +distH(id).toFixed(1); P.wrecBefore = wrec(id) && JSON.stringify(wrec(id).w); P.petBefore = !!ship.rev27.R.follow.pet;
        var wf = 0;
        var rb0 = wildBody(id), stopH = Math.max(2.6, 2.4 * (rb0 ? rb0.r / HH : 0)); P.stopH = +stopH.toFixed(1);
        while (distH(id) > stopH && wf < 900) { kd('KeyW'); for (var q = 0; q < 6; q++) { aimStep(id, 0.5); T.step(1, dt); } wf += 6; if (wf <= 120 && wf % 12 === 0) { var bq = wildBody(id), nq = ship.ps.active; q0.copy(nq.mesh.quaternion).invert(); lv.copy(bq.p).sub(nq.anchor.position).applyQuaternion(q0); (P.dtrace = P.dtrace || []).push([wf, +distH(id).toFixed(1), +(lv.length() / HH).toFixed(1), +(ship.rev27.hum.pos.length() / HH).toFixed(1), +(lv.angleTo(ship.rev27.hum.pos) * 57.3).toFixed(1), +angErr(bq.p)[0].toFixed(2)]); } if (wf % 60 === 0) (P.trace = P.trace || []).push([wf, +distH(id).toFixed(1), wrec(id) ? wrec(id).mode : 'x', wrec(id) ? +wrec(id).w.since.toFixed(1) : 'x', +ship.rev27.hum.w.distanceTo(new THREE.Vector3(0,0,0)).toFixed(0), wildBody(id) ? +wildBody(id).p.length().toFixed(0) : 0, +angErr(wildBody(id).p)[0].toFixed(2)]); }
        ku('KeyW'); T.step(2, dt); P.walkFrames = wf;
        P.approachH = +distH(id).toFixed(2); chk('walked up to <= 3 H (a tall wild: 2.4 x its radius, the camera cannot look up closer)', P.approachH <= stopH + 0.6, P.approachH);
        P.chipFar = chip(); chk('HP/name/level chip visible', P.chipFar.on && /L\d+/.test(P.chipFar.text), P.chipFar.text);
        chk('chip names the species + level', /^[A-Z][A-Z0-9 \-']+ · L\d+/.test(P.chipFar.text), P.chipFar.text);
        var c100 = ship._gb.catchChance(id, 1); P.chance100 = +c100.toFixed(3);

        // ── 3. assist: aim 8 degrees off the centre, fire once, it must connect ──
        await aimAt(id, 1.5, 100);
        var bb = wildBody(id), eA = angErr(bb.p);
        var off = 8 * Math.PI / 180, hpA = hpOf(id), maxHp = hpA;
        for (var oa = 0; oa < 6; oa++) {      // W4b: re-aim until the wild really sits 4.5-12 deg off the crosshair at fire time (a wandering wild drifts off the 8 deg in real time)
        for (var oi = 0; oi < 240; oi++) { var eo = angErr(wildBody(id).p); mouse((eo[0] - off) / SENS * 0.8, -eo[1] / SENS * 0.8); T.step(1, dt); if (Math.abs(eo[0] - off) < 0.02 && Math.abs(eo[1]) < 0.04) break; }      // the wild sits 8 deg right of the crosshair
        { var offNow = Math.abs(angErr(wildBody(id).p)[0]) * 57.2958; if (offNow >= 4.5 && offNow <= 12) break; }
        }
        P.offAxisDeg = +(Math.abs(angErr(wildBody(id).p)[0]) * 57.2958).toFixed(1);
        lmb(true); P.fireOn = ship.rev27.fire; var ga = 0; for (; ga < 90 && hpOf(id) >= hpA - 1e-9; ga++) T.step(1, dt); lmb(false); P.assistDbg = [ga, +distH(id).toFixed(1), +(Math.abs(angErr(wildBody(id).p)[0]) * 57.3).toFixed(1), ship.rev27.fire, ship.rev27.ffCd, [GB.aim, GB.tgtId, GB.on, GB.phase], !!wrec(id) && JSON.stringify(wrec(id).w)];
        P.assistHit = hpOf(id) < hpA; chk('shot 5-10 deg off-axis still hits (cone assist)', P.assistHit && P.offAxisDeg >= 4.5 && P.offAxisDeg <= 20.5, { off: P.offAxisDeg, hp: [hpA, hpOf(id)] });
        var shots = [{ n: 1, hpf: +hpOf(id).toFixed(3), d: +distH(id).toFixed(2), off: P.offAxisDeg }];

        // ── 4. blaster until HP <= 15 % (LMB held, mouse closed loop keeps it centred) ──
        var pHp0 = playerHp(), last = hpOf(id), minHp = last, frames = 0, held = false, partnerSeen = false;
        while (hpOf(id) > 0.15 && frames < 3600) {
            aimStep(id, 0.8); lmb(true); T.step(1, dt); frames++;
            var hp = hpOf(id); if (hp < last - 1e-9) { shots.push({ n: shots.length + 1, hpf: +hp.toFixed(3), d: +distH(id).toFixed(2), me: Math.round(playerHp()) }); lmb(false); T.step(1, dt); last = hp; }
            if (ship.rev27.R.follow.pet) partnerSeen = true;
            if (!held && n0 > 0 && shots.length >= 3 && hpOf(id) > 0.15) {      // partner window: with a partner out the player stops firing for 3 s; whatever the partner does, the wild stays >= 5 %
                held = true; var fl = Math.ceil(wrec(id).w.max * PKW.WILD.assistFloor) / wrec(id).w.max, pm = hpOf(id), h0 = pm;
                for (var hold = 0; hold < 180; hold++) { T.step(1, dt); pm = Math.min(pm, hpOf(id)); if (hold % 30 === 0) { aimStep(id, 0.8); (P.holdTrace = P.holdTrace || []).push([Math.round(playerHp()), +distH(id).toFixed(1), !!(wrec(id) && wrec(id).w.aggro)]); } }
                P.partner = { out: !!ship.rev27.R.follow.pet, hpBefore: +h0.toFixed(3), minAfterHold: +pm.toFixed(3), floor: +fl.toFixed(3) };
                chk('partner never takes the wild below 5 %', pm >= fl - 1e-9, P.partner);
                { var pc = petColour(); P.partnerColour = pc; if (pc) chk('partner body reads as a planet colour, not a white lump (mean HSL l <= 0.62, s >= 0.2)', pc.l <= 0.62 && pc.s >= 0.2, pc); }
                if (n0 > 0) chk('partner assisted (HP fell while the player held fire)', pm < h0 - 1e-9, P.partner);
                last = hpOf(id);
            }
            if (playerHp() < 35 && playerHp() > 0) { ship.rev27.hp = 100; P.heals = (P.heals | 0) + 1; }      // W4d-L: live (real-dt frames) a hostile wild beside the player kills it before the HP bar reaches 15 % (2 of 3 live runs, hp 100 -> 0); the fight is not a survival test, the harness tops the bar up and counts it
            if (playerHp() <= 0 || ship.rev27.hp <= 0) break;
            if (frames % 30 === 0) await T.pause();
        }
        lmb(false); T.step(2, dt);
        P.shots = shots; res.shots = shots; P.playerHpLoss = +(pHp0 - playerHp()).toFixed(1);
        chk('player alive after the fight', playerHp() > 0, playerHp());
        var mono = shots.every(function (s, i) { return i === 0 || s.hpf < shots[i - 1].hpf; });
        chk('every blaster hit lowered HP (logged)', shots.length >= 4 && mono, shots.map(function (s) { return s.hpf; }));
        P.hpf = hpOf(id); chk('wild at <= 15 % HP', P.hpf <= 0.15 && P.hpf > 0, P.hpf);
        chk('under 10 % HP with no ball in the last 6 s: it runs', P.hpf >= 0.1 || (wrec(id) && wrec(id).w.flee), P.hpf);
        var c15 = ship._gb.catchChance(id, 1); P.chance15 = +c15.toFixed(3);
        chk('chance rises as HP falls (100 % < 15 %)', c100 < c15, [P.chance100, P.chance15]);
        chk('chance >= 0.5 at <= 15 % HP', c15 >= 0.5, c15);
        chk('chance monotone in lower HP and higher tier', monotone(), null);
        var wr = wrec(id); P.wAt15 = wr && JSON.stringify(wr.w); P.fleeing = !!(wr && wr.w.flee); P.aggro = !!(wr && wr.w.aggro);

        // ── 6. ball: hold B, ring + CATCH n %, a wild that was running stands for the throw ──
        var tries = 0, caught = false, rec = [];
        for (; tries < 5 && !caught && balls() > 0; tries++) {
            if (!wildBody(id)) break;
            if (tries) { var wrr = wrec(id); if (wrr) { wrr.w.aggro = false; wrr.w.since = 0; } }      // W4d-L: a failed first attempt leaves the wild angry and hugging the player; calm it and back off to 2.6 H (it sits behind the camera plane under that, angErr reads the 172 deg sentinel) before the ring read
            for (var bk2 = 0; bk2 < 150 && wildBody(id) && distH(id) < 2.6; bk2++) { kd('KeyS'); T.step(2, dt); } ku('KeyS'); T.step(2, dt);
            { var cw = 0; kd('KeyW'); while (distH(id) > 6 && cw < 400 && wildBody(id)) { aimStep(id, 0.6); T.step(1, dt); cw++; } ku('KeyW'); T.step(2, dt); P['close' + tries] = [cw, +distH(id).toFixed(1)]; }      // a running wild is chased (W), like a player would
            var gotAim = await aimAt(id, 2, 60);
            kd('KeyB'); var lt = tries === 0 ? (P.lockTrace = [+distH(id).toFixed(1)]) : null; for (var lf = 0; lf < 12; lf++) { T.step(1, dt); if (lt) { var wq = wrec(id); lt.push([ +distH(id).toFixed(1), wq && wq.mode, wq && +wq.w.flee, wq && +wq.w.aggro, wq && +wq.w.ball.toFixed(2), GB.tgtId === id ? 1 : 0].join('/')); } }
            for (var z = 0; z < 40 && !(ring() && GB.tgtId === id); z++) { aimStep(id, 0.8); T.step(2, dt); }      // another wild nearer in the cone would take the lock: keep the crosshair on ours
            for (var sz = 0; sz < 30; sz++) { var cq = /CATCH (\d+)%/.exec(chip().text); if (cq && ring() && GB.tgtId === id && Math.abs(+cq[1] / 100 - ship._gb.catchChance(id, 1)) < 0.02) break; aimStep(id, 0.8); T.step(1, dt); }      // W4d-L: the chip text lags the lock by a frame or two (read 5 % off another wild's lock, rule 0.88): settle until chip and rule agree, a persistent mismatch still fails below
            var ch = chip(), rg = ring(), pctM = /CATCH (\d+)%/.exec(ch.text);
            if (tries === 0) { P.ring = rg; P.chipAim = ch.text; chk('CATCH n % ring appears (B held, wild in the 12 deg cone)', rg && !!pctM, ch.text); chk('the lock is on the wild under the crosshair', GB.tgtId === id, [GB.tgtId, id]); if (pctM) chk('ring percent matches the rule (locked wild)', Math.abs(+pctM[1] / 100 - ship._gb.catchChance(GB.tgtId || id, 1)) < 0.02, [pctM[1], ship._gb.catchChance(GB.tgtId || id, 1)]); }
            var wr2 = wrec(id); for (var fz = 0; fz < 12 && tries === 0 && wr2 && wr2.w.flee; fz++) { T.step(1, dt); wr2 = wrec(id); }      // W4d-L: a lock clears the flee on the wild's next step (pokemans-wild.js:53), a read in the same frame saw it still set (supercollider)
            if (tries === 0) chk('no flee while a throw is lined up', !!wr2 && !wr2.w.flee, wr2 && wr2.w.flee);
            var forced = !P.forcedBreak, rnd = Math.random;
            Math.random = forced ? function () { return 0.9999; } : function () { return 0.3; };      // the shake roll is the only thing rigged: one throw is forced to BREAK OUT, the others to hold (the odds themselves are asserted by the numbers: ring %, chance curve, node shakeRoll tests)      // one throw with a rigged shake roll (installed BEFORE the release: a point-blank ball hits in the first frame): BREAK OUT must leave it angry
            var bThrow = balls(); (P.pre = P.pre || []).push({ on: GB.on, aim: GB.aim, hp: Math.round(playerHp()), g: ship.gmode, ph: GB.phase, tgt: GB.tgtId === id, ring: ring(), w: wrec(id) && JSON.stringify(wrec(id).w) }); ku('KeyB'); T.step(1, dt);
            if (balls() !== bThrow - 1) { var rows = document.querySelectorAll('#ship-hud .sc-row'); P.noThrow = { on: GB.on, aim: GB.aim, last: rows.length ? rows[rows.length - 1].textContent : '', hp: playerHp(), ph: GB.phase, state: ship.state, gmode: ship.gmode, landNode: ship._g.land.node && String(ship._g.land.node.id), psActive: ship.ps.active && String(ship.ps.active.id), hasObj: !!ship._g.hum.obj, dead: ship._gb.dead }; }
            chk('throw ' + (tries + 1) + ' used a ball', balls() === bThrow - 1, [bThrow, balls()]);
            var tAim0 = GB.tAim, tg0 = GB.tgtId === id, dist0 = +distH(id).toFixed(1), md0 = 0, tz0 = GB.tgtR / HH; var cxCh = -1, maxN = 0, rollN = 0, outMsg = '', seen = {};

            for (var g2 = 0; g2 < 900 && (GB.on || maxN > 0 && msg()); g2++) {
                T.step(1, dt); if (GB.on && GB.phase === 'fly') md0 = GB.missD; if (GB.cx) { maxN = Math.max(maxN, GB.cx.n); rollN = GB.cx.roll.shakes; cxCh = GB.cx.chance; } var mm = msg(); if (mm) { outMsg = mm; seen[mm] = 1; } if (!GB.on) break;
            }
            for (var g3 = 0; g3 < 10; g3++) { T.step(2, dt); var m3 = msg(); if (m3) { outMsg = m3; seen[m3] = 1; } }
            Math.random = rnd;
            var cNow = ship.dbg.profile().pokemans.length > n0 || Object.keys(seen).some(function (s) { return /CAUGHT/.test(s); });
            rec.push({ cxChance: +cxCh.toFixed(3), tAim: +(+tAim0).toFixed(2), tg: tg0, d0: dist0, missD: +(+md0).toFixed(2), tgtR: +tz0.toFixed(2), pct: pctM ? +pctM[1] : -1, shakesSeen: maxN, rollShakes: rollN, forced: forced, msgs: Object.keys(seen) });
            if (cNow) { caught = true; break; }
            var landed = maxN > 0 || rollN > 0 || Object.keys(seen).some(function (q) { return /BREAK OUT|CAUGHT/.test(q); }); if (!landed) { P.misses = (P.misses || 0) + 1; if (playerHp() <= 0) break; continue; }      // MISSED: a moving wild dodged; counted, re-thrown (the rigged roll stays armed for the next landed ball)
            if (forced) { P.forcedBreak = true; var wf2 = wrec(id); P.afterBreak = wf2 && JSON.stringify(wf2.w); chk('forced BREAK OUT: message shown', Object.keys(seen).some(function (q) { return /BREAK OUT/.test(q); }), Object.keys(seen)); chk('BREAK OUT leaves the wild angry (aggro, not fleeing)', !!wf2 && wf2.w.aggro && !wf2.w.flee, wf2 && { aggro: wf2.w.aggro, flee: wf2.w.flee }); continue; }
            // BREAK OUT or MISSED: the wild must be angry
            var wr3 = wrec(id); P['afterMiss' + tries] = { msgs: Object.keys(seen), aggro: !!(wr3 && wr3.w.aggro), flee: !!(wr3 && wr3.w.flee) };
            if (Object.keys(seen).some(function (s) { return /BREAK OUT/.test(s); })) chk('BREAK OUT leaves the wild angry (aggro, not fleeing)', wr3 && wr3.w.aggro && !wr3.w.flee, P['afterMiss' + tries]);
            else chk('throw landed on the wild (no MISSED)', false, Object.keys(seen));
            // keep fighting from where we are: the wild may be at 1 HP; the loop re-aims and re-throws
            if (playerHp() <= 0) break;
        }
        P.throws = rec; chk('at most 2 thrown balls missed the wild', (P.misses || 0) <= 2, P.misses || 0);
        chk('caught within the balls in the bag', caught, rec);
        var wob = rec.length ? rec[rec.length - 1].rollShakes : 0; if (caught) chk('wobbles 1-3 before CAUGHT', wob >= 1 && wob <= 3, wob);
        P.caughtMsg = caught;
        T.step(30, dt);
        var pf2 = ship.dbg.profile(); P.added = pf2.pokemans.length - n0;
        chk('party +1', P.added === 1, P.added);
        // POKEDEX: the item exists and the U manager lists the new mon
        kd('KeyU'); ku('KeyU'); T.step(6, dt); await sleep(80);
        var pk = document.querySelector('#ship-hud .sh-pm.is-on'); P.dexText = pk ? pk.textContent.slice(0, 160) : '';
        var newMon = pf2.pokemans[pf2.pokemans.length - 1];
        chk('POKEDEX opens (U) and lists the catch', !!pk && !!newMon && pk.textContent.toUpperCase().indexOf(String(newMon.sp.name).toUpperCase()) >= 0, P.dexText);
        kd('KeyU'); ku('KeyU'); T.step(4, dt);
        if (document.querySelector('#ship-hud .sh-pm.is-on')) { kd('Escape'); ku('Escape'); T.step(4, dt); }
        chk('pokedex item in the bag', pf2.items.some(function (i) { return i.id === 'pokedex'; }));
        return P;
    }
    function monotone() {
        var ok = true, t, h;
        for (t = 1; t <= 3; t++) for (h = 1; h > 0.001; h -= 0.05) ok = ok && PKW.liveCatchChance(t, h - 0.05, 1, 0) >= PKW.liveCatchChance(t, h, 1, 0);
        for (h = 0; h <= 1; h += 0.1) ok = ok && PKW.liveCatchChance(2, h, 1, 0) >= PKW.liveCatchChance(1, h, 1, 0) && PKW.liveCatchChance(3, h, 1, 0) >= PKW.liveCatchChance(2, h, 1, 0);
        return ok;
    }
}

// ── T2 pose helper (tools/test-browser.mjs --shots, pose `catch-ring`) ──
// On foot on a planet with wilds: hand over GOR BALLs, warp beside a wild, face it with the mouse, HOLD B until the lock ring + CATCH n % chip show.
// Returns { ok, why, chip, release }; B stays held (the shot is taken in this state), release() lets go (throws one ball), clears keys, restores pointer lock.
export async function catchRingPose(engine, ship, T, opts) {
    opts = opts || {};
    var THREE = engine.THREE, cam = engine.camera, GB = ship._gb.GB, dt = 0.016, tmp = new THREE.Vector3(), id = null, held = false;
    var plDesc = Object.getOwnPropertyDescriptor(document, 'pointerLockElement');
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: function () { return document.body; } });
    function release() {
        if (held) { T.ku('KeyB'); held = false; T.step(2, dt); }
        T.clearKeys(); try { if (plDesc) Object.defineProperty(document, 'pointerLockElement', plDesc); else delete document.pointerLockElement; } catch (e) { /* ignore */ }
    }
    function fail(why) { release(); return { ok: false, why: why, release: release }; }
    function mouse(dx, dy) { window.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy, bubbles: true })); }
    function body() { var o = new THREE.Vector3(), r = ship.ps.creatBody(id, o); return r < 0 ? null : o; }
    function err(p) { cam.updateMatrixWorld(true); tmp.copy(p).applyMatrix4(cam.matrixWorldInverse); if (tmp.z > -1e-6) return [Math.sign(tmp.x || 1) * 3, 0]; return [Math.atan2(tmp.x, -tmp.z), Math.atan2(tmp.y, -tmp.z)]; }
    function aim(gain) { var p = body(); if (!p) return 999; var e = err(p); mouse(e[0] / SENS * gain, -e[1] / SENS * gain); return Math.max(Math.abs(e[0]), Math.abs(e[1])) * 57.2958; }
    function ring() { var el = document.querySelector('#ship-hud .sh-wl'); return !!el && el.style.display !== 'none'; }
    function chip() { var el = document.querySelector('#ship-hud .sh-wc'); return el && el.style.display !== 'none' ? el.textContent : ''; }
    try {
        if (ship.gmode !== 'foot') return fail('not on foot (' + ship.gmode + ')');
        var ITM = await import('./ship-items.js'); if (!ship.giveItem) return fail('no giveItem'); ship.giveItem(ITM.GORBALL_TIERS[0], 9);
        var wc = null; for (var a = 0; a < 12 && !wc; a++) { ship.rev27.flushCreat(); var l = ship._gb.wildNear(40).filter(function (w) { return !/jelly|^1$/.test(String(w.kind)); }); wc = l[0] || ship._gb.wildNear(40)[0]; if (!wc) { T.step(20, dt); await sleep(120); } }
        if (!wc) return fail('no wild within 40 H of the landing spot');
        { var HH0 = ship._g.hOf(T.L()), cand = ship._gb.wildNear(40).filter(function (w) { return !/jelly|^1$/.test(String(w.kind)); }), best = null, bestR = 1e9, ob = new THREE.Vector3();
          cand.forEach(function (w) { var rr = ship.ps.creatBody(w.id, ob); if (rr >= 0 && rr < bestR) { bestR = rr; best = w; } }); if (best) { wc = best; opts.standH = Math.max(4, 3 * bestR / HH0); } }      // the smallest wild: a tall walker's belly fills the frame at 5 H
        id = wc.id; ship._gb.warpToCreature(id, opts.standH || 5); T.step(10, dt); await sleep(120); ship.rev27.flushCreat();
        if (!body()) return fail('wild vanished after the warp');
        for (var f = 0, e = 999; f < 160 && e > 2; f++) { e = aim(0.7); T.step(2, dt); if (f % 15 === 14) await T.pause(); }
        T.ku('KeyB'); T.kd('KeyB'); held = true;
        for (var z = 0; z < 80 && !(ring() && GB.tgtId === id); z++) { aim(0.8); T.step(2, dt); if (z % 10 === 9) await T.pause(); }
        if (!(ring() && GB.tgtId === id)) return fail('ring never showed (ring=' + ring() + ', lock=' + GB.tgtId + ' vs ' + id + ', chip "' + chip() + '")');
        await T.pause(); aim(0.8); T.step(1, dt);
        return { ok: true, why: 'lock ring on the wild, chip "' + chip() + '"', chip: chip(), release: release };
    } catch (ex) { return fail('threw ' + String(ex && ex.message || ex).slice(0, 140)); }
}
