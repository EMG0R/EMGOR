// ship-profile.js — pure profile migration (no DOM / THREE): fills every missing field with its default, keeps unknown fields untouched.
// Used by js/ship.js and tests/node/save-compat.test.mjs.
import * as ITM from './ship-items.js';
import * as RNG from './ship-range.js';
import * as PKC from './pokemans-catch.js';
import * as OB from './ship-onboard.js';

export const SCHEMA_V = 2;      // v2 = gorCoin (profile.gor, migrated from units), stacks may carry a full item (rec.it), pets / pens
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

export function migrateProfile(p) {
    var o = (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    var legacy = !(o.v >= 2);
    if (!(o.v >= 1)) o.v = SCHEMA_V;
    if (legacy) { o.gor = Math.max(0, (o.gor | 0) || (o.units | 0)); o.v = SCHEMA_V; }      // rev 25: units -> gorCoin (the old field stays untouched)
    o.gor = Math.max(0, o.gor | 0);
    if (typeof o.color !== 'number') o.color = null;
    if (typeof o.hull !== 'string') o.hull = 'hauler';
    if (!o.upgrades || typeof o.upgrades !== 'object') o.upgrades = {};
    if (!o.weapon || typeof o.weapon !== 'object' || !o.weapon.stats) o.weapon = null;           // rev 20: the equipped weapon (a generateWeapon() object) and every one owned
    if (!Array.isArray(o.weapons)) o.weapons = [];
    o.weapons = o.weapons.filter(function (w) { return w && typeof w === 'object' && w.stats && w.id; }).slice(-24);
    o.kills = Math.max(0, o.kills | 0); o.bestWave = Math.max(0, o.bestWave | 0); 
    if (!o.shards || typeof o.shards !== 'object' || Array.isArray(o.shards)) o.shards = { day: '', ids: [] };      // rev 22: taken shard ids, reset when the date key changes
    if (typeof o.shards.day !== 'string') o.shards.day = '';
    if (!Array.isArray(o.shards.ids)) o.shards.ids = [];
    if (!o.tstock || typeof o.tstock !== 'object' || Array.isArray(o.tstock) || typeof o.tstock.day !== 'string' || !o.tstock.m || typeof o.tstock.m !== 'object') o.tstock = { day: '', m: {} };      // consistency: station stock persists per UTC day like the village's
    o.shieldTier = clamp(o.shieldTier | 0, 0, 3); o.engineTier = clamp(o.engineTier | 0, 0, 3);
    o.range = clamp(o.range | 0, 0, RNG.MAX_TIER);      // P04: ship RANGE tier bought at the 7/11 (0 = starter system only); old saves load as 0
    if (!o.hubs || typeof o.hubs !== 'object' || Array.isArray(o.hubs)) o.hubs = {};      // mob hub state per planet id (hub.serialize())
    if (!o.vill || typeof o.vill !== 'object' || Array.isArray(o.vill)) o.vill = {};      // village trade stock per planet id (village.serialize())
    if (!Array.isArray(o.items)) o.items = [];       // rev 23: inventory stacks {id, seed, n, d (dealer variant)}
    o.items = o.items.filter(function (r) { return r && typeof r === 'object' && typeof r.id === 'string' && r.n > 0 && (typeof r.seed === 'number' || (r.it && typeof r.it === 'object')); }).map(function (r) { var q = { id: r.id, seed: (r.seed >>> 0) || 0, n: Math.min(9999, r.n | 0), d: r.d ? 1 : 0 }; if (r.it && typeof r.it === 'object') q.it = r.it; return q; }).slice(-400);
    if (!Array.isArray(o.petPens)) o.petPens = [];    // rev 25: pet items living in the pens (index = pen)
    o.petPens = o.petPens.slice(0, 4);
    if (!Array.isArray(o.taken)) o.taken = [];        // rev 25: tamed creatures hidden on their planet [{n: planet id, x,y,z: planet-local}]
    o.taken = o.taken.filter(function (t) { return t && typeof t.n === 'string' && (typeof t.id === 'string' || isFinite(t.x + t.y + t.z)); }).slice(-40);      // rev 26: {n: planet id, id: ps creature id, k: kind}; old {x,y,z,c} entries are kept but no longer hide anything
    if (!o.suit || typeof o.suit !== 'object' || Array.isArray(o.suit)) o.suit = {};      // rev 27: on-foot suit tiers 0..3 (7/11 GEAR tab + crafted kits)
    ['jetpack', 'scanner', 'sprint', 'storage'].forEach(function (k) { o.suit[k] = clamp(o.suit[k] | 0, 0, 3); });
    if (!Array.isArray(o.disc)) o.disc = [];      // rev 27: my discoveries [{k: kind, id, name, by}] (observation-room plaques)
    o.disc = o.disc.filter(function (d) { return d && typeof d.id === 'string' && typeof d.k === 'string'; }).slice(-120);
    if (!Array.isArray(o.hulls)) o.hulls = ['hauler'];      // rev 28: owned hull kinds (shipyard)
    o.hulls = o.hulls.filter(function (h, i, a) { return typeof h === 'string' && a.indexOf(h) === i; }).slice(0, 6);
    if (o.hulls.indexOf(o.hull) < 0) o.hulls.push(o.hull);
    if (!Array.isArray(o.mined)) o.mined = [];      // rev 28: mined rocks [[id, respawn epoch ms]]
    o.mined = o.mined.filter(function (m) { return Array.isArray(m) && isFinite(m[0]) && isFinite(m[1]); }).slice(-200);
    if (!o.moods || typeof o.moods !== 'object' || Array.isArray(o.moods)) o.moods = {};      // rev 28: npc id -> mood -2..2
    o.savedAt = isFinite(o.savedAt) ? +o.savedAt : 0;      // rev 27: last local change (relay profile sync picks the newer side)
    if (!o.harv || typeof o.harv !== 'object' || Array.isArray(o.harv)) o.harv = {};      // rev 25: harvested resource nodes {id:{n,at}} (the world respawns them 20 min after `at`)
    o.visits = Math.max(0, o.visits | 0);             // Burger House visits (every 3rd offers a recruit)
    o.pens = Math.max(0, o.pens | 0);
    if (!o.dex || typeof o.dex !== 'object' || !o.dex.seen || typeof o.dex.seen !== 'object' || Array.isArray(o.dex.seen)) o.dex = { seen: {} };      // Q25: species seen (pokemans-dex.note)
    if (!Array.isArray(o.dexDone)) o.dexDone = [];      // P03: planet labels whose DEX reached 100 % (reward paid once)
    if (!Array.isArray(o.pokemans)) o.pokemans = [];  // Q12: every caught mon (full data, js/pokemans-catch.js makeMon); party / pen hold their ids
    o.pokemans = o.pokemans.filter(function (m) { return m && typeof m === 'object' && typeof m.id === 'string' && m.sp && m.ind; }).slice(-PKC.PARTY_MAX);
    if (!Array.isArray(o.party)) o.party = [];       // POKEDEX roster: every caught mon id, unlimited; the ACTIVE one (activeMon) follows you
    if (!Array.isArray(o.pen)) o.pen = [];           // overflow mon ids
    o.party = o.party.filter(function (x) { return typeof x === 'string'; }).concat(o.pen.filter(function (x) { return typeof x === 'string'; })).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, PKC.PARTY_MAX); o.pen = [];      // legacy pen ids fold into the one roster
    if (typeof o.activeMon !== 'string') o.activeMon = '';
    o.lureUntil = Math.max(0, +o.lureUntil || 0);    // Q12: Burger House lure fries: +catch chance until this epoch ms
    if (!Array.isArray(o.quests)) o.quests = [];     // rev 26: active quests (ship-quests.js objects + acceptedAt / expiresAt), max 3
    o.quests = o.quests.filter(function (q) { return q && typeof q === 'object' && typeof q.id === 'string' && Array.isArray(q.steps); }).slice(0, 3);
    if (!Array.isArray(o.qdone)) o.qdone = [];
    o.qdone = o.qdone.filter(function (x) { return typeof x === 'string'; }).slice(-80);
    if (!o.onb || typeof o.onb !== 'object' || Array.isArray(o.onb)) { var oldP = (o.created > 0) || (o.kills | 0) > 0 || (o.bestWave | 0) > 0; o.onb = { step: oldP ? 4 : 0, done: !!oldP, res: !!oldP, npc: !!oldP }; }      // rev 26: onboarding flags (only a brand-new profile sees the prompts)
    o.onb.c = OB.norm(o.onb.c, !!o.onb.done);      // Q26: first-steps chain (done profiles skip it)
    if (!Array.isArray(o.known)) o.known = [];       // rev 23: learned lingo words
    o.known = o.known.filter(function (w) { return typeof w === 'string'; }).slice(0, 400);
    o.glowUntil = (typeof o.glowUntil === 'number' && isFinite(o.glowUntil)) ? o.glowUntil : 0;     // rev 23: fries glow expiry (epoch ms)
    if (!(o.created > 0)) {      // brand-new profile: starter kit = 3 basic GOR BALLS + the POKEDEX
        o.items.push({ id: 'gorball-1', seed: 1201, n: 3, d: 0, it: JSON.parse(JSON.stringify(ITM.GORBALL_TIERS[0])) });
        o.items.push({ id: 'pokedex', seed: 1300, n: 1, d: 0, it: JSON.parse(JSON.stringify(ITM.POKEDEX)) });
    } else if (o.pokemans.length && !o.items.some(function (r) { return r.id === 'pokedex'; })) o.items.push({ id: 'pokedex', seed: 1300, n: 1, d: 0, it: JSON.parse(JSON.stringify(ITM.POKEDEX)) });      // older saves that already caught something get the POKEDEX
    if (!(o.created > 0)) o.created = Date.now();
    return o;
}
