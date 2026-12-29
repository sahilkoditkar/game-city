// Buildings are merged into map chunks; ones under construction rise on their own.
import * as T from '../../vendor/three.bundle.min.js';
import { Geo } from './geo.js';
import { construct, spinner } from './gen.js';
import { cityMaterial, U } from './material.js';
import { HALF, SIZE } from '../sim/terrain.js';

const CH = 128, AO = 1024;

export class BuildingsView {
  constructor(scene, city, fx) {
    this.city = city; this.fx = fx; this.group = new T.Group(); scene.add(this.group);
    this.mat = cityMaterial(); this.chunks = new Map(); this.info = new Map(); this.sites = new Map(); this.dirty = new Set();
    this.spinGeo = { rotor: spinner('rotor').build(), wheel: spinner('wheel').build() }; this.spins = [];
    this._aoInit();
    this.offs = [
      city.on('building+', (b) => this._add(b)), city.on('building-', (b) => this._del(b)), city.on('building!', (b) => this._done(b)),
      city.on('building~', (b) => { this._del(b, true); this._add(b); }),
    ];
    for (const b of city.buildings.values()) this._add(b, true);
    this.flush(999);
    for (const b of city.buildings.values()) this._aoStamp(b); U.uAO.value.needsUpdate = true;
  }
  _key(b) { return Math.floor(b.x / CH) * 1000 + Math.floor(b.z / CH); }
  _make(b) { const o = construct(b); b.height = o.h; this.info.set(b.id, { emit: o.emit, spin: o.spin }); return o; }
  _add(b, quiet) {
    if (b.built >= 1) { this._place(b); this._extras(b); }
    else {
      const o = this._make(b), m = new T.Mesh(o.g.build(), this.mat); m.position.set(b.x, b.y, b.z); m.rotation.y = b.angle; m.scale.y = 0.02; m.castShadow = m.receiveShadow = true;
      const w = b.hw, d = b.hd, h = Math.min(o.h, 60), pts = []; for (let y = 0; y <= h; y += 3) pts.push(-w, y, -d, w, y, -d, w, y, -d, w, y, d, w, y, d, -w, y, d, -w, y, d, -w, y, -d); for (let k = 0; k < 4; k++) for (let i = 0; i <= (k % 2 ? b.d : b.w); i++) { const f = i / (k % 2 ? b.d : b.w) * 2 - 1, x = k === 0 || k === 2 ? f * w : k === 1 ? w : -w, z = k === 1 || k === 3 ? f * d : k === 0 ? -d : d; pts.push(x, 0, z, x, h, z); }
      const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.BufferAttribute(new Float32Array(pts), 3)); const l = new T.LineSegments(lg, this.scaf ||= new T.LineBasicMaterial({ color: 0xd98a3a, transparent: true, opacity: 0.75 })); l.position.copy(m.position); l.rotation.y = b.angle;
      this.group.add(m, l); this.sites.set(b.id, { b, m, l, from: b.rebuild ? 0.35 : 0 });
      if (!quiet && !b.rebuild) this.fx?.dust(b.x, b.y, b.z, Math.max(b.hw, b.hd));
    }
    if (!quiet) { this._aoStamp(b); this.aoDirty = true; }
  }
  _place(b) { const k = this._key(b); let c = this.chunks.get(k); if (!c) this.chunks.set(k, (c = { ids: new Set(), mesh: null })); c.ids.add(b.id); this.dirty.add(k); }
  _extras(b) {
    if (!this.info.has(b.id)) this._make(b); const i = this.info.get(b.id), c = Math.cos(b.angle), s = Math.sin(b.angle), W = (x, z) => [b.x + x * c + z * s, b.z - x * s + z * c];
    if (i.emit.length) this.fx?.addSmoke(b.id, i.emit.map(([x, y, z, k]) => { const [X, Z] = W(x, z); return [X, b.y + y, Z, k]; }));
    for (const [kind, x, y, z] of i.spin) { const m = new T.Mesh(this.spinGeo[kind], this.mat), [X, Z] = W(x, z); m.position.set(X, b.y + y, Z); m.rotation.order = 'YXZ'; m.rotation.y = b.angle; m.castShadow = true; m.userData = { id: b.id, kind }; this.group.add(m); this.spins.push(m); }
  }
  _done(b) { const s = this.sites.get(b.id); if (s) { this._endSite(s); this.sites.delete(b.id); } b.rebuild = false; this._place(b); this._extras(b); }
  _endSite(s) { this.group.remove(s.m, s.l); s.m.geometry.dispose(); s.l.geometry.dispose(); }
  _del(b, keep) {
    const s = this.sites.get(b.id); if (s) { this._endSite(s); this.sites.delete(b.id); }
    const k = this._key(b), c = this.chunks.get(k); if (c?.ids.delete(b.id)) this.dirty.add(k);
    this.fx?.dropSmoke(b.id); this.spins = this.spins.filter((m) => { if (m.userData.id === b.id) { this.group.remove(m); return false; } return true; });
    this.info.delete(b.id);
    if (!keep) { this._aoErase(b); this.aoDirty = true; this.fx?.dust(b.x, b.y, b.z, Math.max(b.hw, b.hd)); }
  }
  flush(max = 3) {
    for (const k of this.dirty) {
      if (max-- <= 0) break; this.dirty.delete(k);
      const c = this.chunks.get(k); if (c.mesh) { this.group.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh = null; }
      if (!c.ids.size) continue;
      const g = new Geo(); for (const id of c.ids) { const b = this.city.buildings.get(id); if (!b) { c.ids.delete(id); continue; } const o = construct(b); b.height = o.h; g.append(o.g, b.x, b.y, b.z, b.angle); }
      if (!g.count) continue; c.mesh = new T.Mesh(g.build(), this.mat); c.mesh.castShadow = c.mesh.receiveShadow = true; this.group.add(c.mesh);
    }
  }

  // Soft ground shading under buildings.
  _aoInit() { const c = this.aoC = document.createElement('canvas'); c.width = c.height = AO; const x = this.aoX = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, AO, AO); const t = new T.CanvasTexture(c); t.flipY = false; t.colorSpace = T.NoColorSpace; t.minFilter = T.LinearFilter; t.generateMipmaps = false; U.uAO.value?.dispose(); U.uAO.value = t; }
  _aoStamp(b) {
    const x = this.aoX, k = AO / SIZE; x.save(); x.translate((b.x + HALF) * k, (b.z + HALF) * k); x.rotate(-b.angle);
    const tall = Math.min(1, 0.45 + (b.height || 8) / 60); x.shadowColor = `rgba(255,255,255,${tall})`; x.shadowBlur = 5; x.fillStyle = `rgba(255,255,255,${0.5 * tall})`; x.fillRect(-b.hw * k * 0.9, -b.hd * k * 0.9, b.hw * k * 1.8, b.hd * k * 1.8); x.restore();
  }
  _aoErase(b) {
    const x = this.aoX, k = AO / SIZE, r = Math.hypot(b.hw, b.hd) + 8, X = b.x + HALF, Z = b.z + HALF; x.save(); x.beginPath(); x.rect((X - r) * k, (Z - r) * k, 2 * r * k, 2 * r * k); x.clip(); x.fillStyle = '#000'; x.fillRect((X - r) * k, (Z - r) * k, 2 * r * k, 2 * r * k);
    for (const id of this.city.bhash.query(b.x - r - 10, b.z - r - 10, b.x + r + 10, b.z + r + 10)) if (id !== b.id) this._aoStamp(this.city.buildings.get(id)); x.restore();
  }

  tick(dt, time, running) {
    for (const s of this.sites.values()) { const t = Math.min(1, s.b.built), e = s.from + (1 - s.from) * (1 - (1 - t) ** 2); s.m.scale.y = Math.max(0.02, e); s.l.visible = t < 0.96; }
    if (running) for (const m of this.spins) { if (m.userData.kind === 'rotor') m.rotation.z += dt * 1.5; else m.rotation.z += dt * 0.09; }
    this.flush(2);
    if (this.aoDirty && (this._at = (this._at || 0) + 1) > 20) { this._at = 0; this.aoDirty = false; U.uAO.value.needsUpdate = true; }
  }
  /** Which building does this ray hit first? */
  pick(o, d, maxT = 1e9) {
    let best = null, bt = maxT;
    for (const b of this.city.buildings.values()) {
      const c = Math.cos(b.angle), s = Math.sin(b.angle), dx = o.x - b.x, dz = o.z - b.z, ox = dx * c - dz * s, oz = dx * s + dz * c, vx = d.x * c - d.z * s, vz = d.x * s + d.z * c, h = b.height || 8;
      let t0 = 0, t1 = bt; const ax = (lo, hi, p, v) => { if (Math.abs(v) < 1e-9) return p >= lo && p <= hi; let a = (lo - p) / v, q = (hi - p) / v; if (a > q) [a, q] = [q, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, q); return t0 <= t1; };
      if (ax(-b.hw, b.hw, ox, vx) && ax(-b.hd, b.hd, oz, vz) && ax(-1, h * 0.92, o.y - b.y, d.y) && t0 < bt) { bt = t0; best = b; }
    }
    return best && { b: best, t: bt };
  }
  dispose() { this.offs.forEach((f) => f()); this.group.removeFromParent(); for (const c of this.chunks.values()) c.mesh?.geometry.dispose(); for (const s of this.sites.values()) this._endSite(s); }
}
