// save-compat: a 2026-11-20 profile (before the 2026-11-27 spine cut) must load with no throw, current defaults present, idempotent re-migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateProfile, SCHEMA_V } from '../../js/ship-profile.js';

function old1120() {
  return {
    v: 2, gor: 1234, color: 0x8a5cff, hull: 'hauler', upgrades: { shield: 1 }, kills: 40, bestWave: 6, created: 1763600000000,
    style: 'maro', crew: [{ id: 'c1', role: 'miner', name: 'Bo' }], blk: { stone: 12, glow: 3 }, board: { id: 'm1', t: 5 },
    rep: { pirates: -2 }, depthStack: [{ planetId: 'p3', rockIndex: 2 }, { planetId: 7, rockIndex: -1 }], pods: [{ id: 'pod1' }],
    missions: [{ id: 'mi1', state: 'active' }], convoy: { n: 2 }, derelict: { id: 'd1' },
    items: [{ id: 'gorball-1', seed: 1201, n: 3, d: 0, it: { id: 'gorball-1' } }],
    pokemans: [], party: [], visits: 4, pens: 1,
  };
}
const DEFAULTS = ['v', 'gor', 'color', 'hull', 'upgrades', 'weapon', 'weapons', 'kills', 'bestWave', 'shards', 'tstock', 'shieldTier', 'engineTier', 'range', 'hubs', 'vill',
  'items', 'petPens', 'taken', 'suit', 'disc', 'hulls', 'mined', 'moods', 'savedAt', 'harv', 'visits', 'pens', 'dex', 'dexDone', 'pokemans', 'party', 'pen', 'activeMon',
  'lureUntil', 'quests', 'qdone', 'onb', 'known', 'glowUntil', 'created'];

test('2026-11-20 profile migrates without throwing', () => {
  const o = migrateProfile(old1120());
  assert.equal(o.v, SCHEMA_V); assert.equal(o.gor, 1234); assert.equal(o.hull, 'hauler');
});
test('every current default exists with the right shape', () => {
  const o = migrateProfile(old1120());
  for (const k of DEFAULTS) assert.ok(k in o, 'missing ' + k);
  assert.equal(o.range, 0); assert.deepEqual(o.dexDone, []); assert.ok(Array.isArray(o.pokemans) && Array.isArray(o.party));
  assert.ok(o.created > 0); assert.ok(o.onb && typeof o.onb === 'object');
});
test('dead fields are ignored: no live code reads them, and none is re-created', () => {
  const o = migrateProfile({});
  for (const k of ['style', 'crew', 'blk', 'board', 'rep', 'depthStack', 'pods', 'missions']) assert.ok(!(k in o), 'default created for ' + k);
  const m = migrateProfile(old1120());
  assert.deepEqual(m.depthStack, old1120().depthStack, 'depthStack is no longer normalised, left as found');
  assert.equal(m.style, 'maro', 'unknown fields round-trip untouched (no deletion rule)');
});
test('re-migrating is idempotent', () => {
  const a = migrateProfile(old1120()); const snap = JSON.stringify(a);
  const b = migrateProfile(JSON.parse(snap));
  assert.equal(JSON.stringify(b), snap);
});
test('junk input does not throw', () => {
  for (const x of [null, undefined, 5, 'x', [], { v: 'a', items: 3, pokemans: 'q', onb: 7, dex: null }]) assert.doesNotThrow(() => migrateProfile(x));
});
