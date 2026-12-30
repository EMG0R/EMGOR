// ship-hud-tests.js - browser scenario B-A21 (one HUD skin, one instruction line).
//   const m = await import('./js/ship-hud-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)
// Steps: fresh profile -> W dismisses the START card -> fly, land, step out (real Z presses, as gH1) -> on foot, at rest:
//   1 exactly one instruction element is visible (.sh-qt quest line | .gor-prompt key prompt | .gor-toast.is-hint), the START card is gone
//   2 marker count (.sh-gd.is-on) <= 4
//   3 the planet label (.gor-reveal) is hidden 4.5 s after landing
//   4 the log box shows <= 1 line (newest only) and nothing after the 6 s fade
//   5 the hotbar is hidden at rest and shows after a slot key (Digit2), then hides again after 6 s
//   6 every visible HUD element uses one font-family (getComputedStyle)
import { makeHarness } from './ship-planet-tests.js';

var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

export async function run(engine, ship, opts) {
    opts = opts || {};
    var T = makeHarness(engine, ship, opts), res = { pass: true, checks: {} };
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    function vis(el) {
        if (!el) return false;
        var cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        for (var e = el; e && e.id !== 'ship-hud' && e !== document.body; e = e.parentElement) { var c2 = getComputedStyle(e); if (c2.display === 'none' || +c2.opacity < 0.05) return false; }
        var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && +cs.opacity >= 0.05;
    }
    try {
        await T.setup();
        var hud = document.getElementById('ship-hud');
        // START card: a fresh profile shows it until the player flies (W held > 1.5 s)
        T.kd('KeyW'); T.step(120); T.ku('KeyW'); T.step(5);
        var nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); });
        for (var ni = 0; ni < nodes.length && ni < 4 && ship.gmode !== 'foot'; ni++) {
            var node = nodes[ni]; await T.pause(); T.fly(); T.near(node);
            var d = T.landDir(node); if (!d) continue;
            T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
            for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
            T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
        }
        if (ship.gmode !== 'foot') { chk('reached foot', false, ship.gmode); return res; }
        var t0 = performance.now();
        T.step(60); await sleep(700);

        // 1 one instruction line
        var qt = hud.querySelector('.sh-qt'), pr = hud.querySelector('.gor-prompt'), hints = Array.prototype.slice.call(hud.querySelectorAll('.gor-toast.is-hint'));
        var inst = [qt, pr].concat(hints).filter(vis);
        chk('one instruction element', inst.length === 1, inst.map(function (e) { return e.className + ': ' + (e.textContent || '').slice(0, 50); }));
        var card = hud.querySelector('.gor-toast.is-card'); chk('START card gone', !vis(card));
        // while a key prompt is up the quest line is hidden; with no prompt the quest line is the one line
        chk('prompt xor quest', !(vis(qt) && vis(pr)));

        // 2 markers
        var mk = 0; for (var k = 0; k < 4; k++) { T.step(40); await sleep(120); mk = Math.max(mk, hud.querySelectorAll('.sh-gd.is-on').length); }
        chk('markers <= 4', mk <= 4, mk);

        // 3 planet label: shown on landing for 4 s, hidden after
        var rev = hud.querySelector('.gor-reveal');
        var wait = 4600 - (performance.now() - t0); if (wait > 0) await sleep(wait);
        chk('planet label hidden after 4.5 s', !vis(rev), getComputedStyle(rev).opacity);

        // 4 log box: <= 1 line now, none after the 6 s fade (idle: no new rows)
        var rows = function () { return Array.prototype.slice.call(hud.querySelectorAll('#ship-chat .sc-row')).filter(vis).length; };
        chk('log <= 1 line', rows() <= 1, rows());
        await sleep(7500); T.step(5); await sleep(200);
        chk('log empty after 6 s idle', rows() === 0, rows());

        // 5 hotbar
        var hot = hud.querySelector('.sh-hot'); T.step(400, 1 / 60); await sleep(700);
        chk('hotbar hidden at rest', +getComputedStyle(hot).opacity === 0, getComputedStyle(hot).opacity);
        T.kd('Digit2'); T.ku('Digit2'); var tHot = performance.now(); await sleep(300);
        var shown = +getComputedStyle(hot).opacity; chk('hotbar shows after a slot key', shown >= 0.99, shown);
        T.step(400, 1 / 60); if (window.__LIVE) { var hw = 6600 - (performance.now() - tHot); if (hw > 0) await sleep(hw); } await sleep(700);      // live: 400 frames are 3.3 s at 120 Hz; the 6 s idle timer is wall-clock, so wait real time
        chk('hotbar hides again', +getComputedStyle(hot).opacity === 0, getComputedStyle(hot).opacity);

        // 6 one font on every visible HUD element
        T.kd('Digit1'); T.ku('Digit1'); await sleep(300);
        var fams = {}, n = 0;
        Array.prototype.slice.call(hud.querySelectorAll('[class*="sh-"], [class*="gor-"], #ship-chat, #ship-chat *')).forEach(function (el) { if (!vis(el) || !(el.textContent || '').trim() || el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return; n++; fams[getComputedStyle(el).fontFamily] = (fams[getComputedStyle(el).fontFamily] || 0) + 1; });
        chk('one font-family on visible HUD', Object.keys(fams).length <= 1, fams);
        res.visibleTextEls = n;

        // 7 (W1-S F2) marker truth: every marker distance equals the measured distance from the live feet / ship to the live object, within 1 L, on foot at the ship,
        //   after a teleport of the feet (a pose restore writes hum.pos only) and in landed state. The marker row reads the live objects, not a saved pose.
        var Hh = ship._g.hum, Ll = ship._g.land, Lu = T.L(), Wv = new engine.THREE.Vector3();
        var mkTruth = function (tag) {
            var ms = ship.dbg.markers(), sm = null, i;
            for (i = 0; i < ms.length; i++) if (ms[i].kind === 'ship') sm = ms[i];
            var meas = Hh.w.distanceTo(ship.shipRoot.position) / Lu;
            chk('marker truth ' + tag + ': SHIP marker present', !!sm, ms.map(function (m) { return m.kind; }));
            if (sm) chk('marker truth ' + tag + ': SHIP distance within 1 L of measured', Math.abs(sm.distL - meas) <= 1, { marker: sm.distL, measured: meas });
        };
        T.step(10); mkTruth('on foot');
        var sv = Hh.pos.clone(), tele = Hh.pos.clone().applyAxisAngle(new engine.THREE.Vector3(0, 1, 0), 0.5 * Lu / Math.max(1e-9, Hh.pos.length()) * 400);      // ~400 L around the planet
        Hh.pos.copy(tele); Hh.hr = Hh.gr = Hh.pos.length(); Hh.vv = 0; Hh.w.copy(Hh.pos).applyQuaternion(Ll.node.mesh.quaternion).add(Ll.node.anchor.position); mkTruth('the same frame as a 400 L teleport (no step)'); T.step(2); mkTruth('2 frames after a 400 L teleport');
        Hh.pos.copy(sv); Hh.hr = Hh.gr = Hh.pos.length(); Hh.vv = 0; T.step(2); mkTruth('2 frames after teleporting back');
        T.step(10);

        // 8 (W1-S F3) Z semantics at the ship: tap Z = board (landed), F = inside, F at the hatch does nothing and Z steps out, hold Z = lift off. The prompt names it.
        try { ship.rev25.noInterior = false; } catch (e8) { /* harness */ }
        for (var wk8 = 0; wk8 < 100 && !ship.rev25.modReady; wk8++) await sleep(100);
        var pr8 = function () { T.step(24); return T.text('.gor-prompt'); };
        T.clearKeys(); Hh.pos.copy(sv); Hh.hr = Hh.gr = Hh.pos.length(); Hh.vv = 0; T.step(6);
        chk('Z prompt at the ship on foot names the rule', /Z\s*·\s*BOARD\s*·\s*HOLD LIFT OFF\s*·\s*F\s*·\s*INSIDE/.test(pr8()), T.text('.gor-prompt'));
        T.kd('KeyZ'); T.ku('KeyZ'); T.step(4);
        chk('tap Z at the ship -> landed (never the interior)', ship.gmode === 'landed', ship.gmode);
        chk('landed prompt names Z step out, hold lift off, F inside', /Z\s*·\s*STEP OUT\s*·\s*HOLD LIFT OFF\s*·\s*F\s*·\s*INSIDE/.test(pr8()), T.text('.gor-prompt'));
        T.kd('KeyF'); T.ku('KeyF'); T.step(4);
        chk('F from landed -> ifoot', ship.gmode === 'ifoot', ship.gmode);
        var tg8 = ship.rev25.ixTarget().kind, I8 = ship.rev25.int;
        if (tg8 !== 'hatch' && I8 && I8.hatch) { var hl8 = I8.toLocal(I8.hatch.pos, new engine.THREE.Vector3()); ship.rev25.ik.hp.set(hl8.x, 0, hl8.z); T.step(4); tg8 = ship.rev25.ixTarget().kind; }
        chk('interior hatch target reachable', tg8 === 'hatch', tg8);
        T.kd('KeyF'); T.ku('KeyF'); T.step(2);
        chk('F at the hatch does not leave (target ' + tg8 + ')', tg8 === 'hatch' ? ship.gmode === 'ifoot' : true, ship.gmode);
        if (tg8 === 'hatch') { T.kd('KeyZ'); T.ku('KeyZ'); T.step(4); chk('Z at the hatch -> back to landed', ship.gmode === 'landed', ship.gmode); }
        T.kd('KeyZ'); T.ku('KeyZ'); T.step(4);
        chk('tap Z when landed -> foot', ship.gmode === 'foot', ship.gmode);
        Hh.pos.copy(sv); Hh.hr = Hh.gr = Hh.pos.length(); Hh.vv = 0; T.step(6);
        T.kd('KeyF'); T.ku('KeyF'); T.step(4);
        chk('F at the hatch on foot -> ifoot', ship.gmode === 'ifoot', ship.gmode);
        if (ship.gmode === 'ifoot') { ship.rev25.leaveInterior(false); T.step(3); }
        T.kd('KeyZ'); T.step(200); T.ku('KeyZ'); T.step(3);
        chk('hold Z at the ship on foot -> lift off (fly)', ship.gmode === 'fly', ship.gmode);
        // 9 (W4c-S): the station deck prints the same rule
        T.fly(); T.clearSpace && T.clearSpace(); T.step(4); ship.dbg.gotoStation(); T.step(12); T.kd('KeyZ'); T.ku('KeyZ');
        for (var d9 = 0; d9 < 1500 && ship.gmode !== 'sfoot'; d9++) T.step(1);
        if (ship.gmode === 'sfoot') { T.step(120); ship.dbg.gotoShip(); T.step(24); chk('deck Z prompt names the rule', /Z\s*·\s*BOARD\s*·\s*HOLD LAUNCH\s*·\s*F\s*·\s*INSIDE/.test(T.text('.gor-prompt')), T.text('.gor-prompt')); T.kd('KeyZ'); T.ku('KeyZ'); T.step(30); chk('tap Z on the deck seats: still docked, not launching, not the interior', ship.gmode === 'sfoot' && ship.dbg.stationState().sk === 'deck', ship.dbg.stationState()); chk('seated prompt names step out, hold launch, F inside', /Z\s*·\s*STEP OUT\s*·\s*HOLD LAUNCH\s*·\s*F\s*·\s*INSIDE/.test(T.text('.gor-prompt')), T.text('.gor-prompt')); T.kd('KeyZ'); T.ku('KeyZ'); T.step(30); chk('tap Z again steps out onto the deck', ship.gmode === 'sfoot' && /BOARD/.test(T.text('.gor-prompt')), T.text('.gor-prompt')); T.kd('KeyZ'); T.ku('KeyZ'); T.step(4); T.kd('KeyZ'); T.step(200); T.ku('KeyZ'); T.step(3); chk('hold Z seated launches', ship.gmode === 'launching' || ship.gmode === 'fly', ship.gmode); for (d9 = 0; d9 < 600 && ship.gmode !== 'fly'; d9++) T.step(1); chk('launch ends in flight', ship.gmode === 'fly', ship.gmode); }
        else chk('deck reached', false, ship.gmode);
    } catch (e) { res.pass = false; res.error = String(e && e.stack || e); }
    T.clearKeys();
    return res;
}
