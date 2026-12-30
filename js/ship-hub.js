// ship-hub.js — MOB HUB: one 3D dungeon per planet. Pure sim + one merged mesh set, no DOM.
//
//   createHub(engine, L, { planetNode, seed, parts }) -> hub
//   Units: hub-local METRES (+y up, entrance at the origin, dungeon runs +z and down to y=-12). hub.group is scaled by L (world per metre),
//   positioned at hub.anchor.pos (planet-local) and rotated so +y = hub.anchor.up. Caller parents hub.group into the planet ride group.
//     planetNode (all optional): { id|name, radius|r, biome, hubSpot(seed)->unit dir, heightLocal(dirVec)->radius }.
//   hub.anchor { dir, up, pos }           seeded land spot (planetNode.hubSpot if given, else seeded direction)
//   hub.floors [{x0,x1,z0,z1,top}]        arch apron slabs (hub metres, drawn + foot floor via ship.js flPut); skips the trench mouth
//   hub.entrance { pos, radius }          hub-local gate position (arch + green veil + 2 torches, visible from the air)
//   hub.interior { rooms:[{id,kind,box:{min,max},doors,cleared}], walls:[{min,max,door?,active}], floorAt(p)->y|null, roomAt(p), spawn, exit }
//        walls with active===false (open gates) must be ignored by collision. Gates lock while a fight is on (see update()).
//   hub.waves(roomId) -> [{ kinds, count, tier, hpMul }]   arenas: 3 waves each, escalating per arena; 'boss': [{ boss spec }, summon wave]
//   hub.spawns(roomId) -> [[x,y,z]...]    mob spawn points (around the cage)
//   hub.bossSpec  { kind:'boss', name, wave, hp:300, tier:4, scaleH:3, phases, drop:{ blueprint, coin:[100,200] } }   (feed generateBoss(THREE, name, wave, opts))
//   hub.chests [{ id, pos, opened, locked, loot:[{ id|item, n }] }]   hub.open(chestId) -> loot | null
//   2026-11-25 world2: dungeon rooms softened: two stone tones (STONE_A walls/ceiling, STONE_B floor/pillars/trims) + violet sconce light/flame (ship-look ramp), concave floor skirting + ceiling cove, quarter-round corner pillars in arenas/loot/boss,
//     round boss pillars, rounded door-frame jambs + lintel at every gate, a low rounded plinth under each chest (chest meshes lifted by PLINTH_H). Rooms, walls, floorAt, chest positions are byte-identical to before (checked); tris 13126 -> ~15.7k (budget 16k).
//   2026-12-12 B-A13 plush pass: two stone tones only (STONE_A walls above a 1.3 m wainscot + ceiling, STONE_B floor / wainscot / pillars / plinths; no per-tile jitter, checker or random moss), every room gets the R 0.5 floor skirting
//     (3 segments) and a ceiling cove, bones / skulls / cobwebs removed (clutter), ceilings are their own mesh `hub-ceiling` (ship-look roofMat, unlit) that dithers to <= 0.3 while the head is inside a room box (hub.ceilMat);
//     tris 16014 -> ~15.06k. Colliders, rooms, floorAt, chests are unchanged. Heights: corridors / loot 7.2 m = 4.1 H, arenas 8 m = 4.6 H, boss 14 m.
//   hub.update(t, dt, playerHubPos) -> null | { type:'enter'|'lock'|'unlock', room }   torch flicker, gate state, cage pulse
//   hub.state { level, cleared:{roomId:1} }   hub.setCleared(roomId)   hub.serialize() / hub.restore(o)   hub.ambience = 'hub'   hub.stats {tris, draws}
import { mobSpawnRule, MOB_KINDS } from './ship-enemies.js';
import { blueprintItem, BLUEPRINTS } from './ship-craft.js';
import { resourceItem, RESOURCE_BASE } from './ship-items.js';
import { unlitMat, roofMat, roofStep, bevelTemplate, TONES, mixHex } from './ship-look.js';

function mulberry(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

const ARCH = 1.65, ARCH_Y = 0.6, ARCH_OPEN_H = 6.9 * ARCH_Y, ARCH_ACCENT = 0x6FE08C;   // 2026-11-25: arch span 4.2 x 1.65 = 6.9 m = 4 H, height top 8.7 x 0.7 = 6.1 m = 3.5 H (1 H = 1.75 m); horizontal scale ARCH, vertical ARCH_Y. (was 0.5 = 2.5 H.)
const DEPTH = 12, TILE = 1.5, FLOOR_T = 1.5, CEIL_T = 2.2, WALL_T = 1.5, GW = 2, PLINTH_H = 0.16;          // dungeon floor y = -DEPTH; gate/corridor half width GW; tile edge
// z-chain of rooms (x half-width hw, height h). kind: corridor | arena | loot | boss
const LAYOUT = [
  { id: 'start', kind: 'corridor', z0: 24, z1: 36, hw: GW, h: 7.2 },
  { id: 'c1', kind: 'corridor', z0: 36, z1: 42, hw: GW, h: 7.2 },
  { id: 'arena1', kind: 'arena', z0: 42, z1: 62, hw: 10, h: 8 },
  { id: 'c2', kind: 'corridor', z0: 62, z1: 68, hw: GW, h: 7.2 },
  { id: 'arena2', kind: 'arena', z0: 68, z1: 88, hw: 10, h: 8 },
  { id: 'c3', kind: 'corridor', z0: 88, z1: 94, hw: GW, h: 7.2 },
  { id: 'loot', kind: 'loot', z0: 94, z1: 106, hw: 6, h: 7.2 },
  { id: 'c4', kind: 'corridor', z0: 106, z1: 112, hw: GW, h: 7.2 },
  { id: 'arena3', kind: 'arena', z0: 112, z1: 132, hw: 10, h: 8 },
  { id: 'c5', kind: 'corridor', z0: 132, z1: 138, hw: GW, h: 7.2 },
  { id: 'boss', kind: 'boss', z0: 138, z1: 172, hw: 16, h: 14 },
];
const GATED = { arena1: 1, arena2: 1, arena3: 1, boss: 1 };
// 2026-11-27 (world3): corridor + loot ceilings 7.2 m = 4.1 H (were 4 / 5 m = 2.3 / 2.9 H); arenas 8 m (4.6 H) and boss 14 m unchanged; gate gaps stay 4 m (2.3 H).
const BOSS_PHASES = [{ at: 1, move: 'slam' }, { at: 0.5, move: 'summon', n: 3 }, { at: 0.25, move: 'charge' }];
const BIOMES = ['rocky', 'lush', 'icy', 'exotic'];

export const HUB_ARCH_DOOR_H_M = 6.9 * 0.6, HUB_GATE_H_M = 4;      // door heights (m) for the node door clause: arch opening, room gate gap (hub-local metres, 1 H = 1.75 m)
export function createHub(engine, L, opts) {
  opts = opts || {};
  const T = engine.THREE;
  L = L > 0 ? L : 1;
  const pn = opts.planetNode || {};
  const seedKey = (opts.seed != null ? opts.seed : pn.id || pn.name || 'hub');
  const seed = typeof seedKey === 'number' ? seedKey | 0 : hashStr(seedKey);
  const rng = mulberry(seed ^ 0x48554221);
  const biome = BIOMES.includes(pn.biome) ? pn.biome : BIOMES[seed % 4];
  const planetName = String(pn.name || pn.id || seedKey);

  // ── anchor: seeded land spot (planet-local) ──
  let dir;
  if (typeof pn.hubSpot === 'function') { const d = pn.hubSpot(seed); dir = new T.Vector3(d.x, d.y, d.z).normalize(); }
  else { const a = rng() * Math.PI * 2, y = rng() * 1.2 - 0.6; dir = new T.Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)); }
  let rad = pn.radius || pn.r || 1;
  if (typeof pn.heightLocal === 'function') { const h = pn.heightLocal(dir); if (h > 0) rad = h; }
  const anchor = { dir, up: dir.clone(), pos: dir.clone().multiplyScalar(rad) };

  const group = new T.Group(); group.name = 'ship-hub';
  group.position.copy(anchor.pos); group.scale.setScalar(L);
  group.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), anchor.up);

  // ── lights (baked into vertex colours; no real lights) ──
  const lights = [], SCONCE = mixHex(TONES.mid, 0xFFFFFF, 0.4), WARM = [((SCONCE >> 16) & 255) / 255 * 1.05, ((SCONCE >> 8) & 255) / 255 * 0.85, (SCONCE & 255) / 255 * 1.05], GREEN = [0.25, 1.0, 0.45];      // world2: the sconce light + flame are violet (ship-look ramp), not orange
  const addLight = (x, y, z, c, r, k) => lights.push({ x, y, z, c, r, k });
  function lightAt(x, y, z) {
    let R = 0.15, G = 0.13, B = 0.2;
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i], dx = x - l.x, dy = y - l.y, dz = z - l.z, q = (dx * dx + dy * dy + dz * dz) / (l.r * l.r), f = l.k / (1 + q * 1.6) / (1 + q * q);
      R += l.c[0] * f; G += l.c[1] * f; B += l.c[2] * f;
    }
    return [Math.min(R, 1.6), Math.min(G, 1.6), Math.min(B, 1.6)];
  }

  // ── room table ──
  const rooms = LAYOUT.map((r) => {
    const o = { id: r.id, kind: r.kind, box: { min: [-r.hw, -DEPTH, r.z0], max: [r.hw, -DEPTH + r.h, r.z1] }, doors: [], cleared: false, _r: r };
    if (GATED[r.id]) o.doors = ['d:' + r.id + ':in'].concat(r.id === 'boss' ? [] : ['d:' + r.id + ':out']);
    return o;
  });
  const roomById = {}; rooms.forEach((r) => { roomById[r.id] = r; });
  const mid = (r) => (r._r.z0 + r._r.z1) / 2;

  // ── torches ──
  const torches = [];
  const torch = (x, y, z, side) => { torches.push({ x, y, z, side, ph: rng() * 6.28 }); addLight(x - side * 0.5, y, z, WARM, 5.5, 1.15); };
  // entrance: two torches in front of the pillars
  torch(-3.4 * ARCH, 3.2 * ARCH_Y, -0.2 * ARCH, 1); torch(3.4 * ARCH, 3.2 * ARCH_Y, -0.2 * ARCH, -1);
  for (const r of rooms) {
    const q = r._r, y = -DEPTH + 2.3;
    if (r.kind === 'corridor') { torch(-q.hw + 0.25, y, (q.z0 + q.z1) / 2, 1); if (q.z1 - q.z0 > 8) torch(q.hw - 0.25, y, q.z0 + 3, -1); }
    else {
      const n = r.kind === 'boss' ? 4 : r.kind === 'loot' ? 2 : 2, span = q.z1 - q.z0;
      for (let i = 0; i < n; i++) { const z = q.z0 + span * (i + 0.5) / n; torch(-q.hw + 0.25, y, z, 1); torch(q.hw - 0.25, y, z, -1); }
    }
  }
  // stair torches
  torch(-GW + 0.25, -4.5, 12, 1); torch(GW - 0.25, -9.5, 20, -1);

  // ── cages / gates / chests / spawn points ──
  const cages = [], gates = [], spawnPts = {};
  for (const r of rooms) {
    if (r.kind !== 'arena' && r.kind !== 'boss') continue;
    const q = r._r, cz = r.kind === 'boss' ? q.z1 - 6 : mid(r);
    cages.push({ room: r.id, x: 0, y: -DEPTH + 1.5, z: cz, s: r.kind === 'boss' ? 2.4 : 1.7 });
    addLight(0, -DEPTH + 1.5, cz, GREEN, 8, 0.85);
    const pts = [], n = r.kind === 'boss' ? 4 : 5, R = r.kind === 'boss' ? 6 : 4.2;
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + 0.4; pts.push([+(Math.cos(a) * R).toFixed(2), -DEPTH, +(cz + Math.sin(a) * R).toFixed(2)]); }
    spawnPts[r.id] = pts;
    gates.push({ id: 'd:' + r.id + ':in', z: q.z0, open: 1, target: 1 });
    if (r.id !== 'boss') gates.push({ id: 'd:' + r.id + ':out', z: q.z1, open: 1, target: 1 });
  }
  addLight(0, 3 * ARCH_Y, 1, GREEN, 9 * ARCH, 0.9);                                   // entrance veil spill

  const chests = [];
  { const lr = roomById.loot._r, y = -DEPTH;
    [[-4.6, lr.z0 + 3], [4.6, lr.z0 + 6], [-4.6, lr.z0 + 9]].forEach((p, i) => chests.push({ id: 'loot' + i, pos: [p[0], y, p[1]], face: p[0] < 0 ? 1 : -1, room: 'loot' }));
    const bz = roomById.boss._r; chests.push({ id: 'boss0', pos: [0, y, bz.z1 - 2.5], face: 0, room: 'boss', locked: true, boss: true }); }
  const lootRng = mulberry(seed ^ 0xC4E57);
  const resKinds = Object.keys(RESOURCE_BASE);
  for (const c of chests) {
    const loot = [{ id: 'gor coin', n: c.boss ? 100 + Math.floor(lootRng() * 101) : 20 + Math.floor(lootRng() * 61) }];
    const rk = resKinds[Math.floor(lootRng() * resKinds.length)];
    loot.push({ item: resourceItem(rk, planetName), n: 1 + Math.floor(lootRng() * (c.boss ? 4 : 3)) });
    if (c.boss || lootRng() < 0.3) { const bp = blueprintItem(BLUEPRINTS[Math.floor(lootRng() * BLUEPRINTS.length)].id); if (bp) loot.push({ item: bp, n: 1 }); }
    c.loot = loot; c.opened = false; c.locked = !!c.locked;
  }

  // ── geometry: one vertex-coloured stone mesh ──
  const P = [], C = [];
  const col = new T.Color();
  const STONE_A = mixHex(TONES.dark, TONES.lo, 0.55), STONE_B = mixHex(TONES.lo, TONES.mid, 0.4);      // world2: TWO stone tones (walls + ceiling deep violet, floor + pillars + trims lighter lavender); `moss` selects B
  const stoneCol = (moss) => col.set(moss ? STONE_B : STONE_A);      // B-A13: exactly two stone tones, no per-tile jitter / checker / random moss (a tone is picked by role: mossP >= 0.5 -> B)
  const RP = [], RC = [], RF = [], RY = [];      // the ceiling group (roofMat unlit): cutaway when the head is under it
  let tgt = null;      // { cx, cz, hx, hz, y } while building a ceiling piece
  const vtx = (x, y, z, c) => { const l = lightAt(x, y, z); if (tgt) { RP.push(x, y, z); RC.push(c.r * l[0], c.g * l[1], c.b * l[2]); RF.push(tgt.cx, tgt.cz, tgt.hx, tgt.hz); RY.push(tgt.y); return; } P.push(x, y, z); C.push(c.r * l[0], c.g * l[1], c.b * l[2]); };
  const quad = (a, b, c, d, cc) => { vtx(a[0], a[1], a[2], cc); vtx(b[0], b[1], b[2], cc); vtx(c[0], c[1], c[2], cc); vtx(a[0], a[1], a[2], cc); vtx(c[0], c[1], c[2], cc); vtx(d[0], d[1], d[2], cc); };
  const geoRng = mulberry(seed ^ 0x57A1E);
  // tiled plane: origin o, unit axes u,v, lengths; hole(x,y,z)->bool skips; mossy(y)->prob
  function plane(o, u, v, lu, lv, hole, mossP, tile) {
    tile = tile || TILE; const nu = Math.max(1, Math.round(lu / tile)), nv = Math.max(1, Math.round(lv / tile)), du = lu / nu, dv = lv / nv;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const p = (a, b) => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b];
      const m = p((i + 0.5) * du, (j + 0.5) * dv); if (hole && hole(m[0], m[1], m[2])) continue;
      const moss = (mossP ? mossP(m[0], m[1], m[2]) : 0.1) >= 0.5;
      const cc = stoneCol(moss).clone();
      quad(p(i * du, j * dv), p((i + 1) * du, j * dv), p((i + 1) * du, (j + 1) * dv), p(i * du, (j + 1) * dv), cc);
    }
  }
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  // rounded stone block (ship-look.js bevel template, radius min(0.35, 0.3 x the smallest side)), triangles split until no edge is longer than `tile` so the baked torch light keeps its resolution;
  // form shading is baked too (top brighter, the unlit material has no lights). The tiled `plane` above stays for the dungeon rooms (flat walls).
  const sub = (a, b, c, na, nb, nc, tile, cc) => {      // longest-edge bisection: a long thin face costs L / tile triangles, not (L / tile)^2
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), bc = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]), ca = Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]), e = Math.max(ab, bc, ca);
    if (e > tile) {
      const mp = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2], mn = (u, v) => { const x = (u[0] + v[0]) / 2, y = (u[1] + v[1]) / 2, z = (u[2] + v[2]) / 2, l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
      if (e === ab) { const m = mp(a, b), nm = mn(na, nb); sub(a, m, c, na, nm, nc, tile, cc); sub(m, b, c, nm, nb, nc, tile, cc); }
      else if (e === bc) { const m = mp(b, c), nm = mn(nb, nc); sub(a, b, m, na, nb, nm, tile, cc); sub(a, m, c, na, nm, nc, tile, cc); }
      else { const m = mp(c, a), nm = mn(nc, na); sub(a, b, m, na, nb, nm, tile, cc); sub(m, b, c, nm, nb, nc, tile, cc); }
      return;
    }
    const p3 = [a, b, c], n3 = [na, nb, nc];
    for (let k = 0; k < 3; k++) { const q = p3[k], nn = n3[k], f = 0.78 + 0.22 * Math.max(0, nn[1]) + 0.08 * nn[0]; vtx(q[0], q[1], q[2], new T.Color(cc.r * f, cc.g * f, cc.b * f)); }
  };
  function tbox(x0, y0, z0, x1, y1, z1, mossP, tile) {            // dungeon masonry: tiled flat faces (all 4 sides + top, bottom skipped); the boss pillars and the trench rims
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    plane([x0, y0, z0], X, Y, dx, dy, null, mossP, tile); plane([x0, y0, z1], X, Y, dx, dy, null, mossP, tile);
    plane([x0, y0, z0], Z, Y, dz, dy, null, mossP, tile); plane([x1, y0, z0], Z, Y, dz, dy, null, mossP, tile);
    plane([x0, y1, z0], X, Z, dx, dz, null, mossP, tile);
  }
  function box(x0, y0, z0, x1, y1, z1, mossP, tile, seg, radMax, colHex) {            // the entrance arch + its apron: rounded blocks
    tile = (tile || TILE) * 2.6; const w = x1 - x0, h = y1 - y0, d = z1 - z0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2, rad = Math.min(radMax || 0.35, 0.3 * Math.min(w, h, d)), tp = bevelTemplate(w, h, d, rad, seg || 2);
    const cc = (colHex != null ? new T.Color(colHex) : stoneCol((mossP ? mossP(cx, y0 + 0.5, cz) : 0.1) >= 0.5)).clone(), S = tp.pos, N = tp.nrm;
    for (let i = 0; i < S.length; i += 9) {
      if (S[i + 1] + cy < y0 + 1e-6 && S[i + 4] + cy < y0 + 1e-6 && S[i + 7] + cy < y0 + 1e-6 && y0 > -0.5) continue;      // the underside of a block standing on the ground is never seen
      sub([S[i] + cx, S[i + 1] + cy, S[i + 2] + cz], [S[i + 3] + cx, S[i + 4] + cy, S[i + 5] + cz], [S[i + 6] + cx, S[i + 7] + cy, S[i + 8] + cz], [N[i], N[i + 1], N[i + 2]], [N[i + 3], N[i + 4], N[i + 5]], [N[i + 6], N[i + 7], N[i + 8]], tile, cc);
    }
  }
  const mossLow = (base) => (x, y) => (y - base < 1.3 ? 1 : 0);      // wainscot: the lower 1.3 m of a wall is tone B, above it tone A (the one tone change per wall)
  const isGap = (x, y, base) => Math.abs(x) < GW && y - base < 4;
  // ── world2 rounded pieces (all baked-lit through vtx, strips split to `tile` so the torch light keeps its resolution) ──
  const colB = () => stoneCol(true).clone(), colA = () => stoneCol(false).clone();
  function coveStrip(ax, az, bx, bz, nx, nz, y, sg, R, segs, tile, cc) {      // concave fillet along a wall/floor (sg +1) or wall/ceiling (sg -1) junction; (nx,nz) = unit horizontal normal into the room
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / tile)), ux = (bx - ax) / (len || 1), uz = (bz - az) / (len || 1);
    const pt = (i, j) => { const th = j / segs * Math.PI / 2, f = i / n * len; return [ax + ux * f - nx * R * Math.cos(th) + nx * R, y + sg * R - sg * R * Math.sin(th), az + uz * f - nz * R * Math.cos(th) + nz * R]; };
    for (let i = 0; i < n; i++) for (let j = 0; j < segs; j++) { const k = 0.9 + 0.1 * j / segs; quad(pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1), cc.clone().multiplyScalar(k)); }
  }
  function cornerPillar(cx, cz, sx, sz, y0, y1, r, tile, cc) {      // quarter round pillar hugging a room corner, centred on the corner point, bulging r into the room
    const segs = 4, rows = Math.max(1, Math.round((y1 - y0) / tile)), pt = (j, k) => { const th = j / segs * Math.PI / 2; return [cx + sx * r * Math.cos(th), y0 + (y1 - y0) * k / rows, cz + sz * r * Math.sin(th)]; };
    for (let j = 0; j < segs; j++) for (let k = 0; k < rows; k++) quad(pt(j, k), pt(j + 1, k), pt(j + 1, k + 1), pt(j, k + 1), cc.clone().multiplyScalar(0.85 + 0.2 * j / segs));
  }
  function roundPillar(cx, cz, r, y0, y1, segs, tile, cc) {      // free standing 8-sided soft pillar with a flared foot ring
    const rows = Math.max(1, Math.round((y1 - y0) / tile));
    for (let j = 0; j < segs; j++) { const a0 = j / segs * 6.2831853, a1 = (j + 1) / segs * 6.2831853, k = 0.85 + 0.2 * Math.max(0, Math.cos((a0 + a1) / 2 - 0.8));
      const p = (a, f, rr) => [cx + Math.cos(a) * rr, y0 + (y1 - y0) * f / rows, cz + Math.sin(a) * rr];
      for (let f = 0; f < rows; f++) quad(p(a0, f, r), p(a1, f, r), p(a1, f + 1, r), p(a0, f + 1, r), cc.clone().multiplyScalar(k)); }
  }

  for (const r of rooms) {
    const q = r._r, y0 = -DEPTH, y1 = y0 + q.h, hw = q.hw, len = q.z1 - q.z0;
    const solidEnd0 = r.kind !== 'corridor', solidEnd1 = r.kind !== 'corridor' && r.id !== 'boss' ? true : r.id === 'boss';
    plane([-hw, y0, q.z0], X, Z, 2 * hw, len, null, () => 1, FLOOR_T);                                                 // floor: tone B
    tgt = { cx: 0, cz: (q.z0 + q.z1) / 2, hx: hw, hz: len / 2, y: y1 - 0.2 };
    plane([-hw, y1, q.z0], X, Z, 2 * hw, len, null, () => 0, CEIL_T);                                                  // ceiling (roof group): tone A
    tgt = null;
    plane([-hw, y0, q.z0], Z, Y, len, q.h, null, mossLow(y0), WALL_T); plane([hw, y0, q.z0], Z, Y, len, q.h, null, mossLow(y0), WALL_T);
    if (solidEnd0) plane([-hw, y0, q.z0], X, Y, 2 * hw, q.h, (x, y) => isGap(x, y, y0), mossLow(y0), WALL_T);
    if (solidEnd1) plane([-hw, y0, q.z1], X, Y, 2 * hw, q.h, r.id === 'boss' ? null : (x, y) => isGap(x, y, y0), mossLow(y0), WALL_T);
    // world2: soft floor skirting (concave cove) along the side walls, and along the end walls outside the door gap; ceiling cove + quarter-round corner pillars in the big rooms; rounded door frames
    { const R = 0.5, sk = colB(), ck = colA().multiplyScalar(1.1), SG = 3;      // B-A13: every room gets the floor skirting (R 0.5, 3 segments) AND the ceiling cove (the cove rides in the ceiling group, so it fades with it)
      coveStrip(-hw, q.z0, -hw, q.z1, 1, 0, y0, 1, R, SG, 4, sk); coveStrip(hw, q.z0, hw, q.z1, -1, 0, y0, 1, R, SG, 4, sk);
      tgt = { cx: 0, cz: (q.z0 + q.z1) / 2, hx: hw, hz: len / 2, y: y1 - 0.2 };
      coveStrip(-hw, q.z0, -hw, q.z1, 1, 0, y1, -1, R, SG, 6, ck); coveStrip(hw, q.z0, hw, q.z1, -1, 0, y1, -1, R, SG, 6, ck);
      if (r.kind !== 'corridor') for (const [za, nz] of [[q.z0, 1], [q.z1, -1]]) coveStrip(-hw, za, hw, za, 0, nz, y1, -1, R, SG, 6, ck);
      tgt = null;
      if (r.kind !== 'corridor') {
        for (const [za, nz] of [[q.z0, 1], [q.z1, -1]]) { const full = r.id === 'boss' && za === q.z1; if (full) coveStrip(-hw, za, hw, za, 0, nz, y0, 1, R, SG, 4, sk); else { coveStrip(-hw, za, -GW - 0.6, za, 0, nz, y0, 1, R, SG, 4, sk); coveStrip(GW + 0.6, za, hw, za, 0, nz, y0, 1, R, SG, 4, sk); } }
        if (r.kind !== 'loot') for (const sx of [-1, 1]) for (const [za, sz] of [[q.z0, 1], [q.z1, -1]]) cornerPillar(sx * hw, za, -sx, sz, y0, y1, 0.55, 3.6, colB());
      } }
    if (GATED[r.id] || r.kind === 'loot') for (const zw of [q.z0, q.z1]) {
      if (zw === q.z1 && r.id === 'boss') continue;
      box(-GW - 0.6, y0, zw - 0.4, -GW, y0 + 4.5, zw + 0.4, () => 1, 8, 1); box(GW, y0, zw - 0.4, GW + 0.6, y0 + 4.5, zw + 0.4, () => 1, 8, 1); box(-GW - 0.6, y0 + 4.0, zw - 0.4, GW + 0.6, y0 + 4.6, zw + 0.4, () => 1, 8, 1);
    }
  }
  // boss pillars
  const pillars = [];
  { const q = roomById.boss._r; for (let k = 0; k < 4; k++) for (const s of [-1, 1]) {
    const x = s * 9, z = q.z0 + 6 + k * 8; pillars.push({ min: [x - 0.8, -DEPTH, z - 0.8], max: [x + 0.8, -DEPTH + q.h, z + 0.8], door: null, active: true });
    roundPillar(x, z, 0.85, -DEPTH, -DEPTH + q.h, 8, 3.5, colB()); } }
  // stairs trench (open to the sky): steps + two side walls + parapet rim
  for (let i = 0; i < 24; i++) {
    const yt = -i * 0.5, yb = -(i + 1) * 0.5;
    plane([-GW, yt, i], X, Z, 2 * GW, 1, null, () => 1, 2);
    plane([-GW, yb, i + 1], X, Y, 2 * GW, 0.5, null, () => 0, 2);
  }
  plane([-GW, -DEPTH, 0], Z, Y, 24, DEPTH + 0.7, null, () => 0, 3);
  plane([GW, -DEPTH, 0], Z, Y, 24, DEPTH + 0.7, null, () => 0, 3);
  tbox(-GW - 1.2, 0, 0, -GW, 0.7, 24, () => 0.2, 2); tbox(GW, 0, 0, GW + 1.2, 0.7, 24, () => 0.2, 2);
  // entrance arch: two pillars + lintel + capstones
  // D3 + A3 (2026-12-30): the arch is the 7/11 family: R 0.55 m columns, a 1.8 m pillow lintel (R 0.54), one accent band (the veil green) on both lintel faces; opening 4.14 m = 2.37 H tall x 6.9 m = 3.9 H wide.
  { const A = ARCH, V = ARCH_Y, yo = ARCH_OPEN_H, yt = yo + 1.8, RC = 0.55;
    box(-3.5 * A, 0, -0.7 * A, -2.1 * A, 7 * V, 0.7 * A, mossLow(0), 1.4, 3, RC); box(2.1 * A, 0, -0.7 * A, 3.5 * A, 7 * V, 0.7 * A, mossLow(0), 1.4, 3, RC);
    box(-3.9 * A, yo, -0.9 * A, 3.9 * A, yt, 0.9 * A, () => 0.05, 1.3, 3, 0.55);
    for (const sz of [-1, 1]) box(-3.9 * A + 0.7, yo + 0.65, sz * 0.9 * A - 0.1 - (sz < 0 ? 0.1 : 0), 3.9 * A - 0.7, yo + 1.0, sz * 0.9 * A + 0.1 + (sz > 0 ? 0.1 : 0), null, 1.3, 2, 0.12, ARCH_ACCENT); }
  // Q53: arch apron slab (drawn here, handed to the foot floor via hub.floors: hub metres {x0,x1,z0,z1,top}); skips the trench mouth (|x| < GW+1.2, z >= 0)
  const floors = [];
  { const A = ARCH, X1 = 3.9 * A, ZF = -(0.9 * A + 2), ZB = 0.9 * A, XT = GW + 1.2, TOP = 0.15;
    floors.push({ x0: -X1, x1: X1, z0: ZF, z1: 0, top: TOP }, { x0: -X1, x1: -XT, z0: 0, z1: ZB, top: TOP }, { x0: XT, x1: X1, z0: 0, z1: ZB, top: TOP });
    for (const f of floors) box(f.x0, -0.4, f.z0, f.x1, f.top, f.z1, () => 0.12, 2); }
  // world2: a low rounded plinth under each chest (the chest instances are lifted by PLINTH_H)
  for (const c of chests) box(c.pos[0] - 0.85, c.pos[1], c.pos[2] - 0.65, c.pos[0] + 0.85, c.pos[1] + PLINTH_H, c.pos[2] + 0.65, () => 1, 4, 1);
  // torch brackets + bones + skulls
  const BONE = new T.Color(0.62, 0.6, 0.5), WOOD = new T.Color(STONE_B).multiplyScalar(0.8);
  function addBox(cx, cy, cz, sx, sy, sz, ry, c) {
    const co = Math.cos(ry), si = Math.sin(ry), h = [sx / 2, sy / 2, sz / 2];
    const V = (a, b, d) => [cx + co * a * h[0] + si * d * h[2], cy + b * h[1], cz - si * a * h[0] + co * d * h[2]];
    const f = (i0, i1, i2, i3, k) => quad(i0, i1, i2, i3, c.clone().multiplyScalar(k));
    f(V(-1, -1, -1), V(1, -1, -1), V(1, 1, -1), V(-1, 1, -1), 0.8); f(V(-1, -1, 1), V(1, -1, 1), V(1, 1, 1), V(-1, 1, 1), 0.9);
    f(V(-1, -1, -1), V(-1, -1, 1), V(-1, 1, 1), V(-1, 1, -1), 0.7); f(V(1, -1, -1), V(1, -1, 1), V(1, 1, 1), V(1, 1, -1), 1.0);
    f(V(-1, 1, -1), V(1, 1, -1), V(1, 1, 1), V(-1, 1, 1), 1.1);
  }
  for (const t of torches) addBox(t.x, t.y - 0.15, t.z, 0.18, 0.5, 0.18, 0, WOOD);
  // B-A13: bones, skulls and cobwebs are gone (clutter)
  const stoneGeo = new T.BufferGeometry();
  stoneGeo.setAttribute('position', new T.Float32BufferAttribute(P, 3)); stoneGeo.setAttribute('color', new T.Float32BufferAttribute(C, 3));
  const stoneMesh = new T.Mesh(stoneGeo, unlitMat(T, { vertexColors: true, side: T.DoubleSide }));
  stoneMesh.frustumCulled = false; stoneMesh.name = 'hub-stone'; group.add(stoneMesh);
  const ceilGeo = new T.BufferGeometry();
  ceilGeo.setAttribute('position', new T.Float32BufferAttribute(RP, 3)); ceilGeo.setAttribute('color', new T.Float32BufferAttribute(RC, 3));
  ceilGeo.setAttribute('aRf', new T.Float32BufferAttribute(RF, 4)); ceilGeo.setAttribute('aRy', new T.Float32BufferAttribute(RY, 1));
  const ceilMat = roofMat(T, null, { unlit: true }), ceilMesh = new T.Mesh(ceilGeo, ceilMat);
  ceilMesh.frustumCulled = false; ceilMesh.name = 'hub-ceiling'; group.add(ceilMesh);
  let tris = (P.length + RP.length) / 9;

  // entrance glow: veil in the arch + ground halo (additive)
  const GP = [], GC = [];
  { const gv = (x, y, z, k) => { GP.push(x, y, z); GC.push(0.1 * k, 0.9 * k, 0.35 * k); };
    const A = ARCH;
    for (let i = 0; i < 6; i++) { const V = ARCH_Y, y0 = i * 1.15 * V, y1 = (i + 1) * 1.15 * V, k0 = 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, y0 / (7 * V))), k1 = 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, y1 / (7 * V)));
      gv(-2.1 * A, y0, 0, k0 * 0.5); gv(2.1 * A, y0, 0, k0 * 0.5); gv(2.1 * A, y1, 0, k1 * 0.5); gv(-2.1 * A, y0, 0, k0 * 0.5); gv(2.1 * A, y1, 0, k1 * 0.5); gv(-2.1 * A, y1, 0, k1 * 0.5); }
    const N = 20, R = 9 * A; for (let i = 0; i < N; i++) { const a0 = i / N * 6.2832, a1 = (i + 1) / N * 6.2832;
      GP.push(0, 0.12, 6, Math.cos(a0) * R, 0.12, 6 + Math.sin(a0) * R, Math.cos(a1) * R, 0.12, 6 + Math.sin(a1) * R);
      GC.push(0.12, 0.8, 0.35, 0, 0, 0, 0, 0, 0); } }
  const glowGeo = new T.BufferGeometry(); glowGeo.setAttribute('position', new T.Float32BufferAttribute(GP, 3)); glowGeo.setAttribute('color', new T.Float32BufferAttribute(GC, 3));
  const glowMat = unlitMat(T, { vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
  const glowMesh = new T.Mesh(glowGeo, glowMat); glowMesh.frustumCulled = false; group.add(glowMesh); tris += GP.length / 9;

  // instanced: flames, cages, gates, chest bodies, chest lids
  const unit = new T.BoxGeometry(1, 1, 1);
  const flames = new T.InstancedMesh(unit, unlitMat(T, { color: SCONCE }), torches.length); flames.frustumCulled = false; group.add(flames);
  const cageGeo = (() => { const g = [], bar = (cx, cy, cz, sx, sy, sz) => { const b = new T.BoxGeometry(sx, sy, sz); b.translate(cx, cy, cz); g.push(b); };
    for (const a of [-1, 1]) for (const b of [-1, 1]) { bar(a * 0.5, b * 0.5, 0, 0.09, 0.09, 1.09); bar(a * 0.5, 0, b * 0.5, 0.09, 1.09, 0.09); bar(0, a * 0.5, b * 0.5, 1.09, 0.09, 0.09); }
    for (let i = -1; i <= 1; i += 1) { bar(0, i * 0.5, 0.5, 0.05, 0.05, 0.05); }
    bar(0, 0, 0, 0.3, 0.3, 0.3);
    const pos = [], col2 = []; let tcount = 0;
    for (const b of g) { const nb = b.toNonIndexed(), p = nb.attributes.position; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); const core = Math.abs(p.getX(i)) < 0.16 && Math.abs(p.getY(i)) < 0.16 && Math.abs(p.getZ(i)) < 0.16; col2.push(core ? 1 : 0.35, core ? 1 : 1, core ? 1 : 0.55); } tcount += p.count / 3; b.dispose(); nb.dispose(); }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(col2, 3)); geo.userData.tris = tcount; return geo; })();
  const cageMat = unlitMat(T, { vertexColors: true, color: 0x66ff99 });
  const cageMesh = new T.InstancedMesh(cageGeo, cageMat, cages.length); cageMesh.frustumCulled = false; group.add(cageMesh);
  const gateMesh = new T.InstancedMesh(unit, unlitMat(T, { color: mixHex(TONES.shelfD, TONES.dark, 0.5) }), gates.length); gateMesh.frustumCulled = false; group.add(gateMesh);
  const chestBody = new T.InstancedMesh(unit, unlitMat(T, { color: 0xffffff }), chests.length), chestLid = new T.InstancedMesh(unit, unlitMat(T, { color: 0xffffff }), chests.length);
  chestBody.frustumCulled = chestLid.frustumCulled = false; group.add(chestBody); group.add(chestLid);
  tris += 12 * (torches.length + gates.length + chests.length * 2) + cages.length * cageGeo.userData.tris;

  const M = new T.Matrix4(), Q = new T.Quaternion(), V1 = new T.Vector3(), V2 = new T.Vector3(), EU = new T.Euler(), CC = new T.Color();
  const cageState = cages.map(() => 1);
  function setCageMatrices() { cages.forEach((c, i) => { const s = cageState[i] * c.s; M.compose(V1.set(c.x, c.y, c.z), Q.identity(), V2.set(s, s, s)); cageMesh.setMatrixAt(i, M); }); cageMesh.instanceMatrix.needsUpdate = true; }
  function setChest(i) { const c = chests[i], lid = c.opened ? 1 : (c.lid || 0), x = c.pos[0], y = c.pos[1], z = c.pos[2];
    M.compose(V1.set(x, y + PLINTH_H + 0.35, z), Q.setFromAxisAngle(V2.set(0, 1, 0), c.face > 0 ? Math.PI / 2 : c.face < 0 ? -Math.PI / 2 : Math.PI), V2.set(1.1, 0.7, 0.75)); chestBody.setMatrixAt(i, M);
    // lid hinges at the back edge: rotate about local x at (y+0.7, back)
    const base = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), c.face > 0 ? Math.PI / 2 : c.face < 0 ? -Math.PI / 2 : Math.PI);
    const hinge = new T.Vector3(0, 0.7, -0.375).applyQuaternion(base).add(new T.Vector3(x, y + PLINTH_H, z));
    const rot = base.clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -1.2 * lid));
    const center = new T.Vector3(0, 0.12, 0.375).applyQuaternion(rot).add(hinge);
    M.compose(center, rot, V2.set(1.1, 0.24, 0.75)); chestLid.setMatrixAt(i, M);
    chestBody.setColorAt(i, CC.set(c.boss ? TONES.floor : c.opened ? mixHex(TONES.dark, TONES.accent, 0.2) : mixHex(TONES.accent, TONES.dark, 0.55))); chestLid.setColorAt(i, CC.set(c.boss ? TONES.trim : c.opened ? mixHex(TONES.dark, TONES.accent, 0.3) : mixHex(TONES.accent, TONES.dark, 0.35)));
    chestBody.instanceMatrix.needsUpdate = chestLid.instanceMatrix.needsUpdate = true; chestBody.instanceColor.needsUpdate = chestLid.instanceColor.needsUpdate = true; }
  const setGate = (i) => { const g = gates[i], k = g.open; M.compose(V1.set(0, -DEPTH + 2 - k * 2.05, g.z), Q.identity(), V2.set(2 * GW + 0.1, 4, 0.5)); gateMesh.setMatrixAt(i, M); gateMesh.instanceMatrix.needsUpdate = true; };
  const flameBase = torches.map((t) => ({ x: t.x + (t.side || 0) * 0.02, y: t.y + 0.28, z: t.z }));
  function flickerFlames(t) { const SK = (typeof globalThis !== 'undefined' && globalThis.EMGOR_SKY_UNIFORMS) || null, nt = SK ? SK.uNight.value : 1, dayK = Math.min(1, Math.max(0, (nt - 0.15) / 0.35));   // A13: the two outdoor entrance torches are out by day
  torches.forEach((o, i) => { const f = 0.8 + 0.25 * Math.sin(t * 2.4 + o.ph) + 0.1 * Math.sin(t * 5.1 + o.ph * 2), b = flameBase[i], k = i < 2 ? dayK : 1;
    M.compose(V1.set(b.x, b.y + f * 0.05, b.z), Q.identity(), V2.set(0.2 * k, 0.3 * f * k, 0.2 * k)); flames.setMatrixAt(i, M); }); flames.instanceMatrix.needsUpdate = true; }
  setCageMatrices(); flickerFlames(0); gates.forEach((g, i) => { g.open = 1; setGate(i); }); chests.forEach((c, i) => setChest(i));

  // ── colliders ──
  const walls = [];
  const slab = (x0, y0, z0, x1, y1, z1, door) => { const w = { min: [x0, y0, z0], max: [x1, y1, z1], door: door || null, active: true }; walls.push(w); return w; };
  const T_ = 0.6;
  for (const r of rooms) {
    const q = r._r, y0 = -DEPTH, y1 = y0 + q.h;
    slab(-q.hw - T_, y0, q.z0, -q.hw, y1, q.z1); slab(q.hw, y0, q.z0, q.hw + T_, y1, q.z1);
    if (r.kind !== 'corridor') {
      const face = (z, gap) => { if (!gap) { slab(-q.hw - T_, y0, z - T_ / 2, q.hw + T_, y1, z + T_ / 2); return; }
        slab(-q.hw - T_, y0, z - T_ / 2, -GW, y1, z + T_ / 2); slab(GW, y0, z - T_ / 2, q.hw + T_, y1, z + T_ / 2); slab(-GW, y0 + 4, z - T_ / 2, GW, y1, z + T_ / 2); };
      face(q.z0, true); face(q.z1, r.id !== 'boss');
    }
  }
  slab(-GW - T_, -DEPTH, 0, -GW, 0.7, 24); slab(GW, -DEPTH, 0, GW + T_, 0.7, 24);
  // W4g-H: the arena cage is a drawn lattice floating 0.65 m over the floor (bottom bars top at ~0.7 m = 0.4 H); the feet used to pass through it and a floor ray from the chest hit the bars (0.40 H floor error). It is solid until its room is cleared (the same moment its mesh vanishes). The boss cage stays walk-through: the WARDEN spawns inside it.
  const cageWall = {};
  for (const c of cages) if (c.room !== 'boss') { const hs = c.s * 0.55; cageWall[c.room] = slab(c.x - hs, c.y - hs, c.z - hs, c.x + hs, c.y + hs, c.z + hs); }
  for (const p of pillars) walls.push(p);
  const gateWall = {}; gates.forEach((g) => { gateWall[g.id] = slab(-GW, -DEPTH, g.z - 0.25, GW, -DEPTH + 4, g.z + 0.25, g.id); gateWall[g.id].active = false; });
  // entrance arch pillars as colliders
  slab(-3.5 * ARCH, 0, -0.7 * ARCH, -2.1 * ARCH, 7 * ARCH_Y, 0.7 * ARCH); slab(2.1 * ARCH, 0, -0.7 * ARCH, 3.5 * ARCH, 7 * ARCH_Y, 0.7 * ARCH);

  function floorAt(p) {
    const x = p.x != null ? p.x : p[0], z = p.z != null ? p.z : p[2];
    if (z >= 0 && z < 24 && Math.abs(x) <= GW) return -DEPTH * z / 24;
    for (let i = 0; i < rooms.length; i++) { const b = rooms[i].box; if (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z < b.max[2]) return -DEPTH; }
    return null;
  }
  function roomAt(p) {
    const x = p.x != null ? p.x : p[0], y = p.y != null ? p.y : p[1], z = p.z != null ? p.z : p[2];
    for (let i = 0; i < rooms.length; i++) { const b = rooms[i].box; if (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z < b.max[2] && y >= b.min[1] - 0.5 && y <= b.max[1]) return rooms[i]; }
    return null;
  }

  // ── waves / boss ──
  const kindsFor = (night) => { const k = MOB_KINDS.filter((m) => mobSpawnRule(m, { biome, lightLevel: 0, night: night || 1 }) > 0); return k.length ? k : ['zomby']; };
  const waveRng = mulberry(seed ^ 0xA7E4A);
  const waveTable = {};
  ['arena1', 'arena2', 'arena3'].forEach((id, a) => {
    const base = kindsFor(1), out = [];
    for (let w = 0; w < 3; w++) {
      const count = Math.min(8, 4 + a + w + (w === 2 ? 1 : 0)), kinds = [];
      for (let i = 0; i < count; i++) kinds.push(base[Math.floor(waveRng() * base.length)]);
      if (a === 2 && w === 2 && base.includes('ender')) kinds[0] = 'ender';
      out.push({ kinds, count, tier: a + 1, hpMul: +[1, 1.3, 1.6][w].toFixed(2) * (1 + a * 0.25) });
    }
    waveTable[id] = out;
  });
  const bossSpec = { kind: 'boss', name: 'WARDEN', plan: 'monolith', wave: 3 + (seed % 3), hp: 300, tier: 4, scaleH: 3, phases: BOSS_PHASES, telegraph: 0.8,
    spawn: [0, -DEPTH, roomById.boss._r.z1 - 6], drop: { blueprint: BLUEPRINTS[seed % BLUEPRINTS.length].id, coin: [100, 200], rare: 'mob-drop' } };
  waveTable.boss = [{ kinds: ['warden'], count: 1, tier: 4, hpMul: 1, boss: bossSpec }, { kinds: kindsFor(1).slice(0, 2).concat(kindsFor(1)[0]), count: 3, tier: 4, hpMul: 1.6, trigger: 'phase:summon' }];

  // ── state / persistence ──
  const state = { level: opts.level | 0, cleared: {} };
  function applyGate(id, openFlag) { const i = gates.findIndex((g) => g.id === id); if (i < 0) return; gates[i].target = openFlag ? 1 : 0; gateWall[id].active = !openFlag; }
  function setCleared(id) {
    const r = roomById[id]; if (!r) return; state.cleared[id] = 1; r.cleared = true; r.doors.forEach((d) => applyGate(d, true));
    if (id === 'boss') chests.forEach((c, i) => { if (c.boss) { c.locked = false; } });
    const ci = cages.findIndex((c) => c.room === id); if (ci >= 0) cageState[ci] = 0; if (cageWall[id]) cageWall[id].active = false;
    setCageMatrices(); locked = locked === id ? null : locked;
  }
  let locked = null, current = null;
  function open(id) {
    const i = chests.findIndex((c) => c.id === id), c = chests[i]; if (!c || c.opened || c.locked) return null;
    c.opened = true; c.lid = 0; c.t = 0; setChest(i); return c.loot.map((s) => Object.assign({}, s));
  }
  function serialize() { return { v: 1, seed, level: state.level, cleared: Object.keys(state.cleared), opened: chests.filter((c) => c.opened).map((c) => c.id) }; }
  function restore(o) {
    if (!o || o.v !== 1 || o.seed !== seed) return false;
    state.level = o.level | 0; (o.cleared || []).forEach((id) => setCleared(id));
    chests.forEach((c, i) => { c.opened = (o.opened || []).includes(c.id); setChest(i); }); return true;
  }
  const events = [];
  function update(t, dt, pp) {
    const px = pp ? (pp.x != null ? pp.x : pp[0]) : 0, py = pp ? (pp.y != null ? pp.y : pp[1]) : 0, pz = pp ? (pp.z != null ? pp.z : pp[2]) : 0;
    if (pp && (Math.abs(px) > 200 || pz < -200 || pz > 400)) return null;
    flickerFlames(t); cageMat.color.setRGB(0.6 + 0.4 * Math.sin(t * 3), 1, 0.7 + 0.3 * Math.sin(t * 3 + 1)); glowMat.opacity = 0.75 + 0.25 * Math.sin(t * 1.7);
    let ev = null;
    const rm = pp ? roomAt({ x: px, y: py, z: pz }) : null, id = rm ? rm.id : null;
    roofStep(ceilMat, dt, px, pp ? py + 1.3 : -1e9, pz, !!rm);      // B-A13 cutaway ceiling: head (feet + 1.3 m) inside a room box
    if (id !== current) { current = id; if (id) ev = { type: 'enter', room: id }; }
    if (rm && GATED[rm.id] && !rm.cleared && !locked && pz > rm._r.z0 + 2.2 && pz < rm._r.z1 - 1.5) {
      locked = rm.id; rm.doors.forEach((d) => applyGate(d, false)); ev = { type: 'lock', room: rm.id };
    }
    for (let i = 0; i < gates.length; i++) { const g = gates[i], d = g.target - g.open; if (Math.abs(d) > 1e-3) { g.open += Math.sign(d) * Math.min(Math.abs(d), dt * 1.5); setGate(i); } }
    for (let i = 0; i < chests.length; i++) { const c = chests[i]; if (c.opened && c.lid < 1) { c.lid = Math.min(1, (c.lid || 0) + dt * 2.5); setChest(i); } }
    return ev;
  }
  function dispose() { [stoneGeo, ceilGeo, glowGeo, cageGeo, unit].forEach((g) => g.dispose()); group.traverse((o) => { if (o.material) o.material.dispose(); }); if (group.parent) group.parent.remove(group); }

  const interior = { rooms: rooms.map((r) => { delete r._rr; return r; }), walls, floorAt, roomAt, spawn: [0, -DEPTH, 27], exit: [0, 0.2, -3] };
  const hub = {
    group, anchor, biome, floors, entrance: { pos: [0, 0, 0], radius: 3.5 * ARCH }, interior, bossSpec, chests, lights: { torches, count: torches.length }, ambience: 'hub', ceilMat,
    state, waves: (id) => (waveTable[id] || []).map((w) => Object.assign({}, w)), spawns: (id) => (spawnPts[id] || []).map((p) => p.slice()),
    open, setCleared, serialize, restore, update, dispose, floorAt, roomAt, stats: { tris: Math.round(tris), draws: 9 },
    toHub(v, out) { out = out || new T.Vector3(); return group.worldToLocal(out.copy(v)); }, onRoom: null,
  };
  if (typeof opts.sync === 'function') group.traverse((o) => { if (o.isMesh) o.onBeforeRender = opts.sync; });      // 2026-11-05: re-pose the ride group at render time (ps.sync): no one-frame spin slip
  return hub;
}

// ── dev view: ?hub on any page that imports this module ──
try {
  if (typeof location !== 'undefined' && /[?&]hub(&|$)/.test(location.search) && typeof document !== 'undefined') {
    import('three').then((THREE) => {
      const W = innerWidth, H = innerHeight, cv = document.createElement('canvas');
      cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99999;background:#0b0710';
      document.body.appendChild(cv);
      const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); r.setSize(W, H); r.setClearColor(0x0b0710);
      const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, W / H, 0.05, 600);
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1a1426 })); ground.position.y = 0.02; sc.add(ground);
      const hub = createHub({ THREE }, 1, { planetNode: { name: 'Mockia', radius: 0, biome: 'icy' }, seed: 'mock-1' });
      hub.group.position.set(0, 0, 0); hub.group.quaternion.identity(); sc.add(hub.group);
      const views = { entrance: [[0, 16, -22], [0, 3, 4]], arena: [[-8, -DEPTH + 3.5, 44], [0, -DEPTH + 1.5, 62]], boss: [[0, -DEPTH + 6, 141], [0, -DEPTH + 3, 168]], loot: [[0, -DEPTH + 2.5, 95.5], [-4, -DEPTH + 0.5, 100]] };
      let t = 0;
      const view = (n) => { const v = views[n]; cam.position.set(...v[0]); cam.lookAt(...v[1]); hub.update(t += 0.016, 0.016, null); r.render(sc, cam); };
      window.__hub = { hub, view, THREE, tris: hub.stats.tris, calls: () => r.info.render.calls };
      view('entrance');
    });
  }
} catch (e) { /* dev view only */ }
