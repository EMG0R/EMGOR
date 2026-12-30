#!/usr/bin/env node
// tools/test-browser.mjs - headless Chrome runner for js/ship-planet-tests.js + js/ship-interior-tests.js.
// Zero npm deps: own static server + raw Chrome DevTools Protocol over node's global WebSocket.
//   node tools/test-browser.mjs [--only g1,g2] [--full] [--smoke] [--render] [--batch N] [--timeout MIN] [--keep]
//   node tools/test-browser.mjs --perf [--perf-frames N]   H03: rendering ON, 1280x720 DPR 1, per pose 60 warm-up + 240 rendered frames: renderer.info calls/tris (whole frame + per composer pass), rAF cadence, GPU ms (EXT_disjoint_timer_query_webgl2 when the GPU path has it), dynRes -> ~/nmg-builder/perf-<ts>.json
//   node tools/test-browser.mjs --shots [--shots-out DIR]   rendering ON, 1280x720 DPR 1, 20 posed PNGs (W7-T2: seven-exterior, burger-exterior, cvs, station-approach, catch-ring, partner-walk added) + index.html gallery with a YES / NO / note column per row (default ~/nmg-builder/shots/<ts>/)
//   node tools/test-browser.mjs --clip <suite>   W4-C1: a --live run of that suite recorded via CDP Page.startScreencast (<= 90 s, ~9 fps kept) -> ~/nmg-builder/clips/<ts>/<suite>.webm (--clip-fmt gif for a GIF); prints the path
//   node tools/test-browser.mjs --soak [--soak-min 30]   W4-I2: one page, scripted session (3 planets: land, walk to the 7/11 + shop, interior flight, dock + launch, exit to the galaxy + probe, re-enter) then the subplanet suite; fails on an empty galaxy after any exit (visible meshes / colour-uniform signature / on-screen planets vs baseline). --soak-break N self-tests the probe
//   node tools/test-browser.mjs --live --only interior,catch,hud   W7-T1: ONE visible (non-headless) Chrome window 1280x720, rendering ON, the page's own rAF loop, no fast-forward. File suites run through a source transform (liveTransform): T.kd/T.ku/T.step become awaited T.lkd/T.lku/T.lstep, which send REAL keys via CDP Input.dispatchKeyEvent (node-side bridge, Runtime.addBinding) and wait N real rAF frames. g-tests in --only run as in headless. A suite that passes headless and fails live is a FAIL.
// Chrome: env NMG_CHROME, else /Applications/Google Chrome.app, else `chromium`/`google-chrome` on PATH.
// Default (no flag) = --smoke. Rendering is skipped (window.EMGOR_NORENDER=1) except for ids that need pixels.
// Full JSON -> ~/nmg-builder/browser-<ts>.json. Exit 1 on any hard FAIL.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes('--' + n);
const val = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const LIVEALL = flag('live-all');      // W4c-T: every file suite live, one fresh Chrome per suite (the --live group loop), interior/hud/npc/station last
const ONLY = val('only', null) || val('clip', null) || (LIVEALL ? 'camera,roof,village,catch,party,hub,subplanet,verify,interior,hud,npc,station' : null);
const BATCH = Math.max(1, +val('batch', 4) || 4);
const TIMEOUT_MS = (+val('timeout', 25) || 25) * 60000;
const CLIP = val('clip', null);      // W4-C1: --clip <suite> = live run + CDP screencast to ~/nmg-builder/clips/<ts>/<suite>.gif|webm
const SOAK = flag('soak');
const LIVE = flag('live') || LIVEALL || !!CLIP;
const NEED_PIXELS = new Set(['g9', 'g26', 'gH1', 'subplanet', 'g31']);
const SMOKE = ['g1', 'g10', 'gW3', 'interior'];
// file-based suites: id -> js module (each exports run(engine, ship) -> { pass, ... }). Each runs alone on a clean page; add a line here for a new suite.
const _FILE_SUITES = { interior: 'ship-interior-tests', catch: 'ship-catch-tests', subplanet: 'ship-subplanet-tests', village: 'ship-village-tests', npc: 'ship-npc-tests', hud: 'ship-hud-tests', roof: 'ship-roof-tests', station: 'ship-station-tests', party: 'ship-party-tests', verify: 'ship-verify-tests', camera: 'ship-camera-tests', hub: 'ship-hub-tests', move: 'ship-move-tests' };

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

// ---------- static server ----------
const server = http.createServer((req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const lm = LIVE && p.match(/^\/__live\/(ship-[a-z0-9-]+)\.js$/);
    if (lm) {      // --live: the file suite with T.kd/T.ku/T.step rewritten to the awaited live bridge
      const src = liveTransform(fs.readFileSync(path.join(ROOT, 'js', lm[1] + '.js'), 'utf8'));
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }); return res.end(src);
    }
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.stat(f, (e, st) => {
      if (e || !st.isFile()) { res.writeHead(404, { 'Cache-Control': 'no-store' }); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(res);
    });
  } catch (e) { res.writeHead(500); res.end(); }
});
const listen = () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));

// ---------- chrome ----------
function findChrome() {
  if (process.env.NMG_CHROME) return process.env.NMG_CHROME;
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (fs.existsSync(mac)) return mac;
  for (const n of ['chromium', 'chromium-browser', 'google-chrome']) {
    const r = spawnSync('which', [n]); if (r.status === 0) return String(r.stdout).trim();
  }
  throw new Error('no Chrome found (set NMG_CHROME)');
}
let chrome = null, ws = null, msgId = 0, userDir = null;
const pending = new Map(), listeners = new Set();
function killChrome() {
  try { if (ws) ws.close(); } catch (e) {}
  ws = null;
  if (chrome) { try { chrome.kill('SIGKILL'); } catch (e) {} chrome = null; }
  if (userDir) { try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {} userDir = null; }
}
async function launch(extra) {
  killChrome();
  userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nmg-chrome-'));
  const args = [...(LIVE ? [] : ['--headless=new']), '--mute-audio', '--autoplay-policy=user-gesture-required', '--no-sandbox', '--disable-dev-shm-usage', '--window-size=' + VIEW.w + ',' + VIEW.h, '--remote-debugging-port=0', '--user-data-dir=' + userDir,
    '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    ...(LIVE ? [] : ['--autoplay-policy=no-user-gesture-required']), ...extra, 'about:blank'];
  chrome = spawn(findChrome(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((resolve, reject) => {
    let buf = ''; const to = setTimeout(() => reject(new Error('chrome: no DevTools URL in 30 s')), 30000);
    chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(to); resolve(m[1]); } });
    chrome.on('exit', (c) => { clearTimeout(to); reject(new Error('chrome exited ' + c)); });
  });
  ws = new WebSocket(url);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ws error')); });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    else if (m.method) listeners.forEach((l) => l(m));
  };
}
function send(method, params = {}, sessionId) {
  return new Promise((res, rej) => {
    const id = ++msgId;
    // 60 s cap: a page stuck in a sync loop never answers Runtime.evaluate, and without this the batch watchdog never gets a turn (hung 2.6 h once)
    const to = setTimeout(() => { if (pending.delete(id)) rej(new Error('cdp timeout: ' + method + ' (page hung)')); }, 60000);
    pending.set(id, { res: (v) => { clearTimeout(to); res(v); }, rej: (e) => { clearTimeout(to); rej(e); } });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
}
let sid = null, consoleErrors = [], VIEW = { w: 960, h: 540 };
const onEvent = (m) => {
  if (m.sessionId !== sid) return;
  if (m.method === 'Page.screencastFrame') { clipFrame(m.params); return; }
  if (m.method === 'Runtime.bindingCalled' && m.params.name === '__liveSend') { liveCall(m.params.payload); return; }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; consoleErrors.push((d.exception && d.exception.description) || d.text || 'exception'); }
};
listeners.add(onEvent);

// ---------- --clip: Page.startScreencast frames -> ffmpeg (gif by default, --clip-fmt webm) ----------
const clipSt = { dir: null, frames: [], t0: 0, on: false, max: 90 };
function clipFrame(p) {
  send('Page.screencastFrameAck', { sessionId: p.sessionId }, sid).catch(() => {});
  if (!clipSt.on) return;
  const t = p.metadata && p.metadata.timestamp ? p.metadata.timestamp : Date.now() / 1000;
  if (!clipSt.t0) clipSt.t0 = t;
  if (t - clipSt.t0 > clipSt.max) return;      // <= 90 s
  if (clipSt.frames.length && t - clipSt.frames[clipSt.frames.length - 1].t < 0.11) return;      // ~9 fps kept (the headful screencast delivers ~100/s)
  const f = path.join(clipSt.dir, 'f' + String(clipSt.frames.length).padStart(6, '0') + '.jpg');
  fs.writeFileSync(f, Buffer.from(p.data, 'base64')); clipSt.frames.push({ f, t });
}
async function clipStart() {
  clipSt.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nmg-clip-')); clipSt.frames = []; clipSt.t0 = 0; clipSt.on = true;
  await send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: 960, maxHeight: 540, everyNthFrame: 1 }, sid);
}
async function clipStop(suite) {
  clipSt.on = false; await send('Page.stopScreencast', {}, sid).catch(() => {});
  const fr = clipSt.frames; if (fr.length < 2) { console.log('clip: no frames captured'); return null; }
  const out = path.join(os.homedir(), 'nmg-builder', 'clips', CLIP_TS); fs.mkdirSync(out, { recursive: true });
  const webm = val('clip-fmt', 'webm') === 'webm', file = path.join(out, suite + (webm ? '.webm' : '.gif')), list = path.join(clipSt.dir, 'list.txt');
  let txt = ''; fr.forEach((x, i) => { txt += `file '${x.f}'\nduration ${Math.max(0.02, (i + 1 < fr.length ? fr[i + 1].t - x.t : 0.2)).toFixed(3)}\n`; }); txt += `file '${fr[fr.length - 1].f}'\n`;
  fs.writeFileSync(list, txt);
  const vf = webm ? 'fps=10,scale=960:-2' : 'fps=8,scale=512:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', vf, ...(webm ? ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '38'] : ['-loop', '0']), file], { stdio: ['ignore', 'ignore', 'inherit'] });
  try { fs.rmSync(clipSt.dir, { recursive: true, force: true }); } catch (e) {}
  if (r.status !== 0) { console.log('clip: ffmpeg failed'); return null; }
  const secs = (fr[fr.length - 1].t - fr[0].t).toFixed(1);
  console.log(`clip: ${file} (${fr.length} frames, ${secs} s, ${(fs.statSync(file).size / 1048576).toFixed(1)} MB)`); return file;
}
const CLIP_TS = new Date().toISOString().replace(/[:.]/g, '-');
let curTarget = null;
async function newPage() {
  if (curTarget) await send('Target.closeTarget', { targetId: curTarget }).catch(() => {});
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  curTarget = targetId;
  ({ sessionId: sid } = await send('Target.attachToTarget', { targetId, flatten: true }));
  await send('Runtime.enable', {}, sid); await send('Page.enable', {}, sid);
  await send('Emulation.setDeviceMetricsOverride', { width: VIEW.w, height: VIEW.h, deviceScaleFactor: 1, mobile: false }, sid);
  if (LIVE) {
    await send('Runtime.addBinding', { name: '__liveSend' }, sid);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, sid).catch(() => {});
    await send('Page.bringToFront', {}, sid).catch(() => {});
    await send('Page.addScriptToEvaluateOnNewDocument', { source: LIVE_PAGE }, sid);
  }
}
// ---------- --live bridge: page __LIVE.kd/ku/mouse -> CDP Input events from node; the page awaits the ack ----------
const KEYMAP = { Space: [' ', 32], ShiftLeft: ['Shift', 16, 1], ShiftRight: ['Shift', 16, 2], ControlLeft: ['Control', 17, 1], ControlRight: ['Control', 17, 2], AltLeft: ['Alt', 18, 1], AltRight: ['Alt', 18, 2], Escape: ['Escape', 27], Enter: ['Enter', 13], Tab: ['Tab', 9], Backspace: ['Backspace', 8], ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38], ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40], Backquote: ['`', 192], Minus: ['-', 189], Equal: ['=', 187], Slash: ['/', 191], Period: ['.', 190], Comma: [',', 188] };
const MODBIT = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
let liveMods = 0; const liveStats = { keys: 0, mouse: 0, unknown: new Set() };
function keyInfo(code) {
  if (KEYMAP[code]) return { key: KEYMAP[code][0], vk: KEYMAP[code][1], loc: KEYMAP[code][2] || 0 };
  let m = code.match(/^Key([A-Z])$/); if (m) return { key: m[1].toLowerCase(), vk: m[1].charCodeAt(0), loc: 0 };
  m = code.match(/^Digit([0-9])$/); if (m) return { key: m[1], vk: 48 + +m[1], loc: 0 };
  liveStats.unknown.add(code); return { key: code, vk: 0, loc: 0 };
}
async function liveCall(payload) {
  let o; try { o = JSON.parse(payload); } catch (e) { return; }
  try {
    if (o.t === 'key') {
      const k = keyInfo(o.code); liveStats.keys++;
      if (MODBIT[k.key]) liveMods = o.down ? (liveMods | MODBIT[k.key]) : (liveMods & ~MODBIT[k.key]);
      await send('Input.dispatchKeyEvent', { type: o.down ? 'rawKeyDown' : 'keyUp', code: o.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, location: k.loc, modifiers: liveMods }, sid);
    } else if (o.t === 'mouse') {
      liveStats.mouse++;
      await send('Input.dispatchMouseEvent', { type: o.type, x: o.x, y: o.y, button: o.button || 'none', buttons: o.buttons || 0, clickCount: o.clickCount || 0, modifiers: liveMods }, sid);
    }
  } catch (e) { process.stderr.write('[live] ' + e.message + '\n'); }
  try { await send('Runtime.evaluate', { expression: '__LIVE._ack(' + (+o.id) + ')', returnByValue: true }, sid); } catch (e) {}
}
// page side: window.__LIVE. kd/ku resolve one rAF after node dispatched the event (a real key is held for >= 1 frame); step(n) = n real rAF frames; nothing here calls engine.step.
const LIVE_PAGE = String.raw`window.__LIVE = (function () {
  var pend = {}, seq = 0;
  function raf1() { return new Promise(function (r) { requestAnimationFrame(function () { r(); }); }); }
  function send(o) { return new Promise(function (res) { var id = ++seq; pend[id] = res; o.id = id; window.__liveSend(JSON.stringify(o)); }); }
  return {
    _ack: function (id) { var r = pend[id]; delete pend[id]; if (r) r(); },
    step: function (n) { if (!(n > 0)) return Promise.resolve(); return new Promise(function (res) { var k = 0; requestAnimationFrame(function f() { if (++k >= n) res(); else requestAnimationFrame(f); }); }); },
    kd: function (c) { return send({ t: 'key', down: true, code: c }).then(raf1); },
    ku: function (c) { return send({ t: 'key', down: false, code: c }).then(raf1); },
    mouse: function (type, x, y, button, clickCount) { return send({ t: 'mouse', type: type, x: x, y: y, button: button || 'none', buttons: button === 'left' ? 1 : 0, clickCount: clickCount || 0 }); }
  };
})();`;
// ---------- --live source transform ----------
// Rewrites a file suite so its T.step/T.kd/T.ku calls await the live bridge. Light tokenizer (strings, templates, comments, regex literals, brace/function scopes, no arrows in the target suites);
// functions that contain such a call (directly or through a promoted named helper) become async and their named call sites get an await.
function liveTransform(src) {
  const n = src.length, fns = [], tev = [], cev = [], stack = [];
  let i = 0, pend = null, lastSig = '', lastWord = '', lastWordPos = -1;
  const isId = (c) => c && /[A-Za-z0-9_$]/.test(c), curFn = () => { for (let k = stack.length - 1; k >= 0; k--) if (stack[k]) return stack[k]; return null; };
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); if (e < 0) break; i = e; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '"' || c === "'") { i++; while (i < n && src[i] !== c) { if (src[i] === '\\') i++; i++; } i++; lastSig = '"'; lastWord = ''; continue; }
    if (c === '`') { i++; let dep = 0; while (i < n) { if (src[i] === '\\') { i += 2; continue; } if (src[i] === '`' && dep === 0) break; if (src[i] === '$' && src[i + 1] === '{') { dep++; i += 2; continue; } if (src[i] === '}' && dep > 0) { dep--; i++; continue; } i++; } i++; lastSig = '"'; lastWord = ''; continue; }
    if (c === '/' && (lastSig === '' || '(,=:[!&|?{};+-*%<>~^'.includes(lastSig) || lastWord === 'return' || lastWord === 'typeof')) {      // regex literal
      i++; let cls = false; while (i < n && (src[i] !== '/' || cls)) { if (src[i] === '\\') i++; else if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; i++; } i++;
      while (isId(src[i])) i++; lastSig = '"'; lastWord = ''; continue;
    }
    if (/\s/.test(c)) { i++; continue; }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i; while (isId(src[j])) j++; const w = src.slice(i, j), prev = src[i - 1];
      if (w === 'function') {
        const f = { kw: i, isAsync: lastWord === 'async' && lastWordPos >= 0, asyncPos: lastWordPos, name: null }; fns.push(f);
        let k = j; while (/\s/.test(src[k])) k++; if (src[k] === '*') k++; while (/\s/.test(src[k])) k++;
        const m = src.slice(k, k + 80).match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/); if (m) f.name = m[1];
        if (!f.name) { const lb = src.slice(Math.max(0, i - 80), i).match(/([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?$/); if (lb) f.name = lb[1]; }      // var name = function () {}
        pend = f;
      } else if (w === 'T' && prev !== '.' && !isId(prev)) {
        const m = src.slice(j, j + 8).match(/^\.(step|kd|ku)\(/); if (m) tev.push({ pos: i, len: 1 + m[0].length, what: m[1], fn: curFn() });
      } else if (prev !== '.' && src[j] === '(' && lastWord !== 'function') cev.push({ pos: i, name: w, fn: curFn() });
      lastWord = w; lastWordPos = i; lastSig = 'a'; i = j; continue;
    }
    if (c === '{') { stack.push(pend); pend = null; } else if (c === '}') stack.pop();
    lastSig = c; lastWord = ''; lastWordPos = -1; i++;
  }
  const need = new Set(); tev.forEach((e) => { if (e.fn) need.add(e.fn); });
  for (let ch = true; ch;) {
    ch = false;
    const names = new Set(); need.forEach((f) => { if (f.name && !f.isAsync) names.add(f.name); });
    cev.forEach((e) => { if (e.fn && names.has(e.name) && !need.has(e.fn)) { need.add(e.fn); ch = true; } });
  }
  const names = new Set(); need.forEach((f) => { if (f.name && !f.isAsync) names.add(f.name); });
  const edits = [];
  tev.forEach((e) => edits.push({ pos: e.pos, del: e.len, ins: 'await T.l' + e.what + '(' }));
  cev.forEach((e) => { if (names.has(e.name)) edits.push({ pos: e.pos, del: 0, ins: 'await ' }); });
  need.forEach((f) => { if (!f.isAsync) edits.push({ pos: f.kw, del: 0, ins: 'async ' }); });
  edits.sort((a, b) => b.pos - a.pos);
  let out = src; edits.forEach((e) => { out = out.slice(0, e.pos) + e.ins + out.slice(e.pos + e.del); });
  out = out.replace(/(\bfrom\s*|\bimport\s*\(\s*)(['"])\.\/([^'"]+)\2/g, '$1$2/js/$3$2');
  return out;
}
async function evalJs(expr, awaitPromise = true) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true }, sid);
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r.result.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let scriptId = null, port = 0;
// fresh page load; norender decides EMGOR_NORENDER before any page script runs
async function loadPage(norender, readyMs, fresh) {
  if (fresh) { await launch(gpuFlags); await newPage(); }   // new Chrome process per batch: nothing survives from the last one
  if (scriptId) { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId }, sid).catch(() => {}); scriptId = null; }
  if (norender) ({ identifier: scriptId } = await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.EMGOR_NORENDER = 1;' }, sid));
  await send('Page.navigate', { url: 'about:blank' }, sid);
  await sleep(600);   // let the closed tab flush its unload saves before the wipe
  await send('Storage.clearDataForOrigin', { origin: `http://127.0.0.1:${port}`, storageTypes: 'local_storage,session_storage,indexeddb,cache_storage' }).catch(() => {});   // saved ship profile from the previous batch would leak in
  consoleErrors = [];
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/?nocache=${Date.now()}&perf=0` }, sid);
  const t0 = Date.now();
  while (Date.now() - t0 < readyMs) {
    let ok = false;
    try { ok = await evalJs('!!(window.EMGOR_GALAXY && window.EMGOR_GALAXY.engine && window.EMGOR_SHIP)', false); } catch (e) {}
    if (ok) return true;
    await sleep(500);
  }
  return false;
}
async function ensureReady(norender) {
  if (await loadPage(norender, 60000, true)) return;
  if (!gpuFlags.length) {   // first failure: relaunch with software GL
    gpuFlags = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
    process.stderr.write('[browser] engine not ready in 60 s, relaunching with swiftshader\n');
    await launch(gpuFlags); await newPage();
    if (await loadPage(norender, 120000)) return;
  }
  throw new Error('EMGOR_GALAXY.engine / EMGOR_SHIP never appeared');
}
let gpuFlags = [];

// ---------- run ----------
async function runBatch(ids, norender) {
  await ensureReady(norender);
  const rec = CLIP && ids.includes(CLIP);
  if (rec) await clipStart();
  try { return await runBatch2(ids, norender); } finally { if (rec) { const f = await clipStop(CLIP); if (f) clipFiles.push(f); } }
}
const clipFiles = [];
async function runBatch2(ids, norender) {
  const FILE_SUITES = _FILE_SUITES;
  const idsJ = JSON.stringify(ids.filter((i) => !FILE_SUITES[i]));
  const suitesJ = JSON.stringify(ids.filter((i) => FILE_SUITES[i]).map((i) => [i, FILE_SUITES[i]]));
  await evalJs(`(function(){ window.__gres = null; (async function(){
    var out = {};
    var ids = ${idsJ};
    if (ids.length) { var t = await import('./js/ship-planet-tests.js');
      for (var i = 0; i < ids.length; i++) { var _s = performance.now(); var r = await t.runAll(EMGOR_GALAXY.engine, EMGOR_SHIP, { only: [ids[i]] });   // one id per call: true per-test seconds
        out[ids[i]] = r[ids[i]] || { pass: false, error: 'id not run (unknown?)' }; out[ids[i]].seconds = +((performance.now() - _s) / 1000).toFixed(1); } }
    var suites = ${suitesJ};
    for (var k = 0; k < suites.length; k++) { var sid = suites[k][0], _t = performance.now();
      try { var m = await import('./${LIVE ? '__live' : 'js'}/' + suites[k][1] + '.js'); out[sid] = await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP); } catch (e) { out[sid] = { pass: false, error: String(e && e.stack || e) }; }
      out[sid].seconds = +((performance.now() - _t) / 1000).toFixed(1); }
    return out;
  })().then(function(r){ window.__gres = r; }, function(e){ window.__gres = { __error: String(e && e.stack || e) }; }); return 1; })()`, false);
  const t0 = Date.now();
  while (Date.now() - t0 < TIMEOUT_MS) {
    await sleep(2000);
    let r = null;
    try { r = await evalJs('window.__gres ? JSON.stringify(window.__gres) : null', false); } catch (e) { if (/Target closed|crash|detached|cdp timeout/i.test(e.message)) return { __error: 'page died: ' + e.message }; }
    if (r) return JSON.parse(r);
  }
  return { __error: 'batch timeout ' + TIMEOUT_MS / 60000 + ' min' };
}
const clip = (o, n) => { const c = Object.assign({}, o); delete c.pass; const s = JSON.stringify(c); return s.length > n ? s.slice(0, n) : s; };
function verdict(res, id) {
  if (!res || res.__error) return { pass: false, detail: (res && res.__error || 'no result').slice(0, 300) };
  const r = res[id];
  if (!r) return { pass: false, detail: 'no result for id' };
  return { pass: !!r.pass, detail: clip(r, 300), secs: r.seconds };
}


// ---------- --shots: posed screenshots (rendering ON) ----------
// Page-side poses live in window.__P (async fns, each returns { ok, why }); node captures after every pose.
const SHOT_PAGE = String.raw`(function(){
  var S = window.__S = {}, P = window.__P = {};
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function hideStart() { var bs = document.querySelectorAll('b'); for (var i = 0; i < bs.length; i++) if (bs[i].textContent === 'NO MANS GOR' && bs[i].parentNode && bs[i].parentNode !== document.body) bs[i].parentNode.style.display = 'none'; }      // start-card overlay covers every shot
  async function settle(n) { var T = S.T; for (var i = 0; i < n; i += 10) { T.step(Math.min(10, n - i)); await T.pause(); } hideStart(); await sleep(120); T.step(2); hideStart(); await sleep(60); }
  function face(tp) { var hum = S.ship._g.hum, up = hum.pos.clone().normalize(), d = tp.clone().sub(hum.pos); d.addScaledVector(up, -d.dot(up)); if (d.lengthSq() > 1e-14) { d.normalize(); hum.hf.copy(d); hum.face.copy(d); } }
  async function landOn(node) {      // gpFoot for one node: land, step out
    var T = S.T, ship = S.ship; await T.pause(); T.fly(); T.near(node);
    var d = T.landDir(node); if (!d) return false;
    T.hoverAt(node, d, 2); T.step(40); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
    for (var i = 0; i < 700 && ship.gmode !== 'landed'; i++) T.step(1);
    T.step(180); T.kd('KeyZ'); T.ku('KeyZ'); T.step(8);
    return ship.gmode === 'foot';
  }
  P.init = async function () {
    var t = await import('./js/ship-planet-tests.js'); S.t = t; var T = t.makeHarness(EMGOR_GALAXY.engine, EMGOR_SHIP, {}); await T.setup();
    S.T = T; S.ship = EMGOR_SHIP; S.THREE = T.THREE; S.node = T.pick(); S.L = T.L(); S.H = S.ship._g.hOf(S.L);
    return { ok: !!S.node, why: S.node ? '' : 'no planet' };
  };
  P.orbit = async function () { var T = S.T, n = S.node; T.fly(); T.place(n, 3, T.safeWorldDir(n, 3), 0); await settle(40); return { ok: true }; };
  P.descent = async function () { var T = S.T, n = S.node; T.fly(); T.place(n, 1.2, T.safeWorldDir(n, 1.2), 0); await settle(60); return { ok: true }; };
  P.noon = async function () {      // land on the first planet that has a village + store (fallback: first that lands), step out
    var T = S.T, ship = S.ship, nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); }), first = null, n;
    ship.ps.sunElev = 0.9;
    for (var i = 0; i < nodes.length && i < 6; i++) {
      n = nodes[i]; if (!(await landOn(n))) continue;
      if (!first) first = n;
      var hasV = false; try { hasV = !!ship.village.make(); } catch (e) {}
      if (hasV && ship.world && ship.world.stores && ship.world.stores[0]) { S.node = n; S.hasVillage = true; break; }
      T.fly();
    }
    if (ship.gmode !== 'foot') { if (!first || !(await landOn(first))) return { ok: false, why: 'could not land on foot' }; S.node = first; try { ship.village.make(); } catch (e) {} }
    T.step(30); S.pad = ship._g.hum.pos.clone(); S.sPos = ship._g.land.sPos.clone();
    var hum = ship._g.hum; face(S.sPos.clone().negate()); hum.pitch = 0.1;      // look away from the ship, over the pad
    await settle(40); return { ok: true, why: S.node.id + (S.hasVillage ? ' (village)' : ' (no village)') };
  };
  P.beside = async function () {      // on foot 3 H from the ship, facing it
    var ship = S.ship, hum = ship._g.hum, land = ship._g.land, up = hum.pos.clone().normalize(), sp = land.sPos.clone(), t = new S.THREE.Vector3().crossVectors(up, new S.THREE.Vector3(0.3, 1, 0.2)).normalize();
    var p = sp.clone().addScaledVector(t, 3 * S.H).normalize().multiplyScalar(hum.hr);
    hum.pos.copy(p); hum.air = false; hum.vv = 0; face(sp); hum.pitch = 0.15; await settle(60); return { ok: true };
  };
  P.dusk = async function () { S.ship.ps.sunElev = 0.05; await settle(50); return { ok: true }; };
  P.night = async function () { S.ship.ps.sunElev = -0.6; await settle(50); return { ok: true }; };
  P.village = async function () {
    var ship = S.ship, T = S.T, hum = ship._g.hum; S.ship.ps.sunElev = 0.9;
    if (!S.hasVillage || !ship.village.v) return { ok: false, why: 'no village on the landed planet' };
    var v = ship.village.v; ship.village.goto(0, 11); T.step(40);
    var c = new S.THREE.Vector3(); v.toParent(new S.THREE.Vector3(0, 0, 0), c); face(c); hum.pitch = 0.1; await settle(60);
    return { ok: true, why: 'huts ' + v.huts.length };
  };
  P.seven = async function () {      // W4d: stand INSIDE the 7/11 at the customer spot in front of the counter (sto.counter.pos is the customer spot, 1.3 m from the door wall and the lens boom jams there: 4.7 m back from it = 1.8 m in front of the counter, lens 2 m behind the head, inside), facing the counter; the lens boom runs back toward the door side, still under the roof
    var ship = S.ship, T = S.T, hum = ship._g.hum, sto = ship.world.stores[0], I = sto && sto.interior; if (!I) return { ok: false, why: 'no 7/11 interior' };
    var ps = ship.ps, THREE = S.THREE, L = S.L, K = -4.7;
    function groundAt(v) { var d = v.clone().normalize(), r = ps.groundTruth(d.x, d.y, d.z); return d.multiplyScalar(r); }
    var cnt = sto.counter.pos.clone(), lc = cnt.clone().applyMatrix4(I.inverse), pt = groundAt(new THREE.Vector3(lc.x, 0, lc.z + K).applyMatrix4(I.matrix));
    hum.pos.copy(pt); hum.hr = hum.gr = hum.vh = pt.length(); hum.air = false; hum.vv = 0; T.step(30); face(new THREE.Vector3(lc.x, 0, lc.z - 2.9).applyMatrix4(I.matrix)); hum.pitch = 0.1; await settle(120);
    var FT = await import('./js/ship-foot.js'), ll = FT.CAMDBG.lens.clone().applyMatrix4(I.inverse), lh = hum.pos.clone().applyMatrix4(I.inverse);
    return { ok: true, why: 'player inside=' + !!(I.inside && I.inside(hum.pos)) + ' local (' + lh.x.toFixed(1) + ', ' + lh.z.toFixed(1) + ') lens (' + ll.x.toFixed(1) + ', ' + ll.z.toFixed(1) + ') room w ' + I.size.w + ' d ' + I.size.d + ' (door = +z, counter z ' + lc.z.toFixed(1) + ')' };
  };
  P.hut = async function () {      // W4d: stand INSIDE the nearest hut, 1.4 m back from its centre, facing the side of the room that holds the bed + chest, so the lens (boom behind the player) stays inside the walls
    var ship = S.ship, T = S.T, hum = ship._g.hum, v = ship.village.v; if (!v || !v.huts.length) return { ok: false, why: 'no huts' };
    var hut = v.huts.slice().sort(function (a, b) { return Math.hypot(a.center[0], a.center[1]) - Math.hypot(b.center[0], b.center[1]); })[0], f = hut.door.front, c = hut.center;
    var dl = Math.hypot(f[0] - c[0], f[1] - c[1]) || 1, dx = (f[0] - c[0]) / dl, dz = (f[1] - c[1]) / dl, K = -0.4, Y = 1;      // d = unit vector centre -> door
    var x = c[0] + dx * K, z = c[1] + dz * K; ship.village.goto(x, z); T.step(40);
    var tg = new S.THREE.Vector3(); v.toParent(new S.THREE.Vector3(c[0] - dx * 3 * Y, 0, c[1] - dz * 3 * Y), tg); face(tg); hum.pitch = 0.1; await settle(200);
    var FT = await import('./js/ship-foot.js'), lc = v.toLocal(FT.CAMDBG.lens.clone(), new S.THREE.Vector3()), lh = v.toLocal(hum.pos, new S.THREE.Vector3());
    var along = function (q) { return ((q.x - c[0]) * dx + (q.z - c[1]) * dz).toFixed(2); }, lat = function (q) { return ((q.x - c[0]) * -dz + (q.z - c[1]) * dx).toFixed(2); };
    return { ok: true, why: hut.id + ' player (door-axis ' + along(lh) + ', lat ' + lat(lh) + ') lens (' + along(lc) + ', ' + lat(lc) + ') m; inside walls = |axis| < 3.5, |lat| < 3.9' };
  };
  P.nightStorm = async function () {      // W4d (W4c-H patch): night + storm, open sky 2 H outside the 7/11 door, facing the counter so the roof edge sits at the top of the frame
    var ship = S.ship, ps = ship.ps, sto = ship.world && ship.world.stores[0], I = sto && sto.interior; if (!I) return { ok: false, why: 'no 7/11 on this planet' };
    var hd = I.size.d / 2, door = new S.THREE.Vector3(0, 0, hd).applyMatrix4(I.matrix), out = new S.THREE.Vector3(0, 0, 1).transformDirection(I.matrix), cnt = sto.counter.pos.clone();
    ps.sunElev = -0.6; ps.setWeather('storm'); standAt(groundAt(door.addScaledVector(out, 2 * S.H)), cnt, 0.12); await settle(150);
    return { ok: true, why: 'storm ' + ps.weather.storm.toFixed(2) + ', ' + (ship._g.hum.pos.distanceTo(cnt) / S.H).toFixed(1) + ' H from the counter, inside=' + !!(I.inside && I.inside(ship._g.hum.pos)) };
  };
  P.stormEnd = async function () { try { S.ship.ps.setWeather(null); S.ship.ps.sunElev = 0.9; } catch (e) {} S.T.step(20); return { ok: true }; };
  P.hub = async function () {      // W4d: lands on the first reachable planet whose planetSpec lists a hub (the hub suite's search; metagor has none), then enters it
    var ship = S.ship, T = S.T, hb = ship.hub; if (!hb) return { ok: false, why: 'no ship.hub' };
    var got = await withStructure('hub', function () { try { var sp = ship.dbg.planetSpec(); return !!(sp && sp.spec && JSON.stringify(sp.spec).indexOf('hub') >= 0); } catch (e) { return false; } });
    if (got === 'more') return { ok: false, retry: true, why: 'trying the next hub planet' };
    if (got === 'none') return { ok: false, why: 'no hub planet reachable [' + S.lastWhy + ']' };
    for (var i = 0; i < 60 && !(hb.raw && hb.raw.in); i++) { try { hb.enter(); } catch (e) {} T.step(5); await T.pause(); }
    if (!(hb.raw && hb.raw.in)) return { ok: false, why: 'hub not entered on ' + S.node.id };
    var HB = hb.raw, I = HB.hub.interior, rm = I.rooms.slice().sort(function (a, b) { var ba = a.box, bb = b.box; return (bb.max[0] - bb.min[0]) * (bb.max[2] - bb.min[2]) - (ba.max[0] - ba.min[0]) * (ba.max[2] - ba.min[2]); })[0], bx = rm.box;      // the largest room
    var px = (bx.min[0] + bx.max[0]) / 2, pz = bx.min[2] + Math.min(9, 0.3 * (bx.max[2] - bx.min[2])), fy = I.floorAt([px, bx.min[1] + 0.1, pz]);
    HB.p.set(px, fy == null ? bx.min[1] : fy, pz); HB.air = false; HB.vy = 0; HB.camD = 3; hb.face(0, 1); S.ship._g.hum.pitch = 0.15; await settle(90); S.inHub = true;      // stand 30 % into the room (max 9 m) facing across it: the lens (boom behind) stays inside, nothing between lens and room
    var pn = S.ship.ps.active, v = new S.THREE.Vector3(), qI = new S.THREE.Quaternion(); v.copy(EMGOR_GALAXY.engine.camera.position).sub(pn.anchor.position).applyQuaternion(qI.copy(pn.mesh.quaternion).invert()).sub(HB.pos).applyQuaternion(HB.qi).multiplyScalar(1 / HB.mu);
    return { ok: true, why: 'hub on ' + S.node.id + ' room ' + rm.id + ' ' + (bx.max[0] - bx.min[0]).toFixed(1) + ' x ' + (bx.max[2] - bx.min[2]) .toFixed(1) + ' m, lens (' + v.x.toFixed(1) + ', ' + v.y.toFixed(1) + ', ' + v.z.toFixed(1) + ') box x ' + bx.min[0].toFixed(1) + '..' + bx.max[0].toFixed(1) + ' y ..' + bx.max[1].toFixed(1) + ' z ' + bx.min[2].toFixed(1) + '..' + bx.max[2].toFixed(1) };
  };
  P.hubExit = async function () { try { S.ship.hub.exit(); } catch (e) {} S.T.step(30); S.inHub = false; return await P.goHome(); };
  P.brawl = async function () {
    var ship = S.ship, T = S.T, hum = ship._g.hum; if (ship.gmode !== 'foot') return { ok: false, why: 'not on foot: ' + ship.gmode };
    if (!S.hasVillage || !ship.village.v) return { ok: false, why: 'no village (villager NPC)' };
    var vs = ship.village.info().villagers.filter(function (v) { return v.role !== 'elder' && v.role !== 'golum'; }); if (!vs.length) return { ok: false, why: 'no human villager' };
    for (var a = 0; a < vs.length && ship.footTarget().kind !== 'villager'; a++) {
      ship.village.goto(vs[a].x, vs[a].z - 6); T.step(30);
      for (var i = 0; i < 14 && ship.footTarget().kind !== 'villager'; i++) { T.kd('KeyW'); T.step(10); T.ku('KeyW'); T.step(4); }
    }
    if (ship.footTarget().kind !== 'villager') return { ok: false, why: 'never faced a villager' };
    T.kd('KeyF'); T.ku('KeyF'); T.step(10);
    for (i = 0; i < 40 && !/AGAIN/.test((document.querySelector('.gor-prompt') || {}).textContent || ''); i++) { await sleep(100); T.step(2); }
    T.kd('KeyF'); T.ku('KeyF');
    for (i = 0; i < 400 && !document.body.classList.contains('sh-fight'); i++) { T.step(1); if (i % 20 === 0) await T.pause(); }
    if (!document.body.classList.contains('sh-fight')) return { ok: false, why: 'fight never started' };
    for (i = 0; i < 125; i++) { T.kd(i % 2 ? 'KeyJ' : 'KeyD'); T.step(1); T.ku(i % 2 ? 'KeyJ' : 'KeyD'); if (i % 10 === 0) await T.pause(); }      // ~2 s of fight
    await sleep(100); T.step(2); return { ok: true };
  };
  P.brawlEnd = async function () {
    var T = S.T; T.kd('Escape'); T.ku('Escape'); for (var i = 0; i < 30 && document.body.classList.contains('sh-fight'); i++) { T.step(10); await sleep(50); } T.step(60); return { ok: true };
  };
  P.station = async function () {
    var ship = S.ship, T = S.T; T.fly(); await T.pause(); var r = ship.dbg.gotoStation(); if (!r) return { ok: false, why: 'gotoStation refused (station not visible here)' };
    T.step(25); T.kd('KeyZ'); T.ku('KeyZ'); T.step(3);
    for (var i = 0; i < 1500 && ship.gmode !== 'sfoot'; i++) T.step(1);
    if (ship.gmode !== 'sfoot') return { ok: false, why: 'never docked: ' + ship.gmode }; await settle(60); return { ok: true };
  };
  P.stationEnd = async function () {
    var ship = S.ship, T = S.T; if (ship.gmode === 'sfoot') { ship.dbg.gotoShip(); T.step(20); T.kd('KeyZ'); T.step(200); T.ku('KeyZ'); T.step(3); for (var i = 0; i < 1500 && ship.gmode !== 'fly'; i++) T.step(1); }      // W6: deck Z is a HOLD to launch (tap = seat)
    return { ok: true, why: ship.gmode };
  };
  P.interior = async function () {
    var ship = S.ship, T = S.T; try { ship.rev25.noInterior = false; } catch (e) {}
    for (var w = 0; w < 100 && !ship.rev25.modReady; w++) await sleep(100);
    if (!ship.rev25.modReady) return { ok: false, why: 'interior module never loaded' };
    T.fly(); T.clearSpace(); T.step(2); T.kd('KeyW'); T.step(60); T.ku('KeyW'); T.clearKeys();
    T.kd('KeyF'); T.ku('KeyF'); T.step(1); if (ship.gmode !== 'ifoot') return { ok: false, why: 'F did not enter the interior: ' + ship.gmode };
    await settle(80); return { ok: true };
  };
  // ---- W7-T2 poses ----
  function groundAt(v) { var d = v.clone().normalize(), r = S.ship.ps.groundTruth(d.x, d.y, d.z); return d.multiplyScalar(r); }
  function standAt(pt, look, pitch) { var hum = S.ship._g.hum; hum.pos.copy(pt); hum.hr = hum.gr = hum.vh = pt.length(); hum.air = false; hum.vv = 0; S.T.step(30); face(look); hum.pitch = pitch; }
  // a pose needing a structure the landed planet may not have. One landing attempt per call (a call must stay under the runner's 60 s CDP cap); the runner repeats while the answer says retry.
  // Candidates are the rocky/lush planets whose planetSpec lists the kind (PGEN.applySpecRules + hasStructure), not embedded sub-planets.
  async function withStructure(kind, get) {
    var T = S.T, ship = S.ship, PGEN = await import('./js/ship-planet-gen.js'), st = S.cands || (S.cands = {}), c = st[kind]; if (!S.home) S.home = S.node;
    if (ship.gmode === 'foot' && get()) return 'found';
    if (!c) {
      var nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); }), list = [], rest = [];
      nodes.forEach(function (n) { try { var nid = String(n.id), sp = PGEN.applySpecRules(PGEN.planetSpec(nid, { biome: ship.ps.lookOf(n), palette: n.pal }), nid, /metagor$/.test(nid)); if (PGEN.hasStructure(sp, kind)) list.push(n); else rest.push(n); } catch (e) { rest.push(n); } });
      list = list.concat(rest).slice(0, 10);      // planets whose spec lists the kind first, the rest as a fallback
      c = st[kind] = { list: list, i: 0, log: [] };
    }
    if (c.i >= c.list.length) { S.lastWhy = c.log.join('; '); return 'none'; }
    var n2 = c.list[c.i++];
    try { if (!(await landOn(n2))) { c.log.push(String(n2.id).split('.').pop() + ': no foot (' + ship.gmode + ')'); T.fly(); return 'more'; } } catch (e) { c.log.push(String(n2.id).split('.').pop() + ': ' + String(e.message).slice(0, 50)); try { T.fly(); } catch (e2) {} return 'more'; }      // embedded sub-planets throw 'cannot approach'
    T.step(90); if (get()) { S.node = n2; return 'found'; }
    c.log.push(String(n2.id).split('.').pop() + ': on foot, none here'); T.fly(); return 'more';
  }
  P.sevenExt = async function () {      // 5 L outside the 7/11 door (the door is local +z of the interior frame), facing the counter, 0.05 pitch
    var ship = S.ship, sto = ship.world && ship.world.stores[0], I = sto && sto.interior; if (!I) return { ok: false, why: 'no 7/11 on this planet' };
    var hd = I.size.d / 2, door = new S.THREE.Vector3(0, 0, hd).applyMatrix4(I.matrix), out = new S.THREE.Vector3(0, 0, 1).transformDirection(I.matrix), cnt = sto.counter.pos.clone();
    var pt = groundAt(door.addScaledVector(out, 5 * S.L)); standAt(pt, cnt, 0.05); await settle(60);
    return { ok: true, why: 'inside=' + !!(I.inside && I.inside(ship._g.hum.pos)) + ' dist ' + (ship._g.hum.pos.distanceTo(cnt) / S.L).toFixed(1) + ' L from counter' };
  };
  async function ext(kind, get, label) {
    var ship = S.ship, got = await withStructure(kind, function () { return !!get(); });
    if (got === 'more') return { ok: false, retry: true, why: 'trying the next ' + label + ' planet' };
    if (got === 'none') return { ok: false, why: 'no ' + label + ': the landed planet has none and none of 10 reachable rocky/lush planets tried (spec-listed first) has one [' + S.lastWhy + ']' };
    var b = get(), pos = b.pos.clone(), out = new S.THREE.Vector3(0, 0, 1).transformDirection(b.matrix);
    standAt(groundAt(pos.clone().addScaledVector(out, 4 * S.L)), pos, 0.05); await settle(60);
    return { ok: true, why: label + ' on ' + S.node.id + ', ' + (ship._g.hum.pos.distanceTo(pos) / S.L).toFixed(1) + ' L' };
  }
  P.burgerExt = function () { return ext('burger', function () { return S.ship.world.burgerHouse; }, 'Burger House'); };
  P.cvsExt = function () { return ext('cvs', function () { return S.ship.world.cvs; }, 'CVS'); };
  P.stationApproach = async function () {      // fly mode, gotoStation puts the nose 40 L from the dock mouth: back off along the line to 60 L, facing it. The station drifts, so re-place right before the capture (no long settle).
    var ship = S.ship, T = S.T; T.fly(); await T.pause();
    function place() { if (!ship.dbg.gotoStation()) return false; ship.shipRoot.position.addScaledVector(new S.THREE.Vector3(0, 0, -1).applyQuaternion(ship.shipRoot.quaternion), -20 * S.L); return true; }
    if (!place()) return { ok: false, why: 'gotoStation refused (station not visible here)' };
    hideStart(); T.step(2); await sleep(150); T.step(1); hideStart(); place(); T.step(1); await sleep(50); hideStart();
    var st = ship.dbg.stationState(); return { ok: true, why: 'dock ' + st.dist.toFixed(1) + ' L (target 60)' };
  };
  P.catchRing = async function () {      // W4-C T2: pose helper exported by js/ship-catch-tests.js; lands first if the earlier poses left us flying
    var ship = S.ship, T = S.T, m = await import('./js/ship-catch-tests.js');
    { T.fly(); T.step(10); var all = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5; }), leaf = all.filter(function (n) { return T.reachable(n) && !all.some(function (m) { return String(m.id).indexOf(String(n.id) + '.') === 0; }); }), ok = false;      // a parent system's globe holds its subplanets: land on a leaf
      for (var li = 0; li < leaf.length && li < 3 && !ok; li++) { try { ok = await landOn(leaf[li]); } catch (e) { ok = false; } if (ok) S.node = leaf[li]; }
      if (!ok) return { ok: false, why: 'could not land on a leaf planet' }; }
    S.ring = await m.catchRingPose(EMGOR_GALAXY.engine, ship, T, {});
    if (S.ring.ok) { await settle(2); }
    return { ok: S.ring.ok, why: S.ring.why };
  };
  P.catchRingEnd = async function () { try { if (S.ring && S.ring.release) S.ring.release(); } catch (e) {} S.ring = null; S.T.clearKeys(); S.T.fly(); S.T.step(10); return { ok: true }; };
  P.partnerWalk = async function () {      // party mon active, 120 frames of W, the partner should be beside the player
    var ship = S.ship, T = S.T, PKF = await import('./js/pokemans-fighter.js'), PKP = await import('./js/pokemans-party.js');
    if (ship.gmode !== 'foot') { var nodes = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5 && T.reachable(n); }); if (!nodes.length || !(await landOn(S.node || nodes[0]))) return { ok: false, why: 'could not land on foot' }; }
    if (S.pad && S.sPos) { var hu = ship._g.hum, ps0 = S.pad.clone(); hu.pos.copy(ps0); hu.hr = hu.gr = hu.vh = ps0.length(); hu.air = false; hu.vv = 0; T.step(20); face(S.sPos.clone().negate()); hu.pitch = 0.1; T.step(20); }      // W4d: start on the open pad ground, facing away from the ship (the run must not go into a hut doorway)
    var pf = ship.dbg.profile(), mon = PKF.trainerTeam('shots-partner', 11, 'villager', 1)[0]; mon.level = 12; mon.hp = PKP.maxHp(mon);
    if (!pf.pokemans.some(function (m) { return m.id === mon.id; })) pf.pokemans.push(mon); pf.party = [mon.id]; pf.activeMon = mon.id;
    var fol = function () { return ship.rev27.R.follow; };
    for (var w = 0; w < 200 && !(fol().pet && fol().pp); w++) T.step(1);
    T.step(30); T.kd('KeyW'); for (var f = 0; f < 120; f++) { T.step(1); if (f % 20 === 0) await T.pause(); } T.ku('KeyW'); T.clearKeys();
    await settle(90); var F = fol(), hum = ship._g.hum; if (!F.pet) return { ok: false, why: 'partner never walked out' };      // 1.5 s after the run the partner has caught up
    { face(F.lpp); hum.pitch = 0.12; await settle(30); face(F.lpp); await settle(20); }      // W4d: turn to face the partner (it trails behind the runner, i.e. behind the lens too): player + partner ahead of the lens, both in frame; F.lpp = partner planet-local position
    var colTxt = ''; try {      // W4-C: where the partner is on screen + its mean vertex colour (HSL), so 'pale grey-white' is a number
      var gp = new S.THREE.Vector3(), cam = EMGOR_GALAXY.engine.camera, bs = [], hsl = { h: 0, s: 0, l: 0 }, cs = new S.THREE.Color(), n = 0, r = 0, g = 0, b = 0;
      F.pet.group.getWorldPosition(gp); gp.project(cam); F.pet.group.traverse(function (o) { var c = o.geometry && o.geometry.attributes && o.geometry.attributes.color; if (c) { for (var i = 0; i < c.count; i++) { r += c.getX(i); g += c.getY(i); b += c.getZ(i); n++; } } });
      if (n) { cs.setRGB(r / n, g / n, b / n); cs.getHSL(hsl); colTxt = ', screen (' + ((gp.x + 1) * 640).toFixed(0) + ',' + ((1 - gp.y) * 360).toFixed(0) + '), mean body colour HSL ' + hsl.h.toFixed(2) + ' / ' + hsl.s.toFixed(2) + ' / ' + hsl.l.toFixed(2) + ' (' + n + ' verts)'; }
    } catch (e) { colTxt = ', colour probe threw ' + e.message; }
    return { ok: true, why: mon.sp.name + ' ' + (F.lpp.distanceTo(hum.pos) / S.H).toFixed(1) + ' H from the player' + colTxt };
  };
  P.goHome = async function () { var T = S.T; if (S.home && S.node !== S.home) { try { await landOn(S.home); S.node = S.home; } catch (e) {} } T.fly(); T.step(10); return { ok: true, why: S.ship.gmode }; };
  P.interiorEnd = async function () { var ship = S.ship, T = S.T; try { if (ship.gmode === 'ifoot') { ship.rev25.leaveInteriorFlight && ship.rev25.leaveInteriorFlight(); T.step(10); T.kd('KeyF'); T.ku('KeyF'); T.step(5); } } catch (e) {} T.fly(); T.step(10); return { ok: true, why: ship.gmode }; };
  P.reset = async function () { try { S.ship.ps.sunElev = null; S.ship.ps.setWeather(null); } catch (e) {} return { ok: true }; };
})()`;

async function runShots() {
  VIEW = { w: 1280, h: 720 };
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = val('shots-out', path.join(os.homedir(), 'nmg-builder', 'shots', ts)).replace(/^~(?=$|\/)/, os.homedir());
  fs.mkdirSync(dir, { recursive: true });
  await ensureReady(false);   // rendering ON; falls back to swiftshader on its own
  await evalJs(SHOT_PAGE, false);
  const call1 = async (name) => {
    try { return await evalJs(`window.__P.${name}()`); } catch (e) { return { ok: false, why: 'threw ' + String(e.message).split('\n')[0].slice(0, 160) }; }
  };
  async function brawlMid() {      // W4d: the standalone GOR BRAWL page (smash.html), human pilot vs CPU L8, ~7 s into the match, fed a scripted (no-RNG) button pattern; the world fight (row 12) is the villager version
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/smash.html?nocache=${Date.now()}` }, sid);
    for (let k = 0; k < 40; k++) { await sleep(500); try { if (await evalJs('!!(window.SMASH && window.SMASH.game)', false)) break; } catch (e) {} }
    const r = await evalJs(`(function(){ var Sm = window.SMASH; if (!Sm) return { ok: false, why: 'no window.SMASH' }; var B = Sm.B;
      Sm.start({ players: [{ fid: 'pilot', ctrl: 'p1', level: 8, tier: 0 }, { fid: 'swift', ctrl: 'cpu', level: 8, tier: 8 }], stage: 'plateau' });
      var pat = [B.R, B.R | B.A, B.A, B.R | B.J, B.A | B.K, B.L | B.A, B.D | B.A, B.R]; var f = Sm.sim.fighters;
      for (var i = 0; i < 340; i++) { Sm.input(0, pat[(i / 12 | 0) % pat.length]); Sm.step(1); }
      Sm.input(0, 0); Sm.step(1); var s = Sm.sim; return { ok: true, why: 'GOR BRAWL pilot vs swift CPU L8, frame ' + s.frame + ', phase ' + s.phase + ', stocks ' + s.fighters.map(function (x) { return x.stocks; }).join('/') + ', dmg ' + s.fighters.map(function (x) { return Math.round(x.pct || 0); }).join('/') + ', renderer ' + Sm.renderer() };
    })()`);
    await sleep(2500); await evalJs('(function(){ window.SMASH.step(1); return 1; })()', false);      // the GOR! / K.O. banner is a timed DOM layer: let it clear, then one frame to repaint
    return r;
  }
  const call = async (name) => { if (name.startsWith('NODE:')) { try { return await brawlMid(); } catch (e) { return { ok: false, why: 'brawl-mid threw ' + String(e.message).split('\n')[0].slice(0, 160) }; } } let r = await call1(name); for (let k = 0; r && r.retry && k < 14; k++) r = await call1(name); return r; };      // a pose may answer { retry } (one landing attempt per call)
  const init = await call('init');
  if (!init.ok) { console.log('SHOTS: 0 written to ' + dir + ' (init failed: ' + init.why + ')'); return 1; }
  // [number, name, pose, post-step (restores state after the capture)]
  const plan = [
    [1, 'orbit', 'orbit'], [2, 'descent', 'descent'],
    [3, 'landed-noon', 'noon'], [14, 'player-beside-ship', 'beside'], [4, 'dusk', 'dusk'], [5, 'night', 'night'], [5.5, 'night-storm', 'nightStorm', 'stormEnd'],
    [6, 'village', 'village'], [7, 'seven-eleven-inside', 'seven'], [15, 'seven-exterior', 'sevenExt'], [9, 'hut-inside', 'hut'],
    [12, 'brawl', 'brawl', 'brawlEnd'],
    [20, 'partner-walk', 'partnerWalk'], [10, 'hub-room', 'hub', 'hubExit'], [16, 'burger-exterior', 'burgerExt'], [17, 'cvs', 'cvsExt', 'goHome'],      // hub-room + burger/cvs may re-land on another planet (hubExit / goHome land back on the first one for the station poses)
    [18, 'station-approach', 'stationApproach'], [11, 'station-deck', 'station', 'stationEnd'], [19, 'catch-ring', 'catchRing', 'catchRingEnd'], [13, 'interior', 'interior', 'interiorEnd'],      // burger/cvs may re-land on another planet, so they come after everything that needs the first one
    [21, 'brawl-mid', 'NODE:brawlMid'],      // last: navigates the tab to smash.html (the SHOT_PAGE state is gone afterwards)
  ];
  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  const rows = [{ n: 8, name: 'shore', skipped: 'skipped: needs sea-level search on a walkable shoreline, not worth the cost' }];
  let written = 0;
  const onlyShots = val('shots-only', '').split(',').filter(Boolean);      // iteration aid: --shots-only 07,hut-inside (row number or name); the verdict gallery then has only those rows
  for (const [n, name, pose, post] of plan) {
    if (onlyShots.length && !onlyShots.some((k) => k === String(n).padStart(2, '0') || k === String(n) || k === name)) continue;
    const r = await call(pose);
    let row = { n, name };
    if (r && r.ok) {
      const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true }, sid);
      const buf = Buffer.from(data, 'base64'), nn = pad2(n), file = `${nn}-${name}.png`;
      fs.writeFileSync(path.join(dir, file), buf); written++;
      row.file = file; row.bytes = buf.length; row.note = r.why || '';
      console.log(`shot ${nn} ${name} ${buf.length}` + (/partner|catch-ring|hut|seven|hub|storm|brawl/.test(name) ? ' | ' + row.note : ''));
    } else { row.skipped = (r && r.why) || 'pose failed'; console.log(`skip ${pad2(n)} ${name}: ${row.skipped}`); }
    rows.push(row);
    if (post) await call(post);
  }
  await call('reset');
  rows.sort((a, b) => a.n - b.n);
  const esc = (x) => String(x).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  // the owner's spec line each row checks (plush / two materials / no clutter / visible floor / lens inside); the YES / NO answer is for THIS line
  const SPEC = {
    'orbit': 'plush globe + plush ship; no facets, no clutter', 'descent': 'plush shapes, a visible horizon, no clutter', 'landed-noon': 'plush ground props, two materials + one accent, no clutter, floor visible',
    'player-beside-ship': 'plush hull + pads on the ground, floor visible, no clutter', 'dusk': 'plush, one accent, no clutter', 'night': 'darker than dusk, still readable, plush, no clutter',
    'night-storm': 'storm rain + night readable, the 7/11 roof fade visible at the frame edge, floor visible', 'village': 'huts = two materials + one accent, plush, no clutter',
    'seven-eleven-inside': 'LENS INSIDE the store, F prompt visible, floor visible, two materials, no clutter', 'seven-exterior': 'one tone building, readable sign, full door, apron flush (no raised platform)',
    'hut-inside': 'LENS INSIDE the hut, bed + chest visible, plain two-material walls, no dither across the view', 'brawl': 'readable fight view over the village, HUD legible',
    'partner-walk': 'partner IN FRAME beside the player, plush, planet colour', 'hub-room': 'LENS INSIDE the room, floor visible, no wall / ceiling across the view, plush',
    'burger-exterior': 'building fully in frame, two materials + accent, no clutter', 'cvs': 'building fully in frame, two materials + accent, no clutter', 'station-approach': 'station readable, plush forms',
    'station-deck': 'floor visible, plush, two materials, no clutter', 'catch-ring': 'ring + CATCH chip legible, plush wild', 'interior': 'LENS INSIDE the cabin, floor visible, plush, one accent', 'brawl-mid': 'GOR BRAWL mid-fight vs CPU L8: both fighters + HUD readable',
  };
  const gal = rows.map((r) => r.file ? `<figure data-k="${pad2(r.n)}-${r.name}"><h3>${pad2(r.n)} ${r.name}</h3><div class="sp">checks: ${esc(SPEC[r.name] || 'plush / two materials / no clutter / visible floor / lens inside')}</div><a href="${r.file}"><img src="${r.file}" loading="lazy"></a><figcaption>${r.bytes}b ${esc(r.note)}</figcaption>
<div class="a"><label><input type="radio" name="r${r.n}" value="YES"> YES</label> <label><input type="radio" name="r${r.n}" value="NO"> NO</label> <input class="nt" type="text" placeholder="note" size="30"></div></figure>` : `<figure class="s"><h3>${pad2(r.n)} ${r.name}</h3><figcaption>${esc(r.skipped)}</figcaption></figure>`).join('\n');
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><meta charset="utf-8"><title>shots ${ts}</title>
<style>body{background:#12081c;color:#d8c8f0;font:14px/1.4 monospace;margin:16px}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:14px}figure{margin:0;background:#1d1030;padding:8px}h3{margin:0 0 2px;font-size:15px;color:#fff}.sp{color:#ffc38a;padding-bottom:6px}img{width:100%;display:block}figcaption{padding-top:6px}.s{opacity:.6}.a{padding-top:6px}.nt{background:#12081c;color:#d8c8f0;border:1px solid #4a2a78;font:inherit}#sum{width:100%;height:5em;background:#12081c;color:#d8c8f0;border:1px solid #4a2a78;font:inherit}button{font:inherit}figure.y{outline:2px solid #4c9}figure.n{outline:2px solid #c46}</style>
<h2>shots ${ts} (1280x720)</h2>
<p>Answer each row YES or NO against the "checks" line (add a note if NO). Answers are kept in this browser (localStorage). "Save verdicts" downloads verdicts.json to hand back; the summary line below is the paste-back alternative.</p>
<div class="g">
${gal}
</div>
<p><button id="sv">Save verdicts</button> <button id="b">copy summary</button> <span id="m"></span></p><textarea id="sum" readonly></textarea>
<script>
(function(){
  var KEY = 'shots-${ts}', st = {}; try { st = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
  var figs = [].slice.call(document.querySelectorAll('figure[data-k]'));
  function sum() {
    var parts = figs.map(function (f) { var k = f.getAttribute('data-k'), v = st[k] || {}; return k + '=' + (v.a || '?') + (v.n ? ' (' + v.n.replace(/[;()]/g, ',') + ')' : ''); });
    var t = 'SHOTS ${ts}: ' + parts.join('; '); document.getElementById('sum').value = t; return t;
  }
  figs.forEach(function (f) {
    var k = f.getAttribute('data-k'), v = st[k] || (st[k] = {}), rs = [].slice.call(f.querySelectorAll('input[type=radio]')), nt = f.querySelector('.nt');
    function paint() { f.className = v.a === 'YES' ? 'y' : v.a === 'NO' ? 'n' : ''; }
    rs.forEach(function (r) { r.checked = v.a === r.value; r.onchange = function () { v.a = r.value; save(); }; }); nt.value = v.n || ''; nt.oninput = function () { v.n = nt.value; save(); }; paint();
    function save() { localStorage.setItem(KEY, JSON.stringify(st)); paint(); sum(); }
  });
  document.getElementById('b').onclick = function () { var t = sum(), ta = document.getElementById('sum'); ta.select(); try { navigator.clipboard.writeText(t); } catch (e) { document.execCommand('copy'); } document.getElementById('m').textContent = 'copied'; };
  document.getElementById('sv').onclick = function () {      // no server: a Blob download the owner hands back
    var out = { run: '${ts}', rows: figs.map(function (f) { var k = f.getAttribute('data-k'), v = st[k] || {}; return { row: k, checks: f.querySelector('.sp').textContent.replace(/^checks: /, ''), verdict: v.a || null, note: v.n || '' }; }) };
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })); a.download = 'verdicts.json'; document.body.appendChild(a); a.click(); a.remove(); document.getElementById('m').textContent = 'saved verdicts.json';
  };
  sum();
})();
</script>`);
  console.log(`SHOTS: ${written} written to ${dir}`);
  console.log(`errors: ${consoleErrors.length}` + consoleErrors.slice(0, 2).map((e) => '\n  ' + e.slice(0, 200)).join(''));
  return 0;
}

// ---------- --perf: per-pose frame cost (rendering ON) ----------
// Measures the frames the game's own rAF loop renders (engine.onFrame gives stepMs = CPU in frameStep, wallMs = true rAF interval).
// Headless Chrome's rAF cadence is NOT real GPU time (vsync/compositor timing, SwiftShader fallback): wall ms is a cadence check only; gpu ms is the
// EXT_disjoint_timer_query_webgl2 time around composer.render() (engine.perfProbe) and is null when the GPU path does not expose the extension.
const PERF_PAGE = String.raw`(function(){
  var P = window.__P;
  function q(a, f) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); return +s[Math.min(s.length - 1, Math.floor(s.length * f))].toFixed(2); }
  // top visible meshes by submitted triangles (instance count x geometry tris); the label is the nearest named ancestor + geometry vertex count
  P.__top = function (k) {
    var sc = EMGOR_GALAXY.engine.scene, out = [], tot = 0;
    sc.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return; for (var a = o; a; a = a.parent) if (a.visible === false) return;
      var g = o.geometry, tr = (g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0)) / 3, inst = o.isInstancedMesh ? o.count : 1, nm = '', a2 = o;
      for (; a2 && !nm; a2 = a2.parent) nm = a2.name || '';
      if (g.drawRange && g.drawRange.count < 1e9 && !g.index) tr = Math.min(tr, g.drawRange.count / 3);
      var t = Math.round(tr * inst); tot += t; out.push({ t: t, inst: o.isInstancedMesh ? inst : 0, geoTris: Math.round(tr), name: nm || o.type, order: o.renderOrder, culled: o.frustumCulled !== false });
    });
    out.sort(function (a, b) { return b.t - a.t; }); return { total: tot, meshes: out.length, top: out.slice(0, k) };
  };
  P.__measure = function (warm, n) {
    var eng = EMGOR_GALAXY.engine, probe = eng.perfProbe(true), wall = [], step = [], calls = [], tris = [], rid = 0, cnt = 0, passes = null, done = false;
    return new Promise(function (res) {
      var t0 = performance.now(), un = eng.onFrame(function (stepMs, wallMs) {
        cnt++;
        if (cnt === warm && probe) probe.gpu.length = 0;
        if (cnt > warm) { var pf = eng.perf; step.push(stepMs); if (wallMs > 0) wall.push(wallMs); calls.push(pf.calls); tris.push(pf.tris); }
        if (cnt >= warm + n && !done) { done = true; un(); finish(); }
      });
      // the game loop may be idle in headless: if no frames arrive, drive them (rAF-paced) so the count is the same
      var drv = setInterval(function () { if (done) { clearInterval(drv); return; } if (performance.now() - t0 > 1500 && cnt < 3) { clearInterval(drv); (function go() { if (done) return; EMGOR_GALAXY.step(0.016); requestAnimationFrame(go); })(); } }, 500);
      function finish() {
        var ext = eng.probeExt, gpu = probe ? probe.gpu.slice() : [];
        passes = probe ? probe.passes.filter(function (p) { return p.enabled; }).map(function (p) { return { name: p.name, calls: p.calls, tris: p.tris }; }) : null;
        eng.perfProbe(false);
        res({ frames: step.length, calls: q(calls, 0.5), tris: q(tris, 0.5), trisMax: q(tris, 1), stepMed: q(step, 0.5), stepP95: q(step, 0.95), wallMed: q(wall, 0.5), wallP95: q(wall, 0.95),
              gpuMed: q(gpu, 0.5), gpuP95: q(gpu, 0.95), gpuN: gpu.length, gpuExt: ext, passes: passes, dynRes: eng.dynRes, look: eng.look, dpr: window.devicePixelRatio, tier: globalThis.EMGOR_PERF_TIER == null ? null : globalThis.EMGOR_PERF_TIER });
      }
    });
  };
})()`;

async function runPerf() {
  VIEW = { w: 1280, h: 720 };
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const FR = +val('perf-frames', 240) || 240, WARM = 60;
  await ensureReady(false);
  await evalJs(SHOT_PAGE, false); await evalJs(PERF_PAGE, false);
  const call = async (name, ...a) => {
    try { return await evalJs(`window.__P.${name}(${a.join(',')})`); } catch (e) { return { ok: false, why: 'threw ' + String(e.message).split('\n')[0].slice(0, 160) }; }
  };
  const init = await call('init');
  if (!init.ok) { console.log('PERF: init failed: ' + init.why); return 1; }
  const gl = await evalJs(`(function(){ try { var c = document.createElement('canvas'), g = c.getContext('webgl2'), d = g && g.getExtension('WEBGL_debug_renderer_info'); return { renderer: d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'n/a', timer: !!(g && g.getExtension('EXT_disjoint_timer_query_webgl2')) }; } catch (e) { return { renderer: 'err', timer: false }; } })()`);
  console.log(`perf: 1280x720 DPR 1, ${WARM} warm-up + ${FR} frames per pose; GL ${gl.renderer}; timer-query ${gl.timer}`);
  console.log('note: headless rAF cadence is not real GPU time; gpu ms is the EXT_disjoint_timer_query_webgl2 time of composer.render() (n/a = extension missing)');
  const plan = [['orbit', 'orbit'], ['descent', 'descent'], ['landed-noon', 'noon'], ['night', 'night'], ['village', 'village'], ['seven-eleven-inside', 'seven']];
  const rows = [];
  for (const [name, pose] of plan) {
    const r = await call(pose);
    if (!r || !r.ok) { console.log(`skip ${name}: ${(r && r.why) || 'pose failed'}`); rows.push({ name, skipped: (r && r.why) || 'pose failed' }); continue; }
    let m;
    try { m = await evalJs(`window.__P.__measure(${WARM}, ${FR})`); } catch (e) { m = { error: String(e.message).split('\n')[0] }; }
    m.name = name; try { m.top = await evalJs(`window.__P.__top(10)`); } catch (e) {} rows.push(m);
    if (m.error) { console.log(`${name}: ERROR ${m.error}`); continue; }
    const f = (x) => (x == null ? 'n/a' : x);
    console.log(`${name.padEnd(20)} calls ${f(m.calls)} tris ${f(m.tris)} | step ms med ${f(m.stepMed)} p95 ${f(m.stepP95)} | rAF ms med ${f(m.wallMed)} p95 ${f(m.wallP95)} | gpu ms med ${f(m.gpuMed)} p95 ${f(m.gpuP95)} (n ${m.gpuN}) | dynRes ${m.dynRes} look ${m.look == null ? 'n/a' : (+m.look).toFixed(2)} | passes ${m.passes ? m.passes.map((p) => p.name.replace(/Pass$/, '') + ':' + p.calls).join(' ') : 'n/a'}`);
  }
  await call('reset');
  const out = path.join(os.homedir(), 'nmg-builder', `perf-${ts}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ ts, view: '1280x720 DPR 1', warm: WARM, frames: FR, gl, note: 'headless rAF cadence is not real GPU time; gpu = EXT_disjoint_timer_query_webgl2 around composer.render', rows, errors: consoleErrors.slice(0, 5) }, null, 1));
  console.log(`PERF: ${rows.filter((r) => !r.skipped && !r.error).length}/${plan.length} poses -> ${out}`);
  return 0;
}

// ---------- --soak (W4-C I2): one page, a scripted session of --soak-min simulated minutes (default 30), ends with the subplanet suite's galaxy colour probe ----------
// Loop over 3 planets: land -> walk (real keys) to the 7/11 counter -> F shop -> interior flight (F) and back -> dock at the station, shop, launch -> exit to the galaxy (probe) -> re-enter -> cruise.
// Probe after EVERY galaxy exit vs the baseline taken before the first flight: visible planet meshes, a signature of every colour uniform, on-screen planet count (the L3 "galaxy empty after exit" signature).
// Sim runs with EMGOR_NORENDER = 1 (runtime flag, read per frame); the final subplanet suite runs with rendering ON (pixel readback).
const SOAK_PAGE = String.raw`(function(){
  var W = window.__SOAK = { frames: 0, cycles: [], notes: [], probes: [], done: false, res: null };
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }
  W.run = async function (opts) {
    var engine = EMGOR_GALAXY.engine, ship = EMGOR_SHIP, G = EMGOR_GALAXY, t = await import('./js/ship-planet-tests.js'), T = t.makeHarness(engine, ship, {}), THREE = T.THREE;
    await T.setup(); try { ship.rev25.noInterior = false; } catch (e) {}
    for (var wk = 0; wk < 100 && !ship.rev25.modReady; wk++) await sleep(100);
    var _s = T.step; T.step = function (n, dt) { W.frames += n; _s(n, dt); };
    window.EMGOR_NORENDER = 1;
    var target = Math.round(opts.minutes * 60 / 0.016), hum = function () { return ship._g.hum; };
    async function stp(n) { for (var i = 0; i < n; i += 120) { T.step(Math.min(120, n - i)); await T.pause(); } }
    function key(c, f) { T.kd(c); T.step(f || 3); T.ku(c); }
    async function until(cond, max, per) { for (var i = 0; i < max && !cond(); i += (per || 1)) { T.step(per || 1); if (i % 60 === 0) await T.pause(); } return cond(); }
    async function viewHome() { location.hash = '#/'; await sleep(150); for (var i = 0; i < 200; i++) G.step(0.05); }
    function probe() {
      var ns = engine.drawOrder, vis = 0, cols = [], on = 0, off = null;
      ns.forEach(function (n) {
        if (n.mesh && n.mesh.visible && (!n.anchor || n.anchor.visible)) vis++;
        if (!n.behind && n.sr > 3 && n.sx > -innerWidth && n.sy > -innerHeight && n.sx < 2 * innerWidth && n.sy < 2 * innerHeight) on++;      // W4d-L: a margin of one viewport, not the viewport: the outer ring spins past the top edge (sy -3 .. -144 px at cycles 3 / 7 / 13 / 23), so a strict bounds count swings 19-25 with spin phase while visible / sig / camera are identical; NaN or runaway positions still fail else (off = off || []).push(String(n.id).split('.').pop() + ':' + (n.behind ? 'behind' : n.sr > 3 ? 'edge' + Math.round(n.sx) + ',' + Math.round(n.sy) : 'sr' + (+n.sr).toFixed(1)));
        var u = n.mesh && n.mesh.material && n.mesh.material.uniforms; if (u) for (var k in u) { var v = u[k].value; if (v && v.isColor) cols.push(n.id + k + v.getHex()); }
      });
      return { nodes: ns.length, visible: vis, onScreen: on, sig: hash(cols.join('|')), colours: cols.length, off: off && off.slice(0, 40), cam: [+engine.camera.position.x.toFixed(1), +engine.camera.position.y.toFixed(1), +engine.camera.position.z.toFixed(1)] };
    }
    // baseline: the galaxy as loaded, before the ship ever flew
    if (ship.state === 'piloting') { ship.exit(); await until(function () { return ship.state !== 'piloting'; }, 600); }
    window.EMGOR_NORENDER = 0; await viewHome(); W.base = probe(); window.EMGOR_NORENDER = 1;
    var pl = T.planets().filter(function (n) { return n.mesh.material.uniforms.uBiome.value < 0.5; });
    var leaf = function (n) { return !pl.some(function (m) { return String(m.id).indexOf(String(n.id) + '.') === 0; }); };
    var starter = pl.filter(function (n) { return /metagor$/.test(String(n.id)); })[0];
    var order = (starter ? [starter] : []).concat(pl.filter(function (n) { return n !== starter && leaf(n) && T.reachable(n); })).slice(0, 3);
    if (order.length < 3) W.notes.push('only ' + order.length + ' landable planets');
    await T.setup(); try { ship.rev25.noInterior = false; } catch (e) {}
    async function landOn(node) {
      for (var tr = 0; tr < 3 && ship.gmode !== 'foot'; tr++) {
        await T.pause(); T.fly(); T.near(node); var d = T.landDir(node); if (!d) return false;
        T.hoverAt(node, d, 2); T.step(40); key('KeyZ'); T.step(3); await until(function () { return ship.gmode === 'landed'; }, 700);
        await stp(180); key('KeyZ', 1); T.step(8);
      }
      return ship.gmode === 'foot';
    }
    function driveTo(wp, tol, maxF) {
      var h = hum(), L = T.L(), f;
      for (f = 0; f < maxF; f++) {
        var d = wp.clone().sub(h.pos), u = h.pos.clone().normalize(); d.addScaledVector(u, -d.dot(u)); if (d.length() / L < tol) break;
        var fwd = h.hf.clone(); fwd.addScaledVector(u, -fwd.dot(u)).normalize(); var r = new THREE.Vector3().crossVectors(fwd, u).normalize(), pp = d.dot(fwd) / L, q = d.dot(r) / L;
        ['KeyW', 'KeyS', 'KeyA', 'KeyD'].forEach(function (k) { T.ku(k); });
        if (pp > 0.1) T.kd('KeyW'); else if (pp < -0.1) T.kd('KeyS'); if (q > 0.1) T.kd('KeyD'); else if (q < -0.1) T.kd('KeyA');
        T.step(1, 0.016);
      }
      ['KeyW', 'KeyS', 'KeyA', 'KeyD'].forEach(function (k) { T.ku(k); }); return f;
    }
    var rounds = 0, cyc = 0;
    while (W.frames < target && cyc < 60) {
      var node = order[cyc % order.length], C = { n: cyc, planet: String(node.id).split('.').pop(), t0: W.frames, ph: {} }; cyc++;
      function ph(name, ok, info) { C.ph[name] = info === undefined ? !!ok : { ok: !!ok, info: info }; }
      try {
        T.reset && T.reset(); T.fly(); T.step(10);
        var onFoot = await landOn(node); ph('land', onFoot, ship.gmode);
        if (onFoot) {
          // walk to the 7/11 and use the counter (real W/A/S/D)
          var sto = ship.world && ship.world.stores && ship.world.stores[0];
          if (!sto) ph('store', true, 'no 7/11 on this planet');
          else {
            var M = sto.interior.matrix, hd = sto.interior.size.d / 2, h0 = hum(), sp = function (x, z) { return new THREE.Vector3(x, 0, z).applyMatrix4(M); };
            var st0 = sp(0, hd + 8), rad = ship.ps.groundTruth(st0.clone().normalize().x, st0.clone().normalize().y, st0.clone().normalize().z); st0.setLength(rad);
            h0.pos.copy(st0); h0.hr = h0.gr = h0.vh = st0.length(); h0.air = false; h0.vv = 0; T.step(30);
            var fw = sp(0, hd).sub(h0.pos), up0 = h0.pos.clone().normalize(); fw.addScaledVector(up0, -fw.dot(up0)).normalize(); h0.hf.copy(fw); h0.face.copy(fw); T.step(10);
            driveTo(sp(0, hd + 1.5), 0.6, 900); driveTo(sp(0, hd - 4), 0.6, 600); driveTo(sto.counter.pos.clone(), 0.8, 700);
            var inside = !!(sto.interior.inside && sto.interior.inside(hum().pos)), near = !!(ship.counterNear && ship.counterNear());
            T.clearKeys(); T.step(20); key('KeyF', 10); T.step(20); var open = typeof ship.storeIsOpen === 'function' ? !!ship.storeIsOpen() : !!ship.storeIsOpen;
            if (open) { key('KeyF', 5); T.step(5); if (typeof ship.storeIsOpen === 'function' ? ship.storeIsOpen() : ship.storeIsOpen) { key('Escape', 5); T.step(5); } }
            ph('store', inside && open, { inside: inside, counterNear: near, shopOpened: open });
          }
          await stp(300);
        }
        // interior flight: F in flight -> ifoot, linger, back to the cockpit
        try { ship.rev25.noInterior = false; } catch (e) {}
        T.fly(); T.step(10); T.kd('KeyW'); T.step(150); T.ku('KeyW'); T.clearKeys();
        key('KeyF', 1); var ix = ship.gmode === 'ifoot'; await stp(900);
        try { for (var cq = 0; cq < 5 && ship.gmode === 'ifoot'; cq++) { ship.rev25.ik.hp.copy(ship.rev25.int.cockpit.localPos); T.step(3 + cq * 4); key('KeyF', 1); T.step(5); if (cq && ship.gmode === 'ifoot') { key('Escape', 3); T.step(3); } } } catch (e) {}      // walk to the cockpit zone, F hands the ship back (interior suite step 3)
        if (ship.gmode === 'ifoot') { try { var hl = ship.rev25.int.toLocal(ship.rev25.int.hatch.pos, new THREE.Vector3()); ship.rev25.ik.hp.copy(hl); T.step(5); key('KeyZ', 3); T.step(10); W.notes.push('interior c' + (cyc - 1) + ': cockpit F did not leave (landed interior?), used the hatch Z -> ' + ship.gmode); } catch (e) {} }
        var back = ship.gmode === 'fly'; T.fly(); T.step(10); ph('interior', ix && back, { entered: ix, backAtCockpit: back, tg: back ? null : (function () { try { return [ship.footTarget && ship.footTarget().kind, ship.gmode, ship.rev25.ik.hp.distanceTo(ship.rev25.int.cockpit.localPos), Array.prototype.map.call(document.querySelectorAll('#ship-hud .is-on'), function (e) { return e.className.slice(0, 40); }).slice(0, 8), !!ship._g.hum.obj, document.body.className.slice(0, 80)]; } catch (e) { return String(e); } })() });
        // station: dock, hold, launch
        try { ship.rev25.noInterior = true; } catch (e) {}      // with the interior on, Z at the deck ship boards it (ifoot) instead of launching: the station suite runs with it off
        T.fly(); T.clearSpace && T.clearSpace(); T.step(4); var gs = ship.dbg.gotoStation(), gsw = gs ? null : { vis: !!(ship.station && ship.station.group.visible), gmode: ship.gmode, state: ship.state, ss: ship.dbg.stationState() }; T.step(12); key('KeyZ', 3);
        var docked = await until(function () { return ship.gmode === 'sfoot'; }, 1500); await stp(300);
        var launched = false; if (docked) { ship.dbg.gotoShip(); T.step(20); var li0 = ship.dbg.stationState(); key('KeyZ', 200); launched = await until(function () { return ship.gmode === 'fly'; }, 600); if (!launched) W.notes.push('launch stuck c' + cyc + ': ' + JSON.stringify([li0, ship.dbg.stationState(), ship.dbg.launchInfo(), ship.gmode])); }
        T.fly(); T.step(10); ph('station', docked && launched, { goto: !!gs, docked: docked, launched: launched, why: gsw });
        // exit to the galaxy, probe, re-enter
        T.fly(); ship.exit(); var out = await until(function () { return ship.state !== 'piloting'; }, 600); await stp(120); window.EMGOR_NORENDER = 0; await viewHome();
        if (opts.breakAt === C.n) engine.drawOrder.forEach(function (n) { if (n.mesh) n.mesh.visible = false; });      // --soak-break N: self-test, simulates the L3 empty galaxy on cycle N
        var pr = probe(); window.EMGOR_NORENDER = 1; pr.cycle = C.n; pr.frames = W.frames; pr.ok = pr.visible === W.base.visible && pr.sig === W.base.sig && pr.onScreen >= 0.8 * W.base.onScreen && pr.onScreen > 0; W.probes.push(pr); ph('galaxy-after-exit', pr.ok, pr);
        ph('exit', out, ship.state);
        try { ship.rev25.noInterior = true; } catch (e) {}      // landing uses Z: the harness keeps the old board while grounded
        ship.enter(); await until(function () { return ship.state === 'piloting'; }, 600); T.step(30); T.fly(); T.step(10);
        T.kd('KeyW'); await stp(1200); T.ku('KeyW'); T.clearKeys();
      } catch (e) { ph('threw', false, String(e && e.stack || e).slice(0, 300)); }
      C.frames = W.frames - C.t0; W.cycles.push(C);
    }
    // final: a last exit, the galaxy probe with rendering ON, then the subplanet suite (its pixel colour probe)
    try { T.fly(); if (ship.state === 'piloting') { ship.exit(); await until(function () { return ship.state !== 'piloting'; }, 600); } } catch (e) {}
    window.EMGOR_NORENDER = 0; await viewHome(); await stp(60);
    W.final = probe(); W.final.ok = W.final.visible === W.base.visible && W.final.sig === W.base.sig && W.final.onScreen >= 0.8 * W.base.onScreen;
    var sub = await import('./js/ship-subplanet-tests.js'); var sr; try { sr = await sub.run(engine, ship); } catch (e) { sr = { pass: false, error: String(e && e.stack || e) }; }
    W.sub = { pass: !!sr.pass, error: sr.error || null, checks: Object.keys(sr.checks || {}).filter(function (k) { var v = sr.checks[k]; return v === false || (v && v.ok === false); }).map(function (k) { return k + ' ' + JSON.stringify(sr.checks[k]).slice(0, 240); }), color: sr.checks && sr.checks['galaxy-view colours unchanged after the visit (disc mean, max channel delta <= 8)'] };
    W.simMinutes = +(W.frames * 0.016 / 60).toFixed(1); W.done = true;
  };
})()`;
async function runSoak() {
  const minutes = +val('soak-min', 30) || 30;
  const t0 = Date.now();
  await ensureReady(true);
  await evalJs(SOAK_PAGE, false);
  await evalJs(`(function(){ window.__SOAK.run({ minutes: ${minutes}, breakAt: ${val('soak-break', '-1')} }).then(function(){}, function(e){ window.__SOAK.err = String(e && e.stack || e); window.__SOAK.done = true; }); return 1; })()`, false);
  const lim = Date.now() + Math.max(TIMEOUT_MS, 60 * 60000);
  let last = 0;
  while (Date.now() < lim) {
    await sleep(3000);
    let st = null;
    try { st = JSON.parse(await evalJs('JSON.stringify({ d: window.__SOAK.done, f: window.__SOAK.frames, c: window.__SOAK.cycles.length, e: window.__SOAK.err || null })', false)); }
    catch (e) { if (/Target closed|crash|detached|cdp timeout/i.test(e.message)) { console.log('SOAK: page died: ' + e.message); return 1; } }
    if (st && Date.now() - last > 20000) { last = Date.now(); process.stderr.write(`[soak] ${(st.f * 0.016 / 60).toFixed(1)} sim min, ${st.c} cycles\n`); }
    if (st && st.d) break;
  }
  const r = JSON.parse(await evalJs('JSON.stringify(window.__SOAK)', false));
  const dir = path.join(os.homedir(), 'nmg-builder'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `soak-${new Date().toISOString().replace(/[:.]/g, '-')}.json`); fs.writeFileSync(file, JSON.stringify(r, null, 1));
  const bad = r.probes.filter((p) => !p.ok), phFail = [];
  r.cycles.forEach((c) => Object.keys(c.ph).forEach((k) => { const v = c.ph[k]; if (v === false || (v && v.ok === false)) if (k !== 'galaxy-after-exit') phFail.push(`c${c.n}/${c.planet}/${k}`); }));
  console.log(`SOAK: ${r.simMinutes} sim min, ${r.cycles.length} cycles, ${r.frames} frames, ${((Date.now() - t0) / 60000).toFixed(1)} min wall`);
  console.log(`baseline galaxy: ${r.base.visible}/${r.base.nodes} visible, ${r.base.onScreen} on screen, sig ${r.base.sig} (${r.base.colours} colour uniforms)`);
  console.log(`exit probes: ${r.probes.length - bad.length}/${r.probes.length} ok` + (bad.length ? ' | BAD: ' + bad.slice(0, 4).map((p) => `c${p.cycle} vis ${p.visible} on ${p.onScreen} sig ${p.sig}`).join('; ') : ''));
  console.log(`final probe (render ON): visible ${r.final && r.final.visible}, on screen ${r.final && r.final.onScreen}, sig match ${r.final && r.final.sig === r.base.sig}`);
  console.log(`subplanet suite: ${r.sub ? (r.sub.pass ? 'PASS' : 'FAIL ' + r.sub.checks.join(' | ') + (r.sub.error || '')) : 'not run'}${r.sub && r.sub.color && r.sub.color.info ? ' colour maxDelta ' + r.sub.color.info.maxDelta : ''}`);
  if (phFail.length) console.log('phase failures (not the soak verdict): ' + phFail.slice(0, 12).join(', ') + (phFail.length > 12 ? ' ... ' + phFail.length : ''));
  if (r.notes.length) console.log('notes: ' + r.notes.join('; '));
  if (r.err) console.log('ERROR: ' + r.err);
  console.log('json: ' + file);
  const subEmpty = r.sub && r.sub.color && r.sub.color.info && (r.sub.color.info.after || []).some((p) => p[0] + p[1] + p[2] === 0);      // the L3 signature: a disc reads [0,0,0] after the visit
  const pass = !r.err && bad.length === 0 && r.final && r.final.ok && r.sub && !subEmpty && !(r.sub.error);
  if (r.sub && !r.sub.pass && pass) console.log('note: subplanet colour clause is red on its own (tolerance 8, discs are NOT empty): known pre-existing red, not the L3 signature');
  console.log(pass ? 'SOAK PASS' : 'SOAK FAIL');
  return pass ? 0 : 1;
}

async function main() {
  const t00 = Date.now();
  port = await listen();
  if (LIVE) VIEW = { w: 1280, h: 720 };
  if (flag('shots')) return runShots();
  if (SOAK) return runSoak();
  if (flag('perf')) return runPerf();
  // ids
  let all = null;
  if (flag('full')) {
    // read ids from the module inside the browser (the module needs THREE via import map, so not importable from node)
    await ensureReady(true);
    all = await evalJs(`import('./js/ship-planet-tests.js').then(function(t){ return Object.keys(t.tests).concat(['gP1','gP2']); })`);
    all = [...new Set([...all.filter((i) => /^g\d+$/.test(i)).sort((a, b) => +a.slice(1) - +b.slice(1)), ...all.filter((i) => !/^g\d+$/.test(i))]), ...Object.keys(_FILE_SUITES)];
  }
  let ids = ONLY ? ONLY.split(',').map((s) => s.trim()).filter(Boolean) : flag('full') ? all : SMOKE;
  const forceRender = flag('render') || LIVE;      // --live: real rendering + the page's own rAF loop for every group
  if (LIVE) console.log('LIVE: visible Chrome 1280x720, real CDP key events, rAF-paced steps; file suites: ' + ids.filter((i) => _FILE_SUITES[i]).join(',') + (ids.some((i) => !_FILE_SUITES[i]) ? ' (g-tests in --only run as in headless, rendering on)' : ''));
  const groups = [];   // [{render, ids}]
  const suites = ids.filter((i) => _FILE_SUITES[i]), gids = ids.filter((i) => !_FILE_SUITES[i]);
  const nr = gids.filter((i) => !forceRender && !NEED_PIXELS.has(i)), rn = gids.filter((i) => forceRender || NEED_PIXELS.has(i));
  for (let i = 0; i < nr.length; i += BATCH) groups.push({ render: false, ids: nr.slice(i, i + BATCH) });
  for (let i = 0; i < rn.length; i += BATCH) groups.push({ render: true, ids: rn.slice(i, i + BATCH) });
  for (const sid of suites) groups.push({ render: forceRender || NEED_PIXELS.has(sid), ids: [sid] });   // every file suite alone on a clean page (state from g-tests breaks their flight checks)

  const report = { started: new Date().toISOString(), ids, tests: {} };
  let pass = 0, fail = 0, flaky = 0;
  const line = (id, st, secs, extra) => console.log(`${id} ${st} ${secs}s${extra ? ' ' + extra : ''}`);
  for (const g of groups) {
    const tb = Date.now();
    const res = await runBatch(g.ids, !g.render);
    const batchSecs = (Date.now() - tb) / 1000;
    const errs = consoleErrors.slice();
    console.log(`console errors: ${errs.length}` + errs.slice(0, 2).map((e) => '\n  ' + e.slice(0, 200)).join(''));
    const retry = [];
    for (const id of g.ids) {
      const v = verdict(res, id);
      const secs = (v.secs != null ? v.secs : +(batchSecs / g.ids.length).toFixed(1));
      report.tests[id] = { first: res && res[id] ? res[id] : res, secs };
      if (v.pass) { pass++; line(id, 'PASS', secs); report.tests[id].status = 'PASS'; }
      else retry.push(id);
    }
    for (const id of retry) {
      const tr = Date.now();
      const r2 = await runBatch([id], !g.render);
      const v2 = verdict(r2, id), v1 = verdict(res, id), secs = +((Date.now() - tr) / 1000).toFixed(1);
      report.tests[id].retry = r2 && r2[id] ? r2[id] : r2;
      if (v2.pass) { flaky++; report.tests[id].status = 'FLAKY'; line(id, 'FLAKY', secs, 'first: ' + v1.detail.slice(0, 200)); }
      else { fail++; report.tests[id].status = 'FAIL'; line(id, 'FAIL', secs, v2.detail); }
    }
  }
  const total = +((Date.now() - t00) / 1000).toFixed(1);
  const dir = path.join(os.homedir(), 'nmg-builder'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `browser${LIVE ? '-live' : ''}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  report.summary = { pass, fail, flaky, seconds: total };
  fs.writeFileSync(file, JSON.stringify(report, null, 1));
  if (LIVE) console.log(`live bridge: ${liveStats.keys} key events, ${liveStats.mouse} mouse events` + (liveStats.unknown.size ? ', unmapped codes: ' + [...liveStats.unknown].join(',') : ''));
  if (LIVEALL) console.log('LIVE-ALL: ' + ids.map((i) => i + ' ' + (report.tests[i] && report.tests[i].status)).join(' | '));
  console.log(`BROWSER: ${pass} pass / ${fail} fail / ${flaky} flaky in ${total} s`);
  console.log('json: ' + file);
  return fail ? 1 : 0;
}

let code = 1;
const cleanup = () => { if (!flag('keep')) killChrome(); try { server.close(); } catch (e) {} };
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('SIGTERM', () => { cleanup(); process.exit(143); });
try { code = await main(); } catch (e) { console.error('BROWSER ERROR: ' + (e && e.stack || e)); code = 1; }
cleanup();
process.exit(code);
