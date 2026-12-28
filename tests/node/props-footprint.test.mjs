// W7-T6: props vs structures. The rock / flora generators live in js/ship-planet.js inside the WebGL scene builder (InstancedMesh + ShaderMaterial), which does not import under the node three stub,
// so the measurement (rock centres inside structure footprints + 1 H, under the pad disc, within 1 H of a village path, per planet) is the browser clause g30 in js/ship-planet-tests.js.
// This file pins the CONTRACT in source form: seedRocks must reject candidates by structure footprint and by village path, not only by pad distance. Known bug today, so these are todo (documented, non-failing).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../../js/ship-planet.js', import.meta.url), 'utf8');
const a = src.indexOf('function seedRocks()');
const body = a < 0 ? '' : src.slice(a, src.indexOf('rockSet = true;', a));
const line = a < 0 ? 0 : src.slice(0, a).split('\n').length;

test('seedRocks exists and rejects pad discs', () => {
  assert.ok(a > 0, 'seedRocks not found');
  assert.ok(/nearPad\(/.test(body), 'rocks no longer rejected near pads');
});
test('seedRocks rejects structure footprints + 1 H', { todo: `js/ship-planet.js:${line + 22} seedRocks only calls nearPad(dx, dy, dz, 3); a rock can sit inside a 7/11 apron, Burger House, CVS or hut doorway (02-hands-on-audit B: slab in a hut doorway)` }, () => {
  assert.ok(/footprint|keepOut|nearStruct|inStruct|structAt|solidAt/i.test(body), 'no structure keep-out in seedRocks');
});
test('seedRocks rejects village paths + 1 H', { todo: `js/ship-planet.js:${line + 22} no village path keep-out; js/ship-village.js:361 draws the plaza ring (r = 7) and a ribbon to every door` }, () => {
  assert.ok(/path|ribbon|plaza|village/i.test(body), 'no village-path keep-out in seedRocks');
});
