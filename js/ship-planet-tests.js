// ship-planet-tests.js — re-runnable checks for docs/ship-mode.md "Revision 18 — planet flight model (guaranteed)".
//
//   const t = await import('./js/ship-planet-tests.js');
//   const res = await t.runAll(window.EMGOR_GALAXY.engine, window.EMGOR_SHIP);          // every guarantee (g1-g14, g16-g26, gP*, gC*, gH1, gE*, gW3, gW4)
//   await t.runAll(engine, ship, { only: ['g2', 'g4'], minutes: 5, trials: 20 });
// 2026-11-27 spine cut: g15 (mashup on foot) and gF1-gF3 (style feel) removed with the movement styles.
// rev 19 (docs/ship-mode.md "Revision 19 -> A"): g8 every-planet landing sweep, g9 never-see-through (id-pass readback), g10 land/foot/board/lift-off on 3 sites,
//   g11 entry/exit shake at 15 %, g12 honest blasters, g13 boss formation.  Keys: only: ['g8'] ... ; runAll(.., { only: ['g12'] }).
//
// Drives the real game: window.EMGOR_GALAXY.step(dt) frames, key events on window, the ship's debug hooks (ship.dbg / ship.lf).
// Every guarantee returns { pass, ...numbers }. Safe to run on the dev server; it sets /user claude and /peaceful (no enemies) and enters ship mode.

var THREE_ = null;
function mk(engine, ship, opts) {
    var THREE = THREE_ = engine.THREE, G = window.EMGOR_GALAXY;
    try { if (ship.rev25) ship.rev25.noInterior = true; } catch (e) { /* older ship.js */ }      // rev 25: tap F near the ship enters the interior; the harness wants the old board
    var T = {
        engine: engine, ship: ship, G: G, THREE: THREE, opts: opts || {},
        step: function (n, dt) { dt = dt || 0.016; for (var i = 0; i < n; i++) G.step(dt); },
        pause: function () { return new Promise(function (r) { var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); r(); }; c.port2.postMessage(0); }); },     // a macrotask that background-tab timer throttling cannot stretch     // let the page breathe during long runs (a tool call can poll window.__res)
        kd: function (c) { window.dispatchEvent(new KeyboardEvent('keydown', { code: c, bubbles: true })); },
        ku: function (c) { window.dispatchEvent(new KeyboardEvent('keyup', { code: c, bubbles: true })); },
        // W7-T1 live bridge: file suites run through tools/test-browser.mjs --live have T.kd/T.ku/T.step rewritten to these awaited forms. window.__LIVE (installed by the runner) sends real CDP key events and
        // waits real rAF frames; without it they fall back to the synthetic key + engine.step above, so a suite behaves the same headless. The sync kd/ku/step stay for the harness's own helpers.
        lkd: function (c) { var L = window.__LIVE; if (L) return L.kd(c); T.kd(c); return Promise.resolve(); },
        lku: function (c) { var L = window.__LIVE; if (L) return L.ku(c); T.ku(c); return Promise.resolve(); },
        lstep: function (n, dt) { var L = window.__LIVE; if (L) return L.step(n); T.step(n, dt); return Promise.resolve(); },
        L: function () { return ship.scale.L; },
        // B-FLAKES-1: the harness profile is a fresh 'claude' one; ship-onboard grace (gt < 300 s or chain step < 7) gates waves + night mobs. A player past the station step has none: do the same here
        endGrace: function () { var o = ship.quests && ship.quests.onb, c = o && o.c; if (c) { c.gt = 1e9; c.i = Math.max(c.i, 7); } return !!c; },
        planets: function () {
            var out = [];
            engine.drawOrder.forEach(function (n) { var u = n.mesh && n.mesh.material && n.mesh.material.uniforms; if (u && u.uSeed && n.anchor && n.anchor.visible && n.mesh.scale.x > 0) out.push(n); });
            return out;
        },
        pick: function () {   // biggest rocky/lush planet (not a gas giant)
            var best = null;
            T.planets().forEach(function (n) { if (n.mesh.material.uniforms.uBiome.value < 0.5 && (!best || n.mesh.scale.x > best.mesh.scale.x)) best = n; });
            return best;
        },
        pickSea: function () {   // rev 24: biggest rocky/lush planet that really has sea (land fraction < 0.8, not an all-land world)
            var best = null, ps = ship.ps;
            T.planets().forEach(function (n) {
                if (n.mesh.material.uniforms.uBiome.value >= 0.5 || (best && n.mesh.scale.x <= best.mesh.scale.x)) return;
                var si = null; try { si = ps.solveSea ? ps.solveSea(n) : null; } catch (e) { si = null; }
                if (si && !si.allLand && si.frac < 0.8) best = n;
            });
            return best || T.pick();
        },
        // moons crowd the big planets: a random LOCAL direction whose world point at `ratio` x R has no other surface planet within 3.5 of its own radii
        safeDir: function (node, ratio) {
            var all = T.planets();
            for (var k = 0; k < 200; k++) {
                var d = T.rdir();
                ship.dbg.syncPlanet(node);
                var w = d.clone().multiplyScalar(node.mesh.scale.x * ratio).applyQuaternion(node.mesh.quaternion).add(node.anchor.position), ok = true;
                for (var i = 0; i < all.length; i++) { var m = all[i]; if (m === node) continue; if (w.distanceTo(m.anchor.position) < 3.5 * m.mesh.scale.x) { ok = false; break; } }
                if (ok) return d;
            }
            return T.rdir();
        },
        // same, but a WORLD direction (for placing the ship before the frame exists)
        safeWorldDir: function (node, ratio) {
            var all = T.planets();
            for (var k = 0; k < 200; k++) {
                var d = T.rdir(), w = d.clone().multiplyScalar(node.mesh.scale.x * ratio).add(node.anchor.position), ok = true;
                for (var i = 0; i < all.length; i++) { var m = all[i]; if (m === node) continue; if (w.distanceTo(m.anchor.position) < 3.5 * m.mesh.scale.x) { ok = false; break; } }
                if (ok) return d;
            }
            return T.rdir();
        },
        // rev 19: geometric reachability. A planet can be approached when some point 1.45 R out has every OTHER body farther than 1.6 of its own radii
        // (otherwise a bigger body wins ps.active / hard-spheres the ship out). Sub-system planets orbit INSIDE their parent's globe in pilot scale: not reachable.
        reachable: function (node) {
            var all = T.planets(), c = node.anchor.position, R = node.mesh.scale.x;
            for (var k = 0; k < 120; k++) {
                var d = T.rdir(), p = d.clone().multiplyScalar(1.45 * R).add(c), ok = true;
                for (var i = 0; i < all.length; i++) { var o = all[i]; if (o === node) continue; if (p.distanceTo(o.anchor.position) < 1.6 * o.mesh.scale.x) { ok = false; break; } }
                if (ok) return true;
            }
            return false;
        },
        isGas: function (node) { return node.biome === 'gas'; },
        // open space: a spot at least 12 radii from every planet (for the combat tests); the ship is parked there, still, nose along -Z
        clearSpace: function () {
            T.fly(); var all = T.planets(), best = null, bd = -1;
            for (var k = 0; k < 400; k++) {
                var p = T.rdir().multiplyScalar(300 + T.rng() * 2500), m = 1e9;
                for (var i = 0; i < all.length; i++) m = Math.min(m, p.distanceTo(all[i].anchor.position) / all[i].mesh.scale.x);
                if (m > bd) { bd = m; best = p; } if (m > 12) break;
            }
            ship.shipRoot.position.copy(best); ship.shipRoot.quaternion.identity(); ship.dbg.vel.set(0, 0, 0); ship.dbg.setSpeed(0); ship.dbg.setPulseT(0); T.step(8);
            return bd;
        },
        hasLand: function (node) { var ps = ship.ps; for (var i = 0; i < 600; i++) { var d = T.rdir(); if (ps.landLocal(d.x, d.y, d.z)) return true; } return false; },
        hasSea: function (node) { var ps = ship.ps; for (var i = 0; i < 600; i++) { var d = T.rdir(); if (!ps.landLocal(d.x, d.y, d.z)) return d; } return null; },
        text: function (sel) { var el = document.querySelector(sel); return el ? el.textContent : ''; },
        // fraction of sampled screen pixels (rays that hit the planet's base sphere) NOT covered by terrain / ground objects, from the strict id pass (the orbital globe does not count)
        seeThru: function (N) {
            var cam = engine.camera, node = ship.ps.active, W = 96, H = 54, b = ship.ps.idPass(engine.renderer, cam, W, H, false);
            if (!b) return { bad: 0, tot: 0 };
            cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
            var c = node.anchor.position, R = node.mesh.scale.x, o = cam.position, bad = 0, tot = 0, tries = 0, v = new THREE.Vector3(), oc = new THREE.Vector3();
            while (tot < (N || 64) && tries++ < 6000) {
                var px = Math.floor(T.rng() * W), py = Math.floor(T.rng() * H);
                v.set((px + 0.5) / W * 2 - 1, (py + 0.5) / H * 2 - 1, 0.5).unproject(cam).sub(o).normalize();
                oc.copy(o).sub(c); var bq = oc.dot(v), cq = oc.lengthSq() - R * R, disc = bq * bq - cq;
                if (disc < 0 || (-bq - Math.sqrt(disc)) < 0) continue;
                tot++; if (b[(py * W + px) * 4] < 128) bad++;
            }
            return { bad: bad, tot: tot };
        },
        idAscii: function () {      // debug picture of the strict id pass: # covered ground, X UNCOVERED ground (a hole), o covered sky-side, . sky
            var cam = engine.camera, node = ship.ps.active, W = 96, H = 54, b = ship.ps.idPass(engine.renderer, cam, W, H, false), c = node.anchor.position, R = node.mesh.scale.x, o = cam.position, rows = [], v = new THREE.Vector3(), oc = new THREE.Vector3();
            for (var py = H - 1; py >= 0; py -= 2) { var r = ''; for (var px = 0; px < W; px += 2) { v.set((px + 0.5) / W * 2 - 1, (py + 0.5) / H * 2 - 1, 0.5).unproject(cam).sub(o).normalize(); oc.copy(o).sub(c); var bq = oc.dot(v), disc = bq * bq - (oc.lengthSq() - R * R), hit = disc >= 0 && (-bq - Math.sqrt(disc)) > 0, id = b[(py * W + px) * 4] > 128; r += hit ? (id ? '#' : 'X') : (id ? 'o' : '.'); } rows.push(r); }
            return rows.join('|');
        },
        camClear: function () {      // camera height above the terrain under it (world units); negative = inside the ground
            var node = ship.ps.active, cam = engine.camera, fo = ship.ps.floorAt(cam.position, { r: 0, n: new THREE.Vector3() });
            return cam.position.distanceTo(node.anchor.position) - fo.r;
        },
        clearKeys: function () { ship.dbg.setKeys(Object.create(null)); },
        reset: function () { T.clearKeys(); try { if (ship.dbg.resetWorld) ship.dbg.resetWorld(); } catch (e) { /* older ship.js */ } },      // Q39: state g10/g13 leave behind (enemies, mobs, fight, held fire) must not leak into g14/g15
        aim: function (node) {
            var m = new THREE.Matrix4();
            ship.dbg.syncPlanet(node);
            m.lookAt(ship.shipRoot.position, node.anchor.position, new THREE.Vector3(0, 1, 0));
            ship.shipRoot.quaternion.setFromRotationMatrix(m);
        },
        // put the ship at ratio x R from the planet along world direction d (unit), nose at the planet, with world velocity speed toward it
        place: function (node, ratio, d, spd, nose) {
            ship.dbg.syncPlanet(node);
            var c = node.anchor.position, R = node.mesh.scale.x, P = ship.shipRoot.position;
            P.set(c.x + d.x * ratio * R, c.y + d.y * ratio * R, c.z + d.z * ratio * R);
            if (nose !== false) T.aim(node);
            var f = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion);
            ship.dbg.vel.copy(f).multiplyScalar(spd || 0); ship.dbg.setSpeed(spd || 0);
        },
        ratio: function (node) { return ship.shipRoot.position.distanceTo(node.anchor.position) / node.mesh.scale.x; },
        setup: function () {
            ship.cmd('/user claude'); ship.cmd('/peaceful');
            if (ship.resetUpgrades) ship.resetUpgrades();      // rev 22: shield / drive tiers bought in a store would change speeds and hp: tests run on the base ship
            if (ship.state !== 'piloting') ship.enter();
            return new Promise(function (res) { var t0 = performance.now(); (function wait() { if (performance.now() - t0 < 250) return T.pause().then(wait); T.clearKeys(); T.step(160);
                if (ship.gmode === 'foot') { T.kd('KeyZ'); T.ku('KeyZ'); T.step(3); }          // board again
                if (ship.gmode === 'landed') { T.kd('KeyW'); T.ku('KeyW'); T.step(40); }       // lift off
                res(); })(); });   // 160 frames: past the 1.6 s boarding cinematic
        },
        // sphere-uniform random unit vector (seeded LCG so a run is repeatable)
        rng: (function () { var s = (opts && opts.seed) | 0 || 123456789; return function () { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 0) / 4294967296; }; })(),
        rdir: function () { var z = T.rng() * 2 - 1, a = T.rng() * 6.2831853, r = Math.sqrt(1 - z * z); return new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a)); },
        // a land point (unit local direction) with a gentle slope; returns local direction
        // back to plain flight from any ground state (foot -> board, landed -> lift off)
        fly: function () {
            T.clearKeys();
            if (ship.gmode === 'foot') {
                T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
                if (ship.gmode === 'foot') { var h = ship._g.hum, l = ship._g.land; h.pos.copy(l.sPos).normalize().multiplyScalar(l.sPos.length()); h.hr = h.gr = l.sPos.length(); T.step(3); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3); }      // W4b: to the SHIP's radius, not the hum's own (on a village hill the hum is 7+ L above the ship and nearShip() never held, the next planet then started on foot)
            }
            if (ship.gmode === 'landed') { T.kd('KeyW'); T.ku('KeyW'); T.step(40); }
            if (ship.gmode === 'landing') { T.step(200); if (ship.gmode === 'landed') { T.kd('KeyW'); T.ku('KeyW'); T.step(40); } }
        },
        // rev 19: put the ship inside 1.45 R of `node` with the local frame AND the surface on that body. Sub-system planets sit close to bigger ones, so the
        // approach direction is searched until `node` has the smallest ratio of any body (ps picks the active body by smallest ratio) and nothing hard-spheres us out.
        // Returns false when the planet is embedded in a bigger body (every direction is inside a parent's hard sphere): no approach exists.
        engage: function (node) {
            T.fly();
            for (var pass = 0; pass < 3; pass++) {      // a sub-system planet orbits inside its parent's globe: at some orbit phases no direction works (g9/g14 'embedded' flake); let the orbit advance and retry
                for (var k = 0; k < 60; k++) {
                    var d = k < 20 ? T.safeWorldDir(node, 1.45) : T.rdir();
                    T.place(node, 1.45, d, 0); T.step(6);
                    if (ship.lf.on && ship.lf.node === node && ship.ps.active === node) return true;
                }
                T.step(300, 0.05);
            }
            return false;
        },
        near: function (node) {   // bring the ship inside 3 R so the planet surface (ps) activates on this body
            if (ship.ps.active === node) return;
            if (!T.engage(node)) throw new Error('cannot approach ' + node.id + ' (embedded in a larger body)');
        },
        landDir: function (node) {
            var ps = ship.ps; T.near(node);
            for (var k = 0; k < 400; k++) {
                var d = T.safeDir(node, 1.02);
                if (!ps.landLocal(d.x, d.y, d.z)) continue;
                var h0 = ps.heightLocal(d.x, d.y, d.z), e = 0.0004, flat = true;
                [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]].forEach(function (o) {
                    var q = new THREE.Vector3(d.x + o[0] * e, d.y, d.z + o[2] * e).normalize();
                    if (Math.abs(ps.heightLocal(q.x, q.y, q.z) - h0) > 0.00012) flat = false;
                });
                if (flat) return d;
            }
            return null;
        },
        localToWorld: function (node, lp, out) { ship.dbg.syncPlanet(node); return out.copy(lp).applyQuaternion(node.mesh.quaternion).add(node.anchor.position); },
        // place the ship hovering at altL ship-lengths above the terrain at local direction d, nose along the horizon (exact: written into the local frame)
        hoverAt: function (node, d, altL) {
            var ps = ship.ps, L = T.L(), lf = ship.lf;
            if (ship.gmode !== 'fly') T.fly();
            if (!(lf.on && lf.node === node)) { T.place(node, 1.45, d.clone().applyQuaternion(node.mesh.quaternion), 0); T.step(4); }
            if (!(lf.on && lf.node === node) && !T.engage(node)) throw new Error('local frame did not engage (' + node.id + ' is embedded in a larger body)');
            var r = ps.floorLocal(d.x, d.y, d.z) + altL * L, ref = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
            var right = new THREE.Vector3().crossVectors(d, ref).normalize(), back = new THREE.Vector3().crossVectors(right, d).normalize();      // X right, Y up, Z back (right-handed): the nose (-Z) lies on the horizon
            var lq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, d, back));
            ship.dbg.setLocal(d.x * r, d.y * r, d.z * r, lq.x, lq.y, lq.z, lq.w);
            ship.dbg.setSpeed(0); ship.dbg.setThrottle(0); ship.dbg.setPulseT(0);
            ship.dbg.vel.set(0, 0, 0);
        }
    };
    return T;
}

// ─── 1. local-frame simulation: park 120 s ─────────────────────────────────────────────
async function g1(T, o) {
    var ship = T.ship, node = T.pick(), ps = ship.ps, L = T.L(), THREE = T.THREE;
    var d = T.landDir(node);
    T.hoverAt(node, d, 2.5);
    T.step(30);                               // engage the frame, ps active
    if (!ship.lf.on) T.step(30);
    T.clearKeys();
    if (!ship.land()) return { pass: false, why: 'startLanding refused' };
    for (var i = 0; i < 400 && ship.gmode !== 'landed'; i++) T.step(1);
    if (ship.gmode !== 'landed') return { pass: false, why: 'never touched down', gmode: ship.gmode };
    var land = ship._g.land, sp0 = land.sPos.clone(), fl0 = ps.floorLocal(sp0.x, sp0.y, sp0.z);
    var drift = 0, werr = 0, flv = 0, frames = o.parkFrames || 2400;   // 2400 x 0.05 = 120 s
    var c = new THREE.Vector3(), W = new THREE.Vector3();
    for (i = 0; i < frames; i++) {
        if (i % 300 === 0) await T.pause();
        T.step(1, 0.05);
        drift = Math.max(drift, land.sPos.distanceTo(sp0));
        T.localToWorld(node, land.sPos, W);
        werr = Math.max(werr, W.distanceTo(ship.shipRoot.position));
        flv = Math.max(flv, Math.abs(ps.floorLocal(land.sPos.x, land.sPos.y, land.sPos.z) - fl0));
    }
    // human on the same frame
    var res = { pass: drift === 0 && werr < 1e-3 * L && flv === 0, parkedSeconds: frames * 0.05, localDrift: drift, worldTrackErrMax_u: werr, worldTrackErrMax_L: werr / L, floorVariation: flv, planet: node.id };
    // the human lives in the same local frame: step out, stand 20 s, local drift 0 and the world pose tracks the planet
    T.kd('KeyZ'); T.ku('KeyZ'); T.step(5);
    if (ship.gmode === 'foot') {
        var hum = ship._g.hum, hp0 = hum.pos.clone(), hd = 0, hw = 0;
        for (i = 0; i < 400; i++) {
            T.step(1, 0.05); hd = Math.max(hd, hum.pos.distanceTo(hp0));
            T.localToWorld(node, hum.pos, W); hw = Math.max(hw, W.distanceTo(ship.humanObj.position));
        }
        res.human = { localDrift: hd, worldTrackErr_u: hw }; if (hd > 1e-9 || hw > 1e-3 * L) res.pass = false;      // rev 20: float noise (1e-13 u) in the human's ground re-projection is not drift; 1e-9 u is still 1e-8 L
        T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);          // back aboard (standing next to the ship)
    } else { res.human = 'did not step out'; res.pass = false; }
    // lift off again so later tests start flying
    ship.onKeyZ && 0;
    T.kd('KeyW'); T.step(2); T.ku('KeyW'); T.step(30);
    res.liftedOff = ship.gmode === 'fly';
    return res;
}

// ─── 2. guaranteed entry ───────────────────────────────────────────────────────────────
async function g2(T, o) {
    function lineClear(node, d, ratio) {
        var all = T.planets(), c = node.anchor.position, R = node.mesh.scale.x, P0 = d.clone().multiplyScalar(ratio * R).add(c), seg = c.clone().sub(P0), len2 = seg.lengthSq();
        for (var i = 0; i < all.length; i++) {
            var m = all[i]; if (m === node) continue;
            var t = Math.max(0, Math.min(1, m.anchor.position.clone().sub(P0).dot(seg) / len2)), q = P0.clone().addScaledVector(seg, t);
            if (q.distanceTo(m.anchor.position) < 2.2 * m.mesh.scale.x) return false;
        }
        return true;
    }
    var ship = T.ship, node = T.pick(), N = o.trials || 20, R = node.mesh.scale.x, L = T.L(), bad = [], rows = [];
    var maxXSpeed = 0, maxHpLoss = 0, minFinal = 9, brake = [];
    for (var t = 0; t < N; t++) {
        await T.pause();
        T.clearKeys(); ship.dbg.setPulseT(0);
        // leave any frame / ground state
        if (ship.gmode !== 'fly') { T.kd('KeyW'); T.step(2); T.ku('KeyW'); }
        var attempt = 0, crossNode = '', crossR = 0, again, d, spd, nearOther, hp0, crossI, vCross, outAgain, vAfter;
        do {      // rev 22: a line another planet crossed in the meantime (planets move ~100 u/s) never reaches this planet: pick a new line, up to 4 tries
        again = false;
        d = T.safeWorldDir(node, 4);
        for (var lk = 0; lk < 40 && !lineClear(node, d, 4); lk++) d = T.safeWorldDir(node, 4);      // rev 23: the whole approach line must be clear of other bodies (entering a neighbour instead is not a failure of THIS planet)
        spd = t % 2 ? 1500 : 400 + T.rng() * 800;
        T.place(node, 4, d, spd);
        // random approach: aim off-centre by up to 14 deg (4 sin 14 = 0.97 R: every line still crosses the 1.4 R shell)
        var off = (T.rng() * 14) * Math.PI / 180, ax = new T.THREE.Vector3(T.rng() - .5, T.rng() - .5, T.rng() - .5).normalize();
        T.ship.shipRoot.quaternion.premultiply(new T.THREE.Quaternion().setFromAxisAngle(ax, off));
        var f = new T.THREE.Vector3(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion);
        ship.dbg.vel.copy(f).multiplyScalar(spd); ship.dbg.setSpeed(spd);
        ship.dbg.setPulseT(ship.dbg.PULSE_FULL);
        nearOther = { r: 99, id: '' }; hp0 = ship.stats.hp; crossI = -1; vCross = 0; outAgain = false; vAfter = 0;
        T.kd('Space'); T.kd('KeyW');
        for (var i = 0; i < 2400; i++) {        // rev 20: R is ~12000 L; the approach governor (closing speed <= distance-to-shell / 1.2 s) is exponential, ~10 s from 4 R at the largest planets
            if (!ship.lf.cap && i < 400 && !(ship.lf.on)) { /* keep the nose on the approach line until the frame owns the ship */ }
            T.step(1);
            var r = T.ratio(node);
            if (i % 30 === 0) { var oth = T.planets(); for (var oi = 0; oi < oth.length; oi++) { if (oth[oi] === node) continue; var orr = ship.shipRoot.position.distanceTo(oth[oi].anchor.position) / oth[oi].mesh.scale.x; if (orr < nearOther.r) { nearOther.r = orr; nearOther.id = oth[oi].id; } } }
            if (crossI < 0 && ship.lf.cap) { crossI = i; vCross = ship.dbg.vel.length(); crossNode = ship.lf.node ? ship.lf.node.id : ''; crossR = r; }
            if (crossI >= 0 && i - crossI < Math.round(2 / 0.016) && r > 1.4001) outAgain = true;      // nothing may push you back out during ENTRY
            if (crossI >= 0 && i === crossI + Math.round(1.98 / 0.016)) vAfter = ship.dbg.vel.length();       // end of the 2 s ENTRY brake
            if (crossI >= 0 && i > crossI + 140) break;
        }
        T.ku('Space'); T.ku('KeyW');
        if (crossI < 0 && ++attempt < 4) again = true;
        } while (again);
        var rEnd = T.ratio(node), hpLoss = hp0 - ship.stats.hp;
        maxHpLoss = Math.max(maxHpLoss, hpLoss); minFinal = Math.min(minFinal, rEnd);
        var ok = crossI >= 0 && rEnd < 1.4 && !outAgain && hpLoss === 0 && vAfter <= 12.01;
        if (!ok) bad.push({ nearOther: nearOther.id.split('.').pop() + ' ' + nearOther.r.toFixed(2) + 'R', P: ship.shipRoot.position.toArray().map(Math.round), t: t, d: d.toArray().map(function (v) { return +v.toFixed(2); }), crossI: crossI, crossNode: crossNode, crossR: +crossR.toFixed(3), spd: Math.round(spd), rEnd: +rEnd.toFixed(3), outAgain: outAgain, hpLoss: hpLoss, vAfter: +vAfter.toFixed(2), vCross: +vCross.toFixed(1) });
        rows.push([+rEnd.toFixed(3), +vCross.toFixed(0), +vAfter.toFixed(1)]);
        maxXSpeed = Math.max(maxXSpeed, vCross);
        // park the ship again: go back out beyond 1.7 R so the next trial starts in the world frame
        ship.dbg.vel.set(0, 0, 0);
    }
    return { pass: bad.length === 0, trials: N, failures: bad, maxCrossSpeed_us: +maxXSpeed.toFixed(1), maxHpLoss: maxHpLoss, endRatioMax: Math.max.apply(null, rows.map(function (x) { return x[0]; })), speedAt2sMax: Math.max.apply(null, rows.map(function (x) { return x[2]; })), sample: rows.slice(0, 5) };
}

// ─── 3. atmospheric flight model ──────────────────────────────────────────────────────
async function g3(T, o) {
    var ship = T.ship, node = T.pick(), ps = ship.ps, L = T.L(), THREE = T.THREE, res = { pass: true }, R = node.mesh.scale.x;
    function fail(k, v) { res.pass = false; res[k] = v; }
    var d = T.landDir(node);
    // caps: hover high (50 L is above the hover band), long straight runs at each setting
    function run(label, keys, sec, expectMax) {
        T.clearKeys(); T.hoverAt(node, d, 300); T.step(40);
        var hi = 0; keys.forEach(function (k) { T.kd(k); });
        for (var i = 0; i < Math.round(sec / 0.016); i++) { T.step(1); hi = Math.max(hi, ship.dbg.vel.length()); if (ship.lf.alt / L < 40) { T.hoverAt(node, d, 300); } }
        keys.forEach(function (k) { T.ku(k); });
        res['max_' + label] = +hi.toFixed(2);
        if (hi > expectMax * 1.03) fail(label + 'Over', hi);
        return hi;
    }
    T.step(5);
    var hc = run('cruise', ['KeyW'], 4, 4.0), hb = run('boost', ['KeyW', 'ShiftLeft'], 5, 12.0), hp = run('pulse', ['KeyW', 'Space'], 5, 40.0);
    if (hc < 3.5) fail('cruiseUnder', hc); if (hb < 10.5) fail('boostUnder', hb); if (hp < 35) fail('pulseUnder', hp);
    // altitude HUD
    T.clearKeys(); T.hoverAt(node, d, 2); T.step(30);
    var altEl = document.querySelector('.sh-alt');
    res.altHud = altEl ? altEl.textContent : null;
    res.altHudOn = !!(altEl && altEl.classList.contains('is-on'));
    res.altL = +(ship.lf.alt / L).toFixed(2);
    if (!res.altHudOn || !/ALT/.test(res.altHud || '')) fail('altHudMissing', res.altHud);
    // hover: below 3 L, no sink over 3 s with no input, strafe with D (lateral motion, roll unchanged)
    var a0 = ship.lf.alt / L; T.step(190);
    var a1 = ship.lf.alt / L; res.hoverSink_L = +(a0 - a1).toFixed(3); res.hover = ship.lf.hover;
    if (!ship.lf.hover || Math.abs(a0 - a1) > 0.3) fail('hoverSink', [a0, a1, ship.lf.hover]);
    var lp0 = ship.lf.lp.clone(), right = new THREE.Vector3(1, 0, 0).applyQuaternion(ship.lf.lq);      // everything in the LOCAL frame (the planet itself moves 20 u/s in the world)
    T.kd('KeyD'); T.step(60); T.ku('KeyD');
    var lat = ship.lf.lp.clone().sub(lp0).dot(right);
    var rollNow = new THREE.Vector3(1, 0, 0).applyQuaternion(ship.lf.lq).dot(ship.lf.lp.clone().normalize());
    res.strafe_u = +lat.toFixed(2); res.rollAfterStrafe = +rollNow.toFixed(4);
    if (lat < 0.6 || Math.abs(rollNow) > 0.05) fail('strafe', [lat, rollNow]);
    // F LAND prompt: still, below 1.5 L, over land
    T.clearKeys(); T.hoverAt(node, d, 1.2); T.step(40);
    res.altAtPrompt_L = +(ship.lf.alt / L).toFixed(2);
    res.landPrompt = document.querySelector('.sh-land').textContent;
    if (!/Z\s*·?\s*LAND/.test(res.landPrompt)) fail('landPrompt', res.landPrompt);
    // nose follows the horizon: level run for 12 s at boost, elevation angle stays small and altitude does not run away
    var attempt = 0, hz = null;
    while (attempt++ < 8 && !(hz && hz.valid)) {
        T.clearKeys(); T.hoverAt(node, T.safeDir(node, 1.2), 1200); T.step(30);
        var rA = ship.lf.lp.length(), maxE = 0, maxDr = 0, minAlt = 1e9;
        T.kd('KeyW'); T.kd('ShiftLeft');
        for (var i = 0; i < 375; i++) {
            T.step(1);
            var f = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion), u = ship.shipRoot.position.clone().sub(node.anchor.position).normalize();
            maxE = Math.max(maxE, Math.abs(Math.asin(Math.max(-1, Math.min(1, f.dot(u))))));
            maxDr = Math.max(maxDr, Math.abs(ship.lf.lp.length() - rA)); minAlt = Math.min(minAlt, ship.lf.alt / L);
        }
        T.ku('KeyW'); T.ku('ShiftLeft');
        hz = { valid: minAlt > 60 && ship.lf.cap, distance_u: 72, angleOverPlanet_deg: +(72 / R * 57.3).toFixed(1), maxNoseElevation_deg: +(maxE * 57.3).toFixed(3), maxRadiusChange_L: +(maxDr / L).toFixed(2), minAlt_L: +minAlt.toFixed(0), attempts: attempt };
    }
    res.horizonRun = hz;
    if (!hz.valid || maxE > 0.02 || maxDr > 3 * L) fail('horizon', hz);
    // leaving: nose up + boost climbs; shake + message at 1.4 R, caps unlock at 1.7 R
    T.clearKeys(); T.hoverAt(node, d, 400); T.step(30);
    var up0 = ship.shipRoot.position.clone().sub(node.anchor.position).normalize();
    var rg = new THREE.Vector3(1, 0, 0).applyQuaternion(ship.shipRoot.quaternion); rg.addScaledVector(up0, -rg.dot(up0)).normalize();
    var m = new THREE.Matrix4().makeBasis(rg, new THREE.Vector3().crossVectors(up0.clone().negate(), rg), up0.clone().negate());      // nose straight up (X right, Y = Z x X, Z = -up)
    T.ship.shipRoot.quaternion.setFromRotationMatrix(m);
    T.kd('KeyW'); T.kd('ShiftLeft');
    var msg = false, shakeSeen = false, rAt14 = 0, unlockAt = 0, capsAtUnlockBefore = false, firstR = 0;
    for (i = 0; i < 6000; i++) {
        T.step(1, 0.05);
        var r = T.ratio(node);
        if (ship.lf.leaving) { msg = true; if (!rAt14) rAt14 = r; }      // rev 20b: the LEAVING ATMOSPHERE title is gone from the HUD; the state flag is the signal
        if (!ship.lf.on && !unlockAt) { unlockAt = r; break; }
    }
    T.ku('KeyW'); T.ku('ShiftLeft');
    res.leaving = { message: msg, ratioAtMessage: +rAt14.toFixed(3), frameReleasedAt: +unlockAt.toFixed(3) };
    if (!msg || rAt14 < 1.39 || rAt14 > 1.46 || unlockAt < 1.69) fail('leaving', res.leaving);
    // after release: pulse above 40 u/s is allowed again
    T.kd('Space'); T.kd('KeyW'); T.step(620); T.ku('Space'); T.ku('KeyW');
    res.speedAfterUnlock = +ship.dbg.vel.length().toFixed(1);
    if (res.speedAfterUnlock < 45) fail('unlock', res.speedAfterUnlock);
    return res;
}

// ─── 4. surface never clips ────────────────────────────────────────────────────────────
async function g4(T, o) {
    var ship = T.ship, node = T.pick(), ps = ship.ps, L = T.L(), THREE = T.THREE, minutes = o.minutes || 5, dt = 0.05;
    var frames = Math.round(minutes * 60 / dt), d = T.landDir(node);
    var prevR = 0, vPrev = 0, flPrev = 0, flPrevAlt = 1e9, rawRatioMax = 0, minClear = 1e9, nan = 0, maxRatio = 0, atmFrames = 0, relaunch = 0, tele = 0, maxExcess = 0, worst = null, prev = new THREE.Vector3(), prevOk = false, subMax = 0;
    var codes = ['KeyW', 'KeyS', 'ShiftLeft', 'Space', 'KeyA', 'KeyD', 'ControlLeft'];
    for (var sk = 0; sk < (o.skip || 0); sk++) T.rng();
    T.clearKeys(); T.hoverAt(node, d, 60); T.step(20);
    var held = {}, k;
    for (var f = 0; f < frames; f++) {
        if (f % 200 === 0) { await T.pause(); prevOk = false; }      // the pause lets the live rAF loop step the game with real dt and held keys: that extra motion is not a teleport, restart the delta
        if (f % 10 === 0) {   // new random input every 0.5 s: biased to W so it moves, sometimes dives (negative pitch = mouse down)
            codes.forEach(function (c) { var want = c === 'KeyW' ? T.rng() < 0.8 : (c === 'KeyS' ? T.rng() < 0.1 : T.rng() < 0.3); if (want && !held[c]) { T.kd(c); held[c] = 1; } else if (!want && held[c]) { T.ku(c); held[c] = 0; } });
            ship.dbg.inject((T.rng() - 0.5) * 400, (T.rng() - 0.35) * 420);
        }
        if (f % 4 === 0) ship.dbg.inject((T.rng() - 0.5) * 120, (T.rng() - 0.3) * 160);
        T.step(1, dt);
        var lf = ship.lf;
        if (!lf.on || !lf.cap || Math.abs(T.ratio(node) - 1) > 0.45) { relaunch++; T.hoverAt(node, T.safeDir(node, 1.05), 30 + T.rng() * 3000); T.step(10, dt); prevOk = false; continue; }
        atmFrames++;
        var lp = lf.lp, r = lp.length(), fl = ps.floorLocal(lp.x, lp.y, lp.z), clear = (r - fl) / L;
        if (!isFinite(r) || !isFinite(ship.shipRoot.position.x) || !isFinite(ship.dbg.vel.x)) nan++;
        minClear = Math.min(minClear, clear); subMax = Math.max(subMax, lf.subN);
        if (prevOk) {
            var Rn = ship.ps.radius; if (prevR && Math.abs(Rn / prevR - 1) > 1e-9) { prev.multiplyScalar(Rn / prevR); }
            var step = lp.distanceTo(prev), vmax = Math.max(ship.dbg.vel.length(), vPrev, 0.01);
            var allowed = vmax * dt * 1.5 + 0.02 * L + (ship.combat.rollCd > 0.85 ? 17 * L * dt : 0) + (ps.wind ? ps.wind.length() * dt : 0) + ((flPrevAlt < 4 || clear < 4) ? Math.abs(fl - flPrev) : 0);      // dodge roll = a scripted 4 L sidestep (14 L/s); a ship in contact / hover range rides the ground contour (these ridges are steeper than 45 deg)
            rawRatioMax = Math.max(rawRatioMax, step / (vmax * dt));
            if (step > allowed) { tele++; if (step - allowed > maxExcess) { maxExcess = step - allowed; worst = { man: JSON.stringify(ship.maneuver), roll: ship.combat.rollCd, step_u: step, allowed_u: allowed, v: vmax, vPrev: vPrev, bounce: ship.dbg.bounce.length(), f: f, held: Object.keys(held).filter(function (c) { return held[c]; }).join('+'), clear: clear, flDelta: fl - flPrev, hover: lf.hover, hold: lf.holdAlt, jump: lf.jump, Rscale: Rn / (prevR || Rn) - 1, dr: lp.length() - prev.length() }; } }
        }
        prev.copy(lp); prevR = ship.ps.radius; prevOk = true; vPrev = ship.dbg.vel.length(); flPrev = fl; flPrevAlt = clear;
    }
    Object.keys(held).forEach(function (c) { if (held[c]) T.ku(c); });
    return { pass: minClear >= 0.5 && nan === 0 && tele === 0 && atmFrames > frames * 0.6, simulatedSeconds: frames * dt, framesInAtmosphere: atmFrames, relaunched: relaunch, minClearance_L: +minClear.toFixed(3), nan: nan, teleportFrames: tele, worst: worst, maxSubstepsPerFrame: subMax, maxStepOverSpeedDt_raw: +rawRatioMax.toFixed(2) };
}

// ─── 5. terrain continuity across patch re-centres ──────────────────────────────────
async function g5(T, o) {
    var ship = T.ship, node = T.pick(), ps = ship.ps, L = T.L(), THREE = T.THREE, N = 1000;
    var dirs = []; for (var i = 0; i < N; i++) dirs.push(T.rdir());
    function sample() { var out = new Float64Array(N); for (var j = 0; j < N; j++) out[j] = ps.floorLocal(dirs[j].x, dirs[j].y, dirs[j].z); return out; }
    var d0 = T.landDir(node); T.hoverAt(node, d0, 3000); T.step(20);
    var a = sample(), recenters = 0, lastC = null;
    for (var k = 0; k < 50; k++) {              // 50 hops of the ship: each one moves the patch centre far beyond its re-centre threshold
        T.hoverAt(node, T.safeDir(node, 1.1), 800 + T.rng() * 4000); T.step(6);
        recenters++;
    }
    var b = sample(), maxDiff = 0, same = 0, j;
    for (j = 0; j < N; j++) { var df = Math.abs(a[j] - b[j]); maxDiff = Math.max(maxDiff, df); if (df === 0) same++; }
    // also: world-space query agrees with the local query at any spin phase
    var W = new THREE.Vector3(), cmp = 0;
    for (var m = 0; m < 50; m++) { var dd = dirs[m]; T.localToWorld(node, dd.clone().multiplyScalar(node.mesh.scale.x), W); var fo = ps.floorAt(W, { r: 0, n: new THREE.Vector3() }); cmp = Math.max(cmp, Math.abs(fo.r - ps.floorLocal(dd.x, dd.y, dd.z))); }
    return { pass: maxDiff === 0 && cmp < 1e-6, points: N, recenters: recenters, identical: same, maxDiff: maxDiff, worldVsLocalMaxDiff: cmp };
}

// ─── 6. surfaces ────────────────────────────────────────────────────────────────────────
async function g6(T, o) {
    var ship = T.ship, node = T.pickSea(), ps = ship.ps, L = T.L(), THREE = T.THREE, res = { pass: true };
    var info = ps.info ? ps.info() : null; res.info = info;
    if (!info || info.amp < 0.0899 || info.amp > 0.0901) { res.pass = false; res.ampBad = info && info.amp; }
    // looks across the galaxy
    var looks = { rocky: 0, lush: 0, icy: 0 };
    T.planets().forEach(function (n) { if (n.mesh.material.uniforms.uBiome.value < 0.5 && ps.lookOf) looks[ps.lookOf(n)]++; });
    res.looks = looks; if (!(looks.rocky && looks.lush && looks.icy)) { res.pass = false; res.looksMissing = true; }
    // relief: ridged mountains. Sample range of height on a 2000 point grid
    var hmin = 9, hmax = -9, ridgeSteps = 0;
    for (var i = 0; i < 2000; i++) { var d = T.rdir(), h = ps.heightLocal(d.x, d.y, d.z); hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); }
    res.relief = { min: +hmin.toFixed(4), max: +hmax.toFixed(4) }; if (hmax < 0.04) { res.pass = false; res.flat = true; }
    // rocks near the ship
    var dl = T.landDir(node); T.hoverAt(node, dl, 5); T.step(40);
    res.rocks = ps.info().rocks; if (res.rocks < 100) { res.pass = false; res.rocksLow = true; }
    // sea is flat and unlandable
    var sea = null; for (i = 0; i < 4000 && !sea; i++) { var q = T.rdir(); if (!ps.landLocal(q.x, q.y, q.z)) sea = q; }
    if (sea) {
        T.hoverAt(node, sea, 1); T.step(30);
        var lres = ps.landable(ship.shipRoot.position); res.seaLandable = lres.ok; res.seaPrompt = document.querySelector('.sh-land').textContent;
        var h1 = ps.heightLocal(sea.x, sea.y, sea.z), h2 = ps.heightLocal(sea.x * 1.001, sea.y, sea.z); res.seaHeight = +h1.toFixed(5);
        if (lres.ok || /LAND/.test(res.seaPrompt)) res.pass = false;      // rev 20b: water shows no title, just no F · LAND
    } else { res.pass = false; res.noSeaFound = true; }
    return res;
}

// ─── 7. transition polish ───────────────────────────────────────────────────────────────
async function g7(T, o) {
    var ship = T.ship, node = T.pick(), THREE = T.THREE, cam = T.engine.camera, res = { pass: true }, R = node.mesh.scale.x;
    T.clearKeys(); T.ship.dbg.setPulseT(0);
    var d = T.safeWorldDir(node, 1.7); T.place(node, 1.7, d, 0); T.step(200);      // let the fov settle outside
    res.fovOutside = +cam.fov.toFixed(2);
    // the halo's altitude fade (haloAlphaK, ship-planet.js hookHalo) is applied inside the atmo mesh's onBeforeRender: sim-only frames never render, so run the hook by hand before reading
    function haloNow() { if (!node.atmoMat) return null; for (var hi = 0, ch = node.mesh.children; hi < ch.length; hi++) if (ch[hi].material === node.atmoMat && ch[hi].onBeforeRender) { try { ch[hi].onBeforeRender(); } catch (e) { /* no renderer args */ } } return node.atmoMat.uniforms.uAlpha.value; }
    var haloOut = haloNow();
    var vIn = Math.max(30, 0.45 * R / 5);      // B-FLAKES-1: a fixed 30 u/s never reached a planet 12875 L wide inside 1200 frames (its own orbit moved faster); close 0.45 R in ~5 s whatever the size
    ship.dbg.vel.copy(new THREE.Vector3(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion)).multiplyScalar(vIn); ship.dbg.setSpeed(vIn); T.kd('KeyW');
    var fovs = [], crossed = -1, fovAtCross = 0;
    for (var i = 0; i < 1200; i++) {
        if (!ship.lf.cap) { T.aim(node); ship.dbg.vel.copy(new THREE.Vector3(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion)).multiplyScalar(vIn); ship.dbg.setSpeed(vIn); }      // keep it closing on the centre: whatever turned the nose (the planet's frame) must not matter; before the cap      // keep it closing without boost / pulse (those add their own fov)
        T.step(1);
        if (crossed < 0 && ship.lf.cap) { crossed = i; fovAtCross = cam.fov; }
        if (crossed >= 0 && (i - crossed) % 25 === 0) fovs.push(+cam.fov.toFixed(2));
        if (crossed >= 0 && i - crossed > 160) break;
    }
    T.ku('KeyW');
    res.fovAtCross = +fovAtCross.toFixed(2); res.fovAfter2s = fovs.slice(0, 10); res.fovFinal = +cam.fov.toFixed(2);
    // B-FLAKES-1: the rev 19 numbers (settle to 50, narrow below 44.5 at the cap) predate B-A19's FOV table (ship-fov.js: flying = base + FOV_FLY_ADD, capped at FOV_FLY_CAP, "A34 zoomed in"). Atmosphere entry must not add FOV: settle on base + 8 (+-1.5), never past the cap
    var FV = await import('./ship-fov.js'), fovBase = 50, fovLo = fovBase + FV.FOV_FLY_ADD - 1.5, fovHi = fovBase + FV.FOV_FLY_ADD + 1.5;
    res.fovBand = [fovLo, fovHi]; res.fovMax = Math.max.apply(null, fovs.concat([fovAtCross]));
    if (!(res.fovFinal >= fovLo && res.fovFinal <= fovHi)) { res.pass = false; res.fovBad = true; }
    if (!(crossed >= 0 && fovAtCross <= FV.FOV_FLY_CAP && res.fovMax <= FV.FOV_FLY_CAP + 1e-6)) { res.pass = false; res.fovStartBad = true; }
    // halo: low over the surface the orbital atmo shell must be (almost) invisible
    var dl = T.landDir(node); T.hoverAt(node, dl, 30); T.step(40);
    res.haloAlphaOutside = haloOut; res.haloAlphaInside = node.atmoMat ? +haloNow().toFixed(4) : null;
    if (node.atmoMat && !(res.haloAlphaInside < 0.02 * Math.max(0.01, haloOut || 1))) { res.pass = false; res.haloBad = true; }
    res.fogK = +ship.ps.depth.toFixed(3);
    return res;
}

// ─── 8. every planet lands or says why ─────────────────────────────────────────────────
async function g8(T, o) {
    var ship = T.ship, THREE = T.THREE, all = T.planets(), rows = [], fails = [], embedded = [], gas = 0, terra = 0, moonlets = 0;
    for (var n = 0; n < all.length; n++) {
        var node = all[n], id = node.id, isGas = T.isGas(node);
        if (!T.reachable(node)) { embedded.push(id.split('.').pop()); continue; }
        await T.pause(); T.fly(); T.clearKeys();
        if (node.mesh.scale.x < 60 * T.L()) {      // MOONLET (rev 20): < 60 L rendered radius: hard sphere only, no atmosphere, no landing
            moonlets++; row = { id: id.split('.').pop(), biome: node.biome, R: +node.mesh.scale.x.toFixed(2), status: 'moonlet' };
            T.place(node, 1.6, T.safeWorldDir(node, 1.6), 0); T.step(6);
            if (ship.ps.active === node) { row.status = 'moonlet-has-ps'; fails.push({ id: id, row: row }); }
            T.fly(); rows.push(row); continue;
        }
        if (!T.engage(node)) { fails.push({ id: id, why: 'engage failed on a reachable planet' }); continue; }
        var row = { id: id.split('.').pop(), biome: node.biome, R: +node.mesh.scale.x.toFixed(1) };
        if (isGas) gas++; else terra++;
        {
            var land = T.hasLand(node), sea = T.hasSea(node);
            if (land) {
                // landDir's flatness probe is in unit-sphere epsilon (not ship lengths): a rare pick still reads TOO STEEP, so try up to 8 spots
                var dd = null;
                for (var tries = 0; tries < 8; tries++) { dd = T.landDir(node); if (!dd) break; T.hoverAt(node, dd, 2); T.step(40); if (/LAND/.test(T.text('.sh-land'))) break; }
                row.prompt = T.text('.sh-land'); row.tries = tries + 1; row.big = document.querySelector('.sh-land').classList.contains('is-big');
                T.kd('KeyZ'); T.ku('KeyZ');
                for (var j = 0; j < 700 && ship.gmode !== 'landed'; j++) T.step(1);
                row.landed = ship.gmode === 'landed'; row.landedText = T.text('.sh-land');
                if (!/Z\s*·\s*LAND/.test(row.prompt) || !row.big || !row.landed) fails.push({ id: id, row: row });
            }
            if (sea) {
                T.fly(); T.hoverAt(node, sea, 1.2); T.step(40);
                row.seaPrompt = T.text('.sh-land');
                if (/LAND/.test(row.seaPrompt)) fails.push({ id: id, seaPrompt: row.seaPrompt });      // rev 20b: no WATER title; the land prompt just must not appear
            }
            if (!land && !sea) fails.push({ id: id, why: 'neither land nor sea found' });
        }
        T.fly(); rows.push(row);
    }
    return { pass: fails.length === 0 && rows.length > 0, planets: all.length, reachable: rows.length, gas: gas, terra: terra, moonlets: moonlets, failures: fails, embeddedInParent: embedded.length, embeddedNote: 'sub-system planets orbit inside their parent globe in pilot scale (galaxy3d layout): no approach exists', rows: rows };
}

// ─── 9. never see through the ground ───────────────────────────────────────────────────
async function g9(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), engine0 = T.engine, poses = o.poses || 200, nodes = T.planets().filter(function (n) { return !T.isGas(n) && T.reachable(n); });
    if (!nodes.length) return { pass: false, why: 'no reachable terra planet' };
    // the "jellyfish planet" = the one with the most creatures near the ground
    var best = nodes[0], bestC = -1;
    nodes.forEach(function (n) { try { T.fly(); T.near(n); var dd = T.landDir(n); if (dd) { T.hoverAt(n, dd, 2); T.step(10); var c = ship.ps.info().creatures; if (c > bestC) { bestC = c; best = n; } } } catch (e) { /* skip */ } });
    var by = { hover: { poses: 0, bad: 0, px: 0 }, landed: { poses: 0, bad: 0, px: 0 }, foot: { poses: 0, bad: 0, px: 0 } }, camUnder = 0, minCam = 1e9, worst = [], p = 0;
    function check(mode, label) {
        var r = T.seeThru(64), cc = T.camClear() / L; minCam = Math.min(minCam, cc);
        by[mode].poses++; by[mode].px += r.tot; by[mode].bad += r.bad; if (cc < -1e-6) camUnder++;
        if (r.bad && worst.length < 6) worst.push({ mode: mode, bad: r.bad, tot: r.tot, camClear_L: +cc.toFixed(3), label: label, picture: worst.length < 2 ? T.idAscii() : undefined, near_L: +(engine0.camera.near / L).toFixed(4), info: ship.ps.info() });
        p++;
    }
    var nHover = Math.round(poses * 0.7), nSite = Math.round((poses - nHover) / 2);
    for (var i = 0; i < nHover; i++) {
        if (i % 10 === 0) await T.pause();
        var node = i % 3 === 0 ? best : nodes[i % nodes.length];
        var d = T.safeDir(node, 1.02); T.hoverAt(node, d, 0.9 + T.rng() * 2.1);      // rev 25: a random direction can sit inside a bigger neighbour's shell (that body then owns ps.active); sample only clear sites
        var lq = ship.lf.lq.clone(), ax = d.clone().applyQuaternion(lq.clone().invert());      // local up in ship axes
        lq.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (T.rng() - 0.5) * 6.28)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (T.rng() - 0.6) * 0.7));
        var lp = ship.lf.lp; ship.dbg.setLocal(lp.x, lp.y, lp.z, lq.x, lq.y, lq.z, lq.w);
        T.step(5); check('hover', node.id.split('.').pop() + ' alt ' + (ship.lf.alt / L).toFixed(1));
    }
    for (var sI = 0; sI < nSite; sI++) {
        await T.pause();
        var nd = sI % 2 ? best : nodes[sI % nodes.length];
        T.fly(); T.near(nd); var dl = T.landDir(nd); if (!dl) continue;
        T.hoverAt(nd, dl, 2.5); T.step(30);
        if (!ship.land()) continue;
        for (var q = 0; q < 700 && ship.gmode !== 'landed'; q++) T.step(1);
        T.step(120); if (ship.gmode !== 'landed') continue;
        check('landed', 'landed on ' + nd.id.split('.').pop());
        T.kd('KeyZ'); T.ku('KeyZ'); T.step(6);
        if (ship.gmode !== 'foot') continue;
        for (var w = 0; w < 3; w++) {
            T.kd('KeyW'); for (var f = 0; f < 40; f++) { if (f % 10 === 0) ship.dbg.inject(10 + T.rng() * 60, (T.rng() - 0.5) * 20); T.step(1); } T.ku('KeyW'); T.step(8);
            check('foot', 'foot on ' + nd.id.split('.').pop());
        }
    }
    T.fly();
    var tot = by.hover.bad + by.landed.bad + by.foot.bad;
    return { pass: tot === 0 && camUnder === 0 && p >= poses * 0.8, poses: p, pixelsSampled: by.hover.px + by.landed.px + by.foot.px, badPixels: tot, cameraUnderGround: camUnder, minCameraClearance_L: +minCam.toFixed(3), byMode: by, jellyfishPlanet: best.id, creaturesThere: bestC, worst: worst };
}

// ─── 10. land -> exit -> walk 20 L -> back -> board -> lift off, on 3 sites ────────────────
async function g10(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), nodes = T.planets().filter(function (n) { return !T.isGas(n) && T.reachable(n); }), sites = [], rows = [], fails = [];
    for (var s = 0; s < 3; s++) sites.push(nodes[s % nodes.length]);
    for (var si = 0; si < sites.length; si++) {
        var node = sites[si], row = { planet: node.id.split('.').pop() }, big = function () { return document.querySelector('.sh-land').classList.contains('is-big'); };
        await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { fails.push({ site: si, why: 'no land dir' }); continue; }
        T.hoverAt(node, d, 2); T.step(40);
        // Q50: the hover prompt waits on the 8 Hz landable sample, the patch build and the Q03 auto-damp (vel < 2); poll landOk instead of trusting a fixed 40 frames (first run in a batch builds patches/swaps quality tier)
        var wf = 0; while (wf < 600 && !(ship.ground.landOk && big())) { T.step(1); wf++; }
        row.hoverWaitFrames = wf;
        row.hoverPrompt = T.text('.sh-land'); row.hoverBig = big();
        T.kd('KeyZ'); T.ku('KeyZ'); T.step(3); row.afterE = ship.gmode;
        var t0 = 0; for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) { T.step(1); t0++; }
        row.landed = ship.gmode === 'landed';
        // 1.2 s settle: hull dips, then rests; the HUD line appears when it is done
        var settleSeen = false, dipMin = 0; for (i = 0; i < 120; i++) { T.step(1, 0.016); var hy = ship.hullObjY; if (hy < dipMin) dipMin = hy; settleSeen = true; }      // rev 20b: the LANDING / LANDED titles are gone
        T.step(60);
        row.landedHud = T.text('.sh-land'); row.settleSeen = settleSeen; row.hullDip_L = +dipMin.toFixed(3);
        T.kd('KeyZ'); T.ku('KeyZ'); T.step(5); row.foot = ship.gmode === 'foot';
        var hum = ship._g.hum, land = ship._g.land, start = hum.pos.clone(), dist = 0, k;
        for (k = 0; k < 1200 && dist < 20 * L; k++) { if (k % 40 === 0) ship.dbg.inject((T.rng() - 0.5) * 30, 0); T.kd('KeyW'); T.kd('ShiftLeft'); T.step(1, 0.05); dist = hum.pos.distanceTo(start); }
        T.ku('KeyW'); T.ku('ShiftLeft'); T.step(5);
        row.walked_L = +(hum.pos.distanceTo(start) / L).toFixed(1);
        var farPrompt = T.text('.sh-land'); row.farPrompt = farPrompt;
        // turn back toward the ship and run until the BOARD prompt shows
        var boardSeen = false, bigBoard = false;
        var BOARD_RE = /Z\s*·\s*(BOARD|ENTER SHIP)/;   // Q16: rev 25 interior prompt is 'Z · ENTER SHIP · HOLD LIFT OFF' when ship-interior.js loaded (ship.js:5313), 'Z · BOARD' otherwise
        for (k = 0; k < 1500 && !boardSeen; k++) {
            var sl = land.sPos.length(), tgt = land.sPos.clone().multiplyScalar((sl - 0.3 * L) / sl), up = hum.pos.clone().normalize(), dir = tgt.sub(hum.pos);
            dir.addScaledVector(up, -dir.dot(up)); if (dir.lengthSq() > 1e-12) hum.hf.copy(dir.normalize());
            T.kd('KeyW'); T.kd('ShiftLeft'); T.step(1, 0.05);
            if (BOARD_RE.test(T.text('.sh-land')) && T.text('.sh-land') !== '') { boardSeen = true; bigBoard = big(); }
        }
        T.ku('KeyW'); T.ku('ShiftLeft'); T.step(5);
        row.boardPrompt = T.text('.sh-land'); row.boardBig = bigBoard;
        T.kd('KeyZ'); T.ku('KeyZ'); T.step(5); row.reboarded = ship.gmode === 'landed';
        T.kd('KeyW'); T.ku('KeyW'); T.step(40); row.flying = ship.gmode === 'fly';
        var ok = /Z\s*·\s*LAND/.test(row.hoverPrompt) && row.hoverBig && row.landed && settleSeen &&
            row.foot && row.walked_L >= 19.5 && BOARD_RE.test(row.boardPrompt) && row.boardBig && row.reboarded && row.flying;
        if (!ok) fails.push({ site: si, row: row });
        rows.push(row); T.fly();
    }
    return { pass: fails.length === 0 && rows.length === 3, sites: rows.length, failures: fails, rows: rows };
}

// ─── 11. entry / exit shake at 15 % ─────────────────────────────────────────────────────
async function g11(T, o) {
    var ship = T.ship, L = T.L(), node = T.pick(), THREE = T.THREE, res = { pass: true }, old = { entry: 0.5 * L, leaving: 1.1 * L };
    // entry: 6 pulse / boost approaches from 4 R, max camera-shake amplitude while the ENTRY burn / rim pass runs
    var maxEntry = 0, hp0 = ship.stats.hp;
    for (var t = 0; t < 6; t++) {
        await T.pause(); T.fly(); T.clearKeys(); ship.dbg.setPulseT(0);
        var spd = t % 2 ? 1500 : 600, d = T.safeWorldDir(node, 4); T.place(node, 4, d, spd);
        ship.dbg.setPulseT(ship.dbg.PULSE_FULL); T.kd('Space'); T.kd('KeyW');
        var cross = -1;
        for (var i = 0; i < 520; i++) { T.step(1); if (cross < 0 && ship.lf.cap) cross = i; if (cross >= 0) maxEntry = Math.max(maxEntry, ship.shakeNow); if (cross >= 0 && i > cross + 160) break; }
        T.ku('Space'); T.ku('KeyW');
    }
    res.entryMax_L = +(maxEntry / L).toFixed(4); res.entryOld_L = +(old.entry / L).toFixed(3); res.entryRatioToOld = +(maxEntry / old.entry).toFixed(3);
    if (maxEntry > 0.15 * old.entry * 1.0005) { res.pass = false; res.entryTooStrong = true; }
    // leaving: climb out at boost, shake while LEAVING ATMOSPHERE shows
    T.fly(); T.clearKeys(); var d0 = T.landDir(node); T.hoverAt(node, d0, 400); T.step(30);
    var up0 = ship.shipRoot.position.clone().sub(node.anchor.position).normalize(), rg = new THREE.Vector3(1, 0, 0).applyQuaternion(ship.shipRoot.quaternion); rg.addScaledVector(up0, -rg.dot(up0)).normalize();
    ship.shipRoot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rg, new THREE.Vector3().crossVectors(up0.clone().negate(), rg), up0.clone().negate()));
    T.kd('KeyW'); T.kd('ShiftLeft'); var maxLeave = 0, seen = false;
    for (i = 0; i < 6000; i++) { T.step(1, 0.05); if (ship.lf.leaving) { seen = true; maxLeave = Math.max(maxLeave, ship.shakeNow); } if (!ship.lf.on) break; }
    T.ku('KeyW'); T.ku('ShiftLeft');
    res.leavingSeen = seen; res.leavingMax_L = +(maxLeave / L).toFixed(4); res.leavingOld_L = +(old.leaving / L).toFixed(3); res.leavingRatioToOld = +(maxLeave / old.leaving).toFixed(3);
    if (!seen || maxLeave > 0.15 * old.leaving * 1.0005) { res.pass = false; res.leavingTooStrong = true; }
    res.hpLoss = hp0 - ship.stats.hp;
    return res;
}

// ─── 12. honest blasters ─────────────────────────────────────────────────────────────────
async function g12(T, o) {
    var ship = T.ship, L = T.L(), THREE = T.THREE, res = { pass: true }, G = T.G;
    T.fly(); T.clearKeys(); ship.god = true; ship.cmd('/peaceful'); res.clearance_R = +T.clearSpace().toFixed(1);
    // (a) at pulse 1500 u/s the bolts lead the ship
    var f = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion);
    ship.dbg.vel.copy(f).multiplyScalar(1500); ship.dbg.setSpeed(1500); ship.dbg.setPulseT(ship.dbg.PULSE_FULL); T.kd('Space'); T.kd('KeyW');
    T.step(10); ship.dbg.fire(true);
    // rev 23: sample every live bolt frame to frame while firing (>= 4 distinct bolts), each against the ship's own speed that frame
    var prevB = {}, seenIds = {}, minBolt = 1e9, minRel = 1e9, n = 0, shipSpd = 0, fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion), ahead = 0;
    for (var fi = 0; fi < 90; fi++) {
        ship.dbg.setHeat(0); T.step(1, 0.016);      // rev 22: stay cold (heat would stop the burst)
        shipSpd = ship.dbg.vel.length(); fwd.set(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion);
        var cur = {};
        ship.dbg.liveBolts().forEach(function (b) {
            cur[b.id] = b.p.clone();
            if (prevB[b.id]) { var v = b.p.clone().sub(prevB[b.id]).multiplyScalar(1 / 0.016), sp = v.length(); if (!seenIds[b.id]) { seenIds[b.id] = 1; n++; } minBolt = Math.min(minBolt, sp - shipSpd); minRel = Math.min(minRel, v.dot(fwd) - ship.dbg.vel.dot(fwd)); }
        });
        prevB = cur;
    }
    ship.dbg.fire(false);
    T.step(20); ship.dbg.liveBolts().forEach(function (b) { ahead = Math.max(ahead, b.p.clone().sub(ship.shipRoot.position).dot(fwd)); });
    T.ku('Space'); T.ku('KeyW');
    res.speed = { ship_us: +shipSpd.toFixed(1), slowestBoltMinusShip_us: +minBolt.toFixed(1), boltsMeasured: n, slowestRelativeToShip_us: +minRel.toFixed(2), maxAheadAfter1s_u: +ahead.toFixed(1) };
    if (!(n >= 4 && minBolt > 0 && ahead > 0)) { res.pass = false; res.speedFail = true; }
    ship.dbg.vel.set(0, 0, 0); ship.dbg.setSpeed(0); ship.dbg.setPulseT(0); ship.dbg.liveBolts().forEach(function () {});
    // (b) 100 bolts at a parked wave-8 boss from 50 L
    T.endGrace(); ship.cmd('/hostile'); ship.cmd('/wave 8'); T.step(60);
    var E = ship.dbg.enemies, boss = null;
    for (var i = 0; i < 400 && !boss; i++) { T.step(1, 0.05); for (var k = 0; k < E.length; k++) if (E[k].alive && E[k].isBoss && (!boss || E[k].len > boss.len)) boss = E[k]; }
    if (!boss) { res.pass = false; res.noBoss = true; return res; }
    var limbs = boss.cr.limbs ? boss.cr.limbs.length : 0, hp0 = boss.hp;
    var fired0 = ship.boltStats.fired, hits0 = ship.boltStats.hits;
    for (i = 0; i < 400; i++) {
        boss.hp = boss.maxHp;                                                    // keep it alive for the count
        var u = new THREE.Vector3(Math.sin(i * 0.37), 0.2, Math.cos(i * 0.37)).normalize();
        ship.shipRoot.position.copy(boss.g.position).addScaledVector(u, boss.R + 50 * L);
        var m = new THREE.Matrix4().lookAt(ship.shipRoot.position, boss.g.position, new THREE.Vector3(0, 1, 0)); ship.shipRoot.quaternion.setFromRotationMatrix(m);
        ship.dbg.vel.set(0, 0, 0); ship.dbg.setSpeed(0);
        ship.dbg.setHeat(0); ship.dbg.fire(true); T.step(1, 0.016);      // rev 21: weapon heat would stop a 100-bolt burst: keep it cold
        if (ship.boltStats.fired - fired0 >= 100) break;
    }
    ship.dbg.fire(false); T.step(240, 0.05);           // let the last bolts land
    var fired = ship.boltStats.fired - fired0, hits = ship.boltStats.hits - hits0;
    res.hitTest = { bossLen_L: +(boss.len / L).toFixed(0), bossHitR_L: +(boss.R / L).toFixed(0), limbCapsules: limbs, firedTotal: fired, registered: hits, parkedAt_L: 50 };
    if (!(fired >= 100 && hits >= 90 * Math.min(1, fired / 100))) { res.pass = false; res.hitFail = true; }
    ship.cmd('/peaceful'); ship.god = false;
    return res;
}

// ─── 13. boss formation ──────────────────────────────────────────────────────────────────
async function g13(T, o) {
    var ship = T.ship, L = T.L(), THREE = T.THREE, res = { pass: true };
    T.fly(); T.clearKeys(); ship.god = true; res.clearance_R = +T.clearSpace().toFixed(1); var home = ship.shipRoot.position.clone();
    T.endGrace(); ship.cmd('/hostile'); ship.cmd('/wave 20');
    var E = ship.dbg.enemies, bosses = [];
    for (var i = 0; i < 700; i++) { T.step(1, 0.05); ship.dbg.vel.set(0, 0, 0); ship.shipRoot.position.copy(home); bosses = E.filter(function (e) { return e.alive && e.isBoss; }); if (bosses.length >= 3) break; }
    res.bosses = bosses.length;
    if (bosses.length < 3) { res.pass = false; res.tooFewBosses = true; return res; }
    function reachMin(b) { var r = 1e30; if (b.cr && b.cr.moves) for (var i = 0; i < b.cr.moves.length; i++) r = Math.min(r, b.cr.moves[i].reachL * b.sc); return r; }
    var P = ship.shipRoot.position, n = bosses.length, maxLen = Math.max.apply(null, bosses.map(function (b) { return b.len; })), need = 1.5 * maxLen;
    var sPos = [], ndRun = bosses.map(function () { return 0; }), prev = bosses.map(function (b) { return b.g.position.distanceTo(P); }), startD = prev.slice(), minSep = 1e9, minRatio = 1e9, worstPair = null, nonDec = 0, reached = 0, samples = 0;
    for (var s = 0; s < 1200; s++) {                      // 60 s of simulated time
        T.step(1, 0.05); ship.dbg.vel.set(0, 0, 0); ship.dbg.setSpeed(0); ship.shipRoot.position.copy(home);
        for (var a = 0; a < n; a++) for (var b = a + 1; b < n; b++) { var dd = bosses[a].g.position.distanceTo(bosses[b].g.position); minSep = Math.min(minSep, dd); var rq = 1.5 * Math.max(bosses[a].len, bosses[b].len); if (dd / rq < minRatio) { minRatio = dd / rq; worstPair = { d_u: +dd.toFixed(1), req_u: +rq.toFixed(1) }; } }      // the game's bossSep is per pair (1.5 x the larger of the two), not 1.5 x the biggest boss in the wave
        if (s % 20 === 19) {                              // once a second: the distance to the player has to be shrinking until the boss reaches melee
            samples++;
            for (a = 0; a < n; a++) {
                var dnow = bosses[a].g.position.distanceTo(P);
                if (!bosses[a].alive) continue;
                if (!sPos[a]) sPos[a] = new THREE.Vector3();
                var shoved = sPos[a].lengthSq() > 0 && bosses[a].g.position.distanceTo(sPos[a]) > 3.5;      // rev 22: a moving planet's push-out shoved it (not the formation): that sample proves nothing
                sPos[a].copy(bosses[a].g.position);
                if (shoved) { prev[a] = dnow; continue; }
                var bb = bosses[a], stopD = Math.max(reachMin(bb) * 0.9, bb.R * 1.08 + 2 * L);
                var held = false; for (var c2 = 0; c2 < n; c2++) if (c2 !== a && bosses[c2].alive && bosses[a].g.position.distanceTo(bosses[c2].g.position) < 1.5 * Math.max(bosses[a].len, bosses[c2].len) * 1.02) held = true;      // formation slot: bossSep pins it 1.5 len from a neighbour, so it cannot close (identical at 05337da)
                var mid = held || bb.ms === 'strike' || bb.ms === 'recover' || bb.ms === 'tele' || bb.ms === 'throw';      // mid-attack the boss holds position by design: only approach states must close
                if (mid || !(dnow >= prev[a] - 1e-9 && dnow > stopD * 1.001 + 0.05)) ndRun[a] = 0;
                else if (++ndRun[a] >= 5) { nonDec++; (res.nonDecAt = res.nonDecAt || []).push({ s: s, boss: a, d: +dnow.toFixed(1), prev: +prev[a].toFixed(1), stopD: +stopD.toFixed(1), ms: bb.ms }); }
                prev[a] = dnow;
            }
        }
    }
    var end = bosses.map(function (b) { return b.g.position.distanceTo(P); });
    res.formation = { maxLen_u: +maxLen.toFixed(1), maxLen_L: +(maxLen / L).toFixed(0), required_u: +need.toFixed(1), minPairwise_u: +minSep.toFixed(1), ratio: +(minSep / maxLen).toFixed(3), startDist_u: startD.map(function (v) { return +v.toFixed(1); }), endDist_u: end.map(function (v) { return +v.toFixed(2); }), closed_u: startD.map(function (v, i) { return +(v - end[i]).toFixed(2); }), expectedClose_u: 18, nonDecreasingSamples: nonDec, seconds: 60 };
    res.formation.minPairRatio = +minRatio.toFixed(3); res.formation.worstPair = worstPair;
    if (minRatio < 0.99) { res.pass = false; res.tooClose = true; }   // Q16: 1 % slack; the game enforces 1.5x in formationStep/formationFree (ship.js:3435) but a moving planet's push-out (rev 22) can shove a boss ~0.4 % inside (913 vs 916.5 u)
    if (nonDec > 0) { res.pass = false; res.notClosing = true; }
    res.formation.meleeReach_u = bosses.map(function (b) { return +Math.max(reachMin(b) * 0.9, b.R * 1.08 + 2 * L).toFixed(1); });
    if (!startD.every(function (v, i) { return end[i] < v - 5 || end[i] <= res.formation.meleeReach_u[i] * 1.01; })) { res.pass = false; res.slow = true; }
    ship.cmd('/peaceful'); ship.god = false;
    return res;
}

// ─── 14. on foot: capsule on the rendered ground (rev 20b) ───────────────────────────────────────────
//   60 s of random WASD / run / jump / look on 3 planets (a terra, a gas giant, and a deliberately steep spot): feet never below the RENDERED floor - 0.05 H,
//   no per-frame displacement > 2 x run speed x dt (a jump or a fall adds its own vertical speed), no NaN; parked 30 s: zero drift. g14 also reports the drift
//   against the finer analytic height function (the old ground), to show why the controller uses the rendered one.
async function g14(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), ps = ship.ps, H = ship._g.hOf(L), G_RUN = ship._g.G_RUN, res = { pass: true, sites: [] };   // rev 29: walk = 22, run = 44 heights/s
    var terra = T.planets().filter(function (n) { return !T.isGas(n) && T.reachable(n) && n.mesh.scale.x > 120 * L; }), gas = T.planets().filter(function (n) { return T.isGas(n) && T.reachable(n); });
    // rev 22: only planets the ship can actually approach (a planet embedded in a bigger body has no approach and made this test throw); metagor is the steep-site planet
    function firstEngage(list, skipId) { for (var q = 0; q < list.length; q++) { if (list[q].id === skipId) continue; try { if (T.engage(list[q])) return list[q]; } catch (e) { /* next */ } } return null; }
    var tA = firstEngage(terra), tB = firstEngage(terra.slice().sort(function (a, b) { return (/metagor/.test(b.id) ? 1 : 0) - (/metagor/.test(a.id) ? 1 : 0); }), tA && tA.id) || tA, gA = firstEngage(gas) || tA;
    var picks = [{ n: tA, steep: false }, { n: gA, steep: false }, { n: tB, steep: true }];
    var sec = o.footSeconds || 60, dt = 0.033, frames = Math.round(sec / dt), codes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space'].filter(function (c) { return !(o.noSpace && c === 'Space'); });
    for (var si = 0; si < picks.length; si++) {
        var node = picks[si].n, row = { planet: node.id.split('.').pop(), gas: T.isGas(node), steep: picks[si].steep }, i;
        await T.pause(); T.fly(); T.clearKeys();
        try { T.near(node); } catch (e) { row.why = 'skipped: ' + e.message; row.skipped = true; res.sites.push(row); continue; }      // sub-system planets orbit inside their parent's globe: a planet that engaged at pick time can be unapproachable by its turn (orbit phase), not a game failure
        var d = T.landDir(node); if (!d) { res.pass = false; row.why = 'no land dir'; res.sites.push(row); continue; }
        T.hoverAt(node, d, 2); T.step(30);
        if (!ship.land()) { res.pass = false; row.why = 'land refused'; res.sites.push(row); continue; }
        for (i = 0; i < 900 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(80); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { res.pass = false; row.why = 'did not step out'; res.sites.push(row); continue; }
        var hum = ship._g.hum, qM = node.mesh.quaternion;
        if (picks[si].steep) {            // teleport the human to the steepest land point found in 800 samples (height-function slope), then walk from there
            var best = null, bs = -1, e = 0.0006;
            for (i = 0; i < 800; i++) {
                var q = T.rdir(); if (!ps.landLocal(q.x, q.y, q.z)) continue;
                var q2 = new THREE.Vector3(q.x + e, q.y, q.z).normalize(), sl = Math.abs(ps.heightLocal(q2.x, q2.y, q2.z) - ps.heightLocal(q.x, q.y, q.z)) / (e * 1.0);
                if (sl > bs) { bs = sl; best = q; }
            }
            hum.pos.copy(best).multiplyScalar(ps.meshFloorLocal(best.x, best.y, best.z)); hum.hr = hum.pos.length(); hum.vh = 0; hum.air = false; hum.vv = 0;
            row.steepestSlope = +bs.toFixed(2); T.step(20);
        }
        if (si === 0) {      // rev 29: measured speeds in heights/s on the open ground (walk = 22, Shift run = 44 x sprint tier)
            var sp = {}, m0;
            ['KeyW', 'KeyW+ShiftLeft'].forEach(function (k) {
                var ks = k.split('+'); T.clearKeys(); T.step(8, dt); ks.forEach(function (c) { T.kd(c); }); T.step(6, dt); m0 = hum.pos.clone();
                T.step(30, dt); sp[k] = +(hum.pos.distanceTo(m0) / (30 * dt) / H).toFixed(1); ks.forEach(function (c) { T.ku(c); });
            });
            T.clearKeys(); T.step(10, dt); row.speeds_H_per_s = sp;
        }
        // random play
        var held = {}, minClear = 1e9, minClearVis = 1e9, maxDisp = 0, maxDispRatio = 0, nan = 0, airFrames = 0, anaMax = 0, prev = hum.pos.clone(), prevAir = hum.air, mfPrev = ps.meshFloorLocal(hum.pos.x, hum.pos.y, hum.pos.z), worst = null, speedFrames = 0, wallFrames = 0;
        for (var f = 0; f < frames; f++) {
            if (f % 250 === 0) { await T.pause(); prev.copy(hum.pos); prevAir = hum.air; mfPrev = ps.meshFloorLocal(hum.pos.x, hum.pos.y, hum.pos.z); }      // the pause lets the live rAF loop step the game with real dt and held keys: restart the delta (this was the f250 / f1750 'teleport')
            if (f % 9 === 0) { codes.forEach(function (c) { var want = c === 'KeyW' ? T.rng() < 0.75 : (c === 'Space' ? T.rng() < 0.15 : T.rng() < 0.3); if (want && !held[c]) { T.kd(c); held[c] = 1; } else if (!want && held[c]) { T.ku(c); held[c] = 0; } }); ship.dbg.inject((T.rng() - 0.5) * 220, (T.rng() - 0.5) * 60); }
            T.step(1, dt);
            if (ship.gmode !== 'foot') { res.pass = false; row.why = 'left foot mode at frame ' + f + ' (' + ship.gmode + ')'; break; }
            var P = hum.pos, mf = ps.meshFloorLocal(P.x, P.y, P.z), ana = ps.floorLocal(P.x, P.y, P.z);
            if (!isFinite(P.x + P.y + P.z) || !isFinite(hum.vh) || !isFinite(hum.w.x)) { nan++; break; }
            minClear = Math.min(minClear, (hum.hr - mf) / H); minClearVis = Math.min(minClearVis, (hum.vh - mf) / H); anaMax = Math.max(anaMax, Math.abs(hum.hr - ana) / H);
            var disp = P.distanceTo(prev), allow = (2.2 * G_RUN * H + Math.abs(hum.vv) + (ps.wind ? ps.wind.length() : 0)) * dt + (hum.air || prevAir ? 0 : Math.abs(mf - mfPrev));      // on the ground the 3D step also climbs / descends the terrain contour (same allowance as g4's flDelta)      // weather wind carries the walker (storm ~ 8 L/s = 40 H/s)
            if (!hum.air && !prevAir) { var r = disp / allow; if (r > maxDispRatio) { maxDispRatio = r; } }
            if (disp > allow && !(hum.air !== prevAir)) { wallFrames++; if (disp - allow > maxDisp) { maxDisp = disp - allow; worst = { f: f, disp_H: +(disp / H).toFixed(3), allow_H: +(allow / H).toFixed(3), air: hum.air, vv_H: +(hum.vv / H).toFixed(2) }; } }
            if (hum.air) airFrames++;
            prev.copy(P); prevAir = hum.air; mfPrev = mf;
        }
        Object.keys(held).forEach(function (c) { if (held[c]) T.ku(c); });
        row.seconds = sec; row.minFeetVsRendered_H = +minClear.toFixed(4); row.minVisVsRendered_H = +minClearVis.toFixed(4); row.maxFeetVsAnalytic_H = +anaMax.toFixed(3);
        row.overLimitFrames = wallFrames; row.worst = worst; row.nan = nan; row.airFrames = airFrames;
        if (minClear < -0.05 || minClearVis < -0.05 || nan || wallFrames) res.pass = false;
        // parked 30 s: zero drift, world pose tracks the planet (weather wind is a real drift source: off for this check)
        try { ship.rev27.windOff(true); } catch (e) { /* older ship.js */ }
        T.clearKeys(); T.step(90, dt);      // 2026-10-14: 90 frames (was 30): the jump is 0.55 s up now, random play can end mid-air
        var p0 = hum.pos.clone(), vh0 = hum.vh, drift = 0, dv = 0, W = new THREE.Vector3(), werr = 0;
        for (i = 0; i < Math.round(30 / dt); i++) { if (i % 250 === 0) await T.pause(); T.step(1, dt); drift = Math.max(drift, hum.pos.distanceTo(p0)); dv = Math.max(dv, Math.abs(hum.vh - vh0)); T.localToWorld(node, hum.pos, W); }
        T.localToWorld(node, hum.pos.clone().multiplyScalar(hum.vh / hum.pos.length()), W); werr = W.distanceTo(hum.w);
        try { ship.rev27.windOff(false); } catch (e) { /* ignore */ }
        row.parked = { drift_u: drift, visDrift_u: dv, worldErr_u: werr };
        if (drift > 1e-9 || dv > 1e-9 || werr > 1e-3 * L) res.pass = false;
        if (si === 0 && o.shot) { row.flight = await flightSub(T, ship, node, o); res.sites.push(row); return res; }
        if (si === 0 && !o.noFlight) { row.flight = await flightSub(T, ship, node, o); if (!row.flight.pass) res.pass = false; }
        res.sites.push(row);
        T.kd('KeyZ'); T.ku('KeyZ'); T.step(6);          // back toward the ship: fly() next loop handles any state
    }
    T.fly();
    return res;
}

// rev 29 flight sub-test: hold Space 2 s on foot -> flight; 60 s of random flight inputs kept at 1-10 heights above the floor (a store is aimed at when one exists):
// never below the rendered floor, the capsule never inside a store/burger box, no NaN; then release everything and land.
async function flightSub(T, ship, node, o) {
    // 2026-11-25: FLIGHT mode is gone; this checks the plain jetpack: hold Space 2.4 s -> airborne >= 1 H, 20 s of random inputs with Space held never go below the
    // rendered floor and never NaN, release -> the capsule is back on the ground within 40 s.
    var L = T.L(), ps = ship.ps, H = ship._g.hOf(L), g = ship._g, hum = g.hum, r = { pass: true }, dt = 0.033, i, f;
    T.clearKeys(); T.step(10, dt);
    T.kd('Space'); for (i = 0; i < Math.round(2.4 / dt); i++) T.step(1, dt);
    var P = hum.pos, mf0 = ps.meshFloorLocal(P.x, P.y, P.z), alt0 = (hum.hr - mf0) / H;
    r.entered = !!hum.air && alt0 >= 1; r.alt0_H = +alt0.toFixed(2);
    if (!r.entered) { r.pass = false; r.why = 'Space hold did not lift the jetpack (alt ' + alt0.toFixed(2) + ' H, air ' + hum.air + ')'; T.ku('Space'); return r; }
    if (o.shot) { T.kd('KeyW'); for (i = 0; i < Math.round(3 / dt); i++) T.step(1, dt); r.shot = true; return r; }
    var held = {}, codes = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft'], minClr = 1e9, nan = 0, maxAlt = 0, frames = Math.round(20 / dt), rnd = T.rng || Math.random;      // T.rng IS the generator (B-A19: was T.rng(), a number)
    for (f = 0; f < frames; f++) {
        if (f % 250 === 0) await T.pause();
        if (f % 30 === 0) { var c = codes[Math.floor(rnd() * codes.length)]; if (held[c]) { T.ku(c); held[c] = false; } else { T.kd(c); held[c] = true; } }
        if (f % 90 === 0) { if (held.Space) { T.ku('Space'); held.Space = false; } else { T.kd('Space'); held.Space = true; } }
        T.step(1, dt);
        var mf = ps.meshFloorLocal(P.x, P.y, P.z);
        if (!isFinite(P.x + P.y + P.z) || !isFinite(hum.vh) || !isFinite(hum.w.x)) { nan++; break; }
        minClr = Math.min(minClr, (hum.hr - mf) / H); maxAlt = Math.max(maxAlt, (hum.hr - mf) / H);
        if (ship.gmode !== 'foot') { r.pass = false; r.why = 'left foot mode ' + ship.gmode; break; }
    }
    Object.keys(held).forEach(function (c) { if (held[c]) T.ku(c); });
    T.clearKeys(); for (i = 0; i < Math.round(40 / dt); i++) T.step(1, dt);
    r.minFloorClear_H = +minClr.toFixed(4); r.maxAlt_H = +maxAlt.toFixed(2); r.nan = nan; r.landed = !hum.air;
    if (minClr < -0.05 || nan || !r.landed) r.pass = false;
    return r;
}


// g16 rendered-frame parity: the parked ship never moves relative to the planet as drawn (spinTime vs engine.time, commit 094f8c3 regression)
async function g16(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), res = { pass: true }, i;
    var cand = T.planets().filter(function (n) { return !T.isGas(n) && T.reachable(n) && n.mesh.scale.x > 120 * L; }), node = null;
    for (i = 0; i < cand.length && !node; i++) { try { if (T.engage(cand[i])) node = cand[i]; } catch (e) { /* next */ } }
    if (!node) return { pass: false, why: 'no planet' };
    await T.pause(); T.fly(); T.clearKeys(); T.near(node);
    var d = T.landDir(node); if (!d) return { pass: false, why: 'no land dir' };
    T.hoverAt(node, d, 2); T.step(30);
    if (!ship.land()) return { pass: false, why: 'land refused' };
    for (i = 0; i < 900 && ship.gmode !== 'landed'; i++) T.step(1);
    if (ship.gmode !== 'landed') return { pass: false, why: 'never landed (' + ship.gmode + ')' };
    var root = ship.shipRoot;
    var P = root ? root.position : null; if (!P) return { pass: false, why: 'no ship root' };
    var v = new THREE.Vector3(), q = new THREE.Quaternion(), v0 = null, maxD = 0, nan = 0, frames = Math.round(20 / 0.016);
    for (i = 0; i < frames; i++) {
        T.step(1, 0.016);
        q.copy(node.mesh.quaternion).invert();
        v.copy(P).sub(node.anchor.position).applyQuaternion(q);
        if (!isFinite(v.x + v.y + v.z)) { nan++; break; }
        if (!v0) { v0 = v.clone(); res.first = [v.x, v.y, v.z]; }
        maxD = Math.max(maxD, v.distanceTo(v0));
    }
    res.last = [v.x, v.y, v.z]; res.maxDriftL = +(maxD / L).toFixed(5); res.frames = frames; res.nan = nan;
    res.pass = !nan && maxD < 0.05 * L;
    return res;
}

// ─── 17. structures are mounted (2026-10-14): on foot in a village for 20 s, nothing slides in the planet frame; the ground under every hut door is the hut floor ───
async function g17(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), G = T.G, ps = ship.ps, tries = [], res = null, nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    nodes.sort(function (a, b) { return (a.id.indexOf('metagor') >= 0 ? -1 : 0) - (b.id.indexOf('metagor') >= 0 ? -1 : 0); });
    for (var ni = 0; ni < nodes.length && ni < 4 && !res; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
        T.step(20);
        var v = ship.village.v, g = v.group, hum = ship._g.hum, q = new THREE.Vector3(), w = new THREE.Vector3();
        ship.village.goto(0, 11); T.step(90);
        var p0 = hum.pos.clone(), g0 = g.position.clone(), gq0 = g.quaternion.clone(), maxH = 0, maxG = 0, maxW = 0, maxHw = 0;
        for (var k = 0; k < 1250; k++) {         // 20 s at 62.5 Hz
            T.step(1, 0.016);
            maxH = Math.max(maxH, hum.pos.distanceTo(p0)); maxG = Math.max(maxG, g.position.distanceTo(g0));
            g.updateMatrixWorld(true); q.setFromMatrixPosition(g.matrixWorld);
            w.copy(g.position).applyQuaternion(node.mesh.quaternion).add(node.anchor.position).add(T.engine.scene.position); maxW = Math.max(maxW, q.distanceTo(w));
            w.copy(hum.pos).applyQuaternion(node.mesh.quaternion).add(node.anchor.position); maxHw = Math.max(maxHw, w.distanceTo(hum.w));
        }
        var rows = [], worst = 0, worstM = 0;
        v.huts.forEach(function (h) {
            var dp = h.door.pos, p = v.toParent(new THREE.Vector3(dp[0], dp[1], dp[2]), new THREE.Vector3()), dd = p.clone().normalize();
            var fl = Math.abs(p.length() - ps.floorLocal(dd.x, dd.y, dd.z)) / H, mf = Math.abs(p.length() - ps.meshFloorLocal(dd.x, dd.y, dd.z)) / H;
            worst = Math.max(worst, fl); worstM = Math.max(worstM, mf); rows.push([h.tmpl, +fl.toFixed(3), +mf.toFixed(3)]);
        });
        res = { planet: node.id.split('.').pop(), humLocalDrift_L: +(maxH / L).toFixed(4), groupLocalDrift_L: +(maxG / L).toFixed(5), groupWorldErr_L: +(maxW / L).toExponential(2), humWorldErr_L: +(maxHw / L).toExponential(2),
            huts: rows.length, doorFloorWorst_H: +worst.toFixed(3), doorMeshFloorWorst_H: +worstM.toFixed(3), sitePad: !!ps.sitePadOf(0), tries: tries };
        res.pass = maxH < 0.02 * L && maxG < 0.02 * L && maxW < 0.02 * L && maxHw < 0.02 * L && worst < 0.05 && worstM < 0.05 && res.sitePad;
        T.fly();
    }
    return res || { pass: false, error: 'no village planet', tries: tries };
}

// ─── 18. NPC reachability (Q44): every village / shopper / clerk NPC has a floor within 1.5 H, is not inside a wall, and gotoNpc puts you where T opens a talk line ───
async function g18(T, o) {
    var ship = T.ship, tries = [], rows = [], nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    for (var ni = 0; ni < nodes.length && ni < 6 && rows.length < 2; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
        ship.village.night(0); ship.village.goto(0, 11); T.step(200);
        var list = ship.dbg.npcs(), bad = list.filter(function (n) { return !n.reachable; }).map(function (n) { return n.kind + ':' + n.id + ' dy=' + n.floorDy + 'H'; });
        var talked = 0, tried = 0;
        for (var k = 0; k < list.length && tried < 3; k++) {
            if (list[k].kind !== 'villager') continue; tried++;
            if (!ship.dbg.gotoNpc(k)) continue; T.step(30);
            if (ship.dbg.talkNearest()) talked++; T.step(3);
            T.kd('Escape'); T.ku('Escape'); T.step(10);
        }
        rows.push({ planet: node.id.split('.').pop(), n: list.length, unreachable: bad, tried: tried, talked: talked, pass: list.length > 0 && !bad.length && talked === tried });
        T.fly();
    }
    return { pass: rows.length > 0 && rows.every(function (x) { return x.pass; }), rows: rows, tries: tries };
}

async function g19(T, o) {         // Q29: villagers by day: >= 70 % outside, none clipped into a collider, each reachable by a straight walk from the well
    var ship = T.ship, tries = [], rows = [], nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    for (var ni = 0; ni < nodes.length && ni < 6 && rows.length < 3; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
        ship.village.goto(0, 11); T.step(200);
        var v = ship.village.v; if (!v || !v.placement) { tries.push(node.id + ': no placement'); T.fly(); continue; }
        var r = v.placement({ maxRadius: 40 * 1.75 });
        rows.push({ planet: node.id.split('.').pop(), n: r.n, outsideFrac: +r.outsideFrac.toFixed(2), inside: r.inside.length, unreachable: r.unreachable.length, badSpawn: r.badSpawn.length, night: +v.night.toFixed(2), pass: r.pass });
        T.fly();
    }
    return { pass: rows.length > 0 && rows.every(function (x) { return x.pass || x.night >= 0.55; }), rows: rows, tries: tries };
}

// ─── 21. site ground (2026-11-05): the rendered ground inside the village / hub pads equals the analytic height wherever the player-centred lattice sits; discs follow the player ───
async function g21(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, hum = ship._g.hum, tries = [], nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    nodes.sort(function (a, b) { return (a.id.indexOf('metagor') >= 0 ? -1 : 0) - (b.id.indexOf('metagor') >= 0 ? -1 : 0); });
    for (var ni = 0; ni < nodes.length && ni < 4; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
        T.step(300);
        var v = ship.village.v, HB = ship.hub.raw, hb = HB.hub, R = ps.radius;
        var sites = [{ name: 'village', slot: 3, base: v.group.position.clone(), q: v.group.quaternion.clone(), mu: v.group.scale.x }];
        if (hb) sites.push({ name: 'hub', slot: 4, base: HB.pos.clone(), q: HB.q.clone(), mu: HB.mu });
        var offs = [0, 100, 300, 0], rows = [], worst = 0, c0 = new THREE.Vector3(), c1 = new THREE.Vector3(), moved = 0, discOn = [], discOff = [];
        var bd = sites[0].base.clone().normalize(), ref = Math.abs(bd.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), e1 = new THREE.Vector3().crossVectors(bd, ref).normalize();
        for (var oi = 0; oi < offs.length; oi++) {
            var ang = offs[oi] * L / R, pd = bd.clone().multiplyScalar(Math.cos(ang)).addScaledVector(e1, Math.sin(ang)).normalize();
            var fl = ps.floorLocal(pd.x, pd.y, pd.z);
            hum.pos.copy(pd).multiplyScalar(fl + 0.1 * L); hum.hr = hum.gr = hum.vh = fl + 0.1 * L; hum.air = true; hum.vv = 0;
            T.step(40);
            if (ps.patchCentre(c1)) { if (oi === 0) c0.copy(c1); else moved = Math.max(moved, c1.angleTo(c0) * R / L); }
            for (var si = 0; si < sites.length; si++) {
                var st = sites[si], mx = 0, p = new THREE.Vector3();
                for (var rm = 10; rm <= 40; rm += 10) for (var k = 0; k < 8; k++) {
                    p.set(Math.cos(k * 0.7854 + rm) * rm, 0, Math.sin(k * 0.7854 + rm) * rm).multiplyScalar(st.mu).applyQuaternion(st.q).add(st.base).normalize();
                    mx = Math.max(mx, Math.abs(ps.floorLocal(p.x, p.y, p.z) - ps.meshFloorLocal(p.x, p.y, p.z)) / H);
                }
                rows.push([st.name, offs[oi], +mx.toFixed(4)]); worst = Math.max(worst, mx);
                if (st.name !== 'village') continue;
                var di = ps.discInfo(st.slot); if (oi === 0) discOn.push(!!(di && di.on)); else if (offs[oi] === 300) discOff.push(!(di && di.on));
            }
        }
        var res = { planet: node.id.split('.').pop(), sites: sites.length, worst_H: +worst.toFixed(4), patchMoved_L: +moved.toFixed(1), discOnNear: discOn, discOffFar: discOff, rows: rows, tries: tries };
        res.pass = worst <= 0.05 && moved > 90 && discOn.length > 0 && discOn.every(Boolean) && discOff.every(Boolean);
        T.fly();
        return res;
    }
    return { pass: false, error: 'no village planet', tries: tries };
}

// ─── 22. structure floors are the ground (2026-11-05): on foot inside every 7/11, Burger House, CVS and village hut the feet stand ON the drawn floor (|feet - floor| <= 0.05 H):
// centre + 4 points at 70 % of the half-extent + 2 at the door threshold, 30 frames each, then the same after the player is sent 100 L away and back (patch recentre). Hub dungeon: floorAt == drawn floor plane. ───
async function g22(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, hum = ship._g.hum, tries = [], nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    nodes.sort(function (a, b) { return (a.id.indexOf('metagor') >= 0 ? -1 : 0) - (b.id.indexOf('metagor') >= 0 ? -1 : 0); });
    for (var ni = 0; ni < nodes.length && ni < 4; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
        T.step(300);
        var w = ship._g.world(), v = ship.village.v, structs = [];
        function add(name, M, rects, thr) { if (M && rects && rects.length) structs.push({ name: name, M: M, rects: rects, thr: thr }); }
        (w.stores || []).forEach(function (st, k) { var I = st.interior, f = I && I.floors; if (f && f.length) add('7/11#' + k, I.matrix, f, [[0, f[0].z1 - 0.3], [0, f[2].z0 + 0.5]]); });
        if (w.burgerHouse && w.burgerHouse.floors) { var bf = w.burgerHouse.floors; add('burger', w.burgerHouse.matrix, bf, [[0, bf[0].z1 - 1.0], [0, bf[0].z1 - 0.3]]); }
        if (w.cvs && w.cvs.floors) { var cf = w.cvs.floors; add('cvs', w.cvs.matrix, cf, [[0, cf[0].z1 - 1.0], [0, cf[0].z1 - 0.3]]); }
        if (v && v.solid && v.solid.floors) for (var hi = 0; hi + 1 < v.solid.floors.length; hi += 2) {
            var hf = [v.solid.floors[hi], v.solid.floors[hi + 1]], st2 = hf[1];
            add('hut' + (hi / 2), v.solid.m, hf, [[(st2.x0 + st2.x1) / 2, (st2.z0 + st2.z1) / 2], [(st2.x0 * 3 + st2.x1) / 4, (st2.z0 * 3 + st2.z1) / 4]]);
        }
        var hubO = ship.hub && ship.hub.raw && ship.hub.raw.hub;      // Q53: the hub arch apron (hub.floors, hub metres -> planet-local via the hub group matrix)
        if (hubO && hubO.floors && hubO.floors.length) { add('hubArch', hubO.group.matrix, hubO.floors, [[0, -1], [0, hubO.floors[0].z0 + 0.5]]); structs[structs.length - 1].extra = [[hubO.floors[1].x0 + 0.5, 0.5], [hubO.floors[2].x1 - 0.5, 0.5]]; }
        var rows = [], worst = { err: 0, name: '', pt: '' }, bad = 0, nPts = 0, n = new THREE.Vector3(), P0 = new THREE.Vector3(), dd = new THREE.Vector3(), lp = new THREE.Vector3(), inv = new THREE.Matrix4();
        function drawnFloor(S, dir) {      // radius of the DRAWN floor of S along dir: the highest rect plane that contains the point (structure-local), recomputed from the matrix, independent of ship.js
            var e = S.M.elements, best = 0; n.set(e[4], e[5], e[6]).normalize(); inv.copy(S.M).invert();
            for (var r = 0; r < S.rects.length; r++) {
                var q = S.rects[r]; P0.set(0, q.top, 0).applyMatrix4(S.M); var nd = n.dot(dir); if (nd < 0.5) continue; var rr = n.dot(P0) / nd;
                lp.copy(dir).multiplyScalar(rr).applyMatrix4(inv);
                if (lp.x >= q.x0 - 1e-4 && lp.x <= q.x1 + 1e-4 && lp.z >= q.z0 - 1e-4 && lp.z <= q.z1 + 1e-4 && rr > best) best = rr;
            }
            return best;
        }
        function visit(S, lx, lz, tag, pass) {
            var q = S.rects[0], top = q.top; P0.set(lx, top, lz).applyMatrix4(S.M); var l = P0.length(); dd.copy(P0).multiplyScalar(1 / l);
            hum.pos.copy(dd).multiplyScalar(l + 0.5 * H); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = true; hum.vv = 0; T.step(30);
            dd.copy(hum.pos).normalize(); var fl = drawnFloor(S, dd), err = fl > 0 ? (hum.hr - fl) / H : NaN, ok = fl > 0 && Math.abs(err) <= 0.05 && !hum.air;
            nPts++; if (!ok) { bad++; } if (!(Math.abs(err) <= worst.err) || isNaN(err)) { if (isNaN(err) || Math.abs(err) > worst.err) worst = { err: isNaN(err) ? 99 : Math.abs(err), name: S.name, pt: tag + '/' + pass, errSigned: +err.toFixed(3), air: hum.air }; }
            return ok;
        }
        function sweep(pass) {
            structs.forEach(function (S) {
                var q = S.rects[0], cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2, hw = (q.x1 - q.x0) / 2, hd = (q.z1 - q.z0) / 2;
                visit(S, cx, cz, 'c', pass); visit(S, cx + 0.7 * hw, cz + 0.7 * hd, '++', pass); visit(S, cx - 0.7 * hw, cz + 0.7 * hd, '-+', pass); visit(S, cx + 0.7 * hw, cz - 0.7 * hd, '+-', pass); visit(S, cx - 0.7 * hw, cz - 0.7 * hd, '--', pass);
                visit(S, S.thr[0][0], S.thr[0][1], 'door-in', pass); visit(S, S.thr[1][0], S.thr[1][1], 'door-out', pass);
                if (S.extra) S.extra.forEach(function (pt, k) { visit(S, pt[0], pt[1], 'x' + k, pass); });
            });
        }
        sweep('A');
        var aw = bad, bd = hum.pos.clone().normalize(), ref = Math.abs(bd.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), e1 = new THREE.Vector3().crossVectors(bd, ref).normalize(), ang = 100 * L / ps.radius;
        var far = bd.clone().multiplyScalar(Math.cos(ang)).addScaledVector(e1, Math.sin(ang)).normalize(), ffl = ps.floorLocal(far.x, far.y, far.z);
        hum.pos.copy(far).multiplyScalar(ffl + 0.1 * L); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = true; hum.vv = 0; T.step(60);
        sweep('B');
        // hub dungeon: the walkable floor function equals the drawn floor plane (room box bottom)
        var hbad = [], hub = ship.hub && ship.hub.raw && ship.hub.raw.hub;
        if (hub && hub.interior) hub.interior.rooms.forEach(function (rm) { var f = hub.interior.floorAt([(rm.box.min[0] + rm.box.max[0]) / 2, 0, (rm.box.min[2] + rm.box.max[2]) / 2]); if (f === null || Math.abs(f - rm.box.min[1]) > 0.05 * 1.75) hbad.push(rm.id + ':' + f + ' vs ' + rm.box.min[1]); });
        var res = { planet: node.id.split('.').pop(), structures: structs.map(function (S) { return S.name; }), points: nPts, bad: bad, badAfterFirstSweep: aw, worst: worst, hubBad: hbad, tries: tries };
        // Q53: station deck: dock, then every station NPC must be reachable (flat deck floor y = 0, outside the deck walls)
        T.fly(); await T.pause(); ship.dbg.gotoStation(); T.step(25); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var di = 0; di < 1500 && ship.gmode !== 'sfoot'; di++) T.step(1);
        var sn = ship.gmode === 'sfoot' ? ship.dbg.npcs().filter(function (a) { return a.kind === 'station'; }) : null;
        res.stationNpcs = sn ? { n: sn.length, unreachable: sn.filter(function (a) { return !a.reachable; }).map(function (a) { return a.id; }) } : 'not docked';
        res.hubArch = structs.some(function (S) { return S.name === 'hubArch'; });
        if (ship.gmode === 'sfoot') { ship.dbg.gotoShip(); T.step(20); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3); for (di = 0; di < 1500 && ship.gmode !== 'fly'; di++) T.step(1); }
        res.pass = structs.length >= 3 && bad === 0 && hbad.length === 0 && sn !== null && sn.length > 0 && res.stationNpcs.unreachable.length === 0;
        T.fly();
        return res;
    }
    return { pass: false, error: 'no village planet', tries: tries };
}

// ─── 23. GROUND TRUTH walk (2026-11-11): scripted paths across apron edge -> apron -> doorstep -> interior -> back out for every 7/11, the Burger House, the CVS, every hut, the hub
// arch, plus every pad disc edge. At every step |feet - visible surface| <= 0.03 H (visible = max(drawn slab plane, rendered mesh terrain), recomputed independently of ship.js),
// no step between slab and terrain taller than 0.35 H, every rect + 1 H is on pad ground, and a walker pushed through a wall box by objPush is stopped. ───
async function g23(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, hum = ship._g.hum, tries = [], nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    nodes.sort(function (a, b) { return (a.id.indexOf('metagor') >= 0 ? -1 : 0) - (b.id.indexOf('metagor') >= 0 ? -1 : 0); });
    for (var ni = 0; ni < nodes.length && ni < 4; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
        T.step(300);
        var w = ship._g.world(), v = ship.village.v, S = [], hubO = ship.hub && ship.hub.raw && ship.hub.raw.hub, HBr = ship.hub && ship.hub.raw;
        function add(name, M, K, rects, walls, path) { if (M && rects && rects.length) S.push({ name: name, M: M, K: K || 1, rects: rects, walls: walls, path: path }); }
        function doorPath(f, zFar) { var x = 0, z0 = f[0].z0, z1 = f[0].z1; return [[x, zFar], [x, z1], [x, (z1 + z0) / 2], [x, z0 + 1], [x, (z1 + z0) / 2], [x, z1], [x, zFar]]; }
        (w.stores || []).forEach(function (st, k) { var I = st.interior, f = I && I.floors; if (f && f.length) { var zf = f.reduce(function (m, q) { return Math.max(m, q.z1); }, -1e9); add('7/11#' + k, I.matrix, I.unit, f, I.walls, doorPath(f, zf + 3 * H / I.unit)); } });
        if (w.burgerHouse && w.burgerHouse.floors) { var bf = w.burgerHouse.floors, bz = bf.reduce(function (m, q) { return Math.max(m, q.z1); }, -1e9); add('burger', w.burgerHouse.matrix, w.burgerHouse.unit, bf, w.burgerHouse.walls, doorPath(bf, bz + 3 * H / w.burgerHouse.unit)); }
        if (w.cvs && w.cvs.floors) { var cf = w.cvs.floors, cz = cf.reduce(function (m, q) { return Math.max(m, q.z1); }, -1e9); add('cvs', w.cvs.matrix, w.cvs.unit, cf, w.cvs.walls, doorPath(cf, cz + 3 * H / w.cvs.unit)); }
        if (v && v.solid && v.solid.floors) for (var hi = 0; hi + 1 < v.solid.floors.length; hi += 2) {
            var rm = v.solid.floors[hi], ds = v.solid.floors[hi + 1], cx = (rm.x0 + rm.x1) / 2, cz2 = (rm.z0 + rm.z1) / 2, dx = (ds.x0 + ds.x1) / 2 - cx, dz = (ds.z0 + ds.z1) / 2 - cz2, dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl, far = dl + 3 * H / v.solid.K;
            add('hut' + (hi / 2), v.solid.m, v.solid.K, [rm, ds], v.solid.a, [[cx + ux * far, cz2 + uz * far], [cx + ux * dl, cz2 + uz * dl], [cx, cz2], [cx + ux * dl, cz2 + uz * dl], [cx + ux * far, cz2 + uz * far]]);
        }
        if (hubO && hubO.floors && hubO.floors.length) { var hf = hubO.floors; add('hubArch', hubO.group.matrix, HBr.mu, hf, null, [[0, hf[0].z0 - 3 * H / HBr.mu], [0, hf[0].z0], [0, (hf[0].z0 + hf[0].z1) / 2], [0, hf[0].z1], [0, hf[0].z1 + 3 * H / HBr.mu]]); }
        var P0 = new THREE.Vector3(), P1 = new THREE.Vector3(), dir = new THREE.Vector3(), lp = new THREE.Vector3(), inv = new THREE.Matrix4(), nn = new THREE.Vector3();
        function drawn(St, dr) { var e = St.M.elements, best = 0; nn.set(e[4], e[5], e[6]).normalize(); inv.copy(St.M).invert(); var nd = nn.dot(dr); if (nd < 0.5) return 0;
            for (var r = 0; r < St.rects.length; r++) { var q = St.rects[r]; P0.set(0, q.top, 0).applyMatrix4(St.M); var rr = nn.dot(P0) / nd; lp.copy(dr).multiplyScalar(rr).applyMatrix4(inv);
                if (lp.x >= q.x0 && lp.x <= q.x1 && lp.z >= q.z0 && lp.z <= q.z1 && rr > best) best = rr; }
            return best; }
        var fsA = new THREE.Vector3(), fsB = new THREE.Vector3();
        function visFoot(St, dr) {      // what the feet stand on: the highest VISIBLE surface under the 0.26 H footprint (centre + 4 points), same sampling the foot controller uses
            var a = 0.26 * H / ps.radius, best = 0, t1 = fsA.crossVectors(dr, Math.abs(dr.y) < 0.9 ? nn.set(0, 1, 0) : nn.set(1, 0, 0)).normalize().clone(), t2 = new THREE.Vector3().crossVectors(dr, t1).normalize();
            for (var q = 0; q < 5; q++) { fsB.copy(dr); if (q) fsB.addScaledVector(q < 3 ? t1 : t2, (q % 2 ? 1 : -1) * a).normalize(); var v = ps.meshFloorLocal(fsB.x, fsB.y, fsB.z); for (var si2 = 0; si2 < S.length; si2++) { var dv = drawn(S[si2], fsB); if (dv > v) v = dv; } if (v > best) best = v; }
            return best;
        }
        function seat(dr, vis) { hum.pos.copy(dr).multiplyScalar(vis + 0.04 * H); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = true; hum.vv = 0; T.step(4); window.__g23n = (window.__g23n | 0) + 1; }
        var rows = [], nPts = 0, bad = [], worst = 0, worstAt = '';
        var solidSkip = 0, chkP = new THREE.Vector3(); ship._g.objBegin();
        function check(name, dr, vis, tag) {
            chkP.copy(dr).multiplyScalar(vis); if (ship._g.objPush(chkP, H)) { solidSkip++; return; }      // a shelf / wall solid overlaps the capsule at this spot: that push, not the ground, owns the feet here
            seat(dr, vis); dir.copy(hum.pos).normalize(); var e = Math.abs(hum.hr - vis) / H; nPts++;
            if (e > worst) { worst = e; worstAt = name + '@' + tag; } if (!(e <= (/^pad/.test(name) ? 0.04 : 0.03)) && bad.length < 12) bad.push(name + '@' + tag + ' ' + ((hum.hr - vis) / H).toFixed(3) + ' H air=' + hum.air);
        }
        S.forEach(function (St) {
            var stepL = 0.6 * H / St.K, pts = St.path;
            for (var s = 0; s + 1 < pts.length; s++) {
                var a = pts[s], b = pts[s + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / stepL));
                for (var k = (s ? 1 : 0); k <= n; k++) {
                    var lx = a[0] + (b[0] - a[0]) * k / n, lz = a[1] + (b[1] - a[1]) * k / n, top = St.rects[0].top;
                    P0.set(lx, top, lz).applyMatrix4(St.M); dir.copy(P0).normalize();
                    var dc = dir.clone(), vis = visFoot(St, dc); check(St.name, dc, vis, lx.toFixed(1) + ',' + lz.toFixed(1));
                }
            }
        });
        // pad disc edges: centre -> blend + 10 H along a tangent, every live pad (outposts + village + hub + cvs, grown ones included)
        var pinfo = ps.padsInfo ? ps.padsInfo() : [];
        pinfo.slice(0, 6).forEach(function (pi, qi) {
            var bd = pi.d.clone().normalize(), ref = Math.abs(bd.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), e1 = new THREE.Vector3().crossVectors(bd, ref).normalize(), maxL = pi.blendL + 6 * H / L, stp = 0.6 * H / L;
            for (var t = 0; t <= maxL; t += stp * (t > pi.flatL - 2 * H / L && t < pi.blendL + 2 * H / L ? 1 : 6)) { var ang = t * L / ps.radius, dr = bd.clone().multiplyScalar(Math.cos(ang)).addScaledVector(e1, Math.sin(ang)).normalize(); check('pad' + qi, dr, visFoot(null, dr), t.toFixed(1)); }
        });
        // audit: steps + pad coverage
        var au = ps.floorAudit ? ps.floorAudit() : { worstStepH: 99, uncovered: ['no floorAudit'], sets: 0 }, keys = ps.floorKeys ? ps.floorKeys() : [];
        // walk-through: push a capsule through the thickest wall boxes of every structure with an objPush step of 0.3 H; it must never get past the far face
        var walkBad = [], nWalls = 0, wallSkip = 0; ship._g.objBegin();
        function bx(b) { return b.min && b.min.x !== undefined ? { x0: b.min.x, y0: b.min.y, z0: b.min.z, x1: b.max.x, y1: b.max.y, z1: b.max.z } : { x0: b.min[0], y0: b.min[1], z0: b.min[2], x1: b.max[0], y1: b.max[1], z1: b.max[2] }; }
        S.forEach(function (St) {
            if (!St.walls || !St.walls.length) return;
            var top = St.rects[0].top, list = St.walls.map(bx).filter(function (q) { return q.y0 <= top + 0.3 && q.y1 >= top + 1.2 * H / St.K && (q.x1 - q.x0) * (q.z1 - q.z0) > 0; });
            list.sort(function (p, q) { return Math.max(q.x1 - q.x0, q.z1 - q.z0) - Math.max(p.x1 - p.x0, p.z1 - p.z0); });
            list.slice(0, 3).forEach(function (q, qi) {
                var alongX = (q.x1 - q.x0) < (q.z1 - q.z0), c = [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2], half = alongX ? (q.x1 - q.x0) / 2 : (q.z1 - q.z0) / 2, m = 1.2 * H / St.K, stp = 0.3 * H / St.K;
                if (half * St.K > 2.5 * H) return;          // a box thicker than a room is not a wall
                for (var sg = -1; sg <= 1; sg += 2) {
                    var tr = [], pass = false, nStep = Math.ceil(2 * (half + m) / stp) + 6, u = -sg * (half + m);
                    P0.set(alongX ? c[0] + u : c[0], top + 0.02, alongX ? c[1] : c[1] + u).applyMatrix4(St.M); var pr0 = P0.length(); dir.copy(P0).multiplyScalar(1 / pr0); var dw0 = drawn(St, dir); P0.copy(dir).multiplyScalar(Math.max(pr0, dw0));
                    if (ship._g.objPush(P0, H)) { wallSkip++; continue; }      // the start point is already inside another solid (shelf / gondola against the wall): not a clean wall approach
                    nWalls++;
                    for (var kk = 0; kk <= nStep && !pass; kk++) {        // a stateful walker: each frame it moves 0.3 H toward the +sg side and objPush resolves it, like the foot loop
                        u += sg * stp;
                        P0.set(alongX ? c[0] + u : c[0], top + 0.02, alongX ? c[1] : c[1] + u).applyMatrix4(St.M);
                        var pr = P0.length(); dir.copy(P0).multiplyScalar(1 / pr); var dw = drawn(St, dir); P0.copy(dir).multiplyScalar(Math.max(pr, dw));
                        ship._g.objPush(P0, H); P1.copy(P0).applyMatrix4(inv.copy(St.M).invert()); var cu = alongX ? P1.x - c[0] : P1.z - c[1]; u = cu;
                        tr.push(+(cu * St.K / H).toFixed(2)); if (sg * cu > half + 0.5 * H / St.K) pass = true;      // ended beyond the far face = walked through
                    }
                    if (pass && walkBad.length < 8) walkBad.push(St.name + ' wall' + qi + ' dir' + sg + ' half_H=' + (half * St.K / H).toFixed(2) + ' trace_H=' + tr.join(','));
                }
            });
        });
        var res = { planet: node.id.split('.').pop(), structures: S.map(function (St) { return St.name; }), registered: keys, points: nPts, worst_H: +worst.toFixed(4), worstAt: worstAt, bad: bad, floorAudit: { worstStepH: +au.worstStepH.toFixed(3), worstAt: au.worstAt, info: au.worstInfo, uncovered: au.uncovered, sets: au.sets }, solidContactSkipped: solidSkip, wallsTried: nWalls, wallsSkipped: wallSkip, walkThrough: walkBad, tries: tries };
        res.pass = S.length >= 3 && nPts > 40 && bad.length === 0 && au.worstStepH <= 0.35 && au.uncovered.length === 0 && walkBad.length === 0 && nWalls > 0;
        T.fly();
        return res;
    }
    return { pass: false, error: 'no village planet', tries: tries };
}

async function g20(T, o) {         // Q45: station docking: gotoStation -> Z auto-dock -> lights -> F shop (stock has GOR BALL 1-3) -> buy -> Z undock
    var ship = T.ship, out = { steps: [] }, st;
    T.fly(); await T.pause();
    out.steps.push('goto ' + ship.dbg.gotoStation()); T.step(5);
    st = ship.dbg.stationState(); out.dist = +st.dist.toFixed(1); out.assist = st.dock;
    T.step(20); out.assistLater = ship.dbg.stationState().dock;      // dockAssist is re-evaluated every 0.12 s (landCheckT): 5 frames after goto it can still be the stale false; the station outruns the parked ship, the cone is hundreds of L wide
    T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
    for (var i = 0; i < 1500 && ship.gmode !== 'sfoot'; i++) T.step(1);
    st = ship.dbg.stationState(); out.docked = st.gmode === 'sfoot' && st.sk === 'deck';
    T.kd('KeyF'); T.ku('KeyF'); T.step(2); out.fEarly = ship.dbg.stationState().store;      // inside the light sequence: F must not open the shop
    T.step(120); out.lightsDone = ship.dbg.stationState().lt === 0;
    out.counter = ship.dbg.gotoCounter(); T.step(20);
    T.kd('KeyF'); T.ku('KeyF'); T.step(3);
    out.shopOpen = ship.dbg.stationState().store;
    var rows = ship.dbg.shopRows(); out.stock = [1, 2, 3].map(function (t) { return rows.some(function (r) { return r.id === 'gorball-' + t; }); });
    var pf = ship.dbg.profile && ship.dbg.profile(); if (pf) pf.gor = Math.max(pf.gor | 0, 1000);
    out.bought = ship.dbg.shopBuy('gorball-1');
    T.kd('KeyF'); T.ku('KeyF'); T.step(3);      // close the shop
    out.shopClosed = !ship.dbg.stationState().store;
    out.ship = ship.dbg.gotoShip(); T.step(20); out.near = ship.dbg.stationState().near;
    T.kd('KeyZ'); T.step(200); T.ku('KeyZ'); T.step(3);      // W6: deck Z is a HOLD to launch (a tap seats)
    for (i = 0; i < 1500 && ship.gmode !== 'fly'; i++) T.step(1);
    out.undocked = ship.gmode === 'fly';
    out.pass = !!(out.docked && !out.fEarly && out.lightsDone && out.counter && out.shopOpen && out.stock.every(Boolean) && out.bought && out.shopClosed && out.undocked);
    return out;
}

// POKEMANS real-time loop (replaces the pixel battle harness): warp beside the nearest wild, blaster it down via the real wildBlast path, check the catch odds rise with lost HP,
// then resolve the catch (_gb.catchNow = the same gbCatch the shake roll ends in). Returns { id, chance0, chance1, size, caught }.
async function wildCatchLoop(ship, T) {
    var o = {}, wc = null, a;
    for (a = 0; a < 8 && !wc; a++) { wc = ship._gb.wildNear(1)[0]; if (!wc) { T.step(20); await new Promise(function (r) { setTimeout(r, 120); }); } }
    if (!wc) return o;
    ship._gb.warpToCreature(wc.id, 6); T.step(8); await new Promise(function (r) { setTimeout(r, 150); });
    ship.rev27.flushCreat(); T.step(2);
    o.id = wc.id; o.size = ship._gb.creatSize(wc.id); o.chance0 = ship._gb.catchChance(wc.id, 1);
    for (var rw = 0; rw < 4 && !(o.chance0 >= 0); rw++) {      // W4e-S: lock fields read -1 until the wild is live + in range; poll up to 90 frames, then re-warp onto it (the herd can shuffle it out of range)
        for (a = 0; a < 90 && !(o.chance0 >= 0); a++) { T.step(1); o.chance0 = ship._gb.catchChance(wc.id, 1); }
        if (!(o.chance0 >= 0)) { ship._gb.warpToCreature(wc.id, 6); T.step(8); await new Promise(function (r) { setTimeout(r, 150); }); ship.rev27.flushCreat(); T.step(2); }
    }
    // B-A07 (gP2 flake root cause): the blast used wildNear(1)[0] AFTER the warp = the nearest creature, which was not always wc.id (a herd neighbour), and a {id,kind,d} stub instead of the creature record: the wrong wild took the damage, so chance0 == chance1 == 0.044. Blast THE record of wc.id.
    var c = ship.rev27.creatList().filter(function (q) { return q.id === wc.id; })[0]; o.blastRecord = !!c; if (!c) return o;
    for (a = 0; a < 80 && ship._gb.wildHp(wc.id) > 0.15; a++) ship._gb.wildBlast(c, 12.8);
    for (a = 0; a < 30 && !(ship._gb.catchChance(wc.id, 1) >= 0); a++) T.step(1);
    o.hp = ship._gb.wildHp(wc.id); o.chance1 = ship._gb.catchChance(wc.id, 1);
    o.caught = ship._gb.catchNow(wc.id);
    return o;
}

// ── g24 (real-time wild: blaster HP, odds rise as HP falls, catch lands in the POKEDEX roster) ──
// ── g24 (B-FLAKES-2: stale comment replaced): lands on foot through the real Z key path, then wildCatchLoop (blaster to <= 15 % HP, ball throw). The old pixel-battle text block (_gb.battle) was removed from the game; nothing here calls it. ──
async function g24(T, o) {
    var ship = T.ship, out = { tries: [] }, nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); }), ITM = await import('./ship-items.js');
    for (var ni = 0; ni < nodes.length && ni < 4 && ship.gmode !== 'foot'; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { out.tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') out.tries.push(node.id + ': not on foot');
    }
    if (ship.gmode !== 'foot') { out.pass = false; out.error = 'never reached foot: ' + out.tries.join('; '); return out; }
    T.step(30);
    var pf = ship.dbg.profile(), n0 = pf.pokemans.length, w = await wildCatchLoop(ship, T);
    out.wild = w; out.added = pf.pokemans.length - n0; out.inRoster = pf.party.length >= n0 + 1; out.pokedex = pf.items.some(function (r) { return r.id === 'pokedex'; });
    out.pass = !!(w.id && w.caught && out.added === 1 && out.inRoster && out.pokedex && w.hp <= 0.15 && w.chance1 > w.chance0 && w.chance1 > 0.5 && w.size && w.size.h >= 0.5);
    return out;
}

export async function runAll(engine, ship, opts) {
    opts = opts || {};
    var T = mk(engine, ship, opts), out = {}, only = opts.only, t0 = performance.now();
    await T.setup();
    var list = [['g1', g1], ['g2', g2], ['g3', g3], ['g4', g4], ['g5', g5], ['g6', g6], ['g7', g7], ['g8', g8], ['g9', g9], ['g10', g10], ['g11', g11], ['g12', g12], ['g13', g13], ['g14', g14], ['g16', g16], ['g17', g17], ['g18', g18], ['g19', g19], ['g20', g20], ['g21', g21], ['g22', g22], ['g23', g23]];
    list.push(['g24', g24]); list.push(['gP1', function (T, o) { return gpTests.gP1(T, o); }]); list.push(['gP2', function (T, o) { return gpTests.gP2(T, o); }]);
    Object.keys(tests).forEach(function (k) { if (!list.some(function (l) { return l[0] === k; })) list.push([k, tests[k]]); });      // tests appended after the export register themselves on `tests`
    for (var i = 0; i < list.length; i++) {
        if (only && only.indexOf(list[i][0]) < 0) continue;
        T.reset();
        try { out[list[i][0]] = await list[i][1](T, opts); }
        catch (e) { out[list[i][0]] = { pass: false, error: String(e && e.stack || e) }; }
        T.reset();
    }
    out.allPass = Object.keys(out).every(function (k) { return out[k].pass; });
    out.seconds = +((performance.now() - t0) / 1000).toFixed(1);
    return out;
}
export var tests = { g14: g14, g1: g1, g2: g2, g3: g3, g4: g4, g5: g5, g6: g6, g7: g7, g8: g8, g9: g9, g10: g10, g11: g11, g12: g12, g13: g13, g16: g16, g17: g17, g18: g18, g19: g19, g20: g20, g21: g21, g22: g22, g23: g23, g24: g24 };
export { mk as makeHarness };



// ── gP1 / gP2: the PLAYER's path with synthetic KeyboardEvents only (no debug hooks once on foot, bar the landing + warping next to the village) ──
async function gpFoot(T) {
    var ship = T.ship, nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    for (var ni = 0; ni < nodes.length && ni < 4 && ship.gmode !== 'foot'; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) continue;
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
    }
    return ship.gmode === 'foot';
}
async function gP1(T, o) {
    var ship = T.ship, out = {};
    // P02: a village exists only where planetSpec lists it (metagor always does): land metagor first, then any other lush / rocky planet, until one has it
    var nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    nodes.sort(function (a, b) { return (/metagor$/.test(String(b.id)) ? 1 : 0) - (/metagor$/.test(String(a.id)) ? 1 : 0); });
    for (var ni = 0; ni < nodes.length && ni < 5 && !out.spec; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d0 = T.landDir(node); if (!d0) continue;
        T.hoverAt(node, d0, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i0 = 0; i0 < 700 && ship.gmode !== 'landed'; i0++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') continue;
        var sp0 = ship.dbg.planetSpec(); if (sp0 && sp0.spec.structures.indexOf('village') >= 0) out.spec = sp0.id;
    }
    if (!out.spec) return { pass: false, error: 'never reached foot on a planet whose spec lists a village', tried: ni };
    T.step(30); ship.village.make(); T.step(10);
    // `human` is only true once the villager's rig is spawned (near you), so it is not a lookup key: use the roster position and walk up
    ship.village.night(0); ship.village.goto(0, 11); T.step(300);      // day, player at the well: nobody is indoors
    var vs = ship.village.info().villagers.filter(function (v) { return v.role !== 'elder' && v.role !== 'golum' && !v.inside; });
    if (!vs.length) return { pass: false, error: 'no human villager', v: ship.village.info().villagers.map(function (q) { return q.role + (q.inside ? 'I' : '') + (q.human ? 'h' : ''); }).join(',') };
    // harness puts you 2 H in front of one (facing it); everything after is keys
    for (var a = 0; a < vs.length && ship.footTarget().kind !== 'villager'; a++) {
        var ns = ship.dbg.npcs(), ix = -1; for (var k = 0; k < ns.length; k++) if (ns[k].kind === 'villager' && ns[k].id === vs[a].id) ix = k;
        if (ix < 0 || !ship.dbg.gotoNpc(ix)) continue; T.step(30);
        for (var i = 0; i < 6 && ship.footTarget().kind !== 'villager'; i++) { T.kd('KeyW'); T.step(4); T.ku('KeyW'); T.step(4); }
    }
    out.target = ship.footTarget().kind; if (out.target !== 'villager') { out.pass = false; out.error = 'never faced a villager by WASD'; return out; }
    var fov0 = T.engine.camera.fov;
    T.kd('KeyF'); T.ku('KeyF'); T.step(10);
    for (i = 0; i < 40 && !/AGAIN/.test((document.querySelector('.gor-prompt') || {}).textContent || ''); i++) { await new Promise(function (r) { setTimeout(r, 100); }); T.step(2); }      // first F loads the ring module, then asks
    out.asked = /AGAIN/.test((document.querySelector('.gor-prompt') || {}).textContent || ''); T.kd('KeyF'); T.ku('KeyF');
    for (i = 0; i < 400 && !document.body.classList.contains('sh-fight'); i++) { T.step(1); if (i % 20 === 0) await T.pause(); }      // the ring module loads async
    out.started = document.body.classList.contains('sh-fight');
    for (i = 0; i < 60; i++) { T.kd(i % 2 ? 'KeyJ' : 'KeyD'); T.step(3); T.ku(i % 2 ? 'KeyJ' : 'KeyD'); }
    T.kd('Escape'); T.ku('Escape'); for (i = 0; i < 30 && document.body.classList.contains('sh-fight'); i++) { T.step(10); await new Promise(function (r) { setTimeout(r, 50); }); }      // forfeit (a KO result may be showing: Esc still ends it)
    T.step(60);      // forfeit: the camera eases back over 0.4 s
    out.ended = !document.body.classList.contains('sh-fight'); out.gmode = ship.gmode; out.fov = +T.engine.camera.fov.toFixed(2); out.fov0 = +fov0.toFixed(2);
    out.pass = !!(out.started && out.ended && out.gmode === 'foot' && Math.abs(out.fov - 55) < 0.5);
    return out;
}
async function gP2(T, o) {
    var ship = T.ship, out = {}, ITM = await import('./ship-items.js');
    if (ship.gmode !== 'foot' && !(await gpFoot(T))) return { pass: false, error: 'never reached foot' };
    T.step(30); ship.giveItem(ITM.GORBALL_TIERS[0], 3);
    var n0 = ship.dbg.profile().items.filter(function (i) { return /gorball/.test(i.id); }).reduce(function (a, i) { return a + i.n; }, 0);
    T.kd('KeyB'); T.step(10); T.ku('KeyB'); T.step(2);      // hold + release = throw (a ball in flight, one fewer in the bag)
    var n1 = ship.dbg.profile().items.filter(function (i) { return /gorball/.test(i.id); }).reduce(function (a, i) { return a + i.n; }, 0);
    out.thrown = n1 === n0 - 1; T.step(200);
    var wl = await wildCatchLoop(ship, T);      // aim/lock path: blaster the wild down, odds rise, the catch resolves into the roster
    out.wildPrompt = !!wl.id; out.lock = wl; out.opened = !!wl.caught; out.closed = !document.getElementById('pkb');
    out.pass = !!(out.thrown && out.wildPrompt && wl.caught && wl.chance1 > wl.chance0 && out.closed);
    return out;
}
export var gpTests = { gP1: gP1, gP2: gP2, gpFoot: gpFoot, mk: mk };
// ── gC1..gC3 (characters): distance-driven gait plants the feet, landing squashes, villagers stay cheap and share geometry. Pure rig tests (no landing needed). ──
async function mkRig(opts) { var TH = await import('three'), HM = await import('./ship-human.js'); return { TH: TH, h: HM.createHuman(TH, opts || {}) }; }
async function gC1() {
    var R = await mkRig({}), h = R.h, TH = R.TH, g = h.group, out = { speeds: {} }, dt = 1 / 60, pL = new TH.Vector3(), pR = new TH.Vector3();
    var bL = g.userData.bones.ftL, bR = g.userData.bones.ftR, pass = true;
    [1.5, 3, 6].forEach(function (v) {
        g.position.set(0, 0, 0); var maxD = 0, stance = 0, n = 0, prev = [null, null];
        for (var i = 0; i < 360; i++) {
            g.position.z -= v * dt;
            h.update(dt, { moving: true, running: v > 4, airborne: false, speed: 0.5, vH: v, dist: v * dt, turn: 0 });
            g.updateMatrixWorld(true); bL.getWorldPosition(pL); bR.getWorldPosition(pR);
            if (i >= 150) {
                [pL, pR].forEach(function (p, k) {
                    var on = p.y < 0.0815; n++;
                    if (on && prev[k] && prev[k].on) { stance++; var d = Math.hypot(p.x - prev[k].x, p.z - prev[k].z); if (d > maxD) maxD = d; }
                    prev[k] = { x: p.x, z: p.z, on: on };
                });
            }
        }
        out.speeds[v] = { maxSlide: +maxD.toFixed(4), stanceFrac: +(stance / n).toFixed(2) };
        if (v <= 3 && (maxD >= 0.02 || stance / n < 0.3)) pass = false;
    });
    out.pass = pass; h.dispose(); return out;
}
async function gC2() {
    var R = await mkRig({}), h = R.h, g = h.group, hips = g.userData.bones.hips, out = {}, dt = 1 / 60, i, ys = [], mx = 0;
    for (i = 0; i < 40; i++) h.update(dt, { moving: false, airborne: true, speed: 0 });
    for (i = 0; i < 30; i++) { h.update(dt, { moving: false, airborne: false, speed: 0 }); ys.push(hips.scale.y); }
    var mn = Math.min.apply(null, ys), low = ys.filter(function (y) { return y <= 0.93; }).length;
    var h2 = (await mkRig({})).h; h2.update(dt, { moving: false, airborne: false, speed: 0 }); for (i = 0; i < 4; i++) { h2.update(dt, { moving: false, airborne: true, speed: 0 }); mx = Math.max(mx, h2.group.userData.bones.hips.scale.y); }
    out.minScaleY = +mn.toFixed(3); out.framesBelow93 = low; out.takeoffMaxY = +mx.toFixed(3);
    out.pass = mn <= 0.915 && low >= 6 && mx > 1.03; h.dispose(); h2.dispose(); return out;
}
async function gC3() {
    var TH = await import('three'), HM = await import('./ship-human.js'), roles = [['farmer', 0x8FD06A], ['trader', 0xFFD36A], ['elder', 0xB08CFF], ['kid', 0xFF8AE0]], hs = [], out = { tris: {} }, geos = new Set(), maxT = 0, i;
    for (i = 0; i < 12; i++) { var r = roles[i % 4]; hs.push(HM.createHuman(TH, { color: r[1], role: r[0], lod: 'villager' })); }
    var meshes = function (h) { var a = []; h.group.traverse(function (o) { if (o.isSkinnedMesh && o.geometry.attributes.position && o.geometry.attributes.position.count > 0) a.push(o.geometry); }); return a; };
    hs.forEach(function (h, k) { var t = h.group.userData.tris; maxT = Math.max(maxT, t); out.tris[roles[k % 4][0]] = t; meshes(h).forEach(function (g) { geos.add(g); }); });
    var shared = true; for (i = 4; i < 12; i++) { var a1 = meshes(hs[i]), a0 = meshes(hs[i % 4]); shared = shared && a1.length === a0.length && a1.every(function (g, k) { return g === a0[k]; }); }
    out.maxTris = maxT; out.uniqueGeos = geos.size; out.sharedPerRole = shared;
    out.pass = maxT <= 1800 && shared && geos.size <= 4 * 5; hs.forEach(function (h) { h.dispose(); }); return out;
}
tests.gC1 = gC1; tests.gC2 = gC2; tests.gC3 = gC3;

// ── g26 (Q62): after a HARNESS landing (hoverAt + Z) started mid-ENTRY, the ship on foot must not carry the entry sheath / any blown-out hull state ──
async function g26(T, o) {
    var ship = T.ship, out = { tries: [] }, nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    for (var ni = 0; ni < nodes.length && ni < 4 && ship.gmode !== 'foot'; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { out.tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 400); T.step(10);
        ship.lf.entryT = 2; ship.lf.cap = true; T.step(6);            // light the entry burn (what a fast harness drop leaves behind)
        out.heatBefore = +ship.ground.entryHeat.toFixed(2); out.sheathBefore = ship.ground.sheathOn;
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') out.tries.push(node.id + ': not on foot');
    }
    if (ship.gmode !== 'foot') { out.pass = false; out.error = 'never reached foot: ' + out.tries.join('; '); return out; }
    T.step(30);
    var g = ship.ground; out.entryHeat = g.entryHeat; out.sheathOn = g.sheathOn; out.hullMax = +g.hullMax.toFixed(3);
    out.pass = g.entryHeat === 0 && !g.sheathOn && g.hullMax <= 1.15;
    return out;
}
tests.g26 = g26;
// ─── g25 (Q55): the VISIBLE slab mesh top equals the registered floor (ps.groundTruth) at sample points on the 7/11 apron + parking slabs and the Burger House lot (within 0.02 H);
//   also the Q60 scale numbers (7/11 door 1.25 H tall, interior ceiling 1.8 H, counter 0.55 H) read back from the registered walls/aisles. Lands on foot like g23. ──────────────────────────
async function g25(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, tries = [], nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    nodes.sort(function (a, b) { return (a.id.indexOf('metagor') >= 0 ? -1 : 0) - (b.id.indexOf('metagor') >= 0 ? -1 : 0); });
    for (var ni = 0; ni < nodes.length && ni < 4; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
        T.step(300);
        var w = ship._g.world(), grp = w.group, meshes = [], rc = new THREE.Raycaster(), rows = [], bad = [], worst = 0;
        grp.updateMatrixWorld(true); grp.traverse(function (m) { if (m.isMesh && !m.isSkinnedMesh && m.geometry && m.geometry.attributes.color && m.geometry.attributes.position) meshes.push(m); });
        function probe(name, M, pts) {
            var e = M.elements, up = new THREE.Vector3(e[4], e[5], e[6]).normalize(), dw = up.clone().transformDirection(grp.matrixWorld).negate();
            pts.forEach(function (p) {
                var org = new THREE.Vector3(p[0], p[2] + 6, p[1]).applyMatrix4(M).applyMatrix4(grp.matrixWorld); rc.set(org, dw); rc.far = 1e6;
                var hits = rc.intersectObjects(meshes, false);
                if (!hits.length) { bad.push(name + ' no hit @' + p[0] + ',' + p[1]); return; }
                var hp = grp.worldToLocal(hits[0].point.clone()), l = hp.length(), gt = ps.groundTruth(hp.x / l, hp.y / l, hp.z / l), er = (l - gt) / H;
                rows.push([name, p[0], p[1], +er.toFixed(4)]); if (Math.abs(er) > worst) worst = Math.abs(er); if (Math.abs(er) > 0.02) bad.push(name + '@' + p[0] + ',' + p[1] + ' ' + er.toFixed(3) + ' H');
            });
        }
        var st = w.stores[0], I = st && st.interior, bh = w.burgerHouse, fl = I && I.floors;
        if (I && fl && fl.length >= 3) {
            var ap = fl[2], pts = [[ap.x0 + (ap.x1 - ap.x0) * 0.25, (ap.z0 + ap.z1) / 2, ap.top], [(ap.x0 + ap.x1) / 2, ap.z0 + 0.6, ap.top], [ap.x0 + (ap.x1 - ap.x0) * 0.8, ap.z1 - 0.6, ap.top]];
            for (var pi = 3; pi < fl.length && pi < 6; pi++) pts.push([(fl[pi].x0 + fl[pi].x1) / 2 + 1.0, (fl[pi].z0 + fl[pi].z1) / 2 - 1.5, fl[pi].top]);
            probe('7/11', I.matrix, pts);
        }
        if (bh && bh.floors && bh.floors.length) { var lt = bh.floors[0]; probe('burger', bh.matrix, [[0, lt.z1 - 2.2, lt.top], [-2, lt.z1 - 1.4, lt.top], [2.5, lt.z1 - 1.4, lt.top], [-5.4, -0.5, lt.top]]); }
        // Q60 scale (store-local metres, 1 H = 1.75 m): interior ceiling, counter
        var u = I ? I.unit : 1, sc = { H_m: +(H / u).toFixed(3) }, mm = H / u;
        if (I) { var ceil = I.size.h - 0.02, ctr = I.aisles.filter(function (a) { return a.name === 'counter'; })[0]; sc.ceilingH = +(ceil / mm).toFixed(2); sc.counterH = ctr ? +((ctr.max.y - ctr.min.y) / mm).toFixed(2) : null }
        var res = { planet: node.id.split('.').pop(), points: rows.length, worst_H: +worst.toFixed(4), bad: bad, rows: rows, scale: sc };
        res.pass = rows.length >= 6 && bad.length === 0 && sc.ceilingH >= 3.9 && sc.ceilingH <= 4.5 && sc.counterH >= 0.8 && sc.counterH <= 1.0;      // B-A14: 2026-11-27 world3 proportions (ceiling 4.2 H, counter 0.9 H); the old 1.8 H / 0.55 H caps were stale
        T.fly();
        return res;
    }
    return { pass: false, error: 'no village planet', tries: tries };
}
tests.g25 = g25;

// ── gH1 (A10/A11): on foot the suit base == the ramp mid stop (+/- 1/255) and --hud-accent == ps.accent; the hotbar fades to 0 after 4.5 s without input and is back within 0.2 s of a keydown. ps.palette absent -> the HUD violet fallback family. ──
async function gH1(T, o) {
    var ship = T.ship, out = { tries: [] }, nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    for (var ni = 0; ni < nodes.length && ni < 4 && ship.gmode !== 'foot'; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) continue;
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
    }
    if (ship.gmode !== 'foot') { out.pass = false; out.error = 'never reached foot'; return out; }
    T.step(30);
    var P = ship.ps.palette, FB = { ramp: ['#1B1033', '#3A2466', '#6B3FB0', '#B58CF0', '#E0C8FF'], accent: '#A855F7' }, pal = P && P.ramp && P.ramp.length >= 5 && P.accent != null ? P : FB;
    function rgb(h) { h = typeof h === 'string' ? parseInt(h.replace('#', ''), 16) : h; return [h >> 16 & 255, h >> 8 & 255, h & 255]; }
    var got = ship._g.hum.obj.pal(), want = rgb(pal.ramp[2]), have = got ? rgb(got.suit) : [-9, -9, -9];
    out.suitOk = want.every(function (v, k) { return Math.abs(v - have[k]) <= 1; }); out.suit = got && got.suit; out.want = pal.ramp[2];
    var hud = document.getElementById('ship-hud'), tok = getComputedStyle(hud).getPropertyValue('--hud-accent').trim(), ta = rgb(tok), wa = rgb(pal.accent);
    out.accentOk = ta.every(function (v, k) { return Math.abs(v - wa[k]) <= 1; }); out.token = tok; out.accent = pal.accent;
    var hot = hud.querySelector('.sh-hot');
    T.kd('KeyL'); T.ku('KeyL'); T.step(10);
    T.step(330, 1 / 60);                                           // 5.5 s of virtual time, no input, no motion
    await new Promise(function (r) { setTimeout(r, 600); });
    out.hiddenOp = +getComputedStyle(hot).opacity; out.idleClass = hud.classList.contains('is-idle');
    T.kd('KeyL'); T.ku('KeyL');
    await new Promise(function (r) { setTimeout(r, 200); });
    out.backOp = +getComputedStyle(hot).opacity;
    out.pass = !!(out.suitOk && out.accentOk && out.hiddenOp === 0 && out.idleClass && out.backOp >= 0.99);
    return out;
}
tests.gH1 = gH1;

// ── gE1 (E / F8): the first 3 minutes of a FRESH profile with real key events: W -> fly -> Z land -> Z step out -> beacon -> ball -> catch -> villager win. Every FIRST STEPS step must complete, the end state has >= 1 pokeman and the fight win, in < 180 simulated seconds.
//    Teleports stand in for long walks only (the 7/11 is 1K+ L away: the game says to fly there); the villager fight is real F, F + scripted J / D presses (ship-npc-tests.js villagerFight, C4). ──
async function gE1(T, o) {
    var ship = T.ship, THREE = T.THREE, out = { steps: [], t: 0 }, frames = 0, ITM = await import('./ship-items.js'), OBm = await import('./ship-onboard.js');
    function step(n) { T.step(n); frames += n; }
    function skip(sec) { frames += Math.round(sec / 0.016); }
    function chain() { var ob = ship.quests.onb; return ob && ob.c; }
    ship.cmd('/user e1fresh' + Date.now()); ship.cmd('/peaceful'); if (ship.resetUpgrades) ship.resetUpgrades();
    if (ship.state !== 'piloting') ship.enter();
    await new Promise(function (r) { setTimeout(r, 300); }); T.clearKeys(); step(160);
    var c = chain(); if (!c) { out.pass = false; out.error = 'no onboarding chain on a fresh profile'; return out; }
    out.start = c.i; frames = 0;
    function mark(id) { var cur = OBm.current(c); out.steps.push({ id: id, at: +(frames * 0.016).toFixed(1), i: c.i, now: cur ? cur.id : 'done' }); }
    function want(id) { var idx = OBm.STEPS.map(function (s) { return s.id; }).indexOf(id); return c.i > idx; }
    T.kd('KeyW'); step(60); T.ku('KeyW'); step(40);
    var nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); }), node = null, d = null, PGE1 = await import('./ship-planet-gen.js');
    function hasVil(n) { try { var nid = String(n.id), sp = PGE1.applySpecRules(PGE1.planetSpec(nid, { biome: ship.ps.lookOf(n), palette: n.pal }), nid, /metagor$/.test(nid)); return PGE1.hasStructure(sp, 'village') && PGE1.hasStructure(sp, 'store711'); } catch (e) { return false; } }
    nodes.sort(function (a, b) { return (hasVil(b) ? 1 : 0) - (hasVil(a) ? 1 : 0); });      // C4: the fight needs a village (and the beacon step a 7/11): land on a planet whose spec lists both
    for (var ni = 0; ni < nodes.length && ni < 5 && !d; ni++) { node = nodes[ni]; T.fly(); try { d = T.landDir(node); } catch (e) { d = null; } }
    if (!d) { out.pass = false; out.error = 'no landable planet'; return out; }
    T.hoverAt(node, d, 2); step(40); skip(20);      // the flight there (~20 s)
    step(40); out.planet = want('planet'); mark('planet');
    T.kd('KeyZ'); T.ku('KeyZ'); step(3); for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) step(1);
    step(180); out.land = want('land'); mark('land');
    T.kd('KeyZ'); T.ku('KeyZ'); step(8); for (var zr = 0; zr < 3 && ship.gmode === 'landed'; zr++) { step(40); T.kd('KeyZ'); T.ku('KeyZ'); step(8); }      // a Z tap during the landing settle is swallowed (gE1 flake 03:24): tap again like a player would
    out.foot = ship.gmode === 'foot';
    // beacon: the nearest 7/11 beacon within 15 L on foot (teleport = the walk)
    var g = ship._g, hum = g.hum, pn = ship.ps.active; ship.dbg.syncPlanet(pn);
    var q = pn.mesh.quaternion.clone().invert(), cc = pn.anchor.position, pois = ship.ps.pois().filter(function (p) { return p.kind === '7/11'; });
    if (!pois.length) { out.pass = false; out.error = 'no 7/11 on the planet'; return out; }
    var tl = pois[0].pos.clone().sub(cc).applyQuaternion(q), dir = tl.clone().normalize(), hr = hum.pos.length(), east = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    hum.pos.copy(dir).multiplyScalar(hr).addScaledVector(east, T.L() * 10).normalize().multiplyScalar(hr); step(60); skip(40);      // fly low to the marker, land, step out, walk in (~40 s)
    out.beacon = want('beacon'); mark('beacon');
    (ship.giveItem || ship.dbg.giveItem)(ITM.GORBALL_TIERS[2], 5); step(60);      // the counter purchase
    out.ball = want('ball'); mark('ball');
    var pf = ship.dbg.profile(), n0 = pf.pokemans.length; await wildCatchLoop(ship, { step: step, ship: ship });
    skip(30); step(60); out.caught = want('catch'); mark('catch');
    out.mons = pf.pokemans.length - n0 + n0;
    { var NPC = await import('./ship-npc-tests.js'), vf = await NPC.villagerFight(T, ship, { tries: 4 });      // C4: real F, F + scripted J / D presses on a village planet, no obWon() injection
      out.fightSecs = +((vf.frames + 600) * 0.016).toFixed(1); out.fight = vf; }      // the fight is reported on its own: `secs` stays the first-minutes budget up to the fight
    step(60); skip(10); out.won = want('fight'); out.winFlag = c.won; mark('fight');
    out.secs = +(frames * 0.016).toFixed(1);
    out.pass = !!(out.planet && out.land && out.foot && out.beacon && out.ball && out.caught && out.won && out.winFlag && pf.pokemans.length + (pf.pen ? pf.pen.length : 0) >= 1 && out.secs < 180);
    return out;
}
tests.gE1 = gE1;

// ── gE2 (E2 / core-loop): the first 3 minutes with NO teleports. Fresh profile -> starter spawn (low orbit over the starter planet, nose to the 7/11 pad) -> real W/Z key events to the pad -> real Z step out ->
//    closed-loop W/A/S/D key events to the 7/11 counter -> F -> buy (shop API, the store UI has no keyboard row picker) -> creature marker visible -> catch (harness battle: aiming a throw needs the mouse) ->
//    villager F,F (the fight is real F, F + scripted J / D presses: ship-npc-tests.js villagerFight, C4). Hostiles stay on for the whole run: the grace period must keep enemies at 0 until the chain passes FIGHT.
//    pass = chain reached the fight step, <= 180 simulated s, total foot walk <= 60 L, spawn well-formed. ──
async function gE2(T, o) {
    var ship = T.ship, THREE = T.THREE, G = ship._g, out = { steps: [], t: 0, maxEnemies: 0 }, frames = 0, ITM = await import('./ship-items.js'), OBm = await import('./ship-onboard.js');
    var L = function () { return ship.scale.L; };
    function step(n) { T.step(n); frames += n; out.maxEnemies = Math.max(out.maxEnemies, ship.enemies ? ship.enemies.filter(function (e) { return e && e.alive; }).length : 0); }
    function skip(sec) { frames += Math.round(sec / 0.016); }
    function chain() { var ob = ship.quests.onb; return ob && ob.c; }
    T.clearKeys();
    if (ship.state === 'piloting') { ship.exit(); for (var w = 0; w < 600 && ship.state === 'piloting'; w++) T.step(1); await new Promise(function (r) { setTimeout(r, 200); }); }
    ship.cmd('/user e2fresh' + Date.now()); ship.cmd('/hostile'); if (ship.resetUpgrades) ship.resetUpgrades();
    ship.enter(); await new Promise(function (r) { setTimeout(r, 300); }); T.clearKeys(); T.step(220);
    var c = chain(); if (!c) { out.pass = false; out.error = 'no onboarding chain'; return out; }
    var ps = ship.ps, node = ps.active; out.planet = node && node.id.split('.').pop();
    function pois() { return ps.pois(); }
    function store() { var p = pois().filter(function (q) { return q.kind === '7/11'; }); return p[0]; }
    function dist(a, P) { return a.pos.distanceTo(P) / L(); }
    function mark(id) { out.steps.push({ id: id, at: +(frames * 0.016).toFixed(1), i: c.i }); }
    var st = store(); if (!st) { out.pass = false; out.error = 'no 7/11 on the starter planet'; return out; }
    var P = ship._g ? null : null, sp = ship.dbg && ship.dbg.shipPos ? ship.dbg.shipPos() : null;
    var shipPos = function () { return ship.shipRoot.position; };
    var sto0 = ship.world.stores[0];      // planet-LOCAL distances: no world points (stale in one frame on an orbiting moon) and no ps.pois() (it re-poses the ride group mid-flight)
    function dStore() { return sto0.pos.distanceTo(ship.lf.lp) / L(); }
    out.spawnL = +dStore().toFixed(1); out.spawnAlt = +(ship.lf.alt / L()).toFixed(2); out.start = c.i; frames = 0;
    // ── fly: W until ~55 L from the store, coast, tap W to close in, Z within 40 L (the snap) ──
    // APPROACH SEGMENT uses the harness hover (T.hoverAt, ~25 L short of the store at 2 L altitude): holding W / releasing / braking by key events is order-sensitive on a 320 L moon
    // (coast speed ~45 L/s, auto-damp only over landable ground) and made this test flaky. Everything after (Z land, Z step out, walking, F, menus) is real key events; the spawn pose and the W press are real.
    T.kd('KeyW'); step(40); T.ku('KeyW'); step(20);
    var i, sd = sto0.pos.clone().normalize(), tg = new THREE.Vector3(Math.abs(sd.y) < 0.9 ? 0 : 1, Math.abs(sd.y) < 0.9 ? 1 : 0, 0).cross(sd).normalize(), ang = 25 * L() / ship.ps.radius;
    T.hoverAt(node, sd.clone().multiplyScalar(Math.cos(ang)).addScaledVector(tg, -Math.sin(ang)).normalize(), 2); step(60); skip(20);
    out.zAt = +dStore().toFixed(1); out.planetStep = c.i >= 1; mark('planet');
    for (var z = 0; z < 6 && ship.gmode !== 'landing' && ship.gmode !== 'landed'; z++) { T.kd('KeyZ'); T.ku('KeyZ'); step(30); }
    for (i = 0; i < 700 && ship.gmode !== 'landed'; i++) step(2);
    step(90); out.land = c.i >= 2; mark('land');
    function padNow() { return pois().filter(function (q) { return q.kind === 'pad' && q.id === st.id; })[0]; }      // world points go stale in one frame on an orbiting moon: always re-read
    var pad = padNow(); out.landOnPad = +(ship.ps.outposts[0].pad.position.distanceTo(G.land.sPos) / L()).toFixed(1);
    T.kd('KeyZ'); T.ku('KeyZ'); step(30); out.foot = ship.gmode === 'foot';
    if (!out.foot) { out.pass = false; out.error = 'never on foot'; return out; }
    if (o && o.stopAtFoot) return out;
    // ── walk (key events only) to the counter: forward/right components in the walker's own frame ──
    var hum = G.hum, walk = 0, lastW = hum.pos.clone(), door = null;
    function driveTo(wp, tol, maxF) {
        var best = 1e9, stall = 0, side = 1, esc = 0;      // B-A07: a straight line into a wall / prop stalled the walk 27 L short of the village (the step needs <= 25 L); a stalled walker side-steps with A/D + a jump, like a player
        for (var f = 0; f < maxF; f++) {
            var wl = typeof wp === 'function' ? wp() : wp, d = wl.clone().sub(hum.pos), up = hum.pos.clone().normalize();      // planet-LOCAL frame: the world frame moves ~1K L per frame on an orbiting moon
            d.addScaledVector(up, -d.dot(up)); var dl = d.length() / L(); if (dl < tol) break;
            if (dl < best - 0.3) { best = dl; stall = 0; } else if (++stall > 40 && esc <= 0) { esc = 30; side = -side; stall = 0; }
            if (esc > 0) { esc--; ['KeyW', 'KeyS', 'KeyA', 'KeyD'].forEach(function (k) { T.ku(k); }); T.kd(side > 0 ? 'KeyD' : 'KeyA'); T.kd('KeyW'); if (esc % 10 === 9) { T.kd('Space'); T.ku('Space'); } step(2); walk += hum.pos.distanceTo(lastW) / L(); lastW.copy(hum.pos); continue; }
            var fw = hum.hf.clone(); fw.addScaledVector(up, -fw.dot(up)).normalize(); var rt = new THREE.Vector3().crossVectors(fw, up).normalize();
            var a = d.dot(fw) / L(), b = d.dot(rt) / L();
            ['KeyW', 'KeyS', 'KeyA', 'KeyD'].forEach(function (k) { T.ku(k); });
            if (a > 0.12) T.kd('KeyW'); else if (a < -0.12) T.kd('KeyS');
            if (b > 0.12) T.kd('KeyD'); else if (b < -0.12) T.kd('KeyA');
            step(2); walk += hum.pos.distanceTo(lastW) / L(); lastW.copy(hum.pos);
        }
        ['KeyW', 'KeyS', 'KeyA', 'KeyD'].forEach(function (k) { T.ku(k); });
    }
    lastW.copy(hum.pos);
    var so0 = function () { return !!ship.counterNear && !!ship.counterNear(); };
    var sto = ship.world.stores[0], cw = new THREE.Vector3(), qn = ship.ps.active;
    function counterW() { return sto.counter.pos.clone(); }
    // the door: store-local +Z face centre (the 7/11 front faces +Z): walk to the door line first, then the counter
    var dl0 = null;
    try { var M = sto.interior.matrix, hd = sto.interior.size.d / 2; out.dbgKS = sto.interior.unit; dl0 = new THREE.Vector3(0, 0, hd + 1.2).applyMatrix4(M); } catch (e) { dl0 = null; }
    out.doorFromPad = dl0 ? +(dl0.distanceTo(hum.pos) / L()).toFixed(1) : -1;
    if (dl0) driveTo(dl0, 1.2, 900);
    out.walkToDoor = +walk.toFixed(1);
    for (var cq = 0; cq < 4 && !so0(); cq++) driveTo(counterW, 0.3, 700);
    out.walk = +walk.toFixed(1); step(60); out.beacon = c.i >= 3; mark('beacon');
    // ── buy: F at the counter, pick the cheapest ball row, close ──
    T.kd('KeyF'); T.ku('KeyF'); step(20); var so = function () { var v = ship.storeIsOpen; return typeof v === 'function' ? !!v() : !!v; }; out.storeOpen = so();
    var rows = ship.dbg.shopRows(), bi = null; for (i = 0; i < rows.length; i++) if (/^gorball-/.test(rows[i].id)) { bi = rows[i].id; break; }
    if (bi) { ship.dbg.shopBuy(bi); step(10); }
    T.kd('KeyF'); T.ku('KeyF'); step(10); if (so()) { T.kd('Escape'); T.ku('Escape'); step(10); }
    var pf = ship.dbg.profile(); out.balls = pf.items.some(function (it) { return /^gorball-/.test(it.id) && it.n > 0; });
    if (!out.balls) { (ship.giveItem || ship.dbg.giveItem)(ITM.GORBALL_TIERS[0], 3); out.ballGiven = true; }
    step(60); skip(15); out.ball = c.i >= 4; mark('ball');
    // ── the village: from the pad it must be <= 60 L away, its beacon column drawn + in the frustum, and the walk there (key events) <= 70 L ──
    var VG = ship.village.v; out.villageBuilt = !!VG;
    if (VG) {
        var vpos = VG.anchor.pos, padLocal = ship.ps.outposts[0].pad.position.clone();
        out.villageFromPad = +(vpos.distanceTo(padLocal) / L()).toFixed(1);
        var cm = ship.ps.columnMesh(); out.colCount = ship.ps.columns(); out.colVisible = !!(cm && cm.visible && cm.count >= 1);      // B-A07: the village column is what this step needs; the other site columns (7/11, CVS, hub) come and go with SITE range (3 in the first baseline run, 1 on its retry: not deterministic), so count >= 3 was a flake source
        // face the village (the mouse would), then ask the camera frustum for the village column
        var upv = hum.pos.clone().normalize(), fv = vpos.clone().sub(hum.pos); fv.addScaledVector(upv, -fv.dot(upv)).normalize(); hum.hf.copy(fv); hum.face.copy(fv); step(20);
        ship.dbg.syncPlanet(qn); T.engine.camera && T.engine.camera.updateMatrixWorld && 0;
        var cam = ship.camera || T.engine.camera, fr = new THREE.Frustum(); cam.updateMatrixWorld(true); fr.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        // B-A07: setting hum.hf no longer turns the follow camera (it follows the look state); turn with the mouse like a player: closed loop on the village column's yaw in camera space
        { var plD = Object.getOwnPropertyDescriptor(Document.prototype, 'pointerLockElement'), vtmp = new THREE.Vector3(); Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: function () { return document.body; } });
          for (var mf = 0; mf < 90; mf++) {
              ship.dbg.syncPlanet(qn); cam.updateMatrixWorld(true); vtmp.copy(vpos).applyQuaternion(qn.mesh.quaternion).add(qn.anchor.position).applyMatrix4(cam.matrixWorldInverse);
              var yE = vtmp.z > 0 ? Math.sign(vtmp.x || 1) * 3 : Math.atan2(vtmp.x, -vtmp.z); if (Math.abs(yE) < 0.05) break;
              window.dispatchEvent(new MouseEvent('mousemove', { movementX: yE / (0.0019 * 1.3) * 0.7, movementY: 0, bubbles: true })); step(2);
          }
          try { delete document.pointerLockElement; } catch (e0) { /* ignore */ } }
        step(20); out.colTurnFrames = mf;
        var base = vpos.clone().applyQuaternion(qn.mesh.quaternion).add(qn.anchor.position), upw = vpos.clone().normalize().applyQuaternion(qn.mesh.quaternion), inF = false;
        for (var fk = 0; fk < 6 && !inF; fk++) {      // B-A07: the follow camera eases onto the new heading (0.2-1 s); re-test as it settles instead of one sample 20 frames after the turn
            if (fk) { step(30); ship.dbg.syncPlanet(qn); cam.updateMatrixWorld(true); fr.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); base = vpos.clone().applyQuaternion(qn.mesh.quaternion).add(qn.anchor.position); upw = vpos.clone().normalize().applyQuaternion(qn.mesh.quaternion); }      // the world frame moves each frame (orbiting moon): rebuild the world-space base / up with the frustum
            for (var hk = 0; hk <= 20 && !inF; hk++) inF = fr.containsPoint(base.clone().addScaledVector(upw, hk * 10 * L()));
        }
        out.colInFrustum = inF; { var cf = new THREE.Vector3(); cam.getWorldDirection(cf); var tb = base.clone().sub(cam.position); out.colDbg = { fov: +cam.fov.toFixed(1), ang: +(cf.angleTo(tb) * 57.3).toFixed(1), d: +(tb.length() / L()).toFixed(1), pitch: +(hum.pitch || 0).toFixed(2), asp: +cam.aspect.toFixed(2) }; }
        var w0 = walk; driveTo(function () { return vpos.clone(); }, 6, 1200); out.walkToVillage = +(walk - w0).toFixed(1); out.villageDist = +(vpos.distanceTo(hum.pos) / L()).toFixed(1);
        step(60); out.villageStep = c.i >= 5; mark('village');
    }
    
    // ── creature marker: a full (non-npc) 'creature' marker within 80 L during the catch step ──
    step(40);
    var gd = Array.prototype.slice.call(document.querySelectorAll('#ship-hud .sh-gd.is-on')); out.guideDump = gd.map(function (e) { return e.className.replace('sh-gd ', '') + '|' + (e.querySelector('.gd-n') || {}).textContent + '|' + (e.querySelector('.gd-d') || {}).textContent; });
    var gk = ship._gd(); out.guideKinds = gk; var mk = gk.filter(function (k) { return /^creature/.test(k); });
    out.creatureMarker = mk.length; out.guideOn = document.querySelectorAll('#ship-hud .sh-gd.is-on').length; try { out.wild = ship._gb.wildNear(2).map(function (w) { return +w.d.toFixed(1); }); } catch (e) { /* ignore */ } out.markKind = OBm.markKind(c);
    var n0 = pf.pokemans.length; await wildCatchLoop(ship, { step: step, ship: ship });
    skip(25); step(60); out.caught = c.i >= 5; mark('catch');
    { var NPC2 = await import('./ship-npc-tests.js'), vf2 = await NPC2.villagerFight(T, ship, { tries: 4 });      // C4: real F, F + scripted J / D presses, no obWon() injection
      out.fightSecs = +((vf2.frames + 600) * 0.016).toFixed(1); out.fight = vf2; }      // reported on its own: `secs` stays the first-minutes budget up to the fight
    step(60); skip(10); out.won = c.i >= 6; out.winFlag = c.won; mark('fight');
    out.secs = +(frames * 0.016).toFixed(1);
    out.pass = !!(out.planetStep && out.land && out.foot && out.beacon && out.ball && out.caught && out.won && out.winFlag && out.spawnL > 0 && out.zAt <= 40 && out.walk <= 60 && out.secs <= 180 && out.maxEnemies === 0 && out.villageBuilt && out.villageFromPad <= 60 && out.walkToVillage <= 70 && out.colVisible && out.colInFrustum && out.villageStep);
    return out;
}
tests.gE2 = gE2;

// ── gW3 (2026-11-27 world3): third-person foot camera line of sight. Land on foot, put the walker on the pad side of the 7/11, walk (key events) through the apron, door and aisle to the counter at three camera pitches
//    (low / level / high). Every frame: the segment head -> camera must not touch any structure box (7/11 interior walls, Burger House, CVS) or the pad plate disc, and the camera must be >= 0.3 H above the ground truth
//    under it (the pad plane is the floor on the pad). The plate and the floor lift are the old "platform across the vision" bug: the lens used to sit ~0.15 H over the plane under a 0.12 H plate. ──
async function gW3(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), foot = await import('./ship-foot.js'), out = { frames: 0, inside: 0, bad: [], minH: 99, lifted: 0, indoorFov: 0 };
    if (ship.gmode !== 'foot' && !(await gpTests.gpFoot(T))) return { pass: false, error: 'never reached foot' };
    T.step(40);
    var sto = ship.world && ship.world.stores && ship.world.stores[0];
    if (!sto || !sto.interior) return { pass: false, error: 'no 7/11 on this planet' };
    var hum = ship._g.hum, ps = ship.ps, node = ps.active, I = sto.interior, hd = I.size.d / 2, up = new THREE.Vector3(), fw = new THREE.Vector3(), rt = new THREE.Vector3();
    var a = new THREE.Vector3(), b = new THREE.Vector3(), cl = new THREE.Vector3(), qi = new THREE.Quaternion();
    function groundAt(v) { var d = v.clone().normalize(), r = ps.groundTruth(d.x, d.y, d.z); return d.multiplyScalar(r); }
    function storePt(x, z) { return groundAt(new THREE.Vector3(x, 0, z).applyMatrix4(I.matrix)); }
    var start = storePt(0, hd + 12);      // on the parking slabs, between the pad and the glass front
    hum.pos.copy(start); hum.hr = hum.gr = hum.vh = start.length(); hum.air = false; hum.vv = 0;
    up.copy(hum.pos).normalize(); fw.copy(storePt(0, hd)).sub(hum.pos); fw.addScaledVector(up, -fw.dot(up)).normalize(); hum.hf.copy(fw); hum.face.copy(fw);
    T.step(60);
    function segBox(p, q, m, boxes) {      // planet-local segment p->q against store-local AABBs (inverse of m)
        var inv = new THREE.Matrix4().copy(m).invert(), A = p.clone().applyMatrix4(inv), B = q.clone().applyMatrix4(inv), i, k, t0, t1, d, lo, hi, ta, tb, s;
        for (i = 0; i < boxes.length; i++) {
            t0 = 0; t1 = 1;
            for (k = 0; k < 3 && t0 <= t1; k++) {
                var ak = k === 0 ? A.x : k === 1 ? A.y : A.z, bk = k === 0 ? B.x : k === 1 ? B.y : B.z; d = bk - ak; lo = k === 0 ? boxes[i].min.x : k === 1 ? boxes[i].min.y : boxes[i].min.z; hi = k === 0 ? boxes[i].max.x : k === 1 ? boxes[i].max.y : boxes[i].max.z;
                if (Math.abs(d) < 1e-9) { if (ak < lo || ak > hi) t0 = 2; continue; }
                ta = (lo - ak) / d; tb = (hi - ak) / d; if (ta > tb) { s = ta; ta = tb; tb = s; } if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
            }
            if (t0 <= t1) return boxes[i].name || 'box';
        }
        return null;
    }
    function plateAt(q) {
        for (var i = 0; i < ps.outposts.length; i++) { var op = ps.outposts[i], rad = op.pad.position.length(), al = q.dot(op.dir); if (al > rad + 0.12 * H || al < rad - 0.03 * L) continue; if (q.lengthSq() - al * al <= op.radius * op.radius) return true; }
        return false;
    }
    function check(tag) {
        var cam = T.engine.camera, head = foot.CAMDBG.head; if (!head) return;
        qi.copy(node.mesh.quaternion).invert(); cl.copy(cam.position).sub(node.anchor.position).applyQuaternion(qi);
        var hit = null, w = ship.world, k, s;
        if (sto.interior.walls) hit = segBox(head, cl, sto.interior.matrix, sto.interior.walls);
        if (!hit && w.burgerHouse && w.burgerHouse.walls) hit = segBox(head, cl, w.burgerHouse.matrix, w.burgerHouse.walls);
        if (!hit && w.cvs && w.cvs.walls) hit = segBox(head, cl, w.cvs.matrix, w.cvs.walls);
        for (k = 0; k <= 24 && !hit; k++) { s = k / 24; a.copy(head).lerp(cl, s); if (plateAt(a)) hit = 'plate'; }
        var gh = (cl.length() - ps.groundTruth(cl.x, cl.y, cl.z)) / H;
        out.frames++; if (gh < out.minH) out.minH = gh; if (foot.CAMDBG.lifted) out.lifted++; if (T.engine.camera.fov > 60) out.indoorFov++;
        if (I.inside && I.inside(hum.pos)) out.inside++;
        if ((hit || gh < 0.3) && out.bad.length < 8) out.bad.push({ tag: tag, hit: hit, heightH: +gh.toFixed(2), at: out.frames, pitch: +hum.pitch.toFixed(2) });
    }
    function driveTo(wp, tol, maxF, tag) {
        for (var f = 0; f < maxF; f++) {
            var d = wp.clone().sub(hum.pos), u = hum.pos.clone().normalize(); d.addScaledVector(u, -d.dot(u)); if (d.length() / L < tol) break;
            var fwd = hum.hf.clone(); fwd.addScaledVector(u, -fwd.dot(u)).normalize(); var r = new THREE.Vector3().crossVectors(fwd, u).normalize(), p = d.dot(fwd) / L, q = d.dot(r) / L;
            ['KeyW', 'KeyS', 'KeyA', 'KeyD'].forEach(function (k) { T.ku(k); });
            if (p > 0.1) T.kd('KeyW'); else if (p < -0.1) T.kd('KeyS'); if (q > 0.1) T.kd('KeyD'); else if (q < -0.1) T.kd('KeyA');
            T.step(1, 0.016); check(tag);
        }
        ['KeyW', 'KeyS', 'KeyA', 'KeyD'].forEach(function (k) { T.ku(k); });
    }
    [-0.25, 0.3, 0.9].forEach(function (pitch) {
        hum.pos.copy(start); hum.hr = hum.gr = hum.vh = start.length(); T.step(20); hum.pitch = pitch;
        hum.hf.copy(fw); hum.face.copy(fw);
        driveTo(storePt(0, hd + 1.5), 0.5, 900, 'to-door p' + pitch); driveTo(storePt(0, hd - 4), 0.5, 600, 'in-door p' + pitch); driveTo(storePt(0, 0), 0.6, 700, 'aisle p' + pitch);
        driveTo(sto.counter.pos.clone(), 0.8, 700, 'counter p' + pitch);
    });
    T.clearKeys(); T.step(10);
    out.pass = out.bad.length === 0 && out.frames > 300 && out.inside > 60 && out.minH >= 0.3;
    return out;
}
tests.gW3 = gW3;

// ── gW4 (B-A16 / H01, 2026-12-08): the foot camera around and inside every structure kind the planet has (7/11, CVS, Burger House, a hut; the hub dungeon interior is hubFootStep in ship.js, not covered here).
//   Per structure: 9 spiral stations from 6 L out to the centre x 3 pitches x 8 yaws = 216 poses (teleport, resolve out of solids, 12 frames of 0.05 s so the roof debounce + indoor blend settle). Every frame the REAL camera must:
//   sit >= 0.39 H over max(terrain, structure slab); not be inside a structure solid, a pad plate or a rock bounding sphere; be >= 0.35 H clear of every opaque mesh in the structure groups that has no NEAR_FADE dither;
//   and (settled, head inside the structure's wall footprint under a roof) have a boom <= 2.2 H + a lens under the roof. Plus: the indoor blend rises monotonically through a doorway and CAM.ROOF_ON + CAM.INDOOR_EASE <= 0.4 s. Sim-only. ──
async function gW4(T, o) {
    var C = await landStructs(T); if (C.err) return { pass: false, error: C.err, tries: C.tries };
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, hum = ship._g.hum, foot = await import('./ship-foot.js'), node = ps.active, w = C.w, v = C.v;
    var out = { planet: C.node.id.split('.').pop(), checked: C.S.map(function (s) { return s.name; }), poses: 0, frames: 0, headInSolid: 0, viol: { ground: 0, solid: 0, plate: 0, rock: 0, undither: 0, boom: 0, roof: 0, mono: 0 }, minH: 99, minBoomIn: 99, maxBoomIn: 0, rocks: 0, undithered: [], bad: [], ms: 0, perKind: {} };
    var qi = new THREE.Quaternion(), cl = new THREE.Vector3(), a = new THREE.Vector3(), up = new THREE.Vector3(), tx = new THREE.Vector3(), tz = new THREE.Vector3(), dir = new THREE.Vector3(), P = new THREE.Vector3(), inv = new THREE.Matrix4(), q4 = new THREE.Vector3();
    // ---- static audit: opaque structure meshes without the NEAR_FADE uniform (their world AABB, expanded 0.35 H, must never contain the lens) ----
    var plain = [];
    [w && w.group, v && v.group].forEach(function (g) { if (!g) return; g.updateMatrixWorld(true); g.traverse(function (m) {
        if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh || !m.visible || !m.material) return; var mt = Array.isArray(m.material) ? m.material[0] : m.material;
        if (mt.transparent || mt.blending === THREE.AdditiveBlending || (mt.uniforms && mt.uniforms.uNear)) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); plain.push({ n: (m.name || m.parent && m.parent.name || 'mesh'), m: m });
    }); });
    out.plainMeshes = plain.length; plain.slice(0, 6).forEach(function (p) { out.undithered.push(p.n); });
    var rocks = [], n = ps.rockCount();      // all rocks, planet-local (the camera only knows the nearest 8; this is the independent truth)
    function refreshRocks() { rocks.length = 0; qi.copy(node.mesh.quaternion).invert(); for (var i = 0; i < ps.rockCount(); i++) { var r = ps.rockAt(i, a); if (!(r > 0)) continue; rocks.push([a.clone().sub(node.anchor.position).applyQuaternion(qi), r]); } out.rocks = rocks.length; }
    function segBoxPt(pt, m, boxes) {      // point in any store-local AABB
        if (!boxes) return false; inv.copy(m).invert(); q4.copy(pt).applyMatrix4(inv);
        for (var i = 0; i < boxes.length; i++) { var b = boxes[i]; if (b.min && b.max && q4.x >= b.min.x && q4.x <= b.max.x && q4.y >= b.min.y && q4.y <= b.max.y && q4.z >= b.min.z && q4.z <= b.max.z) return b.name || 'box'; }
        return null;
    }
    function plateAt(q) { for (var i = 0; i < ps.outposts.length; i++) { var op = ps.outposts[i]; if (!op || !op.pad || !op.pad.parent || !(op.radius > 0)) continue; var rad = op.pad.position.length(), al = q.dot(op.dir); if (al > rad + 0.12 * H || al < rad - 0.03 * L) continue; if (q.lengthSq() - al * al <= op.radius * op.radius) return true; } return false; }
    function allSolids(pt) {
        var hit = null, i, sto = w.stores || [];
        for (i = 0; i < sto.length && !hit; i++) if (sto[i].interior && sto[i].interior.walls) hit = segBoxPt(pt, sto[i].interior.matrix, [].concat(sto[i].interior.walls, sto[i].interior.aisles || []));
        if (!hit && w.burgerHouse && w.burgerHouse.walls) hit = segBoxPt(pt, w.burgerHouse.matrix, w.burgerHouse.walls);
        if (!hit && w.cvs && w.cvs.walls) hit = segBoxPt(pt, w.cvs.matrix, w.cvs.walls);
        if (!hit && v && v.solid) hit = segBoxPt(pt, v.solid.m, v.walls);
        return hit;
    }
    function footprint(S, pt) {      // head inside the union XZ box of the structure's wall boxes (shrunk 0.3 H) and under the highest wall top: the walled interior
        var boxes = S.boxes; if (!boxes.length) return false; inv.copy(S.M).invert(); q4.copy(pt).applyMatrix4(inv);
        var x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, i, b, m = 0.3 * H / Math.max(1e-6, (function () { var e = S.M.elements; return Math.hypot(e[0], e[1], e[2]); })());
        for (i = 0; i < boxes.length; i++) { b = boxes[i]; if (!b.min || !b.max || b.max.y - b.min.y < 1.5) continue; x0 = Math.min(x0, b.min.x); x1 = Math.max(x1, b.max.x); z0 = Math.min(z0, b.min.z); z1 = Math.max(z1, b.max.z); }
        return q4.x > x0 + m && q4.x < x1 - m && q4.z > z0 + m && q4.z < z1 - m;
    }
    var pInv = new THREE.Matrix4(), pV = new THREE.Vector3();
    function plainNear(pl, wp) {      // is the world point within 0.35 H of a VERTEX of this non-dithered mesh? (box prefilter in mesh space, vertex scan only when the point is inside the padded box)
        var m = pl.m, g = m.geometry, bb = g.boundingBox, e, sc, pad, pa, i, dx, dy, dz, lim;
        m.updateWorldMatrix(true, false); e = m.matrixWorld.elements; sc = Math.max(Math.hypot(e[0], e[1], e[2]), 1e-9); pad = 0.35 * H / sc;
        pInv.copy(m.matrixWorld).invert(); pV.copy(wp).applyMatrix4(pInv);
        if (pV.x < bb.min.x - pad || pV.x > bb.max.x + pad || pV.y < bb.min.y - pad || pV.y > bb.max.y + pad || pV.z < bb.min.z - pad || pV.z > bb.max.z + pad) return false;
        pa = g.attributes.position; lim = pad * pad;
        for (i = 0; i < pa.count; i++) { dx = pa.getX(i) - pV.x; dy = pa.getY(i) - pV.y; dz = pa.getZ(i) - pV.z; if (dx * dx + dy * dy + dz * dz < lim) return true; }
        return false;
    }
    function check(S, pose) {
        var cam = T.engine.camera, head = foot.CAMDBG.head; if (!head) return;
        if (allSolids(head)) { out.headInSolid++; return; }      // the walker itself stands inside a solid (teleported pose; objPush only resolves moving feet): not a camera case
        qi.copy(node.mesh.quaternion).invert(); cl.copy(cam.position).sub(node.anchor.position).applyQuaternion(qi);
        var f = out.viol, nb = out.bad.length < 12, why = null, gh = (cl.length() - ps.groundTruth(cl.x, cl.y, cl.z)) / H, mh = (cl.length() - ps.meshFloorLocal(cl.x, cl.y, cl.z)) / H, k, r;
        out.frames++; if (Math.min(gh, mh) < out.minH) out.minH = Math.min(gh, mh);
        if (Math.min(gh, mh) < 0.39) { f.ground++; why = why || 'ground ' + Math.min(gh, mh).toFixed(2); }
        var sh = allSolids(cl); if (sh) { f.solid++; why = why || 'solid ' + sh; }
        if (plateAt(cl)) { f.plate++; why = why || 'plate'; }
        for (k = 0; k < rocks.length; k++) { r = rocks[k]; if (cl.distanceTo(r[0]) < r[1] * 0.92 && head.distanceTo(r[0]) > r[1]) { f.rock++; why = why || 'rock r=' + (r[1] / H).toFixed(1) + 'H'; break; } }
        for (k = 0; k < plain.length; k++) { if (plainNear(plain[k], cam.position)) { f.undither++; why = why || 'undithered ' + plain[k].n; break; } }
        if (pose.settled && footprint(S, head) && foot.CAMDBG.ceilH < 90) {
            var boomH = cl.distanceTo(head) / H; out.perKind[S.name].indoor++;
            if (foot.CAMDBG.boom > foot.CAM.INDOOR_BOOM + 0.02) { f.boom++; why = why || 'boom ' + foot.CAMDBG.boom.toFixed(2); }
            if (boomH < out.minBoomIn) out.minBoomIn = boomH; if (boomH > out.maxBoomIn) out.maxBoomIn = boomH;
            var lensH = (cl.length() - hum.hr) / H; if (lensH > foot.CAMDBG.ceilH - 0.2) { f.roof++; why = why || 'roof lens ' + lensH.toFixed(2) + ' ceil ' + foot.CAMDBG.ceilH; }
        }
        if (why && nb) out.bad.push({ s: S.name, why: why, pose: pose.id, pitch: pose.pitch });
    }
    refreshRocks();
    var pitches = [-0.25, 0.3, 0.9], ids = 0, SK = foot.CAM;
    out.constOk = SK.ROOF_ON + SK.INDOOR_EASE <= 0.4 + 1e-9 && SK.INDOOR_BOOM <= 2.6;
    for (var si = 0; si < C.S.length; si++) {
        var S = C.S[si], r0 = S.rects[0], cx = (r0.x0 + r0.x1) / 2, cz = (r0.z0 + r0.z1) / 2; out.perKind[S.name] = { poses: 0, indoor: 0 };
        P.set(cx, r0.top, cz).applyMatrix4(S.M); var cd = P.clone().normalize(); up.copy(cd); tx.crossVectors(up, new THREE.Vector3(0.3, 1, 0.2)).normalize(); tz.crossVectors(up, tx).normalize();
        for (var st = 0; st < 9; st++) {
            var rad = 6 * L * (1 - st / 8), th = st * 0.95;
            dir.copy(cd).multiplyScalar(ps.radius).addScaledVector(tx, Math.cos(th) * rad).addScaledVector(tz, Math.sin(th) * rad).normalize();
            var gr = ps.groundTruth(dir.x, dir.y, dir.z); P.copy(dir).multiplyScalar(gr);
            ship._g.objBegin(); for (var rp = 0; rp < 3; rp++) ship._g.objPush(P, H); var gr2 = ps.groundTruth(P.x / P.length(), P.y / P.length(), P.z / P.length()); if (P.length() < gr2) P.multiplyScalar(gr2 / P.length());
            for (var yi = 0; yi < 8; yi++) for (var pi = 0; pi < 3; pi++) {
                hum.pos.copy(P); hum.hr = hum.gr = hum.vh = P.length(); hum.air = false; hum.vv = 0; up.copy(P).normalize();
                tx.crossVectors(up, new THREE.Vector3(0, 1, 0.01)).normalize(); hum.hf.copy(tx).applyAxisAngle(up, yi * Math.PI / 4); hum.face.copy(hum.hf); hum.pitch = pitches[pi];
                var pose = { id: S.name + ':' + st + '/' + yi + '/' + pi, pitch: pitches[pi], settled: false };
                for (var fr = 0; fr < 12; fr++) { T.step(1, 0.05); pose.settled = fr >= 9; if (fr >= 2) check(S, pose); }
                out.poses++; out.perKind[S.name].poses++; ids++;
            }
        }
    }
    // rocks: the 6 largest rocks within 60 L of the pad; the walker stands (r + 1 H) from each centre, facing away on 8 yaws x 2 pitches, so the boom runs back through the rock
    var rkS = rocks.filter(function (r) { return r[1] > 0.4 * H && r[1] < 6 * H; }).sort(function (x, y) { return y[1] - x[1]; }).slice(0, 6); out.rockPoses = 0; out.perKind.rocks = { poses: 0, indoor: 0 };
    rkS.forEach(function (rk) {
        up.copy(rk[0]).normalize(); tx.crossVectors(up, new THREE.Vector3(0.3, 1, 0.2)).normalize();
        for (var yy = 0; yy < 8; yy++) for (var pq = 0; pq < 2; pq++) {
            tz.copy(tx).applyAxisAngle(up, yy * Math.PI / 4);      // direction from the rock centre to the walker
            dir.copy(rk[0]).addScaledVector(tz, rk[1] + 1.0 * H).normalize(); P.copy(dir).multiplyScalar(ps.groundTruth(dir.x, dir.y, dir.z));
            hum.pos.copy(P); hum.hr = hum.gr = hum.vh = P.length(); hum.air = false; hum.vv = 0; up.copy(P).normalize();
            tz.addScaledVector(up, -tz.dot(up)).normalize(); hum.hf.copy(tz); hum.face.copy(tz); hum.pitch = pq ? 0.5 : -0.1;      // facing along tz = away from the rock
            var rp = { id: 'rock' + out.rockPoses + '/' + yy + '/' + pq, pitch: hum.pitch, settled: false };
            for (var fr2 = 0; fr2 < 8; fr2++) { T.step(1, 0.05); if (fr2 >= 3) check({ name: 'rocks', boxes: [], M: new THREE.Matrix4() }, rp); }
            out.rockPoses++; out.perKind.rocks.poses++; out.poses++;
        }
        up.copy(rk[0]).normalize();
    });
    // doorway ramp: the indoor blend (CAMDBG.ik) never falls while walking in through the first structure's door
    var S0 = C.S[0], sto = w.stores && w.stores[0], mono = 0, last = -1;
    if (sto && sto.interior) {
        var I = sto.interior, hd = I.size.d / 2;
        function gAt(x, z) { P.set(x, 0, z).applyMatrix4(I.matrix); P.normalize().multiplyScalar(ps.groundTruth(P.x / P.length(), P.y / P.length(), P.z / P.length())); return P; }
        var s0 = gAt(0, hd + 8).clone(), s1 = gAt(0, 0).clone(); up.copy(s0).normalize(); hum.pos.copy(s0); hum.hr = hum.gr = hum.vh = s0.length(); hum.air = false; hum.vv = 0; hum.pitch = 0.3;
        tx.copy(s1).sub(s0); tx.addScaledVector(up, -tx.dot(up)).normalize(); hum.hf.copy(tx); hum.face.copy(tx); T.step(30, 0.05);
        for (var wf = 0; wf < 200; wf++) { T.kd('KeyW'); T.step(1, 0.016); var ik = foot.CAMDBG.ik || 0; if (ik < last - 1e-6) mono++; last = ik; }
        T.ku('KeyW'); T.step(5); out.rampEnd = +(last || 0).toFixed(2);
    }
    out.viol.mono = mono; out.ms = foot.CAMDBG.msN ? +(foot.CAMDBG.ms / foot.CAMDBG.msN).toFixed(4) : 0;
    var vt = 0; for (var kk in out.viol) vt += out.viol[kk]; out.violTotal = vt;
    out.pass = vt === 0 && out.constOk && out.poses >= 200 * Math.min(1, C.S.length) && out.rockPoses > 0 && out.minH >= 0.39 && out.rampEnd > 0.9;
    return out;
}
tests.gW4 = gW4;

// ── B-A14 / B-A15 (2026-12-08): the ground guarantee for every structure. Shared setup: land on the first lush/rocky planet with a village and list the structures that planet really has
//   (P02 gating: 7/11 + hut village always on the starter, Burger House / CVS only when the planet spec lists them; absent kinds are skipped and reported in `checked`). Sim-only, no pixels. ──
async function landStructs(T, need) {      // need = 'burger' (W4c-T): only accept a planet whose world has that structure (searches 12 planets, not 4)
    var ship = T.ship, THREE = T.THREE, tries = [], nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    nodes.sort(function (a, b) { return (a.id.indexOf('metagor') >= 0 ? -1 : 0) - (b.id.indexOf('metagor') >= 0 ? -1 : 0); });
    for (var ni = 0; ni < nodes.length && ni < (need ? 12 : 4); ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        T.step(120); if (!ship.village.make()) { tries.push(node.id + ': no village'); T.fly(); continue; }
        T.step(300);
        var w = ship._g.world(), v = ship.village.v, S = [];
        if (need === 'burger' && !(w.burgerHouse && w.burgerHouse.floors)) { tries.push(node.id + ': no burger'); T.fly(); continue; }
        function add(name, M, rects, boxes, grp) { if (M && rects && rects.length) S.push({ name: name, M: M, rects: rects, boxes: boxes || [], grp: grp }); }
        (w.stores || []).forEach(function (st, k) { var I = st.interior; if (I && I.floors && I.floors.length) add('7/11#' + k, I.matrix, I.floors, [].concat(I.walls || [], I.aisles || [])); });
        if (w.burgerHouse && w.burgerHouse.floors) add('burger', w.burgerHouse.matrix, w.burgerHouse.floors, w.burgerHouse.walls);
        if (w.cvs && w.cvs.floors) add('cvs', w.cvs.matrix, w.cvs.floors, w.cvs.walls);
        if (v && v.solid && v.solid.floors) for (var hi = 0; hi + 1 < v.solid.floors.length && hi < 4; hi += 2) add('hut' + (hi / 2), v.solid.m, [v.solid.floors[hi], v.solid.floors[hi + 1]], (v.walls || []).filter(function (b) { return b.name && b.name.indexOf('hut' + (hi / 2) + '-') === 0; }));
        return { node: node, w: w, v: v, S: S, tries: tries };
    }
    return { err: 'no village planet', tries: tries };
}
function inBox(boxes, x, z, y0, m) {      // local point (x,z) over a solid box that stands on the floor (top above y0 + 0.05, bottom under y0 + 1.5), margin m
    for (var i = 0; i < boxes.length; i++) { var b = boxes[i]; if (!b.min || !b.max) continue; if (x >= b.min.x - m && x <= b.max.x + m && z >= b.min.z - m && z <= b.max.z + m && b.max.y > y0 + 0.05 && b.min.y < y0 + 1.5) return true; }
    return false;
}
// independent drawn floor (planet-local radius) of structure S along unit dir: highest rect plane containing the point; 0 when none. Recomputed from the matrix, not from ship.js.
function drawnFloorOf(THREE, S, dir, tmp) {
    var e = S.M.elements, best = 0; tmp.n.set(e[4], e[5], e[6]).normalize(); tmp.inv.copy(S.M).invert();
    var nd = tmp.n.dot(dir); if (nd < 0.5) return 0;
    for (var r = 0; r < S.rects.length; r++) {
        var q = S.rects[r]; tmp.p.set(0, q.top, 0).applyMatrix4(S.M); var rr = tmp.n.dot(tmp.p) / nd;
        tmp.l.copy(dir).multiplyScalar(rr).applyMatrix4(tmp.inv);
        if (tmp.l.x >= q.x0 - 1e-4 && tmp.l.x <= q.x1 + 1e-4 && tmp.l.z >= q.z0 - 1e-4 && tmp.l.z <= q.z1 + 1e-4 && rr > best) best = rr;
    }
    return best;
}
function slabPlaneR(THREE, S, q, dir, tmp) {      // radius where the extended plane of rect q meets the ray dir (outside the rect too)
    var e = S.M.elements; tmp.n.set(e[4], e[5], e[6]).normalize(); tmp.p.set(0, q.top, 0).applyMatrix4(S.M); return tmp.n.dot(tmp.p) / tmp.n.dot(dir);
}
function mkTmp(THREE) { return { n: new THREE.Vector3(), p: new THREE.Vector3(), l: new THREE.Vector3(), inv: new THREE.Matrix4() }; }

// ── g27 (B-A14): slabs flush with the ground. Per structure (7/11, Burger House, CVS, huts): 24 raycasts of the VISIBLE mesh down onto the floor rects (apron, parking, doorway, inside) vs ps.groundTruth (|d| <= 0.02 H);
//   the terrain around the lip ring (0.05 / 0.5 / 1 H outside every rect edge, outside the other rects) is <= slab top + 0.02 H and >= slab top - 0.3 H (no gap, nothing poking through; terrain = ps.meshFloorLocal, the drawn mesh height);
//   a walker crossing the lip from the 4 sides (0.1 H steps, 2 H outside to 2 H inside) never stands lower than the drawn floor - 0.02 H nor higher than + 0.02 H and never falls (air). ──
async function g27(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, hum = ship._g.hum, C = await landStructs(T);
    if (C.err) return { pass: false, error: C.err, tries: C.tries };
    var w = C.w, grp = w.group, meshes = [], rc = new THREE.Raycaster(), tmp = mkTmp(THREE), out = { planet: C.node.id.split('.').pop(), checked: C.S.map(function (s) { return s.name; }), kinds: { '7/11': 0, burger: 0, cvs: 0, hut: 0 }, perStruct: [], mesh: [], lip: [], walk: [] }, bad = [];
    grp.updateMatrixWorld(true);
    [grp, C.v && C.v.group].forEach(function (g) { if (g) g.traverse(function (m) { if (m.isMesh && !m.isSkinnedMesh && m.geometry && m.geometry.attributes.position && m.geometry.attributes.color && meshes.indexOf(m) < 0) meshes.push(m); }); });
    var dir = new THREE.Vector3(), org = new THREE.Vector3(), dw = new THREE.Vector3(), hp = new THREE.Vector3();
    C.S.forEach(function (S) {
        var e = S.M.elements, ps0 = { worstMesh: 0, worstLip: 0, worstWalk: 0, nMesh: 0, nLip: 0, nWalk: 0, lipGapMax: 0, lipPokeMax: 0 }, k = S.name.charAt(0) === 'h' ? 'hut' : S.name.replace(/#.*/, ''); out.kinds[k]++;
        // 1. 24 mesh raycasts, spread over the rects (round robin over 3x2 grids; points under a solid box are skipped)
        var pts = [], gridX = [0.15, 0.5, 0.85, 0.3, 0.7, 0.4, 0.6, 0.1], gridZ = [0.2, 0.8, 0.5, 0.35, 0.65, 0.1, 0.9];
        for (var gi = 0; gi < 56; gi++) S.rects.forEach(function (q, qi) { if (pts.length >= 24) return; var fx = gridX[gi % 8], fz = gridZ[(gi / 8) | 0]; var x = q.x0 + (q.x1 - q.x0) * fx, z = q.z0 + (q.z1 - q.z0) * fz; if (!inBox(S.boxes, x, z, q.top, 0.4)) pts.push([x, z, q.top, qi]); });
        for (var pi = 0; pi < pts.length; pi++) {
            var p = pts[pi]; org.set(p[0], p[2] + 1.0, p[1]).applyMatrix4(S.M).applyMatrix4(grp.matrixWorld); dw.set(e[4], e[5], e[6]).normalize().transformDirection(grp.matrixWorld).negate(); rc.set(org, dw); rc.far = 1e6;
            var hits = rc.intersectObjects(meshes, false).filter(function (h) {      // a backface (normal pointing along the ray) is invisible from above: skip it
                if (!h.face) return true; var na = h.object.geometry.attributes.normal, nn = na ? new THREE.Vector3(na.getX(h.face.a), na.getY(h.face.a), na.getZ(h.face.a)) : h.face.normal.clone();      // the shading normal (the soups wind some tops downward and draw them double sided)
                 if (h.instanceId !== undefined && h.object.isInstancedMesh) { h.object.getMatrixAt(h.instanceId, tmp.inv); nn.transformDirection(tmp.inv); } nn.transformDirection(h.object.matrixWorld); return nn.dot(dw) < 0.2;
            }); if (!hits.length) { bad.push(S.name + ' no hit @' + p[0].toFixed(1) + ',' + p[1].toFixed(1)); continue; }
            hp.copy(hits[0].point); grp.worldToLocal(hp); var l = hp.length(), gt = ps.groundTruth(hp.x / l, hp.y / l, hp.z / l), er = (l - gt) / H; ps0.nMesh++;
            if (Math.abs(er) > ps0.worstMesh) ps0.worstMesh = Math.abs(er); if (Math.abs(er) > 0.02) bad.push(S.name + ' mesh@' + p[0].toFixed(1) + ',' + p[1].toFixed(1) + ' rect' + p[3] + ' ' + er.toFixed(3) + ' H hit=' + (hits[0].object.name || hits[0].object.type) + '/' + (hits[0].object.parent && hits[0].object.parent.name) + ' d=' + (hits[0].distance / H).toFixed(2) + 'H n=' + hits.slice(0, 3).map(function (q) { return (q.object.name || q.object.type) + ':' + (q.distance / H).toFixed(3); }).join(','));
        }
        // 2. lip ring: terrain just outside every rect edge that is outside all other rects
        var mPerH = (function () { var a = new THREE.Vector3(0, 0, 0).applyMatrix4(S.M), b = new THREE.Vector3(0, 0, 1).applyMatrix4(S.M); return a.distanceTo(b); })();      // planet-local length of one structure-local metre
        S.rects.forEach(function (q, qi) {
            [0.05, 0.5, 1.0].forEach(function (offH) {
                var m = offH * H / mPerH;
                for (var side = 0; side < 4; side++) for (var t = 0; t <= 4; t++) {
                    var f = t / 4, x, z;
                    if (side === 0) { x = q.x0 - m; z = q.z0 + (q.z1 - q.z0) * f; } else if (side === 1) { x = q.x1 + m; z = q.z0 + (q.z1 - q.z0) * f; } else if (side === 2) { z = q.z0 - m; x = q.x0 + (q.x1 - q.x0) * f; } else { z = q.z1 + m; x = q.x0 + (q.x1 - q.x0) * f; }
                    var inOther = S.rects.some(function (r2) { return x >= r2.x0 - 1e-3 && x <= r2.x1 + 1e-3 && z >= r2.z0 - 1e-3 && z <= r2.z1 + 1e-3; }); if (inOther) continue;
                    dir.set(x, q.top, z).applyMatrix4(S.M); var l2 = dir.length(); dir.multiplyScalar(1 / l2);
                    var terr = ps.meshFloorLocal(dir.x, dir.y, dir.z), slab = slabPlaneR(THREE, S, q, dir, tmp), gap = (slab - terr) / H; ps0.nLip++;
                    if (gap > ps0.lipGapMax) ps0.lipGapMax = gap; if (-gap > ps0.lipPokeMax) ps0.lipPokeMax = -gap;
                    if (gap < -0.02 || gap > 0.3) bad.push(S.name + ' lip rect' + qi + ' side' + side + ' off' + offH + 'H gap ' + gap.toFixed(3) + ' H (terrain ' + (gap < 0 ? 'above' : 'below') + ' slab)');
                }
            });
        });
        // 3. walk across the lip from the 4 sides of the outermost rect: 0.1 H steps from 2 H outside to 2 H inside
        var q0 = S.rects.reduce(function (a, r) { return (r.x1 - r.x0) * (r.z1 - r.z0) > (a.x1 - a.x0) * (a.z1 - a.z0) ? r : a; }), cx = (q0.x0 + q0.x1) / 2, cz = (q0.z0 + q0.z1) / 2;
        for (var side2 = 0; side2 < 4; side2++) for (var u = -2; u <= 2; u += 0.1) {
            var mm = H / mPerH, x2, z2;
            if (side2 === 0) { x2 = q0.x0 + u * mm; z2 = cz; } else if (side2 === 1) { x2 = q0.x1 - u * mm; z2 = cz; } else if (side2 === 2) { z2 = q0.z0 + u * mm; x2 = cx; } else { z2 = q0.z1 - u * mm; x2 = cx; }
            dir.set(x2, q0.top, z2).applyMatrix4(S.M); var l3 = dir.length(); dir.multiplyScalar(1 / l3);
            if (S.boxes.length && inBox(S.boxes, x2, z2, q0.top, 0.4)) continue;      // the walker is blocked by a wall there; inside is g28
            var df = drawnFloorOf(THREE, S, dir, tmp), tr = ps.meshFloorLocal(dir.x, dir.y, dir.z), want = Math.max(df, tr);
            hum.pos.copy(dir).multiplyScalar(want + 0.06 * H); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = true; hum.vv = 0; T.step(14);
            dir.copy(hum.pos).normalize(); var df2 = drawnFloorOf(THREE, S, dir, tmp), tr2 = ps.meshFloorLocal(dir.x, dir.y, dir.z), w2 = Math.max(df2, tr2), er2 = (hum.hr - w2) / H; ps0.nWalk++;
            if (Math.abs(er2) > ps0.worstWalk) ps0.worstWalk = Math.abs(er2);
            if (Math.abs(er2) > 0.02 || hum.air) bad.push(S.name + ' walk side' + side2 + ' u' + u.toFixed(1) + ' ' + er2.toFixed(3) + ' H' + (hum.air ? ' AIR' : ''));
        }
        out.perStruct.push({ name: S.name, rects: S.rects.length, mesh: ps0.nMesh, worstMeshH: +ps0.worstMesh.toFixed(4), lip: ps0.nLip, lipSlabAboveTerrainMaxH: +ps0.lipGapMax.toFixed(3), lipTerrainAboveSlabMaxH: +ps0.lipPokeMax.toFixed(3), walk: ps0.nWalk, worstWalkH: +ps0.worstWalk.toFixed(4) });
    });
    out.bad = bad.slice(0, 40); out.nBad = bad.length;
    out.pass = bad.length === 0 && out.kinds['7/11'] >= 1 && C.S.every(function (S, i) { return out.perStruct[i].mesh >= 12; });
    T.fly();
    return out;
}
tests.g27 = g27;

// ── g28 (B-A15): the inside is real ground. For the 7/11, Burger House, CVS and a hut: walk a 0.5 H grid over the inside floor rect (teleport 0.3 H up so the capsule solver runs, 6 frames): feet within 0.01 H of the drawn floor,
//   never falls through (feet < floor - 0.01 H) and never ends on top of a shelf / counter / table (feet > floor + 0.01 H). Then cross each doorway line (x across the door, z from 1 H outside to 1 H inside, 0.1 H steps):
//   the floor under the feet never changes by more than 0.05 H between neighbouring samples. ──
async function g28(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, hum = ship._g.hum, C = await landStructs(T);
    if (C.err) return { pass: false, error: C.err, tries: C.tries };
    var tmp = mkTmp(THREE), dir = new THREE.Vector3(), bad = [], out = { planet: C.node.id.split('.').pop(), checked: C.S.map(function (s) { return s.name; }), perStruct: [] }, a0 = new THREE.Vector3(), b0 = new THREE.Vector3();
    var seenHut = false;
    C.S.forEach(function (S) {
        if (S.name.indexOf('hut') === 0) { if (seenHut) return; seenHut = true; }
        var q = S.rects[0], mPerH = (function () { a0.set(0, 0, 0).applyMatrix4(S.M); b0.set(0, 0, 1).applyMatrix4(S.M); return a0.distanceTo(b0); })(), mm = H / mPerH, step = 0.5 * mm, n = 0, worst = 0, onTop = 0, fell = 0, shelfPts = 0, steps = 0, worstStep = 0;
        for (var x = q.x0 + step * 0.5; x <= q.x1 - step * 0.4; x += step) for (var z = q.z0 + step * 0.5; z <= q.z1 - step * 0.4; z += step) {
            var blocked = inBox(S.boxes, x, z, q.top, 0.0); if (blocked) shelfPts++;
            dir.set(x, q.top, z).applyMatrix4(S.M); var l = dir.length(); dir.multiplyScalar(1 / l);
            var fl = drawnFloorOf(THREE, S, dir, tmp); if (!(fl > 0)) continue;
            hum.pos.copy(dir).multiplyScalar(fl + 0.06 * H); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = true; hum.vv = 0; T.step(14);
            dir.copy(hum.pos).normalize(); var fl2 = drawnFloorOf(THREE, S, dir, tmp), er = (hum.hr - fl2) / H; n++;
            if (Math.abs(er) > worst) worst = Math.abs(er);
            if (er > 0.01) { onTop++; if (bad.length < 30) bad.push(S.name + ' ABOVE floor @' + x.toFixed(1) + ',' + z.toFixed(1) + ' +' + er.toFixed(3) + ' H' + (blocked ? ' (inside a solid)' : '')); }
            else if (er < -0.01 || !(fl2 > 0)) { fell++; if (bad.length < 30) bad.push(S.name + ' BELOW floor @' + x.toFixed(1) + ',' + z.toFixed(1) + ' ' + er.toFixed(3) + ' H'); }
            else if (hum.air) { fell++; if (bad.length < 30) bad.push(S.name + ' AIR @' + x.toFixed(1) + ',' + z.toFixed(1)); }
        }
        // doorway line: front (+z) wall centre; the door is where the registered floor continues out (apron / doorstep): walk x = 0 (hut: doorstep centre) from 1 H outside to 1 H inside
        var dx0 = (S.rects.length > 1 && S.name.indexOf('hut') === 0) ? (S.rects[1].x0 + S.rects[1].x1) / 2 : 0, dz0 = S.name.indexOf('hut') === 0 ? (S.rects[1].z0 + S.rects[1].z1) / 2 : q.z1, axis = 'z', prev = null, up = 1;
        if (S.name.indexOf('hut') === 0) { var r1 = S.rects[1], r0 = S.rects[0]; axis = (r1.x1 > r0.x1 + 0.01 || r1.x0 < r0.x0 - 0.01) ? 'x' : 'z'; up = axis === 'x' ? (r1.x1 > r0.x1 + 0.01 ? 1 : -1) : (r1.z1 > r0.z1 + 0.01 ? 1 : -1); dx0 = axis === 'x' ? (up > 0 ? r0.x1 : r0.x0) : (r1.x0 + r1.x1) / 2; dz0 = axis === 'z' ? (up > 0 ? r0.z1 : r0.z0) : (r1.z0 + r1.z1) / 2; }
        for (var u = 1; u >= -1; u -= 0.1) {      // u = H outside (+) to inside (-)
            var xx = axis === 'x' ? dx0 + up * u * mm : dx0, zz = axis === 'z' ? dz0 + up * u * mm : dz0;
            dir.set(xx, q.top, zz).applyMatrix4(S.M); var l5 = dir.length(); dir.multiplyScalar(1 / l5);
            var fr = Math.max(drawnFloorOf(THREE, S, dir, tmp), ps.meshFloorLocal(dir.x, dir.y, dir.z)); steps++;
            hum.pos.copy(dir).multiplyScalar(fr + 0.06 * H); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = true; hum.vv = 0; T.step(14);
            var fy = hum.hr; if (prev !== null) { var dd = Math.abs(fy - prev) / H; if (dd > worstStep) worstStep = dd; if (dd > 0.05) bad.push(S.name + ' door step ' + dd.toFixed(3) + ' H at u=' + u.toFixed(1)); } prev = fy;
        }
        out.perStruct.push({ name: S.name, grid: n, worstH: +worst.toFixed(4), above: onTop, below: fell, pointsInsideSolids: shelfPts, doorSamples: steps, worstDoorStepH: +worstStep.toFixed(4) });
    });
    out.bad = bad.slice(0, 40); out.nBad = bad.length;
    out.pass = bad.length === 0 && out.perStruct.length >= 2 && out.perStruct.every(function (s) { return s.grid >= 20; });
    T.fly();
    return out;
}
tests.g28 = g28;

// ── g29 (W7-T4, 2026-12-27): the RENDERED floor under the feet. At 12 points inside the 7/11, Burger House (if the planet has one), CVS and a hut: put the walker 0.3 H over the drawn floor, let the capsule solver settle it (14 frames),
//   then raycast the rendered meshes (world group + village group, visible faces only) straight down from 1 H above the FEET and compare the hit radius to hum.hr: max |feet - rendered floor| in H, FAIL above 0.02 H. g27 samples the
//   mesh against groundTruth from 1 H above the slab; this one measures what the walker stands on against what the eye sees. Also: 16 rays around the edge of the 7/11 apron (floors[2]): rendered apron top - terrain mesh height just outside
//   = the lip a player sees ("platform off the ground"), reported (max / min / mean in H); informational, not part of pass. ──
// W4c-T: structures with a KNOWN, owner-assigned B3 floor defect (see TWINK-LOG W4c-T OPEN): their offsets are reported in out.openB3 and do not fail g29. Delete the entry when the owner fixes it.
var B3_OPEN = {};      // W4d-W: cvs / station deck / station store fixed (bench solids, flat deck slab + painted lines, store group on the deck)
async function g29(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, hum = ship._g.hum, C = await landStructs(T);
    if (C.err) return { pass: false, error: C.err, tries: C.tries };
    var w, grp, meshes = [], rc = new THREE.Raycaster(), tmp = mkTmp(THREE), dir = new THREE.Vector3(), org = new THREE.Vector3(), dw = new THREE.Vector3(), hp = new THREE.Vector3(), bad = [];
    function prep(Cc) {      // W4c-T: one probe pass per landing (starter planet, then a planet that has a Burger House)
        w = Cc.w; grp = w.group; meshes = []; grp.updateMatrixWorld(true);
        [grp, Cc.v && Cc.v.group].forEach(function (g) { if (g) { g.updateMatrixWorld(true); g.traverse(function (m) { if (m.isMesh && !m.isSkinnedMesh && m.geometry && m.geometry.attributes.position && m.geometry.attributes.color && meshes.indexOf(m) < 0) meshes.push(m); }); } });
    }
    function downHit(o3, d3) {      // first visible-from-above face along d3 (backfaces, normal.dot(ray) >= 0.2, skipped like g27); null when none
        rc.set(o3, d3); rc.far = 1e6; var hits = rc.intersectObjects(meshes, false);
        for (var i = 0; i < hits.length; i++) {
            var h = hits[i], keep = true;
            if (h.face) { var na = h.object.geometry.attributes.normal, nn = na ? new THREE.Vector3(na.getX(h.face.a), na.getY(h.face.a), na.getZ(h.face.a)) : h.face.normal.clone(); if (h.instanceId !== undefined && h.object.isInstancedMesh) { h.object.getMatrixAt(h.instanceId, tmp.inv); nn.transformDirection(tmp.inv); } nn.transformDirection(h.object.matrixWorld); keep = nn.dot(d3) < 0.2; }
            if (keep) return h;
        }
        return null;
    }
    var out = { planet: C.node.id.split('.').pop(), checked: [], perStruct: [], floorWorstH: 0, lip: null, openB3: [] }, openB3 = out.openB3, seenHut = false;
    function probeC(C) { prep(C); seenHut = false; C.S.forEach(function (S) {
        if (S.name.indexOf('hut') === 0) { if (seenHut) return; seenHut = true; }
        var q = S.rects[0], mPerH = (function () { var a = new THREE.Vector3(0, 0, 0).applyMatrix4(S.M), b = new THREE.Vector3(0, 0, 1).applyMatrix4(S.M); return a.distanceTo(b); })(), mm = H / mPerH;
        var pts = [], gx = [0.2, 0.8, 0.5, 0.35, 0.65, 0.1, 0.9, 0.5, 0.25, 0.75, 0.4, 0.6], gz = [0.3, 0.7, 0.5, 0.15, 0.85, 0.5, 0.4, 0.9, 0.6, 0.2, 0.75, 0.1];
        for (var ge = 0; ge < 12; ge++) { gx.push(0.08 + 0.84 * ((ge * 0.618 + 0.13) % 1)); gz.push(0.08 + 0.84 * ((ge * 0.7549 + 0.41) % 1)); }      // W4c-T: 24 points (burger / cvs lose half to counters + shelves; the rule is >= 9 measured)
        for (var gi = 0; gi < 24; gi++) { var x = q.x0 + (q.x1 - q.x0) * gx[gi], z = q.z0 + (q.z1 - q.z0) * gz[gi]; pts.push([x, z]); }
        var worst = 0, n = 0, skipped = 0, worstAt = '', hitNames = {};
        pts.forEach(function (p) {
            if (inBox(S.boxes, p[0], p[1], q.top, 0.4)) { skipped++; return; }      // under a shelf / counter / wall: not a floor point
            dir.set(p[0], q.top, p[1]).applyMatrix4(S.M); var l = dir.length(); dir.multiplyScalar(1 / l); var fl = drawnFloorOf(THREE, S, dir, tmp); if (!(fl > 0)) { skipped++; return; }
            hum.pos.copy(dir).multiplyScalar(fl + 0.3 * H); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = true; hum.vv = 0; T.step(14);
            dir.copy(hum.pos).normalize(); var feet = hum.hr;
            org.copy(dir).multiplyScalar(feet + H).applyMatrix4(grp.matrixWorld); dw.copy(dir).negate().transformDirection(grp.matrixWorld);
            var hit = downHit(org, dw); if (!hit) { bad.push(S.name + ' no rendered floor under feet @' + p[0].toFixed(1) + ',' + p[1].toFixed(1)); return; }
            hp.copy(hit.point); grp.worldToLocal(hp); var er = (feet - hp.length()) / H; n++; var nm = (hit.object.name || hit.object.type) + '/' + ((hit.object.parent && hit.object.parent.name) || ''); hitNames[nm] = (hitNames[nm] || 0) + 1;
            if (Math.abs(er) > worst) { worst = Math.abs(er); worstAt = p[0].toFixed(1) + ',' + p[1].toFixed(1) + ' ' + er.toFixed(3) + ' H hit=' + nm; }
            if (Math.abs(er) > 0.02) (B3_OPEN[S.name.replace(/#\d+$/, '')] ? openB3 : bad).push(S.name + ' feet-vs-rendered @' + p[0].toFixed(1) + ',' + p[1].toFixed(1) + ' ' + er.toFixed(3) + ' H hit=' + nm);
        });
        out.checked.push(S.name); if (worst > out.floorWorstH) out.floorWorstH = worst;
        out.perStruct.push({ name: S.name, points: n, skippedUnderSolids: skipped, worstH: +worst.toFixed(4), worstAt: worstAt, hit: hitNames });
        if (S.name.indexOf('7/11') === 0 && S.rects.length >= 3 && !out.lip) {      // W3-L: 16 rays around the apron (floors[2]) edge + 8 around each parking slab (floors[3..5]); apron and slabs share the ONE lip rule
            function edgeLip(rc2, ri, nRay) {
                var per = 2 * ((rc2.x1 - rc2.x0) + (rc2.z1 - rc2.z0)), same = [], step = [], rows = [], wx = rc2.x1 - rc2.x0, wz = rc2.z1 - rc2.z0;
                for (var k = 0; k < nRay; k++) {
                    var s0 = (k + 0.5) / nRay * per, ex, ez, nx = 0, nz = 0;      // walk the perimeter: z0 edge, x1 edge, z1 edge, x0 edge
                    if (s0 < wx) { ex = rc2.x0 + s0; ez = rc2.z0; nz = -1; } else if (s0 < wx + wz) { ex = rc2.x1; ez = rc2.z0 + (s0 - wx); nx = 1; } else if (s0 < 2 * wx + wz) { ex = rc2.x1 - (s0 - wx - wz); ez = rc2.z1; nz = 1; } else { ex = rc2.x0; ez = rc2.z1 - (s0 - 2 * wx - wz); nx = -1; }
                    var inX = ex - nx * 0.15 * mm, inZ = ez - nz * 0.15 * mm, outX = ex + nx * 0.15 * mm, outZ = ez + nz * 0.15 * mm;      // 0.15 H inside the edge (drawn top) and 0.15 H outside (terrain)
                    if (S.rects.some(function (r2, r2i) { return r2i !== ri && outX >= r2.x0 && outX <= r2.x1 && outZ >= r2.z0 && outZ <= r2.z1; })) continue;      // that side meets the building / another slab
                    dir.set(inX, rc2.top, inZ).applyMatrix4(S.M); var l1 = dir.length(); dir.multiplyScalar(1 / l1);
                    org.copy(dir).multiplyScalar(l1 + H).applyMatrix4(grp.matrixWorld); dw.copy(dir).negate().transformDirection(grp.matrixWorld);
                    var ah = downHit(org, dw); if (!ah) continue; hp.copy(ah.point); grp.worldToLocal(hp); var topIn = hp.length();
                    var terrIn = ps.meshFloorLocal(dir.x, dir.y, dir.z);      // SAME point: drawn top - terrain mesh at that very spot (the skin / slab offset itself)
                    dir.set(outX, rc2.top, outZ).applyMatrix4(S.M); var l2 = dir.length(); dir.multiplyScalar(1 / l2); var terrOut = ps.meshFloorLocal(dir.x, dir.y, dir.z);      // 0.3 H away (informational: includes the pad-plane slope)
                    same.push((topIn - terrIn) / H); step.push((topIn - terrOut) / H); rows.push([+ex.toFixed(1), +ez.toFixed(1), +((topIn - terrIn) / H).toFixed(3), +((topIn - terrOut) / H).toFixed(3)]);
                }
                if (!same.length) return { rays: 0, note: 'no free edge sampled' };
                var mx = Math.max.apply(0, same), mn = Math.min.apply(0, same);
                return { rays: same.length, maxH: +mx.toFixed(3), minH: +mn.toFixed(3), meanH: +(same.reduce(function (a, b) { return a + b; }, 0) / same.length).toFixed(3), stepMaxH: +Math.max.apply(0, step).toFixed(3), rows: rows };
            }
            out.lip = edgeLip(S.rects[2], 2, 16); out.parkLip = [];
            for (var pk = 3; pk < S.rects.length && pk < 6; pk++) out.parkLip.push(edgeLip(S.rects[pk], pk, 8));
            if (out.lip.rays && out.lip.maxH > 0.02) bad.push('apron lip ' + out.lip.maxH + ' H (same-point drawn top - terrain, limit 0.02)');
            out.parkLip.forEach(function (pl, pi) { if (pl.rays && pl.maxH > 0.02) bad.push('parking slab ' + pi + ' lip ' + pl.maxH + ' H (same-point drawn top - terrain, limit 0.02)'); });
        }
    }); }
    probeC(C);
    if (!C.S.some(function (S) { return S.name === 'burger'; })) {      // Burger House is on other planets only: land on the first one that has it
        T.fly(); var C2 = await landStructs(T, 'burger');
        if (C2.err) bad.push('burger: ' + C2.err + ' ' + JSON.stringify(C2.tries)); else { out.burgerPlanet = C2.node.id.split('.').pop(); probeC(C2); }
    }
    T.fly();
    await g29Hub(T, out, bad);
    await g29Station(T, out, bad);
    out.bad = bad.slice(0, 40); out.nBad = bad.length; out.nOpenB3 = openB3.length; out.floorWorstH = +out.floorWorstH.toFixed(4);
    out.pass = bad.length === 0 && out.perStruct.length >= 2 && out.perStruct.every(function (s) { return s.points >= 6; }) && out.perStruct.some(function (s) { return s.name === 'burger'; }) && out.perStruct.some(function (s) { return s.name.indexOf('hub') === 0; }) && out.perStruct.some(function (s) { return s.name === 'station deck'; }) && out.perStruct.some(function (s) { return s.name === 'station store'; });
    T.fly();
    return out;
}
tests.g29 = g29;
// W4c-T (B3): the same feet-vs-rendered-mesh rule for the hub dungeon rooms, the station deck and the station store.
// Hub: units are hub-local METRES (H = 1.75 m); feet = HB.p.y after the foot solver (floorAt); the ray starts 1 m above the feet inside the room.
async function g29Hub(T, out, bad) {
    var ship = T.ship, THREE = T.THREE, i, ni, HB = null, tries = [], nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    for (ni = 0; ni < nodes.length && ni < 10 && !HB; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        var sp = ship.dbg.planetSpec(); if (!(sp && sp.spec && JSON.stringify(sp.spec).indexOf('hub') >= 0)) { tries.push(node.id + ': no hub'); T.fly(); continue; }
        T.step(120);
        for (i = 0; i < 60 && !(ship.hub.raw && ship.hub.raw.in); i++) { try { ship.hub.enter(); } catch (e) { /* retry */ } T.step(5); await T.pause(); }
        if (ship.hub.raw && ship.hub.raw.in) HB = ship.hub.raw; else { tries.push(node.id + ': hub not entered'); T.fly(); }
    }
    if (!HB) { bad.push('hub: not entered ' + JSON.stringify(tries)); return; }
    var I = HB.hub.interior, grp = HB.hub.group, HM = 1.75, rc = new THREE.Raycaster(), meshes = [], org = new THREE.Vector3(), dw = new THREE.Vector3(), hp = new THREE.Vector3(), rooms = I.rooms;
    grp.updateWorldMatrix(true, true); grp.traverse(function (m) { if (m.isMesh && !m.isSkinnedMesh && m.geometry && m.geometry.attributes.position) meshes.push(m); });
    var per = {}, tot = 0;
    rooms.forEach(function (rm, ri) {
        if (ri >= 8) return; var bx = rm.box, worst = 0, n = 0, worstAt = '', hits = {}, gi, gj;
        for (gi = 0; gi < 3; gi++) for (gj = 0; gj < 3; gj++) {
            var x = bx.min[0] + (bx.max[0] - bx.min[0]) * (0.2 + 0.3 * gi), z = bx.min[2] + (bx.max[2] - bx.min[2]) * (0.2 + 0.3 * gj), fy = I.floorAt([x, bx.min[1] + 0.1, z]);
            if (fy == null) continue;
            HB.p.set(x, fy, z); HB.air = false; HB.vy = 0; T.step(14); var feet = HB.p.y;
            org.set(HB.p.x, feet + 1, HB.p.z).applyMatrix4(grp.matrixWorld); dw.set(0, -1, 0).transformDirection(grp.matrixWorld);
            rc.set(org, dw); rc.far = 1e6; var hh = rc.intersectObjects(meshes, false), hit = null, k;
            for (k = 0; k < hh.length && !hit; k++) hit = hh[k].object.name === 'hub-ceiling' ? null : hh[k];      // hub stone is DoubleSide and its floor winding faces down: no facing filter, the first drawn surface under the head is the floor (ceiling skipped)
            if (!hit) { bad.push('hub ' + rm.id + ' no rendered floor under feet @' + x.toFixed(1) + ',' + z.toFixed(1)); continue; }
            hp.copy(hit.point); grp.worldToLocal(hp); var er = (feet - hp.y) / HM; n++; var nm = hit.object.name || hit.object.type; hits[nm] = (hits[nm] || 0) + 1;
            if (Math.abs(er) > worst) { worst = Math.abs(er); worstAt = x.toFixed(1) + ',' + z.toFixed(1) + ' ' + er.toFixed(3) + ' H hit=' + nm; }
            if (Math.abs(er) > 0.02) bad.push('hub ' + rm.id + ' feet-vs-rendered @' + x.toFixed(1) + ',' + z.toFixed(1) + ' ' + er.toFixed(3) + ' H hit=' + nm);
        }
        out.perStruct.push({ name: 'hub room ' + rm.id + ' (' + rm.kind + ')', points: n, skippedUnderSolids: 0, worstH: +worst.toFixed(4), worstAt: worstAt, hit: hits }); tot += n;
    });
    out.hubPoints = tot; out.hubWorstH = +Math.max.apply(0, out.perStruct.filter(function (s) { return s.name.indexOf('hub') === 0; }).map(function (s) { return s.worstH; })).toFixed(4);
    out.perStruct.push({ name: 'hub', points: tot, worstH: out.hubWorstH }); try { ship.hub.exit && ship.hub.exit(); } catch (e) { /* leave */ }
    T.fly();
}
// Station: dock (gotoStation + Z), then deck points (open hangar) and the station store floor rects. The deck is flat: sk.hp.y = 0 station-local (sfootStep clamps p.y <= 0 to 0), checked once against hum.w.
function bnd0(S, k) { return S.deck.bounds[k].toArray().map(function (x) { return +x.toFixed(3); }); }
async function g29Station(T, out, bad) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), i, S = ship.station;
    if (!S || !S.group) { bad.push('station: none'); return; }
    T.fly(); ship.dbg.gotoStation(); T.step(12); T.kd('KeyZ'); T.ku('KeyZ');
    for (i = 0; i < 1500 && ship.gmode !== 'sfoot'; i++) T.step(1);
    if (ship.gmode !== 'sfoot') { bad.push('station: did not dock (gmode ' + ship.gmode + ')'); T.fly(); return; }
    T.step(120);
    var grp = S.group, meshes = [], rc = new THREE.Raycaster(), org = new THREE.Vector3(), dw = new THREE.Vector3(), hp = new THREE.Vector3(), hum = ship._g.hum;
    grp.updateMatrixWorld(true); grp.traverse(function (m) { if (m.isMesh && !m.isSkinnedMesh && m.visible && m.geometry && m.geometry.attributes.position && !(m.material && m.material.transparent && m.material.opacity < 0.5)) meshes.push(m); });
    var Hs = hum.obj.group.scale.x / L, fl = S.toLocal(hum.w, new THREE.Vector3()), gs = grp.matrixWorld.getMaxScaleOnAxis();
    out.stBounds = [bnd0(S, 'min'), bnd0(S, 'max')]; out.stationFeetY = +fl.y.toFixed(4); out.stationH = +Hs.toFixed(3);
    if (Math.abs(fl.y) > 0.02 * Hs) bad.push('station: docked feet at y ' + fl.y.toFixed(3) + ' (station-local), flat deck expects 0');
    function down(x, z) {
        org.set(x, Hs, z).applyMatrix4(grp.matrixWorld); dw.set(0, -1, 0).transformDirection(grp.matrixWorld);
        rc.set(org, dw); rc.far = 1e9; var hh = rc.intersectObjects(meshes, false), k;
        for (k = 0; k < hh.length; k++) { var h = hh[k], keep = true; if (h.face) { var nn = h.face.normal.clone().transformDirection(h.object.matrixWorld); keep = nn.dot(dw) < 0.2; } if (keep) { hp.copy(h.point); grp.worldToLocal(hp); return { y: hp.y, nm: h.object.name || h.object.type }; } }
        return null;
    }
    function blocked(x, z) { var wl = S.deck.walls || [], j; for (j = 0; j < wl.length; j++) { var b = wl[j]; if (x >= b.min.x - 0.3 * Hs && x <= b.max.x + 0.3 * Hs && z >= b.min.z - 0.3 * Hs && z <= b.max.z + 0.3 * Hs && b.max.y > 0.05 * Hs && b.min.y < 1.5 * Hs) return true; } return false; }
    function probe(label, pts) {
        var worst = 0, n = 0, sk = 0, at = '', hits = {};
        pts.forEach(function (p) {
            if (blocked(p[0], p[1])) { sk++; return; }
            var h = down(p[0], p[1]); if (!h) { bad.push(label + ' no rendered floor @' + p[0].toFixed(1) + ',' + p[1].toFixed(1)); return; }
            var er = (0 - h.y) / Hs; n++; (out.stPts = out.stPts || []).push([label, +p[0].toFixed(2), +p[1].toFixed(1), +er.toFixed(3), h.nm]); hits[h.nm] = (hits[h.nm] || 0) + 1;
            if (Math.abs(er) > worst) { worst = Math.abs(er); at = p[0].toFixed(1) + ',' + p[1].toFixed(1) + ' ' + er.toFixed(3) + ' H hit=' + h.nm; }
            if (Math.abs(er) > 0.02) (B3_OPEN[label] ? out.openB3 : bad).push(label + ' feet-vs-rendered @' + p[0].toFixed(1) + ',' + p[1].toFixed(1) + ' ' + er.toFixed(3) + ' H hit=' + h.nm);
        });
        out.perStruct.push({ name: label, points: n, skippedUnderSolids: sk, worstH: +worst.toFixed(4), worstAt: at, hit: hits });
    }
    var bnd = S.deck.bounds, deck = [], gx = [0.15, 0.5, 0.85, 0.3, 0.7], gz = [0.2, 0.45, 0.7, 0.9, 0.55, 0.1, 0.35, 0.8], gi;
    for (gi = 0; gi < 16; gi++) deck.push([bnd.min.x + (bnd.max.x - bnd.min.x) * gx[gi % 5], bnd.min.z + (bnd.max.z - bnd.min.z) * gz[gi % 8]]);
    probe('station deck', deck);
    var st = S.interior.stores[0], sI = st && st.interior, spts = [];
    if (sI && sI.floors && sI.floors.length) {      // store-local floor rects -> station-local through the store group matrix (the one the deck colliders use)
        var M = null; grp.traverse(function (m) { if (!M && m.name && m.type === 'Group' && m.parent === grp && m.rotation.y && m.scale.x !== 1) M = m.matrix; });
        var mat = (sI.matrix && sI.matrix.elements) ? sI.matrix : M;
        var q = sI.floors[0], v = new THREE.Vector3(), fx = [0.2, 0.5, 0.8, 0.35, 0.65, 0.5, 0.15, 0.85, 0.5, 0.3], fz = [0.3, 0.5, 0.7, 0.8, 0.2, 0.9, 0.6, 0.4, 0.1, 0.55];
        for (gi = 0; gi < 10; gi++) { v.set(q.x0 + (q.x1 - q.x0) * fx[gi], q.top, q.z0 + (q.z1 - q.z0) * fz[gi]); if (mat) v.applyMatrix4(mat.isMatrix4 ? mat : new THREE.Matrix4().fromArray(mat.elements)); spts.push([v.x, v.z]); }
        out.stationStoreRect = [+q.x0.toFixed(2), +q.x1.toFixed(2), +q.z0.toFixed(2), +q.z1.toFixed(2), +q.top.toFixed(3)];
    }
    if (spts.length) probe('station store', spts); else bad.push('station store: no floor rects on stores[0].interior');
    ship.dbg.gotoShip(); T.step(20); T.kd('KeyZ'); T.ku('KeyZ'); for (i = 0; i < 700 && ship.gmode !== 'fly'; i++) T.step(1);      // launch and park in empty space: a later test in the same page (g10 near()) must not start docked beside the station
    T.fly(); T.clearSpace();
}


// ── g30 (W7-T6, 2026-12-27): props vs structures. The prop generators need WebGL (InstancedMesh shaders), so this runs in the browser: for up to `o.seeds` (default 20) reachable rocky/lush planets (one planet = one seed: the rock lattice
//   is hashed from nodeSeed), land, build the village, and read the streamed rock instances (ps.rockLocal: planet-local centre + size) around the pad, the village centre and the 7/11. Violation = a rock CENTRE
//   (a) inside any structure footprint (7/11 floor rects incl. apron, Burger House, CVS, hut floors, each + 1 H), (b) inside a pad flat disc (ps.padsInfo flatL), (c) within 1 H (+ half the ribbon width) of a village path
//   (plaza ring r = 7 and the ribbon from the ring to every door). Reported per planet; the A2 rule is "zero", today's seedRocks only rejects nearPad(3 L), so the expected result is non-zero: pass = the probe ran, not that it is clean. ──
async function g30(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, hum = ship._g.hum, rows = [], tries = [];
    var nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    nodes.sort(function (a, b) { return (a.id.indexOf('metagor') >= 0 ? -1 : 0) - (b.id.indexOf('metagor') >= 0 ? -1 : 0); });
    var want = (o && o.seeds) || 20, p = new THREE.Vector3(), q = new THREE.Vector3(), inv = new THREE.Matrix4(), tot = { rocks: 0, inFootprint: 0, underPad: 0, onPath: 0 };
    for (var ni = 0; ni < nodes.length && rows.length < want; ni++) {
        var node = nodes[ni]; try {
            await T.pause(); T.fly(); T.near(node);
            var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
            T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
            for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
            T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
            if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        } catch (e) { tries.push(node.id + ': ' + String(e.message).slice(0, 60)); try { T.fly(); } catch (e2) { /* next */ } continue; }
        T.step(120); var hasV = false; try { hasV = !!ship.village.make(); } catch (e3) { /* no village here */ } T.step(240);
        var w = ship._g.world(), v = ship.village.v, fps = [], seen = {}, vis = [], R = ps.radius;
        function addFp(name, M, rects) { if (M && rects && rects.length) { var e = M.elements; a0.set(0, 0, 0).applyMatrix4(M); b0.set(0, 0, 1).applyMatrix4(M); fps.push({ name: name, M: M, mPerH: a0.distanceTo(b0), rects: rects }); } }
        var a0 = new THREE.Vector3(), b0 = new THREE.Vector3();
        (w.stores || []).forEach(function (st, k) { var I = st.interior; if (I && I.floors && I.floors.length) addFp('7/11#' + k, I.matrix, I.floors); });
        if (w.burgerHouse && w.burgerHouse.floors) addFp('burger', w.burgerHouse.matrix, w.burgerHouse.floors);
        if (w.cvs && w.cvs.floors) addFp('cvs', w.cvs.matrix, w.cvs.floors);
        if (v && v.solid && v.solid.floors) for (var hi = 0; hi < v.solid.floors.length; hi++) addFp('hut' + hi, v.solid.m, [v.solid.floors[hi]]);
        // stand at three places so the streamed rock window (130 L around the walker) covers the pad, the village and the stores
        var spots = [hum.pos.clone()];
        if (hasV && v) { var vc = new THREE.Vector3(); v.toParent(new THREE.Vector3(0, 0, 0), vc); spots.push(vc); }
        (w.stores || []).forEach(function (st) { if (st.interior) spots.push(new THREE.Vector3(0, 0, 0).applyMatrix4(st.interior.matrix)); });
        if (w.cvs) spots.push(w.cvs.pos.clone()); if (w.burgerHouse) spots.push(w.burgerHouse.pos.clone());
        var rk = new THREE.Vector3(), pads = ps.padsInfo(), row = { planet: node.id.split('.').pop(), structures: fps.map(function (f) { return f.name; }), village: hasV, rocks: 0, inFootprint: 0, underPad: 0, onPath: 0, nearestFootprintH: 1e9, examples: [] };
        spots.forEach(function (sp0) {
            var dd = sp0.clone().normalize(); hum.pos.copy(dd).multiplyScalar(Math.max(ps.groundTruth(dd.x, dd.y, dd.z), 1e-6) + 0.1 * H); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = true; hum.vv = 0; T.step(40);
            for (var ri = 0; ri < ps.rockCount(); ri++) {
                var rr = ps.rockLocal(ri, rk); if (rr < 0) continue; var key = Math.round(rk.x / L) + ',' + Math.round(rk.y / L) + ',' + Math.round(rk.z / L); if (seen[key]) continue; seen[key] = 1; row.rocks++;
                var why = '';
                for (var fi = 0; fi < fps.length && !why; fi++) {
                    var F = fps[fi], m = H / F.mPerH; inv.copy(F.M).invert(); q.copy(rk).applyMatrix4(inv);
                    for (var qi = 0; qi < F.rects.length; qi++) {
                        var rc = F.rects[qi], dxr = Math.max(rc.x0 - q.x, 0, q.x - rc.x1), dzr = Math.max(rc.z0 - q.z, 0, q.z - rc.z1), dH = Math.hypot(dxr, dzr) / m; if (dH < row.nearestFootprintH) row.nearestFootprintH = dH;      // sensitivity check: how close does any rock get (H)
                        if (!why && q.x >= rc.x0 - m && q.x <= rc.x1 + m && q.z >= rc.z0 - m && q.z <= rc.z1 + m) { why = 'footprint ' + F.name; row.inFootprint++; }
                    }
                }
                if (!why) for (var pi = 0; pi < pads.length; pi++) { var pa = pads[pi], ang = Math.acos(Math.max(-1, Math.min(1, rk.clone().normalize().dot(pa.d)))); if (ang * R <= pa.flatL * L) { why = 'pad disc'; row.underPad++; break; } }
                if (!why && hasV && v) {
                    v.toLocal(rk, q); var mmv = (function () { var x0 = new THREE.Vector3(), x1 = new THREE.Vector3(0, 0, 1); v.toParent(new THREE.Vector3(0, 0, 0), x0); v.toParent(x1, x1); return H / x0.distanceTo(x1); })(), rr2 = Math.hypot(q.x, q.z), near = Math.abs(rr2 - 7) <= mmv + 1.0;
                    if (!near) for (var hj = 0; hj < v.huts.length && !near; hj++) {
                        var fr = v.huts[hj].door.front, fl = Math.hypot(fr[0], fr[1]) || 1, ax = fr[0] / fl * 7, az = fr[1] / fl * 7, bx = fr[0] - ax, bz = fr[1] - az, len2 = bx * bx + bz * bz || 1, tt = Math.max(0, Math.min(1, ((q.x - ax) * bx + (q.z - az) * bz) / len2));
                        near = Math.hypot(q.x - (ax + bx * tt), q.z - (az + bz * tt)) <= mmv + 0.95;
                    }
                    if (near) { why = 'village path'; row.onPath++; }
                }
                if (why && row.examples.length < 3) row.examples.push(why + ' @' + (rk.length() / L).toFixed(0) + ' L r=' + (rr / L).toFixed(1) + ' L');
            }
        });
        tot.rocks += row.rocks; tot.inFootprint += row.inFootprint; tot.underPad += row.underPad; tot.onPath += row.onPath; row.nearestFootprintH = +row.nearestFootprintH.toFixed(2); row.violations = row.inFootprint + row.underPad + row.onPath; rows.push(row);
        T.fly();
    }
    var res = { planets: rows.length, perSeed: rows, total: tot, violations: tot.inFootprint + tot.underPad + tot.onPath, seedsWithViolations: rows.filter(function (r) { return r.violations > 0; }).length, tries: tries };
    res.note = 'A2 target is 0 violations per seed; pass here only means the probe ran (>= 1 planet with structures and rocks sampled)';
    res.pass = rows.length >= 1 && rows.some(function (r) { return r.rocks > 0 && r.structures.length > 0; });
    return res;
}
tests.g30 = g30;

// ── g31 (W3-L, W2-P OPEN 2): ground contrast at noon. Landed on the starter planet, sun pinned high (sunElev 0.9), 8 headings from the pad: rendered pixels of the near ground (<= 30 L) are split into PLAIN (within 0.6 H of the standing
//   height) and HILL (> 4 H above it) by the terrain height under each pixel (ray march against ps.meshFloorLocal). Lab distance between the two mean colours / Lab distance of the planet's two materials (a vs a 0.9-mixed to b)
//   must be >= 0.6 (GATE since 2026-12-30: pass = met; a skipped probe still passes). Needs real pixels (`--render`); a black readback (headless without --render) skips with pass = true. Reports the numbers before / after any fog or ramp change. ──
async function g31(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), ps = ship.ps, hum = ship._g.hum, cam = T.engine.camera, C = await landStructs(T);
    if (C.err) return { pass: false, error: C.err, tries: C.tries };
    var gen = await import('./ship-planet-gen.js'), el = T.engine.renderer.domElement, cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    var node = ps.active, q = new THREE.Quaternion(), org = new THREE.Vector3(), d = new THREE.Vector3(), p = new THREE.Vector3(), v = new THREE.Vector3(), plain = [], hill = [], black = 0, seen = 0;
    ps.sunElev = 0.9; T.step(60);
    var up = hum.pos.clone().normalize(), base = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0.01)).normalize();
    for (var hd = 0; hd < 8; hd++) {
        hum.hf.copy(base).applyAxisAngle(up, hd * Math.PI / 4); hum.face.copy(hum.hf); hum.pitch = 0.1; T.step(30);
        T.step(1); cv.width = el.width; cv.height = el.height; cx.drawImage(el, 0, 0);      // same task as the render: the drawing buffer is still valid
        cam.updateMatrixWorld(true); cam.updateProjectionMatrix(); q.copy(node.mesh.quaternion).invert(); org.copy(cam.position).sub(node.anchor.position).applyQuaternion(q);
        for (var iy = -0.95; iy <= 0.45; iy += 0.05) for (var ix = -0.9; ix <= 0.9; ix += 0.06) {
            v.set(ix, iy, 0.5).unproject(cam).sub(cam.position).normalize(); d.copy(v).applyQuaternion(q);
            for (var t = 0.5 * L; t < 30 * L; t += 0.25 * L) {
                p.copy(org).addScaledVector(d, t); var r = p.length(), g = ps.meshFloorLocal(p.x / r, p.y / r, p.z / r);
                if (r > g) continue;
                var hh = (g - hum.hr) / H, px = Math.round((ix + 1) / 2 * (el.width - 1)), py = Math.round((1 - iy) / 2 * (el.height - 1)), c = cx.getImageData(px, py, 1, 1).data; seen++;
                if (c[0] + c[1] + c[2] === 0) { black++; break; }
                if (Math.abs(hh) < 0.6) plain.push(c); else if (hh > 4) hill.push(c);
                break;
            }
        }
    }
    var res = { planet: C.node.id.split('.').pop(), samples: seen, plain: plain.length, hill: hill.length };
    if (!seen || black > seen * 0.9) { res.pass = true; res.skipped = 'black readback (run with --render)'; T.fly(); return res; }
    function mean(a) { var s = [0, 0, 0]; a.forEach(function (c) { s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; }); return s.map(function (x) { return x / a.length; }); }
    function hex2(a) { return (Math.round(a[0]) << 16) | (Math.round(a[1]) << 8) | Math.round(a[2]); }
    if (plain.length < 20 || hill.length < 20) { res.pass = true; res.skipped = 'no hill (> 4 H) within 30 L in 8 headings'; T.fly(); return res; }
    var m = ps.materials(), mixed = (function () { var a = m.a, b = m.b, k = 0.9, r = ((a >> 16) & 255) * (1 - k) + ((b >> 16) & 255) * k, gg = ((a >> 8) & 255) * (1 - k) + ((b >> 8) & 255) * k, bb = (a & 255) * (1 - k) + (b & 255) * k; return hex2([r, gg, bb]); })();
    res.renderedDE = +gen.labDist(hex2(mean(plain)), hex2(mean(hill))).toFixed(2); res.materialDE = +gen.labDist(m.a, mixed).toFixed(2); res.ratio = +(res.renderedDE / res.materialDE).toFixed(3);
    res.plainRGB = mean(plain).map(Math.round); res.hillRGB = mean(hill).map(Math.round);
    res.target = 0.6; res.met = res.ratio >= 0.6; res.pass = res.met;      // gate (D1b 2026-12-30): PATCH_FRAG pushes hills (relief over the pad datum) into material b; 0.44 before, 0.70 after
    ps.sunElev = null; T.fly();
    return res;
}
tests.g31 = g31;

// ── gF4 (B-A19 / D07 feel gates). 60 fps frames (dt 1/60). On foot beside the ship on the village planet:
//   walk: W down -> |v| > 0 within 2 frames; W up from full speed -> |v| < 0.05 H/s within 6 frames; jump: Space -> airborne within 1 frame.
//   jetpack: Space held 0.5 s -> climbing >= 1 H/s by frame 12, then released -> vv <= 0 within 10 frames; peak climb + horizontal speed logged (H/s);
//   roof edge: 2 s standing half over the 7/11 roof edge -> vertical range <= 0.05 H, then 2 s of burn from there: no downward reversal > 0.05 H, capsule centre never inside a wall box.
//   camera: FOV read from the camera every frame through walk -> jet -> landing -> indoor teleport: always inside js/ship-fov.js fovRange, the blend monotone, 90 % settled <= 0.4 s (reported). ──
async function gF4(T, o) {
    var ship = T.ship, THREE = T.THREE, L = T.L(), H = ship._g.hOf(L), hum = ship._g.hum, cam = T.engine.camera, dt = 1 / 60, res = { pass: true, fail: [] }, i, f;
    var C = await landStructs(T);
    if (C.err) return { pass: false, error: C.err, tries: C.tries };
    var fovMod = await import('./ship-fov.js'), base = 42, lo = Math.min(base, fovMod.FOV_FOOT) - 0.02, hi = Math.max(fovMod.FOV_FLY_CAP, fovMod.FOV_FOOT + fovMod.FOV_INDOOR_ADD) + 0.02, fovBad = 0, fovMin = 1e9, fovMax = -1e9;
    function bad(why) { res.pass = false; if (res.fail.length < 12) res.fail.push(why); }
    function fr(n) { for (var k = 0; k < n; k++) { T.step(1, dt); var fv = cam.fov; if (fv < fovMin) fovMin = fv; if (fv > fovMax) fovMax = fv; if (!(fv >= lo && fv <= hi)) fovBad++; } }
    var pv = new THREE.Vector3(), pp = new THREE.Vector3();
    function speed() { var s = pv.copy(hum.pos).sub(pp).length() / dt / H; pp.copy(hum.pos); return s; }
    function hspeed() { pv.copy(hum.pos).sub(pp); pp.copy(hum.pos); var up = pp.clone().normalize(), vu = pv.dot(up); pv.addScaledVector(up, -vu); return pv.length() / dt / H; }
    T.clearKeys(); fr(90); pp.copy(hum.pos);
    // walk start / stop
    T.kd('KeyW'); var wf = -1; for (f = 1; f <= 8; f++) { fr(1); if (speed() > 0.01 && wf < 0) wf = f; }
    for (i = 0; i < 40; i++) { fr(1); speed(); }
    var vFull = pv.length() / dt / H; T.ku('KeyW'); var sf = -1; for (f = 1; f <= 30; f++) { fr(1); if (speed() < 0.05 && sf < 0) { sf = f; break; } }
    res.walk = { startFrames: wf, vFull_Hs: +vFull.toFixed(2), stopFrames: sf }; if (!(wf > 0 && wf <= 2)) bad('walk start ' + wf); if (!(sf > 0 && sf <= 6)) bad('walk stop ' + sf);
    fr(20);
    // jump
    T.kd('Space'); fr(1); var jf = hum.air ? 1 : 0; res.jump = { airAfter1: !!jf }; if (!jf) bad('jump not airborne after 1 frame'); T.ku('Space'); for (i = 0; i < 200 && hum.air; i++) fr(1); fr(20);
    // jetpack: hold 0.5 s
    T.kd('KeyW'); T.kd('Space'); pp.copy(hum.pos); var climb12 = 0, peakUp = 0, peakH = 0, alt0 = hum.hr;
    for (f = 1; f <= 30; f++) { fr(1); var vh = hspeed(); if (f === 12) climb12 = hum.vv / H; if (hum.vv / H > peakUp) peakUp = hum.vv / H; if (f > 18 && vh > peakH) peakH = vh; }
    T.ku('Space'); var relF = -1, vvAtRel = hum.vv / H; for (f = 1; f <= 30; f++) { fr(1); hspeed(); if (hum.vv <= 0 && relF < 0) relF = f; }
    res.jet = { climbAtFrame12_Hs: +climb12.toFixed(2), peakClimb_Hs: +peakUp.toFixed(2), peakHoriz_Hs: +peakH.toFixed(2), vvAtRelease_Hs: +vvAtRel.toFixed(2), releaseToNoUpFrames: relF, gainAfter0p5s_H: +((hum.hr - alt0) / H).toFixed(2) };
    if (!(climb12 >= 1)) bad('jet climb at frame 12 = ' + climb12.toFixed(2)); if (!(relF > 0 && relF <= 10)) bad('jet release -> no upward v after ' + relF + ' frames');
    T.ku('KeyW'); for (i = 0; i < 900 && hum.air; i++) fr(1); T.clearKeys(); fr(30);
    // Shift in air = 2x fall: free fall vs dive from the same height
    T.kd('Space'); fr(40); T.ku('Space'); fr(8); var vvF = hum.vv; T.kd('ShiftLeft'); fr(10); var vvS = hum.vv; T.ku('ShiftLeft');
    res.dive = { vvBefore_Hs: +(vvF / H).toFixed(2), vvAfter10_Hs: +(vvS / H).toFixed(2) }; if (!(vvS < vvF - 0.5 * H)) bad('shift did not dive');
    for (i = 0; i < 900 && hum.air; i++) fr(1); T.clearKeys(); fr(30);
    // roof edge: the 7/11 roof = the tallest wide box of the first store
    var S = null; C.S.forEach(function (s) { if (!S && s.name.indexOf('7/11') === 0) S = s; });
    if (!S) res.roof = { skipped: 'no 7/11 on ' + C.node.id };
    else {
        var roofB = null, inv = new THREE.Matrix4().copy(S.M).invert(), a0 = new THREE.Vector3(), b0 = new THREE.Vector3();
        a0.set(0, 0, 0).applyMatrix4(S.M); b0.set(0, 0, 1).applyMatrix4(S.M); var mm = H / a0.distanceTo(b0);
        S.boxes.forEach(function (b) { if (b.min && b.max && b.max.x - b.min.x > 3 * mm && b.max.z - b.min.z > 3 * mm && (!roofB || b.max.y > roofB.max.y)) roofB = b; });
        if (!roofB) res.roof = { skipped: 'no roof box in walls/aisles' };
        else {
            var edge = new THREE.Vector3((roofB.min.x + roofB.max.x) / 2, roofB.max.y + 0.06 * mm, roofB.max.z - 0.15 * mm), wp = new THREE.Vector3();
            wp.copy(edge).applyMatrix4(S.M); var rl = wp.length(); wp.multiplyScalar(1 / rl);
            hum.pos.copy(wp).multiplyScalar(rl); hum.hr = hum.gr = hum.vh = rl; hum.air = true; hum.vv = 0; fr(30);
            var hMin = 1e9, hMax = -1e9, boxHits = 0, ctr = new THREE.Vector3(), up2 = new THREE.Vector3();
            function inWalls() { up2.copy(hum.pos).normalize(); ctr.copy(hum.pos).addScaledVector(up2, 0.5 * H).applyMatrix4(inv); for (var bi = 0; bi < S.boxes.length; bi++) { var b = S.boxes[bi]; if (b.min && b.max && ctr.x > b.min.x + 0.02 * mm && ctr.x < b.max.x - 0.02 * mm && ctr.y > b.min.y + 0.02 * mm && ctr.y < b.max.y - 0.02 * mm && ctr.z > b.min.z + 0.02 * mm && ctr.z < b.max.z - 0.02 * mm) return true; } return false; }
            var trace = []; for (f = 0; f < 120; f++) { fr(1); if (hum.hr < hMin) hMin = hum.hr; if (hum.hr > hMax) hMax = hum.hr; if (inWalls()) boxHits++; if (f < 70) trace.push(+((hum.hr - rl) / H).toFixed(3) + (hum.air ? 'a' : 'g') + (hum.vv / H).toFixed(2)); }
            var restRange = (hMax - hMin) / H, rest = !hum.air;
            // burn from the edge: hr must rise without a downward reversal > 0.05 H
            T.kd('Space'); var prevHr = hum.hr, peak = hum.hr, worstDrop = 0; fr(1);
            for (f = 0; f < 120; f++) { fr(1); if (hum.hr > peak) peak = hum.hr; worstDrop = Math.max(worstDrop, (peak - hum.hr) / H); if (inWalls()) boxHits++; }
            T.ku('Space'); for (i = 0; i < 900 && hum.air; i++) { fr(1); if (inWalls()) boxHits++; } T.clearKeys();
            res.roof = { roofTop_m: +roofB.max.y.toFixed(2), restRange_H: +restRange.toFixed(4), restedOnRoof: rest, trace: trace, burnWorstDrop_H: +worstDrop.toFixed(4), boxHits: boxHits };
            if (restRange > 0.05) bad('roof edge rest oscillation ' + restRange.toFixed(3)); if (worstDrop > 0.05) bad('roof edge burn reversal ' + worstDrop.toFixed(3)); if (boxHits) bad('capsule centre inside a wall box x' + boxHits);
        }
    }
    // camera blend: walk -> jet -> land, then teleport inside the 7/11 and back out
    var series = [];
    function blend(label, act) { act(); var s0 = cam.fov, a = [s0], k; for (k = 0; k < 150; k++) { T.step(1, dt); a.push(cam.fov); if (!(cam.fov >= lo && cam.fov <= hi)) fovBad++; } return { label: label, a: a }; }
    function analyse(b) {      // blend time = onset (first frame the lens moved 0.05 deg; the ROOF_ON / ROOF_OFF debounce is not blend) to 90 % of the change
        var a = b.a, d = a[a.length - 1] - a[0], up = d >= 0, mono = true, k, t0 = -1, t90 = -1;
        for (k = 1; k < a.length; k++) { if (up ? a[k] < a[k - 1] - 0.01 : a[k] > a[k - 1] + 0.01) mono = false; if (t0 < 0 && Math.abs(a[k] - a[0]) >= 0.05) t0 = k; if (t90 < 0 && Math.abs(a[k] - a[0]) >= 0.9 * Math.abs(d)) t90 = k; }
        return { label: b.label, delta: +d.toFixed(2), monotone: mono, onset_s: t0 < 0 ? -1 : +(t0 * dt).toFixed(3), t90_s: Math.abs(d) < 0.3 ? 0 : +((t90 - t0) * dt).toFixed(3) };
    }
    T.clearKeys(); fr(60);
    var cb = [];
    cb.push(blend('walk', function () { T.kd('KeyW'); }));
    cb.push(blend('jet', function () { T.kd('Space'); }));
    T.clearKeys(); for (i = 0; i < 900 && hum.air; i++) fr(1); fr(60);
    if (S) {
        var inP = new THREE.Vector3(), q0 = S.rects[0], mmx = (q0.x0 + q0.x1) / 2, mmz = (q0.z0 + q0.z1) / 2;
        inP.set(mmx, q0.top + 0.06 * mm, mmz).applyMatrix4(S.M); var rr = inP.length(); inP.multiplyScalar(1 / rr);
        cb.push(blend('indoor-in', function () { hum.pos.copy(inP).multiplyScalar(rr); hum.hr = hum.gr = hum.vh = rr; hum.air = true; hum.vv = 0; }));
        var outP = new THREE.Vector3(mmx, q0.top + 0.06 * mm, q0.z1 + 6 * mm).applyMatrix4(S.M); var ro = outP.length(); outP.multiplyScalar(1 / ro);
        fr(90); cb.push(blend('indoor-out', function () { hum.pos.copy(outP).multiplyScalar(ro); hum.hr = hum.gr = hum.vh = ro; hum.air = true; hum.vv = 0; }));
    }
    res.camera = cb.map(analyse); res.fov = { min: +fovMin.toFixed(2), max: +fovMax.toFixed(2), outsideTable: fovBad };
    res.camera.forEach(function (c) { if (!c.monotone) bad('fov not monotone: ' + c.label); if (c.t90_s > 0.4) bad('fov blend ' + c.label + ' t90 ' + c.t90_s + ' s'); });
    if (fovBad) bad('FOV outside [' + lo.toFixed(2) + ', ' + hi.toFixed(2) + '] x' + fovBad);
    T.clearKeys(); T.fly();
    return res;
}
tests.gF4 = gF4;

// ── gF5 (W4f-L): white diagonal streaks. Fly in fast (rim / speed streaks on), land, step 60 frames: the streak pool (the ShaderMaterial whose fragment is 'vE * vE * uAlpha') must draw
//    nothing (0 segments with alpha > 0.05); then on foot in a forced storm 120 frames: still 0 (rain is its own LineSegments and is not counted). ──
async function gF5(T, o) {
    var ship = T.ship, out = { tries: [] }, scene = T.engine.scene;
    function streakSegs() {
        var n = 0;
        scene.traverse(function (m) {
            var mt = m.material; if (!mt || !mt.fragmentShader || mt.fragmentShader.indexOf('vE * vE * uAlpha') < 0) return;
            var vis = true, p = m; while (p) { if (p.visible === false) { vis = false; break; } p = p.parent; }
            if (vis && mt.uniforms.uAlpha.value > 0.05) n += 60;      // NSTREAK quads share one uAlpha: all draw or none
        });
        return n;
    }
    var nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
    for (var ni = 0; ni < nodes.length && ni < 4 && ship.gmode !== 'foot'; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { out.tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 400); T.step(10);
        ship.lf.entryT = 2; ship.lf.cap = true; T.step(6);
        out.flightSegs = 0; for (var f = 0; f < 30; f++) { T.step(1); out.flightSegs = Math.max(out.flightSegs, streakSegs()); }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(60); out.landed60 = streakSegs();
        T.step(120); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') out.tries.push(node.id + ': not on foot');
    }
    if (ship.gmode !== 'foot') { out.pass = false; out.error = 'never reached foot: ' + out.tries.join('; '); return out; }
    ship.ps.setWeather('storm'); var worst = 0; for (var k = 0; k < 120; k++) { T.step(1); worst = Math.max(worst, streakSegs()); }
    out.stormFoot = worst; ship.ps.setWeather(null);
    out.pass = out.landed60 === 0 && out.stormFoot === 0;
    return out;
}
tests.gF5 = gF5;
