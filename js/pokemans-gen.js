// pokemans-gen.js — pure seeded species / individual / type chart / levelling for POKEMANS (docs/next-stage-plan.md A1).
// No Math.random, no DOM, no THREE: every output is a function of its seeds so two clients agree.
//   species(seedPlanet, kind, opts?) -> { id, name, tier, types[2], base{hp,atk,def,spd,sp}, bodyRecipe, moves[4] }
//        opts: { biome: 'lush'|'icy'|'gas'|'rocky'|'lava'|'sea', family: infusion family, tier: 1..5 }  (else derived from the seed)
//   individual(sp, seed)             -> { speciesId, iv{...}, size 0.8-1.3, shiny (1/256), hueFlip }
//   typeChart(universeSeed)          -> { types[8], beats{type:[2]}, weak{type:[2]}, mult(att, def) }
//   xpToLevel(xp) / xpForLevel(lv)   -> level 1..50 (cubic curve)
//   statsAt(sp, ind, level)          -> { hp, atk, def, spd, sp } at that level (iv applied)
import { name as lingoName } from './ship-lingo.js';

export const TYPES = ['leaf', 'frost', 'vapor', 'stone', 'ember', 'brine', 'spark', 'void'];
export const BIOME_TYPE = { lush: 'leaf', icy: 'frost', gas: 'vapor', rocky: 'stone', lava: 'ember', sea: 'brine' };
const BIOMES = Object.keys(BIOME_TYPE);
// infusion family (ship-items.js) -> second type
export const FAMILY_TYPE = { psy: 'void', stim: 'spark', down: 'brine', dis: 'vapor', weird: 'void', cozy: 'ember', glow: 'spark' };
const FAMILIES = Object.keys(FAMILY_TYPE);
export const STATS = ['hp', 'atk', 'def', 'spd', 'sp'];
export const MAX_LEVEL = 50;
export const GRAFT_STAT = { fin: 'spd', spike: 'atk', shell: 'def', glow: 'sp', lungs: 'hp' };
export const GRAFT_MAX = 6;
export const EFFECTS = ['burn', 'slow', 'shield', 'heal', 'flinch', 'launch', 'drain'];
const VERBS = ['bite', 'lash', 'burst', 'slam', 'rake', 'pulse', 'crash', 'sting', 'surge', 'snap', 'hex', 'rush'];
const TYPE_WORD = { leaf: 'Thorn', frost: 'Rime', vapor: 'Mist', stone: 'Grit', ember: 'Cinder', brine: 'Tide', spark: 'Volt', void: 'Null' };
// six body plans. PLAN_SPEC = data the follower kit (ship-human.js createPet) reads: legs / arms / tail / wings counts + proportion ranges; STAT_BIAS = base-stat multipliers per plan.
export const PLANS = ['quadruped', 'biped', 'floater', 'serpent', 'bird', 'blob'];
export const PLAN_SPEC = {
  biped:     { legs: [2, 2], arms: [2, 2], tail: [0, 1], wings: 0, head: [0.9, 1.3], limb: [0.8, 1.2], body: [0.9, 1.2] },
  quadruped: { legs: [4, 4], arms: [0, 0], tail: [1, 1], wings: 0, head: [0.8, 1.1], limb: [0.7, 1.1], body: [1.0, 1.4] },
  serpent:   { legs: [0, 0], arms: [0, 0], tail: [1, 1], wings: 0, head: [0.8, 1.2], limb: [0.8, 1.0], body: [1.4, 2.2], segs: [5, 9] },
  floater:   { legs: [0, 0], arms: [2, 6], tail: [0, 0], wings: 0, head: [1.0, 1.4], limb: [0.8, 1.6], body: [0.8, 1.1] },
  bird:      { legs: [2, 2], arms: [0, 0], tail: [1, 1], wings: 2, head: [0.8, 1.1], limb: [0.9, 1.5], body: [0.7, 1.0] },
  blob:      { legs: [0, 0], arms: [0, 4], tail: [0, 0], wings: 0, head: [0.0, 0.0], limb: [0.5, 0.9], body: [1.0, 1.5] }
};
const STAT_BIAS = {
  biped: { hp: 1, atk: 1.15, def: 1, spd: 1, sp: 0.95 }, quadruped: { hp: 1.15, atk: 1, def: 1.15, spd: 0.9, sp: 0.9 }, serpent: { hp: 0.95, atk: 1.2, def: 0.9, spd: 1.1, sp: 1 },
  floater: { hp: 0.9, atk: 0.8, def: 0.95, spd: 1, sp: 1.3 }, bird: { hp: 0.85, atk: 1, def: 0.8, spd: 1.35, sp: 1.05 }, blob: { hp: 1.35, atk: 0.9, def: 1.1, spd: 0.7, sp: 1 }
};
const PLAN_H = { biped: 1.25, quadruped: 1.0, serpent: 0.95, floater: 1.1, bird: 0.9, blob: 0.9 };      // median height multiplier per plan (H = one human height)
// 3-colour palette = indices into the planet's violet-anchored 5-stop ramp (+ 5 = the accent), resolved at render time by ship.js (ps.palette) so a POKEMANS always matches the world it stands in
export const PALETTE_SLOTS = 6;
const SIG_PARTS = ['fin', 'spike', 'shell', 'tail', 'horn', 'glow', 'tentacle', 'claw', 'eye'];

function hashStr(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry(a) { a |= 0; return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const seedOf = (s) => (typeof s === 'number' ? (s >>> 0) : hashStr(s));
const mix = (a, b) => (Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b ^ 0xC2B2AE35, 0x27D4EB2F)) >>> 0;
const ri = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));

// villagers that carry a team (pass 2b): every elder, and a seeded quarter of the other humans who live in a village
export const isTrainer = (role, seed) => role === 'elder' || (role !== 'dealer' && role !== 'cashier' && role !== 'clerk' && (hashStr(String(seed) + ':trainer') & 3) === 0);

export function typeChart(universeSeed) {
  const r = mulberry(seedOf(universeSeed) ^ 0x7C4A11), n = TYPES.length;
  // Each type beats 2 and is weak to 2: take two distinct non-zero offsets o1,o2 from a seeded cyclic order. Type at order position p beats
  // positions p+o1, p+o2; since offsets are fixed per chart, every type is hit by exactly 2 attackers (p-o1, p-o2) -> symmetric by construction.
  const ord = TYPES.slice(); for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = ord[i]; ord[i] = ord[j]; ord[j] = t; }
  const o1 = 1 + Math.floor(r() * 3), o2 = 1 + (o1 + Math.floor(r() * 2)) % 3; // two distinct offsets in 1..3: sums < 8, so no pair beats each way
  const beats = {}, weak = {};
  for (const t of TYPES) { beats[t] = []; weak[t] = []; }
  for (let p = 0; p < n; p++) for (const o of [o1, o2]) { const a = ord[p], d = ord[(p + o) % n]; beats[a].push(d); weak[d].push(a); }
  return { types: TYPES.slice(), beats, weak, mult(att, def) { return beats[att] && beats[att].indexOf(def) >= 0 ? 2 : (weak[att] && weak[att].indexOf(def) >= 0 ? 0.5 : 1); } };
}

// P03 planet family: the 3rd arg may be the family itself ({types[2], sizeBand, motif}, as planetSpec().pokemansFamily) or opts.pokemansFamily.
export const SIZE_BAND_K = { small: [0.6, 0.9], mid: [0.9, 1.2], large: [1.2, 1.6] };
const FAM_PAIR_P = 0.85, FAM_MOTIF_P = 0.75;      // standalone species(): chance of carrying the pair / motif (planetRoster forces exact counts)
export function species(seedPlanet, kind, opts) {
  opts = opts || {};
  const fam = opts.sizeBand && opts.types ? opts : (opts.pokemansFamily || null);
  const sd = mix(seedOf(seedPlanet), seedOf(kind || 'creature')), r = mulberry(sd ^ 0x5eed);
  const biome = BIOME_TYPE[opts.biome] ? opts.biome : BIOMES[ri(r, 0, BIOMES.length - 1)];
  const family = FAMILY_TYPE[opts.family] ? opts.family : FAMILIES[ri(r, 0, FAMILIES.length - 1)];
  let t1 = BIOME_TYPE[biome]; let t2 = FAMILY_TYPE[family]; if (t2 === t1) t2 = TYPES[(TYPES.indexOf(t1) + 1 + ri(r, 0, TYPES.length - 2)) % TYPES.length];
  let fk = 1, fMotif = null;      // own rng stream: the no-family draw sequence above/below is untouched
  if (fam) {
    const rf = mulberry(sd ^ 0xfa31), pair = opts._pair != null ? !!opts._pair : rf() < FAM_PAIR_P, motif = opts._motif != null ? !!opts._motif : rf() < FAM_MOTIF_P, band = SIZE_BAND_K[fam.sizeBand] || SIZE_BAND_K.mid;
    if (pair && fam.types && fam.types.length === 2) { const sw = rf() < 0.5; t1 = fam.types[sw ? 1 : 0]; t2 = fam.types[sw ? 0 : 1]; } else rf();
    fk = Math.round((band[0] + (band[1] - band[0]) * rf()) * 1000) / 1000; if (motif) fMotif = fam.motif;
  }
  const tier = Math.max(1, Math.min(5, (opts.tier | 0) || (1 + Math.floor(r() * r() * 5.999))));
  // base stats 20..120: tier sets the band, a seeded split moves points between stats (total budget ~ band)
  const lo = 20 + (tier - 1) * 8, hi = 60 + (tier - 1) * 15, base = {};
  for (const s of STATS) base[s] = Math.max(20, Math.min(120, Math.round(lo + (hi - lo) * Math.pow(r(), 0.8))));
  const nm = lingoName(sd ^ 0x0a11ce);
  const nSig = ri(r, 0, 2), sig = [];
  while (sig.length < nSig) { const p = SIG_PARTS[ri(r, 0, SIG_PARTS.length - 1)]; if (sig.indexOf(p) < 0) sig.push(p); }
  if (fMotif && sig.indexOf(fMotif) < 0) { if (sig.length >= 2) sig.pop(); sig.unshift(fMotif); }
  const bodyRecipe = { plan: PLANS[ri(r, 0, PLANS.length - 1)], seed: sd, segs: ri(r, 3, 7), limbs: ri(r, 0, 3) * 2, hue: Math.round(r() * 359), sig };
  Object.assign(bodyRecipe, bodyShape(bodyRecipe.plan, sd));
  if (fam) bodyRecipe.h = Math.round(bodyRecipe.h * fk * 100) / 100;
  { const bias = STAT_BIAS[bodyRecipe.plan], sk = Math.min(1.3, Math.max(0.8, 1.2 - 0.2 * bodyRecipe.h)); for (const st of STATS) { const sizeK = st === 'hp' ? 1 / sk : st === 'spd' ? sk : 1; base[st] = Math.max(lo, Math.min(Math.min(120, hi), Math.round(base[st] * bias[st] * sizeK))); } }
  // moves: 4 from a procedural pool; first is a STAB (own type) attack, rest mix own types / neutral spark..void
  const moves = [], used = new Set();
  for (let i = 0; i < 4; i++) {
    const ty = i === 0 ? t1 : i === 1 ? t2 : (r() < 0.6 ? (r() < 0.5 ? t1 : t2) : TYPES[ri(r, 0, TYPES.length - 1)]);
    let nmv, g = 0;
    do { nmv = TYPE_WORD[ty] + ' ' + VERBS[ri(r, 0, VERBS.length - 1)]; g++; } while (used.has(nmv) && g < 40);
    used.add(nmv);
    const power = ri(r, 30, 120), acc = Math.max(70, Math.min(100, 100 - Math.round((power - 30) * 0.33) + ri(r, -4, 6)));
    moves.push({ name: nmv, type: ty, power, accuracy: acc, effect: r() < 0.65 ? EFFECTS[ri(r, 0, EFFECTS.length - 1)] : null });
  }
  const out = { id: sd.toString(16).padStart(8, '0'), name: nm, tier, biome, family, types: [t1, t2], base, bodyRecipe, moves };
  if (fam) out.sizeK = fk;
  return out;
}

// P03: the planet's species list (the DEX "total"). Same inputs -> same list. n 6-10 (default 8); ceil(75 %) carry the family pair, ceil(70 %) the motif part.
export function rosterSize(density) { const d = Math.max(0.4, Math.min(1.6, +density || 1)); return Math.max(6, Math.min(10, Math.round(6 + (d - 0.4) / 1.2 * 4))); }
export function planetRoster(seedPlanet, family, n) {
  n = Math.max(1, Math.min(12, (n | 0) || 8)); const out = [], np = Math.ceil(n * 0.75), nm = Math.ceil(n * 0.7), r = mulberry(seedOf(seedPlanet) ^ 0x70573), order = [];
  for (let i = 0; i < n; i++) order.push(i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }      // which slots carry pair / motif is seeded, not "the first ones"
  const hasPair = new Set(order.slice(0, np)), hasMotif = new Set(order.slice(n - nm));
  for (let i = 0; i < n; i++) out.push(species(seedPlanet, 'wild' + i, { pokemansFamily: family, biome: opts0(family), _pair: hasPair.has(i), _motif: hasMotif.has(i) }));
  return out;
}
const opts0 = (family) => { for (const b of BIOMES) if (family && family.types && family.types[0] === BIOME_TYPE[b]) return b; return undefined; };

// seeded shape data for a plan: height h in H (log-normal around 1.0, median per plan; 0.5-2.0 common, 2-3.5 for the rare ~5 %), limb counts, proportions, 3-colour palette
export function bodyShape(plan, sd) {
  const r = mulberry((sd >>> 0) ^ 0xb0d1), sp = PLAN_SPEC[plan] || PLAN_SPEC.quadruped, rg = (a) => a[0] + (a[1] - a[0]) * r();
  const u1 = Math.max(1e-6, r()), u2 = r(), z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  let h = Math.exp(Math.log(PLAN_H[plan] || 1) + 0.32 * z);
  if (r() < 0.05) h = 2 + 1.5 * r(); else h = Math.max(0.5, Math.min(2, h));
  const pb = 1 + ri(r, 0, 2), pl = 3 + ri(r, 0, 1);
  return {
    h: Math.round(h * 100) / 100, legs: ri(r, sp.legs[0], sp.legs[1]), arms: ri(r, sp.arms[0], sp.arms[1]), tail: ri(r, sp.tail[0], sp.tail[1]), wings: sp.wings,
    prop: { head: Math.round(rg(sp.head) * 100) / 100, limb: Math.round(rg(sp.limb) * 100) / 100, body: Math.round(rg(sp.body) * 100) / 100 },
    pal: [pb, pb === pl ? 4 : pl, [5, 5, 4, 0][ri(r, 0, 3)]]
  };
}
// one procedural move of `type` from a seed (grafts / foods / bond signature); power fixed when given
export function makeMove(type, seed, power) {
  const r = mulberry(seedOf(seed) ^ 0x70e5), p = power || ri(r, 40, 100);
  return { name: TYPE_WORD[type] + ' ' + VERBS[ri(r, 0, VERBS.length - 1)], type, power: p, accuracy: Math.max(70, Math.min(100, 100 - Math.round((p - 30) * 0.33))), effect: r() < 0.65 ? EFFECTS[ri(r, 0, EFFECTS.length - 1)] : null };
}

export function individual(sp, seed, shinyMul) {      // shinyMul (optional, default 1): event planets pass 4; the rng draw count is unchanged
  const r = mulberry(mix(seedOf(sp.id), seedOf(seed)) ^ 0x1d1d), iv = {};
  for (const s of STATS) iv[s] = Math.round((r() * 0.30 - 0.15) * 1000) / 1000;
  const size = Math.round((0.8 + r() * 0.5) * 1000) / 1000, shiny = ri(r, 0, 255) < (shinyMul > 1 ? shinyMul : 1);
  return { speciesId: sp.id, iv, size, shiny, hueFlip: shiny };
}

export const xpForLevel = (lv) => { lv = Math.max(1, Math.min(MAX_LEVEL, lv | 0)); return lv <= 1 ? 0 : Math.round(0.8 * lv * lv * lv); };
export function xpToLevel(xp) { let lv = 1; while (lv < MAX_LEVEL && xp >= xpForLevel(lv + 1)) lv++; return lv; }

export function statsAt(sp, ind, level) {
  level = Math.max(1, Math.min(MAX_LEVEL, level | 0)); const o = {}, iv = (ind && ind.iv) || {}, gf = ind && ind.grafts;
  for (const s of STATS) {
    let gb = 0; if (gf) for (let i = 0; i < gf.length; i++) if (GRAFT_STAT[gf[i].p] === s) gb += 5 * gf[i].t;     // each graft: +5 base per part tier
    const b = (sp.base[s] + gb) * (1 + (iv[s] || 0));
    o[s] = s === 'hp' ? Math.floor(b * 2 * level / 50 + level + 10) : Math.floor(b * 2 * level / 50 + 5);
  }
  return o;
}
