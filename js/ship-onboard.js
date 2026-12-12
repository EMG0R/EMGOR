// ship-onboard.js — Q26 first-five-minutes chain for NO MANS GOR. Pure data + reducers, no three.js, node-testable.
//   A new profile walks a 7-step chain; each step is one quest-board (tracker) entry with an optional HUD marker kind.
//   Steps are predicates over a snapshot of the game, so the chain can never get stuck on a missed event and skips ahead
//   when the profile already did the thing. State lives on profile.onb.c = { i: step index, won: bool, card: bool }.
//   snap = { planet, landed, beacon, ball, caught, won, station, village, noVillage }  (all booleans, cumulative where the game keeps it)
export const STEPS = [
  { id: 'planet', title: 'Reach a planet', text: 'Fly to the glowing pad. [W] go, [Z] land', mark: '7/11', when: 'fly' },
  { id: 'land', title: 'Land', text: 'Slow to under 3 L over the pad. [Z] land', mark: '7/11', when: 'fly' },
  { id: 'beacon', title: 'Walk to the beacon', text: '[Z] step out. Walk to the 7/11 beacon', mark: '7/11', when: 'any' },
  { id: 'ball', title: 'Buy a GOR BALL', text: '[F] at the 7/11 counter. Buy a GOR BALL', mark: '7/11', when: 'any' },
  { id: 'village', title: 'Visit the village', text: 'Walk to the village. Follow the house marker', mark: 'village', when: 'any' },
  { id: 'catch', title: 'Catch one', text: 'Hurt a creature [F], then throw the ball [B]', mark: 'creature', when: 'any' },
  { id: 'fight', title: 'Win a fight', text: 'Walk up to a villager. [F] twice to fight', mark: 'village', when: 'any' },
  { id: 'station', title: 'Find the station', text: 'Fly to the 7/11 station marker. [Z] dock', mark: 'station', when: 'fly' },
];
// [K] marks a key: the HUD draws it as a key cap. Text stays imperative, two lines at most, no exclamation marks.
export const FAR_TEXT = 'The 7/11 is far. [Z] board, fly low to its marker, land beside it, [Z] step out';
// B-A17: nov = the planet you stand on has no village in its spec. The VISIT THE VILLAGE step is then skipped (stepDone) and the FIGHT step talks about anyone, with no village marker.
export const NOV_FIGHT_TEXT = 'Walk up to anyone nearby. [F] twice to fight';
export function textOf(s, far, nov) { return s ? (far && s.id === 'beacon' ? FAR_TEXT : (nov && s.id === 'fight' ? NOV_FIGHT_TEXT : s.text)) : ''; }
export const START_CARD = ['[W] fly to the glowing pad. [Z] land', 'Steer with the mouse', '[F] fight. [T] talk'];
// E2 grace: a fresh profile has no hostile activity for GRACE_S seconds of flight and never while the chain is before the station step
export const GRACE_S = 300, GRACE_STEPS = 7;

export function fresh(done) { return { i: done ? STEPS.length : 0, won: !!done, card: !!done, gt: done ? 1e9 : 0, sp: !!done }; }
export function grace(c) { return !!c && (c.gt < GRACE_S || c.i < GRACE_STEPS); }
export function norm(c, done) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return fresh(done);
  c.i = Math.max(0, Math.min(STEPS.length, c.i | 0)); c.won = !!c.won; c.card = !!c.card;
  if (done) c.i = STEPS.length;      // chains saved before the VILLAGE step was added ended at 7: a finished profile stays finished
  c.gt = typeof c.gt === 'number' && isFinite(c.gt) ? Math.max(0, c.gt) : 1e9; c.sp = c.sp === undefined ? true : !!c.sp;      // saves from before E2 have neither: no grace, no starter spawn
  return c;
}
export function finished(c) { return !c || c.i >= STEPS.length; }
function stepDone(id, s) {
  if (id === 'planet') return !!(s.planet || s.landed);
  if (id === 'land') return !!s.landed;
  if (id === 'beacon') return !!(s.beacon || s.ball || s.caught);
  if (id === 'ball') return !!(s.ball || s.caught);
  if (id === 'village') return !!(s.village || s.noVillage || s.caught || s.won);
  if (id === 'catch') return !!s.caught;
  if (id === 'fight') return !!s.won;
  if (id === 'station') return !!s.station;
  return false;
}
// advance as far as the snapshot allows -> number of steps gained (0 = nothing changed)
export function advance(c, snap) {
  let n = 0;
  while (c.i < STEPS.length && stepDone(STEPS[c.i].id, snap || {})) { c.i++; n++; }
  return n;
}
export function current(c) { return c && c.i < STEPS.length ? STEPS[c.i] : null; }
export function markKind(c, nov) { const s = current(c); return s ? (nov && s.mark === 'village' ? '' : s.mark) : ''; }
// tracker entry: [title line, objective line]
export function entry(c, far, nov) {
  const s = current(c); if (!s) return null; const t = textOf(s, far, nov);
  return ['FIRST STEPS ' + (c.i + 1) + '/' + STEPS.length + ' · ' + s.title, t];
}
