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
        T.kd('Digit2'); T.ku('Digit2'); await sleep(300);
        var shown = +getComputedStyle(hot).opacity; chk('hotbar shows after a slot key', shown >= 0.99, shown);
        T.step(400, 1 / 60); await sleep(700);
        chk('hotbar hides again', +getComputedStyle(hot).opacity === 0, getComputedStyle(hot).opacity);

        // 6 one font on every visible HUD element
        T.kd('Digit1'); T.ku('Digit1'); await sleep(300);
        var fams = {}, n = 0;
        Array.prototype.slice.call(hud.querySelectorAll('[class*="sh-"], [class*="gor-"], #ship-chat, #ship-chat *')).forEach(function (el) { if (!vis(el) || !(el.textContent || '').trim() || el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return; n++; fams[getComputedStyle(el).fontFamily] = (fams[getComputedStyle(el).fontFamily] || 0) + 1; });
        chk('one font-family on visible HUD', Object.keys(fams).length <= 1, fams);
        res.visibleTextEls = n;
    } catch (e) { res.pass = false; res.error = String(e && e.stack || e); }
    T.clearKeys();
    return res;
}
