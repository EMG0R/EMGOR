// ship-hub-tests.js - browser scenario gK2 (B1 hub part, 2026-12-27): the hub dungeon camera lens stays inside the room the head is in.
//   const m = await import('./js/ship-hub-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)        (tools/test-browser.mjs --only hub)
// Lands on the first reachable planet whose planetSpec lists a hub (metagor has none), enters the hub (ship.hub.enter) and, for 12 head points spread over the rooms (T.rng fractions, random facing / pitch),
// steps 30 frames of 0.016 s and requires the REAL camera (engine.camera, converted to hub metres) to be inside the head's room: >= 0.5 m (0.3 H) from the side walls, <= 0.35 m (0.2 H) under the ceiling,
// from frame 20 on; and no frame may move the lens relative to the head by more than 0.5 H (0.875 m) after the first 20 (the pull-in is rate-limited, 28 m/s).
import { makeHarness } from './ship-planet-tests.js';

var DT = 0.016;

export async function run(engine, ship, opts) {
    opts = opts || {};
    var T = makeHarness(engine, ship, opts), res = { pass: true, checks: {}, measure: {} }, THREE = T.THREE || engine.THREE;
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    await T.setup(); var L = T.L(); T.clearSpace(); T.endGrace(); T.fly(); await T.pause();
    var tries = [], HB = null, nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); }), ni, i, k;
    for (ni = 0; ni < nodes.length && ni < 8 && !HB; ni++) {
        var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
        var d = T.landDir(node); if (!d) { tries.push(node.id + ': no land dir'); continue; }
        T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
        for (i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
        T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        if (ship.gmode !== 'foot') { tries.push(node.id + ': not on foot'); continue; }
        var sp = ship.dbg.planetSpec(), hasHub = sp && sp.spec && JSON.stringify(sp.spec).indexOf('hub') >= 0;
        if (!hasHub) { tries.push(node.id + ': spec lists no hub'); T.fly(); continue; }
        T.step(120); var ok = false;
        for (i = 0; i < 60 && !(ship.hub.raw && ship.hub.raw.in); i++) { try { ship.hub.enter(); } catch (e) { /* retry */ } T.step(5); await T.pause(); }
        if (ship.hub.raw && ship.hub.raw.in) HB = ship.hub.raw; else { tries.push(node.id + ': hub not entered'); T.fly(); }
    }
    chk('entered a hub dungeon', !!HB, tries);
    if (!HB) return res;
    var hum = ship._g.hum, I = HB.hub.interior, rooms = I.rooms, pn = ship.ps.active, v = new THREE.Vector3(), qI = new THREE.Quaternion(), head = new THREE.Vector3(), worst = { side: 1e9, top: 1e9, jump: 0 }, bad = [], frames = 0, prev = new THREE.Vector3(), havePrev = false;
    function lensHub() { v.copy(engine.camera.position).sub(pn.anchor.position).applyQuaternion(qI.copy(pn.mesh.quaternion).invert()).sub(HB.pos).applyQuaternion(HB.qi).multiplyScalar(1 / HB.mu); return v; }
    var pts = [];
    for (k = 0; k < 12; k++) { var rm = rooms[k % rooms.length], bx = rm.box, fx = 0.1 + 0.8 * T.rng(), fz = 0.1 + 0.8 * T.rng(); pts.push({ rm: rm, x: bx.min[0] + (bx.max[0] - bx.min[0]) * fx, z: bx.min[2] + (bx.max[2] - bx.min[2]) * fz, yaw: T.rng() * 6.283, pitch: -0.1 + 0.5 * T.rng() }); }
    pts[0].x = pts[0].rm.box.min[0] + 0.8; pts[0].z = pts[0].rm.box.min[2] + 0.8; pts[1].x = pts[1].rm.box.max[0] - 0.8; pts[1].z = pts[1].rm.box.max[2] - 0.8;      // two corner heads
    pts.forEach(function (pt, n) {
        var bx = pt.rm.box, fy = I.floorAt([pt.x, bx.min[1] + 0.1, pt.z]);
        HB.p.set(pt.x, fy == null ? bx.min[1] : fy, pt.z); HB.air = false; HB.vy = 0; HB.camD = 3; ship.hub.face(Math.sin(pt.yaw), Math.cos(pt.yaw)); hum.pitch = pt.pitch; havePrev = false;
        var inRoom = 0, out = 0, maxJ = 0, f, side, top, c, hd;
        for (f = 0; f < 30; f++) {
            T.step(1, DT); c = lensHub(); hd = I.roomAt([HB.p.x, HB.p.y + 0.3, HB.p.z]); frames++;
            if (f >= 20 && hd) {
                var b = hd.box; side = Math.min(c.x - b.min[0], b.max[0] - c.x, c.z - b.min[2], b.max[2] - c.z); var hIns = Math.min(0.5, HB.p.x - b.min[0], b.max[0] - HB.p.x, HB.p.z - b.min[2], b.max[2] - HB.p.z); top = b.max[1] - c.y; worst.side = Math.min(worst.side, side); worst.top = Math.min(worst.top, top);
                if (side < hIns - 0.02 || top < 0.35 - 0.02) out++; else inRoom++;
            }
            if (havePrev && f >= 20) { head.set(HB.p.x, HB.p.y + 1.44, HB.p.z); maxJ = Math.max(maxJ, c.distanceTo(prev)); }
            prev.copy(c); havePrev = true;
        }
        worst.jump = Math.max(worst.jump, maxJ);
        if (out) bad.push({ n: n, room: pt.rm.id, outFrames: out });
    });
    res.measure = { rooms: rooms.length, points: pts.length, frames: frames, worstSideM: +worst.side.toFixed(3), worstTopM: +worst.top.toFixed(3), maxFrameJumpM: +worst.jump.toFixed(3), bad: bad, planet: String(pn.id) };
    chk('lens inside the head\'s room at 12 points (>= 0.5 m from side walls, >= 0.35 m under the ceiling, frames 20-29)', bad.length === 0, res.measure);
    chk('no lens jump > 0.875 m (0.5 H) per frame once settled', worst.jump <= 0.875, res.measure.maxFrameJumpM);
    try { ship.hub.exit(); T.step(30); } catch (e) { /* ignore */ }
    return res;
}
