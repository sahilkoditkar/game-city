// A small mesh builder. Every solid in the city is assembled from these pieces.
import * as T from '../../vendor/three.bundle.min.js';

/** Surface styles understood by the city shader (see material.js). */
export const S = {
  plain: 0, house: 1, flat: 2, ribbon: 3, glass: 4, shop: 5, metal: 6, tile: 7, sign: 8, gravel: 9, lawn: 10, parking: 11, solar: 12, pond: 13, lamp: 14, brick: 15,
  leaf: 16, needle: 17, tail: 18, court: 19, paving: 20, beacon: 21,
};
const cache = new Map(), tmp = new T.Color();
/** Hex string to linear RGB. */
export function rgb(hex) {
  let c = cache.get(hex);
  if (!c) { tmp.set(hex); c = [tmp.r, tmp.g, tmp.b]; cache.set(hex, c); }
  return c;
}
export function shade(hex, k) { const c = rgb(hex); return [c[0] * k, c[1] * k, c[2] * k]; }
const col = (c) => (typeof c === 'string' ? rgb(c) : c);

export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.f = []; this.i = []; this.seed = 0; this.count = 0; }

  vert(x, y, z, nx, ny, nz, c, u = 0, v = 0, st = 0) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c[0], c[1], c[2]); this.f.push(u, v, st, this.seed);
    return this.count++;
  }
  /** Quad from four corners in order. The normal is computed; pass uv extents in cells. */
  quad(a, b, c, d, color, st = 0, uw = 1, vh = 1, u0 = 0, v0 = 0) {
    const k = col(color), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i = this.vert(a[0], a[1], a[2], nx, ny, nz, k, u0, v0, st);
    this.vert(b[0], b[1], b[2], nx, ny, nz, k, u0 + uw, v0, st); this.vert(c[0], c[1], c[2], nx, ny, nz, k, u0 + uw, v0 + vh, st); this.vert(d[0], d[1], d[2], nx, ny, nz, k, u0, v0 + vh, st);
    this.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tri(a, b, c, color, st = 0, uv) {
    const k = col(color), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const q = uv || [0, 0, 0, 0, 0, 0], i = this.vert(a[0], a[1], a[2], nx, ny, nz, k, q[0], q[1], st); this.vert(b[0], b[1], b[2], nx, ny, nz, k, q[2], q[3], st); this.vert(c[0], c[1], c[2], nx, ny, nz, k, q[4], q[5], st);
    this.i.push(i, i + 1, i + 2);
  }

  /**
   * Upright box. opts: wall style `st`, window cell width `ww`, floor height `fh`,
   * roof colour `top`, roof style `ts`, skip faces by name, `ground` floors offset.
   */
  box(x0, y0, z0, x1, y1, z1, color, o = {}) {
    const st = o.st || 0, W = x1 - x0, D = z1 - z0, H = y1 - y0, ww = o.ww || 2.6, fh = o.fh || 3.1;
    const nx = st ? Math.max(1, Math.round(W / ww)) : W, nz = st ? Math.max(1, Math.round(D / ww)) : D, ny = st ? Math.max(1, Math.round(H / fh)) : H, v0 = o.v0 || 0, k = o.skip || '';
    const side = o.side || color, ss = o.sideSt ?? st;
    if (!k.includes('f')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, st, nx, ny, 0, v0);
    if (!k.includes('b')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], side, ss, nx, ny, 40, v0);
    if (!k.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], side, ss, nz, ny, 80, v0);
    if (!k.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], side, ss, nz, ny, 120, v0);
    if (!k.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], o.top || color, o.ts || 0, W, D);
    return this;
  }
  /** Flat rectangle on the ground. */
  slab(x0, z0, x1, z1, y, color, st = 0) { this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color, st, x1 - x0, z1 - z0, x0, z0); return this; }

  /** Pitched roof; the ridge runs along x unless `along` is 'z'. */
  gable(x0, z0, x1, z1, y, h, color, wall, o = {}) {
    const e = o.eave ?? 0.45, st = o.st ?? S.tile;
    if (o.along === 'z') {
      const m = (x0 + x1) / 2, a = x0 - e, b = x1 + e, c = z0 - e * 0.7, d = z1 + e * 0.7, dy = (e * h) / ((x1 - x0) / 2), L = Math.hypot((x1 - x0) / 2 + e, h);
      this.quad([a, y - dy, c], [a, y - dy, d], [m, y + h, d], [m, y + h, c], color, st, d - c, L); this.quad([b, y - dy, d], [b, y - dy, c], [m, y + h, c], [m, y + h, d], color, st, d - c, L);
      this.tri([x0, y, z1], [x1, y, z1], [m, y + h, z1], wall); this.tri([x1, y, z0], [x0, y, z0], [m, y + h, z0], wall);
    } else {
      const m = (z0 + z1) / 2, a = z0 - e, b = z1 + e, c = x0 - e * 0.7, d = x1 + e * 0.7, dy = (e * h) / ((z1 - z0) / 2), L = Math.hypot((z1 - z0) / 2 + e, h);
      this.quad([c, y - dy, b], [d, y - dy, b], [d, y + h, m], [c, y + h, m], color, st, d - c, L); this.quad([d, y - dy, a], [c, y - dy, a], [c, y + h, m], [d, y + h, m], color, st, d - c, L);
      this.tri([x1, y, z1], [x1, y, z0], [x1, y + h, m], wall); this.tri([x0, y, z0], [x0, y, z1], [x0, y + h, m], wall);
    }
    return this;
  }
  hip(x0, z0, x1, z1, y, h, color, o = {}) {
    const e = o.eave ?? 0.45, a = x0 - e, b = x1 + e, c = z0 - e, d = z1 + e, W = b - a, D = d - c, st = o.st ?? S.tile, i = Math.min(W, D) * (o.in ?? 0.5), yy = y - 0.05;
    let r0, r1;
    if (W >= D) { r0 = [a + i, y + h, (c + d) / 2]; r1 = [b - i, y + h, (c + d) / 2]; } else { r0 = [(a + b) / 2, y + h, c + i]; r1 = [(a + b) / 2, y + h, d - i]; }
    const L = Math.hypot(Math.min(W, D) / 2, h);
    if (W >= D) {
      this.quad([a, yy, d], [b, yy, d], r1, r0, color, st, W, L); this.quad([b, yy, c], [a, yy, c], r0, r1, color, st, W, L);
      this.tri([b, yy, d], [b, yy, c], r1, color, st, [0, 0, D, 0, D / 2, L]); this.tri([a, yy, c], [a, yy, d], r0, color, st, [0, 0, D, 0, D / 2, L]);
    } else {
      this.quad([b, yy, d], [b, yy, c], r0, r1, color, st, D, L); this.quad([a, yy, c], [a, yy, d], r1, r0, color, st, D, L);
      this.tri([a, yy, d], [b, yy, d], r1, color, st, [0, 0, W, 0, W / 2, L]); this.tri([b, yy, c], [a, yy, c], r0, color, st, [0, 0, W, 0, W / 2, L]);
    }
    return this;
  }
  /** Tapered cylinder with an optional cap. */
  tube(cx, cz, r0, r1, y0, y1, n, color, o = {}) {
    const k = col(color), st = o.st || 0, cells = o.cells || n, h = o.vh ?? (y1 - y0), sl = (r0 - r1) / Math.max(0.01, y1 - y0), L = Math.hypot(1, sl);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28319, b = ((i + 1) / n) * 6.28319, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), v = o.flat ? [Math.cos((a + b) / 2), Math.sin((a + b) / 2)] : null;
      const na = v || [ca, sa], nb = v || [cb, sb], u0 = (i * cells) / n, u1 = ((i + 1) * cells) / n;
      const q = this.vert(cx + ca * r0, y0, cz + sa * r0, na[0] / L, sl / L, na[1] / L, k, u0, 0, st);
      this.vert(cx + cb * r0, y0, cz + sb * r0, nb[0] / L, sl / L, nb[1] / L, k, u1, 0, st); this.vert(cx + cb * r1, y1, cz + sb * r1, nb[0] / L, sl / L, nb[1] / L, k, u1, h, st); this.vert(cx + ca * r1, y1, cz + sa * r1, na[0] / L, sl / L, na[1] / L, k, u0, h, st);
      this.i.push(q, q + 2, q + 1, q, q + 3, q + 2);
    }
    if (r1 > 0.05 && o.cap !== false) this.disc(cx, cz, r1, y1, n, o.top || color, o.ts || 0);
    return this;
  }
  disc(cx, cz, r, y, n, color, st = 0) {
    const k = col(color), c = this.vert(cx, y, cz, 0, 1, 0, k, 0, 0, st);
    for (let i = 0; i <= n; i++) { const a = (i / n) * 6.28319, x = Math.cos(a) * r, z = Math.sin(a) * r; this.vert(cx + x, y, cz + z, 0, 1, 0, k, x, z, st); }
    for (let i = 0; i < n; i++) this.i.push(c, c + 2 + i, c + 1 + i);
    return this;
  }
  dome(cx, cz, r, y, h, n, m, color, st = 0) {
    const k = col(color), base = this.count;
    for (let j = 0; j <= m; j++) { const t = (j / m) * 1.5708, rr = r * Math.cos(t), yy = y + h * Math.sin(t); for (let i = 0; i <= n; i++) { const a = (i / n) * 6.28319, nx = Math.cos(a) * Math.cos(t), nz = Math.sin(a) * Math.cos(t), ny = Math.sin(t); this.vert(cx + Math.cos(a) * rr, yy, cz + Math.sin(a) * rr, nx, ny, nz, k, i, j, st); } }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = base + j * (n + 1) + i; this.i.push(a, a + n + 1, a + n + 2, a, a + n + 2, a + 1); }
    return this;
  }
  /** Rough ball for foliage. */
  blob(cx, cy, cz, rx, ry, color, st = S.leaf, jit = 0) {
    const k = col(color), n = 6, base = this.count, rows = [[-0.75, 0.62], [0.1, 1], [0.78, 0.58]];
    this.vert(cx, cy - ry, cz, 0, -1, 0, [k[0] * 0.6, k[1] * 0.6, k[2] * 0.6], 0, 0, st);
    rows.forEach(([h, w], j) => { for (let i = 0; i < n; i++) { const a = ((i + j * 0.5 + jit) / n) * 6.28319, q = 0.92 + 0.16 * (((i * 7 + j * 3 + ((jit * 10) | 0)) % 5) / 5), x = Math.cos(a) * w * q, z = Math.sin(a) * w * q, m = 0.72 + 0.28 * ((h + 1) / 2); this.vert(cx + x * rx, cy + h * ry, cz + z * rx, x * 0.8, h * 0.8 + 0.25, z * 0.8, [k[0] * m, k[1] * m, k[2] * m], 0, 0, st); } });
    this.vert(cx, cy + ry, cz, 0, 1, 0, k, 0, 0, st);
    const top = base + 1 + n * 3;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; this.i.push(base, base + 1 + i, base + 1 + j);
      for (let r = 0; r < 2; r++) { const a = base + 1 + r * n + i, b = base + 1 + r * n + j, c = a + n, d = b + n; this.i.push(a, c, b, b, c, d); }
      this.i.push(base + 1 + 2 * n + i, top, base + 1 + 2 * n + j);
    }
    return this;
  }
  cone(cx, cz, r, y0, y1, n, color, st = S.needle) {
    const k = col(color), d = [k[0] * 0.62, k[1] * 0.62, k[2] * 0.62], base = this.count;
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.28319; this.vert(cx + Math.cos(a) * r, y0, cz + Math.sin(a) * r, Math.cos(a) * 0.86, 0.5, Math.sin(a) * 0.86, d, 0, 0, st); }
    const t = this.vert(cx, y1, cz, 0, 1, 0, k, 0, 0, st);
    for (let i = 0; i < n; i++) this.i.push(base + i, t, base + ((i + 1) % n));
    return this;
  }

  // ---- Street furniture and planting -----------------------------------------
  tree(x, z, s = 1, y = 0, kind = 0, c) {
    if (kind === 1) { this.tube(x, z, 0.16 * s, 0.12 * s, y, y + 1.3 * s, 4, '#6b5442', { cap: false }); this.cone(x, z, 1.7 * s, y + 0.9 * s, y + 3.8 * s, 6, c || '#5b7f5a'); this.cone(x, z, 1.15 * s, y + 2.7 * s, y + 5.6 * s, 6, c || '#648a62'); }
    else { this.tube(x, z, 0.17 * s, 0.12 * s, y, y + 1.9 * s, 4, '#7a614b', { cap: false }); this.blob(x, y + 3.2 * s, z, 1.75 * s, 1.75 * s, c || '#7ba05b', S.leaf, (x * 1.7 + z) % 1); }
    return this;
  }
  bush(x, z, s = 0.7, y = 0, c = '#6f9455') { return this.blob(x, y + s * 0.5, z, s, s * 0.7, c, S.leaf, x % 1); }
  hedge(x0, z0, x1, z1, y, h = 0.9, c = '#66884f') { return this.box(Math.min(x0, x1) - 0.3, y, Math.min(z0, z1) - 0.3, Math.max(x0, x1) + 0.3, y + h, Math.max(z0, z1) + 0.3, c, { top: '#7a9c5d', st: 0 }); }
  car(x, z, a, y, c) {
    const s = Math.sin(a), k = Math.cos(a), L = 2.05, W = 0.86, P = (lx, ly, lz) => [x + lx * k + lz * s, y + ly, z - lx * s + lz * k];
    const bx = (x0, y0, z0, x1, y1, z1, q) => { const A = P(x0, y0, z1), B = P(x1, y0, z1), C = P(x1, y0, z0), D = P(x0, y0, z0), E = P(x0, y1, z1), F = P(x1, y1, z1), G = P(x1, y1, z0), H = P(x0, y1, z0); this.quad(A, B, F, E, q); this.quad(C, D, H, G, q); this.quad(B, C, G, F, q); this.quad(D, A, E, H, q); this.quad(E, F, G, H, q); };
    bx(-W, 0.28, -L, W, 0.85, L, c); bx(-W * 0.84, 0.85, -L * 0.62, W * 0.84, 1.36, L * 0.38, '#3a444c');
    return this;
  }

  /** Append another builder's content, rotated by `a` and moved. */
  append(g, x, y, z, a) {
    const c = Math.cos(a), s = Math.sin(a), base = this.count, p = g.p, n = g.n;
    for (let i = 0; i < p.length; i += 3) {
      const lx = p[i], lz = p[i + 2], nx = n[i], nz = n[i + 2];
      this.p.push(x + lx * c + lz * s, y + p[i + 1], z - lx * s + lz * c); this.n.push(nx * c + nz * s, n[i + 1], -nx * s + nz * c);
    }
    for (let i = 0; i < g.c.length; i++) this.c.push(g.c[i]);
    for (let i = 0; i < g.f.length; i++) this.f.push(g.f[i]);
    for (let i = 0; i < g.i.length; i++) this.i.push(g.i[i] + base);
    this.count += g.count;
    return this;
  }
  /** Turn into a renderable geometry. */
  build(into) {
    const g = into || new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(this.p), 3));
    const n = new Int8Array(this.n.length); for (let i = 0; i < n.length; i++) n[i] = Math.round(this.n[i] * 127);
    g.setAttribute('normal', new T.BufferAttribute(n, 3, true));
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(this.c), 3));
    g.setAttribute('aF', new T.BufferAttribute(new Float32Array(this.f), 4));
    g.setIndex(new T.BufferAttribute(this.count > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1));
    g.computeBoundingSphere();
    return g;
  }
}
