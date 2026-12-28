// Procedural ship hulls for NO MANS GOR. Nose -Z, tail +Z, length 1.0, up +Y.   W3-H A4 (2026-12-27): plush re-skin.
//   buildHull(THREE, { lod: 'low' | anything, kind: 'hauler' | 'fighter' | 'explorer', upgrades, mods }) -> Group
//   Every hull = rounded volumes only (superellipsoid blobs): body pillow, cockpit bubble, engine pod(s), soft landing pads / skirt, ONE accent stripe.
//   Materials: a = the livery (magenta vertices, ship.js tintGhost repaints these from the profile colour), b = the darker panel shade (also repainted,
//   darker), accent = stripe + cockpit glass + engine glow (never repainted). No greebles, no turret, no thin legs.
//   hauler = fat (body + two cargo bulbs + two tail engines), fighter = swept (slim body + swept wing paddles + fin), explorer = long (slim body, tall bubble, twin nacelles).
//   Same sizes as before: bounding boxes, the lowest point (ship.js hullDrop reads geometry min.y), thrusters and gun muzzles are unchanged.
//   Group.userData: thrusters[], gunMuzzles[] (Vector3, hull units), norm, triangles, kind.   Group.lo = lazily built low-LOD twin.
//   Two meshes (lit + emissive) on the SHARED static materials from makeMaterials (hull geometry is private per call: ship.js re-tints vertex colours).
import { makeMaterials } from './ship-parts.js';

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const hex3 = (h) => [lin((h >> 16) & 255), lin((h >> 8) & 255), lin(h & 255)];
const CA = hex3(0x8E3A9C), CB = hex3(0x5E2470), CACC = hex3(0xF05A28), CGLASS = hex3(0xFF9C50), CGLOW = hex3(0xFF8A3C);
const mix3 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];

// segments x rings per size class and lod (triangles = seg * (2 * rings - 2))
const QUAL = {
  hi: { L: [20, 12], M: [16, 10], S: [12, 8], T: [8, 6], X: [6, 4], B: [16, 4], N: [14, 8] },
  hx: { L: [24, 14], M: [20, 11], S: [14, 8], T: [8, 6], X: [6, 4], B: [16, 4], N: [14, 8] },      // W4c-H: hauler hi only (it had ~1100 tris spare); fighter / explorer keep 'hi'
  lo: { L: [8, 5], M: [8, 5], S: [6, 4], T: [6, 3], X: [6, 3], B: [10, 3], N: [8, 5] },
};

// fixed from the original hulls: effect + bullet origins and the hauler frame (raw hauler units -> hull units)
const NORM_FULL = { x: 0, y: 1.0750000476837158, z: 0.16249990463256836, s: 0.09341429305249369 };
const F = (x, y, z) => [x * NORM_FULL.s, (y - NORM_FULL.y) * NORM_FULL.s, (z - NORM_FULL.z) * NORM_FULL.s];
const THR = {
  hauler: [[0, -0.1004, 0.5005], [-0.1728, -0.0612, 0.4612], [-0.1728, -0.1397, 0.4612], [0.1728, -0.0612, 0.4612], [0.1728, -0.1397, 0.4612]],
  fighter: [[-0.0389, -0.0535, 0.5], [0.0389, -0.0535, 0.5]],
  explorer: [[-0.044, -0.1131, 0.5], [0.044, -0.1131, 0.5]],
};
const MUZ = {
  hauler: [[-0.0841, -0.1378, -0.5009], [0.0841, -0.1378, -0.5009]],
  fighter: [[0, -0.0576, -0.4939], [0, -0.0576, -0.4939]],
  explorer: [[-0.04, -0.1184, -0.5506], [0.04, -0.1184, -0.5506]],
};

// ── blob = superellipsoid, long axis z. c centre, r radii, n cross-section squareness (2 = ellipse, 3 = pillow), rot [yaw, pitch, roll]
//   m: 'a' livery | 'b' panel | 'acc' accent (lit) | 'glass' (lit) | 'glow' (emissive) ; q size class ; lo: kept in the low LOD ; mir: mirror in x
const spow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);
function blobTris(T, b, lod, out) {
  const Q = QUAL[lod][b.q || 'M'], S = Q[0], R = Q[1], n = b.n || 2.4, pw = 2 / n, rot = b.rot || [0, 0, 0];
  const eu = new T.Euler(rot[1], rot[0], rot[2], 'YXZ'), qt = new T.Quaternion().setFromEuler(eu), v = new T.Vector3();
  const P = [], L = [];                                  // vertex positions + local y (-1..1) for the shade
  for (let i = 0; i <= R; i++) {
    const th = Math.PI * i / R, st = Math.sin(th), ct = Math.cos(th);
    for (let j = 0; j < S; j++) {
      const ph = 2 * Math.PI * j / S;
      v.set(b.r[0] * st * spow(Math.cos(ph), pw), b.r[1] * st * spow(Math.sin(ph), pw), -b.r[2] * ct).applyQuaternion(qt);
      P.push(v.x + b.c[0], v.y + b.c[1], v.z + b.c[2]); L.push(b.r[1] > 0 ? st * spow(Math.sin(ph), pw) : 0);
    }
  }
  const col = (yl) => {
    if (b.rgb) { if (!b.rgb2) return b.rgb; let t = Math.max(0, Math.min(1, (-yl - 0.1) / 0.9)); t = t * t * (3 - 2 * t); return mix3(b.rgb, b.rgb2, t); }      // caller colours (golum): rgb top, rgb2 toward the underside
    if (b.m === 'a') { let t = Math.max(0, Math.min(1, (-yl - 0.15) / 0.85)); t = t * t * (3 - 2 * t); return mix3(CA, CB, t * 0.7); }
    if (b.m === 'b') return mix3(CB, CA, 0.18 * Math.max(0, yl));
    if (b.m === 'acc') return CACC;
    if (b.m === 'glass') return mix3(CGLASS, CACC, Math.max(0, -yl) * 0.7);
    return CGLOW;
  };
  const vi = (i, j) => i * S + (j % S);
  const T3 = [];
  for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) {
    if (i === 0) T3.push(vi(0, j), vi(1, j), vi(1, j + 1));
    else if (i === R - 1) T3.push(vi(i, j), vi(R, j), vi(i, j + 1));
    else { T3.push(vi(i, j), vi(i + 1, j), vi(i + 1, j + 1), vi(i, j), vi(i + 1, j + 1), vi(i, j + 1)); }
  }
  // W4c-H: welded (area-weighted vertex-averaged) normals, oriented away from the blob centre, so the fragment shader shades the blob smooth.
  // The two pole rows hold S coincident vertices each: their normals are summed so the pole has one normal.
  const NN = new Float64Array(P.length);
  for (let t = 0; t < T3.length; t += 3) {
    const a = T3[t] * 3, c = T3[t + 1] * 3, d = T3[t + 2] * 3;
    const ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2], wx = P[d] - P[a], wy = P[d + 1] - P[a + 1], wz = P[d + 2] - P[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    for (const k of [a, c, d]) { NN[k] += nx; NN[k + 1] += ny; NN[k + 2] += nz; }
  }
  for (const row of [0, R]) {
    let sx = 0, sy = 0, sz = 0;
    for (let j = 0; j < S; j++) { const k = vi(row, j) * 3; sx += NN[k]; sy += NN[k + 1]; sz += NN[k + 2]; }
    for (let j = 0; j < S; j++) { const k = vi(row, j) * 3; NN[k] = sx; NN[k + 1] = sy; NN[k + 2] = sz; }
  }
  for (let k = 0; k < P.length; k += 3) {
    let x = NN[k], y = NN[k + 1], z = NN[k + 2];
    if (x * (P[k] - b.c[0]) + y * (P[k + 1] - b.c[1]) + z * (P[k + 2] - b.c[2]) < 0) { x = -x; y = -y; z = -z; }
    const l = Math.hypot(x, y, z) || 1; NN[k] = x / l; NN[k + 1] = y / l; NN[k + 2] = z / l;
  }
  for (const k of T3) { out.p.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); const cc = col(L[k]); out.c.push(cc[0], cc[1], cc[2]); out.n.push(NN[k * 3], NN[k * 3 + 1], NN[k * 3 + 2]); }
}
// thin rounded ring (shield halo): torus about +Y
function ringTris(T, c, R0, tube, m, out) {
  const A = 28, B = 5, P = [];
  for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) { const a = 2 * Math.PI * i / A, bb = 2 * Math.PI * j / B; P.push([c[0] + (R0 + tube * Math.cos(bb)) * Math.cos(a), c[1] + tube * Math.sin(bb), c[2] + (R0 + tube * Math.cos(bb)) * Math.sin(a)]); }
  const cc = m === 'glow' ? CGLOW : CACC, id = (i, j) => (i % A) * B + (j % B);
  const tri = (a, b, d) => { for (const k of [a, b, d]) { out.p.push(P[k][0], P[k][1], P[k][2]); out.c.push(cc[0], cc[1], cc[2]); out.n.push(0, 0, 0); } };
  for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) { tri(id(i, j), id(i + 1, j), id(i + 1, j + 1)); tri(id(i, j), id(i + 1, j + 1), id(i, j + 1)); }
}
// accent stripe = a thin band that hugs a body blob at z0 (same cross-section, 2 % proud)
function stripeOf(body, z0, w) {
  const dz = z0 - body.c[2], k = Math.sqrt(Math.max(0.0001, 1 - (dz / body.r[2]) * (dz / body.r[2])));
  return { c: [body.c[0], body.c[1], z0], r: [body.r[0] * k * 1.025, body.r[1] * k * 1.025, w], n: body.n, m: 'acc', q: 'M', lo: 1 };
}

// ── per-class recipes (hull units, final frame). Fields as blobTris + mir + up (only with that upgrade tier)
function recipe(kind, o) {
  const B = [];
  const add = (b) => { B.push(b); return b; };
  if (kind === 'hauler') {
    const body = add({ c: [0, -0.04, 0.02], r: [0.17, 0.165, 0.48], n: 2.7, m: 'a', q: 'L', lo: 1 });
    add({ c: [0, 0.12, -0.17], r: [0.12, 0.18, 0.18], n: 2.2, m: 'glass', q: 'M', lo: 1 });                  // cockpit bubble (top .30 as before)
    add({ c: [0.43, -0.1, 0.0], r: [0.19, 0.13, 0.3], n: 2.5, m: 'a', q: 'M', mir: 1, lo: 1 });             // cargo bulbs (width 0.62 as before)
    add({ c: [0.173, -0.1, 0.4], r: [0.08, 0.085, 0.115], n: 2.2, m: 'b', q: 'S', mir: 1, lo: 1 });         // engine pods (at the thrusters)
    add({ c: [0.173, -0.1, 0.5], r: [0.058, 0.062, 0.014], n: 2, m: 'glow', q: 'T', mir: 1 });             // engine glow
    add({ c: [0.084, -0.138, -0.46], r: [0.03, 0.03, 0.05], n: 2, m: 'b', q: 'T', mir: 1 });               // gun nubs at the muzzles
    add({ c: [0, -0.222, -0.28], r: [0.07, 0.083, 0.09], n: 2.2, m: 'b', q: 'T', lo: 1 });                 // landing pads (lowest point -0.305 as before)
    add({ c: [0.2, -0.222, 0.22], r: [0.07, 0.083, 0.09], n: 2.2, m: 'b', q: 'T', mir: 1, lo: 1 });
    add(stripeOf(body, -0.06, 0.028));
    if (o && o.up) {
      const U = o.up, M = o.mods;
      for (let t = 1; t <= U.engine; t++) {                    // nacelles above / below the engine, glow behind each
        const z = 0.37 + (t - 1) * 0.025, rz = 0.07 + 0.012 * t;
        add({ c: [0, 0.075 + (t - 1) * 0.04, z], r: [0.045, 0.04, rz], n: 2.2, m: 'b', q: 'S', lo: 1, up: 1 });
        add({ c: [0, -0.215 - (t - 1) * 0.04, z], r: [0.045, 0.04, rz], n: 2.2, m: 'b', q: 'S', lo: 1, up: 1 });
        add({ c: [0, 0.075 + (t - 1) * 0.04, z + rz], r: [0.032, 0.03, 0.012], n: 2, m: 'glow', q: 'T', up: 1 });
        add({ c: [0, -0.215 - (t - 1) * 0.04, z + rz], r: [0.032, 0.03, 0.012], n: 2, m: 'glow', q: 'T', up: 1 });
      }
      for (let t = 1; t <= U.shield; t++) add({ c: [0.07 + 0.03 * t, 0.085 - 0.012 * t, -0.08 + 0.085 * t], r: [0.02, 0.02, 0.02], n: 2, m: 'acc', q: 'T', mir: 1, up: 1 });   // emitter studs
      for (let t = 1; t <= U.cargo; t++) add({ c: [0.27 + 0.03 * t, -0.2, -0.14 + (t - 1) * 0.13], r: [0.05 + 0.012 * t, 0.05 + 0.012 * t, 0.06 + 0.01 * t], n: 2.2, m: 'b', q: 'S', mir: 1, up: 1, lo: 1 });   // extra cargo pods under the bulbs
      if (U.jetpack > 0) {                                      // dorsal booster tank on the back
        const j = U.jetpack;
        add({ c: [0, 0.115, 0.2], r: [0.04 + 0.008 * j, 0.04 + 0.008 * j, 0.11 + 0.02 * j], n: 2.2, m: 'b', q: 'S', up: 1, lo: 1 });
        add({ c: [0, 0.115, 0.2 + 0.11 + 0.02 * j], r: [0.03 + 0.006 * j, 0.03 + 0.006 * j, 0.012], n: 2, m: 'glow', q: 'T', up: 1 });
      }
      if (M) {                                                  // weapon mods ride the gun nubs
        if (M.scope) add({ c: [0.084, -0.1, -0.44], r: [0.014, 0.014, 0.05], n: 2, m: 'acc', q: 'T', mir: 1 });
        if (M.coil) add({ c: [0.084, -0.138, -0.4], r: [0.04, 0.04, 0.012], n: 2, m: 'acc', q: 'T', mir: 1 });
        if (M.chamber) add({ c: [0.084, -0.138, -0.34], r: [0.04, 0.04, 0.045], n: 2.2, m: 'b', q: 'S', mir: 1 });
      }
    }
  } else if (kind === 'fighter') {
    const body = add({ c: [0, -0.03, 0], r: [0.075, 0.065, 0.5], n: 2.5, m: 'a', q: 'M', lo: 1 });
    add({ c: [0, 0.0, -0.2], r: [0.05, 0.06, 0.12], n: 2.2, m: 'glass', q: 'S', lo: 1 });                    // cockpit bubble
    add({ c: [0.21, -0.03, 0.18], r: [0.19, 0.018, 0.09], n: 2.6, rot: [-0.6, 0, 0], m: 'a', q: 'S', mir: 1, lo: 1 });   // swept wing paddles (tip x 0.37 as before)
    add({ c: [0, 0.05, 0.36], r: [0.014, 0.096, 0.12], n: 2, rot: [0, 0.18, 0], m: 'b', q: 'T', lo: 1 });    // tail fin (top .145 as before)
    add({ c: [0.039, -0.0535, 0.42], r: [0.04, 0.04, 0.09], n: 2.2, m: 'b', q: 'T', mir: 1, lo: 1 });        // engine pods (at the thrusters)
    add({ c: [0.039, -0.0535, 0.508], r: [0.028, 0.028, 0.012], n: 2, m: 'glow', q: 'X', mir: 1 });
    add({ c: [0, -0.1, -0.3], r: [0.035, 0.0465, 0.06], n: 2.2, m: 'b', q: 'X', lo: 1 });                   // landing pads (lowest -0.143 as before)
    add({ c: [0.12, -0.1, 0.28], r: [0.035, 0.0465, 0.06], n: 2.2, m: 'b', q: 'X', mir: 1, lo: 1 });
    add(stripeOf(body, 0.05, 0.026)).q = 'B';
  } else {
    const body = add({ c: [0, -0.02, 0], r: [0.095, 0.09, 0.5], n: 2.5, m: 'a', q: 'L', lo: 1 });
    add({ c: [0, 0.126, -0.18], r: [0.09, 0.19, 0.16], n: 2.2, m: 'glass', q: 'N', lo: 1 });                 // tall bubble (top .316 as before)
    add({ c: [0, -0.19, 0.06], r: [0.13, 0.128, 0.3], n: 2.4, m: 'b', q: 'N', lo: 1 });                      // soft skirt (lowest -0.315 as before)
    add({ c: [0.29, -0.04, 0.12], r: [0.085, 0.08, 0.36], n: 2.3, m: 'a', q: 'S', mir: 1, lo: 1 });          // twin nacelles (width .375 as before)
    add({ c: [0.19, -0.03, 0.14], r: [0.11, 0.02, 0.1], n: 2.6, m: 'b', q: 'T', mir: 1, lo: 1 });            // pylons
    add({ c: [0.044, -0.1, 0.42], r: [0.042, 0.045, 0.085], n: 2.2, m: 'b', q: 'T', mir: 1 });               // tail engine pods (at the thrusters)
    add({ c: [0.044, -0.1131, 0.505], r: [0.03, 0.03, 0.012], n: 2, m: 'glow', q: 'X', mir: 1 });
    add({ c: [0.04, -0.095, -0.45], r: [0.022, 0.022, 0.05], n: 2, m: 'b', q: 'X', mir: 1 });                // gun nubs
    add(stripeOf(body, 0.02, 0.028)).q = 'B';
  }
  return { B, shield: !!(o && o.up && o.up.shield > 0) };
}

function buildRaw(T, kind, lod, o) {
  const rec = recipe(kind, o), lit = { p: [], c: [], n: [] }, emi = { p: [], c: [], n: [] };
  const L = lod === 'lo', ql = lod === 'hi' && kind === 'hauler' ? 'hx' : lod;
  for (const b of rec.B) {
    if (L && !b.lo) continue;
    const tgt = b.m === 'glow' ? emi : lit;
    blobTris(T, b, ql, tgt);
    if (b.mir) blobTris(T, Object.assign({}, b, { c: [-b.c[0], b.c[1], b.c[2]], rot: b.rot ? [-b.rot[0], b.rot[1], -b.rot[2]] : undefined }), ql, tgt);
  }
  if (rec.shield) ringTris(T, [0, -0.04, 0.04], 0.24, 0.006, 'acc', lit);
  const thr = THR[kind].map((a) => a.slice());
  if (kind === 'hauler' && o && o.up) for (let t = 1; t <= o.up.engine; t++) {
    const z = 0.37 + (t - 1) * 0.025, rz = 0.07 + 0.012 * t;
    thr.push([0, 0.075 + (t - 1) * 0.04, z + rz + 0.02], [0, -0.215 - (t - 1) * 0.04, z + rz + 0.02]);
  }
  return { lit, emi: emi.p.length ? emi : null, thr, mz: MUZ[kind] };
}

// shared with ship-village.js (golum): blobs [{ c, r, n, rot, q, mir, rgb, rgb2 }] -> one BufferGeometry (position + colour, non-indexed)
export function plushGeometry(T, blobs, lod) {
  const d = { p: [], c: [], n: [] };
  for (const b of blobs) {
    blobTris(T, b, lod || 'hi', d);
    if (b.mir) blobTris(T, Object.assign({}, b, { c: [-b.c[0], b.c[1], b.c[2]], rot: b.rot ? [-b.rot[0], b.rot[1], -b.rot[2]] : undefined }), lod || 'hi', d);
  }
  return geoOf(T, d);
}
function geoOf(T, d) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(d.p), 3));
  g.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(d.c), 3));
  if (d.n && d.n.length === d.p.length) g.setAttribute('normal', new T.Float32BufferAttribute(new Float32Array(d.n), 3));
  return g;
}

function assemble(T, kind, lod, o) {
  const raw = buildRaw(T, kind, lod, o);
  const lit = geoOf(T, raw.lit), emi = raw.emi ? geoOf(T, raw.emi) : null;
  const mats = makeMaterials(T, { flex: false });
  const group = new T.Group();
  const m1 = new T.Mesh(lit, mats.lit); m1.frustumCulled = false; group.add(m1);
  if (emi) { const m2 = new T.Mesh(emi, mats.emissive); m2.frustumCulled = false; group.add(m2); }
  group.userData.thrusters = raw.thr.map((a) => new T.Vector3(a[0], a[1], a[2]));
  group.userData.gunMuzzles = raw.mz.map((a) => new T.Vector3(a[0], a[1], a[2]));
  group.userData.norm = { x: 0, y: 0, z: 0, s: 1 };
  group.userData.kind = kind;
  group.userData.triangles = (lit.attributes.position.count + (emi ? emi.attributes.position.count : 0)) / 3;
  return group;
}

export const HULL_KINDS = ['hauler', 'fighter', 'explorer'];

const clampT = v => Math.max(0, Math.min(3, v | 0));
function norm(opts) {
  const U = (opts && opts.upgrades) || {}, M = (opts && opts.mods) || {};
  const up = { engine: clampT(U.engine), shield: clampT(U.shield), cargo: clampT(U.cargo), jetpack: clampT(U.jetpack) };
  const mods = { scope: !!M.scope, coil: !!M.coil, chamber: !!M.chamber };
  const any = up.engine || up.shield || up.cargo || up.jetpack || mods.scope || mods.coil || mods.chamber;
  return { up: any ? up : null, mods: any ? mods : null, up0: up, mods0: mods };
}
export function hullSignature(opts) {
  const kind = HULL_KINDS.indexOf(opts && opts.kind) >= 0 ? opts.kind : 'hauler', n = norm(opts), u0 = n.up0, m = n.mods0;
  return kind + '|e' + u0.engine + 's' + u0.shield + 'c' + u0.cargo + 'j' + u0.jetpack + '|' + (m.scope ? 'S' : '') + (m.coil ? 'C' : '') + (m.chamber ? 'H' : '');
}

export function buildHull(THREE, opts) {
  const kind = HULL_KINDS.indexOf(opts && opts.kind) >= 0 ? opts.kind : 'hauler';
  const low = !!(opts && opts.lod === 'low');
  const n = kind === 'hauler' ? norm(opts) : null;
  const o = n ? { up: n.up, mods: n.mods } : null;
  const group = assemble(THREE, kind, low ? 'lo' : 'hi', o);
  if (!low) {
    let lo = null;
    Object.defineProperty(group, 'lo', { enumerable: false, configurable: true, get() { return lo || (lo = assemble(THREE, kind, 'lo', o)); } });
  }
  return group;
}
