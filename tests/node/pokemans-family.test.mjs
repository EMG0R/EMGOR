import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../js/pokemans-gen.js';
import * as DX from '../../js/pokemans-dex.js';
import { planetSpec } from '../../js/ship-planet-gen.js';

const BANDS = { small: [0.6, 0.9], mid: [0.9, 1.2], large: [1.2, 1.6] };
const fam = (i) => ({ types: ['ember', 'void'], sizeBand: ['small', 'mid', 'large'][i % 3], motif: ['horn', 'fin', 'glow'][i % 3] });
const hasPair = (s, f) => s.types.indexOf(f.types[0]) >= 0 && s.types.indexOf(f.types[1]) >= 0;

test('family bias: >= 70 % of a planet roster carry the pair (every planet) and of standalone species overall', () => {
  let tot = 0, hit = 0;
  for (let i = 0; i < 200; i++) { const f = fam(i), ro = G.planetRoster('pl' + i, f, 8), c = ro.filter((s) => hasPair(s, f)).length; assert.ok(c / ro.length >= 0.7, 'planet ' + i + ': ' + c); }
  for (let i = 0; i < 1000; i++) { const f = fam(i); tot++; if (hasPair(G.species('pl' + (i >> 3), 'k' + i, f), f)) hit++; }
  assert.ok(hit / tot >= 0.7, 'standalone ' + hit / tot);
});

test('family: pair order varies, opts.pokemansFamily == family arg', () => {
  const f = fam(0), orders = new Set();
  for (let i = 0; i < 60; i++) { const s = G.species('o' + i, 'k', f); if (hasPair(s, f)) orders.add(s.types.join()); }
  assert.equal(orders.size, 2);
  assert.deepEqual(G.species('z', 'k', f), G.species('z', 'k', { pokemansFamily: f }));
});

test('size band respected: sizeK in band, bodyRecipe.h scales with it', () => {
  for (let i = 0; i < 90; i++) {
    const f = fam(i), b = BANDS[f.sizeBand];
    for (const s of G.planetRoster('sz' + i, f, 8)) {
      assert.ok(s.sizeK >= b[0] && s.sizeK <= b[1], f.sizeBand + ' ' + s.sizeK);
      const plain = G.species('sz' + i, 'x', {}); assert.equal(plain.sizeK, undefined);
    }
  }
  const f = fam(0), s = G.species('hh', 'k', f), base = G.bodyShape(s.bodyRecipe.plan, s.bodyRecipe.seed).h;
  assert.ok(Math.abs(s.bodyRecipe.h - base * s.sizeK) < 0.011);
});

test('motif part in >= 60 % of bodyRecipes', () => {
  let tot = 0, hit = 0;
  for (let i = 0; i < 150; i++) { const f = fam(i), ro = G.planetRoster('mo' + i, f, 8); assert.ok(ro.filter((s) => s.bodyRecipe.sig.indexOf(f.motif) >= 0).length / ro.length >= 0.6); }
  for (let i = 0; i < 1000; i++) { const f = fam(i); tot++; if (G.species('m' + (i >> 3), 'k' + i, f).bodyRecipe.sig.indexOf(f.motif) >= 0) hit++; }
  assert.ok(hit / tot >= 0.6, 'standalone ' + hit / tot);
});

test('roster determinism + size + unique ids; no-family 2/3-arg forms unchanged', () => {
  const f = fam(1);
  assert.equal(JSON.stringify(G.planetRoster('d', f, 8)), JSON.stringify(G.planetRoster('d', f, 8)));
  assert.notEqual(JSON.stringify(G.planetRoster('d', f, 8)), JSON.stringify(G.planetRoster('e', f, 8)));
  assert.equal(G.planetRoster('d', f).length, 8);
  for (const n of [6, 7, 10]) { const ro = G.planetRoster('d', f, n); assert.equal(ro.length, n); assert.equal(new Set(ro.map((s) => s.id)).size, n); }
  assert.equal(G.rosterSize(0.4), 6); assert.equal(G.rosterSize(1.6), 10); assert.equal(G.rosterSize(1), 8);
  assert.deepEqual(G.species(1234, 'skimmer'), G.species(1234, 'skimmer', {}));
  assert.equal(G.species(1234, 'skimmer').sizeK, undefined);
});

test('planetSpec family feeds planetRoster', () => {
  const sp = planetSpec('some-planet', { biome: 'lush' }), ro = G.planetRoster('some-planet', sp.pokemansFamily, G.rosterSize(sp.density));
  assert.ok(ro.length >= 6 && ro.length <= 10);
  assert.ok(ro.filter((s) => hasPair(s, sp.pokemansFamily)).length / ro.length >= 0.7);
});

test('dex completion math: caught set vs roster, pct, done once, reward claim', () => {
  const ro = G.planetRoster('cm', fam(0), 8), ids = ro.map((s) => s.id);
  assert.deepEqual(DX.completion(ids, []), { caught: 0, total: 8, pct: 0, done: false });
  assert.deepEqual(DX.completion(ids, ids.slice(0, 4).concat(['zz'])), { caught: 4, total: 8, pct: 50, done: false });
  assert.equal(DX.completion(ids.slice(0, 3), ids.slice(0, 1)).pct, 33);
  assert.deepEqual(DX.completion([], ['a']), { caught: 0, total: 0, pct: 0, done: false });
  const pf = { pokemans: [] }; DX.noteRoster(pf, 'CM', ro);
  const give = (s) => pf.pokemans.push({ id: s.id, sp: s });
  ro.slice(0, 7).forEach(give);
  assert.equal(DX.planetProgress(pf, 'CM').caught, 7); assert.deepEqual(DX.claimDone(pf), []);
  give(ro[7]); assert.equal(DX.planetProgress(pf, 'CM').done, true);
  assert.deepEqual(DX.claimDone(pf), ['CM']); assert.deepEqual(pf.dexDone, ['CM']);
  assert.deepEqual(DX.claimDone(pf), []);      // second call: no second reward
  assert.equal(DX.DEX_REWARD, 300); assert.equal(DX.planetProgress(pf, 'nowhere'), null);
  JSON.stringify(pf);
});

test('profile field dexDone: old saves (no field) load clean', () => {
  const pf = { pokemans: [] }; assert.deepEqual(DX.claimDone(pf), []); assert.deepEqual(pf.dexDone, []);
  const old = { pokemans: [], dex: { seen: {} } }; assert.equal(DX.planetProgress(old, 'x'), null); assert.deepEqual(DX.claimDone(old), []);
});
