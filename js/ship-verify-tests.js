// ship-verify-tests.js — browser scenario B-VERIFY (+ B-A20 numbers): one small assert per shipped-but-unseen feature.
//   const m = await import('./js/ship-verify-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)        (node tools/test-browser.mjs --only verify)
// Result: { pass, a31, a32, a33, a34, a35, a36, a26, c21, a20, ... } one object per clause; a clause that does not apply is { clause: 'not present', why }.
//   A31 trees break + regrow          ps.breakNearestTree / chunkLive / standingTrees; leave the planet and come back: tree count restored
//   A32 near-surface speed table      W alone at 2..40 L over the ground: peak speed vs the Q58 cap curve (ship.js SLOW_L / SLOW_MIN, CRUISE); Space boosts through it
//   A33 Burger House enterable + sit  walk in through the door with W, F on a booth (stool fallback) -> SEAT.on, move key stands up
//   A34 FOV inside the table          camera.fov every frame through flight + landing + walking, ship-fov.js range
//   A35 far globe                     hi-res displaced globe on inside 3 R at the tier's segment count, off beyond 3.25 R (base geometry back)
//   A36 structures do not drift       stand 600 frames in a 7/11 and a hut: feet in the structure frame move < 0.01 H, world distance to the structure constant
//   A26 galaxy colours after exit     every planet uniform / fog / exposure snapshot before enter == after a full flight + landing + night + exit
//   C21 touch / photo / board / music each constructs / toggles without a console error
//   A20 (measure only)                ship, human, hut door, 7/11 door, Burger door in H (human height in the world)
import { makeHarness } from './ship-planet-tests.js';

var DT = 0.016;
// W4c-T: fixed-dt sync steps on purpose (every clause here counts frames x 0.016 s: speeds, cruise windows, chunk lifetimes). --live rewrites T.step into real-dt rAF frames, which under load changes what 190 frames mean; draw skipped inside (runtime flag, as --soak).
function sstep(n) { var nr = window.EMGOR_NORENDER; window.EMGOR_NORENDER = 1; try { for (var i = 0; i < n; i++) window.EMGOR_GALAXY.step(DT); } finally { window.EMGOR_NORENDER = nr; } }
var CRUISE = 4, SLOW_L = 25, SLOW_MIN = 0.35;      // ship.js:37 / :56 (Q58). Mirrored here on purpose: a change to the table must show up as a failing check.
function slowCap(altL) { var s = altL / SLOW_L; s = s < 0 ? 0 : s > 1 ? 1 : s; return CRUISE * (SLOW_MIN + (1 - SLOW_MIN) * s * s * (3 - 2 * s)); }

export async function run(engine, ship, opts) {
    var T = makeHarness(engine, ship, opts || {}), THREE = engine.THREE, res = { pass: true }, errs = [];
    var onErr = function (e) { errs.push(String(e && (e.message || e.reason) || e).slice(0, 160)); };
    window.addEventListener('error', onErr); window.addEventListener('unhandledrejection', onErr);
    var ce = console.error; console.error = function () { errs.push('console.error: ' + Array.prototype.map.call(arguments, String).join(' ').slice(0, 160)); return ce.apply(console, arguments); };
    function set(name, ok, info) { var o = info && typeof info === 'object' ? info : { info: info }; o.ok = !!ok; res[name] = o; if (!ok) res.pass = false; }
    function absent(name, why) { res[name] = { clause: 'not present', why: why }; }
    async function guard(name, fn) { try { await fn(); } catch (e) { set(name, false, { error: String(e && e.stack || e).slice(0, 400) }); } }
    function fixed(v, n) { return +(+v).toFixed(n === undefined ? 3 : n); }
    var cam = engine.camera;

    // A26 snapshot first: before the player ever enters
    function galaxySnap() {
        var r = engine.renderer, sc = engine.scene, o = { exp: r.toneMappingExposure, fog: sc.fog ? { c: sc.fog.color ? sc.fog.color.getHex() : null, d: sc.fog.density } : null, bloom: engine.bloom ? { on: engine.bloom.on, scale: engine.bloom.scale } : null, nodes: {} };
        (engine.drawOrder || []).forEach(function (n) {
            var u = n.mesh && n.mesh.material && n.mesh.material.uniforms, rec = { mv: n.mesh ? n.mesh.visible : null, av: n.anchor ? n.anchor.visible : null, uni: {} };
            if (u) for (var k in u) { if (/time|Time|^uR$|^uSeed|uRel|uSun|uLight|uCam|uPos/.test(k)) continue; var v = u[k].value; if (typeof v === 'number' && isFinite(v)) rec.uni[k] = v; else if (v && v.isColor) rec.uni[k] = v.getHex(); }
            o.nodes[String(n.id)] = rec;
        });
        return o;
    }
    var snap0 = galaxySnap(), stateAtStart = ship.state;

    try {
        await T.setup(); T.endGrace(); T.clearSpace(); T.fly(); await T.pause();
        var L = T.L(), H = ship._g.hOf(L), nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
        nodes.sort(function (a, b) { return (/metagor$/.test(a.id) ? -1 : 0) - (/metagor$/.test(b.id) ? -1 : 0); });
        res.env = { planets: nodes.length, L: fixed(L, 4), H: fixed(H, 4), stateAtStart: stateAtStart };
        if (!nodes.length) { set('setup', false, 'no reachable planet'); throw new Error('no planet'); }
        var P0 = nodes[0], ps = ship.ps;

        // a world direction where no other body is within 3.5 of its own radii at any of the given ratios (their globes / frames must not take over)
        function clearScore(node, ratios) { var d = clearDir(node, ratios), all = T.planets(), min = 1e9; T.ship.dbg.syncPlanet(node); ratios.forEach(function (r) { var wpt = d.clone().multiplyScalar(node.mesh.scale.x * r).add(node.anchor.position); all.forEach(function (m) { if (m !== node) min = Math.min(min, wpt.distanceTo(m.anchor.position) / m.mesh.scale.x); }); }); return { d: d, min: min }; }
        function clearDir(node, ratios) {
            var all = T.planets(), best = null, bs = -1;
            for (var k = 0; k < 300; k++) {
                var dd = T.rdir(), min = 1e9; T.ship.dbg.syncPlanet(node);
                ratios.forEach(function (r) { var wpt = dd.clone().multiplyScalar(node.mesh.scale.x * r).add(node.anchor.position); all.forEach(function (m) { if (m !== node) min = Math.min(min, wpt.distanceTo(m.anchor.position) / m.mesh.scale.x); }); });
                if (min > bs) { bs = min; best = dd; } if (min > 6) break;
            }
            return best;
        }
        // ---------------- A35 far globe ----------------
        await guard('a35', async function () {
            var PN = null, cs = null, dNear = null, bestS = -1, cF, cN;
            for (var ci = 0; ci < nodes.length && ci < 16; ci++) { cF = clearScore(nodes[ci], [3.6, 6]); cN = clearScore(nodes[ci], [2.8]); var sc = Math.min(cF.min, cN.min); if (sc > bestS) { bestS = sc; PN = nodes[ci]; cs = { d: cF.d, min: sc }; dNear = cN.d; } if (sc > 5) break; }
            var d = cs.d, trisOf = function (g) { return g.index ? g.index.count / 3 : g.attributes.position.count / 3; };
            T.fly(); T.place(PN, 6, d, 0); sstep(20);
            var act6 = ps.active ? String(ps.active.id).split('.').pop() : null, r6 = T.ratio(PN), far = ps.globeInfo(), farGeo = PN.mesh.geometry, farTris = trisOf(farGeo), farActive = ps.active === PN;
            T.place(PN, 2.8, dNear, 0); sstep(40);
            var near = ps.globeInfo(), q = ps.quality | 0, want = q >= 3 ? 192 : q === 2 ? 128 : q === 1 ? 96 : 0, nearGeo = PN.mesh.geometry, nearTris = trisOf(nearGeo);
            T.place(PN, 3.6, d, 0); sstep(40); var back = ps.globeInfo(), backGeo = PN.mesh.geometry, backTris = trisOf(backGeo);
            var ok = !far.on && !farActive && farTris < 8000 && (want === 0 ? !near.on : (near.on && near.seg === want && nearTris > 5 * farTris)) && !back.on && backTris < 8000 && backGeo !== nearGeo;
            var gp = backGeo.parameters || {}, segs = gp.widthSegments || Math.sqrt(backTris / 2), aR = Math.asin(1 / 3.6), rPx = 0.5 * (engine.renderer.domElement.height || 720) * Math.tan(aR) / Math.tan(cam.fov * Math.PI / 360), sagPx = rPx * (1 - Math.cos(Math.PI / segs));
            ok = ok && sagPx < 4;
            set('a35', ok, { planet: String(PN.id).split('.').pop(), baseGeo: backGeo.type + ' ' + (gp.widthSegments || '?') + 'x' + (gp.heightSegments || '?'), silhouetteSagPxAt3_6R: fixed(sagPx, 2), clearance: fixed(cs.min, 1), activeAt6R: act6, ratioAt6R: fixed(r6, 2), ratioAt3_6R: fixed(T.ratio(PN), 2), activeAt3_6R: ps.active === PN, tier: q, wantSeg: want, far6R: { on: far.on, meshTris: farTris }, near2_8R: { on: near.on, seg: near.seg, globeTris: near.tris, meshTris: nearTris }, out3_6R: { on: back.on, meshTris: backTris } });
        });

        // ---------------- A32 near-surface speed table ----------------
        await guard('a32', async function () {
            T.fly(); var d = T.landDir(P0), rows = [], bad = [], prev = 0, boostPeak = 0, row, i, s, a, cap;
            [2, 5, 12, 25, 40].forEach(function (altL) { rows.push({ altL: altL }); });
            for (var ri = 0; ri < rows.length; ri++) {
                row = rows[ri]; T.clearKeys(); T.hoverAt(P0, d, row.altL); sstep(30); T.kd('KeyW'); var peak = 0, worst = 0, altMax = 0, altMin = 1e9;
                for (i = 0; i < 190; i++) {      // ~3 s
                    sstep(1); s = ship.dbg.vel.length(); a = ship.lf.alt / L; peak = Math.max(peak, s); altMax = Math.max(altMax, a); altMin = Math.min(altMin, a);
                    cap = slowCap(a); if (ship.lf.cap && s > worst * 0 + cap * 1.06 + 0.02) worst = Math.max(worst, s / cap);
                }
                T.ku('KeyW'); row.peak = fixed(peak, 2); row.capAtStart = fixed(slowCap(row.altL), 2); row.capAtEnd = fixed(slowCap(altMax), 2); row.altEndL = fixed(altMax, 1); row.overCap = worst ? fixed(worst, 2) : 0;
                if (!ship.lf.cap) bad.push('lf.cap off at ' + row.altL);
                if (worst) bad.push('over the cap at ' + row.altL + ' L (x' + worst.toFixed(2) + ')');
                if (peak < prev * 0.9) bad.push('not monotone at ' + row.altL + ' L'); prev = Math.max(prev, peak);
            }
            // Space boosts through the slow zone (the spec: "Space to boost off")
            T.clearKeys(); T.hoverAt(P0, d, 2); sstep(30); T.kd('KeyW'); T.kd('Space');
            for (i = 0; i < 190; i++) { sstep(1); boostPeak = Math.max(boostPeak, ship.dbg.vel.length()); }
            T.ku('Space'); T.ku('KeyW'); T.clearKeys();
            var lowPeak = rows[0].peak, hiPeak = rows[rows.length - 1].peak;
            if (!(lowPeak < 0.6 * hiPeak)) bad.push('2 L peak ' + lowPeak + ' not < 0.6 x 40 L peak ' + hiPeak);
            if (!(hiPeak > 0.85 * CRUISE)) bad.push('40 L peak ' + hiPeak + ' under 0.85 cruise');
            if (!(boostPeak > 2 * lowPeak)) bad.push('Space boost at 2 L ' + fixed(boostPeak, 2) + ' not > 2 x ' + lowPeak);
            set('a32', !bad.length, { table: rows, boostPeakAt2L: fixed(boostPeak, 2), bad: bad });
        });

        // ---------------- A31 trees break + regrow ----------------
        await guard('a31', async function () {
            var pick = null, base = 0, dir = null, tbStart = 0;      // every break before the hook call below is a real treeStep hit (a32's low flights, the hover)
            for (var ni = 0; ni < nodes.length && ni < 5 && !pick; ni++) {
                var nd = nodes[ni]; T.fly(); T.near(nd); var d = T.landDir(nd); if (!d) continue;
                T.hoverAt(nd, d, 14); sstep(90); base = ps.standingTrees();
                if (ps.info().flora > 0 && base > 0) { pick = nd; dir = d; }
            }
            if (!pick) { absent('a31', 'no flora on the first 5 reachable planets'); return; }
            var N0 = base, b0 = ps.brokenCount(), tb0 = ps.treeBreaks, hit = ps.breakNearestTree(ship.shipRoot.position, 400), tb1 = ps.treeBreaks, chunks = ps.chunkLive(), bk1 = ps.brokenCount(), N1 = ps.standingTrees();
            sstep(70); var chunks1s = ps.chunkLive(); sstep(250); var chunks5s = ps.chunkLive(), bk5 = ps.brokenCount();      // 1 s .. 5.3 s: chunk life 3 s; the tree stays gone while you are on the planet
            T.fly(); T.place(pick, 6, clearDir(pick, [6, 1.45]), 0); sstep(30); var left = ps.active !== pick, bkLeft = ps.brokenCount();
            T.near(pick); T.hoverAt(pick, dir, 14); sstep(90); var N3 = ps.standingTrees(), b3 = ps.brokenCount();
            var ok = hit && tb1 === tb0 + 1 && bk1 === b0 + 1 && N1 <= N0 && chunks >= 4 && chunks <= 6 && chunks5s === 0 && bk5 >= bk1 && left && bkLeft === 0 && b3 === 0 && N3 > 0;
            set('a31', ok, { planet: String(pick.id).split('.').pop(), trees: N0, afterBreak: N1, brokenCount: [b0, bk1, bk5, bkLeft, b3], chunksAtBreak: chunks, chunksAt1s: chunks1s, chunksAt5s: chunks5s, leftPlanet: left, afterReturn: N3, treeBreaks: [tb0, tb1] });
            // informational: a real fly-through (treeStep) at 0.8 L over the ground, cruise 5 s
            try { T.clearKeys(); T.hoverAt(pick, dir, 0.8); sstep(20); var tb = ps.treeBreaks; T.kd('KeyW'); sstep(420); T.ku('KeyW'); res.a31.flyThroughBroke = ps.treeBreaks - tb; res.a31.realHits = (tb0 - tbStart) + res.a31.flyThroughBroke; if (!(res.a31.realHits >= 1)) { res.a31.ok = false; res.pass = false; } } catch (e) { /* informational */ }
        });

        // ---------------- A34 FOV table over flight + land + walk; A33 / A36 / A20 on the landing ----------------
        var land = null, orderG = [];
        async function landFoot(node, wantVillage) {
            await T.pause(); T.fly(); T.near(node); var d = T.landDir(node); if (!d) return null;
            T.hoverAt(node, d, 2); sstep(40); T.kd('KeyZ'); T.ku('KeyZ'); sstep(3);
            for (var k = 0; k < 700 && ship.gmode !== 'landed'; k++) sstep(1);
            sstep(180); T.kd('KeyZ'); T.ku('KeyZ'); sstep(8); if (ship.gmode !== 'foot') return null;
            sstep(120); var vOk = false; try { vOk = !!ship.village.make(); } catch (e) { vOk = false; } if (wantVillage && !vOk) return null;
            sstep(200); return { node: node, w: ship._g.world(), v: vOk ? ship.village.v : null };
        }
        await guard('a34', async function () {
            var FV = await import('./ship-fov.js'), base = 42, lo = Math.min(base, FV.FOV_FOOT) - 0.5, hi = Math.max(FV.FOV_FLY_CAP, FV.FOV_FOOT + FV.FOV_INDOOR_ADD) + 0.5, n = 0, out = 0, mn = 1e9, mx = -1e9, mode = {};
            function fr(k) { for (var i = 0; i < k; i++) { sstep(1); var f = cam.fov; n++; if (f < mn) mn = f; if (f > mx) mx = f; if (!(f >= lo && f <= hi)) out++; } }
            // Burger planet first (spec lists it), else first village planet. dbg.planetSpec needs the planet active.
            var order = orderG, i;
            var PG = await import('./ship-planet-gen.js');
            for (i = 0; i < nodes.length; i++) { var spc = null; try { spc = PG.applySpecRules(PG.planetSpec(String(nodes[i].id), { biome: ps.lookOf(nodes[i]), palette: nodes[i].pal }), String(nodes[i].id), /metagor$/.test(nodes[i].id)); } catch (e) { spc = null; } var sl = spc && spc.structures || []; order.push({ n: nodes[i], burger: sl.indexOf('burger') >= 0, village: sl.indexOf('village') >= 0 }); }
            order.sort(function (a, b) { return (b.burger && b.village ? 2 : b.burger ? 1.5 : b.village ? 1 : 0) - (a.burger && a.village ? 2 : a.burger ? 1.5 : a.village ? 1 : 0); });
            res.env.burgerPlanets = order.filter(function (o) { return o.burger; }).map(function (o) { return String(o.n.id).split('.').pop(); });
            T.clearKeys(); fr(60); var flyF = cam.fov;
            for (i = 0; i < order.length && i < 4 && !land; i++) {
                var node = order[i].n; await T.pause(); T.fly(); T.near(node); var d = T.landDir(node); if (!d) continue;
                T.hoverAt(node, d, 2); fr(40); T.kd('KeyZ'); T.ku('KeyZ'); fr(3);
                for (var k = 0; k < 700 && ship.gmode !== 'landed'; k++) fr(1);
                fr(180); T.kd('KeyZ'); T.ku('KeyZ'); fr(8);
                if (ship.gmode !== 'foot') continue;
                fr(120); var vOk = false; try { vOk = !!ship.village.make(); } catch (e) { vOk = false; }
                fr(200); land = { node: node, w: ship._g.world(), v: vOk ? ship.village.v : null, burgerSpec: order[i].burger };
            }
            if (!land) { set('a34', false, 'could not land on foot'); return; }
            mode.landedFov = fixed(cam.fov, 2);
            T.kd('KeyW'); fr(120); T.ku('KeyW'); fr(90); var footFov = cam.fov; T.kd('Space'); fr(30); T.ku('Space'); fr(120);
            var ok = out === 0 && Math.abs(footFov - FV.FOV_FOOT) <= 1.5 && flyF >= base - 0.5 && flyF <= FV.FOV_FLY_CAP + 0.5;
            set('a34', ok, { frames: n, outside: out, min: fixed(mn, 2), max: fixed(mx, 2), range: [lo + 0.5, hi - 0.5], flyFov: fixed(flyF, 2), footSettled: fixed(footFov, 2), landedFov: mode.landedFov, planet: String(land.node.id).split('.').pop() });
        });

        if (land) {
            var w = land.w, v = land.v, hum = ship._g.hum, up = new THREE.Vector3(), Pt = new THREE.Vector3(), Wp = new THREE.Vector3(), Wp2 = new THREE.Vector3();
            var place = function (M, x, y, z) {      // planet-local feet position of structure-local (x, y, z) on the registered ground
                Pt.set(x, y, z).applyMatrix4(M); var n = Pt.clone().normalize(); Pt.copy(n).multiplyScalar(Math.max(ps.groundTruth(n.x, n.y, n.z), 0) || Pt.length());
                hum.pos.copy(Pt); hum.hr = hum.gr = hum.vh = Pt.length(); hum.air = false; hum.vv = 0; up.copy(Pt).normalize();
            };
            var face = function (dirL) { var u = hum.pos.clone().normalize(), dd = dirL.clone(); dd.addScaledVector(u, -dd.dot(u)); if (dd.lengthSq() > 1e-14) { dd.normalize(); hum.hf.copy(dd); hum.face.copy(dd); } };
            var wdist = function (M) { T.localToWorld(land.node, hum.pos, Wp); Wp2.set(0, 0, 0).applyMatrix4(M); T.localToWorld(land.node, Wp2, Wp2); return Wp.distanceTo(Wp2); };
            var lintelH = function (boxes, M, floorTop, re) {      // door clear height in world units: lintel underside above the floor, measured through the structure matrix
                var best = null; (boxes || []).forEach(function (b) { if (b.name && (re || /lintel/i).test(b.name) && b.min && (!best || b.min.y < best.min.y)) best = b; }); if (!best) return null;
                var a = new THREE.Vector3(0, floorTop, 0).applyMatrix4(M), c = new THREE.Vector3(0, best.min.y, 0).applyMatrix4(M); return { h: a.distanceTo(c), name: best.name };
            };

            // ---------------- A33 Burger House ----------------
            await guard('a33', async function () {
                var bh = w.burgerHouse; if (!bh || !bh.matrix) { absent('a33', 'no Burger House on ' + String(land.node.id).split('.').pop() + ' (spec burger=' + land.burgerSpec + '; burger planets ' + JSON.stringify(res.env.burgerPlanets) + ')'); return; }
                var M = bh.matrix, inv = new THREE.Matrix4(), q = new THREE.Vector3(), foot = await import('./ship-foot.js'), SEAT = foot.SEAT, WX = 4.5, WZ = 3.5, DOORX = 2.6;
                function loc() { inv.copy(M).invert(); return q.copy(hum.pos).applyMatrix4(inv); }
                // enter on foot with W only: 5 m in front of the door, then waypoints door -> inside the door -> past the booths -> the counter lane (structure metres). Facing is re-aimed every frame.
                var wp = [[DOORX, WZ + 0.2], [DOORX, WZ - 0.9], [0.9, 2.4], [0.2, 0.6]], reached = [], stall = 0, zMin = 1e9, tgt = new THREE.Vector3(), z0, lz;
                place(M, DOORX, 0.3, WZ + 5); sstep(30); hum.pitch = 0.1; z0 = loc().z;
                for (var wi = 0; wi < wp.length; wi++) {
                    var ok1 = false; T.kd('KeyW');
                    for (var i = 0; i < 300; i++) {
                        var lq = loc(), dx = wp[wi][0] - lq.x, dz = wp[wi][1] - lq.z; if (Math.hypot(dx, dz) < 0.45) { ok1 = true; break; }
                        tgt.set(dx, 0, dz).normalize().transformDirection(M); face(tgt); var zb = lq.z; sstep(1); lz = loc().z; zMin = Math.min(zMin, lz); if (Math.abs(lz - zb) < 1e-5 && Math.abs(loc().x - lq.x) < 1e-5) stall++;
                    }
                    T.ku('KeyW'); reached.push(ok1); if (!ok1) break;
                }
                sstep(20); var inside = loc(), entered = reached.length === wp.length && reached.every(Boolean);
                // sit: booth bench seat first, stool as fallback
                var attempts = [], tries = [['booth', 1.55, 0.4], ['booth-x', 1.5, -0.3],  ['stool', 0.05 + 0.9, -2.4 + 0.2]], seat = null, prompt = '', sitOn = false, stoodUp = false;
                for (var ti = 0; ti < tries.length && !sitOn; ti++) {
                    place(M, tries[ti][1], 0.3, tries[ti][2]); sstep(25); var ia = w.interactNear(hum.pos);
                    if (!(ia && ia.kind === 'sit')) continue;
                    prompt = ia.label; var ftk = ''; try { ftk = ship.footTarget().kind; } catch (e) { /* ignore */ } T.kd('KeyF'); T.ku('KeyF'); sstep(40); sitOn = !!SEAT.on; attempts.push({ at: tries[ti][0], kind: ia.kind, on: sitOn, k: fixed(SEAT.k, 2), footTargetBeforeF: ftk });
                    if (sitOn) { seat = tries[ti][0]; var p1 = hum.pos.clone(); sstep(60); var held = hum.pos.distanceTo(p1) < 0.01 * H; sitOn = held && SEAT.k > 0.9;
                        T.kd('KeyW'); sstep(30); T.ku('KeyW'); sstep(20); stoodUp = !SEAT.on; }
                }
                var clerk = !!(bh.clerk && bh.menu && bh.menu.length);
                set('a33', entered && sitOn && stoodUp && clerk, { entered: entered, local: [fixed(inside.x, 2), fixed(inside.z, 2)], zStart: fixed(z0, 2), zMin: fixed(zMin, 2), waypointsReached: reached.filter(Boolean).length + '/' + wp.length, stallFrames: stall, seat: seat, attempts: attempts, prompt: prompt, sat: sitOn, stoodUp: stoodUp, menu: clerk ? bh.menu.length : 0 });
                // A20: Burger door height in H
                var ld = lintelH(bh.walls, M, bh.floors && bh.floors[0] ? bh.floors[0].top : 0.2); res.a20 = res.a20 || {}; res.a20.burgerDoor_H = ld ? fixed(ld.h / H, 3) : null; res.a20.burgerDoorBox = ld && ld.name; res.a20.burgerNames = (bh.walls || []).map(function (b) { return b.name; }).filter(Boolean).slice(0, 14).join(',');
            });

            // the Burger planet may have no village: A36 (hut) and A20 (hut door) land on the first planet with a 7/11 + village
            if (!land.v) {
                var vn = orderG.filter(function (o) { return o.village; }).map(function (o) { return o.n; }), l2 = null;
                for (var vi = 0; vi < vn.length && vi < 3 && !l2; vi++) { try { l2 = await landFoot(vn[vi], true); } catch (e) { l2 = null; } }
                if (l2) { land = l2; w = land.w; v = land.v; res.env.secondLanding = String(land.node.id).split('.').pop(); } else res.env.secondLanding = 'none';
            }
            // ---------------- A36 structures do not drift underfoot ----------------
            await guard('a36', async function () {
                var sto = w.stores && w.stores[0], I = sto && sto.interior, rows = [], bad = [];
                function stand(name, M, x, y, z) {
                    place(M, x, y, z); sstep(80); var inv = new THREE.Matrix4().copy(M).invert(), l0 = hum.pos.clone().applyMatrix4(inv), d0 = wdist(M), dm = 0, wm = 0, gm = 0, g0 = hum.hr, maxAir = 0;
                    for (var i = 0; i < 600; i++) { sstep(1); var l = hum.pos.clone().applyMatrix4(inv); dm = Math.max(dm, l.distanceTo(l0)); wm = Math.max(wm, Math.abs(wdist(M) - d0)); gm = Math.max(gm, Math.abs(hum.hr - g0)); if (hum.air) maxAir++; }
                    var m = M.elements, unit = Math.hypot(m[0], m[1], m[2]) || 1; dm *= 1; var r = { name: name, localDrift_H: fixed(dm / H, 4), worldDistDrift_H: fixed(wm / H, 4), radialDrift_H: fixed(gm / H, 4), airFrames: maxAir };
                    rows.push(r); if (!(dm < 0.01 * H) || !(wm < 0.01 * H) || !(gm < 0.01 * H) || maxAir > 0) bad.push(name);
                }
                if (I && I.matrix) { var hd = I.size.d / 2; stand('7/11', I.matrix, 0, 0.3, hd - 4); } else absent('a36', 'no 7/11 interior');
                if (v && v.solid && v.huts && v.huts.length) { var hut = v.huts[0], c = hut.center, cw = new THREE.Vector3(); v.toParent(new THREE.Vector3(c[0], 0.3, c[1]), cw); var pn = cw.clone().normalize(); hum.pos.copy(pn.multiplyScalar(Math.max(ps.groundTruth(pn.x, pn.y, pn.z), 0) || cw.length())); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = false; hum.vv = 0; sstep(80);
                    var l0 = hum.pos.clone(), r0 = hum.hr, ma = 0, md = 0; for (var i = 0; i < 600; i++) { sstep(1); md = Math.max(md, hum.pos.distanceTo(l0)); if (hum.air) ma++; }
                    rows.push({ name: 'hut', localDrift_H: fixed(md / H, 4), airFrames: ma }); if (!(md < 0.01 * H) || ma) bad.push('hut'); }
                if (rows.length) set('a36', !bad.length, { rows: rows, bad: bad, frames: 600 });
            });

            // ---------------- A20 numbers ----------------
            await guard('a20', async function () {
                var a20 = res.a20 = res.a20 || {}, sto = w.stores && w.stores[0], I = sto && sto.interior, box = new THREE.Box3(), sz = new THREE.Vector3();
                function boxOf(o) { var bb = new THREE.Box3(); box.makeEmpty(); o.updateMatrixWorld(true); o.traverse(function (m) { if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh || !m.visible || !m.geometry) return; if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); if (m.geometry.boundingBox) box.union(bb.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld)); }); return box.getSize(sz.set(0, 0, 0)).clone(); }
                var s = boxOf(ship.shipRoot), hb = null;
                a20.H_world = fixed(H, 4); a20.L_world = fixed(L, 4); a20.L_over_H = fixed(L / H, 3);
                a20.shipBox_H = [fixed(s.x / H, 2), fixed(s.y / H, 2), fixed(s.z / H, 2)]; a20.shipLongest_H = fixed(Math.max(s.x, s.y, s.z) / H, 2); a20.shipHeight_H = fixed(s.y / H, 2);
                if (hb) a20.humanBox_H = [fixed(hb.x / H, 2), fixed(hb.y / H, 2), fixed(hb.z / H, 2)];
                if (I && I.matrix) { var f0 = I.floors && I.floors[0] ? I.floors[0].top : I.floorY; var ld = lintelH([].concat(I.walls || [], I.aisles || []), I.matrix, f0); a20.sevenDoor_H = ld ? fixed(ld.h / H, 3) : null; a20.sevenDoorBox = ld && ld.name; var hh = new THREE.Vector3(0, f0, 0).applyMatrix4(I.matrix).distanceTo(new THREE.Vector3(0, f0 + I.size.h, 0).applyMatrix4(I.matrix)); a20.sevenCeiling_H = fixed(hh / H, 3); a20.sevenFootprint_H = [fixed(I.size.w * (Math.hypot(I.matrix.elements[0], I.matrix.elements[1], I.matrix.elements[2])) / H, 2), fixed(I.size.d * (Math.hypot(I.matrix.elements[0], I.matrix.elements[1], I.matrix.elements[2])) / H, 2)]; }
                if (v && v.huts && v.huts.length && v.solid) {
                    var hut = v.huts[0], lint = (hut.walls || []).filter(function (b) { return b.name && /l$/.test(b.name) && b.min; }).sort(function (a, b) { return a.min.y - b.min.y; })[0], fl = v.solid.floors && v.solid.floors[0] ? v.solid.floors[0].top : 0;
                    if (lint) { var a = new THREE.Vector3(0, fl, 0).applyMatrix4(v.solid.m), c2 = new THREE.Vector3(0, lint.min.y, 0).applyMatrix4(v.solid.m); a20.hutDoor_H = fixed(a.distanceTo(c2) / H, 3); a20.hutDoorBox = lint.name; }
                    var bx = hut.box, g = function (p, i) { return p && p.length ? p[i] : (p ? p[['x', 'y', 'z'][i]] : 0); }; if (bx && bx.min && bx.max) { var m0 = v.solid.m.elements, sc = Math.hypot(m0[0], m0[1], m0[2]) || 1; a20.hutFootprint_H = [fixed((g(bx.max, 0) - g(bx.min, 0)) * sc / H, 2), fixed((g(bx.max, 2) - g(bx.min, 2)) * sc / H, 2)]; a20.hutHeight_H = fixed((g(bx.max, 1) - g(bx.min, 1)) * sc / H, 2); }
                }
                set('a20', !!(a20.shipLongest_H > 0 && a20.H_world > 0), a20);
            });
        } else { absent('a33', 'could not land on foot'); absent('a36', 'could not land on foot'); }
        T.fly(); await T.pause();

        // ---------------- C21 touch / photo / board / music ----------------
        await guard('c21', async function () {
            var e0 = errs.length, out = { touch: null, photo: null, board: null, music: null, volume: null };
            // touch: construct the overlay with a stub host, poke its API, dispose
            try {
                var TM = await import('./ship-touch.js'), calls = { key: 0, mouse: 0, look: 0, thr: 0 };
                var tc = TM.createTouch({ surface: engine.renderer.domElement, active: function () { return true; }, key: function () { calls.key++; }, mouse: function () { calls.mouse++; }, look: function () { calls.look++; }, throttle: function () { calls.thr++; } });
                var cv = document.querySelector('canvas[style*="z-index:40"], canvas[style*="z-index: 40"]');
                out.touch = { api: tc ? Object.keys(tc).join(',') : null, overlayCanvas: !!cv, pure: TM.padLayout(960, 540).length };
                if (tc && typeof tc.destroy === 'function') tc.destroy(); else if (tc && typeof tc.dispose === 'function') tc.dispose();
                if (cv && cv.parentNode) cv.parentNode.removeChild(cv);
            } catch (e) { out.touch = { error: String(e).slice(0, 120) }; }
            // photo: P on / P off through the real key path while piloting
            try {
                T.fly(); T.clearSpace(); sstep(10); var b0 = document.body.classList.contains('sh-photo'); T.kd('KeyP'); T.ku('KeyP'); sstep(3); var on = document.body.classList.contains('sh-photo');
                T.kd('BracketRight'); T.ku('BracketRight'); sstep(3); var fovOn = cam.fov; T.kd('KeyP'); T.ku('KeyP'); sstep(3); var off = document.body.classList.contains('sh-photo');
                out.photo = { before: b0, on: on, off: off, fovInPhoto: fixed(fovOn, 1), toast: !!document.querySelector('.sh-ph') };
            } catch (e) { out.photo = { error: String(e).slice(0, 120) }; }
            // board: the static page is served, and its scripts run to completion in an iframe without an error
            try {
                var br = await fetch('nomansgor/board.html', { cache: 'no-store' }), bt = await br.text();
                var fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;left:-9999px;width:800px;height:600px'; var ferr = [];
                fr.src = 'nomansgor/board.html'; document.body.appendChild(fr);
                var cd = null, t0 = performance.now(); while (performance.now() - t0 < 6000) { await new Promise(function (r) { setTimeout(r, 100); }); try { cd = fr.contentDocument; if (cd && cd.title && cd.body && cd.body.textContent.length > 50) { if (!fr._w) { fr._w = 1; try { fr.contentWindow.addEventListener('error', function (e) { ferr.push(String(e.message)); }); } catch (x) { /* ignore */ } } if (performance.now() - t0 > 2500) break; } } catch (x) { cd = null; } }
                out.board = { status: br.status, bytes: bt.length, hasScript: /<script/.test(bt), loaded: !!(cd && cd.title), title: cd ? cd.title : '', bodyChars: cd && cd.body ? cd.body.textContent.length : 0, errors: ferr.length };
                document.body.removeChild(fr);
            } catch (e) { out.board = { error: String(e).slice(0, 120) }; }
            // music: the scheduler + audio nodes on a real AudioContext; and the /volume command through the ship
            try {
                var MM = await import('./ship-music.js'), AC = window.AudioContext || window.webkitAudioContext, ctx = new AC(), bus = ctx.createGain(); bus.connect(ctx.destination);
                var mu = MM.createMusic({ graph: function () { return { ctx: ctx, bus: bus }; } });
                mu.update(0.05, { biome: 'lush', band: 'surface', night: 0.2, danger: 0, depth: 0, speed: 0, wind: 0.4, seed: 7, mute: false });
                for (var i = 0; i < 400; i++) mu.update(0.1, { biome: 'lush', band: 'surface', night: 0.2, danger: i > 200 ? 1 : 0, depth: 0, speed: 0, wind: 0.4, seed: 7, mute: false });
                mu.update(0.1, { mute: true, seed: 7 }); for (i = 0; i < 12; i++) mu.update(0.1, { mute: true, seed: 7 });
                out.music = { ctx: ctx.state, chord: MM.chordAt('lush', 0), nodesBuilt: true }; try { ctx.close(); } catch (x) { /* ignore */ }
                var vr = ship.cmd('/volume 3'); var vr2 = ship.cmd('/volume 6'); out.volume = { returned: String(vr).slice(0, 40), restored: String(vr2).slice(0, 40) };
            } catch (e) { out.music = { error: String(e).slice(0, 120) }; }
            var okT = out.touch && !out.touch.error && out.touch.overlayCanvas, okP = !!(out.photo && !out.photo.error && out.photo.on === true && out.photo.off === false);
            var okB = !!(out.board && !out.board.error && out.board.status === 200 && out.board.loaded && out.board.bodyChars > 50 && out.board.errors === 0), okM = out.music && !out.music.error && !(out.volume && out.volume.error);
            set('c21', !!(okT && okP && okB && okM) && errs.length === e0, { touch: out.touch, photo: out.photo, board: out.board, music: out.music, volume: out.volume, newConsoleErrors: errs.slice(e0) });
        });

        // ---------------- A26 galaxy colours after exit (last: it leaves the game) ----------------
        await guard('a26', async function () {
            T.fly(); var node = nodes[0]; T.near(node); var d = T.landDir(node); T.hoverAt(node, d, 2); sstep(30); ship.ps.sunElev = -0.6; sstep(60);      // night, at the surface
            var inGame = galaxySnap(); ship.exit();
            for (var i = 0; i < 900 && ship.state !== 'away'; i++) { sstep(1); if (i % 60 === 0) await T.pause(); }
            sstep(30); try { ship.ps.sunElev = null; } catch (e) { /* ignore */ }
            await new Promise(function (r) { setTimeout(r, 900); }); sstep(10);      // galaxy3d.js:2273 drops the landed look (AgX + night exposure) 600 ms of WALL clock after the last setLook, not frames
            var after = galaxySnap(), diffs = [], inGameDiffs = 0;
            var vis = []; function cmp(a, b, tag) { var out = []; if (Math.abs(a.exp - b.exp) > 1e-6) out.push('exposure ' + a.exp + ' -> ' + b.exp); if (JSON.stringify(a.fog) !== JSON.stringify(b.fog)) out.push('fog ' + JSON.stringify(a.fog) + ' -> ' + JSON.stringify(b.fog)); if (JSON.stringify(a.bloom) !== JSON.stringify(b.bloom)) out.push('bloom');
                Object.keys(a.nodes).forEach(function (id) { var x = a.nodes[id], y = b.nodes[id]; if (!y) { out.push(id + ' missing'); return; } if (x.mv !== y.mv) vis.push(id.split('.').pop()); Object.keys(x.uni).forEach(function (k) { var p = x.uni[k], q = y.uni[k]; if (typeof p === 'number' ? Math.abs(p - q) > 1e-6 * Math.max(1, Math.abs(p)) : p !== q) out.push(id.split('.').pop() + ' ' + k + ' ' + p + ' -> ' + q); }); }); return out; }
            diffs = cmp(snap0, after); inGameDiffs = cmp(snap0, inGame).length;
            set('a26', ship.state === 'away' && diffs.length === 0, { state: ship.state, diffsAfterExit: diffs.slice(0, 8), diffCount: diffs.length, diffsWhileInGame: inGameDiffs, meshVisibleChanged_info: vis.slice(0, 6), planets: Object.keys(snap0.nodes).length, exposure: [fixed(snap0.exp, 3), fixed(after.exp, 3)] });
        });
    } catch (e) { if (!res.setup) { res.pass = false; res.error = String(e && e.stack || e).slice(0, 500); } }
    window.removeEventListener('error', onErr); window.removeEventListener('unhandledrejection', onErr); console.error = ce;
    res.consoleErrors = errs.slice(0, 6);
    try { T.clearKeys(); } catch (e) { /* ignore */ }
    return res;
}
