import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as GL from '../../js/galaxy-layout.js';
import * as R from '../../js/ship-range.js';
import { RANGE_UPGRADES } from '../../js/ship-items.js';

const data = JSON.parse(readFileSync(new URL('../../galaxy.json', import.meta.url), 'utf8'));
// same pilot layout the game uses (pilot-clearance.test.mjs): PILOT_PLANET_SCALE {4,3}, vibration frozen at T0, L = refR / 12000
function layout() {
  const { root, drawOrder } = GL.buildTree(data, (k) => { k.sizeVar = 1; });
  const scale = { root: 4, deep: 3 };
  const refR = GL.uniformSizeFor(root.kids[0], root, root) * scale.root, L = refR / 12000;
  GL.pilotPrepass(drawOrder, root, scale, 320 * L);
  const rootS = GL.pilotRootSpread(root, 1, GL.BH_CORE_R, (n) => n.homeA, (n) => Math.sin(n.vibPh));
  root.wx = root.wy = 0;
  for (const n of drawOrder) {
    const p = n.parentNode;
    let r = n.orbF * p.sysR * (1 + Math.sin(n.vibPh) * n.vibDepth);
    if (p !== root) r = GL.pilotOrbitRadius(n, p, r, 1); else r *= rootS;
    n.wx = p.wx + Math.cos(n.homeA) * r; n.wy = p.wy + Math.sin(n.homeA) * r;
  }
  return { drawOrder, L, planets: drawOrder.map((n) => ({ id: n.id, x: n.wx, y: 0, z: n.wy, node: n })) };
}
const W = layout();
const metagor = W.planets.find((p) => /metagor$/.test(p.id));
const dL = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) / W.L;

test('tier table and math', () => {
  assert.deepEqual(R.RANGE_TIERS.map((t) => t.cost), [undefined, 200, 600, 1500]);
  for (let i = 1; i < 4; i++) assert.ok(R.rangeOf(i) > R.rangeOf(i - 1));
  assert.equal(R.rangeOf(-5), R.rangeOf(0)); assert.equal(R.rangeOf(99), R.rangeOf(3));
  assert.equal(R.nextTier({ range: 0 }), 1); assert.equal(R.nextTier({ range: 2 }), 3); assert.equal(R.nextTier({ range: 3 }), 0); assert.equal(R.nextTier({}), 1);
  assert.equal(RANGE_UPGRADES.length, 3); assert.deepEqual(RANGE_UPGRADES.map((u) => u.price), [200, 600, 1500]);
});
test('canBuy: coin and order', () => {
  assert.ok(R.canBuy(1, 200, 0)); assert.ok(!R.canBuy(1, 199, 0));
  assert.ok(!R.canBuy(2, 9999, 0), 'tiers are bought in order');
  assert.ok(R.canBuy(3, 1500, 2)); assert.ok(!R.canBuy(3, 9999, 3)); assert.ok(!R.canBuy(0, 9999, 0)); assert.ok(!R.canBuy(4, 9999, 3));
});
test('buy: refuses when short or out of order, deducts otherwise', () => {
  assert.equal(R.buy({ range: 0, gor: 150 }, 1).why, 'coin');
  assert.equal(R.buy({ range: 0, gor: 5000 }, 2).why, 'order');
  const ok = R.buy({ range: 1, gor: 700 }, 2); assert.deepEqual([ok.ok, ok.tier, ok.coin], [true, 2, 100]);
  assert.equal(R.buy({}, 1).ok, false);
});
test('reachable is monotone in tier', () => {
  for (const from of [metagor, W.planets[10], W.planets[40]]) {
    let prev = new Set();
    for (let t = 0; t <= 3; t++) {
      const cur = new Set(R.reachable(from, t, W.planets, W.L));
      for (const id of prev) assert.ok(cur.has(id), `${id} lost at tier ${t}`);
      assert.ok(cur.size >= prev.size); prev = cur;
    }
  }
});
test('starter system fully reachable at tier 0, whole galaxy at tier 3 (measured table)', () => {
  const sys = W.planets.filter((p) => p.node.parentNode.id === metagor.node.parentNode.id || p.id === metagor.node.parentNode.id);
  assert.ok(sys.length >= 5);
  const rows = W.planets.map((p) => ({ id: p.id, d: dL(metagor, p) })).sort((a, b) => a.d - b.d);
  console.log('distances from metagor (L):\n' + rows.map((r) => r.id.replace('emgor.', '') + ' ' + r.d.toFixed(0)).join('\n'));
  for (const a of sys) for (const b of sys) assert.ok(dL(a, b) <= R.rangeOf(0), `${a.id} -> ${b.id} ${dL(a, b).toFixed(0)}`);
  const r0 = new Set(R.reachable(metagor, 0, W.planets, W.L)); for (const p of sys) assert.ok(r0.has(p.id));
  assert.ok(r0.size < W.planets.length, 'tier 0 does not open everything');
  let mx = 0; for (const a of W.planets) { assert.equal(R.reachable(a, 3, W.planets, W.L).length, W.planets.length); for (const b of W.planets) mx = Math.max(mx, dL(a, b)); }
  console.log('max pair (L): ' + mx.toFixed(0) + ' vs tier 3 ' + R.rangeOf(3));
  assert.ok(R.reachable(metagor, 1, W.planets, W.L).length > r0.size && R.reachable(metagor, 2, W.planets, W.L).length > R.reachable(metagor, 1, W.planets, W.L).length);
});
test('profile default: ship.js migrateProfile adds range 0 and clamps', () => {
  const src = readFileSync(new URL('../../js/ship.js', import.meta.url), 'utf8');
  assert.match(readFileSync(new URL('../../js/ship-profile.js', import.meta.url), 'utf8'), /o\.range = clamp\(o\.range \| 0, 0, RNG\.MAX_TIER\)/);
  assert.match(src, /pf\.range = RNG\.MAX_TIER/, 'resetUpgrades opens the whole galaxy for harness runs');
});
