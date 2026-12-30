// GOR BRAWL engine: fixed 60 Hz deterministic sim, CPU bots, input (keyboard+gamepad), WebGL2 sprite batcher
// with Canvas2D fallback, camera + scene drawing, and the game loop glue. The sim has no DOM / canvas access.
// Determinism: only + - * / sqrt, own sin/cos table, seeded RNG, state snapped to 1/256 px each step.
import { FIGHTERS, FIGHTER_IDS, AUTO } from './smash-fighters.js';
import { STAGES, createStageVisual, hazardState, terrainStage } from './smash-stages.js';
import { buildAtlas } from './smash-sprites.js';
import { sinD, cosD, segSeg2, hurtCaps, hitCapsuleWorld, launchArc, launchDir as launchDirG } from './smash-geom.js';
import { PHYS, setPreset, physOf, locoStep, groundVx, airVx, fall, knockback, hitlagOf, hitstunOf, launchSpeed, diBend, dirOf as dirOfP } from './smash-phys.js';
import './smash-moves.js';      // upgrades FIGHTERS in place: physics contract + the full data-driven move table
import { botInput as botInputImpl, BOT_TIERS as BOT_TIERS_IMPL } from './smash-bot.js';

export const sfx = { play() {}, hook: null }; // smash.html wires sfx.hook(name) -> ship-audio (guarded)
const play = (n, p) => { try { if (sfx.hook) sfx.hook(n, p); sfx.play(n, p); } catch (e) { /* audio is optional */ } };

// ---- input bits ----------------------------------------------------------------------------------
export const B = { L: 1, R: 2, U: 4, D: 8, A: 16, K: 32, S: 64, G: 128, J: 256, CL: 512, CR: 1024, CU: 2048, CD: 4096 };      // C* = right stick / smash keys (bits >= 512 are new; older senders never set them)
const FIX = 256, snap = (v) => Math.round(v * FIX) / FIX;
const sgn = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---- deterministic math: sin / cos table + capsule tests live in smash-geom.js (shared with the bot)
export { sinD, cosD };
export function hitPitch(d) { return d >= 20 ? 0.6 : d <= 2 ? 1.5 : 1.5 - (d - 2) * 0.05; }
function wscale(w) { const x = 100 / w - 1; return 1 + 0.8 * x - 0.08 * x * x + 0.032 * x * x * x; } // (100/w)^0.8
function mulberry(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- the ring: terrain stage rebuilt to the stage contract, sized like the stand-alone stages (smash-stages.js: deck 300-400 px = 7.3-9.8 fighter heights): main platform 11 H = 9.7 fighter heights (396 px), two soft platforms at 2.2 H, blast +-9.5 H / 7.5 H up / 4.7 H down (342 / 270 / 170 px), so the camera frames fighters the same on every stage ----
export function ringStage(samples, id) {
  const base = terrainStage(samples, id), H = PHYS.H, half = 5.5 * H, fw = 3 * H, fx = half * 0.5, fy = -2.2 * H, k = half / 180;
  const floats = [{ x0: -fx - fw / 2, x1: -fx + fw / 2, y: fy }, { x0: fx - fw / 2, x1: fx + fw / 2, y: fy }];
  return Object.assign({}, base, {
    half, solids: [{ x0: -half, x1: half, y0: 0, y1: 70 }], thin: floats, floats: floats.length,
    blast: { l: -9.5 * H, r: 9.5 * H, t: -7.5 * H, b: 4.7 * H },
    spawns: [-110, -40, 40, 110].map((x) => ({ x: x * k * 0.9, y: -3 * H })), start: [-90, 90, -30, 30].map((x) => ({ x: x * k * 0.9, y: 0 })),
  });
}

// ---- the match sim -----------------------------------------------------------------------------
const STOCKS = 3, TIME = 14400;
// stateless hash random (same on host / guest, no stored rng state)
function rndAt(S, k) { let h = (Math.imul(S.frame, 374761393) + Math.imul(k | 0, 668265263) + Math.imul(S.seed | 0, 362437)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; }
const GROUND_STATES = { idle: 1, run: 1, crouch: 1 };

function mkFighter(i, slot, stage, stocks) {
  const def = slot.def || FIGHTERS[slot.fid];      // slot.def: a runtime fighter def (pokemans-fighter.js); fid stays the sprite atlas key
  return {
    i, fid: slot.fid, def, ctrl: slot.ctrl || 'cpu', level: slot.level || 6, tier: slot.tier || 0,
    x: stage.start[i].x, y: stage.start[i].y, px: stage.start[i].x, py: stage.start[i].y, vx: 0, vy: 0, face: i & 1 ? -1 : 1, grounded: true, landed: false,
    state: 'idle', st: 0, animT: 0, pct: 0, stocks: slot.stocks || stocks || STOCKS, hitlag: 0, pend: null, hitstun: 0, tumble: false, inv: 0, armorNow: 0,
    sh: 180, jumps: def.jumps, upUsed: false, flutterT: 0, jumpT: 99, ff: false, move: null, mf: 0, hitSet: 0, hbMove: null, hbT: 0, moveAir: false,
    bufA: 0, bufB: 0, bufG: 0, bufJ: 0, inp: 0, prev: 0, cd: {}, reflectT: 0, hold: -1, heldBy: -1, holdT: 0, ledge: -1, ledgeT: 0, ledgeLock: 0, dropT: 0,
    eggT: 0, stunT: 0, lag: 0, deadT: 0, respT: 0, dashx: 0, dashy: 0, res: def.res0 || 0, resT: 0, kos: 0, dealt: 0, taken: 0, eggShield: 1, rollDir: 1, dashT: 0,
    dmgMult: 1, stK: '', stT: 0, bot: null, flash: 0, koDir: 0, hurtMul: def.hurtMul || 1,
    fx: 0, fy: 0, fz: 0, copy: '', copyT: 0, absorbT: 0, final: 0, meter: 0, sleepT: 0,
    adUsed: 0, helpless: 0, turnTo: 0, chgT: 0, chgMul: 1, chgBit: 0, bufS: 0, bufC: 0, cBits: 0, dAgeX: 99, dAgeU: 99, dAgeD: 99, sst: 0, downT: 0, gAtk: 0, kdx: 0, kdy: 0, pumT: 0, rollT: 0, lastLag: 0,
  };
}

export function createMatch(cfg) {
  cfg = cfg || {};      // cfg.gravity / cfg.wind / any planet or weather force is IGNORED on purpose: the ring has its own constant gravity (smash-phys.js)
  const stage = cfg.stageDef || STAGES[cfg.stage || 'plateau']; // stageDef: runtime stage (terrain fights)
  const slots = (cfg.players || [{ fid: 'pilot', ctrl: 'p1' }, { fid: 'swift', ctrl: 'cpu' }]).filter((p) => p.ctrl !== 'off').slice(0, 4);
  const S = {
    stage, frame: 0, phase: 'count', count: PHYS.count, time: cfg.time || TIME, endT: 0, rng: mulberry((cfg.seed | 0) || 1234),
    fighters: slots.map((p, i) => mkFighter(i, p, stage, cfg.stocks)), projs: [], blocks: [], events: [], solids: stage.solids.slice(), nid: 1, result: null,
    ledgeOcc: [-1, -1], seed: (cfg.seed | 0) || 1234, cine: 0, cineWho: -1,
    thin: stage.thin.map((t) => ({ x0: t.x0, x1: t.x1, y: t.y })),
  };
  S.ledges = [];
  stage.solids.forEach((s, k) => { S.ledges.push({ x: s.x0, y: s.y0, side: -1 }, { x: s.x1, y: s.y0, side: 1 }); });
  S.ledgeOcc = S.ledges.map(() => -1);
  S.fighters.forEach((f) => { if (f.ctrl === 'cpu') f.bot = { rng: mulberry(9000 + f.i * 77 + (cfg.seed | 0)), next: 0, tap: 0, hold: 0, shT: 0, lastB: 0, lvl: f.level, turn: 0, tier: f.tier || Math.max(1, Math.min(9, f.level || 6)) }; });
  // services used by the data tables
  S.sfx = (n, p) => S.events.push(p == null ? { t: 'sfx', n } : { t: 'sfx', n, p });
  S.countProj = (f, kind) => S.projs.reduce((a, p) => a + (p.owner === f.i && p.kind === kind ? 1 : 0), 0);
  S.towardCenter = (f) => (f.x > 0 ? -1 : 1);
  S.rnd = (k) => rndAt(S, k);
  S.hook = (f) => hookAnchor(S, f);
  S.suck = (f, reach) => suckTarget(S, f, reach);
  S.spit = (f, v) => spitFighter(S, f, v);
  S.proj = (f, o) => {
    const p = Object.assign({ id: S.nid++, owner: f.i, hits: 1, bounce: 0, g: 0, flinch: true, hitSet: 0, age: 0, radial: false }, o);
    p.x = f.x + f.face * o.ox; p.y = f.y + o.oy; p.vx = f.face * o.vx; p.vy = o.vy; p.face = f.face;
    if (o.kind === 'egg') { if (f.inp & 4) p.vy -= 0.9; if (f.inp & 8) p.vy += 0.9; }
    S.projs.push(p);
  };
  S.placeBlock = (f, kind) => placeBlock(S, f, kind);
  S.mineBlock = (f) => mineBlock(S, f);
  S.step = (inputs) => stepMatch(S, inputs);
  S.snapshot = () => JSON.stringify({ f: S.frame, ph: S.phase, t: S.time, fs: S.fighters.map((f) => [f.x, f.y, f.vx, f.vy, f.pct, f.stocks, f.state, f.st]), p: S.projs.length, b: S.blocks.length });
  S.hash = () => {
    let h = 2166136261; const mix = (v) => { h ^= (v * 256) | 0; h = Math.imul(h, 16777619); };
    S.fighters.forEach((f) => { mix(f.x); mix(f.y); mix(f.vx); mix(f.vy); mix(f.pct); mix(f.stocks); mix(f.sh); mix(f.st); mix(f.fx); mix(f.meter); mix(f.final); });
    S.projs.forEach((p) => { mix(p.x); mix(p.y); }); mix(S.frame); return h >>> 0;
  };
  return S;
}

// ---- blocks ---------------------------------------------------------------------------------
function overlapFighter(S, r) {
  for (const o of S.fighters) { if (o.state === 'dead' || o.state === 'out') continue; if (o.x + 7 > r.x0 && o.x - 7 < r.x1 && o.y > r.y0 && o.y - 36 < r.y1) return true; }
  return false;
}
function placeBlock(S, f, kind) {
  const cx = f.x + f.face * 24, r = { kind, x0: cx - 16, x1: cx + 16, y0: f.y - 32, y1: f.y, life: 180, fuse: 90, owner: f.i, id: S.nid++ };
  if (overlapFighter(S, r)) { S.sfx('deny'); return; }
  if (kind === 'block') { const mine = S.blocks.filter((b) => b.kind === 'block' && b.owner === f.i); if (mine.length >= 3) S.blocks.splice(S.blocks.indexOf(mine[0]), 1); }
  S.blocks.push(r); S.sfx('place'); S.events.push({ t: 'puff', x: cx, y: f.y - 16 });
}
function mineBlock(S, f) {
  const x0 = f.x + (f.face > 0 ? 6 : -34), x1 = x0 + 28;
  for (let i = 0; i < S.blocks.length; i++) { const b = S.blocks[i]; if (b.x1 > x0 && b.x0 < x1 && b.y1 > f.y - 36 && b.y0 < f.y) { S.blocks.splice(i, 1); f.res = Math.min(12, f.res + 1); S.sfx('mine'); S.events.push({ t: 'puff', x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }); return; } }
}

// ---- hurt / hit shapes ----------------------------------------------------------------------
const _hc = [];

function supportAt(S, f) {
  for (const s of S.solids) if (Math.abs(f.y - s.y0) < 0.02 && f.x + 5 > s.x0 && f.x - 5 < s.x1) return 1;
  if (!f.dropT) for (const t of S.thin) if (Math.abs(f.y - t.y) < 0.02 && f.x > t.x0 - 3 && f.x < t.x1 + 3) return 2;
  return 0;
}

function moveFighter(S, f) {
  f.landed = false;
  f.x += f.vx;
  for (const s of S.solids) {
    if (f.x + 7 > s.x0 && f.x - 7 < s.x1 && f.y > s.y0 + 0.5 && f.y - 34 < s.y1) {
      if (f.x < (s.x0 + s.x1) / 2) f.x = s.x0 - 7; else f.x = s.x1 + 7;
      if (f.state === 'hit' && f.tumble && Math.abs(f.vx) > 1.2) {      // wall: tech if shield was pressed in the last 12 f, else bounce off
        if (f.bufS > 0) { f.state = 'tech'; f.st = 0; f.inv = Math.max(f.inv, 16); f.vx = 0; f.vy = 0; f.tumble = false; f.hitstun = 0; f.bufS = 0; S.sfx('tech'); }
        else { f.vx = -f.vx * 0.5; S.events.push({ t: 'puff', x: f.x, y: f.y - 20 }); }
      } else f.vx = 0;
    }
  }
  const py = f.y; f.y += f.vy;
  if (f.vy >= 0) {
    for (const s of S.solids) if (f.x + 5 > s.x0 && f.x - 5 < s.x1 && py <= s.y0 + 0.02 && f.y >= s.y0) { f.y = s.y0; f.vy = 0; f.landed = true; }
    if (!f.landed && !f.dropT) for (const t of S.thin) if (py <= t.y + 0.02 && f.y >= t.y && f.x > t.x0 - 3 && f.x < t.x1 + 3) { f.y = t.y; f.vy = 0; f.landed = true; }
  } else {
    for (const s of S.solids) if (f.x + 6 > s.x0 && f.x - 6 < s.x1 && py - 34 >= s.y1 - 0.02 && f.y - 34 < s.y1) { f.y = s.y1 + 34; f.vy = f.state === 'hit' ? -f.vy * 0.4 : 0; }
  }
  if (f.dropT > 0) f.dropT--;
  const was = f.grounded;
  f.grounded = f.vy >= 0 && (f.landed || (was && supportAt(S, f) > 0));
  if (f.grounded) f.vy = 0;
  f.x = snap(f.x); f.y = snap(f.y); f.vx = snap(f.vx); f.vy = snap(f.vy);
}

// ---- fighter logic --------------------------------------------------------------------------
const dirOf = (f) => (f.inp & 2 ? 1 : 0) - (f.inp & 1 ? 1 : 0);
const vJump = (f, apex) => Math.sqrt(2 * physOf(f.def).g * apex);
function gravity(f, mult) { fall(f, physOf(f.def), mult); }
function airControl(f, mult) { airVx(f, physOf(f.def), dirOf(f), mult); }

function readInput(f, inp) {
  f.inp = inp; const ed = inp & ~f.prev; f.prev = inp; f.ed = ed;
  f.bufA = ed & B.A ? PHYS.buffer : f.bufA > 0 ? f.bufA - 1 : 0;
  f.bufB = ed & B.K ? PHYS.buffer : f.bufB > 0 ? f.bufB - 1 : 0;
  f.bufG = ed & B.G ? PHYS.buffer : f.bufG > 0 ? f.bufG - 1 : 0;
  f.bufJ = ed & (B.U | B.J) ? PHYS.buffer : f.bufJ > 0 ? f.bufJ - 1 : 0;
  f.bufS = ed & B.S ? 12 : f.bufS > 0 ? f.bufS - 1 : 0;                                          // tech window
  const ce = ed & (B.CL | B.CR | B.CU | B.CD);
  if (ce) { f.bufC = PHYS.buffer; f.cBits = ce >> 9; } else if (f.bufC > 0) f.bufC--;           // c-stick / smash key: bits L R U D shifted down
  f.dAgeX = ed & (B.L | B.R) ? 0 : f.dAgeX < 99 ? f.dAgeX + 1 : 99;                             // frames since the last direction press (flick = smash)
  f.dAgeU = ed & B.U ? 0 : f.dAgeU < 99 ? f.dAgeU + 1 : 99;
  f.dAgeD = ed & B.D ? 0 : f.dAgeD < 99 ? f.dAgeD + 1 : 99;
}

function startMove(S, f, m) {
  f.move = m; f.mf = 0; f.hitSet = 0; f.state = 'attack'; f.moveAir = !f.grounded; f.bufA = 0; f.bufB = 0; f.bufC = 0; f.hbMove = null; f.chgT = 0; f.chgMul = 1; f.lastLag = 0;
  if (f.grounded && !m.dash && !m.slide) f.vx *= 0.5;
}
function endMove(S, f) { f.move = null; f.hbMove = null; f.chgMul = 1; f.chgT = 0; f.state = f.grounded ? 'idle' : 'air'; f.st = 0; }

// A / c-stick -> move. c-stick bits (or a direction flick within 5 frames of the A press) make a smash; a held direction is a tilt.
function chooseA(f) {
  const mv = f.def.moves, cs = f.bufC > 0 ? f.cBits : 0;
  let d = dirOf(f), up = f.inp & 4, dn = f.inp & 8;
  if (cs) { d = (cs & 2 ? 1 : 0) - (cs & 1 ? 1 : 0); up = cs & 4; dn = cs & 8; f.chgBit = cs << 9; f.bufC = 0; } else f.chgBit = B.A;
  if (!f.grounded) {
    if (up) return mv.uair; if (dn) return mv.dair;
    if (d && d === f.face) return mv.fair; if (d) return mv.bair; return mv.nair;
  }
  const smash = cs || (d && f.dAgeX <= 5) || (dn && f.dAgeD <= 5);      // no up-flick: U is also a jump key, so up smash = c-stick up, U+A together = up tilt
  if (d) {
    f.face = d;
    if (!cs && !smash && f.state === 'run' && f.dAgeX >= 15) return mv.dashatk;      // flick (<=5 f) = smash, short hold (6..14 f) = tilt, running (15+ f) = dash attack
    return smash ? mv.fsmash : mv.ftilt;
  }
  if (up) return cs ? mv.usmash : mv.utilt;
  if (dn) return smash ? mv.dsmash : mv.dtilt;
  return mv.jab1;
}
function chooseB(f) {
  const mv = f.def.moves, d = dirOf(f), air = !f.grounded;
  let key = 'bN';
  if (f.inp & 4) key = 'bU'; else if (f.inp & 8) key = 'bD'; else if (d) { key = 'bF'; f.face = d; }
  if (key === 'bN' && f.copy && FIGHTERS[f.copy]) return FIGHTERS[f.copy].moves.bN;
  return (air && mv[key + 'Air']) || mv[key] || mv.bN;
}

function enterAir(S, f) { f.state = 'air'; f.st = 0; f.ff = false; }

// ground / air movement is the pure locoStep (smash-phys.js); this serves the requests it returns
function loco(S, f) {
  const P = physOf(f.def), st = f.state;
  if (st === 'idle' || st === 'run' || st === 'crouch' || st === 'turn') {
    if (f.sh < 180) f.sh = Math.min(180, f.sh + 0.35);
    if (f.final && f.bufB > 0 && f.inp & B.S) { startFinal(S, f); return; }
  } else if (st === 'air') {
    if (f.ledgeLock === 0 && f.vy >= 0 && !f.helpless && tryLedge(S, f)) return;
    if (f.final && f.bufB > 0 && f.inp & B.S) { startFinal(S, f); return; }
    if (f.flutterT > 0 && f.flutterT > 33) f.armorNow = 1;
  }
  const code = locoStep(f, P, locoEnv(S, f));
  switch (code) {
    case 'A': startMove(S, f, chooseA(f)); break;
    case 'B': startMove(S, f, chooseB(f)); break;
    case 'G': f.state = 'grab'; f.st = 0; f.bufG = 0; break;
    case 'S': f.state = 'shield'; f.st = 0; f.eggUsed = 0; f.sst = 0; break;
    case 'DROP': f.dropT = 12; f.grounded = false; f.y += 1; f.vy = 0.5; enterAir(S, f); break;
    case 'JUMP': S.sfx('jump'); break;
    case 'DJ': S.events.push({ t: 'puff', x: f.x, y: f.y }); S.sfx('jump'); break;
    case 'AD': S.sfx('roll'); break;
    case 'FF': S.events.push({ t: 'puff', x: f.x, y: f.y - 18 }); S.sfx('boost', 1.6); break;
    case 'LAND': break;
  }
}
const _env = { thin: false };
function locoEnv(S, f) { _env.thin = supportAt(S, f) === 2; return _env; }

function stepFighter(S, f) {
  f.px = f.x; f.py = f.y; f.armorNow = 0; f.hbMove = null; f.animT++;
  if (f.inv > 0) f.inv--; if (f.reflectT > 0) f.reflectT--; if (f.ledgeLock > 0) f.ledgeLock--;
  for (const k in f.cd) if (f.cd[k] > 0) f.cd[k]--;
  if (f.stT > 0 && --f.stT === 0) f.stK = '';
  if (f.absorbT > 0) f.absorbT--; if (f.copyT > 0 && --f.copyT === 0) f.copy = '';
  if (f.state !== 'attack' && f.hurtMul !== (f.def.hurtMul || 1)) f.hurtMul = f.def.hurtMul || 1;
  if (f.def.res0 && ++f.resT >= 240) { f.resT = 0; if (f.res < 12) f.res++; }
  const st = f.state; f.st++;
  const play_ = S.phase === 'play';
  if (!play_) { f.inp = 0; f.bufA = f.bufB = f.bufG = f.bufJ = 0; }
  switch (st) {
    case 'idle': case 'run': case 'crouch': case 'turn': case 'squat': case 'land': case 'air': case 'airdodge': loco(S, f); break;
    case 'down': updateDown(S, f); break;
    case 'tech': {
      if (f.grounded) f.vx *= 0.8; else gravity(f);
      if (f.st >= 18) { f.state = f.grounded ? 'idle' : 'air'; f.st = 0; }
      break;
    }
    case 'attack':
      // an up special (noGrav move) grabs the ledge on the way down, like the air state does: recoveries must be able to finish on the ledge
      if (f.upUsed && f.vy >= 0 && f.ledgeLock === 0 && !f.grounded && f.mf > 8 && f.move && f.move.noGrav && tryLedge(S, f)) { f.move = null; f.hbMove = null; f.chgMul = 1; f.chgT = 0; break; }
      updateAttack(S, f); break;
    case 'hit': {
      if (f.grounded) { f.vx = f.vx > 0.2 ? f.vx - PHYS.traction * 1.5 : f.vx < -0.2 ? f.vx + PHYS.traction * 1.5 : 0; }
      else {
        if (f.vx > 0) f.vx = Math.max(0, f.vx - f.kdx); else if (f.vx < 0) f.vx = Math.min(0, f.vx + f.kdx);         // knockback speed bleeds off along the launch vector
        if (f.vy < 0) f.vy = Math.min(0, f.vy + f.kdy);
        gravity(f);
      }
      if (--f.hitstun <= 0) { f.tumble = false; f.helpless = 0; f.state = f.grounded ? 'idle' : 'air'; f.st = 0; f.ff = false; }
      break;
    }
    case 'shield': {
      if (f.final && f.bufB > 0 && f.inp & B.S) { startFinal(S, f); break; }
      if (f.sst > 0) { f.sst--; f.vx *= 0.6; break; }                      // shieldstun: locked in the bubble
      if (!(f.inp & B.S)) { f.state = 'idle'; f.st = 0; break; }
      f.sh -= 0.55; f.vx *= 0.6;
      if (f.sh <= 0) { shieldBreak(S, f); break; }
      if (f.fid === 'hopper') { f.sh = Math.max(f.sh + 0.55, 30); if (f.st > 120) { f.state = 'idle'; f.st = 0; f.lag = 0; f.cd.egg = Math.max(f.cd.egg || 0, 40); break; } } // egg shield: never breaks, 2 s
      if (f.bufG > 0 || f.bufA > 0) { f.state = 'grab'; f.st = 0; f.bufG = f.bufA = 0; break; }
      if (f.bufJ > 0) { f.state = 'squat'; f.st = 0; f.bufJ = 0; break; }
      if (f.ed & (B.L | B.R)) { f.rollDir = f.ed & B.R ? 1 : -1; f.state = 'roll'; f.st = 0; S.sfx('roll'); break; }
      if (f.ed & B.D) { f.state = 'dodge'; f.st = 0; break; }
      if (!f.grounded) enterAir(S, f);
      break;
    }
    case 'roll': { // intangible 4..19, 28 frames total
      f.vx = f.st < 22 ? f.rollDir * 2.6 : f.vx * 0.6; if (f.st >= 4 && f.st <= 19) f.inv = Math.max(f.inv, 2);
      if (f.st >= 28) { f.state = 'idle'; f.st = 0; } if (!f.grounded) enterAir(S, f); break; }
    case 'dodge': { // spot dodge: intangible 2..16, 24 frames total
      f.vx *= 0.7; if (f.st >= 2 && f.st <= 16) f.inv = Math.max(f.inv, 2);
      if (f.st >= 24) { f.state = 'idle'; f.st = 0; } break; }
    case 'grab': {
      f.vx *= 0.6; const gm = f.def.moves.grab, gd = gm.grab;
      if (f.st >= gd.s && f.st <= gd.e) { const v = tryGrab(S, f, gd.reach); if (v) break; }
      if (f.st >= gm.dur) { f.state = 'idle'; f.st = 0; }
      break;
    }
    case 'grabHold': {
      const v = S.fighters[f.hold]; if (!v || v.state !== 'held') { f.hold = -1; f.state = 'idle'; f.st = 0; break; }
      if (f.def.carry) { const cd = dirOf(f); f.vx = cd ? cd * f.def.run * 0.6 : f.vx * 0.5; if (cd) f.face = cd; } else f.vx *= 0.6;
      v.x = f.x + f.face * 14; v.y = f.y; v.vx = 0; v.vy = 0;
      f.holdT--;
      let th = null;
      if (f.pumT > 0) f.pumT--;
      if (f.bufA > 0 && !(f.inp & 15) && f.pumT === 0) { const pd = f.def.moves.pummel.pummel; f.bufA = 0; f.pumT = 8; v.pct += pd.dmg; f.dealt += pd.dmg; S.events.push({ t: 'hit', x: v.x, y: v.y - 22, dmg: pd.dmg, kb: 0, dir: f.face, who: v.i, by: f.i, lag: pd.lag }); S.sfx('hit_light', 0.6); f.hitlag = pd.lag; v.hitlag = pd.lag; }
      const d = dirOf(f);
      const T = f.def.throws;
      if (f.ed & (B.L | B.R | B.U | B.D | B.A) && !(f.pumT > 0 && f.ed === B.A)) {
        if (f.bufA > 0 && !(f.inp & 15)) { /* pummel handled above */ }
        else if (f.inp & 4) th = T.u; else if (f.inp & 8) th = T.d; else if (d && d !== f.face) th = T.b; else if (d) th = T.f;
      }
      if (th) { v.state = 'idle'; v.heldBy = -1; v.inv = 0; f.hold = -1; releaseHeld(v); hitFighter(S, f, v, th, f.face); f.state = 'idle'; f.st = 0; f.lag = 0; break; }      // v.inv = 0: the hold keeps the victim at inv >= 2, which made every throw a no-damage miss
      if (f.holdT <= 0) { v.state = 'air'; v.heldBy = -1; v.inv = 20; f.hold = -1; f.state = 'idle'; f.st = 0; }
      break;
    }
    case 'held': { f.inv = Math.max(f.inv, 2); const hd = f.heldBy >= 0 ? S.fighters[f.heldBy] : null; if (hd && f.ed & (B.L | B.R | B.U | B.D | B.A | B.K | B.J)) hd.holdT -= 3;      // struggle
      if (!hd || hd.hold !== f.i) { f.state = 'air'; f.heldBy = -1; f.inv = 20; f.st = 0; } break; }      // failsafe: holder no longer holds us
    case 'egg': {
      f.vx = 0; if (!f.grounded) gravity(f);
      if (f.ed & (B.A | B.K | B.L | B.R | B.U | B.D)) f.eggT -= 2;
      if (--f.eggT <= 0) { f.pct += 3; f.state = 'air'; f.vy = -3; f.vx = -f.face * 1; f.inv = 10; S.sfx('hit_light'); S.events.push({ t: 'puff', x: f.x, y: f.y - 14 }); }
      break;
    }
    case 'sleep': {
      f.vx = 0; if (!f.grounded) gravity(f);
      if (f.ed & (B.A | B.K | B.L | B.R | B.U | B.D | B.J)) f.sleepT -= 1;
      if (--f.sleepT <= 0) { f.state = f.grounded ? 'idle' : 'air'; f.st = 0; S.events.push({ t: 'puff', x: f.x, y: f.y - 30 }); }
      break;
    }
    case 'stun': { f.vx *= 0.8; if (!f.grounded) gravity(f); if (--f.stunT <= 0) { f.state = 'idle'; f.st = 0; f.sh = 60; } break; }
    case 'ledge': {
      const L = S.ledges[f.ledge]; f.vx = 0; f.vy = 0; f.ledgeT++;
      f.x = L.x + L.side * 6; f.y = L.y + 36; f.face = -L.side; f.upUsed = false; f.jumps = f.def.jumps;
      if (f.ledgeT < 30) f.inv = Math.max(f.inv, 2);
      const toward = dirOf(f) === -L.side, away = dirOf(f) === L.side, P = physOf(f.def);
      if (f.ledgeT > 6) {
        if (f.bufJ > 0) { leaveLedge(S, f); f.vy = -P.vFull * 0.95; f.vx = -L.side * 1.4; f.state = 'air'; f.jumpT = 99; f.jumps = f.def.jumps; f.ledgeLock = 20; f.bufJ = 0; }      // ledge jump
        else if (f.ed & B.S || f.bufS > 0) { leaveLedge(S, f); f.state = 'getup'; f.st = 0; f.inv = 24; f.sx = f.x; f.sy = f.y; f.tx = L.x - L.side * 44; f.ty = L.y; f.gAtk = 0; f.gLen = 26; f.bufS = 0; S.sfx('roll'); }   // ledge roll
        else if (f.bufA > 0 || f.bufC > 0) { leaveLedge(S, f); f.state = 'getup'; f.st = 0; f.inv = 18; f.sx = f.x; f.sy = f.y; f.tx = L.x - L.side * 14; f.ty = L.y; f.gAtk = 1; f.gLen = 16; f.bufA = 0; f.bufC = 0; }  // getup attack
        else if (toward) { leaveLedge(S, f); f.state = 'getup'; f.st = 0; f.inv = 18; f.sx = f.x; f.sy = f.y; f.tx = L.x - L.side * 12; f.ty = L.y; f.gAtk = 0; f.gLen = 14; }                // neutral getup
        else if ((f.ed & B.D) || away || f.ledgeT >= 120) { leaveLedge(S, f); f.state = 'air'; f.vy = 0.5; f.ledgeLock = 40; f.ff = false; f.jumps = f.def.jumps; }
      }
      break;
    }
    case 'getup': {
      const n = f.gLen || 14, t = Math.min(1, f.st / n); f.x = f.sx + (f.tx - f.sx) * t; f.y = f.sy + (f.ty - f.sy) * (t * t); f.vx = 0; f.vy = 0;
      if (f.st >= n) { f.x = f.tx; f.y = f.ty; f.grounded = true; f.state = 'idle'; f.st = 0; if (f.gAtk) { f.gAtk = 0; startMove(S, f, f.def.moves.getupAtk); } }
      break;
    }
    case 'dead': { f.vx = f.vy = 0; if (--f.deadT <= 0) { if (f.stocks > 0) respawn(S, f); else f.state = 'out'; } break; }
    case 'respawn': {
      f.vx = dirOf(f) * 0.8; f.vy = 0; f.respT--; f.inv = Math.max(f.inv, 10);
      f.x = clamp(f.x + f.vx, -150, 150);
      if (play_ && ((f.respT < 100 && (f.bufA > 0 || f.bufB > 0 || f.bufJ > 0 || f.ed & B.D)) || f.respT <= 0)) { f.state = 'air'; f.st = 0; f.inv = 60; f.vy = 0.3; f.jumps = f.def.jumps; f.upUsed = false; f.eggShield = 1; f.ledgeLock = 10; }
      break;
    }
    case 'out': break;
  }
  if (f.state !== 'dead' && f.state !== 'out' && f.state !== 'respawn' && f.state !== 'ledge' && f.state !== 'held' && f.state !== 'getup') moveFighter(S, f);
  postPhysics(S, f);
}

function leaveLedge(S, f) { if (f.ledge >= 0) S.ledgeOcc[f.ledge] = -1; f.ledge = -1; f.ledgeT = 0; }
function releaseHeld(v) { v.heldBy = -1; }

function updateDown(S, f) {      // knockdown: lie 10 f, then get up (stand / roll / attack), auto-stand at 30 f
  f.vx = f.vx > 0.2 ? f.vx - 0.2 : f.vx < -0.2 ? f.vx + 0.2 : 0; f.downT++;
  if (!f.grounded) { f.state = 'air'; f.st = 0; return; }
  if (f.downT >= 10) {
    const d = dirOf(f);
    if (f.ed & (B.L | B.R)) { f.rollDir = d || f.face; f.state = 'roll'; f.st = 0; S.sfx('roll'); return; }
    if (f.bufA > 0 || f.bufC > 0) { f.bufA = 0; f.bufC = 0; f.inv = Math.max(f.inv, 8); startMove(S, f, f.def.moves.getupAtk); return; }
    if (f.ed & (B.U | B.J) || f.downT >= 30) { f.state = 'idle'; f.st = 0; f.inv = Math.max(f.inv, 10); }
  }
}
function postPhysics(S, f) {
  const st = f.state;
  if (f.landed) {
    if (st === 'attack' && f.move && f.moveAir) { const ll = f.move.landLag || 8; releaseHold(S, f); f.move = null; f.hbMove = null; f.state = 'land'; f.lag = ll; f.st = 0; S.sfx('land'); }
    else if (st === 'hit' && f.tumble && f.vy >= 0) {
      // floor contact in tumble: tech (shield pressed within 12 f) or knockdown
      if (f.bufS > 0) { const d = dirOf(f); f.state = 'tech'; f.st = 0; f.inv = Math.max(f.inv, 16); f.vx = d * 2.6; f.tumble = false; f.hitstun = 0; f.bufS = 0; S.sfx('tech'); S.events.push({ t: 'spark', x: f.x, y: f.y - 4 }); }
      else { f.state = 'down'; f.st = 0; f.downT = 0; f.tumble = false; f.hitstun = 0; f.vx *= 0.3; S.sfx('land'); S.events.push({ t: 'puff', x: f.x, y: f.y - 4 }); }
    }
  }
  if (!f.grounded && (st === 'idle' || st === 'run' || st === 'crouch' || st === 'land')) { f.state = 'air'; f.st = 0; }
  if (f.grounded && st === 'attack' && f.move && f.moveAir && !(f.move.noGrav)) { /* landed handled above */ }
}

function updateAttack(S, f) {
  const m = f.move, t = f.mf;
  if (f.grounded) f.vx = f.vx > 0.2 ? f.vx - PHYS.traction * 2 : f.vx < -0.2 ? f.vx + PHYS.traction * 2 : 0; else { airControl(f, 0.3); if (!(m.noGrav && t >= m.noGrav[0] && t <= m.noGrav[1])) gravity(f); }
  if (m.charge != null && t === m.charge && f.chgT < PHYS.smashCharge && f.inp & f.chgBit && S.phase === 'play') {      // smash charge: hold the frame, up to 60 f -> x1.4
    f.chgT++; f.chgMul = 1 + (PHYS.smashMul - 1) * f.chgT / PHYS.smashCharge; f.armorNow = 0; return;
  }
  if (m.tick && m.tick(S, f, t)) { endMove(S, f); return; }
  if (m.armor && t >= m.armor[0] && t <= m.armor[1]) f.armorNow = 1;
  f.hbMove = m; f.hbT = t;
  if (m.next && t >= m.cancelFrom && f.bufA > 0 && (m.next !== m.name || f.def.moves[m.next])) { const nm = f.def.moves[m.next]; if (nm) { startMove(S, f, nm); return; } }
  f.mf++;
  if (f.mf >= m.dur) endMove(S, f);
}

function tryLedge(S, f) {
  for (let i = 0; i < S.ledges.length; i++) {
    const L = S.ledges[i]; if (S.ledgeOcc[i] >= 0) continue;
    const dx = (f.x - L.x) * L.side, dy = f.y - L.y;
    if (dx > -2 && dx < 26 && dy > 10 && dy < 60) {
      if (dirOf(f) === -L.side * -1 && false) continue;
      S.ledgeOcc[i] = f.i; f.ledge = i; f.ledgeT = 0; f.state = 'ledge'; f.st = 0; f.vx = f.vy = 0; f.upUsed = false; f.flutterT = 0; S.sfx('ledge'); return true;
    }
  }
  return false;
}

function tryGrab(S, f, reach) {
  const x0 = f.x + f.face * 6, x1 = f.x + f.face * (reach || 26), y = f.y - 22;
  for (const v of S.fighters) {
    if (v === f || v.inv > 0 || v.state === 'dead' || v.state === 'out' || v.state === 'respawn' || v.state === 'held' || v.state === 'ledge' || v.state === 'getup') continue;
    const caps = hurtCaps(v, _hc);
    for (const c of caps) if (segSeg2(x0, y, x1, y, c[0], c[1], c[2], c[3]) < (9 + c[4]) * (9 + c[4])) {
      releaseHold(S, v); v.state = 'held'; v.heldBy = f.i; v.move = null; v.st = 0; v.pend = null; v.hitlag = 0;
      f.state = 'grabHold'; f.st = 0; f.hold = v.i; f.holdT = Math.floor(100 + v.pct * 0.6); S.sfx('grab'); return true;
    }
  }
  return false;
}
function releaseHold(S, v) { // v is being hit or grabbed while holding someone
  if (v.hold >= 0) { const o = S.fighters[v.hold]; if (o && o.state === 'held') { o.state = 'air'; o.heldBy = -1; o.inv = 20; } v.hold = -1; }
  if (v.ledge >= 0) leaveLedge(S, v);
}

function meterGain(S, f, v) {
  if (f.final || f.state === 'dead' || f.state === 'out' || (f.move && f.move.final)) return;
  f.meter = Math.min(100, f.meter + v);
  if (f.meter >= 100) { f.final = 1; S.events.push({ t: 'meter', who: f.i, x: f.x, y: f.y - 30 }); S.sfx('orbget'); }
}
function startFinal(S, f) {
  f.final = 0; f.meter = 0; startMove(S, f, f.def.moves.fin); S.cine = 40; S.cineWho = f.i; f.inv = Math.max(f.inv, 3);
  S.events.push({ t: 'final', who: f.i, limb: f.def.moves.fin.limb, name: f.def.name }); S.sfx('final');
}
function hookAnchor(S, f) {
  let best = null, bd = 120 * 120; const ox = f.x, oy = f.y - 24;
  S.ledges.forEach((L, i) => { if (S.ledgeOcc[i] >= 0 && S.ledgeOcc[i] !== f.i) return; const dx = L.x - ox, dy = L.y - oy, d = dx * dx + dy * dy; if (d < bd && dy < 10) { bd = d; best = { x: L.x + L.side * 6, y: L.y + 36 }; } });
  for (const t of S.thin) { const px = clamp(ox, t.x0, t.x1), dx = px - ox, dy = t.y - oy, d = dx * dx + dy * dy; if (d < bd && t.y < f.y - 8) { bd = d; best = { x: px, y: t.y - 1 }; } }
  return best;
}
function suckTarget(S, f, reach) {
  const x0 = f.face > 0 ? f.x + 4 : f.x - 4 - reach, x1 = x0 + reach;
  for (const v of S.fighters) {
    if (v === f || v.inv > 0 || v.state === 'dead' || v.state === 'out' || v.state === 'respawn' || v.state === 'held' || v.state === 'ledge' || v.state === 'getup' || v.state === 'shield') continue;
    if (v.x > x0 && v.x < x1 && Math.abs(v.y - f.y) < 30) { releaseHold(S, v); v.state = 'held'; v.heldBy = f.i; v.move = null; v.st = 0; v.pend = null; v.hitlag = 0; f.hold = v.i; return v; }
  }
  return null;
}
function spitFighter(S, f, v) {
  v.state = 'air'; v.heldBy = -1; v.inv = 0; f.hold = -1; v.x = f.x + f.face * 14; v.y = f.y;
  hitFighter(S, f, v, { dmg: 7, bkb: 20, gr: 70, ang: AUTO }, f.face);
  if (v.fid !== f.fid && v.def.moves.bN) { f.copy = v.fid; f.copyT = 1200; S.events.push({ t: 'spark', x: f.x, y: f.y - 24 }); S.sfx('reflect'); }
}
function shieldBreak(S, f) { f.state = 'stun'; f.stunT = 90; f.vy = -4; f.grounded = false; f.sh = 0; S.sfx('break'); S.events.push({ t: 'break', x: f.x, y: f.y - 24 }); }

function respawn(S, f) {
  const sp = S.stage.spawns[S.fighters.length === 2 ? (f.i ? 3 : 0) : f.i];      // a 1v1 respawns on the two outer pads (mirror-symmetric: no seat advantage)
  f.state = 'respawn'; f.st = 0; f.x = sp.x; f.y = sp.y; f.px = f.x; f.py = f.y; f.vx = f.vy = 0; f.respT = 120; f.inv = 120; f.pct = 0; f.sh = 180;
  f.grounded = false; f.move = null; f.hitstun = 0; f.pend = null; f.hitlag = 0; f.face = sp.x < 0 ? 1 : -1; f.eggShield = 1; f.upUsed = false; f.flutterT = 0; f.jumps = f.def.jumps; f.hurtMul = f.def.hurtMul || 1;
  if (f.def.res0) f.res = f.def.res0;
}

function koFighter(S, f) {
  releaseHold(S, f); if (f.heldBy >= 0) { const g = S.fighters[f.heldBy]; if (g) { g.hold = -1; g.state = 'idle'; } f.heldBy = -1; }
  f.final = 0; f.meter = 0; f.copy = ''; f.copyT = 0; f.fx = 0; f.fz = 0; f.sleepT = 0;
  f.stocks--; f.kos++; f.state = 'dead'; f.deadT = 50; f.move = null; f.hitstun = 0; f.pend = null; f.hitlag = 0; f.vx = f.vy = 0;
  const b = S.stage.blast; const dx = f.x < b.l ? -1 : f.x > b.r ? 1 : 0, dy = f.y < b.t ? -1 : 1;
  const ex = clamp(f.x, b.l, b.r), ey = clamp(f.y, b.t, b.b);
  S.events.push({ t: 'ko', who: f.i, x: ex, y: ey, dx, dy, left: f.stocks });
  S.sfx('ko');
}

// ---- combat ---------------------------------------------------------------------------------
const launchDir = (f, ang, dir) => launchDirG(f.grounded, ang, dir);

function hitFighter(S, att, vic, h, dir, src) {
  const dmgMul = att ? att.dmgMult : 1, chg = att && !src && att.chgMul > 1 ? att.chgMul : 1, dmg = h.dmg * dmgMul * chg * (vic.state === 'sleep' ? 1.3 : 1) * (vic.def.takeMul || 1);      // takeMul: creature hp -> how fast percent accrues
  if (vic.state === 'held' || vic.state === 'dead' || vic.state === 'respawn') return false;
  // shield
  if (vic.state === 'shield' && !h.egg && !h.unblock) {
    vic.sh -= dmg * 1.4 + 1; const lag = hitlagOf(dmg) - 2; vic.sst = Math.floor(dmg * 0.55) + 2;      // shieldstun scales with the hit
    if (att) att.hitlag = lag; vic.hitlag = lag; vic.vx = dir * (0.5 + dmg * 0.09); if (att && att.grounded && !src) att.vx = -dir * 0.8;
    S.events.push({ t: 'shield', x: vic.x, y: vic.y - 20, who: vic.i }); S.sfx('shield');
    if (vic.sh <= 0) shieldBreak(S, vic);
    return true;
  }
  if (vic.inv > 0) return false;
  releaseHold(S, vic);
  if (h.eff) { vic.stK = h.eff; vic.stT = 90; }      // creature move effect -> status icon over the victim (visual tag; the dmg/kb shaping lives in the move)
  vic.pct += dmg; if (att) { att.dealt += dmg; meterGain(S, att, dmg * 0.9); } vic.taken += dmg; meterGain(S, vic, dmg * 0.25);
  let lag = hitlagOf(dmg); if (h.flinch === false) lag = 2;      // (re-derived below once the knockback is known)
  // armor: damage only
  if (vic.armorNow) { vic.hitlag = lag; if (att) att.hitlag = lag; S.events.push({ t: 'hit', col: h.col || null, x: vic.x, y: vic.y - 22, dmg, kb: 0, dir, who: vic.i, by: att ? att.i : -1, armor: 1 }); S.sfx('hit_light'); return true; }
  if (h.sleep) {
    vic.state = 'sleep'; vic.sleepT = 80 + Math.floor(Math.min(100, vic.pct)); vic.move = null; vic.vx = 0; vic.hitlag = 4; if (att) att.hitlag = 4;
    S.sfx('sing'); S.events.push({ t: 'puff', x: vic.x, y: vic.y - 30 }); return true;
  }
  if (h.egg) {
    vic.state = 'egg'; vic.eggT = 45 + Math.floor(Math.min(45, vic.pct * 0.45)); vic.move = null; vic.vx = 0; vic.hitlag = 4; if (att) att.hitlag = 4;
    S.sfx('egg'); S.events.push({ t: 'puff', x: vic.x, y: vic.y - 20 }); return true;
  }
  const kb = knockback(dmg, vic.pct, vic.def.weight, h.gr, h.bkb);
  if (h.flinch === false || (h.bkb === 0 && h.gr === 0)) {
    vic.hitlag = lag; if (att) att.hitlag = lag;
    S.events.push({ t: 'hit', col: h.col || null, x: vic.x, y: vic.y - 22, dmg, kb: 0, dir, who: vic.i, by: att ? att.i : -1 }); S.sfx('hit_light'); return true;
  }
  // impact: hitlag scales with the hit (FAST: +30 % at kb>=60, 14-18 f freeze when the launch arc leaves the blast zone), 3 sfx strengths layered
  const ko = PHYS.koLag > 0 && launchArc(S.stage, vic, kb, h.ang, dir, 0, 0).ko, str = ko || kb >= 100 ? 2 : kb >= 45 ? 1 : 0;
  lag = hitlagOf(dmg, kb, ko);
  vic.hitlag = lag; if (att) att.hitlag = lag;
  vic.pend = { kb, ang: h.ang, dir }; vic.move = null; vic.state = 'hit'; vic.st = 0; vic.hitstun = 999; vic.flash = 4;
  const dl = launchDir(vic, h.ang, dir);
  S.events.push({ t: 'hit', col: h.col || null, x: vic.x, y: vic.y - 22, dmg, kb, dir, who: vic.i, by: att ? att.i : -1, lag, ko: ko ? 1 : 0, str, lx: dl[0], ly: dl[1] });
  const hp = hitPitch(dmg);
  if (str === 0) S.sfx('hit_light', hp);
  else if (str === 1) { S.sfx('hit_light', hp); S.sfx('hit_heavy', hp * 0.85); }
  else { S.sfx('hit_heavy', hp * 0.75); S.sfx('hit_crit', 1); }
  return true;
}

function applyLaunch(S, f) {
  const p = f.pend; f.pend = null; if (!p) return;
  const dl = launchDir(f, p.ang, p.dir);
  // directional influence: bend up to PHYS.di (18 deg) by the stick component perpendicular to the launch
  const sx = dirOf(f), sy = (f.inp & 4 ? 1 : 0) - (f.inp & 8 ? 1 : 0), dv = diBend(dl[0], dl[1], sx, sy, cosD, sinD), lx = dv[0], ly = dv[1];
  const speed = launchSpeed(p.kb);
  f.vx = lx * speed; f.vy = -ly * speed; f.kdx = Math.abs(lx) * PHYS.kbDecay; f.kdy = Math.abs(ly) * PHYS.kbDecay;
  if (f.grounded) { if (f.vy > 0) f.vy = -f.vy * 0.4; if (f.vy > -1.4) f.vy = 0; else f.grounded = false; }
  f.hitstun = Math.max(6, hitstunOf(p.kb)); f.tumble = p.kb >= 60; f.ff = false; f.helpless = 0;
  if (!f.grounded) f.y -= 0.01;
}

function detectHits(S) {
  const F = S.fighters, nF = F.length, rot = S.frame % (nF || 1);      // the attacker order rotates each frame: a same-frame trade must not always go to player 1
  for (let ai = 0; ai < nF; ai++) {
    const a = F[(ai + rot) % nF], m = a.hbMove; if (!m || a.state !== 'attack' || a.hitlag > 0) continue;
    for (let hi = 0; hi < m.hits.length; hi++) {
      const h = m.hits[hi]; if (a.hbT < h.s || a.hbT >= h.e) continue; if (h.cond && !h.cond(a)) continue;
      const cap = hitCapsuleWorld(a, h);
      for (const v of F) {
        if (v === a || v.state === 'dead' || v.state === 'out') continue;
        const bit = 1 << (hi * 4 + v.i); if (a.hitSet & bit) continue;
        let hit = false;
        if (v.state === 'shield') { const rr = 12 + 14 * (v.sh / 180), cy = v.y - 20 * v.hurtMul; const dx = Math.max(0, 0); hit = segSeg2(cap[0], cap[1], cap[2], cap[3], v.x, cy, v.x, cy) < (cap[4] + rr) * (cap[4] + rr) + dx; }
        else { const caps = hurtCaps(v, _hc); for (const c of caps) if (segSeg2(cap[0], cap[1], cap[2], cap[3], c[0], c[1], c[2], c[3]) < (cap[4] + c[4]) * (cap[4] + c[4])) { hit = true; break; } }
        if (!hit) continue;
        if (hitFighter(S, a, v, h.dyn ? Object.assign({}, h, h.dyn(a)) : h, a.face)) a.hitSet |= bit;
      }
    }
  }
}

const NOSOL = [];
function explodeAt(S, p) {
  const e = p.explode;
  S.projs.push({ id: S.nid++, owner: p.owner, kind: 'boom', x: p.x, y: p.y, vx: 0, vy: 0, g: 0, r: e.r, life: 6, dmg: e.dmg, bkb: e.bkb, gr: e.gr, ang: e.ang, hits: 99, hitSet: 0, age: 0, radial: true, selfHit: p.kind !== 'mbomb', face: 1, flinch: true });
  S.sfx('boom'); S.events.push({ t: 'boom', x: p.x, y: p.y });
  if (p.kind === 'mbomb') { const o = S.fighters[p.owner]; if (o && o.state !== 'dead' && (o.x - p.x) * (o.x - p.x) + (o.y - 14 - p.y) * (o.y - 14 - p.y) < (e.r + 10) * (e.r + 10)) { o.vy = Math.min(o.vy, -3.8); o.grounded = false; if (o.state === 'idle' || o.state === 'run' || o.state === 'crouch') { o.state = 'air'; o.st = 0; } } }
}
function projPre(S, p) {
  const o = S.fighters[p.owner];
  switch (p.kind) {
    case 'rang':
      if (p.mode === 0) { p.dist += Math.abs(p.vx); if (p.dist >= 90) { p.mode = 1; p.hitSet = 0; } }
      else { if (!o || o.state === 'dead' || o.state === 'out') { p.life = 0; break; } const dx = o.x - p.x, dy = o.y - 22 - p.y, d = Math.sqrt(dx * dx + dy * dy); if (d < 12) { p.life = 0; break; } p.vx = dx / d * 3.4; p.vy = dy / d * 3.4; }
      break;
    case 'psy': {
      let E = null, bd = 1e9; for (const v of S.fighters) { if (v.i === p.owner || v.state === 'dead' || v.state === 'out') continue; const d = Math.abs(v.x - p.x) + Math.abs(v.y - p.y); if (d < bd) { bd = d; E = v; } }
      if (E) p.hy = clamp(p.hy + clamp((E.y - 22 - p.y) * 0.004, -0.05, 0.05), -1.2, 1.2);
      p.vy = sinD(p.age * 20) * 1.5 + p.hy; break;
    }
    case 'pk': {
      if (!o || o.state === 'dead' || o.state === 'out') { p.life = 0; break; }
      if (p.age < 56 && o.state === 'attack' && o.move && o.move.pkMove) {
        const dx = (o.inp & 2 ? 1 : 0) - (o.inp & 1 ? 1 : 0), dy = (o.inp & 8 ? 1 : 0) - (o.inp & 4 ? 1 : 0);
        if (dx || dy) { const L = Math.sqrt(dx * dx + dy * dy); p.dx = dx / L; p.dy = dy / L; }
        p.vx += (p.dx * 2.6 - p.vx) * 0.3; p.vy += (p.dy * 2.6 - p.vy) * 0.3;
      } else {
        const ex = o.x - p.x, ey = o.y - 24 - p.y, d = Math.sqrt(ex * ex + ey * ey);
        if (d < 14) {
          if (o.state !== 'hit' && o.state !== 'held' && o.state !== 'shield') {
            if (o.state === 'attack') endMove(S, o);
            o.vx = p.dx * 6.5; o.vy = p.dy * 6.5; o.grounded = false; o.y -= 0.02; o.inv = Math.max(o.inv, 8);
            if (o.state === 'idle' || o.state === 'run' || o.state === 'crouch' || o.state === 'land') { o.state = 'air'; o.st = 0; }
            S.events.push({ t: 'spark', x: o.x, y: o.y - 24 }); S.sfx('boost');
          }
          p.life = 0; break;
        }
        p.vx = ex / d * 3.8; p.vy = ey / d * 3.8;
      }
      break;
    }
    case 'bomb': case 'mbomb':
      if (p.landed) p.vx *= 0.9;
      if (p.fuse < 0 && p.landed && p.fuse0) p.fuse = p.fuse0;
      if (p.fuse >= 0 && --p.fuse <= 0) p.life = 0;
      break;
    case 'cloud': case 'strike': p.still = true; break;
  }
}
function updateProjs(S) {
  const P = S.projs, F = S.fighters;
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i]; p.age++; let dead = false;
    if (p.kind !== 'boom') {
      projPre(S, p); p.px = p.x; p.py = p.y; if (!p.still) { p.x += p.vx; p.y += p.vy; p.vy += p.g; }
      for (const s of (p.ghost || p.still ? NOSOL : S.solids)) {
        if (p.x > s.x0 - p.r && p.x < s.x1 + p.r && p.y > s.y0 && p.y < s.y1 + p.r) {
          if (p.bounce && p.py <= s.y0 + 0.5 && p.vy > 0) { p.y = s.y0 - 0.5; p.vy = -Math.abs(p.vy) * p.bounce; p.landed = 1; if (Math.abs(p.vy) < 0.8) p.vy = -0.8; }
          else if (p.bounce && p.px < s.x0 - p.r + 1 || p.bounce && p.px > s.x1 + p.r - 1) { p.vx = -p.vx; p.x = p.px; }
          else if (!p.bounce) dead = true;
        }
      }
      if (p.bounce) for (const t of S.thin) if (p.vy > 0 && p.py <= t.y && p.y >= t.y && p.x > t.x0 && p.x < t.x1) { p.y = t.y - 0.5; p.vy = -Math.abs(p.vy) * p.bounce; p.landed = 1; if (Math.abs(p.vy) < 0.8) p.vy = -0.8; }
      const b = S.stage.blast; if (p.x < b.l || p.x > b.r || p.y < b.t - 40 || p.y > b.b) dead = true;
    }
    if (--p.life <= 0) dead = true;
    if ((!dead || p.kind === 'boom') && !p.noHit) {
      for (const v of F) {
        if (v.state === 'dead' || v.state === 'out' || v.state === 'held') continue;
        if (v.absorbT > 0 && p.owner !== v.i && p.kind !== 'boom' && p.dmg > 0 && (p.x - v.x) * (p.x - v.x) + (p.y - (v.y - 22)) * (p.y - (v.y - 22)) < 34 * 34) { v.pct = Math.max(0, v.pct - p.dmg * 1.2); dead = true; S.sfx('absorb'); S.events.push({ t: 'spark', x: p.x, y: p.y }); break; }
        if (p.owner === v.i && !p.selfHit && !p.reflected) continue;
        const bit = 1 << v.i; if (p.hitSet & bit) continue;
        if (v.reflectT > 0 && p.kind !== 'boom' && p.owner !== v.i) {
          if ((p.x - v.x) * (p.x - v.x) + (p.y - (v.y - 22)) * (p.y - (v.y - 22)) < 26 * 26) { p.owner = v.i; p.vx = -p.vx * 1.2; p.vy = -p.vy; p.dmg = p.dmg * 1.5; p.life += 20; p.hitSet = 0; p.reflected = true; S.sfx('reflect'); S.events.push({ t: 'spark', x: p.x, y: p.y }); continue; }
        }
        if (v.inv > 0 && v.state !== 'shield') continue;
        let hit = false;
        if (v.state === 'shield') hit = (p.x - v.x) * (p.x - v.x) + (p.y - (v.y - 20)) * (p.y - (v.y - 20)) < (p.r + 12 + 14 * (v.sh / 180)) ** 2;
        else { const caps = hurtCaps(v, _hc); for (const c of caps) if (segSeg2(p.x, p.y, p.x, p.y + (p.len || 0), c[0], c[1], c[2], c[3]) < (p.r + c[4]) ** 2) { hit = true; break; } }
        if (!hit) continue;
        const att = S.fighters[p.owner], dir = p.radial ? (sgn(v.x - p.x) || 1) : (sgn(p.vx) || p.face);
        const hh = { dmg: p.dmg * (p.owner === v.i ? (p.selfMul != null ? p.selfMul : 0.75) : 1), bkb: p.bkb, gr: p.gr, ang: p.ang, flinch: p.flinch, egg: p.egg };
        if (hitFighter(S, att, v, hh, dir, p)) { p.hitSet |= bit; if (--p.hits <= 0 && p.kind !== 'boom') { dead = true; break; } }
      }
    }
    if (dead) {
      if (p.kind === 'egg' || p.kind === 'plasma') S.events.push({ t: 'puff', x: p.x, y: p.y });
      if (p.explode) explodeAt(S, p);
      if (p.onEnd === 'strike') { S.projs.push({ id: S.nid++, owner: p.owner, kind: 'strike', x: p.x, y: p.y, vx: 0, vy: 0, g: 0, r: 12, len: 112, life: 8, dmg: 16, bkb: 50, gr: 100, ang: 270, hits: 99, hitSet: 0, age: 0, radial: false, selfHit: true, selfMul: 0.5, face: p.face, flinch: true, still: true }); S.sfx('thunder'); S.events.push({ t: 'zap', x: p.x, y: p.y + 40 }); }
      P.splice(i, 1);
    }
  }
}

function updateBlocks(S) {
  S.solids.length = S.stage.solids.length;
  for (let i = S.blocks.length - 1; i >= 0; i--) {
    const b = S.blocks[i]; b.life--;
    if (b.kind === 'tnt') { b.fuse--; if (b.fuse <= 0) { S.blocks.splice(i, 1); explode(S, b); continue; } }
    if (b.life <= 0 && b.kind === 'block') { S.blocks.splice(i, 1); S.events.push({ t: 'puff', x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }); continue; }
    S.solids.push(b);
  }
}
function explode(S, b) {
  S.projs.push({ id: S.nid++, owner: b.owner, kind: 'boom', x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, vx: 0, vy: 0, g: 0, r: 44, life: 6, dmg: 18, bkb: 50, gr: 110, ang: 80, hits: 99, hitSet: 0, age: 0, radial: true, selfHit: true, face: 1, flinch: true });
  S.sfx('boom'); S.events.push({ t: 'boom', x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
}

// ---- stage pads, hazards ----------------------------------------------------------
function updatePads(S) {
  const pads = S.stage.pads; if (!pads) return;
  for (const pd of pads) {
    const t = S.thin[pd.i], ny = snap(pd.base + pd.amp * sinD(S.frame * 360 / pd.per + pd.ph)), dy = ny - t.y; if (dy === 0) continue;
    for (const f of S.fighters) { if (f.state === 'dead' || f.state === 'out' || f.state === 'respawn' || f.state === 'held' || f.state === 'ledge') continue; if (f.grounded && Math.abs(f.y - t.y) < 0.02 && f.x > t.x0 - 3 && f.x < t.x1 + 3) { f.y = snap(f.y + dy); f.py = f.y; } }
    t.y = ny;
  }
}
function hazardStep(S) {
  const hz = hazardState(S.stage, S.frame); if (!hz) return;
  if (hz.start) { S.events.push({ t: 'zap', x: hz.x, y: hz.ys }); S.sfx('thunder'); }
  if (!hz.act) return;
  for (const f of S.fighters) {
    if (f.state === 'dead' || f.state === 'out' || f.state === 'respawn' || f.state === 'held' || f.cd.hz > 0) continue;
    if (Math.abs(f.x - hz.x) < hz.w / 2 + 6 && f.y > hz.y0 && f.y - 30 < hz.y1) { hitFighter(S, null, f, { dmg: hz.dmg, bkb: hz.bkb, gr: hz.gr, ang: 90 }, sgn(f.x - hz.x) || 1); f.cd.hz = 50; }
  }
}
function results(S) {
  const rows = S.fighters.map((f) => ({ i: f.i, fid: f.fid, nm: f.def.name, stocks: f.stocks, pct: Math.floor(f.pct), kos: f.kos, dealt: Math.floor(f.dealt), taken: Math.floor(f.taken), ctrl: f.ctrl }));
  rows.sort((a, b) => b.stocks - a.stocks || a.pct - b.pct);
  const tie = rows.length > 1 && rows[0].stocks === rows[1].stocks && rows[0].pct === rows[1].pct;
  return { winner: tie ? -1 : rows[0].i, rows, frames: S.frame, time: TIME - S.time };
}

function stepMatch(S, inputs) {
  S.events.length = 0; S.frame++;
  if (S.phase === 'over') return;
  const F = S.fighters;
  for (let i = 0; i < F.length; i++) readInput(F[i], S.phase === 'play' ? (inputs && inputs[i] | 0) : 0);
  updatePads(S);
  if (S.cine > 0) S.cine--;
  for (const f of F) {
    if (S.cine > 0 && f.i !== S.cineWho) { f.px = f.x; f.py = f.y; continue; }
    if (f.hitlag > 0) { f.px = f.x; f.py = f.y; f.hbMove = f.hbMove; if (--f.hitlag === 0 && f.pend) applyLaunch(S, f); continue; }
    stepFighter(S, f);
  }
  if (S.cine <= 0) { updateBlocks(S); updateProjs(S); detectHits(S); hazardStep(S); }
  // blast zones
  const bz = S.stage.blast;
  for (const f of F) {
    if (f.state === 'dead' || f.state === 'out' || f.state === 'respawn') continue;
    if (f.x < bz.l || f.x > bz.r || f.y < bz.t || f.y > bz.b) koFighter(S, f);
  }
  for (const f of F) if (f.flash > 0) f.flash--;
  if (S.phase === 'count') { if (--S.count <= 0) { S.phase = 'play'; S.events.push({ t: 'go' }); S.sfx('go'); } else if (S.count % 50 === 0) { S.events.push({ t: 'count', n: S.count / 50 }); S.sfx('count'); } }
  else if (S.phase === 'play') {
    if (S.frame % 1 === 0) S.time--;
    let alive = 0; for (let i = 0; i < F.length; i++) if (F[i].stocks > 0) alive++;      // no per-frame filter array
    if (alive <= 1 && F.length > 1 || S.time <= 0) {
      if (!S.endT) { S.endT = 1; S.events.push({ t: 'end' }); }
    }
    if (S.endT) { S.endT++; if (S.endT > 100) { S.phase = 'over'; S.result = results(S); S.events.push({ t: 'over', result: S.result }); S.sfx('victory'); } }
  }
}

// ---- input: keyboard + Gamepad API -------------------------------------------------------------
const KEYMAP = [
  { KeyA: B.L, KeyD: B.R, KeyW: B.U, KeyS: B.D, KeyJ: B.A, KeyK: B.K, KeyL: B.S, KeyI: B.G, Space: B.J, ArrowLeft: B.CL, ArrowRight: B.CR, ArrowUp: B.CU, ArrowDown: B.CD },      // P1: arrows = c-stick (smash)
  { KeyF: B.L, KeyH: B.R, KeyT: B.U, KeyG: B.D, Numpad1: B.A, Numpad2: B.K, Numpad3: B.S, Numpad0: B.G, Comma: B.A, Period: B.K, Slash: B.S, Semicolon: B.G, Enter: B.J },       // P2
];
export class Input {
  constructor() {
    this.down = new Set(); this.enabled = false; this.pads = [];
    const kd = (e) => { const used = KEYMAP[0][e.code] || KEYMAP[1][e.code]; if (used && this.enabled) { e.preventDefault(); } this.down.add(e.code); };
    const ku = (e) => { this.down.delete(e.code); };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku); window.addEventListener('blur', () => this.down.clear());
  }
  mask(pn) {
    let m = 0; const map = KEYMAP[pn];
    if (map) for (const k of this.down) m |= map[k] || 0;
    const gp = navigator.getGamepads ? navigator.getGamepads() : [], pads = []; for (const g of gp) if (g && g.connected) pads.push(g);
    const g = pads[pn];
    if (g) {
      const ax = g.axes[0] || 0, ay = g.axes[1] || 0, bt = (i) => g.buttons[i] && g.buttons[i].pressed;
      if (ax < -0.25 || bt(14)) m |= B.L; if (ax > 0.25 || bt(15)) m |= B.R; if (ay < -0.25 || bt(12)) m |= B.U; if (ay > 0.25 || bt(13)) m |= B.D;
      const cx = g.axes[2] || 0, cy = g.axes[3] || 0; if (cx < -0.5) m |= B.CL; if (cx > 0.5) m |= B.CR; if (cy < -0.5) m |= B.CU; if (cy > 0.5) m |= B.CD;      // right stick = smash
      if (bt(2)) m |= B.A; if (bt(1)) m |= B.K; if (bt(0) || bt(3)) m |= B.J; if (bt(6) || bt(7)) m |= B.S; if (bt(4) || bt(5)) m |= B.G;
    }
    return m;
  }
}

// ---- CPU bots: smash-bot.js (utility planner). Tier 1/2/3 = reaction 20/8/3 frames ----------------------------------------------------
const botInput = botInputImpl, BOT_TIERS = BOT_TIERS_IMPL;

// ---- renderers ---------------------------------------------------------------------------------
class GLR {
  constructor(canvas, atlas, transparent) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: !!transparent, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true }); this.transparent = !!transparent;
    if (!gl) throw new Error('no webgl2');
    const vs = '#version 300 es\nin vec2 a_p;in vec2 a_uv;in vec4 a_c;in vec3 a_a;uniform vec2 u_res;out vec2 v_uv;out vec4 v_c;out vec3 v_a;void main(){vec2 p=a_p/u_res*2.0-1.0;gl_Position=vec4(p.x,-p.y,0.0,1.0);v_uv=a_uv;v_c=a_c;v_a=a_a;}';
    const fs = '#version 300 es\nprecision mediump float;uniform sampler2D u_t;in vec2 v_uv;in vec4 v_c;in vec3 v_a;out vec4 o;void main(){vec4 t=texture(u_t,v_uv);o=vec4(t.rgb*v_c.rgb+v_a*t.a,t.a*v_c.a);}';
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const pr = this.pr = gl.createProgram(); gl.attachShader(pr, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr); gl.uniform2f(gl.getUniformLocation(pr, 'u_res'), 480, 270);
    this.MAXQ = 2048; this.vb = new Float32Array(this.MAXQ * 4 * 11); this.n = 0;
    const idx = new Uint16Array(this.MAXQ * 6); for (let q = 0; q < this.MAXQ; q++) idx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, this.vb.byteLength, gl.DYNAMIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    const at = (name, size, off) => { const l = gl.getAttribLocation(pr, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 44, off * 4); };
    at('a_p', 2, 0); at('a_uv', 2, 2); at('a_c', 4, 4); at('a_a', 3, 8);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.texs = new Map(); this.cur = null; this.tint = [1, 1, 1, 1]; this.add = [0, 0, 0]; this.atlas = atlas; this.draws = 0; this.kind = 'webgl2';
    this.dot = atlas.fx.dot;
  }
  setTint(r, g, b, a) { const t = this.tint; t[0] = r; t[1] = g; t[2] = b; t[3] = a; }
  setAdd(r, g, b) { const t = this.add; t[0] = r; t[1] = g; t[2] = b; }
  begin() { const gl = this.gl; gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); if (this.transparent) gl.clearColor(0, 0, 0, 0); else gl.clearColor(0.03, 0.01, 0.06, 1); gl.clear(gl.COLOR_BUFFER_BIT); this.n = 0; this.cur = null; this.draws = 0; }
  _tex(c) {
    let t = this.texs.get(c); if (t) return t; const gl = this.gl, h = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, h); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    t = { h, w: c.width, hh: c.height }; this.texs.set(c, t); return t;
  }
  flush() {
    if (!this.n) return; const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.cur.h); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.vb, 0, this.n * 44);
    gl.drawElements(gl.TRIANGLES, this.n * 6, gl.UNSIGNED_SHORT, 0); this.n = 0; this.draws++;
  }
  img(c, sx, sy, sw, sh, dx, dy, dw, dh, flip) {
    if (dx > 480 || dy > 270 || dx + dw < 0 || dy + dh < 0) return;
    const t = this._tex(c); if (t !== this.cur) { this.flush(); this.cur = t; }
    if (this.n >= this.MAXQ) this.flush();
    let u0 = sx / t.w, u1 = (sx + sw) / t.w; const v0 = sy / t.hh, v1 = (sy + sh) / t.hh; if (flip) { const q = u0; u0 = u1; u1 = q; }
    const x0 = Math.round(dx), y0 = Math.round(dy), x1 = x0 + Math.round(dw), y1 = y0 + Math.round(dh), v = this.vb, T = this.tint, A = this.add; let o = this.n * 44;
    const put = (x, y, u, w) => { v[o++] = x; v[o++] = y; v[o++] = u; v[o++] = w; v[o++] = T[0]; v[o++] = T[1]; v[o++] = T[2]; v[o++] = T[3]; v[o++] = A[0]; v[o++] = A[1]; v[o++] = A[2]; };
    put(x0, y0, u0, v0); put(x1, y0, u1, v0); put(x1, y1, u1, v1); put(x0, y1, u0, v1); this.n++;
  }
  rect(x, y, w, h, r, g, b, a) {
    const T = this.tint, ta = T[0], tb = T[1], tc = T[2], td = T[3]; this.setTint(r, g, b, a);
    this.img(this.atlas.canvas, this.dot.x, this.dot.y, 1, 1, x, y, w, h, false); this.setTint(ta, tb, tc, td);
  }
  end() { this.flush(); }
}
class C2R {
  constructor(canvas, atlas, transparent) {
    this.transparent = !!transparent; this.ctx = canvas.getContext('2d', { alpha: !!transparent }); this.atlas = atlas; this.tint = [1, 1, 1, 1]; this.add = [0, 0, 0]; this.draws = 0; this.kind = 'canvas2d'; this.cv = canvas;
  }
  setTint(r, g, b, a) { const t = this.tint; t[0] = r; t[1] = g; t[2] = b; t[3] = a; }
  setAdd(r, g, b) { this.add[0] = r; }
  begin() { const c = this.ctx; c.imageSmoothingEnabled = false; c.globalAlpha = 1; if (this.transparent) c.clearRect(0, 0, 480, 270); else { c.fillStyle = '#08030f'; c.fillRect(0, 0, 480, 270); } this.draws = 0; }
  img(src, sx, sy, sw, sh, dx, dy, dw, dh, flip) {
    if (dx > 480 || dy > 270 || dx + dw < 0 || dy + dh < 0) return; const c = this.ctx; c.globalAlpha = this.tint[3];
    dx = Math.round(dx); dy = Math.round(dy); dw = Math.round(dw); dh = Math.round(dh);
    if (flip) { c.save(); c.translate(dx + dw, dy); c.scale(-1, 1); c.drawImage(src, sx, sy, sw, sh, 0, 0, dw, dh); c.restore(); }
    else c.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
    if (this.add[0] > 0.1) { c.globalAlpha = Math.min(1, this.add[0]) * 0.8 * this.tint[3]; c.globalCompositeOperation = 'lighter'; if (flip) { c.save(); c.translate(dx + dw, dy); c.scale(-1, 1); c.drawImage(src, sx, sy, sw, sh, 0, 0, dw, dh); c.restore(); } else c.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh); c.globalCompositeOperation = 'source-over'; }
    c.globalAlpha = 1; this.draws++;
  }
  rect(x, y, w, h, r, g, b, a) { const c = this.ctx; c.globalAlpha = 1; c.fillStyle = 'rgba(' + ((r * 255) | 0) + ',' + ((g * 255) | 0) + ',' + ((b * 255) | 0) + ',' + a + ')'; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  end() {}
}
export function createRenderer(canvas, atlas, force2d, transparent) {
  if (!force2d) { try { return new GLR(canvas, atlas, transparent); } catch (e) { console.warn('smash: webgl2 unavailable, using canvas2d', e.message); } }
  return new C2R(canvas, atlas, transparent);
}

// ---- scene drawing -----------------------------------------------------------------------------
const PCOL = [[1, 0.35, 0.35], [0.35, 0.55, 1], [1, 0.85, 0.3], [0.35, 0.9, 0.5]];
export const PLAYER_COLORS = ['#ff5a5a', '#5a8cff', '#ffd84d', '#5ae680'];

function animOf(f) {
  const t = f.animT;
  switch (f.state) {
    case 'idle': return ['idle', (t / 10 | 0) % 6];
    case 'run': return ['run', (t / 3 | 0) % 8];
    case 'crouch': case 'dodge': case 'getup': return ['crouch', 0];
    case 'land': return ['land', Math.min(2, f.st >> 1)];
    case 'air': return f.flutterT > 0 ? ['fall', (t >> 2) & 3] : f.vy < 0 ? ['jump', f.vy < -2 ? 0 : f.vy < -0.6 ? 1 : 2] : ['fall', (t >> 3) & 3];
    case 'attack': {
      const m = f.move; if (!m) return ['idle', 0]; const tt = f.mf;
      if (m.dash) return ['dive', tt > 5 ? 1 : 0];
      let i; if (m.hits.length) { const s = m.hits[0].s, e = m.hits[m.hits.length - 1].e; i = tt < s / 2 ? 0 : tt < s ? 1 : tt < e ? 2 : 3; } else { const u = tt / m.dur; i = u < 0.3 ? 0 : u < 0.5 ? 1 : u < 0.75 ? 2 : 3; }
      return [m.pose || 'swing', i];
    }
    case 'hit': return f.tumble ? ['tumble', (t >> 1) & 7] : ['hit', f.hitstun > 10 ? 1 : 0];
    case 'shield': return ['shield', (f.st >> 3) & 1];
    case 'roll': return ['roll', (f.st >> 2) & 3];
    case 'grab': case 'grabHold': return ['grab', f.st > 3 ? 1 : 0];
    case 'held': case 'egg': return ['hit', 0];
    case 'sleep': return ['crouch', 0];
    case 'ledge': return ['ledge', (t >> 4) & 1];
    case 'stun': return ['hit', 1];
    case 'respawn': return ['fall', (t >> 3) & 3];
  }
  return null;
}

function circleStrips(R, cx, cy, rad, r, g, b, a) { for (let y = -rad; y <= rad; y += 2) { const w = Math.sqrt(Math.max(0, rad * rad - y * y)); R.rect(cx - w, cy + y, w * 2, 2, r, g, b, a); } }
function ring(R, cx, cy, rad, r, g, b, a) { for (let k = 0; k < 20; k++) { const an = k * 18; R.rect(cx + cosD(an) * rad - 1, cy + sinD(an) * rad - 1, 2, 2, r, g, b, a); } }

// ---- creature (POKEMANS) fighter overlays: silhouette parts, move-type colour, status icon. All R.rect, zero allocation. ------------------------
// def.look = { sig:[fin|spike|shell|glow|lungs...], col:[r,g,b] } (pokemans-fighter.js creatureLook). Sprite box 32x48, feet at (ix,iy), back = -face.
const ST_COL = { burn: [1, 0.5, 0.15], slow: [0.45, 0.7, 1], shield: [0.5, 1, 1], heal: [0.4, 1, 0.5], flinch: [1, 0.95, 0.3], launch: [1, 1, 1], drain: [0.8, 0.4, 1] };
let _pR = null, _pX = null, _pY = null, _pz = 1;      // module scratch so the part drawers allocate no closure per frame
function px(x, y, w, h, r, g, b, a) { _pR.rect(_pX(x), _pY(y), w * _pz, h * _pz, r, g, b, a); }
function drawLook(R, f, ix, iy, X, Y, z, t) {
  const L = f.def.look; if (!L || !L.sig) return;
  const c = L.col, d = f.face, B = -d, bx = ix + B * 9, sig = L.sig;
  _pR = R; _pX = X; _pY = Y; _pz = z;
  for (let i = 0; i < sig.length; i++) {
    const k = sig[i];
    if (k === 'fin') { for (let j = 0; j < 5; j++) px(bx + B * (j === 0 ? 0 : 1) * 2 - (B < 0 ? 2 : 0), iy - 40 + j * 4, 2, 4, c[0] * 0.8 + 0.2, c[1] * 0.8 + 0.2, c[2] * 0.8 + 0.2, 0.95); px(bx + B * 3 - (B < 0 ? 3 : 0), iy - 38, 3, 3, c[0], c[1], c[2], 0.9); px(bx + B * 3 - (B < 0 ? 3 : 0), iy - 30, 2, 3, c[0], c[1], c[2], 0.9); }
    else if (k === 'spike') { for (let j = 0; j < 4; j++) { const sx = ix - 8 + j * 5; px(sx, iy - 49 - (j & 1), 2, 4 + (j & 1), 1, 1, 0.9, 1); px(sx, iy - 46, 2, 2, c[0], c[1], c[2], 1); } }
    else if (k === 'shell') { px(bx - 2, iy - 36, 5, 20, c[0] * 0.55, c[1] * 0.55, c[2] * 0.55, 0.95); px(bx - 1, iy - 38, 3, 3, c[0] * 0.7, c[1] * 0.7, c[2] * 0.7, 0.95); px(bx - 2, iy - 31, 5, 1, c[0], c[1], c[2], 1); px(bx - 2, iy - 25, 5, 1, c[0], c[1], c[2], 1); }
    else if (k === 'glow') { const a = 0.55 + 0.4 * Math.sin(t * 0.18), gx = ix - d * 1, gy = iy - 56; px(gx - 3, gy - 3, 6, 6, c[0], c[1], c[2], 0.28 * a + 0.1); px(gx - 2, gy - 2, 4, 4, c[0] * 0.6 + 0.4, c[1] * 0.6 + 0.4, c[2] * 0.6 + 0.4, a); px(gx - 1, gy - 1, 2, 2, 1, 1, 1, a); }
    else if (k === 'lungs') { const br = 0.5 + 0.5 * Math.sin(t * 0.12); for (let j = 0; j < 2; j++) { const lx = ix + d * 2 + (j ? 5 : -2) * d; px(lx - 1, iy - 27 - br, 3, 5 + br, 1, 0.55, 0.65, 0.9); } }
  }
}
function drawMoveFx(R, f, ix, iy, X, Y, z) {
  const m = f.move; if (!m || !m.mon || f.state !== 'attack') return;
  const cl = (m.hits[0] && m.hits[0].col) || (f.def.look && f.def.look.col) || WHITE3, d = f.face;
  const u = Math.min(1, f.mf / Math.max(1, m.dur * 0.5)), rr = (3 + 4 * u) * z;
  ring(R, X(ix + d * 14), Y(iy - 24), rr, cl[0], cl[1], cl[2], 0.35 + 0.4 * u);      // charge ring in the move's type colour (ranged moves have no hit capsule)
  for (let i = 0; i < m.hits.length; i++) {
    const h = m.hits[i]; if (!(f.hbT >= h.s && f.hbT < h.e)) continue; const hc = h.col || cl;
    for (let k = 0; k <= 4; k++) { const v = k / 4; R.rect(X(ix + d * (h.seg[0] + (h.seg[2] - h.seg[0]) * v)) - 1.5 * z, Y(iy + h.seg[1] + (h.seg[3] - h.seg[1]) * v) - 1.5 * z, 3 * z, 3 * z, hc[0], hc[1], hc[2], 0.55); }
  }
}
const WHITE3 = [1, 1, 1];
// 7x7 status glyphs as rect lists [dx,dy,w,h]; drawn above the player marker
const ST_GLYPH = {
  burn: [[3, 0, 1, 2], [2, 2, 3, 2], [1, 4, 5, 3]], slow: [[1, 1, 5, 1], [1, 3, 5, 1], [3, 4, 1, 3], [2, 5, 3, 1]], shield: [[1, 0, 5, 1], [1, 1, 1, 4], [5, 1, 1, 4], [2, 5, 3, 1], [3, 6, 1, 1]],
  heal: [[3, 0, 1, 7], [0, 3, 7, 1]], flinch: [[3, 0, 1, 4], [3, 6, 1, 1]], launch: [[3, 0, 1, 7], [2, 1, 3, 1], [1, 2, 5, 1]], drain: [[1, 0, 5, 1], [2, 1, 3, 1], [3, 2, 1, 1], [3, 4, 1, 2], [2, 6, 3, 1]],
};
function drawStatus(R, f, ix, iy, X, Y, z) {
  const k = f.stK; if (!k || f.stT <= 0) return; const g = ST_GLYPH[k], c = ST_COL[k]; if (!g) return;
  if (f.stT < 20 && (f.stT >> 1) & 1) return;      // blink out
  const ox = Math.round(X(ix)) - 3, oy = Math.round(Y(iy - 54)) - 12;
  R.rect(ox - 1, oy - 1, 9, 9, 0, 0, 0, 0.55);
  for (let i = 0; i < g.length; i++) { const q = g[i]; R.rect(ox + q[0], oy + q[1], q[2], q[3], c[0], c[1], c[2], 1); }
}

export function newView() { return { x: 0, y: -40, z: 1, shake: 0, flash: 0, fx: [], t: 0, debug: false, hold: 0, slow: 0, punch: 0 }; }

const CAM_MARGIN = 1.5 * PHYS.H;      // width clamp + lerp rates come from the preset (PHYS.camMin / camMax / camPos / camZoom): FAST 8.9..21 H, zoom lerp 0.12
// pure camera fit: frames the live fighters with a 1.5 H margin; width clamped to [cmin, cmax]. Returns a pooled { cx, cy, w, z } (no per-frame allocation).
const _fit = { cx: 0, cy: 0, w: 0, z: 1 };
export function camFit(fighters, stage, cmin, cmax) {
  let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, n = 0;
  for (const f of fighters) { if (f.state === 'dead' || f.state === 'out') continue; n++; minx = Math.min(minx, f.x); maxx = Math.max(maxx, f.x); miny = Math.min(miny, f.y - 44); maxy = Math.max(maxy, f.y + 4); }
  if (!n) { minx = -60; maxx = 60; miny = -80; maxy = 20; }
  const w = Math.max(maxx - minx + 2 * CAM_MARGIN, (maxy - miny + CAM_MARGIN) * 480 / 270), wc = clamp(w, cmin || PHYS.camMin, cmax || PHYS.camMax), z = 480 / wc;
  const b = stage.blast; let cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
  cx = clamp(cx, b.l + 240 / z, b.r - 240 / z); cy = clamp(cy, b.t + 135 / z, b.b - 135 / z);
  _fit.cx = cx; _fit.cy = cy; _fit.w = wc; _fit.z = z; return _fit;
}
export function updateView(view, S) {
  const F = camFit(S.fighters, S.stage, view.cmin, view.cmax), cx = F.cx, cy = F.cy, z = F.z;
  if (view.snap) { view.x = cx; view.y = cy; view.z = z; } else { view.x += (cx - view.x) * PHYS.camPos; view.y += (cy - view.y) * PHYS.camPos; view.z += (z - view.z) * PHYS.camZoom; }
  if (view.hold > 0) view.hold--; else { if (view.shake > 0) view.shake *= 0.85; if (view.shake < 0.1) view.shake = 0; }
  if (view.flash > 0) view.flash--; if (view.slow > 0) view.slow--;
  view.t++; if (view.cine > 0) view.cine--;
  if (view.punch > 0.002) view.punch *= 0.8; else view.punch = 0;
  if (view.hold > 0) return;      // hitstop: particles freeze with the sim
  for (const f of S.fighters) {      // launch trail: a streak behind a fast-flying victim (view-only: not part of the sim hash)
    if (f.state !== 'hit' || f.hitlag > 0 || view.fx.length > 360) continue;
    const sp = Math.sqrt(f.vx * f.vx + f.vy * f.vy); if (sp < 3.2) continue;
    view.fx.push({ x: f.x, y: f.y - 20, vx: 0, vy: 0, g: 0, a: 0, life: sp > 6 ? 14 : 9, kind: 'trail', col: sp > 6 ? [1, 0.85, 0.5] : [0.8, 0.8, 1], w: Math.min(6, 2 + sp * 0.4) });
  }
  for (let i = view.fx.length - 1; i >= 0; i--) { const p = view.fx[i]; p.x += p.vx; p.y += p.vy; p.vy += p.g; if (++p.a >= p.life) view.fx.splice(i, 1); }
}
export function viewEvent(view, e) {
  const burst = (x, y, n, sp, life, kind, col) => { for (let i = 0; i < n; i++) { const a = (i * 360 / n) + (i * 37 % 29), s = sp * (0.5 + ((i * 7) % 5) / 5); view.fx.push({ x, y, vx: cosD(a) * s, vy: -sinD(a) * s, g: 0.04, a: 0, life, kind, col }); } };
  if (e.t === 'hit') {
    const str = e.str | 0, n = 5 + Math.min(8, e.dmg | 0) + str * 3;
    burst(e.x, e.y, n, 2.6 + str * 0.8, 12 + str * 3, 'star', e.col || null);
    if (e.lx != null && str > 0) {      // directional hitspark: streaks along the launch vector (strength 1: 4, strength 2: 8 + an impact ring)
      const m = str === 1 ? 4 : 8; for (let i = 0; i < m; i++) { const sp = 3 + (i % 4) * 1.1 + str * 1.2, sx = (i - (m - 1) / 2) * 0.12; view.fx.push({ x: e.x, y: e.y, vx: (e.lx - e.ly * sx) * sp, vy: -(e.ly + e.lx * sx) * sp, g: 0, a: 0, life: 9 + str * 3, kind: 'streak', col: str === 2 ? [1, 0.9, 0.55] : [1, 1, 1] }); }
      if (str === 2) view.fx.push({ x: e.x, y: e.y, vx: 0, vy: 0, g: 0, a: 0, life: 10, kind: 'blast' });
    }
    view.shake = Math.max(view.shake, Math.min(14, 1 + (e.kb || 0) * 0.05 + e.dmg / 6 + (e.ko ? 4 : 0)));
    if (e.ko) view.punch = Math.max(view.punch || 0, 0.16); else if (str === 1) view.punch = Math.max(view.punch || 0, 0.03);
    if (e.lag) view.hold = Math.max(view.hold, e.lag);
  }
  else if (e.t === 'ko') { view.flash = 3; view.shake = 12; view.slow = 20; view.punch = Math.max(view.punch || 0, 0.1); view.fx.push({ x: e.x, y: e.y, dx: e.dx || 0, dy: e.dy || 0, vx: 0, vy: 0, g: 0, a: 0, life: 16, kind: 'bz' }); burst(e.x, e.y, 26, 5, 30, 'star', (view.pcol || PCOL)[e.who % 4]); }
  else if (e.t === 'puff') burst(e.x, e.y, 6, 1.1, 14, 'puff', null);
  else if (e.t === 'boom') { view.shake = 6; burst(e.x, e.y, 22, 3.5, 22, 'puff', [1, 0.6, 0.2]); view.fx.push({ x: e.x, y: e.y, vx: 0, vy: 0, g: 0, a: 0, life: 8, kind: 'blast' }); }
  else if (e.t === 'ring') { view.fx.push({ x: e.x, y: e.y, vx: 0, vy: 0, g: 0, a: 0, life: 36, kind: 'ring' }); }
  else if (e.t === 'zap') { view.shake = Math.max(view.shake, 5); view.flash = 2; burst(e.x, e.y, 14, 4, 16, 'star', [0.8, 0.9, 1]); }
  else if (e.t === 'final') { view.shake = 8; view.flash = 3; view.cine = 40; }
  else if (e.t === 'meter') { view.shake = 5; burst(e.x, e.y, 24, 4, 26, 'star', [1, 0.85, 1]); }
  else if (e.t === 'heal') burst(e.x, e.y, 6, 1.4, 20, 'star', [0.5, 1, 0.6]);
  else if (e.t === 'shield' || e.t === 'spark' || e.t === 'break') burst(e.x, e.y, 6, 1.8, 10, 'star', [0.5, 0.9, 1]);
}

function drawFinalLimb(R, A, fx, f, m, X, Y, z, view) {
  const t = f.mf, fc = f.face, hs = m.hits;
  for (let i = 0; i < hs.length; i++) {
    const h = hs[i]; if (t < h.s - 10 || t > h.e + 8) continue;
    const u = Math.min(1, Math.max(0, (t - (h.s - 10)) / (h.e - h.s + 10))), act = t >= h.s - 1 && t <= h.e + 3, fade = t > h.e ? 1 - (t - h.e) / 8 : 1;
    const x0 = f.x + fc * h.seg[0], x1 = f.x + fc * h.seg[2], yy = f.y + h.seg[1];
    if (m.limb === 'beam') {
      const th = (act ? h.r * 2.0 : 6) * z * (0.7 + 0.3 * Math.sin(view.t * 2)), xa = Math.min(X(x0), X(x1)), w = Math.abs(X(x1) - X(x0));
      R.rect(xa, Y(yy) - th / 2, w, th, 0.55, 0.35, 1, 0.45 * fade); R.rect(xa, Y(yy) - th / 3, w, th * 0.66, 0.5, 0.95, 1, 0.8 * fade); R.rect(xa, Y(yy) - th / 6, w, th * 0.33, 1, 1, 1, fade);
    } else if (m.limb === 'claw') {
      const cx = x0 + (x1 - x0) * u, sc = 1.0 * z; R.setTint(1, 1, 1, fade); R.img(A, fx.limb_claw.x, fx.limb_claw.y, 128, 64, X(cx) - 64 * sc, Y(yy - 12) - 32 * sc, 128 * sc, 64 * sc, fc < 0); R.setTint(1, 1, 1, 1);
    } else if (m.limb === 'slab') {
      const sx = (x0 + x1) / 2, fall = Math.min(1, u * 1.6), top = yy - 150 + 150 * fall * fall; R.setTint(1, 1, 1, fade); R.img(A, fx.limb_slab.x, fx.limb_slab.y, 56, 96, X(sx) - 28 * z, Y(top - 60), 56 * z, 96 * z); R.setTint(1, 1, 1, 1);
      if (act) R.rect(X(sx - 50), Y(f.y) - 2 * z, 100 * z, 3 * z, 1, 0.9, 1, fade);
    } else if (m.limb === 'maw') {
      const cl = Math.min(1, u * 1.5), sc = 1.7 * z, gap = 70 * (1 - cl);
      R.setTint(1, 1, 1, fade); R.img(A, fx.limb_mawt.x, fx.limb_mawt.y, 96, 48, X(f.x) - 48 * sc, Y(f.y - 22 - gap) - 48 * sc, 96 * sc, 48 * sc); R.img(A, fx.limb_mawb.x, fx.limb_mawb.y, 96, 48, X(f.x) - 48 * sc, Y(f.y - 22 + gap), 96 * sc, 48 * sc); R.setTint(1, 1, 1, 1);
    } else if (m.limb === 'storm') {
      if (!act) continue;
      for (let k = -3; k <= 3; k++) { const bx = f.x + k * 40; let px = bx; for (let y = -200; y < 0; y += 12) { const nx = bx + ((y * 13 + view.t * 17 + k * 5) % 9) - 4; R.rect(X(Math.min(px, nx)), Y(f.y + y), (Math.abs(nx - px) + 3) * z, 12 * z, 0.8, 0.9, 1, 0.9 * fade); px = nx; } R.rect(X(bx - 1), Y(f.y - 200), 2 * z, 200 * z, 1, 1, 1, 0.9 * fade); }
    } else {
      for (let k = 0; k < 3; k++) { const rr = (14 + u * (h.seg[2] || 130) * 0.8 - k * 12); if (rr > 3) ring(R, X(f.x + fc * u * 40), Y(f.y - 24), rr * z, 0.9, 0.6 + k * 0.15, 1, fade * 0.9); }
    }
  }
}

export function drawScene(R, S, atlas, vis, view, alpha, debug) {
  const A = atlas.canvas, fx = atlas.fx, z = view.z * (1 + (view.punch || 0));      // punch = the KO-hit zoom-in
  const sh = view.shake, shx = sh ? (((view.t * 7) % 5) - 2) * sh * 0.35 : 0, shy = sh ? (((view.t * 3) % 5) - 2) * sh * 0.35 : 0;
  const cam = view._cam || (view._cam = { x: 0, y: 0, zoom: 1 }); cam.x = view.x + shx; cam.y = view.y + shy; cam.zoom = z;      // pooled camera
  const X = (wx) => (wx - cam.x) * z + 240, Y = (wy) => (wy - cam.y) * z + 135;
  R.setTint(1, 1, 1, 1); R.setAdd(0, 0, 0);
  if (vis) vis.drawBack(R, cam, view.t, S); if (vis) vis.drawStage(R, cam, S);
  if (S.cine > 0) R.rect(0, 0, 480, 270, 0.02, 0, 0.1, 0.62 * Math.min(1, S.cine / 8));
  // respawn pads
  for (const f of S.fighters) if (f.state === 'respawn') R.img(A, fx.pad.x, fx.pad.y, 44, 10, X(f.x - 22), Y(f.y), 44 * z, 10 * z);
  // blocks
  for (const b of S.blocks) {
    const w = (b.x1 - b.x0) * z, h = (b.y1 - b.y0) * z;
    if (b.kind === 'tnt') { const fl = b.fuse < 40 && (b.fuse >> 2) & 1; R.setAdd(fl ? 0.7 : 0, fl ? 0.7 : 0, fl ? 0.7 : 0); R.img(A, fx.tnt.x, fx.tnt.y, 32, 32, X(b.x0), Y(b.y0), w, h); R.setAdd(0, 0, 0); }
    else { R.setTint(1, 1, 1, b.life < 40 && (b.life >> 2) & 1 ? 0.45 : 1); R.img(A, fx.block.x, fx.block.y, 32, 32, X(b.x0), Y(b.y0), w, h); R.setTint(1, 1, 1, 1); }
  }
  // fighters (back to front by index)
  for (const f of S.fighters) {
    if (f.state === 'dead' || f.state === 'out') continue;
    if (f.state === 'held' && f.heldBy >= 0 && S.fighters[f.heldBy] && S.fighters[f.heldBy].move && S.fighters[f.heldBy].move.swallow) continue;
    const an = animOf(f); if (!an) continue;
    let ix = f.x, iy = f.y; if (Math.abs(f.x - f.px) < 30 && Math.abs(f.y - f.py) < 30 && f.hitlag === 0) { ix = f.px + (f.x - f.px) * alpha; iy = f.py + (f.y - f.py) * alpha; }
    if (f.state === 'ledge') { ix = f.x; iy = f.y; }
    if (f.hitlag > 0 && f.pend) ix += ((view.t & 1) ? 1 : -1) * Math.min(2.5, 0.6 + f.hitlag * 0.25);      // hitlag shake on the one being hit
    const fr = atlas.frame(f.fid, an[0], an[1]), blink = f.inv > 0 && f.state !== 'shield' && f.state !== 'ledge' && (view.t >> 2) & 1;
    if (f.move && f.move.cart && f.state === 'attack') R.img(A, fx.cart.x, fx.cart.y, 40, 22, X(ix - 20), Y(iy - 20), 40 * z, 22 * z, f.face < 0);
    { const tc = (view.tcol && view.tcol[f.i]) || [1, 1, 1]; R.setTint(tc[0], tc[1], tc[2], blink ? 0.45 : 1); }
    if (f.hitlag > 0 && f.flash > 0 || f.armorNow) R.setAdd(0.55, 0.55, 0.55);
    else if (f.final) { const g = 0.25 + 0.3 * ((view.t >> 2) & 1); R.setAdd(g, g * 0.8, g * 1.2); }
    else if (f.copy) R.setAdd(0.08, 0.14, 0.2);
    if (f.state === 'attack' && f.move && f.move.dash && f.mf >= 6 && f.mf < 14) { R.setTint(1, 0.8, 1, 0.35); for (let k = 1; k <= 3; k++) R.img(A, fr[0], fr[1], 32, 48, X(ix - 16 - f.dashx * 12 * k), Y(iy - 46 - f.dashy * 12 * k), 32 * z, 48 * z, f.face < 0); R.setTint(1, 1, 1, 1); }
    R.img(A, fr[0], fr[1], 32, 48, X(ix - 16), Y(iy - 46), 32 * z, 48 * z, f.face < 0);
    R.setTint(1, 1, 1, 1); R.setAdd(0, 0, 0);
    if (f.def.mon) { drawLook(R, f, ix, iy, X, Y, z, view.t); drawMoveFx(R, f, ix, iy, X, Y, z); drawStatus(R, f, ix, iy, X, Y, z); }
    if (f.fx > 0 && f.state === 'attack' && f.move && (f.fid === 'bounty' || f.fid === 'hauler')) { const c = Math.min(1, f.fx / (f.fid === 'bounty' ? 90 : 120)), D = (6 + 18 * c) * z; R.setTint(1, 1, 1, 0.9); R.img(A, fx.plasma.x, fx.plasma.y, 12, 12, X(ix + f.face * 14) - D / 2, Y(iy - 24) - D / 2, D, D); R.setTint(1, 1, 1, 1); }
    if (f.state === 'sleep' || (f.state === 'attack' && f.move && f.move.name === 'rest' && f.mf > 4)) { const zz = (view.t >> 3) % 3; for (let k = 0; k <= zz; k++) R.rect(X(ix + 6 + k * 4), Y(iy - 52 - k * 5), 3 * z, 1 * z, 0.8, 0.9, 1, 1); }
    if (f.move && f.move.hook && f.fz && f.state === 'attack') { const hx = ix + f.face * 8, hy = iy - 26; for (let k = 0; k <= 10; k++) { const u = k / 10; R.rect(X(hx + (f.fx - hx) * u), Y(hy + (f.fy - hy) * u), 2 * z, 2 * z, 0.85, 0.85, 0.95, 1); } }
    if (f.move && f.move.final && f.state === 'attack') drawFinalLimb(R, A, fx, f, f.move, X, Y, z, view);
    if (f.state === 'egg') R.img(A, fx.egg.x, fx.egg.y, 12, 15, X(ix - 15), Y(iy - 40), 30 * z, 40 * z);
    if (f.state === 'shield') { const D = (24 + 28 * (f.sh / 180)) * z; R.setTint(1, 1, 1, 0.85); R.img(A, fx.shield.x, fx.shield.y, 48, 48, X(ix) - D / 2, Y(iy - 20) - D / 2, D, D); R.setTint(1, 1, 1, 1); }
    if (f.reflectT > 0) { R.setTint(0.6, 1, 1, 0.7); const D = 52 * z; R.img(A, fx.shield.x, fx.shield.y, 48, 48, X(ix) - D / 2, Y(iy - 22) - D / 2, D, D); R.setTint(1, 1, 1, 1); }
    // player marker
    const pc = (view.pcol || PCOL)[f.i % 4]; if (f.state !== 'respawn' || true) { const mx = Math.round(X(ix)), my = Math.round(Y(iy - 54) - 2); R.rect(mx - 3, my - 3, 7, 1, pc[0], pc[1], pc[2], 1); R.rect(mx - 2, my - 2, 5, 1, pc[0], pc[1], pc[2], 1); R.rect(mx - 1, my - 1, 3, 1, pc[0], pc[1], pc[2], 1); R.rect(mx, my, 1, 1, pc[0], pc[1], pc[2], 1); }
  }
  // projectiles
  for (const p of S.projs) {
    if (p.kind === 'plasma') R.img(A, fx.plasma.x, fx.plasma.y, 12, 12, X(p.x - 6), Y(p.y - 6), 12 * z, 12 * z);
    else if (p.kind === 'egg') R.img(A, fx.egg.x, fx.egg.y, 12, 15, X(p.x - 6), Y(p.y - 7), 12 * z, 15 * z);
    else if (p.kind === 'bolt') { if (p.col) R.setTint(p.col[0], p.col[1], p.col[2], 1); R.img(A, fx.bolt.x, fx.bolt.y, 12, 5, X(p.x - 6), Y(p.y - 2), 12 * z, 5 * z, p.vx < 0); if (p.col) R.setTint(1, 1, 1, 1); }
    else if (p.kind === 'charge') { const D = (p.r * 2.4) * z; R.img(A, fx.plasma.x, fx.plasma.y, 12, 12, X(p.x) - D / 2, Y(p.y) - D / 2, D, D); }
    else if (p.kind === 'bomb' || p.kind === 'mbomb') { const fl = p.fuse >= 0 && p.fuse < 14 && (p.age >> 1) & 1; if (fl) R.setAdd(0.8, 0.8, 0.8); R.img(A, fx.it_bomb.x, fx.it_bomb.y, 10, 10, X(p.x - 5), Y(p.y - 5), 10 * z, 10 * z); R.setAdd(0, 0, 0); }
    else if (p.kind === 'rang') R.img(A, fx.rang.x, fx.rang.y, 12, 12, X(p.x - 6), Y(p.y - 6), 12 * z, 12 * z, (p.age >> 1) & 1);
    else if (p.kind === 'missile') { R.setTint(1, 0.7, 0.3, 1); R.img(A, fx.bolt.x, fx.bolt.y, 12, 5, X(p.x - 6), Y(p.y - 2), 12 * z, 5 * z, p.vx < 0); R.setTint(1, 1, 1, 1); }
    else if (p.kind === 'zap') R.img(A, fx.spark.x, fx.spark.y, 9, 9, X(p.x - 4), Y(p.y - 4), 9 * z, 9 * z);
    else if (p.kind === 'psy') { R.setTint(1, 0.6, 1, 1); R.img(A, fx.plasma.x, fx.plasma.y, 12, 12, X(p.x - 6), Y(p.y - 6), 12 * z, 12 * z); R.setTint(1, 1, 1, 1); }
    else if (p.kind === 'pk') { R.setTint(0.6, 1, 1, 1); R.img(A, fx.plasma.x, fx.plasma.y, 12, 12, X(p.x - 6), Y(p.y - 6), 12 * z, 12 * z); R.setTint(1, 1, 1, 1); R.rect(X(p.x - p.vx * 3), Y(p.y - p.vy * 3), 3 * z, 3 * z, 0.5, 1, 1, 0.6); }
    else if (p.kind === 'flame') { R.setTint(1, 0.6, 0.2, 1); R.img(A, fx.plasma.x, fx.plasma.y, 12, 12, X(p.x - 7), Y(p.y - 7), 14 * z, 14 * z); R.setTint(1, 1, 1, 1); }
    else if (p.kind === 'cloud') { const u = Math.min(1, p.age / 20); R.img(A, fx.cloud.x, fx.cloud.y, 40, 18, X(p.x - 20), Y(p.y - 9), 40 * z, 18 * z * u); if (p.life < 10 && (p.age & 1)) R.rect(X(p.x - 1), Y(p.y + 8), 2 * z, 14 * z, 1, 1, 0.6, 0.9); }
    else if (p.kind === 'strike') { for (let y = 0; y < p.len; y += 8) R.rect(X(p.x - 3 + ((y * 7 + p.age * 5) % 7) - 3), Y(p.y + y), 6 * z, 8 * z, 1, 1, 0.75, 1); R.rect(X(p.x - 1), Y(p.y), 2 * z, p.len * z, 1, 1, 1, 1); }
    else if (p.kind === 'boom') { const u = 1 - p.life / 6; circleStrips(R, X(p.x), Y(p.y), (14 + 30 * u) * z, 1, 0.8 - u * 0.4, 0.3, 0.8 - u * 0.5); }
  }
  // particles
  for (const p of view.fx) {
    const u = p.a / p.life, c = p.col || [1, 1, 1];
    if (p.kind === 'ring') { for (let k = 0; k < 3; k++) { const rr = (6 + p.a * 2.6 - k * 7); if (rr > 2) ring(R, X(p.x), Y(p.y), rr * z, 1, 0.7 + k * 0.1, 0.9, (1 - u) * 0.8); } continue; }
    if (p.kind === 'bz') { const k = (1 - u) * 0.9, L_ = 140 * z; if (p.dx) R.rect(X(p.x) - 3 * z, Y(p.y) - L_ / 2, 6 * z, L_, 1, 1, 1, k); else R.rect(X(p.x) - L_ / 2, Y(p.y) - 3 * z, L_, 6 * z, 1, 1, 1, k); continue; }
    if (p.kind === 'streak') { const k = 1 - u; for (let i = 0; i < 4; i++) R.rect(X(p.x - p.vx * i * 1.1) - 1, Y(p.y - p.vy * i * 1.1) - 1, Math.max(1, 2 * z * (1 - i * 0.2)), Math.max(1, 2 * z * (1 - i * 0.2)), c[0], c[1], c[2], k * (1 - i * 0.2)); continue; }
    if (p.kind === 'trail') { const wd = (p.w || 3) * z * (1 - u * 0.6); R.rect(X(p.x) - wd / 2, Y(p.y) - wd / 2, wd, wd, c[0], c[1], c[2], (1 - u) * 0.5); continue; }
    if (p.kind === 'blast') { circleStrips(R, X(p.x), Y(p.y), (10 + p.a * 6) * z, 1, 0.9, 0.5, 0.5 * (1 - u)); continue; }
    if (p.kind === 'puff') { R.setTint(c[0] * 0.9, c[1] * 0.9, c[2] * 0.9, 0.8 * (1 - u)); R.img(A, fx.dot.x, fx.dot.y, 2, 2, X(p.x), Y(p.y), (3 - u * 2) * z, (3 - u * 2) * z); R.setTint(1, 1, 1, 1); continue; }
    R.setTint(c[0], c[1], c[2], 1 - u * 0.6); const s = (1 + (u < 0.3 ? 1 : 0)) * z; R.img(A, fx.star.x, fx.star.y, 5, 5, X(p.x) - 2.5 * s, Y(p.y) - 2.5 * s, 5 * s, 5 * s); R.setTint(1, 1, 1, 1);
  }
  if (vis) vis.drawFront(R, cam);
  if (debug) {
    for (const f of S.fighters) {
      if (f.state === 'dead' || f.state === 'out') continue;
      for (const c of hurtCaps(f, [])) { ring(R, X(c[0]), Y(c[1]), c[4] * z, 0.2, 1, 0.3, 0.9); ring(R, X(c[2]), Y(c[3]), c[4] * z, 0.2, 1, 0.3, 0.9); }
      const m = f.hbMove; if (m && f.state === 'attack') for (const h of m.hits) if (f.hbT >= h.s && f.hbT < h.e) { const c = hitCapsuleWorld(f, h); ring(R, X(c[0]), Y(c[1]), c[4] * z, 1, 0.2, 0.2, 1); ring(R, X(c[2]), Y(c[3]), c[4] * z, 1, 0.2, 0.2, 1); }
    }
    for (const b of S.stage.blast ? [S.stage.blast] : []) { R.rect(X(b.l), Y(b.t), 1, (b.b - b.t) * z, 1, 0.3, 0.3, 0.5); R.rect(X(b.r), Y(b.t), 1, (b.b - b.t) * z, 1, 0.3, 0.3, 0.5); }
  }
  if (view.flash > 0) R.rect(0, 0, 480, 270, 1, 1, 1, view.flash > 1 ? 0.85 : 0.4);
}

// ---- game loop glue ---------------------------------------------------------------------------
export function createGame(o) {
  const canvas = o.canvas, ui = o.ui || null, input = new Input();
  const atlas = buildAtlas(FIGHTER_IDS), visCache = {};
  const visFor = (id) => visCache[id] || (visCache[id] = createStageVisual(STAGES[id] || STAGES.plateau));
  const R = createRenderer(canvas, atlas, /[?&]canvas2d/.test(location.search));
  const g = { visFor, vis: null, sim: null, view: newView(), input, atlas, R, inject: [null, null, null, null], paused: false, debug: /[?&]smashdebug/.test(location.search), cfg: null, simMs: 0, simSteps: 0, running: false };
  let acc = 0, last = 0;
  g.speed = PHYS.speed;      // 1.15 under FAST, 1.0 under CLASSIC; smash.html's FAST/CLASSIC toggle calls g.setPreset()
  g.setPreset = (name) => { setPreset(name); g.speed = PHYS.speed; return PHYS.preset; };
  function masks() {
    const S = g.sim, out = [];
    for (const f of S.fighters) {
      const inj = g.inject[f.i];
      out.push(inj != null ? inj : f.ctrl === 'p1' ? input.mask(0) : f.ctrl === 'p2' ? input.mask(1) : f.bot ? botInput(S, f) : 0);
    }
    return out;
  }
  function drain() {
    for (const e of g.sim.events) {
      if (e.t === 'sfx') play(e.n, e.p); else viewEvent(g.view, e);
      if (ui) ui.onEvent(e, g);
    }
  }
  g.step = function (n) {
    n = n || 1;
    for (let k = 0; k < n; k++) {
      if (!g.sim || g.sim.phase === 'over' && g.sim.result && g.sim.frame > 0 && g._doneSent) break;
      const t0 = performance.now(); g.sim.step(masks()); g.simMs += performance.now() - t0; g.simSteps++;
      drain(); updateView(g.view, g.sim);
      if (g.sim.phase === 'over') g._doneSent = true;
    }
    g.render(1);
  };
  g.render = function (alpha) {
    if (!g.sim) return; R.begin(); drawScene(R, g.sim, atlas, g.vis, g.view, alpha, g.debug); R.end(); if (ui) ui.update(g.sim, g);
  };
  g.start = function (cfg) {
    g.cfg = cfg; g.sim = createMatch(cfg); g.vis = visFor(cfg.stage || 'plateau'); g.view = newView(); g._doneSent = false; g.inject = [null, null, null, null]; g.paused = false; acc = 0;
    input.enabled = true; updateView(g.view, g.sim); g.view.x = (g.sim.fighters.reduce((a, f) => a + f.x, 0) / g.sim.fighters.length); if (ui) ui.onStart(g.sim, g); g.render(1);
    if (!g.running) { g.running = true; last = performance.now(); requestAnimationFrame(loop); }
  };
  g.stop = function () { g.sim = null; input.enabled = false; };
  g.pause = function (v) { g.paused = v == null ? !g.paused : v; if (ui) ui.onPause(g.paused); };
  function loop(ts) {
    requestAnimationFrame(loop);
    const dt = Math.min(100, ts - last); last = ts;
    if (!g.sim || g.paused) { if (g.sim) g.render(1); return; }
    acc += dt; let n = 0;
    const per = (g.view.slow > 0 ? 2000 : 1000) / (60 * (g.speed > 0 ? g.speed : 1));      // sim speed multiplier (local / CPU matches; net lockstep must stay 1.0)
    while (acc >= per && n < 6) {
      acc -= per; n++;
      if (g.sim.phase === 'over' && g._doneSent) { acc = 0; break; }
      const t0 = performance.now(); g.sim.step(masks()); g.simMs += performance.now() - t0; g.simSteps++; drain(); updateView(g.view, g.sim);
      if (g.sim.phase === 'over') g._doneSent = true;
    }
    if (n === 6) acc = 0;
    g.render(Math.min(1, acc / per));
  }
  g.bench = function (steps) { // sim cost only (no render)
    const S = createMatch(g.cfg || { players: [{ fid: 'pilot', ctrl: 'cpu', level: 3 }, { fid: 'swift', ctrl: 'cpu', level: 3 }] }); let worst = 0; const t0 = performance.now();
    for (let i = 0; i < steps; i++) { const a = performance.now(); S.step(S.fighters.map((f) => (f.bot ? botInput(S, f) : 0))); worst = Math.max(worst, performance.now() - a); if (S.phase === 'over') break; }
    return { avgMs: (performance.now() - t0) / Math.max(1, S.frame), worstMs: worst, frames: S.frame };
  };
  return g;
}
export { botInput, BOT_TIERS, PHYS, setPreset };
