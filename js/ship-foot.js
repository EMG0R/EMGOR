// ship-foot.js — the on-foot controller split out of ship.js (Q27, zero behaviour change): footStep (jetpack included: hold Space in the air) + its private constants/scratch.
//   createFoot(ctx) -> { footStep(dt, c, qM) -> focus Vector3 }
//   ctx = ship.js state. Stable objects/functions/constants are plain properties (captured once, at first use); state ship.js reassigns is read/written
//   through the accessor properties (S.mdx, S.keys, S.ps, ...), so there is exactly one copy of every variable.
//   2026-11-27 (world3): the camera boom is clipped against every structure solid (objPush probes every 0.15 H, pulled in to the first hit minus 0.3 H, instant in, 6 H/s out) AND the real pad plate disc (ps.outposts[i].radius,
//   0.12 H tall); the lens never goes below floor + 0.4 H (ground truth, pad plate included); surfaces within 1.2 H of the lens dissolve (ship-look NEAR_FADE); indoor boom 2.2 H, FOV +8; accel 0.14 s / decel 0.10 s.
//   CAMDBG exports the last head / lens (planet-local) for the g-test.
//   2026-11-25: camera constants are CAM (top of this file): boom 3.2 H, wheel zoom 2-5 H, wall / roof pull-in (probes along the boom through ctx.objPush, snap in, ease out 6 H/s), indoor mode under a roof (boom 1.6 H,
//   lower head, FOV +10 deg via S.fovAdd, 0.25 s blend). Movement easing is FEEL (0.18 s up, 0.14 s down). SEAT is the Burger House pose freeze (written by ship-world.js interactNear).
import { hOf } from './ship-scale.js';
import { mkJetSM, jetStep, wallNormal2 } from './ship-styles.js';
import { NEAR_FADE } from './ship-look.js';

// ── camera + feel constants (2026-11-25). Distances in human heights (H), speeds in H/s, times in s. Tune here, nothing else in this file hardcodes them. ──
export const CAM = {
  BOOM: 3.2,            // default outdoor boom (was 4.5)
  ZOOM_MIN: 2, ZOOM_MAX: 5, WHEEL_K: 0.0025,      // mouse wheel zoom range; one 120-unit notch = 0.3 H
  SHOULDER: 0.35,       // right-shoulder offset (camera and look point both slide this far)
  HEAD: 1.0,            // focus height above the feet
  MARGIN: 0.3,          // pulled in to the first hit minus this (H), on top of the probe radius (0.26 H)
  FLOOR: 0.4,           // the lens is never lower than floor + this (H); floor = ground truth (pad plane, slabs) and the pad plate top
  PLATE: 0.12,          // pad plate height above the pad plane (H) (ship-planet PAD_T)
  FADE_R: 0.4,          // H (W4f-L: was 1.2, stippled everything at arm's length): only surfaces clipping the lens dissolve (ship-look NEAR_FADE)
  MIN: 0.12,            // B-A16: the camera never comes closer than this to the head (was 0.3: in a jam the 0.3 H lens sat inside a gondola / wall; the head is always >= 0.26 H clear of solids, so 0.12 H back is clear too; the walker mesh hides under BODY_HIDE)
  STEP: 0.15,           // wall probe spacing along the boom
  EASE_OUT: 6,          // H/s the boom grows back after a wall pull-in
  INDOOR_BOOM: 2.6,     // B4 (2026-12-27): boom under a roof (store, hut, Burger House, awning); was 2.2 (the hut shot had the player covering a third of the frame)
  INDOOR_LENS: 1.2,     // B4: default lens height over the floor indoors (H): the indoor pitch floor is asin((INDOOR_LENS - INDOOR_HEAD) / INDOOR_BOOM), so the room is seen past the head, not from above
  INDOOR_SIDE: 0.4,     // B4: indoor right-shoulder offset (H, absolute; replaces SHOULDER * INDOOR_SHOULDER): the player stands 0.4 H left of the view axis so the room is visible past them
  CONTAIN: true,        // B1 (2026-12-27): when the head is under a roof the lens must stay under the same roof (see camContain); false = the old LOS-only camera (test baseline)
  CONTAIN_WALL: 0.3,    // B1: the lens stays this far (H) inside the roof footprint (4 offset columns around the lens each need a roof overhead); the head's own inset is used when it is nearer an edge than this (doorway)
  CONTAIN_PAD: 0.1,     // B1: wall clearance probes sit this far (H) beside the lens: walls stay >= 0.26 + this away
  CONTAIN_EDGE: 0.9,    // B1: the roof solid reaches past the OUTER wall face (7/11 roof +0.5 m, probe capsule +0.26 H, wall 0.3-0.9 m): this H is added to CONTAIN_WALL for the roof columns so the 0.3 H counts from the inner wall face
  CONTAIN_CEIL: 0.2,    // B1: the lens stays this far (H) under the ceiling (CEIL_GAP 0.45 already holds it; asserted by ship-camera-tests)
  SWING_UP: 1.5, SWING_DOWN: 1.5,   // B1: rad/s the containment pitch swing eases in / out (1.2 rad in 0.3 s)
  CONTAIN_RATE: 8,      // B1: H/s the boom may shrink because of containment (monotone blend: 2.6 H in 0.16 s, <= 0.27 H per frame at 60 fps); wall pull-in stays instant
  INDOOR_HEAD: 0.85,    // focus height under a roof
  INDOOR_PITCH: 0.6,    // pitch scale under a roof (keeps the lens under the ceiling)
  INDOOR_SHOULDER: 0.5, // (unused since B4: INDOOR_SIDE) shoulder scale under a roof
  INDOOR_FOV: 8,       // degrees added to the foot FOV under a roof (ship.js reads S.fovAdd, see changes-world.md)
  INDOOR_EASE: 0.15,    // seconds for the indoor blend
  ROOF_PROBES: [2.0, 2.3, 2.6, 2.9, 3.2, 3.6, 3.9, 4.3, 4.8, 5.4],  // B-A16: denser (was 2.9 / 3.6 / 3.9 / 4.3) so any roof from 2.6 H up is found and its height is known (CEIL cap below); hut ceiling 3.4 H, 7/11 4.2 H  // heights above the feet (H) probed for a roof / ceiling (hut ceiling 3.4 H is hit by the first three, the 7/11 4.2 H ceiling by the last two); >= 2 hits = indoors
  CEIL_GAP: 0.45,       // B-A16: indoors the lens stays at least this far (H) under the lowest roof probe that hit (pitch cap, so the roof never crosses the view)
  INDOOR_PITCH_MIN: 0.05, // B-A16: ceiling-cap pitch floor (rad); the indoor pitch floor itself is the INDOOR_LENS pitch (B4)
  TERRAIN_PROBE: 0.3,   // B-A16: a boom sample closer than this (H) to the terrain / slab under it blocks the boom (the lens itself is lifted to FLOOR)
  ROCK_PAD: 0.3,        // B-A16: boom samples closer than this (H) to a rock's bounding sphere block the boom
  COLLAPSE: 1.2,        // B-A16: a free boom shorter than this (H) triggers the up-and-over pitch search
  BODY_HIDE: 0.55,      // B-A16: the walker mesh is hidden while the lens is closer than this to the head (H): a jammed boom must not fill the screen with the back of the body
  ROCK_IN: 0.95,        // x a rock's radius: the lens stays outside this sphere while the head is outside it (gW4 asserts 0.92)
  AIM_FULL: 0.6,        // H: the lens -> head line carries full weight in the aim from this length up; a shorter (cut) boom leans on the boom axis
  AIM_AXIS: 1,             // weight of the boom axis (looking along the facing) against the lens -> head line when the lens was slid off the axis / the boom is a stub: the player stays in frame, the horizon and the facing do too
  HULL_BOOM: 1.8,      // H: the longest boom kept when the lens had to be lifted out of the hull sphere (a stub over the shoulder: the player stays in frame)
  HULL_UP: 0.15,           // weight of 'up' against the natural azimuth when the lens is slid round the hull
  HULL_SWING_RATE: 0.8,  // rad/s the hull swing angle eases back down (the angle that keeps the lens clear is applied at once)
  HULL_PAD: 0.45,       // H the lens stays outside the parked hull sphere
  ROCK_RATE: 3,         // W4d: H/s the boom may shrink / grow because of a rock's bounding sphere (instant pull-in is for walls only)
  ROCK_K: 8, ROCK_R: 14, ROCK_T: 0.25,  // B-A16: nearest rocks kept (cache), search radius (H), refresh period (s)
  ROOF_ON: 0.15, ROOF_OFF: 0.35,     // seconds the probes must agree before the mode flips (doorways do not flicker)
};
export const FEEL = {
  ACC_T: 0.14,          // s to reach walk / run speed from rest (was 0.18, 0.067 before)
  FRIC_T: 0.10,         // s to stop from full speed (was 0.14, 0.075 before)
  TURN_T: 0.08,         // s to brake a 180 degree reversal before walking the new way (was 0.033)
};
// a Burger House stool / booth: ship-world.js interactNear() writes SEAT.req = { pos:[x,y,z], face:[x,y,z] } (planet-local), foot owns the pose.
export const CAMDBG = { head: null, lens: null, t: 1, lifted: false, ik: 0, boom: 0, ceilH: 0, rockHit: 0, terrHit: 0, ms: 0, msN: 0 };      // last head / wanted lens (planet-local THREE.Vector3, set on first foot frame) for tests
export const SEAT = { req: null, on: false, leave: false, armed: false, k: 0, pos: null, face: null, stand: null };

export function createFoot(ctx) {
    var S = ctx, THREE = ctx.THREE;
    var FOOT_SLIDE_A = ctx.FOOT_SLIDE_A, FOOT_SLIDE_K = ctx.FOOT_SLIDE_K, G_WALK = ctx.G_WALK, G_RUN = ctx.G_RUN, JET_HOLD = ctx.JET_HOLD, JET_UP = ctx.JET_UP, MOUSE_SENS = ctx.MOUSE_SENS;
    var R27 = ctx.R27, X = ctx.X, aPlay = ctx.aPlay, clamp = ctx.clamp, damp = ctx.damp, fl = ctx.fl, footFloor0 = ctx.footFloor, footWind = ctx.footWind, mFloorC = ctx.mFloor;
    function footFloor(dir, H, ref) { return footFloor0(dir, H, ref); }      // W4d: the one footprint rule (edge = the highest sample, smooth slope = the centre) lives in ship.js footFloor
    var fsC = ctx.fsC, fsC2 = ctx.fsC2, fsT = ctx.fsT, gA = ctx.gA, gB = ctx.gB, gC = ctx.gC, gD = ctx.gD, gE = ctx.gE, gQ = ctx.gQ, gQi = ctx.gQi;
    var groundCam = ctx.groundCam, hum = ctx.hum, jetFx = ctx.jetFx, mFloor = ctx.mFloor, mM = ctx.mM, objBegin = ctx.objBegin, objPush = ctx.objPush;
    var upW = ctx.styUpW, wallO = { x: 0, z: 0 }, vTmp = ctx.vTmp;
    var G_GRAV = 16, G_GRAV_UP = 7.93, G_JUMP = 5.34;   // apex 1.8 H; walk / run speed = ctx.G_WALK / G_RUN (ship.js)   // in human heights (/s, /s^2); rev 29: walk = the old run speed, Shift run = 2x
    // JETPACK (one mechanism: hold Space in the air = burn; no flight mode, no orientation change). Units: H = human heights.
    //   RAMP s to full thrust (vertical accel = VMAX / RAMP), VMAX the vertical speed cap (H/s), DIVE_G Shift-in-air fall accel as a multiple of G_GRAV (fixed, no exponential), DIVE_CAP terminal fall (H/s).
    //   Horizontal: run speed with the normal ground easing (pilotRamp). Camera smoothing (VH_EASE) is the same on ground and in air; the indoor camera is frozen off above ROOF_FREEZE H over the floor.
    var JET = { RAMP: 0.18, VMAX: 10, BRAKE: 90, DIVE_G: 2, DIVE_CAP: 48, VH_EASE: 26, VH_LAG: 0.35, ROOF_FREEZE: 3.2 };
    var camZoom = CAM.BOOM;      // the wheel moves this between CAM.ZOOM_MIN and CAM.ZOOM_MAX
    var stepPh = 0.6, camDip = 0, hidBody = false;
    var WALL_TAN = Math.tan(70 * Math.PI / 180);      // Q06: terrain steeper than 70 deg along the move counts as a wall
    var FOOT_SUB = 0.12, fsD = new THREE.Vector3();
    // PILOT ground model: speed ramps with FEEL.ACC_T / FRIC_T (0.18 s up, 0.14 s down); direction is instant, a reversal brakes to 0 in TURN_T first
    var gv = 0, gdir = new THREE.Vector3();
    function pilotRamp(dt, up, moving, wish, top, topRef) {
        var lim = 0.02 * topRef;
        gdir.addScaledVector(up, -gdir.dot(up)); if (gdir.lengthSq() < 1e-8) gdir.copy(wish); gdir.normalize();
        if (moving) {
            if (gv > lim && gdir.dot(wish) < 0) { gv = Math.max(0, gv - 2 * topRef / FEEL.TURN_T * dt); if (gv <= lim) { gv = 0; gdir.copy(wish); } }
            else { gdir.copy(wish); gv = gv > top ? Math.max(top, gv - topRef / FEEL.FRIC_T * dt) : Math.min(top, gv + top / FEEL.ACC_T * dt); }
        } else gv = Math.max(0, gv - topRef / FEEL.FRIC_T * dt);
        return gv;
    }
    // character animation feed (ship-human.js update): signed yaw rate, ground under each foot, nearest creature to look at
    var ftOld = new THREE.Vector3(), ftX = new THREE.Vector3(), ftTurn = 0, gaV = new THREE.Vector3(), gaR = new THREE.Vector3(), lkP = new THREE.Vector3(), lkO = { x: 0, z: 0, d: 99 }, lkHave = false, lkT = 0;
    function groundAtFoot(lx, lz) {          // lx right, lz back (human heights, body frame) -> ground height under that foot relative to the one under the body (H)
        var H = hOf(S.L); gaR.crossVectors(hum.face, hum.up);
        gaV.copy(hum.pos).addScaledVector(gaR, lx * H).addScaledVector(hum.face, -lz * H); var r = gaV.length() || 1; gaV.divideScalar(r);
        return (footFloor(gaV, H, hum.hr) - hum.gr) / H;
    }
    function lookFeed(dt, H, up) {           // nearest creature within 6 H (re-scanned 5x / s); returns the look target in body-frame H, or undefined
        lkT -= dt;
        if (lkT <= 0) {
            lkT = 0.2; lkHave = false;
            try {
                var ps = S.ps; if (ps && ps.creatures && ps.creatLocal) {
                    var cs = ps.creatures(), bd = 36 * H * H, i, d2;
                    for (i = 0; i < cs.length; i++) { if (!ps.creatLocal(cs[i].id, gaV)) continue; d2 = gaV.distanceToSquared(hum.pos); if (d2 < bd) { bd = d2; lkP.copy(gaV); lkHave = true; } }
                }
            } catch (e0) { lkHave = false; }
        }
        if (!lkHave) return undefined;
        gaV.subVectors(lkP, hum.pos); gaR.crossVectors(hum.face, up);
        lkO.x = gaV.dot(gaR) / H; lkO.z = -gaV.dot(hum.face) / H; lkO.d = gaV.length() / H;
        return lkO;
    }
    var flF = new THREE.Vector3(), flA = new THREE.Vector3();
    // ── camera: wall / roof pull-in + indoor mode ──────────────────────────────────────────────────────────────────────────────────────────────────
    // The solid sets (store / Burger House / CVS walls + roofs, village hut walls + roof slabs, the hull) live behind ctx.objBegin()/objPush(): objPush resolves a capsule (two spheres 0.25 H and 0.75 H
    // above the "feet" point, radius 0.26 H) against all of them. The camera probes with that same capsule centred on each sample (feet = sample - 0.5 H up), so "blocked" means the lens would be inside
    // or within 0.26 H of a solid. Everything below is planet-local (the frame objPush works in).
    var kH = new THREE.Vector3(), kW = new THREE.Vector3(), kP = new THREE.Vector3(), kQ = new THREE.Vector3(), kD = new THREE.Vector3(), kR = new THREE.Vector3();
    var camT = 1, camSnap = false, indK = 0, indTgt = 0, indRaw = false, indAgree = 0, indProbeT = 0, ceilH = 99;      // ceilH: height (H over the feet) of the lowest roof probe that hit, 99 = none
    // B-A16: rocks (instanced, ps.rockLocal) as bounding spheres in planet-local coords: the ROCK_K nearest within ROCK_R H of the head, rebuilt every ROCK_T s (never per frame / per probe).
    var rkX = new Float64Array(CAM.ROCK_K * 4), rkN = 0, rkT = 0, rkV = new THREE.Vector3(), rkL = new THREE.Vector3(1e9, 0, 0), rkD = new Float64Array(CAM.ROCK_K);
    function rocksTick(dt, head, H) {
        rkT -= dt; if (rkT > 0 && rkL.distanceToSquared(head) < 2.25 * H * H) return; rkT = CAM.ROCK_T; rkN = 0; rkL.copy(head);      // also refreshed after the head moved 1.5 H (teleport / jetpack)
        var ps = S.ps, n = ps && ps.rockCount ? ps.rockCount() : 0, i, r, d, lim = CAM.ROCK_R * H, j, w;
        if (!n) return;
        for (i = 0; i < n; i++) {
            r = ps.rockLocal(i, rkV); if (!(r > 0)) continue;      // planet-local already
            d = rkV.distanceTo(head) - r; if (d > lim) continue;
            if (rkN < CAM.ROCK_K) w = rkN++; else { w = 0; for (j = 1; j < rkN; j++) if (rkD[j] > rkD[w]) w = j; if (rkD[w] <= d) continue; }
            rkX[w * 4] = rkV.x; rkX[w * 4 + 1] = rkV.y; rkX[w * 4 + 2] = rkV.z; rkX[w * 4 + 3] = r; rkD[w] = d;
        }
    }
    // W4d: rocks are bounding SPHERES (radius up to 8 H around a rock a fraction of that), tested analytically (segment head -> lens vs sphere + ROCK_PAD: continuous in the head position, no 0.15 H sample grid, no cache
    // flicker) and applied through their own EASED channel (camClip, CAM.ROCK_RATE H/s both ways): a sphere the head is inside of used to collapse the whole boom in one frame (3 H camera pops measured walking past a rock).
    // Walls, slabs, shelves and the pad plate keep the instant pull-in (the lens must never show their inside).
    // Rule: the lens is never inside a rock's bounding sphere while the head is outside it. A segment cut cannot do that without a pop (a head leaving a sphere with the boom running back through it would cut 3 H in one frame), so the
    // lens is PROJECTED radially onto the sphere of radius ρ = min(ROCK_IN x r, head distance from the centre): continuous in the lens and in the head, hard every frame, and the lens slides round the rock toward the head instead of collapsing.
    function rockSlide(head, lens, H) {
        var i, dx, dy, dz, d, dh, rho, k, moved = false;
        for (i = 0; i < rkN; i++) {
            dh = Math.hypot(head.x - rkX[i * 4], head.y - rkX[i * 4 + 1], head.z - rkX[i * 4 + 2]);
            rho = Math.min(CAM.ROCK_IN * rkX[i * 4 + 3], dh);
            dx = lens.x - rkX[i * 4]; dy = lens.y - rkX[i * 4 + 1]; dz = lens.z - rkX[i * 4 + 2]; d = Math.hypot(dx, dy, dz);
            if (d < rho && d > 1e-9) { k = rho / d; lens.set(rkX[i * 4] + dx * k, rkX[i * 4 + 1] + dy * k, rkX[i * 4 + 2] + dz * k); moved = true; }
        }
        return moved;
    }
    // The parked hull (sphere HULL_R x L): the boom is not cut by it (a head beside the ship with the boom running back through it would collapse to a first-person pose and aim at the shoulder offset). The lens slides ROUND the
    // sphere instead: kept outside radius rho = R + HULL_PAD H, and its angle round the ship centre from the head is capped at the two tangent angles (head + lens) so the line of sight just grazes the sphere. Continuous in the lens and the head.
    var gT = new THREE.Vector3(), gAx = new THREE.Vector3(), hAx = new THREE.Vector3(), hLe = new THREE.Vector3(), hUh = new THREE.Vector3(), hEv = new THREE.Vector3();
    var hE = {}, hQi = new THREE.Quaternion(), hHd = new THREE.Vector3(), hLn = new THREE.Vector3();
    function hullSlide(head, lens, H) {
        if (!(ctx.hullEll && ctx.hullEll(hE))) return false;
        // work in the ellipsoid's unit-sphere space: ship-local coordinates / (half-extents + lens pad); slide there, map back
        var c = hE.c, ax = hE.a.x + CAM.HULL_PAD * H, ay = hE.a.y + CAM.HULL_PAD * H, az = hE.a.z + CAM.HULL_PAD * H, sg = Math.cbrt(ax * ay * az), rho = 1;
        hQi.copy(hE.q).invert();
        hHd.copy(head).sub(c).applyQuaternion(hQi); hHd.set(hHd.x / ax, hHd.y / ay, hHd.z / az);
        hLn.copy(lens).sub(c).applyQuaternion(hQi); hLn.set(hLn.x / ax, hLn.y / ay, hLn.z / az);
        var dh = hHd.length(), dl, d0, a, th, tl, al, cs, bt;
        if (dh < 1e-6) return false;
        if (dh < rho * 1.02) rho = dh / 1.02;      // the head hugs the hull (the lens pad is wider than the walk push): slide round a slightly smaller shell instead of giving up
        hUh.copy(hHd).multiplyScalar(1 / dh); hLe.copy(hLn); dl = hLe.length(); if (dl < 1e-9) { hLe.set(0, 1, 0); dl = 1e-9; }
        hLe.multiplyScalar(1 / dl); d0 = dl; if (dl < rho) dl = rho;
        cs = Math.max(-1, Math.min(1, hLe.dot(hUh))); al = Math.acos(cs); th = Math.acos(rho / dh); tl = Math.acos(rho / dl);
        if (al <= th + tl && d0 >= rho) return false;      // already outside and in view of the head
        hEv.copy(hLe).addScaledVector(hUh, -cs); if (hEv.lengthSq() < 1e-10) hEv.set(0, 1, 0).cross(hUh); if (hEv.lengthSq() < 1e-10) hEv.set(1, 0, 0);
        hEv.normalize();
        hAx.set(0, 1, 0).addScaledVector(hUh, -hUh.y);      // ship-local up (the hull sits on the planet: ship Y = planet up)
        if (hAx.lengthSq() > 1e-4) { hAx.normalize().multiplyScalar(CAM.HULL_UP); hEv.add(hAx).normalize(); }      // the lens goes OVER the hull, not out sideways
        if (d0 < rho) {      // the lens was INSIDE the ellipsoid: keep the boom length (scaled space) instead of collapsing onto the surface next to the head
            bt = Math.min(hLn.distanceTo(hHd), CAM.HULL_BOOM * H / sg); var lo = rho, hi = dh + bt, mid, k, ang, dd;
            for (k = 0; k < 14; k++) {
                mid = 0.5 * (lo + hi); ang = Math.min(al, th + Math.acos(rho / mid));
                dd = Math.hypot(mid * Math.cos(ang) - dh, mid * Math.sin(ang));
                if (dd < bt) lo = mid; else hi = mid;
            }
            dl = 0.5 * (lo + hi); tl = Math.acos(rho / dl);
        }
        a = Math.min(al, th + tl);
        lens.set(0, 0, 0).addScaledVector(hUh, dl * Math.cos(a)).addScaledVector(hEv, dl * Math.sin(a));
        lens.set(lens.x * ax, lens.y * ay, lens.z * az).applyQuaternion(hE.q).add(c);
        return true;
    }
    // Hull swing: the boom swings round the head (about planet up) until the lens is outside the hull ellipsoid and sees the head past it; pitch and length are kept, so the horizon stays level and the player stays in frame.
    // The needed angle is HARD every frame (the lens is never inside the hull); the angle eases back down at HULL_SWING_RATE rad/s. The side is sticky (hysteresis), so the camera does not flip sides.
    var hwSide = 1, hwPhi = 0, hwA = new THREE.Vector3(), hwB = new THREE.Vector3(), hwH = new THREE.Vector3(), hwL = new THREE.Vector3(), hwBh = new THREE.Vector3(), hwBv = new THREE.Vector3(), hwR = new THREE.Vector3();
    function hwVisible(head, lens, H, rho) {      // lens outside the (padded) ellipsoid and the segment head -> lens misses it (scaled space: unit sphere test)
        var ax = hE.a.x + CAM.HULL_PAD * H, ay = hE.a.y + CAM.HULL_PAD * H, az = hE.a.z + CAM.HULL_PAD * H;
        hwA.copy(head).sub(hE.c).applyQuaternion(hQi); hwA.set(hwA.x / ax, hwA.y / ay, hwA.z / az);
        hwB.copy(lens).sub(hE.c).applyQuaternion(hQi); hwB.set(hwB.x / ax, hwB.y / ay, hwB.z / az);
        if (hwB.length() < rho) return false;
        hwL.copy(hwB).sub(hwA); var l2 = hwL.lengthSq(), t = l2 > 1e-12 ? Math.max(0, Math.min(1, -hwA.dot(hwL) / l2)) : 0;
        return hwH.copy(hwA).addScaledVector(hwL, t).length() >= rho;
    }
    function hullSwing(head, lens, up, H, dt) {
        if (!(ctx.hullEll && ctx.hullEll(hE))) { hwPhi = 0; return false; }
        hQi.copy(hE.q).invert();
        var ax = hE.a.x + CAM.HULL_PAD * H, ay = hE.a.y + CAM.HULL_PAD * H, az = hE.a.z + CAM.HULL_PAD * H, dh;
        hwA.copy(head).sub(hE.c).applyQuaternion(hQi); dh = Math.hypot(hwA.x / ax, hwA.y / ay, hwA.z / az); var rho = Math.min(1, dh / 1.02);
        hwBh.copy(lens).sub(head); hwBv.copy(up).multiplyScalar(hwBh.dot(up)); hwBh.sub(hwBv);
        var i, sd, need = [0, 0], ph, lo, hi, k, ok = [false, false], N = 30, st = 4 * Math.PI / 180 * 1;
        function at(sgn, phi) { hwR.copy(hwBh).applyAxisAngle(up, sgn * phi).add(hwBv).add(head); return hwVisible(head, hwR, H, rho); }
        if (at(1, 0)) { hwPhi = Math.max(0, hwPhi - CAM.HULL_SWING_RATE * dt); if (hwPhi < 1e-4) { hwPhi = 0; return false; } need[0] = need[1] = 0; ok[0] = ok[1] = true; }
        else for (sd = 0; sd < 2; sd++) {
            var sg = sd ? -1 : 1;
            for (i = 1; i <= N; i++) if (at(sg, i * st)) { lo = (i - 1) * st; hi = i * st; for (k = 0; k < 6; k++) { ph = 0.5 * (lo + hi); if (at(sg, ph)) hi = ph; else lo = ph; } need[sd] = hi; ok[sd] = true; break; }
        }
        var use, phi;
        if (ok[0] || ok[1]) {
            if (ok[0] && ok[1]) use = need[hwSide > 0 ? 0 : 1] <= need[hwSide > 0 ? 1 : 0] + 0.2 ? (hwSide > 0 ? 0 : 1) : (hwSide > 0 ? 1 : 0); else use = ok[0] ? 0 : 1;
            hwSide = use ? -1 : 1; phi = Math.max(need[use], hwPhi - CAM.HULL_SWING_RATE * dt); if (!ok[0] || !ok[1] || need[use] > 0) hwPhi = phi; else phi = hwPhi;
            if (phi <= 1e-5) return false;
            lens.copy(hwBh).applyAxisAngle(up, hwSide * phi).add(hwBv).add(head); return true;
        }
        hwPhi = 0; return false;      // no clear swing within 120 deg: the slide handles it
    }
    function up0(p) { return hUp.copy(p).normalize(); }
    var hUp = new THREE.Vector3();
    var cfR = 1;      // cfR = terrain under the boom (soft channel, eased at ROCK_RATE)
    function probeHit(p, up, H) { kQ.copy(p).addScaledVector(up, -0.5 * H); return objPush(kQ, H, true); }      // the parked hull is not a boom cut: hullSlide places the lens round it
    // pad plate (ship-planet lathe: a disc of ps.outposts[i].radius, tangent to the pad plane, top CAM.PLATE H above it, skirt 0.03 L below): is planet-local point q inside the plate solid?
    function plateHit(q, H) {
        var os = S.ps && S.ps.outposts, i, o, rad, al, r2;
        if (!os) return false;
        for (i = 0; i < os.length; i++) {
            o = os[i]; if (!o || !o.dir || !o.pad || !o.pad.parent || !(o.radius > 0)) continue;
            rad = o.pad.position.length(); al = q.dot(o.dir); if (al > rad + CAM.PLATE * H || al < rad - 0.03 * S.L) continue;
            r2 = q.lengthSq() - al * al; if (r2 <= o.radius * o.radius) return true;
        }
        return false;
    }
    // never below floor + CAM.FLOOR H: ground truth under q (pad plane, store / apron slabs) and, over a pad, the plate top. q planet-local, moved in place; true when it moved.
    var PLATE_BAND = 1.5;
    function liftLocal(q, H) {
        var moved = false, r = q.length() || 1, need = mFloor(q.x, q.y, q.z) + CAM.FLOOR * H, os = S.ps && S.ps.outposts, i, o, rad, al, r2, rb, pk;
        if (r < need) { q.multiplyScalar(need / r); moved = true; }
        if (os) for (i = 0; i < os.length; i++) {
            o = os[i]; if (!o || !o.dir || !o.pad || !o.pad.parent || !(o.radius > 0)) continue;
            rad = o.pad.position.length(); al = q.dot(o.dir); if (al < rad - 0.1 * H || al > rad + 2.5 * H) continue;
            r2 = q.lengthSq() - al * al; rb = o.radius + PLATE_BAND * H; if (r2 > rb * rb) continue;
            pk = r2 <= o.radius * o.radius ? 1 : 1 - (Math.sqrt(r2) - o.radius) / (PLATE_BAND * H); pk = pk * pk * (3 - 2 * pk);      // W4d: the plate top lifts the lens by a smooth ramp over PLATE_BAND H outside the rim (a hard 0.12 H step popped the camera crossing the pad edge)
            need = rad + (CAM.PLATE * pk + CAM.FLOOR) * H; if (al < need) { q.addScaledVector(o.dir, need - al); moved = true; }
        }
        return moved;
    }
    // head -> wanted lens (planet-local): the free fraction of the boom (pure: rocks, terrain, structure solids, pad plate). Samples every CAM.STEP H, first blocked sample minus CAM.MARGIN H.
    // B1 containment: is planet-local point p inside the room the head is in? (a) under the same roof: the centre and four columns +-inset (H) along right / forward each need a solid overhead at the roof
    // height ceilH (the probe indoorTick uses); this is what closes an open front (glass, doorway), where no wall solid exists. (b) clear of wall solids: four capsule probes +-CONTAIN_PAD H around p (the
    // capsule itself is 0.26 H, so walls stay >= 0.26 + CONTAIN_PAD H away: the 0.3 H wall inset). contIns < 0 = off (head not under a roof / CAM.CONTAIN false); contPad 0 = head already nearer a wall.
    var contIns = -1, contPad = 0, kC = new THREE.Vector3(), kN = new THREE.Vector3(), kT1 = new THREE.Vector3(), kT2 = new THREE.Vector3(), kQ2 = new THREE.Vector3(), cfW = 1, cfWl = 1, cfC = 1;
    var COL = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, 0.7071], [-0.7071, -0.7071]];      // 8 columns around p (the room axes are unknown: 22.5 deg worst case, so the radius is ins / 0.924)
    function underRoof(p, ins, H) {
        var rr = hum.hr + ceilH * H, k, ri = ins > 0 ? ins / 0.924 : 0;
        kN.copy(p).normalize(); kC.copy(kN).multiplyScalar(rr);
        if (!probeHit(kC, kN, H)) return false;
        if (ri <= 0) return true;
        for (k = 0; k < 8; k++) {
            kC.copy(kN).multiplyScalar(rr).addScaledVector(kT1, COL[k][0] * ri).addScaledVector(kT2, COL[k][1] * ri);
            if (!probeHit(kC, kN, H)) return false;
        }
        return true;
    }
    function wallClear(p, pad, H) {
        var k;
        if (pad <= 0) return true;
        kN.copy(p).normalize();
        for (k = 0; k < 4; k++) { kC.copy(p).addScaledVector(k < 2 ? kT1 : kT2, (k & 1 ? -pad : pad)); if (probeHit(kC, kN, H)) return false; }
        return true;
    }
    function contained(p, H) { return underRoof(p, contIns, H) && wallClear(p, contPad, H); }
    function contStart(head, H) {      // per frame, after ceilH is known: the head's own insets (smaller when it stands in a doorway / under a roof edge)
        contIns = -1; contPad = 0; hum.underRoof = false;
        if (!CAM.CONTAIN || !indRaw || ceilH > 90) return;
        kT1.crossVectors(hum.hf, hum.up).normalize(); kT2.copy(hum.hf);
        var ins = (CAM.CONTAIN_WALL + CAM.CONTAIN_EDGE) * H;
        if (underRoof(head, ins, H)) contIns = ins; else if (underRoof(head, ins * 0.5, H)) contIns = ins * 0.5; else if (underRoof(head, 0, H)) contIns = 0; else return;
        contPad = wallClear(head, CAM.CONTAIN_PAD * H, H) ? CAM.CONTAIN_PAD * H : 0;
        hum.underRoof = true;      // W2 A8: ship.js mirrors this into ps.rainSheltered (rain fades under a roof)
    }
    // head -> wanted lens (planet-local): the free fraction of the boom (pure: rocks, terrain, structure solids, pad plate; indoors also containment). Samples every CAM.STEP H, first blocked sample minus CAM.MARGIN H.
    // Returns min(wall free, contained free); cfW = wall-only free, cfC = containment-only free (camClip smooths them differently). Containment = the lens end first, then a bisection along the boom (rooms are convex).
    function hardAt(p, up, H) { return probeHit(p, up, H) || plateHit(p, H); }      // walls, shelves, the hull, the pad plate: instant pull-in
    function softAt(p, up, H) { return p.length() < mFloor(p.x, p.y, p.z) + CAM.TERRAIN_PROBE * H; }      // the ground under the boom: eased with the rocks (camClip)
    function firstBlock(head, want, n, len, hard, up, H) {      // free fraction of head -> want: first blocked sample, bisected (the 0.15 H sample grid was a 0.15 H camera pop per crossing); 1 when free
        var i, lo, hi, mid, it, f = hard ? hardAt : softAt;
        for (i = 1; i <= n; i++) {
            kP.lerpVectors(head, want, i / n);
            if (f(kP, up, H)) {
                lo = (i - 1) / n; hi = i / n;
                for (it = 0; it < 6; it++) { mid = (lo + hi) / 2; kP.lerpVectors(head, want, mid); if (f(kP, up, H)) hi = mid; else lo = mid; }
                return Math.max(0, lo - CAM.MARGIN * H / len);
            }
        }
        return 1;
    }
    function camFreeT(head, want, up, H) {
        var len = head.distanceTo(want), n = Math.max(3, Math.min(24, Math.ceil(len / (CAM.STEP * H)))), t, ts, tc = 1, fl0 = Math.min(1, CAM.MIN * H / len), lo, hi, mid, it;
        if (len < 1e-9) { cfW = cfWl = cfR = cfC = 1; return 1; }
        t = firstBlock(head, want, n, len, true, up, H); ts = firstBlock(head, want, n, len, false, up, H); if (ts < 1) CAMDBG.terrHit++;
        if (contIns >= 0) {
            kQ2.copy(want); kQ2.sub(head).multiplyScalar(t).add(head);      // only the wall-free part of the boom needs the containment test
            if (!contained(kQ2, H)) {
                lo = 0; hi = t;
                for (it = 0; it < 7; it++) { mid = (lo + hi) / 2; kQ2.copy(want).sub(head).multiplyScalar(mid).add(head); if (contained(kQ2, H)) lo = mid; else hi = mid; }
                tc = Math.max(0, lo - CAM.MARGIN * H / len);
            }
        }
        cfWl = Math.max(t, fl0); cfR = Math.max(ts, fl0);
        cfW = cfWl; cfC = Math.max(tc, fl0);      // rocks are soft: the jam / up-and-over searches and the containment compare walls only
        return Math.min(cfW, cfC);
    }
    // smoothing: pull-in is instant (the smoother follows faster so the lens never lags through the wall), the boom grows back at CAM.EASE_OUT H/s. Returns the fraction to apply to (want - head).
    var camTc = 1, pBoostC = 0, camTr = 1;
    function camClip(dt, head, want, up, H) {
        var len = head.distanceTo(want), t = camFreeT(head, want, up, H), tw, tcn = cfC, rs;
        if (len < 1e-9) return 1;
        // Rule: a CUT (a solid, wall, rock or the ground between head and lens) is hard every frame, never eased or spread; only the RELEASE (boom lengthening, way clear) is eased.
        rs = CAM.ROCK_RATE * H * dt / len; camTr += Math.max(-rs, Math.min(rs, cfR - camTr)); tw = Math.min(cfWl, Math.max(camTr, CAM.MIN * H / len)); cfW = tw;
        if (tw < camT) { camT = tw; camSnap = true; }      // hard cut: the lens is on the LOS clamp this frame, and follows it without the yaw smoother's lag
        else { camT = Math.min(tw, camT + CAM.EASE_OUT * H * dt / len); camSnap = false; }
        // B1: containment shrinks the boom at <= CONTAIN_RATE H/s (monotone, no pop when the head steps under a roof), grows back at EASE_OUT like a wall pull-in
        if (tcn < camTc) { camTc = Math.max(tcn, camTc - CAM.CONTAIN_RATE * H * dt / len); camSnap = true; } else camTc = Math.min(tcn, camTc + CAM.EASE_OUT * H * dt / len);
        return Math.min(camT, camTc);
    }
    // roof / ceiling above the head? three vertical probes, >= 2 hits, debounced; indK is the 0..1 smoothed blend (CAM.INDOOR_EASE s)
    function indoorTick(dt, up, hr, H) {
        var k, hits = 0, step;
        indProbeT -= dt;
        var hiAir = hum.air && hr - hum.gr > JET.ROOF_FREEZE * H;      // flying over / above a roof: no indoor toggling (hysteresis)
        if (hiAir) { indRaw = false; indAgree = 0; indTgt = 0; }
        if (indProbeT <= 0) {
            indProbeT = 0.1;
            ceilH = 99;
            for (k = 0; k < CAM.ROOF_PROBES.length; k++) { kP.copy(up).multiplyScalar(hr + CAM.ROOF_PROBES[k] * H); if (probeHit(kP, up, H)) { hits++; if (ceilH === 99) ceilH = CAM.ROOF_PROBES[k]; } }
            indRaw = hits >= 2; if (!indRaw) ceilH = 99;
        }
        if (hiAir) { /* held off */ } else if (indRaw !== (indTgt > 0.5)) { indAgree += dt; if (indAgree >= (indRaw ? CAM.ROOF_ON : CAM.ROOF_OFF)) { indTgt = indRaw ? 1 : 0; indAgree = 0; } } else indAgree = 0;
        step = dt / CAM.INDOOR_EASE; indK += indTgt > indK ? Math.min(step, indTgt - indK) : -Math.min(step, indK - indTgt);
        return indK * indK * (3 - 2 * indK);
    }
    // seat: a Burger House stool / booth. SEAT.req is set by ship-world.js; pose is frozen at the seat, any move key (pressed fresh) or SEAT.leave stands up where you sat down from.
    function seatTick(dt) {
        var mv = !S.cmdOpen && !!(S.keys.KeyW || S.keys.KeyA || S.keys.KeyS || S.keys.KeyD || S.keys.Space || S.keys.Escape);
        if (SEAT.req) { if (!SEAT.on) { SEAT.on = true; SEAT.armed = false; SEAT.stand = hum.pos.toArray(); } SEAT.pos = SEAT.req.pos; SEAT.face = SEAT.req.face; SEAT.req = null; hum.air = false; hum.vv = 0; gv = 0; }
        if (!SEAT.on) { if (SEAT.k > 0) SEAT.k = Math.max(0, SEAT.k - dt * 4); return false; }
        if (!mv) SEAT.armed = true;
        if (SEAT.leave || (SEAT.armed && mv)) {
            SEAT.on = false; SEAT.leave = false; hum.pos.fromArray(SEAT.stand); hum.hr = hum.gr = hum.vh = hum.pos.length(); hum.air = false; hum.vv = 0; return false;
        }
        SEAT.k = Math.min(1, SEAT.k + dt * 4);
        return true;
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('wheel', function (e) {
        if (S.cmdOpen || typeof document === 'undefined' || !document.pointerLockElement) return;
        camZoom = clamp(camZoom + clamp(e.deltaY, -120, 120) * CAM.WHEEL_K, CAM.ZOOM_MIN, CAM.ZOOM_MAX);
    }, { passive: true });
    function vTo(tgt, step) { var d = tgt - hum.vv; hum.vv += d > step ? step : d < -step ? -step : d; }
    function footStep(dt, c, qM) {
        var H = hOf(S.L), o = hum.obj, up = hum.up, i, k;
        if (S.cmdOpen) { S.mdx = S.mdy = 0; }
        up.copy(hum.pos).normalize();
        var air0 = hum.air, vv0 = hum.vv;
        if (fl.cr > 0) fl.cr = Math.max(0, fl.cr - dt * 3.2);
        // look
        if (S.mdx !== 0) hum.hf.applyAxisAngle(up, -S.mdx * MOUSE_SENS * 1.3);
        hum.pitch = clamp(hum.pitch + S.mdy * MOUSE_SENS * 1.3, -0.3, 1.4);
        S.mdx = S.mdy = 0;
        hum.hf.addScaledVector(up, -hum.hf.dot(up));
        if (hum.hf.lengthSq() < 1e-8) hum.hf.crossVectors(up, X);
        hum.hf.normalize();
        gA.crossVectors(hum.hf, up);                                  // right
        var fw = S.cmdOpen ? 0 : ((S.keys.KeyW ? 1 : 0) - (S.keys.KeyS ? 1 : 0)), sd = S.cmdOpen ? 0 : ((S.keys.KeyD ? 1 : 0) - (S.keys.KeyA ? 1 : 0));
        gB.set(0, 0, 0).addScaledVector(hum.hf, fw).addScaledVector(gA, sd);
        var ml = gB.length(), moving = ml > 0.01, run = moving && !!(S.keys.ShiftLeft || S.keys.ShiftRight);
        if (moving) gB.divideScalar(ml);
        var sat = seatTick(dt);      // Burger House seat: frozen pose, no walking, no jumping
        if (sat) { moving = false; run = false; }
        var wantJump = !sat && !S.cmdOpen && !!S.keys.Space;
        if (hum.air) hum.airT = (hum.airT || 0) + dt; else hum.airT = 0;
        hum.moving = moving; hum.running = run;
        ftOld.copy(hum.face);
        if (moving) hum.face.lerp(gB, damp(8.3, dt));      // the body turns toward the velocity with a ~0.12 s lag
        ftX.crossVectors(ftOld, hum.face); ftTurn = dt > 0 ? Math.atan2(ftX.dot(up), ftOld.dot(hum.face)) / dt : 0;
        // jump (once per press)
        if (!hum.air && wantJump && !S.jumpHeld) { hum.air = true; hum.vv = G_JUMP * H * S.fxJump; aPlay('jump', { vel: 0.6 }); }
        S.jumpHeld = wantJump;
        // jetpack input model (ship-styles.js jetStep): hold >= 0.18 s in the air = jet, Shift = dive
        var jsm = S.jsm || (S.jsm = mkJetSM()), jt = jetStep(jsm, dt, wantJump, hum.air, !!(S.keys.ShiftLeft || S.keys.ShiftRight) && !S.cmdOpen);
        S.jetT = jt.t;
        var dive = jt.dive;
        var jet = jt.jet;
        // substepped capsule motion in the local frame
        var spd = (jet ? G_RUN * (1 + 0.12 * R27.su.jetpack) : (run ? G_RUN * (1 + 0.1 * R27.su.sprint) : G_WALK)) * H * S.fxSpeed, nSub = 1;
        {          // explicit accel / friction / turnaround, then keep walking in the old direction while the speed coasts down
            spd = pilotRamp(dt, up, moving, gB, spd, G_WALK * H * S.fxSpeed);
            if (spd > 0.02 * G_WALK * H * S.fxSpeed) { if (!moving || gdir.dot(gB) < 0.999) gB.copy(gdir); moving = true; } else { moving = false; spd = 0; }
            hum.moving = moving;
        }
        if (moving) nSub = Math.max(nSub, Math.ceil(spd * dt / (FOOT_SUB * H)));
        if (hum.air) nSub = Math.max(nSub, Math.ceil(Math.abs(hum.vv) * dt / (0.25 * H)));
        nSub = Math.min(16, nSub);
        var h = dt / nSub, dir = fsD.copy(hum.pos).normalize(), hr = hum.hr, supNow = footFloor(dir, H, hr), opN = objBegin(), wallHit = false, wallSl = false, wSx = 0, wSz = 0, wallNow = false, wRiseH = 0;
        if (sat) { dir.set(SEAT.pos[0], SEAT.pos[1], SEAT.pos[2]); hr = dir.length(); dir.normalize(); supNow = hr; nSub = 0; hum.air = false; hum.vv = 0;      // seated: pinned to the seat, no substeps
            hum.face.set(SEAT.face[0], SEAT.face[1], SEAT.face[2]); }
        for (k = 0; k < nSub; k++) {
            if (moving) {
                var step = spd * h;
                for (i = 0; i < 5; i++) {                              // the wanted direction, then slide around a wall / cliff
                    fsT.copy(gB); if (FOOT_SLIDE_A[i] !== 0) fsT.applyAxisAngle(dir, FOOT_SLIDE_A[i]);
                    var st = step * FOOT_SLIDE_K[i];
                    fsC.copy(dir).addScaledVector(fsT, st / hr).normalize();
                    var supC = footFloor(fsC, H, hr), rise = supC - supNow;
                    if (hum.air ? supC <= hr + 0.05 * H : rise <= st + 0.05 * H) {
                        if (wallNow && i > 0) { wallSl = true; wSx = fsT.dot(gA); wSz = -fsT.dot(hum.hf); }      // Q06: first free slide direction = the wall's tangent
                        dir.copy(fsC); supNow = supC; wallNow = false;
                        break;
                    }
                    if (i === 0) { wallNow = rise > WALL_TAN * st; if (wallNow) { wallHit = true; wallSl = false; wRiseH = rise / H; } }      // Q06: only a wall steeper than WALL_DEG counts, whether or not a slide then succeeds
                }
            }
            if (opN && (moving || hum.air)) {                      // rev 29: store / burger-house walls, shelves and the ship hull are solid for the capsule
                fsT.copy(dir).multiplyScalar(hr);
                var __pu = objPush(fsT, H);
                if (__pu) {
                    var nl = fsT.length(); dir.copy(fsT).divideScalar(nl || 1); supNow = footFloor(dir, H, hr);
                    if (hum.air && nl < hr) { hr = nl; hum.vv = Math.min(hum.vv, 0); }
                    else if (hum.air && (jet || hum.jetRel || hum.onBox || nl - supNow >= 1.5 * H) && nl > hr + 0.002 * H && hum.vv <= 0 && nl - hr <= Math.abs(hum.vv) * h + 0.06 * H) { hr = nl; hum.vv = 0; hum.onBox = true; }      // only while jetting: a plain fall/teleport inside a hut still sinks through furniture to the floor rect (g22/g28)      // B-A19: pushed UP out of a roof / shelf top while falling = rest on it (was discarded: the capsule sank through every box top). hum.air stays set, Space still burns from there
                }
            }
            if (!hum.air) hum.onBox = false;
            if (hum.air) {
                if (jet) { hum.jetRel = true; vTo(JET.VMAX * H, (JET.VMAX / JET.RAMP) * H * h); if (hum.vv > JET.VMAX * H) hum.vv = JET.VMAX * H; if (hr > supNow + 400 * H) hum.vv = Math.min(hum.vv, 0); }
                else if (dive) hum.vv = Math.max(-JET.DIVE_CAP * H, hum.vv - JET.DIVE_G * G_GRAV * H * h);
                else if (hum.jetRel && hum.vv > 0) { hum.vv = Math.max(0, hum.vv - JET.BRAKE * H * h); if (hum.vv === 0) hum.jetRel = false; }      // B-A19: Space released after a burn = the climb is cut in ~0.1 s, then plain gravity (no 1.8 s float-up)
                else hum.vv -= (hum.vv > 0 ? G_GRAV_UP : G_GRAV) * H * h;
                hr += hum.vv * h;
                if (hr <= supNow) { hr = supNow; hum.vv = 0; hum.air = false; hum.jetRel = false; }
            } else if (hr - supNow > 0.6 * H) { hum.air = true; hum.vv = 0; }
            else hr = supNow;
        }
        hum.wallT += dt;                                                // Q06: seconds since the last wall contact (styles read c.wallNormal inside 0.12 s)
        if (wallHit && moving) {
            hum.wallT = 0; hum.wallH = wRiseH; hum.wallX = -(gB.dot(gA)); hum.wallZ = gB.dot(hum.hf);
            if (wallSl) { if (wallNormal2(gB.dot(gA), -gB.dot(hum.hf), wSx, wSz, wallO)) { hum.wallX = wallO.x; hum.wallZ = wallO.z; } }
        }
        // 2026-10-14: ground-contact cues. Landing edge = footLand (impact from the fall speed) + a crouch above a hard drop; steps on a walk / run cadence.
        var landImp = -1;
        if (air0 && !hum.air) { landImp = clamp(-Math.min(vv0, hum.vv) / (18 * H), 0, 1); aPlay('footLand', { vel: 0.3 + 0.7 * landImp }); if (landImp > 0.35) fl.cr = Math.max(fl.cr, landImp); camDip = Math.max(camDip, (0.05 + 0.3 * landImp) * H); stepPh = 0.6; }
        else if (!hum.air && moving) { stepPh += dt * 2.4 * clamp(spd / (G_WALK * H), 0.5, 1.8); if (stepPh >= 1) { stepPh -= 1; aPlay('step', { level: run ? 1 : 0, vel: run ? 0.6 : 0.45 }); } }
        else if (!hum.air) stepPh = 0.6;      // the wall normal in the tangent frame (x right, z back) = against the wanted direction
        if (R27.windOn && moving && !(S.ps.inSite && S.ps.inSite(dir.x, dir.y, dir.z))) { var wd = footWind(dir, dt, hr, H, supNow); if (wd) { dir.copy(fsC2); supNow = wd; if (!hum.air) hr = supNow; } }
        hum.gr = supNow; hum.hr = hr;
        hum.pos.copy(dir).multiplyScalar(hr);                           // written once
        up.copy(dir);
        // visual height: eases toward the physical one (hides the sub-height snaps of a patch re-centre), never below the ground
        if (!(hum.vh > 0)) hum.vh = hr;
        var ea, rr;
        if (Math.abs(hum.vh - hr) > 1.5 * H && !hum.air) hum.vh = hr;      // teleported / dropped a long way: no easing
        else {
            ea = damp(JET.VH_EASE, dt); rr = hr - (hum.hrP > 0 ? hum.hrP : hr); rr = rr > 0.06 * H ? 0 : rr < -0.06 * H ? 0 : rr;      // W4d: a ramp (slope, stairs) is followed with the lag cancelled (the plain ease left the drawn feet 0.04-0.07 H above a downhill and under an uphill); a step bigger than 0.06 H per frame is eased as before
            hum.rrS = (hum.rrS || 0) + (rr - (hum.rrS || 0)) * 0.2; if (hum.air || Math.abs(hum.rrS) < 1e-6) hum.rrS = hum.air ? 0 : hum.rrS;      // the ramp rate is low-passed so floor jitter is not amplified by the lag cancel
            hum.vh += (hr + (hum.air ? 0 : clamp(hum.rrS * (1 - ea) / ea, -0.08 * H, 0.08 * H)) - hum.vh) * ea;      // same time-constant on ground and in air
            if (hum.vh > hr + JET.VH_LAG * H) hum.vh = hr + JET.VH_LAG * H; else if (hum.vh < hr - JET.VH_LAG * H) hum.vh = hr - JET.VH_LAG * H;
            if (hum.vh < hr - 0.015 * H) hum.vh = hr - 0.015 * H;
            if (!hum.air && hum.vh > hr + 0.02 * H) hum.vh = hr + 0.02 * H;      // W6: on the ground the drawn feet never float more than 0.02 H over the mesh (the ramp look-ahead left 0.03 H on a crest after a steep face)
        }
        hum.hrP = hr;
        fsT.copy(up).multiplyScalar(hum.vh);
        hum.w.copy(fsT).applyQuaternion(qM).add(c);
        hum.face.addScaledVector(up, -hum.face.dot(up)); if (hum.face.lengthSq() < 1e-8) hum.face.copy(hum.hf); hum.face.normalize();
        gA.copy(hum.face).applyQuaternion(qM);                         // world forward
        gB.copy(up).applyQuaternion(qM);                               // world up
        upW.copy(gB);
        gC.crossVectors(gA, gB); gD.copy(gA).negate();
        mM.makeBasis(gC, gB, gD);
        o.group.quaternion.setFromRotationMatrix(mM);
        o.group.position.copy(hum.w); o.group.scale.set(H, H * (1 - 0.22 * fl.cr), H);      // seated: ship-human.js 'sit' pose (no squash); camera drop below stays
        if (o.setPose) { if (SEAT.on) o.setPose('sit'); else if (o.pose === 'sit') o.setPose(''); }
        { o.group.userData.groundAt = groundAtFoot; o.update(dt, { moving: moving, running: run || jet, airborne: hum.air, speed: moving ? (run || jet ? 1 : 0.5) : 0, cad: moving ? clamp(spd / (G_RUN * H), 0.3, 1.2) : 0, vH: moving ? spd / H : 0, dist: moving && !hum.air ? spd * dt / H : 0, turn: ftTurn, look: lookFeed(dt, H, up), facing: 0, jet: S.jetLvl, scan: S.scanT > 0 ? Math.min(1, S.scanT / 1.2) : 0 }); }
        jetFx(dt, jet, H, qM, c, dir, supNow, hr);
        if (landImp > 0.35) S.fx.impact(hum.w, 0xc8b89a, 0.6 + landImp);
        // camera: CAM.BOOM (3.2) H back, wheel-zoomable 2-5 H, pitched, right-shoulder; it follows the SMOOTHED position (hum.w), not the raw step. Under a roof (indoor mode) the boom shortens to 1.6 H, the lens drops,
        // the FOV widens 10 degrees. A wall / roof between the head and the lens pulls it in instantly (probes along the boom against the structure solids), it eases back out at 6 H/s. Never under the floor.
        var ik = indoorTick(dt, up, hum.hr, H), seatK = SEAT.k;
        camDip *= Math.exp(-9 * dt); if (camDip < 1e-6) camDip = 0;
        var pOut = Math.max(hum.pitch, -0.3), pIn = Math.max(Math.asin(clamp((CAM.INDOOR_LENS - CAM.INDOOR_HEAD) / CAM.INDOOR_BOOM, -1, 1)), hum.pitch * CAM.INDOOR_PITCH), pch = pOut + (pIn - pOut) * ik, boom = (camZoom + (CAM.INDOOR_BOOM - camZoom) * ik) * 1, headH = (CAM.HEAD + (CAM.INDOOR_HEAD - CAM.HEAD) * ik) * (1 - 0.28 * seatK) * H - camDip, shl = (CAM.SHOULDER + (CAM.INDOOR_SIDE - CAM.SHOULDER) * ik) * H;      // B4: indoors the pitch floor puts the lens INDOOR_LENS H over the floor, the player 0.4 H off the view axis
        if (ik > 0 && ceilH < 90) {      // B-A16: under a roof the lens stays CEIL_GAP H under it: cap the pitch so head + boom * sin(pitch) <= ceiling - gap (blended in with ik, never below the floor pitch)
            var sinMax = (ceilH - CAM.CEIL_GAP - headH / H - (hum.vh - hum.hr) / H) / Math.max(0.1, boom), pMax = Math.asin(clamp(sinMax, -1, 1));
            pch = Math.min(pch, Math.max(CAM.INDOOR_PITCH_MIN * 0.5, pMax * ik + pch * (1 - ik)));
        }
        kD.copy(hum.hf).negate().multiplyScalar(Math.cos(pch)).addScaledVector(up, Math.sin(pch));          // planet-local boom direction
        kR.crossVectors(hum.hf, up);                                                                          // planet-local right
        kH.copy(up).multiplyScalar(hum.vh + headH);                                                           // planet-local head
        kW.copy(kH).addScaledVector(kD, boom * H).addScaledVector(kR, shl);                                   // planet-local wanted lens
        var lifted = liftLocal(kW, H), ct, c0, aimL, slideD = 0;                                                                // floor + 0.4 H (and the plate top) first, then the line of sight head -> lens
        var tms = typeof performance !== 'undefined' ? performance.now() : 0;
        rocksTick(dt, kH, H); contStart(kH, H);
        camFreeT(kH, kW, up, H); c0 = cfW * kH.distanceTo(kW);      // B1: the jam test uses the wall-free part only (containment shortens the boom smoothly, it never triggers the instant up-and-over swing)
        if (c0 < CAM.COLLAPSE * H) {      // B-A16: the straight-back boom is jammed (wall / shelf / rock / slope behind): try swinging the lens up and over (pitch + 0.4 / 0.8 / 1.2), keep the longest free boom that beats the jam by >= 0.4 H
            var bestC = c0 + 0.4 * H, pa, ci, cc, bp = -1, pcap = ceilH < 90 && ik > 0 ? Math.asin(clamp((ceilH - CAM.CEIL_GAP - headH / H - (hum.vh - hum.hr) / H) / Math.max(0.1, boom), -1, 1)) : 1.45;
            for (ci = 1; ci <= 3; ci++) {
                pa = Math.min(pch + 0.4 * ci, Math.max(pch, pcap), 1.45); if (pa <= pch + 0.05) break;
                kD.copy(hum.hf).negate().multiplyScalar(Math.cos(pa)).addScaledVector(up, Math.sin(pa));
                kQ.copy(kH).addScaledVector(kD, boom * H).addScaledVector(kR, shl); liftLocal(kQ, H);
                camFreeT(kH, kQ, up, H); cc = cfW * kH.distanceTo(kQ);
                if (cc > bestC) { bestC = cc; bp = pa; }
            }
            if (bp >= 0) { pch = bp; kD.copy(hum.hf).negate().multiplyScalar(Math.cos(pch)).addScaledVector(up, Math.sin(pch)); kW.copy(kH).addScaledVector(kD, boom * H).addScaledVector(kR, shl); lifted = liftLocal(kW, H) || lifted; }
        }
        // B1: containment-only jam (the straight-back boom would leave the room, no wall in the way): swing the lens up (pitch + 0.4 / 0.8 / 1.2) toward the longest contained boom, EASED (CAM.SWING_UP / SWING_DOWN rad/s,
        // state pBoostC) so a doorway never pops the view; the shortening in camClip still guarantees the lens stays inside while the swing catches up
        var tgtB = 0, pcapC = ceilH < 90 && ik > 0 ? Math.asin(clamp((ceilH - CAM.CEIL_GAP - headH / H - (hum.vh - hum.hr) / H) / Math.max(0.1, boom), -1, 1)) : 1.45;
        if (contIns >= 0) {
            camFreeT(kH, kW, up, H); var cb0 = Math.min(cfW, cfC) * kH.distanceTo(kW);
            if (cfC < cfW && cb0 < CAM.COLLAPSE * H) {
                var bestB = cb0 + 0.4 * H, pb, cj, cq;
                for (cj = 1; cj <= 3; cj++) {
                    pb = Math.min(pch + 0.4 * cj, Math.max(pch, pcapC), 1.45); if (pb <= pch + 0.05) break;
                    kD.copy(hum.hf).negate().multiplyScalar(Math.cos(pb)).addScaledVector(up, Math.sin(pb));
                    kQ.copy(kH).addScaledVector(kD, boom * H).addScaledVector(kR, shl); liftLocal(kQ, H);
                    camFreeT(kH, kQ, up, H); cq = Math.min(cfW, cfC) * kH.distanceTo(kQ);
                    if (cq > bestB) { bestB = cq; tgtB = pb - pch; }
                }
            }
        }
        pBoostC += clamp(tgtB - pBoostC, -CAM.SWING_DOWN * dt, CAM.SWING_UP * dt);
        if (pBoostC > 1e-4) { pch += pBoostC; kD.copy(hum.hf).negate().multiplyScalar(Math.cos(pch)).addScaledVector(up, Math.sin(pch)); kW.copy(kH).addScaledVector(kD, boom * H).addScaledVector(kR, shl); lifted = liftLocal(kW, H) || lifted; }
        ct = camClip(dt, kH, kW, up, H);
        if (tms) { CAMDBG.ms += performance.now() - tms; CAMDBG.msN++; }
        { var bh = kH.distanceTo(kW) * ct < CAM.BODY_HIDE * H && !SEAT.on; if (o.group.visible === bh && (bh || hidBody)) { o.group.visible = !bh; hidBody = bh; } }
        CAMDBG.ik = ik; CAMDBG.boom = boom; CAMDBG.ceilH = ceilH; CAMDBG.cIns = contIns / H; CAMDBG.cPad = contPad / H; CAMDBG.tW = cfW; CAMDBG.tC = cfC;
        if (!CAMDBG.head) { CAMDBG.head = new THREE.Vector3(); CAMDBG.lens = new THREE.Vector3(); }
        CAMDBG.head.copy(kH); CAMDBG.lens.copy(kW).sub(kH).multiplyScalar(ct).add(kH); CAMDBG.t = ct; CAMDBG.lifted = lifted;
        gE.copy(kR).applyQuaternion(qM);                                                                      // world right
        gC.copy(gB).multiplyScalar(headH).add(hum.w);                                                         // focus (head), dips a little on landing / sitting
        kQ2.copy(kW).sub(kH).multiplyScalar(ct).add(kH); kT1.copy(kQ2); var slid = rkN && rockSlide(kH, kQ2, H); if (hullSwing(kH, kQ2, up, H, dt) || hullSlide(kH, kQ2, H)) slid = true; slideD = slid ? kT1.distanceTo(kQ2) : 0; if (slid) { CAMDBG.rockHit++; liftLocal(kQ2, H); camSnap = true; }
        gD.copy(kQ2).sub(kH).applyQuaternion(qM).add(gC);                                   // the free part of the (floor-lifted) wanted lens
        S.fovAdd = CAM.INDOOR_FOV * ik;                                                                       // degrees (ship.js adds it to the foot FOV)
        vTmp.subVectors(gD, c);
        var cr = vTmp.length();
        gQi.copy(qM).invert(); fsT.copy(vTmp).applyQuaternion(gQi);
        if (liftLocal(fsT, H)) { gD.copy(fsT).applyQuaternion(qM).add(c); camSnap = true; }                        // belt and braces after the head -> lens interpolation (curvature)
        if (lifted) camSnap = true;
        NEAR_FADE.value = CAM.FADE_R * H;                                                                     // structure surfaces within 1.2 H of the lens dissolve (ship-look softMat)
        gE.multiplyScalar(shl).add(gC);
        // aim: the line lens -> shoulder point alone swings the view sideways whenever the lens is slid off the boom axis (hull) or the boom is cut to a stub (a 0.1 H stub aims at the 0.4 H shoulder offset: 70 deg of yaw).
        // The aim is the lens -> head direction (weight = how long that line is, full at AIM_FULL H) added to the boom axis reversed (always full): a cut boom looks along the facing, a slid lens splits the difference with the player.
        gT.copy(gE).sub(gD); aimL = gT.length(); var wv = Math.min(1, aimL / (CAM.AIM_FULL * H)), wA = Math.max(1 - wv, Math.min(1, slideD / (0.3 * H)));
        if (wA > 1e-3 && aimL > 1e-9) { gT.multiplyScalar(wv / aimL).addScaledVector(gAx.copy(hum.hf).negate().multiplyScalar(Math.cos(pch)).addScaledVector(up, Math.sin(pch)).applyQuaternion(qM).negate(), wA * CAM.AIM_AXIS); gT.normalize().multiplyScalar(Math.max(aimL, 0.5 * H)).add(gD); mM.lookAt(gD, gT, gB); }
        else mM.lookAt(gD, gE, gB);
        gQ.setFromRotationMatrix(mM);
        groundCam(dt, gC, gD, gQ, camSnap ? 400 : 20);      // pull-in / floor lift is instant; yaw follow 20 (was 16)
        return gC;
    }
    return { footStep: footStep };
}
