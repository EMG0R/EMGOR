import test from 'node:test';
import assert from 'node:assert/strict';
import { planetSpec, applySpecRules, hasStructure, scaledHutCount, unbuiltIn } from '../../js/ship-planet-gen.js';

test('starter forces store711 + village, stays <= 3, keeps others', () => {
  for (let i = 0; i < 60; i++) {
    const sp = applySpecRules(planetSpec('p' + i, { biome: i % 3 === 0 ? 'icy' : 'lava' }), 'x', true);
    assert.ok(sp.structures.includes('store711') && sp.structures.includes('village'));
    assert.ok(sp.structures.length <= 3);
    assert.equal(new Set(sp.structures).size, sp.structures.length);
  }
});
test('non-starter spec unchanged', () => {
  const s = planetSpec('abc', { biome: 'sea' }), r = applySpecRules(s, 'abc', false);
  assert.deepEqual(r.structures, s.structures);
});
test('cvs follows store711; missing spec lists all', () => {
  assert.equal(hasStructure({ structures: ['store711'] }, 'cvs'), true);
  assert.equal(hasStructure({ structures: ['hub'] }, 'cvs'), false);
  assert.equal(hasStructure({ structures: ['hub'] }, 'hub'), true);
  assert.equal(hasStructure(null, 'village'), true);
});
test('hut count scales, floor 4', () => {
  assert.equal(scaledHutCount(7, 1), 7);
  assert.equal(scaledHutCount(5, 0.4), 4);
  assert.equal(scaledHutCount(9, 1.6), 14);
  assert.equal(scaledHutCount(9, 99), 14);
});
test('unbuiltIn', () => { assert.deepEqual(unbuiltIn({ structures: ['hub', 'well', 'tower'] }), ['well', 'tower']); });
