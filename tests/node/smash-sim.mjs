// headless fight session for the B-A10 tests: scripted "basic player" vs a CPU level, seeded, no DOM.
import { createMatch, botInput, ringStage } from '../../js/smash-engine.js';
import { SAMPLES, B } from './smash-arena.mjs';

export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// basic player: walks toward the foe, jabs in range, jumps when hit, shields ~20 % of the time (held in short bursts)
export function basicPlayer(seed) {
  const r = rng(seed * 7919 + 13); let shieldT = 0, lastState = '';
  return (S, f) => {
    const o = S.fighters[1 - f.i]; if (!o || o.stocks <= 0 || S.phase !== 'play') return 0;
    const dx = o.x - f.x, d = dx > 0 ? 1 : -1;
    if (!f.grounded && (Math.abs(f.x) > S.stage.half || f.y > 20)) return (f.x > 0 ? B.L : B.R) | (f.vy > 0 && f.jumps > 0 && (S.frame & 1) ? B.J : 0);      // naive recovery
    if (f.state === 'hit' && lastState !== 'hit') { lastState = 'hit'; return B.J; }
    lastState = f.state;
    if (shieldT > 0) { shieldT--; return B.S; }
    if (S.frame % 20 === 0 && r() < 0.2) { shieldT = 14; return B.S; }
    if (!f.grounded) return f.x > 0 ? B.L : B.R;
    if (Math.abs(dx) > 40 || Math.abs(o.y - f.y) > 50) return d > 0 ? B.R : B.L;
    return (S.frame & 7) < 2 ? B.A : (d > 0 ? B.R : B.L) & 0;
  };
}
export function fight(level, seed, fid, secs, opts) {
  opts = opts || {}; const stocks = opts.stocks || 1;
  const S = createMatch({ players: [{ fid: fid || 'pilot', ctrl: 'net', stocks }, { fid: fid || 'pilot', ctrl: 'cpu', tier: level, stocks }], stageDef: ringStage(SAMPLES, 'ba' + seed), seed, stocks, time: (secs || 90) * 60 });
  const pl = opts.idle ? () => 0 : basicPlayer(seed); let play0 = -1, selfKO = 0, lastTaken = 0, takenT = -999, lastStocks = S.fighters[1].stocks, koFrame = -1;
  while (S.phase !== 'over' && S.frame < (secs || 90) * 60 + 600) {
    if (play0 < 0 && S.phase === 'play') play0 = S.frame;
    const b = S.fighters[1], p = S.fighters[0];
    S.step([pl(S, p), botInput(S, b)]);
    if (b.taken > lastTaken) { lastTaken = b.taken; takenT = S.frame; }
    if (b.stocks < lastStocks) { lastStocks = b.stocks; if (S.frame - takenT > 420 && p.stocks > 0) selfKO++; }      // after the player is out the match is already decided      // lost a stock with no damage taken for 7 s = fell by itself
    if (koFrame < 0 && p.stocks <= 0) koFrame = S.frame - play0;
  }
  return { S, koSec: koFrame < 0 ? -1 : koFrame / 60, winner: S.result ? S.result.winner : -1, selfKO, botStocks: S.fighters[1].stocks };
}
