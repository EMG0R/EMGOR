/* galaxy-pal.js - pure (no THREE, no DOM) planet colour families + family roll.
   Moved out of galaxy3d.js verbatim; galaxy3d.js imports it, tests/node/subplanets.test.mjs pins it.
   ONE ramp per family: [deep shadow, low, mid, high, sky] + sea, atmosphere glow, accent (hex ints). */
import { hash32, mulberry32 } from './galaxy-layout.js';

export var PALETTES = [
        { name: 'coral-sea',   ramp: [0x70271A, 0xD96D5A, 0xE78873, 0xF4A28C, 0xFDECE8], sea: 0x2E8C8C, atmo: 0x7DE8F0, acc: 0xFFE3C8 },
        { name: 'gilded',      ramp: [0x523C15, 0xB7852F, 0xD09F3D, 0xE8B84B, 0xF6E5BC], sea: 0x6D4FA3, atmo: 0xF26BD8, acc: 0xFFE9A8 },
        { name: 'mint-rose',   ramp: [0x255C47, 0x5FBF9A, 0x7FD3B0, 0x9FE6C5, 0xEBFAF3], sea: 0xB5496B, atmo: 0xFFA7C4, acc: 0xEAFFF2 },
        { name: 'tide-fire',   ramp: [0x502917, 0xB25A33, 0xC97241, 0xE08B4F, 0xF3D2BB], sea: 0x2FB3A8, atmo: 0x63F2DC, acc: 0xFFC894 },
        { name: 'lav-heath',   ramp: [0x3C2960, 0x8B6FC2, 0xA28AD3, 0xB9A5E3, 0xF0ECF9], sea: 0x7FA893, atmo: 0xD9B8FF, acc: 0xF2E8FF },
        { name: 'ember-ice',   ramp: [0x49131F, 0xA32B44, 0xBD3850, 0xD6455C, 0xEDADB8], sea: 0x3E6C99, atmo: 0xA8D8FF, acc: 0xFF9AA8 },
        { name: 'absinthe',    ramp: [0x404F1A, 0x8FB03A, 0xAAC84D, 0xC4E060, 0xECF5CB], sea: 0x7A4A8C, atmo: 0xE0A8F2, acc: 0xF4FFB8 },
        { name: 'orchard',     ramp: [0x743B1B, 0xDB8E63, 0xE6A379, 0xF2B98F, 0xFCF1E8], sea: 0x2F8C66, atmo: 0x8FF2C2, acc: 0xFFE0C2 },
        { name: 'dune-sky',    ramp: [0x5C4321, 0xC29455, 0xD3AA72, 0xE3C08F, 0xFAF4EB], sea: 0x3573B5, atmo: 0x7FB8FF, acc: 0xFFEFC4 },
        { name: 'rose-quartz', ramp: [0x672A3E, 0xC97A94, 0xD991A6, 0xE8A8B8, 0xFAEBEF], sea: 0x5C6FA8, atmo: 0x93A8F2, acc: 0xFFD8E8 }
];

// family index for a node id: uniform over the ten, same roll as before cdcc583. Every node (child or root) rolls from its OWN id.
export function familyIndexForId(id) {
    return Math.floor(mulberry32(hash32(id + '::family'))() * PALETTES.length);
}

// ── D2 (2026-12-27, built on the plan's recommendation, pending owner eye): children INHERIT the parent's family, re-roll hue + lightness inside it. ──
// A planet whose parent is the black-hole root rolls its family from its own id (unchanged). Any deeper node takes its parent's family and
// shifts the parent's shared hue wobble dh by 9..21.6 degrees (sign seeded) and re-rolls lightness dl; |dh| <= TINT_DH_MAX keeps every descendant inside the family read.
// identityFor(node) needs { id, parentNode } (parentNode.parentNode is null for the root); memoised on node._ident. Pure: no THREE, no DOM.
export const TINT_DH_MAX = 0.09, TINT_DL_MAX = 0.08, CHILD_DH_MIN = 0.025, CHILD_DH_SPAN = 0.035;
export function identityFor(node) {
    if (node._ident) return node._ident;
    var own = mulberry32(hash32(node.id + '::tint')), dh = (own() - 0.5) * 0.05, dl = (own() - 0.5) * 0.08, famIdx;
    var p = node.parentNode, pId = p && p.parentNode ? identityFor(p) : null;       // parent is a planet (not the root)
    if (pId) {
        var cr = mulberry32(hash32(node.id + '::child-tint')), s = cr() < 0.5 ? -1 : 1, off = CHILD_DH_MIN + cr() * CHILD_DH_SPAN;
        dh = pId.dh + s * off;
        if (Math.abs(dh) > TINT_DH_MAX) dh = pId.dh - s * off;
        dl = Math.max(-TINT_DL_MAX, Math.min(TINT_DL_MAX, pId.dl + (cr() - 0.5) * 0.08));
        famIdx = pId.famIdx;
    } else famIdx = familyIndexForId(node.id);
    node._ident = { famIdx: famIdx, dh: dh, dl: dl };
    return node._ident;
}
