// ship-subplanet-tests.js - browser scenario B-A27 / A26 (subplanets as the menu structure; galaxy colours independent of in-game state).
//   const m = await import('./js/ship-subplanet-tests.js'); await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP)
// Steps: 1 focus a parent with children: listChildren == galaxy.json, the UI child list (labels) is a non-empty subset of those children;
//        2 click a child label -> the galaxy enters it (focus for a system, panel for a leaf);
//        3 sample 5 child planets in the galaxy view (mean colour over a disc) + every colour uniform;
//        4 ship.enter, approach a child so ship.ps.active == child, exit;
//        5 same view: colour uniforms identical (exact) and sampled colours within TOL (8/255) per channel.
import { makeHarness } from './ship-planet-tests.js';

var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
var TOL = 8;

export async function run(engine, ship, opts) {
    opts = opts || {};
    var T = makeHarness(engine, ship, opts), res = { pass: true, checks: {} }, G = window.EMGOR_GALAXY, w;
    function chk(name, ok, info) { res.checks[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; if (!ok) res.pass = false; }
    var data = await (await fetch('galaxy.json', { cache: 'no-cache' })).json();
    var kidsOf = function (id) { return data.nodes.filter(function (n) { return n.parent === id; }).map(function (n) { return n.id; }); };
    var byId = {}; engine.drawOrder.forEach(function (n) { byId[n.id] = n; });
    function frames(n) { for (var i = 0; i < n; i++) G.step(0.05); }
    async function viewAt(route) { location.hash = '#' + route; await sleep(150); frames(200); }
    var cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    function unis(nodes) {
        return nodes.map(function (n) {
            var o = {}, u = n.mesh.material.uniforms;
            for (var k in u) { var v = u[k].value; if (v && v.isColor) o[k] = v.getHex(); else if (typeof v === 'number') o[k] = +v.toFixed(4); else if (v && v.toArray) o[k] = v.toArray().map(function (q) { return +q.toFixed(4); }); }
            return o;
        });
    }
    // mean colour over a disc of 21 points (centre + rings at 0.35 / 0.65 of the on-screen radius): a visit shifts the terrain spin phase
    // (spinLag grows in flight, intended), so single pixels differ; the family colour does not. Clock frozen so orbits do not drift between samples.
    function grab(nodes) {
        G.step(1e-6); var el = engine.renderer.domElement, k = el.width / (el.clientWidth || el.width);
        cv.width = el.width; cv.height = el.height; cx.drawImage(el, 0, 0);       // same task as the render: the drawing buffer is still valid
        return nodes.map(function (n) {
            var acc = [0, 0, 0], c = 0, pts = [[0, 0]];
            for (var j = 0; j < 10; j++) { var an = j / 10 * 6.2832; pts.push([Math.cos(an) * 0.35, Math.sin(an) * 0.35]); pts.push([Math.cos(an + 0.3) * 0.65, Math.sin(an + 0.3) * 0.65]); }
            pts.forEach(function (q) { var x = Math.round((n.sx + q[0] * n.sr) * k), y = Math.round((n.sy + q[1] * n.sr) * k); if (x < 0 || y < 0 || x >= el.width || y >= el.height) return; var d = cx.getImageData(x, y, 1, 1).data; acc[0] += d[0]; acc[1] += d[1]; acc[2] += d[2]; c++; });
            return c ? acc.map(function (v) { return Math.round(v / c); }) : [0, 0, 0];
        });
    }
    function sample(nodes) {
        engine.setClock(function () { return 12.5; }); frames(120); G.step(1e-6);
        var out;
        for (var tr = 0; tr < 4; tr++) { out = grab(nodes); if (out.some(function (p) { return p[0] + p[1] + p[2] > 0; })) break; frames(2); }      // a black readback = the buffer was already presented: render again
        engine.setClock(null); return out;
    }

    var cands = engine.drawOrder.filter(function (n) { return n.kids.length >= 3 && n.parentNode; });
    var parent = cands.find(function (n) { return n.id === 'emgor.archive.generative-pieces'; }) || cands[0];
    if (!parent) { chk('a parent with children exists', false); return res; }
    var want = kidsOf(parent.id);
    chk('listChildren == galaxy.json children', JSON.stringify(G.listChildren(parent.id).slice().sort()) === JSON.stringify(want.slice().sort()), { got: G.listChildren(parent.id).length, want: want.length });

    // 1. enter the parent system; the UI child list
    if (ship.state === 'piloting') { ship.exit(); for (w = 0; w < 100 && ship.state === 'piloting'; w++) await sleep(50); }
    await viewAt('/'); await viewAt(parent.route);
    chk('parent focused', G.state.focus === parent.id, G.state.focus);
    var shown = Array.from(document.querySelectorAll('.planet-label')).filter(function (e) { return e.style.display !== 'none'; }).map(function (e) { return e.getAttribute('href').replace(/^#/, ''); });
    var wantRoutes = want.map(function (id) { return byId[id].route; });
    chk('UI child list non-empty and within galaxy.json children', shown.length > 0 && shown.every(function (r) { return wantRoutes.indexOf(r) >= 0; }), { shown: shown.length, want: wantRoutes.length });
    var shownIds = want.filter(function (id) { return shown.indexOf(byId[id].route) >= 0; });

    // 2. click a child label: the galaxy enters the child (focus for a system, panel for a leaf)
    var kid = byId[shownIds.find(function (id) { return !byId[id].kids.length && !byId[id].launch; }) || shownIds[0]];
    if (kid) {
        var lab = Array.from(document.querySelectorAll('.planet-label')).find(function (e) { return e.getAttribute('href') === '#' + kid.route; });
        lab.click(); await sleep(150); frames(60);
        var st = G.state;
        chk('child label enters the child', st.focus === kid.id || st.overlay === kid.id, { focus: st.focus, overlay: st.overlay, kid: kid.id });
        var cl = document.querySelector('[data-ov-close]'); if (cl && st.overlay) cl.click();
    } else chk('child label enters the child', false, 'no shown child');

    // 3. galaxy-view samples (parent system, child centres)
    await viewAt('/'); await viewAt(parent.route);
    var pick = want.map(function (id) { return byId[id]; }).filter(function (n) { return !n.behind && n.sr > 3 && n.sx > 0 && n.sy > 0 && n.sx < innerWidth && n.sy < innerHeight; }).slice(0, 5);
    chk('>= 3 child planets visible to sample', pick.length >= 3, pick.length);
    var lag0 = engine.spinLag(), u0 = unis(pick), s0 = sample(pick);

    // 4. fly in, make the child ps.active, exit
    await T.setup(); if (T.clearSpace) T.clearSpace();
    var target = pick.find(function (n) { try { return n.mesh.material.uniforms.uSeed && T.reachable(n) && !T.isGas(n); } catch (e) { return false; } });
    if (!target) chk('ship.ps.active == child', false, 'no reachable terra child among the sampled');
    else { T.fly(); T.near(target); T.step(20); chk('ship.ps.active == child', ship.ps.active === target, ship.ps.active && ship.ps.active.id); T.fly(); }
    ship.exit(); for (w = 0; w < 600 && ship.state === 'piloting'; w++) T.step(1); await sleep(300);
    chk('back in the galaxy view', ship.state !== 'piloting', ship.state);
    await viewAt('/'); await viewAt(parent.route);

    // 5. same view again
    engine.spinLag(lag0);      // W4b: a visit grows the terrain spin lag (intended: the globes keep turning while piloting). A disc mean over a spinning terrain moves with that phase (measured 10-16 / 255 on the D2 palettes), which is not a colour change: compare at the phase the before-sample had.
    var u1 = unis(pick), s1 = sample(pick), md = 0, per = [];
    chk('planet shader uniforms (colours, seeds, light) identical after the visit', JSON.stringify(u0) === JSON.stringify(u1), JSON.stringify(u0) === JSON.stringify(u1) ? 0 : { before: u0, after: u1 });
    s0.forEach(function (a, i) { var d = Math.max(Math.abs(a[0] - s1[i][0]), Math.abs(a[1] - s1[i][1]), Math.abs(a[2] - s1[i][2])); per.push(d); if (d > md) md = d; });
    chk('galaxy-view colours unchanged after the visit (disc mean, max channel delta <= ' + TOL + ')', md <= TOL, { maxDelta: md, per: per, before: s0, after: s1 });
    res.parent = parent.id; res.child = target && target.id;
    return res;
}
