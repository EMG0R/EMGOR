// ship-village-tests.js — browser scenario B-A17: the village is findable from the pad.
//   const m = await import('./js/ship-village-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)
// Same contract as ship-interior-tests.js. Per planet whose planetSpec lists a village (starter metagor + 2 more lush / rocky): pad landing + step out, village centre 25-60 L from the pad,
// a house HUD marker with a finite distance (kept among the <= 4 markers while the VISIT THE VILLAGE step is active), the beacon column drawn and inside the frustum at default pitch,
// and a straight synthetic-W walk (yaw re-aimed every 60 frames) that gets within 6 L of the centre with no stall > 2 s. Then a planet whose spec has NO village: no marker, no village,
// and the first-steps chain skips the VISIT THE VILLAGE step.
import { makeHarness } from './ship-planet-tests.js';

// W4c-T: the straight-walk budget is 3600 frames x 0.016 s: fixed-dt sync steps on purpose (--live would give real-dt rAF frames, so a fast display halves the distance per frame and the budget runs out; the W key is still a real CDP key).
function sstep5() { var nr = window.EMGOR_NORENDER; window.EMGOR_NORENDER = 1; try { for (var i = 0; i < 5; i++) window.EMGOR_GALAXY.step(0.016); } finally { window.EMGOR_NORENDER = nr; } }
export async function run(engine, ship, opts) {
    opts = opts || {};
    var T = makeHarness(engine, ship, opts), THREE = engine.THREE, res = { pass: true, checks: {}, planets: {} }, dt = 0.016, plName = '';
    function chk(name, ok, info) { name = plName + name; res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    var L = function () { return ship.scale.L; };
    function name(n) { return String(n.id).split('.').pop(); }
    function look(n) { try { return ship.ps.lookOf(n); } catch (e) { return ''; } }
    function hasV() { var sp = ship.dbg.planetSpec(); return !!(sp && sp.spec.structures.indexOf('village') >= 0); }
    async function landOnPad(node) {
        if (ship.gmode === 'foot' || ship.gmode === 'landed') { T.fly(); T.step(10, dt); }
        for (var tr = 0; tr < 3 && ship.gmode !== 'foot'; tr++) {
            await T.pause(); T.fly(); T.near(node); T.step(4, dt);
            var o0 = ship.ps.outposts && ship.ps.outposts[0], d = o0 && o0.dir ? o0.dir.clone().normalize() : T.landDir(node); if (!d) return false;
            T.hoverAt(node, d, 2); T.step(40, dt); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3, dt);
            for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1, dt);
            T.step(180, dt); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8, dt);
        }
        return ship.gmode === 'foot';
    }
    function markers() { return ship._gd(); }      // 'kind[*]:dist'
    function homeMarker(m) { var mm = markers().filter(function (k) { return /^village/.test(k); })[0]; return mm || ''; }
    function onbChain() { var pf = ship.dbg.profile(); return pf && pf.onb && pf.onb.c; }

    async function withVillage(node, soft) {
        var key = name(node), Q = res.planets[key] = { look: look(node) }; plName = key + ': ';
        T.reset(); ship.village.night(-1);
        if (!(await landOnPad(node))) { if (soft) { plName = ''; delete res.planets[key]; return 'noland'; } chk('landed on foot', false, ship.gmode); plName = ''; return false; }
        T.step(60, dt);
        for (var ws = 0; ws < 10 && !(ship.ps.active && String(ship.ps.active.id) === String(node.id)); ws++) T.step(60, dt);      // ps.active can lag the landing by a frame or two: never read the spec of the previous planet
        if (!(ship.ps.active && String(ship.ps.active.id) === String(node.id))) { if (soft) { plName = ''; delete res.planets[key]; return 'wrongplanet'; } chk('standing on the planet asked for', false, ship.ps.active && ship.ps.active.id); plName = ''; return false; }
        if (soft && !hasV()) { plName = ''; delete res.planets[key]; return 'nospec'; }
        chk('spec lists a village', hasV(), ship.dbg.planetSpec() && ship.dbg.planetSpec().spec.structures);
        var made = ship.village.make(); for (var mk = 0; mk < 8 && !made; mk++) { T.step(60, dt); await T.pause(); made = ship.village.make(); }
        chk('village built', !!made); if (!made) { plName = ''; return false; }
        var G = ship._g, hum = G.hum, VG = ship.village.v, vpos = VG.anchor.pos, o0 = ship.ps.outposts[0];
        var padP = o0.pad.position.clone(), vpad = vpos.distanceTo(padP) / L(), start = hum.pos.distanceTo(vpos) / L();
        Q.villageFromPad = +vpad.toFixed(1); Q.startToVillage = +start.toFixed(1);
        try {      // the walk the owner does: out of the 7/11 door to the village. Straight segment door -> centre must not clip the store box (store-local metres, +0.5 m skin)
            var st0 = ship.world.stores[0], Mi = st0.interior.matrix.clone().invert(), sz = st0.interior.size, vs = vpos.clone().applyMatrix4(Mi), hx = sz.w / 2 + 0.5, hz = sz.d / 2 + 0.5, a0 = [0, sz.d / 2 + 1.2], dx = vs.x - a0[0], dz = vs.z - a0[1], t0 = 0, t1 = 1, hit = true;
            [[-a0[0] - hx, dx], [hx - a0[0], -dx], [-a0[1] - hz, dz], [hz - a0[1], -dz]].forEach(function (pq) { var p = pq[1], q = pq[0]; if (Math.abs(p) < 1e-9) { if (q < 0) hit = false; } else { var r = q / p; if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); } });
            hit = hit && t0 < t1 - 1e-4 && t0 > 0.0005;      // t0 > 0: the door point itself sits on the skin
            Q.storeFromPad = +(st0.pos.distanceTo(padP) / L()).toFixed(1); Q.doorToVillage = +(new THREE.Vector3(0, 0, sz.d / 2 + 1.2).applyMatrix4(st0.interior.matrix).distanceTo(vpos) / L()).toFixed(1);
            chk('straight line from the 7/11 door to the village misses the store', !hit, Q);
        } catch (e) { chk('store door line computed', false, String(e)); }
        chk('village centre 25-60 L from the pad', vpad >= 25 && vpad <= 60, vpad);
        // HUD marker: house glyph, finite distance, among <= 4 markers, also while the VISIT THE VILLAGE step is active
        var c = onbChain(), keep = c ? c.i : null; if (c) c.i = 4;      // the step the owner walks: VISIT THE VILLAGE
        T.step(80, dt);
        var mm = homeMarker(), dist = parseFloat((mm.split(':')[1] || '').replace(/K L/, '000').replace(/[^0-9.]/g, ''));
        var on = document.querySelectorAll('#ship-hud .sh-gd.is-on'), hv = null;
        for (var i = 0; i < on.length; i++) if (on[i].querySelector('path') && /M8 1l7 6/.test(on[i].innerHTML)) hv = on[i];
        Q.marker = mm; Q.markersOn = on.length;
        chk('village marker visible (house glyph)', !!mm && !!hv, markers());
        chk('village marker distance finite', isFinite(dist) && dist > 0 && Math.abs(dist - start) < 0.2 * start + 2, { mm: mm, start: start });
        chk('markers <= 4', on.length <= 4, markers());
        if (c) { chk('marker kept while VISIT THE VILLAGE is the step', !!homeMarker() && onbChain().i === 4, markers()); }
        // beacon column mesh drawn and in the frustum from the pad at default pitch
        var cm = ship.ps.columnMesh(); Q.cols = ship.ps.columns(); chk('column mesh visible', !!(cm && cm.visible && cm.count >= 2), { count: cm && cm.count, cols: Q.cols });
        var qn = ship.ps.active, upv = hum.pos.clone().normalize(), fv = vpos.clone().sub(hum.pos); fv.addScaledVector(upv, -fv.dot(upv)).normalize(); hum.hf.copy(fv); hum.face.copy(fv); T.step(20, dt);
        ship.dbg.syncPlanet(qn);
        var cam = ship.camera || engine.camera, fr = new THREE.Frustum(); cam.updateMatrixWorld(true); fr.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        var base = vpos.clone().applyQuaternion(qn.mesh.quaternion).add(qn.anchor.position), upw = vpos.clone().normalize().applyQuaternion(qn.mesh.quaternion), inF = false;
        for (var hk = 0; hk <= 20 && !inF; hk++) inF = fr.containsPoint(base.clone().addScaledVector(upw, hk * 10 * L()));
        chk('column inside the camera frustum from the pad', inF);
        var mm2 = homeMarker(); chk('marker on screen (not an edge arrow) when facing the village', !!mm2 && mm2.indexOf('*') < 0, markers());
        // straight walk: W held, yaw re-aimed at the village every 60 frames; stall = < 0.3 L moved in 125 frames
        var walked = 0, last = hum.pos.clone(), stall = 0, maxStall = 0, lastCheck = hum.pos.clone(), f, reach = -1;
        for (f = 0; f < 3600; f += 5) {
            if (f % 60 === 0) { var up2 = hum.pos.clone().normalize(), f2 = vpos.clone().sub(hum.pos); f2.addScaledVector(up2, -f2.dot(up2)); if (f2.lengthSq() > 0) { f2.normalize(); hum.hf.copy(f2); hum.face.copy(f2); } }
            if (f === 0) T.kd('KeyW'); sstep5(); walked += hum.pos.distanceTo(last) / L(); last.copy(hum.pos);
            if (f % 125 === 120) { if (hum.pos.distanceTo(lastCheck) / L() < 0.3) stall += 125; else stall = 0; maxStall = Math.max(maxStall, stall); lastCheck.copy(hum.pos); }
            if (hum.pos.distanceTo(vpos) / L() < 6) { reach = f; break; }
        }
        T.ku('KeyW'); T.clearKeys();
        if (maxStall > 125) {      // diagnosis: where it stopped, in village metres, and the solids within 4 m
            var lp = VG.v.toLocal(hum.pos, new THREE.Vector3()), near = [];
            VG.v.walls.forEach(function (w) { var dx = Math.max(w.min.x - lp.x, 0, lp.x - w.max.x), dz = Math.max(w.min.z - lp.z, 0, lp.z - w.max.z); if (Math.hypot(dx, dz) < 4 && lp.y < w.max.y + 1 && lp.y + 2 > w.min.y) near.push((w.name || '?') + '@' + w.min.x.toFixed(1) + ',' + w.min.z.toFixed(1) + '..' + w.max.x.toFixed(1) + ',' + w.max.z.toFixed(1)); });
            Q.stuckAt = [+lp.x.toFixed(1), +lp.y.toFixed(1), +lp.z.toFixed(1)]; Q.stuckNear = near.slice(0, 6);
        }
        var fin = hum.pos.distanceTo(vpos) / L(); Q.walkL = +walked.toFixed(1); Q.endDist = +fin.toFixed(1); Q.stallFrames = maxStall; Q.walkSecs = +(f * dt).toFixed(1);
        chk('straight W walk reaches within 6 L of the village centre', fin < 6, Q);
        chk('no stall > 2 s on the way', maxStall <= 125, maxStall);
        T.step(30, dt);
        if (c && onbChain()) { var nowI = onbChain().i; chk('village step completes on arrival', nowI > 4, nowI); onbChain().i = keep; }
        plName = ''; return true;
    }

    async function noVillage(order) {
        var tried = 0, skipped = [];
        for (var oi = 0; oi < order.length && tried < 30; oi++) {
            var node = order[oi]; tried++; T.reset();
            if (!(await landOnPad(node))) { skipped.push(name(node) + ':noland'); try { T.fly(); } catch (e) { /* ignore */ } continue; }
            T.step(60, dt);
            if (hasV()) { skipped.push(name(node) + ':hasvillage'); T.fly(); T.step(10, dt); continue; }
            plName = name(node) + ' (no village): '; var Q = res.planets[name(node)] = { look: look(node), structures: ship.dbg.planetSpec().spec.structures };
            T.step(120, dt);
            chk('no village marker', !homeMarker(), markers());
            chk('no village built', !ship.village.make() && !ship.village.v);
            var OBm = await import('./ship-onboard.js'), c = onbChain(), keep = c ? c.i : null;
            if (c) {
                c.i = 4; T.step(90, dt);
                var i1 = onbChain() ? onbChain().i : 99;
                chk('first-steps chain skips VISIT THE VILLAGE (no dead end)', i1 > 4, { i: i1, id: OBm.STEPS[Math.min(i1, OBm.STEPS.length - 1)].id });
                c = onbChain(); if (c) { c.i = 6; T.step(30, dt); chk('FIGHT step names no village marker', !homeMarker(), markers()); }
                c = onbChain(); if (c) c.i = keep;
            } else chk('chain finished profile: nothing to skip', true);
            plName = ''; T.fly(); T.step(10, dt); return true;
        }
        chk('found a reachable planet with no village', false, { tried: tried, skipped: skipped }); return false;
    }

    try {
        await T.setup();
        var pl = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
        var starter = pl.filter(function (n) { return /metagor$/.test(String(n.id)); })[0], rest = pl.filter(function (n) { return n !== starter; });
        chk('starter planet present', !!starter);
        if (starter) await withVillage(starter, false);
        var done = 0, tried = 0, skipped = [];
        for (var oi = 0; oi < rest.length && done < 2 && tried < 24; oi++) {
            var node = rest[oi]; if (look(node) !== 'lush' && look(node) !== 'rocky') continue; tried++;
            var wv = await withVillage(node, true);
            if (typeof wv === 'string') skipped.push(name(node) + ':' + wv); else if (wv) done++; else skipped.push(name(node) + ':fail');
            T.fly(); T.step(10, dt);
        }
        chk('two more village planets checked', done === 2, { tried: tried, done: done, skipped: skipped });
        await noVillage(rest);
    } catch (e) { res.pass = false; res.error = String(e && e.stack || e); }
    T.clearKeys();
    return res;
}
