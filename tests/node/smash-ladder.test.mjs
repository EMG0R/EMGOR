import test from 'node:test';
import assert from 'node:assert/strict';
import { winRate, duel, table } from './smash-ladder.mjs';
import { idleRuns } from './smash-idle.mjs';

// C3 ladder gates (2026-12-27). Pooled over 4 fighters, both slots, 2-stock matches; "human" = tests/node/smash-human.mjs (spaced tilts / short-hop aerials, shields a visible swing, punishes the whiff).
// Fast gate: 120 matches per pair. NMG_SLOW=1: 200 matches per pair + the full table printed.
const SLOW = !!process.env.NMG_SLOW, N = SLOW ? 200 : 120;

test('ladder: every step up wins: L7 beats L6 >= 60 %, L8 beats L7 >= 60 %, L9 beats L8 >= 55 %', () => {
  const a = winRate(7, 6, N), b = winRate(8, 7, N), c = winRate(9, 8, N);
  assert.ok(a >= 0.6, 'L7 v L6 ' + a); assert.ok(b >= 0.6, 'L8 v L7 ' + b); assert.ok(c >= 0.55, 'L9 v L8 ' + c);
});
test('ladder: L9 beats L6 >= 75 %', () => { const r = winRate(9, 6, N); assert.ok(r >= 0.75, 'L9 v L6 ' + r); });
test('ladder: L9 beats the scripted competent human >= 70 %', () => { const r = winRate(9, 'human', N); assert.ok(r >= 0.7, 'L9 v human ' + r); });
test('ladder: the scripted competent human beats L3 >= 70 % (L3 is beatable)', () => { const r = winRate('human', 3, N); assert.ok(r >= 0.7, 'human v L3 ' + r); });
test('ladder: L6 beats L3 and L3 beats L1 (order holds at the low end)', () => { assert.ok(winRate(6, 3, 40) >= 0.8); assert.ok(winRate(3, 1, 40) >= 0.8); });
test('ladder: L9 never stands idle > 10 frames with an empty stick (L8 > 12)', () => {
  const a = idleRuns(9, 'human', 8, 60), b = idleRuns(9, 6, 8, 60), c = idleRuns(8, 'human', 8, 60);
  assert.ok(a.worst <= 10 && b.worst <= 10, 'L9 idle ' + JSON.stringify([a, b])); assert.ok(c.worst <= 12, 'L8 idle ' + JSON.stringify(c));
});
test('ladder: deterministic (same seed, same winner)', () => { assert.equal(duel(9, 6, 77, 'swift'), duel(9, 6, 77, 'swift')); assert.equal(duel(9, 'human', 5, 'pilot'), duel(9, 'human', 5, 'pilot')); });
test('NMG_SLOW ladder: full table (L1..L9 + human), 200 matches per cell, plus 600-match L9 v L6', { skip: !SLOW }, () => {
  const K = [1, 2, 3, 4, 5, 6, 7, 8, 9, 'human'], T = table(K, 200);
  console.log('ladder (row beats col, %):\n      ' + K.map((k) => (k === 'human' ? 'HUM' : 'L' + k).padStart(5)).join('') + '\n' + T.map((row, i) => (K[i] === 'human' ? 'HUM  ' : 'L' + K[i] + '   ') + row.map((v) => (v == null ? '    -' : String(Math.round(v * 100)).padStart(5))).join('')).join('\n'));
  assert.ok(T[8][5] >= 0.75 && T[8][9] >= 0.7 && T[9][2] >= 0.7 && T[6][5] >= 0.6 && T[7][6] >= 0.6 && T[8][7] >= 0.55);
  const big = winRate(9, 6, 600); console.log('L9 v L6 n=600: ' + big); assert.ok(big >= 0.72, 'L9 v L6 n=600 ' + big);
});
