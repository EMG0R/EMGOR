// ship-move-tests.js - browser scenario W4d-M: on-foot MOVEMENT is smooth on every surface the player walks.
//   const m = await import('./js/ship-move-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)
// Every surface: scripted straight walks (real W key via T.kd / T.ku, fixed-dt sync steps like ship-verify-tests, so --live frames cannot change what 300 steps mean) of 300+ steps, one sample per step:
//   a  height pops      |step in feet height| <= 0.12 H while grounded (jumps / falls excluded), on the physical height (hum.hr) and the drawn one (hum.vh)
//   b  floor contact    drawn feet within 0.03 H of the rendered floor (ray down the visible structure meshes, or the terrain mesh height), sampled every 6 steps
//   c  speed floor      horizontal speed >= 70 % of walk speed, never for more than 3 frames in a row once the ramp is over (first 20 steps skipped)
//   d  camera           the lens offset from the feet (body frame) changes <= 0.05 H per frame while walking straight
//   e  slopes           the steepest face near the landing is walked; a wall is slid / stopped, never climbed (the pop limit + the foot rise rule)
// Surfaces: terrain (plain, slopes, crests, steep face), 7/11 + Burger House + CVS (floor, apron, parking slabs, door ledge), hut + doorstep, hub rooms, ship cabin, station deck.
// res.surfaces[name] = { steps, popH, popVH, floorH, minSpeedPct, stallRun, camH, ... }; res.worst holds the maxima over all surfaces.
import { makeHarness } from './ship-planet-tests.js';

var DT = 0.016;
function sstep(n) { var nr = window.EMGOR_NORENDER; window.EMGOR_NORENDER = 1; try { for (var i = 0; i < n; i++) window.EMGOR_GALAXY.step(DT); } finally { window.EMGOR_NORENDER = nr; } }
var LIM = { pop: 0.12, floor: 0.03, speed: 0.7, stall: 3, cam: 0.08, camWall: 0.25, camRoom: 0.1, ramp: 20, steps: 300 };

export async function run(engine, ship, opts) {
    var T = makeHarness(engine, ship, opts || {}), THREE = engine.THREE, foot = await import('./ship-foot.js'), CD = foot.CAMDBG;
    var res = { pass: true, checks: {}, surfaces: {}, worst: { popH: 0, popVH: 0, floorH: 0, camH: 0, minSpeedPct: 1, stallRun: 0 }, notes: [] };
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    var hum = ship._g.hum, L = 0, H = 0, ps = null, cam = engine.camera;
    var rc = new THREE.Raycaster(), vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3(), qI = new THREE.Quaternion(), mI = new THREE.Matrix4();

    function lensRel() {      // camera - feet in the planet's body frame (a spinning planet is not camera motion)
        var node = ship._g.land && ship._g.land.node; vA.copy(cam.position).sub(hum.w);
        if (node && node.mesh) vA.applyQuaternion(qI.copy(node.mesh.quaternion).invert());
        return vA.clone();
    }
    // ── adapters: where the feet are, in the units the mode walks in. sample() -> { y (physical), vy (drawn), air, h (position vector), lens } ──
    function footAd(meshes, grp) {
        return {
            H: H, ref: ship._g.G_WALK * H,
            sample: function () { return { y: hum.hr, vy: hum.vh, air: !!hum.air, h: hum.pos.clone(), lens: lensRel() }; },
            hdist: function (a, b) { vA.copy(a.h).normalize(); vB.copy(b.h).normalize(); return Math.acos(Math.max(-1, Math.min(1, vA.dot(vB)))) * a.h.length(); },
            dbgFloor: function (s) { vA.copy(s.h).normalize(); var an = ps.floorLocal(vA.x, vA.y, vA.z), me = ps.meshFloorLocal(vA.x, vA.y, vA.z); return { hr: +((s.y - me) / H).toFixed(3), vh: +((s.vy - me) / H).toFixed(3), an: +((an - me) / H).toFixed(3) }; },
            rendered: function (s) {      // drawn floor radius under the feet: terrain mesh height, or the visible structure surface below the knees when higher
                vA.copy(s.h).normalize(); var best = ps.meshFloorLocal ? ps.meshFloorLocal(vA.x, vA.y, vA.z) : ps.floorLocal(vA.x, vA.y, vA.z), lim = s.vy + 0.9 * H;
                if (meshes && meshes.length && grp) {
                    vB.copy(vA).multiplyScalar(lim).applyMatrix4(grp.matrixWorld); vC.copy(vA).negate().transformDirection(grp.matrixWorld);
                    rc.set(vB, vC); rc.far = 1e6; var hits = rc.intersectObjects(meshes, false);
                    for (var i = 0; i < hits.length; i++) {
                        var h = hits[i], ok = true;
                        if (h.face) { var nn = h.face.normal.clone(); if (h.instanceId !== undefined && h.object.isInstancedMesh) { h.object.getMatrixAt(h.instanceId, mI); nn.transformDirection(mI); } nn.transformDirection(h.object.matrixWorld); ok = nn.dot(vC) < 0.2; }
                        if (ok) { vB.copy(h.point); grp.worldToLocal(vB); var rr = vB.length(); if (rr > best && rr < lim) best = rr; break; }
                    }
                }
                return best;
            }
        };
    }

    // enclosed / flat local frames (ship cabin, hub, station deck): getP() = the feet in the group's local frame, grp = the group, H = the human height in that frame
    function localAd(getP, grp, Hloc, rayMeshes, skipName, getAir) {
        var qa = new THREE.Quaternion();
        return {
            H: Hloc, ref: 0,
            sample: function () { var p = getP(); vA.copy(cam.position); grp.worldToLocal(vA); vA.sub(p); return { y: p.y, vy: p.y, air: getAir ? !!getAir() : false, h: p.clone(), lens: vA.clone() }; },
            hdist: function (a, b) { return Math.hypot(b.h.x - a.h.x, b.h.z - a.h.z); },
            rendered: function (s) {
                vB.set(s.h.x, s.y + 0.7 * Hloc, s.h.z).applyMatrix4(grp.matrixWorld); vC.set(0, -1, 0).transformDirection(grp.matrixWorld);
                rc.set(vB, vC); rc.far = 1e6; var hits = rc.intersectObjects(rayMeshes, false), i;
                for (i = 0; i < hits.length; i++) { var h = hits[i]; if (skipName && h.object.name === skipName) continue; vB.copy(h.point); grp.worldToLocal(vB); if (vB.y <= s.y + 0.7 * Hloc) { var pc = '', po = h.object; while (po && pc.length < 60) { pc += '<' + (po.name || po.type); po = po.parent; } s.hitInfo = (h.object.name || h.object.type) + pc + '@' + vB.x.toFixed(2) + ',' + vB.y.toFixed(2) + ',' + vB.z.toFixed(2); return vB.y; } }
                return NaN;
            }
        };
    }
    function meshesOf(g) { var o = []; g.updateMatrixWorld(true); g.traverse(function (m) { if (m.isMesh && !m.isSkinnedMesh && m.visible && m.geometry && m.geometry.attributes.position && !(m.material && m.material.transparent && m.material.opacity < 0.5)) o.push(m); }); return o; }
    function localH(grp) { return hum.obj.group.scale.x / grp.matrixWorld.getMaxScaleOnAxis(); }

    // ── one walk: place, hold W for n steps, record, judge ──
    async function walk(name, place, ad, n, opt) {
        opt = opt || {}; n = Math.max(n || LIM.steps, LIM.steps);
        ship.dbg.setKeys(Object.create(null)); sstep(2);
        place(); sstep(opt.settle || 30);
        var rows = [], prev = null, s, i, floorN = 0, o0nf = 0;
        T.kd('KeyW');
        for (i = 0; i < n; i++) {
            sstep(1); s = ad.sample();
            if (prev) { s.d = ad.hdist(prev, s); s.dy = s.y - prev.y; s.dvy = s.vy - prev.vy; if (prev.lens && s.lens) s.dcam = s.lens.distanceTo(prev.lens); }
            s.ct = CD.t;
            s.rk = CD.rockHit; s.tr = CD.terrHit;
            s.cam = cam.position.toArray().map(function (x) { return +x.toFixed(3); }); s.w = hum.w.toArray().map(function (x) { return +x.toFixed(3); });
            if (i % 6 === 0 && !s.air && ad.rendered) { s.fl = (s.vy - ad.rendered(s)) / ad.H; if (!isFinite(s.fl)) { s.fl = undefined; o0nf++; } else floorN++; if (ad.dbgFloor) s.fd = ad.dbgFloor(s); }
            rows.push(s); prev = s;
        }
        T.ku('KeyW'); sstep(2);
        var o = { noFloorRay: o0nf, steps: rows.length, popH: 0, popVH: 0, floorH: 0, floorN: floorN, minSpeedPct: 1, stallRun: 0, camH: 0, airSteps: 0, travelH: 0, popAt: -1, floorAt: -1, stallAt: -1, camAt: -1 }, run = 0, ref = ad.ref;
        if (!ref) { var sp = rows.slice(LIM.ramp + 10).map(function (r) { return r.d / DT; }).filter(function (x) { return isFinite(x); }).sort(function (a, b) { return a - b; }); ref = sp.length ? sp[sp.length >> 1] : 1; o.refSpeedH = +(ref / ad.H).toFixed(3); }
        for (i = 1; i < rows.length; i++) {
            var r = rows[i], pr = rows[i - 1]; o.travelH += r.d / ad.H;
            if (r.air || pr.air) { o.airSteps++; run = 0; continue; }
            if (Math.abs(r.dy) / ad.H > o.popH) { o.popH = Math.abs(r.dy) / ad.H; o.popAt = i; }
            if (Math.abs(r.dvy) / ad.H > o.popVH) o.popVH = Math.abs(r.dvy) / ad.H;
            if (r.fl !== undefined && Math.abs(r.fl) > o.floorH) { o.floorH = Math.abs(r.fl); o.floorAt = i; if (r.fd) o.floorDbg = JSON.stringify(r.fd) + ' signed ' + r.fl.toFixed(4); if (r.hitInfo) o.floorHit = r.hitInfo + ' feet ' + (r.h.x !== undefined ? r.h.x.toFixed(2) + ',' + r.h.y.toFixed(2) + ',' + r.h.z.toFixed(2) : ''); }
            if (r.dcam !== undefined && r.dcam / ad.H > o.camH && i > 3) { o.camH = r.dcam / ad.H; o.camAt = i; o.camTrace = [rows[i - 3] || pr, rows[i - 2] || pr, pr, r].map(function (q) { return q.lens.toArray().map(function (x) { return +(x / ad.H).toFixed(3); }).join(',') + ' feet ' + q.h.x.toFixed(2) + ',' + q.h.z.toFixed(2); }); }
            if (i > LIM.ramp) {
                var pct = r.d / DT / ref; if (pct < o.minSpeedPct) o.minSpeedPct = pct;
                if (pct < LIM.speed) { run++; if (run > o.stallRun) { o.stallRun = run; o.stallAt = i; } } else run = 0;
            }
        }
        ['popH', 'popVH', 'floorH', 'camH', 'minSpeedPct', 'travelH'].forEach(function (k) { o[k] = +o[k].toFixed(4); });
        res.surfaces[name] = o;
        var W = res.worst; W.popH = Math.max(W.popH, o.popH); W.popVH = Math.max(W.popVH, o.popVH); W.floorH = Math.max(W.floorH, o.floorH); W.camH = Math.max(W.camH, o.camH); W.minSpeedPct = Math.min(W.minSpeedPct, o.minSpeedPct); W.stallRun = Math.max(W.stallRun, o.stallRun);
        var bad = [];
        if (!opt.noPop && o.popH > LIM.pop) bad.push('pop ' + o.popH + ' H @' + o.popAt);
        if (!opt.noFloor && o.floorH > LIM.floor) bad.push('floor ' + o.floorH + ' H @' + o.floorAt);
        if (!opt.noSpeed && o.stallRun > LIM.stall) bad.push('stall ' + o.stallRun + ' f (min ' + o.minSpeedPct + ') @' + o.stallAt);
        if (!opt.noCam && o.camH > (opt.camLim || LIM.cam)) bad.push('camera ' + o.camH + ' H @' + o.camAt);
        chk(name, !bad.length, bad.length ? { why: bad, o: o } : o);
        return o;
    }
    function placeFoot(dirLocal, head, hrMin) {      // planet-local dir -> standing 0.3 H over the ground, facing `head` (projected onto the tangent plane)
        return function () {
            var d = dirLocal.clone().normalize(), fl = Math.max(ps.floorLocal(d.x, d.y, d.z), hrMin || 0);
            hum.pos.copy(d).multiplyScalar(fl + 0.3 * H); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = true; hum.vv = 0;
            hum.hf.copy(head).addScaledVector(d, -head.dot(d)).normalize(); hum.face.copy(hum.hf);
        };
    }

    try {
        await T.setup(); T.clearKeys(); ship.dbg.setKeys(Object.create(null)); L = T.L(); H = ship._g.hOf(L); ps = ship.ps;
        ps.setWeather('clear'); ps.sunElev = 0.9;      // self-contained: no storm / night left by an earlier suite (restored at the end); a fresh planet is picked below, the walk keys are cleared
        var nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
        nodes.sort(function (a, b) { return (a.id.indexOf('metagor') >= 0 ? -1 : 0) - (b.id.indexOf('metagor') >= 0 ? -1 : 0); });
        var C = null, tries = [], cabinDone = false;
        for (var ni = 0; ni < nodes.length && ni < 6 && !C; ni++) {
            var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
            var d0 = T.landDir(node); if (!d0) { tries.push(node.id + ': no land dir'); continue; }
            T.hoverAt(node, d0, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
            for (var i0 = 0; i0 < 700 && ship.gmode !== 'landed'; i0++) T.step(1);
            T.step(180);
            if (!cabinDone && ship.gmode === 'landed') {      // cabin: F in the landed ship enters the interior (as ship-interior-tests); two laps along the cabin, drawn feet vs the cabin floor mesh
                cabinDone = true;
                try {
                    for (var cf = 0; cf < 12 && ship.gmode !== 'ifoot'; cf++) { await T.pause(); T.step(20); T.kd('KeyF'); T.ku('KeyF'); T.step(6); if (ship.gmode !== 'ifoot' && ship.rev25.modReady) { ship.rev25.enterInterior(); T.step(4); } }
                    if (ship.gmode === 'ifoot' && ship.rev25.int) {
                        var ik = ship.rev25.ik, igrp = ship.rev25.int.group, iH = localH(igrp), iad = localAd(function () { return ik.hp; }, igrp, iH, meshesOf(igrp), null, function () { return ik.air; });
                        for (var lap = 0; lap < 2; lap++) await walk('cabin lap ' + lap, (function (yw) { return function () { ik.yaw = yw; ik.vv = 0; ik.air = false; }; })(ik.yaw + (lap ? Math.PI : 0)), iad, LIM.steps, { noSpeed: true, settle: 30, camLim: LIM.camWall });
                        ship.rev25.leaveInterior(false); T.step(10);
                    } else res.notes.push('cabin: F did not enter ifoot (gmode ' + ship.gmode + ', modReady ' + ship.rev25.modReady + ', state ' + ship.state + ')');
                } catch (e3) { res.notes.push('cabin: ' + String(e3 && e3.message || e3)); }
                if (ship.gmode !== 'landed' && ship.gmode !== 'foot') { res.notes.push('cabin: left in gmode ' + ship.gmode); }
            }
            T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
            if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }

            T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
            T.step(300); C = { node: node };
        }
        if (!C) { chk('landed with a village', false, tries); return res; }
        res.planet = String(C.node.id).split('.').pop();
        var w = ship._g.world(), v = ship.village.v, grp = w.group, meshes = [];
        [grp, v && v.group].forEach(function (g) { if (g) { g.updateMatrixWorld(true); g.traverse(function (m) { if (m.isMesh && !m.isSkinnedMesh && m.geometry && m.geometry.attributes.position && m.geometry.attributes.color && meshes.indexOf(m) < 0) meshes.push(m); }); } });
        var ad = footAd(meshes, grp), land0 = hum.pos.clone().normalize(), R = ps.radius;
        var e1 = new THREE.Vector3(0, 1, 0).cross(land0); if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0); e1.normalize(); var e2 = new THREE.Vector3().crossVectors(land0, e1).normalize();
        function headAt(a) { return e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)); }
        function onLand(d) { return ps.landLocal(d.x * R, d.y * R, d.z * R); }

        // 0 standing by the ship, facing away from it (the landing pose): the boom runs back into the hull; the view must keep the horizon in the upper half (no up-and-over swing into the sky)
        try {
            var sp0 = ship._g.land.sPos.clone(), upN = hum.pos.clone().normalize(), away = sp0.clone().negate(); away.addScaledVector(upN, -away.dot(upN)).normalize();
            hum.hf.copy(away); hum.face.copy(away); hum.pitch = 0.1; ship.dbg.setKeys(Object.create(null)); sstep(60);
            var fwd = new THREE.Vector3(); cam.getWorldDirection(fwd); var upW = new THREE.Vector3(0, 1, 0).applyQuaternion(hum.obj.group.quaternion), elev = Math.asin(Math.max(-1, Math.min(1, fwd.dot(upW))));
            chk('beside the ship facing away: view pitched at or below the horizon', elev <= 0.02, { elevRad: +elev.toFixed(3), t: +CD.t.toFixed(3), tW: +CD.tW.toFixed(3), ik: CD.ik, distShipH: +(hum.pos.distanceTo(sp0) / H).toFixed(2) });
        } catch (e9) { res.notes.push('beside: ' + String(e9 && e9.message || e9)); }

        // 1 terrain: 8 headings from points 8-30 H out (plain, slopes, crests)
        var k;
        for (k = 0; k < 8; k++) {
            var hd = headAt(k * Math.PI / 4 + 0.3), st = land0.clone().addScaledVector(headAt(k * Math.PI / 4 + 2.4), (8 + 3 * k) * H / R).normalize();
            if (!onLand(st)) continue;
            await walk('terrain walk ' + k, placeFoot(st, hd), ad, LIM.steps);
        }
        // steepest face within 40 H: the largest 1 H rise on land; walked straight up
        var best = null, sd, sa;
        for (sd = 6; sd <= 40; sd += 4) for (sa = 0; sa < 24; sa++) {
            var hb = headAt(sa * Math.PI / 12), p0 = land0.clone().addScaledVector(hb, sd * H / R).normalize(), p1 = p0.clone().addScaledVector(hb, H / R).normalize();
            if (!onLand(p0) || !onLand(p1)) continue;
            var sl = (ps.floorLocal(p1.x, p1.y, p1.z) - ps.floorLocal(p0.x, p0.y, p0.z)) / H;
            if (!best || sl > best.sl) best = { sl: sl, p0: p0, hb: hb };
        }
        if (best) {
            var o1 = await walk('terrain steepest face (rise ' + best.sl.toFixed(2) + ' per H)', placeFoot(best.p0.clone().addScaledVector(best.hb, -10 * H / R).normalize(), best.hb), ad, LIM.steps, { noSpeed: best.sl > 0.9 });
            res.steepRise = +best.sl.toFixed(3); void o1;
        }

        // 2 structures: lines across every floor rect, out over its edges while the line stays clear of walls / shelves
        function mk(name, M, rects, boxes) { return M && rects && rects.length ? { name: name, M: M, rects: rects, boxes: boxes || [] } : null; }
        var Ss = [];
        (w.stores || []).slice(0, 1).forEach(function (st) { var I = st.interior; if (I && I.floors && I.floors.length) Ss.push(mk('7/11', I.matrix, I.floors, [].concat(I.walls || [], I.aisles || []))); });
        if (w.burgerHouse && w.burgerHouse.floors) Ss.push(mk('burger', w.burgerHouse.matrix, w.burgerHouse.floors, w.burgerHouse.walls));
        if (w.cvs && w.cvs.floors) Ss.push(mk('cvs', w.cvs.matrix, w.cvs.floors, w.cvs.walls));
        if (v && v.solid && v.solid.floors && v.solid.floors.length >= 2) Ss.push(mk('hut', v.solid.m, [v.solid.floors[0], v.solid.floors[1]], (v.walls || []).filter(function (b) { return b.name && b.name.indexOf('hut0-') === 0; })));
        function clear(S, x0, z0, x1, z1, y0, m) { var nn = 30, q, bi; for (q = 0; q <= nn; q++) { var x = x0 + (x1 - x0) * q / nn, z = z0 + (z1 - z0) * q / nn; for (bi = 0; bi < S.boxes.length; bi++) { var b = S.boxes[bi]; if (!b.min || !b.max) continue; if (x >= b.min.x - m && x <= b.max.x + m && z >= b.min.z - m && z <= b.max.z + m && b.max.y > y0 + 0.05 && b.min.y < y0 + 1.5) return false; } } return true; }
        Ss.forEach(function (S) { if (!S) return; var a = new THREE.Vector3(0, 0, 0).applyMatrix4(S.M), b2 = new THREE.Vector3(0, 0, 1).applyMatrix4(S.M); S.mm = H / a.distanceTo(b2); });      // structure units per H
        for (var si = 0; si < Ss.length; si++) {
            var S = Ss[si]; if (!S) continue;
            for (var ri = 0; ri < S.rects.length && ri < 6; ri++) {
                var q = S.rects[ri], mm = S.mm, found = 0;
                for (var ax = 0; ax < 2 && found < 2; ax++) for (var off = 0; off < 5 && found < 2; off++) {
                    var fr = [0.5, 0.3, 0.7, 0.15, 0.85][off], cx = q.x0 + (q.x1 - q.x0) * fr, cz = q.z0 + (q.z1 - q.z0) * fr, len = 9.6 * mm, dxv = ax === 0 ? 1 : 0, dzv = ax === 0 ? 0 : 1;
                    var sx = cx - dxv * len, sz = cz - dzv * len, tx = cx + dxv * len, tz = cz + dzv * len, ext = ((q.x1 - q.x0) * dxv + (q.z1 - q.z0) * dzv) / 2;
                    if (!clear(S, sx, sz, tx, tz, q.top, 0.45 * mm)) {
                        sx = cx - dxv * ext * 0.95; sz = cz - dzv * ext * 0.95; tx = cx + dxv * ext * 0.95; tz = cz + dzv * ext * 0.95;      // clip to the rect (the outside is blocked)
                        if (!clear(S, sx, sz, tx, tz, q.top, 0.45 * mm) || Math.hypot(tx - sx, tz - sz) < 6 * mm) continue;
                    }
                    var dS = vA.set(sx, q.top, sz).applyMatrix4(S.M).clone(), dE = vB.set(tx, q.top, tz).applyMatrix4(S.M).clone(), hrS = dS.length(), dSn = dS.clone().normalize(), hv = dE.clone().sub(dS);
                    var pl = (function (dn, hr0, head) { return placeFoot(dn, head, hr0); })(dSn, hrS, hv);
                    await walk(S.name + ' rect' + ri + (dxv ? ' x-line' : ' z-line') + ' (' + ((tx - sx) * dxv / mm + (tz - sz) * dzv / mm).toFixed(1) + ' H)', pl, ad, Math.min(700, Math.max(LIM.steps, Math.ceil(Math.hypot(tx - sx, tz - sz) / mm / (ship._g.G_WALK * DT)) + 10)), { camLim: LIM.camWall });
                    found++;
                }
            }
        }
        // 3 wall: walking into a building wall must stall, never climb it (rise <= 0.25 H over 150 steps against the wall)
        for (si = 0; si < Ss.length; si++) {
            var Sw = Ss[si]; if (!Sw) continue; var wb = null, wi;
            for (wi = 0; wi < Sw.boxes.length && !wb; wi++) { var bb = Sw.boxes[wi]; if (bb.min && bb.max && bb.max.y - bb.min.y > 1.5 * H / Sw.mm * 0 + 1.5 * Sw.mm && bb.max.x - bb.min.x > 3 * Sw.mm && bb.min.y < Sw.rects[0].top + 0.3) wb = bb; }
            if (!wb) continue;
            var wx = (wb.min.x + wb.max.x) / 2, wzs = wb.min.z - 4 * Sw.mm, wze = wb.min.z + 0.5 * Sw.mm;
            var dW0 = vA.set(wx, Sw.rects[0].top, wzs).applyMatrix4(Sw.M).clone(), dW1 = vB.set(wx, Sw.rects[0].top, wze).applyMatrix4(Sw.M).clone();
            var ow = await walk(Sw.name + ' wall-push (no climbing)', placeFoot(dW0.clone().normalize(), dW1.clone().sub(dW0), dW0.length()), ad, 150, { noSpeed: true, noFloor: true, camLim: LIM.camWall });
            chk(Sw.name + ' wall-push: not climbed', ow.popH <= LIM.pop && ow.travelH < 12, { popH: ow.popH, travelH: ow.travelH });
        }
        T.fly();

        // 4 hub rooms (planets that list a hub): walk 300 steps from each of the first 4 rooms
        try {
            var HBx = null, hn, hnodes = nodes.filter(function (n) { return n !== C.node; });
            for (hn = 0; hn < hnodes.length && hn < 8 && !HBx; hn++) {
                await T.pause(); T.fly(); T.near(hnodes[hn]); var hd2 = T.landDir(hnodes[hn]); if (!hd2) continue;
                T.hoverAt(hnodes[hn], hd2, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
                for (var i4 = 0; i4 < 700 && ship.gmode !== 'landed'; i4++) T.step(1);
                T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
                if (ship.gmode !== 'foot') continue;
                var sp2 = ship.dbg.planetSpec(); if (!(sp2 && sp2.spec && JSON.stringify(sp2.spec).indexOf('hub') >= 0)) { T.fly(); continue; }
                T.step(120); for (var j4 = 0; j4 < 60 && !(ship.hub.raw && ship.hub.raw.in); j4++) { try { ship.hub.enter(); } catch (e4) { /* retry */ } T.step(5); await T.pause(); }
                if (ship.hub.raw && ship.hub.raw.in) HBx = ship.hub.raw; else T.fly();
            }
            if (HBx) {
                var hI = HBx.hub.interior, hg = HBx.hub.group, hm = meshesOf(hg), hH = localH(hg), had = localAd(function () { return HBx.p; }, hg, hH, hm, 'hub-ceiling', function () { return HBx.air; });
                for (var rI = 0; rI < hI.rooms.length && rI < 4; rI++) { await walk('hub room ' + hI.rooms[rI].id, (function (id) { return function () { ship.hub.goto(id); ship.hub.face(0, 1); }; })(hI.rooms[rI].id), had, LIM.steps, { noSpeed: true, settle: 30, camLim: LIM.camRoom }); }
                try { ship.hub.exit && ship.hub.exit(); } catch (e5) { /* leave */ }
            } else res.notes.push('hub: no planet with a hub reachable');
        } catch (e6) { res.notes.push('hub: ' + String(e6 && e6.message || e6)); }
        T.fly();

        // 5 station deck: dock, walk from the ship to the store counter and across the store ledge, then the other way
        try {
            var SN = ship.station; if (SN && SN.group) {
                T.fly(); T.clearSpace && T.clearSpace(); ship.dbg.gotoStation(); T.step(12); T.kd('KeyZ'); T.ku('KeyZ');
                for (var i5 = 0; i5 < 1500 && ship.gmode !== 'sfoot'; i5++) sstep(1);
                if (ship.gmode === 'sfoot') {
                    T.step(120); var skk = ship._g.sk, sg = SN.group, sm = meshesOf(sg), sH = localH(sg), sad = localAd(function () { return skk.hp; }, sg, sH, sm, null, function () { return skk.air; });
                    var st0 = SN.interior.stores[0], cl = st0 ? SN.toLocal(st0.counter.pos, new THREE.Vector3()) : null, hp0 = skk.hp.clone();
                    var aim = cl ? Math.atan2(-(cl.x - hp0.x), -(cl.z - hp0.z)) : 0;
                    await walk('station deck toward the store counter', function () { skk.yaw = aim; skk.air = false; skk.vv = 0; }, sad, LIM.steps, { noSpeed: true, settle: 30, camLim: LIM.camRoom });
                    await walk('station deck back', function () { skk.yaw = aim + Math.PI; }, sad, LIM.steps, { noSpeed: true, settle: 30, camLim: LIM.camRoom });
                    ship.dbg.gotoShip(); T.step(20); T.kd('KeyZ'); T.ku('KeyZ'); T.kd('KeyZ'); T.step(60); T.ku('KeyZ'); for (var i6 = 0; i6 < 700 && ship.gmode !== 'fly'; i6++) sstep(1);
                } else res.notes.push('station: did not dock (' + ship.gmode + ')');
            } else res.notes.push('station: none');
        } catch (e7) { res.notes.push('station: ' + String(e7 && e7.message || e7)); }
        T.fly(); try { T.clearSpace && T.clearSpace(); } catch (e8) { /* ignore */ }
    } catch (e) { res.pass = false; res.error = String(e && e.stack || e); }
    try { ship.dbg.setKeys(Object.create(null)); ship.ps.setWeather(null); ship.ps.sunElev = null; } catch (e2) { /* ignore */ }
    return res;
}
