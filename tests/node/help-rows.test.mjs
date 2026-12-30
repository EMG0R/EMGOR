// help-rows.test.mjs (B-A25 / C04 + C05): every key named by the HELP string, the H key panel and the on-screen `K · VERB` prompts has a handler in js/ship.js (0 orphans),
// and every bound gameplay key is named somewhere the player can read it. Text-level: ship.js is a 10k-line browser module, so the bindings are parsed, not imported.
// (ship-keys.js holds no key map, only pure helpers; the single source of bindings is the `e.code === 'KeyX'` / `keys.KeyX` checks in ship.js.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SHIP = read('js/ship.js');
const JS = fs.readdirSync(path.join(ROOT, 'js')).filter((f) => /^ship.*\.js$/.test(f) && !/tests?\.js$/.test(f)).map((f) => ({ f, s: read('js/' + f) }));

// ── the sources of help text ──
const helpStr = (SHIP.match(/var HELP = '((?:[^'\\]|\\.)*)'/) || [])[1];
const panelSrc = (SHIP.match(/elHelp\.innerHTML = '<h4>KEYS<span>([^<]*)<\/span><\/h4>[^\[]*\[([\s\S]*?)\]\.map\(/) || []);
const panelRows = [...(panelSrc[2] || '').matchAll(/\['([^']+)',\s*'([^']+)'\]/g)].map((m) => ({ keys: m[1], verb: m[2] }));
const panelTitle = panelSrc[1] || '';

// ── key spec -> list of binding probes ──
const BIND = {      // token -> regex over ship.js proving a handler
  SHIFT: /ShiftLeft|shiftKey/, CTRL: /ControlLeft|ControlRight/, SPACE: /'Space'|keys\.Space/, ESC: /'Escape'/, ENTER: /'Enter'/, '/': /e\.key === '\/'/,
  LMB: /e\.button !== 0|e\.button === 0/, MOUSE: /mousemove|MOUSE_SENS/, '1-9': /Digit\[1-9\]/,
};
function probe(tok) {
  const T = tok.toUpperCase();
  if (BIND[T]) return BIND[T].test(SHIP);
  if (/^[A-Z]$/.test(T)) return new RegExp("['\"]Key" + T + "['\"]|keys\\.Key" + T + '\\b').test(SHIP);
  return null;      // not a key token
}
// leading key tokens of a HELP row ('SHIFT+LMB ram', 'A/D x2 roll', 'F/E/Esc close', 'HOLD ESC 3 s exit', '1-9 weapon hotbar')
function leadKeys(row) {
  const w = row.trim().replace(/^HOLD /, '').split(/\s+/)[0];
  return w.split(/[+\/]/).filter(Boolean);
}
const NOT_KEY_ROWS = /^(KEYS|CMDS|BOARD)\b/;

test('HELP string: parsed', () => { assert.ok(helpStr && helpStr.length > 100, 'var HELP not found in ship.js'); assert.ok(panelRows.length >= 15, 'H panel rows not found'); });

test('HELP string: every row names a key with a handler (0 orphans)', () => {
  const orphans = [];
  for (const row of helpStr.split(' · ')) {
    if (NOT_KEY_ROWS.test(row) || row.startsWith('/')) continue;
    for (const k of leadKeys(row)) { const p = probe(k); if (p === false) orphans.push(row.slice(0, 40) + ' [' + k + ']'); else if (p === null && /^[A-Z0-9]{1,2}$/.test(k)) orphans.push(row.slice(0, 40) + ' [' + k + '?]'); }
  }
  assert.deepEqual(orphans, [], 'HELP rows naming a key nobody handles');
});

test('HELP string: every /command has a handler', () => {
  const miss = [];
  for (const row of helpStr.split(' · ')) {
    const m = row.match(/^\/([a-z]+)/); if (!m) continue;
    if (!new RegExp("c === '" + m[1] + "'|\\^" + m[1].replace('color', 'colou\\?r') + '\\b').test(SHIP)) miss.push(m[1]);
  }
  assert.deepEqual(miss, []);
});

test('H panel: every row names a key with a handler (0 orphans)', () => {
  const orphans = [];
  for (const r of panelRows) {
    for (const tok of r.keys.replace(/x2|HOLD|mouse/gi, ' ').split(/[\s·\/]+/).filter(Boolean)) {
      const parts = /^WASD$/i.test(tok) ? ['W', 'A', 'S', 'D'] : [tok];
      for (const p of parts) { const ok = probe(p); if (ok === false) orphans.push(r.keys + ' [' + p + ']'); }
    }
  }
  assert.deepEqual(orphans, []);
});

test('every on-screen `K · VERB` prompt key is bound; no `E · TRADE` (E is the inventory key; trade is T / F)', () => {
  const bad = [];
  for (const { f, s } of JS) {
    if (/E · TRADE/.test(s)) bad.push(f + ': E · TRADE');
    for (const m of s.matchAll(/'([A-Z]) · [A-Z][A-Z ]+/g)) { const p = probe(m[1]); if (p === false) bad.push(f + ': ' + m[0].slice(1, 20)); }
  }
  assert.deepEqual([...new Set(bad)], []);
});

test('every bound gameplay letter key is named in HELP or the H panel (or the hint chain)', () => {
  const named = new Set();
  const grab = (t) => { for (const tok of t.replace(/x2|HOLD|mouse/gi, ' ').split(/[\s·\/+]+/)) { if (/^[A-Z]$/i.test(tok)) named.add(tok.toUpperCase()); if (/^WASD$/i.test(tok)) 'WASD'.split('').forEach((c) => named.add(c)); } };
  helpStr.split(' · ').forEach((r) => { if (!NOT_KEY_ROWS.test(r) && !r.startsWith('/')) leadKeys(r).forEach((k) => named.add(k.toUpperCase())); });
  panelRows.forEach((r) => grab(r.keys)); grab(panelTitle.replace(/closes/i, ''));
  const bound = new Set();
  for (const m of SHIP.matchAll(/(?:e\.code|\bc|\bcode|e2\.code)\s*===\s*'Key([A-Z])'/g)) bound.add(m[1]);
  for (const m of SHIP.matchAll(/\bkeys\.Key([A-Z])\b/g)) bound.add(m[1]);
  const unnamed = [...bound].filter((k) => !named.has(k));
  assert.deepEqual(unnamed, [], 'bound keys the player is never told about');
});
