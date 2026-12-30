import test from 'node:test';
import assert from 'node:assert/strict';
import { planetSpec, structureSet, familyOf, describeSpec, STRUCTURE_KINDS, MOB_KINDS, MOTIFS } from '../../js/ship-planet-gen.js';
import { TYPES } from '../../js/pokemans-gen.js';

const RAMP = [0x3C2960, 0x8B6FC2, 0xA28AD3, 0xB9A5E3, 0xF0ECF9];
const look = (kind) => ({ biome: kind, palette: { ramp: RAMP, accent: 0xFF9AA8, sea: 0x3E6C99, atmo: 0xA8D8FF } });
const BIOMES = ['lush', 'rocky', 'icy', 'gas', 'lava', 'sea'];
const walk = (v, f) => { f(v); if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], f); };

test('determinism', () => {
  for (const b of BIOMES) for (const s of [1, 77, 123456]) assert.deepEqual(planetSpec(s, look(b)), planetSpec(s, look(b)));
  assert.notDeepEqual(planetSpec(1, look('lush')), planetSpec(2, look('lush')));
  assert.deepEqual(structureSet(5, look('icy')), planetSpec(5, look('icy')).structures);
  assert.deepEqual(familyOf(5, look('icy')).mobFamily, planetSpec(5, look('icy')).mobFamily);
});
test('structure rules over 600 planets', () => {
  for (let i = 0; i < 600; i++) {
    const b = BIOMES[i % 6], sp = planetSpec(i * 7919 + 3, look(b)), st = sp.structures;
    assert.ok(st.length <= 3, 'max 3');
    assert.equal(new Set(st).size, st.length);
    assert.ok(st.every((k) => STRUCTURE_KINDS.includes(k)));
    if (b === 'gas') assert.deepEqual(st, []); else assert.ok(st.length >= 1);
    if (b === 'lush' || b === 'rocky') assert.ok(st.includes('store711'), 'store711 on ' + b);
  }
});
test('numeric biome maps to lush/rocky and keeps store711', () => {
  for (let i = 0; i < 60; i++) for (const b of [0.1, 0.5, 0.2, 0.6]) assert.ok(planetSpec(i, { biome: b }).structures.includes('store711'));
});
test('village+hub co-occurrence is rare', () => {
  let village = 0, both = 0;
  for (let i = 0; i < 3000; i++) { const st = planetSpec(i * 31 + 1, look(BIOMES[i % 5 === 3 ? 0 : i % 5])).structures; if (st.includes('village')) { village++; if (st.includes('hub')) both++; } }
  assert.ok(village > 100 && both / village < 0.2, both + '/' + village);
});
// W2-P A1: a / b are mixes of the ramp's deep + lo stops (same hue family), no longer raw random stops; the accent is still the palette's
test('materials come from the ramp; accent from palette', () => {
  for (let i = 0; i < 200; i++) {
    const m = planetSpec(i, look(BIOMES[i % 6])).materials;
    assert.ok(Number.isInteger(m.a) && Number.isInteger(m.b)); assert.notEqual(m.a, m.b); assert.equal(m.accent, 0xFF9AA8);
  }
  const colorLike = (n) => ({ getHex: () => n });
  const m = planetSpec(4, { biome: 'lush', palette: { ramp: RAMP.map(colorLike), acc: colorLike(0x112233) } }).materials;
  assert.ok(Number.isInteger(m.a)); assert.equal(m.accent, 0x112233);
  const n = planetSpec(4, { biome: 'lush', palette: { ramp: RAMP.map((c) => '#' + c.toString(16).padStart(6, '0')) } }).materials;
  assert.ok(Number.isInteger(n.a));
});
test('missing look / palette falls back', () => {
  for (const l of [undefined, null, {}, { biome: 'lush' }, { palette: {} }]) {
    const sp = planetSpec(9, l); assert.ok(sp.structures.length >= 1); assert.ok(Number.isInteger(sp.materials.a));
  }
});
test('variety over 200 seeds', () => {
  const sets = new Set(), pairs = new Set();
  for (let i = 0; i < 200; i++) { const sp = planetSpec(i * 104729 + 11, look(BIOMES[i % 6])); sets.add(sp.structures.slice().sort().join(',')); pairs.add(sp.pokemansFamily.types.slice().sort().join('/')); }
  assert.ok(sets.size >= 6, 'sets ' + sets.size); assert.ok(pairs.size >= 4, 'pairs ' + pairs.size);
});
test('families, density, event slot in range', () => {
  for (let i = 0; i < 400; i++) {
    const sp = planetSpec(i * 13 + 5, look(BIOMES[i % 6])), { mobFamily: mf, pokemansFamily: pf } = sp;
    assert.ok(sp.density >= 0.4 && sp.density <= 1.6);
    assert.ok(mf.kinds.length >= 2 && mf.kinds.length <= 3 && new Set(mf.kinds).size === mf.kinds.length && mf.kinds.every((k) => MOB_KINDS.includes(k)));
    assert.ok(mf.nightBias >= 0.5 && mf.nightBias <= 1.5);
    assert.equal(pf.types.length, 2); assert.notEqual(pf.types[0], pf.types[1]); assert.ok(pf.types.every((t) => TYPES.includes(t)));
    assert.ok(['small', 'mid', 'large'].includes(pf.sizeBand)); assert.ok(MOTIFS.includes(pf.motif));
    assert.ok(Number.isInteger(sp.eventSlot) && sp.eventSlot >= 0 && sp.eventSlot <= 6);
  }
});
test('no NaN / undefined anywhere', () => {
  for (let i = 0; i < 300; i++) walk(planetSpec(i, i % 4 ? look(BIOMES[i % 6]) : undefined), (v) => { assert.notEqual(v, undefined); assert.ok(!(typeof v === 'number' && Number.isNaN(v))); });
  for (const s of ['abc', 0, -5, 2 ** 40]) walk(planetSpec(s, look('lush')), (v) => { assert.notEqual(v, undefined); assert.ok(!(typeof v === 'number' && Number.isNaN(v))); });
});
test('describeSpec', () => {
  for (let i = 0; i < 200; i++) {
    const d = describeSpec(planetSpec(i, look(BIOMES[i % 6])));
    assert.ok(typeof d === 'string' && d.length > 0 && d.length <= 80 && d === d.toLowerCase(), d);
  }
  assert.match(describeSpec(planetSpec(1, look('gas'))), /^no structures/);
  assert.ok(describeSpec(null).length > 0);
});
