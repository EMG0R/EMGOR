/* pmor-web page logic. Schema-driven: the engine sends every parameter {id,name,min,max,def,flags,group}; buildModel() places each one in a section,
   the renderer draws controls for the section on screen only. No timers or animation loops while nothing changes (SSE events and pointer input drive everything).
   buildModel/fmt/mapping are pure (node-testable); the DOM part is behind `boot()`. */
(function (root) {
  'use strict';
  var SRC = ['', 'PMOR', 'NG', 'WEB', 'OSC', 'STATE', 'PRESET', 'ENGINE'];
  var PF = { QUANT: 1, PERCENT: 4, ENUM: 8, BIPOLAR: 16, HIDDEN: 32, INT: 64, LOG: 128 };
  var ENUMS = { LFOSHAPE: ['SINE', 'TRI', 'SQUARE', 'S&H'], LFODEST: ['CUTOFF', 'PITCH', 'AMP'], LOOP: ['OFF', 'ON'], REVERSE: ['OFF', 'ON'] };
  var MACROS = [['STUTTER', 'faster / slower repeat'], ['SLOW/CHORUS', '<64 half-speed tape, >64 chorus'], ['CRUSH/DIST', '<64 crusher, >64 distortion'], ['SPEED', 'rate 0.5x..2x']];
  var ENV = { ATTACK: 1, DECAY: 1, SUSTAIN: 1, RELEASE: 1 }, FILT = { CUTOFF: 1, RESO: 1, FATTACK: 1, FDECAY: 1, FSUSTAIN: 1, FRELEASE: 1, FAMOUNT: 1 }, PITCH = { SEMIS: 1, GLIDEIN: 1, GLIDEOUT: 1 }, WID = { WIDTH: 1, WIDTHPRB: 1 };
  var SECTIONS = ['SYNTH', 'DRUMS', 'SAMPLER', 'FX', 'MASTER', 'PATCHES', 'STATUS'];

  // ---------------------------------------------------------------- model
  function buildModel(schema, meta) {
    var byId = {}, kindOfPad = {}, i, p;
    var P = schema.map(function (r) { return { id: r[0], name: r[1], min: r[2], max: r[3], def: r[4], flags: r[5], group: r[6] }; });
    P.forEach(function (q) { byId[q.id] = q; var m = /^(KICK|SNARE|HAT|PERC)\.P(\d+)\./.exec(q.group); if (m) kindOfPad[+m[2]] = m[1]; });
    var sec = {}; SECTIONS.forEach(function (s) { sec[s] = { key: s, subs: [], subBy: {} }; }); sec.OTHER = { key: 'OTHER', subs: [], subBy: {} };
    function sub(s, key, title, extra) { var S = sec[s], o = S.subBy[key]; if (!o) { o = S.subBy[key] = { key: key, title: title || key, groups: [], grpBy: {}, extra: extra || null }; S.subs.push(o); } return o; }
    function grp(o, title) { var g = o.grpBy[title]; if (!g) { g = o.grpBy[title] = { title: title, params: [], pads: [] }; o.groups.push(g); } return g; }
    var algos = (meta && meta.synth_algos) || [];
    for (i = 0; i < 8; i++) sub('SYNTH', 'A' + i, algos[i] || ('ALGO ' + i), { algo: i });
    sub('SYNTH', 'COMMON', 'VOICE + LFO');
    for (i = 0; i < 16; i++) sub('DRUMS', 'P' + i, 'PAD ' + (i + 1) + (kindOfPad[i] ? ' ' + kindOfPad[i] : ''), { pad: i, kind: kindOfPad[i] });
    sub('DRUMS', 'GLOBAL', 'GROUPS + DEEP');
    for (i = 0; i < 16; i++) sub('SAMPLER', 'S' + i, 'SLOT ' + (i + 1), { slot: i });
    sub('SAMPLER', 'GLOBAL', 'SAMPLER MIX');
    sub('FX', 'MACROS', 'MACROS');
    for (i = 0; i < 8; i++) sub('FX', 'B' + i, 'BANK ' + (i + 1), { bank: i });
    sub('FX', 'GLOBAL', 'FX COMMON');
    sub('MASTER', 'LEVELS', 'LEVELS + GLOBAL'); sub('MASTER', 'SEQ', 'SEQUENCER');
    P.forEach(function (q) {
      var g = q.group, m;
      if ((m = /^SYN\.A(\d)$/.exec(g))) { var t = ENV[q.name] ? 'ENVELOPE' : FILT[q.name] ? 'FILTER' : PITCH[q.name] ? 'PITCH' : WID[q.name] ? 'WIDTH' : (algos[+m[1]] || 'OSC') + ' OSC'; grp(sub('SYNTH', 'A' + m[1]), t).params.push(q); }
      else if (g === 'SYN') grp(sub('SYNTH', 'COMMON'), 'VOICE').params.push(q);
      else if (g === 'SYN.LFO') grp(sub('SYNTH', 'COMMON'), 'LFO').params.push(q);
      else if ((m = /^DRUM\.PAD(\d+)$/.exec(g))) grp(sub('DRUMS', 'P' + m[1]), 'PAD').params.push(q);
      else if ((m = /^(KICK|SNARE|HAT|PERC)\.P(\d+)\.(\w+)$/.exec(g))) grp(sub('DRUMS', 'P' + m[2]), m[1] + ' ' + m[3]).params.push(q);
      else if (g === 'DRUM') grp(sub('DRUMS', 'GLOBAL'), 'GROUP LEVELS + FX SENDS').params.push(q);
      else if ((m = /^DRUM\.ENG(\d)$/.exec(g))) grp(sub('DRUMS', 'GLOBAL'), 'ENGINE DEPTH ' + ((meta && meta.drum_groups && meta.drum_groups[+m[1]]) || m[1])).params.push(q);
      else if ((m = /^DRUM\.DEEP(\d)$/.exec(g))) grp(sub('DRUMS', 'GLOBAL'), 'DEEP RECIPE ' + ((meta && meta.drum_groups && meta.drum_groups[+m[1]]) || m[1])).params.push(q);
      else if ((m = /^SMP\.SLOT(\d+)$/.exec(g))) grp(sub('SAMPLER', 'S' + m[1]), 'SLOT').params.push(q);
      else if (g === 'SMP') grp(sub('SAMPLER', 'GLOBAL'), 'MIX').params.push(q);
      else if ((m = /^FX(\d)$/.exec(g))) { var b = sub('FX', 'B' + m[1]); if ((q.id & 1023) < 128) grp(b, 'PADS (hold)').pads.push(q); else grp(b, 'BANK').params.push(q); }
      else if (g === 'FX') grp(sub('FX', 'GLOBAL'), 'FX').params.push(q);
      else if (/^SEQ\./.test(g)) grp(sub('MASTER', 'SEQ'), g).params.push(q);
      else if (g === 'CLOCK' || g === 'OUTPUT' || g === 'SCALE' || g === 'METRO') grp(sub('MASTER', 'LEVELS'), g).params.push(q);
      else grp(sub('OTHER', 'ALL', 'OTHER'), g).params.push(q);
    });
    Object.keys(sec).forEach(function (k) { var S = sec[k]; S.subs = S.subs.filter(function (s) { return s.groups.length || s.extra || k === 'FX' && s.key === 'MACROS'; }); });
    if (!sec.OTHER.subs.length) delete sec.OTHER;
    return { params: P, byId: byId, sections: sec, kindOfPad: kindOfPad, meta: meta || {} };
  }

  function enumNames(model, q) {
    var m = model.meta || {};
    if (q.name === 'ALGO' && q.group === 'SYN') return m.synth_algos;
    if (q.name === 'SCALE') return m.scales;
    if (ENUMS[q.name]) return ENUMS[q.name];
    var mm = /^DRUM\.PAD(\d+)$/.exec(q.group);
    if (mm && q.name === 'SOUND') { var k = model.kindOfPad[+mm[1]], gi = (m.drum_groups || []).indexOf(k); return gi >= 0 && m.drum_sounds ? m.drum_sounds[gi] : null; }
    return null;
  }
  function isToggle(q) { return (q.flags & PF.ENUM) && q.max - q.min === 1; }
  function toNorm(q, v) { var t; if ((q.flags & PF.LOG) && q.min > 0) t = Math.log(Math.max(v, q.min) / q.min) / Math.log(q.max / q.min); else t = (v - q.min) / (q.max - q.min); return t < 0 ? 0 : t > 1 ? 1 : t; }
  function fromNorm(q, t) {
    t = t < 0 ? 0 : t > 1 ? 1 : t; var v = (q.flags & PF.LOG) && q.min > 0 ? q.min * Math.pow(q.max / q.min, t) : q.min + t * (q.max - q.min);
    if (q.flags & (PF.QUANT | PF.INT | PF.ENUM)) v = Math.round(v); return v < q.min ? q.min : v > q.max ? q.max : v;
  }
  function fmt(q, v, names) {
    if (names && names[Math.round(v)] !== undefined) return names[Math.round(v)];
    if (q.flags & PF.PERCENT) return Math.round(v * 100) + '%';
    if (q.flags & (PF.QUANT | PF.INT | PF.ENUM)) return String(Math.round(v));
    var a = Math.abs(v); return a >= 1000 ? v.toFixed(0) : a >= 100 ? v.toFixed(1) : a >= 10 ? v.toFixed(2) : a >= 1 ? v.toFixed(3) : v.toFixed(4);
  }

  // ---------------------------------------------------------------- DOM part
  function boot(doc, win) {
    var $ = function (id) { return doc.getElementById(id); };
    var S = { model: null, vals: {}, srcs: {}, up: false, sec: 'SYNTH', sub: {}, cid: 1 + Math.floor(Math.random() * 65000), fine: false, status: {}, fx: { held: [], web: [], macro: [64, 64, 64, 64], fsr: -1 }, log: [], mounted: {}, padEls: [], fxEls: {}, mine: {} };
    var pend = {}, timer = null, dirty = {}, raf = false;
    function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
    function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
    function store(k, v) { try { if (v === undefined) return win.localStorage.getItem(k); win.localStorage.setItem(k, v); } catch (e) { /* private mode */ } return null; }
    function api(path, body) {
      var o = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
      return win.fetch(path, o).then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
    }
    function toast(msg) { var t = $('toast'); t.textContent = msg; t.className = 'show'; win.setTimeout(function () { t.className = ''; }, 2200); }

    // ---- values
    function getV(q) { var v = S.vals[q.id]; return v === undefined ? q.def : v; }
    function applyValue(id, v, src) { S.vals[id] = v; S.srcs[id] = src; markDirty(id); }
    function markDirty(id) { dirty[id] = true; if (!raf) { raf = true; win.requestAnimationFrame(paint); } }
    function paint() { raf = false; var d = dirty; dirty = {}; Object.keys(d).forEach(function (id) { (S.mounted[id] || []).forEach(function (c) { c.update(); }); }); }
    function flash(c, src) { if (!src) return; c.root.className = c.root.className.replace(/ ?fl-\w+/g, ''); void c.root.offsetWidth; c.root.className += ' fl-' + SRC[src].toLowerCase(); }

    function send(q, v) {   // local first (the knob never waits for the network), then a coalesced POST
      S.vals[q.id] = v; S.srcs[q.id] = 3; markDirty(q.id); pend[q.id] = v;
      if (!timer) timer = win.setTimeout(flush, 30);
    }
    function flush() {
      timer = null; var p = pend; pend = {};
      Object.keys(p).forEach(function (id) { api('/api/set', { id: +id, v: p[id], cid: S.cid }).then(function (r) { if (r.err === 'engine-offline') banner(); else if (r.err && r.err !== 'rate') toast(r.err); }).catch(banner); });
    }
    function reset(q) { send(q, q.def); }

    // ---- controls
    function setCtl(q, c) { (S.mounted[q.id] = S.mounted[q.id] || []).push(c); return c.root; }
    function knob(q) {
      var names = enumNames(S.model, q), root = el('div', 'ctl knob'), cv = el('canvas', 'kcv'), nm = el('div', 'kn', q.name), rd = el('div', 'kv'), dot = el('i', 'sd');
      var dpr = win.devicePixelRatio || 1; cv.width = 56 * dpr; cv.height = 56 * dpr; cv.style.width = '56px'; cv.style.height = '56px';
      root.dataset.id = q.id; root.title = q.group + ' ' + q.name + '  [' + q.min + ' .. ' + q.max + ']  default ' + q.def;
      root.appendChild(cv); root.appendChild(rd); root.appendChild(nm); root.appendChild(dot);
      var c = { root: root, q: q };
      c.update = function () {
        var v = getV(q), t = toNorm(q, v), g = cv.getContext('2d'); if (!g) return; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, 56, 56);
        var a0 = Math.PI * 0.75, sw = Math.PI * 1.5, cx = 28, cy = 28, r = 21, bip = (q.flags & PF.BIPOLAR) || (q.min < 0 && q.max > 0);
        g.lineWidth = 5; g.lineCap = 'round'; g.strokeStyle = '#2a1b45'; g.beginPath(); g.arc(cx, cy, r, a0, a0 + sw); g.stroke();
        var z = bip ? toNorm(q, 0) : 0; g.strokeStyle = '#a78bfa'; g.beginPath(); g.arc(cx, cy, r, a0 + sw * Math.min(z, t), a0 + sw * Math.max(z, t) + 0.001); g.stroke();
        var an = a0 + sw * t; g.fillStyle = '#f3ecff'; g.beginPath(); g.arc(cx + Math.cos(an) * (r - 9), cy + Math.sin(an) * (r - 9), 2.6, 0, 7); g.fill();
        rd.textContent = fmt(q, v, names); dot.className = 'sd s' + (S.srcs[q.id] || 0);
      };
      var drag = null;
      root.addEventListener('pointerdown', function (e) {
        if (e.target === rd) return; if (e.button > 0) return;
        var now = Date.now(); if (c.last && now - c.last < 320) { reset(q); c.last = 0; return; } c.last = now;     // double-click / double-tap = default
        drag = { y: e.clientY, t: toNorm(q, getV(q)) }; try { root.setPointerCapture(e.pointerId); } catch (x) { /* ok */ } e.preventDefault(); root.className += ' drag';
      });
      root.addEventListener('pointermove', function (e) {
        if (!drag) return; var k = (e.shiftKey || S.fine) ? 1100 : 200, t = drag.t + (drag.y - e.clientY) / k; send(q, fromNorm(q, t));
      });
      var end = function () { if (!drag) return; drag = null; root.className = root.className.replace(/ ?drag/g, ''); flush(); };
      root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
      rd.addEventListener('click', function () {                      // type a value
        var inp = el('input', 'kin'); inp.value = String(getV(q)); rd.textContent = ''; rd.appendChild(inp); inp.focus(); if (inp.select) inp.select();
        var done = function (ok) { if (ok) { var n = parseFloat(inp.value); if (n === n) send(q, fromNorm(q, toNorm(q, n))); } c.update(); };
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); }); inp.addEventListener('blur', function () { done(false); });
      });
      return setCtl(q, c);
    }
    function chips(q, names) {
      var root = el('div', 'ctl chips'), nm = el('div', 'kn', q.name), row = el('div', 'row'), dot = el('i', 'sd'); root.dataset.id = q.id; root.appendChild(nm); root.appendChild(row); root.appendChild(dot);
      var btns = names.map(function (n, i) { var b = el('button', 'chip', n); b.addEventListener('click', function () { send(q, i); }); row.appendChild(b); return b; });
      var c = { root: root, q: q, update: function () { var v = Math.round(getV(q)); btns.forEach(function (b, i) { b.className = 'chip' + (i === v ? ' on' : ''); }); dot.className = 'sd s' + (S.srcs[q.id] || 0); } };
      return setCtl(q, c);
    }
    function toggle(q) {
      var root = el('div', 'ctl tog'), b = el('button', 'chip', q.name), dot = el('i', 'sd'); root.dataset.id = q.id; root.appendChild(b); root.appendChild(dot);
      b.addEventListener('click', function () { send(q, getV(q) >= 0.5 ? 0 : 1); });
      var c = { root: root, q: q, update: function () { b.className = 'chip' + (getV(q) >= 0.5 ? ' on' : ''); dot.className = 'sd s' + (S.srcs[q.id] || 0); } };
      return setCtl(q, c);
    }
    function control(q) {
      var names = enumNames(S.model, q);
      if (isToggle(q)) return toggle(q);
      if (names && names.length <= 24 && (q.flags & PF.ENUM) && q.name !== 'SOUND') return chips(q, names);
      return knob(q);
    }
    function paramPanel(title, params) {
      var box = el('section', 'grp'); box.appendChild(el('h3', '', title)); var row = el('div', 'knobs'); box.appendChild(row);
      params.forEach(function (q) { row.appendChild(control(q)); }); return box;
    }

    // ---- momentary FX pads
    function fxSend(id, on) { S.mine[id] = on; api('/api/fx', { id: id, on: on ? 1 : 0, cid: S.cid }).catch(banner); paintFx(); }
    function fxPad(q) {
      var id = q.id & 1023, b = el('button', 'pad fx', q.name); b.dataset.id = q.id; b.dataset.fx = id; var pid = null;
      b.addEventListener('pointerdown', function (e) { e.preventDefault(); pid = e.pointerId; try { b.setPointerCapture(pid); } catch (x) { /* ok */ } fxSend(id, true); });
      var up = function () { if (pid === null) return; pid = null; fxSend(id, false); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
      S.fxEls[id] = b; return b;
    }
    function paintFx() {
      var held = {}; (S.fx.held || []).forEach(function (i) { held[i] = 1; }); var web = {}; (S.fx.web || []).forEach(function (i) { web[i] = 1; });
      Object.keys(S.fxEls).forEach(function (i) { S.fxEls[i].className = 'pad fx' + (held[i] ? ' held' : '') + (S.mine[i] || web[i] ? ' mine' : ''); });
    }
    function releaseAll() { Object.keys(S.mine).forEach(function (i) { if (S.mine[i]) fxSend(+i, false); }); }

    // ---- sections
    function pads16(onPress, cls) {
      var g = el('div', 'padgrid ' + (cls || '')), els = [];
      for (var i = 0; i < 16; i++) (function (i) { var b = el('button', 'pad', String(i + 1)); b.addEventListener('pointerdown', function (e) { e.preventDefault(); onPress(i, b); }); g.appendChild(b); els.push(b); })(i);
      return { el: g, els: els };
    }
    function flashPad(b) { if (!b) return; b.className = b.className.replace(/ ?hit/g, ''); void b.offsetWidth; b.className += ' hit'; }
    function renderSub(secKey, sb, body) {
      var m = S.model, extra = sb.extra || {};
      if (secKey === 'SYNTH' && extra.algo !== undefined) {
        var cur = Math.round(S.vals[1280] === undefined ? 0 : S.vals[1280]);
        var info = el('div', 'note', extra.algo === cur ? 'ACTIVE ALGO' : 'inactive: edits apply when this algo is selected'); info.className += extra.algo === cur ? ' on' : ''; body.appendChild(info);
        var keys = el('div', 'keys'); for (var n = 48; n <= 72; n++) (function (n) { var k = el('button', 'key' + ([1, 3, 6, 8, 10].indexOf(n % 12) >= 0 ? ' blk' : ''), n % 12 === 0 ? 'C' + (n / 12 - 1) : ''); k.addEventListener('pointerdown', function (e) { e.preventDefault(); api('/api/audition', { kind: 'synth', n: n, vel: 0.8, ms: 500 }); }); keys.appendChild(k); })(n);
        body.appendChild(keys);
      }
      if (secKey === 'DRUMS' && extra.pad !== undefined) {
        var pg = pads16(function (i, b) { api('/api/audition', { kind: 'drum', n: i, vel: 0.9 }); if (S.sub.DRUMS !== 'P' + i) select('DRUMS', 'P' + i); else flashPad(b); }, 'small'); S.padEls = pg.els; body.appendChild(pg.el);
        if (pg.els[extra.pad]) pg.els[extra.pad].className += ' sel';
      }
      if (secKey === 'SAMPLER' && extra.slot !== undefined) {
        var sg = pads16(function (i, b) { api('/api/audition', { kind: 'smp', n: i, vel: 0.9 }); flashPad(b); }, 'small'); S.smpEls = sg.els; body.appendChild(sg.el);
        sampleBar(body, extra.slot);
      }
      if (secKey === 'FX' && sb.key === 'MACROS') { renderMacros(body); return; }
      sb.groups.forEach(function (g) {
        if (g.pads.length) { var box = el('section', 'grp'); box.appendChild(el('h3', '', g.title)); var pg2 = el('div', 'fxpads'); g.pads.forEach(function (q) { pg2.appendChild(fxPad(q)); }); box.appendChild(pg2); body.appendChild(box); paintFx(); }
        if (g.params.length) body.appendChild(paramPanel(g.title, g.params));
      });
      if (secKey === 'MASTER' && sb.key === 'LEVELS') {
        var lv = []; [1281, 2308, 2304, 2305, 2306, 2307].forEach(function (id) { if (m.byId[id]) lv.push(m.byId[id]); });
        if (lv.length) { var top = paramPanel('MASTER LEVELS (same params as their sections)', lv); body.insertBefore(top, body.firstChild); }
      }
    }
    function renderMacros(body) {
      var box = el('section', 'grp'); box.appendChild(el('h3', '', 'MACROS (neuralgrid ch15 CC112-115; 64 = neutral = bit-dry)')); var row = el('div', 'knobs'); box.appendChild(row); S.macroEls = [];
      MACROS.forEach(function (mc, k) {
        var q = { id: -1 - k, name: mc[0], min: 0, max: 127, def: 64, flags: PF.QUANT | PF.BIPOLAR, group: 'MACRO' };
        var c = macroKnob(q, function (v) { api('/api/macro', { k: k, v: v }).catch(banner); S.fx.macro[k] = v; }, function () { return S.fx.macro[k]; }); S.macroEls[k] = c; row.appendChild(c.root);
      });
      var fq = { id: -10, name: 'AMOUNT', min: 0, max: 127, def: 0, flags: PF.QUANT, group: 'FSR' };
      var fc = macroKnob(fq, function (v) { api('/api/fsr', { v: v }).catch(banner); S.fx.fsr = v; }, function () { return S.fx.fsr < 0 ? 0 : S.fx.fsr; }, -1); S.macroEls[4] = fc; row.appendChild(fc.root);
      body.appendChild(box); body.appendChild(el('div', 'note', 'AMOUNT = the effective FSR macro (CC64). Double-click releases it back to the controller that owns it.'));
    }
    function macroKnob(q, onSet, get, resetTo) {
      var base = knobShell(q), c = base; c.onSet = onSet; c.get = get; c.resetTo = resetTo; return c;
    }
    function knobShell(q) {   // a knob not bound to a schema id (macros / FSR)
      var names = null, root = el('div', 'ctl knob'), cv = el('canvas', 'kcv'), nm = el('div', 'kn', q.name), rd = el('div', 'kv'); var dpr = win.devicePixelRatio || 1;
      cv.width = 56 * dpr; cv.height = 56 * dpr; cv.style.width = '56px'; cv.style.height = '56px'; root.appendChild(cv); root.appendChild(rd); root.appendChild(nm);
      var c = { root: root, q: q };
      c.update = function () {
        var v = c.get(), t = toNorm(q, v), g = cv.getContext('2d'); if (!g) return; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, 56, 56);
        var a0 = Math.PI * 0.75, sw = Math.PI * 1.5, r = 21, z = (q.flags & PF.BIPOLAR) ? 0.5 : 0; g.lineWidth = 5; g.lineCap = 'round'; g.strokeStyle = '#2a1b45'; g.beginPath(); g.arc(28, 28, r, a0, a0 + sw); g.stroke();
        g.strokeStyle = '#c084fc'; g.beginPath(); g.arc(28, 28, r, a0 + sw * Math.min(z, t), a0 + sw * Math.max(z, t) + 0.001); g.stroke(); var an = a0 + sw * t; g.fillStyle = '#f3ecff'; g.beginPath(); g.arc(28 + Math.cos(an) * 12, 28 + Math.sin(an) * 12, 2.6, 0, 7); g.fill();
        rd.textContent = (q.id === -10 && S.fx.fsr < 0) ? 'off' : String(Math.round(v));
      };
      var drag = null;
      root.addEventListener('pointerdown', function (e) {
        if (e.button > 0) return; var now = Date.now(); if (c.last && now - c.last < 320) { c.onSet(c.resetTo !== undefined ? c.resetTo : q.def); c.update(); c.last = 0; return; } c.last = now;
        drag = { y: e.clientY, t: toNorm(q, c.get()) }; try { root.setPointerCapture(e.pointerId); } catch (x) { /* ok */ } e.preventDefault();
      });
      root.addEventListener('pointermove', function (e) { if (!drag) return; var k = (e.shiftKey || S.fine) ? 1100 : 200; var v = Math.round(fromNorm(q, drag.t + (drag.y - e.clientY) / k)); c.onSet(v); c.update(); });
      var end = function () { drag = null; }; root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
      return c;
    }
    function sampleBar(body, slot) {
      var box = el('section', 'grp'); box.appendChild(el('h3', '', 'SLOT ' + (slot + 1) + ' SAMPLE (engine samples dir, .aud mono 48k)')); var info = el('div', 'note', '...'); var row = el('div', 'row'); box.appendChild(info); box.appendChild(row); body.appendChild(box);
      api('/api/samples').then(function (r) {
        if (!r.ok) { info.textContent = 'engine offline'; return; }
        info.textContent = r.slots[slot] ? ('loaded: ' + (r.slots[slot] / 48000).toFixed(2) + ' s') : 'empty';
        (r.files || []).forEach(function (f) { var b = el('button', 'chip', f[0] + ' (' + (f[1] / 48000).toFixed(2) + 's)'); b.addEventListener('click', function () { api('/api/sample/load', { slot: slot, file: f[0] }).then(function (x) { toast(x.ok ? 'loaded ' + f[0] : 'load: ' + (x.err || '?')); }); }); row.appendChild(b); });
        if (!(r.files || []).length) row.appendChild(el('div', 'note', 'no .aud files in ' + r.dir));
      }).catch(banner);
    }
    function renderPatches(body) {
      var box = el('section', 'grp'); box.appendChild(el('h3', '', 'PRESETS / PATCHES (engine files, never PMOR\'s SD)'));
      var row = el('div', 'row'), name = el('input', 'kin wide'), scope = el('select', 'kin'), save = el('button', 'chip on', 'SAVE'); name.placeholder = 'name'; name.value = store('pmor.pname') || '';
      ['all', 'synth', 'drums', 'sampler', 'fx', 'seq'].forEach(function (s) { var o = el('option', '', s); o.value = s; scope.appendChild(o); }); row.appendChild(name); row.appendChild(scope); row.appendChild(save); box.appendChild(row);
      var list = el('div', 'plist'); box.appendChild(list); body.appendChild(box);
      function refresh() {
        api('/api/presets').then(function (r) {
          clear(list); if (!r.ok) { list.appendChild(el('div', 'note', 'engine offline')); return; }
          if (!r.presets.length) list.appendChild(el('div', 'note', 'no presets yet in ' + r.dir));
          r.presets.forEach(function (p) { var it = el('div', 'pitem'); it.appendChild(el('b', '', p.name)); it.appendChild(el('span', 'note', p.scope + ' / ' + p.n + ' params' + (p.t ? ' / ' + new Date(p.t * 1000).toLocaleString() : ''))); var ld = el('button', 'chip', 'LOAD'); ld.addEventListener('click', function () { api('/api/preset/load', { name: p.name, cid: S.cid }).then(function (x) { toast(x.ok ? 'loaded ' + p.name + ' (' + x.applied + ')' : 'load: ' + x.err); }); }); it.appendChild(ld); list.appendChild(it); });
        }).catch(banner);
      }
      save.addEventListener('click', function () { store('pmor.pname', name.value); api('/api/preset/save', { name: name.value, scope: scope.value }).then(function (x) { toast(x.ok ? 'saved ' + x.name + ' (' + x.n + ')' : 'save: ' + (x.err || '?')); refresh(); }); });
      refresh();
    }
    function renderStatus(body) {
      var box = el('section', 'grp'); box.appendChild(el('h3', '', 'ENGINE')); var t = el('div', 'stgrid'); box.appendChild(t); body.appendChild(box); S.statusEl = t; pollStatus();
      var lg = el('section', 'grp'); lg.appendChild(el('h3', '', 'LAST WRITERS')); var lt = el('div', 'logl'); lg.appendChild(lt); body.appendChild(lg); S.logEl = lt; paintStatus(); paintLog();
    }
    function pollStatus() {      // the counters (callbacks, blocks, ferr...) are not streamed: while the STATUS tab is open, ask for them
      if (S.pollT) return;
      (function go() { S.pollT = win.setTimeout(function () { S.pollT = null; if (S.sec !== 'STATUS') return; api('/api/status').then(function (r) { if (r.ok) { S.status = Object.assign({}, S.status, r); paintStatus(); } }).catch(function () {}).then(go); }, 1500); })();
    }
    function paintStatus() {
      if (!S.statusEl) return; var s = S.status || {}, rows = [['engine', S.up ? 'connected' : 'OFFLINE'], ['bpm', s.bpm], ['transport', s.running ? 'running' : 'stopped'], ['clock lock', s.lock ? 'on' : 'off'], ['ferr us mean/p99/max', (s.ferr || []).join(' / ')],
        ['callbacks', s.cb], ['overruns', s.overrun], ['xruns', s.xrun], ['worst cb % of budget', s.worst], ['PMOR', s.pmor ? 'present' : 'absent'], ['neuralgrid', s.ng ? 'present' : 'absent'], ['PMOR CDC', s.cdc], ['body sync', s.body_sync ? 'on' : 'off'],
        ['midi events', s.midi], ['dropped events', s.dropped], ['queued params', s.pending], ['state writes', s.state_writes], ['held FX', (S.fx.held || []).join(' ') || '-'], ['sampler slots (samples)', (s.slots || []).join(' ')]];
      clear(S.statusEl); rows.forEach(function (r) { S.statusEl.appendChild(el('div', 'k', r[0])); S.statusEl.appendChild(el('div', 'v', r[1] === undefined ? '-' : String(r[1]))); });
    }
    function paintLog() { if (!S.logEl) return; clear(S.logEl); S.log.slice().reverse().forEach(function (l) { var d = el('div', 'li'); d.appendChild(el('span', 'tag s' + l.src, SRC[l.src] || '?')); d.appendChild(el('span', '', l.name + ' = ' + l.v)); S.logEl.appendChild(d); }); }
    function logChange(id, v, src) { var q = S.model.byId[id]; S.log.push({ src: src, name: q ? q.group + ' ' + q.name : String(id), v: q ? fmt(q, v, enumNames(S.model, q)) : v }); if (S.log.length > 60) S.log.shift(); if (S.sec === 'STATUS') paintLog(); }

    // ---- shell: nav, sub-tabs, body
    var bodyEl = $('main'), navEl = $('nav'), subEl = $('subnav');
    function select(sec, sb) {
      S.sec = sec; if (sb) S.sub[sec] = sb; store('pmor.sec', sec); render();
    }
    function render() {
      S.mounted = {}; S.fxEls = {}; S.macroEls = null; S.statusEl = null; S.logEl = null; S.padEls = []; S.smpEls = null;
      clear(navEl); clear(subEl); clear(bodyEl);
      SECTIONS.forEach(function (s) { var b = el('button', 'tab' + (s === S.sec ? ' on' : ''), s); b.addEventListener('click', function () { select(s); }); navEl.appendChild(b); });
      var M = S.model; if (!M) { bodyEl.appendChild(el('div', 'note big', S.up ? 'loading schema...' : 'engine offline: the page is read-only until pmor-engine is running the control-interface build.')); return; }
      if (S.sec === 'PATCHES') { renderPatches(bodyEl); return; } if (S.sec === 'STATUS') { renderStatus(bodyEl); return; }
      var sc = M.sections[S.sec]; if (!sc) return; var cur = S.sub[S.sec];
      if (!cur || !sc.subBy[cur]) { cur = sc.subs[0] && sc.subs[0].key; if (S.sec === 'SYNTH') cur = 'A' + Math.round(S.vals[1280] === undefined ? 0 : S.vals[1280]); if (S.sec === 'DRUMS') cur = 'P0'; S.sub[S.sec] = cur; }
      var algo = Math.round(S.vals[1280] === undefined ? 0 : S.vals[1280]);
      sc.subs.forEach(function (sb) { var b = el('button', 'stab' + (sb.key === cur ? ' on' : '') + (S.sec === 'SYNTH' && sb.extra && sb.extra.algo === algo ? ' live' : ''), sb.title); b.addEventListener('click', function () { select(S.sec, sb.key); }); subEl.appendChild(b); });
            renderSub(S.sec, sc.subBy[cur], bodyEl);
      Object.keys(S.mounted).forEach(function (id) { S.mounted[id].forEach(function (c) { c.update(); }); });
      if (S.macroEls) S.macroEls.forEach(function (c) { c.update(); });
    }

    // ---- status chips + meters
    function paintChips() {
      var s = S.status || {}; $('c-eng').textContent = S.up ? 'ENGINE' : 'OFFLINE'; $('c-eng').className = 'chip2 ' + (S.up ? 'ok' : 'bad');
      $('c-bpm').textContent = s.bpm ? s.bpm.toFixed(1) + ' BPM' : '- BPM'; $('c-bpm').className = 'chip2 ' + (s.running ? 'ok' : '');
      $('c-cpu').textContent = (s.worst !== undefined ? s.worst : '-') + '%'; $('c-cpu').className = 'chip2 ' + (s.worst > 60 ? 'bad' : '');
      $('c-pmor').className = 'chip2 ' + (s.pmor ? 'ok' : ''); $('c-ng').className = 'chip2 ' + (s.ng ? 'ok' : ''); $('c-cdc').textContent = 'CDC ' + (s.cdc || '-'); $('c-cdc').className = 'chip2 ' + (s.cdc === 'READY' ? 'ok' : '');
      $('c-lock').className = 'chip2 ' + (s.lock && s.running ? 'ok' : ''); $('c-lock').textContent = s.lock ? 'LOCK' : 'FREE';
      if (S.sec === 'STATUS') paintStatus();
    }
    function paintMeter(l, r) {
      var cv = $('meter'), g = cv.getContext && cv.getContext('2d'); if (!g) return; var w = cv.width, h = cv.height; g.clearRect(0, 0, w, h);
      [l, r].forEach(function (v, i) { var db = v > 0.0001 ? 20 * Math.log(v) / Math.LN10 : -80, t = Math.max(0, Math.min(1, (db + 60) / 60)); g.fillStyle = '#241838'; g.fillRect(0, i * (h / 2) + 1, w, h / 2 - 2); g.fillStyle = v > 0.98 ? '#f43f5e' : '#a78bfa'; g.fillRect(0, i * (h / 2) + 1, w * t, h / 2 - 2); });
    }
    function banner() { S.up = false; paintChips(); $('banner').className = 'show'; }

    // ---- data in
    function loadAll() {
      return api('/api/schema').then(function (sc) {
        if (!sc.schema) { S.model = null; S.up = false; $('banner').className = 'show'; render(); return; }
        S.model = buildModel(sc.schema, sc.meta); return api('/api/state').then(function (st) {
          S.up = !!st.up; S.vals = {}; S.srcs = {}; Object.keys(st.values).forEach(function (id) { S.vals[id] = st.values[id][0]; S.srcs[id] = st.values[id][1]; });
          S.status = st.status || {}; S.fx = Object.assign({ held: [], web: [], macro: [64, 64, 64, 64], fsr: -1 }, st.fx || {}); S.fx.macro = S.fx.macro || [64, 64, 64, 64];
          $('banner').className = S.up ? '' : 'show'; paintChips(); render(); if (st.meter) paintMeter(st.meter[0], st.meter[1]);
        });
      }).catch(banner);
    }
    function connect() {
      var es = new win.EventSource('/api/events?cid=' + S.cid);
      es.addEventListener('hello', function () { loadAll(); });
      es.onmessage = function (m) { var ev; try { ev = JSON.parse(m.data); } catch (x) { return; } onEvent(ev); };
      es.onerror = function () { S.up = false; paintChips(); };
    }
    function onEvent(ev) {
      switch (ev.e) {
        case 'p': ev.c.forEach(function (r) { applyValue(r[0], r[1], r[2]); logChange(r[0], r[1], r[2]); var cs = S.mounted[r[0]]; if (cs) cs.forEach(function (c) { flash(c, r[2]); }); }); break;
        case 's': S.status = Object.assign({}, S.status, ev); paintChips(); break;
        case 'f': S.fx = ev; paintFx(); if (S.macroEls) S.macroEls.forEach(function (c) { c.update(); }); break;
        case 'm': paintMeter(ev.l, ev.r); break;
        case 'h': (ev.d || []).forEach(function (i) { flashPad(S.padEls[i]); }); (ev.s || []).forEach(function (i) { if (S.smpEls) flashPad(S.smpEls[i]); }); break;
        case 'engine': S.up = ev.up; $('banner').className = ev.up ? '' : 'show'; paintChips(); break;
        case 'resync': loadAll(); break;
      }
    }

    $('fine').addEventListener('click', function () { S.fine = !S.fine; $('fine').className = 'chip2 btn' + (S.fine ? ' ok' : ''); });
    win.addEventListener('blur', releaseAll); doc.addEventListener('visibilitychange', function () { if (doc.hidden) releaseAll(); });
    S.sec = store('pmor.sec') || 'SYNTH'; if (SECTIONS.indexOf(S.sec) < 0) S.sec = 'SYNTH';
    render(); loadAll(); connect();
    return S;
  }

  var api = { buildModel: buildModel, enumNames: enumNames, toNorm: toNorm, fromNorm: fromNorm, fmt: fmt, boot: boot, SECTIONS: SECTIONS, SRC: SRC };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PMORWEB = api;
  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('main') && !(root.__PMOR_NO_BOOT)) boot(document, root);
})(typeof window !== 'undefined' ? window : globalThis);
