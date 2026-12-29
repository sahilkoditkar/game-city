// Previews and highlights for the player's tools.
import * as T from '../../vendor/three.bundle.min.js';
import { ZONES } from '../sim/cells.js';
import { ROADS } from '../sim/roads.js';
import { sample } from './gen.js';

const GOOD = new T.Color('#eaf6ff'), BAD = new T.Color('#ff5a45'), WARN = new T.Color('#ffc23d');

export class Ghost {
  constructor(scene) {
    this.group = new T.Group(); scene.add(this.group); const flat = (o) => new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, ...o });
    this.roadMat = flat({ opacity: 0.62 }); this.road = new T.Mesh(new T.BufferGeometry(), this.roadMat); this.road.frustumCulled = false; this.road.renderOrder = 5;
    this.edge = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ transparent: true, opacity: 0.9, depthTest: false, toneMapped: false })); this.edge.frustumCulled = false; this.edge.renderOrder = 6;
    this.dotGeo = new T.RingGeometry(0.72, 1, 28).rotateX(-Math.PI / 2); this.dots = []; for (let i = 0; i < 14; i++) { const m = new T.Mesh(this.dotGeo, flat({ opacity: 0.95, depthTest: false })); m.renderOrder = 7; m.visible = false; this.dots.push(m); this.group.add(m); }
    this.ring = new T.Mesh(new T.RingGeometry(0.965, 1, 72).rotateX(-Math.PI / 2), flat({ opacity: 0.9, depthTest: false })); this.ring.renderOrder = 7; this.ring.visible = false; this.disc = new T.Mesh(new T.CircleGeometry(1, 56).rotateX(-Math.PI / 2), flat({ opacity: 0.16, depthTest: false })); this.disc.renderOrder = 6; this.disc.visible = false;
    this.bmat = new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.78 }); this.b = new T.Mesh(new T.BufferGeometry(), this.bmat); this.b.visible = false; this.b.frustumCulled = false;
    this.pad = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), flat({ opacity: 0.45 })); this.pad.visible = false; this.pad.renderOrder = 4;
    this.boxes = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), flat({ opacity: 0.42, side: T.FrontSide }), 80); this.boxes.count = 0; this.boxes.frustumCulled = false; this.boxes.renderOrder = 6;
    this.cellMat = flat({ opacity: 0.72, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); this.cells = new T.Mesh(new T.BufferGeometry(), this.cellMat); this.cells.frustumCulled = false; this.cells.renderOrder = 3; this.cells.visible = false;
    this.group.add(this.road, this.edge, this.ring, this.disc, this.b, this.pad, this.boxes, this.cells); this.m = new T.Matrix4(); this.clear();
  }
  bind(city) { this.city = city; this.cellVer = -1; this.clear(); }
  clear() { this.road.visible = this.edge.visible = this.b.visible = this.pad.visible = this.ring.visible = this.disc.visible = false; this.dots.forEach((d) => { d.visible = false; }); this.boxes.count = 0; this.dn = 0; }

  /** Ribbon along points [x, y, z]. */
  ribbon(list, state) {
    const p = [], ix = [], e = []; let base = 0;
    for (const { pts, hw } of list) {
      pts.forEach((q, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[2] - a[2]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; const y = q[1] + 0.55; p.push(q[0] - dz * hw, y, q[2] + dx * hw, q[0] + dz * hw, y, q[2] - dx * hw); if (i) { const k = base + i * 2; ix.push(k - 2, k - 1, k, k - 1, k + 1, k); for (const s of [0, 1]) e.push(p[(k - 2 + s) * 3], p[(k - 2 + s) * 3 + 1], p[(k - 2 + s) * 3 + 2], p[(k + s) * 3], p[(k + s) * 3 + 1], p[(k + s) * 3 + 2]); } }); base += pts.length * 2;
    }
    this._set(this.road, p, ix); this._set(this.edge, e); const c = state === 'bad' ? BAD : state === 'warn' ? WARN : GOOD; this.roadMat.color.copy(c); this.edge.material.color.copy(c); this.road.visible = this.edge.visible = p.length > 0;
  }
  _set(m, p, ix) { m.geometry.dispose(); const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(p), 3)); if (ix) g.setIndex(ix); m.geometry = g; }
  dot(x, y, z, r = 3, c = GOOD) { const d = this.dots[this.dn++]; if (!d) return; d.visible = true; d.position.set(x, y + 0.8, z); d.scale.setScalar(r); d.material.color.set(c); }
  circle(x, y, z, r, c = '#eaf6ff', fill = true) { this.ring.visible = true; this.ring.position.set(x, y + 0.8, z); this.ring.scale.setScalar(r); this.ring.material.color.set(c); this.disc.visible = fill; this.disc.position.copy(this.ring.position); this.disc.scale.setScalar(r); this.disc.material.color.set(c); }
  building(p) {
    const o = sample(p.key, p.def); if (this._k !== p.key) { this._k = p.key; this.b.geometry.dispose(); this.b.geometry = o.g.build(); }
    this.b.visible = true; this.b.position.set(p.x, p.y, p.z); this.b.rotation.y = p.angle; this.bmat.color.set(p.ok ? '#ffffff' : '#ff8a78'); this.bmat.emissive.set(p.ok ? '#0b2a1c' : '#6a1206');
    this.pad.visible = true; this.pad.position.set(p.x, p.y + 0.4, p.z); this.pad.rotation.y = p.angle; this.pad.scale.set(p.hw * 2, 1, p.hd * 2); this.pad.material.color.set(p.ok ? '#8fe0b0' : '#ff5a45');
  }
  /** Tint a set of buildings. */
  mark(list, color = '#ff5a45') { let i = 0; const q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), v = new T.Vector3(), s = new T.Vector3(); for (const b of list) { if (!b || i >= 80) continue; const h = (b.height || 8) + 0.6; v.set(b.x, b.y + h / 2, b.z); s.set(b.hw * 2 + 0.6, h, b.hd * 2 + 0.6); this.boxes.setMatrixAt(i++, this.m.compose(v, q.setFromAxisAngle(up, b.angle), s)); } this.boxes.count = i; this.boxes.instanceMatrix.needsUpdate = true; this.boxes.material.color.set(color); }
  segment(s, state) { const pts = []; for (let i = 0; i <= s.n; i++) pts.push([s.px[i], s.py[i], s.pz[i]]); this.ribbon([{ pts, hw: ROADS[s.type].hw + 0.4 }], state); }

  /** Frontage cells, coloured by zone. */
  showCells(on, all) {
    this.cells.visible = !!on; if (!on || (this.cellVer === this.city.cells.version && this.cellAll === all)) return; this.cellVer = this.city.cells.version; this.cellAll = all;
    const n = this.city.cells.cells.size, p = new Float32Array(n * 12), c = new Float32Array(n * 12), ix = new Uint32Array(n * 6), col = new T.Color(), T0 = this.city.terrain; let i = 0;
    for (const k of this.city.cells.cells.values()) {
      if (k.bld && !all) continue; if (k.bld && !k.zone) continue; const a = 3.6, cs = Math.cos(k.angle) * a, sn = Math.sin(k.angle) * a, q = [[-1, 1], [1, 1], [1, -1], [-1, -1]]; col.set(k.zone ? ZONES[k.zone].color : '#f3f1e6'); const d = k.bld ? 0.5 : k.zone ? 1 : 0.8;
      q.forEach(([u, v], j) => { const x = k.x + u * cs + v * sn, z = k.z - u * sn + v * cs, o = (i * 4 + j) * 3; p[o] = x; p[o + 1] = T0.heightAt(x, z) + 0.45; p[o + 2] = z; c[o] = col.r * d; c[o + 1] = col.g * d; c[o + 2] = col.b * d; }); ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); i++;
    }
    this.cells.geometry.dispose(); const g = this.cells.geometry = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p.subarray(0, i * 12), 3)); g.setAttribute('color', new T.BufferAttribute(c.subarray(0, i * 12), 3)); g.setIndex(new T.BufferAttribute(ix.subarray(0, i * 6), 1));
  }
}
