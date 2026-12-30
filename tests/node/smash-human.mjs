// "competent human" scripted player for the ladder gates (not a test file). Input-level only, like a person on a pad:
// sees a swing through a 10-frame reaction delay, holds a spacing band, shields a visible swing, punishes the whiff with a smash / grab, short-hops aerials from outside tilt range, recovers.
// Deterministic: no rng, decisions are functions of the delayed view + the frame counter.
import { B } from '../../js/smash-engine.js';
const HR = 10;
const mem = new WeakMap();
export function humanInput(S, f) {
  const o = S.fighters[1 - f.i]; if (!o || o.stocks <= 0 || S.phase !== 'play') return 0;
  let m = mem.get(f); if (!m || m.sim !== S) { m = { sim: S, ring: [], last: 0, shT: 0, cd: 0, air: 0 }; mem.set(f, m); }
  m.ring.push({ st: o.state, mf: o.mf, x: o.x, y: o.y }); if (m.ring.length > 40) m.ring.shift();
  const O = m.ring[Math.max(0, m.ring.length - 1 - HR)];
  const edge = (bits) => bits & ~m.last;
  let hold = 0, press = 0;
  const dx = o.x - f.x, ad = Math.abs(dx), d = dx > 0 ? 1 : -1, dy = o.y - f.y, st = f.state;
  const toward = d > 0 ? B.R : B.L, away = d > 0 ? B.L : B.R;
  if (st === 'hit' || st === 'stun' || st === 'dead' || st === 'out' || st === 'respawn' || st === 'dodge' || st === 'roll' || st === 'getup' || st === 'tech' || st === 'down' || st === 'attack' || st === 'grab' || st === 'grabHold') { m.last = 0; return 0; }
  if (!f.grounded && st !== 'ledge' && (Math.abs(f.x) > 200 || f.y > 20)) {      // recovery: toward centre, jump, then up-B
    hold = f.x > 0 ? B.L : B.R; if (f.vy > 0 && f.jumps > 0) press = B.J; else if (f.jumps === 0 && !f.upUsed && f.vy > -0.5) { press = B.K; hold |= B.U; }
    press = edge(press); m.last = press; return hold | press;
  }
  if (st === 'ledge') { press = edge(B.J); m.last = press; return press; }
  m.cd--; m.shT--; m.air--;
  const mv = o.move, lastHit = mv && mv.hits && mv.hits.length ? Math.max.apply(null, mv.hits.map((h) => h.e)) : 0;
  const whiff = o.state === 'attack' && mv && mv.hits && mv.hits.length && o.mf > lastHit && mv.dur - o.mf > 7;       // swing finished, foe stuck in endlag
  const stuck = whiff || o.state === 'land' || o.state === 'stun' || o.state === 'down' || (o.state === 'shield' && o.sst > 0);
  const swing = O.st === 'attack' && ad < 90 && Math.abs(dy) < 60;
  if (f.grounded) {
    if (stuck && ad < 120 && Math.abs(dy) < 40) {
      if (ad < 34) { press = edge(B.A); hold = toward; }
      else if (ad < 62) { press = edge(d > 0 ? B.CR : B.CL); }
      else hold = toward;
    } else if ((swing || m.shT > 0) && f.sh > 25) { if (swing && m.shT < 3) m.shT = 12; hold = B.S; }
    else if (o.state === 'shield' && ad < 46) { press = edge(B.G); }
    else if (ad > 72 || Math.abs(dy) > 50) { hold = toward; if (dy < -50 && ad < 90) press = edge(B.J); }
    else if (ad >= 50 && m.cd <= 0 && o.state !== 'attack') { press = edge(B.J); hold = toward; m.cd = 36; m.air = 8; }
    else if (ad < 40 && m.cd <= 0 && o.state !== 'attack') { press = edge(B.A); hold = toward; m.cd = 18; }
    else if (ad < 46) hold = away;
    else hold = 0;
  } else {
    hold = toward;
    if (ad < 60 && Math.abs(dy) < 50 && m.air <= 0 && S.frame % 3 === 0) { press = edge(B.A); m.air = 14; }
  }
  m.last = press | (hold & B.S); return hold | press;
}
