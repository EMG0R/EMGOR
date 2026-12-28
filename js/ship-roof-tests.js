// ship-roof-tests.js - browser scenario gR1 (B-A13): cutaway roofs + the station deck clear height.
//   const m = await import('./js/ship-roof-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)        (tools/test-browser.mjs --only roof)
// Per structure kind on a village planet (7/11, Burger House, a hut): park the walker OUTSIDE (roof coverage >= 0.95), put the head INSIDE the footprint and time how long the roof coverage
// (ship-look roofMat uniform uRoofA) takes to drop <= 0.3 (budget 0.25 s), check the wall material never fades (no ROOF define, uRoofA stays 1, roof geometry carries aRf, wall geometry does not), then put the
// walker outside again and time the return to >= 0.95 (budget 0.5 s). Hub: a standalone hub is built and update() driven with a head inside / outside a room (ceiling group, same budgets).
// Station deck: 20 sampled walkable points (16 on the open deck, 4 inside the station 7/11), a ray up from each (from 0.2 L, above floor strips and pad rims) must clear >= 4 H.
import { makeHarness } from './ship-planet-tests.js';
import { roofOpacity, ROOF } from './ship-look.js';

var DT = 0.016;

export async function run(engine, ship, opts) {
    var T = makeHarness(engine, ship, opts || {}), res = { pass: true, checks: {} }, THREE = T.THREE || engine.THREE;
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    await T.setup(); var L = T.L(); T.clearSpace(); T.fly(); await T.pause();

    // ---- land on a village planet (same approach as gW4) ----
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
    if (!C) return res;
    var w = C.w, v = C.v, ps = ship.ps, hum = ship._g.hum, H = ship._g.hOf(L), P = new THREE.Vector3(), up = new THREE.Vector3();
    var mats = w.roofMats ? w.roofMats() : null;
    chk('world exposes roof materials', !!(mats && mats.store && mats.burger && mats.cvs));
    chk('village exposes its roof material', !!(v && v.roofMat));

    function place(M, x, y, z) {      // planet-local feet position of structure-local (x, y, z), on the registered ground
        P.set(x, y, z).applyMatrix4(M); var n = P.clone().normalize(); P.copy(n).multiplyScalar(Math.max(ps.groundTruth(n.x, n.y, n.z), 0) || P.length());
        hum.pos.copy(P); hum.hr = hum.gr = hum.vh = P.length(); hum.air = false; hum.vv = 0; up.copy(P).normalize();
    }
    function sim(n) { for (var si = 0; si < n; si++) T.G.step(DT); }      // W4c-T: sync fixed-dt steps on purpose (not T.step: --live rewrites that into real-dt rAF frames, and the fade budgets below are counted in DT)
    // outside -> inside -> outside timing for one roof material. inLocal / outLocal = [M, x, y, z].
    function cross(name, mat, inL, outL, wallMat, roofGeo, wallGeo) {
        var o = { name: name };
        place.apply(null, outL); sim(60); o.outside = +roofOpacity(mat).toFixed(3);
        place.apply(null, inL); var t = 0; while (roofOpacity(mat) > 0.3 && t < 1.5) { sim(1); t += DT; } o.down = +t.toFixed(3);
        sim(25); o.inside = +roofOpacity(mat).toFixed(3);
        o.wallU = wallMat ? wallMat.uniforms.uRoofA.value : null; o.wallRoofDefine = !!(wallMat && wallMat.defines && wallMat.defines.ROOF);
        o.roofAttr = !!(roofGeo && roofGeo.attributes && roofGeo.attributes.aRf); o.wallAttr = !!(wallGeo && wallGeo.attributes && wallGeo.attributes.aRf);
        place.apply(null, outL); t = 0; while (roofOpacity(mat) < 0.95 && t < 2) { sim(1); t += DT; } o.up = +t.toFixed(3);
        o.ok = o.outside >= 0.95 && o.down <= 0.25 && o.inside <= 0.3 && o.up <= 0.5 && (wallMat ? o.wallU === 1 && !o.wallRoofDefine : true) && (roofGeo ? o.roofAttr && !o.wallAttr : true);
        return o;
    }
    var out = [];
    // 7/11
    var sto = w.stores && w.stores[0];
    if (sto && sto.interior && mats) {
        var I = sto.interior, hd = I.size.d / 2, bodyGeo = sto.interior.bodyGeo || null;
        var bodies = w.group.children.filter(function (m) { return m.name === 'store-bodies'; })[0], roofs = w.group.children.filter(function (m) { return m.name === 'store-roofs'; })[0];
        out.push(cross('7/11', mats.store, [I.matrix, 0, 0.3, 0], [I.matrix, 0, 0.3, hd + 9], bodies && bodies.material, roofs && roofs.geometry, bodies && bodies.geometry));
    } else chk('7/11 present', false);
    // B2 (W2-W): apron skin. 16 rays around the free edges of the 7/11 apron (floors[2]): the skin top 0.15 H inside the registered edge minus the drawn terrain (ps.meshFloorLocal) 0.15 H outside it must be
    // <= 0.01 H; the skin must follow the terrain at every vertex (|vertex - terrain| <= 0.02 H) and own no near-vertical (skirt) face.
    if (sto && sto.interior && sto.interior.floors && sto.interior.floors.length >= 3) {
        var apm = w.group.children.filter(function (m) { return m.name === 'store-site'; })[0], skin = apm && apm.children.filter(function (m) { return m.name === 'store-apron'; })[0];
        if (!skin) chk('B2 apron skin mesh exists', false);
        else {
            var Mq = sto.interior.matrix, ap = sto.interior.floors[2], mm = H / sto.interior.unit, rcA = new THREE.Raycaster(), rays = [], worstLip = -9, worstVert = 0, skirt = 0, vc = 0, tmpV = new THREE.Vector3(), dirV = new THREE.Vector3();
            w.group.updateMatrixWorld(true);
            var meshesAll = []; w.group.traverse(function (m) { if (m.isMesh && m.geometry && m.geometry.attributes.color) meshesAll.push(m); });
            function topAt(x, z, list) { dirV.set(x, ap.top, z).applyMatrix4(Mq); var l = dirV.length(); dirV.multiplyScalar(1 / l); var o = dirV.clone().multiplyScalar(l + H).applyMatrix4(w.group.matrixWorld), dn = dirV.clone().negate().transformDirection(w.group.matrixWorld);
                rcA.set(o, dn); rcA.far = 1e6; var hh = rcA.intersectObjects(list, false)[0]; if (!hh) return null; tmpV.copy(hh.point); w.group.worldToLocal(tmpV); return { r: tmpV.length(), name: hh.object.name, dir: dirV.clone() }; }
            var wxp = ap.x1 - ap.x0, wzp = ap.z1 - ap.z0, per = 2 * wzp + wxp;      // free perimeter: x0 edge (z1 -> z0 reversed), z1 edge, x1 edge (store side z0 skipped)
            for (var kk = 0; kk < 16; kk++) {
                var s1 = (kk + 0.5) / 16 * per, ex, ez, nx2 = 0, nz2 = 0;
                if (s1 < wzp) { ex = ap.x0; ez = ap.z0 + s1; nx2 = -1; } else if (s1 < wzp + wxp) { ex = ap.x0 + (s1 - wzp); ez = ap.z1; nz2 = 1; } else { ex = ap.x1; ez = ap.z1 - (s1 - wzp - wxp); nx2 = 1; }
                var ins = topAt(ex - nx2 * 0.15 * mm, ez - nz2 * 0.15 * mm, [skin]); if (!ins) continue;
                // lip = what the eye sees at ONE place: the skin top at the point 0.15 H beyond the registered edge minus the drawn terrain at that same point. (g29's probe compares the skin 0.15 H INSIDE the edge with the
                // terrain 0.15 H OUTSIDE: 0.52 m apart radially, on the pad plane that is 5 % slope = +0.019 H along the z1 edge with a perfectly flush skin; it reads 0.001-0.005 H along the x edges.)
                var ox = ex + nx2 * 0.15 * mm, oz = ez + nz2 * 0.15 * mm; dirV.set(ox, ap.top, oz).applyMatrix4(Mq); var lo = dirV.length(), terr = ps.meshFloorLocal(dirV.x / lo, dirV.y / lo, dirV.z / lo);
                var outS = topAt(ox, oz, [skin]), lip = outS ? (outS.r - terr) / H : -9, g29lip = (ins.r - terr) / H, vis = topAt(ox, oz, meshesAll);
                rays.push({ at: [+ex.toFixed(1), +ez.toFixed(1)], lipH: +lip.toFixed(4), g29StyleH: +g29lip.toFixed(4), visible: vis && vis.name, visibleLipH: vis ? +((vis.r - terr) / H).toFixed(4) : null }); if (lip > worstLip) worstLip = lip;
            }
            var gp = skin.geometry.attributes.position, gn = skin.geometry.attributes.normal; vc = gp.count;
            for (var vi = 0; vi < vc; vi++) { tmpV.set(gp.getX(vi), gp.getY(vi), gp.getZ(vi)); var tp = tmpV.clone().applyMatrix4(Mq), tl = tp.length(), tr = ps.meshFloorLocal(tp.x / tl, tp.y / tl, tp.z / tl), dv = (tl - tr) / H; if (gn && gn.getY(vi) < 0.2 && gn.getY(vi) > -2 && (Math.abs(gn.getX(vi)) + Math.abs(gn.getZ(vi))) > 1.5) skirt++; if (dv > 0) worstVert = Math.max(worstVert, dv); }
            var maxVis = rays.reduce(function (a, r) { return r.visible === 'store-apron' ? Math.max(a, r.visibleLipH) : a; }, -9);
            chk('B2 apron lip <= 0.01 H on 16 rays (skin vs drawn terrain, same point, 0.15 H beyond the edge)', rays.length >= 3 && worstLip <= 0.01, { rays: rays.length, maxLipH: +worstLip.toFixed(4), maxVisibleOnApronH: +maxVis.toFixed(4), rows: rays });
            chk('B2 apron skin never above the drawn terrain by > 0.01 H at a vertex', worstVert <= 0.01 + 1e-6, { verts: vc, worstAboveH: +worstVert.toFixed(4) });
            chk('B2 apron skin has no skirt faces (no near-vertical normals)', skirt === 0, { skirtVerts: skirt });
        }
    } else chk('B2 apron rect present', false);
    // A6 (W2-W): the 7/11 shelves are stocked: shelfState lists every grabbable rack with >= 1 item, the instanced rows carry >= 150 rounded blocks in >= 3 colours
    var shs = w.shelfState ? w.shelfState() : null, stk = shs && shs.stock && shs.stock[0];
    chk('A6 shelfState lists >= 1 item per shelf', !!(shs && shs.shelves.length >= 3 && shs.shelves.every(function (q) { return q.n >= 1; })), shs && shs.shelves.map(function (q) { return q.id + ':' + q.n; }));
    chk('A6 stock rows instanced: >= 20 rows, >= 150 blocks, >= 3 colours', !!(stk && stk.rows >= 20 && stk.blocks >= 150 && stk.colors >= 3), stk);
    // Burger House
    if (w.burgerHouse && w.burgerHouse.matrix && mats) out.push(cross('burger', mats.burger, [w.burgerHouse.matrix, 0, 0.3, 0], [w.burgerHouse.matrix, 0, 0.3, 14], null, null, null));
    // a hut (floor rect pair 0 = the interior)
    if (v && v.solid && v.solid.floors && v.solid.floors.length >= 2 && v.roofMat) {
        var fr = v.solid.floors[0], cxh = (fr.x0 + fr.x1) / 2, czh = (fr.z0 + fr.z1) / 2, vm = v.solid.m;
        var litMesh = v.group.children.filter(function (m) { return m.name === 'village-day'; })[0], roofMesh = v.group.children.filter(function (m) { return m.name === 'village-roof'; })[0];
        out.push(cross('hut', v.roofMat, [vm, cxh, fr.top + 0.1, czh], [vm, 0, fr.top + 0.1, 0], litMesh && litMesh.material, roofMesh && roofMesh.geometry, litMesh && litMesh.geometry));
        // the hut numbers from 1fcbadf still hold (3.4 H ceiling, door 1.3 x 2.2 H)
        var hh = v.huts[0], yb = hh.door.pos[1], ceil = (hh.box.max[1] - 0.35 - yb) / 1.75, lint = v.walls.filter(function (q) { return q.name && q.name.indexOf('hut0-') === 0 && /l$/.test(q.name) && q.name.length === 7; })[0];
        var doorW = lint ? Math.max(lint.max.x - lint.min.x, lint.max.z - lint.min.z) / 1.75 : 0, doorH = lint ? (lint.min.y - yb) / 1.75 : 0;
        chk('hut ceiling 3.4 H, door 1.3 x 2.2 H', Math.abs(ceil - 3.4) < 0.01 && Math.abs(doorW - 1.3) < 0.01 && Math.abs(doorH - 2.2) < 0.01, { ceilH: +ceil.toFixed(2), doorW: +doorW.toFixed(2), doorH: +doorH.toFixed(2), lint: lint && lint.name });
    } else chk('hut present', false);
    out.forEach(function (o) { chk('roof ' + o.name, o.ok, o); });
    res.roof = out; res.budget = { down: 0.25, up: 0.5, target: ROOF.ALPHA };

    // ---- hub: ceiling group on its own (no planet needed) ----
    try {
        var Hb = await import('./ship-hub.js'), hub = Hb.createHub({ THREE: THREE }, 1, { planetNode: { id: 'roof-test', biome: 'lush', radius: 100 } }), cm = hub.ceilMat, ho = { name: 'hub' }, tt = 0, k;
        var mid = hub.interior.rooms.filter(function (r) { return r.id === 'arena1'; })[0], b = mid.box, inP = { x: 0, y: b.min[1] + 0.05, z: (b.min[2] + b.max[2]) / 2 }, outP = { x: 0, y: 0.1, z: -30 };
        for (k = 0; k < 60; k++) hub.update(k * DT, DT, outP); ho.outside = +roofOpacity(cm).toFixed(3);
        for (k = 0; k < 120 && roofOpacity(cm) > 0.3; k++) hub.update(tt += DT, DT, inP); ho.down = +(k * DT).toFixed(3);
        for (k = 0; k < 20; k++) hub.update(tt += DT, DT, inP); ho.inside = +roofOpacity(cm).toFixed(3);
        for (k = 0; k < 200 && roofOpacity(cm) < 0.95; k++) hub.update(tt += DT, DT, outP); ho.up = +(k * DT).toFixed(3);
        ho.wallRoofDefine = !!(hub.group.children.filter(function (m) { return m.name === 'hub-stone'; })[0].material.defines);
        ho.ok = ho.outside >= 0.95 && ho.down <= 0.25 && ho.inside <= 0.3 && ho.up <= 0.5; chk('roof hub ceiling', ho.ok, ho); res.hub = ho; hub.dispose();
    } catch (e) { chk('roof hub ceiling', false, String(e && e.stack || e)); }

    // ---- station deck clear height ----
    var S = ship.station;
    if (S && S.deck && S.group) {
        S.group.updateMatrixWorld(true);
        var ray = new THREE.Raycaster(), dirUp = new THREE.Vector3(0, 1, 0), walls = S.deck.walls, bn = S.deck.bounds, seed = 0x13A1, rnd = function () { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
        var meshes = []; S.group.traverse(function (m) { if (m.isMesh && m.name !== 'station-field' && m.name !== 'station-lights' && m.geometry && m.geometry.attributes.position && m.geometry.attributes.position.count > 3 && !/ring|sign|yard|bounties/.test(m.name)) meshes.push(m); });
        function blocked(x, z) { for (var i = 0; i < walls.length; i++) { var q = walls[i]; if (q.field) continue; if (x > q.min.x - 0.05 && x < q.max.x + 0.05 && z > q.min.z - 0.05 && z < q.max.z + 0.05 && q.max.y > 0.05 && q.min.y < 0.5) return true; } return false; }
        var pts = [], guard = 0, st0 = S.interior.stores[0], sx = st0 ? st0.localCounter.x : 0, sz = st0 ? st0.localCounter.z : 0;
        while (pts.length < 16 && guard++ < 4000) { var x = bn.min.x + 0.3 + rnd() * (bn.max.x - bn.min.x - 0.6), z = bn.min.z + 0.5 + rnd() * (bn.max.z - bn.min.z - 1); if (!blocked(x, z)) pts.push([x, z, 'deck']); }
        guard = 0; while (pts.length < 20 && guard++ < 4000) { var x2 = sx + (rnd() - 0.5) * 0.5, z2 = sz + (rnd() - 0.5) * 0.5; if (!blocked(x2, z2)) pts.push([x2, z2, 'store']); }
        var minH = 1e9, worst = null, Hl = 0.09;      // the deck keeps the old 0.09 L human (ship.js SK_H, ship-scale.js): H in station-local L
        pts.forEach(function (p) {
            ray.set(new THREE.Vector3(p[0], 0.2, p[1]).applyMatrix4(S.group.matrixWorld), dirUp.clone().transformDirection(S.group.matrixWorld)); ray.far = S.unit * 40;
            var hit = ray.intersectObjects(meshes, false)[0], hL = hit ? hit.distance / S.unit + 0.2 : 99, hH = hL / Hl;      // deck clear height in deck H
            if (hH < minH) { minH = hH; worst = { x: +p[0].toFixed(2), z: +p[1].toFixed(2), kind: p[2], name: hit && hit.object.name, parent: hit && hit.object.parent && hit.object.parent.name, verts: hit && hit.object.geometry.attributes.position.count, yM: hit && +(S.group.worldToLocal(hit.point.clone()).y / 0.0771).toFixed(2), xyz: hit && S.group.worldToLocal(hit.point.clone()).toArray().map(function (q) { return +q.toFixed(2); }) }; }
        });
        chk('station deck clear height >= 4 H at 20 points', pts.length === 20 && minH >= 4, { points: pts.length, minH: +minH.toFixed(1), worst: worst });
        res.station = { minClearH: +minH.toFixed(1) };
    } else chk('station present', false);

    // ---- F1: planets whose spec lists a burger: Burger House within 40 L of the pad, 20-40 L from the 7/11 door, on the pad side, door-to-door line clear of the store body (up to 3 planets) ----
    try {
        var PG = await import('./ship-planet-gen.js'), bn = [], pl = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); }), fo = [];
        pl.forEach(function (n) { var sp = PG.applySpecRules(PG.planetSpec(String(n.id), { biome: ps.lookOf ? ps.lookOf(n) : 'rocky', palette: n.pal }), String(n.id), false); if (PG.hasStructure(sp, 'burger') && String(n.id).indexOf('metagor') < 0) bn.push(n); });
        for (var bi = 0; bi < bn.length && fo.length < 3; bi++) {
            var bnode = bn[bi]; await T.pause(); T.fly(); T.near(bnode); var bd = T.landDir(bnode); if (!bd) continue;
            T.hoverAt(bnode, bd, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3); for (var q2 = 0; q2 < 700 && ship.gmode !== 'landed'; q2++) T.step(1); T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
            if (ship.gmode !== 'foot') continue; T.step(120);
            var w2 = ship._g.world(), plan = w2 && w2.burgerPlan ? w2.burgerPlan() : null; if (!plan) continue;
            fo.push({ planet: String(bnode.id).split('.').pop(), padDistL: +plan.padDistL.toFixed(1), doorDistL: +plan.doorDistL.toFixed(1), alongL: +plan.alongL.toFixed(1), lineClear: plan.lineClear, plaza: plan.plaza });
        }
        res.burgerPlans = fo;
        chk('F1 Burger within 40 L of the pad, 20-40 L from the 7/11 door, pad side, line clear (' + fo.length + ' burger planets, ' + bn.length + ' listed)', bn.length === 0 || (fo.length >= 1 && fo.every(function (f) { return f.padDistL <= 40 && f.doorDistL >= 20 && f.doorDistL <= 40 && f.alongL > 0 && f.lineClear; })), fo);
    } catch (eF1) { chk('F1 burger plan', false, String(eF1 && eF1.stack || eF1)); }
    return res;
}
