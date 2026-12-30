import test from 'node:test';
import assert from 'node:assert/strict';
import { inCone, segHitsBox, placementReport, deckNpcReport } from '../../js/ship-npc-access.js';

const box = (x0, z0, x1, z1) => ({ min: { x: x0, y: 0, z: z0 }, max: { x: x1, y: 5, z: z1 } });

test('cone: ahead in reach yes, behind no, very close any angle', () => {
  assert.ok(inCone(0, 0, 0, 1, 0, 4, 5.25, 60, 1.75));
  assert.ok(!inCone(0, 0, 0, 1, 0, -4, 5.25, 60, 1.75));
  assert.ok(inCone(0, 0, 0, 1, 0, -1.5, 5.25, 60, 1.75));
  assert.ok(!inCone(0, 0, 0, 1, 4, 1, 5.25, 60, 1.75));   // ~76 deg off
  assert.ok(inCone(0, 0, 0, 1, 3, 4, 5.25, 60, 1.75));    // ~37 deg
  assert.ok(!inCone(0, 0, 0, 1, 0, 9, 5.25, 60, 1.75));   // out of reach
});

test('segment vs box', () => {
  assert.ok(segHitsBox(0, 0, 10, 0, box(4, -1, 6, 1)));
  assert.ok(!segHitsBox(0, 0, 10, 0, box(4, 2, 6, 3)));
  assert.ok(!segHitsBox(0, 0, 3, 0, box(4, -1, 6, 1)));
});

test('placement: outside >= 70 %, inside-collider and blocked walks fail', () => {
  const walls = [box(10, -2, 14, 2)];
  const ok = placementReport([{ x: 3, z: 3 }, { x: -4, z: 2 }, { x: 0, z: -6 }, { x: 1, z: 1, inside: true }], walls, [0, 0]);
  assert.equal(ok.outside, 3); assert.ok(ok.pass);
  const clipped = placementReport([{ x: 12, z: 0 }], walls, [0, 0]);
  assert.deepEqual(clipped.inside, [0]); assert.ok(!clipped.pass);
  const blocked = placementReport([{ x: 16, z: 0 }], walls, [0, 0]);
  assert.deepEqual(blocked.unreachable, [0]);
  const mostlyIn = placementReport([{ x: 1, z: 1, inside: true }, { x: 2, z: 1, inside: true }, { x: 3, z: 3 }], walls, [0, 0]);
  assert.ok(mostlyIn.outsideFrac < 0.7 && !mostlyIn.pass);
  const far = placementReport([{ x: 99, z: 0 }], [], [0, 0]);
  assert.deepEqual(far.badSpawn, [0]);
  const steep = placementReport([{ x: 3, z: 0 }], [], [0, 0], { slopeAt: () => 0.5 });
  assert.deepEqual(steep.badSpawn, [0]);
});

import { pickRelocation } from '../../js/ship-npc-access.js';
test('Q49 pickRelocation: nearest ok within range, else -1', () => {
  const c = [{ x: 1, z: 0, ok: false }, { x: 0, z: 2, ok: true }, { x: 3, z: 0, ok: true }, { x: 0.5, z: 0, ok: true }];
  assert.equal(pickRelocation(0, 0, c, 4), 3);
  assert.equal(pickRelocation(0, 0, c.slice(0, 3), 4), 1);
  assert.equal(pickRelocation(0, 0, c.slice(0, 1), 4), -1);
  assert.equal(pickRelocation(0, 0, [{ x: 5, z: 0, ok: true }], 4), -1);
  assert.equal(pickRelocation(0, 0, [], 4), -1);
  assert.equal(pickRelocation(0, 0, [{ x: 2, z: 0, ok: true }, { x: 0, z: 2, ok: true }], 2), 0);   // exactly at range counts; tie keeps first
});

test('deckNpcReport: shell walls ignored, solid boxes and out-of-bounds flagged', () => {
  const bounds = { min: { x: -10, y: 0, z: -10 }, max: { x: 10, y: 5, z: 10 } };
  const walls = [{ name: 'wallL', min: { x: -11, y: 0, z: -10 }, max: { x: -10, y: 5, z: 10 } }, { name: 'store-shelf', min: { x: 2, y: 0, z: 2 }, max: { x: 4, y: 1, z: 4 } },
    { name: 'mouthField', field: true, min: { x: -10, y: 0, z: 9 }, max: { x: 10, y: 5, z: 10 } }, { name: 'high', min: { x: -5, y: 3, z: -5 }, max: { x: -3, y: 4, z: -3 } }];
  const rep = deckNpcReport([{ x: 0, z: 0 }, { x: 3, z: 3 }, { x: 3.1, z: 4.3 }, { x: -4, z: -4 }, { x: 9.99, z: 0 }], walls, bounds, 0.2, 0.5);
  assert.deepEqual(rep.unreachable, [1]); assert.deepEqual(rep.outside, [4]); assert.ok(!rep.pass);
  assert.ok(deckNpcReport([{ x: 0, z: 0 }], walls, bounds, 0.2, 0.5).pass);
});

// B-A24: the 11-27 hut is 4.5 x 4 H inside (7.875 x 7.0 m interior, 0.9 m walls): an NPC on the doorstep is fine, one inside a wall slab is not, and the 3 H + 60 deg prompt cone holds at 2 H
test('B-A24 hut walls: doorstep outside passes, inside a wall slab fails, indoor NPCs are skipped', () => {
  const hx = 7.875 / 2 + 0.9, hz = 7.0 / 2 + 0.9;      // outer half-extents of one hut (wall thickness 0.9 m)
  const walls = [{ min: { x: -hx, y: 0, z: -hz }, max: { x: -hx + 0.9, y: 5.95, z: hz } }, { min: { x: hx - 0.9, y: 0, z: -hz }, max: { x: hx, y: 5.95, z: hz } },
    { min: { x: -hx, y: 0, z: -hz }, max: { x: hx, y: 5.95, z: -hz + 0.9 } }, { min: { x: -hx, y: 0, z: hz - 0.9 }, max: { x: hx, y: 5.95, z: hz } }].map((b) => ({ min: b.min, max: b.max }));
  const cx = 30, shifted = walls.map((b) => ({ min: { x: b.min.x + cx, y: b.min.y, z: b.min.z }, max: { x: b.max.x + cx, y: b.max.y, z: b.max.z } }));
  const door = placementReport([{ x: cx, z: hz + 1.5, y: 0 }], shifted, [0, 0]);
  assert.equal(door.inside.length, 0);
  const wall = placementReport([{ x: cx + hx - 0.4, z: 0, y: 0 }], shifted, [0, 0]);
  assert.deepEqual(wall.inside, [0]);
  const indoors = placementReport([{ x: cx, z: 0, y: 0, inside: true }, { x: 0, z: 5, y: 0 }], shifted, [0, 0]);
  assert.equal(indoors.outside, 1); assert.deepEqual(indoors.inside, []);
  assert.ok(inCone(0, 0, 0, 1, 0, 3.5, 3 * 1.75, 60, 1.75) && inCone(0, 0, 0, 1, 0, 5.2, 3 * 1.75, 60, 1.75) && !inCone(0, 0, 0, 1, 0, 5.4, 3 * 1.75, 60, 1.75 / 1));
});
