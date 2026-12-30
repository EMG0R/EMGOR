/* galaxy3d.js — EMGOR fractal galaxy engine, true-3D edition.
   Renders galaxy.json (falls back to js/galaxy-stub.json) as one real
   THREE.Scene: every body — including the black hole at the virtual root
   "emgor" — is a real Object3D at a real absolute (x, y, z) world position,
   sharing one coordinate space. The camera is the only thing that moves;
   nothing is rescaled or re-projected per-node the way the old fake-3D
   Canvas engine (js/galaxy2d.js) had to. See that file for the full
   behavioral spec this file reproduces — this file is a renderer swap,
   not a behavior change.

   Stack: three.js r160, loaded as a pinned ESM build straight from a CDN.
   No bundler, no build step — this *is* the shipped file. */

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import * as GL from './galaxy-layout.js';
import * as PAL from './galaxy-pal.js';

(function () {
    'use strict';

    // ─── constants (ported 1:1 from galaxy2d.js — same galaxy shape) ──
    var VOID = '#060112';   // near-black, faint violet — deep cinematic void
    var ROOT_SYS_R = GL.ROOT_SYS_R, BODY_F = GL.BODY_F, ORBIT_MIN = GL.ORBIT_MIN, ORBIT_MAX = GL.ORBIT_MAX;   // layout constants live in galaxy-layout.js (pure, node-tested)
    // pulled ~15% closer around the black hole vs. the old 0.58/1.0 (verified
    // against the accretion disk's outer radius below — see DISK_OUTER_MULT)
    var MARGIN_X = 8, MARGIN_Y = 14;   // tight frame: the system should reach the edges
    var FLY_DUR = 1.15;             // seconds, fractal zoom flight
    var CHILD_BOOST = 1.9;          // visual size boost for the focused nav ring
    var TAU = Math.PI * 2;
    var BASE_ROT = 0.022;           // rad/s — slow chill shared orbital drift


    // the primary (flat, in-orbital-plane) accretion disk's outer radius, as
    // a multiple of the black hole core radius. Pulled in from 3.2 to 1.6
    // (compensating for BH_CORE_BOOST below so the disk's absolute reach in
    // world units stays the same) alongside the ORBIT_MIN/MAX tightening —
    // the disk used to reach almost to the innermost root planet's orbit;
    // verified clear (see report) with >=1 planet-radius of gap.
    var DISK_OUTER_MULT = 1.5;  // (re-tuned with BH_CORE_BOOST=1.3 below)
    // black hole core, +25% per Emory's ask for a bigger, more commanding
    // presence — every other black-hole element (disks, photon arcs,
    // particle field, halo) is sized as core * <multiplier>, so they all
    // grow proportionally for free.
    var BH_CORE_BOOST = GL.BH_CORE_BOOST;

    var reducedMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ─── seeded randomness (identical to galaxy2d.js — determinism is the
    // contract: same node id -> same hash -> same PRNG stream -> same look,
    // forever, in every renderer that ever reads this file) ───────────
    var hash32 = GL.hash32, mulberry32 = GL.mulberry32;

    function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
    function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function wrapAngle(a) {
        a = a % TAU;
        if (a > Math.PI) a -= TAU;
        else if (a < -Math.PI) a += TAU;
        return a;
    }

    // ─── LOCKED color scheme: the ten NMS-style families (restored 2026-11-27) ─
    // Each family is ONE 5-stop ramp [deep shadow, low, mid, high, sky] plus
    // a sea, an atmosphere glow and ONE accent. lo = ramp[1], hi = ramp[3] are
    // the original hand-picked terrain tones (pre cdcc583); deep = lo with
    // lightness x0.45, mid = lerp(lo, hi, 0.5), sky = hi + 0.25 lightness
    // (clamped 0.95). Landed terrain, flora, rocks, water and sky horizon all
    // sample the ramp (ps.palette exposes it). Sea / atmo / acc are the old
    // table values verbatim. The accent is reserved for bioluminescence,
    // signs, creature markings. A node rolls its family from its id (uniform
    // over ten, same roll as before cdcc583); children inherit the family.
    var PALETTES = PAL.PALETTES;

    // one consistent, fixed world-space light direction for every planet
    // shader — stylized in-shader lighting, deliberately NOT physical.
    var LIGHT_DIR = new THREE.Vector3(-0.62, 0.52, 0.4).normalize();

    // ─── three.js state ────────────────────────────────────────
    var renderer, scene, camera;
    var composer = null, bloomPass = null;  // post chain (null until addons load)
    var lookDepth = null, lookFocus = 100, lookPass = null, lookAmt = 0, lookNight = 0, lookTm = false, lookStamp = 0;   // look rev 28: landed-view post (soft DoF, vignette, grain) + AgX while landed
    var visionPass = null;                  // rev 23 vision effects pass (after bloom, before OutputPass)
    var vis = { blur: 0, chroma: 0, hue: 0, wobble: 0, double: 0, contrast: 0, invert: 0, tint: [0, 0, 0], tintAmt: 0, fov: 0, timeScale: 1 };
    var visFovApplied = 0;
    var bgCanvas, bgCtx, fxCanvas, fxCtx;   // 2D backdrop / foreground fx layers
    var labelsEl, crumbEl, homeBtn;
    var W = 0, H = 0, DPR = 1;
    // perf rev 17 (ship-perf.js quality manager hooks)
    var dprCap = 2;                      // renderer pixel-ratio cap, set via engine.setPixelRatioCap
    var probe = null;   // H03 perf probe (tools/test-browser.mjs --perf): { gpu: [ms per composer.render], passes: [{name, calls, tris}] } while on, else null
    var dynRes = 1, gpuExt = null, gpuPend = [], gpuRing = [], gpuFrames = 0, gpuUp = 0, lastLookOn = false;   // F7 governor state
    var bloomOn = true, bloomScale = 1;  // engine.setBloom
    var starN = 0, dustN = 0, starDust = null;
    var frameCbs = [], wallMs = 0;
    var perfStats = { calls: 0, tris: 0, points: 0, lines: 0, programs: 0, geoms: 0, textures: 0, stepMs: 0, renderMs: 0, wallMs: 0, frames: 0 };
    var availX = 0, availY = 0;
    var time = 0, lastTs = 0, frame = 0;
    var clockFn = null;
    var FOV = 42, fovRad = FOV * Math.PI / 180;

    var root = null;
    var byId = {};
    var byRoute = {};
    var drawOrder = [];             // every non-root node, depth-first

    var focus = null;
    var trans = null;               // {from, to, t, dFrom, dTo}
    var camDist = 1000;             // current camera distance from target

    // orbit-camera angles — full 360° in both, tracked as independent state
    // (never re-derived from a matrix/quaternion, so there is no gimbal-lock
    // *interpretation* problem — see buildCameraTransform()).
    var PITCH_REST = 0.62;
    var yaw = 0, pitch = PITCH_REST;
    var yawV = 0, pitchV = 0;
    var ROT_V_MAX = 8;

    // ─── ship mode port: closure state (see docs/ship-mode.md) ───
    var pilot = null;               // fn(dt) | null — drives the camera instead of the orbit rig
    var camBlend = null;            // {pos, quat, t} — blend from a captured camera pose into the orbit rig
    var escapeHandler = null;       // fn | null — galaxy-view Esc override (ship re-entry)
    var pilotWarned = false;

    var intro = null;
    var overlayNode = null;
    var suppressHash = false;
    var lastFocusedEl = null;

    // shared geometry/texture pools — reused across every body of the same
    // LOD tier so we never allocate per-frame or per-duplicate-tier GPU data
    var SPHERE_GEOM = {};           // tier(segments) -> BufferGeometry
    var RING_TEX = null;            // one shared radial-alpha ring texture
    var GLOW_TEX = null;            // one shared radial glow texture
    var TUBE_GLOW_TEX = null;       // soft cross-section falloff for tube/arc geometry
    var orbitLinePool = {};         // parentId -> THREE.Line (built lazily)

    // ─── data loading (unchanged contract) ────────────────────
    function loadData() {
        return fetch('galaxy.json', { cache: 'no-cache' })
            .then(function (r) { if (!r.ok) throw new Error('no galaxy.json'); return r.json(); })
            .catch(function () {
                return fetch('js/galaxy-stub.json').then(function (r) { return r.json(); });
            });
    }

    function buildTree(data) {
        var t = GL.buildTree(data, seedIdentity);
        root = t.root; byId = t.byId; byRoute = t.byRoute; drawOrder = t.drawOrder;
    }

    // ─── locked color + identity seeding ───────────────────────
    // Palette selection is deterministic but fully independent per node —
    // every body (top-level or deeply nested) rolls its own palette family
    // from its own id; a child of a planet INHERITS the parent's family and
    // re-rolls hue/lightness inside it (D2, 2026-12-27, pending owner eye).
    function familyIndexFor(node) {
        if (node._famIdx !== undefined) return node._famIdx;
        var idx = node.parentNode && node.parentNode.parentNode ? PAL.identityFor(node).famIdx : PAL.familyIndexForId(node.id);      // D2: a child inherits its parent's family; a top-level planet rolls its own
        node._famIdx = idx;
        return idx;
    }

    // small seeded hue/lightness wobble around a palette color — enough
    // that siblings sharing a palette never render bit-identical, small
    // enough that the family read survives.
    function jitterColor(hex, rng, hAmt, lAmt) {
        var c = new THREE.Color(hex);
        var o = { h: 0, s: 0, l: 0 };
        c.getHSL(o);
        c.setHSL(
            ((o.h + (rng() - 0.5) * hAmt) % 1 + 1) % 1,
            clamp(o.s + (rng() - 0.5) * 0.08, 0, 1),
            clamp(o.l + (rng() - 0.5) * lAmt, 0.08, 0.92));
        return c;
    }

    function seedIdentity(node, rng) {
        var famIdx = familyIndexFor(node);
        var fam = PALETTES[famIdx];
        node.famIdx = famIdx; node.famName = fam.name;
        // per-node tint stream (own id) — inherits the FAMILY, re-rolls
        // the exact hues, per the coherent-but-distinct subsystem rule.
        var crng = mulberry32(hash32(node.id + '::tint'));
        var idn = PAL.identityFor(node), dh = idn.dh, dl = idn.dl, ramp = [], ri, ro = { h: 0, s: 0, l: 0 };      // D2: top-level = the old own-id wobble; child = parent's wobble re-rolled >= 9 deg
        crng(); crng();      // keep the stream position (the sea / atmo / acc jitters below read on from the old two draws)
        for (ri = 0; ri < 5; ri++) {      // one shared hue / lightness wobble so the ramp stays one ramp
            var rc = new THREE.Color(fam.ramp[ri]); rc.getHSL(ro);
            rc.setHSL(((ro.h + dh) % 1 + 1) % 1, ro.s, clamp(ro.l + dl, 0.05, 0.95)); ramp.push(rc);
        }
        node.pal = {
            ramp: ramp, deep: ramp[0], lo: ramp[1], mid: ramp[2], hi: ramp[3], sky: ramp[4],
            sea: jitterColor(fam.sea, crng, 0.05, 0.08),
            atmo: jitterColor(fam.atmo, crng, 0.03, 0.06),
            acc: jitterColor(fam.acc, crng, 0.04, 0.06)
        };
        node.pal.ring = node.pal.atmo.clone().lerp(new THREE.Color(0xffffff), 0.35);
        // seeded per-node size variance — real visual variety between
        // siblings instead of a near-uniform blob of same-sized moons
        node.sizeVar = 0.6 + rng() * 0.85;
        node.hasRing = rng() < 0.42;
        node.ringAngle = (rng() - 0.5) * 0.9;      // radial rotation of the ring plane
        node.ringTilt = 0.22 + rng() * 0.2;         // tilt off the orbital plane
        node.pulseRate = 0.4 + rng() * 1.1;
        node.pulsePhase = rng() * TAU;
        // slow self-rotation (axial spin) — every body spins gently on its
        // own axis, seeded so the rate/phase/tilt is a permanent per-node
        // trait rather than random noise each session.
        node.spinRate = 0.045 + rng() * 0.09;
        node.spinPhase = rng() * TAU;
        node.spinTilt = (rng() - 0.5) * 0.5;
        node.spriteSeed = hash32(node.id + '::surface');
        // shader-surface seeds (own stream so tweaking one knob never
        // reshuffles the others): biome mode, noise domain offset, scale,
        // domain-warp strength, gas band count, sea level, accent speckle.
        var srng = mulberry32(node.spriteSeed);
        node.biome = srng() < 0.38 ? 'gas' : 'terra';
        node.shSeed = new THREE.Vector3(srng() * 43.0, srng() * 43.0, srng() * 43.0);
        node.shFreq = 2.1 + srng() * 1.7;
        node.shWarp = 0.55 + srng() * 0.95;
        node.shBands = 5.0 + srng() * 8.0;
        node.shSea = 0.43 + srng() * 0.12;
        node.shSpeckle = srng() < 0.3 ? 0.4 + srng() * 0.6 : 0.0;
        // geometry LOD tier from navigational depth — shallow nodes are
        // seen large & close, deep leaves small, so coarser is plenty.
        node.geomTier = node.depth <= 1 ? 48 : (node.depth === 2 ? 32 : 20);
    }

    // ─── planet surface + atmosphere shaders (the NMS look) ────────────
    // One ShaderMaterial per planet (~60 nodes — trivial). Fragment does
    // 4-octave value-noise fbm with domain warping over the OBJECT-space
    // sphere position (seeded offset per planet, so the pattern is welded
    // to the surface and spins with the body), split into two biome modes:
    // terra (chunky smoothstepped continents over a contrasting sea) and
    // gas (flowing warped latitude bands). Lighting is stylized in-shader
    // wrap diffuse — high-key like NMS, night side only mildly darkened —
    // plus an inner Fresnel limb tint in the atmosphere color.
    var PLANET_VERT = [
        'varying vec3 vObjPos;',
        'varying vec3 vWorldNormal;',
        'varying vec3 vViewDir;',
        'void main() {',
        '    vObjPos = position;',
        '    vec4 wp = modelMatrix * vec4(position, 1.0);',
        '    vWorldNormal = normalize(mat3(modelMatrix) * normal);',
        '    vViewDir = cameraPosition - wp.xyz;',
        '    gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
    ].join('\n');

    var PLANET_NOISE = [
        'float nhash(vec3 p) {',
        '    p = fract(p * 0.3183099 + 0.1);',
        '    p *= 17.0;',
        '    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));',
        '}',
        'float vnoise(vec3 x) {',
        '    vec3 i = floor(x);',
        '    vec3 f = fract(x);',
        '    f = f * f * (3.0 - 2.0 * f);',
        '    return mix(mix(mix(nhash(i + vec3(0.0, 0.0, 0.0)), nhash(i + vec3(1.0, 0.0, 0.0)), f.x),',
        '                   mix(nhash(i + vec3(0.0, 1.0, 0.0)), nhash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),',
        '               mix(mix(nhash(i + vec3(0.0, 0.0, 1.0)), nhash(i + vec3(1.0, 0.0, 1.0)), f.x),',
        '                   mix(nhash(i + vec3(0.0, 1.0, 1.0)), nhash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);',
        '}',
        'float fbm(vec3 p) {',
        '    float v = 0.0;',
        '    float a = 0.5;',
        '    for (int i = 0; i < 4; i++) {',
        '        v += a * vnoise(p);',
        '        p = p * 2.07 + vec3(11.3, 7.9, 5.1);',
        '        a *= 0.5;',
        '    }',
        '    return v;',
        '}'
    ].join('\n');

    // ─── 2026-11-04 far relief (pilot mode). The orbital sphere of the active + nearest 2 terra planets within 8 R displaces its vertices by a 2-octave
    // copy of ship-planet's hfun (ORBIT_RELIEF_GLSL; JS mirror ship-planet.sampleHeightLo), amplitude uRelO = 0 at >= 8 R, 1 at <= 4 R. Same draw call, same
    // material (uniform), only the geometry is swapped to a 64x45 sphere while relief is on. fbmLo = 0.625 v0 + 0.3125 v1 (mean-matched to the 4-octave fbm),
    // no fine 3.7x term. ship-planet's globe (GLOBE_VERT) starts from this SAME function at 3 R and eases to the full one: relief is never summed, so no double
    // application. The string holds functions only (no uniforms) so ship-planet can paste it into the globe shader. Published on globalThis for it.
    var ORBIT_RELIEF_GLSL = [
        'float fbmLo(vec3 p) {',
        '    float v = 0.625 * vnoise(p);',
        '    p = p * 2.07 + vec3(11.3, 7.9, 5.1);',
        '    return v + 0.3125 * vnoise(p);',
        '}',
        'float hfunLo(vec3 d, vec3 seed, float freq, float warp, float sea, float seaH, float amp, float bias) {',
        '    vec3 p = d * freq + seed;',
        '    vec3 q = vec3(fbmLo(p + vec3(0.0, 3.1, 1.7)), fbmLo(p + vec3(5.2, 1.3, 2.8)), fbmLo(p + vec3(1.7, 9.2, 4.6)));',
        '    float n = fbmLo(p + (q - 0.5) * warp);',
        '    float land = smoothstep(sea - 0.035, sea + 0.035, n);',
        '    float rel = max(n - seaH, 0.0);',
        '    vec3 pm = vec3(d * (freq * 5.3) + (seed * 1.7 + 2.3));',
        '    float rid = 1.0 - abs(2.0 * vnoise(pm) - 1.0);',
        '    return bias + amp * 0.78 * (0.10 * land + rel * (2.2 + 1.6 * rid * smoothstep(0.02, 0.14, rel)));',      // 0.78: the 2-octave function's mean relief measures 1.29x the 4-octave one (tests/node/engine-relief.test.mjs)
        '}'
    ].join('\n');
    try { globalThis.EMGOR_ORBIT_RELIEF_GLSL = ORBIT_RELIEF_GLSL; } catch (e) { /* ignore */ }
    var RO_AMP = 0.09, RO_BIAS = 0.0015;        // ship-planet AMP / BIAS
    var PLANET_VERT_REL = [
        'uniform vec3 uSeed; uniform float uFreq; uniform float uWarp; uniform float uSeaLevel; uniform float uRelO;',
        'varying vec3 vObjPos;',
        'varying vec3 vWorldNormal;',
        'varying vec3 vViewDir;',
        PLANET_NOISE,
        ORBIT_RELIEF_GLSL,
        'float hO(vec3 d) { return max(0.0, hfunLo(d, uSeed, uFreq, uWarp, uSeaLevel, uSeaLevel, ' + RO_AMP.toFixed(2) + ', ' + RO_BIAS.toFixed(4) + ') - ' + RO_BIAS.toFixed(4) + ') * uRelO; }',
        'void main() {',
        '    vec3 d = normalize(position);',
        '    vec3 pa = d, nl = normalize(normal);',
        '    if (uRelO > 0.0) {',
        '        vec3 ref = abs(d.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);',
        '        vec3 e1 = normalize(cross(d, ref)); vec3 e2 = cross(d, e1);',
        '        vec3 db = normalize(d + e1 * 0.02); vec3 dd = normalize(d + e2 * 0.02);',
        '        pa = d * (1.0 + hO(d)); vec3 pb = db * (1.0 + hO(db)); vec3 pc = dd * (1.0 + hO(dd));',
        '        nl = normalize(cross(pb - pa, pc - pa)); if (dot(nl, d) < 0.0) nl = -nl;',
        '    }',
        '    vObjPos = d;',
        '    vec4 wp = modelMatrix * vec4(pa, 1.0);',
        '    vWorldNormal = normalize(mat3(modelMatrix) * nl);',
        '    vViewDir = cameraPosition - wp.xyz;',
        '    gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
    ].join('\n');


    var PLANET_FRAG = [
        'uniform vec3 uSeed;',
        'uniform vec3 uColHigh;',
        'uniform vec3 uColLow;',
        'uniform vec3 uColSea;',
        'uniform vec3 uAtmo;',
        'uniform vec3 uAccent;',
        'uniform float uBiome;',
        'uniform float uFreq;',
        'uniform float uWarp;',
        'uniform float uBandFreq;',
        'uniform float uSeaLevel;',
        'uniform float uSpeckle;',
        'uniform vec3 uLightDir;',
        'varying vec3 vObjPos;',
        'varying vec3 vWorldNormal;',
        'varying vec3 vViewDir;',
        PLANET_NOISE,
        'void main() {',
        '    vec3 sp = normalize(vObjPos);',
        '    vec3 p = sp * uFreq + uSeed;',
        // domain warp field — this is what makes both biomes look
        // "grown", flowing/organic instead of raw noise blotches
        '    vec3 q = vec3(fbm(p + vec3(0.0, 3.1, 1.7)),',
        '                  fbm(p + vec3(5.2, 1.3, 2.8)),',
        '                  fbm(p + vec3(1.7, 9.2, 4.6)));',
        '    vec3 col;',
        '    if (uBiome < 0.5) {',
        // terra: fbm smoothstepped into discrete sea / lowland / highland
        // zones (chunky NMS landmasses), fine octave breaking the edges
        '        float n = fbm(p + (q - 0.5) * uWarp);',
        '        n += (fbm(p * 3.7 + q * 2.0) - 0.5) * 0.22;',
        '        float land = smoothstep(uSeaLevel - 0.035, uSeaLevel + 0.035, n);',
        '        float high = smoothstep(uSeaLevel + 0.12, uSeaLevel + 0.2, n);',
        '        col = mix(uColSea, uColLow, land);',
        '        col = mix(col, uColHigh, high);',
        '        col += (fbm(p * 6.3) - 0.5) * 0.07;',
        '    } else {',
        // gas: latitude bands warped by the same field, plus storm patches
        '        float lat = sp.y + (q.x - 0.5) * uWarp * 0.45 + (fbm(p * 2.3) - 0.5) * 0.3;',
        '        float s = sin(lat * uBandFreq + q.y * 2.4);',
        '        float band = smoothstep(-0.55, 0.55, s);',
        '        float storm = smoothstep(0.58, 0.8, fbm(p * 2.6 + q));',
        '        col = mix(uColLow, uColHigh, band);',
        '        col = mix(col, uColSea, storm * 0.65);',
        '        col += (fbm(p * 5.1) - 0.5) * 0.05;',
        '    }',
        // sparse glowing accent speckle on a seeded minority of worlds
        '    if (uSpeckle > 0.0) {',
        '        float spk = step(1.0 - uSpeckle * 0.012, vnoise(p * 26.0));',
        '        col += uAccent * spk * 1.7;',
        '    }',
        // stylized wrap lighting: bright and readable everywhere, night
        // side only mildly darkened, soft terminator — NOT physical
        '    vec3 N = normalize(vWorldNormal);',
        '    float ndl = dot(N, uLightDir) * 0.5 + 0.5;',
        '    float lightAmt = mix(0.24, 0.96, smoothstep(0.08, 0.92, ndl));',
        '    col *= lightAmt;',
        // inner Fresnel — the limb brightens toward the atmosphere color
        // (tight and modest now — a glowing edge, not a washed-out planet)
        '    vec3 V = normalize(vViewDir);',
        '    float fr = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.6);',
        '    col += uAtmo * fr * 0.3;',
        '    gl_FragColor = vec4(col, 1.0);',
        '    #include <tonemapping_fragment>',
        '    #include <colorspace_fragment>',
        '}'
    ].join('\n');

    // atmosphere halo: a slightly larger BackSide shell. Back faces behind
    // the planet are depth-occluded by the opaque planet mesh, so only the
    // thin annulus outside the limb survives — where -dot(N, V) runs from
    // ~0.36 at the planet's limb down to 0 at the shell's own silhouette.
    // Remapped + pow'd, that's a soft additive glow hugging the limb that
    // decays to nothing — no hard outline, no giant fog ball.
    var ATMO_FRAG = [
        'uniform vec3 uAtmo;',
        'uniform float uAlpha;',
        'varying vec3 vObjPos;',
        'varying vec3 vWorldNormal;',
        'varying vec3 vViewDir;',
        'void main() {',
        '    vec3 N = normalize(vWorldNormal);',
        '    vec3 V = normalize(vViewDir);',
        '    float d = clamp(-dot(N, V) * 2.9, 0.0, 1.0);',
        '    float glow = pow(d, 1.7);',
        '    gl_FragColor = vec4(uAtmo * glow * uAlpha, 1.0);',
        '    #include <tonemapping_fragment>',
        '    #include <colorspace_fragment>',
        '}'
    ].join('\n');

    function makePlanetMaterial(node) {
        return new THREE.ShaderMaterial({
            uniforms: {
                uSeed: { value: node.shSeed },
                uColHigh: { value: node.pal.hi },
                uColLow: { value: node.pal.lo },
                uColSea: { value: node.pal.sea },
                uAtmo: { value: node.pal.atmo },
                uAccent: { value: node.pal.acc },
                uBiome: { value: node.biome === 'gas' ? 1 : 0 },
                uFreq: { value: node.shFreq },
                uWarp: { value: node.shWarp },
                uBandFreq: { value: node.shBands },
                uSeaLevel: { value: node.shSea },
                uSpeckle: { value: node.shSpeckle },
                uLightDir: { value: LIGHT_DIR },
                uRelO: { value: 0 }
            },
            vertexShader: node.biome === 'gas' ? PLANET_VERT : PLANET_VERT_REL,      // terra worlds carry the far-relief vertex stage (uRelO 0 = the plain sphere)
            fragmentShader: PLANET_FRAG,
            // tone mapping is handled once, at output time (OutputPass when
            // bloom is live, renderer otherwise) — never inside materials,
            // so the two render paths can't diverge or double-map.
            toneMapped: false
        });
    }

    function makeAtmoMaterial(node) {
        return new THREE.ShaderMaterial({
            uniforms: {
                uAtmo: { value: node.pal.atmo },
                uAlpha: { value: 0.7 }
            },
            vertexShader: PLANET_VERT,
            fragmentShader: ATMO_FRAG,
            side: THREE.BackSide,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false
        });
    }

    function sphereGeom(tier) {
        var key = tier;
        if (!SPHERE_GEOM[key]) {
            SPHERE_GEOM[key] = new THREE.SphereGeometry(1, tier, Math.round(tier * 0.7));
        }
        return SPHERE_GEOM[key];
    }

    function buildRingTexture() {
        // three soft concentric bands separated by real gaps, baked as a
        // white radial-alpha gradient and tinted per planet — reads as a
        // translucent pastel ring system, not a single glowing washer.
        var S = 256;
        var c = document.createElement('canvas');
        c.width = S; c.height = S;
        var g = c.getContext('2d');
        var grad = g.createRadialGradient(S / 2, S / 2, S * 0.30, S / 2, S / 2, S * 0.5);
        grad.addColorStop(0.00, 'rgba(255,255,255,0)');
        grad.addColorStop(0.06, 'rgba(255,255,255,0.5)');
        grad.addColorStop(0.22, 'rgba(255,255,255,0.34)');
        grad.addColorStop(0.30, 'rgba(255,255,255,0.04)');   // gap
        grad.addColorStop(0.38, 'rgba(255,255,255,0.55)');
        grad.addColorStop(0.58, 'rgba(255,255,255,0.4)');
        grad.addColorStop(0.66, 'rgba(255,255,255,0.03)');   // gap
        grad.addColorStop(0.74, 'rgba(255,255,255,0.3)');
        grad.addColorStop(0.9, 'rgba(255,255,255,0.16)');
        grad.addColorStop(1.00, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, S, S);
        var tex = new THREE.CanvasTexture(c);
        return tex;
    }

    function buildGlowTexture() {
        var S = 128;
        var c = document.createElement('canvas');
        c.width = S; c.height = S;
        var g = c.getContext('2d');
        var grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
        grad.addColorStop(0, 'rgba(255,255,255,0.9)');
        grad.addColorStop(0.35, 'rgba(255,255,255,0.28)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, S, S);
        var tex = new THREE.CanvasTexture(c);
        return tex;
    }

    // soft cross-section falloff for thin tube/arc geometry (the photon
    // ring): a vertical alpha gradient, bright dead-center and fading fully
    // transparent at the top/bottom edge. Mapped onto a TorusGeometry this
    // turns a hard-edged, low-poly-faceted "wireframe" line into a soft
    // glowing filament with no visible facets — repeats cleanly around the
    // ring (U) since it's constant along that axis.
    function buildTubeGlowTexture() {
        var S = 64;
        var c = document.createElement('canvas');
        c.width = 8; c.height = S;
        var g = c.getContext('2d');
        var grad = g.createLinearGradient(0, 0, 0, S);
        grad.addColorStop(0.0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.5, 'rgba(255,255,255,1)');
        grad.addColorStop(1.0, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 8, S);
        var tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        return tex;
    }

    // ─── per-node three.js objects: one Object3D "anchor" at the node's
    // true absolute world position, holding a real sphere mesh, an
    // optional ring mesh (its own child, so ring tilt/rotation composes
    // with the anchor transform automatically — real 3D, no hacks), and a
    // camera-facing glow sprite. All parented directly under `scene`, in
    // one shared coordinate space with the black hole and everything else. ─
    function buildBodyObjects(node) {
        var anchor = new THREE.Object3D();
        anchor.name = node.id;

        var mat = makePlanetMaterial(node);
        var mesh = new THREE.Mesh(sphereGeom(node.geomTier), mat);
        mesh.scale.setScalar(node.bodyR);
        anchor.add(mesh);
        node.mesh = mesh;

        // atmosphere halo shell — a child of the planet mesh, so the
        // per-frame rendered-size scaling in updateBodies() (and the spin)
        // carries it automatically. Slightly larger, BackSide, additive.
        var atmoMat = makeAtmoMaterial(node);
        var atmo = new THREE.Mesh(sphereGeom(node.geomTier), atmoMat);
        atmo.scale.setScalar(1.07);
        mesh.add(atmo);
        node.atmoMat = atmoMat;

        if (node.hasRing) {
            var ringGeom = new THREE.RingGeometry(1.4, 1.9, 48);
            // RingGeometry is built in the XY plane; rotate it flat (XZ,
            // matching the orbital plane) then apply the seeded tilt/angle.
            var ringMat = new THREE.MeshBasicMaterial({
                map: RING_TEX,
                color: node.pal.ring,
                transparent: true,
                opacity: 0.3,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending,
                depthWrite: false
            });
            var ring = new THREE.Mesh(ringGeom, ringMat);
            ring.rotation.x = Math.PI / 2 + node.ringTilt;
            ring.rotation.z = node.ringAngle;
            ring.scale.setScalar(node.bodyR);
            anchor.add(ring);
            node.ringMesh = ring;
        }

        var glowMat = new THREE.SpriteMaterial({
            map: GLOW_TEX,
            color: node.pal.atmo,
            transparent: true,
            opacity: 0.14,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        });
        var glow = new THREE.Sprite(glowMat);
        glow.scale.setScalar(node.bodyR * 2.2);
        anchor.add(glow);
        node.glowSprite = glow;

        node.anchor = anchor;
        scene.add(anchor);
    }

    // ─── black hole (also a real Object3D at true origin, same scene) ──
    var blackHole = null, accretionMesh = null, accretionMesh2 = null, photonRing = null;
    var bhDiskR = 0, bhCoreR = 0;   // real world radius of the black hole core (set in buildBlackHole)
    // The black hole is a small "solar system" of its own real 3D pieces —
    // a horizon sphere, three accretion disks at DIFFERENT tilts (not all
    // coplanar, so it doesn't read as a flat 2D ring seen edge-on/face-on),
    // a puffy volumetric particle swarm (real depth in every direction, not
    // just in-plane), a photon-ring torus, and a big soft omnidirectional
    // glow sprite — together giving it genuine 3D bulk from any camera angle.
    var accretionMesh3 = null, accretionParticles = null, haloSprite = null;
    var photonPulse = 1;   // arc brightness pulse, applied inside updateBlackHoleFade

    // buckles a flat RingGeometry into a turbulent, non-planar disk — layered
    // sine displacement along its own normal, seeded per ring, so it reads as
    // real volume (a churning sheet of matter) from any camera angle instead
    // of a perfect flat 2D annulus.
    function warpRingGeometry(geom, amp, seed) {
        var pos = geom.attributes.position;
        var rng = mulberry32(hash32(seed));
        var f1 = 3 + Math.floor(rng() * 3), f2 = 5 + Math.floor(rng() * 5);
        var p1 = rng() * TAU, p2 = rng() * TAU;
        for (var i = 0; i < pos.count; i++) {
            var x = pos.getX(i), y = pos.getY(i);
            var r = Math.sqrt(x * x + y * y);
            var a = Math.atan2(y, x);
            var z = (Math.sin(a * f1 + p1) * 0.6 + Math.sin(a * f2 + r * 0.02 + p2) * 0.4) * amp;
            pos.setZ(i, z);
        }
        pos.needsUpdate = true;
        geom.computeVertexNormals();
        return geom;
    }

    // roughs up a TorusGeometry's tube along its own normal, seeded — turns
    // a perfect CAD-smooth ring into an irregular, faintly turbulent band of
    // plasma (used for the photon ring, which otherwise reads as a flat,
    // too-crisp 2D outline right at the horizon).
    function warpTorusGeometry(geom, amp, seed) {
        var pos = geom.attributes.position;
        var norm = geom.attributes.normal;
        var rng = mulberry32(hash32(seed));
        var f1 = 5 + Math.floor(rng() * 4), f2 = 9 + Math.floor(rng() * 6);
        var p1 = rng() * TAU, p2 = rng() * TAU;
        for (var i = 0; i < pos.count; i++) {
            var x = pos.getX(i), z = pos.getZ(i);
            var a = Math.atan2(z, x);
            var n = Math.sin(a * f1 + p1) * 0.6 + Math.sin(a * f2 + p2) * 0.4;
            pos.setXYZ(i, x + norm.getX(i) * n * amp,
                pos.getY(i) + norm.getY(i) * n * amp, z + norm.getZ(i) * n * amp);
        }
        pos.needsUpdate = true;
        geom.computeVertexNormals();
        return geom;
    }

    function buildBlackHole() {
        blackHole = new THREE.Object3D();
        blackHole.name = 'emgor';

        var core = ROOT_SYS_R * 0.14 * BH_CORE_BOOST;      // bigger, more commanding presence
        bhCoreR = core; bhDiskR = core * 4.4;

        // ── The horizon is deliberately NOT a shaded orb. It is a faceted
        // void: a low-subdivision icosahedron whose interior renders as flat
        // absence and whose silhouette is eaten away by an angular noise
        // field, so the edge reads as something unresolved rather than a
        // ball with a highlight. The rim lights only where the surface turns
        // away from the camera (fresnel), which is what makes it read as a
        // hole rather than a sphere.
        //
        // It is OPAQUE on purpose: an opaque material renders in three's
        // opaque pass and depth-sorts per fragment against the planets, so a
        // planet in front covers it and a planet behind is covered by it,
        // from any camera angle. As a `transparent` material it rendered in
        // the late pass, where sorting is per-object and anything behind it
        // could bleed through.
        var horizonGeom = new THREE.IcosahedronGeometry(core, 4);
        var horizonMat = new THREE.ShaderMaterial({
            transparent: false, depthWrite: true, depthTest: true,
            uniforms: {
                uTime: { value: 0 },
                uRim:  { value: new THREE.Color(0xd7a2ff) },
                uVoid: { value: new THREE.Color(0x000000) },
                uFade: { value: 1 }
            },
            vertexShader: [
                'uniform float uTime;',
                'varying vec3 vN;',
                'varying vec3 vView;',
                'varying vec3 vDir;',
                'float h(vec3 p) {',
                '  return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);',
                '}',
                'float noise(vec3 p) {',
                '  vec3 i = floor(p); vec3 f = fract(p);',
                '  f = f * f * (3.0 - 2.0 * f);',
                '  return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x),',
                '                 mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),',
                '             mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x),',
                '                 mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z);',
                '}',
                'void main() {',
                '  vec3 dir = normalize(position);',
                '  vDir = dir;',
                // breathe the silhouette out of round: a slow, low-amplitude
                // displacement so the edge is an unstable shape rather than
                // the clean circle of a sphere.
                '  float w = noise(dir * 2.2 + vec3(0.0, uTime * 0.13, 0.0));',
                '  float w2 = noise(dir * 4.7 - vec3(uTime * 0.09, 0.0, 0.0));',
                '  vec3 pos = position * (1.0 + 0.26 * (w - 0.5) + 0.13 * (w2 - 0.5));',
                '  vN = normalize(normalMatrix * normal);',
                '  vec4 mv = modelViewMatrix * vec4(pos, 1.0);',
                '  vView = normalize(-mv.xyz);',
                '  gl_Position = projectionMatrix * mv;',
                '}'
            ].join('\n'),
            fragmentShader: [
                'uniform float uTime;',
                'uniform vec3 uRim;',
                'uniform vec3 uVoid;',
                'uniform float uFade;',
                'varying vec3 vN;',
                'varying vec3 vView;',
                'varying vec3 vDir;',
                'float h(vec3 p) {',
                '  return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);',
                '}',
                'float noise(vec3 p) {',
                '  vec3 i = floor(p); vec3 f = fract(p);',
                '  f = f * f * (3.0 - 2.0 * f);',
                '  return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x),',
                '                 mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),',
                '             mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x),',
                '                 mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z);',
                '}',
                'void main() {',
                '  float fres = 1.0 - clamp(dot(normalize(vN), normalize(vView)), 0.0, 1.0);',
                // the interior must stay genuinely empty — the rim is confined
                // to a thin band right at the silhouette, and chewed into by
                // noise so it never closes into a clean ring
                '  float n = noise(vDir * 4.0 + vec3(0.0, uTime * 0.22, 0.0));',
                '  float band = pow(fres, 13.0) * (0.35 + 1.15 * n);',
                '  band += pow(fres, 34.0) * 1.1;',
                '  vec3 c = uVoid + uRim * band * uFade;',
                '  gl_FragColor = vec4(c, 1.0);',
                '}'
            ].join('\n')
        });
        var horizon = new THREE.Mesh(horizonGeom, horizonMat);
        blackHole.add(horizon);
        blackHole.userData.horizonMat = horizonMat;

        var accTex = buildAccretionTexture();
        var diskGeom = warpRingGeometry(
            new THREE.RingGeometry(core * 1.08, core * DISK_OUTER_MULT, 128, 3), core * 0.07, 'emgor::disk1');
        var diskMat = new THREE.MeshBasicMaterial({
            map: accTex, transparent: true, opacity: 0.34, side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending, depthWrite: false
        });
        accretionMesh = new THREE.Mesh(diskGeom, diskMat);
        accretionMesh.rotation.x = Math.PI / 2;   // primary disk: flat in the orbital (XZ) plane
        blackHole.add(accretionMesh);

        // secondary + tertiary disks precess at different FIXED tilts off
        // the main plane (each in its own pivot group) while independently
        // spinning about their own local normal — this is what reads as
        // genuine 3D structure instead of a single flat ring, since no two
        // disks share an orientation and each still visibly turns. Each is
        // also buckled off-plane (warpRingGeometry) so it never reads as a
        // flat 2D annulus even face-on — it's a churning volume of matter.
        var disk2Mat = diskMat.clone();
        disk2Mat.opacity = 0.17;
        var disk2Geom = warpRingGeometry(
            new THREE.RingGeometry(core * 1.18, core * 2.3, 96, 2), core * 0.1, 'emgor::disk2');
        accretionMesh2 = new THREE.Mesh(disk2Geom, disk2Mat);
        var pivot2 = new THREE.Object3D();
        pivot2.rotation.set(Math.PI / 2 + 0.62, 0, 0.9);
        pivot2.add(accretionMesh2);
        blackHole.add(pivot2);

        var disk3Mat = diskMat.clone();
        disk3Mat.opacity = 0.12;
        var disk3Geom = warpRingGeometry(
            new THREE.RingGeometry(core * 1.6, core * 4.4, 112, 2), core * 0.14, 'emgor::disk3');
        accretionMesh3 = new THREE.Mesh(disk3Geom, disk3Mat);
        var pivot3 = new THREE.Object3D();
        pivot3.rotation.set(Math.PI / 2 - 0.4, 0, -1.3);
        pivot3.add(accretionMesh3);
        blackHole.add(pivot3);

        // photon ring: the tight, bright lensed edge right at the horizon —
        // deliberately warm violet rather than near-white so it reads as
        // superheated matter, not a flat pale outline
        // Broken arcs rather than one closed torus: a complete ring reads as
        // the lit edge of a sphere, which is exactly the literal look we're
        // avoiding. Four partial arcs at unrelated tilts read as lensed
        // fragments with nothing solid holding them.
        photonRing = new THREE.Object3D();
        var arcRng = mulberry32(hash32('emgor::photon-arcs'));
        var arcSpec = [
            { r: 1.30, sweep: 2.1, tilt: [Math.PI / 2, 0, 0],            op: 0.62 },
            { r: 1.42, sweep: 1.3, tilt: [Math.PI / 2 + 0.5, 0, 1.1],    op: 0.40 },
            { r: 1.55, sweep: 0.9, tilt: [Math.PI / 2 - 0.7, 0, -0.6],   op: 0.30 },
            { r: 1.26, sweep: 1.6, tilt: [Math.PI / 2 + 1.1, 0, 2.4],    op: 0.34 }
        ];
        for (var ai = 0; ai < arcSpec.length; ai++) {
            var s = arcSpec[ai];
            // tubularSegments was 10 — on a thin tube that's low-poly enough
            // to facet into visible straight edges, which is what read as
            // "weird lines" slicing across the hole instead of soft lensed
            // arcs. 28 segments plus a thicker tube plus a soft radial-alpha
            // map (TUBE_GLOW_TEX) replace the hard-edged faceted line with a
            // glowing filament with no visible geometry.
            var g = warpTorusGeometry(
                new THREE.TorusGeometry(core * s.r, core * 0.06, 28, 96, s.sweep),
                core * 0.02, 'emgor::photon' + ai);
            var m = new THREE.MeshBasicMaterial({
                color: 0xc98bff, map: TUBE_GLOW_TEX, transparent: true, opacity: s.op,
                depthWrite: false, blending: THREE.AdditiveBlending
            });
            var arc = new THREE.Mesh(g, m);
            arc.rotation.set(s.tilt[0], s.tilt[1], s.tilt[2]);
            arc.userData.spin = (arcRng() - 0.5) * 0.06;
            photonRing.add(arc);
        }
        blackHole.add(photonRing);

        accretionParticles = buildAccretionParticles(core);
        blackHole.add(accretionParticles);

        var haloMat = new THREE.SpriteMaterial({
            map: GLOW_TEX, color: 0x8a5fd9, transparent: true,
            opacity: 0.11, depthWrite: false, blending: THREE.AdditiveBlending
        });
        haloSprite = new THREE.Sprite(haloMat);
        haloSprite.scale.setScalar(core * 6.5);
        blackHole.add(haloSprite);

        scene.add(blackHole);
    }

    // Depth cueing for the black hole, NOT a hack around true 3D — its real
    // world position/size never change. This just fades its opacity like
    // atmospheric haze once it grows past a comfortable share of the view,
    // which happens legitimately when a true absolute-position camera flies
    // deep into a distant sub-system and ends up geometrically close to the
    // root. Without this the root would balloon and dominate every focused
    // system at depth, which reads as broken even though the geometry is
    // "correct." Applies uniformly to every material in the group.
    // Shifted up from 0.16/0.34: with BH_CORE_BOOST making bhCoreR bigger,
    // the ROOT view's own ratio crept further into the old fade window and
    // started silently shrinking the hole back down — a bigger core was
    // fading itself out faster than it grew, so "bigger core" stopped
    // reading as "bigger on screen" at all. Re-tuned so root view still
    // sits mostly before the fade starts, while deep sub-system zooms
    // (much smaller camera distance -> much bigger ratio) still hit the
    // fade hard and don't balloon.
    var BH_PILOT_SCALE = GL.BH_PILOT_SCALE, bhLens = 0;
    var BH_FADE_START = 0.23;   // angular-radius / (half-FOV) ratio where fade begins
    var BH_FADE_END = 0.41;     // ratio where it's fully faded out
    function updateBlackHoleFade() {
        if (!blackHole || !bhCoreR) return;
        var dist = camera.position.length();      // origin is always (0,0,0)
        var angR = Math.atan(bhCoreR / Math.max(1, dist));
        var ratio = angR / (fovRad / 2);
        var fade = 1 - clamp((ratio - BH_FADE_START) / (BH_FADE_END - BH_FADE_START), 0, 1);
        var pbh = (pilot && pilotBlend > 0) ? pilotBlend : 0;   // rev 22: in flight the hole is x8 and never distance-fades
        // smoothstep for a gentler transition than linear
        fade = fade * fade * (3 - 2 * fade);
        // Opacity alone doesn't work here: the horizon material is nearly
        // the same near-black as the void backdrop, so fading its alpha is
        // visually a no-op. Scale the whole group instead — this actually
        // shrinks its rendered footprint regardless of background color.
        // Its true world POSITION never moves or lies; only how large we
        // choose to render it does, exactly like an artist's-choice glow
        // radius, not a fake position. Floor above 0 so it never fully
        // vanishes — there's still a black hole out there, just small.
        if (pbh > 0) fade = fade + (1 - fade) * pbh;
        var scale = (0.06 + 0.94 * fade) * (1 + (BH_PILOT_SCALE - 1) * pbh);
        blackHole.scale.setScalar(scale);
        var hm = blackHole.userData.horizonMat;
        if (hm) hm.uniforms.uFade.value = (0.4 + 0.6 * fade) * (1 + 1.5 * bhLens);
        if (!_bhMats) {
            _bhMats = []; _bhArc = [];
            blackHole.traverse(function (obj) {
                if (!obj.material) return;
                _bhMats.push(obj.material); _bhArc.push(!!(photonRing && obj.parent === photonRing));
            });
        }
        var fk = 0.4 + 0.6 * fade;
        for (var bi = 0; bi < _bhMats.length; bi++) {
            var m = _bhMats[bi];
            // the horizon is opaque by design (correct depth sorting against
            // the planets) — fading its `opacity` would do nothing, so it is
            // driven by uFade above instead.
            if (m === hm) { m.visible = true; continue; }
            if (m.userData.baseOpacity === undefined) m.userData.baseOpacity = m.opacity;
            m.opacity = m.userData.baseOpacity * fk * (_bhArc[bi] ? photonPulse : 1);
            m.visible = true;
        }
    }
    var _bhMats = null, _bhArc = null;

    // puffy, non-flat particle swarm around the disk — points are scattered
    // with vertical jitter that grows with radius (a torus with real
    // thickness, not a flat sheet), so from any camera angle — including
    // straight down the pole — the swarm still reads as a 3D volume, not a
    // 2D ring. Hot magenta-violet near the core fading to deep violet out —
    // deliberately no near-white, so it reads as superheated plasma, not fog.
    // Volumetric accretion field. The previous version scattered points on a
    // thin disk (y = +/- a small thickness), so from any normal camera pitch
    // it collapsed into a flat 2D band of pixels. This builds a genuine 3D
    // volume instead: two populations, a flattened-but-thick inflow torus and
    // a full spherical halo, so there are particles above, below, in front of
    // and behind the hole no matter where the camera sits.
    function buildAccretionParticles(core) {
        var N_DISK = 1200, N_HALO = 760, N = N_DISK + N_HALO;
        var rng = mulberry32(hash32('emgor::accretion-particles'));
        var pos = new Float32Array(N * 3);
        var col = new Float32Array(N * 3);
        var siz = new Float32Array(N);
        var hotColor  = new THREE.Color(0xf0bcff);
        var midColor  = new THREE.Color(0xa855f7);
        var coolColor = new THREE.Color(0x3d1a7a);

        function write(i, x, y, z, t, s) {
            pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
            var c = t < 0.5 ? hotColor.clone().lerp(midColor, t * 2)
                            : midColor.clone().lerp(coolColor, (t - 0.5) * 2);
            col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
            siz[i] = s;
        }

        // ── inflow torus: still disk-biased (it IS an accretion disk) but
        // thick enough to have real volume, and the thickness grows with
        // radius so it flares instead of staying a plate.
        for (var i = 0; i < N_DISK; i++) {
            var a = rng() * TAU;
            var t = Math.pow(rng(), 0.7);
            var r = core * (1.35 + t * 4.2);
            // vertical extent is a large fraction of the radius now (was ~4%)
            var thick = core * (0.15 + t * 0.7);
            var y = (rng() + rng() + rng() - 1.5) * thick;   // soft normal-ish falloff
            // radial jitter so the torus has depth in the plane too, not a ring
            var rr = r + (rng() - 0.5) * core * 0.5;
            write(i, Math.cos(a) * rr, y, Math.sin(a) * rr, t,
                  core * (0.011 + rng() * 0.017) * 0.6);
        }

        // ── spherical halo: genuinely isotropic, so the field reads as a
        // cloud the hole sits inside rather than a band across it.
        for (var j = 0; j < N_HALO; j++) {
            var u = rng() * 2 - 1;                 // cos(phi), uniform on sphere
            var th = rng() * TAU;
            var sp = Math.sqrt(1 - u * u);
            var rh = core * (1.55 + Math.pow(rng(), 0.6) * 2.2);
            write(N_DISK + j, sp * Math.cos(th) * rh, u * rh * 0.35, sp * Math.sin(th) * rh,
                  0.4 + rng() * 0.6, core * (0.008 + rng() * 0.013) * 0.6);
        }

        var geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geom.setAttribute('pcolor', new THREE.BufferAttribute(col, 3));
        geom.setAttribute('psize', new THREE.BufferAttribute(siz, 1));

        // per-point size needs a tiny shader; PointsMaterial has one global
        // size, which is what made every particle read as the same flat speck.
        var mat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: { uOpacity: { value: 0.32 }, uHeight: { value: 900 } },
            vertexShader: [
                'attribute float psize;',
                'attribute vec3 pcolor;',
                'uniform float uHeight;',
                'varying vec3 vColor;',
                'void main() {',
                '  vColor = pcolor;',
                '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
                // true perspective point size: a world-space radius projected
                // to pixels. projectionMatrix[1][1] is 1/tan(fov/2).
                '  gl_PointSize = psize * uHeight * projectionMatrix[1][1] / max(-mv.z, 0.0001);',
                '  gl_Position = projectionMatrix * mv;',
                '}'
            ].join('\n'),
            fragmentShader: [
                'uniform float uOpacity;',
                'varying vec3 vColor;',
                'void main() {',
                '  vec2 d = gl_PointCoord - vec2(0.5);',
                '  float r = length(d);',
                '  if (r > 0.5) discard;',
                '  float a = smoothstep(0.5, 0.06, r);',
                '  gl_FragColor = vec4(vColor, a * uOpacity);',
                '}'
            ].join('\n')
        });
        return new THREE.Points(geom, mat);
    }

    function buildAccretionTexture() {
        var S = 512;
        var c = document.createElement('canvas');
        c.width = S; c.height = S;
        var g = c.getContext('2d');
        var cx = S / 2, cy = S / 2;
        var rng = mulberry32(hash32('emgor::accretion'));
        g.globalCompositeOperation = 'lighter';
        // hot core is rich magenta-violet, not white — a black hole's disk
        // reads as superheated plasma, never a pale/washed glow
        var gr = g.createRadialGradient(cx, cy, S * 0.06, cx, cy, S * 0.5);
        gr.addColorStop(0, 'rgba(203,110,255,0.5)');
        gr.addColorStop(0.22, 'rgba(150,70,230,0.28)');
        gr.addColorStop(0.5, 'rgba(105,40,170,0.12)');
        gr.addColorStop(1, 'rgba(50,22,120,0)');
        g.fillStyle = gr; g.fillRect(0, 0, S, S);
        for (var i = 0; i < 46; i++) {
            var a0 = rng() * TAU, len = 0.5 + rng() * 1.6, r = S * (0.09 + rng() * 0.3);
            var hue = rng() < 0.16 ? 188 : 268 + rng() * 30;
            g.strokeStyle = 'hsla(' + hue + ',85%,' + (52 + rng() * 20) + '%,' + (0.05 + rng() * 0.12) + ')';
            g.lineWidth = 1 + rng() * 3.2;
            g.beginPath(); g.arc(cx, cy, r, a0, a0 + len); g.stroke();
        }
        return new THREE.CanvasTexture(c);
    }

    // ─── background 2D layer (stars/nebula/vignette) — deliberately kept
    // screen-space & decoupled from the 3D camera, exactly like galaxy2d.js
    // ("stars — anchored background, fully decoupled from scene
    // rotation/zoom"). This is not a regression: it was always meant to be
    // an unrotated backdrop, not part of the navigable 3D scene. ─────────
    var starSky = null, starUniforms = null;
    var nebulaSprites = [];

    function makeNebulaSprites() {
        nebulaSprites = [];
        var hues = [268, 288, 248, 195];
        for (var i = 0; i < hues.length; i++) {
            var S = 512;
            var c = document.createElement('canvas');
            c.width = c.height = S;
            var g = c.getContext('2d');
            var gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
            // moodier / subtler than before — the nebulae are an undertone
            // now; the bright planets carry the color in the new grade.
            gr.addColorStop(0, 'hsla(' + hues[i] + ',70%,34%,' + (i === 3 ? 0.03 : 0.06) + ')');
            gr.addColorStop(0.55, 'hsla(' + hues[i] + ',65%,24%,' + (i === 3 ? 0.015 : 0.03) + ')');
            gr.addColorStop(1, 'hsla(' + hues[i] + ',60%,20%,0)');
            g.fillStyle = gr; g.fillRect(0, 0, S, S);
            nebulaSprites.push(c);
        }
    }

    // real 3D sky: unit-sphere points, recentered on the camera each frame
    // (translates with it, never rotates) so stars sweep with every turn.
    function buildStarSky() {
        var N = 4500, R = 90000;
        var rng = mulberry32(hash32('emgor::stars3d'));
        var pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
        var lay = new Float32Array(N), ph = new Float32Array(N), alp = new Float32Array(N);
        var tints = [[0.92, 0.88, 1.0], [0.75, 0.52, 0.99], [0.43, 0.92, 1.0], [1.0, 0.85, 0.62]];
        for (var i = 0; i < N; i++) {
            var u = rng() * 2 - 1, t = rng() * TAU, r = Math.sqrt(1 - u * u);
            pos[i * 3] = r * Math.cos(t) * R; pos[i * 3 + 1] = u * R; pos[i * 3 + 2] = r * Math.sin(t) * R;
            var l = rng();
            var layer = l < 0.5 ? 0 : (l < 0.83 ? 1 : 2);
            lay[i] = layer; ph[i] = rng() * TAU;
            alp[i] = Math.min(0.95, (0.2 + layer * 0.12 + rng() * 0.25) * 1.8);
            var tt = rng(), tc = tints[tt < 0.07 ? 2 : (tt < 0.20 ? 3 : (tt < 0.36 ? 1 : 0))];
            col[i * 3] = tc[0]; col[i * 3 + 1] = tc[1]; col[i * 3 + 2] = tc[2];
        }
        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
        geo.setAttribute('aLayer', new THREE.BufferAttribute(lay, 1));
        geo.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
        geo.setAttribute('aAlpha', new THREE.BufferAttribute(alp, 1));
        starUniforms = { uTime: { value: 0 }, uDPR: { value: DPR || 1 } };
        var mat = new THREE.ShaderMaterial({
            uniforms: starUniforms,
            transparent: true, depthWrite: false, depthTest: false,
            blending: THREE.AdditiveBlending,
            vertexShader: [
                'attribute vec3 aColor; attribute float aLayer; attribute float aPhase; attribute float aAlpha;',
                'uniform float uTime; uniform float uDPR;',
                'varying vec3 vCol; varying float vA;',
                '#include <common>',
                '#include <logdepthbuf_pars_vertex>',
                'void main(){',
                '  vec4 mv = modelViewMatrix * vec4(position,1.0);',
                '  gl_Position = projectionMatrix * mv;',
                '  #include <logdepthbuf_vertex>',
                '  float tw = 0.5 + 0.5*sin(uTime*(0.4+0.5*fract(aPhase*7.0)) + aPhase);',
                '  vA = aAlpha * (0.45 + 0.55*pow(tw,1.4));',
                '  vCol = aColor;',
                '  gl_PointSize = (1.5 + aLayer*1.15) * uDPR;',
                '}'].join('\n'),
            fragmentShader: [
                'varying vec3 vCol; varying float vA;',
                '#include <common>',
                '#include <logdepthbuf_pars_fragment>',
                'void main(){',
                '  #include <logdepthbuf_fragment>',
                '  float d = length(gl_PointCoord-0.5)*2.0;',
                '  float a = smoothstep(1.0,0.0,d); a = a*(0.4+0.6*a);',
                '  gl_FragColor = vec4(vCol*0.85, min(1.0, a*vA*1.5));',
                '}'].join('\n')
        });
        starN = N;
        starSky = new THREE.Points(geo, mat);
        starSky.frustumCulled = false;
        starSky.renderOrder = -1000;

        // far dust band: tiny dim stars concentrated on a tilted great circle
        // (Milky Way). Child of starSky so it recenters on the camera too.
        var ND = 1500;
        var drng = mulberry32(hash32('emgor::stars-dust'));
        var dpos = new Float32Array(ND * 3), dcol = new Float32Array(ND * 3);
        var dlay = new Float32Array(ND), dph = new Float32Array(ND), dalp = new Float32Array(ND);
        var ct = Math.cos(0.55), st = Math.sin(0.55), cx2 = Math.cos(0.8), sx2 = Math.sin(0.8);
        var dtints = [[0.85, 0.8, 1.0], [0.7, 0.55, 0.95], [1.0, 0.88, 0.7]];
        for (var di = 0; di < ND; di++) {
            var ang = drng() * TAU;
            var lat = (drng() + drng() + drng() - 1.5) * 0.28;
            var bx = Math.cos(ang) * Math.cos(lat), by = Math.sin(lat), bz = Math.sin(ang) * Math.cos(lat);
            var rx = bx * ct - by * st, ry = bx * st + by * ct;          // tilt about z
            var ry2 = ry * cx2 - bz * sx2, rz2 = ry * sx2 + bz * cx2;    // tilt about x
            dpos[di * 3] = rx * R; dpos[di * 3 + 1] = ry2 * R; dpos[di * 3 + 2] = rz2 * R;
            dlay[di] = -0.2; dph[di] = drng() * TAU;
            dalp[di] = 0.25 + drng() * 0.3;
            var dc = dtints[Math.floor(drng() * 3)];
            dcol[di * 3] = dc[0]; dcol[di * 3 + 1] = dc[1]; dcol[di * 3 + 2] = dc[2];
        }
        var dgeo = new THREE.BufferGeometry();
        dgeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
        dgeo.setAttribute('aColor', new THREE.BufferAttribute(dcol, 3));
        dgeo.setAttribute('aLayer', new THREE.BufferAttribute(dlay, 1));
        dgeo.setAttribute('aPhase', new THREE.BufferAttribute(dph, 1));
        dgeo.setAttribute('aAlpha', new THREE.BufferAttribute(dalp, 1));
        dustN = ND;
        var dust = new THREE.Points(dgeo, mat);
        starDust = dust;
        dust.frustumCulled = false;
        dust.renderOrder = -1001;
        starSky.add(dust);
        scene.add(starSky);
    }

    // module-scope scratch (perf rev 17: no per-frame object allocation in frameStep / updateBodies)
    var _sFwd = new THREE.Vector3(), _sBack = new THREE.Vector3(), _sTarget = new THREE.Vector3(),
        _sFpA = new THREE.Vector3(), _sFpB = new THREE.Vector3(), _sRigP = new THREE.Vector3(), _sRigQ = new THREE.Quaternion();
    function camYaw() {
        _sFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
        return Math.atan2(_sFwd.x, -_sFwd.z);
    }

    var _bdYaw = 1e9, _bdTime = -1e9, _bdW = 0, _bdH = 0;
    function drawBackdrop() {
        // the nebula layer drifts ~5 px/s: redraw on camera yaw change or every 0.1 s of drift (full-screen 2D blits are not free)
        var cy0 = camYaw();
        if (Math.abs(cy0 - _bdYaw) < 1e-4 && Math.abs(time - _bdTime) < 0.1 && _bdW === W && _bdH === H) return;
        _bdYaw = cy0; _bdTime = time; _bdW = W; _bdH = H;
        bgCtx.fillStyle = VOID;
        bgCtx.fillRect(0, 0, W, H);
        bgCtx.globalCompositeOperation = 'lighter';
        var d = Math.max(W, H);
        var cyaw = cy0;
        for (var i = 0; i < nebulaSprites.length; i++) {
            var ph = time * 0.012 + i * 2.1;
            var bx = W * (0.18 + 0.64 * (0.5 + 0.5 * Math.sin(ph + i * 1.7)));
            bx += cyaw * W * 0.08 * (0.5 + i * 0.25);
            bx = ((bx % W) + W) % W;
            var by = H * (0.2 + 0.6 * (0.5 + 0.5 * Math.cos(ph * 0.8 + i * 2.3)));
            var s = d * (0.7 + i * 0.22);
            bgCtx.drawImage(nebulaSprites[i], bx - s / 2, by - s / 2, s, s);
        }
        bgCtx.globalCompositeOperation = 'source-over';
    }

    // ─── big-bang intro particles (drawn on the fx overlay layer, purely
    // decorative/screen-space; the real 3D bodies resolve outward
    // simultaneously via anchor position/scale lerp in updateBodies()) ──
    var PN = 420;
    var px = new Float32Array(PN), py = new Float32Array(PN);
    var pvx = new Float32Array(PN), pvy = new Float32Array(PN);
    var plife = new Float32Array(PN), phue = new Float32Array(PN);

    function seedParticles() {
        var rng = mulberry32(hash32('emgor::bang'));
        for (var i = 0; i < PN; i++) {
            var a = rng() * TAU;
            var sp = 90 + Math.pow(rng(), 1.6) * 780;
            px[i] = W / 2; py[i] = H / 2;
            pvx[i] = Math.cos(a) * sp; pvy[i] = Math.sin(a) * sp * 0.8;
            plife[i] = 0.65 + rng() * 0.6;
            var roll = rng();
            phue[i] = roll < 0.12 ? 188 : (roll < 0.62 ? 268 : 285);
        }
    }

    function drawIntroFx(dt) {
        var t = intro.t;
        fxCtx.clearRect(0, 0, W, H);
        fxCtx.globalCompositeOperation = 'lighter';
        if (t < 0.55) {
            var p = t / 0.55;
            var r = 8 + p * p * 110;
            var gr = fxCtx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, r);
            gr.addColorStop(0, 'rgba(255,245,255,' + (0.5 + p * 0.5) + ')');
            gr.addColorStop(0.4, 'rgba(192,132,252,' + (0.35 + p * 0.4) + ')');
            gr.addColorStop(1, 'rgba(123,47,190,0)');
            fxCtx.fillStyle = gr;
            fxCtx.beginPath(); fxCtx.arc(W / 2, H / 2, r, 0, TAU); fxCtx.fill();
        } else {
            if (!intro.seeded) { intro.seeded = true; seedParticles(); }
            var flash = clamp(1 - (t - 0.55) / 0.5, 0, 1);
            if (flash > 0) {
                fxCtx.fillStyle = 'rgba(224,170,255,' + (flash * flash * 0.5).toFixed(3) + ')';
                fxCtx.fillRect(0, 0, W, H);
            }
            var drag = Math.pow(0.5, dt * 2.2);
            for (var i = 0; i < PN; i++) {
                if (plife[i] <= 0) continue;
                plife[i] -= dt * 0.55;
                px[i] += pvx[i] * dt; py[i] += pvy[i] * dt;
                pvx[i] *= drag; pvy[i] *= drag;
                var a = clamp(plife[i], 0, 1) * 0.85;
                if (a <= 0.01) continue;
                fxCtx.fillStyle = 'hsla(' + phue[i] + ',95%,72%,' + a.toFixed(3) + ')';
                fxCtx.fillRect(px[i] - 1, py[i] - 1, 2.4, 2.4);
            }
        }
        fxCtx.globalCompositeOperation = 'source-over';

        var kids = root.kids;
        for (var k = 0; k < kids.length; k++) {
            kids[k].rev = easeOut(clamp((t - 0.75 - k * 0.09) / 0.7, 0, 1));
        }
        intro.t += dt;
        if (intro.t > 0.75 + kids.length * 0.09 + 0.9) {
            for (var k2 = 0; k2 < kids.length; k2++) kids[k2].rev = 1;
            intro = null;
            fxCtx.clearRect(0, 0, W, H);
        }
    }

    // vignette drawn once per resize onto the fx layer's background via CSS
    // radial-gradient (cheap, no per-frame canvas cost) instead of a canvas
    // draw — same visual effect, zero runtime overhead.
    function applyVignette() {
        fxCanvas.style.background =
            'radial-gradient(ellipse at center, rgba(6,1,18,0) 45%, rgba(2,0,8,0.6) 100%)';
    }

    // ─── world positions (per frame, ALL nodes, true absolute coords) ──
    // wx/wy map straight onto the world's X/Z (flat orbital plane, Y up) —
    // every node's position is always its true absolute place in the one
    // shared coordinate space. Nothing here depends on `focus`: the camera
    // is what moves through this space, not the space itself.
    // nudgeBody (ship titans): per-node world offsets node.nx/ny/nz that decay
    // exponentially to 0 (15 s time constant => ~2% left after 60 s).
    // wx/wy get nx/nz added (children inherit via parent.wx); ny is applied in updateBodies.
    var NUDGE_TAU = 15, nudgeLastT = null;
    function nudgeBody(node, dx, dy, dz) {
        if (!node) return;
        node.nx = (node.nx || 0) + (dx || 0);
        node.ny = (node.ny || 0) + (dy || 0);
        node.nz = (node.nz || 0) + (dz || 0);
    }
    // ship.js mirrors spinTime/spinRateMul (engine getters) so its planet frame matches the rendered rotation.
    // rev 29: while piloting, orbits are evaluated at fixed ORBIT_T0 (planets stand still);
    // pilotBlend lerps angle (shorter arc) + radial breathing from live time to T0.
    var ORBIT_T0 = 0, orbitTime = 0, spinLag = 0, spinLastT = null, spinTime = 0;
    function orbAngle(n, pb) {
        var a = n.homeA + time * BASE_ROT;
        if (pb <= 0) return a;
        if (pb >= 1) return n.homeA + ORBIT_T0 * BASE_ROT;
        var d = (ORBIT_T0 - time) * BASE_ROT; d -= TAU * Math.round(d / TAU);
        return a + d * pb;
    }
    function orbVib(n, pb) {
        var v = Math.sin(time * n.vibF + n.vibPh);
        if (pb <= 0) return v;
        var v0 = Math.sin(ORBIT_T0 * n.vibF + n.vibPh);
        return pb >= 1 ? v0 : v + (v0 - v) * pb;
    }
    function computePositions() {
        var pbo = (pilot && pilotBlend > 0) ? pilotBlend : 0;
        orbitTime = pbo > 0 ? time + (ORBIT_T0 - time) * pbo : time;
        if (spinLastT !== null && pbo > 0) spinLag += Math.max(0, time - spinLastT) * 0.75 * pbo;
        spinLastT = time; spinTime = time - spinLag;
        var nk = nudgeLastT === null ? 1 : Math.exp(-Math.max(0, time - nudgeLastT) / NUDGE_TAU);
        nudgeLastT = time;
        var i, n, p, base;
        // pilot layout pre-pass: _pF (full-pilot rendered radius, children
        // capped to 0.3x their inflated parent) top-down, then _ext (radius
        // of the node's whole system incl. a landing margin) bottom-up.
        // drawOrder is parent-first. Allocation-free.
        if (pilot && pilotBlend > 0) {
            GL.pilotPrepass(drawOrder, root, PILOT_PLANET_SCALE, PILOT_MIN_R_PER_L * shipLength);
        }
        // pilot: whole root-level systems (planet + every moon shell) must not
        // overlap each other, so spread the root ring radially just enough.
        // Every root orbit scales by the same factor, so pair distances scale
        // linearly and one max over pairs is exact.
        var rootS = 1, need;
        if (pilot && pilotBlend > 0) {
            rootS = GL.pilotRootSpread(root, pilotBlend, bhCoreR, orbAngle, orbVib);
        }
        for (i = 0; i < drawOrder.length; i++) {
            n = drawOrder[i];
            p = n.parentNode;
            // angle advances at a constant rate only — da/dt === BASE_ROT,
            // always the same sign, so the body always sweeps the same way
            // around its orbit. Any "liveliness" comes from the radius
            // breathing gently in and out instead (vibDepth is now a small
            // fractional radial amplitude, bounded in buildTree so it can
            // never breathe one orbit shell into a neighbour's).
            var a = orbAngle(n, pbo);
            var r = n.orbF * p.sysR * (1 + orbVib(n, pbo) * n.vibDepth);
            // pilot layout: planets render inflated, so a child's orbit must
            // clear its parent's inflated globe (and the child itself is
            // capped to 0.3x the parent's). drawOrder is parent-first so
            // p._pF is already fresh. Blended by pilotBlend; angle untouched.
            var pb = pilot ? pilotBlend : 0;
            if (pb > 0 && p !== root) {
                r = GL.pilotOrbitRadius(n, p, r, pb);
            }
            if (p === root) r *= rootS;
            if (n.nx || n.ny || n.nz) {
                n.nx *= nk; n.ny *= nk; n.nz *= nk;
                if (Math.abs(n.nx) + Math.abs(n.ny) + Math.abs(n.nz) < 1e-4) n.nx = n.ny = n.nz = 0;
            }
            n.wx = p.wx + Math.cos(a) * r + (n.nx || 0);
            n.wy = p.wy + Math.sin(a) * r + (n.nz || 0);
        }
    }

    // ─── rendered size: mostly uniform, role-based, deliberately NOT the
    // true (very depth-dependent) bodyR. This only ever scales the
    // *rendered* mesh/ring/glow — the true anchor position (computePositions)
    // is untouched, so absolute orbital placement stays exact. Per Emory's
    // note: bodies should read as "almost the same size in general" within
    // a system, with only a gentle nudge from a node's own `size` override —
    // the real sense of scale/depth now comes from orbit motion, self-spin
    // and camera framing instead of a dramatic size hierarchy.
    function uniformSizeFor(n, f) { return GL.uniformSizeFor(n, f, root); }   // role/size tables live in galaxy-layout.js
    function alphaFor(n, f) {
        // procedural (ship-mode) focus is not in the tree: real nodes sit
        // at an ambient floor instead of vanishing, n === f still wins.
        if (f && f._proc) return n === f ? 0.95 : 0.16;
        if (n === f) return 0.95;
        if (n.parentNode === f) return 1;
        if (n.parentNode && n.parentNode.parentNode === f) return 0.55;
        if (f !== root && n === f.parentNode) return 0.3;
        if (f !== root && n.parentNode === f.parentNode) return 0.16;
        return 0;
    }

    function updateBodies() {
        for (var i = 0; i < drawOrder.length; i++) {
            var n = drawOrder[i];
            var a, targetR;
            var anc = n;
            while (anc.parentNode && anc.parentNode !== root) anc = anc.parentNode;
            if (pilot) {
                // ship mode: everything fully present at its on-screen-truth
                // size, intro reveal ignored (focus/trans stay untouched)
                a = 1;
                targetR = renderedRadius(n);
            } else {
                a = alphaFor(n, focus);
                if (trans) a = lerp(alphaFor(n, trans.from), a, easeInOut(clamp(trans.t, 0, 1)));
                a *= (intro ? anc.rev : 1);
                targetR = trans
                    ? lerp(uniformSizeFor(n, trans.from), uniformSizeFor(n, focus), easeInOut(clamp(trans.t, 0, 1)))
                    : uniformSizeFor(n, focus);
            }
            n.alpha = a;

            var visible = a > 0.01;
            n.anchor.visible = visible;
            if (!visible) continue;

            var wx = n.wx, wy = n.wy;
            var revScale = !pilot && intro && anc !== root ? anc.rev : 1;
            if (!pilot && intro && n.parentNode === root) {
                // resolve outward from the true origin during the big bang
                n.anchor.position.set(lerp(0, wx, n.rev), 0, lerp(0, wy, n.rev));
            } else {
                n.anchor.position.set(wx, n.ny || 0, wy);
            }
            targetR *= revScale;
            n.mesh.scale.setScalar(targetR);
            if (n.ringMesh) n.ringMesh.scale.setScalar(targetR);
            if (n.glowSprite) n.glowSprite.scale.setScalar(targetR * 2.2);

            // slow axial self-rotation, on top of orbital motion — every
            // body spins gently in place, seeded per-node (rate/phase/tilt),
            // fully gated by prefers-reduced-motion via `time` itself.
            n.mesh.rotation.z = n.spinTilt;
            n.mesh.rotation.y = (reducedMotion ? 0 : spinTime) * n.spinRate + n.spinPhase;

            var pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * n.pulseRate + n.pulsePhase);
            n.glowSprite.material.opacity = clamp(a * (0.09 + pulse * 0.06), 0, 1);
            // atmosphere halo breathes very gently with the same pulse and
            // fades with the node's role alpha like every other adornment
            if (n.atmoMat) n.atmoMat.uniforms.uAlpha.value = clamp(a * (0.6 + pulse * 0.18), 0, 1);
            if (n.ringMesh) n.ringMesh.material.opacity = clamp(a * 0.32, 0, 1);
            n.mesh.visible = a > 0.04;
        }
        updateFarRelief();
    }

    // ─── far relief driver (2026-11-04). While piloting, the nearest terra planets within FAR_REL_R (x R) of the camera get uRelO = smoothstep(8, 4, ratio)
    // and a 64x45 sphere instead of their 48/32/20-segment one (geometry swap only: material, mesh and draw-call count unchanged). How many: perf tier
    // 3/2 = 3 planets, tier 1 = 2, tier 0 = 1 (globalThis.EMGOR_PERF_TIER, written by ship-perf). A planet whose material was swapped to the hi-res globe
    // (ship-planet.globeHi, < 3 R) is skipped: the globe starts from the same low-octave function. Where no globe exists (tier 0) the relief fades out
    // again over 2.8 -> 2.3 R so it never pokes through the terrain patch. Allocation-free: fixed top-3 arrays, one pass over drawOrder.
    var FAR_REL_R = 8, FAR_REL_FULL = 4;
    var relGeo = null, relTopN = [null, null, null], relTopD = [0, 0, 0], relTopV = [0, 0, 0];
    function relGeom() {
        if (!relGeo) { relGeo = new THREE.SphereGeometry(1, 64, 45); relGeo.computeBoundingSphere(); relGeo.boundingSphere.radius = 1.25; }
        return relGeo;
    }
    function updateFarRelief() {
        var pt = typeof globalThis.EMGOR_PERF_TIER === 'number' ? globalThis.EMGOR_PERF_TIER : 3;
        var cap = pt >= 2 ? 3 : (pt === 1 ? 2 : 1), cnt = 0, i, j, n;
        if (pilot) {
            var cp = camera.position;
            for (i = 0; i < drawOrder.length; i++) {
                n = drawOrder[i];
                if (!n.parentNode || !n.mesh || !n.anchor.visible || n.mesh.material.vertexShader !== PLANET_VERT_REL) continue;
                var rn = n.mesh.scale.x; if (!(rn > 0)) continue;
                var ap = n.anchor.position, dx = cp.x - ap.x, dy = cp.y - ap.y, dz = cp.z - ap.z;
                var ratio = Math.sqrt(dx * dx + dy * dy + dz * dz) / rn;
                if (ratio >= FAR_REL_R) continue;
                if (cnt === cap && ratio >= relTopD[cap - 1]) continue;
                j = cnt < cap ? cnt++ : cap - 1;
                while (j > 0 && relTopD[j - 1] > ratio) { relTopD[j] = relTopD[j - 1]; relTopN[j] = relTopN[j - 1]; j--; }
                relTopD[j] = ratio; relTopN[j] = n;
            }
            for (j = 0; j < cnt; j++) {
                var t = clamp((FAR_REL_R - relTopD[j]) / (FAR_REL_R - FAR_REL_FULL), 0, 1), v = t * t * (3 - 2 * t);
                var f = clamp((relTopD[j] - 2.3) / 0.5, 0, 1); v *= f * f * (3 - 2 * f);
                relTopV[j] = v;
            }
        }
        for (i = 0; i < drawOrder.length; i++) {
            n = drawOrder[i];
            if (!n.mesh || n.mesh.material.vertexShader !== PLANET_VERT_REL) continue;     // gas, or the globe is in charge
            var want = -1;
            for (j = 0; j < cnt; j++) if (relTopN[j] === n) { want = j; break; }
            if (want >= 0) {
                n.mesh.material.uniforms.uRelO.value = relTopV[want];
                if (!n._relOn) { n._relOn = true; n.mesh.geometry = relGeom(); }
                else if (n.mesh.geometry !== relGeo) n.mesh.geometry = relGeo;      // restored by globeHi to what it captured; same object, kept defensive
            } else if (n._relOn) {
                n._relOn = false; n.mesh.material.uniforms.uRelO.value = 0; n.mesh.geometry = sphereGeom(n.geomTier);
            }
        }
        for (j = 0; j < 3; j++) relTopN[j] = null;
    }

    // ─── camera: orbit rig built directly from (yaw, pitch, dist) with NO
    // lookAt()/up-vector step. We compose the camera's own rotation the
    // same way galaxy2d.js composed its rotation MATRIX — yaw about world
    // Y, then pitch about the *already-yawed* local X axis — using three's
    // Euler order 'YXZ', which performs exactly that composition. Because
    // yaw/pitch are angles WE track and only ever WRITE into this Euler
    // (never read back out of a matrix), there is no gimbal-lock
    // *ambiguity* — gimbal lock is a problem for extracting angles from an
    // orientation, not for constructing one from two known angles. This is
    // what makes full 360° in both axes, wrapping smoothly through the
    // poles, actually correct here (no lookAt()+up singularity at the
    // poles the way a naive OrbitControls-style camera would hit). ───────
    function buildCameraTransform(target, dist) {
        camera.rotation.order = 'YXZ';
        camera.rotation.set(pitch, yaw, 0);
        var back = _sBack.set(0, 0, dist).applyEuler(camera.rotation);
        camera.position.set(target.x + back.x, target.y + back.y, target.z + back.z);
    }

    // Fit the composition as large as the viewport allows, directly against
    // the true (aspect-ratio- AND pixel-size-aware) available budget —
    // availX/availY come from resize() as actual CSS-pixel half-viewport
    // space (minus margin), so a bigger window (bigger availX/availY)
    // always yields a bigger fit distance-in-pixels, i.e. genuinely bigger
    // on-screen orbits AND planets, not just a proportionally-identical
    // frame regardless of window size.
    //
    // fitRadiusFor pads the outer-orbit radius so a body sitting at
    // ORBIT_MAX with its own ring (which extends visibly past its center)
    // still lands just inside the frame instead of clipping at the edge —
    // computed from node's ACTUAL kids (their real orbit radius + real
    // rendered size via uniformSizeFor, the same role/size math they're
    // actually drawn with) rather than a blanket theoretical worst-case
    // constant. A blanket constant has to assume every system might have
    // a child with the max `size` override AND the max seeded size
    // variance AND a ring all at once (~1.24x the bare orbit radius) —
    // safe, but it pads every ordinary system that much too, leaving a
    // lot of unused frame. Using the real numbers means an ordinary
    // system (small/no size overrides) fits tight, while a system that
    // genuinely does have an oversized ringed child automatically gets
    // exactly the padding it needs, no more.
    var FIT_SAFETY = 0.86;   // <1: outer orbit runs to the frame edge, bodies may overhang
    function fitRadiusFor(node) {
        // Fit the OUTER ORBIT itself, not the outer orbit plus the largest
        // child's radius. Padding by body reach means a big body shrinks the
        // whole system on screen to guarantee nothing ever crosses the frame
        // edge — which leaves most of the window empty. Letting the outermost
        // planet ride the edge (and occasionally overhang a little) is what
        // makes the galaxy fill the screen.
        return node.sysR * ORBIT_MAX * FIT_SAFETY;
    }
    //
    // The fit itself is solved with the EXACT perspective projection of
    // the outer-orbit circle (see buildCameraTransform above for the same
    // pitch/yaw convention), not the old 2D-canvas-ported approximation
    // that just divided the flat world radius into the pixel budget. That
    // approximation assumed R is negligible next to the camera distance —
    // false here (R and d end up comparable at these framing distances),
    // so it systematically mis-fit depending on window shape: a naive
    // pitch-only correction (e.g. a fixed sin(pitch) squash factor) is
    // ALSO wrong for the same reason — real perspective foreshortens the
    // near/far edges of the tilted circle unevenly, not by one constant
    // factor. Sampling the true projected circle and binary-searching the
    // distance is cheap (only called per focus change / once per frame
    // for the current focus) and stays correct however PITCH_REST, FOV,
    // or ORBIT_MAX are tuned later — no re-derivation needed.
    var FIT_SAMPLES = 48;
    function fitExtents(R, d) {
        var K = H / (2 * Math.tan(fovRad / 2));   // shared px-per-world-unit/dist factor (same for X and Y — see resize()/camera comments)
        var c = Math.cos(PITCH_REST), s = Math.sin(PITCH_REST);
        var mx = 0, my = 0;
        for (var i = 0; i < FIT_SAMPLES; i++) {
            var phi = (i / FIT_SAMPLES) * TAU;
            var vz = d - R * c * Math.sin(phi);          // depth of this circle point from the camera
            var xpx = Math.abs(R * Math.cos(phi) / vz) * K;
            var ypx = Math.abs(R * s * Math.sin(phi) / vz) * K;
            if (xpx > mx) mx = xpx;
            if (ypx > my) my = ypx;
        }
        return { x: mx, y: my };
    }
    function fitDistance(R) {
        // camera must stay outside the (pitch-projected) disk for every
        // sample's depth to stay positive; start comfortably beyond that.
        var lo = R + 1, hi = Math.max(lo * 1.5, 4000);
        var tries = 0;
        while (tries < 40) {
            var e = fitExtents(R, hi);
            if (e.x <= availX && e.y <= availY) break;
            hi *= 1.5;
            tries++;
        }
        for (var it = 0; it < 28; it++) {
            var mid = (lo + hi) / 2;
            var em = fitExtents(R, mid);
            if (em.x <= availX && em.y <= availY) hi = mid; else lo = mid;
        }
        return hi;
    }
    function distanceFor(node) { return fitDistance(fitRadiusFor(node)); }

    // ─── navigation (unchanged contract vs galaxy2d.js) ────────────────
    function focusTo(node, animate) {
        if (node === focus) return;
        if (animate && !reducedMotion) {
            trans = { from: focus, to: node, t: 0, dFrom: camDist, dTo: distanceFor(node) };
        } else {
            trans = null;
            camDist = distanceFor(node);
        }
        focus = node;
        updateCrumb();
    }

    function updateCrumb() {
        if (focus && focus._proc) {          // procedural (ship-mode) focus: just its title
            crumbEl.textContent = focus.title;
            homeBtn.classList.remove('is-dim');
            return;
        }
        var parts = ['emgor'];
        var chain = [];
        var n = focus;
        while (n && n !== root) { chain.unshift(lcTitle(n.title)); n = n.parentNode; }
        crumbEl.textContent = parts.concat(chain).join(' / ');
        homeBtn.classList.toggle('is-dim', focus === root && !overlayNode);
    }

    var warpEl = null;
    function launchTo(node) {
        if (!node.launch) return;
        if (node.launch.charAt(0) === '#') { go(node.launch.slice(1)); return; }   // duplicate planet: jump to another node
        if (warpEl) warpEl.classList.add('is-on');
        setTimeout(function () { window.location.href = node.launch; },
            reducedMotion || !warpEl ? 0 : 320);
    }

    function go(route) {
        var target = '#' + route;
        if (location.hash === target) { applyRoute(route, true); return; }
        suppressHash = false;
        location.hash = target;
    }

    function applyRoute(route, animate) {
        route = route || '/';
        if (route.charAt(0) !== '/') route = '/' + route;
        var node = byRoute[route];
        if (!node) node = root;
        if (node === root || node.kids.length > 0) {
            closeOverlay(false);
            focusTo(node, animate);
        } else if (node.launch) {
            closeOverlay(false);
            focusTo(node.parentNode, animate);
        } else {
            focusTo(node.parentNode, animate);
            openOverlay(node);
        }
    }

    function zoomOut() {
        if (overlayNode) { closeOverlay(true); return; }
        if (focus._proc) { go('/'); return; }   // procedural focus has no route chain
        if (focus !== root && focus.parentNode) {
            go(focus.parentNode === root ? '/' : focus.parentNode.route);
        }
    }

    function onHashChange() {
        if (suppressHash) { suppressHash = false; return; }
        applyRoute(location.hash.replace(/^#/, ''), true);
    }

    // ─── overlay (unchanged contract — DOM only, renderer-independent) ──
    var ovRoot, ovPanel, ovTitle, ovBlurb, ovMeta, ovDl, ovLinks, ovBody, ovClose;

    function buildOverlay() {
        ovRoot = document.getElementById('overlay');
        ovRoot.innerHTML =
            '<div class="ov-backdrop" data-ov-close></div>' +
            '<article class="ov-panel" role="dialog" aria-modal="true" aria-labelledby="ovTitle">' +
            '  <button class="ov-close" data-ov-close aria-label="close panel">×</button>' +
            '  <header class="ov-head">' +
            '    <h1 id="ovTitle" class="ov-title"></h1>' +
            '    <p class="ov-blurb"></p>' +
            '    <div class="ov-meta"></div>' +
            '  </header>' +
            '  <div class="ov-downloads"></div>' +
            '  <div class="ov-links"></div>' +
            '  <div class="ov-body md"></div>' +
            '</article>';
        ovPanel = ovRoot.querySelector('.ov-panel');
        ovTitle = ovRoot.querySelector('.ov-title');
        ovBlurb = ovRoot.querySelector('.ov-blurb');
        ovMeta = ovRoot.querySelector('.ov-meta');
        ovDl = ovRoot.querySelector('.ov-downloads');
        ovLinks = ovRoot.querySelector('.ov-links');
        ovBody = ovRoot.querySelector('.ov-body');
        ovClose = ovRoot.querySelector('.ov-close');
        ovRoot.addEventListener('click', function (e) {
            if (e.target.hasAttribute('data-ov-close')) closeOverlay(true);
        });
    }

    function renderMeta(node, meta) {
        var bits = [];
        var updated = (meta && meta.updated) || node.updated;
        if (updated) bits.push('<span class="ov-updated">updated ' + updated + '</span>');
        var tags = (meta && meta.tags && meta.tags.length ? meta.tags : node.tags) || [];
        tags.forEach(function (t) { bits.push('<span class="ov-tag">#' + String(t) + '</span>'); });
        ovMeta.innerHTML = bits.join('');
    }

    // Site style is lowercase, but camel-case names keep their capitals (DemiurgeOS, NeuralGrid, hyperGuitar).
    function lcTitle(t) {
        return String(t).split(/(\s+)/).map(function (w) { return /[a-z][A-Z]/.test(w) ? w : w.toLowerCase(); }).join('');
    }

    function fileName(u) {
        var s = String(u); var i = s.lastIndexOf('/');
        return i === -1 ? s : s.slice(i + 1);
    }

    function renderDownloadsLinks(node) {
        ovDl.innerHTML = '';
        ovLinks.innerHTML = '';
        ovRoot.classList.toggle('is-paper', !!node.read);
        // paper panels: title, abstract, then the buttons underneath
        if (node.read) ovBody.after(ovDl); else ovLinks.before(ovDl);
        if (node.read) {
            var rd = document.createElement('a');
            rd.className = 'ov-dl ov-read';
            rd.href = node.read;
            rd.textContent = 'Read the paper';
            ovDl.appendChild(rd);
            if (node.zip) {
                var zp = document.createElement('a');
                zp.className = 'ov-dl ov-zip';
                zp.href = node.zip;
                zp.setAttribute('download', '');
                zp.innerHTML = '<span class="ov-dl-arrow">↓</span> Download resources (.zip)';
                ovDl.appendChild(zp);
            }
            (node.links || []).forEach(function (l) {
                var a = document.createElement('a');
                a.className = 'ov-dl';
                a.href = l.url;
                if (/\.zip$/i.test(l.url)) a.setAttribute('download', '');
                a.innerHTML = '<span class="ov-dl-arrow">↓</span> ';
                a.appendChild(document.createTextNode(l.label || l.url));
                ovDl.appendChild(a);
            });
            return;
        }
        (node.downloads || []).forEach(function (d) {
            var url = typeof d === 'string' ? d : d.url;
            var name = typeof d === 'string' ? fileName(d) : (d.name || fileName(d.url));
            var a = document.createElement('a');
            a.className = 'ov-dl';
            a.href = url;
            a.setAttribute('download', '');
            a.innerHTML = '<span class="ov-dl-arrow">↓</span> ' + name;
            ovDl.appendChild(a);
        });
        ovLinks.innerHTML = '';
        (node.links || []).forEach(function (l) {
            var a = document.createElement('a');
            a.className = 'ov-pill';
            a.href = l.url;
            if (/^https?:\/\//.test(l.url)) { a.target = '_blank'; a.rel = 'noopener'; }
            a.textContent = l.label || l.url;
            ovLinks.appendChild(a);
        });
    }

    function openOverlay(node) {
        overlayNode = node;
        lastFocusedEl = document.activeElement;
        ovTitle.textContent = lcTitle(node.title);
        ovBlurb.textContent = node.blurb;
        renderMeta(node, null);
        renderDownloadsLinks(node);
        if (node.read) { ovBlurb.textContent = ''; ovMeta.innerHTML = ''; }
        ovBody.innerHTML = '<p class="ov-loading">receiving transmission…</p>';
        ovRoot.hidden = false;
        requestAnimationFrame(function () { ovRoot.classList.add('is-open'); });
        ovClose.focus();
        updateCrumb();

        if (!node.path) {
            ovBody.innerHTML = '<p class="ov-missing">no archive at this coordinate yet.</p>';
            return;
        }
        fetch(node.path)
            .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
            .then(function (text) {
                if (overlayNode !== node) return;
                var fm = window.MDLITE.parseFrontmatter(text);
                if (fm.meta.title) ovTitle.textContent = lcTitle(String(fm.meta.title));
                if (node.read) { ovBlurb.textContent = ''; ovMeta.innerHTML = ''; }
                else {
                    if (fm.meta.blurb) ovBlurb.textContent = fm.meta.blurb;
                    renderMeta(node, fm.meta);
                }
                if (node.read && /edit\.html/.test(node.read)) {
                    ovBody.innerHTML = '';
                    paperAbstract(node.read).then(function (h) { if (overlayNode === node) ovBody.innerHTML = h; });
                } else ovBody.innerHTML = window.MDLITE.render(fm.body);
            })
            .catch(function () {
                if (overlayNode !== node) return;
                ovBody.innerHTML =
                    '<p class="ov-missing">transmission pending — this sector\'s archive ' +
                    'hasn\'t been synced yet.</p>';
            });
    }

    // Paper planets show the paper's own "Abstract" section, live from the latest save
    // (papers/edit.html?id=X -> paper function, falling back to the seed) or from the rendered page.
    function paperAbstract(readUrl) {
        var m = /edit\.html\?id=([\w-]+)/.exec(readUrl);
        var esc = function (t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
        var parse = function (html) {
            var doc = new DOMParser().parseFromString(html, 'text/html');
            doc.querySelectorAll('script,style,iframe,object,embed,nav,header').forEach(function (el) { el.remove(); });
            return doc;
        };
        // official title = the leading h1 unless it is just "Abstract"
        var leadTitle = function (doc) {
            var h = doc.body.firstElementChild;
            if (!h || h.tagName !== 'H1') return '';
            var t = h.textContent.replace(/\s+/g, ' ').trim();
            return /^abstract:?$/i.test(t) ? '' : t;
        };
        var src = m
            ? fetch('/.netlify/functions/paper?id=' + m[1], { cache: 'no-store' })
                .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
                .then(function (j) { return j.html || ''; })
                .catch(function () { return fetch('papers/seed/' + m[1] + '.html').then(function (r) { return r.ok ? r.text() : ''; }); })
            : fetch(readUrl).then(function (r) { return r.ok ? r.text() : ''; });
        return src.then(function (html) {
            var doc = parse(html);
            var title = leadTitle(doc);
            if (title || !m) return title;
            return fetch('papers/seed/' + m[1] + '.html').then(function (r) { return r.ok ? r.text() : ''; })
                .then(function (t) { return leadTitle(parse(t)); }).catch(function () { return ''; });
        }).then(function (title) {
            return src.then(function (html) { return { title: title, body: abstractOf(parse(html)) }; });
        }).then(function (r) {
            return (r.title ? '<h3 class="ov-ptitle">' + esc(r.title) + '</h3>' : '') + r.body;
        }).catch(function () { return ''; });

        function abstractOf(doc) {
            var isHead = function (el) {
                if (/^H[1-6]$/.test(el.tagName)) return true;
                var b = el.querySelector('b,strong');
                return el.tagName !== 'LI' && !!b && b.textContent.trim() === el.textContent.trim() && el.textContent.trim() !== '';
            };
            var blocks = doc.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,div,ul,ol');
            var start = null;
            for (var i = 0; i < blocks.length; i++) {
                if (/^abstract:?$/i.test(blocks[i].textContent.trim())) { start = blocks[i]; break; }
                var lead = blocks[i].firstElementChild;
                if (blocks[i].tagName === 'P' && lead && /^(B|STRONG)$/.test(lead.tagName) &&
                    /^abstract:?$/i.test(lead.textContent.trim()) && blocks[i].textContent.indexOf(lead.textContent) === blocks[i].textContent.search(/\S/)) {
                    lead.remove();
                    return '<p>' + blocks[i].innerHTML.replace(/^\s*[:\u2014-]?\s*/, '') + '</p>';
                }
            }
            if (!start) return '';
            var out = '';
            for (var el = start.nextElementSibling; el && !isHead(el); el = el.nextElementSibling) {
                Array.prototype.forEach.call(el.querySelectorAll('*'), function (c) {
                    Array.prototype.slice.call(c.attributes).forEach(function (a) { if (/^on/i.test(a.name)) c.removeAttribute(a.name); });
                });
                out += el.outerHTML;
            }
            return out;
        }
    }

    function closeOverlay(navigate) {
        if (!overlayNode) return;
        var node = overlayNode;
        overlayNode = null;
        ovRoot.classList.remove('is-open');
        setTimeout(function () { if (!overlayNode) ovRoot.hidden = true; }, 260);
        if (lastFocusedEl && lastFocusedEl.focus) lastFocusedEl.focus();
        updateCrumb();
        if (navigate) {
            var p = node.parentNode;
            go(p === root ? '/' : p.route);
        }
    }

    // ─── screen-space projection helper (true 3D world -> screen px) ───
    var _v3 = new THREE.Vector3();
    function project(wx, wy, wz) {
        _v3.set(wx, wy, wz).project(camera);
        return {
            x: (_v3.x * 0.5 + 0.5) * W,
            y: (-_v3.y * 0.5 + 0.5) * H,
            z: _v3.z,           // NDC depth: <1 in front of camera, roughly
            behind: _v3.z > 1
        };
    }
    // approximate on-screen pixel radius of a world-space sphere radius r
    // centered at (wx,wy,wz), for label sizing / hit-testing (no lookAt
    // dependency — pure perspective-projection math, correct from any angle)
    function projectRadius(wx, wy, wz, r) {
        var d = camera.position.distanceTo(_sFwd.set(wx, wy, wz));
        return (r / Math.max(1e-3, d * Math.tan(fovRad / 2))) * (H / 2);
    }

    function projectAllBodies() {
        for (var i = 0; i < drawOrder.length; i++) {
            var n = drawOrder[i];
            _v3.set(n.wx, 0, n.wy).project(camera);
            n.sx = (_v3.x * 0.5 + 0.5) * W; n.sy = (-_v3.y * 0.5 + 0.5) * H; n.sz = _v3.z; n.behind = _v3.z > 1;
            n.sr = projectRadius(n.wx, 0, n.wy, n.bodyR * (n.mesh ? n.mesh.scale.x / Math.max(1e-6, n.bodyR) : 1));
        }
        _v3.set(0, 0, 0).project(camera);
        root.sx = (_v3.x * 0.5 + 0.5) * W; root.sy = (-_v3.y * 0.5 + 0.5) * H;
    }

    // ─── labels (real DOM <a> elements, projected from true 3D world) ──
    var labelPool = {};
    function labelFor(node) {
        var el = labelPool[node.id];
        if (el) return el;
        el = document.createElement('a');
        el.className = 'planet-label';
        el.href = node.launch ? node.launch : '#' + node.route;
        el.draggable = false;
        el.innerHTML =
            '<span class="pl-name">' + lcTitle(node.title) + '</span>' +
            (node.kids.length
                ? '<span class="pl-sub">' + node.kids.length + ' bodies</span>'
                : (node.launch
                    ? '<span class="pl-sub pl-leaf">launch ↗</span>'
                    : '<span class="pl-sub pl-leaf">landing</span>'));
        el.title = node.blurb;
        el.addEventListener('click', function (e) {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            if (node.launch) { launchTo(node); return; }
            go(node.route);
        });
        labelsEl.appendChild(el);
        labelPool[node.id] = el;
        return el;
    }

    var labArr = [];
    var _lbT = -1e9, _lbPx = 0, _lbPy = 0, _lbPz = 0, _lbQx = 0, _lbQy = 0, _lbQz = 0, _lbQw = 0;
    // labels: every frame while anything is moving the VIEW (fly, drag, spin, hand-off, intro, any camera pose change);
    // when only orbits drift (nothing else changed) 20 Hz is plenty.
    function syncLabelsThrottled() {
        var now = performance.now(), cp = camera.position, cq = camera.quaternion;
        var moving = trans || intro || dragging || camBlend || yawV !== 0 || pitchV !== 0 ||
            cp.x !== _lbPx || cp.y !== _lbPy || cp.z !== _lbPz ||
            cq.x !== _lbQx || cq.y !== _lbQy || cq.z !== _lbQz || cq.w !== _lbQw;
        if (!moving && now - _lbT < 50) return;
        _lbT = now; _lbPx = cp.x; _lbPy = cp.y; _lbPz = cp.z; _lbQx = cq.x; _lbQy = cq.y; _lbQz = cq.z; _lbQw = cq.w;
        syncLabels();
    }
    function syncLabels() {
        var id;
        for (id in labelPool) labelPool[id]._keep = false;
        labArr.length = 0;
        var e = trans ? easeInOut(clamp(trans.t, 0, 1)) : 1;
        // procedural nodes never get DOM labels (ship HUD names them)
        if (!focus._proc) collectLabels(focus.kids, trans ? e : 1);
        if (trans && !trans.from._proc) collectLabels(trans.from.kids, 1 - e, focus.kids);
        layoutLabels();
        for (id in labelPool) {
            var el = labelPool[id];
            if (!el._keep && el.style.display !== 'none') el.style.display = 'none';
        }
    }

    function collectLabels(kids, alpha, excludeIfIn) {
        for (var i = 0; i < kids.length; i++) {
            var n = kids[i];
            if (excludeIfIn && excludeIfIn.indexOf(n) !== -1) continue;
            if (n.behind) continue;
            var el = labelFor(n);
            el._keep = true;
            var a = alpha * (intro ? n.rev : 1);
            if (a <= 0.02) { el.style.display = 'none'; continue; }

            var fs = clamp(n.sr * 0.3, 13, 22);
            var lw = n.title.length * fs * 0.66 + 22;
            var lh = fs * 2.15;

            var p = n.parentNode;
            var dx = n.sx - p.sx, dy = n.sy - p.sy;
            var L = Math.sqrt(dx * dx + dy * dy);
            var ux = L < 1 ? 0 : dx / L, uy = L < 1 ? -1 : dy / L;
            var off = n.sr + lh * 0.62 + 6;
            n._lx = clamp(n.sx + ux * off, lw / 2 + 6, W - lw / 2 - 6);
            n._ly = clamp(n.sy + uy * off, lh / 2 + 6, H - lh / 2 - 6);
            n._lw = lw; n._lh = lh; n._fs = fs; n._la = a; n._el = el;
            labArr.push(n);
        }
    }

    function layoutLabels() {
        var i, j, a, b;
        for (var it = 0; it < 2; it++) {
            for (i = 0; i < labArr.length; i++) {
                a = labArr[i];
                for (j = i + 1; j < labArr.length; j++) {
                    b = labArr[j];
                    var ox = (a._lw + b._lw) / 2 + 4 - Math.abs(a._lx - b._lx);
                    var oy = (a._lh + b._lh) / 2 + 4 - Math.abs(a._ly - b._ly);
                    if (ox > 0 && oy > 0) {
                        if (ox < oy) {
                            var sx = a._lx < b._lx ? -1 : 1;
                            a._lx += sx * ox / 2; b._lx -= sx * ox / 2;
                        } else {
                            var sy = a._ly < b._ly ? -1 : 1;
                            a._ly += sy * oy / 2; b._ly -= sy * oy / 2;
                        }
                    }
                }
                for (j = 0; j < labArr.length; j++) {
                    b = labArr[j];
                    if (b === a) continue;
                    var cx2 = clamp(b.sx, a._lx - a._lw / 2, a._lx + a._lw / 2);
                    var cy2 = clamp(b.sy, a._ly - a._lh / 2, a._ly + a._lh / 2);
                    var ddx = cx2 - b.sx, ddy = cy2 - b.sy;
                    var dd = Math.sqrt(ddx * ddx + ddy * ddy);
                    var need = b.sr + 4;
                    if (dd < need) {
                        var pdx = a._lx - b.sx, pdy = a._ly - b.sy;
                        var pl = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
                        a._lx += (pdx / pl) * (need - dd);
                        a._ly += (pdy / pl) * (need - dd);
                    }
                }
                a._lx = clamp(a._lx, a._lw / 2 + 6, W - a._lw / 2 - 6);
                a._ly = clamp(a._ly, a._lh / 2 + 6, H - a._lh / 2 - 6);
            }
        }
        for (i = 0; i < labArr.length; i++) {
            a = labArr[i];
            var el = a._el;
            var zi = a.sz < 0 ? 15 : 3;
            if (el._zi !== zi) { el._zi = zi; el.style.zIndex = zi; }
            if (el.style.display !== 'flex') el.style.display = 'flex';
            // write only what changed (style writes dirty layout even when the value is identical in some engines)
            if (el._w !== a._lw) { el._w = a._lw; el.style.width = a._lw + 'px'; }
            if (el._h !== a._lh) { el._h = a._lh; el.style.height = a._lh + 'px'; }
            if (el._f !== a._fs) { el._f = a._fs; el.style.fontSize = a._fs + 'px'; }
            var oq = Math.round(a._la * 1000);
            if (el._o !== oq) { el._o = oq; el.style.opacity = (oq / 1000).toFixed(3); }
            var tx = a._lx - a._lw / 2, ty = a._ly - a._lh / 2;
            if (el._tx !== tx || el._ty !== ty) { el._tx = tx; el._ty = ty; el.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0)'; }
        }
    }

    // bloom runs at bloomScale x the framebuffer size (UnrealBloomPass composites its mip chain back at full res)

    // F7 frame governor (landed look only): GPU time of composer.render() via EXT_disjoint_timer_query_webgl2; every 90 frames, p95 > 7 ms drops the
    // resolution one 0.125 step (floor: DPR 1), p95 comfortably low raises it again. Cost scales ~ with pixels, so the up-step is predicted from the measurement.
    function govRender(gov) {
        if (gpuExt === null) { var _g = renderer.getContext(); gpuExt = (_g.getExtension && _g.getExtension('EXT_disjoint_timer_query_webgl2')) || false; }
        if (!gpuExt) { composer.render(); return; }
        var gl = renderer.getContext(), q = gl.createQuery();
        gl.beginQuery(gpuExt.TIME_ELAPSED_EXT, q); composer.render(); gl.endQuery(gpuExt.TIME_ELAPSED_EXT); gpuPend.push(q);
        while (gpuPend.length) {
            var qq = gpuPend[0];
            if (gl.getParameter(gpuExt.GPU_DISJOINT_EXT)) { gpuPend.forEach(function (x) { gl.deleteQuery(x); }); gpuPend.length = 0; break; }
            if (!gl.getQueryParameter(qq, gl.QUERY_RESULT_AVAILABLE)) break;
            var _ms = gl.getQueryParameter(qq, gl.QUERY_RESULT) / 1e6; if (gov) gpuRing.push(_ms); if (probe) probe.gpu.push(_ms); gl.deleteQuery(qq); gpuPend.shift();
        }
        if (gpuPend.length > 8) { gl.deleteQuery(gpuPend.shift()); }
        if (gov && gpuRing.length >= 90) {
            var a = gpuRing.slice().sort(function (x, y) { return x - y; }), p95 = a[Math.floor(a.length * 0.95)]; gpuRing.length = 0;
            var base = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, dprCap)), dmin = 1 / base, nd = dynRes;
            if (p95 > 7 && dynRes > dmin + 1e-3) { nd = Math.max(dmin, dynRes - 0.125); gpuUp = 0; }
            else if (dynRes < 1 && p95 * Math.pow((dynRes + 0.125) / dynRes, 2) < 6) { if (++gpuUp >= 3) { nd = Math.min(1, dynRes + 0.125); gpuUp = 0; } } else gpuUp = 0;
            if (nd !== dynRes) { dynRes = nd; resize(); }
        }
    }
    function applyBloomSize() {
        if (!bloomPass) return;
        var f = Math.max(0.2, Math.min(1, bloomScale)); if (lookAmt > 0.02) f = Math.min(f, 0.5);   // F7: landed, the bloom chain runs at half the framebuffer (it is a soft glow; the mip chain starts at 1/2 again)
        bloomPass.setSize(Math.max(64, Math.floor(W * DPR * f)), Math.max(64, Math.floor(H * DPR * f)));
    }

    // ─── viewport ──────────────────────────────────────────────
    function resize() {
        W = window.innerWidth;
        H = window.innerHeight;
        DPR = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, dprCap) * dynRes);   // F7: dynRes (1..0.5) is the landed-look frame governor's resolution scale
        _bdYaw = 1e9;   // canvas buffers were just cleared: force a backdrop redraw

        availX = Math.max(120, W / 2 - MARGIN_X);
        availY = Math.max(120, H / 2 - MARGIN_Y);

        bgCanvas.width = Math.floor(W * DPR); bgCanvas.height = Math.floor(H * DPR);
        bgCanvas.style.width = W + 'px'; bgCanvas.style.height = H + 'px';
        bgCtx.setTransform(DPR, 0, 0, DPR, 0, 0);

        fxCanvas.width = Math.floor(W * DPR); fxCanvas.height = Math.floor(H * DPR);
        fxCanvas.style.width = W + 'px'; fxCanvas.style.height = H + 'px';
        fxCtx.setTransform(DPR, 0, 0, DPR, 0, 0);

        renderer.setPixelRatio(DPR);
        renderer.setSize(W, H, true);
        if (composer) {
            composer.setPixelRatio(DPR);
            composer.setSize(W, H);
            applyBloomSize();
        }
        camera.aspect = W / H;
        camera.fov = FOV;
        camera.updateProjectionMatrix();

        if (starUniforms) starUniforms.uDPR.value = DPR;
        applyVignette();
    }

    // ─── orbit-ring guides for the focused system (built lazily, one Line
    // per parent, reused; only visible for the current/previous focus) ──
    function orbitLineFor(parent) {
        if (orbitLinePool[parent.id]) return orbitLinePool[parent.id];
        var group = new THREE.Group();
        for (var i = 0; i < parent.kids.length; i++) {
            var k = parent.kids[i];
            var r = k.orbF * parent.sysR;
            var SEG = 72;
            var pts = [];
            for (var s = 0; s <= SEG; s++) {
                var th = (s / SEG) * TAU;
                pts.push(new THREE.Vector3(Math.cos(th) * r, 0, Math.sin(th) * r));
            }
            var geom = new THREE.BufferGeometry().setFromPoints(pts);
            var mat = new THREE.LineBasicMaterial({
                color: 0xa855f7, transparent: true, opacity: 0.14, depthWrite: false
            });
            var line = new THREE.Line(geom, mat);
            line.userData.baseOpacity = 0.14;
            group.add(line);
        }
        group.position.set(parent.wx, 0, parent.wy);
        scene.add(group);
        orbitLinePool[parent.id] = group;
        return group;
    }

    // Orbit path guides are disabled by design — the orbits read from the
    // bodies' motion, not from drawn rings. Kept as a flag rather than
    // deleted so the geometry path stays available if it's ever wanted.
    var SHOW_ORBIT_LINES = false;

    function updateOrbitRings() {
        if (!SHOW_ORBIT_LINES) {
            for (var _id in orbitLinePool) orbitLinePool[_id].visible = false;
            return;
        }
        var e = trans ? easeInOut(clamp(trans.t, 0, 1)) : 1;
        for (var id in orbitLinePool) orbitLinePool[id].visible = false;
        if (focus.kids.length) {
            var g = orbitLineFor(focus);
            g.visible = true;
            g.position.set(focus.wx, 0, focus.wy);
            setGroupOpacity(g, trans ? e : 1);
        }
        if (trans && trans.from.kids.length) {
            var g2 = orbitLineFor(trans.from);
            g2.visible = true;
            g2.position.set(trans.from.wx, 0, trans.from.wy);
            setGroupOpacity(g2, 1 - e);
        }
    }
    function setGroupOpacity(g, mult) {
        g.children.forEach(function (line) {
            line.material.opacity = line.userData.baseOpacity * mult;
        });
    }

    // ─── render loop ───────────────────────────────────────────
    function tick(ts) {
        requestAnimationFrame(tick);
        var dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.05) : 0.016;
        wallMs = lastTs ? ts - lastTs : 0;      // true rAF interval (0 on manual EMGOR_GALAXY.step) for the quality manager
        lastTs = ts;
        frameStep(dt);
    }

    function frameStep(dt) {
        var _t0 = performance.now();
        // renderer.info auto-resets inside every render() call; with the bloom composer that left only the LAST pass
        // in the counters. Reset once per frame instead so calls/triangles cover the whole frame.
        renderer.info.autoReset = false; renderer.info.reset();
        frame++;
        var _vdt = dt * vis.timeScale;
        if (!reducedMotion) time = clockFn ? clockFn(time, _vdt) : time + _vdt;   // clockFn: multiplayer shared orbital clock (ship-net); null = local

        computePositions();

        if (pilot) {
            // ship mode: the pilot owns the camera. Orbit rig + trans/focus
            // are skipped (and left untouched) until setPilot(null).
            try { pilot(dt); }
            catch (err) {
                if (!pilotWarned && window.console) console.warn('galaxy3d: pilot threw, dropping it', err);
                pilotWarned = true;
                setPilot(null);
            }
        }
        if (!pilot) {
            var targetVec;
            if (trans) {
                trans.t += dt / FLY_DUR;
                var e = easeInOut(clamp(trans.t, 0, 1));
                var fp = focusPoint(trans.from, _sFpA), tp = focusPoint(trans.to, _sFpB);
                targetVec = _sTarget.set(lerp(fp.x, tp.x, e), lerp(fp.y, tp.y, e), lerp(fp.z, tp.z, e));
                camDist = Math.exp(lerp(Math.log(trans.dFrom), Math.log(trans.dTo), e));
                if (trans.t >= 1) trans = null;
            } else {
                targetVec = focusPoint(focus, _sTarget);
                var tDist = distanceFor(focus);
                camDist += (tDist - camDist) * Math.min(1, dt * 5);
            }

            if (!dragging && !reducedMotion && (yawV !== 0 || pitchV !== 0)) {
                yaw = wrapAngle(yaw + yawV * dt);
                pitch = wrapAngle(pitch + pitchV * dt);
                var sfr = Math.pow(0.5, dt * 1.6);
                yawV *= sfr; pitchV *= sfr;
                if (Math.abs(yawV) + Math.abs(pitchV) < 0.01) { yawV = 0; pitchV = 0; }
            }

            buildCameraTransform(targetVec, camDist);

            // ship -> orbit hand-off: ease from the captured ship-cam pose to
            // the rig pose just built for the new focus
            if (camBlend) {
                camBlend.t += dt / FLY_DUR;
                var be = easeInOut(clamp(camBlend.t, 0, 1));
                var rigP = _sRigP.copy(camera.position), rigQ = _sRigQ.copy(camera.quaternion);
                camera.position.lerpVectors(camBlend.pos, rigP, be);
                camera.quaternion.slerpQuaternions(camBlend.quat, rigQ, be);
                if (camBlend.t >= 1) camBlend = null;
            }
        }
        updateBodies();
        updateOrbitRings();

        var bt = reducedMotion ? 0 : time;
        blackHole.rotation.y = bt * 0.03;
        if (accretionMesh) accretionMesh.rotation.z = bt * 0.12;
        if (accretionMesh2) accretionMesh2.rotation.z = -bt * 0.3;      // spins about its own tilted pivot
        if (accretionMesh3) accretionMesh3.rotation.z = bt * 0.19;
        if (accretionParticles) {
            accretionParticles.rotation.y = bt * 0.045;
            accretionParticles.material.uniforms.uHeight.value = H;
        }
        if (blackHole && blackHole.userData.horizonMat) {
            blackHole.userData.horizonMat.uniforms.uTime.value = bt;
        }
        // photonRing is a GROUP of broken arcs now, not a single torus mesh —
        // drift each arc and pulse each arc's own material.
        if (photonRing) {
            photonPulse = 1 + 0.4 * Math.sin(bt * 2.3);
            for (var pi = 0; pi < photonRing.children.length; pi++) {
                photonRing.children[pi].rotation.z +=
                    photonRing.children[pi].userData.spin * 0.016;
            }
        }
        if (haloSprite) haloSprite.material.opacity = 0.13 + 0.03 * Math.sin(bt * 0.9);
        updateBlackHoleFade();

        if (starSky) {
            starSky.position.copy(camera.position);
            starUniforms.uTime.value = reducedMotion ? 0 : time;
        }
        drawBackdrop();
        if (intro) drawIntroFx(dt);

        var _t1 = performance.now();
        // rev 20 floating origin (pilot only): render with the scene shifted by -cameraWorld and the camera at the
        // origin, so GPU-side transforms are camera-relative. Applied ONLY around the render call, then restored,
        // so all game math / projection / raycasts keep seeing true world coordinates. starSky is a scene child
        // sitting at the true camera position, so it lands exactly on the shifted camera (world 0).
        var _fo = !!pilot, _fx = 0, _fy = 0, _fz = 0;
        if (_fo) {
            var _cp = camera.position;
            _fx = _cp.x; _fy = _cp.y; _fz = _cp.z;
            scene.position.set(-_fx, -_fy, -_fz);
            _cp.set(0, 0, 0);
            scene.updateMatrixWorld(true);
            camera.updateMatrixWorld(true);
        }
        // rev 23 vision: FOV breath (piloting only; restored exactly when it ends)
        var _vf = (pilot && vis.fov > 0) ? Math.sin(time * 0.7) * vis.fov * 7 : 0;
        if (_vf !== visFovApplied) {
            visFovApplied = _vf; camera.fov = FOV + _vf; camera.updateProjectionMatrix();
        }
        if (visionPass) {
            var _vu = visionPass.material.uniforms;
            _vu.uTime.value = time;
            visionPass.enabled = visionActive();
        }
        if (lookAmt > 0 && performance.now() - lookStamp > 600) lookAmt = 0;   // game exited / planet update stopped: back to the site look
        if (lookPass) {
            var _lk = lookAmt > 0.02;
            lookPass.enabled = _lk && bloomOn;
            lookPass.material.uniforms.uAmt.value = lookAmt; lookPass.material.uniforms.uTime.value = time;
            if (bloomPass) { bloomPass.threshold = 0.82 + 0.2 * lookAmt; bloomPass.strength = 0.48 - 0.13 * lookAmt; }
        }
        var _tm = lookAmt > (lookTm ? 0.3 : 0.6);   // hysteresis; orbit / galaxy keep the site's ACES
        if (_tm !== lookTm) { lookTm = _tm; renderer.toneMapping = _tm ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = _tm ? 1.0 : 1.15; }
        if (lookTm) renderer.toneMappingExposure = 1.0 - 0.4 * lookNight * lookAmt;   // A14: night reads as night
        var _lon = lookAmt > 0.02; if (_lon !== lastLookOn) { lastLookOn = _lon; applyBloomSize(); if (!_lon && dynRes !== 1) { dynRes = 1; gpuRing.length = 0; resize(); } }
        if (window.EMGOR_NORENDER) { /* headless tests (tools/test-browser.mjs): sim runs, draw skipped */ }
        else if (composer && bloomOn) {
            if (_lon || probe) govRender(_lon); else composer.render();   // H03: probe = measurement-only GPU timer outside the landed look (no governor)
        }
        else renderer.render(scene, camera);
        if (_fo) {
            scene.position.set(0, 0, 0);
            camera.position.set(_fx, _fy, _fz);
            scene.updateMatrixWorld(true);
            camera.updateMatrixWorld(true);
            camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        }
        var _t2 = performance.now();

        if (!pilot) {
            projectAllBodies();
            syncLabelsThrottled();
        }
        var inf = renderer.info, ps_ = perfStats;
        ps_.calls = inf.render.calls; ps_.tris = inf.render.triangles; ps_.points = inf.render.points; ps_.lines = inf.render.lines;
        ps_.programs = inf.programs ? inf.programs.length : 0; ps_.geoms = inf.memory.geometries; ps_.textures = inf.memory.textures;
        ps_.renderMs = _t2 - _t1; ps_.stepMs = performance.now() - _t0; ps_.wallMs = wallMs; ps_.frames++;
        wallMs = 0;
        for (var fi = 0; fi < frameCbs.length; fi++) {
            try { frameCbs[fi](ps_.stepMs, ps_.wallMs, dt); } catch (err) { if (window.console) console.warn('galaxy3d: onFrame cb threw', err); }
        }
    }

    // ─── input ─────────────────────────────────────────────────
    var dragging = false;
    var pointers = {};
    var pinchStart = 0, pinchFired = false;
    var dragSX = 0, dragSY = 0, dragMoved = false, dragConsumed = false;
    var dragLX = 0, dragLY = 0, dragT = 0;

    function pointerCount() { var c = 0; for (var k in pointers) c++; return c; }
    function grabbable(t) {
        if (t === renderer.domElement) return true;
        return !!(t && t.closest && t.closest('.planet-label'));
    }

    function setupInput() {
        document.addEventListener('pointerdown', function (e) {
            if (pilot) return;
            if (!grabbable(e.target)) return;
            dragConsumed = false;
            pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
            var n = pointerCount();
            if (n === 1) {
                dragging = true; dragMoved = false;
                dragSX = e.clientX; dragSY = e.clientY;
                dragLX = e.clientX; dragLY = e.clientY;
                dragT = performance.now();
                yawV = 0; pitchV = 0;
                document.body.classList.add('is-grabbing');
            } else if (n === 2) {
                dragging = false;
                pinchStart = pinchDist();
                pinchFired = false;
            }
        });

        window.addEventListener('pointermove', function (e) {
            if (pilot) return;
            var p = pointers[e.pointerId];
            if (!p) return;
            p.x = e.clientX; p.y = e.clientY;
            var n = pointerCount();
            if (n === 1 && dragging) {
                var dx = e.clientX - dragLX, dy = e.clientY - dragLY;
                var dYaw = -dx * (4.6 / Math.max(320, W));
                var dPit = dy * (3.2 / Math.max(320, H));
                yaw = wrapAngle(yaw + dYaw);
                pitch = wrapAngle(pitch + dPit);
                var now = performance.now();
                var dts = Math.max(0.008, (now - dragT) / 1000);
                yawV = clamp(0.75 * (dYaw / dts) + 0.25 * yawV, -ROT_V_MAX, ROT_V_MAX);
                pitchV = clamp(0.75 * (dPit / dts) + 0.25 * pitchV, -ROT_V_MAX, ROT_V_MAX);
                dragLX = e.clientX; dragLY = e.clientY; dragT = now;
                if (Math.abs(e.clientX - dragSX) + Math.abs(e.clientY - dragSY) > 6) dragMoved = true;
            } else if (n === 2 && pinchStart > 0 && !pinchFired) {
                var ratio = pinchDist() / pinchStart;
                if (ratio < 0.72) { pinchFired = true; zoomOut(); }
                else if (ratio > 1.4) { pinchFired = true; pinchZoomIn(); }
            }
        });

        function endPointer(e) {
            if (pilot) return;
            if (!pointers[e.pointerId]) return;
            delete pointers[e.pointerId];
            if (pointerCount() === 0) {
                if (dragMoved) dragConsumed = true;
                dragging = false; pinchStart = 0;
                document.body.classList.remove('is-grabbing');
            }
        }
        window.addEventListener('pointerup', endPointer);
        window.addEventListener('pointercancel', endPointer);

        document.addEventListener('click', function (e) {
            if (pilot) return;
            if (dragConsumed) { e.preventDefault(); e.stopPropagation(); dragConsumed = false; }
        }, true);

        var wheelAcc = 0, wheelCooldown = 0;
        renderer.domElement.addEventListener('wheel', function (e) {
            e.preventDefault();
            if (pilot) return;
            var now = performance.now();
            if (now < wheelCooldown) return;
            wheelAcc += e.deltaY;
            if (wheelAcc > 240) {
                wheelAcc = 0; wheelCooldown = now + 650; zoomOut();
            } else if (wheelAcc < -240) {
                wheelAcc = 0; wheelCooldown = now + 650;
                var n = nearestChild(e.clientX, e.clientY);
                if (n) go(n.route);
            }
        }, { passive: false });

        renderer.domElement.addEventListener('click', function (e) {
            if (pilot) return;
            if (dragMoved) return;
            var n = nearestChild(e.clientX, e.clientY);
            if (n) {
                var d = Math.hypot(n.sx - e.clientX, n.sy - e.clientY);
                if (d < Math.max(34, n.sr * 1.6)) {
                    if (n.launch) launchTo(n);
                    else go(n.route);
                }
            }
        });

        window.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                if (overlayNode) closeOverlay(true);
                else if (pilot) return;                 // pointer-lock release is the exit signal
                else if (escapeHandler) escapeHandler();
                else zoomOut();
            }
        });

        homeBtn.addEventListener('click', function (e) {
            e.preventDefault();
            if (pilot) return;
            if (overlayNode) { closeOverlay(true); return; }
            if (focus !== root) go('/');
        });
    }

    function pinchDist() {
        var pts = [];
        for (var k in pointers) pts.push(pointers[k]);
        if (pts.length < 2) return 0;
        return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
    function pinchZoomIn() {
        var pts = [];
        for (var k in pointers) pts.push(pointers[k]);
        var mx = pts.length >= 2 ? (pts[0].x + pts[1].x) / 2 : W / 2;
        var my = pts.length >= 2 ? (pts[0].y + pts[1].y) / 2 : H / 2;
        var n = nearestChild(mx, my);
        if (n && n.kids.length) go(n.route);
    }
    function nearestChild(x, y) {
        var best = null, bd = Infinity;
        for (var i = 0; i < focus.kids.length; i++) {
            var k = focus.kids[i];
            var d = Math.hypot(k.sx - x, k.sy - y);
            if (d < bd) { bd = d; best = k; }
        }
        return best;
    }


    // ─── ship mode port ───
    // Everything ship.js needs from the engine, nothing else. Additive:
    // with no pilot set, none of this changes a single frame (docs/ship-mode.md).

    // world point the orbit rig aims at for a node. Real nodes live on the
    // y=0 plane at (wx, wy); procedural ones animate anchor.position
    // themselves (and may sit off-plane), so read that when present.
    function focusPoint(node, out) {
        out = out || new THREE.Vector3();
        if (node._proc && node.anchor) {
            return out.set(node.anchor.position.x, node.anchor.position.y, node.anchor.position.z);
        }
        return out.set(node.wx, 0, node.wy);
    }

    // on-screen-truth radius. Real/proc nodes with a parent: exactly what
    // updateBodies draws while piloting. A parentless procedural node (a
    // sun) has no sibling ring to be sized against, so treat it as the
    // focused "sun" of its own system: sysR * SUN_ROLE (uniformSizeFor(n, n)).
    // rev 14: planets grow while piloting (PILOT_PLANET_SCALE: x3 root-level, x2 deeper), blended 0..1 by the ship (boarding / exit cinematics).
    // renderedRadius(node, true) = the unscaled radius.
    // 2026-10-14: {4, 3} (L pinned to x6) failed browser g2 / g9 / g11 / g16 ('cannot approach ... embedded in a larger body'), reverted to {6, 4}.
    // Q22: clearance math now lives in galaxy-layout.js; tests/node/pilot-clearance.test.mjs proves no body embeds another for {6,4} and {4,3}
    // over the real galaxy.json (min centre distance 1.34 x the radius sum for {4,3}), so {4, 3} is set again. If g2/g8/g9/g11 fail on the Mac, set {6, 4}.
    // Size / clearance contract (ONE place; values live in different files):
    //   PILOT_PLANET_SCALE {root 4, deep 3}  rendered radius multiplier while piloting (here)
    //   PILOT_MIN_R_PER_L 320                floor on any body's rendered radius, in ship lengths (here, engine.setShipLength); L = refR / 12000 in ship.js,
    //                                        so L shrinks with the scale and world-u/s speeds read 1.5x faster in L terms vs {6,4}
    //   PILOT_CLEAR0 1.65 (+0.55 spread t)   orbit clearance of a child around its parent, x the parent's RENDERED radius (galaxy-layout.js). It must exceed
    //                                        LF_ON 1.6 (local-frame engage, ship.js) and sit outside ATM_R 1.4 (atmosphere top, ship.js) + the 1.45 R landing
    //                                        approach, otherwise a neighbour's approach sphere overlaps the parent's. The ratio constants are all in R units,
    //                                        so they do NOT change with the scale; only the absolute distances do. Proven for {6,4} and {4,3} by
    //                                        tests/node/pilot-clearance.test.mjs (min centre distance 1.34 x the radius sum) and tests/node/engine-layout.test.mjs.
    //   far relief 8 R -> 4 R, globe 3 R -> 2.6 R, patch 2.4 R -> 1.3 R   see updateFarRelief / ship-planet globeHi / REL_A.
    var PILOT_PLANET_SCALE = { root: 4, deep: 3 }, pilotBlend = 1;
    var shipLength = 0, PILOT_MIN_R_PER_L = 320;   // rev 20: min pilot rendered radius = 320 L for every body (engine.setShipLength)
    function pilotScaleOf(n) { return !n.parentNode ? 1 : (n.parentNode === root ? PILOT_PLANET_SCALE.root : PILOT_PLANET_SCALE.deep); }
    function pilotMul(n) { return 1 + (pilotScaleOf(n) - 1) * pilotBlend; }
    function renderedRadius(node, raw) {
        var r = uniformSizeFor(node, node.parentNode || node);
        if (!pilot || raw) return r;
        if (node._pF !== undefined && node.parentNode) return r + (node._pF - r) * pilotBlend;
        return r * pilotMul(node);
    }

    function makeBody(spec) {
        var sysR = spec.sysR;
        var sizeF = spec.sizeF || 1;
        var node = {
            id: spec.id, title: spec.title || spec.id, blurb: '', route: '',
            parentNode: spec.parentNode || null, depth: spec.depth || 1, kids: [],
            sysR: sysR, sizeF: sizeF, bodyR: sysR * BODY_F * sizeF,
            wx: spec.wx || 0, wy: spec.wy || 0,
            launch: '', downloads: [], links: [], tags: [], updated: '',
            sx: 0, sy: 0, sr: 0, alpha: 1, rev: 1,
            orbF: 0, homeA: 0, vibDepth: 0, vibF: 0, vibPh: 0,
            _proc: true
        };
        seedIdentity(node, mulberry32(hash32(node.id)));
        if (spec.biome === 'gas' || spec.biome === 'terra') node.biome = spec.biome;   // optional override, before the material reads it
        buildBodyObjects(node);
        node.anchor.position.set(node.wx, spec.y || 0, node.wy);
        // start at on-screen-truth size so the body is right before the
        // caller's first animation tick
        var r = renderedRadius(node);
        node.mesh.scale.setScalar(r);
        if (node.ringMesh) node.ringMesh.scale.setScalar(r);
        node.glowSprite.scale.setScalar(r * 2.2);
        return node;
    }

    // materials are per-node; sphere geometry + ring/glow textures are
    // pooled/shared and never touched. The ring geometry is per-node
    // (not pooled) so it is disposed too.
    function disposeBody(node) {
        if (!node || !node.anchor) return;
        scene.remove(node.anchor);
        if (node.mesh && node.mesh.material) node.mesh.material.dispose();
        if (node.atmoMat) node.atmoMat.dispose();
        if (node.ringMesh) {
            node.ringMesh.material.dispose();
            node.ringMesh.geometry.dispose();
        }
        if (node.glowSprite) node.glowSprite.material.dispose();
        node.anchor = null; node.mesh = null; node.atmoMat = null;
        node.ringMesh = null; node.glowSprite = null;
    }

    function setPilot(fn) {
        pilot = typeof fn === 'function' ? fn : null;
        pilotWarned = false;
        document.body.classList.toggle('is-piloting', !!pilot);
        if (labelsEl) labelsEl.style.display = pilot ? 'none' : '';
        if (pilot) {
            // drop any half-finished galaxy drag so it can't stick
            dragging = false; pointers = {}; yawV = 0; pitchV = 0;
            camBlend = null;
            document.body.classList.remove('is-grabbing');
        }
    }

    function focusNode(node, fromCamera) {
        if (!node) return;
        var real = byId[node.id] === node;
        var target = node;
        if (real) {
            // leaves have no system to frame — frame their parent, like applyRoute
            if (node !== root && !node.kids.length) target = node.parentNode;
            closeOverlay(false);
            var route = target === root ? '/' : target.route;
            if (location.hash !== '#' + route) {
                suppressHash = true;            // URL follows, hashchange must not re-run navigation
                location.hash = '#' + route;
            }
        }
        if (fromCamera && !reducedMotion) {
            camBlend = { pos: camera.position.clone(), quat: camera.quaternion.clone(), t: 0 };
        } else {
            camBlend = null;
        }
        if (target === focus) {
            // same focus, but a hand-off still needs the settle distance
            trans = null;
            camDist = distanceFor(target);
            updateCrumb();
            return;
        }
        focusTo(target, true);
    }

    function nearestSystem(x, y, z) {
        var best = null, bd = Infinity;
        for (var i = 0; i < drawOrder.length; i++) {
            var n = drawOrder[i];
            var dx = x - n.wx, dy = y, dz = z - n.wy;
            var d = Math.sqrt(dx * dx + dy * dy + dz * dz) / n.sysR;
            if (d < bd) { bd = d; best = n; }
        }
        return best;
    }

    function buildEngine() {
        return {
            THREE: THREE, scene: scene, camera: camera, renderer: renderer,
            get composer() { return composer; },
            vision: visionApi,
            get time() { return time; },
            get orbitTime() { return orbitTime; },
            get spinTime() { return spinTime; },
            get spinRateMul() { return 1 - 0.75 * ((pilot && pilotBlend > 0) ? pilotBlend : 0); },   // d(spinTime)/dt, matches computePositions
            root: root, byId: byId, drawOrder: drawOrder,
            renderedRadius: renderedRadius,
            pilotScale: pilotScaleOf,
            setShipLength: function (L) { shipLength = L > 0 ? +L : 0; },
            lensing: function (v) { bhLens = v < 0 ? 0 : (v > 1 ? 1 : +v); },
            blackHole: {
                pos: new THREE.Vector3(0, 0, 0),
                get coreR() { return bhCoreR * (1 + (BH_PILOT_SCALE - 1) * (pilot ? pilotBlend : 0)); },
                get diskR() { return (bhDiskR || bhCoreR * 3) * (1 + (BH_PILOT_SCALE - 1) * (pilot ? pilotBlend : 0)); }
            },
            setPilotBlend: function (t) { pilotBlend = t < 0 ? 0 : (t > 1 ? 1 : t); },
            nudgeBody: nudgeBody,
            makeBody: makeBody,
            disposeBody: disposeBody,
            setPilot: setPilot,
            setClock: function (fn) { clockFn = typeof fn === 'function' ? fn : null; },
            spinLag: function (v) { if (v !== undefined) spinLag = +v || 0; return spinLag; },      // harness (ship-subplanet-tests): the terrain spin lag a piloting session accrues (intended); read before a visit, write back after it to compare the galaxy view at an equal spin phase
            focusNode: focusNode,
            openOverlay: function (node) { openOverlay(node); },
            nearestSystem: nearestSystem,
            onEscape: function (fn) { escapeHandler = typeof fn === 'function' ? fn : null; },
            // ── perf rev 17 (js/ship-perf.js) ──
            // fn(stepMs, wallMs, dt) after every frameStep. stepMs = CPU time in frameStep (incl. render submit);
            // wallMs = true rAF interval (0 when driven by EMGOR_GALAXY.step). Returns an unsubscribe function.
            onFrame: function (fn) {
                if (typeof fn !== 'function') return function () {};
                frameCbs.push(fn);
                return function () { var i = frameCbs.indexOf(fn); if (i >= 0) frameCbs.splice(i, 1); };
            },
            // last-frame renderer + timing stats (whole frame: info is reset once per frameStep)
            get perf() { return perfStats; },
            // bloom on/off (off = plain renderer.render, the same path used when the addons fail to load) and its
            // working resolution as a fraction of the framebuffer (0.2..1)
            setBloom: function (enabled, scale) {
                bloomOn = !!enabled;
                if (typeof scale === 'number' && scale > 0) bloomScale = Math.max(0.2, Math.min(1, scale));
                applyBloomSize();
            },
            get bloom() { return { on: bloomOn, scale: bloomScale }; },
            // H03: measurement only. perfProbe(true) starts the GPU timer around composer.render() in every look (the governor still only acts landed) and wraps each
            // composer pass to record its draw calls / triangles; perfProbe(false) restores the passes. Returns the live probe object (null when off or no composer).
            perfProbe: function (on) {
                if (!on) { if (probe) probe.passes.forEach(function (p) { p.pass.render = p.orig; }); probe = null; return null; }
                if (probe || !composer) return probe;
                var inf = renderer.info; probe = { gpu: [], ext: false, passes: [] };
                composer.passes.forEach(function (ps) {
                    var rec = { name: (ps.constructor && ps.constructor.name) || 'pass', enabled: false, calls: 0, tris: 0, pass: ps, orig: ps.render }; probe.passes.push(rec);
                    ps.render = function () { var c0 = inf.render.calls, t0 = inf.render.triangles; rec.orig.apply(ps, arguments); rec.calls = inf.render.calls - c0; rec.tris = inf.render.triangles - t0; rec.enabled = ps.enabled; };
                });
                return probe;
            },
            get probeExt() { return gpuExt === null ? null : !!gpuExt; },
            get dynRes() { return dynRes; }, set dynRes(v) { dynRes = Math.max(0.5, Math.min(1, +v || 1)); resize(); },
            setLook: function (a, focus, night) { lookAmt = Math.max(0, Math.min(1, +a || 0)); lookStamp = performance.now(); if (focus > 0) lookFocus = focus; lookNight = Math.max(0, Math.min(1, +night || 0)); },
            get look() { return lookAmt; },
            // fraction (0..1) of the star sky + dust band that is drawn (draw range on the Points; stars are in random order)
            setStarFraction: function (f) {
                f = Math.max(0, Math.min(1, +f));
                if (starSky) starSky.geometry.setDrawRange(0, Math.floor(starN * f));
                if (starDust) starDust.geometry.setDrawRange(0, Math.floor(dustN * f));
            },
            // renderer pixel-ratio cap (min(devicePixelRatio, 2, cap))
            setPixelRatioCap: function (c) {
                c = Math.max(0.5, Math.min(2, +c || 2));
                if (c === dprCap) return;
                dprCap = c; resize();
            },
            get pixelRatio() { return DPR; }
        };
    }

    // lazy-load the ship after first paint. Desktop without pointer lock
    // or a narrow window skips it; coarse-pointer devices load it with touch controls (Q36).
    function loadShip() {
        try {
            var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
            if (!coarse && (!document.body.requestPointerLock || window.innerWidth < 900)) return;      // Q36: touch devices load the ship too (ship-touch.js overlay, low default quality tier)
            var go = function () {
                try {
                    import('./ship.js').then(function (mod) {
                        if (mod && typeof mod.default === 'function') mod.default(window.EMGOR_GALAXY.engine);
                    }).catch(function (err) {
                        if (window.console) console.warn('galaxy3d: ship unavailable', err);
                    });
                } catch (err) {
                    if (window.console) console.warn('galaxy3d: ship unavailable', err);
                }
            };
            if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 4000 });
            else setTimeout(go, 1500);
        } catch (err) {
            if (window.console) console.warn('galaxy3d: ship gate failed', err);
        }
    }

    // ─── boot ──────────────────────────────────────────────────
    function startIntro() {
        intro = { t: 0, seeded: false };
        var kids = root.kids;
        for (var i = 0; i < kids.length; i++) kids[i].rev = 0;
    }

    function setupScene() {
        var canvas = document.getElementById('galaxy');

        bgCanvas = document.createElement('canvas');
        bgCanvas.style.cssText = 'position:fixed;inset:0;z-index:0;pointer-events:none;display:block;';
        canvas.parentNode.insertBefore(bgCanvas, canvas);
        bgCtx = bgCanvas.getContext('2d');

        renderer = new THREE.WebGLRenderer({
            canvas: canvas, alpha: true, antialias: true,
            logarithmicDepthBuffer: true, powerPreference: 'high-performance'
        });
        renderer.setClearColor(0x000000, 0);
        // filmic tonemapping compresses highlights instead of clipping them
        // flat — this is a large part of why real-time PBR reads as
        // "realistic" instead of "cartoony/plasticky" at these light levels.
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        renderer.outputColorSpace = THREE.SRGBColorSpace;

        fxCanvas = document.createElement('canvas');
        fxCanvas.style.cssText = 'position:fixed;inset:0;z-index:2;pointer-events:none;display:block;';
        canvas.parentNode.insertBefore(fxCanvas, canvas.nextSibling);
        fxCtx = fxCanvas.getContext('2d');

        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 200000);

        // no scene lights: every planet is lit inside its own shader from
        // the one shared world-space LIGHT_DIR (stylized wrap diffuse, NMS
        // high-key), and the black hole is all Basic/emissive materials —
        // so real THREE lights would be dead weight here.

        RING_TEX = buildRingTexture();
        GLOW_TEX = buildGlowTexture();
        TUBE_GLOW_TEX = buildTubeGlowTexture();
        buildBlackHole();
        buildStarSky();
        setupPost();
    }

    // ─── bloom post chain — loaded lazily from three's addons via the
    // importmap in index.html. Everything renders fine without it (the
    // additive atmosphere shells + glow sprites carry the look), so a CDN
    // hiccup or an old browser without importmap support just means "no
    // bloom", never a black page: frameStep falls back to a plain
    // renderer.render whenever `composer` is null. ─────────────────────
    // ─── rev 23 vision pass: one fullscreen shader, skipped when every amplitude is 0 ───
    function visionActive() {
        return vis.blur > 0 || vis.chroma > 0 || vis.hue !== 0 || vis.wobble > 0 || vis.double > 0 ||
            vis.contrast !== 0 || vis.invert > 0 || vis.tintAmt > 0;
    }
    var VKEYS = ['blur', 'chroma', 'hue', 'wobble', 'double', 'contrast', 'invert', 'tintAmt', 'fov', 'timeScale'];
    var visionApi = {
        set: function (p) {
            if (!p || typeof p !== 'object') return;
            for (var i = 0; i < VKEYS.length; i++) {
                var k = VKEYS[i], v = p[k];
                if (typeof v === 'number' && isFinite(v)) vis[k] = v;
            }
            if (typeof p.tint === 'number') vis.tintAmt = p.tint;   // scalar tint = amount
            var t = p.tint;
            if (t && typeof t === 'object' && t.length >= 3) { vis.tint[0] = +t[0] || 0; vis.tint[1] = +t[1] || 0; vis.tint[2] = +t[2] || 0; }
            if (vis.timeScale < 0.2) vis.timeScale = 0.2; else if (vis.timeScale > 3) vis.timeScale = 3;
            syncVisionUniforms();
        },
        clear: function () {
            vis.blur = vis.chroma = vis.hue = vis.wobble = vis.double = vis.contrast = vis.invert = vis.tintAmt = vis.fov = 0;
            vis.timeScale = 1; vis.tint[0] = vis.tint[1] = vis.tint[2] = 0;
            syncVisionUniforms();
            if (visionPass) visionPass.enabled = false;
        },
        get params() { return vis; },
        get fov() { return vis.fov; }, set fov(v) { vis.fov = +v || 0; },
        get timeScale() { return vis.timeScale; }, set timeScale(v) { vis.timeScale = +v > 0 ? +v : 1; }
    };
    function syncVisionUniforms() {
        if (!visionPass) return;
        var u = visionPass.material.uniforms;
        u.uBlur.value = vis.blur; u.uChroma.value = vis.chroma; u.uHue.value = vis.hue;
        u.uWobble.value = vis.wobble; u.uDouble.value = vis.double; u.uContrast.value = vis.contrast;
        u.uInvert.value = vis.invert; u.uTintAmt.value = vis.tintAmt;
        u.uTint.value.set(vis.tint[0], vis.tint[1], vis.tint[2]);
        visionPass.enabled = visionActive();
    }
    function makeVisionPass(PassBase, FSQuad) {
        var pass = new PassBase();
        pass.material = new THREE.ShaderMaterial({
            uniforms: {
                tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) },
                uBlur: { value: 0 }, uChroma: { value: 0 }, uHue: { value: 0 }, uWobble: { value: 0 },
                uDouble: { value: 0 }, uContrast: { value: 0 }, uInvert: { value: 0 },
                uTint: { value: new THREE.Vector3() }, uTintAmt: { value: 0 }, uTime: { value: 0 }
            },
            vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position, 1.0); }',
            fragmentShader: [
                'uniform sampler2D tDiffuse; uniform vec2 uRes;',
                'uniform float uBlur, uChroma, uHue, uWobble, uDouble, uContrast, uInvert, uTintAmt, uTime;',
                'uniform vec3 uTint; varying vec2 vUv;',
                'vec4 tap(vec2 uv){ return texture2D(tDiffuse, uv); }',
                'void main(){',
                '  vec2 px = 1.0 / uRes; vec2 uv = vUv;',
                '  uv += uWobble * 0.012 * vec2(sin(uv.y * 14.0 + uTime * 1.7), cos(uv.x * 11.0 + uTime * 1.3));',
                '  float br = uBlur * 6.0;',
                '  vec4 c = tap(uv);',
                '  if (br > 0.0) {',
                '    c = c * 0.4 + 0.15 * (tap(uv + vec2(br, 0.0) * px) + tap(uv - vec2(br, 0.0) * px) + tap(uv + vec2(0.0, br) * px) + tap(uv - vec2(0.0, br) * px));',
                '  }',
                '  if (uChroma > 0.0) {',
                '    vec2 o = (uv - 0.5) * 0.0 + vec2(uChroma * 6.0, 0.0) * px;',
                '    c.r = tap(uv + o).r; c.b = tap(uv - o).b;',
                '  }',
                '  if (uDouble > 0.0) {',
                '    vec4 d = tap(uv + vec2(uDouble * 22.0, uDouble * 5.0 * sin(uTime * 0.8)) * px);',
                '    c = vec4(mix(c.rgb, d.rgb, 0.45), max(c.a, d.a * 0.45));',
                '  }',
                '  if (uHue != 0.0) {',
                '    float a = uHue * 6.2831853; float cs = cos(a), sn = sin(a);',
                '    mat3 m = mat3(0.299 + 0.701*cs + 0.168*sn, 0.299 - 0.299*cs - 0.328*sn, 0.299 - 0.3*cs + 1.25*sn,',
                '                  0.587 - 0.587*cs + 0.33*sn, 0.587 + 0.413*cs + 0.035*sn, 0.587 - 0.588*cs - 1.05*sn,',
                '                  0.114 - 0.114*cs - 0.497*sn, 0.114 - 0.114*cs + 0.292*sn, 0.114 + 0.886*cs - 0.203*sn);',
                '    c.rgb = m * c.rgb;',
                '  }',
                '  c.rgb = (c.rgb - 0.5) * (1.0 + uContrast) + 0.5;',
                '  c.rgb = mix(c.rgb, c.rgb * uTint * 2.0, uTintAmt);',
                '  c.rgb = mix(c.rgb, 1.0 - c.rgb, uInvert);',
                '  gl_FragColor = vec4(max(c.rgb, 0.0), c.a);',
                '}'
            ].join('\n'),
            depthTest: false, depthWrite: false, transparent: false
        });
        pass.fsQuad = new FSQuad(pass.material);
        pass.needsSwap = true;
        pass.render = function (r, writeBuffer, readBuffer) {
            var u = this.material.uniforms;
            u.tDiffuse.value = readBuffer.texture;
            u.uRes.value.set(readBuffer.width, readBuffer.height);
            r.setRenderTarget(this.renderToScreen ? null : writeBuffer);
            if (this.clear) r.clear();
            this.fsQuad.render(r);
        };
        pass.enabled = false;
        return pass;
    }

    function makeLookPass(PassBase, FSQuad) {
        var pass = new PassBase();
        pass.material = new THREE.ShaderMaterial({
            uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uAmt: { value: 0 }, uTime: { value: 0 }, uFar1: { value: 1e6 }, uFocus: { value: 100 }, uDbg: { value: 0 }, uBlur: { value: 0 } },
            vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position, 1.0); }',
            fragmentShader: [
                'uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform vec2 uRes; uniform float uAmt, uTime, uFar1, uFocus, uDbg, uBlur; varying vec2 vUv;',
                'float wOf(vec2 uv){ return pow(uFar1, texture2D(tDepth, uv).x) - 1.0; }',   // three's log depth: gl_FragDepth = log2(1 + w) / log2(far + 1)
                'float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
                'void main(){',
                '  vec2 px = 1.0 / uRes; vec2 uv = vUv; vec2 d = uv - vec2(0.5, 0.42);',
                // depth-aware DoF: only pixels beyond the focus distance (far ground, sky) blur, and near opaque taps never bleed into them
                '  float w0 = wOf(uv);',
                '  if (uDbg > 0.5) { gl_FragColor = vec4(w0, texture2D(tDepth, uv).x, 0.0, 1.0); return; }',
                '  float coc = smoothstep(uFocus, uFocus * 5.0, w0);',
                '  float rad = coc * uAmt * uBlur * 5.0 * (uRes.y / 900.0);',
                '  vec4 c = texture2D(tDiffuse, uv);',
                '  if (rad > 0.5) {',
                '    vec4 acc = c; float wsum = 1.0;',
                '    for (int i = 1; i < 9; i++) {',
                '      float fi = float(i); float a = fi * 2.399963; float r = sqrt(fi / 8.0) * rad;',
                '      vec2 tuv = uv + vec2(cos(a), sin(a)) * r / uRes;',
                '      float wt = step(w0 * 0.85, wOf(tuv));',
                '      acc += texture2D(tDiffuse, tuv) * wt; wsum += wt;',
                '    }',
                '    c = acc / wsum;',
                '  }',
                '  float vg = smoothstep(0.35, 0.95, length(d * vec2(1.0, 1.15)));',
                '  c.rgb *= 1.0 - 0.28 * vg * uAmt;',
                '  c.rgb += (h21(uv * uRes + fract(uTime) * 37.0) - 0.5) * 0.02 * uAmt;',
                '  c.rgb = max(c.rgb, vec3(0.012, 0.006, 0.03) * uAmt);',
                '  gl_FragColor = c;',
                '}'
            ].join('\n'),
            depthTest: false, depthWrite: false, transparent: false
        });
        pass.fsQuad = new FSQuad(pass.material);
        pass.needsSwap = true;
        pass.render = function (r, writeBuffer, readBuffer) {
            var u = this.material.uniforms;
            u.tDiffuse.value = readBuffer.texture;
            u.tDepth.value = lookDepth; u.uFar1.value = camera.far + 1; u.uFocus.value = lookFocus; u.uBlur.value = window.EMGOR_DOF === 0 ? 1e-4 : 1;   // Q63: far blur ON by default (window.EMGOR_DOF = 0 disables); depth-aware, far + sky only
            u.uRes.value.set(readBuffer.width, readBuffer.height);
            if (window.__dbgDepth) {      // debug: window.__dbgDepth = [fx, fy] -> window.__dbgDepthRes = { w (world dist), d (raw depth) } at that screen fraction
                var rt = new THREE.WebGLRenderTarget(readBuffer.width, readBuffer.height, { type: THREE.FloatType }), px = new Float32Array(4);
                u.uDbg.value = 1; r.setRenderTarget(rt); this.fsQuad.render(r);
                r.readRenderTargetPixels(rt, Math.floor(window.__dbgDepth[0] * rt.width), Math.floor(window.__dbgDepth[1] * rt.height), 1, 1, px);
                window.__dbgDepthRes = { w: px[0], d: px[1] }; u.uDbg.value = 0; rt.dispose(); window.__dbgDepth = null;
            }
            r.setRenderTarget(this.renderToScreen ? null : writeBuffer);
            if (this.clear) r.clear();
            this.fsQuad.render(r);
        };
        pass.enabled = false;
        return pass;
    }

    function setupPost() {
        Promise.all([
            import('three/addons/postprocessing/EffectComposer.js'),
            import('three/addons/postprocessing/RenderPass.js'),
            import('three/addons/postprocessing/UnrealBloomPass.js'),
            import('three/addons/postprocessing/OutputPass.js'),
            import('three/addons/postprocessing/Pass.js')
        ]).then(function (mods) {
            var c = new mods[0].EffectComposer(renderer);
            c.setPixelRatio(DPR);
            c.setSize(W, H);
            [c.renderTarget1, c.renderTarget2].forEach(function (t) { t.depthTexture = new THREE.DepthTexture(W * DPR, H * DPR); t.depthTexture.type = THREE.UnsignedIntType; });   // look rev 28: depth for the landed DoF
            var rp = new mods[1].RenderPass(scene, camera), rpRender = rp.render.bind(rp);
            rp.render = function (r, w, rb) { rpRender(r, w, rb); lookDepth = rb.depthTexture; };   // whichever target the scene landed in this frame
            c.addPass(rp);
            // threshold high enough that only atmosphere limbs, accent
            // speckle and the accretion disk's hot core cross it — the
            // bloom is a soft breath on the bright bits, not a smear.
            bloomPass = new mods[2].UnrealBloomPass(new THREE.Vector2(W, H), 0.48, 0.45, 0.82);
            // UnrealBloomPass's final additive composite hard-codes alpha
            // 1.0 in its blur shaders, which would turn the whole canvas
            // opaque and hide the DOM star/nebula backdrop layered beneath
            // the WebGL canvas. Rewire that one blend to custom blending:
            // rgb stays ONE/ONE additive (identical bloom), alpha becomes
            // ZERO/ONE — i.e. "add the light, keep the scene's own
            // coverage" — so the void stays see-through to the stars.
            bloomPass.blendMaterial.blending = THREE.CustomBlending;
            bloomPass.blendMaterial.blendEquation = THREE.AddEquation;
            bloomPass.blendMaterial.blendSrc = THREE.OneFactor;
            bloomPass.blendMaterial.blendDst = THREE.OneFactor;
            bloomPass.blendMaterial.blendSrcAlpha = THREE.ZeroFactor;
            bloomPass.blendMaterial.blendDstAlpha = THREE.OneFactor;
            c.addPass(bloomPass);
            visionPass = makeVisionPass(mods[4].Pass, mods[4].FullScreenQuad);
            c.addPass(visionPass);
            lookPass = makeLookPass(mods[4].Pass, mods[4].FullScreenQuad);
            c.addPass(lookPass);
            c.addPass(new mods[3].OutputPass());
            composer = c;
            applyBloomSize();
        }).catch(function (err) {
            composer = null;
            if (window.console) console.warn('galaxy3d: bloom addons unavailable, rendering direct', err);
        });
    }

    function boot() {
        labelsEl = document.getElementById('labels');
        crumbEl = document.getElementById('crumb');
        homeBtn = document.getElementById('homeBtn');
        var canvasEl = document.getElementById('galaxy');

        if (!canvasEl || !window.WebGLRenderingContext) {
            var fb = document.getElementById('fallback');
            if (fb) fb.hidden = false;
            return;
        }

        buildOverlay();
        warpEl = document.createElement('div');
        warpEl.className = 'warp';
        document.body.appendChild(warpEl);
        window.addEventListener('pageshow', function () { warpEl.classList.remove('is-on'); });

        setupScene();
        makeNebulaSprites();
        resize();
        window.addEventListener('resize', resize);

        loadData().then(function (data) {
            buildTree(data);
            drawOrder.forEach(buildBodyObjects);
            window.EMGOR_GALAXY.engine = buildEngine();
            // ?perf (or ?perf=0 to read only): start the quality manager on the bare engine so tiers + stats are
            // inspectable from the console as window.EMGOR_PERF. ship.js attaches fx / ps when it adopts the manager.
            if (/[?&]perf(=|&|$)/.test(location.search)) {
                import('./ship-perf.js').then(function (m) {
                    window.EMGOR_PERF = m.createQualityManager(window.EMGOR_GALAXY.engine, { auto: !/[?&]perf=0/.test(location.search) });
                    window.EMGOR_PERF.attach({ getPs: function () { return window.EMGOR_SHIP && window.EMGOR_SHIP.ps; } });
                }).catch(function (err) { if (window.console) console.warn('galaxy3d: ship-perf unavailable', err); });
            }

            focus = root;
            camDist = distanceFor(root);
            setupInput();
            window.addEventListener('hashchange', onHashChange);

            var hash = location.hash.replace(/^#/, '');
            var deepLinked = hash && hash !== '/' && byRoute[hash];
            if (deepLinked) {
                applyRoute(hash, false);
            } else if (!reducedMotion && !sessionStorage.getItem('emgor-bigbang')) {
                sessionStorage.setItem('emgor-bigbang', '1');
                startIntro();
            }
            updateCrumb();
            requestAnimationFrame(tick);
            document.body.classList.add('galaxy-ready');
            loadShip();
        }).catch(function (err) {
            var fb = document.getElementById('fallback');
            if (fb) fb.hidden = false;
            if (window.console) console.error('galaxy3d: failed to load data', err);
        });
    }

    // ─── debug/inspection hook ─────────────────────────────────
    window.EMGOR_GALAXY = {
        nudge: function (s) { if (!reducedMotion) time += +s || 0; },
        setOrbit: function (y, p) {
            if (typeof y === 'number') yaw = wrapAngle(y);
            if (typeof p === 'number') pitch = wrapAngle(p);
            yawV = 0; pitchV = 0;
        },
        get state() {
            return {
                focus: focus && focus.id, kids: focus && focus.kids.length,
                cam: { x: focus && focus.wx, z: focus && focus.wy, dist: camDist, yaw: yaw, pitch: pitch },
                cameraPos: camera && { x: camera.position.x, y: camera.position.y, z: camera.position.z },
                intro: !!intro, trans: !!trans, frame: frame,
                overlay: overlayNode && overlayNode.id,
                bodyCount: drawOrder.length
            };
        },
        // manually advance one frame (camera + positions + render) without
        // waiting on requestAnimationFrame — useful when a tab is
        // backgrounded/throttled (e.g. headless automation) and rAF stalls.
        step: function (dt) { frameStep(+dt || 0.05); },
        // probe hook: true world position + orbital angle (relative to its
        // own parent, screen-projection-independent) for a given node id —
        // used by the automated jitter check (angle must advance
        // monotonically, never reverse sign frame to frame).
        nodePos: function (id) {
            var n = byId[id];
            if (!n) return null;
            var p = n.parentNode;
            return {
                wx: n.wx, wy: n.wy,
                angle: Math.atan2(n.wy - p.wy, n.wx - p.wx),
                r: Math.hypot(n.wx - p.wx, n.wy - p.wy),
                sx: n.sx, sy: n.sy, sr: n.sr, behind: n.behind
            };
        },
        listChildren: function (id) {
            var n = id ? byId[id] : root;
            return n ? n.kids.map(function (k) { return k.id; }) : [];
        },
        // probe hook: the black hole's TRUE on-screen pixel radius, i.e.
        // bhCoreR with the distance-based depth-cue fade/scale already
        // applied (blackHole.scale) and projected through the real camera —
        // the only number that answers "does it look bigger," since the
        // fade in updateBlackHoleFade() can silently undercut a bigger
        // bhCoreR.
        bhVisibleRadiusPx: function () {
            if (!blackHole || !camera || !bhCoreR) return null;
            var trueR = bhCoreR * blackHole.scale.x;
            var d = camera.position.length();
            return (trueR / Math.max(1e-3, d * Math.tan(fovRad / 2))) * (H / 2);
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
