// B-D12 (D15 guard): pure modules never call Math.random (seeded or caller-supplied u only), and ship-foot's per-frame step allocates nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const JS = new URL('../../js/', import.meta.url);
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[\s;,{}()])\/\/.*$/gm, '$1');
const PURE = ['pokemans-gen', 'ship-planet-gen', 'ship-event-planet', 'ship-range', 'pokemans-catch', 'pokemans-wild', 'ship-music', 'ship-depth', 'smash-bot', 'smash-engine'];
// plus every js/*.js whose first 5 lines call it "pure" (not "impure"/"not pure")
for (const f of readdirSync(JS)) {
  if (!f.endsWith('.js')) continue; const n = f.slice(0, -3);
  if (PURE.includes(n)) continue;
  const head = readFileSync(new URL(f, JS), 'utf8').split('\n').slice(0, 5).join('\n');
  if (/\bpure\b/i.test(head) && !/(not|im)\s*pure/i.test(head)) PURE.push(n);
}
const KNOWN = { 'ship-village': 'js/ship-village.js:625 golum pause uses Math.random (header says pure sim); not seeded, clients diverge' };
for (const n of PURE) {
  const url = new URL(n + '.js', JS);
  if (!existsSync(url)) { test(`no Math.random: ${n}`, { skip: 'missing' }, () => {}); continue; }
  const src = readFileSync(url, 'utf8');
  const known = KNOWN[n];
  test(`no Math.random: ${n}`, known ? { todo: known } : {}, () => {
    const hits = strip(src).split('\n').map((l, i) => /Math\.random\s*\(/.test(l) ? i + 1 : 0).filter(Boolean);
    assert.deepEqual(hits, [], `${n}.js Math.random at lines ${hits.join(',')}`);
  });
}

// per-frame allocation guard: footStep body (brace-matched) may not `new THREE.Vector3(` / `new THREE.Quaternion(` / `.clone()`; frozen count measured 2026-12-08: footStep 2 = the lazy CAMDBG debug init at ship-foot.js:300
function body(src, name) {
  const at = src.search(new RegExp('function\\s+' + name + '\\s*\\(')); if (at < 0) return null;
  let i = src.indexOf('{', at), d = 0, j = i; for (; j < src.length; j++) { const c = src[j]; if (c === '{') d++; else if (c === '}' && --d === 0) break; }
  return strip(src.slice(i, j + 1));
}
const FOOT = readFileSync(new URL('ship-foot.js', JS), 'utf8');
const ALLOC = /new\s+(?:THREE\.|T\.)?(?:Vector3|Quaternion)\s*\(|\.clone\s*\(\s*\)/g;
const FROZEN = { footStep: 2, flightStep: 0, groundStep: 0 };
for (const [fn, max] of Object.entries(FROZEN)) {
  const b = body(FOOT, fn);
  if (b == null) { if (fn === 'footStep') test('ship-foot footStep exists', () => assert.fail('function footStep not found')); else test(`alloc guard ${fn}`, { skip: 'function not present' }, () => {}); continue; }
  const n = (b.match(ALLOC) || []).length;
  test(`per-frame alloc guard ${fn}: ${n} allocations (frozen <= ${max})`, () => assert.ok(n <= max, `${fn} allocates ${n} > ${max}`));
}
