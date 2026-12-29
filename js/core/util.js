// Shared maths, randomness and small data structures. No DOM, no renderer.

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const smoothstep = (a, b, v) => smooth((v - a) / (b - a));
export const TAU = Math.PI * 2;

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a <= -Math.PI) a += TAU;
  return a;
}

/** Small, fast, seedable generator (mulberry32). */
export class RNG {
  constructor(seed = 1) { this.s = (seed >>> 0) || 1; }
  next() {
    let t = (this.s += 0x6d2b79f5) >>> 0;
    this.s = t;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
}

export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Gradient noise with fractal helpers. */
export class Noise2 {
  constructor(seed = 1) {
    const r = new RNG(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = r.int(0, i); const t = p[i]; p[i] = p[j]; p[j] = t; }
    this.p = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.p[i] = p[i & 255];
    this.gx = new Float32Array(256); this.gy = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const a = r.next() * TAU; this.gx[i] = Math.cos(a); this.gy[i] = Math.sin(a); }
  }
  get(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const X = xi & 255, Y = yi & 255, p = this.p;
    const g = (ix, iy, dx, dy) => { const h = p[p[ix & 255] + (iy & 255)]; return this.gx[h] * dx + this.gy[h] * dy; };
    const a = g(X, Y, xf, yf), b = g(X + 1, Y, xf - 1, yf);
    const c = g(X, Y + 1, xf, yf - 1), d = g(X + 1, Y + 1, xf - 1, yf - 1);
    return lerp(lerp(a, b, u), lerp(c, d, u), v) * 1.5;
  }
  fbm(x, y, oct = 4, gain = 0.5, lac = 2.03) {
    let s = 0, a = 1, f = 1, n = 0;
    for (let i = 0; i < oct; i++) { s += a * this.get(x * f, y * f); n += a; a *= gain; f *= lac; }
    return s / n;
  }
  ridge(x, y, oct = 4) {
    let s = 0, a = 1, f = 1, n = 0;
    for (let i = 0; i < oct; i++) { s += a * (1 - Math.abs(this.get(x * f + 17.3 * i, y * f)) * 1.8); n += a; a *= 0.5; f *= 2.1; }
    return s / n;
  }
}

/** Binary heap keyed by a numeric priority. */
export class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  clear() { this.k.length = 0; this.v.length = 0; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0];
    this.lastKey = k[0];
    const key = k.pop(), val = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = key; v[i] = val;
    }
    return top;
  }
}

/** Uniform hash grid for ids with a bounding box. */
export class SpatialHash {
  constructor(cell = 32) { this.cell = cell; this.map = new Map(); this.boxes = new Map(); }
  _each(x0, z0, x1, z1, fn) {
    const c = this.cell;
    const a = Math.floor(x0 / c), b = Math.floor(x1 / c), d = Math.floor(z0 / c), e = Math.floor(z1 / c);
    for (let i = a; i <= b; i++) for (let j = d; j <= e; j++) fn((i + 2048) * 4096 + (j + 2048));
  }
  add(id, x0, z0, x1, z1) {
    if (this.boxes.has(id)) this.remove(id);
    this.boxes.set(id, [x0, z0, x1, z1]);
    this._each(x0, z0, x1, z1, (k) => { let s = this.map.get(k); if (!s) this.map.set(k, (s = [])); s.push(id); });
  }
  remove(id) {
    const b = this.boxes.get(id); if (!b) return;
    this.boxes.delete(id);
    this._each(b[0], b[1], b[2], b[3], (k) => {
      const s = this.map.get(k); if (!s) return;
      const i = s.indexOf(id); if (i >= 0) { s[i] = s[s.length - 1]; s.pop(); }
      if (!s.length) this.map.delete(k);
    });
  }
  /** Unique ids whose box may touch the query box. */
  query(x0, z0, x1, z1) {
    const out = [], seen = new Set();
    this._each(x0, z0, x1, z1, (k) => {
      const s = this.map.get(k); if (!s) return;
      for (const id of s) if (!seen.has(id)) {
        seen.add(id);
        const b = this.boxes.get(id);
        if (b[0] <= x1 && b[2] >= x0 && b[1] <= z1 && b[3] >= z0) out.push(id);
      }
    });
    return out;
  }
  clear() { this.map.clear(); this.boxes.clear(); }
}

export class Emitter {
  constructor() { this._h = {}; }
  on(ev, fn) { (this._h[ev] ||= []).push(fn); return () => { this._h[ev] = this._h[ev].filter((f) => f !== fn); }; }
  emit(ev, ...a) { const l = this._h[ev]; if (l) for (const f of l) f(...a); }
}

// ---- Oriented rectangles -------------------------------------------------
// A rectangle has a centre, a half width (local x), a half depth (local z) and an
// angle such that local +z points along (sin a, cos a).

export function toLocal(px, pz, x, z, a) {
  const dx = px - x, dz = pz - z, c = Math.cos(a), s = Math.sin(a);
  return [dx * c - dz * s, dx * s + dz * c];
}
export function toWorld(lx, lz, x, z, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [x + lx * c + lz * s, z - lx * s + lz * c];
}
export function pointInRect(px, pz, r, pad = 0) {
  const [lx, lz] = toLocal(px, pz, r.x, r.z, r.angle);
  return Math.abs(lx) <= r.hw + pad && Math.abs(lz) <= r.hd + pad;
}
/** Distance from a point to a rectangle's edge (0 inside). */
export function rectDistance(px, pz, r) {
  const [lx, lz] = toLocal(px, pz, r.x, r.z, r.angle);
  const dx = Math.max(0, Math.abs(lx) - r.hw), dz = Math.max(0, Math.abs(lz) - r.hd);
  return Math.hypot(dx, dz);
}
export function rectsOverlap(a, b, shrink = 0.4) {
  const ca = Math.cos(a.angle), sa = Math.sin(a.angle), cb = Math.cos(b.angle), sb = Math.sin(b.angle);
  const dx = b.x - a.x, dz = b.z - a.z;
  const ahw = a.hw - shrink, ahd = a.hd - shrink, bhw = b.hw - shrink, bhd = b.hd - shrink;
  // Axes: local x = (c,-s), local z = (s,c)
  const axes = [[ca, -sa], [sa, ca], [cb, -sb], [sb, cb]];
  for (const [ux, uz] of axes) {
    const ra = ahw * Math.abs(ca * ux - sa * uz) + ahd * Math.abs(sa * ux + ca * uz);
    const rb = bhw * Math.abs(cb * ux - sb * uz) + bhd * Math.abs(sb * ux + cb * uz);
    if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
  }
  return true;
}
export function rectBounds(r, pad = 0) {
  const c = Math.abs(Math.cos(r.angle)), s = Math.abs(Math.sin(r.angle));
  const ex = r.hw * c + r.hd * s + pad, ez = r.hw * s + r.hd * c + pad;
  return [r.x - ex, r.z - ez, r.x + ex, r.z + ez];
}

// ---- Formatting ------------------------------------------------------------
export const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
export function fmtMoney(n, sign = false) {
  const v = Math.round(n), a = Math.abs(v);
  const s = a >= 1e7 ? (a / 1e6).toFixed(1) + 'M' : a.toLocaleString('en-US');
  return (v < 0 ? '\u2212' : sign ? '+' : '') + '$' + s;
}

// ---- Binary <-> text for saves ----------------------------------------------
export function packBytes(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unpackBytes(str) {
  const s = atob(str), u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}
