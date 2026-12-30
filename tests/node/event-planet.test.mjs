import test from 'node:test';
import assert from 'node:assert/strict';
import { eventPlanetFor, eventBoost } from '../../js/ship-event-planet.js';

const ids = Array.from({ length: 55 }, (_, i) => 'p' + i);
const day = n => new Date(Date.UTC(2026, 11, 8) + n * 86400000);

test('same date, same planet; order and time of day do not matter', () => {
  const a = eventPlanetFor(day(0), ids);
  assert.equal(a, eventPlanetFor(day(0), ids));
  assert.equal(a, eventPlanetFor(day(0), ids.slice().reverse()));
  assert.equal(a, eventPlanetFor(new Date(day(0).getTime() + 86399000), ids));
});
test('changes across days, 60 days hit >= 40 distinct planets', () => {
  const s = new Set(); for (let i = 0; i < 60; i++) s.add(eventPlanetFor(day(i), ids));
  assert.ok(s.size >= 40, 'distinct ' + s.size);
  assert.notEqual(eventPlanetFor(day(0), ids), eventPlanetFor(day(1), ids));
});
test('no repeat within 7 days', () => {
  const p = []; for (let i = 0; i < 200; i++) p.push(eventPlanetFor(day(i), ids));
  for (let i = 0; i < p.length; i++) for (let j = Math.max(0, i - 7); j < i; j++) assert.notEqual(p[i], p[j], 'day ' + i + ' repeats ' + j);
});
test('result is always from the eligible list; empty and tiny lists', () => {
  const sub = ids.filter((_, i) => i % 3); for (let i = 0; i < 30; i++) assert.ok(sub.includes(eventPlanetFor(day(i), sub)));
  assert.equal(eventPlanetFor(day(0), []), null);
  assert.equal(eventPlanetFor(day(0), ['only']), 'only');
});
test('boost values', () => assert.deepEqual(eventBoost(), { wildDensity: 2, shinyMul: 4, coinMul: 1.5 }));
