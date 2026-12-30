import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as GL from '../../js/galaxy-layout.js';
import * as PAL from '../../js/galaxy-pal.js';

const data = JSON.parse(readFileSync(new URL('../../galaxy.json', import.meta.url), 'utf8'));
const src3d = readFileSync(new URL('../../js/galaxy3d.js', import.meta.url), 'utf8');
const T = GL.buildTree(data, () => {});
const parents = [T.root, ...T.drawOrder].filter((n) => n.kids.length > 0);

// the galaxy UI opens a text panel only for a leaf (applyRoute: kids.length > 0 -> focus, never overlay)
const hasPanel = (n) => n.kids.length === 0 && !n.launch && !!n.path;

test('galaxy.json: every parent exposes its children in the layout', () => {
  assert.ok(parents.length >= 9, 'parents: ' + parents.length);
  const byParent = {};
  for (const n of data.nodes) if (n.parent) (byParent[n.parent] = byParent[n.parent] || []).push(n);
  for (const p of parents) {
    const raw = byParent[p.id] || [];
    assert.deepEqual(p.kids.map((k) => k.id).sort(), raw.map((k) => k.id).sort(), 'kids of ' + p.id);   // = engine.listChildren(p.id)
    const declared = (data.nodes.find((n) => n.id === p.id) || {}).children;
    if (typeof declared === 'number') assert.equal(declared, p.kids.length, 'children count of ' + p.id);
    for (const k of p.kids) {
      assert.ok(k.id && typeof k.id === 'string', 'child id under ' + p.id);
      assert.ok(k.title && String(k.title).trim(), 'child title ' + k.id);
      assert.ok(T.byId[k.id] === k && T.byRoute[k.route] === k, 'child reachable by id + route ' + k.id);
      assert.ok(T.drawOrder.includes(k), 'child in drawOrder ' + k.id);
      assert.equal(k.parentNode, p);
    }
  }
});

test('children get a finite orbit slot in the layout', () => {
  for (const p of parents) for (const k of p.kids) {
    assert.ok(Number.isFinite(k.orbF) && k.orbF > 0 && k.orbF < 1, 'orbF ' + k.id);
    assert.ok(Number.isFinite(k.bodyR) && k.bodyR > 0, 'bodyR ' + k.id);
    assert.ok(k.bodyR < p.bodyR || p === T.root, 'child smaller than parent ' + k.id);
  }
});

test('no parent with children opens a panel (papers get their own child planet)', () => {
  // predicate is what the UI does: applyRoute + planet click both send a node with kids to focusTo, never openOverlay
  const ar = src3d.slice(src3d.indexOf('function applyRoute'), src3d.indexOf('function onHashChange'));
  assert.match(ar, /node === root \|\| node\.kids\.length > 0\)\s*\{\s*closeOverlay\(false\);\s*focusTo\(node/, 'applyRoute must focus (not open a panel) on a parent');
  assert.match(src3d, /if \(n && n\.kids\.length\) go\(n\.route\)/, 'click on a parent must navigate, not open');
  for (const p of parents) assert.equal(hasPanel(p), false, 'parent has a panel: ' + p.id);
  // a parent's own md (path) is allowed in data but is never shown; papers parent must expose each paper as a child
  const papers = T.byId['emgor.papers'];
  assert.ok(papers && papers.kids.length >= 2, 'papers parent has paper children');
});

test('every leaf is either a panel, a launch, or a read link', () => {
  for (const n of T.drawOrder) if (n.kids.length === 0) assert.ok(n.path || n.launch || n.read, 'dead leaf ' + n.id);
});

test('family: pure function of the node own id, always one of the ten', () => {
  const seen = new Set();
  for (const n of T.drawOrder) {
    const i = PAL.familyIndexForId(n.id);
    assert.ok(Number.isInteger(i) && i >= 0 && i < 10);
    assert.equal(PAL.familyIndexForId(n.id), i, 'deterministic ' + n.id);
    seen.add(i);
  }
  assert.ok(seen.size >= 8, 'roll covers the table: ' + seen.size);
});

// D2 (2026-12-27, built on the plan's recommendation): a child of a planet INHERITS its parent's family; hue + lightness re-roll inside it.
function hslOf(h) { const r = ((h >> 16) & 255) / 255, g = ((h >> 8) & 255) / 255, b = (h & 255) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let hh = 0, s = 0; if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh /= 6; } return [hh * 360, s, l]; }
// the node's mid ramp stop with its shared wobble applied, as galaxy3d.seedIdentity builds it (hue = family hue + dh)
function midHue(n) { const id = PAL.identityFor(n), f = PAL.PALETTES[id.famIdx]; return (hslOf(f.ramp[2])[0] + id.dh * 360 + 720) % 360; }
const hueDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const planets = T.drawOrder.filter((n) => n.parentNode && n.parentNode !== T.root);
test('D2 colour inheritance: every child node family == its parent family, hue differs >= 8 degrees, still inside the family', () => {
  assert.ok(planets.length >= 20, 'children: ' + planets.length);
  let minD = 1e9, maxOff = 0;
  for (const k of planets) {
    const p = k.parentNode, ik = PAL.identityFor(k), ip = PAL.identityFor(p);
    assert.equal(ik.famIdx, ip.famIdx, 'family of ' + k.id + ' vs parent ' + p.id);
    const d = hueDiff(midHue(k), midHue(p)); minD = Math.min(minD, d);
    assert.ok(d >= 8, 'hue diff ' + d.toFixed(2) + ' deg: ' + k.id + ' vs ' + p.id);
    assert.ok(Math.abs(ik.dh) <= PAL.TINT_DH_MAX + 1e-9 && Math.abs(ik.dl) <= PAL.TINT_DL_MAX + 1e-9, 'stays within the family wobble ' + k.id);
    maxOff = Math.max(maxOff, Math.abs(ik.dh) * 360);
  }
  console.log('# D2: ' + planets.length + ' children, min hue diff to parent ' + minD.toFixed(1) + ' deg, max drift from family hue ' + maxOff.toFixed(1) + ' deg');
});
test('D2: a top-level planet still rolls its family from its own id; the black hole child set spans the families', () => {
  const tops = T.drawOrder.filter((n) => n.parentNode === T.root), seen = new Set();
  for (const n of tops) { assert.equal(PAL.identityFor(n).famIdx, PAL.familyIndexForId(n.id), n.id); seen.add(PAL.identityFor(n).famIdx); }
  assert.ok(seen.size >= 5, 'top-level planets cover families: ' + seen.size);
});
test('D2: galaxy3d seeds identity through PAL.identityFor (one rule, no copy)', () => {
  assert.match(src3d, /PAL\.identityFor\(node\)/);
});

const PIN = [
  ['coral-sea',   [0x70271A, 0xD96D5A, 0xE78873, 0xF4A28C, 0xFDECE8], 0x2E8C8C, 0x7DE8F0, 0xFFE3C8],
  ['gilded',      [0x523C15, 0xB7852F, 0xD09F3D, 0xE8B84B, 0xF6E5BC], 0x6D4FA3, 0xF26BD8, 0xFFE9A8],
  ['mint-rose',   [0x255C47, 0x5FBF9A, 0x7FD3B0, 0x9FE6C5, 0xEBFAF3], 0xB5496B, 0xFFA7C4, 0xEAFFF2],
  ['tide-fire',   [0x502917, 0xB25A33, 0xC97241, 0xE08B4F, 0xF3D2BB], 0x2FB3A8, 0x63F2DC, 0xFFC894],
  ['lav-heath',   [0x3C2960, 0x8B6FC2, 0xA28AD3, 0xB9A5E3, 0xF0ECF9], 0x7FA893, 0xD9B8FF, 0xF2E8FF],
  ['ember-ice',   [0x49131F, 0xA32B44, 0xBD3850, 0xD6455C, 0xEDADB8], 0x3E6C99, 0xA8D8FF, 0xFF9AA8],
  ['absinthe',    [0x404F1A, 0x8FB03A, 0xAAC84D, 0xC4E060, 0xECF5CB], 0x7A4A8C, 0xE0A8F2, 0xF4FFB8],
  ['orchard',     [0x743B1B, 0xDB8E63, 0xE6A379, 0xF2B98F, 0xFCF1E8], 0x2F8C66, 0x8FF2C2, 0xFFE0C2],
  ['dune-sky',    [0x5C4321, 0xC29455, 0xD3AA72, 0xE3C08F, 0xFAF4EB], 0x3573B5, 0x7FB8FF, 0xFFEFC4],
  ['rose-quartz', [0x672A3E, 0xC97A94, 0xD991A6, 0xE8A8B8, 0xFAEBEF], 0x5C6FA8, 0x93A8F2, 0xFFD8E8],
];

test('the 10 original planet colour families are pinned (names, 5 stops, sea, atmo, accent)', () => {
  assert.equal(PAL.PALETTES.length, 10);
  PIN.forEach((p, i) => {
    const f = PAL.PALETTES[i];
    assert.deepEqual([f.name, f.ramp, f.sea, f.atmo, f.acc], p, 'family ' + i + ' ' + p[0]);
  });
});

test('galaxy3d uses galaxy-pal (one table, no copy)', () => {
  assert.match(src3d, /import \* as PAL from '\.\/galaxy-pal\.js'/);
  assert.doesNotMatch(src3d, /name: 'coral-sea'/);
  assert.match(src3d, /PAL\.familyIndexForId\(node\.id\)/);
});
