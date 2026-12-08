// B-A18 two-client multiplayer proof: spawns server/nmg-relay/server.js on a random port, drives it with the global WebSocket (no ws import).
// Needs server/nmg-relay/node_modules only because server.js requires `ws`; skipped otherwise.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { peerColor } from '../../js/ship-net.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'server', 'nmg-relay');
const skip = existsSync(join(dir, 'node_modules', 'ws')) && typeof WebSocket === 'function' ? false : 'ws not installed in server/nmg-relay (or no global WebSocket)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rid = () => 'T' + Math.random().toString(36).slice(2, 10).padEnd(8, 'x');
const POS = { x: 1, y: 2, z: 3, qx: 0, qy: 0, qz: 0, qw: 1, v: 4.44, st: 3, hp: 100 };
const dataDir = mkdtempSync(join(tmpdir(), 'nmgrelay2-'));
let proc = null, port = 0;

function startServer() {
  return new Promise((resolve, reject) => {
    port = 20000 + Math.floor(Math.random() * 30000);
    const p = spawn(process.execPath, [join(dir, 'server.js')], {
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ALLOW_NO_ORIGIN: '1', NMG_DATA: dataDir, SILENCE_MS: '60000' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(p); });
    p.on('exit', (c) => reject(new Error('relay exited ' + c + ' ' + err)));
    setTimeout(() => reject(new Error('relay start timeout')), 4000).unref();
  });
}

const pool = [];
class C {
  constructor(id, gen) {
    this.id = id; this.gen = gen; this.msgs = []; this.closed = null; this.waiters = [];
    this.ws = new WebSocket('ws://127.0.0.1:' + port);
    this.ws.onmessage = (e) => { let m; try { m = JSON.parse(String(e.data)); } catch (x) { return; } this.msgs.push({ m, at: Date.now() }); this.waiters.slice().forEach((w) => w()); };
    this.ws.onclose = (e) => { this.closed = e.code; this.waiters.slice().forEach((w) => w()); };
    this.opened = new Promise((r) => { this.ws.onopen = r; });
    pool.push(this);
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  async hi(extra = {}) { await this.opened; this.send({ t: 'hi', id: this.id, name: 'P' + this.id.slice(-3), color: 0x123456, gen: this.gen, ...extra }); }
  all(t) { return this.msgs.filter((x) => x.m.t === t).map((x) => x.m); }
  wait(pred, ms = 1500) {
    return new Promise((resolve, reject) => {
      const find = () => this.msgs.find((x) => pred(x.m, x));
      const chk = () => { const x = find(); if (x) { done(); resolve(x); } };
      const tm = setTimeout(() => { done(); reject(new Error('timeout; got ' + JSON.stringify(this.msgs.slice(-5).map((x) => x.m)))); }, ms);
      const done = () => { clearTimeout(tm); this.waiters = this.waiters.filter((w) => w !== chk); };
      this.waiters.push(chk); chk();
    });
  }
  waitClose(ms = 1500) { return new Promise((res, rej) => { const tm = setTimeout(() => rej(new Error('no close')), ms); const chk = () => { if (this.closed != null) { clearTimeout(tm); res(this.closed); } }; this.waiters.push(chk); chk(); }); }
  close() { try { this.ws.close(); } catch (e) { /* gone */ } }
}
async function pair() {
  const a = new C(rid(), 1000), b = new C(rid(), 1000);
  await a.hi(); await b.hi();
  await b.wait((m) => m.t === 'roster' && m.ships.some((s) => s.id === a.id));
  await a.wait((m) => m.t === 'roster' && m.ships.some((s) => s.id === b.id));
  return [a, b];
}
before(async () => { if (!skip) proc = await startServer(); });
after(async () => { pool.forEach((c) => c.close()); if (proc) { proc.removeAllListeners('exit'); proc.kill('SIGTERM'); } });

test('both clients get a roster containing the other', { skip }, async () => {
  const [a, b] = await pair();
  const ra = a.all('roster').pop(), rb = b.all('roster').pop();
  assert.equal(ra.ships.length, 1); assert.equal(ra.ships[0].id, b.id);
  assert.equal(rb.ships.length, 1); assert.equal(rb.ships[0].id, a.id);
  a.close(); b.close(); await sleep(50);
});

test('pos A -> B within 200 ms; planet-frame and station-local (v = -1) fields intact', { skip }, async () => {
  const [a, b] = await pair();
  const pl = { frame: 'planet', pid: 'planet:42.x', lx: 0.123456789, ly: -5.5, lz: 1e-7, lqx: 0.1, lqy: 0.2, lqz: 0.3, lqw: 0.9 };
  const t0 = Date.now();
  a.send({ t: 'pos', ...POS, ...pl, mode: 'foot' });
  const got = await b.wait((m) => m.t === 'pos' && m.id === a.id && m.frame === 'planet', 200);
  assert.ok(got.at - t0 < 200, 'latency ' + (got.at - t0));
  for (const k of Object.keys(pl)) assert.equal(got.m[k], pl[k], k);
  assert.equal(got.m.mode, 'foot');
  a.send({ t: 'pos', ...POS, v: -1, frame: 'station', mode: 'docked' });
  const st = await b.wait((m) => m.t === 'pos' && m.frame === 'station', 200);
  assert.equal(st.m.v, -1); assert.equal(st.m.frame, 'station'); assert.equal(st.m.x, 1);
  a.close(); b.close(); await sleep(50);
});

test('A reconnects with the same id within 300 ms: no ghost, B sees at most one bye', { skip }, async () => {
  const [a, b] = await pair();
  const id = a.id;
  a.close();
  await sleep(100);
  const a2 = new C(id, 2000); await a2.hi();
  await a2.wait((m) => m.t === 'roster' && m.ships.some((s) => s.id === b.id));
  await sleep(200);
  const rb = b.all('roster').pop();
  assert.equal(rb.ships.length, 1, 'B roster has exactly the one A');
  assert.equal(rb.ships[0].id, id);
  assert.ok(b.all('bye').filter((m) => m.id === id).length <= 1);
  assert.equal(a2.all('roster').pop().ships.length, 1);
  a2.close(); b.close(); await sleep(50);
});

test('reload race: A then A2 (same id, newer gen) within 100 ms; closing A leaves A2 connected and receiving', { skip }, async () => {
  const [a, b] = await pair();
  const a2 = new C(a.id, 2000); await a2.hi();
  assert.equal(await a.waitClose(), 4000, 'old socket told replaced');
  await a2.wait((m) => m.t === 'roster');
  a.close();
  await sleep(150);
  assert.equal(a2.closed, null, 'A2 still connected');
  assert.equal(b.all('bye').filter((m) => m.id === a.id).length, 0, 'no bye for a replaced socket');
  b.send({ t: 'chat', text: 'to a2' });
  await a2.wait((m) => m.t === 'chat' && m.text === 'to a2', 300);
  a2.close(); b.close(); await sleep(50);
});

test('reload race: the stale (older gen) hi arrives LAST and loses; the new page stays', { skip }, async () => {
  const [a, b] = await pair();
  const id = rid();
  const fresh = new C(id, 5000), stale = new C(id, 4000);
  await fresh.hi(); await fresh.wait((m) => m.t === 'roster');
  await stale.hi();
  assert.equal(await stale.waitClose(), 4005, 'stale socket refused');
  await sleep(100);
  assert.equal(fresh.closed, null, 'fresh page not kicked');
  b.send({ t: 'chat', text: 'still here' });
  await fresh.wait((m) => m.t === 'chat' && m.text === 'still here', 300);
  assert.equal(b.all('roster').pop().ships.filter((s) => s.id === id).length, 1);
  a.close(); b.close(); fresh.close(); await sleep(50);
});

test('rate limit: 120 pos in one burst; excess dropped, socket stays open and still works', { skip }, async () => {
  const [a, b] = await pair();
  for (let i = 0; i < 120; i++) a.send({ t: 'pos', ...POS, x: i });
  await sleep(400);
  const n = b.all('pos').length;
  assert.ok(n >= 40 && n < 100, 'relayed ' + n + ' of 120 (burst 60 + refill)');
  assert.equal(a.closed, null, 'sender not closed');
  await sleep(1100);                                  // bucket refills
  a.send({ t: 'chat', text: 'alive' });
  await b.wait((m) => m.t === 'chat' && m.text === 'alive', 500);
  a.close(); b.close(); await sleep(50);
});

test('chat fans out to both (sender included)', { skip }, async () => {
  const [a, b] = await pair();
  a.send({ t: 'chat', text: 'hello there' });
  await a.wait((m) => m.t === 'chat' && m.text === 'hello there', 300);
  await b.wait((m) => m.t === 'chat' && m.text === 'hello there', 300);
  a.close(); b.close(); await sleep(50);
});

test('pl.enter: host is deterministic (lowest id among members), guest pl.snap rejected, host pl.snap reaches guest', { skip }, async () => {
  const lo = new C('Aaaaaaaa1', 1), hi = new C('Zzzzzzzz1', 1);
  await hi.hi(); await lo.hi();
  await lo.wait((m) => m.t === 'roster' && m.ships.length === 1);
  hi.send({ t: 'pl.enter', planet: 9 });
  assert.equal((await hi.wait((m) => m.t === 'pl.host')).m.host, hi.id, 'sole member hosts');
  lo.send({ t: 'pl.enter', planet: 9 });
  const h = await lo.wait((m) => m.t === 'pl.host' && m.planet === '9');
  assert.equal(h.m.host, lo.id, 'host moves to the lowest id, independent of entry order');
  await hi.wait((m) => m.t === 'pl.host' && m.host === lo.id);
  const before = hi.msgs.length;
  hi.send({ t: 'pl.snap', planet: 9, data: { a: 1 } });          // hi is now a guest: rejected
  await sleep(150);
  assert.equal(lo.all('pl.snap').length, 0, 'guest snap not relayed');
  lo.send({ t: 'pl.snap', planet: 9, data: { a: 2 } });
  await hi.wait((m) => m.t === 'pl.snap' && m.data.a === 2, 300);
  assert.ok(hi.msgs.length > before);
  lo.close(); hi.close(); await sleep(50);
});

test('peerColor: stable, valid 24-bit, distinct for 20 ids', () => {
  const ids = Array.from({ length: 20 }, (_, i) => 'pilot' + i.toString(36) + 'abcdefg'.slice(i % 7));
  const cols = ids.map(peerColor);
  assert.deepEqual(cols, ids.map(peerColor), 'stable');
  for (const c of cols) assert.ok(Number.isInteger(c) && c >= 0 && c <= 0xffffff);
  assert.equal(new Set(cols).size, 20, 'distinct');
  assert.notEqual(peerColor('abc123abc123'), 0x8a5cff);
});
