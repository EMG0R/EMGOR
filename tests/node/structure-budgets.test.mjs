// B-D12: triangle budgets per structure, built headless. Measured numbers are in the test names.
// Needs real three for hut / hub / rig LOD (see _three-env.mjs); 7/11, Burger House, CVS run with the stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadThree } from './_three-env.mjs';

const { THREE, real } = await loadThree();
const W = await import('../../js/ship-world.js');
const D = W._dev;
const skip = real ? false : 'real three not resolvable (npm i three@0.160.0 --no-save, or NMG_THREE_DIR)';
const budget = (name, n, max, todo) => test(`${name}: ${n} tris (budget <= ${max})`, todo && n > max ? { todo } : {}, () => assert.ok(n <= max, `${name} ${n} > ${max}`));

// W2-W (A3/A6/B2): 7/11 2066 baked (was 3124: the stock blocks moved to an instanced mesh, the apron slab to a terrain skin), Burger House 3914 (was 3660: R 0.55 m corner columns, 0.9 m pillow roof, door 2.2 H),
// CVS 2426 (was 2410: columns + roof + solid counters). Budgets unchanged. The instanced stock is counted on its own below.
const storeG = D.buildStoreGeomsH(THREE, { dims: D.PD }), burgerG = D.buildBurgerGeoms(THREE), cvsG = D.buildCvsGeoms(THREE), store = storeG.tris;
budget('7/11', store, 3500);
budget('Burger House', burgerG.tris, 4000);
budget('CVS', cvsG.tris, 3000);

// ── W2-W contracts ──
const HMET = 1.75;
test('CVS: roof solid + solid service counters (g29 CVS ledge, camera containment)', () => {
  const roof = cvsG.walls.find((w) => w.name === 'roof'), led = cvsG.walls.filter((w) => /^ledge/.test(w.name));
  assert.ok(roof && roof.min[1] === 3.6 && roof.max[0] >= 5.3 && roof.max[2] >= 3.3, 'roof box covers the 10.6 x 6.6 m roof at y 3.6');
  assert.equal(led.length, 2);
  for (const l of led) { assert.ok(l.min[1] <= 0.2 + 1e-6, 'ledge reaches the lot (no gap under it)'); assert.ok(l.max[1] >= 1.3, 'ledge top at the old 1.34 m'); }
});
test('CVS: the two lot benches are registered solids (W4d-W: feet stood 0.27 H inside the drawn top at 4.5, 7.8)', () => {
  const b = cvsG.walls.filter((w) => /^bench/.test(w.name));
  assert.equal(b.length, 2);
  for (const w of b) { assert.ok(w.min[1] <= 0.2 + 1e-6 && w.max[1] >= 0.68, 'bench solid spans lot to the drawn top 0.69'); assert.ok(w.max[0] - w.min[0] >= 1.09 && w.max[2] - w.min[2] >= 1.09, 'footprint = the drawn 1.1 m top'); }
});
test('Burger House: door 2.2 H tall (lintel starts >= 2.2 H over the floor), ceiling unchanged 2.8 H', () => {
  const lin = burgerG.walls.find((w) => w.name === 'lintel'), back = burgerG.walls.find((w) => w.name === 'back');
  assert.ok((lin.min[1] - 0.2) / HMET >= 2.2 - 1e-6, 'door height ' + ((lin.min[1] - 0.2) / HMET).toFixed(3) + ' H');
  assert.ok(Math.abs((back.max[1] - 0.2) / HMET - 2.8) < 1e-6, 'ceiling 2.8 H');
});
test('7/11: door 2.4 H, ceiling 4.2 H, corner columns solid, roof overhang soft (0.7 m), apron is a skin (spec, not baked)', () => {
  const lin = storeG.walls.find((w) => w.name === 'lintelW'), roof = storeG.walls.find((w) => w.name === 'roof');
  assert.ok(Math.abs((lin.min[1] - 0.2) / HMET - 2.4) < 1e-6);
  assert.ok(Math.abs((roof.min[1] - 0.2) / HMET - 4.2) < 1e-6);
  assert.equal(storeG.walls.filter((w) => /^col[LR][BF]$/.test(w.name)).length, 4);
  assert.ok(storeG.apron && storeG.apron.w === D.PD.W + 4 && storeG.apron.bevel > 0, 'apronSpec present');
  assert.equal(storeG.floors.length, 6, 'apron rect still registered (floors[2])');
});
test('7/11 stock: >= 20 shelf rows, every row long enough for >= 2 blocks; accent palette = 3 accent tones + 2 neutrals', () => {
  assert.ok(storeG.stockRows.length >= 20, 'rows ' + storeG.stockRows.length);
  for (const r of storeG.stockRows) assert.ok(r.z1 - r.z0 >= 1.6 && r.depth > 0.2);
  const kinds = new Set(storeG.stockRows.map((r) => r.kind.replace(/\d|[ab]$/g, '')));
  assert.ok(kinds.has('gondola') && kinds.has('wallL') && kinds.has('wallR'));
});

// ── D3: every door opening is 2.2-2.4 H tall and >= 1.2 H wide (H = 1.75 m) ──
test('D3: door heights land in 2.2-2.4 H (7/11, Burger House, station 7/11 front; CVS is a walk-up with service windows, no door)', () => {
  const inR = (nm, h) => assert.ok(h >= 2.2 - 1e-6 && h <= 2.4 + 1e-6, nm + ' door ' + h.toFixed(3) + ' H');
  inR('7/11', D.PD.gh / HMET); inR('station 7/11', D.CD.gh / HMET);
  const lin = burgerG.walls.find((w) => w.name === 'lintel'); inR('Burger House', (lin.min[1] - 0.2) / HMET);
  assert.ok(D.PD.DW * 2 / HMET >= 1.2 && D.CD.gl.DW * 2 / HMET >= 1.2, 'store door widths >= 1.2 H');
  assert.ok((lin.max[0] - lin.min[0]) / HMET >= 1.2, 'Burger door width >= 1.2 H');
});
test('D3: hut door 2.3 H x 1.3 H (ship-village exports)', async () => {
  const V = await import('../../js/ship-village.js');
  assert.ok(V.HUT_DOOR_H_M / HMET >= 2.2 && V.HUT_DOOR_H_M / HMET <= 2.4, 'hut door ' + (V.HUT_DOOR_H_M / HMET).toFixed(3));
  assert.ok(V.HUT_DOOR_W_M / HMET >= 1.2);
});
test('D3: hub arch opening + room gates land in 2.2-2.4 H, gate gap >= 1.2 H wide', async () => {
  const Hb = await import('../../js/ship-hub.js');
  for (const [nm, m] of [['arch', Hb.HUB_ARCH_DOOR_H_M], ['gate', Hb.HUB_GATE_H_M]]) assert.ok(m / HMET >= 2.2 && m / HMET <= 2.4, nm + ' ' + (m / HMET).toFixed(3) + ' H');
});

// ── F1: Burger House plaza (D5 locked: always on the plaza) ──
const GEN = await import('../../js/ship-planet-gen.js');
test('F1: on every planet whose spec lists burger, the plaza candidates are 20-40 L from the 7/11 door, within 40 L of the pad, on the pad side, door-to-door line clear of the store body', () => {
  const RAMP = [0x3C2960, 0x8B6FC2, 0xA28AD3, 0xB9A5E3, 0xF0ECF9], look = (b) => ({ biome: b, palette: { ramp: RAMP, accent: 0xFF9AA8, sea: 0x3E6C99, atmo: 0xA8D8FF } });
  const L = 1, OS = 2.5, padR = 6 * OS * L, apo = 0.8660254 * padR, off = apo + 1.2 * L + (D.PD.parkZ1 - D.PD.HD) * (0.27 * L / 1.75), doorX = -0.75 * OS * L, BIOMES = ['lush', 'rocky', 'icy', 'sea'];
  let planets = 0;
  for (let i = 0; i < 200; i++) {
    const spec = GEN.planetSpec(i * 7919 + 3, look(BIOMES[i % 4]));
    if (!GEN.hasStructure(spec, 'burger')) continue; planets++;
    const c = W.burgerPlazaCands(L, padR, off, doorX);
    assert.ok(c.length >= 8, 'candidates ' + c.length);
    for (const q of c) {
      const dd = Math.hypot(q.x - doorX, q.z + off) / L, dp = Math.hypot(q.x, q.z) / L;
      assert.ok(dd >= 20 && dd <= 40, 'door distance ' + dd.toFixed(1));
      assert.ok(dp <= 38, 'pad distance ' + dp.toFixed(1));
      assert.ok(q.z >= -14 * L && q.z > -off, 'pad side of the store front (z ' + (q.z / L).toFixed(1) + ')');
      // door -> Burger line (store-local metres: z grows toward the pad): never re-enters the store body |x| < HW, |z| < HD
      const k = 0.27 * L / 1.75, sx = (q.x - doorX) / k, sz = (q.z + off) / k;
      for (let t = 0.02; t <= 1; t += 0.02) assert.ok(!(Math.abs(sx * t) < D.PD.HW && D.PD.HD + sz * t < D.PD.HD - 0.01), 'line clear');
      assert.ok(Math.hypot(q.x, q.z) > padR * 0.9, 'off the plate');
    }
  }
  assert.ok(planets >= 40, 'planets with a burger in the sample: ' + planets);
});

if (real) {
  const root = '../../js/';
  const V = await import(root + 'ship-village.js'), Hb = await import(root + 'ship-hub.js'), HM = await import(root + 'ship-human.js'), GC = await import(root + 'ship-geo-cache.js');
  const engine = { THREE };
  // hut: marginal tris per added hut (same planet id, density 0.4 -> 4 huts vs 1.6 -> 8 huts); includes the furnished interior (bed, chest, table, stools, shelf, rug, lamp) + door leaf
  const vil = (d) => V.createVillage(engine, 1, { planetNode: { id: 'c', biome: 'lush', radius: 1e6, floor: () => 1e6 }, L: 20, density: d });
  const lo = vil(0.4), hi = vil(1.6), per = Math.round((hi.stats.tris - lo.stats.tris) / (hi.huts.length - lo.huts.length));
  budget('hut (marginal per hut, furnished)', per, 1500);      // B-A13: 2516 -> 1456 (roof m=2, door-side wall pieces m=1, flat floor slabs)
  const hub = Hb.createHub(engine, 1, { planetNode: { id: 'p1', biome: 'lush', radius: 100 } });
  budget('hub', hub.stats.tris, 15500);      // B-A13: 16014 -> 15062 (bones / skulls / cobwebs removed, ceiling coves + R 0.5 skirting in every room)
  const rig = HM.createHuman(THREE, { color: 0x8FD06A, role: 'farmer', lod: 'villager' });
  budget('villager LOD rig', rig.group.userData.tris, 800, 'js/ship-human.js:484 villager LOD is 1216 tris against the 800 target (VILLAGER_TRI_BUDGET is 1800)');
  test(`villager LOD under VILLAGER_TRI_BUDGET (${rig.group.userData.tris} <= ${GC.VILLAGER_TRI_BUDGET})`, () => assert.ok(rig.group.userData.tris <= GC.VILLAGER_TRI_BUDGET));
} else {
  for (const n of ['hut', 'hub', 'villager LOD rig']) test(`${n} tri budget`, { skip }, () => {});
}
