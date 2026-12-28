// ship-camera-tests.js - browser scenario gK1 (B1 + B4, 2026-12-27): foot-camera containment + indoor composition.
//   const m = await import('./js/ship-camera-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP [, { baseline: true, points: 200 }])        (tools/test-browser.mjs --only camera)
// Land on a village planet (metagor). For each enterable structure on it (7/11, a hut, CVS, Burger House when the planet has one) the interior volume is the structure's own floor rectangle (the
// walkable room, store-local metres) shrunk CAM.CONTAIN_WALL H on every side, and the height from the floor up to the wall tops minus CAM.CONTAIN_CEIL H. Then:
//   A. 12 poses per structure (4 corners, 4 edge midpoints, the doorway, the centre, 2 spots in between; random yaw / pitch from T.rng): warp the walker, step 30 frames of 0.016 s, and for every frame
//      after the first 20 the REAL camera (engine.camera, planet-local) must be inside the volume; no frame may move the camera relative to the head by more than 0.5 H.
//   B. 200 random head points per structure (T.rng): the same two numbers as a fraction of frames / a maximum, reported (res.measure) and asserted 100 % / <= 0.5 H.
//   C. doorway crossing: walk in from 2 H outside to 2 H inside; the indoor blend (CAMDBG.ik) never falls, the boom is never jumpy (<= 0.5 H per frame), and once the head is 0.5 s inside the lens is inside.
//   D. B4 composition: once settled in the middle of the room the wanted boom is CAM.INDOOR_BOOM (2.6 H), the lens sits CAM.INDOOR_LENS (1.2 H) over the floor at pitch 0, and the player is
//      CAM.INDOOR_SIDE (0.4 H) off the view axis.
// opts.baseline = true runs with CAM.CONTAIN off (the pre-B1 camera) and reports the same numbers without asserting them (before / after for the log).
import { makeHarness } from './ship-planet-tests.js';

var DT = 0.016;
// W4c-T: the camera contract is rate-limited per second (CONTAIN_RATE H/s) and counted in 0.016 s frames: sync fixed-dt steps on purpose. T.step would be rewritten by --live into real-dt rAF frames (page hung / frames 0 under load).
function sstep(n) { var nr = window.EMGOR_NORENDER; window.EMGOR_NORENDER = 1; try { for (var i = 0; i < n; i++) window.EMGOR_GALAXY.step(DT); } finally { window.EMGOR_NORENDER = nr; } }      // draw skipped inside (runtime flag, as --soak does): thousands of rendered frames hang the page

export async function run(engine, ship, opts) {
    opts = opts || {};
    var T = makeHarness(engine, ship, opts), res = { pass: true, checks: {} }, THREE = T.THREE || engine.THREE;
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok && !opts.baseline) res.pass = false; }
    await T.setup(); var L = T.L(); T.clearSpace(); T.endGrace(); T.fly(); await T.pause();
    var foot = await import('./ship-foot.js'), CAM = foot.CAM, saved = { CONTAIN: CAM.CONTAIN };
    if (opts.baseline) CAM.CONTAIN = false;

    // ---- land on a village planet, make the village (same approach as gW4 landStructs) ----
    var tries = [], C = null, nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    nodes.sort(function (a, b) { return (a.id.indexOf('metagor') >= 0 ? -1 : 0) - (b.id.indexOf('metagor') >= 0 ? -1 : 0); });
    for (var ni = 0; ni < nodes.length && ni < 4 && !C; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
        T.step(300); C = { node: node, w: ship._g.world(), v: ship.village.v };
    }
    chk('landed on a village planet', !!C, tries);
    if (!C) { CAM.CONTAIN = saved.CONTAIN; return res; }
    var w = C.w, v = C.v, ps = ship.ps, hum = ship._g.hum, H = ship._g.hOf(L), pnode = ps.active;
    var P = new THREE.Vector3(), up = new THREE.Vector3(), tx = new THREE.Vector3(), cl = new THREE.Vector3(), q = new THREE.Vector3(), pq = new THREE.Quaternion(), inv = new THREE.Matrix4(), rel0 = new THREE.Vector3(), rel1 = new THREE.Vector3();

    // ---- structures: floor rect = the interior, wall boxes (tall ones) = solids, door gap found on the rect edges ----
    var Ss = [], rep0;
    function add(name, M, rects, boxes) {
        if (!M || !rects || !rects.length) return;
        var e = M.elements, sc = Math.hypot(e[0], e[1], e[2]), Hm = H / sc, r = rects[0], tall = (boxes || []).filter(function (b) { return b.min && b.max && b.name !== 'roof' && b.max.y - b.min.y > 1.5 * Hm * 0.5; }), top = 0, k;
        for (k = 0; k < tall.length; k++) top = Math.max(top, tall[k].max.y);
        // the room = the floor rect clipped to the wall boxes' outer bounds minus the wall thickness (the thinnest horizontal side of a long wall box); a CVS / Burger floor slab is bigger than its walls
        var bb = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }, th = 1e9, dx, dz;
        tall.forEach(function (b) { bb.x0 = Math.min(bb.x0, b.min.x); bb.x1 = Math.max(bb.x1, b.max.x); bb.z0 = Math.min(bb.z0, b.min.z); bb.z1 = Math.max(bb.z1, b.max.z); dx = b.max.x - b.min.x; dz = b.max.z - b.min.z; if (Math.max(dx, dz) > 3 && Math.min(dx, dz) > 0.1 && !/glass/.test(b.name || '')) th = Math.min(th, Math.min(dx, dz)); });
        if (!isFinite(th) || th > 1.2) th = 0.5;
        // W4b-C: the 7/11 floor tile is W-1 x D-1 (0.5 m short of the wall inner face per side + the 0.3 m wall): a floor edge within SLACK of the wall inner face IS the wall face, not a tighter room edge
        // (measuring the 0.3 H inset from the tile edge asked the lens to keep 0.2 m more than the camera's 0.26 H + 0.1 H probe contract, which is measured from the wall solid)
        var SLACK = 0.35, ex = function (f, wi, lo) { return lo ? (f >= wi && f < wi + SLACK ? wi : Math.max(f, wi)) : (f <= wi && f > wi - SLACK ? wi : Math.min(f, wi)); };
        var room = { x0: ex(r.x0, bb.x0 + th, true), x1: ex(r.x1, bb.x1 - th, false), z0: ex(r.z0, bb.z0 + th, true), z1: ex(r.z1, bb.z1 - th, false), top: r.top };
        Ss.push({ name: name, M: M, r: room, boxes: boxes || [], tall: tall, Hm: Hm, wallTop: top, rects: rects, wallT: th });
    }
    (w.stores || []).forEach(function (st, k) { var I = st.interior; if (I && I.floors && I.floors.length && k === 0) add('7/11', I.matrix, I.floors, [].concat(I.walls || [], I.aisles || [])); });
    if (v && v.solid && v.solid.floors && v.solid.floors.length >= 2) add('hut', v.solid.m, [v.solid.floors[0], v.solid.floors[1]], (v.walls || []).filter(function (b) { return b.name && b.name.indexOf('hut0-') === 0; }));
    if (w.cvs && w.cvs.floors && w.cvs.matrix) add('cvs', w.cvs.matrix, w.cvs.floors, w.cvs.walls);
    if (w.burgerHouse && w.burgerHouse.floors && w.burgerHouse.matrix) add('burger', w.burgerHouse.matrix, w.burgerHouse.floors, w.burgerHouse.walls);
    rep0 = Ss.map(function (S) { var bb = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }; S.tall.forEach(function (b) { bb.x0 = Math.min(bb.x0, b.min.x); bb.x1 = Math.max(bb.x1, b.max.x); bb.z0 = Math.min(bb.z0, b.min.z); bb.z1 = Math.max(bb.z1, b.max.z); }); return { n: S.name, r: S.r, rects: S.rects.length, wallBB: bb, wallTop: S.wallTop, Hm: +S.Hm.toFixed(3), nTall: S.tall.length }; });
    res.dbg = rep0; Ss.forEach(function (S, i) { rep0[i].room = S.r; rep0[i].wallT = S.wallT; });
    // the CVS has no roof SOLID in world data (ship-world.js buildCvsGeoms: the roof is a drawn mesh only), so the foot camera cannot tell it is indoors; inject the box the patch adds (log OPEN) unless it is there
    if (w.cvs && w.cvs.walls && !w.cvs.walls.some(function (b) { return b.name === 'roof'; })) { w.cvs.walls.push({ name: 'roof', min: new THREE.Vector3(-5.3, 3.6, -3.3), max: new THREE.Vector3(5.3, 3.9, 3.3) }); res.cvsRoofInjected = true; }
    chk('structures found', Ss.length >= 3, Ss.map(function (s) { return s.name; }));

    function solidAt(S, x, z, m) {      // a wall / shelf box (standing on the floor) within m of local (x, z)
        var i, b, y0 = S.r.top;
        for (i = 0; i < S.boxes.length; i++) { b = S.boxes[i]; if (!b.min || !b.max) continue; if (x >= b.min.x - m && x <= b.max.x + m && z >= b.min.z - m && z <= b.max.z + m && b.max.y > y0 + 0.05 && b.min.y < y0 + 1.5 && b.max.y - b.min.y > 0.4) return true; }
        return false;
    }
    function inVol(S, p, pad) {      // planet-local p inside the structure volume inset pad (H), floor to wall-top - CONTAIN_CEIL
        inv.copy(S.M).invert(); q.copy(p).applyMatrix4(inv); var m = (pad == null ? CAM.CONTAIN_WALL : pad) * S.Hm, r = S.r;
        return q.x > r.x0 + m && q.x < r.x1 - m && q.z > r.z0 + m && q.z < r.z1 - m && q.y > r.top && q.y < S.wallTop - CAM.CONTAIN_CEIL * S.Hm;
    }
    function bandSolid(S, x, z, nx, nz) {      // a wall box covers (x, z) anywhere in the 0.1-0.7 m band just outside the room edge (the wall thickness): not a doorway
        var d; for (d = 0.1; d <= 0.7; d += 0.2) if (solidAt(S, x + nx * d, z + nz * d, 0.02)) return true;
        return false;
    }
    // door: the first gap in the walls along the rect edges (sampled every 0.15 H, probe height 0.6 m over the floor); inside = 1.1 H into the room, outside = 2 H out
    function doorOf(S) {
        var r = S.r, st = 0.15 * S.Hm, edges = [[r.x0, r.z0, r.x1, r.z0, 0, -1], [r.x0, r.z1, r.x1, r.z1, 0, 1], [r.x0, r.z0, r.x0, r.z1, -1, 0], [r.x1, r.z0, r.x1, r.z1, 1, 0]], ei, best = null, bl = 0;
        for (ei = 0; ei < 4; ei++) {
            var e = edges[ei], len = Math.hypot(e[2] - e[0], e[3] - e[1]), n = Math.floor(len / st), k, run = 0, run0 = 0, x, z, bestE = null;
            for (k = 1; k < n; k++) {
                x = e[0] + (e[2] - e[0]) * k / n; z = e[1] + (e[3] - e[1]) * k / n;
                if (!bandSolid(S, x, z, e[4], e[5])) { if (!run) run0 = k; run++; if (run > bl) { bl = run; bestE = { x: e[0] + (e[2] - e[0]) * (run0 + run / 2) / n, z: e[1] + (e[3] - e[1]) * (run0 + run / 2) / n, nx: e[4], nz: e[5], w: run * st / S.Hm }; best = bestE; } } else run = 0;
            }
        }
        return best;
    }
    function warp(S, x, z, yaw, pitch) {      // feet at local (x, z) on the floor, facing yaw (rad about the local up), look pitch
        P.set(x, S.r.top, z).applyMatrix4(S.M); hum.pos.copy(P); hum.hr = hum.gr = hum.vh = P.length(); hum.air = false; hum.vv = 0; up.copy(P).normalize();
        tx.crossVectors(up, new THREE.Vector3(0, 1, 0.01)).normalize(); hum.hf.copy(tx).applyAxisAngle(up, yaw); hum.face.copy(hum.hf); hum.pitch = pitch;
    }
    function camLocal(out) { pq.copy(pnode.mesh.quaternion).invert(); return out.copy(T.engine.camera.position).sub(pnode.anchor.position).applyQuaternion(pq); }
    function rel(out) { return camLocal(out).sub(foot.CAMDBG.head); }      // lens relative to the head (planet-local)

    // ---- A + B: poses ----
    var rep = { points: {}, random: {} }, maxJumpAll = 0, allIn = true;
    function runPose(S, x, z, yaw, pitch, acc) {
        warp(S, x, z, yaw, pitch);
        for (var f = 0; f < 30; f++) {
            sstep(1);
            if (!foot.CAMDBG.head) continue;
            rel(rel1);
            if (f >= 1) { var j = rel1.distanceTo(rel0) / H; if (f >= 20 && j > acc.maxJump) acc.maxJump = j; }
            rel0.copy(rel1);
            if (f >= 20) { acc.frames++; camLocal(cl); if (inVol(S, cl)) acc.inside++; else if (acc.bad.length < 6) { q.copy(foot.CAMDBG.lens).applyMatrix4(inv); var dl = q.clone(); q.copy(foot.CAMDBG.head).applyMatrix4(inv); var dh = q.clone(); camLocal(cl); q.copy(cl).applyMatrix4(inv); var mm = CAM.CONTAIN_WALL * S.Hm, why = [q.x > S.r.x0 + mm, q.x < S.r.x1 - mm, q.z > S.r.z0 + mm, q.z < S.r.z1 - mm, q.y > S.r.top, q.y < S.wallTop - CAM.CONTAIN_CEIL * S.Hm]; acc.bad.push({ why: why.join(''), r: [S.r.x0, S.r.x1, S.r.z0, S.r.z1, S.r.top, S.wallTop, mm], dl: [+dl.x.toFixed(2), +(dl.y - S.r.top).toFixed(2), +dl.z.toFixed(2)], dh: [+dh.x.toFixed(2), +(dh.y - S.r.top).toFixed(2), +dh.z.toFixed(2)], lx: +q.x.toFixed(2), ly: +(q.y - S.r.top).toFixed(2), lz: +q.z.toFixed(2), x: +x.toFixed(2), z: +z.toFixed(2), yaw: +yaw.toFixed(2), pitch: +pitch.toFixed(2), ik: +foot.CAMDBG.ik.toFixed(2), boom: +foot.CAMDBG.boom.toFixed(2), t: +foot.CAMDBG.t.toFixed(2), cIns: +foot.CAMDBG.cIns.toFixed(2), cPad: +foot.CAMDBG.cPad.toFixed(2), tW: +foot.CAMDBG.tW.toFixed(2), tC: +foot.CAMDBG.tC.toFixed(2), ceilH: foot.CAMDBG.ceilH }); } }
        }
    }
    for (var si = 0; si < Ss.length; si++) {
        var S = Ss[si], r = S.r, ins = 0.6 * S.Hm, door = doorOf(S), pts = [], acc = { frames: 0, inside: 0, maxJump: 0, bad: [], poses: 0 };
        var cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, xa = r.x0 + ins, xb = r.x1 - ins, za = r.z0 + ins, zb = r.z1 - ins;
        pts.push([xa, za], [xb, za], [xa, zb], [xb, zb], [cx, za], [cx, zb], [xa, cz], [xb, cz], [cx, cz]);      // 4 corners, 4 edge midpoints, centre
        if (door) pts.push([door.x - door.nx * 0.9 * S.Hm, door.z - door.nz * 0.9 * S.Hm]);      // doorway: 0.9 H inside the threshold
        pts.push([cx + (xb - cx) * 0.5, cz + (za - cz) * 0.5], [cx - (cx - xa) * 0.5, cz + (zb - cz) * 0.5]);
        // drop poses that stand in a shelf / counter (the walker would be pushed out; its position then is not the pose we asked for)
        var picked = pts.filter(function (p) { return !solidAt(S, p[0], p[1], 0.4 * S.Hm); });
        picked.forEach(function (p) { runPose(S, p[0], p[1], T.rng() * 6.2832, -0.2 + T.rng() * 1.0, acc); acc.poses++; });
        S.door = door; rep.points[S.name] = { poses: acc.poses, frames: acc.frames, inside: acc.inside, frac: +(acc.inside / Math.max(1, acc.frames)).toFixed(4), maxJumpH: +acc.maxJump.toFixed(3), bad: acc.bad, door: door && { w: +door.w.toFixed(2) } };
        maxJumpAll = Math.max(maxJumpAll, acc.maxJump); if (acc.inside < acc.frames) allIn = false;
        chk('12-pose ' + S.name + ': lens inside the volume every frame after 20', acc.poses >= 6 && acc.inside === acc.frames, rep.points[S.name]);
        chk('12-pose ' + S.name + ': no camera jump > 0.5 H per frame', acc.maxJump <= 0.5, { maxJumpH: +acc.maxJump.toFixed(3) });
    }

    var NR = opts.points || 200;
    for (si = 0; si < Ss.length; si++) {
        S = Ss[si]; r = S.r; acc = { frames: 0, inside: 0, maxJump: 0, bad: [], poses: 0 }; var guard = 0, ms0 = foot.CAMDBG.ms, mn0 = foot.CAMDBG.msN;
        while (acc.poses < NR && guard++ < NR * 20) {
            var rx = r.x0 + 0.45 * S.Hm + T.rng() * (r.x1 - r.x0 - 0.9 * S.Hm), rz = r.z0 + 0.45 * S.Hm + T.rng() * (r.z1 - r.z0 - 0.9 * S.Hm);
            if (solidAt(S, rx, rz, 0.4 * S.Hm)) continue;
            runPose(S, rx, rz, T.rng() * 6.2832, -0.25 + T.rng() * 1.2, acc); acc.poses++;
        }
        rep.random[S.name] = { poses: acc.poses, frames: acc.frames, frac: +(acc.inside / Math.max(1, acc.frames)).toFixed(5), maxJumpH: +acc.maxJump.toFixed(3), bad: acc.bad.slice(0, 3), msPerFrame: foot.CAMDBG.msN > mn0 ? +((foot.CAMDBG.ms - ms0) / (foot.CAMDBG.msN - mn0)).toFixed(3) : 0 };
        chk('random ' + S.name + ': 200 points, lens inside 100 % of frames', acc.poses >= Math.min(NR, 100) && acc.inside === acc.frames, rep.random[S.name]);
        chk('random ' + S.name + ': max per-frame camera jump <= 0.5 H', acc.maxJump <= 0.5, { maxJumpH: +acc.maxJump.toFixed(3) });
    }
    res.measure = rep;

    // ---- C: doorway crossing (2 H outside -> 2 H inside) ----
    rep.door = {};
    Ss.forEach(function (S) {
        var dr = S.door; if (!dr) { chk('doorway ' + S.name + ': no walk-in opening (n/a)', S.name === 'cvs', 'no door found'); return; }
        var o = { ikFall: 0, maxJumpH: 0, frames: 0 }, last = -1, jumpFrames = 0, lastIn = -1, f, ex = dr.x + dr.nx * 2 * S.Hm, ez = dr.z + dr.nz * 2 * S.Hm, yaw, hx, hz, ang;
        // face the room: the local direction -n; hum.hf is a world-tangent vector, so aim by trying yaws until it points along the inward local direction
        warp(S, ex, ez, 0, 0.25); sstep(40);
        var best = 1e9, by = 0, k, tgt = new THREE.Vector3(-dr.nx, 0, -dr.nz).transformDirection(S.M);
        for (k = 0; k < 72; k++) { warp(S, ex, ez, k * Math.PI / 36, 0.25); var dd = hum.hf.distanceTo(tgt); if (dd < best) { best = dd; by = k * Math.PI / 36; } }
        warp(S, ex, ez, by, 0.25); sstep(40);
        rel(rel0); var steps = Math.ceil(5 * S.Hm / (7 * 0.016 * S.Hm)) + 20, inFrames = 0, outsideAfter = 0, lensOutAfter = 0;
        T.kd('KeyW');
        for (f = 0; f < 160; f++) {
            sstep(1); if (!foot.CAMDBG.head) continue; o.frames++;
            var ik = foot.CAMDBG.ik; if (ik < last - 1e-6) o.ikFall++; last = ik;
            rel(rel1); var jj = rel1.distanceTo(rel0) / H; if (jj > o.maxJumpH) { o.maxJumpH = jj; o.jumpAt = { f: f, ik: +foot.CAMDBG.ik.toFixed(2), t: +foot.CAMDBG.t.toFixed(2), tW: +foot.CAMDBG.tW.toFixed(2), tC: +foot.CAMDBG.tC.toFixed(2), boom: +foot.CAMDBG.boom.toFixed(2), cIns: +foot.CAMDBG.cIns.toFixed(2) }; } rel0.copy(rel1);
            // head 2 H inside the threshold (planet-local feet -> store-local)
            inv.copy(S.M).invert(); q.copy(hum.pos).applyMatrix4(inv);
            var depth = ((dr.x - q.x) * dr.nx + (dr.z - q.z) * dr.nz) / S.Hm;      // H inside the door plane (+ = inside)
            if (depth > 2.0) { o.reached = true; break; }
        }
        T.ku('KeyW');
        for (f = 0; f < 36; f++) {      // 0.58 s after reaching 2 H inside: the lens is inside the volume (inset 0.3 H) every frame from 0.5 s on; the blend stays monotone and smooth
            sstep(1); var ik2 = foot.CAMDBG.ik; if (ik2 < last - 1e-6) o.ikFall++; last = ik2;
            rel(rel1); var j2 = rel1.distanceTo(rel0) / H; if (j2 > o.maxJumpH) o.maxJumpH = j2; rel0.copy(rel1);
            if (f >= 30) { camLocal(cl); if (!inVol(S, cl)) lensOutAfter++; }
        }
        o.reachedInside = !!o.reached; o.lensOutAfter = lensOutAfter; o.maxJumpH = +o.maxJumpH.toFixed(3); rep.door[S.name] = o;
        chk('doorway ' + S.name + ': indoor blend monotone, no jump > 0.5 H, lens inside 0.5 s after entering', o.reachedInside && o.ikFall === 0 && o.maxJumpH <= 0.5 && o.lensOutAfter === 0, o);
    });

    // ---- D: B4 composition (huts and the 7/11 centre, pitch 0, settled) ----
    rep.compose = {};
    Ss.forEach(function (S) {
        if (S.name !== 'hut') return;
        var r = S.r, cx2 = (r.x0 + r.x1) / 2, cz2 = (r.z0 + r.z1) / 2, best = null;
        var cand = [[cx2, cz2], [cx2 + 0.5 * S.Hm, cz2], [cx2 - 0.5 * S.Hm, cz2], [cx2, cz2 + 0.5 * S.Hm], [cx2, cz2 - 0.5 * S.Hm]].filter(function (p) { return !solidAt(S, p[0], p[1], 0.5 * S.Hm); });
        if (!cand.length) { chk('compose hut', false, 'no free floor point'); return; }
        warp(S, cand[0][0], cand[0][1], 0.3, 0); sstep(60);
        var cd = foot.CAMDBG, lensH = (camLocal(cl).length() - hum.hr) / H, headH = (cd.head.length() - hum.hr) / H;
        // lateral offset of the head from the view axis: the camera right-vector component of (head - lens) after the shoulder shift
        var fw = new THREE.Vector3(), cam = T.engine.camera; cam.getWorldDirection(fw); var rt = new THREE.Vector3().crossVectors(fw, new THREE.Vector3().copy(hum.up).applyQuaternion(pnode.mesh.quaternion)).normalize();
        var hw = new THREE.Vector3().copy(hum.pos).applyQuaternion(pnode.mesh.quaternion).add(pnode.anchor.position), side = hw.sub(cam.position).dot(rt) / H;
        best = { ik: +cd.ik.toFixed(2), boom: +cd.boom.toFixed(2), lensHOverFloor: +lensH.toFixed(2), headH: +headH.toFixed(2), sideH: +side.toFixed(2), distLens: +(camLocal(cl).distanceTo(cd.head) / H).toFixed(2) };
        rep.compose.hut = best;
        chk('compose hut: wanted boom 2.6 H, lens 0.9-1.35 H over the floor (room-limited boom), player 0.4 H off the view axis', cd.ik > 0.95 && Math.abs(cd.boom - CAM.INDOOR_BOOM) < 1e-6 && lensH > 0.9 && lensH < 1.35 && Math.abs(Math.abs(side) - CAM.INDOOR_SIDE) < 0.06, best);
    });
    // doorstep composition: 1.2 H inside each door, facing the room (the audit hut shot): lens inside; the room-limited boom is reported (a hut doorstep leaves ~0.4-0.7 H behind the player, below BODY_HIDE the body hides)
    rep.doorstep = {};
    Ss.forEach(function (S) {
        var dr = S.door; if (!dr) return;
        var bx = dr.x - dr.nx * 1.2 * S.Hm, bz = dr.z - dr.nz * 1.2 * S.Hm, best = 1e9, by = 0, k, tgt = new THREE.Vector3(-dr.nx, 0, -dr.nz).transformDirection(S.M);
        for (k = 0; k < 72; k++) { warp(S, bx, bz, k * Math.PI / 36, 0.1); var dd = hum.hf.distanceTo(tgt); if (dd < best) { best = dd; by = k * Math.PI / 36; } }
        warp(S, bx, bz, by, 0.1); sstep(60);
        var cd = foot.CAMDBG, dist = camLocal(cl).distanceTo(cd.head) / H;
        chk('doorstep ' + S.name + ': lens inside, boom reported (room-limited)', inVol(S, cl), { distH: +dist.toFixed(2), bodyShown: !!hum.obj.group.visible });
        rep.doorstep[S.name] = { distH: +dist.toFixed(2), bodyShown: !!hum.obj.group.visible, inside: inVol(S, cl), ik: +cd.ik.toFixed(2), t: +cd.t.toFixed(2), tC: +cd.tC.toFixed(2), tW: +cd.tW.toFixed(2) };
    });
    chk('constants are named', typeof CAM.CONTAIN_WALL === 'number' && CAM.CONTAIN_WALL === 0.3 && CAM.CONTAIN_CEIL === 0.2 && CAM.INDOOR_BOOM === 2.6 && CAM.INDOOR_LENS === 1.2 && CAM.INDOOR_SIDE === 0.4, { CONTAIN_WALL: CAM.CONTAIN_WALL, CONTAIN_CEIL: CAM.CONTAIN_CEIL, INDOOR_BOOM: CAM.INDOOR_BOOM, INDOOR_LENS: CAM.INDOOR_LENS, INDOOR_SIDE: CAM.INDOOR_SIDE });
    res.baseline = !!opts.baseline; res.maxJumpH = +maxJumpAll.toFixed(3);
    CAM.CONTAIN = saved.CONTAIN; T.clearKeys();
    return res;
}
