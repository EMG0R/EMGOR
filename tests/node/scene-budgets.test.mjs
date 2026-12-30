// H03 / B-B13: per-look prop triangle budgets for the landed look, from the pure geometry builders in js/ship-planet.js (_props).
// "submitted" = what renderer.info.render.triangles counts (instances x geometry draw range). "effective" = what the rasteriser can see (only the selected variant of a merged
// geometry survives the vertex shader; the rest collapse to a point). Counts are at the tier-3 caps, i.e. the worst case for the look.
import test from 'node:test';
import assert from 'node:assert/strict';
import { _props as P } from '../../js/ship-planet.js';

const tris = (gb) => gb.pos.length / 9;
const byVar = (gb) => { const m = {}; for (let i = 0; i < gb.var_.length; i += 3) m[gb.var_[i]] = (m[gb.var_[i]] || 0) + 1; return m; };
const flora = P.floraGB(), creat = P.creatGB(), rock = P.rockGB(), spore = P.sporeGB(), pad = P.padGB(), bld = P.bldGB();
const fv = byVar(flora), cv = byVar(creat);
const T = 3, CAP = { flora: P.Q_FLORA[T], creat: P.Q_CREAT[T], rock: P.Q_ROCK[T] };
const patch = P.Q_GRID[T] * P.Q_GRID[T] * 2;
const BUDGET = 400000;      // tris on screen at DPR 1, landed look (B-B13)

// look 0 / 1 mix flora variants 0 + 1, look 2 (ice) is variant 3 only; creatures mix all four kinds; pads + buildings: NPAD outposts
const looks = {
  'look 0/1 (stalk + blob)': { floraEff: Math.max(fv[0], fv[1]), floraSub: flora.drawBlob[1] },
  'look 2 (ice spires)': { floraEff: fv[3], floraSub: flora.drawIce[1] },
};
for (const [name, k] of Object.entries(looks)) {
  const prop = {
    flora: [CAP.flora, k.floraEff, k.floraSub], rocks: [CAP.rock, tris(rock), tris(rock)], creatures: [CAP.creat, Math.max(...Object.values(cv)), tris(creat)],
    pads: [P.NPAD, tris(pad), tris(pad)], buildings: [P.NPAD, tris(bld), tris(bld)],
  };
  const eff = patch + Object.values(prop).reduce((s, [n, e]) => s + n * e, 0), sub = patch + Object.values(prop).reduce((s, [n, , u]) => s + n * u, 0);
  test(`${name}: effective ${eff} tris at tier-3 caps (budget <= ${BUDGET})`, (t) => {
    t.diagnostic(`patch ${patch} (${(100 * patch / sub).toFixed(0)}% of submitted) ` + Object.entries(prop).map(([f, [n, e, u]]) => `${f} ${n} x ${u} = ${n * u} (${(100 * n * u / sub).toFixed(0)}%, effective ${n * e})`).join('; '));
    assert.ok(eff <= BUDGET, `${eff} > ${BUDGET}`);
  });
  test(`${name}: submitted ${sub} tris at tier-3 caps (budget <= ${BUDGET}, draw-range trim on)`, () => assert.ok(sub <= BUDGET, `${sub} > ${BUDGET}`));
}

test('flora geometry order: variants 0,1 in [0, t01), ice spires next, unused variant 2 last; ids unchanged', () => {
  const v = []; for (let i = 0; i < flora.var_.length; i += 3) v.push(flora.var_[i]);
  const [b0, bn] = flora.drawBlob, [i0, inn] = flora.drawIce;
  assert.equal(b0, 0); assert.equal(i0, bn); assert.equal(bn, fv[0] + fv[1]); assert.equal(inn, fv[3]);
  assert.ok(v.slice(b0, b0 + bn).every((x) => x === 0 || x === 1), 'blob range holds only variants 0/1');
  assert.ok(v.slice(i0, i0 + inn).every((x) => x === 3), 'ice range holds only variant 3');
  assert.ok(v.slice(i0 + inn).every((x) => x === 2), 'the rest is the unused variant 2');
});

test('untrimmed flora (whole 624-tri buffer x cap) is the known over-budget case the draw range removes', () => {
  const whole = tris(flora) * CAP.flora + CAP.rock * tris(rock) + CAP.creat * tris(creat) + P.NPAD * (tris(pad) + tris(bld)) + patch;
  assert.ok(whole > BUDGET, `untrimmed ${whole} should exceed ${BUDGET} (documents why the trim exists)`);
  assert.ok(spore.pos.length > 0);
});
