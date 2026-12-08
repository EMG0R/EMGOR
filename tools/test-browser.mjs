#!/usr/bin/env node
// tools/test-browser.mjs - headless Chrome runner for js/ship-planet-tests.js + js/ship-interior-tests.js.
// Zero npm deps: own static server + raw Chrome DevTools Protocol over node's global WebSocket.
//   node tools/test-browser.mjs [--only g1,g2] [--full] [--smoke] [--render] [--batch N] [--timeout MIN] [--keep]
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
const ONLY = val('only', null);
const BATCH = Math.max(1, +val('batch', 4) || 4);
const TIMEOUT_MS = (+val('timeout', 25) || 25) * 60000;
const NEED_PIXELS = new Set(['g9', 'g25', 'g26', 'gH1']);
const SMOKE = ['g1', 'g10', 'gW3', 'interior'];

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

// ---------- static server ----------
const server = http.createServer((req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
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
  const args = ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--window-size=960,540', '--remote-debugging-port=0', '--user-data-dir=' + userDir,
    '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required', ...extra, 'about:blank'];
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
    const id = ++msgId; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
}
let sid = null, consoleErrors = [];
const onEvent = (m) => {
  if (m.sessionId !== sid) return;
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; consoleErrors.push((d.exception && d.exception.description) || d.text || 'exception'); }
};
listeners.add(onEvent);
let curTarget = null;
async function newPage() {
  if (curTarget) await send('Target.closeTarget', { targetId: curTarget }).catch(() => {});
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  curTarget = targetId;
  ({ sessionId: sid } = await send('Target.attachToTarget', { targetId, flatten: true }));
  await send('Runtime.enable', {}, sid); await send('Page.enable', {}, sid);
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false }, sid);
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
  const idsJ = JSON.stringify(ids.filter((i) => i !== 'interior'));
  const withInterior = ids.includes('interior');
  await evalJs(`(function(){ window.__gres = null; (async function(){
    var out = {};
    var ids = ${idsJ};
    if (ids.length) { var t = await import('./js/ship-planet-tests.js');
      for (var i = 0; i < ids.length; i++) { var _s = performance.now(); var r = await t.runAll(EMGOR_GALAXY.engine, EMGOR_SHIP, { only: [ids[i]] });   // one id per call: true per-test seconds
        out[ids[i]] = r[ids[i]] || { pass: false, error: 'id not run (unknown?)' }; out[ids[i]].seconds = +((performance.now() - _s) / 1000).toFixed(1); } }
    ${withInterior ? `var _t0 = performance.now(); var m = await import('./js/ship-interior-tests.js'); try { out.interior = await m.run(EMGOR_GALAXY.engine, EMGOR_SHIP); } catch (e) { out.interior = { pass: false, error: String(e && e.stack || e) }; } out.interior.seconds = +((performance.now() - _t0) / 1000).toFixed(1);` : ''}
    return out;
  })().then(function(r){ window.__gres = r; }, function(e){ window.__gres = { __error: String(e && e.stack || e) }; }); return 1; })()`, false);
  const t0 = Date.now();
  while (Date.now() - t0 < TIMEOUT_MS) {
    await sleep(2000);
    let r = null;
    try { r = await evalJs('window.__gres ? JSON.stringify(window.__gres) : null', false); } catch (e) { if (/Target closed|crash|detached/i.test(e.message)) return { __error: 'page died: ' + e.message }; }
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

async function main() {
  const t00 = Date.now();
  port = await listen();
  // ids
  let all = null;
  if (flag('full')) {
    // read ids from the module inside the browser (the module needs THREE via import map, so not importable from node)
    await ensureReady(true);
    all = await evalJs(`import('./js/ship-planet-tests.js').then(function(t){ return Object.keys(t.tests).concat(['gP1','gP2']); })`);
    all = [...new Set([...all.filter((i) => /^g\d+$/.test(i)).sort((a, b) => +a.slice(1) - +b.slice(1)), ...all.filter((i) => !/^g\d+$/.test(i))]), 'interior'];
  }
  let ids = ONLY ? ONLY.split(',').map((s) => s.trim()).filter(Boolean) : flag('full') ? all : SMOKE;
  const forceRender = flag('render');
  const groups = [];   // [{render, ids}]
  const nr = ids.filter((i) => !forceRender && !NEED_PIXELS.has(i)), rn = ids.filter((i) => i !== 'interior' && (forceRender || NEED_PIXELS.has(i)));
  const inter = ids.includes('interior'); nr.splice(nr.indexOf('interior') >= 0 ? nr.indexOf('interior') : nr.length, nr.indexOf('interior') >= 0 ? 1 : 0);
  for (let i = 0; i < nr.length; i += BATCH) groups.push({ render: false, ids: nr.slice(i, i + BATCH) });
  for (let i = 0; i < rn.length; i += BATCH) groups.push({ render: true, ids: rn.slice(i, i + BATCH) });
  if (inter) groups.push({ render: false, ids: ['interior'] });   // interior scenario needs a clean page (state from g-tests breaks its flight checks)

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
  const file = path.join(dir, `browser-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  report.summary = { pass, fail, flaky, seconds: total };
  fs.writeFileSync(file, JSON.stringify(report, null, 1));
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
