// B-A10 GOR BRAWL fun gate: CPU strength, normal-gravity feel, stage + camera size, move table, preset default, hit feedback. Pure node, seeded, no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, botInput, ringStage, camFit, newView, updateView, viewEvent, sfx } from '../../js/smash-engine.js';
import { PHYS, H, physOf } from '../../js/smash-phys.js';
import { FIGHTERS } from '../../js/smash-fighters.js';
import { BOT_TIERS } from '../../js/smash-bot.js';
import { SAMPLES, mk, run, B } from './smash-arena.mjs';
import { fight } from './smash-sim.mjs';

const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, (m || '') + ' got ' + a + ' want ' + b + ' +-' + e);
const FIDS = ['pilot', 'swift', 'hauler', 'ranger'];

// ---- 1. CPU difficulty ----------------------------------------------------------------------------------------------------------------------------
test('reaction floor: 0.5 s at L1, 2 frames at L9, 9 at L6, 20 at L3, strictly faster every level', () => {
  const T = BOT_TIERS.slice(1); assert.equal(T[0].react, 30); assert.equal(T[8].react, 2); assert.equal(T[5].react, 9); assert.equal(T[2].react, 20);
  for (let i = 1; i < 9; i++) assert.ok(T[i].react < T[i - 1].react);
});
test('L5 KOs an idle player in < 25 s (4 fighters x 5 seeds)', () => {
  for (const fid of FIDS) for (const seed of [3, 14, 159, 2653, 58979]) {
    const r = fight(5, seed, fid, 40, { idle: true }); assert.ok(r.koSec > 0 && r.koSec < 25, 'L5 ' + fid + ' seed ' + seed + ' ko ' + r.koSec + ' s');
  }
});
test('L7 / L8 / L9 win >= 60 % of 20 seeded fights vs the scripted basic player (pilot mirror)', () => {
  for (const lvl of [7, 8, 9]) { let w = 0; for (let s = 1; s <= 20; s++) if (fight(lvl, s * 101, 'pilot', 90).winner === 1) w++; assert.ok(w >= 12, 'L' + lvl + ' won ' + w + '/20'); }
});
test('L7+ also wins >= 60 % pooled over four fighters (swift / hauler / ranger / pilot)', () => {
  for (const lvl of [7, 9]) { let w = 0, n = 0; for (const fid of FIDS) for (let s = 1; s <= 10; s++, n++) if (fight(lvl, s * 37 + 5, fid, 90).winner === 1) w++; assert.ok(w / n >= 0.6, 'L' + lvl + ' ' + w + '/' + n); }
});
test('the ladder climbs: win rate vs the basic player is non-decreasing at the coarse level (L1-3 < L4-6 < L7-9)', () => {
  const grp = (a) => { let w = 0, n = 0; for (const lvl of a) for (let s = 1; s <= 10; s++, n++) if (fight(lvl, s * 53, 'pilot', 90).winner === 1) w++; return w / n; };
  const lo = grp([1, 2, 3]), mid = grp([4, 5, 6]), hi = grp([7, 8, 9]); assert.ok(lo < mid && mid < hi, lo + ' ' + mid + ' ' + hi);
});
test('L9 never falls off the stage by itself: no unprovoked stock loss over 20 fights x 4 fighters', () => {
  let self = 0; for (const fid of FIDS) for (let s = 1; s <= 20; s++) self += fight(9, s * 211, fid, 60).selfKO; assert.equal(self, 0);
});
test('L9 recovers from every reachable offstage spot (double jump + up special): 90 drills, 0 stocks lost', () => {
  let lost = 0, n = 0;
  for (const fid of ['pilot', 'swift', 'hauler', 'ranger', 'hopper']) for (const side of [-1, 1]) for (const off of [20, 80, 140]) for (const y of [-40, 10, 60]) {
    const S = createMatch({ players: [{ fid: 'pilot', ctrl: 'net', stocks: 2 }, { fid, ctrl: 'cpu', tier: 9, stocks: 2 }], stageDef: ringStage(SAMPLES, 'rc' + off + y), seed: 7, stocks: 2, time: 3600 });
    while (S.phase !== 'play') S.step([0, 0]);
    const b = S.fighters[1], p = S.fighters[0]; p.x = -side * 60; b.x = side * (S.stage.half + off); b.y = y; b.vx = b.vy = 0; b.grounded = false; b.state = 'air'; b.jumps = b.def.jumps; b.upUsed = false;
    for (let i = 0; i < 420 && b.stocks === 2; i++) S.step([0, botInput(S, b)]); n++; if (b.stocks < 2) lost++;
  }
  assert.equal(n, 90); assert.equal(lost, 0);
});
test('mechanisms are on at L9: edge-guard, whiff punish, shield-grab, DI, kill-confirm combos, double-jump recovery', () => {
  const t = BOT_TIERS[9], t5 = BOT_TIERS[5]; assert.equal(t.edge, 2); assert.equal(t.punish, 2); assert.ok(t.grab && t.di === 2 && t.kc === 2 && t.rec === 1 && t.tech === 1 && t.ff);
  assert.ok(t5.punish === 1 && t5.di === 1 && t5.grab);
});
test('shield-grab: an L9 bot next to a shielding player grabs inside 1.5 s', () => {
  const S = mk({ ctrl: 'net' }, { ctrl: 'cpu', tier: 9 }); const p = S.fighters[0], b = S.fighters[1]; p.x = 0; b.x = 28; p.face = 1; b.face = -1; let grabbed = false;
  for (let i = 0; i < 90; i++) { S.step([B.S, botInput(S, b)]); if (b.state === 'grab' || b.state === 'grabHold') grabbed = true; }
  assert.ok(grabbed, 'no grab out of range ' + b.state);
});
test('whiff punish: after a player smash whiffs in front of an L9 bot it hits back before the endlag ends', () => {
  const S = mk({ ctrl: 'net' }, { ctrl: 'cpu', tier: 9 }); const p = S.fighters[0], b = S.fighters[1]; p.x = 0; p.face = 1; b.x = 110; b.face = -1; let dmg0 = p.pct, hit = false;
  run(S, 5, () => [0, 0]); S.step([B.CR, 0]); for (let i = 0; i < 70; i++) { S.step([0, botInput(S, b)]); if (p.pct > dmg0) hit = true; }
  assert.ok(hit, 'bot never punished (pct ' + p.pct + ')');
});

// ---- 2. FAST default + normal gravity -------------------------------------------------------------------------------------------------------------
test('FAST is the default preset and the CLASSIC switch still exists', () => {
  assert.equal(PHYS.preset, 'fast'); const mod = import('../../js/smash-phys.js'); return mod.then((m) => { assert.ok(typeof m.setPreset === 'function' && m.PRESETS.classic && m.PRESETS.fast); });
});
function airtime(holdFrames) {
  const S = mk({}, {}); const f = S.fighters[0]; run(S, 30); let t0 = -1, t1 = -1;
  for (let i = 0; i < 200; i++) { S.step([i < holdFrames ? B.J : 0, 0]); if (t0 < 0 && !f.grounded) t0 = i; if (t0 >= 0 && t1 < 0 && f.grounded) t1 = i; }
  return (t1 - t0) / 60;
}
test('normal gravity: full hop ~0.65 s airborne, short hop ~0.4 s', () => {
  near(airtime(40), 0.65, 0.04, 'full hop'); near(airtime(2), 0.40, 0.04, 'short hop');
});
test('fall speed cap and fast-fall 1.6x', () => {
  assert.equal(PHYS.fastFall, 1.6);
  const S = mk({}, {}); S.stage.blast = { l: -1e5, r: 1e5, t: -1e5, b: 1e5 }; const f = S.fighters[0]; f.grounded = false; f.y = -480; f.state = 'air'; f.vy = 0; const P = physOf(f.def);
  run(S, 50); near(f.vy, P.fall, 0.05, 'terminal'); S.step([B.D, 0]); near(f.vy, P.fall * 1.6, 0.05, 'fast fall');
});
test('dash burst + dash dance respond within 2 frames of the input', () => {
  const S = mk({}, {}); const f = S.fighters[0]; run(S, 30); let n = 0; for (; n < 4; n++) { S.step([B.R, 0]); if (f.vx > 0.5) break; } assert.ok(n + 1 <= 2, 'dash start took ' + (n + 1) + ' f');
  run(S, 3, () => [B.R, 0]); let m = 0; for (; m < 4; m++) { S.step([B.L, 0]); if (f.vx < 0.5) break; } assert.ok(m + 1 <= 2, 'dash-dance reversal took ' + (m + 1) + ' f, vx ' + f.vx);
});

// ---- 3. stage + camera ----------------------------------------------------------------------------------------------------------------------------
test('ring deck matches the stand-alone stage band: 11 H deck (<= 10 fighter heights of 41 px), blast +-9.5 H, 7.5 H up, 4.7 H down', () => {
  const st = ringStage(SAMPLES, 'w'), s = st.solids[0]; assert.equal(s.x1 - s.x0, 11 * H); assert.ok((s.x1 - s.x0) / 41 <= 10);
  near(st.blast.r / st.half, 19 / 11, 1e-9); near(-st.blast.l / st.half, 19 / 11, 1e-9);
  assert.equal(st.blast.t, -7.5 * H); assert.equal(st.blast.b, 4.7 * H);
  for (const t of st.thin) assert.ok(Math.abs(t.x0) < st.half && Math.abs(t.x1) < st.half, 'soft platform on the deck');
});
const dummy = (a, b) => [{ x: a, y: 0, state: 'idle' }, { x: b, y: 0, state: 'idle' }];
test('camera fit: fighters ~1/5 of the screen height at rest, never below 1/8 until the span forces the widest frame, widest frame shows the whole main platform', () => {
  const st = ringStage(SAMPLES, 'c'), SCR = 270;
  const rest = camFit(dummy(-1.5 * H, 1.5 * H), st, PHYS.camMin, PHYS.camMax); near(H * rest.z / SCR, 0.2, 0.012, 'at rest');
  for (let span = 0; span <= 11 * H; span += H / 2) { const c = camFit(dummy(-span / 2, span / 2), st, PHYS.camMin, PHYS.camMax); assert.ok(H * c.z / SCR >= 1 / 8 - 1e-6, 'span ' + span + ' frac ' + H * c.z / SCR); }
  const wide = camFit(dummy(-9 * H, 9 * H), st, PHYS.camMin, PHYS.camMax); assert.ok(wide.w >= 18 * H, 'widest frame ' + wide.w / H + ' H shows the 18 H deck');
  const both = camFit(dummy(-200, 260), st, PHYS.camMin, PHYS.camMax); assert.ok(both.cx > -200 && both.cx < 260, 'centre between the two fighters');
  assert.ok(H * wide.z / SCR >= 1 / 13, 'widest frame still readable');
});
test('camera: follows both fighters in a running match (frames x-range of both with margin)', () => {
  const S = mk({}, {}); const v = newView(); v.snap = true; S.fighters[0].x = -250; S.fighters[1].x = 240; updateView(v, S); v.snap = false; for (let i = 0; i < 200; i++) updateView(v, S);
  const half = 240 / v.z; assert.ok(v.x - half < -250 && v.x + half > 240, 'both inside the frame');
});

// ---- 4. every move slot reachable + distinct -----------------------------------------------------------------------------------------------------
function probe(fid, seq, air) {
  const S = mk({ fid }, { fid: 'pilot' }); const f = S.fighters[0], v = S.fighters[1]; v.x = 400; f.x = 0; f.face = 1;
  if (air) { f.grounded = false; f.y = -200; f.state = 'air'; f.vy = -1; }
  const dir = seq[0][0] & (B.L | B.R | B.U | B.D); if (air) seq = [[dir, 2]].concat(seq);
  let seen = '';
  for (const [bits, n] of seq) for (let i = 0; i < n; i++) {
    S.step([bits, 0]);
    if (!seen && f.state === 'attack' && f.move) seen = f.move.name; else if (!seen && ['shield', 'grab'].includes(f.state)) seen = f.state;
    if (f.state === 'dodge' || f.state === 'roll' || f.state === 'airdodge') seen = f.state;
  }
  return { seen, f };
}
const TABLE = [
  ['jab1', 0, [[B.A, 1], [0, 12]]], ['ftilt', 0, [[B.R, 8], [B.R | B.A, 1], [0, 10]]], ['utilt', 0, [[B.U | B.A, 1], [0, 10]]], ['dtilt', 0, [[B.D, 8], [B.D | B.A, 1], [0, 10]]],
  ['fsmash', 0, [[B.CR, 1], [0, 10]]], ['usmash', 0, [[B.CU, 1], [0, 10]]], ['dsmash', 0, [[B.CD, 1], [0, 10]]], ['dashatk', 0, [[B.R, 24], [B.R | B.A, 1], [0, 10]]],
  ['nair', 1, [[B.A, 1], [0, 6]]], ['fair', 1, [[B.R | B.A, 1], [0, 6]]], ['bair', 1, [[B.L | B.A, 1], [0, 6]]], ['uair', 1, [[B.U | B.A, 1], [0, 6]]], ['dair', 1, [[B.D | B.A, 1], [0, 6]]],
];
const SPECIALS = [['bN', [[B.K, 1], [0, 10]]], ['bF', [[B.R | B.K, 1], [0, 10]]], ['bU', [[B.U | B.K, 1], [0, 10]]], ['bD', [[B.D | B.K, 1], [0, 10]]]];
test('input table: every normal / aerial slot is reachable, maps to its own move id, with damage and knockback', () => {
  for (const fid of ['pilot', 'swift', 'hauler']) {
    const ids = new Set();
    for (const [slot, air, seq] of TABLE) {
      const { seen, f } = probe(fid, seq, air); assert.equal(seen, f.def.moves[slot].name, fid + ' ' + slot + ' -> ' + seen);
      const h = f.def.moves[slot].hits[0]; assert.ok(h.dmg > 0 && (h.bkb > 0 || h.gr > 0), fid + ' ' + slot + ' dmg/kb'); ids.add(seen);
    }
    assert.equal(ids.size, TABLE.length, fid + ' normals not distinct: ' + [...ids].join(','));
  }
});
test('input table: neutral / side / up / down special are reachable and distinct (ground)', () => {
  for (const fid of ['pilot', 'swift', 'hauler']) {
    const names = SPECIALS.map(([k, seq]) => { const { seen, f } = probe(fid, seq, 0); assert.equal(seen, f.def.moves[k].name, fid + ' ' + k); return seen; });
    assert.equal(new Set(names).size, 4, fid + ' specials ' + names.join(','));
  }
});
test('input table: shield, spot dodge, roll, air dodge are reachable and distinct; grab + four throws are distinct with damage', () => {
  const sh = probe('pilot', [[B.S, 5]], 0).seen, sd = probe('pilot', [[B.S, 6], [B.S | B.D, 6]], 0).seen, ro = probe('pilot', [[B.S, 6], [B.S | B.R, 6]], 0).seen, ad = probe('pilot', [[B.S, 4]], 1).seen;
  assert.deepEqual([sh, sd, ro, ad], ['shield', 'dodge', 'roll', 'airdodge']);
  for (const fid of ['pilot', 'swift', 'hauler']) {
    const gr = probe(fid, [[B.G, 1], [0, 6]], 0); assert.equal(gr.seen, 'grab');
    const T = gr.f.def.throws, sig = [];
    for (const k of ['f', 'b', 'u', 'd']) { assert.ok(T[k].dmg > 0 && (T[k].bkb > 0 || T[k].gr > 0), fid + ' throw ' + k); sig.push([T[k].dmg, T[k].ang, T[k].bkb, T[k].gr].join('/')); }
    assert.equal(new Set(sig).size, 4, fid + ' throws not distinct ' + sig.join(' '));
    for (const [k, bits] of [['u', B.U], ['d', B.D], ['f', B.R], ['b', B.L]]) {      // drive each throw through the real grab -> hold -> direction path
      const S = mk({ fid }, { fid: 'pilot' }); const f = S.fighters[0], v = S.fighters[1]; f.x = 0; f.face = 1; v.x = 18; v.face = -1; v.pct = 0; run(S, 3);
      S.step([B.G, 0]); let held = false; for (let i = 0; i < 40 && !held; i++) { S.step([0, 0]); held = f.state === 'grabHold'; } assert.ok(held, fid + ' grab connects');
      const p0 = v.pct; S.step([0, 0]); S.step([bits, 0]); run(S, 30); const want = f.def.throws[k].dmg * f.dmgMult * (v.def.takeMul || 1); assert.ok(v.pct - p0 > 0 && Math.abs(v.pct - p0 - want) <= want * 0.15, fid + ' throw ' + k + ' damage ' + (v.pct - p0) + ' want ~' + want);
    }
  }
});

// ---- 5. hit feedback kept -----------------------------------------------------------------------------------------------------------------------------
test('hit feedback: hitlag, sparks, hit events with strength and KO flag, KO zoom punch all still fire', () => {
  const S = mk({}, {}); const f = S.fighters[0], v = S.fighters[1]; f.x = 0; f.face = 1; v.x = 30; v.face = -1; v.pct = 170; run(S, 3);
  const view = newView(); let ev = null, lag = 0;
  S.step([B.CR, 0]); for (let i = 0; i < 40 && !ev; i++) { S.step([0, 0]); ev = S.events.find((e) => e.t === 'hit'); if (ev) { lag = v.hitlag; viewEvent(view, ev); } }
  assert.ok(ev && ev.lag > 0 && lag > 0, 'hitlag'); assert.ok(view.fx.length > 0, 'sparks'); assert.ok(view.hold > 0 || view.shake > 0, 'hold / shake');
  const ko = { t: 'ko', who: 1, x: 0, y: 0, dx: 1, dy: 0, left: 1 }; const v2 = newView(); viewEvent(v2, ko); assert.ok(v2.punch >= 0.1 && v2.slow > 0 && v2.flash > 0, 'KO zoom punch + slow-mo + flash');
  assert.ok(typeof sfx.play === 'function');
});
