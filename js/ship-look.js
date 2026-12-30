// ship-look.js — the ONE look for every structure (7/11, Burger House, CVS, village huts, hub arch, station). Pure module: needs THREE passed in, no DOM.
//
//   API
//     DUSK                        the default violet ramp (first entry of js/galaxy3d.js FAMILIES): { ramp:[deep, lo, mid, hi, sky], accent }  (hex ints)
//     palette(ps)                 -> { deep, lo, mid, hi, sky, accent }  hex ints. Reads the LIVE planet ramp (ps.palette, set by ship-planet when a planet is landed on), else DUSK.
//     TONES                       building roles derived from DUSK (never hand-picked hex per building): the five ramp stops (deep lo mid hi sky) + wall, trim, dark, floor, shelf, shelfD, chrome, accent,
//                                 glow, plus stock[] (4 shelf-stock tones).
//                                 Brand marks stay the only saturated colours and live in the building files (7/11 stripes, Burger red, CVS cross).
//     tone(role, ps?)             the same roles from a live planet ramp.
//     softMat(T, ps, opts)        THE lit material: vertex colour + vertex normal, shared planet light rig (sky fill + wrapped sun key + moon key + fog, exactly ship-planet LIGHT_GLSL) with a
//                                 4-step soft toon ramp on the key and a faint view rim. opts.flat = true derives normals per pixel (geometry with no normal attribute), opts.ambient = the flat ambient floor (0.22; the station hangar uses a brighter one).
//                                 Binds to ps.shared (uLightDir, uUpW, uFogCol, uFogK, uNight) or globalThis.EMGOR_SKY_UNIFORMS.
//     NEAR_FADE                   { value } shared uniform: surfaces (not up-facing) closer than value world units to the camera alpha-blend down to 15 % (nearBlend flips `transparent` while value > 0). ship-foot.js drives it (1.2 H on foot).
//     roofMat(T, ps, opts)        softMat for a ROOF group (B-A13 cutaway roofs): vertices carry aRf (cx,cz,hx,hz = the footprint, mesh-local metres) + aRy (head must be below this y). While the head is inside the footprint
//                                 (+ROOF.MARGIN) the whole roof screen-door-dithers to uRoofA (<= ROOF.ALPHA); walls (plain softMat) never fade. opts.unlit = baked vertex colour, no light (hub stone).
//     roofAttrs(T, geo, cx, cz, hx, hz, yMax)   add the footprint attributes to every vertex of a roof geometry (a per-hut footprint needs one call per hut on its own sub-geometry, or roofAttrAt on a raw array)
//     roofStep(mat, dt, hx, hy, hz, inside)     driver (called from the structure's own update): head in mesh-local metres (instanced: the group space, the shader undoes instanceMatrix), inside = exact footprint hit.
//                                 uRoofA eases to ROOF.ALPHA in ROOF.DOWN s and back in ROOF.UP s. roofOpacity(mat) reads it.
//     glowMat(T, uTime)           the emissive twin (neon, windows, lamps): vertex colour, a slow shimmer, no lighting, no tone map.
//     unlitMat(T, opts)           MeshBasicMaterial pass-through for baked-light / flat things (hub stone, flames, glass): one place to restyle them.
//     LOOK                        tunables: STEPS (toon bands, baked into the shader define), SOFT (band edge softness), RIM, and BEVEL { geoMin, softMin, frac, rMax, m }.
//     bevelRadius(w,h,d)          the default corner radius for a w x h x d box (store metres): min(BEVEL.rMax, BEVEL.frac * smallest side).
//     boxKind(w,h,d,skip,rx,geoMin?)  'bevel' (real rounded geometry) | 'soft' (12-tri box with pillowed vertex normals) | 'flat' (thin boards, nothing to round).
//     bevelTemplate(w,h,d,rad,m)  cached { pos:Float32Array, nrm:Float32Array } of a rounded box centred on the origin. Cache key = dims + radius + segments (ship-geo-cache.js).
//     softNormal(fn, sx, sy, sz)  the pillowed normal for a corner (sx,sy,sz = +-1) of a flat face normal fn.
//     rboxEmit(hx,hy,hz,rad,m,emit)   the single rounded-box generator everyone shares (ship-world rbox, ship-village boxG, ship-hub arch).
import { createGeoCache } from './ship-geo-cache.js';

export const DUSK = { ramp: [0x1E1536, 0x4B3A7C, 0x8A74C4, 0xB9A5E3, 0xE6DCF7], accent: 0xFFC38A };
export const LOOK = {
  STEPS: 4, SOFT: 0.07, RIM: 0.22,
  BEVEL: { geoMin: 0.2, softMin: 0.12, frac: 0.3, rMax: 0.16, m: 1, soft: 0.55 },
};

const _a = { r: 0, g: 0, b: 0 };
export function mixHex(a, b, t) {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255, br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
}
export function palette(ps) {
  const p = ps && ps.palette, r = p && p.ramp && p.ramp.length >= 5 ? p.ramp : DUSK.ramp;
  return { deep: r[0], lo: r[1], mid: r[2], hi: r[3], sky: r[4], accent: p && p.accent != null ? p.accent : DUSK.accent };
}
function tonesOf(P) {
  return {
    deep: P.deep, lo: P.lo, mid: P.mid, hi: P.hi, sky: P.sky,
    wall: mixHex(P.sky, 0xFFFFFF, 0.55), trim: P.hi, dark: P.deep, floor: mixHex(P.hi, P.mid, 0.5), shelf: P.sky, shelfD: P.lo, chrome: mixHex(P.hi, P.sky, 0.4),
    accent: P.accent, glow: mixHex(P.accent, 0xFFFFFF, 0.45), stock: [P.accent, P.hi, P.mid, P.sky],
  };
}
export const TONES = tonesOf(palette(null));
export function tone(role, ps) { const t = tonesOf(palette(ps)); return t[role]; }

// ── lit material: the planet light rig (ship-planet LIGHT_GLSL: hemisphere fill + wrapped key + cool moon key + fog) with a soft toon ramp on the key ──
const VERT = /* glsl */`
varying vec3 vC; varying vec3 vV; varying vec3 vNw;
#ifdef ROOF
attribute vec4 aRf; attribute float aRy; uniform vec3 uHead; uniform float uRoofA; uniform float uRoofM; varying float vRA;
#endif
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vC = color;
  #ifdef ROOF
    vec3 hl = uHead;
    #ifdef USE_INSTANCING
      hl = (inverse(instanceMatrix) * vec4(uHead, 1.0)).xyz;
    #endif
    vec2 re = abs(hl.xz - aRf.xy) - aRf.zw;
    vRA = (max(re.x, re.y) < uRoofM && hl.y < aRy) ? uRoofA : 1.0;
  #endif
  vec4 lp = vec4(position, 1.0);
  vec3 nl = normal;
  #ifdef USE_INSTANCING
    lp = instanceMatrix * lp;
    nl = mat3(instanceMatrix) * nl;
  #endif
  vNw = mat3(modelMatrix) * nl;
  #ifdef USE_INSTANCING_COLOR
    vC *= instanceColor;
  #endif
  vec4 mv = modelViewMatrix * lp;
  vV = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const FRAG_SOFT = /* glsl */`
uniform vec3 uLight; uniform vec3 uUpW; uniform vec3 uSky; uniform float uFogK; uniform float uNightF; uniform float uRim; uniform float uSoft; uniform float uAmb; uniform float uNear;
varying vec3 vC; varying vec3 vV; varying vec3 vNw;
#ifdef ROOF
varying float vRA;
#endif
#include <common>
#include <logdepthbuf_pars_fragment>
float toon(float x){ float s = 0.0; for (int i = 1; i < STEPS; i++){ float e = float(i) / float(STEPS); s += smoothstep(e - uSoft, e + uSoft, x); } return s / float(STEPS - 1); }
void main(){
  #include <logdepthbuf_fragment>
  #ifdef ROOF
    if (vRA < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > vRA) discard;      // cutaway roof: screen-door dither to uRoofA
    #ifdef UNLIT
      gl_FragColor = vec4(vC, 1.0);
      #include <colorspace_fragment>
      return;
    #endif
  #endif
  vec3 Lw = normalize(uLight), Uw = normalize(uUpW);
  #ifdef FLAT_N
    vec3 Nv = normalize(cross(dFdx(vV), dFdy(vV)));
    vec3 N = Nv * mat3(viewMatrix);
  #else
    vec3 N = normalize(vNw);
    if (dot(N, N) < 0.5) N = normalize(cross(dFdx(vV), dFdy(vV)) * mat3(viewMatrix));
    vec3 Nv = normalize(mat3(viewMatrix) * N);
  #endif
  // camera near-fade (ship-foot.js sets NEAR_FADE): a wall / ceiling / awning within uNear (0.4 H) of the lens alpha-blends down to 0 at half the radius (D1b: true alpha, no dither; the material is in the transparent queue only while NEAR_FADE > 0, see nearBlend).
  // Up-facing surfaces (floors, plate tops) never fade.
  float nd = length(vV);
  float na = 1.0;
  if (uNear > 0.0 && nd < uNear && dot(N, Uw) < 0.75) na = smoothstep(0.5 * uNear, uNear, nd);
  if (na < 0.01) discard;
  float h = dot(N, Uw) * 0.5 + 0.5;
  vec3 fill = mix(vC * vec3(0.2, 0.13, 0.3), uSky * 0.8 + vec3(0.04, 0.02, 0.09), h);
  float w = clamp((dot(N, Lw) + 0.3) / 1.3, 0.0, 1.0);
  float wm = clamp((dot(N, -Lw) + 0.3) / 1.3, 0.0, 1.0);
  vec3 key = vec3(1.0, 0.9, 0.8) * toon(w) * (1.0 - uNightF) + vec3(0.5, 0.62, 1.0) * toon(wm) * 0.4 * uNightF;
  vec3 col = vC * (fill * 0.6 + key * 0.5 + uAmb);
  col += pow(1.0 - abs(dot(Nv, normalize(-vV))), 3.0) * uRim * vec3(0.5, 0.3, 0.85) * (0.4 + 0.6 * h);
  float f = min(1.0 - exp(-pow(length(vV) * uFogK, 2.0)), 0.985);
  col = mix(col, uSky, f);
  gl_FragColor = vec4(col, na);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const FRAG_GLOW = /* glsl */`
uniform float uTime;
varying vec3 vC; varying vec3 vV;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(vC * (0.94 + 0.08 * sin(uTime * 3.0 + vC.g * 9.0 + vV.x * 0.02)), 1.0);
  #include <colorspace_fragment>
}`;
// world units: fade radius around the camera for every softMat surface (0 = off). ship-foot.js sets CAM.FADE_R x H each foot frame.
// D1b true alpha: while value > 0 every near-fade material (softMat, the parts lit program) is `transparent` (alpha-blended, depthWrite stays on so the opaque-valued pixels still depth-test
// exactly as before); at 0 (flight, space) they are plain opaque again, so the opaque path is unchanged. The flag flips only when value crosses 0.
const _nearMats = new Set();
let _nearV = 0;
export const NEAR_FADE = {};
Object.defineProperty(NEAR_FADE, 'value', { enumerable: true, get() { return _nearV; }, set(v) { const on = v > 0, was = _nearV > 0; _nearV = v; if (on !== was) for (const m of _nearMats) m.transparent = on; } });
// MeshBasicMaterial twin of the near-fade (for unlit parts that sit beside lit ones, e.g. a pet's glow mesh): alpha -> 0 at half the radius, same colour. ship-human.js: `emiMat = nearBasic(new THREE.MeshBasicMaterial({ vertexColors: true }))`.
export function nearBasic(m) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNear = NEAR_FADE;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vNd;').replace('#include <project_vertex>', '#include <project_vertex>\nvNd = length(mvPosition.xyz);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNear; varying float vNd;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (uNear > 0.0) { float na = smoothstep(0.5 * uNear, uNear, vNd); if (na < 0.01) discard; gl_FragColor.a *= na; }');
  };
  m.customProgramCacheKey = () => 'nearBasic';
  return nearBlend(m);
}
export function nearBlend(m) {
  _nearMats.add(m); m.transparent = _nearV > 0; m.userData.nearBlend = true;
  if (m.addEventListener) m.addEventListener('dispose', () => _nearMats.delete(m));
  return m;
}
export function softMat(T, ps, opts) {
  opts = opts || {};
  const m = new T.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG_SOFT, vertexColors: true, side: T.DoubleSide, defines: Object.assign({ STEPS: LOOK.STEPS }, opts.flat ? { FLAT_N: 1 } : {}, opts.roof ? { ROOF: 1 } : {}, opts.roof && opts.unlit ? { UNLIT: 1 } : {}),
    uniforms: { uHead: { value: new T.Vector3(0, -1e9, 0) }, uRoofA: { value: 1 }, uRoofM: { value: ROOF.MARGIN }, uNear: NEAR_FADE, uLight: { value: new T.Vector3(-0.62, 0.52, 0.4).normalize() }, uUpW: { value: new T.Vector3(0, 1, 0) }, uSky: { value: new T.Color(0.36, 0.3, 0.5) }, uFogK: { value: 0 }, uNightF: { value: 0 }, uRim: { value: LOOK.RIM }, uSoft: { value: LOOK.SOFT }, uAmb: { value: opts.ambient != null ? opts.ambient : 0.22 } },
  });
  nearBlend(m);
  const S = (ps && ps.shared) || (typeof globalThis !== 'undefined' && globalThis.EMGOR_SKY_UNIFORMS) || null;
  if (S) { const u = m.uniforms; u.uLight = S.uLightDir; u.uUpW = S.uUpW; u.uSky = S.uFogCol; u.uFogK = S.uFogK; u.uNightF = S.uNight; }
  return m;
}
export const ROOF = { ALPHA: 0.2, DOWN: 0.16, UP: 0.2, MARGIN: 1.5 };      // cutaway roofs: target coverage while the head is inside, seconds to get there / back, eligibility margin around the footprint (mesh metres)
export function roofMat(T, ps, opts) { const m = softMat(T, ps, Object.assign({}, opts, { roof: true })); m.userData.roof = true; return m; }
export function roofAttrs(T, geo, cx, cz, hx, hz, yMax) {
  const n = geo.attributes.position.count, a = new Float32Array(n * 4), y = new Float32Array(n);
  for (let i = 0; i < n; i++) { a[i * 4] = cx; a[i * 4 + 1] = cz; a[i * 4 + 2] = hx; a[i * 4 + 3] = hz; y[i] = yMax; }
  geo.setAttribute('aRf', new T.Float32BufferAttribute(a, 4)); geo.setAttribute('aRy', new T.Float32BufferAttribute(y, 1));
  return geo;
}
export function roofStep(mat, dt, hx, hy, hz, inside) {
  const u = mat.uniforms; u.uHead.value.set(hx, hy, hz);
  const a = u.uRoofA.value, to = inside ? ROOF.ALPHA : 1, rate = (1 - ROOF.ALPHA) / (inside ? ROOF.DOWN : ROOF.UP);
  u.uRoofA.value = a < to ? Math.min(to, a + rate * dt) : Math.max(to, a - rate * dt);
  return u.uRoofA.value;
}
export function roofOpacity(mat) { return mat.uniforms.uRoofA.value; }
export function glowMat(T, uTime) {
  return new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_GLOW, vertexColors: true, side: T.DoubleSide, uniforms: { uTime: uTime || { value: 0 } } });
}
export function unlitMat(T, opts) { return new T.MeshBasicMaterial(opts || {}); }

// ── rounded boxes ──
// rounded box shell centred on the origin (half extents hx,hy,hz, bevel r, m segments per 45 degrees): emit(pa, pb, pc, na, nb, nc) per triangle with smooth outward normals.
export function rboxEmit(hx, hy, hz, rad, m, emit) {
  // D1b (2026-12-30): m = arc segments per 90 deg edge (m = 1 chamfer, m = 2 the old default look). Topology = 6 flat faces inset by r + 12 edge strips (m quads each) + 8 corner octants (m x m triangle grid).
  // The old generator (patches per face half, m per 45 deg) started the negative-side patches at the positive corner, so on a long box the face tilted across its whole length (hip roof, error <= 0.29 r).
  // Every vertex sits exactly on the ideal rounded-box surface with the ideal normal; the flat faces are exactly flat; m = 1 is 44 tris (was 48), m = 2 is 92 (was 192).
  const h = [hx, hy, hz], r = Math.max(1e-3, Math.min(rad, hx * 0.999, hy * 0.999, hz * 0.999)), seg = Math.max(1, m | 0), Q = Math.PI / 2 / seg;
  const P = (sg, n) => ({ p: [(h[0] - r) * sg[0] + r * n[0], (h[1] - r) * sg[1] + r * n[1], (h[2] - r) * sg[2] + r * n[2]], n });
  const tri = (A, B, C) => {
    const ux = B.p[0] - A.p[0], uy = B.p[1] - A.p[1], uz = B.p[2] - A.p[2], wx = C.p[0] - A.p[0], wy = C.p[1] - A.p[1], wz = C.p[2] - A.p[2];
    const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
    if (cx * cx + cy * cy + cz * cz < 1e-24) return;                                   // degenerate (a zero-width flat region): nothing to draw
    if (cx * (A.n[0] + B.n[0] + C.n[0]) + cy * (A.n[1] + B.n[1] + C.n[1]) + cz * (A.n[2] + B.n[2] + C.n[2]) < 0) emit(A.p, C.p, B.p, A.n, C.n, B.n); else emit(A.p, B.p, C.p, A.n, B.n, C.n);
  };
  const quad = (A, B, C, D) => { tri(A, B, C); tri(A, C, D); };
  const unit = (axis, sgn) => { const n = [0, 0, 0]; n[axis] = sgn; return n; };
  for (let axis = 0; axis < 3; axis++) for (let sgn = -1; sgn <= 1; sgn += 2) {
    const a1 = (axis + 1) % 3, a2 = (axis + 2) % 3, nA = unit(axis, sgn);
    const cf = (s1, s2) => { const sg = [0, 0, 0]; sg[axis] = sgn; sg[a1] = s1; sg[a2] = s2; return P(sg, nA); };
    quad(cf(-1, -1), cf(1, -1), cf(1, 1), cf(-1, 1));                                            // flat face
    for (const [b, s] of [[a1, 0], [a2, 1]]) {                                                    // edge strips, each edge once (from the lower axis index)
      if (axis > b) continue;
      for (let sb = -1; sb <= 1; sb += 2) {
        const o = s ? a1 : a2, arc = (k, e) => {                                                  // k = arc step, e = end (-1 / +1) along the edge
          const th = Q * k, n = [0, 0, 0]; n[axis] = sgn * Math.cos(th); n[b] = sb * Math.sin(th);
          const sg = [0, 0, 0]; sg[axis] = sgn; sg[b] = sb; sg[o] = e; return P(sg, n);
        };
        for (let k = 0; k < seg; k++) quad(arc(k, -1), arc(k, 1), arc(k + 1, 1), arc(k + 1, -1));
      }
    }
  }
  for (let sx = -1; sx <= 1; sx += 2) for (let sy = -1; sy <= 1; sy += 2) for (let sz = -1; sz <= 1; sz += 2) {
    const sg = [sx, sy, sz], V = (u, v) => {                                                      // octant grid point: weights sin(Q i), sin(Q j), sin(Q l) with i + j + l = seg (edge points match the strips)
      const j = u, l = v, i = seg - u - v, d = [sx * Math.sin(Q * i), sy * Math.sin(Q * j), sz * Math.sin(Q * l)], L = Math.hypot(d[0], d[1], d[2]);
      return P(sg, [d[0] / L, d[1] / L, d[2] / L]);
    };
    for (let u = 0; u < seg; u++) for (let v = 0; v < seg - u; v++) {
      tri(V(u, v), V(u + 1, v), V(u, v + 1));
      if (v < seg - u - 1) tri(V(u + 1, v), V(u + 1, v + 1), V(u, v + 1));
    }
  }
}
export function bevelRadius(w, h, d) { const B = LOOK.BEVEL; return Math.min(B.rMax, B.frac * Math.min(w, h, d)); }
export function boxKind(w, h, d, skip, rx, geoMin) {      // geoMin overrides BEVEL.geoMin (the big old compact store is modelled at 2.3x the scale)
  const mn = Math.min(w, h, d), B = LOOK.BEVEL;
  if (mn < B.softMin) return 'flat';
  if (skip || mn < (geoMin != null ? geoMin : B.geoMin)) return 'soft';
  return 'bevel';
}
const BEVEL_GEO = createGeoCache();
const _k = (v) => Math.round(v * 1000);
export function bevelTemplate(w, h, d, rad, m) {
  const key = 'bevel|' + [w, h, d, rad, m].map(_k).join('|');
  return BEVEL_GEO.acquire(key, () => {
    const pos = [], nrm = [];
    rboxEmit(w / 2, h / 2, d / 2, rad, m, (a, b, c, na, nb, nc) => { pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); nrm.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]); });
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), n: pos.length / 9 };
  });
}
export function softNormal(fn, sx, sy, sz) {
  const k = LOOK.BEVEL.soft, x = fn[0] + k * sx, y = fn[1] + k * sy, z = fn[2] + k * sz, l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}
export function bevelCacheStats() { return BEVEL_GEO.stats(); }
