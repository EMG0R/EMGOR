// Headless page check (node, no browser, no internet): loads static/app.js against a minimal DOM shim and the REAL web server (+ fake engine) given as argv[2].
// Verifies: every schema param is placed and rendered by some section/sub-tab, every FX engage pad becomes a momentary pad, enum names resolve, live events move controls,
// own-write echo, and zero idle work (no timers, no animation frames) once nothing changes.
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const base = process.argv[2];
let pass = 0, fail = 0;
function ck(c, m) { if (c) pass++; else { fail++; console.log('FAIL:', m); } }

// ---------- DOM shim
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.parent = null; this.className = ''; this.dataset = new Proxy({}, { set: (t, k, v) => { t[k] = String(v); return true; } }); this.style = {}; this.handlers = {}; this._text = ''; this.value = ''; this.offsetWidth = 1; this.title = ''; this.id = ''; }
  get firstChild() { return this.children[0] || null; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; return c; }
  insertBefore(c, ref) { const i = ref ? this.children.indexOf(ref) : -1; c.parent = this; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }
  fire(t, ev) { (this.handlers[t] || []).forEach(f => f(Object.assign({ target: this, preventDefault() {}, button: 0, pointerId: 1, clientY: 0 }, ev || {}))); }
  setPointerCapture() {} focus() {} select() {}
  getContext() { return new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } }); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  walk(f) { f(this); this.children.forEach(c => c.walk(f)); }
}
const html = fs.readFileSync(path.join(__dirname, '..', 'static', 'index.html'), 'utf8');
const byId = {}; (html.match(/id="([^"]+)"/g) || []).forEach(m => { const id = m.slice(4, -1); const n = new Node('div'); n.id = id; byId[id] = n; });
let timers = 0, rafs = 0, rafQ = [], tq = [];
const doc = { getElementById: id => byId[id], createElement: t => new Node(t), addEventListener() {}, hidden: false };
let esInst = null;
class ES { constructor(u) { this.url = u; this.l = {}; esInst = this; } addEventListener(t, f) { this.l[t] = f; } }
const win = {
  fetch: (p, o) => fetch(base + p, o), EventSource: ES, localStorage: { getItem: () => null, setItem() {} }, devicePixelRatio: 1,
  setTimeout: (f, ms) => { timers++; const h = { f, cancel: false }; tq.push(h); return h; }, requestAnimationFrame: f => { rafs++; rafQ.push(f); },
  addEventListener() {},
};
global.__PMOR_NO_BOOT = true;
global.document = undefined;
const A = require(path.join(__dirname, '..', 'static', 'app.js'));
const settle = (ms) => new Promise(r => setTimeout(r, ms || 150));
const runRaf = () => { const q = rafQ; rafQ = []; q.forEach(f => f()); };
const runTimers = () => { const q = tq; tq = []; q.forEach(h => h.f()); };

(async () => {
  const sc = await (await fetch(base + '/api/schema')).json();
  const M = A.buildModel(sc.schema, sc.meta);
  // ---- model coverage (pure)
  const placed = {}; let nPads = 0;
  Object.keys(M.sections).forEach(k => M.sections[k].subs.forEach(s => s.groups.forEach(g => { g.params.forEach(q => { placed[q.id] = (placed[q.id] || 0) + 1; }); g.pads.forEach(q => { placed[q.id] = (placed[q.id] || 0) + 1; nPads++; }); })));
  const missing = sc.schema.filter(r => placed[r[0]] !== 1);
  ck(missing.length === 0, 'every schema param placed exactly once (' + sc.schema.length + ' params, missing/duplicated: ' + missing.slice(0, 5).map(r => r[0] + ' ' + r[6]) + ')');
  ck(nPads === 128, 'all 128 FX engage ids become momentary pads (' + nPads + ')');
  ck(!M.sections.OTHER, 'no parameter falls through to OTHER');
  ['SYNTH', 'DRUMS', 'SAMPLER', 'FX', 'MASTER'].forEach(k => ck(M.sections[k].subs.length > 0, 'section ' + k + ' has sub-tabs'));
  ck(M.sections.SYNTH.subs.length === 9 && M.sections.DRUMS.subs.length === 17 && M.sections.FX.subs.length === 10, 'sub-tab counts: synth 8 algos + common, drums 16 pads + global, fx macros + 8 banks + common');
  const algo = M.byId[1280]; ck(A.enumNames(M, algo).length === 8 && A.enumNames(M, algo)[0] === 'THIEF', 'ALGO enum names from meta');
  const snd = M.byId[(2 << 10) | (8 * 8 + 5)]; ck(snd && snd.name === 'SOUND' && A.enumNames(M, snd) && A.enumNames(M, snd)[0] === 'KSUB', 'pad 9 (kick) SOUND names are the KICK sounds');
  ck(Math.abs(A.fromNorm(M.byId[1032], A.toNorm(M.byId[1032], 2200)) - 2200) < 1, 'LOG knob mapping round trip');
  ck(A.fromNorm(M.byId[1280], 0.5) % 1 === 0, 'quantised params snap to integers');

  // ---- DOM render of every section / sub-tab
  global.document = doc;
  const S = A.boot(doc, win);
  await settle(600); runRaf(); runTimers();
  ck(S.model && S.up, 'page loaded schema + state from the server (up=' + S.up + ')');
  ck(esInst && /\/api\/events\?cid=\d+/.test(esInst.url), 'opens the SSE stream with its client id');
  esInst.l.hello({}); await settle(400);
  const seen = {}; let pads = 0; let nControls = 0;
  function sweep() {
    const here = [];
    byId.main.walk(n => { if (n.dataset && n.dataset.id !== undefined && n.className.indexOf('pad') < 0 && n.dataset.fx === undefined) here.push(+n.dataset.id); if (n.dataset && n.dataset.fx !== undefined) { pads++; seen[n.dataset.id] = 1; } });
    here.forEach(id => { seen[id] = 1; }); nControls += here.length;
  }
  const secs = A.SECTIONS; let subsRendered = 0;
  for (const s of secs) {
    byId.nav.children.find(b => b.textContent === s).fire('click'); await settle(60);
    if (!M.sections[s]) { ck(byId.main.children.length > 0, 'section ' + s + ' renders'); continue; }
    for (const sb of M.sections[s].subs) { const b = byId.subnav.children.find(x => x.textContent === sb.title); ck(!!b, 'sub-tab ' + s + '/' + sb.title + ' exists'); if (b) { b.fire('click'); subsRendered++; sweep(); } }
  }
  const unseen = sc.schema.filter(r => !seen[r[0]]);
  ck(unseen.length === 0, 'every schema param has a control in some rendered section (unseen ' + unseen.length + ': ' + unseen.slice(0, 5).map(r => r[0] + ' ' + r[6] + ' ' + r[1]) + ')');
  ck(subsRendered >= 40, subsRendered + ' sub-tabs rendered without error');
  console.log('  controls drawn across sections:', nControls, ' fx pads:', pads);

  // ---- live movement + echo + highlight
  byId.nav.children.find(b => b.textContent === 'SYNTH').fire('click'); byId.subnav.children.find(x => x.textContent === 'VOICE + LFO').fire('click'); await settle(30);
  const vol = 1281; let ctl = null; byId.main.walk(n => { if (n.dataset && n.dataset.id === String(vol)) ctl = n; }); ck(!!ctl, 'SYNTH VOLUME control mounted');
  const readout = () => { let t = ''; ctl.walk(n => { if (n.className === 'kv') t = n.textContent; }); return t; };
  runRaf(); const before = readout();
  esInst.onmessage({ data: JSON.stringify({ e: 'p', c: [[vol, 0.5, 1, 0]] }) }); runRaf();
  ck(readout() !== before && /50%/.test(readout()), 'a PMOR change moves the knob live (' + before + ' -> ' + readout() + ')');
  ck(/fl-pmor/.test(ctl.className), 'and highlights it as last touched by PMOR'); ck(S.srcs[vol] === 1, 'source recorded');
  esInst.onmessage({ data: JSON.stringify({ e: 'p', c: [[vol, 0.9, 2, 0]] }) }); runRaf(); ck(/fl-ng/.test(ctl.className) && !/fl-pmor/.test(ctl.className), 'neuralgrid highlight replaces PMOR');
  // user drag -> POST (own write is applied locally at once)
  ctl.fire('pointerdown', { clientY: 200 }); ctl.fire('pointermove', { clientY: 150 }); ctl.fire('pointerup'); runRaf();
  ck(S.srcs[vol] === 3 && S.vals[vol] > 0.9, 'dragging up raises the value and marks it web (' + S.vals[vol] + ')');
  await settle(100); runTimers(); await settle(200);
  const st = await (await fetch(base + '/api/state')).json(); ck(Math.abs(st.values[String(vol)][0] - S.vals[vol]) < 1e-6, 'the write reached the server model');
  // double click = reset to default
  ctl.fire('pointerdown', { clientY: 0 }); ctl.fire('pointerup'); ctl.fire('pointerdown', { clientY: 0 }); ctl.fire('pointerup'); runRaf(); runTimers(); ck(S.vals[vol] === M.byId[vol].def, 'double-click resets to the default (' + S.vals[vol] + ')');
  // status + meters + engine offline banner
  esInst.onmessage({ data: JSON.stringify({ e: 's', bpm: 97.5, running: 1, lock: 1, worst: 7.1, pmor: 1, ng: 0, cdc: 'READY' }) }); ck(byId['c-bpm'].textContent.indexOf('97.5') === 0, 'status chip shows BPM');
  esInst.onmessage({ data: JSON.stringify({ e: 'm', l: 0.5, r: 0.1 }) });
  esInst.onmessage({ data: JSON.stringify({ e: 'engine', up: false }) }); ck(/show/.test(byId.banner.className), 'engine-offline banner shows'); esInst.onmessage({ data: JSON.stringify({ e: 'engine', up: true }) }); ck(!/show/.test(byId.banner.className), 'and clears');
  // FX pad is momentary
  byId.nav.children.find(b => b.textContent === 'FX').fire('click'); byId.subnav.children.find(x => x.textContent === 'BANK 1').fire('click'); await settle(30);
  let pad = null; byId.main.walk(n => { if (n.dataset && n.dataset.fx === '4') pad = n; }); ck(pad && pad.textContent === 'REV', 'BANK 1 pad 5 is REV');
  const fxCalls = []; const of = win.fetch; win.fetch = (p, o) => { if (p === '/api/fx') fxCalls.push(JSON.parse(o.body)); return of(p, o); };
  pad.fire('pointerdown', { pointerId: 3 }); pad.fire('pointerup'); await settle(100); win.fetch = of;
  ck(fxCalls.length === 2 && fxCalls[0].on === 1 && fxCalls[1].on === 0 && fxCalls[0].id === 4, 'press sends hold, release sends release: ' + JSON.stringify(fxCalls));
  esInst.onmessage({ data: JSON.stringify({ e: 'f', held: [4], web: [], macro: [64, 64, 64, 64], fsr: -1 }) }); ck(/held/.test(pad.className), 'a hold by another controller lights the pad');

  // ---- zero idle work
  await settle(300); runRaf(); runTimers(); await settle(100);
  const t0 = timers, r0 = rafs; await settle(1200);
  ck(timers === t0 && rafs === r0 && rafQ.length === 0 && tq.length === 0, 'idle: no timers or animation frames are scheduled while nothing changes');
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('EXCEPTION', e.stack); process.exit(2); });
