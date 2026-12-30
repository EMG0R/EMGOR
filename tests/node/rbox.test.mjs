// D1b (2026-12-30): ship-look rboxEmit = the one rounded-box generator. Old m = 1 output tilted the long faces of a long box (hip roof, error <= 0.29 r).
// Pure maths (no THREE needed): every emitted vertex is on the ideal rounded-box surface (<= 1e-6), long faces are exactly flat, the mesh is closed, and m = 1 is no heavier than the old 48 triangles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadThree } from './_three-env.mjs';

await loadThree();      // ship-look.js imports ship-geo-cache.js (plain module); the env also registers the three resolver for sibling tests
const { rboxEmit } = await import('../../js/ship-look.js');

function sdRounded(hx, hy, hz, r, p) {
  const q = [Math.abs(p[0]) - (hx - r), Math.abs(p[1]) - (hy - r), Math.abs(p[2]) - (hz - r)];
  return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(q[0], q[1], q[2]), 0) - r;
}
function collect(hx, hy, hz, r, m) { const T = []; rboxEmit(hx, hy, hz, r, m, (a, b, c, na, nb, nc) => T.push({ p: [a, b, c], n: [na, nb, nc] })); return T; }

for (const m of [1, 2, 3]) {
  test(`rboxEmit 10 x 1 x 1, r 0.3, m ${m}: every vertex within 1e-6 of the ideal rounded-box surface, unit normals, outward winding`, () => {
    const T = collect(5, 0.5, 0.5, 0.3, m);
    assert.ok(T.length > 0);
    for (const t of T) {
      for (let k = 0; k < 3; k++) {
        assert.ok(Math.abs(sdRounded(5, 0.5, 0.5, 0.3, t.p[k])) <= 1e-6, 'vertex off the surface: ' + t.p[k].join());
        assert.ok(Math.abs(Math.hypot(...t.n[k]) - 1) <= 1e-9, 'normal not unit');
      }
      const u = t.p[1].map((v, i) => v - t.p[0][i]), w = t.p[2].map((v, i) => v - t.p[0][i]);
      const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      assert.ok(c[0] * (t.n[0][0] + t.n[1][0] + t.n[2][0]) + c[1] * (t.n[0][1] + t.n[1][1] + t.n[2][1]) + c[2] * (t.n[0][2] + t.n[1][2] + t.n[2][2]) > 0, 'triangle wound inward');
    }
  });
  test(`rboxEmit 10 x 1 x 1, r 0.3, m ${m}: long faces flat (no hip roof), mesh closed`, () => {
    const T = collect(5, 0.5, 0.5, 0.3, m);
    let flat = 0;
    for (const t of T) {
      // a triangle whose three normals are all +Y / -Y lies on the long top / bottom face: all three vertices at y = +-0.5
      for (const [ax, hv] of [[1, 0.5], [2, 0.5]]) for (const sg of [-1, 1]) {
        if (t.n.every((n) => Math.abs(n[ax] - sg) < 1e-12)) { flat++; for (const q of t.p) assert.ok(Math.abs(q[ax] - sg * hv) <= 1e-9, 'long face not flat'); }
      }
    }
    assert.ok(flat >= 8, 'flat long-face triangles found: ' + flat);
    const key = (p) => p.map((v) => Math.round(v * 1e6)).join(','), E = new Map();
    for (const t of T) for (let k = 0; k < 3; k++) { const a = key(t.p[k]), b = key(t.p[(k + 1) % 3]), e = a < b ? a + '|' + b : b + '|' + a; E.set(e, (E.get(e) || 0) + 1); }
    for (const [e, n] of E) assert.equal(n, 2, 'open / non-manifold edge ' + e);
  });
}
test('rboxEmit m = 1 is no heavier than the old 48 triangles; m = 2 is lighter than the old 192', () => {
  assert.ok(collect(5, 0.5, 0.5, 0.3, 1).length <= 48);
  assert.ok(collect(0.5, 0.5, 0.5, 0.2, 2).length <= 192);
});
test('rboxEmit m = 2 vs m = 1: the m = 2 corner is closer to the true arc (sampled triangle centroids)', () => {
  const err = (m) => Math.max(...collect(5, 0.5, 0.5, 0.3, m).map((t) => Math.abs(sdRounded(5, 0.5, 0.5, 0.3, [0, 1, 2].map((i) => (t.p[0][i] + t.p[1][i] + t.p[2][i]) / 3)))));
  assert.ok(err(2) < err(1));
  assert.ok(err(1) <= 0.45 * 0.3 + 1e-9, 'm = 1 centroid error ' + err(1));
});
