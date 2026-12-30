// W3-H A4: the plush hulls keep the old sizes (bbox within 5 %, same lowest point, same thrusters / muzzles) and never exceed the old triangle counts.
// Needs real three (npm i three@0.160.0 --no-save, or NMG_THREE_DIR); skipped on the stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadThree } from './_three-env.mjs';

const { THREE, real } = await loadThree();
const skip = real ? false : 'real three not available';
// bbox half sizes + lowest y from the pre-W3-H hulls (2026-12-27); triangle caps = the W4c-H hulls (D1 2026-12-30 must not exceed them)
const OLD = {
  hauler: { x: 0.6223, y0: -0.3039, y1: 0.2966, z0: -0.5131, z1: 0.5033, hi: 3176, lo: 464 },
  fighter: { x: 0.3708, y0: -0.1434, y1: 0.1434, z0: -0.5, z1: 0.5, hi: 1308, lo: 356 },
  explorer: { x: 0.3761, y0: -0.3157, y1: 0.3157, z0: -0.5, z1: 0.5, hi: 1728, lo: 352 },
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

// D1 silhouette clause: project the hull to the side (z,y) and top (x,z) view on a 64 x 64 grid over its own bounding box; the filled share of the bounding ellipse must be >= 55 %
// (one dominant volume + 2 secondaries read as one solid; a cluster of blobs with gaps does not).
function fill(g, ax, ay) {
  const pts = [];
  g.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) pts.push([p.getX(i), p.getY(i), p.getZ(i)]); });
  const N = 64; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[ax]); x1 = Math.max(x1, p[ax]); y0 = Math.min(y0, p[ay]); y1 = Math.max(y1, p[ay]); }
  const grid = new Uint8Array(N * N), f = (p) => [(p[ax] - x0) / (x1 - x0) * N, (p[ay] - y0) / (y1 - y0) * N];
  for (let t = 0; t + 2 < pts.length; t += 3) {
    const a = f(pts[t]), b = f(pts[t + 1]), c = f(pts[t + 2]), d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(d) < 1e-12) continue;
    for (let j = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); j <= Math.min(N - 1, Math.ceil(Math.max(a[1], b[1], c[1]))); j++)
      for (let i = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); i <= Math.min(N - 1, Math.ceil(Math.max(a[0], b[0], c[0]))); i++) {
        const px = i + 0.5, py = j + 0.5, l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / d, l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / d;
        if (l1 >= 0 && l2 >= 0 && l1 + l2 <= 1) grid[j * N + i] = 1;
      }
  }
  let n = 0; for (const v of grid) n += v;
  return n / (Math.PI / 4 * N * N);
}
for (const kind of ['hauler', 'fighter', 'explorer']) {
  test(`hull ${kind}: silhouette fills >= 55 % of its bounding ellipse (side + top)`, { skip }, () => {
    const g = hull.buildHull(THREE, { kind }), side = fill(g, 2, 1), top = fill(g, 0, 2);
    assert.ok(side >= 0.55, `side fill ${side.toFixed(2)}`);
    assert.ok(top >= 0.55, `top fill ${top.toFixed(2)}`);
  });
}
test('hull silhouette metric: a cluster of separated blobs fails the 55 % bar', { skip }, () => {
  const g = new THREE.Group(), geo = hull.plushGeometry(THREE, [-0.45, 0, 0.45].map((x) => ({ c: [x, 0, 0], r: [0.08, 0.08, 0.08], n: 2, rgb: [1, 1, 1] })).concat([{ c: [0, 0.4, 0.4], r: [0.04, 0.04, 0.04], n: 2, rgb: [1, 1, 1] }, { c: [0, -0.4, -0.4], r: [0.04, 0.04, 0.04], n: 2, rgb: [1, 1, 1] }]));
  g.add(new THREE.Mesh(geo));
  assert.ok(fill(g, 0, 2) < 0.55, 'blob cluster must fail');
});
