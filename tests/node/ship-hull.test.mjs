// W3-H A4: the plush hulls keep the old sizes (bbox within 5 %, same lowest point, same thrusters / muzzles) and never exceed the old triangle counts.
// Needs real three (npm i three@0.160.0 --no-save, or NMG_THREE_DIR); skipped on the stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadThree } from './_three-env.mjs';

const { THREE, real } = await loadThree();
const skip = real ? false : 'real three not available';
// measured on the pre-W3-H hulls (2026-12-27): bounding box half sizes, lowest y, triangle counts hi / low
const OLD = {
  hauler: { x: 0.6223, y0: -0.3039, y1: 0.2966, z0: -0.5131, z1: 0.5033, hi: 3594, lo: 472 },
  fighter: { x: 0.3708, y0: -0.1434, y1: 0.1434, z0: -0.5, z1: 0.5, hi: 1734, lo: 424 },
  explorer: { x: 0.3761, y0: -0.3157, y1: 0.3157, z0: -0.5, z1: 0.5, hi: 1792, lo: 494 },
};
const hull = real ? await import('../../js/ship-hull.js') : null;

for (const kind of ['hauler', 'fighter', 'explorer']) {
  test(`hull ${kind}: bbox within 5 %, lowest point kept, tris <= old`, { skip }, () => {
    const o = OLD[kind], g = hull.buildHull(THREE, { kind }), b = new THREE.Box3().setFromObject(g);
    const wx = (b.max.x - b.min.x) / (2 * o.x), hy = (b.max.y - b.min.y) / (o.y1 - o.y0), lz = (b.max.z - b.min.z) / (o.z1 - o.z0);
    assert.ok(Math.abs(wx - 1) <= 0.05, `width ratio ${wx}`);
    assert.ok(Math.abs(hy - 1) <= 0.05, `height ratio ${hy}`);
    assert.ok(Math.abs(lz - 1) <= 0.05, `length ratio ${lz}`);
    assert.ok(Math.abs(b.min.y - o.y0) <= 0.01 * Math.abs(o.y1 - o.y0) + 0.004, `lowest y ${b.min.y} vs ${o.y0}`);      // ship.js hullDrop reads this
    assert.ok(g.userData.triangles <= o.hi, `hi tris ${g.userData.triangles} > ${o.hi}`);
    const lo = hull.buildHull(THREE, { kind, lod: 'low' });
    assert.ok(lo.userData.triangles <= o.lo, `low tris ${lo.userData.triangles} > ${o.lo}`);
    assert.ok(g.lo && g.lo.userData.triangles === lo.userData.triangles, 'lazy .lo twin');
    assert.ok(g.userData.thrusters.length >= 2 && g.userData.gunMuzzles.length >= 2);
  });
}
test('hull hauler: upgrades + mods build, thrusters grow with the engine tier, signature unchanged', { skip }, () => {
  const opts = { kind: 'hauler', upgrades: { engine: 3, shield: 3, cargo: 3, jetpack: 3 }, mods: { scope: true, coil: true, chamber: true } };
  const g = hull.buildHull(THREE, opts), plain = hull.buildHull(THREE, { kind: 'hauler' });
  assert.equal(g.userData.thrusters.length, plain.userData.thrusters.length + 6);
  assert.ok(g.userData.triangles > plain.userData.triangles);
  assert.equal(hull.hullSignature(opts), 'hauler|e3s3c3j3|SCH');
  const b = new THREE.Box3().setFromObject(g);
  assert.ok(b.max.z < 0.7 && b.max.x < 0.7);
});
test('hull colours: livery + panel vertices are the magenta family ship.js tintGhost repaints; the accent is not', { skip }, () => {
  const g = hull.buildHull(THREE, { kind: 'hauler' });
  let tint = 0, keep = 0;
  g.traverse((o) => {
    if (!o.isMesh) return; const c = o.geometry.attributes.color;
    for (let i = 0; i < c.count; i++) { const r = c.getX(i), gg = c.getY(i), b = c.getZ(i); if (gg < 0.6 * Math.min(r, b) && b > 0.5 * r && r > 0.5 * b) tint++; else keep++; }
  });
  assert.ok(tint > keep * 0.5, `tinted ${tint} kept ${keep}`);
  assert.ok(keep > 0);
});
