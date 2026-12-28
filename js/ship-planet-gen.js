// ship-planet-gen.js — pure seeded "planet = level" axes (docs/TWINK-QUEUE.md P01). No Math.random, no DOM, no THREE.
//   planetSpec(seed, look) -> { structures[<=3], materials{a,b,accent}, density, mobFamily{kinds[2-3], nightBias}, pokemansFamily{types[2], sizeBand, motif}, eventSlot }
//   look = { biome: 0..1 | 'rocky'|'lush'|'icy'|'gas'|'lava'|'sea' (or look.kind), palette: { ramp:[5], accent|acc, sea, atmo } }
//     numeric biome follows the shader uLook: [0,1/3) rocky, [1/3,2/3) lush, else icy. Palette colours may be 0xRRGGBB, '#rrggbb' or anything with getHex() (THREE.Color); materials come back as 0xRRGGBB numbers.
//   structureSet(seed, look) / familyOf(seed, look) are thin wrappers; describeSpec(spec) -> one short lowercase HUD line.
// Seeded hash = same FNV-1a as pokemans-gen.js (hashStr there is module-private, so it is copied here). MOB_SETS / MOB_BASEW lists and SIG_PARTS are copied from ship-enemies.js / pokemans-gen.js (not exported; ship-enemies pulls THREE).
import { TYPES, BIOME_TYPE } from './pokemans-gen.js';

export const STRUCTURE_KINDS = ['store711', 'burger', 'cvs', 'village', 'hub'];      // P2 (W4-G): shrine / tower / well removed from the table; the F interaction + site placement they need live in ship.js / ship-world.js (not built; the village already has the well, the 7/11 mast is the tower)
export const MOB_KINDS = ['kreeper', 'ender', 'zomby', 'skelly', 'brute', 'lurker', 'skitter'];   // same order as ship-enemies.js MOB_KINDS
const MOB_SETS = { rocky: ['zomby', 'skelly', 'brute', 'lurker'], lush: ['zomby', 'kreeper', 'skitter', 'lurker'], icy: ['skelly', 'ender', 'brute', 'skitter'], exotic: MOB_KINDS };
const SIG_PARTS = ['fin', 'spike', 'shell', 'tail', 'horn', 'glow', 'tentacle', 'claw', 'eye'];
export const MOTIFS = SIG_PARTS;
export const SIZE_BANDS = ['small', 'mid', 'large'];
export const EVENT_SLOTS = 7;
export const MAX_STRUCTURES = 3;
const NEUTRAL_RAMP = [0x3C2960, 0x8B6FC2, 0xA28AD3, 0xB9A5E3, 0xF0ECF9];
const NEUTRAL_ACCENT = 0xF2E8FF;
const BIOMES = ['rocky', 'lush', 'icy', 'gas', 'lava', 'sea'];
// structure pick weights per biome (store711 is forced separately on lush/rocky)
const POOL = {
  lush:  { burger: 3, cvs: 3, village: 3, hub: 2 },
  rocky: { burger: 2, cvs: 3, village: 2, hub: 3 },
  icy:   { store711: 2, burger: 2, cvs: 2, village: 2, hub: 2 },
  lava:  { store711: 1, cvs: 1, village: 1, hub: 2 },
  sea:   { store711: 2, burger: 2, cvs: 1, village: 3, hub: 1  }
};
const BASE_DENSITY = { lush: 1.15, rocky: 0.85, icy: 0.8, lava: 0.7, sea: 1.0, gas: 1.0 };

function hashStr(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry(a) { return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const seedOf = (s) => (typeof s === 'number' && isFinite(s) ? (s >>> 0) : hashStr(s));
const rngFor = (seed, salt) => mulberry(hashStr(seedOf(seed) + ':pgen:' + salt));
const pick = (r, arr) => arr[Math.min(arr.length - 1, Math.floor(r() * arr.length))];

function toHex(c, dflt) {
  if (typeof c === 'number' && isFinite(c)) return c & 0xFFFFFF;
  if (typeof c === 'string') { const m = /^#?([0-9a-f]{6})$/i.exec(c.trim()); if (m) return parseInt(m[1], 16); }
  if (c && typeof c.getHex === 'function') { const v = c.getHex(); if (typeof v === 'number' && isFinite(v)) return v & 0xFFFFFF; }
  return dflt;
}
function normLook(look) {
  look = look || {};
  let b = look.biome != null ? look.biome : look.kind, kind = 'lush';
  if (typeof b === 'string' && BIOMES.indexOf(b) >= 0) kind = b;
  else if (typeof b === 'number' && isFinite(b)) kind = b < 1 / 3 ? 'rocky' : b < 2 / 3 ? 'lush' : 'icy';
  const pal = look.palette || {};
  const ramp = [];
  const src = Array.isArray(pal.ramp) ? pal.ramp : [];
  for (let i = 0; i < 5; i++) ramp.push(toHex(src[i], NEUTRAL_RAMP[i]));
  const accent = toHex(pal.accent != null ? pal.accent : pal.acc, NEUTRAL_ACCENT);
  return { kind, ramp, accent };
}

function wpick(r, weights, exclude) {
  let tot = 0, k;
  for (k in weights) if (exclude.indexOf(k) < 0) tot += weights[k];
  if (tot <= 0) return null;
  let x = r() * tot;
  for (k in weights) { if (exclude.indexOf(k) >= 0) continue; x -= weights[k]; if (x < 0) return k; }
  for (k in weights) if (exclude.indexOf(k) < 0) return k;
  return null;
}

const sibling = (out) => (out.indexOf('store711') >= 0 ? out.concat('cvs') : out.indexOf('cvs') >= 0 ? out.concat('store711') : out);      // 7/11 and CVS are one site (hasStructure)
function buildStructures(seed, kind) {
  if (kind === 'gas') return [];
  const r = rngFor(seed, 'struct'), pool = POOL[kind] || POOL.lush;
  const u = r(), n = u < 0.45 ? 2 : 3;      // P2: every planet with land lists 2-3 structure types
  const out = [];
  if (kind === 'lush' || kind === 'rocky') out.push('store711');
  while (out.length < n) { const k = wpick(r, pool, sibling(out)); if (!k) break; out.push(k); }      // a 7/11 already brings the CVS (hasStructure): never list both as two kinds
  // variety: a village rarely shares a planet with a hub (70 %); drop the hub, refill from the pool
  if (out.indexOf('village') >= 0 && out.indexOf('hub') >= 0 && r() < 0.7) {
    out.splice(out.indexOf('hub'), 1);
    if (out.length < n) { const k = wpick(r, pool, sibling(out).concat('hub')); if (k) out.push(k); }
  }
  return out.slice(0, MAX_STRUCTURES);
}


// W2-P A1: two materials + one accent that never collapse into one hue. a = the ground (the lo stop, a touch toward deep), b = the canopy / hill dark (the deep stop pulled a little toward lo),
// accent = the family accent, untouched. Every pick is a stop of the planet's own ramp (or a mix of two stops), so the hue stays inside the pinned galaxy-pal family. Seed only varies the mix.
// Contract (tests/node/planet-gen.test.mjs): CIELAB distance a-b, a-accent, b-accent all >= MAT_MIN_DE.
export const MAT_MIN_DE = 25;
function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
export function hexLab(h) {
  const r = lin((h >> 16) & 255), g = lin((h >> 8) & 255), b = lin(h & 255);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, y = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
export function labDist(h1, h2) { const p = hexLab(h1), q = hexLab(h2); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
function mixRgb(a, b, t) {
  const ch = (s) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
function pickMaterials(seed, L) {
  const rm = rngFor(seed, 'mat'), u1 = rm(), u2 = rm(), R = L.ramp, acc = L.accent;
  let best = null, bs = -1;
  // candidate (a, b) pairs, seeded order: deeper / lighter variants first; the first pair that clears the contrast floor wins, else the widest
  const ta = [0.0, 0.08, 0.16], tb = [0.0, 0.1, 0.2];
  const ia = Math.floor(u1 * 3), ib = Math.floor(u2 * 3);
  for (let k = 0; k < 9; k++) {
    const a = mixRgb(R[1], R[0], ta[(ia + Math.floor(k / 3)) % 3]), b = mixRgb(R[0], R[1], tb[(ib + k) % 3]);
    const m = Math.min(labDist(a, b), labDist(a, acc), labDist(b, acc));
    if (m >= MAT_MIN_DE + 3) return { a, b, accent: acc };
    if (m > bs) { bs = m; best = { a, b, accent: acc }; }
  }
  return best;
}

export function planetSpec(seed, look) {
  const L = normLook(look), kind = L.kind;
  const structures = buildStructures(seed, kind);
  const materials = pickMaterials(seed, L);
  const rd = rngFor(seed, 'dens');
  const density = Math.round(Math.max(0.4, Math.min(1.6, (BASE_DENSITY[kind] || 1) + (rd() - 0.5) * 0.7)) * 100) / 100;
  const rmob = rngFor(seed, 'mob');
  const set = MOB_SETS[kind] || MOB_SETS.exotic, nk = rmob() < 0.5 ? 2 : 3, kinds = [];
  while (kinds.length < nk) { const k = pick(rmob, set); if (kinds.indexOf(k) < 0) kinds.push(k); }
  const nightBias = Math.round((0.5 + rmob()) * 100) / 100;
  const rp = rngFor(seed, 'poke'), t1 = BIOME_TYPE[kind] || pick(rp, TYPES);
  let t2 = pick(rp, TYPES); if (t2 === t1) t2 = TYPES[(TYPES.indexOf(t2) + 1) % TYPES.length];
  const u = rp(), sizeBand = u < 0.3 ? 'small' : u < 0.75 ? 'mid' : 'large';
  const motif = pick(rp, MOTIFS);
  const eventSlot = Math.floor(rngFor(seed, 'event')() * EVENT_SLOTS);
  return { structures, materials, density, mobFamily: { kinds, nightBias }, pokemansFamily: { types: [t1, t2], sizeBand, motif }, eventSlot };
}

export const structureSet = (seed, look) => planetSpec(seed, look).structures;
export const familyOf = (seed, look) => { const s = planetSpec(seed, look); return { mobFamily: s.mobFamily, pokemansFamily: s.pokemansFamily }; };

export function accentName(hex) {
  const r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (mx > 0.88 && d < 0.2) return 'pale';
  if (d < 0.08) return mx < 0.4 ? 'dusk' : 'ash';
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 12 || h >= 345) return 'rose';
  return ['ember', 'amber', 'gold', 'lime', 'mint', 'teal', 'sky', 'indigo', 'violet', 'magenta'][Math.min(9, Math.floor((h - 12) / 33.3))] || 'rose';
}
export function describeSpec(spec) {
  if (!spec) return 'unknown';
  const n = spec.structures ? spec.structures.length : 0;
  const kinds = spec.mobFamily && spec.mobFamily.kinds ? spec.mobFamily.kinds.slice(0, 2).join('+') : 'quiet';
  const s = (n ? n + (n === 1 ? ' structure' : ' structures') : 'no structures') + ' · ' + accentName(spec.materials ? spec.materials.accent : NEUTRAL_ACCENT) + ' accent · ' + kinds + ' nights';
  return s.toLowerCase().slice(0, 80);
}

// ── P02 wiring helpers (pure) ──
// applySpecRules(spec, planetId, isStarter) -> new spec; the starter planet always lists store711 + village (first-steps chain), other kinds fill the rest up to MAX_STRUCTURES.
export function applySpecRules(spec, planetId, isStarter) {
  if (!spec) return spec;
  const out = Object.assign({}, spec, { structures: (spec.structures || []).slice() });
  if (isStarter) {
    const forced = ['store711', 'village'], rest = out.structures.filter((k) => forced.indexOf(k) < 0 && k !== 'cvs');      // the forced 7/11 already brings the CVS
    out.structures = forced.concat(rest).slice(0, MAX_STRUCTURES);
    out.forced = forced.slice();
  }
  return out;
}
// hasStructure(spec, kind): CVS rides on store711 (a planet with a 7/11 always has a CVS); a missing spec lists everything (old behaviour).
export function hasStructure(spec, kind) {
  if (!spec || !spec.structures) return true;
  const s = spec.structures;
  if (kind === 'cvs') return s.indexOf('cvs') >= 0 || s.indexOf('store711') >= 0;
  return s.indexOf(kind) >= 0;
}
// scaledHutCount(base, density): 0.4..1.6 x the unscaled count. Floor 4 (ship-village returns null below 4 huts; the queue asked for 3).
export function scaledHutCount(base, density) {
  const d = Math.max(0.4, Math.min(1.6, +density || 1));
  return Math.max(4, Math.round(base * d));
}
// unbuilt kinds in a spec (P02b builds them)
export const UNBUILT_KINDS = [];      // P2: shrine / tower / well dropped from the table; nothing is listed but unbuilt now
export const unbuiltIn = (spec) => (spec && spec.structures ? spec.structures.filter((k) => UNBUILT_KINDS.indexOf(k) >= 0) : []);

// ── P3 (A02): site seed. The first outpost / 7/11 pad / village / hub / CVS / Burger sites all hang off ONE planet-local direction. It used to be the pilot's approach
// direction (per client, remembered in localStorage); it is now a pure function of the planet id (+ the spec seed when the caller has one), so every client builds the same layout.
export function siteDirFor(id, specSeed) {
  const r = rngFor(String(id) + (specSeed != null ? '#' + specSeed : ''), 'site'), z = r() * 2 - 1, ph = r() * 6.283185307179586, rr = Math.sqrt(1 - z * z);
  return [rr * Math.cos(ph), z, rr * Math.sin(ph)];
}
