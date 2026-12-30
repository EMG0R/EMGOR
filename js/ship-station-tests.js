// ship-station-tests.js — browser scenario for the station 7/11 + docking (B-A25). Not in ship-planet-tests.js (another builder owns it); the manager registers it in tools/test-browser.mjs
//   const m = await import('./js/ship-station-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)
// Steps (synthetic keys only): marker from 3 positions -> gotoStation (beam on) -> Z dock -> deck shelves -> grab + checkout a GOR BALL -> counter GEAR tab has RANGE DRIVE
//   -> grab again with an unpaid cart -> Z launch (busted on the way out) -> control within 2.5 s sim at >= 3 station half-lengths.
import { makeHarness } from './ship-planet-tests.js';
import { STEPS } from './ship-onboard.js';

function sstep(n, dt) { var nr = window.EMGOR_NORENDER; window.EMGOR_NORENDER = 1; try { for (var i = 0; i < n; i++) window.EMGOR_GALAXY.step(dt || 0.016); } finally { window.EMGOR_NORENDER = nr; } }      // W4d: fixed-dt sync step (draw skipped) so the suite reads the same under --live
export async function run(engine, ship, opts) {
    var T = makeHarness(engine, ship, opts || {}), res = { pass: true, checks: {} }, L, S, i, pf, dt = 0.016;
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    function key(c) { T.kd(c); T.ku(c); sstep(3); }
    function owned(id) { var n = 0; ship.dbg.profile().items.forEach(function (r) { if (r.id === id) n += r.n; }); return n; }
    await T.setup(); L = T.L(); T.clearSpace(); T.fly(); await T.pause();
    S = ship.station; pf = ship.dbg.profile();
    chk('station exists', !!(S && S.shelves));

    // 1. findability: a STATION marker from 3 spread-out positions (seeded, so a failure reproduces), finite distance, never culled, the onboarding step points at its kind
    var seed = 0x7117, rnd = function () { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, mk = [];
    var stepSt = STEPS.filter(function (s) { return s.id === 'station'; })[0];
    for (i = 0; i < 3; i++) {
        var a = rnd() * Math.PI * 2, el = (rnd() - 0.5) * 0.8, r = (1.5 + rnd() * 4) * S.length;
        ship.shipRoot.position.copy(S.pos).add(new engine.THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)).multiplyScalar(r));
        ship.dbg.vel.set(0, 0, 0); sstep(8);
        var m = ship.dbg.markers().filter(function (q) { return q.kind === 'station'; })[0];
        mk.push(m ? { name: m.name, distL: Math.round(m.distL), hide: m.hide, real: Math.round(ship.shipRoot.position.distanceTo(S.mouth.pos) / L) } : null);
    }
    chk('station marker from 3 positions', mk.every(function (m) { return m && /STATION/.test(m.name) && isFinite(m.distL) && m.distL > 0 && !m.hide && Math.abs(m.distL - m.real) <= 0.02 * m.real + 2; }), mk);
    chk('first-steps "find the station" points at the station marker kind', !!stepSt && stepSt.mark === 'station' && /station/i.test(stepSt.title));

    // 2. approach: beam on while Z · DOCK is live, off once docking starts
    T.fly(); ship.dbg.gotoStation(); sstep(12);
    chk('Z · DOCK live + beam visible', ship.dbg.stationState().dock && ship.dbg.launchInfo().beam, ship.dbg.stationState());
    key('KeyZ');
    for (i = 0; i < 1500 && ship.gmode !== 'sfoot'; i++) sstep(1);
    chk('docked on the deck', ship.dbg.stationState().sk === 'deck');
    chk('beam hidden once docking starts', !ship.dbg.launchInfo().beam);
    sstep(120); chk('landing lights done', ship.dbg.stationState().lt === 0);

    // 3. shelves
    var sh = ship.dbg.shelfState(), ids = sh ? sh.shelves.map(function (q) { return q.id2; }) : [];
    chk('>= 3 shelf bays incl. GOR BALL 1-3, fries, parts', !!sh && sh.shelves.length >= 3 && [1, 2, 3].every(function (t) { return ids.indexOf('gorball-' + t) >= 0; }) && ids.some(function (x) { return /^fries/.test(x); }) && sh.shelves.some(function (q) { return !/^gorball|^fries|^lure/.test(q.id2); }), ids);
    chk('A6 every deck shelf lists >= 1 item (shelfState)', !!sh && sh.shelves.length >= 3 && sh.shelves.every(function (q) { return q.n >= 1; }), sh && sh.shelves.map(function (q) { return q.id2 + ':' + q.n; }));
    var sm = ship.station && ship.station.group && ship.station.group.children.filter(function (m) { return m.name === 'station-shelves'; })[0];
    chk('A6 deck stock is instanced rounded blocks (44 tris each since the ship-look flat-face rounded box, was 48; not a 12-tri box)', !!sm && sm.geometry.attributes.position.count / 3 === 44 && sm.instanceColor && sm.count >= 24, sm && { trisPerBlock: sm.geometry.attributes.position.count / 3, count: sm.count });
    pf.gor = 1000;
    var gi = ids.indexOf('gorball-1'), n0 = owned('gorball-1'), g0 = pf.gor;
    chk('walk to the GOR BALL rack', ship.dbg.gotoShelf(gi)); sstep(4);
    chk('prompt names the shelf', ship.dbg.stationState().near === 'shelf', ship.dbg.stationState().near);
    key('KeyF');
    var s1 = ship.dbg.shelfState();
    chk('F grabs: cart 1, stock -1, item in pack', s1.cart === 1 && s1.shelves[gi].n === sh.shelves[gi].n - 1 && owned('gorball-1') === n0 + 1, { cart: s1.cart, n: s1.shelves[gi].n, own: owned('gorball-1') - n0 });
    ship.dbg.gotoCounter(); sstep(4);
    chk('counter offers CHECKOUT with a cart', ship.dbg.stationState().near === 'checkout', ship.dbg.stationState().near);
    key('KeyF');
    chk('checkout pays the shelf price, empties the cart', ship.dbg.shelfState().cart === 0 && g0 - pf.gor === sh.shelves[gi].price && owned('gorball-1') === n0 + 1, { paid: g0 - pf.gor, price: sh.shelves[gi].price });

    // 4. counter store: GEAR tab carries the RANGE DRIVE row (P04) on the deck too
    key('KeyF'); chk('F at the counter (empty cart) opens the shop', ship.dbg.stationState().store);
    var tabs = document.querySelector('.sh-store .ss-tabs'); if (tabs && tabs.children[1]) tabs.children[1].click(); sstep(2);
    chk('GEAR tab lists RANGE DRIVE', ship.dbg.shopRows().some(function (r) { return /RANGE DRIVE/.test(r.name); }), ship.dbg.shopRows().map(function (r) { return r.name; }));
    key('KeyF'); chk('shop closed', !ship.dbg.stationState().store);

    // 5. leave with an unpaid cart: busted (items back, fine), then the timed launch
    var g2i = ids.indexOf('gorball-2'), n2 = owned('gorball-2'); g0 = pf.gor;
    ship.dbg.gotoShelf(g2i); sstep(4); key('KeyF');
    chk('grabbed a GREAT GOR BALL (unpaid)', ship.dbg.shelfState().cart === 1 && owned('gorball-2') === n2 + 1);
    ship.dbg.gotoShip(); sstep(20); chk('prompt: launch', ship.dbg.stationState().near === 'ship');
    // W4c-S: the deck uses the planet rule. Prompt names it; F = inside (a station-deck interior, ix.from sfoot) and back; tap Z launches (board), it never enters the interior.
    try { ship.rev25.noInterior = false; } catch (e8) { /* harness */ }
    for (var wk = 0; wk < 100 && !ship.rev25.modReady; wk++) await new Promise(function (r) { setTimeout(r, 100); });
    sstep(24); chk('deck prompt names the rule: Z · BOARD · HOLD LAUNCH · F · INSIDE', /Z\s*·\s*BOARD\s*·\s*HOLD LAUNCH\s*·\s*F\s*·\s*INSIDE/.test(T.text('.gor-prompt')), T.text('.gor-prompt'));
    key('KeyF'); var inI = ship.gmode === 'ifoot'; chk('F at the deck ship -> inside', inI, ship.gmode);
    if (inI) { ship.rev25.leaveInterior(false); sstep(3); }
    chk('back on the deck after the interior', ship.gmode === 'sfoot', ship.gmode);
    ship.dbg.gotoShip(); sstep(20);
    T.kd('KeyZ'); sstep(45); T.ku('KeyZ'); sstep(1);      // W4d: Z on the deck is a HOLD (EH_T 0.6 s) to launch; a tap boards
    var li = ship.dbg.launchInfo(), k = 0;
    chk('launching, T <= 2.5 s', li.mode === 'launching' && li.T <= 2.5, li);
    chk('unpaid cart busted on the way out', ship.dbg.shelfState().cart === 0 && owned('gorball-2') === n2 && pf.gor < g0, { own: owned('gorball-2') - n2, gor: pf.gor - g0 });
    for (; k < 600 && ship.gmode !== 'fly'; k++) sstep(1);
    var simT = (k + 3) * dt, R = S.length / 2, dR = ship.shipRoot.position.distanceTo(S.pos) / R;
    chk('control back within 2.5 s sim', ship.gmode === 'fly' && simT <= 2.5, { simT: +simT.toFixed(2), steps: k });
    chk('... at >= 3 station half-lengths', dR >= 2.995, { R_x: +dR.toFixed(3) });
    chk('ship is moving', ship.dbg.vel.length() > 1 * L, ship.dbg.vel.length() / L);
    res.launch = { simT: +simT.toFixed(2), atR: +dR.toFixed(3), exitUnitsPerS: +ship.dbg.vel.length().toFixed(1) };
    return res;
}
