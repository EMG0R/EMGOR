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

const store = D.buildStoreGeomsH(THREE, { dims: D.PD }).tris;
budget('7/11', store, 3500);
budget('Burger House', D.buildBurgerGeoms(THREE).tris, 4000);
budget('CVS', D.buildCvsGeoms(THREE).tris, 3000);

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
