// ship-interior.js — the inside of your ship: ONE closed rounded cabin (A7, 2026-12-27).
//
//   createInterior(engine, L, opts) -> interior         (opts.scale = extra size multiplier, opts.pocket = Vector3, opts.color = profile colour hex)
//   Model units: 1 unit = 1 L (the group is scaled by U = L * opts.scale). 1 player height H = 0.09 / opts.scale model units (ship.js interiorStep: H = 0.09 * L / unit).
//   Cabin: 7.2 H wide, 7.2 H deep, 2.6 H ceiling, corner radius 0.3 H; floor y = 0.8 (= ship.js ikFloor for z >= 23.5), front wall z = 29.6 (= ship.js z clamp).
//   Frame: +Z = forward (the window), +Y up. Pens along the LEFT wall, kitchen + crafting table along the RIGHT wall, dash + window at the FRONT, hatch at the BACK.
//   Two materials (wall = profile colour darkened, floor = lighter) + one accent (dash, window rim, hatch rim, pen rails, burners, table inlay, lamp).
//   The group lives in a pocket at (0, 60000, 0) (floating origin does the rest: only transforms are used); interior.pocket = group.position.
//
//   interior.group / setVisible(b)           in engine.scene, hidden until shown
//   interior.pocket                          Vector3 (live, = group.position)
//   interior.unit                            world units per model unit (U);  interior.H = model units per player height
//   interior.rooms                           [{name,min,max}]  local model units: the cabin
//   interior.room                            {min,max,ceilY}  local model units: the inside of the shell (camera / jump clamps for ship.js)
//   interior.deck.floorAt(worldPos,out?)     -> { point(world), normal(world), height(world), inside }
//   interior.deck.walls                      [{name,min,max}] AABBs, LOCAL model units (outer shell + dash, pens, kitchen, table)
//   interior.hatch / spawn / table / kitchen / cockpit     { pos(world), radius(world) }; spawn also { dir(world, looks into the cabin), localPos }; cockpit also { localPos }
//   interior.pens[4] {pos,radius,pet,setPet(item),clear()}    item = { seed, name, plan? } (createPet, scaled to ~0.5 H)
//   interior.companion {setPet(item{seed,name,plan?}),clear()}            the active POKEDEX POKEMANS: stands on the dash, turns to face you
//   interior.cockpit {pos(world),radius}                                  the dash: F there returns to flying (ship.js)
//   interior.kitchen.setMenu(items)          <=6 item boxes on the counter, item.color or hashed colour
//   interior.cargo.setStacks(stacks)         no-op (cargo crates were cut; kept so ship.js r25Refresh does not throw)
//   interior.windows                         [{pos,w,h}] world; the window is a real hole, the live sky shows through a faint tinted pane
//   interior.update(t, dt, playerWorldPos)   lights, pets, companion
//   interior.toLocal(v,out?) / toWorld(v,out?)   local = model units
//   interior.stats {tris, draws}   interior.dispose()
import { createPet } from './ship-human.js';

const FL = 0.8, FZ = 29.6;                          // floor y and front wall z in model units: ship.js interiorStep ikFloor (z >= 23.5 -> 0.8) and its z clamp (29.6)
const N_PEN = 4, N_MENU = 6;
const KIND = { amber: 0xFFC46B, cyan: 0x5CE8FF };

const VERT = /* glsl */`
varying vec3 vC; varying vec3 vV;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vC = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const VERT_INST = /* glsl */`
varying vec3 vC; varying vec3 vV;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vC = vec3(0.6);
  #ifdef USE_INSTANCING_COLOR
    vC = instanceColor;
  #endif
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const FRAG_LIT = /* glsl */`
varying vec3 vC; varying vec3 vV;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(cross(dFdx(vV), dFdy(vV)));
  vec3 Ld = normalize(mat3(viewMatrix) * normalize(vec3(-0.35, 0.8, 0.3)));
  float d = abs(dot(n, Ld)) * 0.5 + 0.62;
  float rim = pow(1.0 - abs(dot(n, normalize(-vV))), 3.0) * 0.25;
  gl_FragColor = vec4(vC * d * 0.5 + rim * vec3(0.3, 0.2, 0.6), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const FRAG_EMI = /* glsl */`
uniform float uTime;
varying vec3 vC; varying vec3 vV;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(vC * (0.95 + 0.06 * sin(uTime * 2.5 + vC.g * 9.0)), 1.0);
  #include <colorspace_fragment>
}`;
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
  gl_FragColor = vec4(vC * g * 1.6, min(1.0, g * 0.8));
}`;

function mul(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function makeSoup(T) {
  const pos = [], col = [], c = new T.Color(), v = new T.Vector3(), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), s = new T.Vector3(), p = new T.Vector3();
  const unit = new T.BoxGeometry(1, 1, 1).toNonIndexed().attributes.position.array;
  const soup = {
    geo(arr, hex, mat, br = 1) {
      c.set(hex); const r = c.r * br, g = c.g * br, b = c.b * br;
      for (let i = 0; i < arr.length; i += 3) { v.set(arr[i], arr[i + 1], arr[i + 2]); if (mat) v.applyMatrix4(mat); pos.push(v.x, v.y, v.z); col.push(r, g, b); }
    },
    cbox(w, h, d, cx, cy, cz, hex, br = 1, rx = 0, ry = 0, rz = 0) { e.set(rx, ry, rz); q.setFromEuler(e); s.set(w, h, d); p.set(cx, cy, cz); m.compose(p, q, s); soup.geo(unit, hex, m, br); },
    bx(x0, x1, y0, y1, z0, z1, hex, br = 1) { soup.cbox(x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, hex, br); },
    shape(geometry, hex, mat, br = 1) { const g = geometry.index ? geometry.toNonIndexed() : geometry; soup.geo(g.attributes.position.array, hex, mat, br); g.dispose(); },
    // rounded box: half sizes hx hy hz, corner radius r (< every half size), outward winding. o.fine: 5 segments per axis (round corners, 300 tris) else 3 (108 tris).
    // o.hex2: floor colour, blended in by the downward-facing part of the surface. o.skip(axis, sign, i, j): leave one grid cell out (the window cell of the shell).
    rbox(cx, cy, cz, hx, hy, hz, r, hex, br = 1, o = {}) {
      const Hh = [hx, hy, hz], vals = Hh.map((h) => { const i = h - r; return o.fine ? [-h, -(i + r * 0.5), -i, i, i + r * 0.5, h] : [-h, -i, i, h]; });
      const ca = new T.Color(hex), cb = o.hex2 != null ? new T.Color(o.hex2) : null, cc = new T.Color(), cen = [cx, cy, cz];
      const vert = (a, sg, iu, iv) => {
        const b = (a + 1) % 3, d3 = (a + 2) % 3, w = [0, 0, 0], d = [0, 0, 0], pp = [0, 0, 0];
        w[a] = sg * Hh[a]; w[b] = vals[b][iu]; w[d3] = vals[d3][iv];
        for (let k = 0; k < 3; k++) { const i = Hh[k] - r; pp[k] = Math.max(-i, Math.min(i, w[k])); d[k] = w[k] - pp[k]; }
        const len = Math.hypot(d[0], d[1], d[2]) || 1, out = [0, 0, 0];
        for (let k = 0; k < 3; k++) out[k] = cen[k] + pp[k] + d[k] / len * r;
        let t = 0; if (cb) { const ny = d[1] / len; t = Math.max(0, Math.min(1, (-ny - 0.2) / 0.6)); t = t * t * (3 - 2 * t); }
        cc.copy(ca); if (cb) cc.lerp(cb, t);
        return [out[0], out[1], out[2], cc.r * br, cc.g * br, cc.b * br];
      };
      const push = (A, B, C2) => { for (const q2 of [A, B, C2]) { pos.push(q2[0], q2[1], q2[2]); col.push(q2[3], q2[4], q2[5]); } };
      for (let a = 0; a < 3; a++) for (const sg of [1, -1]) {
        const b = (a + 1) % 3, d3 = (a + 2) % 3, nu = vals[b].length - 1, nv = vals[d3].length - 1;
        for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
          if (o.skip && o.skip(a, sg, i, j)) continue;
          const p00 = vert(a, sg, i, j), p10 = vert(a, sg, i + 1, j), p11 = vert(a, sg, i + 1, j + 1), p01 = vert(a, sg, i, j + 1);
          if (sg > 0) { push(p00, p10, p11); push(p00, p11, p01); } else { push(p00, p11, p10); push(p00, p01, p11); }
        }
      }
    },
    geometry() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeBoundingSphere(); return g; },
    tris() { return pos.length / 9; },
  };
  return soup;
}

export function createInterior(engine, L, opts) {
  opts = opts || {};
  const T = engine.THREE, scene = engine.scene;
  L = L > 0 ? L : 0.03;
  const SC = opts.scale > 0 ? opts.scale : 1, U = L * SC, HM = 0.09 / SC, h = (n) => n * HM;      // h(n): n player heights in model units
  const group = new T.Group(); group.name = 'ship-interior'; group.visible = false; group.scale.setScalar(U);
  const pocket = opts.pocket ? opts.pocket.clone() : new T.Vector3(0, 60000, 0);
  group.position.copy(pocket);
  scene.add(group);

  // palette: wall = the profile colour darkened, floor = the same hue lighter, ONE accent
  const base = new T.Color(opts.color != null ? opts.color : 0x8A6CFF), hsl = {}; base.getHSL(hsl);
  const C = {
    wall: new T.Color().setHSL(hsl.h, 0.42, 0.22).getHex(), floor: new T.Color().setHSL(hsl.h, 0.34, 0.42).getHex(),
    dark: new T.Color().setHSL(hsl.h, 0.40, 0.11).getHex(), accent: KIND.amber, glass: 0x7ff0ff,
  };

  const uTime = { value: 0 }, uPx = { value: 6.5 }, uH = { value: 900 };
  const matShell = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_LIT, vertexColors: true, side: T.BackSide, uniforms: {} });      // seen from inside only: a camera behind a wall looks through it
  const matLit = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_LIT, vertexColors: true, side: T.DoubleSide, uniforms: {} });
  const matEmi = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_EMI, vertexColors: true, side: T.DoubleSide, uniforms: { uTime } });
  const matCrate = new T.ShaderMaterial({ vertexShader: VERT_INST, fragmentShader: FRAG_LIT, side: T.DoubleSide, uniforms: {} });
  const matLight = new T.ShaderMaterial({ vertexShader: VERT_LIGHT, fragmentShader: FRAG_LIGHT, uniforms: { uPx, uH }, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
  const matGlass = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.17, depthWrite: false, side: T.DoubleSide });
  const quadGeo = new T.PlaneGeometry(1, 1);

  // ── layout (model units) ──
  const hx = h(3.6), hz = h(3.6), ch = h(2.6), rr = h(0.3);
  const y0 = FL, y1 = FL + ch, cy = FL + ch / 2, z0 = FZ - 2 * hz, zc = FZ - hz;
  const rooms = [{ name: 'cabin', min: new T.Vector3(-hx, y0, z0), max: new T.Vector3(hx, y1, FZ) }];
  const room = { min: rooms[0].min, max: rooms[0].max, ceilY: y1 };
  const walls = [];
  const W = (name, x0, x1, ya, yb, za, zb) => { const w = { name, min: new T.Vector3(x0, ya, za), max: new T.Vector3(x1, yb, zb) }; walls.push(w); return w; };
  const spots = [];      // {obj, local:Vector3, r}
  const spot = (x, y, z, r, extra) => { const o = Object.assign({ pos: new T.Vector3(), radius: 0 }, extra || {}); spots.push({ obj: o, local: new T.Vector3(x, y, z), r }); return o; };
  const S = makeSoup(T), B = makeSoup(T), E = makeSoup(T), G = makeSoup(T);
  const lights = [];
  const lt = (x, y, z, size, hex, mode, phase, speed) => lights.push({ x, y, z, size, c: new T.Color(hex), mode: mode || 0, ph: phase || 0, sp: speed || 1 });
  const place = (px, py, pz, rx, ry) => new T.Matrix4().makeTranslation(px, py, pz).multiply(new T.Matrix4().makeRotationY(ry || 0)).multiply(new T.Matrix4().makeRotationX(rx || 0));
  function rrPath(p, x0, ya, x1, yb, r) {      // rounded rectangle, CCW
    p.moveTo(x0 + r, ya); p.lineTo(x1 - r, ya); p.absarc(x1 - r, ya + r, r, -Math.PI / 2, 0, false); p.lineTo(x1, yb - r); p.absarc(x1 - r, yb - r, r, 0, Math.PI / 2, false);
    p.lineTo(x0 + r, yb); p.absarc(x0 + r, yb - r, r, Math.PI / 2, Math.PI, false); p.lineTo(x0, ya + r); p.absarc(x0 + r, ya + r, r, Math.PI, Math.PI * 1.5, false);
  }
  const rrShape = (x0, ya, x1, yb, r) => { const s = new T.Shape(); rrPath(s, x0, ya, x1, yb, r); return s; };
  const rrGeo = (x0, ya, x1, yb, r) => new T.ShapeGeometry(rrShape(x0, ya, x1, yb, r), 3);
  function archGeo(w, top, rad, t) {      // door arch standing on y = 0: t = 0 -> filled panel, t > 0 -> a U-shaped rim band of width t around it
    const s = new T.Shape();
    if (t <= 0) { s.moveTo(-w, 0); s.lineTo(w, 0); s.lineTo(w, top - rad); s.absarc(w - rad, top - rad, rad, 0, Math.PI / 2, false); s.lineTo(-w + rad, top); s.absarc(-w + rad, top - rad, rad, Math.PI / 2, Math.PI, false); s.lineTo(-w, 0); return new T.ShapeGeometry(s, 3); }
    const W1 = w + t, T1 = top + t, R1 = rad + t;
    s.moveTo(-W1, 0); s.lineTo(-W1, T1 - R1); s.absarc(-W1 + R1, T1 - R1, R1, Math.PI, Math.PI / 2, true); s.lineTo(W1 - R1, T1); s.absarc(W1 - R1, T1 - R1, R1, Math.PI / 2, 0, true); s.lineTo(W1, 0);
    s.lineTo(w, 0); s.lineTo(w, top - rad); s.absarc(w - rad, top - rad, rad, 0, Math.PI / 2, false); s.lineTo(-w + rad, top); s.absarc(-w + rad, top - rad, rad, Math.PI / 2, Math.PI, false); s.lineTo(-w, 0);
    return new T.ShapeGeometry(s, 3);
  }

  // ── shell: floor + 4 walls + ceiling as one rounded box, the front centre cell is the window ──
  S.rbox(0, cy, zc, hx, ch / 2, hz, rr, C.wall, 1, { fine: true, hex2: C.floor, skip: (a, sg, i, j) => a === 2 && sg === 1 && i === 2 && j === 2 });
  const ix = hx - rr, iy = ch / 2 - rr, WX = h(2.4), WY0 = FL + h(1.05), WY1 = FL + h(2.05), WR = h(0.28);
  {
    const sp = new T.Shape(); sp.moveTo(-ix, -iy); sp.lineTo(ix, -iy); sp.lineTo(ix, iy); sp.lineTo(-ix, iy); sp.lineTo(-ix, -iy);
    const hole = new T.Path(); rrPath(hole, -WX, WY0 - cy, WX, WY1 - cy, WR); sp.holes.push(hole);
    S.shape(new T.ShapeGeometry(sp, 3), C.wall, place(0, cy, FZ, 0, 0));
    const rim = new T.Shape(); rrPath(rim, -WX - h(0.12), WY0 - h(0.12) - cy, WX + h(0.12), WY1 + h(0.12) - cy, WR + h(0.12));
    const hole2 = new T.Path(); rrPath(hole2, -WX, WY0 - cy, WX, WY1 - cy, WR); rim.holes.push(hole2);
    E.shape(new T.ShapeGeometry(rim, 3), C.accent, place(0, cy, FZ - h(0.012), 0, 0));
    G.shape(rrGeo(-WX, WY0 - cy, WX, WY1 - cy, WR), C.glass, place(0, cy, FZ - h(0.004), 0, 0));
  }
  const win = spot(0, (WY0 + WY1) / 2, FZ - 0.0, 0, { w: 2 * WX * U, h: (WY1 - WY0) * U });
  // outer collision (ship.js ikCollide): thick boxes outside the shell
  W('wallL', -hx - 1, -hx, -1, y1 + 1, z0 - 1, FZ + 1); W('wallR', hx, hx + 1, -1, y1 + 1, z0 - 1, FZ + 1);
  W('wallBack', -hx - 1, hx + 1, -1, y1 + 1, z0 - 1, z0); W('wallFront', -hx - 1, hx + 1, -1, y1 + 1, FZ, FZ + 1);

  // ── hatch at the back: dark arch panel + accent rim ──
  B.shape(archGeo(h(0.72), h(2.0), h(0.4), 0), C.dark, place(0, y0, z0 + h(0.008), 0, 0));
  E.shape(archGeo(h(0.72), h(2.0), h(0.4), h(0.1)), C.accent, place(0, y0, z0 + h(0.014), 0, 0));
  lt(0, y0 + h(2.45), z0 + h(0.35), h(0.55), C.accent, 4, 0, 0.3);
  const hatch = spot(0, y0, z0 + h(0.9), h(1.2));

  // ── ceiling lamp ──
  E.shape(new T.CircleGeometry(h(0.5), 20), C.accent, place(0, y1 - h(0.006), zc, Math.PI / 2, 0), 0.9);
  lt(0, y1 - h(0.3), zc, h(1.3), C.accent, 4, 0.2, 0.2);

  // ── dash at the front: rounded block, accent inlays, the partner stands on it ──
  const DASH_X = h(1.8), DASH_D = h(1.0), DASH_H = h(0.84);
  B.rbox(0, y0 + DASH_H / 2, FZ - DASH_D / 2, DASH_X, DASH_H / 2, DASH_D / 2, h(0.2), C.wall, 1.25, { fine: true });
  E.shape(rrGeo(-h(1.3), -h(0.1), h(1.3), h(0.1), h(0.1)), C.accent, place(0, y0 + DASH_H + h(0.004), FZ - h(0.62), -Math.PI / 2, 0), 0.9);
  E.shape(rrGeo(-h(1.35), -h(0.045), h(1.35), h(0.045), h(0.045)), C.accent, place(0, y0 + h(0.42), FZ - DASH_D - h(0.004), 0, Math.PI), 0.9);
  for (let i = 0; i < 4; i++) E.shape(rrGeo(-h(0.12), -h(0.05), h(0.12), h(0.05), h(0.05)), C.accent, place(-h(0.9) + i * h(0.6), y0 + DASH_H + h(0.004), FZ - h(0.3), -Math.PI / 2, 0), 0.7);
  W('dash', -DASH_X, DASH_X, y0, y0 + DASH_H, FZ - DASH_D, FZ + 0.5);
  const dashTop = y0 + DASH_H, dashPart = { x: h(1.05), y: dashTop, z: FZ - h(0.5) };
  const cockpit = spot(0, y0, FZ - h(1.45), h(1.2));
  cockpit.localPos = new T.Vector3(0, y0, FZ - h(1.45));

  // ── pens: 4 rounded bays along the left wall ──
  const penLocal = [], PEN_Y = y0 + h(0.1), PEN_D = h(1.4);
  for (let i = 0; i < N_PEN; i++) {
    const pz = zc + h(-2.4 + 1.6 * i), px = -hx + PEN_D / 2; penLocal.push(new T.Vector3(px, 0, pz));
    B.rbox(px, y0 + h(0.05), pz, PEN_D / 2, h(0.05), h(0.74), h(0.04), C.wall, 1.45);
    B.shape(rrGeo(-h(0.68), -h(0.72), h(0.68), h(0.72), h(0.25)), C.dark, place(-hx + h(0.01), y0 + h(0.95), pz, 0, Math.PI / 2));
    E.shape(new T.CylinderGeometry(h(0.035), h(0.035), h(1.5), 6, 1), C.accent, place(-hx + PEN_D, y0 + h(0.95), pz, 0, 0).multiply(new T.Matrix4().makeRotationX(Math.PI / 2)));
    lt(px, y0 + h(1.5), pz, h(0.4), C.accent, 4, i * 0.13, 0.35);
    W('pen' + i, -hx - 0.5, -hx + PEN_D + h(0.04), -1, y0 + h(1.0), pz - h(0.8), pz + h(0.8));
  }
  for (let k = 0; k <= N_PEN; k++) B.rbox(-hx + PEN_D / 2, y0 + h(0.5), zc + h(-3.2 + 1.6 * k), PEN_D / 2, h(0.5), h(0.04), h(0.035), C.wall, 1.2);

  // ── right wall: kitchen counter (burners + menu boxes) and the crafting table, rounded blocks ──
  const KZ = zc - h(2.1), KW = h(0.55), KTOP = y0 + h(0.76);
  B.rbox(hx - KW, y0 + h(0.38), KZ, KW, h(0.38), h(1.2), h(0.14), C.wall, 1.25);
  for (const dz of [-0.45, 0.45]) E.shape(new T.CircleGeometry(h(0.14), 10), C.accent, place(hx - KW - h(0.1), KTOP + h(0.004), KZ + h(dz), -Math.PI / 2, 0), 0.9);
  E.shape(rrGeo(-h(1.0), -h(0.04), h(1.0), h(0.04), h(0.04)), C.accent, place(hx - 2 * KW - h(0.004), y0 + h(0.38), KZ, 0, -Math.PI / 2), 0.9);
  W('kitchen', hx - 2 * KW - h(0.02), hx + 0.5, -1, KTOP, KZ - h(1.2), KZ + h(1.2));
  lt(hx - h(0.5), KTOP + h(0.8), KZ, h(0.45), C.accent, 0, 0, 0);
  const kitchen = spot(hx - h(1.5), y0, KZ, h(1.2));
  const TZ = zc + h(1.0), TW = h(0.6), TTOP = y0 + h(0.7);
  B.rbox(hx - TW, y0 + h(0.35), TZ, TW, h(0.35), TW, h(0.14), C.wall, 1.25);
  E.shape(rrGeo(-h(0.3), -h(0.3), h(0.3), h(0.3), h(0.1)), C.accent, place(hx - TW, TTOP + h(0.004), TZ, -Math.PI / 2, 0), 0.8);
  W('table', hx - 2 * TW - h(0.02), hx + 0.5, -1, TTOP, TZ - TW, TZ + TW);
  const table = spot(hx - h(1.6), y0, TZ, h(1.2));

  // spawn: at the hatch, looking into the cabin
  const spawn = spot(0, y0, z0 + h(2.3), 0, { dir: new T.Vector3(0, 0, 1), localPos: new T.Vector3(0, y0, z0 + h(2.3)) });

  // ── meshes ──
  const shellMesh = new T.Mesh(S.geometry(), matShell); shellMesh.name = 'interior-shell';
  const hullMesh = new T.Mesh(B.geometry(), matLit); hullMesh.name = 'interior-hull';
  const emiMesh = new T.Mesh(E.geometry(), matEmi); emiMesh.name = 'interior-emissive';
  const glassMesh = new T.Mesh(G.geometry(), matGlass); glassMesh.name = 'interior-glass'; glassMesh.renderOrder = 2;
  const lightMesh = new T.InstancedMesh(quadGeo.clone(), matLight, lights.length); lightMesh.name = 'interior-lights';
  const m4 = new T.Matrix4(), qq = new T.Quaternion(), sc = new T.Vector3(), pp = new T.Vector3();
  lights.forEach((l, i) => { pp.set(l.x, l.y, l.z); sc.set(l.size, l.size, l.size); m4.compose(pp, qq, sc); lightMesh.setMatrixAt(i, m4); lightMesh.setColorAt(i, l.c); });
  lightMesh.instanceMatrix.needsUpdate = true; const lightCol = lightMesh.instanceColor.array;
  const menuMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), matCrate, N_MENU); menuMesh.name = 'interior-menu';
  for (let i = 0; i < N_MENU; i++) { menuMesh.setColorAt(i, new T.Color(0x333333)); }
  [shellMesh, hullMesh, emiMesh, glassMesh, lightMesh, menuMesh].forEach((m) => { m.frustumCulled = false; group.add(m); });
  const hullTris = Math.round(S.tris() + B.tris() + E.tris() + G.tris() + lights.length * 2 + 12 * N_MENU);

  // ── pens ──
  const pens = [];
  const petModels = new Array(N_PEN).fill(null);
  const prng = mul(77), PET_S = 1.25 * HM, PEN_R = h(0.4);
  penLocal.forEach((p, i) => {
    const pen = spot(p.x, y0, p.z, h(0.9), { pet: null, index: i });
    pen.setPet = (item) => {
      if (petModels[i]) { try { petModels[i].dispose(); } catch (e) { /* ignore */ } if (petModels[i].group.parent) petModels[i].group.parent.remove(petModels[i].group); petModels[i] = null; }
      pen.pet = item || null;
      if (!item) return;
      try {
        const m = createPet(T, { seed: (item.seed | 0) || hashStr(item.name || 'pet'), plan: item.plan });
        m.group.traverse((o) => { o.frustumCulled = false; });
        m.group.scale.setScalar(PET_S); m.group.position.set(p.x, PEN_Y, p.z); m.group.rotation.y = prng() * 6.28;
        m.setMood(item.mood != null ? item.mood : 0.5); group.add(m.group);
        m.st = { wx: p.x, wz: p.z, wt: 0.5 + prng() * 2, near: false }; petModels[i] = m;
      } catch (e) { console.info('[interior] pet failed', e); petModels[i] = null; }
    };
    pen.clear = () => pen.setPet(null);
    pens.push(pen);
  });
  // ── companion: the active POKEDEX POKEMANS stands on the dash and turns to face the player ──
  let companionModel = null;
  const companion = {
    item: null,
    setPet(item) {
      if (companionModel) { try { companionModel.dispose(); } catch (e) { /* ignore */ } if (companionModel.group.parent) companionModel.group.parent.remove(companionModel.group); companionModel = null; }
      companion.item = item || null;
      if (!item) return;
      try {
        const m = createPet(T, { seed: (item.seed | 0) || hashStr(item.name || 'pet'), plan: item.plan });
        m.group.traverse((o) => { o.frustumCulled = false; });
        m.group.scale.setScalar(1.5 * HM); m.group.position.set(dashPart.x, dashPart.y, dashPart.z); m.setMood(0.8); group.add(m.group); companionModel = m;
      } catch (e) { console.info('[interior] companion failed', e); companionModel = null; }
    },
    clear() { companion.setPet(null); },
  };
  const _ct = new T.Vector3();
  function updateCompanion(dt, pl) {
    const g = companionModel.group;
    _ct.set(pl ? pl.x : 0, dashPart.y, pl ? pl.z : z0);
    companionModel.follow(_ct, dt, { dist: 99, rate: 3 });      // never closer than 99: it only turns toward you
    g.position.set(dashPart.x, dashPart.y, dashPart.z);
  }
  // ── cargo crates were cut; the stub keeps ship.js r25Refresh whole ──
  const cargo = { stacks: [], setStacks(stacks) { cargo.stacks = []; } };
  kitchen.menu = [];
  kitchen.setMenu = (items) => {
    items = (items || []).filter(Boolean).slice(0, N_MENU); kitchen.menu = items;
    const col = new T.Color();
    for (let i = 0; i < N_MENU; i++) {
      const it = items[i];
      if (!it) { sc.set(0, 0, 0); pp.set(0, -100, 0); m4.compose(pp, qq, sc); menuMesh.setMatrixAt(i, m4); continue; }
      const sz = h(0.2) + Math.min(h(0.08), Math.log2(1 + (it.count || 1)) * h(0.016));
      if (it.color != null) col.set(it.color); else col.setHSL((hashStr(it.id || it.name) % 360) / 360, 0.5, 0.45);
      menuMesh.setColorAt(i, col);
      pp.set(hx - KW, KTOP + sz / 2, KZ - h(0.95) + i * h(0.38)); sc.set(sz, sz, sz); m4.compose(pp, qq, sc); menuMesh.setMatrixAt(i, m4);
    }
    menuMesh.instanceMatrix.needsUpdate = true; if (menuMesh.instanceColor) menuMesh.instanceColor.needsUpdate = true;
  };
  kitchen.setMenu([]);

  // ── world sync ──
  let lx = NaN, ly = NaN, lz = NaN;
  function sync() {
    group.updateMatrixWorld(true);
    spots.forEach((s) => { s.obj.pos.copy(s.local).applyMatrix4(group.matrixWorld); s.obj.radius = s.r * U; });
    spawn.dir.set(0, 0, 1).applyQuaternion(group.quaternion);
    lx = group.position.x; ly = group.position.y; lz = group.position.z;
  }
  sync();
  const windows = [win];
  const _tg = new T.Vector3(), _v = new T.Vector3(), _inv = new T.Matrix4(), _n = new T.Vector3();
  // The foot camera (ship.js interiorStep) boom is 6 H behind the head and its clamps are the old 20 x 60 hall: inside a 7.2 H cabin it would sit outside the shell.
  // Until ship.js clamps to interior.room (see TWINK-LOG W3-I OPEN), pull the lens in along its own view ray to stay inside the cabin. Delete when ship.js does it.
  const _cc = new T.Vector3(), _hh = new T.Vector3();
  function containCamera(pl) {
    const cam = engine.camera; if (!cam || !cam.position || !pl) return;
    interior.toLocal(cam.position, _cc); _hh.set(pl.x, pl.y + h(0.8), pl.z);
    const mg = h(0.18), lo = [-hx + mg, y0 + h(0.35), z0 + mg], hi = [hx - mg, y1 - h(0.3), FZ - mg], hv = [_hh.x, _hh.y, _hh.z], cv = [_cc.x, _cc.y, _cc.z];
    let t = Math.min(1, h(2.8) / (Math.hypot(cv[0] - hv[0], cv[1] - hv[1], cv[2] - hv[2]) || 1));      // boom 6 H -> at most 2.8 H (a 7.2 H cabin), then the walls
    const t0 = t;
    for (let k = 0; k < 3; k++) {
      const dd = cv[k] - hv[k];
      const e = hv[k] + t0 * dd; if (dd > 1e-9 && e > hi[k]) t = Math.min(t, (hi[k] - hv[k]) / dd); else if (dd < -1e-9 && e < lo[k]) t = Math.min(t, (lo[k] - hv[k]) / dd);
    }
    if (t >= 1) return;
    t = Math.max(0, t); _cc.set(hv[0] + t * (cv[0] - hv[0]), hv[1] + t * (cv[1] - hv[1]), hv[2] + t * (cv[2] - hv[2]));
    interior.toWorld(_cc, cam.position);
  }
  const interior = {
    group, pocket: group.position, unit: U, H: HM, rooms, room, windows, hatch, spawn, table, kitchen, cockpit, companion, pens, cargo,
    deck: { walls, floorAt(wp, out) {
      const o = out || { point: new T.Vector3(), normal: new T.Vector3(), height: 0, inside: false };
      const l = _v.copy(wp).applyMatrix4(_inv.copy(group.matrixWorld).invert());
      o.inside = Math.abs(l.x) <= hx && l.z >= z0 && l.z <= FZ;
      o.height = FL * U;
      o.point.set(l.x, FL, l.z).applyMatrix4(group.matrixWorld);
      o.normal.copy(_n.set(0, 1, 0)).applyQuaternion(group.quaternion);
      return o;
    } },
    stats: { tris: hullTris, draws: 6 },
    setVisible(b) { group.visible = !!b; },
    toLocal(v, out) { return (out || new T.Vector3()).copy(v).applyMatrix4(_inv.copy(group.matrixWorld).invert()); },
    toWorld(v, out) { return (out || new T.Vector3()).copy(v).applyMatrix4(group.matrixWorld); },
    update(t, dt, playerPos) {
      dt = dt || 0.016; uTime.value = t;
      if (group.position.x !== lx || group.position.y !== ly || group.position.z !== lz) sync();
      if (!group.visible) return;
      try { const sz = engine.renderer.getSize(_v); const pr = engine.renderer.getPixelRatio ? engine.renderer.getPixelRatio() : 1; uH.value = Math.max(200, sz.y * pr); uPx.value = 6.5 * pr; } catch (e) { /* defaults */ }
      for (let i = 0; i < lights.length; i++) {
        const l = lights[i]; const k = l.mode === 4 ? 0.6 + 0.4 * Math.sin(t * l.sp * 6.28 + l.ph * 6.28) : 1;
        lightCol[i * 3] = l.c.r * k; lightCol[i * 3 + 1] = l.c.g * k; lightCol[i * 3 + 2] = l.c.b * k;
      }
      lightMesh.instanceColor.needsUpdate = true;
      let pl = null; if (playerPos) pl = interior.toLocal(playerPos, new T.Vector3());
      for (let i = 0; i < N_PEN; i++) {
        const m = petModels[i]; if (!m) continue;
        const c = penLocal[i], st = m.st, g = m.group;
        let near = false;
        if (pl) near = Math.hypot(pl.x - c.x, pl.z - c.z) < h(3.0) && pl.y < y1;
        if (near !== st.near) { st.near = near; m.setMood(near ? 0.95 : 0.5); }
        if (near) _tg.set(pl.x, PEN_Y, pl.z);
        else {
          st.wt -= dt; if (st.wt <= 0) { const a = prng() * 6.283, r = h(0.1) + prng() * h(0.25); st.wx = c.x + Math.cos(a) * r; st.wz = c.z + Math.sin(a) * r; st.wt = 2.5 + prng() * 4; }
          _tg.set(st.wx, PEN_Y, st.wz);
        }
        m.follow(_tg, dt, near ? { dist: h(0.2), rate: 4 } : { dist: h(0.01), rate: 1.2 });
        const ox = g.position.x - c.x, oz = g.position.z - c.z, od = Math.hypot(ox, oz);
        if (od > PEN_R) { g.position.x = c.x + ox / od * PEN_R; g.position.z = c.z + oz / od * PEN_R; }
      }
      if (companionModel) updateCompanion(dt, pl);
      if (pl) containCamera(pl);
    },
    dispose() {
      if (group.parent) group.parent.remove(group);
      petModels.forEach((m) => { try { m && m.dispose(); } catch (e) { /* ignore */ } });
      menuMesh.geometry.dispose(); menuMesh.dispose();
      if (companionModel) { try { companionModel.dispose(); } catch (e) { /* ignore */ } }
      [shellMesh, hullMesh, emiMesh, glassMesh].forEach((m) => m.geometry.dispose());
      lightMesh.geometry.dispose(); lightMesh.dispose();
      quadGeo.dispose(); matShell.dispose(); matLit.dispose(); matEmi.dispose(); matCrate.dispose(); matLight.dispose(); matGlass.dispose();
    },
  };
  return interior;
}

// ── dev view: only when this module is imported on a page loaded with ?interior2 (window.__int2.view('pen'|'dash'|'kitchen'|'room')) ──
try {
  if (typeof location !== 'undefined' && /[?&]interior2(&|$)/.test(location.search) && typeof document !== 'undefined') {
    import('three').then((THREE) => {
      const W = innerWidth, H = innerHeight, cv = document.createElement('canvas');
      cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99999;background:#0b0710';
      document.body.appendChild(cv);
      const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, logarithmicDepthBuffer: true }); r.setSize(W, H); r.setClearColor(0x0b0710);
      const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, W / H, 0.01, 200);
      const it = createInterior({ THREE, scene: sc, renderer: r }, 1, { scale: 1, pocket: new THREE.Vector3(0, 0, 0) }); it.setVisible(true);
      ['walker', 'jelly', 'strider', 0].forEach((pl, i) => it.pens[i].setPet({ seed: 11 + i * 7, plan: pl, name: 'p' + i }));
      it.companion.setPet({ seed: 5, name: 'partner', plan: 'walker' });
      it.kitchen.setMenu([{ name: 'stew', color: 0xFF5CE1 }, { name: 'ore', color: 0xFFC46B }, { name: 'reed', color: 0x7CFF8A }, { name: 'ice', color: 0x5CE8FF }, { name: 'goo', color: 0x8A3CFF }, { name: 'bun', color: 0xF4F8FF }]);
      const u = it.H, zc = 29.6 - 3.6 * u, player = new THREE.Vector3(0, 0.8, zc), look = new THREE.Vector3(), views = {
        room: [[0, 0.8 + 1.9 * u, zc - 3.3 * u], [0, 0.8 + 1.0 * u, zc + 3 * u], [0, 0.8, zc]],
        pen: [[1.5 * u, 0.8 + 1.6 * u, zc - 0.5 * u], [-3.2 * u, 0.8 + 0.6 * u, zc], [-1, 0.8, zc]],
        dash: [[0, 0.8 + 1.5 * u, zc - 2 * u], [0, 0.8 + 1.0 * u, zc + 3.4 * u], [0, 0.8, zc]], kitchen: [[-1 * u, 0.8 + 1.6 * u, zc], [3.2 * u, 0.8 + 0.7 * u, zc - 2 * u], [0, 0.8, zc]],
      };
      window.__int2 = { it, cam, player, view(n) { const v = views[n]; cam.position.set(...v[0]); look.set(...v[1]); cam.lookAt(look); player.set(...v[2]); } };
      window.__int2.view('room');
      let last = performance.now();
      const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; it.update(now / 1000, dt, player); r.render(sc, cam); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    });
  }
} catch (e) { /* dev view only */ }
