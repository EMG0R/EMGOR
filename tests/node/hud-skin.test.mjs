// hud-skin.test.mjs - B-A21: the HUD is one skin. Parses style/ship.css + style/ship-chat.css (no browser).
//   - no !important
//   - no slab: a HUD card background is a hairline-card fill (alpha <= 0.25); only the modal menus may be denser
//   - one font: every font-family / font shorthand on a HUD selector is var(--hud-font)
//   - one radius: --hud-radius is defined once; every HUD border-radius uses it (50% only for dots and rings)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const FILES = ['style/ship.css', 'style/ship-chat.css'];
const css = FILES.map((f) => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8')).join('\n');
const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [];
for (const m of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const sel = m[1].trim(); if (!sel || sel.startsWith('@')) continue;
  const decl = {}; const list = [];
  for (const d of m[2].split(/;(?![^(]*\))/)) { const i = d.indexOf(':'); if (i < 0) continue; const k = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim(); list.push([k, v]); decl[k] = v; }
  rules.push({ sel, decl, list });
}
const HUD = /(\.sh-|\.gor-|\.si-|\.sc-|#ship-chat|#ship-cmd|\.ship-label|\.ship-ghost)/;
const hudRules = rules.filter((r) => HUD.test(r.sel));
// modal menus and their inner slots may keep a denser fill (they cover the world on purpose)
const MODAL = ['.sh-store', '.sh-dlg', '.sh-inv', '.sh-imenu', '.sh-quest', '.sh-pm', '.gor-help', '.gor-panel', '.si-tip', '#ship-cmd', '.gor-toast.is-card'];
const isModal = (sel) => sel.split(',').every((s) => MODAL.some((p) => s.trim().startsWith(p) || s.trim().includes(' ' + p)));

function alphaOf(v) {      // fill alpha of a single-colour background value; null = not a flat colour we judge
  v = v.trim();
  if (/gradient|^none$|^transparent$|^var\(--hud-(accent|hot|ink|alert|coin|ok|warn|edge)|^#|^inherit/.test(v)) return null;
  if (/^var\(--hud-bg\)/.test(v)) return 0.72;
  let m = /^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*([\d.]+))?\s*\)$/.exec(v); if (m) return m[1] === undefined ? 1 : +m[1];
  m = /^color-mix\(in srgb,\s*var\(--hud-(base|shade|bg)\)\s+([\d.]+)%,\s*transparent\)$/.exec(v); if (m) return +m[2] / 100;
  return null;
}

test('no !important in the HUD stylesheets', () => { assert.equal(/!important/.test(bare), false); });

test('HUD cards are hairline cards, not slabs (alpha <= 0.25) except the modal menus', () => {
  const bad = [];
  for (const r of hudRules) for (const [k, v] of r.list) if (k === 'background' || k === 'background-color') { const a = alphaOf(v); if (a !== null && a > 0.25 && !isModal(r.sel)) bad.push(r.sel + ' { ' + k + ': ' + v + ' } alpha ' + a); }
  assert.deepEqual(bad, []);
});

test('one font on every HUD selector', () => {
  const bad = [];
  for (const r of hudRules) for (const [k, v] of r.list) {
    if (k === 'font-family' && v !== 'var(--hud-font)' && v !== 'inherit') bad.push(r.sel + ' font-family ' + v);
    if (k === 'font' && !/var\(--hud-font\)|^inherit$/.test(v)) bad.push(r.sel + ' font ' + v);
  }
  assert.deepEqual(bad, []);
  assert.match(css, /--hud-font:\s*'Monocraft'/);
  assert.equal((css.match(/--hud-font:/g) || []).length, 1);
});

test('one radius token, used by every HUD card', () => {
  assert.equal((css.match(/--hud-radius:/g) || []).length, 1);
  assert.equal(/--hud-r\b/.test(css), false);
  const bad = [];
  for (const r of hudRules) { const v = r.decl['border-radius']; if (v !== undefined && !/var\(--hud-radius\)/.test(v) && v !== '50%' && v !== '0') bad.push(r.sel + ' ' + v); }
  assert.deepEqual(bad, []);
  const cards = ['.ship-label', '.ship-ghost-label', '.gor-prompt', '.gor-toast.is-hint', '.gor-toast.is-card', '.gor-panel', '.sh-qt', '.sh-quest', '.sh-pm', '.sh-party span', '.sh-rad span', '.sh-store', '.sh-dlg', '.sh-imenu', '.sh-cart', '.sh-fxl .fx-r', '.sh-inv .si-p', '.si-tip', '#ship-cmd', '#ship-chat.is-open .sc-log'];
  const missing = cards.filter((s) => !hudRules.some((r) => r.sel.split(',').some((x) => x.trim() === s) && /var\(--hud-radius\)/.test(r.decl['border-radius'] || '')));
  assert.deepEqual(missing, []);
});

test('chat log is bare text collapsed to one line', () => {
  const row = hudRules.find((r) => r.sel === '#ship-chat .sc-row'); assert.ok(row);
  assert.equal(row.decl.background, undefined);
  assert.ok(hudRules.some((r) => r.sel === '#ship-chat .sc-row:not(:last-child)' && r.decl.display === 'none'));
});
