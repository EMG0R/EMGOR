// ladder harness: pooled 4-fighter, both-slot duels between CPU tiers (number) and the scripted human ('human'). Not a test file.
import { createMatch, botInput, ringStage } from '../../js/smash-engine.js';
import { SAMPLES, dummyInput } from './smash-arena.mjs';
import { humanInput } from './smash-human.mjs';
export const FIDS = ['pilot', 'swift', 'hauler', 'ranger'];
const slotOf = (k, fid) => (k === 'dummy' || k === 'human' ? { fid, ctrl: 'net', stocks: 2 } : { fid, ctrl: 'cpu', tier: k, stocks: 2 });
const inputOf = (k, S, f) => (k === 'dummy' ? dummyInput(S, f) : k === 'human' ? humanInput(S, f) : botInput(S, f));
// one 2-stock match, a on slot 0, b on slot 1; returns 0 / 1 / -1 (timeout draw: decided on stocks then damage taken)
export function duel(a, b, seed, fidA, fidB, secs) {
  secs = secs || 120;
  const S = createMatch({ players: [slotOf(a, fidA), slotOf(b, fidB || fidA)], stageDef: ringStage(SAMPLES, 'm' + seed), seed, stocks: 2, time: secs * 60 });
  const k = [a, b];
  while (S.phase !== 'over' && S.frame < secs * 60 + 400) S.step(S.fighters.map((f, i) => inputOf(k[i], S, f)));
  const r = S.result; return !r || r.winner < 0 ? -1 : r.winner;
}
// win rate of `a` over `b` across n matches: n/2 per slot, fighters rotated (same fighter both sides). Draws count half.
export function winRate(a, b, n, secs) {
  let w = 0;
  for (let i = 0; i < n; i++) {
    const fid = FIDS[i % 4], seed = 100 + i * 37, flip = (i >> 2) & 1;
    const r = flip ? duel(b, a, seed, fid, fid, secs) : duel(a, b, seed, fid, fid, secs);
    if (r < 0) w += 0.5; else if ((r === 0) === !flip) w += 1;
  }
  return w / n;
}
export function table(kinds, n, secs) { return kinds.map((a) => kinds.map((b) => (a === b ? null : winRate(a, b, n, secs)))); }
