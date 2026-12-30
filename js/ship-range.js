// P04: ship RANGE tiers (gorCoin sink that opens the galaxy). Pure: no DOM, no engine. Range unit = world L (ship length), measured between planet anchors.
// Calibrated on galaxy.json with the pilot layout (js/galaxy-layout.js, PILOT_PLANET_SCALE {4,3}, T0 vibration), distances from metagor (the starter planet):
//   starter system (generative-pieces + its 4 moons) max pair 10,262 L (50-node galaxy, 2026-12-31) -> tier 0 = 12,000
//   2023 PORTFOLIO cluster (plugins, generative pieces)  <= 52,580 L -> tier 1 = 60,000
//   gorcave 226,691 L, web-synth family <= 392,606 L        -> tier 2 = 400,000
//   whole galaxy, max pair 703,257 L                          -> tier 3 = 720,000
export const RANGE_TIERS = [
  { tier: 0, range: 12000 },
  { tier: 1, cost: 200, range: 60000 },
  { tier: 2, cost: 600, range: 400000 },
  { tier: 3, cost: 1500, range: 720000 },
];
export const MAX_TIER = RANGE_TIERS.length - 1;
const clampTier = (t) => { t = t | 0; return t < 0 ? 0 : (t > MAX_TIER ? MAX_TIER : t); };
export const rangeOf = (tier) => RANGE_TIERS[clampTier(tier)].range;
export const costOf = (tier) => (tier >= 1 && tier <= MAX_TIER) ? RANGE_TIERS[tier].cost : null;
// the tier after `tier`, or -1 when maxed
export const nextTierOf = (tier) => { const t = clampTier(tier); return t >= MAX_TIER ? -1 : t + 1; };
// profile -> the next tier it can buy (1..3), or 0 when maxed
export function nextTier(profile) { const n = nextTierOf(profile && profile.range); return n < 0 ? 0 : n; }
// can `coin` buy `tier` (tiers are bought in order: only the next one)? current = the owned tier, default 0
export function canBuy(tier, coin, current) {
  const t = tier | 0, cur = clampTier(current | 0);
  if (t < 1 || t > MAX_TIER || t !== cur + 1) return false;
  return (coin | 0) >= RANGE_TIERS[t].cost;
}
// pure buy: returns { ok, tier, coin, why }; never mutates
export function buy(profile, tier) {
  const cur = clampTier(profile && profile.range), coin = (profile && profile.gor) | 0;
  if ((tier | 0) !== cur + 1 || tier > MAX_TIER) return { ok: false, tier: cur, coin, why: 'order' };
  if (coin < RANGE_TIERS[tier].cost) return { ok: false, tier: cur, coin, why: 'coin' };
  return { ok: true, tier: tier | 0, coin: coin - RANGE_TIERS[tier].cost, why: '' };
}
// ids of planets within range of fromPos {x,y,z}; planets = [{id,x,y,z}] in world units, L = world units per ship length (default 1)
export function reachable(fromPos, tier, planets, L) {
  const r = rangeOf(tier) * (L > 0 ? L : 1), r2 = r * r, out = [];
  for (let i = 0; i < planets.length; i++) {
    const p = planets[i], dx = p.x - fromPos.x, dy = (p.y || 0) - (fromPos.y || 0), dz = (p.z || 0) - (fromPos.z || 0);
    if (dx * dx + dy * dy + dz * dz <= r2) out.push(p.id);
  }
  return out;
}
export const inRange = (fromPos, tier, p, L) => reachable(fromPos, tier, [p], L).length === 1;
export const OUT_OF_RANGE_MSG = 'OUT OF RANGE · upgrade at 7/11';
export const announceText = (tier, n) => 'RANGE TIER ' + tier + ' · ' + n + ' planets in reach';
// non-allocating hot-path check: world distance `d` to a body, ship length L
export const withinRange = (d, tier, L) => d <= rangeOf(tier) * (L > 0 ? L : 1);
