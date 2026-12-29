// Vehicles and people.
import * as T from '../../vendor/three.bundle.min.js';
import { Geo, S } from './geo.js';
import { cityMaterial } from './material.js';
import { ROADS } from '../sim/roads.js';

const PAINT = ['#d9d9d4', '#c9ccca', '#2f363c', '#4c555c', '#8f2f2b', '#2d5678', '#6f7f86', '#b3a990', '#c98a35', '#55695a', '#7f3f4c', '#e7e2d3'].map((c) => new T.Color(c));
const WHITE = '#ffffff', GLASS = '#26323a';
const lights = (g, w, L, y) => { for (const s of [-1, 1]) { g.box(s * w * 0.66 - 0.2, y, L - 0.03, s * w * 0.66 + 0.2, y + 0.22, L + 0.05, '#fff2cf', { st: S.lamp }); g.box(s * w * 0.7 - 0.18, y + 0.05, -L - 0.05, s * w * 0.7 + 0.18, y + 0.25, -L + 0.03, '#d8231a', { sideSt: S.tail, st: S.tail, side: '#d8231a' }); } };
const wheels = (g, w, zs, r = 0.36) => { for (const z of zs) for (const s of [-1, 1]) g.box(s * w - 0.13, 0, z - r, s * w + 0.13, r * 2, z + r, '#1c1f21'); };
const MODEL = {
  car(g) { g.box(-0.9, 0.3, -2.15, 0.9, 0.86, 2.15, WHITE); g.box(-0.8, 0.86, -1.5, 0.8, 1.02, 0.95, WHITE, { skip: 't' }); g.box(-0.76, 0.86, -1.35, 0.76, 1.38, 0.8, GLASS, { top: WHITE }); wheels(g, 0.8, [-1.35, 1.35]); lights(g, 0.9, 2.15, 0.5); },
  van(g) { g.box(-0.98, 0.35, -2.6, 0.98, 2.05, 1.4, WHITE); g.box(-0.98, 0.35, 1.4, 0.98, 1.15, 2.6, WHITE); g.quad([-0.9, 1.15, 2.3], [0.9, 1.15, 2.3], [0.9, 2.0, 1.42], [-0.9, 2.0, 1.42], GLASS); wheels(g, 0.88, [-1.6, 1.7], 0.4); lights(g, 0.95, 2.6, 0.6); },
  lorry(g) { g.box(-1.2, 0.8, -4.2, 1.2, 3.7, 1.9, WHITE); g.box(-1.15, 0.5, 2.1, 1.15, 2.9, 4.2, '#c9ccca'); g.quad([-1.05, 1.6, 4.24], [1.05, 1.6, 4.24], [1.05, 2.6, 4.24], [-1.05, 2.6, 4.24], GLASS); g.box(-0.6, 0.5, -4, 0.6, 0.8, 4, '#2c3032'); wheels(g, 1.05, [-3.2, -2, 3], 0.5); lights(g, 1.15, 4.2, 0.8); },
  bus(g) { g.box(-1.3, 0.4, -5.4, 1.3, 1.4, 5.4, WHITE); g.box(-1.28, 1.4, -5.35, 1.28, 2.6, 5.38, GLASS, { st: S.lamp + 0, top: WHITE, sideSt: 0 }); g.box(-1.3, 2.6, -5.4, 1.3, 3.05, 5.4, WHITE); for (let i = -4; i <= 4; i += 2) g.box(-1.31, 1.4, i - 0.12, 1.31, 2.6, i + 0.12, WHITE, { skip: 'fbt' }); wheels(g, 1.18, [-3.4, 3.4], 0.5); lights(g, 1.25, 5.4, 0.7); },
  bin(g) { g.box(-1.2, 0.8, -3.9, 1.2, 3.4, 1.8, '#4f8a5a'); g.box(-1.2, 1.2, -4.3, 1.2, 2.9, -3.9, '#3b6a45'); g.box(-1.15, 0.5, 2, 1.15, 2.9, 3.9, '#e6e2d4'); g.quad([-1.05, 1.6, 3.94], [1.05, 1.6, 3.94], [1.05, 2.6, 3.94], [-1.05, 2.6, 3.94], GLASS); wheels(g, 1.05, [-2.8, -1.7, 2.9], 0.5); lights(g, 1.15, 3.9, 0.8); g.box(-0.4, 2.9, 2.6, 0.4, 3.15, 2.9, '#ffb02e', { st: S.beacon, top: '#ffb02e', ts: S.beacon }); },
  fire(g) { g.box(-1.2, 0.6, -4.1, 1.2, 3, 1.7, '#c4302a'); g.box(-1.2, 1.2, -4.12, 1.2, 1.5, 1.72, '#efe9da', { skip: 't' }); g.box(-1.15, 0.5, 1.7, 1.15, 2.9, 4.1, '#c4302a'); g.quad([-1.05, 1.6, 4.14], [1.05, 1.6, 4.14], [1.05, 2.6, 4.14], [-1.05, 2.6, 4.14], GLASS); g.box(-0.35, 3, -3.8, 0.35, 3.3, 2.4, '#c9ccca'); wheels(g, 1.05, [-2.8, 2.9], 0.5); g.box(-0.9, 2.9, 3, 0.9, 3.2, 3.4, '#4f8fff', { st: S.beacon, top: '#4f8fff', ts: S.beacon }); lights(g, 1.15, 4.1, 0.8); },
  police(g) { MODEL.car(g); g.box(-0.92, 0.5, -0.9, 0.92, 0.8, 0.9, '#2f5a80', { skip: 'tfb' }); g.box(-0.6, 1.38, -0.4, 0.6, 1.55, -0.1, '#4f8fff', { st: S.beacon, top: '#4f8fff', ts: S.beacon }); },
  ambulance(g) { MODEL.van(g); g.box(-1, 1, -2.4, 1, 1.3, 1.2, '#d23f3a', { skip: 'tfb' }); g.box(-0.6, 2.05, 0.7, 0.6, 2.25, 1, '#4f8fff', { st: S.beacon, top: '#4f8fff', ts: S.beacon }); },
};
const CAP = { car: 900, van: 160, lorry: 260, bus: 120, bin: 80, fire: 40, police: 40, ambulance: 40 };

export class Actors {
  constructor(scene, city, stage) {
    this.city = city; this.stage = stage; this.group = new T.Group(); scene.add(this.group); this.mat = cityMaterial({ roughness: 0.5 }); this.mesh = {};
    for (const k in MODEL) { const g = new Geo(); MODEL[k](g); const m = this.mesh[k] = new T.InstancedMesh(g.build(), this.mat, CAP[k]); m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.setColorAt(0, PAINT[0]); m.instanceColor.setUsage(T.DynamicDrawUsage); m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; m.count = 0; this.group.add(m); }
    this._people();
    this.p = {}; this.m = new T.Matrix4(); this.e = new T.Euler(0, 0, 0, 'YXZ'); this.q = new T.Quaternion(); this.v = new T.Vector3(); this.one = new T.Vector3(1, 1, 1); this.col = new T.Color();
  }
  _people() {
    const g = new Geo(); g.box(-0.22, 0, -0.14, 0.22, 0.8, 0.14, '#3a4148', { skip: 't' }); g.box(-0.28, 0.75, -0.18, 0.28, 1.45, 0.18, WHITE); g.blob(0, 1.68, 0, 0.17, 0.2, '#c99b7a', 0);
    const N = this.pn = 420, m = this.people = new T.InstancedMesh(g.build(), cityMaterial(), N); m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.castShadow = true; this.group.add(m); this.walk = [];
    const cs = ['#c9563f', '#3f7f98', '#d9a441', '#5f8f4f', '#e8e2d2', '#6f5f9a', '#4d565c', '#c77f94']; for (let i = 0; i < N; i++) m.setColorAt(i, new T.Color(cs[i % 8]));
  }
  update(dt, running) {
    const n = {}, T_ = this.city.traffic, now = performance.now() / 1000; for (const k in this.mesh) n[k] = 0;
    const c = this.stage.cam, far = c.dist > 900;
    for (const v of T_.list) {
      const m = this.mesh[v.type], i = n[v.type]; if (i >= CAP[v.type]) continue; const p = T_.pose(v, this.p); if (!p) continue;
      // Ease between simulation steps so slow frames do not stutter.
      if (v.rx === undefined || Math.abs(v.rx - p.x) + Math.abs(v.rz - p.z) > 14) { v.rx = p.x; v.rz = p.z; v.ry = p.y; v.ra = Math.atan2(p.hx, p.hz); }
      const k = 1 - Math.exp(-dt * 16); v.rx += (p.x - v.rx) * k; v.rz += (p.z - v.rz) * k; v.ry += (p.y - v.ry) * k; let da = Math.atan2(p.hx, p.hz) - v.ra; while (da > Math.PI) da -= 6.28319; while (da < -Math.PI) da += 6.28319; v.ra += da * k;
      this.e.set(-p.pitch, v.ra, 0); this.q.setFromEuler(this.e); const s = far ? 1.35 : 1.06; this.v.set(v.rx, v.ry + 0.02, v.rz); this.one.set(s, s, s); m.setMatrixAt(i, this.m.compose(this.v, this.q, this.one));
      if (v.type === 'bus') m.setColorAt(i, this.col.set(v.tint)); else if (v.type === 'car' || v.type === 'van' || v.type === 'lorry') m.setColorAt(i, PAINT[Math.floor(v.tint * PAINT.length) % PAINT.length]); else m.setColorAt(i, this.col.setRGB(1, 1, 1));
      n[v.type]++;
    }
    for (const k in this.mesh) { const m = this.mesh[k]; m.count = n[k]; m.visible = n[k] > 0; if (n[k]) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n[k] * 16); m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } }
    this._walkers(dt, running, now);
  }
  /** Foot traffic near the camera; purely for looks. */
  _walkers(dt, running, now) {
    const cam = this.stage.cam, show = cam.dist < 420 && this.city.pop > 10, W = this.walk, net = this.city.net; if (!show) { this.people.count = 0; W.length = 0; return; }
    const R = Math.min(260, 70 + cam.dist * 0.6), want = Math.min(this.pn, Math.round(20 + this.city.pop * 0.12) * (this.city.hour > 6 && this.city.hour < 22 ? 1 : 0.25));
    for (let k = 0; k < 6 && W.length < want; k++) {
      const near = net.hash.query(cam.x - R, cam.z - R, cam.x + R, cam.z + R); if (!near.length) break;
      const s = net.segs.get(near[Math.floor(Math.random() * near.length)]); if (!ROADS[s.type].walk) continue; const mid = this.city.cells.bySeg.get(s.id); if (!mid || !mid.some((c) => c.bld)) continue;
      W.push({ seg: s.id, side: Math.random() < 0.5 ? 1 : -1, s: Math.random() * s.len, dir: Math.random() < 0.5 ? 1 : -1, v: 1 + Math.random() * 0.7, o: Math.random() * 1.2, ph: Math.random() * 6 });
    }
    let n = 0;
    for (let i = W.length - 1; i >= 0; i--) {
      const w = W[i], s = net.segs.get(w.seg); if (!s || W.length > want + 5) { W.splice(i, 1); continue; } const T1 = ROADS[s.type]; if (running) w.s += w.dir * w.v * dt;
      const lo = s.trimA + 0.6, hi = s.len - s.trimB - 0.6;
      if (w.s < lo || w.s > hi) { // turn the corner onto the next pavement, or turn back
        const node = net.nodes.get(w.s < lo ? s.a : s.b), opts = node.segs.filter((q) => q !== s.id && ROADS[net.segs.get(q).type].walk); if (opts.length && node.smooth) { const q = net.segs.get(opts[0]), atA = q.a === node.id, same = (w.s < lo) !== atA; w.seg = q.id; w.s = atA ? q.trimA + 0.7 : q.len - q.trimB - 0.7; if (!same) w.side = -w.side; w.dir = atA ? 1 : -1; continue; } w.dir = -w.dir; w.s = Math.max(lo, Math.min(hi, w.s)); if (Math.random() < 0.3) { W.splice(i, 1); continue; }
      }
      const p = net.posAt(s, w.s, this.p); if (Math.abs(p.x - cam.x) + Math.abs(p.z - cam.z) > R * 1.9) { W.splice(i, 1); continue; }
      const off = (T1.hw - T1.walk + 0.6 + w.o) * w.side; this.e.set(0, Math.atan2(p.tx * w.dir, p.tz * w.dir), 0); this.q.setFromEuler(this.e); this.v.set(p.x - p.tz * off, p.y + 0.17 + (running ? Math.abs(Math.sin(now * 6 + w.ph)) * 0.06 : 0), p.z + p.tx * off); this.one.set(1.1, 1.1, 1.1); if (n < this.pn) this.people.setMatrixAt(n++, this.m.compose(this.v, this.q, this.one));
    }
    this.people.count = n; this.people.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.group.removeFromParent(); for (const k in this.mesh) { this.mesh[k].geometry.dispose(); this.mesh[k].dispose(); } this.people.geometry.dispose(); this.people.dispose(); }
}
