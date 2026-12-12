import test from 'node:test';
import assert from 'node:assert/strict';
import { targetFov, footFov, fovRange, FOV_FOOT, FOV_FLY_CAP, FOV_INDOOR_ADD } from '../../js/ship-fov.js';

test('targetFov: per-mode, capped, deterministic', () => {
  assert.equal(targetFov({ mode: 'foot', base: 42, pulse: 14, kick: 9 }), FOV_FOOT);
  assert.equal(targetFov({ mode: 'landed', base: 42, pulse: 14 }), 42);
  assert.equal(targetFov({ mode: 'sfoot', base: 42 }), 42);
  assert.equal(targetFov({ mode: 'fly', base: 42 }), 50);
  assert.equal(targetFov({ mode: 'fly', base: 42, boost: 4, pulse: 14, focus: 3, kick: 8, atm: 8, planet: 4, sty: 1.25 }), FOV_FLY_CAP);
  assert.equal(targetFov({ mode: 'fly', base: 42, kick: NaN }), 50);
  const a = { mode: 'fly', base: 42, pulse: 5 }; assert.equal(targetFov(a), targetFov(a));
});

test('footFov / fovRange: foot never below 55 nor above 55 + indoor add; jetpack adds nothing (A34)', () => {
  assert.equal(footFov(0), FOV_FOOT); assert.equal(footFov(-5), FOV_FOOT); assert.equal(footFov(NaN), FOV_FOOT);
  assert.equal(footFov(8), FOV_FOOT + FOV_INDOOR_ADD); assert.equal(footFov(99), FOV_FOOT + FOV_INDOOR_ADD);
  assert.deepEqual(fovRange('foot', 42), [55, 63]); assert.deepEqual(fovRange('landed', 42), [42, 42]); assert.deepEqual(fovRange('fly', 42), [42, FOV_FLY_CAP]);
  for (let a = 0; a <= 8; a += 0.5) assert.ok(footFov(a) >= fovRange('foot', 42)[0] && footFov(a) <= fovRange('foot', 42)[1]);
});
