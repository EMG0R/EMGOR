/* ship-fov.js - the one place the game's vertical FOV is decided. Pure: mode in, degrees out.
   galaxy / station / landed / docking = base (42) · foot (incl. fight: the fight camera is positioned, never zoomed) = 55 · fly = base + 8 + adds, capped at 62. */
export var FOV_FOOT = 55, FOV_FLY_ADD = 8, FOV_FLY_CAP = 62;
export function targetFov(p) {
  var base = p.base, f;
  if (p.mode === 'foot') return FOV_FOOT;
  if (p.mode !== 'fly') return base;
  f = base + FOV_FLY_ADD + (p.boost || 0) + (p.pulse || 0) + (p.focus || 0) + (p.kick || 0) + (p.atm || 0) + (p.planet || 0) + ((p.sty || 1) - 1) * base;
  return f < base ? base : (f > FOV_FLY_CAP ? FOV_FLY_CAP : (f === f ? f : base));
}
// B-A19 (A34 "game got all zoomed in"): the FOV table. foot = FOV_FOOT + indoor widen (0..FOV_INDOOR_ADD, ship-foot CAM.INDOOR_FOV via S.fovAdd); every other mode >= base. Jetpack adds nothing (one camera for foot / jet).
export var FOV_INDOOR_ADD = 8;
export function footFov(add) { add = +add; return FOV_FOOT + (add > 0 ? (add > FOV_INDOOR_ADD ? FOV_INDOOR_ADD : add) : 0); }
export function fovRange(mode, base) { return mode === 'foot' ? [FOV_FOOT, FOV_FOOT + FOV_INDOOR_ADD] : mode === 'fly' ? [base, FOV_FLY_CAP] : [base, base]; }
