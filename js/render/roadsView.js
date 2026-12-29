// Road surfaces, junctions, bridges, lamps and signals.
import * as T from '../../vendor/three.bundle.min.js';
import { ROADS, BRIDGE_GAP } from '../sim/roads.js';
import { roadMaterial, cityMaterial } from './material.js';
import { Geo, S } from './geo.js';
import { clamp } from '../core/util.js';

const KEYS = ['lane', 'street', 'oneway', 'avenue', 'boulevard', 'ramp', 'highway'];
const TABLE = KEYS.map((k) => { const r = ROADS[k]; return new T.Vector4(r.hw - r.walk, r.lanes, r.lw, r.median); }).concat([new T.Vector4()]);
const CH = 256, KERB = 0.17;

class Ribbon {
  constructor() { this.p = []; this.n = []; this.a = []; this.b = []; this.i = []; this.c = 0; }
  v(x, y, z, nx, ny, nz, u, s, e, t, fa = 0, fb = 0) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.a.push(u, s, e, t); this.b.push(fa, fb); return this.c++; }
  /** Two triangles, wound to face the given normal. */
  q(a, b, c, d, n) {
    const p = this.p, ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2], ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az, vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    const s = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    if (s >= 0) this.i.push(a, b, c, a, c, d); else this.i.push(a, c, b, a, d, c);
  }
  t(a, b, c) { const p = this.p, ux = p[b * 3] - p[a * 3], uz = p[b * 3 + 2] - p[a * 3 + 2], vx = p[c * 3] - p[a * 3], vz = p[c * 3 + 2] - p[a * 3 + 2]; if (uz * vx - ux * vz >= 0) this.i.push(a, b, c); else this.i.push(a, c, b); }
  box(x, z, a, hw, hd, y0, y1, ty) {
    const c = Math.cos(a), s = Math.sin(a), P = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c], k = [P(-hw, hd), P(hw, hd), P(hw, -hd), P(-hw, -hd)];
    for (let i = 0; i < 4; i++) { const p = k[i], q = k[(i + 1) % 4], nx = (p[0] + q[0]) / 2 - x, nz = (p[1] + q[1]) / 2 - z, l = Math.hypot(nx, nz) || 1, n = [nx / l, 0, nz / l]; const v = this.v(p[0], y0, p[1], ...n, 0, 0, 0, ty); this.v(q[0], y0, q[1], ...n, 0, 0, 0, ty); this.v(q[0], y1, q[1], ...n, 0, 0, 0, ty); this.v(p[0], y1, p[1], ...n, 0, 0, 0, ty); this.q(v, v + 1, v + 2, v + 3, n); }
    const v = this.v(k[0][0], y1, k[0][1], 0, 1, 0, 0, 0, 0, ty); for (let i = 1; i < 4; i++) this.v(k[i][0], y1, k[i][1], 0, 1, 0, 0, 0, 0, ty); this.q(v, v + 1, v + 2, v + 3, [0, 1, 0]);
  }
}

export class RoadsView {
  constructor(scene, city) {
    this.city = city; this.net = city.net; this.group = new T.Group(); scene.add(this.group);
    this.mat = roadMaterial(TABLE); this.chunks = new Map(); this.home = new Map(); this.parts = new Map(); this.dirty = new Set();
    this.greens = [];                       // roadside trees
    this.offs = [
      this.net.on('change', (e) => { e.segs.forEach((id) => this._touch('s' + id)); e.nodes.forEach((id) => this._touch('n' + id)); }),
      this.net.on('split', (e) => this._drop('s' + e.old.id)), this.net.on('removed', (e) => { this._drop('s' + e.seg.id); for (const id of [e.seg.a, e.seg.b]) if (!this.net.nodes.has(id)) this._drop('n' + id); }),
      city.on('ground', () => {}),
    ];
    for (const id of this.net.segs.keys()) this._touch('s' + id); for (const id of this.net.nodes.keys()) this._touch('n' + id);
    this._signals();
    this.flush();
  }
  _touch(k) { this.stale ||= new Set(); this.stale.add(k); }
  _drop(k) { const c = this.home.get(k); if (c !== undefined) { this.dirty.add(c); this.chunks.get(c)?.keys.delete(k); this.home.delete(k); this.parts.delete(k); } this.stale?.delete(k); }

  flush() {
    if (this.stale?.size) {
      for (const k of this.stale) {
        const id = +k.slice(1), o = k[0] === 's' ? this.net.segs.get(id) : this.net.nodes.get(id);
        if (!o) { this._drop(k); continue; }
        const x = k[0] === 's' ? o.px[o.n >> 1] : o.x, z = k[0] === 's' ? o.pz[o.n >> 1] : o.z, c = Math.floor(x / CH) * 1000 + Math.floor(z / CH), was = this.home.get(k);
        if (was !== undefined && was !== c) { this.dirty.add(was); this.chunks.get(was)?.keys.delete(k); }
        this.home.set(k, c); this.dirty.add(c);
        let ch = this.chunks.get(c); if (!ch) this.chunks.set(c, (ch = { keys: new Set(), mesh: null })); ch.keys.add(k);
        this.parts.set(k, k[0] === 's' ? this._seg(o) : this._node(o));
      }
      this.stale.clear(); this.greensDirty = this.sigDirty = true;
    }
    for (const c of this.dirty) this._chunk(c);
    this.dirty.clear();
    if (this.greensDirty) { this.greensDirty = false; this._greens(); }
    if (this.sigDirty) { this.sigDirty = false; this._placeSignals(); }
  }
  _chunk(c) {
    const ch = this.chunks.get(c); if (!ch) return;
    if (ch.mesh) { this.group.remove(ch.mesh); ch.mesh.geometry.dispose(); ch.mesh = null; }
    let nv = 0, ni = 0; const l = []; for (const k of ch.keys) { const r = this.parts.get(k); if (r && r.c) { l.push(r); nv += r.c; ni += r.i.length; } }
    if (!nv) return;
    const p = new Float32Array(nv * 3), n = new Float32Array(nv * 3), a = new Float32Array(nv * 4), b = new Float32Array(nv * 2), ix = new Uint32Array(ni); let v = 0, q = 0;
    for (const r of l) { p.set(r.p, v * 3); n.set(r.n, v * 3); a.set(r.a, v * 4); b.set(r.b, v * 2); for (let i = 0; i < r.i.length; i++) ix[q++] = r.i[i] + v; v += r.c; }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('normal', new T.BufferAttribute(n, 3)); g.setAttribute('aA', new T.BufferAttribute(a, 4)); g.setAttribute('aB', new T.BufferAttribute(b, 2)); g.setIndex(new T.BufferAttribute(ix, 1)); g.computeBoundingSphere();
    ch.mesh = new T.Mesh(g, this.mat); ch.mesh.receiveShadow = true; ch.mesh.castShadow = true; this.group.add(ch.mesh);
  }

  _seg(s) {
    const R = new Ribbon(), W = ROADS[s.type], ty = KEYS.indexOf(s.type), net = this.net, A = net.nodes.get(s.a), B = net.nodes.get(s.b), P = {};
    const s0 = s.trimA, s1 = s.len - s.trimB, L = s1 - s0; if (L < 0.2) return R;
    const step = s.straight ? 8 : 4, n = Math.max(1, Math.ceil(L / step)), rows = [];
    const cross = (nd) => (!nd.smooth && nd.segs.length >= 3 && !W.fast ? 1 : 0), fa = cross(A), fb = cross(B), T0 = this.city.terrain;
    for (let i = 0; i <= n; i++) {
      const d = s0 + (L * i) / n; net.posAt(s, d, P); let tx = P.tx, tz = P.tz;
      if (i === 0 && s.miterA) [tx, tz] = s.miterA; if (i === n && s.miterB) [tx, tz] = s.miterB;
      rows.push({ x: P.x, y: P.y, z: P.z, rx: -tz, rz: tx, d, air: P.y - T0.baseAt(P.x, P.z) });
    }
    const half = W.hw - W.walk, deck = rows.some((r) => r.air > BRIDGE_GAP);
    // Strips across the road: [offset, height, offset, height, type, normal]
    const strip = (o0, h0, o1, h1, t, nn) => {
      let prev = -1;
      rows.forEach((r, i) => {
        const N = nn ? [r.rx * nn[0], nn[1], r.rz * nn[0]] : [0, 1, 0];
        const a = R.v(r.x + r.rx * o0, r.y + h0, r.z + r.rz * o0, ...N, o0, r.d - s0, s1 - r.d, t, fa, fb); R.v(r.x + r.rx * o1, r.y + h1, r.z + r.rz * o1, ...N, o1, r.d - s0, s1 - r.d, t, fa, fb);
        if (i) R.q(prev, prev + 1, a + 1, a, N); prev = a;
      });
    };
    if (W.median) {
      const m = W.median / 2 - 0.05; strip(-half, 0, -m, 0, ty); strip(m, 0, half, 0, ty);
      const t = W.trees ? 32 : 31; strip(-m, KERB, m, KERB, t); strip(-m, 0, -m, KERB, 31, [-1, 0]); strip(m, 0, m, KERB, 31, [1, 0]);
      for (const e of [rows[0], rows[rows.length - 1]]) { const N = e === rows[0] ? [e.rz, 0, -e.rx] : [-e.rz, 0, e.rx]; const a = R.v(e.x - e.rx * m, e.y, e.z - e.rz * m, ...N, 0, 0, 0, 31); R.v(e.x + e.rx * m, e.y, e.z + e.rz * m, ...N, 0, 0, 0, 31); R.v(e.x + e.rx * m, e.y + KERB, e.z + e.rz * m, ...N, 0, 0, 0, 31); R.v(e.x - e.rx * m, e.y + KERB, e.z - e.rz * m, ...N, 0, 0, 0, 31); R.q(a, a + 1, a + 2, a + 3, N); }
    } else strip(-half, 0, half, 0, ty);
    const top = W.walk ? KERB : 0;
    for (const k of [-1, 1]) {
      if (W.walk) { strip(k * half, KERB, k * W.hw, KERB, 30); strip(k * half, 0, k * half, KERB, 31, [-k, 0]); }
      if (deck) {
        strip(k * W.hw, -1.25, k * W.hw, top, 31, [k, 0]);
        strip(k * (W.hw + 0.02), top, k * (W.hw + 0.02), top + 0.95, 31, [k, 0]); strip(k * (W.hw - 0.26), top, k * (W.hw - 0.26), top + 0.95, 31, [-k, 0]); strip(k * (W.hw - 0.26), top + 0.95, k * (W.hw + 0.02), top + 0.95, 31);
      } else strip(k * W.hw, top, k * (W.hw + 0.9), -1.5, 33, [k * 0.86, 0.5]);
    }
    if (deck) {
      strip(-W.hw, -1.25, W.hw, -1.25, 31, [0, -1]);
      for (let d = 12; d < s.len - 6; d += 26) { net.posAt(s, d, P); const g = T0.baseAt(P.x, P.z), air = P.y - g; if (air < BRIDGE_GAP + 0.6) continue; let under = false; for (const id of net.hash.query(P.x - 2, P.z - 2, P.x + 2, P.z + 2)) { const o = net.segs.get(id); if (o !== s) { const q = net.nearestOnSeg(o, P.x, P.z); if (q.d < ROADS[o.type].hw + 1.4 && q.y < P.y - 2) under = true; } } if (under) continue; const a = Math.atan2(P.tx, P.tz), w = W.hw * 0.62; R.box(P.x, P.z, a, w, 0.75, P.y - 2.1, P.y - 1.2, 31); for (const k of [-1, 1]) R.box(P.x - P.tz * k * w * 0.7, P.z + P.tx * k * w * 0.7, a, 0.62, 0.62, g - 2, P.y - 2, 31); }
    }
    // Lamps
    if (ty) {
      const sp = W.fast ? 44 : 30; let i = 0;
      for (let d = s0 + sp / 2; d < s1; d += sp, i++) {
        net.posAt(s, d, P); const k = W.oneway && !W.fast ? 1 : i % 2 ? 1 : -1, off = (W.walk ? half + 0.45 : W.hw - 0.35) * k, rx = -P.tz, rz = P.tx, x = P.x + rx * off, z = P.z + rz * off, a = Math.atan2(rx, rz), H = W.fast ? 9 : W.hw > 9 ? 7.6 : 6, arm = Math.min(2.4, half * 0.5);
        R.box(x, z, a, 0.09, 0.09, P.y, P.y + H, 34); R.box(x - rx * k * arm * 0.5, z - rz * k * arm * 0.5, a, 0.05, arm / 2, P.y + H - 0.08, P.y + H, 34); R.box(x - rx * k * arm, z - rz * k * arm, a, 0.16, 0.42, P.y + H - 0.2, P.y + H - 0.06, 35);
      }
    }
    // Trees along wide roads
    s.greens = null;
    if (W.walk > 2.9 && !s.fixed) { s.greens = []; for (let d = s0 + 8; d < s1 - 6; d += W.trees ? 15 : 20) { net.posAt(s, d, P); if (P.y - T0.baseAt(P.x, P.z) > BRIDGE_GAP) continue; for (const k of W.trees ? [-1, 0, 1] : [-1, 1]) { const o = k * (W.hw - 0.9); s.greens.push(P.x - P.tz * o, P.y + 0.1, P.z + P.tx * o); } } }
    return R;
  }

  _node(n) {
    const R = new Ribbon(), net = this.net; if (!n.arms.length || n.smooth) return R;
    const arms = n.arms.map((a) => { const s = net.segs.get(a.seg), W = ROADS[s.type], p = net.posAt(s, a.atA ? s.trimA : s.len - s.trimB, {}), k = a.atA ? 1 : -1; const dx = p.tx * k, dz = p.tz * k; return { x: p.x, y: p.y, z: p.z, dx, dz, rx: -dz, rz: dx, hw: W.hw, in: W.hw - W.walk, walk: W.walk, ang: a.ang, type: s.type }; });
    const Y = arms.reduce((s, a) => s + a.y, 0) / arms.length, bridge = Y - this.city.terrain.baseAt(n.x, n.z) > BRIDGE_GAP, asphalt = arms.every((a) => a.type === 'lane') ? 33 : 20;
    const at = (a, o) => [a.x + a.rx * o, a.y, a.z + a.rz * o];
    const V3 = (p, h, N, t) => R.v(p[0], p[1] + h, p[2], ...N, 0, 0, 0, t), up = [0, 1, 0], ring = [];
    if (arms.length === 1) {
      if (n.gate) return R;
      // Rounded end.
      const a = arms[0], M = 12, out = [], inn = [];
      for (let i = 0; i <= M; i++) { const t = (i / M) * Math.PI, c = Math.cos(t), s = Math.sin(t); out.push([a.x + a.rx * a.hw * c - a.dx * a.hw * s, a.y, a.z + a.rz * a.hw * c - a.dz * a.hw * s]); inn.push([a.x + a.rx * a.in * c - a.dx * a.in * s, a.y, a.z + a.rz * a.in * c - a.dz * a.in * s]); }
      const c = V3([a.x, a.y, a.z], 0.005, up, a.type === 'lane' ? 33 : 20); let pr = -1; for (const p of inn) { const v = V3(p, 0.005, up, a.type === 'lane' ? 33 : 20); if (pr >= 0) R.t(c, pr, v); pr = v; }
      this._edge(R, inn, out, a.walk > 0, bridge, [a.x, a.z]); return R;
    }
    const c = [arms.reduce((s, a) => s + a.x, 0) / arms.length * 0.5 + n.x * 0.5, Y, arms.reduce((s, a) => s + a.z, 0) / arms.length * 0.5 + n.z * 0.5];
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i], b = arms[(i + 1) % arms.length];
      ring.push(at(a, -a.in), at(a, a.in));
      const curve = (oa, ob) => {
        const p = at(a, oa), q = at(b, -ob), den = a.dx * b.dz - a.dz * b.dx; let m = [(p[0] + q[0]) / 2, (p[2] + q[2]) / 2];
        if (Math.abs(den) > 0.1) { const t = ((q[0] - p[0]) * b.dz - (q[2] - p[2]) * b.dx) / den, u = ((q[0] - p[0]) * a.dz - (q[2] - p[2]) * a.dx) / den; if (t < 0.5 && u < 0.5) m = [p[0] + a.dx * t, p[2] + a.dz * t]; }
        const out = []; for (let k = 0; k <= 7; k++) { const t = k / 7, w = 1 - t; out.push([w * w * p[0] + 2 * w * t * m[0] + t * t * q[0], w * p[1] + t * q[1], w * w * p[2] + 2 * w * t * m[1] + t * t * q[2]]); }
        return out;
      };
      const inn = curve(a.in, b.in), out = curve(a.hw, b.hw);
      for (let k = 1; k < inn.length - 1; k++) ring.push(inn[k]);
      this._edge(R, inn, out, a.walk + b.walk > 0, bridge, [n.x, n.z]);
    }
    const cv = V3(c, 0.004, up, asphalt), first = R.c; for (const p of ring) V3(p, 0.004, up, asphalt);
    for (let k = 0; k < ring.length; k++) R.t(cv, first + k, first + ((k + 1) % ring.length));
    if (bridge) { const b2 = R.c, m = V3(c, -1.25, [0, -1, 0], 31); for (const p of ring) V3(p, -1.25, [0, -1, 0], 31); for (let k = 0; k < ring.length; k++) R.i.push(m, b2 + 1 + k, b2 + 1 + ((k + 1) % ring.length), m, b2 + 1 + ((k + 1) % ring.length), b2 + 1 + k); const g = this.city.terrain.baseAt(n.x, n.z); let under = false; for (const id of net.hash.query(n.x - 3, n.z - 3, n.x + 3, n.z + 3)) { const o = net.segs.get(id); if (o.a !== n.id && o.b !== n.id && net.nearestOnSeg(o, n.x, n.z).d < ROADS[o.type].hw + 2) under = true; } if (!under) R.box(n.x, n.z, arms[0].ang, 1, 1, g - 2, Y - 1.2, 31); }
    return R;
  }
  /** Pavement and embankment (or parapet) along a junction corner. */
  _edge(R, inn, out, walk, bridge, mid) {
    const h = walk ? KERB : 0; let p = null;
    for (let i = 0; i < inn.length; i++) {
      const a = inn[i], b = out[i], q = out[Math.min(out.length - 1, i + 1)], o = out[Math.max(0, i - 1)]; let nx = q[2] - o[2], nz = -(q[0] - o[0]); const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; if (nx * (b[0] - mid[0]) + nz * (b[2] - mid[1]) < 0) { nx = -nx; nz = -nz; }
      const N = [nx, 0, nz], M = [-nx, 0, -nz], D = [nx * 0.86, 0.5, nz * 0.86], c = R.c;
      R.v(a[0], a[1] + h, a[2], 0, 1, 0, 0, 0, 0, 30); R.v(b[0], b[1] + h, b[2], 0, 1, 0, 0, 0, 0, 30);
      R.v(a[0], a[1], a[2], ...M, 0, 0, 0, 31); R.v(a[0], a[1] + h, a[2], ...M, 0, 0, 0, 31);
      if (bridge) { R.v(b[0], b[1] - 1.25, b[2], ...N, 0, 0, 0, 31); R.v(b[0], b[1] + h + 0.95, b[2], ...N, 0, 0, 0, 31); R.v(b[0] - nx * 0.28, b[1] + h, b[2] - nz * 0.28, ...M, 0, 0, 0, 31); R.v(b[0] - nx * 0.28, b[1] + h + 0.95, b[2] - nz * 0.28, ...M, 0, 0, 0, 31); }
      else { R.v(b[0], b[1] + h, b[2], ...D, 0, 0, 0, 33); R.v(b[0] + nx * 0.9, b[1] - 1.5, b[2] + nz * 0.9, ...D, 0, 0, 0, 33); }
      if (p !== null) {
        if (walk) { R.q(p, p + 1, c + 1, c, [0, 1, 0]); R.q(p + 2, p + 3, c + 3, c + 2, M); }
        R.q(p + 4, p + 5, c + 5, c + 4, bridge ? N : D); if (bridge) { R.q(p + 6, p + 7, c + 7, c + 6, M); R.q(p + 7, p + 5, c + 5, c + 7, [0, 1, 0]); }
      }
      p = c;
    }
  }

  _greens() {
    const l = []; for (const s of this.net.segs.values()) if (s.greens) for (let i = 0; i < s.greens.length; i += 3) l.push(s.greens[i], s.greens[i + 1], s.greens[i + 2]);
    if (this.green) { this.group.remove(this.green); this.green.dispose(); this.green = null; } if (!l.length) return;
    if (!this.greenGeo) { const g = new Geo(); g.tube(0, 0, 0.13, 0.1, 0, 2.2, 4, '#6d5642', { cap: false }); g.blob(0, 3.6, 0, 1.6, 1.7, '#769e52', S.leaf, 0.3); this.greenGeo = g.build(); this.greenMat = cityMaterial(); }
    const im = this.green = new T.InstancedMesh(this.greenGeo, this.greenMat, l.length / 3), m = new T.Matrix4(); for (let i = 0; i < l.length / 3; i++) { const s = 0.85 + ((i * 31) % 17) / 50; im.setMatrixAt(i, m.makeRotationY(i * 1.7).scale(new T.Vector3(s, s, s)).setPosition(l[i * 3], l[i * 3 + 1], l[i * 3 + 2])); }
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); this.group.add(im);
  }

  // ---- Signals -----------------------------------------------------------------
  _signals() {
    const g = new Geo(); g.box(-0.08, 0, -0.08, 0.08, 4.6, 0.08, '#2a3534'); g.box(-0.24, 3.3, -0.2, 0.24, 4.7, 0.2, '#1e2726'); this.sigGeo = g.build();
    const h = new Geo(); h.box(-0.17, -0.17, 0, 0.17, 0.17, 0.1, '#ffffff', { st: S.lamp, sideSt: S.lamp }); this.bulbGeo = h.build(); this.sigMat = cityMaterial(); this.bulbMat = new T.MeshBasicMaterial({ toneMapped: false });
  }
  _placeSignals() {
    if (this.sigMesh) { this.group.remove(this.sigMesh, this.bulbs); this.sigMesh.dispose(); this.bulbs.dispose(); this.sigMesh = null; }
    const l = []; for (const [id, g] of this.city.traffic.sig) { if (!g.lights) continue; const n = this.net.nodes.get(id); for (const a of n.arms) { const s = this.net.segs.get(a.seg), W = ROADS[s.type]; if (W.oneway && a.atA) continue; const p = this.net.posAt(s, a.atA ? s.trimA : s.len - s.trimB, {}), k = a.atA ? 1 : -1, dx = p.tx * k, dz = p.tz * k, o = -(W.hw - Math.max(0.5, W.walk - 0.4)); l.push({ id, seg: a.seg, x: p.x - dz * o + dx * 1.2, y: p.y + (W.walk ? KERB : 0), z: p.z + dx * o + dz * 1.2, a: Math.atan2(dx, dz) }); } }
    this.sigs = l; if (!l.length) return;
    const m = new T.Matrix4(), c = new T.Color(1, 1, 1); this.sigMesh = new T.InstancedMesh(this.sigGeo, this.sigMat, l.length); this.sigMesh.castShadow = true; this.bulbs = new T.InstancedMesh(this.bulbGeo, this.bulbMat, l.length);
    l.forEach((q, i) => { this.sigMesh.setMatrixAt(i, m.makeRotationY(q.a).setPosition(q.x, q.y, q.z)); this.bulbs.setColorAt(i, c); }); this.group.add(this.sigMesh, this.bulbs); this._sigState();
    this.sigMesh.computeBoundingSphere(); this.bulbs.computeBoundingSphere();
  }
  _sigState() {
    if (!this.sigMesh) return; const m = new T.Matrix4(), c = new T.Color();
    this.sigs.forEach((q, i) => { const g = this.city.traffic.sig.get(q.id), on = g && g.phases[g.cur]?.includes(q.seg), k = on ? (g.red > 0 ? 1 : 2) : 0; this.bulbs.setMatrixAt(i, m.makeRotationY(q.a).setPosition(q.x + Math.sin(q.a) * 0.2, q.y + 4.42 - k * 0.42, q.z + Math.cos(q.a) * 0.2)); this.bulbs.setColorAt(i, c.set(k === 2 ? '#4dff9a' : k === 1 ? '#ffc23d' : '#ff4a3a')); });
    this.bulbs.instanceMatrix.needsUpdate = true; this.bulbs.instanceColor.needsUpdate = true;
  }
  tick(dt) { if (this.stale?.size || this.dirty.size || this.sigDirty) this.flush(); this._st = (this._st || 0) + dt; if (this._st > 0.25) { this._st = 0; this._sigState(); } }
  dispose() { this.offs.forEach((f) => f()); this.group.removeFromParent(); for (const c of this.chunks.values()) c.mesh?.geometry.dispose(); }
}
export { TABLE as ROAD_TABLE };
