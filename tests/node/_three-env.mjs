// Headless THREE for node tests (not a test file: the runner globs *.test.mjs only).
// Real three: `three` resolvable from the repo (npm i three@0.160.0 --no-save) or NMG_THREE_DIR=<path to the three package>. Then real === true and every builder runs for real.
// Otherwise a minimal stub (BufferGeometry, Float32BufferAttribute, Color, Vector3) is enough for the ship-world soup builders (7/11, Burger House, CVS); real-only tests skip.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const HOOK = `
let R = null;
export async function initialize(d) { R = d && d.root; }
export async function resolve(s, c, n) {
  if (R && s === 'three') return { url: R + 'build/three.module.js', shortCircuit: true };
  if (R && s.startsWith('three/addons/')) return { url: R + 'examples/jsm/' + s.slice(13), shortCircuit: true };
  if (!R && s === 'three/addons/utils/BufferGeometryUtils.js') return { url: 'data:text/javascript,export function mergeGeometries(){throw new Error("stub three: mergeGeometries")}', shortCircuit: true };
  return n(s, c);
}`;

class Vector3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
class Color { constructor(h) { this.r = this.g = this.b = 1; if (h !== undefined) this.set(h); } set(h) { this.r = ((h >> 16) & 255) / 255; this.g = ((h >> 8) & 255) / 255; this.b = (h & 255) / 255; return this; } }
class Float32BufferAttribute { constructor(a, n) { this.array = a; this.itemSize = n; this.count = a.length / n; } }
class BufferGeometry { constructor() { this.attributes = {}; this.index = null; } setAttribute(k, v) { this.attributes[k] = v; return this; } computeBoundingSphere() {} }
export const STUB = { Vector3, Color, Float32BufferAttribute, BufferGeometry };

export async function loadThree() {
  let root = process.env.NMG_THREE_DIR ? pathToFileURL(join(process.env.NMG_THREE_DIR, '/')).href : null;
  if (root && !existsSync(new URL('build/three.module.js', root))) root = null;
  const url = 'data:text/javascript,' + encodeURIComponent(HOOK);
  if (!root) { try { await import('three'); } catch (e) { register(url, { data: { root: null } }); return { THREE: STUB, real: false }; } register(url, { data: { root: null } }); return { THREE: await import('three'), real: true }; }
  register(url, { data: { root } });
  return { THREE: await import('three'), real: true };
}
