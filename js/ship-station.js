// ship-station.js — the 7/11 space station (docs/ship-mode.md rev 22 B).
//
//   createStation(engine, L, opts) -> station
//   Model units: 1 unit = 1 L (the ship's length); the group is scaled by L, so "station-local" coordinates below are in L.
//   Frame: +Z = out of the hangar mouth, -Z = the engines, +Y = up (deck floor at y = 0), spine on the Z axis.
//
//   station.group               THREE.Group in engine.scene (hidden until setVisible(true))
//   station.update(t, dt, shipWorldPos)   orbit (2.2 x coreR around engine.blackHole.pos, xz plane) + yaw sway + ring spin + lights + NPC idle
//   station.pos / .quat         live references (group.position / group.quaternion);   station.vel = world velocity (units/s)
//   station.length (world)  station.lenL (in L)  station.unit = L   station.rescale()  re-read refR (call after boarding) and rebuild if it changed
//   station.mouth  { pos, dir (out of the bay), halfW, halfH (world), trigger(shipPos)->bool }   pos = centre of the opening
//   station.pads   [{ pos (world, ship-origin height), quat (nose into the bay), free:true }] x4
//   station.dockPath(i) / launchPath(i)   [Vector3 world] spaced points (dock: 60 L outside the mouth -> pad; launch: pad -> mouth + 24 L, then a straight lane out to 3 station half-lengths from the centre)
//   station.deck   { floorAt(worldPos,out?) -> { point, normal, height, inside }, walls:[{min,max,name,field?}] (station-local, L), bounds:{min,max} }
//   station.interior { stores:[storeLike], npcs:[{human,name,lines[3],pos,localPos}], mapPedestal:{pos,radius}, windows:[{pos,w,h}] }
//   station.interior.trade { pos, radius, buys:[stackKey], buyPrices:{key:gorCoin}, sells:[{id,item,n,price}], day }  TRADE terminal on the right wall (market seeded per UTC day; refresh(day?) rebuilds)
//   station.interior.shipyard { pos, radius, ships:[{kind,name,price,stats:{cruise,boost,cargo,guns,hp} (pct deltas vs hauler; guns absolute),blurb}] }  hangar-back alcove, 2 turntable display pads (fighter, explorer)
//   station.interior.questBoard { pos, radius, quests, setQuests([{title,reward,kind}]) }  'BOUNTIES' screen;  .landingFee (0)  .greetingLine(seed?) seeded PA line on dock
//   station.interior.cvs { id, name, pos, reviveWin, healWin (world), radius }  Q14b POKEMANS CVS on the right wall 
//   station.shelves  B-A25 deck shelves: the planet world's shelf API on the deck: { shelves:[{id,item,n,nMax,taken,pos(local)}], cart, heat, nearShelf(worldPos, worldR), grabShelf(id)->item, cartTotal(), checkout()->total, bust()->{items,total,fine,line}, restock() }
//   station.toLocal(v)/toWorld(v)  (local in L units)   station.setVisible(b)   station.stats {tris, meshes}   station.dispose()
import { STORE_NAME, STORE_DIMS, createStandaloneStore, createCvsProp, transformBoxes, fillStoreRecord } from './ship-world.js';
import * as lingo from './ship-lingo.js';
import { createHuman } from './ship-human.js';
import { weaponSetFor, generateWeapon } from './ship-weapons.js';
import { makeMarket } from './ship-space.js';
import { buildHull } from './ship-hull.js';
import { fmt } from './ship-craft.js';
import { GORBALL_TIERS, FRIES_TIERS, partsMenu } from './ship-items.js';
import { softMat, glowMat, unlitMat, bevelTemplate, TONES, mixHex } from './ship-look.js';

const HW = 4.5, HH = 4.8, HD = 26;          // hangar inner half-width, height, depth (L)
const MOUTH_HW = 4.5, MOUTH_HH = 2.4;       // mouth half extents (opening is 9 x 4.8 L; centre y = 2.4)
const HUMAN_H = 0.09;                 // station deck is its own space, modelled at the old human size (ship-scale.js H_RATIO governs planets)

// ship-look.js ramp (dusk-lav) + the accent: the hangar is hull tones + ONE accent (W2-W A3: the old cyan / violet / amber light colours are the accent and its light tone now)
const C = { hull: mixHex(TONES.dark, TONES.shelfD, 0.55), hull2: mixHex(TONES.dark, TONES.shelfD, 0.3), hull3: TONES.dark, panel: mixHex(TONES.shelfD, TONES.floor, 0.3), violet: TONES.accent, cyan: TONES.glow, mag: TONES.accent, amber: TONES.glow, white: TONES.wall, floor: mixHex(TONES.floor, TONES.mid, 0.3), wall: mixHex(TONES.shelfD, TONES.mid, 0.3), dark: mixHex(TONES.dark, 0x000000, 0.4) };

function mul(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const VERT_LIGHT = /* glsl */`
uniform float uPx; uniform float uH;
varying vec3 vC; varying vec2 vUv;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vC = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    vC = instanceColor;
  #endif
  vec4 c = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float s = length(instanceMatrix[0].xyz) * length(modelViewMatrix[0].xyz);
  vec4 mv = modelViewMatrix * c;
  float minS = uPx * 2.0 * max(-mv.z, 0.0001) / (projectionMatrix[1][1] * uH);
  float size = max(s, minS);
  mv.xy += position.xy * size;
  vUv = position.xy * 2.0;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const FRAG_LIGHT = /* glsl */`
varying vec3 vC; varying vec2 vUv;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  float r = length(vUv);
  if (r > 1.0) discard;
  float g = pow(1.0 - r, 2.0) * 1.1 + smoothstep(0.55, 0.0, r) * 1.4;
  gl_FragColor = vec4(vC * g * 2.2, min(1.0, g));
}`;

// ── merged vertex-coloured soup (positions + colours + normals) ──
// Boxes go through ship-look.js bevelTemplate (rounded, smooth normals, cached by dims + radius) when every side is >= BEVEL_MIN L; thinner strips / panels stay plain boxes (flat normals).
const FLAT = 0.0015;      // W4d-W: top of every painted deck line / disc (L)
const BEVEL_MIN = 0.4, BEVEL_MAX = 0.06, BEVEL_BIG = 0.18;      // BEVEL_BIG (W4d-W): slabs / walls / bezels >= 1 L thick get a visible round edge      // L (the station is modelled in ship lengths)
// W4d-W: ship-look.js rboxEmit (m = 1) spans each corner octant from the face's far corner to the flat region's NEAR corner, so on a long slab the top / wall faces became a hip roof (deck 0.005-0.021 L under the flat y = 0,
// hangar walls bulging). This builds the rounded box with a real flat middle: 4 (m = 1) or 6 (m = 2) lines per axis, welded smooth normals on the arcs, cached by dims + radius + seg.
const FULLBOX = new Map();
function fullBox(w, h, d, r, seg) {
  const key = [w, h, d, r, seg].map((v) => Math.round(v * 1000)).join('|'); let tp = FULLBOX.get(key); if (tp) return tp;
  const hs = [w / 2, h / 2, d / 2], pos = [], nrm = [], rr = Math.min(r, hs[0] * 0.999, hs[1] * 0.999, hs[2] * 0.999);
  const line = (hh) => { const lo = []; for (let k = seg; k >= 0; k--) lo.push(-(hh - rr) - rr * Math.tan(Math.PI / 4 * k / seg)); return lo.concat(lo.map((x) => -x).reverse()); };
  const pt = (ax, sg, iu, iv, U, V) => {
    const P = [0, 0, 0]; P[ax] = sg * hs[ax]; P[(ax + 1) % 3] = U[iu]; P[(ax + 2) % 3] = V[iv];
    const n = [0, 0, 0], q = [0, 0, 0]; for (let i = 0; i < 3; i++) { const e = hs[i] - rr, c = Math.max(-e, Math.min(e, P[i])); n[i] = P[i] - c; q[i] = c; }
    const l = Math.hypot(n[0], n[1], n[2]) || 1; for (let i = 0; i < 3; i++) { n[i] /= l; q[i] += rr * n[i]; }
    return [q, n];
  };
  for (let ax = 0; ax < 3; ax++) { const U = line(hs[(ax + 1) % 3]), V = line(hs[(ax + 2) % 3]);
    for (const sg of [-1, 1]) for (let iu = 0; iu + 1 < U.length; iu++) for (let iv = 0; iv + 1 < V.length; iv++) {
      const A = pt(ax, sg, iu, iv, U, V), B = pt(ax, sg, iu + 1, iv, U, V), C = pt(ax, sg, iu + 1, iv + 1, U, V), D = pt(ax, sg, iu, iv + 1, U, V);
      for (const t of (sg > 0 ? [[A, B, C], [A, C, D]] : [[A, C, B], [A, D, C]])) for (const v of t) { pos.push(...v[0]); nrm.push(...v[1]); }
    } }
  tp = { pos: new Float32Array(pos), nrm: new Float32Array(nrm) }; FULLBOX.set(key, tp); return tp;
}
function makeSoup(T) {
  const pos = [], col = [], nrm = [], c = new T.Color(), v = new T.Vector3(), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), s = new T.Vector3(), p = new T.Vector3(), nv = new T.Vector3(), ones = new T.Vector3(1, 1, 1);
  const unit = new T.BoxGeometry(1, 1, 1).toNonIndexed().attributes.position.array;
  const soup = {
    geo(arr, hex, mat, br = 1) {                  // arr = non-indexed position array; flat normals per triangle
      c.set(hex); const r = c.r * br, g = c.g * br, b = c.b * br, t = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
      for (let i = 0; i + 8 < arr.length; i += 9) {
        for (let k = 0; k < 3; k++) { t[k].set(arr[i + k * 3], arr[i + k * 3 + 1], arr[i + k * 3 + 2]); if (mat) t[k].applyMatrix4(mat); pos.push(t[k].x, t[k].y, t[k].z); col.push(r, g, b); }
        nv.subVectors(t[1], t[0]).cross(v.subVectors(t[2], t[0])).normalize(); for (let k = 0; k < 3; k++) nrm.push(nv.x, nv.y, nv.z);
      }
    },
    smooth(P, N, hex, br = 1) {                  // B-A13: raw triangles with the caller's smooth normals (fillets / coves)
      c.set(hex); for (let i = 0; i < P.length; i += 3) { pos.push(P[i], P[i + 1], P[i + 2]); nrm.push(N[i], N[i + 1], N[i + 2]); col.push(c.r * br, c.g * br, c.b * br); }
    },
    // centre box with optional Euler rotation
    cbox(w, h, d, cx, cy, cz, hex, br = 1, rx = 0, ry = 0, rz = 0) {
      e.set(rx, ry, rz); q.setFromEuler(e); p.set(cx, cy, cz);
      if (Math.min(w, h, d) >= BEVEL_MIN) {
        const rr0 = Math.min(Math.min(w, h, d) >= 1 ? BEVEL_BIG : BEVEL_MAX, 0.3 * Math.min(w, h, d)), tp = soup.full && (Math.max(w, h, d) > 6 || Math.min(w, h, d) >= 1) ? fullBox(w, h, d, rr0, 1) : bevelTemplate(w, h, d, rr0, 1), P = tp.pos, N = tp.nrm; m.compose(p, q, ones); c.set(hex);
        for (let i = 0; i < P.length; i += 3) { v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(m); pos.push(v.x, v.y, v.z); nv.set(N[i], N[i + 1], N[i + 2]).applyQuaternion(q); nrm.push(nv.x, nv.y, nv.z); col.push(c.r * br, c.g * br, c.b * br); }
        return;
      }
      s.set(w, h, d); m.compose(p, q, s);
      soup.geo(unit, hex, m, br);
    },
    // min/max box
    bx(x0, x1, y0, y1, z0, z1, hex, br = 1) { soup.cbox(x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, hex, br); },
    shape(geometry, hex, mat, br = 1) { const g = geometry.index ? geometry.toNonIndexed() : geometry; soup.geo(g.attributes.position.array, hex, mat, br); g.dispose(); },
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

function signCanvas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const x = c.getContext('2d');
  // top half: the 7/11 sign
  x.fillStyle = '#120c1c'; x.fillRect(0, 0, 1024, 256);
  x.font = '900 200px "Arial Black", Impact, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = '#ff5ce1'; x.shadowBlur = 40; x.fillStyle = '#fff2fb'; x.fillText(STORE_NAME, 512, 140);
  x.shadowBlur = 0; x.strokeStyle = '#8a3cff'; x.lineWidth = 12; x.strokeRect(8, 8, 1008, 240);
  x.strokeStyle = '#5ce8ff'; x.lineWidth = 3; x.strokeRect(22, 22, 980, 212);
  // bottom half: the black hole seen from a window
  const g = x.createLinearGradient(0, 256, 0, 512); g.addColorStop(0, '#05030a'); g.addColorStop(1, '#0c0618');
  x.fillStyle = g; x.fillRect(0, 256, 1024, 256);
  const rng = mul(7);
  for (let i = 0; i < 160; i++) { x.fillStyle = 'rgba(255,255,255,' + (0.2 + rng() * 0.6) + ')'; x.fillRect(rng() * 1024, 256 + rng() * 256, 1.5, 1.5); }
  x.save(); x.translate(512, 384);
  for (let k = 0; k < 6; k++) {
    x.beginPath(); x.ellipse(0, 0, 330 - k * 22, 38 - k * 3, -0.08, 0, Math.PI * 2);
    x.strokeStyle = ['#ff9a4d', '#ffb86b', '#ff5ce1', '#b36cff', '#8a3cff', '#5ce8ff'][k]; x.globalAlpha = 0.55; x.lineWidth = 14 - k; x.shadowColor = x.strokeStyle; x.shadowBlur = 24; x.stroke();
  }
  x.globalAlpha = 1; x.shadowBlur = 0; x.fillStyle = '#000'; x.beginPath(); x.arc(0, 0, 92, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#d7a2ff'; x.lineWidth = 4; x.beginPath(); x.arc(0, 0, 94, 0, Math.PI * 2); x.stroke();
  x.restore();
  return c;
}

const CLERK_LINES = ['Welcome aboard. Prices are higher up here; so is the view.', 'Orbit is a lifestyle. Also a delivery surcharge.', 'Come back in one piece. The hangar floor is hard to clean.'];
const NPC_DEF = [
  { name: 'Vess', color: 0x5CE8FF, lines: ['Mind the field at the mouth. It is thinner than it looks.', 'I came here to fix one thing. That was a year ago.', 'The hole does not care about you. Weirdly comforting.'] },
  { name: 'Pim', color: 0xFF5CE1, lines: ['Everything pulls toward it. I just try to pull back.', 'The map table shows the whole galaxy. Do not breathe on it.', 'Tip: dock slowly. Or do not. I enjoy the show.'] },
  { name: 'Roan', color: 0xFFC46B, lines: ['This is the best job in the dark. Free coffee.', 'Four pads, one wrench. We make it work.', 'You flew in like you meant it. Nice.'] },
];

const SHIPS = [
  { kind: 'fighter', name: 'Wasp-class Fighter', price: 1800, stats: { cruise: 25, boost: 40, cargo: -50, guns: 2, hp: -20 }, blurb: 'Fast, twitchy, armed. Bring less luggage.' },
  { kind: 'explorer', name: 'Drifter Explorer', price: 2600, stats: { cruise: 10, boost: 20, cargo: -25, guns: 0, hp: 15 }, blurb: 'Long legs and a big window. Scanners included.' },
];
const PA_LINES = ['Docking complete. Please keep limbs inside the hangar.', 'Welcome to the 7/11. We never close; we only orbit.', 'Reminder: the black hole is not a shortcut.', 'Landing fee waived. Tipping the clerk is not.', 'Pad cleared. Mind the field on your way out.', 'Attention: someone left a wrench on pad three.'];
const QCOL = { mine: '#ffc46b', scout: '#5ce8ff', trade: '#8aff9c', bounty: '#ff5ce1' };
function textCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function yardSignCanvas() {
  const c = textCanvas(1024, 160), x = c.getContext('2d');
  x.fillStyle = '#120c1c'; x.fillRect(0, 0, 1024, 160); x.strokeStyle = '#5ce8ff'; x.lineWidth = 6; x.strokeRect(6, 6, 1012, 148);
  x.font = '900 104px "Arial Black", Impact, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = '#5ce8ff'; x.shadowBlur = 26; x.fillStyle = '#eafcff'; x.fillText('SHIPYARD', 512, 84);
  return c;
}
function questCanvas(quests) {
  const c = textCanvas(512, 576), x = c.getContext('2d');
  x.fillStyle = '#0d0818'; x.fillRect(0, 0, 512, 576); x.strokeStyle = '#ff5ce1'; x.lineWidth = 6; x.strokeRect(5, 5, 502, 566);
  x.font = '900 56px "Arial Black", Impact, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = '#ff5ce1'; x.shadowBlur = 18; x.fillStyle = '#ffe9fa'; x.fillText('BOUNTIES', 256, 48); x.shadowBlur = 0;
  x.textAlign = 'left'; const q = quests || [];
  if (!q.length) { x.font = '28px sans-serif'; x.fillStyle = '#8a7aa8'; x.fillText('No bounties posted.', 36, 140); }
  q.slice(0, 5).forEach((o, i) => {
    const y = 92 + i * 94, col = QCOL[o.kind] || '#d7a2ff';
    x.fillStyle = 'rgba(138,60,255,0.16)'; x.fillRect(20, y, 472, 84); x.fillStyle = col; x.fillRect(20, y, 6, 84);
    x.font = 'bold 26px sans-serif'; x.fillStyle = '#f4f8ff'; let t = String(o.title || '?'); while (t.length > 3 && x.measureText(t).width > 440) t = t.slice(0, -2);
    x.fillText(t, 38, y + 28); x.font = '22px sans-serif'; x.fillStyle = col; x.fillText(String(o.kind || '').toUpperCase(), 38, y + 62);
    x.textAlign = 'right'; x.fillStyle = '#ffc46b'; x.fillText(typeof o.reward === 'number' ? fmt(o.reward) : String(o.reward == null ? '' : o.reward), 480, y + 62); x.textAlign = 'left';
  });
  return c;
}

export function createStation(engine, L, opts) {
  opts = opts || {};
  const T = engine.THREE, scene = engine.scene, root = engine.root;
  L = L > 0 ? L : 0.03;
  const group = new T.Group(); group.name = 'ship-station'; group.visible = false; group.scale.setScalar(L);
  scene.add(group);

  const st = {
    group, unit: L, lenL: 0, length: 0, pos: group.position, quat: group.quaternion, vel: new T.Vector3(),
    mouth: { pos: new T.Vector3(), dir: new T.Vector3(0, 0, 1), halfW: MOUTH_HW * L, halfH: MOUTH_HH * L, trigger: null },
    pads: [], deck: { walls: [], bounds: { min: new T.Vector3(), max: new T.Vector3() }, floorAt: null },
    interior: { stores: [], npcs: [], mapPedestal: { pos: new T.Vector3(), radius: 0.45 * L }, windows: [], landingFee: 0, greetingLine: null, shipyard: { pos: new T.Vector3(), radius: 3 * L, ships: SHIPS }, questBoard: { pos: new T.Vector3(), radius: 0.6 * L, quests: [], setQuests: null }, trade: { pos: new T.Vector3(), radius: 0.6 * L, buys: [], buyPrices: {}, sells: [], day: 0, refresh: null } },
    stats: { tris: 0, meshes: 0 },
  };
  const uTime = { value: 0 }, uPx = { value: 6.5 }, uH = { value: 900 };
  const matLit = softMat(T, null, { ambient: 0.5 }), matEmi = glowMat(T, uTime);      // ship-look.js: the same light rig + toon ramp as the planet buildings (brighter ambient: the hangar has no sky)
  const matLight = new T.ShaderMaterial({ vertexShader: VERT_LIGHT, fragmentShader: FRAG_LIGHT, uniforms: { uPx, uH }, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
  const tex = new T.CanvasTexture(signCanvas()); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  const matSign = unlitMat(T, { map: tex, toneMapped: false, side: T.DoubleSide });
  const matField = unlitMat(T, { color: C.cyan, transparent: true, opacity: 0.07, depthWrite: false, side: T.DoubleSide });
  const quadGeo = new T.PlaneGeometry(1, 1);
  // shipyard sign + bounties screen (2 draws) + 2 display hulls
  const yardTex = new T.CanvasTexture(yardSignCanvas()); yardTex.colorSpace = T.SRGBColorSpace;
  const yardSign = new T.Mesh(quadGeo, unlitMat(T, { map: yardTex, toneMapped: false })); yardSign.name = 'station-yard-sign'; yardSign.frustumCulled = false;
  let qTex = new T.CanvasTexture(questCanvas([])); qTex.colorSpace = T.SRGBColorSpace;
  const qMat = unlitMat(T, { map: qTex, toneMapped: false });
  const questMesh = new T.Mesh(quadGeo, qMat); questMesh.name = 'station-bounties'; questMesh.frustumCulled = false; questMesh.rotation.y = -Math.PI / 2;
  const yardHulls = SHIPS.map((sh) => { const g = new T.Group(); g.name = 'yard-' + sh.kind; let h = null; try { h = buildHull(T, { kind: sh.kind, lod: 'low' }); } catch (e) { h = null; } if (h) { const b = new T.Box3().setFromObject(h), sz = b.getSize(new T.Vector3()), c = b.getCenter(new T.Vector3()); const k = 2.6 / Math.max(sz.x, sz.y, sz.z, 1e-6); h.scale.multiplyScalar(k); h.position.set(-c.x * k, -c.y * k, -c.z * k); g.add(h); } return g; });
  group.add(yardSign, questMesh, ...yardHulls);

  // meshes (rebuilt geometry on rescale)
  const hullMesh = new T.Mesh(new T.BufferGeometry(), matLit); hullMesh.name = 'station-hull';
  const emiMesh = new T.Mesh(new T.BufferGeometry(), matEmi); emiMesh.name = 'station-emissive';
  const ring = new T.Group(); ring.name = 'station-ring';
  const ringMesh = new T.Mesh(new T.BufferGeometry(), matLit); ringMesh.name = 'station-ring-hull';
  const ringEmi = new T.Mesh(new T.BufferGeometry(), matEmi); ringEmi.name = 'station-ring-emissive';
  ring.add(ringMesh, ringEmi);
  const signMesh = new T.Mesh(new T.BufferGeometry(), matSign); signMesh.name = 'station-signs';
  const fieldMesh = new T.Mesh(quadGeo, matField); fieldMesh.name = 'station-field';
  let lightMesh = null, lightList = [], lightCol = null;
  [hullMesh, emiMesh, ringMesh, ringEmi, signMesh, fieldMesh].forEach((m) => { m.frustumCulled = false; });
  group.add(hullMesh, emiMesh, ring, signMesh, fieldMesh);

  // local frame helpers
  const _m4 = new T.Matrix4(), _inv = new T.Matrix4(), _v = new T.Vector3(), _v2 = new T.Vector3(), _q = new T.Quaternion(), _up = new T.Vector3(0, 1, 0);
  st.toWorld = (v, out) => (out || new T.Vector3()).copy(v).multiplyScalar(1).applyMatrix4(group.matrixWorld);
  st.toLocal = (v, out) => (out || new T.Vector3()).copy(v).applyMatrix4(_inv.copy(group.matrixWorld).invert());
  const toW = (x, y, z, out) => (out || new T.Vector3()).set(x, y, z).applyMatrix4(group.matrixWorld);

  // ── layout (set by build) ──
  let zF = 0, zR = 0, lenL = 0, padLocal = [], storeWalls = [];
  let cvp = null;                                 // Q14b POKEMANS CVS prop on the right wall (shares ss.assets)
  let ss = null;                                  // the standalone INTERGALACTIC 7/11 (x1.5 scale, rotated so its glass front faces +x into the hangar)
  const STORE_S = 1.5 * HUMAN_H / 1.75;           // L per metre
  const lay = { counter: new T.Vector3(), clerk: new T.Vector3(), ped: new T.Vector3(), yard: [new T.Vector3(), new T.Vector3()], quest: new T.Vector3(), trade: new T.Vector3(), npc: [] };

  // ── B-A25 deck shelves: the 7/11's stock racks on the hangar deck, left wall beside the store. One mechanism with the planet store: the object has the same
  // shape as world.nearShelf / grabShelf / cart / cartTotal / checkout / heat, so ship.js r28Grab / r28Checkout run on either. 8 bays: GOR BALL 1-3, 2 fries, 3 parts. ──
  const SH = { n: 8, bay: 0.15, x0: -4.47, x1: -4.31, cx: -4.38, base: 0.05, box: 0.028 };
  const STOCK_TONES = [TONES.accent, mixHex(TONES.accent, TONES.floor, 0.5), mixHex(TONES.accent, 0xFFFFFF, 0.5), TONES.wall, mixHex(TONES.floor, TONES.dark, 0.4)];      // A6: 3 accent tones + 2 neutrals (same palette as the planet 7/11 stock)
  const rUnitBox = () => { const tp = bevelTemplate(1, 1, 1, 0.2, 1), g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(tp.pos.slice(), 3)); g.setAttribute('normal', new T.BufferAttribute(tp.nrm.slice(), 3)); g.computeBoundingSphere(); return g; };      // rounded stock block (48 tris)
  const shelfBank = { shelves: [], cart: [], heat: 0, heatStore: null, lastCheckout: [], z0: 0, z1: 0 };
  let shelfMesh = null; const SH_ZERO = new T.Matrix4().makeScale(0, 0, 0), _sv = new T.Vector3();
  function shelfShow(sh, k, on) { if (shelfMesh) { shelfMesh.setMatrixAt(sh._base + k, on ? sh._slots[k] : SH_ZERO); shelfMesh.instanceMatrix.needsUpdate = true; } }
  (function initShelves() {
    const items = GORBALL_TIERS.concat([FRIES_TIERS[0], FRIES_TIERS[2]], partsMenu('station-711', 3));
    items.slice(0, SH.n).forEach((item, i) => shelfBank.shelves.push({ id: 'station-711-shelf' + i, storeId: 'station-711', item, n: 5, nMax: 5, taken: false, pos: new T.Vector3(), world: new T.Vector3(), _base: i * 7 + 1, _slots: [] }));
  })();
  shelfBank.layout = (zc) => {      // station-local; zc = deck z of the rack centre. Builds the instanced mesh once, re-poses it after every rebuild (the hangar z moves with the station length)
    const q = new T.Quaternion(), sc = new T.Vector3(), ps = new T.Vector3(), col = new T.Color(), m = new T.Matrix4();
    if (!shelfMesh) {
      shelfMesh = new T.InstancedMesh(rUnitBox(), new T.MeshBasicMaterial({ color: 0xffffff }), SH.n * 7); shelfMesh.name = 'station-shelves'; shelfMesh.frustumCulled = false;
      for (let i = 0; i < SH.n * 7; i++) shelfMesh.setColorAt(i, col.set(C.panel));
      group.add(shelfMesh);
    }
    shelfBank.z0 = zc - SH.n * SH.bay / 2; shelfBank.z1 = zc + SH.n * SH.bay / 2;
    shelfBank.shelves.forEach((sh, i) => {
      const zb = zc + (i - (SH.n - 1) / 2) * SH.bay;
      sh.pos.set(SH.cx, SH.base + 0.02, zb);
      m.compose(ps.set(SH.cx, SH.base / 2, zb), q, sc.set(SH.x1 - SH.x0, SH.base, SH.bay * 0.94)); shelfMesh.setMatrixAt(i * 7, m);
      shelfMesh.setColorAt(i * 7, col.set(C.panel));
      sh._slots.length = 0;
      for (let k = 0; k < 6; k++) {
        const mm = new T.Matrix4().compose(ps.set(SH.cx + (Math.floor(k / 3) - 0.5) * 0.065, SH.base + SH.box * 0.55, zb + (k % 3 - 1) * 0.042), q, sc.set(SH.box * 0.9, SH.box, SH.box * 0.9));
        sh._slots.push(mm); shelfMesh.setColorAt(sh._base + k, col.set(STOCK_TONES[(i + k) % 5]).multiplyScalar(1.15));
        shelfMesh.setMatrixAt(sh._base + k, k < sh.n ? mm : SH_ZERO);
      }
    });
    shelfMesh.instanceMatrix.needsUpdate = true; if (shelfMesh.instanceColor) shelfMesh.instanceColor.needsUpdate = true;
  };
  shelfBank.nearShelf = (wp, r) => {      // wp world position, r world radius; horizontal distance on the deck
    if (!wp) return null;
    const l = st.toLocal(wp, _sv), rl = r / L; let best = null, bd = rl * rl;
    if (Math.abs(l.y) > 0.4) return null;
    for (const sh of shelfBank.shelves) { if (sh.taken || sh.n <= 0) continue; const dx = l.x - sh.pos.x, dz = l.z - sh.pos.z, d2 = dx * dx + dz * dz; if (d2 < bd) { bd = d2; best = sh; } }
    return best;
  };
  shelfBank.grabShelf = (id) => {
    const sh = shelfBank.shelves.find((q) => q.id === id);
    if (!sh || sh.taken || sh.n <= 0) return null;
    sh.n--; shelfShow(sh, sh.n, false); if (sh.n <= 0) sh.taken = true;
    shelfBank.cart.push({ item: sh.item, shelfId: sh.id, storeId: sh.storeId });
    return sh.item;
  };
  shelfBank.cartTotal = () => shelfBank.cart.reduce((a, c) => a + ((c.item && c.item.price) || 0), 0);
  shelfBank.checkout = () => { const total = shelfBank.cartTotal(); shelfBank.lastCheckout = shelfBank.cart.map((c) => c.item); shelfBank.cart = []; shelfBank.heat = 0; return total; };
  shelfBank.bust = () => {      // left the deck with an unpaid cart: the stock goes back on the shelves, the fine is 1.5 x
    const items = shelfBank.cart.map((c) => c.item), total = shelfBank.cartTotal();
    for (const c of shelfBank.cart) { const sh = shelfBank.shelves.find((q) => q.id === c.shelfId); if (sh && sh.n < sh.nMax) { shelfShow(sh, sh.n, true); sh.n++; sh.taken = false; } }
    shelfBank.cart = []; shelfBank.heat = 0;
    return { store: st.interior.stores[0] || null, items, total, fine: Math.max(25, Math.round(total * 1.5)), line: 'STATION SECURITY · THAT CART WAS NOT PAID FOR.' };
  };
  shelfBank.restock = () => { if (shelfBank.cart.length) return; shelfBank.shelves.forEach((sh) => { for (let k = 0; k < sh.nMax; k++) shelfShow(sh, k, true); sh.n = sh.nMax; sh.taken = false; }); };
  st.shelves = shelfBank;

  function build(newLenL) {
    lenL = newLenL; st.lenL = lenL; st.length = lenL * L;
    zF = lenL / 2; zR = zF - HD;
    const B = makeSoup(T), E = makeSoup(T), RB = makeSoup(T), RE = makeSoup(T), rng = mul(711);
    const lights = []; lightList = lights;
    const lt = (x, y, z, size, hex, mode, phase, speed) => lights.push({ x, y, z, size, c: new T.Color(hex), mode: mode || 0, ph: phase || 0, sp: speed || 1 });
    const k = Math.max(1, lenL / 300), kw = Math.pow(k, 0.95);
    const cy = 2.4, WO = HW + 1.0;                 // spine centre height, hangar outer half width
    // ── hangar shell ──
    B.full = true;                                                                // W4d-W: hangar shell + bezel use true flat-middle rounded boxes (the hip-roof template only suits small boxes)
    B.bx(-WO, WO, -1.0, 0, zR - 1, zF, C.floor, 0.8);                           // floor slab (walkable top)
    B.bx(-WO, -HW, 0, HH + 1, zR - 1, zF, C.wall); B.bx(HW, WO, 0, HH + 1, zR - 1, zF, C.wall);
    B.bx(-WO, WO, HH, HH + 1, zR - 1, zF, C.wall, 0.8);                              // ceiling (B-A13: the hangar is two tones, wall + floor, plus the accent)
    B.bx(-HW, HW, 0, HH, zR - 1, zR, C.wall, 0.9);                               // back wall
    // B-A13 rounded shell: a concave R 0.6 L cove where each side wall and the back wall meet the ceiling (smooth normals, 8 segments). Walls / floor rects unchanged (visual only).
    { const R = 0.6, SG = 8, P = [], N = [], arc = (i) => i / SG * Math.PI / 2;
      for (const sx of [-1, 1]) for (let i = 0; i < SG; i++) { const a0 = arc(i), a1 = arc(i + 1), q = (a, z) => [[sx * (HW - R + R * Math.cos(a)), HH - R + R * Math.sin(a), z], [-sx * Math.cos(a), -Math.sin(a), 0]];
        const A = q(a0, zR), Bq = q(a0, zF), Cq = q(a1, zF), Dq = q(a1, zR); for (const t of [[A, Bq, Cq], [A, Cq, Dq]]) for (const v of t) { P.push(...v[0]); N.push(...v[1]); } }
      for (let i = 0; i < SG; i++) { const a0 = arc(i), a1 = arc(i + 1), q = (a, x) => [[x, HH - R + R * Math.sin(a), zR + R - R * Math.cos(a)], [0, -Math.sin(a), Math.cos(a)]];
        const A = q(a0, -HW + R), Bq = q(a0, HW - R), Cq = q(a1, HW - R), Dq = q(a1, -HW + R); for (const t of [[A, Bq, Cq], [A, Cq, Dq]]) for (const v of t) { P.push(...v[0]); N.push(...v[1]); } }
      B.smooth(P, N, C.wall, 0.8); }
    // mouth bezel: heavy frame
    B.bx(-WO - 0.6, -HW, -1.4, HH + 1.4, zF - 1.2, zF + 0.4, C.hull3); B.bx(HW, WO + 0.6, -1.4, HH + 1.4, zF - 1.2, zF + 0.4, C.hull3);
    B.bx(-WO - 0.6, WO + 0.6, HH, HH + 1.4, zF - 1.2, zF + 0.4, C.hull3);
    B.bx(-WO - 0.6, WO + 0.6, -1.4, -1.0, zF - 1.2, zF + 0.4, C.hull3);
    E.bx(-HW - 0.12, -HW + 0.02, 0, HH, zF + 0.41, zF + 0.5, C.mag); E.bx(HW - 0.02, HW + 0.12, 0, HH, zF + 0.41, zF + 0.5, C.mag);
    E.bx(-HW, HW, HH - 0.14, HH, zF + 0.41, zF + 0.5, C.mag); E.bx(-HW, HW, 0, 0.14, zF + 0.41, zF + 0.5, C.mag);
    B.full = false;
    // apron lip + landing guide beams
    B.bx(-HW - 0.4, HW + 0.4, -0.5, 0, zF + 0.4, zF + 8, C.hull2);
    E.bx(-HW, -HW + 0.18, 0.0, FLAT, zF + 0.4, zF + 8, C.mag); E.bx(HW - 0.18, HW, 0.0, FLAT, zF + 0.4, zF + 8, C.mag);
    E.bx(-0.08, 0.08, 0.0, FLAT, zF + 0.4, zF + 8, C.mag);
    // ceiling light panels, floor lane lines, pad rings
    for (let z = zR + 2; z < zF - 1; z += 4.2) { E.bx(-1.1, 1.1, HH - 0.06, HH, z, z + 1.6, C.white, 0.9); }      // one white panel row (the cyan side panels are gone)
    // W4d-W: painted lines are flat on the deck (top 0.0015 L = 0.017 H, inside the 0.02 H B3 limit); they were 0.04 L (0.44 H) ridges the walker stood inside
    E.bx(-HW + 0.3, -HW + 0.38, 0.0, FLAT, zR + 0.5, zF - 0.3, C.mag, 0.8); E.bx(HW - 0.38, HW - 0.3, 0.0, FLAT, zR + 0.5, zF - 0.3, C.mag, 0.8);
    E.bx(-0.06, 0.06, 0.0, FLAT, zR + 0.5, zF - 0.3, C.mag, 0.6);
    
    // pads
    padLocal = [new T.Vector3(-1.7, 0.25, zF - 8), new T.Vector3(1.7, 0.25, zF - 8), new T.Vector3(-1.7, 0.25, zF - 16), new T.Vector3(1.7, 0.25, zF - 16)];
    padLocal.forEach((p) => {
      B.shape(new T.CylinderGeometry(1.15, 1.25, 0.002, 28), C.wall,  new T.Matrix4().makeTranslation(p.x, -0.0006, p.z));      // W4d-W: flush painted disc (was a 0.12 L = 1.3 H drum the walker stood inside)
      const tm = new T.Matrix4().makeScale(1, 1, 0.03).premultiply(new T.Matrix4().makeRotationX(Math.PI / 2)).premultiply(new T.Matrix4().makeTranslation(p.x, 0, p.z));
      E.shape(new T.TorusGeometry(1.0, 0.05, 6, 40), C.mag, tm);
      E.bx(p.x - 0.5, p.x + 0.5, 0.0, FLAT, p.z - 0.03, p.z + 0.03, C.mag, 0.8); E.bx(p.x - 0.03, p.x + 0.03, 0.0, FLAT, p.z - 0.5, p.z + 0.5, C.mag, 0.8);
      for (let k = 0; k < 8; k++) { const a = k / 8 * 6.2832 + 0.39; lt(p.x + Math.cos(a) * 1.1, 0.22, p.z + Math.sin(a) * 1.1, 0.07, C.mag, 4, k / 8, 0.5); }
    });
    // ── store zone (left wall), map pedestal (right wall), clerk ──
    const cz = zF - 11;
    // the INTERGALACTIC 7/11 (ship-world.js standalone store) fills the left wall here; see layoutNpcs()
    lay.ped.set(3.7, 0, cz);
    // TRADE terminal: amber screen on the right wall, on the right wall
    lay.trade.set(HW - 0.12, 1.3, cz + 3.6);
    B.bx(HW - 0.1, HW - 0.04, 0.7, 1.9, cz + 3.6 - 0.7, cz + 3.6 + 0.7, C.hull3);
    E.bx(HW - 0.14, HW - 0.1, 0.8, 1.8, cz + 3.6 - 0.6, cz + 3.6 + 0.6, C.amber, 0.9);
    E.bx(HW - 0.15, HW - 0.1, 1.85, 1.9, cz + 3.6 - 0.7, cz + 3.6 + 0.7, C.cyan, 0.9);
    lt(HW - 0.3, 1.3, cz + 3.6, 0.1, C.amber, 4, 0.3, 0.6);
    { const sz0 = cz - 2.8 - SH.n * SH.bay / 2, sz1 = cz - 2.8 + SH.n * SH.bay / 2; E.bx(SH.x1 - 0.012, SH.x1, SH.base - 0.004, SH.base + 0.004, sz0, sz1, C.cyan, 0.9); E.bx(SH.x0, SH.x0 + 0.012, 0.0, 0.1, sz0 - 0.02, sz0, C.violet, 0.8); E.bx(SH.x0, SH.x0 + 0.012, 0.0, 0.1, sz1, sz1 + 0.02, C.violet, 0.8); }      // B-A25: shelf rack accent edge + end posts
    B.shape(new T.CylinderGeometry(0.1, 0.13, 0.05, 10), C.hull2, new T.Matrix4().makeTranslation(3.7, 0.025, cz));
    B.shape(new T.CylinderGeometry(0.05, 0.08, 0.04, 10), C.violet, new T.Matrix4().makeTranslation(3.7, 0.07, cz), 0.8);
    E.shape(new T.TorusGeometry(0.08, 0.006, 4, 16), C.cyan, new T.Matrix4().makeRotationX(Math.PI / 2).premultiply(new T.Matrix4().makeTranslation(3.7, 0.12, cz)));
    E.shape(new T.OctahedronGeometry(0.035), C.mag, new T.Matrix4().makeTranslation(3.7, 0.17, cz));
    lt(3.7, 0.17, cz, 0.09, C.mag, 4, 0, 0.6);
    // ── shipyard alcove (back wall): two display pads + sign; bounties screen ──
    const yx = [-2.8, 2.8], yz = zR + 3.2;
    yx.forEach((px, i) => {
      B.shape(new T.CylinderGeometry(1.5, 1.6, 0.002, 32), C.wall, new T.Matrix4().makeTranslation(px, -0.0006, yz));
      E.shape(new T.TorusGeometry(1.35, 0.05, 6, 44), C.mag, new T.Matrix4().makeScale(1, 1, 0.03).premultiply(new T.Matrix4().makeRotationX(Math.PI / 2)).premultiply(new T.Matrix4().makeTranslation(px, 0, yz)));
      B.bx(px - 1.5, px + 1.5, 0, 3.2, zR + 0.01, zR + 0.06, C.hull3);
      E.bx(px - 1.5, px + 1.5, 3.2, 3.26, zR + 0.06, zR + 0.1, C.cyan, 0.8);
      lt(px, 0.24, yz + 1.4, 0.09, C.mag, 4, i * 0.5, 0.5);
      lay.yard[i].set(px, 1.6, yz); yardHulls[i].position.copy(lay.yard[i]);
    });
    yardSign.scale.set(5, 0.78, 1); yardSign.position.set(0, 3.9, zR + 0.12);      // B-A13: clear of the back cove (starts at y 4.2)
    const qz = cz - 8;
    B.bx(HW - 0.1, HW - 0.04, 0.5, 2.5, qz - 0.95, qz + 0.95, C.hull3); E.bx(HW - 0.14, HW - 0.1, 2.5, 2.56, qz - 0.95, qz + 0.95, C.mag, 0.9);
    questMesh.scale.set(1.8, 2.0, 1); questMesh.position.set(HW - 0.16, 1.5, qz); lay.quest.set(HW - 0.16, 1.5, qz);
    // back wall: bulkhead door + banners
    B.bx(-1.0, 1.0, 0, 1.8, zR + 0.01, zR + 0.1, C.hull3); E.bx(-0.9, -0.85, 0.02, 1.7, zR + 0.1, zR + 0.14, C.violet); E.bx(0.85, 0.9, 0.02, 1.7, zR + 0.1, zR + 0.14, C.violet); E.bx(-0.9, 0.9, 1.66, 1.7, zR + 0.1, zR + 0.14, C.violet);
    // ── exterior spine: sections, collars ──
    let z = zR - 1; const zE = -lenL / 2 + 16 * kw;
    const sections = [];
    while (z > zE + 6) {
      const l = Math.min(z - zE, (14 + rng() * 26) * k), w = (4.6 + rng() * 1.6) * kw, h = (6.0 + rng() * 2.2) * kw;
      sections.push({ z0: z - l, z1: z, w, h }); z -= l;
    }
    sections.forEach((s, i) => {
      const yc = cy + (i % 2 ? 0.1 : -0.1);
      B.bx(-s.w, s.w, yc - s.h / 2, yc + s.h / 2, s.z0, s.z1, i % 2 ? C.hull : C.hull2);
      B.bx(-s.w - 0.4 * kw, s.w + 0.4 * kw, yc - s.h / 2 - 0.4 * kw, yc + s.h / 2 + 0.4 * kw, s.z1 - 1.6 * kw, s.z1, C.hull3);        // collar
      E.bx(-s.w - 0.41 * kw, s.w + 0.41 * kw, yc + s.h / 2 - 0.25 * kw, yc + s.h / 2 - 0.12 * kw, s.z1 - 1.5 * kw, s.z1 - 0.1, C.violet, 0.8);
      // top hull plates
      B.bx(-s.w * 0.7, s.w * 0.7, yc + s.h / 2, yc + s.h / 2 + 0.35 * kw, s.z0 + 1, s.z1 - 2.5 * kw, C.panel);
      // side window rows
      for (let zz = s.z0 + 1.5 * kw; zz < s.z1 - 2.5 * kw; zz += 2.4 * kw) {
        if (rng() < 0.2) continue;
        const col = rng() < 0.8 ? C.amber : C.cyan;
        E.bx(s.w, s.w + 0.07 * kw, yc - 0.2 * kw, yc + 0.2 * kw, zz, zz + 1.1 * kw, col, 0.8); E.bx(-s.w - 0.07 * kw, -s.w, yc - 0.2 * kw, yc + 0.2 * kw, zz, zz + 1.1 * kw, col, 0.8);
      }
      // accent edge strips
      E.bx(s.w - 0.05, s.w + 0.05 * kw, yc - s.h / 2 + 0.3 * kw, yc - s.h / 2 + 0.42 * kw, s.z0 + 0.5, s.z1 - 2 * kw, C.violet, 0.7); E.bx(-s.w - 0.05 * kw, -s.w + 0.05, yc - s.h / 2 + 0.3 * kw, yc - s.h / 2 + 0.42 * kw, s.z0 + 0.5, s.z1 - 2 * kw, C.violet, 0.7);
    });
    // hab pods stuck to the sides + sensor domes
    for (let i = 0; i < 12; i++) {
      const sd = i % 2 ? 1 : -1, zz = zR - 12 - rng() * (zR - zE - 30), w = (2 + rng() * 2.5) * kw, h = (1.6 + rng() * 2.2) * kw, d = (4 + rng() * 6) * kw, xo = 5.4 * kw + 1.2 * kw + w / 2;
      B.cbox(w, h, d, sd * xo, cy + (rng() - 0.5) * 3 * kw, zz, C.panel); E.bx(sd * (xo + w / 2) - 0.02, sd * (xo + w / 2) + 0.04 * sd * kw, cy - 0.2 * kw, cy + 0.2 * kw, zz - d / 2 + 0.7 * kw, zz + d / 2 - 0.7 * kw, C.amber, 0.7);
    }
    // keel truss
    B.bx(-1.2 * kw, 1.2 * kw, cy - 5 * kw, cy - 3 * kw, zE, zR - 2, C.hull2);
    for (let zz = zE + 4; zz < zR - 4; zz += 12 * k) { B.bx(-3.5 * kw, 3.5 * kw, cy - 5 * kw, cy - 4.5 * kw, zz, zz + 0.8 * kw, C.hull3); B.cbox(0.35 * kw, 2 * kw, 0.35 * kw, 0, cy - 4 * kw, zz + 0.4, C.hull3, 1, 0, 0, 0); }
    // dorsal masts, dishes, antennas with red beacons
    for (let i = 0; i < 8; i++) {
      const zz = zR - 8 - i * (zR - zE - 24) / 7, hgt = (7 + rng() * 14) * k, xx = (rng() - 0.5) * 5 * kw, th = 0.16 * kw, my = cy + 3.5 * kw;
      B.bx(xx - th, xx + th, my, my + hgt, zz - th, zz + th, C.hull);
      B.bx(xx - 1.1 * kw, xx + 1.1 * kw, my + hgt * 0.6, my + hgt * 0.6 + 0.12 * kw, zz - 0.1 * kw, zz + 0.1 * kw, C.hull);
      if (i % 3 === 0) B.shape(new T.ConeGeometry(2.0 * kw, 0.9 * kw, 12, 1, true), C.panel, new T.Matrix4().makeRotationX(Math.PI * 0.7).premultiply(new T.Matrix4().makeTranslation(xx, my + hgt + 0.3, zz)));
      lt(xx, my + hgt + 0.2, zz, 0.45 * k, 0xff3d3d, 1, rng(), 0.6 + rng() * 0.3);
    }
    // solar wings
    const swz = -lenL * 0.3, ks = Math.max(1, k * 0.8);
    for (const sd of [-1, 1]) {
      B.bx(sd * 5.5 * kw - 0.3 * kw, sd * 5.5 * kw + 0.3 * kw + sd * 3 * ks, cy - 0.3 * kw, cy + 0.3 * kw, swz - 0.3 * kw, swz + 0.3 * kw, C.hull3);
      for (let j = 0; j < 3; j++) {
        const x0 = sd * ks * (9 + j * 11), x1 = sd * ks * (9 + j * 11 + 10.2), xa = Math.min(x0, x1), xb = Math.max(x0, x1), pz = 7.5 * ks, th = 0.14 * kw;
        B.bx(xa, xb, cy - th, cy + th, swz - pz, swz + pz, 0x1d2a55);
        for (let g = 1; g < 4; g++) E.bx(xa, xb, cy + th, cy + th * 1.2, swz - pz + g * pz / 2 - 0.06 * kw, swz - pz + g * pz / 2 + 0.06 * kw, C.cyan, 0.5);
        B.bx(xa - 0.1 * kw, xa + 0.1 * kw, cy - 0.18 * kw, cy + 0.18 * kw, swz - 0.15 * kw, swz + 0.15 * kw, C.hull3);
      }
      lt(sd * ks * 42, cy, swz, 0.5 * k, sd < 0 ? 0xff3d3d : 0x3dff7a, 3, 0, 1);
    }
    // docking booms by the hangar with beacons
    for (const sd of [-1, 1]) {
      B.bx(sd * (WO + 0.5) - 0.3, sd * (WO + 0.5) + 0.3 + sd * 5, 2.0, 2.5, zF - 6, zF - 2, C.hull3);
      B.cbox(2.4, 2.2, 6, sd * (WO + 6.5), 2.3, zF - 4, C.hull2); E.bx(sd * (WO + 6.5) - 1.2 * sd - 0.02, sd * (WO + 6.5) - 1.2 * sd + 0.02, 1.8, 2.2, zF - 6.5, zF - 1.5, C.cyan, 0.8);
      lt(sd * (WO + 6.5), 3.6, zF - 1, 0.5, C.mag, 1, sd > 0 ? 0 : 0.5, 1.1);
    }
    // engine block + nozzles
    const ez0 = -lenL / 2, ez1 = ez0 + 16 * kw;
    B.bx(-7 * kw, 7 * kw, cy - 5.6 * kw, cy + 5.6 * kw, ez0 + 3, ez1, C.hull2); B.bx(-7.4 * kw, 7.4 * kw, cy - 6 * kw, cy + 6 * kw, ez1 - 2, ez1, C.hull3);
    for (let i = 0; i < 4; i++) {
      const nx = (i % 2 ? 1 : -1) * 3.2 * kw, ny = cy + (i < 2 ? 3.2 : -3.2) * kw;
      const rm = new T.Matrix4().makeRotationX(Math.PI / 2).premultiply(new T.Matrix4().makeTranslation(nx, ny, ez0 + 1.5));
      B.shape(new T.CylinderGeometry(2.2 * kw, 1.6 * kw, 3.4 * kw, 14, 1, true), C.hull3, rm);
      E.shape(new T.CircleGeometry(1.5 * kw, 14), 0xB07CFF, new T.Matrix4().makeTranslation(nx, ny, ez0 - 0.1));
      lt(nx, ny, ez0 - 0.6, 3.4 * kw, 0x9a6cff, 4, i * 0.25, 0.35);
    }
    // top-edge nav strobes along the hangar front, mouth corner beacons
    [[-WO - 0.6, HH + 1.4], [WO + 0.6, HH + 1.4], [-WO - 0.6, -1.4], [WO + 0.6, -1.4]].forEach((p, i) => lt(p[0], p[1], zF + 0.5, 0.5, i < 2 ? C.cyan : C.mag, 1, i * 0.23, 0.9));
    // mouth frame lights + runway chase lights (4 rails to ~64 L out)
    const rails = [[-HW + 0.3, 0.2], [HW - 0.3, 0.2], [-HW + 0.3, HH - 0.2], [HW - 0.3, HH - 0.2]], N = 22;
    rails.forEach((rl, j) => { for (let i = 0; i < N; i++) lt(rl[0], rl[1], zF + 9 + i * 2.6, 0.2 + 0.12 * (i === 0), j < 2 ? C.cyan : C.violet, 2, i / N, 0.9); });
    for (let i = 0; i < 18; i++) { const u = i / 17; lt(-HW + u * 2 * HW, 0.1, zF + 0.6, 0.12, C.white, 0, 0, 0); lt(-HW + u * 2 * HW, HH - 0.1, zF + 0.6, 0.12, C.violet, 0, 0, 0); }
    for (let i = 0; i < 8; i++) { lt(-HW + 0.1, 0.6 + i * 0.5, zF + 0.6, 0.1, C.violet, 0, 0, 0); lt(HW - 0.1, 0.6 + i * 0.5, zF + 0.6, 0.1, C.violet, 0, 0, 0); }
    // ── ring habitat (spins) ──
    const Rr = Math.max(24, lenL * 0.1), rz = -lenL * 0.08, rr = Math.max(2.7, Rr * 0.09), rk = rr / 2.7;
    RB.shape(new T.TorusGeometry(Rr, rr, 10, 56), C.hull, new T.Matrix4().makeTranslation(0, 0, 0));
    RB.shape(new T.TorusGeometry(Rr, rr + 0.5, 4, 56), C.hull3, new T.Matrix4().makeScale(1, 1, 0.35));
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.2832; RB.cbox(1.1 * rk, Rr - 4.5 * rk, 1.1 * rk, Math.cos(a) * (Rr / 2 + 2) , Math.sin(a) * (Rr / 2 + 2), 0, C.hull3, 1, 0, 0, a - Math.PI / 2); }
    for (let i = 0; i < 64; i++) {
      if (rng() < 0.15) continue; const a = i / 64 * 6.2832, col = rng() < 0.8 ? C.amber : C.cyan;
      RE.cbox(1.5 * rk, 0.28 * rk, 0.5 * rk, Math.cos(a) * (Rr + rr * 0.92), Math.sin(a) * (Rr + rr * 0.92), 0, col, 0.85, 0, 0, a + Math.PI / 2);
    }
    for (let i = 0; i < 4; i++) { const a = i / 4 * 6.2832 + 0.4; RE.cbox(1.2 * rk, 0.2 * rk, 0.9 * rk, Math.cos(a) * (Rr - rr - 0.05), Math.sin(a) * (Rr - rr - 0.05), 0, C.violet, 0.9, 0, 0, a + Math.PI / 2); }
    ring.position.set(0, cy, rz);
    // spine collar where the ring spokes meet the hull
    B.bx(-6.5 * kw, 6.5 * kw, cy - 4.2 * kw, cy + 4.2 * kw, rz - 2 * rk, rz + 2 * rk, C.hull3);
    // ── signs: the 7/11 mast over the mouth, interior windows ──
    const Ws = Math.max(24, Math.min(420, lenL * 0.12)), Hs = Ws / 4, sk = Math.max(1, Ws / 60), sy = HH + 1.4 + 3 + Hs / 2, sz = zF - 2.0;
    B.bx(-Ws / 2 - 1, Ws / 2 + 1, HH + 1.0, HH + 1.0 + 0.8 * sk, sz - 3 * sk, sz + 1, C.hull3);                         // crossbar deck
    for (const sd of [-1, 1]) { B.bx(sd * (Ws / 2 - 2 * sk) - 0.5 * sk, sd * (Ws / 2 - 2 * sk) + 0.5 * sk, HH + 1.0, sy + Hs / 2 + 0.6 * sk, sz - 1.2 * sk, sz - 0.2, C.hull3); B.bx(sd * 6 * sk - 0.4 * sk, sd * 6 * sk + 0.4 * sk, HH + 1.0, sy, sz - 1.2 * sk, sz - 0.2, C.hull3); }
    const fr = 0.8 * sk;
    B.bx(-Ws / 2 - fr, Ws / 2 + fr, sy - Hs / 2 - fr, sy - Hs / 2 - 0.1, sz - 1.4 * sk, sz - 0.1, C.hull3); B.bx(-Ws / 2 - fr, Ws / 2 + fr, sy + Hs / 2 + 0.1, sy + Hs / 2 + fr, sz - 1.4 * sk, sz - 0.1, C.hull3);
    B.bx(-Ws / 2 - fr, -Ws / 2 - 0.1, sy - Hs / 2, sy + Hs / 2, sz - 1.4 * sk, sz - 0.1, C.hull3); B.bx(Ws / 2 + 0.1, Ws / 2 + fr, sy - Hs / 2, sy + Hs / 2, sz - 1.4 * sk, sz - 0.1, C.hull3);
    E.bx(-Ws / 2 - fr, Ws / 2 + fr, sy + Hs / 2 + fr, sy + Hs / 2 + fr + 0.25 * sk, sz - 0.2, sz, C.mag); E.bx(-Ws / 2 - fr, Ws / 2 + fr, sy - Hs / 2 - fr - 0.25 * sk, sy - Hs / 2 - fr, sz - 0.2, sz, C.mag);
    // sign + windows share one geometry (canvas atlas: v>0.5 sign, v<0.5 window)
    const sp = [], su = [];
    const quad = (cx, cy2, cz2, rx, ry, rz2, ux, uy, uz, w, h, u0, u1, v0, v1) => {
      const P = (a, b) => [cx + rx * w * a + ux * h * b, cy2 + ry * w * a + uy * h * b, cz2 + rz2 * w * a + uz * h * b];
      const a = P(-.5, -.5), b = P(.5, -.5), c = P(.5, .5), d = P(-.5, .5);
      sp.push(...a, ...b, ...c, ...a, ...c, ...d); su.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    };
    quad(0, sy, sz, 1, 0, 0, 0, 1, 0, Ws, Hs, 0, 1, 0.5, 1);
    st.interior.windows.length = 0;
    const win = (x, y, z, nx, w, h, u0, u1) => {                     // window on a side wall; nx = +1 faces +x (left wall)
      if (nx !== 0) quad(x, y, z, 0, 0, -nx, 0, 1, 0, w, h, u0, u1, 0, 0.5); else quad(x, y, z, 1, 0, 0, 0, 1, 0, w, h, u0, u1, 0, 0.5);
      st.interior.windows.push({ pos: new T.Vector3(x, y, z), w, h, nx });
    };
    win(-HW + 0.01, 3.0, zF - 21, 1, 5, 2.2, 0.05, 0.6); win(-HW + 0.01, 3.0, zF - 3.5, 1, 4, 2.2, 0.4, 0.95);
    win(HW - 0.01, 3.0, zF - 21, -1, 5, 2.2, 0.4, 0.95); win(HW - 0.01, 3.0, zF - 13, -1, 6, 2.2, 0.05, 0.6); win(HW - 0.01, 3.0, zF - 3.5, -1, 4, 2.2, 0.2, 0.75);
    win(0, 3.3, zR + 0.02, 0, 7, 1.6, 0.1, 0.9);
    // window frames (emissive)
    st.interior.windows.forEach((w) => {
      const t = 0.07;
      if (w.nx !== 0) { const x0 = w.pos.x - (w.nx > 0 ? 0 : 0.08), x1 = x0 + 0.08; E.bx(x0, x1, w.pos.y + w.h / 2, w.pos.y + w.h / 2 + t, w.pos.z - w.w / 2 - t, w.pos.z + w.w / 2 + t, C.mag, 0.8); E.bx(x0, x1, w.pos.y - w.h / 2 - t, w.pos.y - w.h / 2, w.pos.z - w.w / 2 - t, w.pos.z + w.w / 2 + t, C.mag, 0.8); }
      else { E.bx(-w.w / 2 - t, w.w / 2 + t, w.pos.y + w.h / 2, w.pos.y + w.h / 2 + t, zR + 0.02, zR + 0.1, C.mag, 0.8); E.bx(-w.w / 2 - t, w.w / 2 + t, w.pos.y - w.h / 2 - t, w.pos.y - w.h / 2, zR + 0.02, zR + 0.1, C.mag, 0.8); }
    });
    const sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute(sp, 3)); sg.setAttribute('uv', new T.Float32BufferAttribute(su, 2)); sg.computeBoundingSphere();
    // sign backlight halo lights
    for (let i = 0; i < 9; i++) lt(-Ws / 2 + i * Ws / 8, sy + Hs / 2 + fr + 0.5, sz + 0.2, 0.55 * sk, C.mag, 0, 0, 0);

    // ── assign geometry ──
    const set = (mesh, soup) => { if (mesh.geometry) mesh.geometry.dispose(); mesh.geometry = soup.geometry(); };
    set(hullMesh, B); set(emiMesh, E); set(ringMesh, RB); set(ringEmi, RE);
    if (signMesh.geometry) signMesh.geometry.dispose(); signMesh.geometry = sg;
    fieldMesh.scale.set(2 * MOUTH_HW, 2 * MOUTH_HH, 1); fieldMesh.position.set(0, MOUTH_HH, zF + 0.2);
    // instanced lights
    if (lightMesh) { group.remove(lightMesh); lightMesh.geometry.dispose(); lightMesh.dispose(); }
    lightMesh = new T.InstancedMesh(quadGeo.clone(), matLight, lights.length); lightMesh.name = 'station-lights'; lightMesh.frustumCulled = false;
    const m4 = new T.Matrix4(), qq = new T.Quaternion(), sc = new T.Vector3(), pp = new T.Vector3();
    lights.forEach((l, i) => { pp.set(l.x, l.y, l.z); sc.set(l.size, l.size, l.size); m4.compose(pp, qq, sc); lightMesh.setMatrixAt(i, m4); lightMesh.setColorAt(i, l.c); });
    lightMesh.instanceMatrix.needsUpdate = true; lightCol = lightMesh.instanceColor.array; group.add(lightMesh);
    st.stats.tris = Math.round((B.tris() + E.tris() + RB.tris() + RE.tris()) + sp.length / 9 + 2 + lights.length * 2);
    st.stats.meshes = 7;

    // ── data layout ──
    st.mouth.halfW = MOUTH_HW * L; st.mouth.halfH = MOUTH_HH * L;
    st.deck.walls.length = 0;
    const W = (name, x0, x1, y0, y1, z0, z1, field) => st.deck.walls.push({ name, min: new T.Vector3(x0, y0, z0), max: new T.Vector3(x1, y1, z1), field: !!field });
    W('wallL', -WO, -HW, -1, HH + 1, zR - 1, zF); W('wallR', HW, WO, -1, HH + 1, zR - 1, zF); W('back', -HW, HW, -1, HH + 1, zR - 1.5, zR);
    W('pedestal', 3.58, 3.82, 0, 0.1, cz - 0.12, cz + 0.12);
    W('mouthField', -HW, HW, 0, HH + 1, zF - 0.05, zF + 0.3, true);
    storeWalls = [];
    st.deck.bounds.min.set(-HW, 0, zR); st.deck.bounds.max.set(HW, HH, zF);
    st.deck.walls.forEach((w) => { /* stored in L units */ });
    st.pads.length = 0; padLocal.forEach((p) => st.pads.push({ pos: new T.Vector3(), quat: new T.Quaternion(), free: true, local: p.clone() }));
    st.interior.mapPedestal.radius = 0.45 * L;
    layoutNpcs();
    group.updateMatrixWorld(true); syncWorld();
  }

  // ── NPCs / clerk ──
  let humans = [];
  function makeHuman(color) {
    try { const h = createHuman(T, { color }); h.group.traverse((o) => { o.frustumCulled = false; }); h.group.scale.setScalar(HUMAN_H); group.add(h.group); return h; } catch (e) { return null; }
  }
  function placeHuman(h, x, z, faceX, faceZ) { if (!h) return; h.group.position.set(x, 0.02, z); h.group.rotation.y = Math.atan2(-faceX, -faceZ); }
  function layoutNpcs() {
    const cz = zF - 11;
    if (!ss) {
      ss = createStandaloneStore(T, { id: 'station-711', lex: 0x7117, shoppers: 6, dealers: 2, pads: false });
      group.add(ss.group);
    }
    // place the store against the left wall, glass front facing +x
    ss.group.scale.setScalar(STORE_S); ss.group.rotation.set(0, Math.PI / 2, 0);
    ss.group.position.set(-HW + (STORE_DIMS.compact.halfD + 0.8) * STORE_S, -STORE_DIMS.floorY * STORE_S, cz); ss.group.updateMatrix(); ss.group.updateMatrixWorld(true);      // W4d-W: the store floor top (floorY units) sits ON the deck, it stood 0.19 H above it
    ss.interior.setMatrix(ss.group.matrix, STORE_S);
    ss.crowd.frame = ss.group.matrixWorld;                       // NPC .pos come out in WORLD space
    // push the store's walls / shelves into the deck colliders (station-local L, axis aligned: the yaw is 90 degrees)
    storeWalls = transformBoxes(T, ss.interior.walls.concat(ss.interior.aisles), ss.group.matrix);
    storeWalls.forEach((w) => st.deck.walls.push({ name: 'store-' + w.name, min: w.min, max: w.max, field: false }));
    // Q14b POKEMANS CVS: right wall beside the trade terminal, windows facing -x into the hangar
    if (!cvp) { cvp = createCvsProp(T, ss.assets); group.add(cvp.group); st.interior.cvs = { id: 'station-cvs', name: 'POKEMANS CVS', pos: new T.Vector3(), reviveWin: new T.Vector3(), healWin: new T.Vector3(), radius: 0, localRevive: new T.Vector3(), localHeal: new T.Vector3() }; }
    cvp.group.scale.setScalar(STORE_S); cvp.group.rotation.set(0, -Math.PI / 2, 0);
    cvp.group.position.set(HW - 0.08 - 2.85 * STORE_S, -0.2 * STORE_S, cz - 2.0); cvp.group.updateMatrix(); cvp.group.updateMatrixWorld(true);
    transformBoxes(T, cvp.walls.filter((w) => w.name !== 'floorInside'), cvp.group.matrix).forEach((w) => st.deck.walls.push({ name: 'cvs-' + w.name, min: w.min, max: w.max, field: false }));
    st.interior.cvs.localRevive.copy(cvp.reviveLocal).applyMatrix4(cvp.group.matrix); st.interior.cvs.localRevive.y = 0;
    st.interior.cvs.localHeal.copy(cvp.healLocal).applyMatrix4(cvp.group.matrix); st.interior.cvs.localHeal.y = 0;
    if (!st.interior.stores.length) {
      const id = 'station-711';
      const base = weaponSetFor(id, 4), CL = ['C', 'B', 'A', 'S'];
      const wlist = []; const names = new Set();
      base.forEach((w, k) => {
        let tier = Math.min(3, Math.max(0, CL.indexOf(w.cls)) + 1), g = null, guard = 0;
        do { g = generateWeapon(id + '#' + k + '#' + guard, tier); guard++; } while (names.has(g.name) && guard < 12);
        names.add(g.name); wlist.push(g);
      });
      const shield = [1, 2, 3].map((tr) => ({ id: 'shield' + tr, tier: tr, name: 'Shield Cell ' + ['I', 'II', 'III'][tr - 1], maxShield: 20, price: [150, 350, 700][tr - 1] }));
      const engineU = [1, 2, 3].map((tr) => ({ id: 'engine' + tr, tier: tr, name: 'Drive Tune ' + ['I', 'II', 'III'][tr - 1], speedMul: 0.1, price: [200, 450, 900][tr - 1] }));
      const store = {
        id, name: STORE_NAME + ' Orbital', pos: new T.Vector3(), npcSpot: { pos: new T.Vector3(), facing: new T.Vector3(1, 0, 0) }, counter: { pos: new T.Vector3(), radius: 4.5 * STORE_S * L },
        inventory: { weapons: wlist, upgrades: { shield, engine: engineU }, snack: { id: 'snack', name: 'Event Horizon Dog', price: 50, heal: 'full' } }, lineIdx: 0, interior: ss.interior,
      };
      fillStoreRecord(store, ss.crowd, id);
      store.localPos = new T.Vector3(); store.localCounter = new T.Vector3();
      st.interior.stores.push(store);
      const lexN = { seed: 0x7117, role: 'shopper', known: ss.crowd.known };
      NPC_DEF.forEach((d) => {
        const h = makeHuman(d.color); if (h) humans.push(h);
        const npc = { seed: 0x7117, role: 'shopper', known: ss.crowd.known, name: d.name };
        st.interior.npcs.push({ human: h, name: d.name, lines: [lingo.line(npc, 'shopper'), lingo.line(npc, 'gossip'), lingo.line(npc, 'warning')], say: (ctx) => lingo.line(npc, ctx || 'shopper'), npc, pos: new T.Vector3(), localPos: new T.Vector3() });
      });
    }
    const s = st.interior.stores[0];
    ss.interior.toParent(_v.set(STORE_DIMS.compact.npcSpot.x, 0, STORE_DIMS.compact.npcSpot.z), s.localPos); s.localPos.y = 0;
    ss.interior.toParent(_v.set(STORE_DIMS.compact.counter.x, 0, STORE_DIMS.compact.counter.z), s.localCounter); s.localCounter.y = 0;
    const spots = [[3.9, zF - 4.5, -1, 0.3], [-1.2, zF - 18, 1, 0.2], [0.9, zR + 3.5, 0, 1]];
    st.interior.npcs.forEach((n, i) => { n.localPos.set(spots[i][0], 0, spots[i][1]); placeHuman(n.human, spots[i][0], spots[i][1], spots[i][2], spots[i][3]); });
    lay.ped.set(3.2, 0, cz);
    shelfBank.layout(cz - 2.8);      // B-A25: rack against the left wall just aft of the store (clear of the pads at x +-1.7 r 1.25)
    st.deck.walls.push({ name: 'shelf-rack', min: new T.Vector3(SH.x0, 0, shelfBank.z0), max: new T.Vector3(SH.x1, SH.base + SH.box, shelfBank.z1), field: false });
  }

  // push local layout to world-space live objects
  function syncWorld() {
    const gw = group.matrixWorld;
    toW(0, MOUTH_HH, zF, st.mouth.pos); st.mouth.dir.set(0, 0, 1).applyQuaternion(group.quaternion).normalize();
    st.pads.forEach((p) => { p.pos.copy(p.local).applyMatrix4(gw); p.quat.copy(group.quaternion); });
    const s = st.interior.stores[0];
    if (s) {
      toW(s.localCounter.x, 0, s.localCounter.z, s.counter.pos); toW(s.localPos.x, 0, s.localPos.z, s.npcSpot.pos); s.pos.copy(s.counter.pos);
      s.npcSpot.facing.set(1, 0, 0).applyQuaternion(group.quaternion); s.counter.radius = 4.5 * STORE_S * L;
    }
    const cv = st.interior.cvs;
    if (cv) { toW(cv.localRevive.x, 0, cv.localRevive.z, cv.reviveWin); toW(cv.localHeal.x, 0, cv.localHeal.z, cv.healWin); cv.pos.copy(cv.reviveWin).add(cv.healWin).multiplyScalar(0.5); cv.radius = 3 * STORE_S * L; }
    st.interior.npcs.forEach((n) => toW(n.localPos.x, 0, n.localPos.z, n.pos));
    toW(lay.ped.x, 0, lay.ped.z, st.interior.mapPedestal.pos); st.interior.mapPedestal.radius = 0.45 * L;
    toW(lay.trade.x, lay.trade.y, lay.trade.z, st.interior.trade.pos); st.interior.trade.radius = 0.8 * L;
    toW(0, 0, lay.yard[0].z, st.interior.shipyard.pos); st.interior.shipyard.radius = 6 * L;
    toW(lay.quest.x, lay.quest.y, lay.quest.z, st.interior.questBoard.pos); st.interior.questBoard.radius = 0.8 * L;
  }
  st.interior.trade.refresh = (day) => {
    const tr = st.interior.trade; tr.day = day == null ? Math.floor(Date.now() / 864e5) : day;
    const m = makeMarket('station:' + tr.day, { buyMul: 1.0, sellMul: 1.15, nSell: 6, nBuy: 5 });
    tr.buys = m.buys; tr.buyPrices = m.buyPrices; tr.sells = m.sells;
  };
  st.interior.trade.refresh();
  st.interior.questBoard.setQuests = (list) => {
    const qb = st.interior.questBoard; qb.quests = (list || []).slice(0, 5);
    const old = qTex; qTex = new T.CanvasTexture(questCanvas(qb.quests)); qTex.colorSpace = T.SRGBColorSpace; qMat.map = qTex; qMat.needsUpdate = true; old.dispose();
  };
  st.interior.greetingLine = (seed) => {
    const r = mul(typeof seed === 'number' ? seed : Array.from(String(seed == null ? Math.floor(Date.now() / 864e5) : seed)).reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 11));
    return PA_LINES[Math.floor(r() * PA_LINES.length)];
  };

  // ── API ──
  st.setVisible = (b) => { group.visible = !!b; };
  st.deck.floorAt = (wp, out) => {
    const o = out || { point: new T.Vector3(), normal: new T.Vector3(), height: 0, inside: false };
    const l = st.toLocal(wp, _v);
    o.inside = Math.abs(l.x) <= HW && l.z >= zR && l.z <= zF;
    o.height = l.y * L;
    toW(l.x, 0, l.z, o.point); o.normal.set(0, 1, 0).applyQuaternion(group.quaternion);
    return o;
  };
  st.mouth.trigger = (sp) => {
    if (!sp) return false;
    const l = st.toLocal(sp, _v2);
    return Math.abs(l.x) < MOUTH_HW && Math.abs(l.y - MOUTH_HH) < MOUTH_HH && l.z > zF - 4 && l.z < zF + 16;
  };
  const padPts = (i, dock) => {
    const p = padLocal[Math.max(0, Math.min(3, i | 0))] || padLocal[0], px = p.x, pz = p.z, c = MOUTH_HH;
    const pts = dock
      ? [[0, c, zF + 60], [0, c, zF + 36], [0, c, zF + 16], [0, c, zF + 4], [0, c - 0.1, zF - 3], [px * 0.5, c - 0.4, pz + 7], [px, 1.5, pz + 3], [px, 0.7, pz + 0.3], [px, p.y, pz]]
      : [[px, p.y, pz], [px, 0.7, pz + 0.1], [px, 1.5, pz + 2.5], [px * 0.5, c - 0.4, pz + 7], [0, c - 0.1, zF - 3], [0, c, zF + 4], [0, c, zF + 24]];
    const curve = new T.CatmullRomCurve3(pts.map((q) => new T.Vector3(q[0], q[1], q[2])), false, 'centripetal');
    const out = curve.getSpacedPoints(dock ? 56 : 64);
    if (!dock) { const zEnd = Math.max(3 * zF, zF + 120); for (let k = 1; k <= 12; k++) out.push(new T.Vector3(0, c, zF + 24 + (zEnd - zF - 24) * k / 12)); }      // B-A25: straight lane out to 3 station half-lengths from the centre (zF = the half-length)
    return out.map((q) => q.applyMatrix4(group.matrixWorld));
  };
  st.dockPath = (i) => { group.updateMatrixWorld(true); return padPts(i, true); };
  st.launchPath = (i) => { group.updateMatrixWorld(true); return padPts(i, false); };

  // refR (pilot-scaled, read fresh)
  function readRefR() {
    const k = root && root.kids && root.kids[0]; let r = 0;
    try { r = k ? engine.renderedRadius(k) : 0; } catch (e) { r = 0; }
    return r > 0 && isFinite(r) ? r : 320 * L;
  }
  let refR = 0;
  function targetLenL() { refR = readRefR(); return Math.max(150, 0.8 * refR / L); }
  st.rescale = () => {
    const n = targetLenL();
    if (!lenL || Math.abs(n - lenL) / lenL > 0.02) { build(n); }
    return st.length;
  };

  // orbit
  let theta = (opts.phase != null ? opts.phase : 0.9), lastT = null, yaw0 = 0;
  const _c = new T.Vector3(), _prev = new T.Vector3(), _qa = new T.Quaternion(), _tan = new T.Vector3(), _col = new T.Color();
  const IDLE = { moving: false, running: false, airborne: false, speed: 0, facing: 0 };
  const PERIOD = 1500;
  function bh() {
    const b = engine.blackHole;
    if (b && b.pos && b.coreR > 0) return { c: _c.copy(b.pos), core: b.coreR };
    return { c: _c.set(0, 0, 0), core: 0.25 * (refR || readRefR()) };
  }
  st.update = (t, dt, shipPos) => {
    uTime.value = t;
    if (!lenL) st.rescale();
    const b = bh(), r = 2.2 * b.core, w = Math.PI * 2 / PERIOD;
    if (lastT !== null && t < lastT) lastT = t;
    theta = (opts.phase != null ? opts.phase : 0.9) + t * w; lastT = t;
    _prev.copy(group.position);
    const s = Math.sin(theta), c = Math.cos(theta);
    group.position.set(b.c.x + c * r, b.c.y, b.c.z + s * r);
    // spine along the prograde tangent; +Z (the mouth) leads, with a slow sway
    _tan.set(-s, 0, c);
    const yaw = Math.atan2(_tan.x, _tan.z) + 0.3 * Math.sin(t * 0.04);
    group.quaternion.setFromAxisAngle(_up, yaw);
    ring.rotation.z = t * 0.12;
    group.updateMatrixWorld(true);
    if (dt > 0) st.vel.copy(group.position).sub(_prev).divideScalar(dt);
    if (st.vel.length() > 1e6) st.vel.set(0, 0, 0);
    syncWorld();
    if (!group.visible) return;
    // pixel scale for the billboard lights
    try { const sz = engine.renderer.getSize(_v); uH.value = Math.max(200, sz.y * (engine.renderer.getPixelRatio ? engine.renderer.getPixelRatio() : 1)); uPx.value = 6.5 * (engine.renderer.getPixelRatio ? engine.renderer.getPixelRatio() : 1); } catch (e) { /* defaults */ }
    // lights
    const a = lightCol;
    for (let i = 0; i < lightList.length; i++) {
      const l = lightList[i]; let k = 1;
      if (l.mode === 1) { const f = (t * l.sp + l.ph) % 1; k = f < 0.1 ? 1 : 0.06; }
      else if (l.mode === 2) { const pp = (t * l.sp) % 1, d = ((pp - (1 - l.ph)) % 1 + 1) % 1; k = 0.12 + 0.88 * Math.exp(-d * 9); }
      else if (l.mode === 3) { const f = (t * l.sp + l.ph) % 1.4; k = (f < 0.06 || (f > 0.16 && f < 0.22)) ? 1 : 0.05; }
      else if (l.mode === 4) { k = 0.55 + 0.45 * Math.sin(t * l.sp * 6.28 + l.ph * 6.28); }
      a[i * 3] = l.c.r * k; a[i * 3 + 1] = l.c.g * k; a[i * 3 + 2] = l.c.b * k;
    }
    lightMesh.instanceColor.needsUpdate = true;
    // humans idle when the ship is anywhere near
    const nearShip = !shipPos || shipPos.distanceTo(group.position) < st.length * 0.5 + 150 * L;
    if (nearShip) humans.forEach((h) => { try { h.update(dt || 0.016, IDLE); } catch (e) { /* ignore */ } });
    if (ss) ss.update(t, dt || 0.016, nearShip);
    yardHulls.forEach((g, i) => { g.rotation.y = t * 0.35 + i * 2; });
  };
  st.dispose = () => {
    if (group.parent) group.parent.remove(group);
    [hullMesh, emiMesh, ringMesh, ringEmi, signMesh].forEach((m) => m.geometry && m.geometry.dispose());
    if (lightMesh) { lightMesh.geometry.dispose(); lightMesh.dispose(); }
    quadGeo.dispose(); matLit.dispose(); matEmi.dispose(); matLight.dispose(); matSign.dispose(); matField.dispose(); tex.dispose();
    yardTex.dispose(); qTex.dispose(); qMat.dispose(); yardSign.material.dispose(); yardHulls.forEach((g) => g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }));
    humans.forEach((h) => { try { h.dispose(); } catch (e) { /* ignore */ } }); humans = [];
    if (ss) { ss.dispose(); ss = null; cvp = null; }
  };

  build(targetLenL());
  st.update(0, 0, null);
  return st;
}
