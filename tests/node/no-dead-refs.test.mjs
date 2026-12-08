// no-dead-refs: symbols removed by the 2026-11-27 spine cut must not reappear in js/*.js (js/_attic excluded).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../js');
// comment-only mentions in files owned by other builders ("were cut 2026-11-27" notes); drop from this list when those headers are reworded
const SKIP = new Set(['ship-space.js', 'ship-planet-tests.js']);
const DEAD = ['styleStep', 'stylesMod', 'bkTarget', 'blkFloor', 'convoy', 'derelict', 'missionBoard', 'crewPod', 'depthStack', 'mashup'];

test('no references to cut-feature symbols in js/*.js', () => {
  const hits = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js') && !SKIP.has(n))) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n');
    lines.forEach((l, i) => { for (const w of DEAD) if (l.includes(w)) hits.push(f + ':' + (i + 1) + ' ' + w); });
  }
  assert.deepEqual(hits, []);
});
