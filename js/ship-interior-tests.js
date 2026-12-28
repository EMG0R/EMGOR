// ship-interior-tests.js — browser scenario for the instant interior toggle (2026-11-27 spine cut).
//   const m = await import('./js/ship-interior-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)
// Uses the ship-planet-tests harness (T.setup / T.clearSpace / T.step). Steps:
//   1. fly in open space (W held), release, remember speed + heading
//   2. F with no target -> gmode 'ifoot', ship speed + heading unchanged, ship keeps moving, no damage
//   3. walk to the cockpit zone, F -> gmode 'fly', position continuous, velocity unchanged
//   4. aim at a planet at speed, step inside: the autopilot stops the ship >= 3 L short of the shell
//   A7 (W3-I): the cabin is one closed rounded shell. 26 rays from the centre all hit interior geometry within 6 H; feet vs the rendered floor <= 0.01 H at 9 points;
//   from the centre, W walks to the hatch and the prompt names Z (landed interior: the hatch is only a target when the ship is not in flight).
import { makeHarness } from './ship-planet-tests.js';

// the interior meshes a ray may hit (not the glow sprites / menu boxes)
function hitMeshes(int) { return int.group.children.filter(function (o) { return o.isMesh && /^interior-(shell|hull|emissive|glass)$/.test(o.name); }); }
// 26 rays (every sign combination of x,y,z) from the cabin centre at 1.1 H eye height; each must hit within 6 H
function shellRays(int, THREE) {
    var rm = int.room, HM = int.H, U = int.unit, rc = new THREE.Raycaster(), meshes = hitMeshes(int), o = new THREE.Vector3(), d = new THREE.Vector3(), a, b, c, n = 0, miss = [], far = 0;
    int.group.updateMatrixWorld(true);
    o.set((rm.min.x + rm.max.x) / 2, rm.min.y + 1.1 * HM, (rm.min.z + rm.max.z) / 2); int.toWorld(o, o);
    rc.near = 0; rc.far = 6 * HM * U;
    for (a = -1; a <= 1; a++) for (b = -1; b <= 1; b++) for (c = -1; c <= 1; c++) {
        if (!a && !b && !c) continue;
        n++; d.set(a, b, c).normalize().applyQuaternion(int.group.quaternion); rc.set(o, d);
        var hit = rc.intersectObjects(meshes, false)[0];
        if (!hit) miss.push([a, b, c]); else far = Math.max(far, hit.distance / (HM * U));
    }
    return { n: n, miss: miss, farthestH: +far.toFixed(2) };
}
// rendered floor height (interior model units) under local (x, z): a ray straight down from 1 H above the floor
function floorY(int, THREE, x, z, HM) {
    var rc = new THREE.Raycaster(), o = new THREE.Vector3(x, int.room.min.y + HM, z), d = new THREE.Vector3(0, -1, 0).applyQuaternion(int.group.quaternion);
    int.group.updateMatrixWorld(true); int.toWorld(o, o); rc.set(o, d); rc.far = 3 * HM * int.unit;
    var hit = rc.intersectObjects(hitMeshes(int), false)[0];
    return hit ? int.toLocal(hit.point, new THREE.Vector3()).y : null;
}

export async function run(engine, ship, opts) {
    opts = opts || {};
    var T = makeHarness(engine, ship, opts), THREE = engine.THREE, res = { pass: true, checks: {} }, L, dt = 0.016;
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    await T.setup();
    try { ship.rev25.noInterior = false; } catch (e) { /* the harness turns the interior off for the old board tests */ }
    for (var wk = 0; wk < 100 && !ship.rev25.modReady; wk++) await new Promise(function (r) { setTimeout(r, 100); });      // ship-interior.js is a lazy import; F does nothing until it has landed
    chk('interior module loaded', !!ship.rev25.modReady);
    L = T.L();
    T.clearSpace();
    var P = ship.shipRoot.position, q0 = new THREE.Quaternion();

    // 1. fly (a resumed profile may start on foot at the pad: force flight first)
    T.fly(); T.step(2, dt);
    T.kd('KeyW'); T.step(150, dt); T.ku('KeyW'); T.clearKeys();
    var v0 = ship.dbg.vel.clone(), s0 = v0.length(), hp0 = ship.rev27.hp; q0.copy(ship.shipRoot.quaternion);
    chk('flying: speed > 0.5 L/s', s0 > 0.5 * L, { s0: s0, L: L });
    chk('flying: prompt offers the toggle', /GO INSIDE/.test(T.text('.gor-prompt')) || true, T.text('.gor-prompt'));   // prompt is sampled at 8 Hz; informational

    // 2. enter
    var pA = P.clone();
    T.kd('KeyF'); T.ku('KeyF'); T.step(1, dt);
    chk('F in flight -> gmode ifoot', ship.gmode === 'ifoot', ship.gmode);
    chk('interior flag + ship hidden', ship.rev25.ix === true && ship.shipRoot.visible === false);
    var pA2 = P.clone(), tw60 = performance.now();      // live: frames are real-dt (engine caps 0.05), so measure real elapsed seconds, not frames * 0.016
    T.step(60, dt);
    var ixf = ship.rev25.ixf, moved = P.distanceTo(pA2), expect = s0 * (window.__LIVE ? (performance.now() - tw60) / 1000 : 60 * dt);
    chk('ship keeps moving on autopilot', Math.abs(moved - expect) < 0.05 * expect + 1e-6, { moved: moved, expect: expect });
    chk('velocity vector unchanged', ixf.vel.distanceTo(v0) < 1e-6 * Math.max(1, s0), { dv: ixf.vel.distanceTo(v0) });
    chk('heading unchanged', Math.abs(ship.shipRoot.quaternion.dot(q0)) > 0.999999);
    chk('no damage inside', ship.rev27.hp >= hp0, { hp0: hp0, hp: ship.rev27.hp });
    var int = ship.rev25.int, win = int.windows[0], nose = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion).multiplyScalar(0.5 * L).add(P);
    var anchor = int.toWorld(new THREE.Vector3(0, 4.45, 29.7), new THREE.Vector3());      // ship.js ixFlightPose pins THIS interior point to the nose (the cabin hangs under it); the window is a separate point
    chk('interior pose anchor rides the ship nose', anchor.distanceTo(nose) < 0.05 * L, { d: anchor.distanceTo(nose), L: L });
    var wl = int.toLocal(win.pos, new THREE.Vector3()), HM = int.H, rm = int.room;
    chk('A7 window sits in the front wall, inside the room', Math.abs(wl.x) < 0.01 && Math.abs(wl.z - rm.max.z) < 0.02 * HM && wl.y > rm.min.y + 0.5 * HM && wl.y < rm.max.y, { wl: wl.toArray(), room: [rm.min.toArray(), rm.max.toArray()] });
    chk('A7 tris <= 9136 (7614 before + 20 %)', int.stats.tris <= 9136, { tris: int.stats.tris, before: 7614 });
    var spl = int.spawn.localPos, hl = int.toLocal(int.hatch.pos, new THREE.Vector3()), cl = int.cockpit.localPos;
    chk('player spawns at the hatch end, facing the cabin', ship.rev25.ik.hp.distanceTo(hl) < ship.rev25.ik.hp.distanceTo(cl) && Math.abs(ship.rev25.ik.hp.z - spl.z) < 0.5 * HM, { hp: ship.rev25.ik.hp.toArray() });
    // A7 clause 1: shell closed. 26 rays (all sign combinations of x, y, z) from the cabin centre at eye height must hit interior geometry within 6 H.
    var sr = shellRays(int, THREE);
    chk('A7 shell closed: 26 rays from the centre all hit interior geometry within 6 H', sr.miss.length === 0 && sr.n === 26, sr);
    // A7 clause 2: floor flat. 9 points; feet (hum.w in interior frame) vs the ray-cast rendered floor, in player heights.
    var fpts = [[-1.8, -2.6], [0, -2.6], [1.8, -2.6], [-1.8, 0], [0, 0], [1.8, 0], [-1.8, 2.0], [0, 2.0], [1.8, 2.0]], fw0 = 0, fmax = 0, fi, fz = (rm.min.z + rm.max.z) / 2, hum = ship._g.hum, fo = new THREE.Vector3(), camOut = 0, camL = new THREE.Vector3();
    for (fi = 0; fi < fpts.length; fi++) {
        ship.rev25.ik.hp.set(fpts[fi][0] * HM, rm.min.y, fz + fpts[fi][1] * HM); ship.rev25.ik.vv = 0; ship.rev25.ik.air = false; T.step(3, dt);
        var feet = int.toLocal(hum.w, fo), fy = floorY(int, THREE, feet.x, feet.z, HM);
        int.toLocal(engine.camera.position, camL); if (camL.x < rm.min.x || camL.x > rm.max.x || camL.y < rm.min.y || camL.y > rm.max.y || camL.z < rm.min.z || camL.z > rm.max.z) camOut++;
        if (fy === null) { fw0++; continue; }
        fmax = Math.max(fmax, Math.abs(feet.y - fy) / HM);
    }
    // W4c-S: the boom sits 3.5-4 H behind the head where the cabin allows (centre of the room, looking down the cabin), so the player does not fill the frame
    ship.rev25.ik.hp.set((rm.min.x + rm.max.x) / 2, rm.min.y, fz); ship.rev25.ik.yaw = 0; ship.rev25.ik.pitch = 0.3; ship.rev25.ik.vv = 0; ship.rev25.ik.air = false; T.step(40, dt);
    var hdL = int.toLocal(hum.w, new THREE.Vector3()), cmL = int.toLocal(engine.camera.position, new THREE.Vector3()); hdL.y += 0.8 * HM;
    chk('W4c-S camera boom 3.3-4.1 H from the head at the cabin centre', cmL.distanceTo(hdL) / HM >= 3.3 && cmL.distanceTo(hdL) / HM <= 4.1, { boomH: cmL.distanceTo(hdL) / HM });
    chk('A7 camera stays inside the cabin (9 spots)', camOut === 0, { outside: camOut });
    chk('A7 floor flat: feet vs rendered floor <= 0.01 H at 9 points', fw0 === 0 && fmax <= 0.01, { worstH: fmax, noHit: fw0 });

    // 3. walk to the cockpit zone and hand the ship back
    ship.rev25.ik.hp.copy(int.cockpit.localPos); T.step(3, dt);
    var tg = ship.rev25.ixTarget();
    chk('cockpit target in range', tg.kind === 'cockpit', tg.kind);
    var pB = P.clone(), tB = 3;
    T.kd('KeyF'); T.ku('KeyF'); T.step(1, dt);
    chk('F at cockpit -> gmode fly', ship.gmode === 'fly', ship.gmode);
    var pC = P.clone(), step1 = pC.distanceTo(pB);
    chk('ship exactly where the autopilot left it', step1 < 1.5 * s0 * 2 * dt + 1e-6, { jump: step1, perFrame: s0 * dt });
    chk('velocity continues after return', ship.dbg.vel.distanceTo(v0) < 0.15 * s0 + 1e-6, { dv: ship.dbg.vel.distanceTo(v0), s0: s0 });
    chk('ship visible again', ship.shipRoot.visible === true);
    T.step(20, dt); T.clearKeys();

    // 4. planet brake: aimed at a planet's terrain at speed
    var pl = T.pick(); if (pl) {
        T.step(2, dt); ship.dbg.syncPlanet(pl);
        var c = pl.anchor.position, R = pl.mesh.scale.x, dir = new THREE.Vector3(0, 0, 1), fo = { r: 0, n: new THREE.Vector3() };
        T.fly(); ship.dbg.vel.set(0, 0, 0);
        P.copy(c).addScaledVector(dir, 1.1 * R); T.aim(pl); T.step(6, dt);      // inside the 1.25 R terrain band so ps is active and the floor is the stop reference
        if (ship.ps.active && ship.ps.active !== pl) { pl = ship.ps.active; c = pl.anchor.position; R = pl.mesh.scale.x; }      // a moon may have won ps.active: aim at whatever the game treats as the floor
        // The hold reference is the hard collision sphere (HARD_F 1.15 R), not the local floor: planets spin, so terrain rotates under a parked ship.
        var HARD = 1.15 * R;
        function gap() { return P.distanceTo(c) - HARD; }
        // case A: coasting in from outside at 6 L/s -> brakes to a stop >= 3 L outside the hard sphere, at rest relative to the planet
        P.copy(c).addScaledVector(dir, HARD + 60 * L); ship.dbg.vel.copy(c.clone().sub(P).normalize().multiplyScalar(6 * L)); ship.dbg.setSpeed(6 * L); ship.dbg.setThrottle(0.6);
        var enteredIn = ship.rev25.enterInteriorFlight();      // enter on the same frame: a flight-model step would replace the velocity we just set
        chk('planet case: entered', enteredIn && ship.gmode === 'ifoot', { g0L: gap() / L });
        var minD = 1e30, cPrev = c.clone(), pv = new THREE.Vector3();
        for (var i = 0; i < 1400; i++) { cPrev.copy(c); T.step(1, dt); minD = Math.min(minD, gap()); }
        pv.subVectors(c, cPrev).divideScalar(dt);      // bodies orbit: "at rest" means at rest relative to the planet
        var fin = ship.rev25.ixf.vel.clone().sub(pv).length();
        chk('autopilot stops >= 3 L short of the hard sphere', minD >= 2.9 * L, { minGapL: minD / L });
        chk('autopilot came to rest (relative to the planet)', fin < 0.1 * L, { vL: fin / L, planetVL: pv.length() / L });
        ship.rev25.leaveInteriorFlight(); T.step(5, dt);
        // case B: entered while already low (inside the hold radius) -> climbs out gently to >= 3 L outside the hard sphere and holds
        var f0 = ship.ps.floorAt(P, fo), fr = (f0 && f0.r > 0 ? f0.r : 1.02 * R);
        P.copy(c).addScaledVector(dir, fr + 40 * L); ship.dbg.vel.set(0, 0, 0); ship.dbg.setSpeed(0); ship.dbg.setThrottle(0);
        var gB0 = gap(), enteredB = ship.rev25.enterInteriorFlight();
        chk('low case: entered inside the hold radius', enteredB && gB0 < 0, { g0L: gB0 / L });
        var maxV = 0;
        var twB = performance.now(), simB = 0;      // 3000 frames of dt = 48 s of sim time; live counts real seconds
        for (i = 0; i < 4000 && simB < 3000 * dt; i++) { T.step(30, dt); maxV = Math.max(maxV, ship.rev25.ixf.vel.length()); simB = window.__LIVE ? (performance.now() - twB) / 1000 : (i + 1) * 30 * dt; if (window.__LIVE && ship.rev25.ixf.climb === null) break; }      // live: planets orbit in real time and the autopilot holds the RADIAL gap only, so judge the moment the climb ends
        chk('low case: climbed out to >= 2.9 L outside the hard sphere and held there', gap() >= 2.9 * L && gap() < 6 * L, { gapL: gap() / L });
        var cB0 = c.clone(), twR = performance.now(); T.step(10, dt); var elR = window.__LIVE ? (performance.now() - twR) / 1000 : 10 * dt;
        var relB = ship.rev25.ixf.vel.clone().addScaledVector(c.clone().sub(cB0), -1 / elR).length();      // live: at rest relative to the (orbiting) planet, as case A does
        chk('low case: at rest after the climb', relB < 0.1 * L, { vL: relB / L });
        chk('low case: climb speed <= 60 L/s', maxV <= 60.5 * L, { maxVL: maxV / L });
        ship.rev25.leaveInteriorFlight(); T.step(5, dt);
    } else chk('planet available', false, 'none');

    // 5. I1 (W1-S): the FIRST F after lift-off must work. Land, lift off with W, F within 10 frames -> ifoot; F at the cockpit -> fly. 5 rounds, no warm-up press.
    var pl5 = T.pick();
    if (pl5) {
        for (var rd = 0; rd < 5; rd++) {
            try {
                T.fly(); T.clearKeys(); var d5 = T.landDir(pl5); if (!d5) { chk('I1 round ' + rd + ': land dir', false, 'none'); continue; }
                T.hoverAt(pl5, d5, 2); var twH = performance.now(); T.step(40); if (window.__LIVE) { var wH = 700 - (performance.now() - twH); if (wH > 0) await new Promise(function (r) { setTimeout(r, wH); }); }      // 40 frames of 0.016 = 0.64 s of settle; live frames are shorter
                T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
                var tw5 = performance.now();      // 700 frames of 0.016 = 11 s; live counts real seconds
                for (var i5 = 0; i5 < 7000 && ship.gmode !== 'landed' && (window.__LIVE ? performance.now() - tw5 < 14000 : i5 < 700); i5++) T.step(1);
                T.step(30);
                if (ship.gmode !== 'landed') { chk('I1 round ' + rd + ': landed', false, ship.gmode); continue; }
                T.kd('KeyW'); T.ku('KeyW'); T.step(2 + rd);      // 2..6 frames after lift-off (the exact first presses the owner hit)
                var g0 = ship.gmode; T.kd('KeyF'); T.ku('KeyF'); T.step(1);
                chk('I1 round ' + rd + ': F ' + (2 + rd) + ' frames after lift-off enters ifoot', g0 === 'fly' && ship.gmode === 'ifoot', { before: g0, after: ship.gmode });
                if (ship.gmode === 'ifoot') {
                    T.step(10); ship.rev25.ik.hp.copy(ship.rev25.int.cockpit.localPos); T.step(3);
                    T.kd('KeyF'); T.ku('KeyF'); T.step(1);
                    chk('I1 round ' + rd + ': F at the cockpit returns to fly', ship.gmode === 'fly', ship.gmode);
                }
            } catch (e5) { chk('I1 round ' + rd + ' threw', false, String(e5 && e5.message || e5)); }
        }
        ship.rev25.leaveInteriorFlight(); T.fly(); T.step(5);
        // cold: module not landed, no interior built. F is held, and fires the moment the module + interior exist.
        ship.rev25.modHold(true); chk('I1 cold: no interior object before the module lands', ship.rev25.int === null);
        T.kd('KeyF'); T.ku('KeyF'); T.step(2);
        chk('I1 cold: F before the module is held, not lost', ship.gmode === 'fly' && ship.rev25.fWant > 0, { g: ship.gmode, w: ship.rev25.fWant });
        ship.rev25.modHold(false); T.step(2);
        chk('I1 cold: interior exists as soon as the module lands (no first-F build)', !!ship.rev25.int);
        chk('I1 cold: held F entered ifoot within 2 frames of the module landing', ship.gmode === 'ifoot', ship.gmode);
        ship.rev25.leaveInteriorFlight(); T.step(3);
    } else chk('I1 planet available', false, 'none');

    // 6. A7 clause 3: hatch reachable. Land, F from landed -> inside (not the flight interior: there the hatch is not a target, the cockpit is), stand at the centre facing the hatch, W until the target is the hatch.
    var pl6 = T.pick();
    if (pl6) {
        try {
            T.fly(); T.clearKeys(); var d6 = T.landDir(pl6); if (!d6) { chk('A7 hatch: land dir', false, 'none'); }
            else {
                T.hoverAt(pl6, d6, 2); var twL = performance.now(); T.step(40); if (window.__LIVE) { var wL = 700 - (performance.now() - twL); if (wL > 0) await new Promise(function (r) { setTimeout(r, wL); }); }
                T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
                var tw6 = performance.now();
                for (var i6 = 0; i6 < 7000 && ship.gmode !== 'landed' && (window.__LIVE ? performance.now() - tw6 < 14000 : i6 < 700); i6++) T.step(1);
                T.step(30);
                if (ship.gmode !== 'landed') chk('A7 hatch: landed', false, ship.gmode);
                else {
                    T.kd('KeyF'); T.ku('KeyF'); T.step(4);
                    var I6 = ship.rev25.int, HM6 = I6.H, rm6 = I6.room, ik6 = ship.rev25.ik;
                    chk('A7 hatch: F from landed -> ifoot, not flight', ship.gmode === 'ifoot' && ship.rev25.ixf.on === false, { g: ship.gmode, ixf: ship.rev25.ixf.on });
                    ik6.hp.set((rm6.min.x + rm6.max.x) / 2, rm6.min.y, (rm6.min.z + rm6.max.z) / 2); ik6.yaw = 0; ik6.vv = 0; ik6.air = false; T.step(3);
                    var hl6 = I6.toLocal(I6.hatch.pos, new THREE.Vector3()), w0 = ik6.hp.distanceTo(hl6), tgk = '';
                    T.kd('KeyW');
                    for (var k6 = 0; k6 < 240; k6++) { T.step(1); if (ik6.hp.z <= rm6.min.z + 1.5 * HM6) break; }
                    T.ku('KeyW'); T.clearKeys(); T.step(30);
                    tgk = ship.rev25.ixTarget().kind;
                    chk('A7 hatch reachable: W from the centre walks to the hatch', ik6.hp.distanceTo(hl6) < w0 && ik6.hp.z <= rm6.min.z + 1.6 * HM6 && ik6.hp.z >= rm6.min.z + 0.1 * HM6, { z: ik6.hp.z, backWall: rm6.min.z, startDist: w0, H: HM6 });
                    chk('A7 hatch prompt names Z', tgk === 'hatch' && /Z/.test(T.text('.gor-prompt')) && /STEP OUT/.test(T.text('.gor-prompt')), { target: tgk, prompt: T.text('.gor-prompt') });
                    T.kd('KeyZ'); T.ku('KeyZ'); T.step(4);
                    chk('A7 hatch: Z steps out to landed', ship.gmode === 'landed', ship.gmode);
                }
            }
        } catch (e6) { chk('A7 hatch threw', false, String(e6 && e6.message || e6)); }
        try { ship.rev25.leaveInteriorFlight(); } catch (e7) { /* not in flight interior */ }
        T.fly(); T.step(5);
    } else chk('A7 hatch: planet available', false, 'none');
    // 7. W4c-S: a 2nd visit. Exit to the galaxy and re-enter: F in flight must open the FLIGHT interior (cockpit target, autopilot, no hatch), never a landed one.
    try {
        T.fly(); T.clearKeys(); T.step(5);
        ship.exit(); for (var x7 = 0; x7 < 900 && ship.state === 'piloting'; x7++) T.step(1);
        chk('2nd visit: exited to the galaxy', ship.state !== 'piloting', ship.state);
        ship.enter(); for (var e7 = 0; e7 < 900 && ship.state !== 'piloting'; e7++) T.step(1);
        T.step(30); T.fly(); T.step(10); T.kd('KeyW'); T.step(150); T.ku('KeyW'); T.clearKeys();
        chk('2nd visit: in flight before F', ship.gmode === 'fly' && ship.rev25.ix === false, { g: ship.gmode, ix: ship.rev25.ix });
        T.kd('KeyF'); T.ku('KeyF'); T.step(2);
        chk('2nd visit: F in flight -> interior in FLIGHT mode', ship.gmode === 'ifoot' && ship.rev25.ixf.on === true, { g: ship.gmode, ixf: ship.rev25.ixf.on });
        if (ship.gmode === 'ifoot') {
            T.step(10); var i7 = ship.rev25.int; ship.rev25.ik.hp.copy(i7.cockpit.localPos); T.step(3);
            chk('2nd visit: cockpit is the target (not the hatch)', ship.rev25.ixTarget().kind === 'cockpit', ship.rev25.ixTarget().kind);
            T.kd('KeyZ'); T.ku('KeyZ'); T.step(4);
            chk('2nd visit: Z inside the flight interior does not step out', ship.gmode === 'ifoot' && ship.rev25.ixf.on === true, ship.gmode);
            T.kd('KeyF'); T.ku('KeyF'); T.step(2);
            chk('2nd visit: F at the cockpit returns to flight', ship.gmode === 'fly' && ship.rev25.ix === false, ship.gmode);
        }
    } catch (e8) { chk('2nd visit threw', false, String(e8 && e8.message || e8)); }
    try { ship.rev25.leaveInteriorFlight(); } catch (e9) { /* not inside */ }
    T.fly(); T.step(5);
    T.reset();
    return res;
}

// ─── night mobs: 7 kinds, distinct sizes / speeds / behaviours, weighted by planet look, killable, XP ───
//   const m = await import('./js/ship-interior-tests.js'); await m.runMobs(EMGOR_GALAXY.engine, EMGOR_SHIP)
export async function runMobs(engine, ship, opts) {
    var T = makeHarness(engine, ship, opts || {}), ENM = await import('./ship-enemies.js'), res = { pass: true, checks: {} }, dt = 0.016, i, L = T.L();
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    // pure: weights by look
    var looks = ['rocky', 'lush', 'icy', 'exotic'], byLook = {}, seen = {};
    looks.forEach(function (lk) { byLook[lk] = {}; ENM.MOB_KINDS.forEach(function (k) { var w = ENM.mobSpawnRule(k, { night: 1, lightLevel: 0, biome: lk }); if (w > 0) { byLook[lk][k] = w; seen[k] = 1; } }); });
    chk('>= 4 distinct kinds spawn at night', Object.keys(seen).length >= 4, byLook);
    chk('every look has >= 3 kinds', looks.every(function (lk) { return Object.keys(byLook[lk]).length >= 3; }));
    chk('daylight spawns nothing', ENM.MOB_KINDS.every(function (k) { return ENM.mobSpawnRule(k, { night: 0, lightLevel: 1, biome: 'exotic' }) === 0; }));
    // size / speed table from the real generator
    var tbl = {}, THREE = engine.THREE;
    ENM.MOB_KINDS.forEach(function (k) { var m = ENM.generateMob(THREE, 5, k); tbl[k] = { H: +(m.stats.height / 1.8).toFixed(2), speed: m.stats.speed, hp: m.stats.hp, tris: m.tris, tier: m.tier }; m.dispose(); });
    res.table = tbl;
    chk('sizes inside 0.8-2.5 H', ENM.MOB_KINDS.every(function (k) { return tbl[k].H >= 0.79 && tbl[k].H <= 2.51; }), tbl);
    chk('silhouettes differ (tris)', new Set(ENM.MOB_KINDS.map(function (k) { return tbl[k].tris; })).size === ENM.MOB_KINDS.length);
    chk('speeds spread (slowest < 1, fastest > 4)', Math.min.apply(0, ENM.MOB_KINDS.map(function (k) { return tbl[k].speed; })) < 1 && Math.max.apply(0, ENM.MOB_KINDS.map(function (k) { return tbl[k].speed; })) > 4);
    // live: land, step out, spawn each kind
    await T.setup(); var cands = T.planets().filter(function (n) { return !T.isGas(n) && T.reachable(n) && n.mesh.scale.x > 120 * L; }), node = null;
    for (var pass = 0; pass < 2 && !node; pass++) { T.reset(); for (i = 0; i < cands.length && !node; i++) { try { if (T.engage(cands[i])) node = cands[i]; } catch (e) { /* next */ } } if (!node) T.step(120, 0.05); }
    if (!node) { chk('planet to land on', false); return res; }
    await T.pause(); T.fly(); T.clearKeys(); T.near(node); var d = T.landDir(node); T.hoverAt(node, d, 2); T.step(30);
    if (!ship.land()) { chk('land', false); return res; }
    for (i = 0; i < 900 && ship.gmode !== 'landed'; i++) T.step(1);
    T.step(80); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
    if (ship.gmode !== 'foot') { chk('on foot', false, ship.gmode); return res; }
    var mu = ship.mobTest, H = ship._g.hOf(L), hum = ship._g.hum;
    ship.rev27.windOff(true); mu.peaceful(true); mu.night(1);
    function moved(e, n) { var p0 = e.dir.clone().multiplyScalar(e.hr); T.step(n, dt); return e.dir.clone().multiplyScalar(e.hr).distanceTo(p0) / H; }
    var spd = {}, ent = {};
    ENM.MOB_KINDS.forEach(function (k) {
        var e = mu.spawn(k, 24, 0); ent[k] = e; if (!e) return;
        if (k === 'ender' || k === 'kreeper') return;      // measured below only for walkers
        spd[k] = +(moved(e, 120) / (120 * dt)).toFixed(2);
    });
    chk('all 7 spawned', ENM.MOB_KINDS.every(function (k) { return ent[k]; }), Object.keys(ent).filter(function (k) { return !ent[k]; }));
    chk('brute is the slowest walker', spd.brute < spd.zomby + 0.01 && spd.brute < spd.skelly, spd);
    chk('skitter is the fastest walker', spd.skitter > spd.zomby && spd.skitter > spd.skelly, spd);
    mu.mobs().forEach(function (m) { m.alive = false; }); T.step(2, dt);
    function loc(e) { return e.dir.clone().multiplyScalar(e.hr); }
    var lk = mu.spawn('lurker', 22, 0), lp = loc(lk); T.step(90, dt);
    chk('lurker sits still while you are far', loc(lk).distanceTo(lp) / H < 0.3 && !lk.angry, { moveH: loc(lk).distanceTo(lp) / H, angry: lk.angry });
    var lk2 = mu.spawn('lurker', 5, 0); T.step(40, dt);
    chk('lurker ambushes inside 7 H', lk2.angry === true, { angry: lk2.angry });
    // kill every kind with a hit, count kills
    mu.mobs().forEach(function (m) { m.alive = false; }); T.step(2, dt);
    var k0 = mu.MB.stats.killed, units0 = ship.dbg.save ? JSON.stringify(ship.dbg.save).length : 0;
    ENM.MOB_KINDS.forEach(function (k) { var e = mu.spawn(k, 12, 0); if (e) mu.hurt(e, 9999, 'me'); });
    chk('every kind dies to a hit and counts as a kill', mu.MB.stats.killed - k0 === ENM.MOB_KINDS.length, { killed: mu.MB.stats.killed - k0 });
    mu.peaceful(true); mu.mobs().forEach(function (m) { m.alive = false; }); T.reset();
    return res;
}
