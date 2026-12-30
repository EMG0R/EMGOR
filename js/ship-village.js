// ship-village.js — VILLAGES + GOLUM guardians (docs/HANDOFF.md "Villages"). Pure sim + two merged meshes, no DOM.
//
//   createVillage(engine, u, { planetNode, L }) -> village | null      (null on gas / icy / exotic worlds, or when no flat site exists)
//   u = world units per metre (ship.js passes GM * L). Units inside: village METRES, +y up, origin = the well; village.group is scaled by u, positioned at
//   village.anchor.pos (planet-local) and rotated so +y = up. Caller parents village.group into the planet ride group (same as ship-hub.js).
//     planetNode: { id|name, radius, biome ('lush'|'rocky' only), floor(x,y,z)->radius (analytic), live(x,y,z)->radius (rendered mesh; optional),
//                   land(x,y,z)->bool, avoid:[unit Vector3 dirs] (first outpost: the site is >= 0.3 rad away) }.  L = ship length in world units (40 L humans radius).
//     2026-10-14: + prefer (unit dir), preferCap (rad), avoidNear (rad): the site is searched near `prefer` first (ship.js passes the approach direction).
//   villageSite(engine, u, planetNode, L) -> { d, r0, ex, ez, dev } | null   the same site createVillage builds on (exported for the sky beacon / HUD).
//   Seeded by the planet id -> every client finds the same site, huts, villagers, trades. Villager routines come from the shared wall clock (ctx.t), so no netcode.
//   Golum vs mob fights are local to each client (golums act on the mobs THIS client sees); the player's own hits on villagers are local too.
//
//   village.anchor { dir, up, pos }      village.radius  (m, outer fence)       village.name
//   village.huts [{ id, tmpl, center:[x,z], box:{min,max}, door:{pos:[x,y,z], front:[x,z], side}, walls:[box] }]
//   box = { name, min:Vector3, max:Vector3, solid:true, indestructible:true }  in VILLAGE metres. village.walls = every solid box (hut walls + roof slabs + well ring).
//   village.solid { m, inv, K, hw, hd, hh, a, b, floors:[{x0,x1,z0,z1,top}] }  (floors = the drawn hut floors + doorsteps, village metres; the foot collision floor)   exactly the entry ship.js' objBegin() hands to objPush (m = village metres -> planet-local).
//   village.well { pos:[x,y,z], box:[...] }   village.bell { pos:[x,y,z] }   village.overlaps(planetLocalPos, worldRadius) -> bool (wall within r)
//   village.villagers [{ id, name, role: farmer|trader|elder|kid, seed, home (hut index), lines[3], trades?, pos (live, village m), human, inside }]
//   village.golums [{ id, hp, hpMax, pos (live), target (attacker / mob id string | null), say }]   village.threat { id, t } | null
//   village.update(dt, ctx)   ctx = { t (shared clock s), night (0..1), player: Vector3 planet-local feet | null, known: Set, mobs: [{ id, ref, pos (planet-local) }],
//                              hurtMob(ref, dmg), hurtPlayer(dmg) }  -> village.events [{ type:'greet', v, text } | { type:'golum', text }]  (ship.js drains with village.drain())
//   village.onHit(villagerId, attackerId)   attackerId 'me' | 'mob:<id>' : the villager flees home, every golum targets the attacker for 30 s.
//   village.punchHit(pPlanetLocal, fwdPlanetLocal, reachWorld, dmg) -> { type:'villager'|'golum', id } | null   (the player's fist; villager hits call onHit('me'))
//   village.nearVillager(pPlanetLocal, r) -> villager | null      village.market(trader) -> { buys, buyPrices, sells } (ship-space makeMarket shape, live stock)
//   village.scanTargets() -> [{ type:'village', id, kind:'village', name, pos (planet-local), color }]    village.poi { kind:'village', name, pos }
//   village.serialize() / restore(o)   (trade stock per UTC day)       village.stats { tris, draws }       village.toParent(v, out) / toLocal(p, out)
//   2026-11-25: huts are 7.9 x 7.0 m outside (interior 6.1 x 5.2 m = 3.5 x 3 H), ceiling 4.9 m (2.8 H), door 1.8 x 2.85 m (1.03 x 1.63 H), walls 0.9 m. Each hut has a hinged door leaf (own mesh) that eases ~100 deg open
//     inward when the player is within 1.5 H or a villager is at the threshold. The bell is a swinging mesh; the well splashes. All colours from ship-look.js TONES; boxes via its cached bevel templates.
//   village.interactNear(feetPlanetLocal) -> { kind:'bell'|'well', label:'F · RING BELL'|'F · DRAW WATER', use(ctx) } | null   ctx = { aPlay?, giveItem?(item) }.  Bell (NE post) rings, swings ~9 s and every villager
//     (not in panic, not at night) walks to the plaza for 30 s.  Well: splash animation; ctx.giveItem(waterItem) when the caller has an item hook.  village.ring(ctx) / village.drawWater(ctx) are the same actions.
//   2026-11-25 world2: hut interiors (bed / chest / table + 2 stools / wall shelf / rug / hanging lamp; props are solids in village.walls, merged into the day + glow meshes). interactNear also returns { kind:'rest', label:'F · REST' } at a bed
//     (ctx.heal(1,'rest') if given, else aPlay + village.rested = { t, hut, id }) and { kind:'chest', label:'F · OPEN' } at a chest (one seeded item per UTC day per chest via ctx.giveItem; persisted in serialize().chests). Villagers at night
//     walk to a spot beside their hut's bed (drawn only while you are inside that hut).
//   village.setNight(n)  dims the day mesh / brightens windows.  Draw calls: 2 merged meshes (+2 per live human within 40 L, +5 per golum).
import { createHuman } from './ship-human.js';
import { softMat, roofMat, roofStep, unlitMat, bevelTemplate, TONES, mixHex } from './ship-look.js';
import { makeMaterials } from './ship-parts.js';
import { plushGeometry } from './ship-hull.js';
import { storeMenu, resourceItem, RESOURCE_BASE } from './ship-items.js';
import * as lingo from './ship-lingo.js';
import { isTrainer } from './pokemans-gen.js';
import { inCone, placementReport, segHitsBox } from './ship-npc-access.js';

function mulberry(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

const VS = 1;                    // 2026-10-14: the whole village layout is 2.5x (huts, doors, well, stall, plaza, paths); villagers + golums stay their size
const RP = 7 * VS;                // plaza ring radius (villagers walk it)
const BIG = 1.0;            // Q60: human scale (1 m, H = 1.75). 2026-11-25 plush pass: interior >= 3.5 x 3 H (6.1 x 5.2 m), ceiling 2.8 H (4.9 m), door 1.03 H x 1.63 H
const TW = 0.9,      // wall thickness 0.9 m = 0.51 H (half-thickness >= 0.25 H so the 0.3 H foot step can never tunnel a wall)
   DOOR_W = 2.275 * BIG, DOOR_H = 4.025 * BIG, FOUND = 1.6 * VS;     // D3 (2026-12-30): door gap 2.275 m = 1.3 H, door height 4.025 m = 2.3 H (was 2.2 H: unified 2.2-2.4 H), foundation depth
export const HUT_DOOR_H_M = DOOR_H, HUT_DOOR_W_M = DOOR_W;      // exported for the node door clause (tests/node/structure-budgets.test.mjs)
const TMPL = [{ id: 'cottage', w: 9.675 * BIG, d: 8.8 * BIG, h: 5.95 * BIG, roof: 'gable' }];      // 2026-11-27: interior 4.5 x 4 H (7.875 x 7.0 m), ceiling 3.4 H (5.95 m), door 1.3 x 2.2 H      // E2: one hut template (A13: longhouse + tower retired); outer = interior + 2 x TW
const HUT_R = [25 * BIG, 41 * BIG];      // inner / outer hut ring radius (m): the bigger hut keeps clear of the plaza, plots and stall
const BELL_POST = [1.35, 1.35];
const DOOR_OPEN_R = 1.5 * 1.75 * BIG, DOOR_OPEN_A = 1.75, DOOR_EASE = 7, BELL_CALL_S = 30;      // doors open when the player is within 1.5 H (2.6 m); ~100 deg swing; seconds the bell holds the village at the plaza
const ROLE_COL = { farmer: 0x8FD06A, trader: 0xFFD36A, elder: 0xB08CFF, kid: 0xFF8AE0 };
const WALK = 2.6, GOLUM_V = 3.1, GOLUM_HP = 600, GOLUM_DMG_MOB = 45, GOLUM_DMG_ME = 12, VILL_ACT_L = 40;

// ── site: flattest seeded land direction; a tangent frame (X, Y = up, Z) at it. 2026-10-14: pn.prefer (unit planet-local dir) + pn.preferCap (rad):
// first search a seeded cap around prefer, >= pn.avoidNear rad (default: village radius + 60 L) from every pn.avoid dir; then the old whole-sphere
// search (>= 0.3 rad from the outposts). Pure function of (planet id, prefer): every client with the same prefer finds the same site.
export function villageSite(engine, u, pn, Lw) {
  const T = engine.THREE;
  pn = pn || {};
  if (!(u > 0)) return null;
  if (pn.biome !== 'lush' && pn.biome !== 'rocky') return null;
  const floorFn = typeof pn.floor === 'function' ? pn.floor : null, landFn = typeof pn.land === 'function' ? pn.land : () => true;
  if (!floorFn) return null;
  Lw = Lw > 0 ? Lw : u / 0.05;
  if (pn.site && pn.site.d && pn.site.ex) return pn.site;      // ship.js already predicted it (same inputs): no second search on landing
  const pid = String(pn.id != null ? pn.id : (pn.name || 'planet')), seed = hashStr('village:' + pid);
  const vec = (x, y, z) => new T.Vector3(x, y, z);
  const R0 = pn.radius || 1, avoid = pn.avoid || [];
  const ringPts = [[14 * BIG, 10], [24 * BIG, 12], [34 * BIG, 14]];
  function score(d, avoidRad) {
    for (let i = 0; i < avoid.length; i++) if (Math.acos(Math.max(-1, Math.min(1, d.dot(avoid[i])))) < avoidRad) return null;
    if (!landFn(d.x, d.y, d.z)) return null;
    const r0 = floorFn(d.x, d.y, d.z); if (!(r0 > 0)) return null;
    if (ko && (d.x * r0 - ko.o.x) * ko.z.x + (d.y * r0 - ko.o.y) * ko.z.y + (d.z * r0 - ko.o.z) * ko.z.z > ko.min) return null;      // B-A17: behind the 7/11 (the walk from its door would run into the building)
    const ref = Math.abs(d.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0), ex = new T.Vector3().crossVectors(d, ref).normalize(), ez = new T.Vector3().crossVectors(ex, d);
    let lo = 0, hi = 0;
    for (const [rr, nn] of ringPts) {
      for (let j = 0; j < nn; j++) {
        const a = j / nn * 6.2831853, px = Math.cos(a) * rr, pz = Math.sin(a) * rr;
        const p = d.clone().multiplyScalar(r0).addScaledVector(ex, px * u).addScaledVector(ez, pz * u), l = p.length(); p.divideScalar(l);
        if (!landFn(p.x, p.y, p.z)) return null;
        const y = (floorFn(p.x, p.y, p.z) * p.dot(d) - r0) / u; if (y < lo) lo = y; if (y > hi) hi = y;
      }
    }
    return { d, r0, ex, ez, dev: hi - lo };
  }
  let best = null, ko = pn.keepOut || null;      // keepOut { o, z, min }: planet-local pad centre, unit direction pad -> 7/11, metres: no site farther than min along it. Only the preferred search honours it
  const pf = pn.prefer;
  if (pf && pf.lengthSq && pf.lengthSq() > 1e-9) {
    const P = pf.clone().normalize(), cap = pn.preferCap > 0 ? pn.preferCap : 0.15, near = pn.avoidNear > 0 ? pn.avoidNear : (44 * BIG * u + 60 * Lw) / R0;
    const ref = Math.abs(P.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0), e1 = new T.Vector3().crossVectors(P, ref).normalize(), e2 = new T.Vector3().crossVectors(P, e1);
    const cr = mulberry(seed ^ 0xCA9);
    for (let k = 0; k < 160; k++) {
      const a = cap * Math.sqrt(cr()), ph = cr() * 6.2831853, sa = Math.sin(a);
      const d = P.clone().multiplyScalar(Math.cos(a)).addScaledVector(e1, Math.cos(ph) * sa).addScaledVector(e2, Math.sin(ph) * sa).normalize();
      const c = score(d, near); if (!c) continue;
      if (!best || c.dev < best.dev) { best = c; if (c.dev < 2.2 * VS) break; }
    }
    if (best && best.dev > 7 * VS) best = null;
    if (best) return best;
  }
  ko = null;
  const sr = mulberry(seed ^ 0x517E);
  for (let k = 0; k < 220; k++) {
    const z = (sr() * 2 - 1) * 0.85, ph = sr() * 6.2831853, q = Math.sqrt(1 - z * z), d = vec(q * Math.cos(ph), z, q * Math.sin(ph));
    const c = score(d, 0.3); if (!c) continue;
    if (!best || c.dev < best.dev) { best = c; if (c.dev < 2.2 * VS) break; }
  }
  if (!best || best.dev > 7 * VS) return null;
  return best;
}

export function createVillage(engine, u, opts) {
  opts = opts || {};
  const T = engine.THREE, pn = opts.planetNode || {};
  if (!(u > 0)) return null;
  const biome = pn.biome;
  if (biome !== 'lush' && biome !== 'rocky') return null;
  const pid = String(pn.id != null ? pn.id : (pn.name || 'planet'));
  const seed = hashStr('village:' + pid), rng = mulberry(seed ^ 0x51AC3);
  const Lw = opts.L > 0 ? opts.L : u / 0.05;
  const floorFn = typeof pn.floor === 'function' ? pn.floor : null, liveFn = typeof pn.live === 'function' ? pn.live : floorFn, landFn = typeof pn.land === 'function' ? pn.land : () => true;
  if (!floorFn) return null;
  const vec = (x, y, z) => new T.Vector3(x, y, z);

  // ── site: villageSite() (exported: ship.js predicts it for the sky beacon / HUD before the village is built) ──
  const best = villageSite(engine, u, pn, Lw);
  if (!best) return null;
  const up = best.d.clone(), X = best.ex.clone(), Z = best.ez.clone();
  const anchor = { dir: up, up: up.clone(), pos: up.clone().multiplyScalar(best.r0) };
  const group = new T.Group(); group.name = 'ship-village';
  group.position.copy(anchor.pos); group.scale.setScalar(u); group.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(X, up, Z));
  group.updateMatrix();
  const MAT = group.matrix.clone(), INV = MAT.clone().invert();
  const tA = vec(0, 0, 0), tB = vec(0, 0, 0);
  const toParent = (v, out) => out.copy(v).applyMatrix4(MAT);
  const toLocal = (p, out) => out.copy(p).applyMatrix4(INV);
  function groundAt(x, z, fn) {      // village-metre height of the surface under (x, z)
    tA.copy(anchor.pos).addScaledVector(X, x * u).addScaledVector(Z, z * u); const l = tA.length(); tA.divideScalar(l);
    const r = (fn || floorFn)(tA.x, tA.y, tA.z); tB.copy(tA).multiplyScalar(r).sub(anchor.pos);
    return tB.dot(up) / u;
  }

  // ── geometry buffers (vertex-coloured, flat shaded by baked normals) ──
  const LP = [], LC = [], EP = [], EC = [], RPo = [], RC = [], RF = [], RY = [];      // RP/RC = the roof group (B-A13 cutaway); RF = per-vertex hut footprint (cx, cz, hx, hz), RY = head must be under this y
  const LDIR = vec(-0.45, 0.8, 0.35).normalize(), col = new T.Color();
  const lush = biome === 'lush';
  const rgb = (hex) => { col.set(hex); return [col.r, col.g, col.b]; };      // ship-look.js TONES (the violet-anchored ramp): a hut is wall + roof + one accent (the wood), nothing else
  const WALL = rgb(lush ? mixHex(TONES.wall, TONES.hi, 0.2) : mixHex(TONES.hi, TONES.mid, 0.4)), ROOF = rgb(lush ? TONES.shelfD : mixHex(TONES.shelfD, TONES.dark, 0.45)), WOOD = rgb(mixHex(TONES.accent, TONES.dark, 0.78)), PATH = rgb(lush ? mixHex(TONES.floor, TONES.wall, 0.25) : mixHex(TONES.floor, TONES.dark, 0.35));
  const SOIL = rgb(mixHex(TONES.dark, TONES.accent, 0.18)), CROP = lush ? [0.3, 0.7, 0.28] : [0.5, 0.35, 0.7], STONE = rgb(TONES.chrome);
  const sh = (nx, ny, nz) => 0.5 + 0.5 * Math.max(0, nx * LDIR.x + ny * LDIR.y + nz * LDIR.z);
  function tri(P, C, a, b, c, cc, nx, ny, nz, k) {     // look rev 28: no baked light; the normal rides along (P.N) for the shared sky-fill + key shader
    const s = k || 1, N = P.N || (P.N = []);
    for (const v of [a, b, c]) { P.push(v[0], v[1], v[2]); C.push(cc[0] * s, cc[1] * s, cc[2] * s); N.push(nx, ny, nz); }
  }
  // rounded box: every structure piece goes through here, no hard 90 degree outer edges. Default radius = min(0.24, 0.3 x the smallest side); triangles come from the dims+radius-keyed
  // bevel template cache in ship-look.js (a hundred walls of one size share one build). rboxG draws one rng() per box (the seeded colour jitter), exactly as before; pushBox is the rng-free core.
  function pushBox(P, C, x0, y0, z0, x1, y1, z1, cc, rad, m, k) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    const r = rad != null ? rad : Math.min(0.24, 0.3 * Math.min(w, h, d)), tp = bevelTemplate(w, h, d, r, m || (r > 0.08 ? 2 : 1)), N = P.N || (P.N = []), S = tp.pos, Nn = tp.nrm;
    for (let i = 0; i < S.length; i += 3) { P.push(S[i] + cx, S[i + 1] + cy, S[i + 2] + cz); N.push(Nn[i], Nn[i + 1], Nn[i + 2]); C.push(cc[0] * k, cc[1] * k, cc[2] * k); }
  }
  function rboxG(P, C, x0, y0, z0, x1, y1, z1, cc, rad, m) { pushBox(P, C, x0, y0, z0, x1, y1, z1, cc, rad, m, 0.94 + rng() * 0.1); }
  function quad(P, C, a, b, c, d, cc, n, k) { tri(P, C, a, b, c, cc, n[0], n[1], n[2], k); tri(P, C, a, c, d, cc, n[0], n[1], n[2], k); }
  function boxG(P, C, x0, y0, z0, x1, y1, z1, cc, bottom, m) { rboxG(P, C, x0, y0, z0, x1, y1, z1, cc, undefined, m); }
  const mkBox = (name, x0, y0, z0, x1, y1, z1) => ({ name, min: vec(x0, y0, z0), max: vec(x1, y1, z1), solid: true, indestructible: true });
  const tint = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const walls = [], floorRects = [];

  // ── layout ──
  const wellY = Math.max(groundAt(-1.5 * BIG, -1.5 * BIG), groundAt(1.5 * BIG, -1.5 * BIG), groundAt(-1.5 * BIG, 1.5 * BIG), groundAt(1.5 * BIG, 1.5 * BIG), groundAt(0, 0));
  const nHuts0 = 5 + Math.floor(rng() * 5), nHuts = opts.density > 0 ? Math.max(4, Math.round(nHuts0 * Math.max(0.4, Math.min(1.6, opts.density)))) : nHuts0;      // P02: planetSpec.density scales the hut count (0.4..1.6 x); floor 4 because the village returns null under 4 huts; rng draw count unchanged
  const huts = [], occupied = [{ x0: -RP - 1, x1: RP + 1, z0: -RP - 1, z1: RP + 1 }];
  const hit = (a, b, pad) => a.x0 - pad < b.x1 && a.x1 + pad > b.x0 && a.z0 - pad < b.z1 && a.z1 + pad > b.z0;
  for (let i = 0; i < nHuts; i++) {
    const inner = i % 2 === 0, base = (i / nHuts) * 6.2831853;
    let placed = null, fallback = null;
    for (let tries = 0; tries < 18 && !placed; tries++) {
      const a = base + (rng() - 0.5) * 0.5, rr = (inner ? HUT_R[0] : HUT_R[1]) + (rng() - 0.5) * 3, cx = Math.cos(a) * rr, cz = Math.sin(a) * rr, tm = (rng(), TMPL[0]);
      const side = Math.abs(cx) > Math.abs(cz) ? (cx > 0 ? 'nx' : 'px') : (cz > 0 ? 'nz' : 'pz');      // door faces the well (axis aligned: AABB walls)
      const swap = side === 'px' || side === 'nx';
      const hx = (swap ? tm.d : tm.w) / 2, hz = (swap ? tm.w : tm.d) / 2, rect = { x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz };
      if (occupied.some((o) => hit(rect, o, 2.5))) continue;
      let lo = 1e9, hi = -1e9;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) { const y = groundAt(cx + sx * hx, cz + sz * hz); if (y < lo) lo = y; if (y > hi) hi = y; }
      const cand = { cx, cz, hx, hz, side, tm, dev: hi - lo, rect, hi };
      if (hi - lo <= 1.3 * VS) { placed = cand; break; }
      if (!fallback || cand.dev < fallback.dev) fallback = cand;
    }
    placed = placed || fallback; if (!placed) continue;
    occupied.push(placed.rect); placed.idx = huts.length; huts.push(placed);
  }
  // well + plots + stall
  const plots = [];
  for (let k = 0, tries = 0; k < 3 && tries < 60; tries++) {
    const a = rng() * 6.2831853, rr = (9.5 + rng() * 2) * VS, cx = Math.cos(a) * rr, cz = Math.sin(a) * rr, rect = { x0: cx - 3, x1: cx + 3, z0: cz - 2.2, z1: cz + 2.2 };
    if (occupied.some((o) => hit(rect, o, 1.2))) continue;
    occupied.push(rect); plots.push({ cx, cz, a, rect }); k++;
  }
  let stall = null;
  for (let tries = 0; tries < 60 && !stall; tries++) {
    const a = rng() * 6.2831853, rr = 10.5 * VS, cx = Math.cos(a) * rr, cz = Math.sin(a) * rr, rect = { x0: cx - 2 * BIG, x1: cx + 2 * BIG, z0: cz - 1.4 * BIG, z1: cz + 1.4 * BIG };
    if (occupied.some((o) => hit(rect, o, 0.8))) continue;
    occupied.push(rect); stall = { cx, cz, a, rect };
  }
  if (!stall) { stall = { cx: 0, cz: 10.5 * VS, a: Math.PI / 2, rect: { x0: -2 * BIG, x1: 2 * BIG, z0: 10.5 * VS - 1.4 * BIG, z1: 10.5 * VS + 1.4 * BIG } }; }

  // ── hut interiors (2026-11-25 world2): bed, chest, table + 2 stools, wall shelf, rug disc, hanging lamp. Layout frame per hut: a = lateral (door-facing, -3.05..3.05), b = depth from the hut centre toward the BACK wall
  // (-2.6 = door wall inner face .. 2.6 = back wall). The door lane |a| < 1.2 is kept free; the bed is on one side (mirrored per hut by a seeded flip), chest back corner + table + stools on the other.
  // Props merge into the existing day mesh (LP), the lamp bulb into the glow mesh (EP, dimmed by the day/night setNight). Solids go into `walls` (same boxes as hut walls -> village.solid.a -> objPush). No rng() draws.
  const IN_A = (TMPL[0].w - 2 * TW) / 2, IN_B = (TMPL[0].d - 2 * TW) / 2, IA_R = 1.9, EA = IN_A - 3.05, EB = IN_B - 2.6;       // interior half extents (m); interaction reach (~1 H)
  const BEDC = tint(ROOF, 1.5), PILC = tint(WALL, 1), LAMPC = [1.5, 1.1, 0.55];
  function fbox(P, C, x0, y0, z0, x1, y1, z1, cc) {      // 12-tri flat box (legs, planks, latch)
    const a = [x0, y0, z0], b = [x1, y0, z0], c = [x1, y1, z0], d = [x0, y1, z0], e = [x0, y0, z1], f = [x1, y0, z1], g = [x1, y1, z1], h = [x0, y1, z1];
    quad(P, C, a, d, c, b, cc, [0, 0, -1], 1); quad(P, C, e, f, g, h, cc, [0, 0, 1], 1); quad(P, C, a, e, h, d, cc, [-1, 0, 0], 1); quad(P, C, b, c, g, f, cc, [1, 0, 0], 1); quad(P, C, d, h, g, c, cc, [0, 1, 0], 1); quad(P, C, a, b, f, e, cc, [0, -1, 0], 0.7);
  }
  function rugDisc(P, C, cx, y, cz, r, hh, cc, seg) {      // soft flat disc: top fan + a bevelled rim ring (seg*3 tris)
    const N = P.N || (P.N = []), ri = r - 0.1, v = (x, yy, z) => [cx + x, yy, cz + z];
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * 6.2831853, a1 = (i + 1) / seg * 6.2831853, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      tri(P, C, v(0, y + hh, 0), v(c0 * ri, y + hh, s0 * ri), v(c1 * ri, y + hh, s1 * ri), cc, 0, 1, 0, 1);
      const k = 0.7071, n0 = [c0 * k, k, s0 * k], n1 = [c1 * k, k, s1 * k], A = v(c0 * ri, y + hh, s0 * ri), B = v(c1 * ri, y + hh, s1 * ri), Cc = v(c1 * r, y + 0.01, s1 * r), D = v(c0 * r, y + 0.01, s0 * r);
      const nm = [(n0[0] + n1[0]) / 2, k, (n0[2] + n1[2]) / 2];
      tri(P, C, A, B, Cc, cc, nm[0], nm[1], nm[2], 0.88); tri(P, C, A, Cc, D, cc, nm[0], nm[1], nm[2], 0.88);
    }
  }
  function furnish(h, dr, yb, y1) {
    const cx = h.cx, cz = h.cz, d = dr.d, t0 = -d[1], t1 = d[0], n0 = -d[0], n1 = -d[1], m = (hashStr(pid + ':bed:' + h.idx) & 1) ? 1 : -1;
    const W = (a, b) => [cx + t0 * a * m + n0 * b, cz + t1 * a * m + n1 * b];
    const R = (a0, a1, b0, b1) => { const p = W(a0, b0), q = W(a1, b1); return { x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), z0: Math.min(p[1], q[1]), z1: Math.max(p[1], q[1]) }; };
    const RB = (r, y0, y1b, cc, rad) => pushBox(LP, LC, r.x0, yb + y0, r.z0, r.x1, yb + y1b, r.z1, cc, rad, 1, 1);
    const FB = (r, y0, y1b, cc) => fbox(LP, LC, r.x0, yb + y0, r.z0, r.x1, yb + y1b, r.z1, cc);
    const solid = (nm, r, hh) => { const b = mkBox('hut' + h.idx + '-' + nm, r.x0, yb - 0.1, r.z0, r.x1, yb + hh, r.z1); walls.push(b); return b; };
    const wood = tint(WOOD, 1.5), woodD = tint(WOOD, 1.1), woodL = tint(WOOD, 1.9), gold = rgb(TONES.accent);
    // 2026-11-27: bed + chest + table only (+ the hanging lamp). Materials: WALL, ROOF (+ the WOOD accent). The room grew by EA / EB m per side; props hug the side / back walls (offsets below).
    const Rw = (a0, a1, b0, b1) => R(a0 - EA, a1 - EA, b0 + EB, b1 + EB), Rk = (a0, a1, b0, b1) => R(a0 + EA, a1 + EA, b0 + EB, b1 + EB), Rt = (a0, a1, b0, b1) => R(a0 + EA, a1 + EA, b0, b1);
    const RBw = (r, y0, y1b, cc, rad) => pushBox(LP, LC, r.x0, yb + y0, r.z0, r.x1, yb + y1b, r.z1, cc, rad, 1, 1);
    // bed (1.0 x 2.0 H = 1.75 x 3.5 m, 0.45 H tall): frame, mattress + blanket, pillow, headboard on the back wall
    const bed = Rw(-2.95, -1.2, -0.9, 2.6);
    RBw(Rw(-2.95, -1.2, -0.9, 2.6), 0, 0.42, wood, 0.1); RBw(Rw(-2.85, -1.3, -0.8, 2.5), 0.42, 0.79, BEDC, 0.14); RBw(Rw(-2.75, -1.4, 1.65, 2.4), 0.79, 0.97, PILC, 0.12);
    FB(Rw(-2.95, -1.2, 2.5, 2.6), 0, 1.25, woodD);
    solid('bed', bed, 0.79);
    // chest (0.6 H cube) in the back corner: body + lid + latch on the door-side face
    const chest = Rk(1.9, 2.95, 1.5, 2.55);
    RBw(chest, 0, 0.7, woodD, 0.1); RBw(Rk(1.88, 2.97, 1.48, 2.57), 0.7, 1.05, wood, 0.16); FB(Rk(2.28, 2.57, 1.44, 1.5), 0.52, 0.88, woodL);
    solid('chest', chest, 1.05);
    // table (1.4 x 1.0 m, top 0.79 m) against the side wall, mid-depth
    const tab = Rt(1.5, 2.9, -0.5, 0.5);
    RBw(tab, 0.66, 0.79, woodL, 0.06); for (const [la, lb] of [[1.62, -0.38], [2.66, -0.38], [1.62, 0.26], [2.66, 0.26]]) FB(Rt(la, la + 0.12, lb, lb + 0.12), 0, 0.66, woodD);
    solid('table', tab, 0.79);
    // the hanging lamp over the room centre (cord + cap day mesh, shade glow mesh): the only light prop
    const lp = W(0, 0.7); fbox(LP, LC, lp[0] - 0.02, y1 - 2.4, lp[1] - 0.02, lp[0] + 0.02, y1, lp[1] + 0.02, woodD);
    pushBox(EP, EC, lp[0] - 0.3, y1 - 3.05, lp[1] - 0.3, lp[0] + 0.3, y1 - 2.4, lp[1] + 0.3, LAMPC, 0.2, 1, 1);
    const spot = (k) => { const b = -0.2 + EB + (k % 3) * 0.9, p = W(-0.75 - EA, b), f = W(-2.0 - EA, b); return { x: p[0], z: p[1], yaw: Math.atan2(-(f[0] - p[0]), -(f[1] - p[1])) }; };
    h.fur = { spot, lane: W(0, -1.6), bed: Object.assign(bed, { y: yb }), chest: chest, inner: R(-IN_A, IN_A, -IN_B, IN_B), yb };
  }
  // ── build: huts ──
  const torches = [];
  const door = (h) => {      // door centre on the wall + the point just outside it (toward the well)
    const d = h.side === 'px' ? [1, 0] : h.side === 'nx' ? [-1, 0] : h.side === 'pz' ? [0, 1] : [0, -1];
    const dx = h.cx + d[0] * h.hx, dz = h.cz + d[1] * h.hz;
    return { d, c: [dx, dz], front: [dx + d[0] * 1.6, dz + d[1] * 1.6] };
  };
  for (const h of huts) {
    const tm = h.tm, dr = door(h), hx = h.hx, hz = h.hz, cx = h.cx, cz = h.cz;
    const yb = Math.max(h.hi, groundAt(dr.front[0], dr.front[1]), groundAt(cx, cz)), y0 = yb - FOUND, y1 = yb + tm.h, wc = tint(WALL, 0.9 + rng() * 0.2);
    h.yb = yb; h.door = dr;
    const hw = [];
    const wb = (nm, x0, z0, x1, z1, ya, yc) => { const b = mkBox('hut' + h.idx + '-' + nm, x0, ya == null ? y0 : ya, z0, x1, yc == null ? y1 : yc, z1); hw.push(b); walls.push(b); boxG(LP, LC, x0, b.min.y, z0, x1, b.max.y, z1, wc, null, nm.length > 1 ? 1 : 2); return b; };      // B-A13 budget: full walls m=2, the door-side pieces (a / b / l) m=1
    const doorOn = (s) => h.side === s;
    // z walls (full width) and x walls (between them); the door side is split around the gap + a lintel
    const zWall = (nm, zA, zB, isDoor) => {
      if (!isDoor) { wb(nm, cx - hx, zA, cx + hx, zB); return; }
      wb(nm + 'a', cx - hx, zA, cx - DOOR_W / 2, zB); wb(nm + 'b', cx + DOOR_W / 2, zA, cx + hx, zB); wb(nm + 'l', cx - DOOR_W / 2, zA, cx + DOOR_W / 2, zB, yb + DOOR_H, y1);
    };
    const xWall = (nm, xA, xB, isDoor) => {
      if (!isDoor) { wb(nm, xA, cz - hz + TW, xB, cz + hz - TW); return; }
      wb(nm + 'a', xA, cz - hz + TW, xB, cz - DOOR_W / 2); wb(nm + 'b', xA, cz + DOOR_W / 2, xB, cz + hz - TW); wb(nm + 'l', xA, cz - DOOR_W / 2, xB, cz + DOOR_W / 2, yb + DOOR_H, y1);
    };
    zWall('n', cz - hz, cz - hz + TW, doorOn('nz')); zWall('s', cz + hz - TW, cz + hz, doorOn('pz'));
    xWall('w', cx - hx, cx - hx + TW, doorOn('nx')); xWall('e', cx + hx - TW, cx + hx, doorOn('px'));
    const slab = mkBox('hut' + h.idx + '-roof', cx - hx - 0.1, y1, cz - hz - 0.1, cx + hx + 0.1, y1 + 0.35, cz + hz + 0.1); hw.push(slab); walls.push(slab);
    // door frame (visual); the corner posts are gone (2026-11-27: wall + roof + one wood accent)
    const post = tint(WOOD, 1);
    const fr = 0.18;
    if (h.side === 'pz' || h.side === 'nz') { const zz = h.side === 'pz' ? cz + hz : cz - hz; boxG(LP, LC, cx - DOOR_W / 2 - fr, yb, zz - 0.35, cx - DOOR_W / 2, yb + DOOR_H, zz + 0.35, post); boxG(LP, LC, cx + DOOR_W / 2, yb, zz - 0.35, cx + DOOR_W / 2 + fr, yb + DOOR_H, zz + 0.35, post); }
    else { const xx = h.side === 'px' ? cx + hx : cx - hx; boxG(LP, LC, xx - 0.35, yb, cz - DOOR_W / 2 - fr, xx + 0.35, yb + DOOR_H, cz - DOOR_W / 2, post); boxG(LP, LC, xx - 0.35, yb, cz + DOOR_W / 2, xx + 0.35, yb + DOOR_H, cz + DOOR_W / 2 + fr, post); }
    // windows: glowing squares on the two side walls (not the door wall)
    const WC = [1.5, 1.1, 0.55];
    const wq = (x, y, z, nx, nz) => { const a = nx ? [0, 1.0 * VS] : [1.0 * VS, 0]; const P = EP, C = EC; const q = [[x - a[0], y - 0.9 * VS, z - a[1]], [x + a[0], y - 0.9 * VS, z + a[1]], [x + a[0], y + 0.9 * VS, z + a[1]], [x - a[0], y + 0.9 * VS, z - a[1]]]; quad(P, C, q[0], q[1], q[2], q[3], WC, [nx, 0, nz], 1.0); };
    const eps = 0.03;
    if (h.side === 'px' || h.side === 'nx') { wq(cx, yb + 3.3 * VS, cz - hz - eps, 0, -1); wq(cx, yb + 3.3 * VS, cz + hz + eps, 0, 1); }
    else { wq(cx - hx - eps, yb + 3.3 * VS, cz, -1, 0); wq(cx + hx + eps, yb + 3.3 * VS, cz, 1, 0); }
    // roof
    const ov = 0.7, rc = tint(ROOF, 0.9 + rng() * 0.2), ax = hx >= hz, ha = (ax ? hx : hz) + ov, hb = (ax ? hz : hx) + ov, yR = y1 + 0.35, rh = tm.roof === 'pyramid' ? hb * 0.95 : hb * 0.72;
    const pt = (a, b, y) => (ax ? [cx + a, y, cz + b] : [cx + b, y, cz + a]);
    const rn = (p0, p1, p2) => { const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; const mx = (p0[0] + p1[0] + p2[0]) / 3 - cx, mz = (p0[2] + p1[2] + p2[2]) / 3 - cz; if (nx * mx + nz * mz + ny * 0.2 < 0) { nx = -nx; ny = -ny; nz = -nz; } return [nx, ny, nz]; };
    const rq = (p0, p1, p2, p3, k) => { quad(LP, LC, p0, p1, p2, p3, rc, rn(p0, p1, p2), k); };
    { const rh2 = Math.min(hb * 0.62, tm.roof === 'pyramid' ? hb * 0.9 : hb * 0.62), r0 = RPo.length;      // look rev 28: a soft loaf / dome roof with curved eaves instead of a pitched box
      rboxG(RPo, RC, cx - (ax ? ha : hb), yR - 0.3 * rh2, cz - (ax ? hb : ha), cx + (ax ? ha : hb), yR + 1.3 * rh2, cz + (ax ? hb : ha), rc, 0.78 * rh2, 2);
      for (let i = r0; i < RPo.length; i += 3) { RF.push(cx, cz, hx - TW / 2, hz - TW / 2); RY.push(y1); } }
    // 2026-11-05: the hut FLOOR is a drawn slab (top = yb) AND the foot collision surface (village.solid.floors -> ship.js mFloor): inside the walls plus a doorstep out to door.front,
    // so the visible floor and the walkable floor are the same numbers and the sill is flush (yb = the highest ground under the hut, the terrain never pokes through).
    // W2-P A2: the doorstep is flush (top = yb, same as the floor) and wears the hut's WALL material (it was the dark roof tone x 1.3, a second tone in the doorway).
    { const fx0 = cx - hx + TW, fx1 = cx + hx - TW, fz0 = cz - hz + TW, fz1 = cz + hz - TW, fy = yb - 0.3, pc = tint(ROOF, 1.3);
      rng(); fbox(LP, LC, fx0, fy, fz0, fx1, yb, fz1, pc); floorRects.push({ x0: fx0, x1: fx1, z0: fz0, z1: fz1, top: yb });
      const dx0 = Math.min(dr.c[0], dr.front[0]), dx1 = Math.max(dr.c[0], dr.front[0]), dz0 = Math.min(dr.c[1], dr.front[1]), dz1 = Math.max(dr.c[1], dr.front[1]), sw = DOOR_W / 2 + 0.1;
      const sx0 = dr.d[0] !== 0 ? dx0 - TW : dx0 - sw, sx1 = dr.d[0] !== 0 ? dx1 + TW : dx1 + sw, sz0 = dr.d[1] !== 0 ? dz0 - TW : dz0 - sw, sz1 = dr.d[1] !== 0 ? dz1 + TW : dz1 + sw;
      rng(); fbox(LP, LC, sx0, fy, sz0, sx1, yb, sz1, tint(WALL, 0.92)); floorRects.push({ x0: sx0, x1: sx1, z0: sz0, z1: sz1, top: yb }); }
    furnish(h, dr, yb, y1);
    h.walls = hw;
    h.boxOut = { min: [cx - hx, y0, cz - hz], max: [cx + hx, y1 + 0.35, cz + hz] };
  }

  // well: ring walls (solid), posts, roof, water + bell
  const wellLP0 = LP.length, wellWalls0 = walls.length;
  { const wy0 = wellY - 0.4, wy1 = wellY + 1.1, sc = tint(STONE, 1);
    const wb = (nm, x0, z0, x1, z1) => { const b = mkBox('well-' + nm, x0, wy0, z0, x1, wy1, z1); walls.push(b); boxG(LP, LC, x0, wy0, z0, x1, wy1, z1, sc); return b; };
    const w1 = wb('n', -1.5, -1.5, 1.5, -0.8), w2 = wb('s', -1.5, 0.8, 1.5, 1.5), w3 = wb('w', -1.5, -0.8, -0.8, 0.8), w4 = wb('e', 0.8, -0.8, 1.5, 0.8);
    var wellBoxes = [w1, w2, w3, w4];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) boxG(LP, LC, sx * 1.35 - 0.12, wy1, sz * 1.35 - 0.12, sx * 1.35 + 0.12, wellY + 3.2, sz * 1.35 + 0.12, tint(WOOD, 1));
    boxG(LP, LC, -1.5, wellY + 3.0, -0.12, 1.5, wellY + 3.25, 0.12, tint(WOOD, 1.15));
    rboxG(LP, LC, -2.1, wellY + 3.0, -2.1, 2.1, wellY + 4.7, 2.1, tint(ROOF, 1), 0.8, 3);
    quad(LP, LC, [-0.8, wellY + 0.55, -0.8], [0.8, wellY + 0.55, -0.8], [0.8, wellY + 0.55, 0.8], [-0.8, wellY + 0.55, 0.8], [0.3, 0.75, 1.0], [0, 1, 0], 1.25);
    boxG(LP, LC, BELL_POST[0] - 0.45, wellY + 1.5, BELL_POST[1] - 0.05, BELL_POST[0] - 0.37, wellY + 3.0, BELL_POST[1] + 0.05, rgb(TONES.accent));       // the bell rope at the north-east post (F there rings; the bell itself is a swinging mesh below)
  }
  function scaleGeo(P, i0, px, py, pz, k) { for (let i = i0; i + 2 < P.length; i += 3) { P[i] = px + (P[i] - px) * k; P[i + 1] = py + (P[i + 1] - py) * k; P[i + 2] = pz + (P[i + 2] - pz) * k; } }
  function scaleBoxes(i0, px, py, pz, k) { for (let i = i0; i < walls.length; i++) { const b = walls[i]; b.min.set(px + (b.min.x - px) * k, py + (b.min.y - py) * k, pz + (b.min.z - pz) * k); b.max.set(px + (b.max.x - px) * k, py + (b.max.y - py) * k, pz + (b.max.z - pz) * k); } }
  scaleGeo(LP, wellLP0, 0, wellY, 0, BIG); scaleBoxes(wellWalls0, 0, wellY, 0, BIG);
  const bell = { pos: [0, wellY + 2.4 * BIG, 0] };

  // market stall (solid counter + awning)
  const stLP0 = LP.length, stEP0 = EP.length, stW0 = walls.length;
  { const sx = stall.cx, sz = stall.cz, sy = Math.max(groundAt(sx - 2, sz), groundAt(sx + 2, sz), groundAt(sx, sz)), wc = tint(WOOD, 1.3);
    const b = mkBox('stall', sx - 1.6, sy - 0.8, sz - 0.5, sx + 1.6, sy + 1.0, sz + 0.5); walls.push(b); boxG(LP, LC, b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, wc);
    for (const k of [-1, 1]) boxG(LP, LC, sx + k * 1.7 - 0.1, sy, sz - 0.1 + (stall.cz > 0 ? -0.9 : 0.9), sx + k * 1.7 + 0.1, sy + 2.5, sz + 0.1 + (stall.cz > 0 ? -0.9 : 0.9), tint(WOOD, 1));
    const zA = sz + (stall.cz > 0 ? -1.6 : 0.4), zB = zA + 1.2; boxG(LP, LC, sx - 2.0, sy + 2.5, zA, sx + 2.0, sy + 2.75, zB + 0.6, tint(ROOF, 1.2));
    stall.y = sy;
    stall.stand = [stall.cx - Math.cos(stall.a) * 1.8 * BIG, stall.cz - Math.sin(stall.a) * 1.8 * BIG];       // the trader stands on the well side of the counter
    for (const k of [-1, 1]) boxG(EP, EC, sx + k * 1.1 - 0.12, sy + 1.0, sz - 0.12, sx + k * 1.1 + 0.12, sy + 1.25, sz + 0.12, [1.4, 0.95, 0.4]);
  }
  scaleGeo(LP, stLP0, stall.cx, stall.y, stall.cz, BIG); scaleGeo(EP, stEP0, stall.cx, stall.y, stall.cz, BIG); scaleBoxes(stW0, stall.cx, stall.y, stall.cz, BIG);
  // farm plots + fences
  for (const p of plots) {
    const y = Math.max(groundAt(p.cx - 2.8, p.cz - 2), groundAt(p.cx + 2.8, p.cz + 2), groundAt(p.cx, p.cz)) + 0.12; p.y = y;
    boxG(LP, LC, p.cx - 2.8, y - 0.5, p.cz - 2, p.cx + 2.8, y, p.cz + 2, SOIL);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) { const x = p.cx - 2.4 + c * 0.68, z = p.cz - 1.5 + r * 0.9, hh = 0.35 + rng() * 0.35; boxG(LP, LC, x - 0.14, y, z - 0.14, x + 0.14, y + hh, z + 0.14, tint(CROP, 0.8 + rng() * 0.4)); }
    const fx0 = p.cx - 3.1, fx1 = p.cx + 3.1, fz0 = p.cz - 2.4, fz1 = p.cz + 2.4, wd = tint(WOOD, 1.1);
    const fp = (x, z) => { const g = groundAt(x, z); boxG(LP, LC, x - 0.08, g - 0.2, z - 0.08, x + 0.08, g + 1.05, z + 0.08, wd); return g; };
    for (let x = fx0; x <= fx1 + 0.01; x += 1.55) { const g0 = fp(x, fz0), g1 = fp(x, fz1); void g0; void g1; }
    for (let z = fz0 + 1.6; z < fz1 - 0.1; z += 1.6) { fp(fx0, z); fp(fx1, z); }
    for (const yy of [0.45, 0.85]) {
      boxG(LP, LC, fx0, y + yy - 0.04, fz0 - 0.03, fx1, y + yy + 0.04, fz0 + 0.03, wd); boxG(LP, LC, fx0, y + yy - 0.04, fz1 - 0.03, fx1, y + yy + 0.04, fz1 + 0.03, wd);
      boxG(LP, LC, fx0 - 0.03, y + yy - 0.04, fz0, fx0 + 0.03, y + yy + 0.04, fz1, wd); boxG(LP, LC, fx1 - 0.03, y + yy - 0.04, fz0, fx1 + 0.03, y + yy + 0.04, fz1, wd);
    }
  }
  // E2: no torches (door + plaza torches removed; `torches` stays an empty array for the API)
  // path decals: plaza ring + a ribbon from the plaza to every door
  function ribbon(x0, z0, x1, z1, w, cc) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz); if (len < 0.1) return;
    const nx = -dz / len * w / 2, nz = dx / len * w / 2, n = Math.max(1, Math.round(len / 1.6));
    for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n, ax = x0 + dx * a, az = z0 + dz * a, bx = x0 + dx * b, bz = z0 + dz * b, k = 0.88 + rng() * 0.2, o = 0.035;      // B-A14: decal 0.035 m (0.02 H) over the ground; was 0.14 m = a 0.08 H sheet the walker sank into (doorsteps included)
      quad(LP, LC, [ax + nx, groundAt(ax + nx, az + nz) + o, az + nz], [ax - nx, groundAt(ax - nx, az - nz) + o, az - nz], [bx - nx, groundAt(bx - nx, bz - nz) + o, bz - nz], [bx + nx, groundAt(bx + nx, bz + nz) + o, bz + nz], cc, [0, 1, 0], k);
    }
  }
  for (let i = 0; i < 24; i++) { const a0 = i / 24 * 6.2831853, a1 = (i + 1) / 24 * 6.2831853; ribbon(Math.cos(a0) * RP, Math.sin(a0) * RP, Math.cos(a1) * RP, Math.sin(a1) * RP, 2.0 * VS, PATH); }
  for (const h of huts) { const f = h.door.front, l = Math.hypot(f[0], f[1]) || 1; ribbon(f[0] / l * RP, f[1] / l * RP, f[0], f[1], 1.9 * VS, PATH); }
  ribbon(0, 0, 0, 0, 1, PATH); ribbon(Math.cos(stall.a) * RP, Math.sin(stall.a) * RP, stall.cx - Math.cos(stall.a) * 2.5 * VS, stall.cz - Math.sin(stall.a) * 2.5 * VS, 1.6 * VS, PATH);

  // ── meshes: ONE lit (day) + ONE emissive (windows / stall lamps, night-bright) ──
  function mkGeo(P, C) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); if (P.N && P.N.length === P.length) g.setAttribute('normal', new T.Float32BufferAttribute(P.N, 3)); g.computeBoundingSphere(); return g; }
  const litMat = softMat(T), emiMat = unlitMat(T, { vertexColors: true, side: T.DoubleSide, toneMapped: false });
  const roofM = roofMat(T), roofGeo = mkGeo(RPo, RC); roofGeo.setAttribute('aRf', new T.Float32BufferAttribute(RF, 4)); roofGeo.setAttribute('aRy', new T.Float32BufferAttribute(RY, 1));
  const roofMesh = new T.Mesh(roofGeo, roofM); roofMesh.name = 'village-roof'; roofMesh.frustumCulled = false;
  const litMesh = new T.Mesh(mkGeo(LP, LC), litMat), emiMesh = new T.Mesh(mkGeo(EP, EC), emiMat);
  litMesh.name = 'village-day'; emiMesh.name = 'village-glow'; litMesh.frustumCulled = false; emiMesh.frustumCulled = false; emiMesh.renderOrder = 1;
  const syncFn = typeof opts.sync === 'function' ? opts.sync : null;      // 2026-11-05: ps.sync at render time (no one-frame spin slip of the ride group)
  const hookRide = (root) => { if (syncFn) root.traverse((o) => { if (o.isMesh) o.onBeforeRender = syncFn; }); };
  litMesh.onBeforeRender = emiMesh.onBeforeRender = roofMesh.onBeforeRender = syncFn || litMesh.onBeforeRender;
  group.add(litMesh); group.add(emiMesh); group.add(roofMesh);
  // ── animated parts (own small meshes on the shared lit material): a hinged leaf per hut, the swinging bell, the well splash ──
  const aP = [], aC = [], one = [1, 1, 1];
  const leaf = (P, C, x0, y0, z0, x1, y1, z1, cc, rad) => pushBox(P, C, x0, y0, z0, x1, y1, z1, cc, rad, 1, 1);
  const mkMesh = (P, C, name) => { const m = new T.Mesh(mkGeo(P, C), litMat); m.name = name; m.frustumCulled = false; if (syncFn) m.onBeforeRender = syncFn; return m; };
  const doorGeo = (() => {      // hinge at the origin, the leaf runs +x, 0.14 thick: planks + two braces + a brass knob
    const P = [], C = [], wd = tint(WOOD, 1.7), br = tint(WOOD, 1.1), gold = rgb(TONES.accent);
    leaf(P, C, 0.04, 0, -0.07, DOOR_W - 0.04, DOOR_H - 0.04, 0.07, wd, 0.05);
    for (const yy of [0.7, DOOR_H - 0.9]) leaf(P, C, 0.1, yy, -0.1, DOOR_W - 0.1, yy + 0.16, 0.1, br, 0.05);
    leaf(P, C, DOOR_W - 0.3, 1.35, -0.16, DOOR_W - 0.16, 1.49, 0.16, gold, 0.06);
    return mkGeo(P, C);
  })();
  const doorMat = litMat;
  for (const h of huts) {
    const d = h.door.d, t = [-d[1], d[0]], th = Math.atan2(-t[1], t[0]), o = (a) => Math.cos(a) * -d[0] + -Math.sin(a) * -d[1];      // o(a): the leaf direction at angle a dotted with the inward normal
    const sg = o(th + DOOR_OPEN_A) >= o(th - DOOR_OPEN_A) ? 1 : -1, g = new T.Group(), m = new T.Mesh(doorGeo, doorMat);
    m.frustumCulled = false; if (syncFn) m.onBeforeRender = syncFn; g.add(m);
    g.position.set(h.door.c[0] - d[0] * TW / 2 - t[0] * DOOR_W / 2, h.yb, h.door.c[1] - d[1] * TW / 2 - t[1] * DOOR_W / 2); g.rotation.y = th; g.name = 'hut-door'; group.add(g);
    h.doorObj = { g, th, sg, a: 0 };
  }
  const bellG = new T.Group(); bellG.position.set(0, wellY + 3.0 * BIG, 0); bellG.name = 'village-bell';
  { const P = [], C = [], gold = rgb(TONES.accent);
    leaf(P, C, -0.17, -0.74, -0.15, 0.17, -0.12, 0.15, gold, 0.15); leaf(P, C, -0.06, -0.1, -0.06, 0.06, 0.02, 0.06, gold, 0.04); leaf(P, C, -0.05, -0.86, -0.05, 0.05, -0.72, 0.05, tint(gold, 0.7), 0.05);
    const bm = mkMesh(P, C, 'bell'); bellG.add(bm); group.add(bellG); }
  let bellT = 99, splash = null, splashT = 99;
  const waterItem = resourceItem('ice', pn.name || pid);
  const tris = (LP.length + EP.length + RPo.length) / 9;
  let nightV = -1;
  function setNight(n) {
    n = Math.max(0, Math.min(1, n)); if (Math.abs(n - nightV) < 0.01) return; nightV = n;
    const e = 0.28 + 0.72 * n; emiMat.color.setRGB(e, e, e);
  }
  setNight(0);

  // ── villagers ──
  const vname = lingo.name(seed ^ 0x5151);
  if (huts.length < 4) { litMat.dispose(); emiMat.dispose(); roofM.dispose(); roofGeo.dispose(); litMesh.geometry.dispose(); emiMesh.geometry.dispose(); return null; }
  const nVill = 6 + Math.floor(rng() * 5);      // 2026-10-14: 6-10 villagers (several share a hut), always out and about by day
  const roleOrder = ['elder', 'trader', 'farmer', 'farmer', 'kid', 'farmer', 'kid', 'farmer', 'elder', 'kid'];
  const villagers = [];
  const stopOf = {
    plaza: (a) => ({ x: Math.cos(a) * RP, z: Math.sin(a) * RP, kind: 'plaza' }),
    door: (h) => ({ x: h.door.front[0], z: h.door.front[1], kind: 'door', hut: h }),
  };
  function inSpot(v) { const h = v.homeHut, f = h.fur; if (!f) { v.x = h.cx; v.z = h.cz; return; } const s = f.spot(v.slot); v.x = s.x; v.z = s.z; v.sYaw = s.yaw; }      // the indoor idle spot = standing beside the bed
  const kidR = mulberry(seed ^ 0x6C1D);
  for (let i = 0; i < nVill; i++) {
    const role = roleOrder[i % roleOrder.length], home = huts[i % huts.length], vid = pid + ':v' + i;
    const vseed = hashStr(vid), vr = mulberry(vseed ^ 0x17), stops = [];
    if (role === 'trader') { stops.push({ x: stall.stand[0], z: stall.stand[1], kind: 'stall', dwell: 70 }, { x: Math.cos(stall.a + 0.5) * RP, z: Math.sin(stall.a + 0.5) * RP, kind: 'plaza', dwell: 10 }); }
    else if (role === 'farmer') {
      for (const p of plots.slice(0, 2)) { const l = Math.hypot(p.cx, p.cz) || 1; stops.push({ x: p.cx / l * RP, z: p.cz / l * RP, kind: 'plaza', dwell: 18 + vr() * 14 }); }
      stops.push({ x: Math.cos(0.4 + i) * RP, z: Math.sin(0.4 + i) * RP, kind: 'plaza', dwell: 8 }); stops.push(Object.assign(stopOf.door(home), { dwell: 12 }));
    } else if (role === 'elder') { stops.push({ x: Math.cos(1.1) * 3.4, z: Math.sin(1.1) * 3.4, kind: 'plaza', dwell: 45 }, Object.assign(stopOf.door(home), { dwell: 20 })); }
    else { for (let k = 0; k < 4; k++) stops.push(k % 2 ? Object.assign(stopOf.door(huts[Math.floor(kidR() * huts.length)]), { dwell: 5 + vr() * 5 }) : Object.assign(stopOf.plaza(vr() * 6.28), { dwell: 5 + vr() * 6 })); }
    const total = stops.reduce((s, q) => s + q.dwell, 0);
    const v = {
      id: vid, name: lingo.name(vseed ^ 0x77), role, seed: vseed, home: home.idx, homeHut: home, stops, total, off: vr() * total,
      pos: vec(home.cx, 0, home.cz), x: home.cx, z: home.cz, yaw: 0, inside: true, moving: false, human: null, path: null, pi: 0, tgt: '', panic: 0, greetCd: 0, mood: 0, flinch: 0,
      known: null, _n: 0, trades: null, trainer: isTrainer(role, vseed),
      say(ctx) { return lingo.line(v, ctx || 'greeting'); },
      get lines() { return [lingo.line({ seed: vseed, role, name: v.name, known: v.known }, 'greeting'), lingo.line({ seed: vseed, role, name: v.name, known: v.known }, 'shopper'), lingo.line({ seed: vseed, role, name: v.name, known: v.known }, 'gossip')]; },
    };
    v.slot = home.occ = (home.occ || 0) + 1; v.slot--;      // 0.. per hut: which spot beside the bed
    inSpot(v);
    villagers.push(v);
  }
  // trader's six seeded trades: they WANT a resource (SELL tab pays above market) and SELL seeded goods (BUY tab, village discount)
  const trader = villagers.find((v) => v.role === 'trader') || null;
  if (trader) {
    const menu = storeMenu('village:' + pid, 24, 1), tr = mulberry(seed ^ 0x7E4D), kinds = Object.keys(RESOURCE_BASE), used = new Set();
    trader.trades = [];
    for (let i = 0; i < 6; i++) {
      let gi = Math.floor(tr() * menu.length), g = 0; while (used.has(gi) && g++ < 30) gi = (gi + 1) % menu.length; used.add(gi);
      const getIt = menu[gi], giveIt = resourceItem(kinds[Math.floor(tr() * kinds.length)], pn.name || pid);
      trader.trades.push({ id: trader.id + ':t' + i, give: { item: giveIt, pay: Math.max(1, Math.round(giveIt.price * (1.25 + tr() * 0.25))) }, get: { item: getIt, n: 1 + Math.floor(tr() * 3), price: Math.max(1, Math.round((getIt.price || 20) * 0.85)) } });
    }
  }
  let stockDay = '', stock = {};
  const dayKey = () => { const d = new Date(); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); };
  function market(v) {
    const t = v && v.trades; if (!t) return null;
    const dk = dayKey(); if (stockDay !== dk) { stockDay = dk; stock = {}; }
    const m = { buys: [], buyPrices: {}, sells: [], day: 0 };
    for (const tr of t) {
      const k = tr.give.item.stackKey; if (m.buys.indexOf(k) < 0) { m.buys.push(k); m.buyPrices[k] = tr.give.pay; }
      const left = stock[tr.id] != null ? stock[tr.id] : tr.get.n; if (left > 0) m.sells.push({ id: tr.id, item: tr.get.item, n: left, price: tr.get.price });
    }
    m._live = true; village.lastMarket = m; return m;
  }
  function syncStock() { const m = village.lastMarket; if (!m || !trader) return; for (const tr of trader.trades) { const s = m.sells.find((q) => q.id === tr.id); stock[tr.id] = s ? s.n : 0; } }

  // ── routes: stops are plaza / door-front points; legs go radially to the plaza ring, round it, radially out ──
  // W4b: the stall counter is the one free-standing obstacle on the radial legs (a hut door behind it sits on the same ray: metagor, farmer door at 19.7 m behind a stall at 10.5 m, the farmer jammed against the counter and the trader prompt named him). detour(): a leg that crosses the counter is bent round the nearest corner of the counter + 0.6 m.
  const stallWall = walls.find((b) => b.name === 'stall') || null, inBx = (x, z, m) => x > stallWall.min.x - m && x < stallWall.max.x + m && z > stallWall.min.z - m && z < stallWall.max.z + m;
  const grow = (m) => ({ min: { x: stallWall.min.x - m, z: stallWall.min.z - m }, max: { x: stallWall.max.x + m, z: stallWall.max.z + m } });
  function detour(out, bx, bz) {
    const a = out[out.length - 1];
    if (stallWall && !inBx(a[0], a[1], 0.25) && !inBx(bx, bz, 0.25) && segHitsBox(a[0], a[1], bx, bz, grow(0.25))) {
      const W = grow(0.6), cs = [[W.min.x, W.min.z], [W.min.x, W.max.z], [W.max.x, W.min.z], [W.max.x, W.max.z]], G = grow(0.25); let best = null, bl = 1e9;
      for (const c of cs) { if (segHitsBox(a[0], a[1], c[0], c[1], G) || segHitsBox(c[0], c[1], bx, bz, G)) continue; const l = Math.hypot(c[0] - a[0], c[1] - a[1]) + Math.hypot(bx - c[0], bz - c[1]); if (l < bl) { bl = l; best = c; } }
      if (best) out.push(best);
    }
    out.push([bx, bz]);
  }
  function route(ax, az, bx, bz) {
    const r0 = route0(ax, az, bx, bz), out = [r0[0]]; for (let i = 1; i < r0.length; i++) detour(out, r0[i][0], r0[i][1]); return out;
  }
  function route0(ax, az, bx, bz) {
    const pts = [[ax, az]], ra = Math.hypot(ax, az), rb = Math.hypot(bx, bz), aa = Math.atan2(az, ax), ab = Math.atan2(bz, bx);
    if (Math.abs(ra - RP) > 0.4) pts.push([Math.cos(aa) * RP, Math.sin(aa) * RP]);
    let da = ab - aa; while (da > Math.PI) da -= 6.2831853; while (da < -Math.PI) da += 6.2831853;
    const n = Math.floor(Math.abs(da) / 0.4); for (let i = 1; i <= n; i++) { const a = aa + da * i / (n + 1); pts.push([Math.cos(a) * RP, Math.sin(a) * RP]); }
    if (Math.abs(rb - RP) > 0.4) { pts.push([Math.cos(ab) * RP, Math.sin(ab) * RP]); pts.push([bx, bz]); } else pts.push([bx, bz]);
    return pts;
  }
  function targetFor(v, tm, night) {
    if (night > 0.55 || v.panic > 0) return { home: true };
    let tt = (tm + v.off) % v.total; if (tt < 0) tt += v.total;
    for (let i = 0; i < v.stops.length; i++) { tt -= v.stops[i].dwell; if (tt <= 0) return { stop: i }; }
    return { stop: 0 };
  }
  function setPath(v, tg) {
    const key = tg.call ? 'call' : tg.home ? 'home' : 's' + tg.stop; if (v.tgt === key) return; v.tgt = key;
    let pts = []; const h = v.homeHut;
    const wasIn = v.inside, ln = h.fur ? h.fur.lane : null;
    if (v.inside) { pts.push([v.x, v.z]); if (ln) pts.push([ln[0], ln[1]]); pts.push([h.door.c[0], h.door.c[1]], [h.door.front[0], h.door.front[1]]); v.inside = false; v.hidden = false; }
    const from = pts.length ? pts[pts.length - 1] : [v.x, v.z];
    if (tg.call) { const r = route(from[0], from[1], v.callPt[0], v.callPt[1]); pts = pts.concat(pts.length ? r.slice(1) : r); }      // the bell: walk to the plaza
    else if (tg.home) { const r = route(from[0], from[1], h.door.front[0], h.door.front[1]); pts = pts.concat(pts.length ? r.slice(1) : r); pts.push([h.door.c[0], h.door.c[1]]); if (ln) pts.push([ln[0], ln[1]]); const sp = h.fur ? h.fur.spot(v.slot) : { x: h.cx, z: h.cz }; pts.push([sp.x, sp.z]); }
    else { const s = v.stops[tg.stop], r = route(from[0], from[1], s.x, s.z); pts = pts.concat(pts.length ? r.slice(1) : r); }
    v.path = pts; v.pi = 1; v.thru = !!(tg.home || wasIn);      // thru: doorway legs skip the wall push-out
  }

  // ── humans (lazy: only inside VILLAGE_ACT_L of the player) ──
  function ensureHuman(v) {
    if (v.human || v.humanFail) return;
    try {
      const hm = createHuman(T, { color: ROLE_COL[v.role] || 0xffffff, role: v.role, lod: 'villager' }); hm.group.traverse((q) => { q.frustumCulled = false; });
      const s = v.role === 'kid' ? 1.15 : v.role === 'elder' ? 1.7 : 1.75; hm.group.scale.setScalar(s); hm.group.visible = false; hookRide(hm.group); group.add(hm.group); v.human = hm;
    } catch (e) {
      v.humanFail = true;
      const m = new T.Mesh(new T.CapsuleGeometry(0.35, 1.1, 3, 6), unlitMat(T, { color: ROLE_COL[v.role] || 0xffffff })); m.position.y = 0.9; const g = new T.Group(); g.add(m); g.visible = false; hookRide(g); group.add(g);
      v.human = { group: g, update() {}, dispose() { m.geometry.dispose(); m.material.dispose(); } };
    }
  }

  // ── golums ──
  const mats = (() => { try { return makeMaterials(T, { flex: false }); } catch (e) { return null; } })();
  // W3-H A5: a rounded stone figure. Two stacked rounded forms (belly + chest) in the village WALL tone, two rounded legs + two rounded arms in the ROOF tone,
  // two eyes in the accent. 4.375 m = 2.5 H (H 1.75 m), feet at y 0, forward -Z like the human rig. Limbs pivot at hip / shoulder (rotation.x in stepGolum).
  const GOLUM_R = 1.5;      // body circle for pushOut + punch reach (was 1.7 for the old 4.7 m wide block figure; torso half width 1.3 + 0.2)
  const GOLUM_H = 2.5 * 1.75;
  function golumMesh(r, blobs) {
    const g = plushGeometry(T, blobs, 'hi'); const m = new T.Mesh(g, mats.lit); m.frustumCulled = false; if (syncFn) m.onBeforeRender = syncFn; r.add(m); return m;
  }
  function buildGolum(i) {
    if (!mats) return null;
    const root = new T.Group(), G = { root, legL: null, legR: null, armL: null, armR: null };
    const wallB = [WALL[0] * 0.78, WALL[1] * 0.78, WALL[2] * 0.82], roofT = [ROOF[0] * 1.15, ROOF[1] * 1.15, ROOF[2] * 1.15];
    const am = col.set(TONES.accent), eyeC = [am.r, am.g, am.b], em = 1.4 / Math.max(eyeC[0], eyeC[1], eyeC[2], 0.05);      // >1.15 = self-lit in the lit shader
    const eye = [eyeC[0] * em, eyeC[1] * em, eyeC[2] * em];
    const h = GOLUM_H / 4.375;      // 1 at 2.5 H
    golumMesh(root, [
      { c: [0, 1.85 * h, 0], r: [1.05 * h, 0.8 * h, 0.85 * h], n: 2.4, q: 'M', rgb: WALL, rgb2: wallB },                  // belly
      { c: [0, 3.2 * h, 0], r: [1.3 * h, 1.175 * h, 1.0 * h], n: 2.4, q: 'L', rgb: WALL, rgb2: wallB },                    // chest + head, top = 2.5 H
      { c: [0.42 * h, 3.4 * h, -0.93 * h], r: [0.17 * h, 0.22 * h, 0.09 * h], n: 2, q: 'T', mir: 1, rgb: eye },            // eyes (accent)
    ]);
    const limb = (x, y, blob) => { const piv = new T.Group(); piv.position.set(x * h, y * h, 0); root.add(piv); golumMesh(piv, [blob]); return piv; };
    G.legL = limb(-0.7, 1.35, { c: [0, -0.65 * h, 0], r: [0.52 * h, 0.7 * h, 0.52 * h], n: 2.2, q: 'S', rgb: roofT });
    G.legR = limb(0.7, 1.35, { c: [0, -0.65 * h, 0], r: [0.52 * h, 0.7 * h, 0.52 * h], n: 2.2, q: 'S', rgb: roofT });
    G.armL = limb(-1.55, 3.3, { c: [0, -0.8 * h, 0], r: [0.5 * h, 1.0 * h, 0.5 * h], n: 2.2, q: 'S', rgb: roofT });
    G.armR = limb(1.55, 3.3, { c: [0, -0.8 * h, 0], r: [0.5 * h, 1.0 * h, 0.5 * h], n: 2.2, q: 'S', rgb: roofT });
    root.visible = false; group.add(root); return G;
  }
  const golums = [];
  { const n = rng() < 0.5 ? 2 : 1; for (let i = 0; i < n; i++) golums.push({ id: pid + ':g' + i, hp: GOLUM_HP, hpMax: GOLUM_HP, x: Math.cos(i * 3.14 + 0.5) * 8.4, z: Math.sin(i * 3.14 + 0.5) * 8.4, yaw: 0, y: wellY, target: null, tRef: null, tKind: '', cd: 1, wind: 0, ph: 0, pa: i * 3.14 + 0.5, pause: 0, anger: 0, M: null, dead: false, flash: 0, speedNow: 0, say(c) { return lingo.line({ seed: seed ^ (0x60C + i), role: 'guard', name: 'GOLUM', known: c }, 'warning'); } }); }

  // ── ground-truth helpers ──
  const pLocal = vec(0, 0, 0), vLocal = vec(0, 0, 0);
  function pushOut(g, r) {          // circle (x, z) vs every wall box (village metres): leave by the shortest axis
    for (let i = 0; i < walls.length; i++) {
      const b = walls[i]; if (g.y > b.max.y + 1 || g.y + 3 < b.min.y) continue;
      const cx = Math.max(b.min.x, Math.min(g.x, b.max.x)), cz = Math.max(b.min.z, Math.min(g.z, b.max.z)), dx = g.x - cx, dz = g.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (r - d) / d; g.x += dx * k; g.z += dz * k; }
      else { const l = g.x - b.min.x, rr = b.max.x - g.x, t = g.z - b.min.z, bb = b.max.z - g.z, m = Math.min(l, rr, t, bb); if (m === l) g.x = b.min.x - r; else if (m === rr) g.x = b.max.x + r; else if (m === t) g.z = b.min.z - r; else g.z = b.max.z + r; }
    }
  }
  const events = [];
  const village = {
    id: pid, name: vname, group, anchor, radius: 44 * BIG, huts: null, walls, well: { pos: [0, wellY, 0], box: wellBoxes }, bell, plots, stall, torches, villagers, golums, threat: null, events,
    roofMat: roofM, scanColor: 0xFFC060, lastMarket: null, stats: { tris, draws: 3 }, night: 0, near: null,
    toParent, toLocal, groundAt, market, setNight, stockOf: () => stock,
    solid: null, poi: null,
  };
  village.huts = huts.map((h) => ({ id: pid + ':h' + h.idx, tmpl: h.tm.id, center: [h.cx, h.cz], box: h.boxOut, door: { pos: [h.door.c[0], h.yb, h.door.c[1]], front: h.door.front, side: h.side }, walls: h.walls }));
  village.solid = { m: MAT, inv: INV, K: u, hw: 62 * BIG, hd: 62 * BIG, hh: 14 * BIG, a: walls, b: null, floors: floorRects };
  village.poi = { kind: 'village', name: vname, pos: anchor.pos.clone() };
  village.drain = () => events.splice(0, events.length);
  village.scanTargets = () => [{ type: 'village', id: pid, kind: 'village', name: 'VILLAGE ' + vname, pos: anchor.pos.clone(), color: village.scanColor }];
  village.overlaps = (p, rw) => {
    toLocal(p, vLocal); const r = rw / u + 0.05;
    for (let i = 0; i < walls.length; i++) { const b = walls[i]; if (vLocal.x > b.min.x - r && vLocal.x < b.max.x + r && vLocal.y > b.min.y - r && vLocal.y < b.max.y + r && vLocal.z > b.min.z - r && vLocal.z < b.max.z + r) return true; }
    return false;
  };
  village.nearVillager = (p, r, fwd) => {       // fwd (planet-local facing, optional): Q29 prompt = within r AND within 60 deg of facing (or within r/3 any angle)
    toLocal(p, vLocal); let bd = (r / u) * (r / u), b = null, fx = 0, fz = 0;
    if (fwd) { tA.copy(fwd).transformDirection(INV); fx = tA.x; fz = tA.z; }
    for (const v of villagers) {
      if (v.inside) continue; const dx = v.x - vLocal.x, dz = v.z - vLocal.z, dy = (v.y || 0) - vLocal.y, d = dx * dx + dz * dz + dy * dy * 0.1;
      if (d < bd && (!fwd || inCone(vLocal.x, vLocal.z, fx, fz, v.x, v.z, r / u, 60, r / u / 3))) { bd = d; b = v; }
    }
    return b;
  };
  // reachability is a straight walk from the well centre: the well ring itself is the start, not an obstacle (it surrounds [0,0], so every straight line crossed it and flagged every villager unreachable); inside/badSpawn keep the full wall set
  village.placement = (opts) => {
    const npcs = villagers.map((v) => ({ x: v.x, z: v.z, y: v.y, inside: v.inside })), rep = placementReport(npcs, walls, [0, 0], opts), wl = walls.filter((b) => !/^well-/.test(b.name)), r2 = placementReport(npcs, wl, [0, 0], opts);
    // a straight line from the well that the stall counter blocks is still a walk: the villagers go ring -> radial leg, bent round the counter by route() (W4b)
    const walkable = (i) => { const q = npcs[i], rb = Math.hypot(q.x, q.z), pts = [[Math.cos(Math.atan2(q.z, q.x)) * RP, Math.sin(Math.atan2(q.z, q.x)) * RP]]; if (rb > RP) detour(pts, q.x, q.z); else return false; for (let k = 1; k < pts.length; k++) if (wl.some((b) => segHitsBox(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], b))) return false; return true; };
    rep.unreachable = r2.unreachable.filter((i) => rep.inside.indexOf(i) < 0 && !walkable(i)); rep.pass = rep.outsideFrac >= (opts && opts.minOutside != null ? opts.minOutside : 0.7) && !rep.inside.length && !rep.unreachable.length && !rep.badSpawn.length; return rep;
  };
  village.onHit = (vid, aid) => {
    const v = villagers.find((q) => q.id === vid); if (!v) return false;
    const fresh = !village.threat || village.threat.id !== String(aid);
    v.panic = 10; v.flinch = 0.5; village.threat = { id: String(aid), t: 30 };
    for (const g of golums) if (!g.dead) { g.target = String(aid); g.anger = 30; g.tRef = null; g.tKind = aid === 'me' ? 'me' : 'mob'; }
    if (fresh) events.push({ type: 'golum', text: 'GOLUM · ' + (aid === 'me' ? 'YOU HIT ' + v.name.toUpperCase() : 'DEFENDING ' + v.name.toUpperCase()) });
    return true;
  };
  village.punchHit = (p, fwd, reach, dmg) => {
    toLocal(p, vLocal); tA.copy(fwd).transformDirection(INV); const rM = reach / u; let best = null, bd = 1e9;
    for (const v of villagers) { if (v.inside) continue; const dx = v.x - vLocal.x, dz = v.z - vLocal.z, d = Math.hypot(dx, dz); if (d < rM + 0.5 && (dx * tA.x + dz * tA.z) / (d || 1) > 0.25 && d < bd) { bd = d; best = { type: 'villager', id: v.id, o: v }; } }
    for (const g of golums) { if (g.dead || !g.M) continue; const dx = g.x - vLocal.x, dz = g.z - vLocal.z, d = Math.hypot(dx, dz); if (d < rM + GOLUM_R + 0.3 && (dx * tA.x + dz * tA.z) / (d || 1) > 0.1 && d < bd) { bd = d; best = { type: 'golum', id: g.id, o: g }; } }
    if (!best) return null;
    if (best.type === 'villager') village.onHit(best.id, 'me');
    else { const g = best.o; g.hp -= dmg || 6; g.flash = 0.25; g.target = 'me'; g.tKind = 'me'; g.anger = 25; if (g.hp <= 0) { g.dead = true; if (g.M) g.M.root.visible = false; } }
    return { type: best.type, id: best.id };
  };

  // ── per-frame ──
  let greetT = 0;
  function groundLive(x, z) { return groundAt(x, z, liveFn); }
  function stepGolum(g, dt, ctx, px, pz, haveP, mobsV) {
    if (g.dead) return;
    if (!g.M) g.M = buildGolum(golums.indexOf(g)); if (!g.M) return;
    g.anger = Math.max(0, g.anger - dt); if (g.anger <= 0 && g.tKind === 'me') { g.target = null; g.tKind = ''; }
    let tx = 0, tz = 0, has = false, ref = null;
    if (g.tKind === 'me' && haveP) { tx = px; tz = pz; has = true; }
    else {
      if (g.tKind === 'mob' || !g.target) {      // nearest night mob inside the village radius (or the mob that hit a villager)
        let bd = 1e9; g.target = null; g.tKind = '';
        for (const m of mobsV) { const dd = Math.hypot(m.x, m.z); if (dd > village.radius + 8) continue; const d = Math.hypot(m.x - g.x, m.z - g.z); if (d < bd) { bd = d; ref = m; } }
        if (ref) { g.target = 'mob:' + ref.id; g.tKind = 'mob'; g.tRef = ref; tx = ref.x; tz = ref.z; has = true; }
      }
    }
    let spd = 0;
    if (has) {
      const dx = tx - g.x, dz = tz - g.z, d = Math.hypot(dx, dz) || 1;
      let dyaw = Math.atan2(-dx, -dz) - g.yaw; while (dyaw > Math.PI) dyaw -= 6.2831853; while (dyaw < -Math.PI) dyaw += 6.2831853; g.yaw += dyaw * Math.min(1, 6 * dt);
      if (d > 2.9) { spd = GOLUM_V; g.x += dx / d * spd * dt; g.z += dz / d * spd * dt; }
      g.cd -= dt;
      if (d < 3.6 && g.cd <= 0 && g.wind <= 0) g.wind = 0.45;
      if (g.wind > 0) { g.wind -= dt; if (g.wind <= 0) { g.cd = 1.5; g.swing = 0.35; if (d < 4.2) { if (g.tKind === 'me') ctx.hurtPlayer && ctx.hurtPlayer(GOLUM_DMG_ME); else if (g.tRef) ctx.hurtMob && ctx.hurtMob(g.tRef.ref, GOLUM_DMG_MOB); } } }
    } else {
      g.pause -= dt;
      if (g.pause <= 0) {      // patrol the plaza ring slowly
        g.pa += 0.9 * dt / 8.4 * 1.0; const tx2 = Math.cos(g.pa) * 8.4, tz2 = Math.sin(g.pa) * 8.4, dx = tx2 - g.x, dz = tz2 - g.z, d = Math.hypot(dx, dz) || 1;
        spd = Math.min(1.5, d * 3); g.x += dx / d * spd * dt; g.z += dz / d * spd * dt;
        let dyaw = Math.atan2(-dx, -dz) - g.yaw; while (dyaw > Math.PI) dyaw -= 6.2831853; while (dyaw < -Math.PI) dyaw += 6.2831853; g.yaw += dyaw * Math.min(1, 3 * dt);
        if (!g.rng) g.rng = mulberry(0x60ED); if (g.rng() < dt * 0.04) g.pause = 4 + g.rng() * 6;      // W4: seeded (no Math.random in game code)
      }
    }
    const rr = Math.hypot(g.x, g.z); if (rr > village.radius + 14) { g.x *= (village.radius + 14) / rr; g.z *= (village.radius + 14) / rr; }
    g.y = groundLive(g.x, g.z); pushOut(g, GOLUM_R); g.y = groundLive(g.x, g.z);
    g.speedNow += (spd - g.speedNow) * Math.min(1, 6 * dt); g.ph += g.speedNow * dt * 1.15;
    const M = g.M, sw = Math.sin(g.ph) * Math.min(1, g.speedNow / 2) * 0.7;
    M.root.visible = true; M.root.position.set(g.x, g.y, g.z); M.root.rotation.y = g.yaw;
    M.legL.rotation.x = sw; M.legR.rotation.x = -sw; M.armL.rotation.x = -sw * 0.8;
    if (g.swing > 0) { g.swing -= dt; M.armR.rotation.x = -2.2 * (g.swing / 0.35) + 0.2; } else if (g.wind > 0) M.armR.rotation.x = -2.2 * (1 - g.wind / 0.45); else M.armR.rotation.x = sw * 0.8;
    g.pos = M.root.position;
  }

  const lookO = { x: 0, z: 0, d: 99 };
  const inHutNow = (h, px, py, pz) => { const f = h.fur; return !!f && Math.abs(py - f.yb) < 3 && px > f.inner.x0 - 0.3 && px < f.inner.x1 + 0.3 && pz > f.inner.z0 - 0.3 && pz < f.inner.z1 + 0.3; };      // villagers at their bed are drawn only while you are in the hut
  village.update = (dt, ctx) => {
    ctx = ctx || {}; const night = ctx.night || 0; village.night = night; setNight(night);
    if (village.threat) { village.threat.t -= dt; if (village.threat.t <= 0) village.threat = null; }
    const tm = ctx.t != null ? ctx.t : Date.now() / 1000, haveP = !!ctx.player;
    let px = 0, pz = 0, py = 0, pd = 1e12;
    if (haveP) { toLocal(ctx.player, vLocal); px = vLocal.x; py = vLocal.y; pz = vLocal.z; pd = anchor.pos.distanceTo(ctx.player); }
    { let ins = false; if (haveP) for (const h of huts) if (Math.abs(px - h.cx) < h.hx - TW / 2 && Math.abs(pz - h.cz) < h.hz - TW / 2 && py + 1.3 < h.yb + h.tm.h) { ins = true; break; }      // B-A13 cutaway: head (feet + 1.3 m) inside a hut footprint under its ceiling
      roofStep(roofM, dt, px, haveP ? py + 1.3 : -1e9, pz, ins); }
    bellT += dt; bellG.rotation.x = bellT < 9 ? 0.6 * Math.exp(-bellT * 0.8) * Math.sin(bellT * 8.4) : 0;      // the bell swings out over ~9 s
    stepSplash(dt);
    const act = pd < VILL_ACT_L * Lw + 60 * u;
    if (!act) { for (const v of villagers) { v.first = null; if (v.human) v.human.group.visible = false; } for (const g of golums) if (g.M) g.M.root.visible = false; village.near = null; return; }
    // mobs -> village metres
    const mobsV = [];
    if (ctx.mobs && ctx.mobs.length) for (const m of ctx.mobs) { toLocal(m.pos, tA); const x = tA.x, z = tA.z; if (Math.hypot(x, z) < village.radius + 25) mobsV.push({ id: m.id, ref: m.ref, x, z }); }
    // villagers
    let near = null, nd = 1e9;
    for (const v of villagers) {
      ensureHuman(v);
      if (v.known !== ctx.known) v.known = ctx.known || null;
      v.panic = Math.max(0, v.panic - dt); v.flinch = Math.max(0, v.flinch - dt); v.greetCd = Math.max(0, v.greetCd - dt);
      if (v.first == null) {      // first sim frame: snap to the routine so every client agrees
        v.first = 1; const tg = targetFor(v, tm, night);
        if (tg.home) { inSpot(v); v.yaw = v.sYaw != null ? v.sYaw : v.yaw; v.inside = true; }
        else { const s = v.stops[tg.stop]; v.x = s.x; v.z = s.z; v.inside = false; }
        v.tgt = tg.home ? 'home' : 's' + tg.stop; v.path = null;
      }
      v.callT = Math.max(0, (v.callT || 0) - dt);
      const tg = v.callT > 0 && night <= 0.55 && v.panic <= 0 ? { call: true } : targetFor(v, tm, night);      // the bell calls everyone to the plaza (night / panic still send them home)
      if (!(v.inside && tg.home)) setPath(v, tg);
      let moving = false;
      if (haveP && !v.inside && v.panic <= 0 && Math.hypot(v.x - px, v.z - pz) < 7.0) { v.attend = 6; v.yaw = Math.atan2(-(px - v.x), -(pz - v.z)); }      // Q29: approached -> stops walking 6 s and turns to face you
      if (v.attend > 0) v.attend -= dt;
      if (v.attend > 0 && v.panic <= 0) { /* hold position */ }
      else if (v.path && v.pi < v.path.length) {
        const q = v.path[v.pi], dx = q[0] - v.x, dz = q[1] - v.z, d = Math.hypot(dx, dz), sp = (v.panic > 0 ? WALK * 1.8 : WALK * (v.role === 'kid' ? 1.3 : v.role === 'elder' ? 0.7 : 1)) * dt;
        if (d <= sp) { v.x = q[0]; v.z = q[1]; v.pi++; } else { v.x += dx / d * sp; v.z += dz / d * sp; v.yaw = Math.atan2(-dx, -dz); moving = true; }
        if (v.pi >= v.path.length && v.tgt === 'home') { v.inside = true; v.path = null; if (v.sYaw != null) v.yaw = v.sYaw; }
      }
      if (!v.inside && !v.thru) pushOut(v, 0.3);      // Q29: never clipped into a hut/stall/well wall
      if (!v.path || (v.pi > 3 && v.tgt !== 'home')) v.thru = false;
      v.moving = moving; v.y = v.inside ? v.homeHut.yb : groundLive(v.x, v.z); v.pos.set(v.x, v.y, v.z);
      const hm = v.human;
      if (hm) {
        const vis = !v.inside || (haveP && inHutNow(v.homeHut, px, py, pz)); if (hm.group.visible !== vis) hm.group.visible = vis;
        if (vis) {
          // body yaw follows the heading with a ~0.12 s lag (turn rate fed to the rig for lean / head lead); stride is driven by the distance actually walked
          const hs = hm.group.scale.x || 1.75;
          if (v.yawV == null) v.yawV = v.yaw;
          let dyw = v.yaw - v.yawV; while (dyw > Math.PI) dyw -= 6.2831853; while (dyw < -Math.PI) dyw += 6.2831853;
          const ky = 1 - Math.exp(-dt / 0.12), turn = dt > 0 ? dyw * ky / dt : 0; v.yawV += dyw * ky;
          const stepD = v.px == null || dt <= 0 ? 0 : Math.min(Math.hypot(v.x - v.px, v.z - v.pz), 1.5 * dt * WALK * 2) / hs; v.px = v.x; v.pz = v.z;
          hm.group.position.set(v.x, v.y, v.z); hm.group.rotation.y = v.yawV;
          const gud = hm.group.userData; if (!gud.groundAt) gud.groundAt = (lx, lz) => { const c = Math.cos(v.yawV), sn = Math.sin(v.yawV); return (groundLive(v.x + (lx * c + lz * sn) * hs, v.z + (-lx * sn + lz * c) * hs) - v.y) / hs; };
          let look; if (haveP && !v.inside) { const ox = px - v.x, oz = pz - v.z, c = Math.cos(v.yawV), sn = Math.sin(v.yawV); lookO.x = (ox * c - oz * sn) / hs; lookO.z = (ox * sn + oz * c) / hs; lookO.d = Math.hypot(ox, oz) / hs; look = lookO; }
          try { hm.update(dt, { moving, running: v.panic > 0, airborne: false, speed: moving ? (v.panic > 0 ? 1 : 0.5) : 0, vH: moving && dt > 0 ? stepD / dt : 0, dist: stepD, turn, look, facing: 0, jet: 0, scan: 0 }); } catch (e) { /* ignore */ }
        }
      }
      if (haveP && !v.inside) { const d = Math.hypot(v.x - px, v.z - pz); if (d < nd) { nd = d; near = v; } }
      // a mob within 2.5 m of a villager = a hit on a villager
      if (!v.inside) for (const m of mobsV) if (Math.hypot(m.x - v.x, m.z - v.z) < 2.5 && (v.mobCd = (v.mobCd || 0)) <= 0) { v.mobCd = 3; village.onHit(v.id, 'mob:' + m.id); }
      if (v.mobCd > 0) v.mobCd -= dt;
    }
    village.near = near;
    // greet within 3 H (5.25 m)
    greetT -= dt;
    if (near && nd < 5.25 && near.greetCd <= 0 && greetT <= 0) { near.greetCd = 40; greetT = 4; events.push({ type: 'greet', v: near, text: lingo.line({ seed: near.seed, role: near.role, name: near.name, known: near.known, _n: near._n++ }, near._n % 3 === 0 ? 'shopper' : 'greeting') }); }
    // golums
    for (const g of golums) stepGolum(g, dt, ctx, px, pz, haveP, mobsV);
    // hut doors: eased open when the player (within 1.5 H) or a walker is at the threshold, shut again after
    for (const h of huts) {
      const D = h.doorObj; if (!D) continue; let want = 0;
      if (haveP && Math.abs(py - h.yb) < 3 && Math.hypot(h.door.c[0] - px, h.door.c[1] - pz) < DOOR_OPEN_R) want = 1;
      if (!want) for (const v of villagers) if (!v.inside && Math.hypot(v.x - h.door.c[0], v.z - h.door.c[1]) < 2.4) { want = 1; break; }
      D.a += (want - D.a) * (1 - Math.exp(-DOOR_EASE * dt)); D.g.rotation.y = D.th + D.sg * DOOR_OPEN_A * D.a;
    }
  };

  // ── world interactions (ship.js footTarget/footAct call village.interactNear(p).use(ctx), prompt string = .label; same 'F · VERB' shape as the shop) ──
  function stepSplash(dt) {
    if (!splash || splashT > 1.4) return; splashT += dt;
    const on = splashT < 1.4; splash.g.visible = on;
    if (on) for (const q of splash.q) { const t = Math.max(0, splashT - q.d); q.m.visible = t > 0; q.m.position.set(Math.cos(q.a) * q.r * t, wellY + 0.6 + q.v * t - 4.9 * t * t, Math.sin(q.a) * q.r * t); }
  }
  village.ring = (ctx) => {
    bellT = 0; const n = villagers.length;
    villagers.forEach((v, i) => { const a = i / n * 6.2831853 + 0.3; v.callPt = [Math.cos(a) * 4.2, Math.sin(a) * 4.2]; if (v.panic <= 0) { v.callT = BELL_CALL_S; v.tgt = ''; } });
    try { if (ctx && ctx.aPlay) ctx.aPlay('ui', { vel: 0.9, pitch: 0.55 }); } catch (e) { /* ignore */ }
    return true;
  };
  village.drawWater = (ctx) => {      // the item hook is ctx.giveItem(item); without it the well just splashes
    if (!splash) {
      const g = new T.Group(), geo = new T.SphereGeometry(0.09, 6, 4), mat = unlitMat(T, { color: 0xBEEFFF }), q = [];
      for (let i = 0; i < 7; i++) { const m = new T.Mesh(geo, mat); m.frustumCulled = false; if (syncFn) m.onBeforeRender = syncFn; g.add(m); q.push({ m, a: i * 0.9, r: 0.5 + (i % 3) * 0.25, v: 2.6 + (i % 4) * 0.5, d: i * 0.04 }); }
      g.visible = false; g.name = 'well-splash'; group.add(g); splash = { g, q, geo, mat };
    }
    splashT = 0;
    try { if (ctx && ctx.aPlay) ctx.aPlay('step', { level: 0, vel: 0.5 }); } catch (e) { /* ignore */ }
    if (ctx && typeof ctx.giveItem === 'function') { try { ctx.giveItem(waterItem); } catch (e) { /* ignore */ } }
    return waterItem;
  };
  const IA_BELL = { kind: 'bell', label: 'F · RING BELL', use: (ctx) => village.ring(ctx) }, IA_WELL = { kind: 'well', label: 'F · DRAW WATER', use: (ctx) => village.drawWater(ctx) };
  // hut props: bed -> F · REST (ctx.heal(1, 'rest') when the caller has it, else aPlay + village.rested), chest -> F · OPEN (one seeded item per UTC day per chest via ctx.giveItem)
  const chestDay = {}, dist2R = (r, x, z) => { const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1); return dx * dx + dz * dz; };
  village.rested = null;
  village.rest = (h, ctx) => {
    village.rested = { t: Date.now(), hut: h.idx, id: pid + ':h' + h.idx };
    let healed = false; try { if (ctx && typeof ctx.heal === 'function') { ctx.heal(1, 'rest'); healed = true; } } catch (e) { /* ignore */ }
    try { if (ctx && ctx.aPlay) ctx.aPlay('ui', { vel: 0.5, pitch: healed ? 0.7 : 0.45 }); } catch (e) { /* ignore */ }
    return true;
  };
  village.chestItem = (h) => {      // seeded: pid + hut + UTC day -> half resource, half a village-menu item
    const dk = dayKey(), r = mulberry(hashStr('chest:' + pid + ':' + h.idx + ':' + dk));
    if (r() < 0.5) { const kinds = Object.keys(RESOURCE_BASE); return resourceItem(kinds[Math.floor(r() * kinds.length)], pn.name || pid); }
    const menu = storeMenu('village:' + pid + ':chest' + h.idx, 8, new Date().toISOString().slice(0, 10)).filter((q) => q.kind !== 'ball'); return menu.length ? menu[Math.floor(r() * menu.length)] : resourceItem('plant', pn.name || pid);
  };
  village.openChest = (h, ctx) => {
    const dk = dayKey(); let it = null;
    if (chestDay[h.idx] !== dk) {
      it = village.chestItem(h);
      if (ctx && typeof ctx.giveItem === 'function') { try { ctx.giveItem(it); chestDay[h.idx] = dk; } catch (e) { it = null; } } else it = null;
    }
    try { if (ctx && ctx.aPlay) ctx.aPlay('ui', { vel: 0.7, pitch: it ? 0.9 : 0.5 }); } catch (e) { /* ignore */ }
    return it;
  };
  for (const h of huts) if (h.fur) { h.iaRest = { kind: 'rest', label: 'F · REST', use: (ctx) => village.rest(h, ctx) }; h.iaChest = { kind: 'chest', label: 'F · OPEN', use: (ctx) => village.openChest(h, ctx) }; }
  village.interactNear = (p) => {
    if (!p) return null;
    toLocal(p, vLocal);
    for (const h of huts) {
      const f = h.fur; if (!f || Math.abs(vLocal.y - f.yb) > 2.5) continue;
      const q = f.inner; if (vLocal.x < q.x0 - 0.4 || vLocal.x > q.x1 + 0.4 || vLocal.z < q.z0 - 0.4 || vLocal.z > q.z1 + 0.4) continue;
      const db = dist2R(f.bed, vLocal.x, vLocal.z), dc = dist2R(f.chest, vLocal.x, vLocal.z);
      if (db < IA_R * IA_R && db <= dc) return h.iaRest;
      if (dc < IA_R * IA_R) return h.iaChest;
    }
    if (Math.abs(vLocal.y - wellY) > 2.5) return null;
    if (Math.hypot(vLocal.x - BELL_POST[0], vLocal.z - BELL_POST[1]) < 2.2) return IA_BELL;
    return Math.hypot(vLocal.x, vLocal.z) < 3.9 ? IA_WELL : null;
  };

  village.serialize = () => { syncStock(); return { day: stockDay, stock: Object.assign({}, stock), chests: Object.assign({}, chestDay) }; };
  village.restore = (o) => { if (!o || typeof o !== 'object') return; if (o.chests && typeof o.chests === 'object') { const dk = dayKey(); for (const k in o.chests) if (o.chests[k] === dk) chestDay[k] = dk; } if (o.day === dayKey() && o.stock && typeof o.stock === 'object') { stockDay = o.day; stock = {}; for (const k in o.stock) if (typeof o.stock[k] === 'number') stock[k] = o.stock[k] | 0; } };
  village.syncStock = syncStock;
  village.dispose = () => {
    for (const v of villagers) if (v.human) { try { v.human.dispose(); } catch (e) { /* ignore */ } }
    for (const g of golums) if (g.M) g.M.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    doorGeo.dispose(); bellG.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); if (splash) { splash.geo.dispose(); splash.mat.dispose(); }
    litMesh.geometry.dispose(); emiMesh.geometry.dispose(); roofGeo.dispose(); litMat.dispose(); emiMat.dispose(); roofM.dispose();
    if (group.parent) group.parent.remove(group);
  };
  return village;
}
