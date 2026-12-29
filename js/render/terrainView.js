// Ground, water, the model's cut sides, and trees.
import * as T from '../../vendor/three.bundle.min.js';
import { HALF, SIZE, RES, N, V, FLOOR } from '../sim/terrain.js';
import { groundMaterial, waterMaterial, cityMaterial, U } from './material.js';
import { Geo, S } from './geo.js';

export class TerrainView {
  constructor(scene, city) {
    this.city = city; this.t = city.terrain; this.group = new T.Group(); scene.add(this.group);
    this._ground(); this._water(); this._sides(); this._trees();
    this.offs = [city.on('ground', (r) => this.update(r)), city.on('trees', () => { this.treesDirty = true; })];
  }
  _ground() {
    const pos = this.pos = new Float32Array(V * V * 3), nor = this.nor = new Float32Array(V * V * 3), idx = new Uint32Array(N * N * 6);
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { const k = (j * V + i) * 3; pos[k] = i * RES - HALF; pos[k + 1] = this.t.h[j * V + i]; pos[k + 2] = j * RES - HALF; }
    let q = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * V + i, b = a + 1, c = a + V, d = c + 1; idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d; }
    const g = this.geo = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
    this._normals(0, 0, N, N);
    g.boundingSphere = new T.Sphere(new T.Vector3(0, 20, 0), 1600);
    const m = this.mesh = new T.Mesh(g, groundMaterial()); m.receiveShadow = true; m.castShadow = true; this.group.add(m);
  }
  _normals(i0, j0, i1, j1) {
    const h = this.t.h, n = this.nor;
    for (let j = Math.max(0, j0); j <= Math.min(N, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N, i1); i++) {
      const k = j * V + i, dx = h[j * V + Math.max(0, i - 1)] - h[j * V + Math.min(N, i + 1)], dz = h[Math.max(0, j - 1) * V + i] - h[Math.min(N, j + 1) * V + i], y = 2 * RES, l = Math.hypot(dx, y, dz);
      n[k * 3] = dx / l; n[k * 3 + 1] = y / l; n[k * 3 + 2] = dz / l;
    }
  }
  update([i0, j0, i1, j1]) {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.pos[(j * V + i) * 3 + 1] = this.t.h[j * V + i];
    this._normals(i0 - 1, j0 - 1, i1 + 1, j1 + 1);
    const p = this.geo.attributes.position, n = this.geo.attributes.normal, a = Math.max(0, j0 - 1) * V * 3, b = (Math.min(N, j1 + 1) + 1) * V * 3;
    for (const q of [p, n]) { q.addUpdateRange(a, b - a); q.needsUpdate = true; }
    this.depthDirty = true;
    if (i0 <= 1 || j0 <= 1 || i1 >= N - 1 || j1 >= N - 1) this.sidesDirty = true;
    this.treesDirty = true;
  }
  _water() {
    const d = this.depth = new Uint8Array(V * V * 4), tex = this.depthTex = new T.DataTexture(d, V, V, T.RGBAFormat, T.UnsignedByteType);
    tex.minFilter = tex.magFilter = T.LinearFilter; U.uDepth.value = tex; this._depth();
    const m = this.water = new T.Mesh(new T.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), waterMaterial()); m.renderOrder = 2; m.receiveShadow = true; this.group.add(m);
  }
  _depth() { const h = this.t.h, d = this.depth; for (let i = 0; i < h.length; i++) d[i * 4] = Math.max(0, Math.min(255, (-h[i] / 14) * 255)); this.depthTex.needsUpdate = true; }
  _sides() {
    this.side?.geometry.dispose(); if (this.side) this.group.remove(this.side, this.wside);
    const g = { p: [], n: [], i: [] }, w = { p: [], n: [], i: [] }, h = this.t.h;
    const run = (at, nx, nz) => {
      for (let k = 0; k < N; k++) {
        const [x0, z0, h0] = at(k), [x1, z1, h1] = at(k + 1), b = g.p.length / 3;
        g.p.push(x0, h0, z0, x1, h1, z1, x1, FLOOR, z1, x0, FLOOR, z0); for (let q = 0; q < 4; q++) g.n.push(nx, 0, nz);
        g.i.push(b, b + 2, b + 1, b, b + 3, b + 2);
        if (h0 < 0 || h1 < 0) { const c = w.p.length / 3; w.p.push(x0, 0, z0, x1, 0, z1, x1, Math.min(0, h1), z1, x0, Math.min(0, h0), z0); for (let q = 0; q < 4; q++) w.n.push(nx, 0, nz); w.i.push(c, c + 2, c + 1, c, c + 3, c + 2); }
      }
    };
    const P = (i) => i * RES - HALF;
    run((k) => [P(N - k), -HALF, h[N - k]], 0, -1); run((k) => [P(k), HALF, h[N * V + k]], 0, 1);
    run((k) => [-HALF, P(k), h[k * V]], -1, 0); run((k) => [HALF, P(N - k), h[(N - k) * V + N]], 1, 0);
    const mk = (o, mat) => { const e = new T.BufferGeometry(); e.setAttribute('position', new T.BufferAttribute(new Float32Array(o.p), 3)); e.setAttribute('normal', new T.BufferAttribute(new Float32Array(o.n), 3)); e.setIndex(o.i); return new T.Mesh(e, mat); };
    // Winding differs between sides, so show both faces.
    this.sideMat ||= Object.assign(this.mesh.material.clone(), { side: T.DoubleSide }); this.sideMat.onBeforeCompile = this.mesh.material.onBeforeCompile;
    this.side = mk(g, this.sideMat); this.wside = mk(w, this.wsideMat ||= new T.MeshStandardMaterial({ color: 0x1f5a66, transparent: true, opacity: 0.72, roughness: 0.25, side: T.DoubleSide })); this.wside.renderOrder = 1;
    this.group.add(this.side, this.wside);
  }

  _trees() {
    const mk = (f) => { const g = new Geo(); f(g); return g.build(); };
    this.treeGeo = [
      mk((g) => { g.tube(0, 0, 0.3, 0.2, -0.6, 2.2, 5, '#6d5642', { cap: false }); g.blob(0, 4.3, 0, 2.5, 2.3, '#6f9a4e', S.leaf, 0.2); g.blob(1.2, 3.4, 0.8, 1.6, 1.4, '#648f47', S.leaf, 0.7); }),
      mk((g) => { g.tube(0, 0, 0.26, 0.18, -0.6, 1.6, 5, '#5d4a3b', { cap: false }); g.cone(0, 0, 2.2, 1.1, 5, 7, '#47704f'); g.cone(0, 0, 1.65, 3.4, 7.2, 7, '#4d7855'); g.cone(0, 0, 1.0, 5.8, 9.4, 6, '#55805b'); }),
      mk((g) => { g.tube(0, 0, 0.24, 0.16, -0.6, 1.4, 5, '#6d5642', { cap: false }); g.blob(0, 5, 0, 1.35, 4.1, '#7da454', S.leaf, 0.4); }),
    ];
    this.treeMat = cityMaterial();
    this.treeGroup = new T.Group(); this.group.add(this.treeGroup);
    this._plant();
  }
  _plant() {
    for (const m of this.treeGroup.children) m.dispose(); this.treeGroup.clear();
    const t = this.t.trees, B = 4, bins = new Map();
    for (let i = 0; i < t.n; i++) if (t.alive[i]) { const k = (Math.min(B - 1, Math.floor((t.x[i] + HALF) / (SIZE / B))) * B + Math.min(B - 1, Math.floor((t.z[i] + HALF) / (SIZE / B)))) * 3 + t.kind[i]; let b = bins.get(k); if (!b) bins.set(k, (b = [])); b.push(i); }
    const m = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), p = new T.Vector3(), s = new T.Vector3(), c = new T.Color();
    for (const [k, l] of bins) {
      const im = new T.InstancedMesh(this.treeGeo[k % 3], this.treeMat, l.length); im.castShadow = im.receiveShadow = true;
      l.forEach((i, j) => {
        p.set(t.x[i], this.t.heightAt(t.x[i], t.z[i]), t.z[i]); q.setFromAxisAngle(up, (i * 2.399) % 6.283); const v = t.scale[i]; s.set(v, v * (0.9 + ((i * 37) % 23) / 100), v); im.setMatrixAt(j, m.compose(p, q, s));
        const g = 0.82 + ((i * 53) % 37) / 100; im.setColorAt(j, c.setRGB(g * (0.94 + ((i * 17) % 13) / 90), g, g * 0.95));
      });
      im.computeBoundingSphere(); this.treeGroup.add(im);
    }
  }
  tick() {
    if (this.depthDirty) { this.depthDirty = false; this._depth(); }
    if (this.sidesDirty) { this.sidesDirty = false; this._sides(); }
    if (this.treesDirty && (this._tt = (this._tt || 0) + 1) > 12) { this._tt = 0; this.treesDirty = false; this._plant(); }
  }
  dispose() { this.offs.forEach((f) => f()); this.group.removeFromParent(); this.geo.dispose(); this.depthTex.dispose(); for (const m of this.treeGroup.children) m.dispose(); }
}
