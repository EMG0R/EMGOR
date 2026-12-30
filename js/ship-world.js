// ship-world.js — INTERGALACTIC 7/11 stores, Burger House, NPCs and shards for ship mode (docs/ship-mode.md rev 21 C + rev 23 D).
//
//   createWorld(THREE, ps, L, { parts, weapons }) -> world
//     world.group             THREE.Group in PLANET-LOCAL space (the planet module parents it into its 'ride' group). Empty until attach().
//     world.attach(node)      build this planet's stores + shards + Burger House (one store per outpost; if the planet has none, one at the flattest land spot found by sampling)
//     world.detach()          remove them and free their per-planet GPU data (the world can attach again)
//     world.stores            [{ id, name, pos, npcSpot:{pos,facing}, counter:{pos,radius}, clerk:{ name, seed, role, known, lines[3], human },
//                               inventory:{ weapons[4], upgrades:{ shield:[3 tiers], engine:[3 tiers] }, snack },
//                               menu:[item x24]  (js/ship-items.js, sorted by price),
//                               dealers:[{ id, name, seed, role:'dealer', known, human, pos (live, parent frame), radius, menu:[item x6], say(ctx, item?) }] x2,
//                               shoppers:[{ id, name, seed, role: shopper|conspiracy|pilot|kid|cop, known, human, pos (live), radius, say(ctx) }] x3..6,
//                               characters:[...] (the shoppers with a special role),
//                               interior:{ floorY, walls:[box], aisles:[box], size:{w,d,h}, unit, matrix (store-local metres -> planet-local), inverse,
//                                          toParent(v,out), toStore(v,out), inside(p parent-frame) },
//                               burgerHouse: world.burgerHouse on the first store, else null }]      all positions planet-local (Vector3)
//        box = { name, min:Vector3, max:Vector3 } in STORE-LOCAL metres (x across, z toward the glass front (+z), y up from the slab; floorY = standing height).
//        Convert with store.interior.toParent / matrix; 1 m = interior.unit world units (= H_RATIO L / 1.75 = a human's height is 1.75 m).
//     world.cvs               Q14 POKEMANS CVS { id, name, pos, reviveWin, healWin, radius, matrix, unit, walls:[box] } or null; world.setCvsSite(dir|null, nodeId) places it (flat pad slot 2, ship.js); world.nearCvs = { kind:'revive'|'heal', cvs } | null
//     world.burgerHouse       { id, pos, windowPos, radius, clerk:{ name, seed, role:'fries', known, human, say(ctx) }, menu:[FRIES], walls:[box], interior-like matrix } or null before attach
//     world.known             Set of learned concepts (ship-lingo). world.setKnown(set) rebinds every NPC to the player's saved Set.
//     world.shards            [{ id, pos, taken }]    20 per planet; pos is the resting spot (planet-local), the crystal floats ~0.9 L above it
//     world.takeShard(id)     -> the shard (and hides it) or null if unknown / already taken.  world.markTaken([ids]) restores saved state silently.
//     world.onShard           optional callback(shard): update() auto-takes a shard when the player is within 1.6 L and calls this
//     world.resources         [{ id, kind: crystal|plant|ore|ice|spore, pos (planet-local, ground), n (remaining 3-8), nMax, taken, at }]  40 per planet, seeded; lush plant+crystal, rocky ore+crystal,
//                             icy ice+crystal, gas giants spore only (floating).  world.harvest(id) -> { id, item (resourceItem), n: 1-3 } and n -= 1 (node hides + timestamps at 0) or null.
//     world.markHarvested(ids|{id:ts|{n,at}})  restore saved state silently (after attach);  world.resourceState() -> { id: { n, at } } for the caller to persist; nodes respawn RESPAWN_MS (20 real min) after `at`.
//     world.nearResource(p, radius) -> nearest untaken node within radius (planet-local p) or null.   world.scanTargets() -> [{ type: resource|shard|store, id, kind, name, pos, color }]  untaken only.
//     world.setScan(0..1)     brightens resource emissives (scanner pulse)
//     world.npcLine(id)       id of a store (or its clerk, any NPC id, 'burger'): next lingo line (string with alien-word markers, see ship-lingo render()).
//     world.npcSay(id, ctx)   same with an explicit context ('greeting'|'pitch'|'gossip'|'warning'|'lore'|'dealer'|'cashier'|'fries'|'shopper')
//     world.update(t, dt, playerLocalPos)   animation + proximity; sets world.nearStore (counter within reach), world.nearBurger (window within reach), world.nearNpc (nearest shopper/dealer within ~3.5 m)
//     world.dispose()
//   rev 27 shelves + shoplifting: store.shelves [{ id, storeId, pos (store-local m), world (planet-local, live), item, n (3-6), nMax, taken }] x6;
//     world.nearShelf(p, r) -> nearest stocked shelf (p planet-local, r planet units) | null;  world.grabShelf(id) -> item (n-1, hides a box, joins world.cart) | null.
//     store.security { cop (stationcop NPC | null, ~50 % of stores, patrols a loop; cop.pos live), state: patrol|warn|chase|busted|none, seen, range (12 m), cone (100 deg), sees(p planet-local) -> bool, line }.
//     world.heat 0..3 (+1 per grab while seen, -1/min); >=2 -> guard chases, >=3 (or caught) -> world.onBusted({store,items,total,fine,line}) (cart returned to shelves, heat 0).
//     world.cart [{item,shelfId,storeId}], world.cartTotal(), world.checkout() -> total gorCoin (clears cart + heat; world.lastCheckout = items). world.onCopSay({store,cop,state,line}) on warn/chase.
//   2026-11-25 plush pass (docs/audit-2026-11-25/changes-world.md): world.storeOffset(padRadius) = pad centre -> store glass front, derived from the REAL pad radius (apothem + 1.2 L gap + the parking depth) so the store,
//     apron and parking slabs sit fully off the hex plate; every box in makeSoup is rounded by default (ship-look.js bevel template, cached by dims + radius); colours come from ship-look.js TONES; the lit material
//     is ship-look.js softMat (planet light rig + 4-step toon ramp). Ceiling 2.8 H, door 1.0 x 1.6 H, counters 0.6 H.
//   world.interactNear(feetPlanetLocal) -> { kind:'sit'|'stand', label:'F · SIT'|'F · STAND', use() } | null   Burger House seats (5 stools + 8 bench seats). ship.js footTarget/footAct route it (see changes-world.md);
//     use() asks ship-foot.js (SEAT) to freeze the pose at the seat; any move key stands you up.
//   STORE_NAME is the one constant to rename the shop (the lit sign, the UI and the clerk lines read it).
//   Also exported for the station: createStandaloneStore(THREE, opts), transformBoxes(boxes, matrix).
// Scale: the store is modelled in metres (planet store 64 x 40 x 15, station store 40 x 26 x 12; see makeDims); a human is 1.75 m = H_RATIO L.
// Draw calls: stores = 4 instanced draws (bodies, emissives, signs, glass) for all outposts + 2 per human (visible only within ~30 L); shards = 1; Burger House = 3.
// Store shell + shelves + item boxes is ONE shared geometry (see world.storeTris, <= 6000) instanced per outpost.
import { createHuman } from './ship-human.js';
import { storeMenu, dealerMenu, partsMenu, FRIES, resourceItem } from './ship-items.js';
import * as lingo from './ship-lingo.js';
import { SEAT } from './ship-foot.js';

export const STORE_NAME = 'INTERGALACTIC 7/11';
export const STORE_COLOR = 0x8A3CFF;
export const SHARDS_PER_PLANET = 20;
export const SHARD_VALUE = 25;
import { H_RATIO as HUMAN_H } from './ship-scale.js';   // human height in L (one definition, ship-scale.js)
const WT = 0.5, FY = 0.22;              // wall thickness, floor standing height (store footprints: see makeDims)

function hashStr(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry(a) { a |= 0; return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

import { softMat, roofMat, roofAttrs, roofStep, glowMat, unlitMat, mixHex, rboxEmit, TONES, bevelTemplate, bevelRadius, boxKind, softNormal } from './ship-look.js';
export { rboxEmit };      // the one rounded-box generator lives in ship-look.js; ship-village imports it from here

// ── non-indexed box soup with vertex colours + normals (flat boxes, rounded boxes, cylinders / capsules) ──
function makeSoup(T, geoMin) {
  const pos = [], col = [], nrm = [], c = new T.Color(), q = new T.Vector3();
  const tri = (a, b, cc, na, nb, nc, r, g, bl) => { for (const [p, n] of [[a, na], [b, nb], [cc, nc]]) { pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]); col.push(r, g, bl); } };
  const soup = {
    // box: size (w,h,d), centre x, bottom y, centre z, colour, optional rotation about X (rad) around its own centre. ship-look.js boxKind decides the shape: real rounded geometry
    // (default radius bevelRadius: min(0.16 m, 0.3 x the smallest side), cached template), a 12-tri box with pillowed normals (small / skip-face boxes), or flat (thin boards).
    box(w, h, d, cx, y0, cz, hex, rx = 0, brightness = 1, skip = 0) {
      const kind = boxKind(w, h, d, skip, rx, geoMin);
      if (kind === 'bevel') { soup.rbox(w, h, d, cx, y0, cz, hex, bevelRadius(w, h, d), rx, brightness, 1); return; }
      c.set(hex); const r = c.r * brightness, g = c.g * brightness, b = c.b * brightness, soft = kind === 'soft';
      const corners = [], cs = rx ? Math.cos(rx) : 1, sn = rx ? Math.sin(rx) : 0;
      for (let i = 0; i < 8; i++) {
        q.set((i & 1 ? 0.5 : -0.5) * w, (i & 2 ? 0.5 : -0.5) * h, (i & 4 ? 0.5 : -0.5) * d);
        if (rx) { const y = q.y * cs - q.z * sn, z = q.y * sn + q.z * cs; q.y = y; q.z = z; }
        corners.push([q.x + cx, q.y + y0 + h / 2, q.z + cz]);
      }
      // faces by corner index: bit0=x, bit1=y, bit2=z.  Two triangles per face, CCW seen from outside (DoubleSide anyway).
      const quads = [[1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4], [4, 5, 7, 6], [0, 2, 3, 1]];
      const fn = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      quads.forEach((f, fi) => { if (skip & (1 << fi)) return; if (fi === 3 && !rx && y0 <= 2.0) return; /* resting on the floor: bottom face is never seen */
        const n0 = fn[fi];
        for (const t of [[0, 1, 2], [0, 2, 3]]) for (const k of t) {
          const p = corners[f[k]], ci = f[k];
          let n = soft ? softNormal(n0, ci & 1 ? 1 : -1, ci & 2 ? 1 : -1, ci & 4 ? 1 : -1) : n0;
          if (rx) n = [n[0], n[1] * cs - n[2] * sn, n[1] * sn + n[2] * cs];
          pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]); col.push(r, g, b);
        } });
    },
    // rounded box (same arguments + bevel radius r, m = arc segments per 45 deg half-bevel): inner box + r-radius shell, smooth normals. radius is clamped to 0.5 * the smallest side.
    // The triangles come from a template cached by dims + radius + m (ship-look.js bevelTemplate), so 200 boxes of one size share one build.
    rbox(w, h, d, cx, y0, cz, hex, rad, rx = 0, brightness = 1, m = 2) {
      c.set(hex); const cr = c.r * brightness, cg = c.g * brightness, cb = c.b * brightness;
      const ca = rx ? Math.cos(rx) : 1, sa = rx ? Math.sin(rx) : 0, hy = h / 2, tp = bevelTemplate(w, h, d, rad, m), P = tp.pos, N = tp.nrm, oy = y0 + hy;
      for (let i = 0; i < P.length; i += 3) {
        let x = P[i], y = P[i + 1], z = P[i + 2], nx = N[i], ny = N[i + 1], nz = N[i + 2];
        if (rx) { const yy = y * ca - z * sa, zz = y * sa + z * ca; y = yy; z = zz; const ny2 = ny * ca - nz * sa, nz2 = ny * sa + nz * ca; ny = ny2; nz = nz2; }
        pos.push(x + cx, y + oy, z + cz); nrm.push(nx, ny, nz); col.push(cr, cg, cb);
      }
    },
    // vertical cylinder with an optional hemispherical dome on top: radius rad, shaft height h from y0, seg sides
    pillar(rad, h, cx, y0, cz, hex, cap = 'dome', seg = 14, brightness = 1) {
      c.set(hex); const cr = c.r * brightness, cg = c.g * brightness, cb = c.b * brightness;
      const rings = cap === 'dome' ? 4 : 0, prof = [[rad, 0, 0], [rad, h, 0]];
      for (let k = 1; k <= rings; k++) { const a = (Math.PI / 2) * k / rings; prof.push([rad * Math.cos(a), h + rad * Math.sin(a), a]); }
      const P = (k, a) => [cx + Math.cos(a) * prof[k][0], y0 + prof[k][1], cz + Math.sin(a) * prof[k][0]];
      const N = (k, a) => { const e = prof[k][2]; return [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]; };
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
        for (let k = 0; k < prof.length - 1; k++) {
          tri(P(k, a0), P(k + 1, a1), P(k, a1), N(k, a0), N(k + 1, a1), N(k, a1), cr, cg, cb);
          tri(P(k, a0), P(k + 1, a0), P(k + 1, a1), N(k, a0), N(k + 1, a0), N(k + 1, a1), cr, cg, cb);
        }
      }
    },
    // Q55 pill slab: flat top at `top` over a rounded rect inset by `bevel`, then a bevel down to top - thick at the outline (corner radius rc), plus a hidden skirt box `skirt` deep so a
    // curved/sloping neighbour never shows a hole. The flat top is EXACTLY the registered floor rect (outline inset by bevel) so the visible mesh == ps.groundTruth there.
    slab(cx, cz, w, d, top, thick, bevel, rc, hex, skirt, brightness = 1) {
      c.set(hex); const cr = c.r * brightness, cg = c.g * brightness, cb = c.b * brightness, hx = w / 2, hz = d / 2, R = Math.max(0.2, Math.min(rc, hx, hz)), NS = 5;
      const ring = (inset, y) => { const out = [], r = Math.max(0.05, R - inset), ax = hx - inset - r, az = hz - inset - r;
        for (let k = 0; k < 4; k++) for (let s = 0; s <= NS; s++) { const a = (k + s / NS) * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), qx = k === 0 || k === 3 ? 1 : -1, qz = k < 2 ? 1 : -1; out.push([cx + qx * ax + ca * r, y, cz + qz * az + sa * r, ca, sa]); }
        return out; };
      const o = ring(0, top - thick), i = ring(bevel, top), n = o.length, up = [0, 1, 0];
      const nn = (p) => { const l = Math.hypot(p[3] * thick, bevel, p[4] * thick) || 1; return [p[3] * thick / l, bevel / l, p[4] * thick / l]; };
      for (let k = 0; k < n; k++) { const k2 = (k + 1) % n, a = i[k], b = i[k2], oa = o[k], ob = o[k2];
        tri([cx, top, cz], a, b, up, up, up, cr, cg, cb);
        tri(a, oa, ob, nn(a), nn(oa), nn(ob), cr, cg, cb); tri(a, ob, b, nn(a), nn(ob), nn(b), cr, cg, cb); }
      if (skirt > 0) soup.box(w - 2 * bevel - 0.4, skirt, d - 2 * bevel - 0.4, cx, top - thick - skirt, cz, hex, 0, 0.7 * brightness, 4);
    },
    // flat horizontal quad (top face only): checker tiles
    quadY(x0, z0, x1, z1, y, hex) { c.set(hex); const r = c.r, g = c.g, b = c.b, up = [0, 1, 0]; tri([x0, y, z0], [x0, y, z1], [x1, y, z1], up, up, up, r, g, b); tri([x0, y, z0], [x1, y, z1], [x1, y, z0], up, up, up, r, g, b); },
    geometry() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      g.computeBoundingSphere();
      return g;
    },
    tris() { return pos.length / 9; },
  };
  return soup;
}

// lit material shared by the outposts and the village (sky fill + warm key + fog, vertex colour + vertex normal); bind to the planet's uniforms with ps.shared
export function makeLitMaterial(T, ps) { return softMat(T, ps); }      // ship-look.js: the one lit material (planet light rig + soft toon ramp)

// ── layout plan for a store of W x D x H metres (all store-local metres, front +Z). Planet stores are PD (64x40x15, ~2.5x the old floor area); the station store is CD (the old 40x26 footprint, same look). ──
const DOOR_H_STATION = 2.4 * 1.75;      // D3: the compact (station) store door + glass front is 2.4 H tall (was H/2 = 6 m = 3.4 H)
function makeDims(W, D, H) {
  const HW = W / 2, HD = D / 2, P = 5.6;                     // P = lane pitch: 1.6 m gondola + 4 m aisle (2.3 human heights)
  const xs = -HW + 3.2, nL = Math.floor((HW - 5.5 - xs) / P) + 1, lanes = [], gondolas = [];
  for (let j = 0; j < nL; j++) lanes.push(xs + P * j);
  for (let j = 0; j < nL - 1; j++) gondolas.push(lanes[j] + P / 2);
  const gz0 = -HD + 5.8, gz1 = HD - 12.5, zN = -HD + 4.0, zS = gz1 + 2.4, cX = W * 0.1625, cZ = HD - 4.2;
  const la = lanes[1], lb = lanes[Math.min(3, nL - 2)];
  const racks = []; for (let i = 0; i < 6; i++) racks.push([lanes[1 + (i >> 1)] - 1.3, gz0 + (gz1 - gz0) * (i % 2 ? 0.75 : 0.25)]);
  return { W, D, H, HW, HD, P, lanes, gondolas, gz0, gz1, zN, zS, cX, cZ, qx: lanes[nL - 1], racks, guard: [{ x: la, z: zS }, { x: la, z: zN }, { x: lb, z: zN }, { x: lb, z: zS }], gh: DOOR_H_STATION, signW: Math.round(W * 0.5), signH: Math.round(W * 0.5) / 4.57,
    sg: { sY: H + 1.0 + Math.round(W * 0.5) / 4.57 / 2, sZ: HD + 0.5, tx: -HW + 3.5, tz: HD + 4.4, tcy: H + 6, tw: 7.0, th: 5.6 }, gl: { DW: 2.9, pier: 1.4, y0: 1.1 }, clerkDz: -2.4, custDz: 2.1, queueDz: 1.9, counterR: 4.5 };
}
// Q60 human-scaled planet store (store-local unit = 1 m, a 1.75 m human = 1 H). 2026-11-25 plush pass: door 1.0 H wide x 1.6 H tall, ceiling 2.8 H inside / 3.1 H roof, counter 0.6 H, shelves 0.6-1.2 H in 3 tiers, aisles 1.0 H, sign board 0.6 H.
const HM = 1.75;
const ROOF_T = 0.9, ROOF_OH = 0.5, ROOF_OH_C = 0.3, CORNER_R = 0.55;      // A3 (W2-W): soft roof slab 0.9 m (0.5 H) thick, R 0.45 m; overhang 0.5 m each side (7/11, Burger: ship-foot CONTAIN_EDGE is tuned to it; CVS 0.3 m); wall corners are R 0.55 m (0.31 H) columns
function makeDimsH(W, D) {
  // 2026-11-27 (world3): ceiling 4.2 H, door 1.4 x 2.4 H, aisle 1.6 H (lane pitch = aisle + 1 m gondola), at most 4 lanes (3 gondolas)
  const H = 4.2 * HM, HW = W / 2, HD = D / 2, P = 1.6 * HM + 1.0, xs = -HW + 2.4, lanes = [], gondolas = [];
  const nL = Math.min(4, Math.floor((HW - 3.4 - xs) / P) + 1);
  for (let j = 0; j < nL; j++) lanes.push(xs + P * j);
  for (let j = 0; j < nL - 1; j++) gondolas.push(lanes[j] + P / 2);
  const gz0 = -HD + 3.7, gz1 = HD - 4.7, zN = -HD + 2.4, zS = gz1 + 1.1, cX = W * 0.17, cZ = HD - 2.6;
  const racks = []; for (let i = 1; i < nL; i++) racks.push([lanes[i], -HD + 1.0]);      // stock racks stand against the back wall at each lane (3 of them)
  const la = lanes[1], lb = lanes[Math.min(3, nL - 2)], sw = 8.0, sh = sw / 4.57;
  return { human: true, W, D, H, HW, HD, P, lanes, gondolas, gz0, gz1, zN, zS, cX, cZ, qx: lanes[nL - 1], racks, guard: [{ x: la, z: zS }, { x: la, z: zN }, { x: lb, z: zN }, { x: lb, z: zS }],
    gh: 2.4 * HM, DW: 0.7 * HM, signW: sw, signH: sh, apronZ1: HD + 4.4, parkZ1: HD + 10.9,      // apronZ1 / parkZ1: where the apron and the parking slabs end (store-local), the pad offset (storeMatrix) reads parkZ1
    sg: { sY: H + 0.2 + ROOF_T + 0.25 + sh / 2, sZ: HD + 0.42, tx: 0, tz: 0, tcy: 0, tw: 0, th: 0 }, gl: { DW: 0.7 * HM, pier: 1.0, y0: 0.8 }, clerkDz: -0.95, custDz: 1.3, queueDz: 1.3, counterR: 3.2 };
}
const PD = makeDimsH(20, 18), CD = makeDims(40, 26, 12);
const ITEM_COLORS = TONES.stock;      // ship-look.js: stock on the shelves is the ramp + the accent, nothing else
const PLUM = mixHex(TONES.dark, TONES.shelfD, 0.45), ASPHALT = mixHex(TONES.floor, TONES.dark, 0.5), ASPHALT2 = mixHex(TONES.floor, TONES.dark, 0.62), TILE = mixHex(TONES.floor, TONES.wall, 0.5), CRATE = mixHex(TONES.accent, TONES.dark, 0.6);
const SEVEN = { ORANGE: 0xF58220, GREEN: 0x00A651, RED: 0xE31B23 };

// ── the INTERGALACTIC 7/11: white box, orange/green/red stripe band, red lettering on white, glass front + centre door, flat roof. Front (glass, door) faces +Z. ──
function buildStoreGeoms(T, opts) {
  opts = opts || {};
  const d = opts.dims || PD, { W, D, H, HW, HD } = d;
  const B = makeSoup(T, 0.6), E = makeSoup(T, 0.6), walls = [], aisles = [];      // the compact (station) store is modelled at ~2.3x the planet store: bevel geometry only on its big pieces
  // 2026-12-27 (W2-W, A3): the station 7/11 is two materials + ONE accent too: wall tone, floor tone, the palette accent. Every older tone name aliases one of the three (shadowing the module constants).
  const WALL = TONES.wall, MB = TONES.floor, ACC = TONES.accent, TRIM = WALL, DARK = MB, FLOOR = MB, SHELF = MB, SHELFD = MB, CHROME = MB, RED = ACC;
  const PLUM = MB, ASPHALT = MB, ASPHALT2 = MB, TILE = MB, CRATE = ACC, SEVEN = { ORANGE: ACC, GREEN: ACC, RED: ACC }, pal = stockPalette();
  const rec = (list, name, w, h, dd, cx, y0, cz) => list.push({ name, min: [cx - w / 2, y0, cz - dd / 2], max: [cx + w / 2, y0 + h, cz + dd / 2] });
  const wall = (name, w, h, dd, cx, y0, cz, hex, rad) => { if (rad) B.rbox(w, h, dd, cx, y0, cz, hex, rad); else B.box(w, h, dd, cx, y0, cz, hex); rec(walls, name, w, h, dd, cx, y0, cz); };
  const aisle = (name, w, h, dd, cx, y0, cz) => rec(aisles, name, w, h, dd, cx, y0, cz);
  let ci = 0; const nextCol = () => pal[(ci++ * 7 + 3) % pal.length];
  const gh = d.gh, top = H + 0.2;

  // slab + foundation + tile floor (+ two lit strips along the cross aisles)
  B.rbox(W + 1.6, 3.2, D + 1.6, 0, -3.0, 0, ASPHALT, 0.9, 0, 1, 1); B.rbox(W + 1.6, 0.5, D + 1.6, 0, -0.3, 0, FLOOR, 0.24, 0, 1, 1); B.box(W - 1, 0.02, D - 1, 0, 0.2, 0, TILE);
  E.box(W - 4, 0.02, 0.2, 0, 0.22, d.zS, WALL, 0, 0.7); E.box(W - 4, 0.02, 0.2, 0, 0.22, d.zN, WALL, 0, 0.7);
  // white shell
  wall('back', W, H, WT, 0, 0.2, -HD + WT / 2, WALL);
  wall('wallL', WT, H, D, -HW + WT / 2, 0.2, 0, WALL); wall('wallR', WT, H, D, HW - WT / 2, 0.2, 0, WALL);
  wall('roof', W + 1.2, 0.8, D + 1.2, 0, top, 0, TRIM, 0.39);                                    // roof, rounded eaves
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.pillar(0.85, H + 0.5, sx * (HW + 0.02), 0.2, sz * (HD + 0.02), WALL, null, 16);   // round corner columns: no 90 degree outer corners
  // stripe band under the roofline, all four sides: orange / green / red
  const bh = H * 0.07, bands = [ACC];      // ONE accent band
  bands.forEach((c, i) => { const y0 = top - bh * (i + 1);
    B.box(W + 0.2, bh, 0.2, 0, y0, HD, c); B.box(W + 0.2, bh, 0.2, 0, y0, -HD, c); B.box(0.2, bh, D + 0.2, -HW, y0, 0, c); B.box(0.2, bh, D + 0.2, HW, y0, 0, c); });
  // front: piers | glass (sill + mullions) | centre door | glass | lintel
  const fz = HD - WT / 2, DW = 2.9, gw = HW - 1.4 - DW;
  wall('pierL', 1.4, H, WT, -HW + 0.7, 0.2, fz, WALL); wall('pierR', 1.4, H, WT, HW - 0.7, 0.2, fz, WALL);
  wall('sillL', gw, 0.9, WT, -(DW + gw / 2), 0.2, fz, WALL); wall('sillR', gw, 0.9, WT, DW + gw / 2, 0.2, fz, WALL);
  wall('lintelW', W - 2.8, H + 0.2 - gh - 0.2, WT, 0, 0.2 + gh, fz, WALL);
  const nm = Math.max(2, Math.round(gw / 4));
  for (const sg of [-1, 1]) for (let i = 0; i <= nm; i++) B.box(0.22, gh - 0.9, 0.4, sg * (DW + gw * i / nm), 1.1, HD - 0.25, CHROME);
  rec(walls, 'glass', gw, gh - 0.9, 0.2, -(DW + gw / 2), 1.1, HD - 0.2); rec(walls, 'glassR', gw, gh - 0.9, 0.2, DW + gw / 2, 1.1, HD - 0.2);
  for (const sg of [-1, 1]) B.box(0.3, gh, 0.5, sg * DW, 0.2, HD - 0.25, CHROME);                  // door posts
  E.box(4.4, 0.04, 2.0, 0, 0.22, HD - 1.3, ACC, 0, 0.5);                                       // lit door mat
  E.box(1.4, 0.4, 0.1, 0, gh - 0.5, HD - 0.05, RED, 0, 0.9);                                    // OPEN light over the door
  // facade sign on the roof (white board, red neon frame; the lettering plane is A.signGeo) + roof gear
  const sw = d.signW, sh = d.signH, sy = H + 1.0;
  B.rbox(sw + 0.8, sh + 0.6, 0.7, 0, sy, HD + 0.1, 0xFFFFFF, 0.3);
  E.box(sw + 1.0, 0.2, 0.2, 0, sy - 0.1, HD + 0.5, RED); E.box(sw + 1.0, 0.2, 0.2, 0, sy + sh + 0.5, HD + 0.5, RED);
  E.box(0.2, sh + 0.8, 0.2, -(sw / 2 + 0.5), sy - 0.1, HD + 0.5, RED); E.box(0.2, sh + 0.8, 0.2, sw / 2 + 0.5, sy - 0.1, HD + 0.5, RED);
  B.rbox(3.4, 1.4, 2.2, -W * 0.3, top + 0.8, -2, TRIM, 0.5, 0, 1, 1); B.rbox(3.4, 1.4, 2.2, -W * 0.3 + 5, top + 0.8, 3, TRIM, 0.5, 0, 1, 1);
  B.box(0.3, 1.8, 0.3, W * 0.3, top + 0.8, 4, DARK); B.box(2.4, 0.2, 2.4, W * 0.3, top + 2.4, 4, TRIM, 0.7);
  // sign tower out front: pole + a two-sided white board (planes in A.signGeo)
  const tx = -HW + 3.5, tz = HD + 4.4, th = H + 6;
  B.pillar(0.6, th, tx, 0.2, tz, 0xFFFFFF, null, 14); B.rbox(7.4, 6.0, 0.9, tx, th - 3.0, tz, 0xFFFFFF, 0.45);
  E.box(7.6, 0.2, 0.2, tx, th + 2.9, tz + 0.5, RED); E.box(7.6, 0.2, 0.2, tx, th - 3.1, tz + 0.5, RED);
  rec(walls, 'tower', 1.2, th, 1.2, tx, 0.2, tz);
  // ceiling: panels + 4 long beams
  for (let x = -W / 2 + 4; x < W / 2 - 2; x += 8) for (let z = -D / 2 + 4; z < D / 2 - 2; z += 8) E.box(3.6, 0.1, 2.6, x, top - 0.12, z, ACC, 0, 0.95, 4 | 3 | 48);
  for (let k = -1.5; k <= 1.5; k++) B.box(0.5, 0.6, D - 1, k * W / 4, top - 0.6, 0, SHELFD);
  // back wall: fridge doors (glass, lit, 2 rows of colourful stock)
  const nF = Math.floor((W - 6) / 4);
  for (let f = 0; f < nF; f++) {
    const fx = (f - (nF - 1) / 2) * 4.0, fzc = -HD + WT + 0.8;
    B.box(3.85, 5.4, 1.6, fx, 0.2, fzc, PLUM);
    E.box(3.4, 4.6, 0.08, fx, 0.55, fzc + 0.82, ACC, 0, 0.4);
    for (let r = 0; r < 2; r++) E.box(3.0, 1.0, 0.12, fx, 1.0 + r * 2.0, fzc + 0.9, nextCol(), 0, 0.85);
    E.box(3.4, 0.14, 0.1, fx, 5.3, fzc + 0.86, ACC);
  }
  aisle('fridges', nF * 4 - 0.15, 5.4, 1.6, 0, 0.2, -HD + WT + 0.8);
  E.box(W - 3, 6.0, 0.08, 0, 6.2, -HD + WT + 0.05, ACC, 0, 0.3);                                 // glow above the fridges
  // wall shelves along the left wall: 3 levels of stock
  const wl = HD - 8 - (-HD + 4), wz = (HD - 8 + -HD + 4) / 2, nb = Math.floor(wl / 3);
  for (let l = 0; l < 3; l++) {
    B.box(1.1, 0.1, wl, -HW + WT + 0.55, 0.8 + l * 0.75, wz, SHELF);
    for (let k = 0; k < nb; k++) E.box(0.8, 0.5, 2.5, -HW + WT + 0.6, 0.92 + l * 0.75, wz - wl / 2 + 1.5 + k * (wl - 3) / Math.max(1, nb - 1), nextCol(), 0, 0.82);
  }
  B.box(0.2, 2.4, wl, -HW + WT + 0.1, 0.2, wz, SHELFD); aisle('shelvesL', 1.2, 2.4, wl, -HW + WT + 0.6, 0.2, wz);
  // gondolas: double-sided, 3 levels, stock blocks per side; aisles between them are 4 m (2.3 humans)
  const len = d.gz1 - d.gz0, gzc = (d.gz0 + d.gz1) / 2, nBlk = Math.max(2, Math.floor(len / 3.4)), bl = len / nBlk - 0.4;
  const tints = [WALL, ACC, ACC];
  d.gondolas.forEach((gx, gi) => {
    B.box(0.12, 2.2, len, gx, 0.2, gzc, SHELFD); B.box(1.7, 0.2, len, gx, 0.2, gzc, SHELFD);
    for (let l = 0; l < 3; l++) {
      B.box(1.6, 0.08, len, gx, 0.45 + l * 0.65, gzc, SHELF);
      for (const sd of [-1, 1]) for (let k = 0; k < nBlk; k++) E.box(0.5, 0.42, bl, gx + sd * 0.52, 0.55 + l * 0.65, gzc - len / 2 + (k + 0.5) * len / nBlk, nextCol(), 0, 0.82, (sd > 0 ? 2 : 1) | 48);   // inner face (toward the gondola core) is never seen
    }
    B.box(1.7, 0.7, 0.2, gx, 2.4, gzc - len / 2, DARK); E.box(1.5, 0.5, 0.08, gx, 2.5, gzc - len / 2 + 0.12, tints[gi % 3], 0, 0.9);       // end-cap sign
    B.box(0.08, 4.4, 0.08, gx, H - 4.6 + 0.2, gzc, DARK); E.box(1.8, 0.8, 0.1, gx, H - 5.2 + 0.2, gzc, tints[gi % 3], 0, 0.9);              // hanging aisle sign
    aisle('gondola' + gi, 1.7, 2.2, len + 0.1, gx, 0.2, gzc);
  });
  // cashier counter (customer side z+) with till, candy rack, hot-dog roller; stock wall behind the clerk
  const cX = d.cX, cZ = d.cZ;
  B.box(6.0, 1.3, 1.8, cX, 0.2, cZ, WALL); B.box(6.0, 0.3, 1.82, cX, 0.7, cZ + 0.005, SEVEN.ORANGE); B.box(6.6, 0.12, 2.2, cX, 1.5, cZ, DARK);
  B.box(0.9, 0.4, 0.7, cX - 2.1, 1.62, cZ - 0.2, PLUM); E.box(0.7, 0.04, 0.5, cX - 2.1, 2.02, cZ - 0.25, ACC); B.box(1.4, 0.4, 0.8, cX + 0.1, 1.62, cZ, PLUM);
  for (let k = 0; k < 4; k++) E.box(0.5, 0.7, 0.4, cX + 1.4 + k * 0.4, 1.62, cZ + 0.2, nextCol(), 0, 0.85);
  for (let k = 0; k < 3; k++) E.box(1.0, 0.16, 0.16, cX - 0.9, 1.9 + k * 0.2, cZ + 0.6, ACC, 0, 0.8);
  aisle('counter', 6.6, 1.6, 2.2, cX, 0.2, cZ);
  B.box(6.0, 2.6, 0.4, cX, 0.2, cZ - 4.1, SHELFD); for (let k = 0; k < 6; k++) E.box(0.8, 0.5, 0.1, cX - 2.4 + k * 0.95, 0.9 + (k % 3) * 0.6, cZ - 3.85, nextCol(), 0, 0.85);
  // slurpee machine (4 swirling tanks) and coffee station on the right wall
  const sz = d.zS - 3, cz2 = d.gz0 + 2.4, rx = HW - WT - 1.3;
  B.box(2.2, 1.6, 4.2, rx, 0.2, sz, PLUM);
  [ACC, ACC, ACC, ACC].forEach((c, k) => { E.box(0.8, 1.0, 0.7, rx, 1.9, sz - 1.5 + k * 1.0, c, 0, 0.9); B.box(0.3, 0.4, 0.3, rx - 0.9, 1.4, sz - 1.5 + k * 1.0, DARK); });
  E.box(0.1, 0.3, 3.6, rx - 1.12, 1.2, sz, ACC); aisle('slurpee', 2.2, 2.9, 4.2, rx, 0.2, sz);
  B.box(2.2, 1.1, 4.4, rx, 0.2, cz2, PLUM); B.box(2.4, 0.1, 4.6, rx, 1.3, cz2, DARK);
  [ACC, ACC, CRATE].forEach((c, k) => E.box(0.5, 0.6, 0.5, rx, 1.4, cz2 - 1.2 + k * 1.2, c, 0, 0.9));
  for (let k = 0; k < 3; k++) E.box(0.4, 0.3, 0.4, rx - 0.7, 1.4, cz2 + 0.2 + k * 0.5, WALL, 0, 0.9);
  aisle('coffee', 2.4, 2.0, 4.6, rx, 0.2, cz2);
  // hanging giant slurpee over the cross aisle
  for (const [dx, dz] of [[-1.0, -1.0], [1.0, 1.0]]) B.box(0.08, 3.4, 0.08, d.lanes[2] + dx, H - 3.4, d.zS + dz, DARK);
  E.box(2.4, 2.6, 2.4, d.lanes[2], H - 6.0 + 0.2, d.zS, ACC, 0, 0.85); E.box(2.6, 0.4, 2.6, d.lanes[2], H - 3.4 + 0.2, d.zS, WALL, 0, 0.9);
  // apron + parking pads outside
  // 2026-11-05: the apron + parking pads are rigid tangent slabs: on a sphere their far edge (47 su from the centre) sits s^2/2R above the ground (1.0 su at R = 320 L), so they carry the
  // same 3 su foundation skirt as the main slab (top 0.2 = the slab: no sill step) and no edge floats down to R ~ 110 L
  B.rbox(W + 4, 3.1, 7, 0, -2.9, HD + 3.5, ASPHALT, 0.6, 0, 1, 1);
  if (opts.pads !== false) for (const f of [-0.25, 0.05, 0.3625]) { const px = f * W;
    B.rbox(8, 3.1, 10, px, -2.9, HD + 11, ASPHALT2, 0.6, 0, 1, 1);
    E.box(8, 0.02, 0.2, px, 0.2, HD + 6.2, WALL); E.box(0.2, 0.02, 10, px - 3.9, 0.2, HD + 11, WALL); E.box(0.2, 0.02, 10, px + 3.9, 0.2, HD + 11, WALL); E.box(2.4, 0.02, 0.4, px, 0.2, HD + 11, ACC);
  }
  B.box(1.2, 0.9, 1.2, -0.17 * W, 0.2, HD + 3.2, CRATE); B.box(0.8, 1.0, 0.8, HW + 1, 0.2, HD + 2.4, PLUM); E.box(0.82, 0.12, 0.82, HW + 1, 1.2, HD + 2.4, ACC);
  // 2026-11-05: the WALKABLE floor, store-local metres, one source for the visible tops above and the foot collision (ship.js objBegin/mFloor): main tile floor top 0.22,
  // apron + parking pads top 0.2 (0.02 su under the tile: no sill step), all in the same tangent plane.
  const floors = [{ x0: -(W - 1) / 2, x1: (W - 1) / 2, z0: -(D - 1) / 2, z1: (D - 1) / 2, top: 0.22 }, { x0: -(W + 1.6) / 2, x1: (W + 1.6) / 2, z0: -(D + 1.6) / 2, z1: (D + 1.6) / 2, top: 0.2 },
    { x0: -(W + 4) / 2, x1: (W + 4) / 2, z0: HD, z1: HD + 7, top: 0.2 }];
  if (opts.pads !== false) for (const f of [-0.25, 0.05, 0.3625]) floors.push({ x0: f * W - 4, x1: f * W + 4, z0: HD + 6, z1: HD + 16, top: 0.2 });
  return { body: B.geometry(), emi: E.geometry(), tris: B.tris() + E.tris(), walls, aisles, floors };
}

// ── Q60/Q55: the human-scaled INTERGALACTIC 7/11 (dims = makeDimsH). 1 unit = 1 m, H = 1.75: door 1.25 H x 0.9 H, ceiling 1.8 H, roof 2.1 H, counter 0.55 H, shelves <= 1.2 H x 3 tiers, aisles 1 H. ──
const SL_T = 0.21, SL_B = 0.52;     // Q55 slab: <= 0.12 H thick, 0.3 H bevelled lip
function slabFloor(cx, cz, w, d, top) { return { x0: cx - w / 2 + SL_B, x1: cx + w / 2 - SL_B, z0: cz - d / 2 + SL_B, z1: cz + d / 2 - SL_B, top }; }
function buildStoreGeomsH(T, opts) {
  // 2026-11-27 (world3): minimalist redesign. Two materials + one accent: WALL (pale shell), FLOOR (mid violet: floor, shelves, counter top) + ACCENT (stock, band, lights). Ceiling 4.2 H,
  // door 1.4 x 2.4 H, aisles 1.6 H, counter 0.9 H. Props kept: shelves (wall + gondolas), counter, one sign. Everything else (fridges, slurpee, coffee, beams, crates, pole sign) is gone.
  // 2026-12-27 (W2-W, A3/A6/B2): wall corners are R 0.55 m (0.31 H) columns, roof is a 0.9 m pillow slab (R 0.45 m) with a 0.5 m overhang, ONE accent band under the eaves (rounded at the corners), the
  // sign board is wall tone; the shelf stock is NOT baked any more (stockRows -> instanced rounded blocks in createWorld); the apron slab is NOT baked (a terrain-following skin per site, apronSpec).
  const d = opts.dims, { W, D, H, HW, HD } = d, WK = 0.3, CR = CORNER_R;
  const B = makeSoup(T), E = makeSoup(T), R = makeSoup(T), walls = [], aisles = [], stockRows = [];      // R = the roof group (B-A13 cutaway: ship-look roofMat fades it while the head is inside)
  const mt = tonesFor(opts.mat), MAT_A = mt.wall, MAT_B = mt.floor, ACC = mt.accent;      // W3-L: planet spec materials (opts.mat), else the static roles
  const rec = (list, name, w, h, dd, cx, y0, cz) => list.push({ name, min: [cx - w / 2, y0, cz - dd / 2], max: [cx + w / 2, y0 + h, cz + dd / 2] });
  // collision box = the full extent; rd = [w, dd, cx, cz] draws the piece shorter (its ends stop at the corner columns)
  const wall = (name, w, h, dd, cx, y0, cz, hex, rd) => { if (rd) B.box(rd[0], h, rd[1], rd[2], y0, rd[3], hex); else B.box(w, h, dd, cx, y0, cz, hex); rec(walls, name, w, h, dd, cx, y0, cz); };
  const aisle = (name, w, h, dd, cx, y0, cz) => rec(aisles, name, w, h, dd, cx, y0, cz);
  const gh = d.gh, top = H + 0.2, DW = d.DW, bw = W - 2 * CR, bd = D - 2 * CR;
  // slab (pill), tile floor, one lit strip per cross aisle
  B.slab(0, 0, W + 1.6, D + 1.6, 0.2, SL_T, SL_B, 1.6, MAT_B, 1.6, 0.8); B.box(W - 1, 0.02, D - 1, 0, 0.2, 0, MAT_B);
  E.box(W - 3, 0.02, 0.12, 0, 0.22, d.zS, ACC, 0, 0.6);
  // shell: back + two sides stop at the four round corner columns; the roof is a rounded pillow slab; one accent band under the eaves
  wall('back', W, H, WK, 0, 0.2, -HD + WK / 2, MAT_A, [bw, WK, 0, -HD + WK / 2]);
  wall('wallL', WK, H, D, -HW + WK / 2, 0.2, 0, MAT_A, [WK, bd, -HW + WK / 2, 0]); wall('wallR', WK, H, D, HW - WK / 2, 0.2, 0, MAT_A, [WK, bd, HW - WK / 2, 0]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { B.pillar(CR, H, sx * (HW - CR), 0.2, sz * (HD - CR), MAT_A, null, 18); rec(walls, 'col' + (sx < 0 ? 'L' : 'R') + (sz < 0 ? 'B' : 'F'), 2 * CR, H, 2 * CR, sx * (HW - CR), 0.2, sz * (HD - CR)); }
  const rW = W + 2 * ROOF_OH, rD = D + 2 * ROOF_OH;
  R.rbox(rW, ROOF_T, rD, 0, top, 0, MAT_A, 0.45, 0, 1, 2); rec(walls, 'roof', rW, ROOF_T, rD, 0, top, 0);
  const bh = 0.35, by = top - bh;
  B.box(bw, bh, 0.2, 0, by, HD, ACC); B.box(bw, bh, 0.2, 0, by, -HD, ACC); B.box(0.2, bh, bd, -HW, by, 0, ACC); B.box(0.2, bh, bd, HW, by, 0, ACC);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.pillar(CR + 0.1, bh, sx * (HW - CR), by, sz * (HD - CR), ACC, null, 18);
  // front: piers | glass | centre door (1.4 H wide x 2.4 H tall) | glass | lintel
  const fz = HD - WK / 2, gw = HW - d.gl.pier - DW, pw = d.gl.pier - CR;
  wall('pierL', d.gl.pier, H, WK, -HW + d.gl.pier / 2, 0.2, fz, MAT_A, [pw, WK, -HW + CR + pw / 2, fz]); wall('pierR', d.gl.pier, H, WK, HW - d.gl.pier / 2, 0.2, fz, MAT_A, [pw, WK, HW - CR - pw / 2, fz]);
  wall('sillL', gw, d.gl.y0 - 0.2, WK, -(DW + gw / 2), 0.2, fz, MAT_A); wall('sillR', gw, d.gl.y0 - 0.2, WK, DW + gw / 2, 0.2, fz, MAT_A);
  wall('lintelW', W - 2 * d.gl.pier, H - gh, WK, 0, 0.2 + gh, fz, MAT_A);
  for (const sg of [-1, 1]) for (let i = 0; i <= 2; i++) B.box(0.1, gh - d.gl.y0 + 0.2, 0.2, sg * (DW + gw * i / 2), d.gl.y0, HD - 0.1, MAT_B);      // 3 mullions per side
  rec(walls, 'glass', gw, gh - d.gl.y0 + 0.2, 0.1, -(DW + gw / 2), d.gl.y0, HD - 0.1); rec(walls, 'glassR', gw, gh - d.gl.y0 + 0.2, 0.1, DW + gw / 2, d.gl.y0, HD - 0.1);
  for (const sg of [-1, 1]) B.box(0.12, gh, 0.3, sg * DW, 0.2, HD - 0.1, MAT_B);
  E.box(2.6, 0.03, 1.2, 0, 0.22, HD - 0.6, ACC, 0, 0.5);        // threshold glow
  // the ONE sign: facade board on the front above the lintel (wall tone; the lettering plane is signGeo)
  const sw = d.signW, sh = d.signH, sy = d.sg.sY - sh / 2;
  B.rbox(sw + 0.4, sh + 0.3, 0.3, 0, sy - 0.15, HD + 0.2, MAT_A, 0.12);
  // ceiling: one glow row of panels (no beams, no hanging props)
  for (let x = -HW + 3.2; x < HW - 1; x += 3.8) for (let z = -HD + 3.5; z < HD - 1; z += 5) E.box(1.6, 0.06, 0.9, x, top - 0.08, z, ACC, 0, 0.95, 4 | 3 | 48);
  // wall shelves: 3 tiers on both side walls; gondolas: double sided, 3 tiers, top 1.2 H, aisles 1.6 H. The stock on them is instanced (stockRows), not baked.
  const wl = d.gz1 - d.gz0, wz = (d.gz1 + d.gz0) / 2;
  for (const sx of [-1, 1]) { const wx = sx * (HW - WK - 0.25);
    for (let l = 0; l < 3; l++) { B.box(0.5, 0.06, wl, wx, 0.5 + l * 0.62, wz, MAT_B); stockRows.push({ x: wx - sx * 0.03, y: 0.56 + l * 0.62, z0: d.gz0, z1: d.gz1, depth: 0.34, kind: 'wall' + (sx < 0 ? 'L' : 'R'), tier: l }); }
    B.box(0.08, 1.9, wl, sx * (HW - WK - 0.04), 0.2, wz, MAT_B); aisle(sx < 0 ? 'shelvesL' : 'shelvesR', 0.55, 1.9, wl, wx, 0.2, wz); }
  const len = wl, gzc = wz;
  d.gondolas.forEach((gx, gi) => {
    B.box(0.08, 1.9, len, gx, 0.2, gzc, MAT_B); B.box(1.0, 0.14, len, gx, 0.2, gzc, MAT_B);
    for (let l = 0; l < 3; l++) { B.box(0.96, 0.05, len, gx, 0.5 + l * 0.62, gzc, MAT_B);
      for (const sd of [-1, 1]) stockRows.push({ x: gx + sd * 0.3, y: 0.55 + l * 0.62, z0: d.gz0, z1: d.gz1, depth: 0.34, kind: 'gondola' + gi + (sd < 0 ? 'a' : 'b'), tier: l }); }
    aisle('gondola' + gi, 1.0, 2.1, len + 0.1, gx, 0.2, gzc); });
  // the grabbable racks (back wall, one per lane): an accent glow pad under each one marks the row you can take from
  d.racks.forEach((rk) => E.box(1.9, 0.03, 1.3, rk[0], 0.22, rk[1], ACC, 0, 0.9));
  // cashier counter 0.9 H (1.575 m above the floor) + clerk's back shelf
  const cX = d.cX, cZ = d.cZ, CH = 0.9 * HM;
  B.box(3.2, CH - 0.075, 0.9, cX, 0.2, cZ, MAT_A); B.box(3.5, 0.075, 1.15, cX, 0.2 + CH - 0.075, cZ, MAT_B); B.box(3.22, 0.1, 0.92, cX, 0.6, cZ + 0.005, ACC);
  aisle('counter', 3.5, CH, 1.15, cX, 0.2, cZ);
  // apron: NOT baked (B2: apronSpec -> a terrain-following skin per site); 3 parking slabs, each >= 1 ship length: pill slabs, top 0.2, 0.3 H lip
  const AW = W + 4, AZ0 = HD - 0.3, AZ1 = d.apronZ1, PW = 7.5, PZ0 = HD + 3.2, PZ1 = d.parkZ1, PX = [-8.5, 0, 8.5];
  if (opts.pads !== false) for (const px of PX) { B.slab(px, (PZ0 + PZ1) / 2, PW, PZ1 - PZ0, 0.2, SL_T, SL_B, 1.8, MAT_B, 1.6, 0.65);
    E.box(1.2, 0.02, 0.3, px, 0.22, (PZ0 + PZ1) / 2, ACC); }
  // walkable floors (store-local): tile 0.22, slab 0.2, apron 0.2, pads 0.2: the FLAT top of each slab = the registered rect (inset by the bevel)
  const floors = [{ x0: -(W - 1) / 2, x1: (W - 1) / 2, z0: -(D - 1) / 2, z1: (D - 1) / 2, top: 0.22 }, slabFloor(0, 0, W + 1.6, D + 1.6, 0.2), slabFloor(0, (AZ0 + AZ1) / 2, AW, AZ1 - AZ0, 0.2)];
  if (opts.pads !== false) for (const px of PX) floors.push(slabFloor(px, (PZ0 + PZ1) / 2, PW, PZ1 - PZ0, 0.2));
  const apron = { cx: 0, cz: (AZ0 + AZ1) / 2, w: AW, d: AZ1 - AZ0, top: 0.2, rc: 1.5, bevel: SL_B };
  return { body: B.geometry(), emi: E.geometry(), roof: roofAttrs(T, R.geometry(), 0, 0, HW, HD, top), tris: B.tris() + E.tris() + R.tris(), walls, aisles, floors, stockRows, apron };
}

// glass front (two translucent planes either side of the door) + sign planes: facade sign (top strip of the canvas) and the tower board (front and back, lower-left of the canvas)
function glassGeometry(T, d) {
  const DW = d.gl.DW, gw = d.HW - d.gl.pier - DW, y0 = d.gl.y0, y1 = 0.2 + d.gh, z = d.HD - 0.12, p = [];
  for (const sg of [-1, 1]) { const xa = sg * DW, xb = sg * (DW + gw); p.push(xa, y0, z, xb, y0, z, xb, y1, z, xa, y0, z, xb, y1, z, xa, y1, z); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.computeBoundingSphere(); return g;
}
function signGeometry(T, d) {
  const p = [], u = [], sw = d.signW, sh = d.signH, sy = d.sg.sY, zf = d.sg.sZ;
  const quad = (cx, cy, cz, w, h, u0, u1, v0, v1, back) => {
    const a = [cx - w / 2, cy - h / 2], b = [cx + w / 2, cy - h / 2], c = [cx + w / 2, cy + h / 2], e = [cx - w / 2, cy + h / 2];
    const P = (q) => [q[0], q[1], cz];
    const tri = back ? [[b, a, e], [b, e, c]] : [[a, b, c], [a, c, e]];
    const uv = (q) => [q === a || q === e ? u0 : u1, q === a || q === b ? v0 : v1];
    for (const t of tri) for (const q of t) { p.push(...P(q)); u.push(...uv(q)); }
  };
  quad(0, sy, zf, sw, sh, 0.01, 0.99, 0.66, 0.99, false);
  const tg = d.sg, tz = tg.tz, tx = tg.tx;
  if (tg.tw > 0) quad(tx, tg.tcy, tz + (d.human ? 0.2 : 0.5), tg.tw, tg.th, 0.01, 0.49, 0.02, 0.64, false);
  if (tg.tw > 0) quad(tx, tg.tcy, tz - (d.human ? 0.2 : 0.5), tg.tw, tg.th, 0.01, 0.49, 0.02, 0.64, true);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.computeBoundingSphere(); return g;
}
function signTexture(T) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 640;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 1024, 640);
  const stripes = (y, w, x0, h) => { ['#f58220', '#00a651', '#e31b23'].forEach((col, i) => { x.fillStyle = col; x.fillRect(x0, y + i * h, w, h); }); };
  // facade strip (top 218 px): red block lettering on white + stripe band
  x.textBaseline = 'middle'; x.textAlign = 'center';
  let fs = 120; do { x.font = '900 ' + fs + 'px "Arial Black", Impact, sans-serif'; fs -= 4; } while (x.measureText('INTERGALACTIC 7/11').width > 960 && fs > 30);
  x.fillStyle = '#e31b23'; x.fillText('INTERGALACTIC 7/11', 512, 88);
  stripes(150, 1024, 0, 22);
  // tower board (lower-left 512 x 400): big 7/11 + stripes
  x.fillStyle = '#e31b23'; x.font = '900 230px "Arial Black", Impact, sans-serif'; x.fillText('7/11', 256, 400);
  stripes(520, 512, 0, 36);
  x.fillStyle = '#ffffff'; x.fillRect(512, 218, 512, 422);
  x.strokeStyle = '#e31b23'; x.lineWidth = 6; x.strokeRect(3, 3, 1018, 214);
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

// ── Q61 Burger House: ENTERABLE, a small 1950s Dallas burger stand (homage to the Burger House on E Mockingbird Lane; no photo source was reachable, so built from the description: single-storey
//    white stucco box, low flat roof, red base band + red fascia, red striped awning over a walk-up order window, door, long counter with stools, 4 red vinyl booths, black-and-white checker
//    floor, menu board over the counter, roof sign in big red block letters, neon in the window). Local metres (1 = 1 m, H = 1.75), front +Z. Door 1.25 H x 0.9 H, ceiling 1.8 H, roof 2.1 H, counter 0.55 H. ──
const BH = { WX: 4.5, WZ: 3.5, WIN_X: -2.5, DOOR_X: 2.1, CLERK: [-1.9, 1.6], WINDOW_POS: [-1.5, 3.2], H: 2.8 * HM };      // 2026-11-25: ceiling 2.8 H, door 1.0 H x 1.6 H, sill 0.6 H
BH.BOOTHS = [[1.5, -2.0, 'x'], [3.1, -2.0, 'x'], [3.15, 0.4, 'z'], [3.15, 1.65, 'z']];      // [cx, cz, axis]: benches either side of a table
BH.STOOLS = [0, 1, 2, 3, 4].map((k) => -2.4 + k);      // counter stools at x 0.05, one per z
// every place to sit (Burger-local metres): p = the seat top, f = the way you face. Stools face the counter (-x), bench seats face the table.
BH.SEATS = [];
for (const z of BH.STOOLS) BH.SEATS.push({ p: [0.05, 0.84, z], f: [-1, 0, 0] });
for (const [bx, bz, ax] of BH.BOOTHS) for (const sg of [-1, 1]) BH.SEATS.push(ax === 'x' ? { p: [bx, 0.65, bz + sg * 0.95], f: [0, 0, -sg] } : { p: [bx + sg * 0.8, 0.65, bz], f: [-sg, 0, 0] });
function buildBurgerGeoms(T, mat) {
  const B = makeSoup(T), E = makeSoup(T), R = makeSoup(T), walls = [];
  const mt = tonesFor(mat), WH = mt.wall, MB = mt.floor, RED = mt.accent, DARK = MB, CHROME = MB, CREAM = WH, VINYL = RED, TAB = MB, CR = CORNER_R;      // W2-W A3: two materials (wall tone WH, floor tone MB) + ONE accent (the brand red); every older tone name aliases one of the three
  const H = BH.H, top = H + 0.2, WX = BH.WX, WZ = BH.WZ, K = 0.3, DWW = 1.2 * HM, DH = 2.2 * HM, SILL = 1.05, WY0 = 0.2 + SILL, WY1 = 2.6;
  const rec = (name, w, h, d, cx, y0, cz) => walls.push({ name, min: [cx - w / 2, y0, cz - d / 2], max: [cx + w / 2, y0 + h, cz + d / 2] });
  const wall = (name, w, h, d, cx, y0, cz, hex) => { B.box(w, h, d, cx, y0, cz, hex); rec(name, w, h, d, cx, y0, cz); };
  const solid = (name, w, h, d, cx, y0, cz, hex) => { B.box(w, h, d, cx, y0, cz, hex); rec(name, w, h, d, cx, y0, cz); };
  // lot: pill slab (top 0.2, 0.3 H lip) under everything
  const LOT = { cx: 0, cz: 1.5, w: 13, d: 11.5 }; B.slab(LOT.cx, LOT.cz, LOT.w, LOT.d, 0.2, SL_T, SL_B, 2.0, MB, 1.6);
  E.box(11.6, 0.02, 0.14, 0, 0.22, 6.6, RED, 0, 0.7);                                    // painted kerb line
  // checker floor 0.7 m tiles (vertex colours, top face only)
  const nx = 12, nz = 9, tx0 = -4.2, tz0 = -3.15, ts = 0.7;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) B.quadY(tx0 + i * ts, tz0 + j * ts, tx0 + (i + 1) * ts, tz0 + (j + 1) * ts, 0.22, (i + j) & 1 ? MB : WH);
  // shell: back, sides, front (pier | window | pier | door | pier)
  const fz = WZ - K / 2;
  wall('back', 2 * WX, H, K, 0, 0.2, -WZ + K / 2, WH, [2 * WX - 2 * CR, K, 0, -WZ + K / 2]); wall('sideL', K, H, 2 * WZ, -WX + K / 2, 0.2, 0, WH, [K, 2 * WZ - 2 * CR, -WX + K / 2, 0]); wall('sideR', K, H, 2 * WZ, WX - K / 2, 0.2, 0, WH, [K, 2 * WZ - 2 * CR, WX - K / 2, 0]);
  const wx0 = BH.WIN_X - 0.9, wx1 = BH.WIN_X + 0.9, dx0 = BH.DOOR_X - DWW / 2, dx1 = BH.DOOR_X + DWW / 2;
  wall('pierL', wx0 + WX, H, K, (wx0 - WX) / 2, 0.2, fz, WH, [wx0 + WX - CR, K, (wx0 - WX) / 2 + CR / 2, fz]); wall('pierM', dx0 - wx1, H, K, (dx0 + wx1) / 2, 0.2, fz, WH); wall('pierR', WX - dx1, H, K, (WX + dx1) / 2, 0.2, fz, WH, [WX - dx1 - CR, K, (WX + dx1) / 2 - CR / 2, fz]);
  wall('winSill', 1.8, SILL, K, BH.WIN_X, 0.2, fz, WH); wall('winHead', 1.8, top - WY1, K, BH.WIN_X, WY1, fz, WH); wall('lintel', DWW, top - (0.2 + DH), K, BH.DOOR_X, 0.2 + DH, fz, WH);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { B.pillar(CR, H, sx * (WX - CR), 0.2, sz * (WZ - CR), WH, null, 16); walls.push({ name: 'col' + (sx < 0 ? 'L' : 'R') + (sz < 0 ? 'B' : 'F'), min: [sx * (WX - CR) - CR, 0.2, sz * (WZ - CR) - CR], max: [sx * (WX - CR) + CR, 0.2 + H, sz * (WZ - CR) + CR] }); }
  // ONE accent trim band under the eaves (rounded at the corners) + a soft pillow roof (R 0.45 m, 0.5 m overhang, 0.9 m thick, no cap)
  const bhh = 0.3, bby = top - bhh;
  B.box(2 * WX - 2 * CR, bhh, 0.2, 0, bby, WZ, RED); B.box(2 * WX - 2 * CR, bhh, 0.2, 0, bby, -WZ, RED); B.box(0.2, bhh, 2 * WZ - 2 * CR, -WX, bby, 0, RED); B.box(0.2, bhh, 2 * WZ - 2 * CR, WX, bby, 0, RED);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.pillar(CR + 0.1, bhh, sx * (WX - CR), bby, sz * (WZ - CR), RED, null, 16);
  R.rbox(2 * WX + 2 * ROOF_OH, ROOF_T, 2 * WZ + 2 * ROOF_OH, 0, top, 0, WH, 0.45, 0, 1, 2);
  // window: chrome trim + neon outline + OPEN (plane in bGeo) + service ledge
  B.box(1.9, 0.07, 0.1, BH.WIN_X, WY0, WZ + 0.02, CHROME); B.box(1.9, 0.07, 0.1, BH.WIN_X, WY1 - 0.07, WZ + 0.02, CHROME); B.box(0.08, WY1 - WY0, 0.1, wx0, WY0, WZ + 0.02, CHROME); B.box(0.08, WY1 - WY0, 0.1, wx1, WY0, WZ + 0.02, CHROME);
  E.box(1.7, 0.05, 0.05, BH.WIN_X, WY1 - 0.14, WZ + 0.1, RED); E.box(0.05, WY1 - WY0 - 0.2, 0.05, wx0 + 0.1, WY0 + 0.1, WZ + 0.1, RED); E.box(0.05, WY1 - WY0 - 0.2, 0.05, wx1 - 0.1, WY0 + 0.1, WZ + 0.1, RED);
  B.box(2.0, 0.05, 0.5, BH.WIN_X, WY0, WZ + 0.3, RED); B.box(2.1, 0.03, 0.55, BH.WIN_X, WY0 + 0.05, WZ + 0.3, WH);
  E.box(1.0, 0.6, 0.05, mid(dx0, wx1), 1.5, WZ + 0.04, RED, 0, 0.6);              // lit menu panel by the door
  for (let k = 0; k < 4; k++) E.box(0.8, 0.07, 0.04, mid(dx0, wx1), 1.75 + k * 0.1 - 0.15, WZ + 0.08, k % 2 ? RED : DARK);
  function mid(a, b) { return (a + b) / 2; }
  // awning over the window + door, raised above the 2.2 H door (lintel top 4.05 m): 10 tilted slats, accent fascia, two posts, bulbs
  for (let i = 0; i < 10; i++) { const w = (2 * WX + 0.6) / 10; B.rbox(w, 0.1, 1.5, -WX - 0.3 + w * (i + 0.5), 4.5, WZ + 0.85, i % 2 ? WH : RED, 0.04, 0.2, 1, 1); }
  B.rbox(2 * WX + 0.6, 0.3, 0.16, 0, 4.0, WZ + 1.55, RED, 0.06, 0, 1, 1); for (const sx of [-1, 1]) B.pillar(0.07, 3.8, sx * (WX + 0.2), 0.2, WZ + 1.5, CHROME, null, 8);
  for (let k = 0; k < 12; k++) E.box(0.08, 0.08, 0.08, -WX + 0.4 + k * 0.75, 3.9, WZ + 1.6, RED, 0, 0.8);
  // roof sign: backing + red neon frame (block-letter plane = bGeo); pylon with FRIES
  B.rbox(8.6, 1.7, 0.25, 0, top + 0.9, WZ - 0.5, MB, 0.1); for (const sx of [-1, 1]) B.box(0.12, 0.4, 0.12, sx * 3.2, top + 0.5, WZ - 0.5, MB);
  E.box(8.7, 0.06, 0.06, 0, top + 0.9, WZ - 0.34, RED); E.box(8.7, 0.06, 0.06, 0, top + 2.6, WZ - 0.34, RED); E.box(0.06, 1.7, 0.06, -4.3, top + 0.9, WZ - 0.34, RED); E.box(0.06, 1.7, 0.06, 4.3, top + 0.9, WZ - 0.34, RED);
  B.pillar(0.1, 3.0, 5.3, 0.2, 5.6, RED, 'dome', 10); B.rbox(1.7, 0.9, 0.2, 5.3, 3.4, 5.6, DARK, 0.08, 0, 1, 1); E.box(1.75, 0.05, 0.05, 5.3, 3.4, 5.72, RED); E.box(1.75, 0.05, 0.05, 5.3, 4.3, 5.72, RED);
  // interior: kitchen glow, grill, fryer; long counter (0.55 H) with 5 stools; menu board over the counter; fries baskets, Dr Pepper
  B.box(3.4, 1.0, 0.06, -2.7, 0.9, -WZ + K + 0.03, DARK); E.box(3.0, 0.8, 0.04, -2.7, 1.0, -WZ + K + 0.07, RED, 0, 0.7);
  B.box(1.4, 0.8, 0.7, -3.6, 0.2, -2.7, DARK); E.box(1.2, 0.04, 0.5, -3.6, 1.0, -2.7, RED, 0, 0.8); B.box(0.7, 0.85, 0.6, -2.4, 0.2, -2.8, CHROME); E.box(0.5, 0.03, 0.4, -2.4, 1.05, -2.8, RED, 0, 0.8);
  const CX = -0.9;
  solid('counter', 0.8, 1.05, 5.4, CX, 0.2, -0.45, WH); B.box(0.8, 0.14, 5.42, CX, 0.55, -0.45, RED); B.box(1.1, 0.06, 5.6, CX + 0.05, 1.25, -0.45, DARK);      // counter top 1.11 m = 0.63 H
  for (const sz of BH.STOOLS) { B.pillar(0.04, 0.56, 0.05, 0.2, sz, CHROME, null, 8); B.pillar(0.2, 0.08, 0.05, 0.76, sz, VINYL, null, 10); }
  for (let k = 0; k < 3; k++) { E.box(0.2, 0.1, 0.2, CX + 0.1, 1.31, -1.8 + k * 1.5, RED, 0, 0.9); B.box(0.22, 0.04, 0.22, CX + 0.1, 1.31, -1.8 + k * 1.5, CHROME); E.box(0.07, 0.22, 0.07, CX - 0.1, 1.31, -1.1 + k * 1.5, mixHex(RED, MB, 0.5), 0, 0.9); }
  B.box(0.1, 0.95, 3.8, CX, 3.0, -0.45, DARK); E.box(0.05, 0.8, 3.6, CX + 0.07, 3.07, -0.45, CREAM, 0, 0.95);
  for (let k = 0; k < 4; k++) { E.box(0.05, 0.08, 1.4, CX + 0.1, 3.7 - k * 0.15, -1.3, k % 2 ? RED : DARK); E.box(0.05, 0.08, 0.6, CX + 0.1, 3.7 - k * 0.15, 0.7, RED); }
  for (const z of [-2.3, 1.4]) B.box(0.03, top - 3.95, 0.03, CX, 3.95, z, CHROME);      // rods from the ceiling to the menu board
  // 4 red vinyl booths: A/B on the back wall, C/D on the right wall; bench seat 0.45, back 0.95, table 0.75 on a chrome pole
  const booth = (cx, cz, ax) => {      // ax 'x': benches at cz -/+ 0.95 (long along x); ax 'z': benches at cx -/+ 0.8 (long along z)
    const L = 1.2;
    for (const sg of [-1, 1]) {
      if (ax === 'x') { const bz = cz + sg * 0.95; solid('bench', L, 0.45, 0.5, cx, 0.2, bz, VINYL); B.box(L, 0.5, 0.1, cx, 0.65, bz + sg * 0.25, VINYL); }
      else { const bx = cx + sg * 0.8; solid('bench', 0.5, 0.45, L, bx, 0.2, cz, VINYL); B.box(0.1, 0.5, L, bx + sg * 0.25, 0.65, cz, VINYL); }
    }
    if (ax === 'x') solid('table', 1.0, 0.05, 0.7, cx, 0.9, cz, TAB); else solid('table', 0.7, 0.05, 1.0, cx, 0.9, cz, TAB);
    B.box(0.06, 0.7, 0.06, cx, 0.2, cz, CHROME);
  };
  for (const bt of BH.BOOTHS) booth(bt[0], bt[1], bt[2]);
  // outside: one picnic table with two stools
  B.rbox(1.6, 0.08, 0.9, -5.2, 0.2 + 0.7, 5.4, WH, 0.04, 0, 1, 1); B.box(0.1, 0.7, 0.1, -5.2, 0.2, 5.4, CHROME); for (const s of [-1, 1]) B.pillar(0.2, 0.06, -5.2 + s * 0.7, 0.2 + 0.4, 5.4 + 0.0, VINYL, null, 8);
  const flat = slabFloor(LOT.cx, LOT.cz, LOT.w, LOT.d, 0.2);
  return { body: B.geometry(), emi: E.geometry(), roof: roofAttrs(T, R.geometry(), 0, 0, WX, WZ, top), tris: B.tris() + E.tris() + R.tris(), walls, floors: [flat, { x0: -4.2, x1: 4.2, z0: -3.15, z1: 3.15, top: 0.22 }] };
}
function burgerSignTexture(T) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#140a14'; x.fillRect(0, 0, 1024, 512);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  // roof sign (top 195 px): white board, big red block letters
  x.fillStyle = '#fffaf0'; x.fillRect(0, 0, 1024, 195);
  x.font = '900 150px "Arial Black", Impact, sans-serif'; const tw = x.measureText('BURGER HOUSE').width, sc = Math.min(1, 940 / tw);
  x.save(); x.translate(512, 104); x.scale(sc, 1); x.fillStyle = '#d8212c'; x.fillText('BURGER HOUSE', 0, 0); x.restore();
  x.fillStyle = '#d8212c'; x.fillRect(0, 0, 1024, 10); x.fillRect(0, 185, 1024, 10);
  const neon = (txt, cx, cy, font, col, glow) => { x.font = font; x.shadowColor = glow; x.shadowBlur = 36; x.fillStyle = glow; x.fillText(txt, cx, cy); x.shadowBlur = 14; x.strokeStyle = glow; x.lineWidth = 7; x.strokeText(txt, cx, cy); x.shadowBlur = 0; x.fillStyle = col; x.fillText(txt, cx, cy); };
  neon('FRIES', 256, 380, '900 150px "Arial Black", Impact, sans-serif', '#fff6c8', '#ffb02a');
  neon('open', 768, 380, 'italic 700 150px "Brush Script MT", "Snell Roundhand", cursive', '#e0fff4', '#2affb0');
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}
function burgerSignGeometry(T) {
  const p = [], u = [];
  const quad = (cx, cy, cz, w, h, u0, u1, v0, v1) => { p.push(cx - w / 2, cy - h / 2, cz, cx + w / 2, cy - h / 2, cz, cx + w / 2, cy + h / 2, cz, cx - w / 2, cy - h / 2, cz, cx + w / 2, cy + h / 2, cz, cx - w / 2, cy + h / 2, cz); u.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); };
  const top = BH.H + 0.2;
  quad(0, top + 1.75, BH.WZ - 0.34, 8.4, 1.5, 0.01, 0.99, 0.625, 0.995);      // roof sign: block letters (letters ~0.6 H)
  quad(5.3, 3.85, 5.72, 1.6, 0.8, 0.02, 0.48, 0.03, 0.48);                  // pylon: FRIES
  quad(BH.WIN_X, 2.95, BH.WZ + 0.07, 1.2, 0.5, 0.52, 0.98, 0.03, 0.48);      // OPEN neon over the window
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.computeBoundingSphere();
  return g;
}


// ── POKEMANS CVS (Q14): a pharmacy walk-up, red and white, same build pattern as the Burger House. Two counter windows on the +Z front: left REVIVE (x -2.8),
//    right HEAL (x +2.8). Local metres, windows at z=+3. ──
const CVS_WX = 2.8;
function buildCvsGeoms(T, mat) {
  // 2026-12-27 (W2-W, A3): two materials (WH wall tone, MB floor tone) + ONE accent (the CVS red; the neon outlines of both windows use it, the REVIVE / HEAL colours live only in the sign texture).
  // Corner columns R 0.55 m, a 0.9 m pillow roof (R 0.45 m, 0.3 m overhang) with a SOLID registered for the camera (roof box), the service ledges are solid counters (g29: they were drawn 0.65 H up and not in `walls`).
  const B = makeSoup(T), E = makeSoup(T), R = makeSoup(T), walls = [];
  const mt = tonesFor(mat), WH = mt.wall, MB = mt.floor, RED = mt.accent, CR = CORNER_R, RT = 0.9, RS = 3.6 + RT - 3.9;      // RS: how far everything that stood on the old roof cap (y 3.9) moves up
  const rec = (name, w, h, d, cx, y0, cz) => walls.push({ name, min: [cx - w / 2, y0, cz - d / 2], max: [cx + w / 2, y0 + h, cz + d / 2] });
  const wall = (name, w, h, d, cx, y0, cz, hex, rd) => { if (rd === false) { /* hidden inside a corner column: collision only */ } else if (rd) B.box(rd[0], h, rd[1], rd[2], y0, rd[3], hex); else B.box(w, h, d, cx, y0, cz, hex); rec(name, w, h, d, cx, y0, cz); };
  B.rbox(17, 2.3, 15, 0, -2.2, 2.6, MB, 0.7, 0, 1, 1); B.slab(0, 2.6, 16 + 2 * SL_B, 14 + 2 * SL_B, 0.2, SL_T, SL_B, 1.6, MB, 1.6, 0.8);                    // foundation (top 0.1, hidden) + lot as a Q55 pill slab: its flat top (outline inset by SL_B) = the registered floor rect -8..8 x -4.4..9.6 at 0.2 (B-A14)
  E.box(15.6, 0.02, 0.25, 0, 0.2, 9.2, RED, 0, 0.7);                                                       // painted kerb line
  wall('back', 10, 3.4, 0.3, 0, 0.2, -2.85, WH, [10 - 2 * CR, 0.3, 0, -2.85]); wall('sideL', 0.3, 3.4, 6, -4.85, 0.2, 0, WH, [0.3, 6 - 2 * CR, -4.85, 0]); wall('sideR', 0.3, 3.4, 6, 4.85, 0.2, 0, WH, [0.3, 6 - 2 * CR, 4.85, 0]);
  wall('frontEdgeL', 0.85, 3.4, 0.3, -4.425, 0.2, 2.85, WH, false); wall('frontMid', 3.2, 3.4, 0.3, 0, 0.2, 2.85, WH); wall('frontEdgeR', 0.85, 3.4, 0.3, 4.425, 0.2, 2.85, WH, false);      // the edge piers sit inside the round corner columns
  for (const s of [-1, 1]) { wall('low' + s, 2.4, 1.05, 0.3, s * CVS_WX, 0.2, 2.85, WH); wall('high' + s, 2.4, 0.75, 0.3, s * CVS_WX, 2.6, 2.85, WH); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.pillar(CR, 3.4, sx * (5 - CR), 0.2, sz * (3 - CR), WH, null, 16);   // round corner columns (R 0.31 H)
  const rW = 10 + 2 * ROOF_OH_C, rD = 6 + 2 * ROOF_OH_C;
  R.rbox(rW, RT, rD, 0, 3.6, 0, WH, 0.45, 0, 1, 2); rec('roof', rW, RT, rD, 0, 3.6, 0);                  // soft roof slab, 0.3 m overhang; the camera needs it as a solid (W1-C OPEN 4)
  B.box(10 - 2 * CR, 0.22, 0.2, 0, 2.98, -3.0, RED); B.box(10 - 2 * CR, 0.22, 0.2, 0, 2.98, 3.0, RED); B.box(0.2, 0.22, 6 - 2 * CR, -5.0, 2.98, 0, RED); B.box(0.2, 0.22, 6 - 2 * CR, 5.0, 2.98, 0, RED);      // ONE trim band under the eaves (accent), rounded at the corners
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.pillar(CR + 0.1, 0.22, sx * (5 - CR), 2.98, sz * (3 - CR), RED, null, 16);
  for (const s of [-1, 1]) {
    const x = s * CVS_WX;
    B.box(2.6, 0.14, 0.1, x, 2.5, 3.04, MB); B.box(2.6, 0.14, 0.1, x, 1.25, 3.04, MB);          // window trim
    B.box(0.14, 1.39, 0.1, x - 1.25, 1.25, 3.04, MB); B.box(0.14, 1.39, 0.1, x + 1.25, 1.25, 3.04, MB);
    // service counter: a SOLID block from the lot to 1.34 m (it was a 0.12 m ledge floating 0.65 H up, rendered but not in `walls`: feet walked through it)
    B.rbox(2.7, 1.0, 1.0, x, 0.2, 3.55, MB, 0.2, 0, 1, 1); B.rbox(2.9, 0.16, 1.2, x, 1.18, 3.55, WH, 0.07, 0, 1, 1); rec('ledge' + (s < 0 ? 'L' : 'R'), 2.9, 1.14, 1.2, x, 0.2, 3.55);
    E.box(2.4, 0.08, 0.08, x, 2.75, 3.12, RED); E.box(2.4, 0.08, 0.08, x, 1.42, 3.12, RED);   // neon outline (accent)
    E.box(0.08, 1.38, 0.08, x - 1.2, 1.42, 3.12, RED); E.box(0.08, 1.38, 0.08, x + 1.2, 1.42, 3.12, RED);
    E.box(2.0, 1.1, 0.06, x, 1.4, -2.58, RED, 0, 0.55);                                               // lit shelf glow behind each window
  }
  B.box(8.6, 1.5, 0.1, 0, 1.0, -2.65, MB);
  wall('floorInside', 9.4, 0.1, 5.4, 0, 0.2, 0, MB);
  // flat awning over both windows: a soft slab, the accent fascia, two posts, bulbs
  B.rbox(10.8, 0.4, 2.8, 0, 3.0, 4.3, WH, 0.18, 0.1, 1, 1); B.rbox(10.8, 0.5, 0.3, 0, 2.6, 5.6, RED, 0.12, 0, 1, 1); B.pillar(0.1, 2.4, -4.9, 0.2, 5.5, MB, null, 10); B.pillar(0.1, 2.4, 4.9, 0.2, 5.5, MB, null, 10);
  for (let k = 0; k < 14; k++) E.box(0.14, 0.14, 0.14, -5.2 + k * 0.8, 2.35, 5.65, RED, 0, 0.8);
  // roof sign: backing + accent neon frame; the script plane is cGeo. Pylon with the cross. (everything shifted up by RS: the roof is 0.6 m taller than the old cap)
  B.rbox(8.0, 2.8, 0.35, 0, 4.0 + RS, 0, MB, 0.17); B.pillar(0.15, 0.7 + RS, -3.0, 3.9, 0, MB, null, 8); B.pillar(0.15, 0.7 + RS, 3.0, 3.9, 0, MB, null, 8);
  E.box(8.3, 0.14, 0.14, 0, 4.0 + RS, 0.2, RED); E.box(8.3, 0.14, 0.14, 0, 6.7 + RS, 0.2, RED); E.box(0.14, 2.8, 0.14, -4.1, 4.0 + RS, 0.2, RED); E.box(0.14, 2.8, 0.14, 4.1, 4.0 + RS, 0.2, RED);
  B.pillar(0.17, 6.2, 7.2, 0.2, 5.5, RED, 'dome', 10); B.rbox(2.0, 2.0, 0.3, 7.2, 5.9, 5.5, MB, 0.14, 0, 1, 1);
  E.box(1.5, 0.45, 0.1, 7.2, 6.9, 5.68, RED); E.box(0.45, 1.5, 0.1, 7.2, 6.4, 5.68, RED);          // lit cross on the pylon (vertical + horizontal arm)
  for (const [tx, tz] of [[-5.5, 7.6], [4.6, 8.2]]) { B.rbox(1.1, 0.14, 1.1, tx, 0.55, tz, WH, 0.06, 0, 1, 1); B.box(0.16, 0.35, 0.16, tx, 0.2, tz, MB); rec('bench' + (tx < 0 ? 'L' : 'R'), 1.1, 0.49, 1.1, tx, 0.2, tz); }   // two waiting benches' tops; W4d-W: registered solids (the feet stood 0.27 H inside the drawn top at structure-local 4.5, 7.8)
  return { body: B.geometry(), emi: E.geometry(), roof: roofAttrs(T, R.geometry(), 0, 0, 5, 3, 3.6), tris: B.tris() + E.tris() + R.tris(), walls, floors: [{ x0: -8, x1: 8, z0: -4.4, z1: 9.6, top: 0.2 }], signShift: RS };
}
function cvsSignTexture(T) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#160a10'; x.fillRect(0, 0, 1024, 512);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const neon = (txt, cx, cy, font, col, glow) => { x.font = font; x.shadowColor = glow; x.shadowBlur = 32; x.fillStyle = glow; x.fillText(txt, cx, cy); x.shadowBlur = 12; x.strokeStyle = glow; x.lineWidth = 6; x.strokeText(txt, cx, cy); x.shadowBlur = 0; x.fillStyle = col; x.fillText(txt, cx, cy); };
  let fs = 150; do { x.font = '900 ' + fs + 'px "Arial Black", Impact, sans-serif'; fs -= 6; } while (x.measureText('POKEMANS').width > 760 && fs > 40);
  neon('POKEMANS', 590, 128, x.font, '#fff0f0', '#ff2a3a');
  x.shadowColor = '#ff2a3a'; x.shadowBlur = 30; x.fillStyle = '#ff2a3a'; x.fillRect(60, 86, 150, 44); x.fillRect(113, 33, 44, 150); x.shadowBlur = 0;   // red cross
  neon('REVIVE', 256, 300, '900 112px "Arial Black", Impact, sans-serif', '#fff0f0', '#ff4a5a');
  neon('HEAL', 768, 300, '900 112px "Arial Black", Impact, sans-serif', '#eafff4', '#2ae58c');
  neon('pharmacy', 512, 440, 'italic 700 90px "Brush Script MT", "Snell Roundhand", cursive', '#ffe8ec', '#ff2a3a');
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}
function cvsSignGeometry(T) {
  const p = [], u = [];
  const quad = (cx, cy, cz, w, h, u0, u1, v0, v1) => { p.push(cx - w / 2, cy - h / 2, cz, cx + w / 2, cy - h / 2, cz, cx + w / 2, cy + h / 2, cz, cx - w / 2, cy - h / 2, cz, cx + w / 2, cy + h / 2, cz, cx - w / 2, cy + h / 2, cz); u.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); };
  quad(0, 5.4 + 0.6, 0.22, 7.8, 2.6, 0.01, 0.99, 0.52, 0.99);                  // roof sign: cross + POKEMANS (top half); +0.6: the roof is a 0.9 m slab now (buildCvsGeoms RS)
  quad(-CVS_WX, 3.18, 3.1, 2.4, 0.7, 0.02, 0.5, 0.2, 0.46);              // REVIVE above the left window
  quad(CVS_WX, 3.18, 3.1, 2.4, 0.7, 0.5, 0.98, 0.2, 0.46);               // HEAL above the right window
  quad(0, 3.18, 3.1, 2.8, 0.7, 0.2, 0.8, 0.02, 0.18);                    // pharmacy script between them
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.computeBoundingSphere();
  return g;
}

// transform {min,max} arrays by a matrix -> axis-aligned boxes of Vector3 (works for 90 degree yaws and any translate/scale)
export function transformBoxes(T, list, m) {
  const v = new T.Vector3();
  return list.map((b) => {
    const mn = new T.Vector3(Infinity, Infinity, Infinity), mx = new T.Vector3(-Infinity, -Infinity, -Infinity);
    const g = (p, k) => (Array.isArray(p) ? p[k] : k === 0 ? p.x : k === 1 ? p.y : p.z);
    for (let i = 0; i < 8; i++) { v.set(i & 1 ? g(b.max, 0) : g(b.min, 0), i & 2 ? g(b.max, 1) : g(b.min, 1), i & 4 ? g(b.max, 2) : g(b.min, 2)).applyMatrix4(m); mn.min(v); mx.max(v); }
    return { name: b.name, min: mn, max: mx };
  });
}

// bipyramid crystal, height 1 (y -0.5..0.5), tint comes from the instance colour
function shardGeometry(T) {
  const n = 6, r = 0.2, wy = -0.1, pos = [], col = [];
  const top = [0, 0.5, 0], bot = [0, -0.5, 0], ring = [];
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; ring.push([Math.cos(a) * r, wy, Math.sin(a) * r]); }
  const push = (p, k) => { pos.push(p[0], p[1], p[2]); col.push(k, k, k); };
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], sh = 0.75 + 0.25 * (i % 2);
    push(top, 1.0); push(a, sh); push(b, sh);
    push(bot, 0.35); push(b, 0.6 * sh); push(a, 0.6 * sh);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

const SNACKS = ['Nebula Noodles', 'Meteor Dog', 'Void Slush', 'Comet Cake', 'Plasma Pretzel', 'Quasar Crisps'];
const PRICE = { C: 120, B: 300, A: 700, S: 1500 };

// ── shared assets (one set per world / standalone store) ──
function makeAssets(T, dims, mat) {
  const dm = dims || PD;
  const uniformsT = { value: 0 };
  const A = {
    uniformsT, geoms: null, burger: null,
    matBody: softMat(T, null), matRoof: roofMat(T, null), matRoofB: roofMat(T, null), matRoofC: roofMat(T, null),      // roof groups: 7/11 (instanced), Burger, CVS each own a fade state
    matEmi: glowMat(T, uniformsT),
    matGlass: unlitMat(T, { color: 0xA8ECFF, transparent: true, opacity: 0.16, depthWrite: false, side: T.DoubleSide }),
    signTex: null, matSign: null, signGeo: null, glassGeo: null, bTex: null, bMat: null, bGeo: null, cvs: null, cTex: null, cMat: null, cGeo: null,
  };
  A.mat = mat || null; A.geoms = dm.human ? buildStoreGeomsH(T, { dims: dm, mat: A.mat }) : buildStoreGeoms(T, { dims: dm }); A.dims = dm;
  A.signTex = signTexture(T); A.matSign = unlitMat(T, { map: A.signTex, toneMapped: false, side: T.DoubleSide });
  A.signGeo = signGeometry(T, dm);
  A.glassGeo = glassGeometry(T, dm);
  A.burgerGeoms = () => {
    if (A.burger) return A.burger;
    A.burger = buildBurgerGeoms(T, A.mat); A.bTex = burgerSignTexture(T); A.bMat = unlitMat(T, { map: A.bTex, toneMapped: false, side: T.DoubleSide }); A.bGeo = burgerSignGeometry(T);
    return A.burger;
  };
  A.cvsGeoms = () => {
    if (A.cvs) return A.cvs;
    A.cvs = buildCvsGeoms(T, A.mat); A.cTex = cvsSignTexture(T); A.cMat = unlitMat(T, { map: A.cTex, toneMapped: false, side: T.DoubleSide }); A.cGeo = cvsSignGeometry(T);
    return A.cvs;
  };
  A.dispose = () => {
    if (A.geoms.roof) A.geoms.roof.dispose(); A.geoms.body.dispose(); A.geoms.emi.dispose(); A.matBody.dispose(); A.matRoof.dispose(); A.matRoofB.dispose(); A.matRoofC.dispose(); A.matEmi.dispose(); A.matGlass.dispose(); A.matSign.dispose(); A.signTex.dispose(); A.signGeo.dispose(); A.glassGeo.dispose();
    if (A.burger) { A.burger.roof.dispose(); A.burger.body.dispose(); A.burger.emi.dispose(); A.bTex.dispose(); A.bMat.dispose(); A.bGeo.dispose(); A.burger = null; }
    if (A.cvs) { A.cvs.roof.dispose(); A.cvs.body.dispose(); A.cvs.emi.dispose(); A.cTex.dispose(); A.cMat.dispose(); A.cGeo.dispose(); A.cvs = null; }
  };
  return A;
}
function boxV(T, list) { return list.map((b) => ({ name: b.name, min: new T.Vector3(...b.min), max: new T.Vector3(...b.max) })); }

// ── the crowd: clerk, 3..6 shoppers wandering the aisles, 2 dealers outside. All logic in STORE-LOCAL metres; humans live in `parent` (a group in store-local metres). ──
const ROLES = ['shopper', 'conspiracy', 'pilot', 'kid', 'cop', 'shopper', 'stationcop', 'tourist'];
const ROLE_COLOR = { shopper: 0x8FA0FF, conspiracy: 0x66FF99, pilot: 0xFFB05C, kid: 0xFF5CE1, cop: 0x5C7AFF, stationcop: 0x3A5CFF, tourist: 0xFFA0D0, dealer: 0xFFE24A, cashier: STORE_COLOR, fries: 0xD8312F };
function rngWait(id) { return mulberry(hashStr(id) ^ 0xB0A7)(); }      // D-seed: no Math.random in game code (seeded per NPC id)
function makeNpc(T, parent, o) {
  let human = null;
  try { human = createHuman(T, { color: o.color }); human.group.traverse((q) => { q.frustumCulled = false; }); parent.add(human.group); } catch (e) { human = null; }
  const npc = {
    id: o.id, name: o.name || lingo.name(hashStr(o.id)), seed: o.lex, role: o.role, known: o.known, human, scale: o.scale || 1, radius: 3.5,
    lx: o.x, lz: o.z, yaw: o.yaw || 0, speed: o.speed || 1.4, pos: new T.Vector3(), local: new T.Vector3(o.x, FY, o.z),
    rng: mulberry(hashStr(o.id) ^ 0xA11CE), state: { route: [], wait: 1 + rngWait(o.id) * 3, moving: false, face: o.yaw || 0 },
    say(ctx, item) { return lingo.line(npc, item ? { ctx: ctx, item: item, price: item.price } : ctx); },
  };
  return npc;
}
function createCrowd(T, parent, cfg) {
  const dm = cfg.dims || PD, LANES_X = dm.lanes, GUARD_LOOP = dm.guard, ZS = dm.zS, HD = dm.HD, r = mulberry(hashStr(cfg.id) ^ 0x7777), K = cfg.unit || 1, HS = cfg.hs || 1, known = cfg.known || new Set();      // HS: human size / walk speed in store metres (1 / the store's build scale)
  const crowd = { frame: cfg.frame || new T.Matrix4(), npcs: [], shoppers: [], dealers: [], characters: [], clerk: null, known, node: parent };
  const lex = cfg.lex;
  // cashier behind the counter, facing the customers (+z)
  crowd.clerk = makeNpc(T, parent, { id: cfg.id + '-clerk', color: ROLE_COLOR.cashier, role: 'cashier', lex, known, x: dm.cX, z: dm.cZ + dm.clerkDz, yaw: Math.PI, name: lingo.name(hashStr(cfg.id) + 5) });
  crowd.npcs.push(crowd.clerk);
  // shoppers (seeded roles; at least two special ones)
  const nShop = Math.max(0, cfg.shoppers == null ? 3 + Math.floor(r() * 4) : cfg.shoppers);
  const roles = ROLES.slice().sort(() => r() - 0.5);
  for (let i = 0; i < nShop; i++) {
    const role = i < 2 ? ['conspiracy', 'pilot', 'kid', 'cop', 'stationcop', 'tourist'][(i + Math.floor(r() * 6)) % 6] : roles[i % roles.length];
    const lane = LANES_X[Math.floor(r() * LANES_X.length)], z = dm.gz0 + r() * (dm.gz1 - dm.gz0);
    const npc = makeNpc(T, parent, { id: cfg.id + '-sh' + i, color: role === 'shopper' ? [0x8FA0FF, 0xFF8AA0, 0x8AFFD0, 0xE0A0FF, 0xFFD88A][Math.floor(r() * 5)] : ROLE_COLOR[role], role, lex, known, x: lane, z, yaw: r() * 6.28, scale: role === 'kid' ? 0.62 : 1, speed: role === 'kid' ? 2.1 : 1.3 });
    npc.state.wait = r() * 3; crowd.shoppers.push(npc); crowd.npcs.push(npc); if (role !== 'shopper') crowd.characters.push(npc);
  }
  // rev 27: a store guard (stationcop) patrolling a loop between the aisles, in ~50 % of stores (cfg.guard)
  if (cfg.guard) {
    const gx0 = GUARD_LOOP[0].x, gz0 = GUARD_LOOP[0].z;
    const g = makeNpc(T, parent, { id: cfg.id + '-guard', color: ROLE_COLOR.stationcop, role: 'stationcop', lex, known, x: gx0, z: gz0, yaw: 0, speed: 1.25 });
    g.patrol = true; g.wp = 1; g.state.wait = 0; g.isGuard = true;
    if (g.human) {   // the EYE: a small emissive bar over the visor, visible while sees() is true
      const eye = new T.Mesh(new T.BoxGeometry(0.2, 0.085, 0.03), unlitMat(T, { color: 0xFF2A4A, toneMapped: false }));
      eye.position.set(0, 0.93, -0.12); eye.visible = false; eye.name = 'guard-eye'; eye.frustumCulled = false; g.human.group.add(eye); g.eye = eye;
    }
    crowd.guard = g; crowd.npcs.push(g); crowd.characters.push(g);
  }
  // dealers loitering outside under the awning, pacing a short stretch
  const dealerCols = [0xFFE24A, 0x3AFF9A, 0xFF7A3A];
  for (let i = 0; i < (cfg.dealers == null ? 2 : cfg.dealers); i++) {
    const hx = [0.1, -0.24, 0.2][i % 3] * dm.W, hz = HD + 2.6 + (i % 2) * 0.4;
    const npc = makeNpc(T, parent, { id: cfg.id + '-d' + i, color: dealerCols[i % 3], role: 'dealer', lex, known, x: hx, z: hz, yaw: 0, speed: 0.6 });
    npc.home = { x: hx, z: hz }; npc.menu = dealerMenu(cfg.id + '-d' + i, 6); npc.state.wait = r() * 4;
    crowd.dealers.push(npc); crowd.npcs.push(npc);
  }
  if (HS !== 1) crowd.npcs.forEach((n) => { n.speed *= HS; });
  crowd.setKnown = (set) => { crowd.known = set; crowd.npcs.forEach((n) => { n.known = set; }); };
  const pickTarget = (n) => {
    const rr = n.rng;
    if (rr() < 0.14) return { x: dm.cX + (rr() - 0.5) * 3, z: dm.cZ + dm.queueDz, face: Math.PI, counter: true };       // queue at the counter
    const lane = LANES_X[Math.floor(rr() * LANES_X.length)], z = dm.gz0 + rr() * (dm.gz1 - dm.gz0);
    let face = lane === LANES_X[0] ? -Math.PI / 2 : lane === LANES_X[LANES_X.length - 1] ? Math.PI / 2 : lane === LANES_X[3] ? -Math.PI / 2 : (rr() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
    if (lane === LANES_X[LANES_X.length - 1] && rr() < 0.4) face = Math.PI / 2;
    return { x: lane, z, face };
  };
  const planRoute = (cx, cz, t) => {
    const pts = [];
    if (cz > ZS + 0.6) { pts.push({ x: dm.qx, z: cz }, { x: dm.qx, z: ZS }); }
    else if (cz < ZS - 0.6) pts.push({ x: cx, z: ZS });
    if (t.counter) pts.push({ x: dm.qx, z: ZS }, { x: dm.qx, z: t.z }, { x: t.x, z: t.z });
    else pts.push({ x: t.x, z: ZS }, { x: t.x, z: t.z });
    return pts;
  };
  const _q = new T.Quaternion(), _y = new T.Vector3(0, 1, 0);
  crowd.update = (dt, active) => {
    parent.visible = active !== false;
    if (active === false) return;
    dt = Math.min(dt, 0.1);
    for (const n of crowd.npcs) {
      const st = n.state; let moving = false; n.running = false;
      if (n.role === 'dealer') {
        // slow pacing: walk to a point within 1.8 m of home, wait, face the street (+z) mostly
        if (st.route.length) {
          const p = st.route[0], dx = p.x - n.lx, dz = p.z - n.lz, d = Math.hypot(dx, dz);
          if (d < 0.1) { st.route.shift(); if (!st.route.length) st.wait = 2 + n.rng() * 5; }
          else { const s = Math.min(d, n.speed * dt); n.lx += dx / d * s; n.lz += dz / d * s; st.face = Math.atan2(-dx, -dz); moving = true; }
        } else { st.wait -= dt; st.face = Math.PI * (0.5 + 0.5 * Math.sin(n.lx)); if (st.wait <= 0) st.route.push({ x: n.home.x + (n.rng() - 0.5) * 3.6, z: n.home.z }); }
      } else if (n.patrol) {
        const ch = crowd.chase;
        if (ch) {   // run at the thief; stop when close
          const dx = ch.x - n.lx, dz = ch.z - n.lz, d = Math.hypot(dx, dz);
          if (d > 1.1) { const sp = Math.min(d - 1.0, 4.4 * HS * dt); n.lx += dx / d * sp; n.lz += dz / d * sp; st.face = Math.atan2(-dx, -dz); moving = true; n.running = true; }
          else st.face = Math.atan2(-dx, -dz);
        } else if (st.wait > 0) { st.wait -= dt; st.face += Math.sin(performance.now() * 0.0007 + n.lx) * 0.004; }
        else {
          const p = GUARD_LOOP[n.wp % GUARD_LOOP.length], dx = p.x - n.lx, dz = p.z - n.lz, d = Math.hypot(dx, dz);
          if (d < 0.15) { n.wp = (n.wp + 1) % GUARD_LOOP.length; st.wait = n.rng() < 0.5 ? 1 + n.rng() * 2.5 : 0; }
          else { const sp = Math.min(d, n.speed * dt); n.lx += dx / d * sp; n.lz += dz / d * sp; st.face = Math.atan2(-dx, -dz); moving = true; }
        }
      } else if (n.role === 'cashier') {
        st.face = Math.PI + Math.sin(performance.now() * 0.0003 + n.lx) * 0.15;
      } else if (n.role === 'fries') {
        st.face = Math.PI;
      } else {
        if (st.route.length) {
          const p = st.route[0], dx = p.x - n.lx, dz = p.z - n.lz, d = Math.hypot(dx, dz);
          if (d < 0.12) { st.route.shift(); if (!st.route.length) { st.wait = 2 + n.rng() * 5; st.face = st.target ? st.target.face : st.face; } }
          else { const s = Math.min(d, n.speed * dt); n.lx += dx / d * s; n.lz += dz / d * s; const want = Math.atan2(-dx, -dz); let df = want - st.face; df = Math.atan2(Math.sin(df), Math.cos(df)); st.face += df * Math.min(1, dt * 8); moving = true; }
        } else {
          st.wait -= dt;
          if (st.wait <= 0) { st.target = pickTarget(n); st.route = planRoute(n.lx, n.lz, st.target); }
        }
      }
      // face smoothly toward st.face when idle
      let df = st.face - n.yaw; df = Math.atan2(Math.sin(df), Math.cos(df)); n.yaw += df * Math.min(1, dt * (moving ? 12 : 4));
      if (n.human) {
        const g = n.human.group; g.position.set(n.lx, FY, n.lz); g.rotation.y = n.yaw; g.scale.setScalar(1.75 * n.scale * HS);
        try { n.human.update(dt, { moving, running: !!n.running, airborne: false, speed: 0.55 }); } catch (e) { /* ignore */ }
      }
      n.local.set(n.lx, FY, n.lz); n.pos.copy(n.local).applyMatrix4(crowd.frame);
    }
  };
  crowd.dispose = () => { crowd.npcs.forEach((n) => { if (n.human) { try { n.human.dispose(); } catch (e) { /* ignore */ } } }); crowd.npcs = []; };
  return crowd;
}

// interior descriptor (store-local boxes + frame helpers). `matrix` is store-local metres -> the owner's frame, kept current by the owner via interior.setMatrix.
function makeInterior(T, geoms, dm) {
  dm = dm || PD; const W = dm.W, D = dm.D, H = dm.H, HW = dm.HW, HD = dm.HD;
  const inv = new T.Matrix4(), tmp = new T.Vector3();
  const it = {
    floorY: FY, floors: geoms.floors || [], walls: boxV(T, geoms.walls), aisles: boxV(T, geoms.aisles), size: { w: W, d: D, h: H, ch: H + 0.2 + ROOF_T }, unit: 1, matrix: new T.Matrix4(), inverse: inv,
    setMatrix(m, unit) { it.matrix.copy(m); inv.copy(m).invert(); if (unit) it.unit = unit; },
    toParent(v, out) { return (out || new T.Vector3()).copy(v).applyMatrix4(it.matrix); },
    toStore(v, out) { return (out || new T.Vector3()).copy(v).applyMatrix4(inv); },
    inside(p) { tmp.copy(p).applyMatrix4(inv); return Math.abs(tmp.x) < HW && Math.abs(tmp.z) < HD && tmp.y > -1 && tmp.y < H + 1; },
  };
  return it;
}

// store record fields shared by the planet world and the station (menu, clerk, shoppers, dealers, characters)
function fillStoreRecord(store, crowd, id) {
  store.menu = storeMenu(id, 24);
  store.inventory = store.inventory || {}; store.inventory.parts = partsMenu(id, 6);   // dealers never stock parts
  const c = crowd.clerk;
  store.clerk = { name: c.name, seed: c.seed, role: 'cashier', known: crowd.known, lines: [c.say('greeting'), c.say('cashier'), c.say('pitch', store.menu[Math.floor(store.menu.length / 2)])], human: c.human, npc: c, say: c.say };
  store.dealers = crowd.dealers; store.shoppers = crowd.shoppers; store.characters = crowd.characters; store.crowd = crowd;
  store.burgerHouse = null;
}

// ── rev 27 shelf racks + store security ──
// unit rounded box (radius 0.2, one segment) for the instanced shelf racks + stock: same bevel template as every other box (ship-look.js)
function roundUnitBox(T) {
  const tp = bevelTemplate(1, 1, 1, 0.2, 1), g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(tp.pos.slice(), 3)); g.setAttribute('normal', new T.BufferAttribute(tp.nrm.slice(), 3)); g.computeBoundingSphere();
  return g;
}
// W2-W A6: the shelf stock palette = 3 accent tones (accent, accent into the floor tone, accent into white) + 2 neutrals (wall tone, dark floor tone). Rounded blocks, instanced.
function stockPalette(mt) { mt = mt || tonesFor(null); const A1 = mt.accent; return [A1, mixHex(A1, mt.floor, 0.5), mixHex(A1, 0xFFFFFF, 0.5), mt.wall, mixHex(mt.floor, mt.dark, 0.4)]; }
// W3-L (planet spec materials): the three structure roles. spec = planetSpec(...).materials {a, b, accent} (0xRRGGBB) or null = the static DUSK roles (ship-look TONES, station / standalone store).
// a = the planet ground colour, b = its canopy / hill dark: used as the wall / floor roles lifted toward white (a 60 %, b 30 %) so a building still reads against the ground it stands on; accent is untouched.
export function tonesFor(spec) {
  if (!spec || spec.a == null || spec.b == null || spec.accent == null) return { wall: TONES.wall, floor: TONES.floor, accent: TONES.accent, dark: TONES.dark, key: 'dusk' };
  return { wall: mixHex(spec.a, 0xFFFFFF, 0.6), floor: mixHex(spec.b, 0xFFFFFF, 0.3), accent: spec.accent, dark: mixHex(spec.b, 0x000000, 0.45), key: spec.a + ':' + spec.b + ':' + spec.accent };
}
// every stockRow (store-local metres: x, y = shelf board top, z0..z1, depth) -> blocks of 0.45-0.8 m along the row; rng = seeded (no Math.random); ~8 % gaps so a row reads as stock, not a bar
function stockBlocks(rows, rng, mt) {
  const pal = stockPalette(mt), out = [];
  rows.forEach((row, ri) => {
    const len = row.z1 - row.z0, n = Math.max(2, Math.floor(len / 0.8)), pitch = len / n;
    for (let k = 0; k < n; k++) {
      if (rng() < 0.08) continue;
      const w = pitch * (0.55 + 0.3 * rng()), h = 0.26 + 0.2 * rng(), dp = row.depth * (0.78 + 0.22 * rng()), ci = Math.floor(rng() * 5);
      out.push({ x: row.x, y: row.y + h / 2, z: row.z0 + (k + 0.5) * pitch, sx: dp, sy: h, sz: w, hex: pal[ci], row: ri, neutral: ci >= 3 });
    }
  });
  return out;
}
function makeShelves(T, shared, store, id, dm, mt) {
  mt = mt || tonesFor(null);
  const RACKS = (dm || PD).racks;   // store-local metres, in the lanes beside the gondolas
  const r = mulberry(hashStr('shelves:' + id)), menu = store.menu, shelves = [];
  const mesh = new T.InstancedMesh(shared.geo, shared.mat, RACKS.length * 7); mesh.name = 'store-shelves'; mesh.frustumCulled = false;
  const m = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), ps = new T.Vector3(), col = new T.Color();
  RACKS.forEach((rk, i) => {
    const item = menu[Math.floor(r() * menu.length)], n = 3 + Math.floor(r() * 4);
    m.compose(ps.set(rk[0], FY + 0.6, rk[1]), q, sc.set(1.3, 1.2, 0.8)); mesh.setMatrixAt(i * 7, m); mesh.setColorAt(i * 7, col.set(mixHex(mt.floor, mt.dark, 0.2)));      // rack 0.69 H tall: the stock on top is at 0.7-0.93 H, within reach (W2-W: the colour call sat inside this comment, the rack drew black)
    const slots = [];
    for (let k = 0; k < 6; k++) {
      const mm = new T.Matrix4().compose(ps.set(rk[0] + (k % 3 - 1) * 0.38, FY + 1.2 + 0.21, rk[1] + (Math.floor(k / 3) - 0.5) * 0.34), q, sc.set(0.32, 0.42, 0.32));
      slots.push(mm); mesh.setColorAt(i * 7 + 1 + k, col.set(stockPalette(mt)[hashStr(String(item.id || item.name || i)) % 3]).multiplyScalar(1.15));      // W2-W: rack stock = the accent family (one of 3), not the item's own brand colour
      if (k < n) mesh.setMatrixAt(i * 7 + 1 + k, mm); else mesh.setMatrixAt(i * 7 + 1 + k, shared.zero);
    }
    shelves.push({ id: id + '-shelf' + i, storeId: id, pos: new T.Vector3(rk[0], FY + 1.2, rk[1]), world: new T.Vector3(), item, n, nMax: n, taken: false, _base: i * 7 + 1, _slots: slots });
  });
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  store.shelves = shelves;
  return mesh;
}
// segment (cop -> target, store-local x/z) blocked by a tall aisle box (fridge wall, gondolas, wall shelves)?
function losBlocked(aisles, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  for (const b of aisles) {
    if (b.max.y < 2.0 || b.name === 'counter') continue;
    let t0 = 0, t1 = 1, ok = true;
    for (const [o, d, lo, hi] of [[ax, dx, b.min.x, b.max.x], [az, dz, b.min.z, b.max.z]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } }
      else { let a = (lo - o) / d, c = (hi - o) / d; if (a > c) { const t = a; a = c; c = t; } t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) { ok = false; break; } }
    }
    if (ok) return true;
  }
  return false;
}
function makeSecurity(T, store, crowd) {
  const cop = crowd.guard || null, tmp = new T.Vector3();
  const sec = { cop, state: cop ? 'patrol' : 'none', range: 12, cone: 100, seen: false, line: '', _bust: 0 };
  sec.seesLocal = (x, z) => {
    if (!cop) return false;
    const dx = x - cop.lx, dz = z - cop.lz, d = Math.hypot(dx, dz);
    if (d > sec.range) return false;
    if (d > 0.6) { const fx = -Math.sin(cop.yaw), fz = -Math.cos(cop.yaw); if ((dx * fx + dz * fz) / d < Math.cos(sec.cone / 2 * Math.PI / 180)) return false; }
    return !losBlocked(store.interior.aisles, cop.lx, cop.lz, x, z);
  };
  // playerLocalPos is planet-local (same frame as world.update's pl); false when the player is not inside this store
  sec.sees = (p) => {
    if (!cop || !p || !store.interior.inside(p)) return false;
    store.interior.toStore(p, tmp); return sec.seesLocal(tmp.x, tmp.z);
  };
  store.security = sec;
  return sec;
}

// ── a self-contained store (own meshes) for the space station: opts { id, scale (parent units per metre), lex, shoppers, dealers, pads:false } ──
export function createStandaloneStore(THREE, opts) {
  const T = THREE; opts = opts || {};
  const A = makeAssets(T, CD);
  if (opts.pads === false) { A.geoms.body.dispose(); A.geoms.emi.dispose(); A.geoms = buildStoreGeoms(T, { pads: false, dims: CD }); }
  const group = new T.Group(); group.name = 'standalone-store';
  const body = new T.Mesh(A.geoms.body, A.matBody), emi = new T.Mesh(A.geoms.emi, A.matEmi), sign = new T.Mesh(A.signGeo, A.matSign), glass = new T.Mesh(A.glassGeo, A.matGlass);
  [body, emi, sign, glass].forEach((m) => { m.frustumCulled = false; group.add(m); });
  if (A.geoms.roof) { const rf = new T.Mesh(A.geoms.roof, A.matRoof); rf.frustumCulled = false; group.add(rf); }
  glass.renderOrder = 2;
  const humans = new T.Group(); humans.name = 'store-humans'; group.add(humans);
  const crowd = createCrowd(T, humans, { id: opts.id || 'store', lex: opts.lex != null ? opts.lex : hashStr(opts.id || 'store'), shoppers: opts.shoppers, dealers: opts.dealers, known: opts.known, dims: CD });
  const interior = makeInterior(T, A.geoms, CD);
  const out = {
    group, crowd, interior, tris: A.geoms.tris, assets: A,
    update(t, dt, active) { A.uniformsT.value = t; crowd.update(dt, active); },
    dispose() { crowd.dispose(); A.dispose(); if (group.parent) group.parent.remove(group); },
  };
  return out;
}
// Q14b: the POKEMANS CVS as a placeable prop (station deck). Shares the 7/11 standalone store's assets (`store.assets`), so ss.dispose() frees it.
// Local metres, back wall at z -2.85, windows at z +3 (REVIVE x -CVS_WX, HEAL x +CVS_WX). Caller scales/rotates `group`.
export function createCvsProp(THREE, assets) {
  const T = THREE, cg = assets.cvsGeoms();
  const group = new T.Group(); group.name = 'pokemans-cvs-prop';
  const body = new T.Mesh(cg.body, assets.matBody), emi = new T.Mesh(cg.emi, assets.matEmi), sign = new T.Mesh(assets.cGeo, assets.cMat);
  [body, emi, sign].forEach((m) => { m.frustumCulled = false; group.add(m); });
  if (cg.roof) { const rf = new T.Mesh(cg.roof, assets.matRoofC); rf.frustumCulled = false; group.add(rf); }
  return { group, walls: boxV(T, cg.walls), reviveLocal: new T.Vector3(-CVS_WX, FY, 5.4), healLocal: new T.Vector3(CVS_WX, FY, 5.4), tris: cg.tris + 12 };
}
export const STORE_DIMS = { W: PD.W, D: PD.D, H: PD.H, floorY: FY, halfW: PD.HW, halfD: PD.HD, compact: { W: CD.W, D: CD.D, H: CD.H, halfD: CD.HD, npcSpot: { x: CD.cX, z: CD.cZ - 2.4 }, counter: { x: CD.cX, z: CD.cZ + 2.1 } } };
export { fillStoreRecord };

// ── rev 25 resources: 40 harvestable nodes per planet (crystal | plant | ore | ice | spore), 1 instanced draw per kind, <= 300 tris each ──
export const RESOURCES_PER_PLANET = 40;
export const RESOURCE_KINDS = ['crystal', 'plant', 'ore', 'ice', 'spore'];
export const RESPAWN_MS = 20 * 60 * 1000;
const RES_SIZE = { crystal: 0.45, plant: 0.3, ore: 0.35, ice: 0.5, spore: 0.4 };   // height in L
const RES_VERT = /* glsl */`
attribute float glow;
varying vec3 vC; varying vec3 vV; varying float vG;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vC = color; vG = glow;
  vec4 lp = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    lp = instanceMatrix * lp;
  #endif
  vec4 mv = modelViewMatrix * lp;
  vV = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const RES_FRAG = /* glsl */`
uniform float uTime; uniform float uScan;
varying vec3 vC; varying vec3 vV; varying float vG;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(cross(dFdx(vV), dFdy(vV)));
  vec3 Ld = normalize(mat3(viewMatrix) * normalize(vec3(-0.62, 0.52, 0.4)));
  float d = max(0.0, dot(n, Ld)) * 0.65 + 0.35;
  float pulse = 0.85 + 0.15 * sin(uTime * 2.5 + vV.x * 0.03 + vV.z * 0.02);
  vec3 lit = vC * d;
  vec3 emi = vC * vG * (1.3 + uScan * 2.2) * pulse;
  gl_FragColor = vec4(mix(lit, emi, clamp(vG, 0.0, 1.0)) + emi * 0.25, 1.0);
  #include <colorspace_fragment>
}`;

function resGeometries(T) {
  const lerpHex = (a, b, t) => new T.Color(a).lerp(new T.Color(b), Math.max(0, Math.min(1, t)));
  function builder() {
    const pos = [], col = [], gl = [], rr = mulberry(1234);
    const api = {
      tris: 0,
      v(p, c, g) { pos.push(p[0], p[1], p[2]); col.push(c.r, c.g, c.b); gl.push(g); },
      tri(a, b, c, ca, cb, cc, ga, gb, gc) { api.v(a, ca, ga); api.v(b, cb, gb); api.v(c, cc, gc); api.tris++; },
      // cone/bipyramid: ring of n at cy+ringY*h (radius r), apex (top) tilted by (tx,tz), optional bottom apex
      spike(cx, cy, cz, r, h, n, tx, tz, bot, ringY, cLo, cHi, gLo, gHi) {
        const ring = [], top = [cx + tx * h, cy + h, cz + tz * h], rc = lerpHex(cLo, cHi, ringY), cl = new T.Color(cLo), ch = new T.Color(cHi);
        for (let i = 0; i < n; i++) { const a = i / n * 6.2832; ring.push([cx + tx * h * ringY + Math.cos(a) * r, cy + ringY * h, cz + tz * h * ringY + Math.sin(a) * r]); }
        for (let i = 0; i < n; i++) {
          const a = ring[i], b = ring[(i + 1) % n], gr = gLo + (gHi - gLo) * ringY;
          api.tri(top, a, b, ch, rc, rc, gHi, gr, gr);
          if (bot) api.tri([cx, cy, cz], b, a, cl, rc, rc, gLo, gr, gr);
        }
      },
      blob(cx, cy, cz, rx, ry, rz, seg, rings, jit, fn) {
        const grid = [];
        for (let j = 0; j <= rings; j++) {
          const th = j / rings * Math.PI, row = [];
          for (let i = 0; i < seg; i++) {
            const ph = i / seg * 6.2832, k = (j === 0 || j === rings) ? 1 : 1 + jit * (rr() - 0.5);
            row.push([cx + rx * Math.sin(th) * Math.cos(ph) * k, cy + ry * Math.cos(th) * k, cz + rz * Math.sin(th) * Math.sin(ph) * k, Math.cos(th), Math.sin(ph)]);
          }
          grid.push(row);
        }
        const C = (p) => fn(p[3], p[4]);
        for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
          const a = grid[j][i], b = grid[j][(i + 1) % seg], c = grid[j + 1][i], d = grid[j + 1][(i + 1) % seg];
          const A = C(a), B = C(b), Cc = C(c), D = C(d);
          if (j > 0) api.tri(a, c, b, A[0], Cc[0], B[0], A[1], Cc[1], B[1]);
          if (j < rings - 1) api.tri(b, c, d, B[0], Cc[0], D[0], B[1], Cc[1], D[1]);
        }
      },
      build() {
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
        g.setAttribute('glow', new T.Float32BufferAttribute(gl, 1));
        g.computeBoundingSphere(); g.tris = api.tris; return g;
      },
    };
    return api;
  }
  const C = (h) => new T.Color(h);
  const out = {};
  { // crystal cluster: 3 bipyramids + rock foot
    const b = builder();
    b.spike(0, 0, 0, 0.3, 0.14, 6, 0, 0, true, 0.9, 0x2a2440, 0x3a3258, 0, 0);
    b.spike(0, 0.06, 0, 0.17, 1.0, 5, 0.04, 0, true, 0.35, 0x6a3cff, 0x5CE8FF, 0.35, 0.95);
    b.spike(0.17, 0.04, 0.05, 0.12, 0.62, 5, 0.3, 0.05, true, 0.35, 0xb040ff, 0xFF5CE1, 0.35, 0.95);
    b.spike(-0.15, 0.04, -0.08, 0.1, 0.5, 5, -0.28, -0.1, true, 0.35, 0x4a5cff, 0x8A6CFF, 0.35, 0.95);
    out.crystal = b.build();
  }
  { // plant pod: stem + bulb + glowing spots + 2 leaves
    const b = builder();
    b.spike(0, 0, 0, 0.1, 0.5, 5, 0, 0, false, 0.2, 0x1c5a2a, 0x2f8a3c, 0, 0);
    b.blob(0, 0.68, 0, 0.3, 0.38, 0.3, 8, 6, 0.1, (y, s) => { const spot = y > 0.35 && s > 0.2 ? 1 : 0; return [lerpHex(0x2fa05a, 0x9CFF7A, spot ? 1 : (y + 1) * 0.3), spot ? 0.95 : 0.05]; });
    b.tri([0.05, 0.12, 0], [0.55, 0.3, 0.05], [0.07, 0.2, 0.12], C(0x1f6b34), C(0x4fc06a), C(0x2a8a46), 0, 0.1, 0);
    b.tri([-0.05, 0.1, 0], [-0.5, 0.26, -0.1], [-0.06, 0.18, -0.1], C(0x1f6b34), C(0x4fc06a), C(0x2a8a46), 0, 0.1, 0);
    out.plant = b.build();
  }
  { // ore vein boulder: lumpy rock with glowing amber veins
    const b = builder();
    b.blob(0, 0.28, 0, 0.5, 0.32, 0.45, 8, 5, 0.28, (y) => [lerpHex(0x3a3238, 0x6a5a58, (y + 1) * 0.5), 0]);
    b.spike(0.12, 0.45, 0.08, 0.07, 0.3, 4, 0.2, 0.1, true, 0.3, 0xff7a1c, 0xffd84a, 0.85, 1);
    b.spike(-0.2, 0.4, -0.05, 0.06, 0.25, 4, -0.25, 0.05, true, 0.3, 0xff7a1c, 0xffd84a, 0.85, 1);
    b.spike(0.28, 0.25, -0.15, 0.06, 0.22, 4, 0.5, -0.1, true, 0.3, 0xff7a1c, 0xffd84a, 0.85, 1);
    b.spike(-0.05, 0.3, 0.3, 0.06, 0.2, 4, 0, 0.5, true, 0.3, 0xff7a1c, 0xffd84a, 0.85, 1);
    out.ore = b.build();
  }
  { // ice spikes: 4 cones
    const b = builder();
    b.spike(0, 0, 0, 0.17, 1.0, 6, 0.02, 0, false, 0.05, 0x8ad0ff, 0xeaf8ff, 0.5, 0.1);
    b.spike(0.22, 0, 0.06, 0.12, 0.65, 6, 0.3, 0.05, false, 0.05, 0x7cc0ff, 0xdff4ff, 0.5, 0.1);
    b.spike(-0.2, 0, -0.1, 0.12, 0.55, 6, -0.3, -0.1, false, 0.05, 0x7cc0ff, 0xdff4ff, 0.5, 0.1);
    b.spike(0.02, 0, -0.24, 0.09, 0.4, 6, 0, -0.35, false, 0.05, 0x9ad8ff, 0xeaf8ff, 0.5, 0.1);
    out.ice = b.build();
  }
  { // spore puff: 3 soft blobs
    const b = builder(), fn = (y) => [lerpHex(0xc060ff, 0xffb0ff, (y + 1) * 0.5), 0.7];
    b.blob(0, 0.4, 0, 0.3, 0.28, 0.3, 7, 5, 0.18, fn);
    b.blob(0.24, 0.3, 0.1, 0.18, 0.17, 0.18, 6, 4, 0.18, fn);
    b.blob(-0.2, 0.55, -0.1, 0.16, 0.15, 0.16, 6, 4, 0.18, fn);
    out.spore = b.build();
  }
  return out;
}

// F1: Burger House plaza candidates, pad frame (X across the pad, the 7/11 stands on -Z, its glass door at z = -off, x = doorX). Pure geometry (no terrain): every returned point is 20-40 L from the 7/11 door,
// on the pad side of the store front (z >= -14 L = the village keep-out line, so never behind the store), >= 6 L off the hex plate and <= 38 L from the pad centre. Sorted by preference (28 L out first, wide angles last).
// Units: world units (L = one ship length). Returns [{ x, z, r, deg }] in world units.
export function burgerPlazaCands(L, padR, off, doorX) {
  const out = [], apo = 0.8660254 * padR, rs = [28, 24, 32, 36, 22, 38], degs = [50, 35, 65, 80, 20];
  for (const r of rs) for (const dg of degs) for (const sg of [-1, 1]) {
    const a = dg * Math.PI / 180, x = doorX + sg * r * L * Math.sin(a), z = -off + r * L * Math.cos(a), hx1 = x * 0.8660254;
    const onPad = Math.abs(z) < apo + 6 * L && Math.abs(hx1 + z * 0.5) < apo + 6 * L && Math.abs(hx1 - z * 0.5) < apo + 6 * L;
    if (onPad || Math.hypot(x, z) > 38 * L || z < -14 * L) continue;
    out.push({ x, z, r, deg: sg * dg });
  }
  return out;
}

export function createWorld(THREE, ps, L, mods) {
  const T = THREE, weapons = (mods && mods.weapons) || null, parts = (mods && mods.parts) || null;
  const rngOf = (seed) => (parts && parts.mulberry) ? parts.mulberry(seed) : mulberry(seed);
  const K = HUMAN_H * L / 1.75;                            // store unit = 1 m in world units (a 1.75 m human = H_RATIO L)
  const OS = (ps && ps.outScale > 0) ? ps.outScale : 1, KS = K;   // 2026-10-14: the planet's 7/11 + Burger House are built OS x bigger (ship-planet OUT_S); NPC humans stay human-sized (crowd hs = 1 / OS)
  const group = new T.Group(); group.name = 'ship-world';
  const world = { group, stores: [], shards: [], nearStore: null, nearBurger: null, nearCvs: null, nearNpc: null, burgerHouse: null, cvs: null, onShard: null, onBusted: null, onCopSay: null, heat: 0, cart: [], lastCheckout: [], heatStore: null, resources: [], resGas: false, node: null, storeTris: 0, burgerTris: 0, known: new Set() };

  let A = null, matShard = null, shardGeo = null;
  let bodies = null, roofs = null, emis = null, signs = null, glasses = null, shardMesh = null;
  let shelfShared = null, stockGeo = null;      // stockGeo: one rounded unit block (vertex colour white) for the instanced shelf stock
  let cvs = null, cvsSite = null;                           // Q14 POKEMANS CVS: { node, matrix }; cvsSite = { id, dir } set by ship.js (setCvsSite)
  let burger = null;                                        // { node, meshes[], matrix, ... }
  let sites = [], taken = new Set();
  let resMat = null, resGeos = null, resMeshes = {}; const rstate = new Map();
  // 2026-11-05: ride objects must re-pose the ride group at render time (ps.sync) before their own matrixWorld is used, or an opaque store/NPC draws 1 frame behind the spin
  const hookRide = (root) => { if (!ps || !ps.sync) return; root.traverse((m) => { if (m.isMesh && !Object.prototype.hasOwnProperty.call(m, 'onBeforeRender')) m.onBeforeRender = ps.sync; }); };
  const _m = new T.Matrix4(), _v = new T.Vector3(), _q = new T.Quaternion(), _q2 = new T.Quaternion(), _s = new T.Vector3(), _up = new T.Vector3(), _yAxis = new T.Vector3(0, 1, 0);

  // W3-L: the planet's spec materials (mods.materialsFor(node) -> {a, b, accent} or null); the shared assets are rebuilt when a new planet's three colours differ from the ones they were built with
  const matSpec = (nd) => { try { return (nd && mods && mods.materialsFor && mods.materialsFor(nd)) || null; } catch (e) { return null; } };
  function rethemeAssets(ms) {
    if (!A || tonesFor(A.mat).key === tonesFor(ms).key) return;
    if (A.geoms.roof) A.geoms.roof.dispose(); A.geoms.body.dispose(); A.geoms.emi.dispose();
    if (A.burger) { A.burger.roof.dispose(); A.burger.body.dispose(); A.burger.emi.dispose(); A.bTex.dispose(); A.bMat.dispose(); A.bGeo.dispose(); A.burger = null; }
    if (A.cvs) { A.cvs.roof.dispose(); A.cvs.body.dispose(); A.cvs.emi.dispose(); A.cTex.dispose(); A.cMat.dispose(); A.cGeo.dispose(); A.cvs = null; }
    A.mat = ms; A.geoms = buildStoreGeomsH(T, { dims: PD, mat: ms }); world.storeTris = A.geoms.tris;
  }
  const curTones = () => tonesFor(A ? A.mat : null);
  function ensureShared() {
    if (A) return;
    A = makeAssets(T, PD, matSpec(world.node)); world.storeTris = A.geoms.tris;
    if (ps && ps.shared) { const u = A.matBody.uniforms, S = ps.shared; u.uLight = S.uLightDir; u.uUpW = S.uUpW; u.uSky = S.uFogCol; u.uFogK = S.uFogK; u.uNightF = S.uNight; for (const rm of [A.matRoof, A.matRoofB, A.matRoofC]) { const v = rm.uniforms; v.uLight = S.uLightDir; v.uUpW = S.uUpW; v.uSky = S.uFogCol; v.uFogK = S.uFogK; v.uNightF = S.uNight; } }   // look rev 28: one light model for terrain / props / buildings
    matShard = glowMat(T, A.uniformsT);
    shardGeo = shardGeometry(T);
    resMat = new T.ShaderMaterial({ vertexShader: RES_VERT, fragmentShader: RES_FRAG, vertexColors: true, side: T.DoubleSide, uniforms: { uTime: A.uniformsT, uScan: { value: 0 } } });
    resGeos = resGeometries(T);
    stockGeo = roundUnitBox(T); { const n = stockGeo.attributes.position.count, c = new Float32Array(n * 3).fill(1); stockGeo.setAttribute('color', new T.BufferAttribute(c, 3)); }
  }

  // ── sites: one per outpost, or one on the flattest land found by sampling ──
  function padFrames() {
    const out = [], R = ps.radius || 1;
    const outs = ps.outposts || [];
    for (let i = 0; i < outs.length; i++) out.push({ id: outs[i].id, name: outs[i].name, m: outs[i].pad.matrix.clone(), key: outs[i].pad.position.length(), radius: outs[i].radius > 0 ? outs[i].radius : PAD_R_L * OS * L });
    if (out.length) return out;
    // fallback: sample 400 directions, score by land + flatness of a ring at 14 L, take the flattest
    const node = world.node, sd = hashStr(String(node && node.id)) + 777, r = rngOf(sd);
    let best = null;
    for (let k = 0; k < 400; k++) {
      const z = r() * 2 - 1, ph = r() * 6.2831853, rr = Math.sqrt(1 - z * z), dx = rr * Math.cos(ph), dy = z, dz = rr * Math.sin(ph);
      if (ps.landLocal && !ps.landLocal(dx * R, dy * R, dz * R)) continue;
      const hc = ps.heightLocal(dx, dy, dz);
      const e1 = (Math.abs(dy) < 0.9 ? new T.Vector3(dz, 0, -dx) : new T.Vector3(0, -dz, dy)).normalize();
      const e2 = new T.Vector3(dx, dy, dz).cross(e1).normalize(), ang = (L * 14) / R;
      let worst = 0, wet = false;
      for (let q = 0; q < 6; q++) {
        const a = q / 6 * 6.2832, px = dx + (e1.x * Math.cos(a) + e2.x * Math.sin(a)) * ang, py = dy + (e1.y * Math.cos(a) + e2.y * Math.sin(a)) * ang, pz = dz + (e1.z * Math.cos(a) + e2.z * Math.sin(a)) * ang;
        const pl = Math.hypot(px, py, pz); px / pl;
        const h = ps.heightLocal(px / pl, py / pl, pz / pl);
        if (ps.landLocal && !ps.landLocal(px / pl * R, py / pl * R, pz / pl * R)) wet = true;
        worst = Math.max(worst, Math.abs(h - hc));
      }
      if (wet) continue;
      if (!best || worst < best.s) best = { s: worst, d: new T.Vector3(dx, dy, dz), e1, e2, h: hc };
    }
    if (!best) return out;
    // basis X = e1 (pad "toward building"), Y = up, Z = X x Y
    const up = best.d, x = best.e1, z = new T.Vector3().crossVectors(x, up).normalize();
    const m = new T.Matrix4().makeBasis(x, up, z);
    m.setPosition(up.x * R * (1 + best.h), up.y * R * (1 + best.h), up.z * R * (1 + best.h));
    out.push({ id: (node ? node.id : 'planet') + '-op0', name: 'Roadside Stop', m, key: R * (1 + best.h), radius: PAD_R_L * OS * L });
    return out;
  }

  // planet-local matrix of a store from its pad frame. 2026-11-25 (pad through the 7/11): the hex pad (ship-planet PAD_L = 6 * OUT_S = 15 L circumradius, instance X/Z scale, outposts[i].radius) has its
  // vertices on the pad X axis and a flat edge across the pad Z axis, apothem = 0.866 R. The store sits behind that edge: its glass front faces the pad, and the FARTHEST thing in front of it
  // (the parking slabs, parkZ1) ends PAD_GAP L outside the apothem, so store, apron and parking never touch the plate. padR = the real pad radius (world units).
  const PAD_R_L = 6, PAD_GAP_L = 1.2, HEX_APO = 0.8660254;
  const _t = new T.Matrix4(), _sc = new T.Matrix4();
  function storeOffset(padR) { return HEX_APO * padR + PAD_GAP_L * L + (PD.parkZ1 - PD.HD) * KS; }      // pad centre -> store glass front, along -Z of the pad frame
  function storeMatrix(padM, out, padR) {
    out.copy(padM).multiply(_t.makeTranslation(-0.75 * OS * L, 0.05 * L, -(storeOffset(padR > 0 ? padR : PAD_R_L * OS * L) + PD.HD * KS))).multiply(_sc.makeScale(KS, KS, KS));
    return out;
  }
  world.storeOffset = storeOffset;

  // 2026-11-05: SEAT a rigid structure on the ground. The structure's walkable floor (store-local rects, y = top) is a flat tangent plane on a sphere; it is lifted/lowered along
  // its own up axis until every sampled floor point (rect corners + centre) is at or above the analytic ground under it (+ eps). The plane then touches the ground at its highest
  // point and floats at most s^2/2R above it elsewhere (hidden by the 3 su foundation skirt), instead of being fixed 0.05 L above the pad. ship.js mFloor uses the same rects.
  const _sn = new T.Vector3(), _sw = new T.Vector3(), _sg = new T.Vector3();
  function seatFloors(M, floors, eps) {
    if (!floors || !floors.length || !ps || !ps.floorLocal) return 0;
    const e = M.elements; _sn.set(e[4], e[5], e[6]).normalize();
    let s = -Infinity;
    for (const f of floors) {
      for (let a = 0; a <= 6; a++) for (let b = 0; b <= 6; b++) {      // 7x7 lattice over the rect (was 5 points: terrain between the corners and the centre rose above the plane at the CVS -+ corner)
        _sw.set(f.x0 + (f.x1 - f.x0) * a / 6, f.top, f.z0 + (f.z1 - f.z0) * b / 6).applyMatrix4(M); const l = _sw.length(); if (!(l > 0)) continue;
        let fl = ps.floorLocal(_sw.x / l, _sw.y / l, _sw.z / l); if (!(fl > 0)) continue;
        if (ps.meshFloorLocal) { const fm = ps.meshFloorLocal(_sw.x / l, _sw.y / l, _sw.z / l); if (fm > fl) fl = fm; }      // B-A14: ps.groundTruth = max(DRAWN terrain, slab): seat on the drawn mesh too, or the mesh pokes through the slab (CVS lot: up to 0.03 H)
        _sg.copy(_sw).multiplyScalar(fl / l);
        s = Math.max(s, _sn.dot(_sg) - _sn.dot(_sw));
      }
    }
    if (!isFinite(s)) return 0;
    s += eps;
    e[12] += _sn.x * s; e[13] += _sn.y * s; e[14] += _sn.z * s;
    return s;
  }

  // 2026-11-11 GROUND TRUTH: every structure floor registers with ps.floorPut (one floor list: ps.groundTruth = max(terrain with pad plane, slab)). Register first (this grows the
  // nearest pad's flat disc over the footprint + 1 H), seat against that ground, register again with the final lifted matrix.
  function seatAndRegister(key, M, floors, eps) {
    if (ps && ps.floorPut) ps.floorPut(key, M, KS, floors);
    const s = seatFloors(M, floors, eps);
    if (ps && ps.floorPut) ps.floorPut(key, M, KS, floors);
    return s;
  }
  function layoutStore(site) {
    storeMatrix(site.pad, site.M, site.padR);
    seatAndRegister('store' + sites.indexOf(site), site.M, site.store.interior.floors, 0.015 * KS);
    const M = site.M, st = site.store;
    st.pos.set(0, 0, 0).applyMatrix4(M);
    const toW = (x, y, z, o) => o.set(x, y, z).applyMatrix4(M);
    toW(PD.cX, FY, PD.cZ + PD.clerkDz, st.npcSpot.pos);
    st.npcSpot.facing.set(0, 0, 1).transformDirection(M);
    toW(PD.cX, FY, PD.cZ + PD.custDz, st.counter.pos);
    st.counter.radius = PD.counterR * KS;
    site.node.matrix.copy(M); site.node.matrixWorldNeedsUpdate = true;
    st.interior.setMatrix(M, KS);
    if (st.shelves) st.shelves.forEach((sh) => sh.world.copy(sh.pos).applyMatrix4(M));
    layoutApron(site);
  }

  // B2 (W2-W): the apron is a SKIN that follows the drawn terrain at every vertex: each vertex height = ps.meshFloorLocal under it (+ APRON_EPS), the outline rolls down APRON_DROP into the
  // ground over the bevel width, no vertical faces (no skirt). Built in the site's store-local metres (the node matrix is M), rebuilt on every relayout. The registered apron rect (floors[2]) is unchanged.
  const APRON_EPS = 0.008, APRON_DROP = 0.16, _am = new T.Matrix4(), _ap = new T.Vector3();
  function apronLines(h) {      // local coordinate lines -h..h: dense at both outlines (the bevel + the rounded plan corners), 1.5 m pitch between
    const e = [0, 0.12, 0.3, 0.5, 0.75, 1.05, 1.4], out = [];
    e.forEach((v) => { out.push(-h + v, h - v); });
    const lo = -h + 1.4, hi = h - 1.4, n = Math.max(1, Math.ceil((hi - lo) / 1.5));
    for (let i = 1; i < n; i++) out.push(lo + (hi - lo) * i / n);
    out.sort((a, b) => a - b);
    return out.filter((v, i) => i === 0 || v - out[i - 1] > 1e-6);
  }
  function apronSdf(x, z, hx, hz, R, out) {      // signed distance to the rounded rect (negative inside); out = [nx, nz] outward gradient
    const qx = Math.abs(x) - (hx - R), qz = Math.abs(z) - (hz - R), ox = Math.max(qx, 0), oz = Math.max(qz, 0), l = Math.hypot(ox, oz), sd = l + Math.min(Math.max(qx, qz), 0) - R;
    let nx, nz; if (l > 1e-9) { nx = ox / l; nz = oz / l; } else if (qx > qz) { nx = 1; nz = 0; } else { nx = 0; nz = 1; }
    out[0] = nx * (x < 0 ? -1 : 1); out[1] = nz * (z < 0 ? -1 : 1);
    return sd;
  }
  function apronGeometry(M, sp) {
    const hx = sp.w / 2, hz = sp.d / 2, xs = apronLines(hx), zs = apronLines(hz), nx = xs.length, nz = zs.length, pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), g = [0, 0];
    _am.copy(M).invert(); const c = new T.Color(curTones().floor); c.multiplyScalar(0.8);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      let x = xs[i], z = zs[j]; const sd = apronSdf(x, z, hx, hz, sp.rc, g);
      if (sd > 0) { x -= g[0] * sd; z -= g[1] * sd; }
      const inset = sd > 0 ? 0 : -sd, t = Math.min(1, inset / sp.bevel), drop = APRON_DROP * (1 - t) * (1 - t);
      let y = 0;
      _ap.set(sp.cx + x, sp.top, sp.cz + z).applyMatrix4(M); const l = _ap.length();
      if (l > 0 && ps && (ps.meshFloorLocal || ps.floorLocal)) {
        const dx = _ap.x / l, dy = _ap.y / l, dz = _ap.z / l, r = ps.meshFloorLocal ? ps.meshFloorLocal(dx, dy, dz) : ps.floorLocal(dx, dy, dz);
        if (r > 0) { _ap.set(dx * r, dy * r, dz * r).applyMatrix4(_am); y = _ap.y; } else y = sp.top;
      } else y = sp.top;
      const k = (j * nx + i) * 3; pos[k] = sp.cx + x; pos[k + 1] = y + APRON_EPS - drop; pos[k + 2] = sp.cz + z; col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
    }
    const idx = [];
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1; idx.push(a, d, e, a, e, b); }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3)); geo.setIndex(idx);
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    return geo;
  }
  function layoutApron(site) {
    const sp = A && A.geoms && A.geoms.apron; if (!sp || !site.node) return;
    const geo = apronGeometry(site.M, sp);
    if (!site.apron) { site.apron = new T.Mesh(geo, A.matBody); site.apron.name = 'store-apron'; site.apron.frustumCulled = false; site.node.add(site.apron); hookRide(site.apron); }
    else { site.apron.geometry.dispose(); site.apron.geometry = geo; }
  }

  // Burger House: first outpost, on the nearest flat-ish land, window facing the pad
  function layoutBurger(site0) {
    if (!burger || !site0) return;
    const R = ps.radius || 1, pm = site0.pad;
    const padRr = site0.padR > 0 ? site0.padR : PAD_R_L * OS * L, padA = HEX_APO * padRr + (PAD_GAP_L + 1.4) * L, off = storeOffset(padRr), stZ = -(off + PD.HD * KS), stX = -0.75 * OS * L;     // the lot is ~1.4 L from its centre to a corner
    const cands = burgerPlazaCands(L, padRr, off, stX).map((q) => [q.x / (OS * L), q.z / (OS * L)]);      // D5 locked: the Burger House stands on the plaza (one mechanism)
    let best = null;
    for (const c of cands) {
      const cx = c[0] * OS * L, cz = c[1] * OS * L, hx1 = cx * HEX_APO;
      const onPad = Math.abs(cz) < padA && Math.abs(hx1 + cz * 0.5) < padA && Math.abs(hx1 - cz * 0.5) < padA, onStore = Math.hypot(cx - stX, cz - stZ) < 5 * L;      // never on the hex plate, never on the 7/11
      const p = new T.Vector3(cx, 0, cz).applyMatrix4(pm), dir = p.clone().normalize();
      if (ps.landLocal && !ps.landLocal(dir.x * R, dir.y * R, dir.z * R)) continue;
      const fl = ps.floorLocal(dir.x, dir.y, dir.z); if (!isFinite(fl)) continue;
      const e1 = (Math.abs(dir.y) < 0.9 ? new T.Vector3(dir.z, 0, -dir.x) : new T.Vector3(0, -dir.z, dir.y)).normalize(), e2 = new T.Vector3().crossVectors(dir, e1).normalize();
      let worst = 0;
      for (let k = 0; k < 4; k++) {
        const a = k * 1.5708 + 0.4, q = dir.clone().addScaledVector(e1, Math.cos(a) * 2.5 * OS * L / R).addScaledVector(e2, Math.sin(a) * 2.5 * OS * L / R).normalize();
        if (ps.landLocal && !ps.landLocal(q.x * R, q.y * R, q.z * R)) { worst = 9; break; }
        worst = Math.max(worst, Math.abs(ps.floorLocal(q.x, q.y, q.z) - fl));
      }
      if (onPad || onStore) worst += 1e6;
      if (!best || worst < best.worst) best = { worst, dir, fl };
      if (worst < 0.03 * L) break;
    }
    if (!best) { best = { dir: new T.Vector3(0, 0, 0).setFromMatrixPosition(pm).normalize(), fl: new T.Vector3().setFromMatrixPosition(pm).length() }; best.dir.multiplyScalar(1); }
    const ground = best.dir.clone().multiplyScalar(best.fl), pe = pm.elements, up = new T.Vector3(pe[4], pe[5], pe[6]).normalize();      // up = the PAD's up: the pad ground is its tangent plane, so the Burger House slab is parallel to it (no tilt gap across the footprint)
    const padPos = new T.Vector3().setFromMatrixPosition(pm);
    const fwd = padPos.clone().sub(ground); fwd.addScaledVector(up, -fwd.dot(up)); if (fwd.lengthSq() < 1e-12) fwd.set(1, 0, 0).addScaledVector(up, -up.x); fwd.normalize();
    const xA = new T.Vector3().crossVectors(up, fwd).normalize();
    burger.matrix.makeBasis(xA, up, fwd).setPosition(ground); burger.matrix.multiply(_sc.makeScale(KS, KS, KS));
    seatAndRegister('burger', burger.matrix, world.burgerHouse && world.burgerHouse.floors, 0.015 * KS);
    burger.node.matrix.copy(burger.matrix); burger.node.matrixWorldNeedsUpdate = true;
    const bh = world.burgerHouse;
    bh.pos.set(0, 0, 0).applyMatrix4(burger.matrix); bh.windowPos.set(BH.WINDOW_POS[0], FY, BH.WINDOW_POS[1]).applyMatrix4(burger.matrix); bh.radius = 5.5 * KS;
    bh.matrix.copy(burger.matrix); bh.unit = KS;
    burger.clerk.pos.set(BH.CLERK[0], FY, BH.CLERK[1]).applyMatrix4(burger.matrix);
  }

  // POKEMANS CVS (Q14): one per lush/rocky planet at the site ship.js registered as a flat pad (slot 2); front windows face the first outpost's pad
  function ensureCvs() {
    if (cvs || !cvsSite || !world.node || String(world.node.id) !== cvsSite.id || !A) return;
    const cg = A.cvsGeoms();
    const node = new T.Group(); node.name = 'pokemans-cvs'; node.matrixAutoUpdate = false;
    const body = new T.Mesh(cg.body, A.matBody), emi = new T.Mesh(cg.emi, A.matEmi), sign = new T.Mesh(A.cGeo, A.cMat), roof = new T.Mesh(cg.roof, A.matRoofC);
    [body, emi, sign, roof].forEach((m) => { m.frustumCulled = false; node.add(m); });
    group.add(node); hookRide(node);
    cvs = { node, matrix: new T.Matrix4() };
    world.cvs = { id: world.node.id + '-cvs', name: 'POKEMANS CVS', pos: new T.Vector3(), reviveWin: new T.Vector3(), healWin: new T.Vector3(), radius: 3.0 * KS, matrix: new T.Matrix4(), unit: KS, floors: cg.floors, walls: boxV(T, cg.walls), tris: cg.tris + 12 };
  }
  function layoutCvs() {
    if (!cvs || !cvsSite) return;
    const R = ps.radius || 1, dir = cvsSite.dir, fl = ps.floorLocal(dir.x, dir.y, dir.z); if (!isFinite(fl)) return;
    const ground = dir.clone().multiplyScalar(fl), up = dir.clone();
    const target = sites[0] ? new T.Vector3().setFromMatrixPosition(sites[0].pad) : new T.Vector3(1, 0, 0);
    const fwd = target.sub(ground); fwd.addScaledVector(up, -fwd.dot(up)); if (fwd.lengthSq() < 1e-12) fwd.set(1, 0, 0).addScaledVector(up, -up.x); fwd.normalize();
    const xA = new T.Vector3().crossVectors(up, fwd).normalize();
    cvs.matrix.makeBasis(xA, up, fwd).setPosition(ground); cvs.matrix.multiply(_sc.makeScale(KS, KS, KS));
    seatAndRegister('cvs', cvs.matrix, world.cvs && world.cvs.floors, 0.015 * KS);
    cvs.node.matrix.copy(cvs.matrix); cvs.node.matrixWorldNeedsUpdate = true;
    const w = world.cvs;
    w.pos.set(0, 0, 0).applyMatrix4(cvs.matrix); w.reviveWin.set(-CVS_WX, FY, 5.4).applyMatrix4(cvs.matrix); w.healWin.set(CVS_WX, FY, 5.4).applyMatrix4(cvs.matrix);
    w.matrix.copy(cvs.matrix); w.unit = KS; w.radius = 3.0 * KS;
  }
  function disposeCvs() { if (ps && ps.floorDrop) ps.floorDrop('cvs'); if (cvs) { group.remove(cvs.node); cvs = null; } world.cvs = null; world.nearCvs = null; }
  // dir: unit planet-local Vector3 | null; id: the planet node id it belongs to (a stale site from the previous planet is ignored)
  world.setCvsSite = function (dir, id) {
    disposeCvs();
    cvsSite = dir ? { dir: dir.clone().normalize(), id: String(id) } : null;
    if (world.node && cvsSite) { ensureCvs(); layoutCvs(); group.updateMatrixWorld(true); }
  };

  function layoutShards(frames) {
    const R = ps.radius || 1, n = SHARDS_PER_PLANET, sd = hashStr(String(world.node && world.node.id)) + 4242, r = rngOf(sd);
    const info = world.shards;
    for (let i = 0; i < n; i++) {
      const f = frames[i % frames.length] || frames[0]; if (!f) break;
      const pm = f.m.elements, cx = pm[12], cy = pm[13], cz = pm[14], ux = pm[0], uy = pm[1], uz = pm[2], vx = pm[8], vy = pm[9], vz = pm[10];
      let placed = null;
      for (let tr = 0; tr < 8 && !placed; tr++) {
        const a = r() * 6.2832, rad = (9 + r() * 24) * L, c = Math.cos(a) * rad, s = Math.sin(a) * rad;
        const px = cx + ux * c + vx * s, py = cy + uy * c + vy * s, pz = cz + uz * c + vz * s, pl = Math.hypot(px, py, pz);
        const dx = px / pl, dy = py / pl, dz = pz / pl;
        if (ps.landLocal && !ps.landLocal(dx * R, dy * R, dz * R)) continue;
        const fl = ps.floorLocal(dx, dy, dz);
        placed = new T.Vector3(dx * fl, dy * fl, dz * fl);
      }
      if (!placed) { placed = new T.Vector3(cx, cy, cz); const q = placed.length() || 1; placed.multiplyScalar((ps.floorLocal(cx / q, cy / q, cz / q)) / q); }
      const sh = info[i];
      if (sh) sh.pos.copy(placed);
    }
  }

  // ── resources ──
  function isGas() {
    try { if (ps.isGas === true) return true; if (ps.info && ps.info().gas) return true; const u = world.node && world.node.mesh && world.node.mesh.material.uniforms; if (u && u.uBiome && u.uBiome.value > 0.5) return true; } catch (e) { /* ignore */ }
    return false;
  }
  function lookName() {
    try { let l = ps.lookOf ? ps.lookOf(world.node) : (ps.info ? ps.info().look : 0); if (typeof l === 'number') l = ['rocky', 'lush', 'icy'][l] || 'rocky'; return l || 'rocky'; } catch (e) { return 'rocky'; }
  }
  function planetFlavor() { const n = world.node || {}; return String(n.name || n.title || n.label || n.id || 'planet'); }
  function buildResources() {
    disposeResources();
    const id0 = world.node ? world.node.id : 'p', gas = isGas(), look = lookName(), second = look === 'lush' ? 'plant' : look === 'icy' ? 'ice' : 'ore';
    world.resGas = gas; world.resources = [];
    for (let i = 0; i < RESOURCES_PER_PLANET; i++) {
      const id = id0 + '-rs' + i, r = rngOf(hashStr(id) ^ 0x5eed), kind = gas ? 'spore' : (r() < 0.4 ? 'crystal' : second);
      const nMax = 3 + Math.floor(r() * 6), st = rstate.get(id), rec = { id, kind, pos: new T.Vector3(), n: nMax, nMax, taken: false, at: 0, dead: false, spin: r() * 6.2832, slot: 0 };
      if (st) { rec.n = st.n; rec.at = st.at || 0; rec.taken = rec.n <= 0; }
      world.resources.push(rec);
    }
    const cnt = {};
    world.resources.forEach((q) => { q.slot = cnt[q.kind] = (cnt[q.kind] || 0) + 1; q.slot--; });
    for (const k in cnt) {
      const m = new T.InstancedMesh(resGeos[k], resMat, cnt[k]); m.frustumCulled = false; m.name = 'res-' + k; group.add(m); resMeshes[k] = m;
    }
  }
  function disposeResources() { for (const k in resMeshes) { group.remove(resMeshes[k]); resMeshes[k].dispose(); } resMeshes = {}; world.resources = []; }
  function layoutResources(frames) {
    const R = ps.radius || 1, gas = world.resGas, fc = frames.map((f) => new T.Vector3(f.m.elements[12], f.m.elements[13], f.m.elements[14]));
    const fl = (d) => ps.floorLocal(d.x, d.y, d.z), dir = new T.Vector3(), t1 = new T.Vector3(), t2 = new T.Vector3();
    world.resources.forEach((rec, i) => {
      const r = rngOf(hashStr(rec.id) ^ 0x1a7d);
      let ok = false;
      for (let tr = 0; tr < 30 && !ok; tr++) {
        if (!gas && fc.length && (i % 3 !== 2) && tr < 20) {                 // 2/3 near a pad (14..124 L out), the rest anywhere
          const c = fc[(i + tr) % fc.length], up = _up.copy(c).normalize();
          t1.set(up.y, -up.x, 0); if (t1.lengthSq() < 1e-4) t1.set(0, up.z, -up.y); t1.normalize(); t2.crossVectors(up, t1);
          const a = r() * 6.2832, rad = (14 + r() * 110) * L;
          dir.copy(c).addScaledVector(t1, Math.cos(a) * rad).addScaledVector(t2, Math.sin(a) * rad).normalize();
        } else { const u = r() * 2 - 1, a = r() * 6.2832, s = Math.sqrt(1 - u * u); dir.set(s * Math.cos(a), u, s * Math.sin(a)); }
        if (!gas && ps.landLocal && !ps.landLocal(dir.x * R, dir.y * R, dir.z * R)) continue;
        const f = fl(dir); rec.pos.copy(dir).multiplyScalar(f + (gas ? (2 + r() * 7) * L : 0));
        if (!gas && fc.some((c) => c.distanceTo(rec.pos) < 12 * L)) continue;
        ok = true;
      }
      rec.dead = !ok;
    });
  }
  function resExpire(now) {
    for (const rec of world.resources) if (rec.taken && rec.at && now - rec.at > RESPAWN_MS) { rec.taken = false; rec.n = rec.nMax; rec.at = 0; rstate.delete(rec.id); }
  }
  world.harvest = function (id) {
    const rec = world.resources.find((q) => q.id === id);
    if (!rec || rec.taken || rec.dead) return null;
    const r = rngOf(hashStr(id) ^ (rec.n * 7919)), n = 1 + Math.floor(r() * 3);
    rec.n -= 1;
    if (rec.n <= 0) { rec.n = 0; rec.taken = true; rec.at = Date.now(); }
    rstate.set(id, { n: rec.n, at: rec.at });
    const item = resourceItem(rec.kind, planetFlavor());
    return { id: item.id, item, n };
  };
  world.markHarvested = function (ids) {
    const now = Date.now();
    if (Array.isArray(ids)) ids.forEach((id) => rstate.set(id, { n: 0, at: now }));
    else if (ids) for (const id in ids) { const v = ids[id]; rstate.set(id, typeof v === 'number' ? { n: 0, at: v } : { n: v.n | 0, at: v.at || 0 }); }
    world.resources.forEach((q) => { const st = rstate.get(q.id); if (st) { q.n = st.n; q.at = st.at; q.taken = st.n <= 0; } });
    resExpire(now);
  };
  world.resourceState = function () { const o = {}; rstate.forEach((v, k) => { o[k] = { n: v.n, at: v.at }; }); return o; };
  world.nearResource = function (p, radius) {
    let best = null, bd = radius * radius;
    for (const q of world.resources) { if (q.taken || q.dead) continue; const d = p.distanceToSquared(q.pos); if (d < bd) { bd = d; best = q; } }
    return best;
  };
  const RES_COL = { crystal: 0x5CE8FF, plant: 0x9CFF7A, ore: 0xFFB030, ice: 0xBEEFFF, spore: 0xE080FF };
  world.scanTargets = function () {
    const out = [];
    for (const q of world.resources) if (!q.taken && !q.dead) out.push({ type: 'resource', id: q.id, kind: q.kind, name: resourceItem(q.kind, planetFlavor()).name, pos: q.pos, color: RES_COL[q.kind] });
    for (const s of world.shards) if (!s.taken) out.push({ type: 'shard', id: s.id, kind: 'shard', name: 'Shard', pos: s.pos, color: 0x5CE8FF });
    for (const s of world.stores) out.push({ type: 'store', id: s.id, kind: 'store', name: s.name, pos: s.pos, color: 0xFFD84A });
    return out;
  };
  let scanV = 0;
  world.setScan = function (v) { scanV = Math.max(0, Math.min(1, v || 0)); if (resMat) resMat.uniforms.uScan.value = scanV; };

  let lastKey = '';
  function frameKey(frames) { return frames.map((f) => f.key.toFixed(3)).join('|') + '@' + (ps.radius || 0).toFixed(3); }

  function buildBurger(site0) {
    const bg = A.burgerGeoms();
    world.burgerTris = bg.tris + 6;
    const node = new T.Group(); node.name = 'burger-house'; node.matrixAutoUpdate = false;
    const body = new T.Mesh(bg.body, A.matBody), emi = new T.Mesh(bg.emi, A.matEmi), sign = new T.Mesh(A.bGeo, A.bMat), roof = new T.Mesh(bg.roof, A.matRoofB);
    [body, emi, sign, roof].forEach((m) => { m.frustumCulled = false; node.add(m); });
    const lex = hashStr((world.node ? world.node.id : 'p') + '-lex');
    const humans = new T.Group(); node.add(humans);
    const clerk = makeNpc(T, humans, { id: (world.node ? world.node.id : 'p') + '-burger-clerk', color: ROLE_COLOR.fries, role: 'fries', lex, known: world.known, x: BH.CLERK[0], z: BH.CLERK[1], yaw: -2.4, name: lingo.name(hashStr('fries' + lex)) });
    clerk.say = (ctx, item) => lingo.line(clerk, ctx || 'fries');
    clerk.state.face = 0; clerk.yaw = -2.4;
    group.add(node);
    burger = { node, meshes: [body, emi, sign, roof], matrix: new T.Matrix4(), clerk, humans };
    world.burgerHouse = {
      id: (world.node ? world.node.id : 'p') + '-burger', name: 'BURGER HOUSE', pos: new T.Vector3(), windowPos: new T.Vector3(), radius: 5.5 * KS, matrix: new T.Matrix4(), unit: KS,
      clerk: { name: clerk.name, seed: lex, role: 'fries', known: world.known, human: clerk.human, npc: clerk, say: clerk.say, lines: [clerk.say('fries'), clerk.say('greeting'), clerk.say('fries')] },
      menu: [FRIES], floors: bg.floors, walls: boxV(T, bg.walls), lex,
    };
  }

  function build() {
    ensureShared();
    const frames = padFrames();
    lastKey = frameKey(frames);
    // stores (data persists across relayouts; only matrices / positions refresh)
    if (!sites.length || sites.length !== frames.length) {
      disposeSites();
      const wpn = weapons;
      frames.forEach((f, i) => {
        const seed = hashStr(f.id), r = rngOf(seed), lex = hashStr((world.node ? world.node.id : 'p') + '-lex');
        const node = new T.Group(); node.name = 'store-site'; node.matrixAutoUpdate = false; group.add(node);
        const crowd = createCrowd(T, node, { id: f.id, lex, known: world.known, unit: KS, hs: 1, dims: PD, frame: new T.Matrix4(), guard: (hashStr(f.id + ':guard') % 100) < 50 });
        const wlist = wpn && wpn.weaponSetFor ? wpn.weaponSetFor(f.id, 4) : [];
        wlist.forEach((w) => { if (w.price == null) w.price = PRICE[w.cls] || 200; });
        const shield = [1, 2, 3].map((tr) => ({ id: 'shield' + tr, tier: tr, name: 'Shield Cell ' + ['I', 'II', 'III'][tr - 1], maxShield: 20, price: [150, 350, 700][tr - 1] }));
        const engine = [1, 2, 3].map((tr) => ({ id: 'engine' + tr, tier: tr, name: 'Drive Tune ' + ['I', 'II', 'III'][tr - 1], speedMul: 0.1, price: [200, 450, 900][tr - 1] }));
        const snack = { id: 'snack', name: SNACKS[Math.floor(r() * SNACKS.length)], price: 50, heal: 'full' };
        const store = {
          id: f.id, name: STORE_NAME + ' ' + (f.name || ''), pos: new T.Vector3(), npcSpot: { pos: new T.Vector3(), facing: new T.Vector3(0, 0, 1) },
          counter: { pos: new T.Vector3(), radius: PD.counterR * KS },
          inventory: { weapons: wlist, upgrades: { shield, engine }, snack },
          interior: makeInterior(T, A.geoms, PD), lineIdx: 0,
        };
        fillStoreRecord(store, crowd, f.id);
        if (!shelfShared) shelfShared = { geo: roundUnitBox(T), mat: unlitMat(T, { color: 0xFFFFFF }), zero: new T.Matrix4().makeScale(0, 0, 0) };
        const shelfMesh = makeShelves(T, shelfShared, store, f.id, PD, curTones()); node.add(shelfMesh);
        const blocks = stockBlocks(A.geoms.stockRows || [], mulberry(hashStr('stock:' + f.id)), curTones()), stockMesh = new T.InstancedMesh(stockGeo, A.matBody, Math.max(1, blocks.length)), sm = new T.Matrix4(), sc4 = new T.Vector3(), sq = new T.Quaternion(), sp4 = new T.Vector3(), scol = new T.Color();
        blocks.forEach((b, bi) => { sm.compose(sp4.set(b.x, b.y, b.z), sq, sc4.set(b.sx, b.sy, b.sz)); stockMesh.setMatrixAt(bi, sm); stockMesh.setColorAt(bi, scol.set(b.hex)); });
        stockMesh.count = blocks.length; stockMesh.name = 'store-stock'; stockMesh.frustumCulled = false; stockMesh.instanceMatrix.needsUpdate = true; if (stockMesh.instanceColor) stockMesh.instanceColor.needsUpdate = true; node.add(stockMesh);
        store.stock = { rows: (A.geoms.stockRows || []).length, blocks: blocks.length, tris: blocks.length * (stockGeo.attributes.position.count / 3), colors: Array.from(new Set(blocks.map((b) => b.hex))).length };
        makeSecurity(T, store, crowd);
        crowd.frame = new T.Matrix4();           // planet-local frame of this store (layoutStore keeps it equal to site.M)
        sites.push({ pad: f.m.clone(), padR: f.radius, M: crowd.frame, store, node, crowd, shelfMesh, stockMesh, apron: null });
        world.stores.push(store);
      });
      // Burger House (first outpost only)
      if (!(mods && mods.structuresFor) || mods.structuresFor(world.node).indexOf('burger') >= 0) buildBurger(sites[0]);      // P02: planetSpec lists 'burger'; no hook = old behaviour
      if (world.stores[0]) world.stores[0].burgerHouse = world.burgerHouse;
      // shard records
      world.shards = [];
      for (let i = 0; i < SHARDS_PER_PLANET; i++) { const id = (world.node ? world.node.id : 'p') + '-sh' + i; world.shards.push({ id, pos: new T.Vector3(), taken: taken.has(id) }); }
      buildResources();
      // instanced meshes
      const n = Math.max(1, sites.length);
      bodies = new T.InstancedMesh(A.geoms.body, A.matBody, n); emis = new T.InstancedMesh(A.geoms.emi, A.matEmi, n); roofs = new T.InstancedMesh(A.geoms.roof, A.matRoof, n); signs = new T.InstancedMesh(A.signGeo, A.matSign, n); glasses = new T.InstancedMesh(A.glassGeo, A.matGlass, n);
      glasses.renderOrder = 2;
      shardMesh = new T.InstancedMesh(shardGeo, matShard, SHARDS_PER_PLANET);
      const palette = [0x5CE8FF, 0xFF5CE1, 0x8A6CFF];
      world.shards.forEach((s, i) => shardMesh.setColorAt(i, new T.Color(palette[i % 3]).multiplyScalar(1.35)));
      shardMesh.instanceColor.needsUpdate = true;
      [bodies, roofs, emis, signs, glasses, shardMesh].forEach((m) => { m.frustumCulled = false; group.add(m); });
      bodies.name = 'store-bodies'; roofs.name = 'store-roofs'; emis.name = 'store-emissive'; signs.name = 'store-signs'; glasses.name = 'store-glass'; shardMesh.name = 'shards';
      bodies.count = roofs.count = emis.count = signs.count = glasses.count = sites.length;
    }
    frames.forEach((f, i) => { sites[i].pad.copy(f.m); sites[i].padR = f.radius; layoutStore(sites[i]); });
    layoutBurger(sites[0]);
    ensureCvs(); layoutCvs();
    layoutShards(frames);
    layoutResources(frames);
    for (let i = 0; i < sites.length; i++) {
      bodies.setMatrixAt(i, sites[i].M); roofs.setMatrixAt(i, sites[i].M); emis.setMatrixAt(i, sites[i].M); signs.setMatrixAt(i, sites[i].M); glasses.setMatrixAt(i, sites[i].M);
    }
    bodies.instanceMatrix.needsUpdate = roofs.instanceMatrix.needsUpdate = emis.instanceMatrix.needsUpdate = signs.instanceMatrix.needsUpdate = glasses.instanceMatrix.needsUpdate = true;
    hookRide(group);
    group.updateMatrixWorld(true);
  }

  // 2026-11-11: pads are (re)built after the structures can already be laid out (outposts reseed, site pads arrive from ship.js, a pad grows over a new footprint). ps calls this
  // after every pad rebuild so each slab is re-seated on the FINAL pad plane: one ground, never a slab seated on a hill that a later pad flattened.
  // F1 audit: where the Burger House ended up relative to the pad and the first 7/11 (pad frame, L): distance pad centre -> Burger, store door -> Burger door (straight), `along` (>0 = pad side of the
  // store front; the village keep-out is along <= 14 L past it), and whether the door-to-door line stays out of the store body (|x| < HW, |z| < HD in store-local metres).
  world.burgerPlan = function () {
    const st = sites[0], bh = world.burgerHouse; if (!st || !bh || !burger) return null;
    const inv = new T.Matrix4().copy(st.pad).invert(), invS = new T.Matrix4().copy(st.M).invert();
    const pb = new T.Vector3().copy(bh.pos).applyMatrix4(inv), ds = new T.Vector3(0, FY, PD.HD).applyMatrix4(st.M), dsP = ds.clone().applyMatrix4(inv);
    const bd = new T.Vector3(BH.DOOR_X, FY, BH.WZ).applyMatrix4(burger.matrix), a = ds.clone().applyMatrix4(invS), b = bd.clone().applyMatrix4(invS), q = new T.Vector3();
    let clear = true; for (let i = 1; i <= 64; i++) { q.lerpVectors(a, b, i / 64); if (Math.abs(q.x) < PD.HW && Math.abs(q.z) < PD.HD - 0.01) { clear = false; break; } }
    return { padDistL: Math.hypot(pb.x, pb.z) / L, doorDistL: ds.distanceTo(bd) / L, alongL: (pb.z - dsP.z) / L, padFrameZL: pb.z / L, lineClear: clear, plaza: true };
  };

  function relayoutGround() {
    if (!world.node || !sites.length) return;
    sites.forEach((st) => layoutStore(st));
    if (burger) layoutBurger(sites[0]);
    layoutCvs();
    if (bodies) {
      for (let i = 0; i < sites.length; i++) { bodies.setMatrixAt(i, sites[i].M); roofs.setMatrixAt(i, sites[i].M); emis.setMatrixAt(i, sites[i].M); signs.setMatrixAt(i, sites[i].M); glasses.setMatrixAt(i, sites[i].M); }
      bodies.instanceMatrix.needsUpdate = roofs.instanceMatrix.needsUpdate = emis.instanceMatrix.needsUpdate = signs.instanceMatrix.needsUpdate = glasses.instanceMatrix.needsUpdate = true;
    }
    group.updateMatrixWorld(true);
  }
  world.relayoutGround = relayoutGround;

  function disposeSites() {
    sites.forEach((s) => { s.crowd.dispose(); if (s.shelfMesh) s.shelfMesh.dispose(); if (s.stockMesh) s.stockMesh.dispose(); if (s.apron) s.apron.geometry.dispose(); group.remove(s.node); });
    world.cart = []; world.heat = 0; world.heatStore = null;
    if (burger) { if (burger.clerk.human) { try { burger.clerk.human.dispose(); } catch (e) { /* ignore */ } } group.remove(burger.node); burger = null; }
    world.burgerHouse = null; disposeCvs();
    sites = []; world.stores = [];
    [bodies, roofs, emis, signs, glasses, shardMesh].forEach((m) => { if (m) { group.remove(m); m.dispose(); } });
    bodies = roofs = emis = signs = glasses = shardMesh = null;
    disposeResources();
  }

  world.attach = function (node) {
    world.detach(); world.node = node; taken = new Set(); rstate.clear(); rethemeAssets(matSpec(node)); build();
    return world;
  };
  world.detach = function () { if (ps && ps.floorClear) ps.floorClear(); disposeSites(); world.shards = []; world.node = null; world.nearStore = world.nearBurger = world.nearCvs = world.nearNpc = null; lastKey = ''; };
  world.markTaken = function (ids) { (ids || []).forEach((id) => taken.add(id)); world.shards.forEach((s) => { if (taken.has(s.id)) s.taken = true; }); };
  world.takeShard = function (id) {
    const s = world.shards.find((q) => q.id === id);
    if (!s || s.taken) return null;
    s.taken = true; taken.add(id); return s;
  };
  world.setKnown = function (set) {
    world.known = set || new Set();
    sites.forEach((s) => { s.crowd.setKnown(world.known); s.store.clerk.known = world.known; });
    if (burger) { burger.clerk.known = world.known; world.burgerHouse.clerk.known = world.known; }
  };
  function findNpc(id) {
    for (const s of sites) {
      if (s.store.id === id) return { npc: s.crowd.clerk, store: s.store };
      const n = s.crowd.npcs.find((q) => q.id === id || q.name === id); if (n) return { npc: n, store: s.store };
    }
    if (world.burgerHouse && (id === 'burger' || id === world.burgerHouse.id || id === burger.clerk.id || id === burger.clerk.name)) return { npc: burger.clerk, store: null };
    return null;
  }
  world.npcSay = function (id, ctx) { const f = findNpc(id); if (!f) return ''; f.npc.known = world.known; return f.npc.say(ctx); };
  // rev 26: moods + seeded branching conversations. Mood is -2..2, seeded per NPC, drifts via npcMood; nothing persists here (ship.js keeps its own map).
  const _moods = new Map();
  world.npcMood = function (id, delta) {
    const f = findNpc(id); if (!f) return 0;
    const n = f.npc; if (_moods.has(n.id) === false) _moods.set(n.id, Math.floor(mulberry(hashStr('mood:' + n.id))() * 5) - 2);
    if (delta) _moods.set(n.id, Math.max(-2, Math.min(2, _moods.get(n.id) + Math.round(delta))));
    n.mood = _moods.get(n.id); return n.mood;
  };
  world.converse = function (id, state) {
    const f = findNpc(id); if (!f) return null;
    const n = f.npc; n.known = world.known; state = state || {}; world.npcMood(id, 0);
    if (state.mood == null) state.mood = n.mood;
    if (n.role === 'dealer' && !state.item && n.menu && n.menu.length) state.item = n.menu[hashStr(n.id + (state.steps | 0)) % n.menu.length];
    return lingo.converse(n, state);
  };
  const lineRng = mulberry(0x11AE);      // seeded (no Math.random in game code)
  const CYCLE = ['greeting', 'pitch', 'cashier', 'gossip'];
  world.npcLine = function (id) {
    const f = findNpc(id); if (!f) return '';
    const n = f.npc; n.known = world.known;
    let ctx = n.role === 'fries' ? 'fries' : n.role === 'dealer' ? 'dealer' : n.role === 'cashier' ? CYCLE[(f.store ? f.store.lineIdx++ : 0) % CYCLE.length] : ['shopper', 'gossip', 'warning', 'lore'][(n._cyc = (n._cyc | 0) + 1) % 4];
    if (n.patrol && n.isGuard) ctx = f.store && f.store.security && f.store.security.state === 'chase' ? 'copchase' : world.heat >= 1 ? 'copwarn' : 'warning';
    else if (n.role === 'cashier' && world.cart.length && lineRng() < 0.6) ctx = 'cart';
    else if (n.role !== 'cashier' && n.role !== 'dealer' && n.role !== 'fries' && world.heat > 0 && lineRng() < 0.5) ctx = 'shoplift';
    if (ctx === 'pitch' && f.store) return n.say('pitch', f.store.menu[Math.floor(lineRng() * f.store.menu.length)]);
    if (ctx === 'dealer' && n.menu) return n.say('dealer', n.menu[Math.floor(lineRng() * n.menu.length)]);
    return n.say(ctx);
  };

  // ── rev 27: shelves, shoplifting heat, cart, checkout ──
  const siteOf = (storeId) => sites.find((q) => q.store.id === storeId) || null;
  const priceOf = (it) => (it && it.price) || 0;
  function showSlot(sh, k, on) {
    const s = siteOf(sh.storeId); if (!s) return;
    s.shelfMesh.setMatrixAt(sh._base + k, on ? sh._slots[k] : shelfShared.zero); s.shelfMesh.instanceMatrix.needsUpdate = true;
  }
  // nearest shelf with stock within r (planet-local units) of the planet-local point p
  world.nearShelf = function (p, r) {
    let best = null, bd = r * r;
    if (!p) return null;
    for (const s of sites) for (const sh of s.store.shelves || []) { if (sh.taken || sh.n <= 0) continue; const d2 = p.distanceToSquared(sh.world); if (d2 < bd) { bd = d2; best = sh; } }
    return best;
  };
  world.grabShelf = function (id) {
    let sh = null, site = null;
    for (const s of sites) { sh = (s.store.shelves || []).find((q) => q.id === id); if (sh) { site = s; break; } }
    if (!sh || sh.taken || sh.n <= 0) return null;
    sh.n--; showSlot(sh, sh.n, false); if (sh.n <= 0) sh.taken = true;
    world.cart.push({ item: sh.item, shelfId: sh.id, storeId: sh.storeId });
    const sec = site.store.security;
    if (sec && sec.cop && world._pl && sec.sees(world._pl)) { world.heat = Math.min(3, Math.floor(world.heat + 0.25) + 1); world.heatStore = sh.storeId; secUpdate(site, 0); }
    return sh.item;
  };
  // A6: what is on the planet 7/11's shelves: the grabbable racks (id, item, n) + the instanced stock rows (rows, blocks, colours). Mirrors ship.js dbg.shelfState (station deck) so a test reads either.
  world.shelfState = function () {
    const shelves = [], stock = [];
    for (const s of sites) { (s.store.shelves || []).forEach((sh) => shelves.push({ id: sh.id, id2: sh.item && sh.item.id, name: sh.item && sh.item.name, n: sh.n, nMax: sh.nMax, price: sh.item && sh.item.price })); if (s.store.stock) stock.push(Object.assign({ store: s.store.id }, s.store.stock)); }
    return { shelves, stock, cart: world.cart.length, total: world.cartTotal() };
  };
  world.cartTotal = function () { return world.cart.reduce((a, c) => a + priceOf(c.item), 0); };
  world.checkout = function () {
    const total = world.cartTotal(); world.lastCheckout = world.cart.map((c) => c.item);
    world.cart = []; world.heat = 0; world.heatStore = null;
    for (const s of sites) { const sec = s.store.security; if (sec && sec.cop) { sec.state = 'patrol'; s.crowd.chase = null; } }
    return total;
  };
  function bust(site) {
    const sec = site.store.security, items = world.cart.map((c) => c.item), total = world.cartTotal();
    for (const c of world.cart) { const s2 = siteOf(c.storeId), sh = s2 && s2.store.shelves.find((q) => q.id === c.shelfId); if (sh && sh.n < sh.nMax) { showSlot(sh, sh.n, true); sh.n++; sh.taken = false; } }
    world.cart = []; world.heat = 0; world.heatStore = null; site.crowd.chase = null; sec.state = 'busted'; sec._bust = 4;
    const line = sec.cop.say('copbusted'); sec.line = line;
    if (world.onBusted) { try { world.onBusted({ store: site.store, items, total, fine: Math.max(25, Math.round(total * 1.5)), line }); } catch (e) { console.error(e); } }
  }
  function secUpdate(site, dt) {
    const sec = site.store.security; if (!sec || !sec.cop) return;
    const pl = world._pl, prev = sec.state;
    sec.seen = pl ? sec.sees(pl) : false;
    if (sec.cop.eye) sec.cop.eye.visible = sec.seen;
    if (sec.state === 'busted') { sec._bust -= dt; if (sec._bust <= 0) sec.state = 'patrol'; return; }
    const mine = world.heatStore === site.store.id;
    if (world.heat >= 3 && mine) { bust(site); return; }
    if (world.heat >= 2 && mine && pl) {
      sec.state = 'chase'; const tl = site.store.interior.toStore(pl, _v);
      site.crowd.chase = { x: tl.x, z: tl.z };
      if (Math.hypot(tl.x - sec.cop.lx, tl.z - sec.cop.lz) < 1.5) { world.heat = 3; bust(site); return; }
    } else { site.crowd.chase = null; sec.state = world.heat >= 1 && mine ? 'warn' : 'patrol'; }
    if (sec.state !== prev && (sec.state === 'warn' || sec.state === 'chase')) {
      const line = sec.cop.say(sec.state === 'chase' ? 'copchase' : 'copwarn'); sec.line = line;
      if (world.onCopSay) { try { world.onCopSay({ store: site.store, cop: sec.cop, state: sec.state, line }); } catch (e) { console.error(e); } }
    }
  }

  // 2026-11-25 world interactions beyond the counters: Burger House seats. ship.js footTarget/footAct call world.interactNear(feetPlanetLocal).use(); the prompt string is .label ('F · VERB', the
  // shop's shape). Sitting is a pose freeze owned by ship-foot.js (SEAT); while seated the answer is F · STAND (any move key also stands you up).
  const _seatIA = new Map(), _stand = { kind: 'stand', label: 'F · STAND', use() { SEAT.leave = true; } };
  world.interactNear = function (p) {
    if (SEAT.on) return _stand;
    if (!burger || !p) return null;
    const q = _v.copy(p).applyMatrix4(_m.copy(burger.matrix).invert());
    if (Math.abs(q.x) > BH.WX + 1.5 || Math.abs(q.z) > BH.WZ + 1.5 || q.y < -1 || q.y > 3) return null;      // inside / at the walls of the house
    let best = null, bd = 1.5 * 1.5;      // metres, to the seat centre
    for (const s2 of BH.SEATS) { const dx = q.x - s2.p[0], dz = q.z - s2.p[2], d2 = dx * dx + dz * dz; if (d2 < bd) { bd = d2; best = s2; } }
    if (!best) return null;
    let ia = _seatIA.get(best);
    if (!ia) { const seat = best; ia = { kind: 'sit', label: 'F · SIT', seat, use() { const M = burger && burger.matrix; if (!M) return; const pos = new T.Vector3(seat.p[0], seat.p[1], seat.p[2]).applyMatrix4(M), face = new T.Vector3(seat.f[0], seat.f[1], seat.f[2]).transformDirection(M); SEAT.req = { pos: [pos.x, pos.y, pos.z], face: [face.x, face.y, face.z] }; } }; _seatIA.set(best, ia); }
    return ia;
  };

  // B-A13 cutaway roofs. Head = pl + 1.3 KS along the local up (planet-local). 7/11: the instanced roof shader undoes each site matrix itself, the CPU only needs "inside any site" to drive the one shared fade;
  // Burger House / CVS are single nodes, so the head is brought into their local metres here. Exact footprint = interior half extents, head below the roof underside.
  const _hd = new T.Vector3(), _hl = new T.Vector3(), _im = new T.Matrix4();
  function inFoot(M, hx, hz, yMax, hd) { _hl.copy(hd).applyMatrix4(_im.copy(M).invert()); return Math.abs(_hl.x) < hx && Math.abs(_hl.z) < hz && _hl.y < yMax; }
  function stepRoofs(dt, pl) {
    if (!A) return;
    if (!pl) { roofStep(A.matRoof, dt, 0, -1e9, 0, false); roofStep(A.matRoofB, dt, 0, -1e9, 0, false); roofStep(A.matRoofC, dt, 0, -1e9, 0, false); return; }
    _hd.copy(pl); if (pl.lengthSq() > 1e-9) _hd.addScaledVector(_up.copy(pl).normalize(), 1.3 * KS);
    let ins = false; for (const s of sites) if (inFoot(s.M, PD.HW, PD.HD, PD.H + 0.2, _hd)) { ins = true; break; }
    roofStep(A.matRoof, dt, _hd.x, _hd.y, _hd.z, ins);
    if (burger) { const l = _hl.copy(_hd).applyMatrix4(_im.copy(burger.matrix).invert()); roofStep(A.matRoofB, dt, l.x, l.y, l.z, inFoot(burger.matrix, BH.WX, BH.WZ, BH.H + 0.2, _hd)); } else roofStep(A.matRoofB, dt, 0, -1e9, 0, false);
    if (cvs) { const l = _hl.copy(_hd).applyMatrix4(_im.copy(cvs.matrix).invert()); roofStep(A.matRoofC, dt, l.x, l.y, l.z, inFoot(cvs.matrix, 5, 3, 3.6, _hd)); } else roofStep(A.matRoofC, dt, 0, -1e9, 0, false);
  }
  world.roofMats = () => (A ? { store: A.matRoof, burger: A.matRoofB, cvs: A.matRoofC } : null);
  world.update = function (t, dt, pl) {
    if (!world.node || !bodies) return;
    A.uniformsT.value = t;
    stepRoofs(dt, pl);
    // planet rescaled (pilot blend) or outposts re-laid: re-seat everything
    const outs = ps.outposts || [];
    let key = '';
    if (outs.length) key = outs.map((o) => o.pad.position.length().toFixed(3)).join('|') + '@' + (ps.radius || 0).toFixed(3);
    else key = lastKey;
    if (outs.length && key !== lastKey) { build(); }
    else if (!outs.length && (ps.radius || 0).toFixed(3) !== lastKey.split('@')[1]) { build(); }
    // crowds: only animate stores near the player
    const near2 = (30 * OS * L) * (30 * OS * L);
    for (const s of sites) { const act = !pl || pl.distanceToSquared(s.store.pos) < near2; s.crowd.update(dt, act); }
    if (burger) {
      const act = !pl || pl.distanceToSquared(world.burgerHouse.pos) < near2;
      burger.humans.visible = act;
      if (act) { const c = burger.clerk, g = c.human && c.human.group; if (g) { g.position.set(BH.CLERK[0], FY, BH.CLERK[1]); g.rotation.y = -2.4; g.scale.setScalar(1.75); try { c.human.update(dt, { moving: false }); } catch (e) { /* ignore */ } } }
    }
    // shards: float, spin, shrink when taken
    const sc = 0.5 * L;
    for (let i = 0; i < world.shards.length; i++) {
      const sh = world.shards[i];
      if (sh.taken) { _s.set(0, 0, 0); } else _s.set(sc * 0.55, sc, sc * 0.55);
      _up.copy(sh.pos).normalize();
      _q.setFromUnitVectors(_yAxis, _up); _q2.setFromAxisAngle(_yAxis, t * 0.9 + i * 1.3); _q.multiply(_q2);
      const lift = (0.85 + 0.12 * Math.sin(t * 1.6 + i * 2.1)) * L;
      _v.copy(sh.pos).addScaledVector(_up, lift);
      _m.compose(_v, _q, _s); shardMesh.setMatrixAt(i, _m);
    }
    shardMesh.instanceMatrix.needsUpdate = true;
    // resources: respawn, bob, shrink with remaining n
    if (world.resources.length) {
      resExpire(Date.now());
      for (const q of world.resources) {
        const m = resMeshes[q.kind]; if (!m) continue;
        if (q.taken || q.dead) _s.set(0, 0, 0); else { const sc2 = RES_SIZE[q.kind] * L * (0.6 + 0.4 * q.n / q.nMax); _s.set(sc2, sc2, sc2); }
        _up.copy(q.pos).normalize(); _q.setFromUnitVectors(_yAxis, _up); _q2.setFromAxisAngle(_yAxis, q.spin); _q.multiply(_q2);
        _v.copy(q.pos); if (q.kind === 'spore') _v.addScaledVector(_up, Math.sin(t * 1.3 + q.spin * 3) * 0.4 * L);
        _m.compose(_v, _q, _s); m.setMatrixAt(q.slot, _m);
      }
      for (const k in resMeshes) resMeshes[k].instanceMatrix.needsUpdate = true;
    }
    // shoplifting: heat decays 1 per minute; the guard watches / chases
    world._pl = pl || null;
    if (world.heat > 0) world.heat = Math.max(0, world.heat - dt / 60);
    for (const s of sites) secUpdate(s, dt);
    // proximity
    world.nearStore = null; world.nearBurger = null; world.nearCvs = null; world.nearNpc = null;
    if (pl) {
      for (const st of world.stores) if (pl.distanceTo(st.counter.pos) < st.counter.radius) { world.nearStore = st; break; }
      if (world.burgerHouse && pl.distanceTo(world.burgerHouse.windowPos) < world.burgerHouse.radius) world.nearBurger = world.burgerHouse;
      if (world.cvs) { const cr = world.cvs.radius; if (pl.distanceTo(world.cvs.reviveWin) < cr) world.nearCvs = { kind: 'revive', cvs: world.cvs }; else if (pl.distanceTo(world.cvs.healWin) < cr) world.nearCvs = { kind: 'heal', cvs: world.cvs }; }
      let bd = 3.5 * K * 3.5 * K;
      for (const s of sites) for (const n of s.crowd.npcs) { if (n.role === 'cashier') continue; const d2 = pl.distanceToSquared(n.pos); if (d2 < bd) { bd = d2; world.nearNpc = n; } }
      const pr = 1.6 * L;
      for (const sh of world.shards) if (!sh.taken && pl.distanceToSquared(_v.copy(sh.pos).addScaledVector(_up.copy(sh.pos).normalize(), 0.85 * L)) < pr * pr) { world.takeShard(sh.id); if (world.onShard) world.onShard(sh); }
    }
  };
  world.dispose = function () {
    world.detach();
    if (A) { A.dispose(); matShard.dispose(); shardGeo.dispose(); A = null; }
    if (shelfShared) { shelfShared.geo.dispose(); shelfShared.mat.dispose(); shelfShared = null; }
    if (resMat) { resMat.dispose(); for (const k in resGeos) resGeos[k].dispose(); resMat = resGeos = null; }
    if (group.parent) group.parent.remove(group);
  };
  return world;
}
// dev / smoke-test hook (node scripts build the geometry without a planet)
export const _dev = { buildStoreGeomsH, buildBurgerGeoms, buildCvsGeoms, makeSoup, PD, CD };
