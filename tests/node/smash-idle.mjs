// idle-frame probe: longest run of consecutive frames where the CPU stands in 'idle' with an empty input while a live foe is in play. Not a test file.
import { createMatch, botInput, ringStage } from '../../js/smash-engine.js';
import { SAMPLES } from './smash-arena.mjs';
import { humanInput } from './smash-human.mjs';
import { FIDS } from './smash-ladder.mjs';
export function idleRuns(tier, foe, n, secs) {
  let worst = 0, total = 0, over10 = 0, frames = 0;
  for (let i = 0; i < n; i++) {
    const fid = FIDS[i % 4], S = createMatch({ players: [{ fid, ctrl: 'cpu', tier, stocks: 2 }, foe === 'human' ? { fid, ctrl: 'net', stocks: 2 } : { fid, ctrl: 'cpu', tier: foe, stocks: 2 }], stageDef: ringStage(SAMPLES, 'i' + i), seed: 100 + i * 37, stocks: 2, time: secs * 60 });
    let run = 0;
    while (S.phase !== 'over' && S.frame < secs * 60 + 400) {
      const f = S.fighters[0], m = botInput(S, f);
      S.step([m, foe === 'human' ? humanInput(S, S.fighters[1]) : botInput(S, S.fighters[1])]);
      if (S.phase === 'play') frames++;
      const o = S.fighters[1];
      if (S.phase === 'play' && m === 0 && f.state === 'idle' && f.grounded && o.stocks > 0 && o.state !== 'dead' && o.state !== 'out' && o.state !== 'respawn') run++;
      else { if (run > 10) over10++; if (run > worst) worst = run; total += run; run = 0; }
    }
  }
  return { worst, over10, idleShare: +(total / Math.max(1, frames)).toFixed(3) };
}
