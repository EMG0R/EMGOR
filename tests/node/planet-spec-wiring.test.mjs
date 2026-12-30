import test from 'node:test';
import assert from 'node:assert/strict';
import { planetSpec, applySpecRules, hasStructure, scaledHutCount, unbuiltIn } from '../../js/ship-planet-gen.js';

test('starter forces store711 + village, stays <= 3, keeps others', () => {
  for (let i = 0; i < 60; i++) {
    const sp = applySpecRules(planetSpec('p' + i, { biome: i % 3 === 0 ? 'icy' : 'lava' }), 'x', true);
    assert.ok(sp.structures.includes('store711') && sp.structures.includes('village'));
    assert.ok(sp.structures.length <= 3);
    assert.equal(new Set(sp.structures).size, sp.structures.length);
  }
});
test('non-starter spec unchanged', () => {
  const s = planetSpec('abc', { biome: 'sea' }), r = applySpecRules(s, 'abc', false);
  assert.deepEqual(r.structures, s.structures);
});
test('cvs follows store711; missing spec lists all', () => {
  assert.equal(hasStructure({ structures: ['store711'] }, 'cvs'), true);
  assert.equal(hasStructure({ structures: ['hub'] }, 'cvs'), false);
  assert.equal(hasStructure({ structures: ['hub'] }, 'hub'), true);
  assert.equal(hasStructure(null, 'village'), true);
});
test('hut count scales, floor 4', () => {
  assert.equal(scaledHutCount(7, 1), 7);
  assert.equal(scaledHutCount(5, 0.4), 4);
  assert.equal(scaledHutCount(9, 1.6), 14);
  assert.equal(scaledHutCount(9, 99), 14);
});
test('unbuiltIn: nothing is listed but unbuilt (P2: shrine / tower / well removed from the table)', () => { assert.deepEqual(unbuiltIn({ structures: ['hub', 'well', 'tower'] }), []); });

// ── W2-P A1 / P1: material contrast. planetSpec(...).materials {a, b, accent} must never collapse into one hue. ──
import fs from 'node:fs';
import { planetSpec as pSpec, labDist, MAT_MIN_DE } from '../../js/ship-planet-gen.js';
import * as GL from '../../js/galaxy-layout.js';
import * as PAL from '../../js/galaxy-pal.js';

const galaxy = JSON.parse(fs.readFileSync(new URL('../../galaxy.json', import.meta.url), 'utf8'));
const tree = GL.buildTree(galaxy, () => {});
const allNodes = tree.drawOrder.slice();      // the 54 planets (the root is the black hole)
// same per-node ramp as js/galaxy3d.js:185: the family ramp with one shared hue (+-0.025) / lightness (+-0.04) wobble from the node's own '::tint' stream
function rgb2hsl(h) { const r = ((h >> 16) & 255) / 255, g = ((h >> 8) & 255) / 255, b = (h & 255) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let hh = 0, s = 0; if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh /= 6; } return [hh, s, l]; }
function hsl2hex(h, s, l) { const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255); }
function nodePalette(node) {
  const idn = PAL.identityFor(node), fam = PAL.PALETTES[idn.famIdx], dh = idn.dh, dl = idn.dl;      // D2: children inherit the parent family
  const ramp = fam.ramp.map((c) => { const [h, s, l] = rgb2hsl(c); return hsl2hex(((h + dh) % 1 + 1) % 1, s, Math.max(0.05, Math.min(0.95, l + dl))); });
  return { ramp, accent: fam.acc, family: fam.name };
}
test('A1: every galaxy node x 200 seeds: Lab(a,b), Lab(a,accent), Lab(b,accent) >= 25; ground vs canopy >= 20', () => {
  assert.equal(allNodes.length, 54, 'galaxy node count');
  let worst = 1e9, worstAt = '', n = 0;
  for (const node of allNodes) {
    const pal = nodePalette(node);
    for (let s = 0; s < 200; s++) {
      const m = pSpec(String(node.id) + (s ? '#' + s : ''), { biome: 'lush', palette: pal }).materials, ab = labDist(m.a, m.b), aa = labDist(m.a, m.accent), ba = labDist(m.b, m.accent);
      const mn = Math.min(ab, aa, ba); n++;
      if (mn < worst) { worst = mn; worstAt = node.id + '#' + s + ' ' + pal.family; }
      assert.ok(ab >= MAT_MIN_DE && aa >= MAT_MIN_DE && ba >= MAT_MIN_DE, `${node.id}#${s} ${pal.family}: a-b ${ab.toFixed(1)} a-acc ${aa.toFixed(1)} b-acc ${ba.toFixed(1)}`);
      assert.ok(ab >= 20, 'ground (a) vs canopy (b)');
    }
  }
  console.log(`# materials: ${n} (node, seed) pairs, worst pairwise Lab distance ${worst.toFixed(1)} at ${worstAt}`);
});
test('A1: materials stay inside the pinned family (a, b are mixes of the planet\'s own deep / lo stops)', () => {
  for (const f of PAL.PALETTES) {
    const m = pSpec('hue', { biome: 'lush', palette: { ramp: f.ramp, accent: f.acc } }).materials, hue = (h) => rgb2hsl(h)[0];
    const d = (x, y) => { const e = Math.abs(x - y); return Math.min(e, 1 - e); };
    assert.ok(d(hue(m.a), hue(f.ramp[1])) < 0.03 && d(hue(m.b), hue(f.ramp[0])) < 0.03, f.name);
    assert.equal(m.accent, f.acc);
  }
});

// ── W3-L: planet spec materials reach ship-world (7/11, Burger House, CVS). createWorld needs a real THREE.Group (not in the stub), so: the ship.js hook text, the builders' colours, tonesFor. ──
import { loadThree } from './_three-env.mjs';
{
  const { THREE } = await loadThree();
  const WW = await import('../../js/ship-world.js'), DV = WW._dev;
  const mat = { a: 0x336699, b: 0x224466, accent: 0x11FF22 }, mt = WW.tonesFor(mat), dflt = WW.tonesFor(null);
  const hexSet = (g) => { const c = g.attributes.color.array, set = new Set(); for (let i = 0; i < c.length; i += 3) set.add(((Math.round(c[i] * 255) << 16) | (Math.round(c[i + 1] * 255) << 8) | Math.round(c[i + 2] * 255))); return set; };
  const kinds = { '7/11': (m) => DV.buildStoreGeomsH(THREE, { dims: DV.PD, mat: m }), 'Burger House': (m) => DV.buildBurgerGeoms(THREE, m), CVS: (m) => DV.buildCvsGeoms(THREE, m) };
  for (const k of Object.keys(kinds)) test(`${k} builder takes the spec materials (wall, floor, accent) and drops the static ones`, () => {
    const withM = kinds[k](mat), body = hexSet(withM.body), emi = hexSet(withM.emi), all = new Set([...body, ...emi]), base = kinds[k](null), baseAll = new Set([...hexSet(base.body), ...hexSet(base.emi)]);
    assert.ok(body.has(mt.wall) && body.has(mt.floor), 'wall + floor roles in the body');
    assert.ok(all.has(mt.accent), 'accent role present');
    assert.ok(!all.has(dflt.accent) && !all.has(dflt.wall), 'no static accent / wall left');
    assert.ok(baseAll.has(dflt.accent) || baseAll.has(dflt.wall), 'no-spec build still uses the static roles');
  });
  test('tonesFor: spec -> distinct roles keyed by the three colours; null -> static', () => {
    assert.notEqual(mt.key, dflt.key); assert.equal(mt.accent, mat.accent); assert.notEqual(mt.wall, mt.floor);
    assert.equal(WW.tonesFor({ a: 1, b: 2 }).key, 'dusk', 'incomplete spec falls back');
  });
  test('ship.js createWorld hands the spec materials to ship-world (mods.materialsFor)', () => {
    const src = fs.readFileSync(new URL('../../js/ship.js', import.meta.url), 'utf8');
    assert.ok(/materialsFor:\s*function\s*\(nd\)\s*\{\s*var sp = specOf\(nd\);\s*return sp && sp\.materials;/.test(src));
    const w = fs.readFileSync(new URL('../../js/ship-world.js', import.meta.url), 'utf8');
    assert.ok(/mods\.materialsFor\(nd\)/.test(w) && /rethemeAssets\(matSpec\(node\)\)/.test(w), 'world.attach rebuilds the assets for a new planet palette');
  });
}

// ── W4-G P2: structure table = the five built kinds; every planet with land lists 2-3 distinct types ──
import { STRUCTURE_KINDS, structureSet, siteDirFor } from '../../js/ship-planet-gen.js';
test('P2: STRUCTURE_KINDS has only built kinds; no spec ever lists shrine / tower / well', () => {
  assert.deepEqual(STRUCTURE_KINDS, ['store711', 'burger', 'cvs', 'village', 'hub']);
  const biomes = ['rocky', 'lush', 'icy', 'lava', 'sea'], cnt = { 2: 0, 3: 0 };
  for (let i = 0; i < 400; i++) for (const b of biomes) {
    const s = structureSet('pp' + i, { biome: b });
    assert.ok(s.length >= 2 && s.length <= 3, b + ' ' + i + ' ' + s.join());
    assert.equal(new Set(s).size, s.length);
    assert.ok(!s.some((k) => ['shrine', 'tower', 'well'].includes(k)), s.join());
    assert.ok(!(s.includes('store711') && s.includes('cvs')), 'a 7/11 already brings the CVS: ' + s.join());
    cnt[s.length]++;
  }
  assert.ok(cnt[2] > 200 && cnt[3] > 200, JSON.stringify(cnt));
  assert.deepEqual(structureSet('gas1', { biome: 'gas' }), []);
});
// ── W4-G P3 (A02): site seed is a pure function of the planet id ──
test('P3: siteDirFor(id) is a unit vector, identical on repeat, differs across planets, independent of approach / stored state', () => {
  const ids = allNodes.map((n) => String(n.id)), seenKey = new Set();
  const g = globalThis; const had = 'localStorage' in g;
  const approaches = [{ x: 5, y: 0, z: 0 }, { x: -3, y: 2, z: 9 }];
  const lists = approaches.map((ap, i) => {
    g.localStorage = { getItem: () => JSON.stringify([ap.x / 9, ap.y / 9, 0.1 * i]), setItem() {} };      // the old per-client store: must not matter any more
    return ids.map((id) => siteDirFor(id).map((v) => +v.toFixed(5)).join(','));
  });
  if (!had) delete g.localStorage;
  assert.equal(ids.length, 54);
  assert.deepEqual(lists[0], lists[1], 'two simulated approach directions -> identical site list for 54 nodes');
  for (const id of ids) { const v = siteDirFor(id); assert.ok(Math.abs(Math.hypot(v[0], v[1], v[2]) - 1) < 1e-9); seenKey.add(v.join(',')); }
  assert.equal(seenKey.size, 54, 'distinct per planet');
});
test('P3: ship-planet.js siteFor reads only the planet id (no approach, no localStorage)', () => {
  const src = fs.readFileSync(new URL('../../js/ship-planet.js', import.meta.url), 'utf8');
  const a = src.indexOf('function siteFor('), body = src.slice(a, src.indexOf('ps.siteFor', a));
  assert.match(body, /PGEN\.siteDirFor\(String\(n\.id\)\)/);
  assert.doesNotMatch(body.replace(/\/\/.*$/gm, ''), /localStorage|shipPos\.|anchor\.position|Math\.random/);
});
