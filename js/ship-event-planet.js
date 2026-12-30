// P05: daily event planet. Pure: no DOM, no Math.random, no network. Every client with the same planet id list picks the same planet for the same UTC day.
// eventPlanetFor(dateUTC, planetIds) -> id | null     dateUTC = Date or epoch ms; planetIds = eligible ids (caller drops gas giants), any order
// eventBoost() -> { wildDensity, shinyMul, coinMul }
export const NO_REPEAT_DAYS = 21;      // >= 7 required; 21 keeps 60 days well above 40 distinct planets
const ANCHOR = 20000;      // fixed start day (2024-10-04): the pick sequence is one chain replayed from here, so every day agrees with its neighbours

function dayNum(d) { const ms = d instanceof Date ? d.getTime() : +d; return Math.floor(ms / 86400000); }
function mix(a, b) { let h = (a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b)) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0; return (h ^ (h >>> 15)) >>> 0; }

export function eventDay(dateUTC) { return dayNum(dateUTC); }

export function eventPlanetFor(dateUTC, planetIds) {
  const ids = Array.from(new Set((planetIds || []).map(String))).sort();
  const n = ids.length; if (!n) return null;
  const d = dayNum(dateUTC), keep = Math.min(NO_REPEAT_DAYS, n - 1), hist = [];
  let pick = 0;
  for (let day = Math.min(ANCHOR, d); day <= d; day++) {
    const recent = hist.length > keep ? hist.slice(-keep) : hist;
    for (let k = 0; k < 64; k++) { pick = mix(mix(day >>> 0, 0x6e6d67), k) % n; if (recent.indexOf(pick) < 0) break; }
    hist.push(pick); if (hist.length > 64) hist.splice(0, 32);
  }
  return ids[pick];
}

export function eventBoost() { return { wildDensity: 2, shinyMul: 4, coinMul: 1.5 }; }
