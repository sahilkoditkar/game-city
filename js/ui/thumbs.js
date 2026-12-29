// Pictures for the build menu, rendered from the real models on first use.
import * as T from '../../vendor/three.bundle.min.js';
import { U, cityMaterial } from '../render/material.js';
import { sample, spinner } from '../render/gen.js';
import { SERVICES } from '../sim/catalog.js';
import { ROADS } from '../sim/roads.js';

const W = 224, H = 148;
class Studio {
  constructor() { this.cache = new Map(); this.queue = []; }
  _init() {
    const r = this.r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(W, H); r.toneMapping = T.ACESFilmicToneMapping; r.setClearColor(0, 0);
    this.s = new T.Scene(); const l = new T.DirectionalLight(0xfff1d8, 3.4); l.position.set(-0.5, 1, 0.75); this.s.add(l, new T.HemisphereLight(0xdcecf5, 0x9a8d6c, 1.9)); this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 900); this.mat = cityMaterial(); this.spin = {};
  }
  /** Resolves to an image URL. Work is spread over idle moments. */
  get(key, zone) { const k = key || 'z' + zone; let p = this.cache.get(k); if (!p) { p = new Promise((ok) => this.queue.push({ key, zone, ok })); this.cache.set(k, p); this._kick(); } return p; }
  _kick() { if (this.on) return; this.on = true; const step = () => { const j = this.queue.shift(); if (!j) { this.on = false; return; } let u = ''; try { u = this._draw(j.key, j.zone); } catch (e) { console.warn('No picture for', j.key || j.zone, e); } j.ok(u); setTimeout(step, 8); }; setTimeout(step, 8); }
  _draw(key, zone) {
    if (!this.r) this._init(); const keep = {}; for (const k of ['uNight', 'uLit', 'uSnow', 'uFall', 'uDry', 'uOverOn']) { keep[k] = U[k].value; U[k].value = 0; }
    const o = sample(key, key ? SERVICES[key] : undefined, zone), g = o.g.build(), m = new T.Mesh(g, this.mat), grp = new T.Group(); grp.add(m);
    for (const [kind, x, y, z] of o.spin || []) { const q = new T.Mesh(this.spin[kind] ||= spinner(kind).build(), this.mat); q.position.set(x, y, z); q.rotation.z = 0.35; grp.add(q); }
    this.s.add(grp); const box = new T.Box3().setFromObject(grp), c = box.getCenter(new T.Vector3()); if (box.min.y < -1) { box.min.y = -1; box.getCenter(c); }
    const cam = this.cam; cam.position.set(c.x + 260, c.y + 215, c.z + 330); cam.lookAt(c); cam.updateMatrixWorld(); const v = new T.Vector3(); let x = 1, y = 1; for (let i = 0; i < 8; i++) { v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(cam.matrixWorldInverse); x = Math.max(x, Math.abs(v.x)); y = Math.max(y, Math.abs(v.y)); }
    const s = Math.max(x / (W / 2), y / (H / 2)) * 1.06; cam.left = -W / 2 * s; cam.right = W / 2 * s; cam.top = H / 2 * s; cam.bottom = -H / 2 * s; cam.updateProjectionMatrix();
    this.r.render(this.s, cam); const url = this.r.domElement.toDataURL('image/png'); this.s.remove(grp); g.dispose(); for (const k in keep) U[k].value = keep[k]; return url;
  }
}
export const studio = new Studio();

const roads = {};
/** A short length of road seen from above, at an angle. */
export function roadThumb(key) {
  if (roads[key]) return roads[key]; const R = ROADS[key], c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), k = 3.7; x.translate(W / 2, H / 2); x.transform(0.92, -0.36, 0.5, 0.6, 0, 0); const L = 190, hw = R.hw * k, w = R.walk * k, half = hw - w, box = (a, b, col, x0 = -L, x1 = L) => { x.fillStyle = col; x.fillRect(x0, a, x1 - x0, b - a); };
  box(-hw - 16, hw + 16, '#93ab66'); if (w) { box(-hw, hw, '#c3bba9'); box(-half - 1.5, half + 1.5, '#a9a192'); } else box(-hw - 3, hw + 3, '#b9ab86'); box(-half, half, key === 'highway' || key === 'ramp' ? '#565b5e' : '#60646a');
  const dash = (o, col, solid) => { x.strokeStyle = col; x.lineWidth = 2; x.setLineDash(solid ? [] : [16, 14]); x.beginPath(); x.moveTo(-L, o); x.lineTo(L, o); x.stroke(); x.setLineDash([]); }, lw = R.lw * k, mm = (R.median / 2) * k;
  if (R.median) { box(-mm, mm, R.trees ? '#7f9f55' : '#b5ad9b'); for (const s of [-1, 1]) for (let i = 1; i < R.lanes; i++) dash(s * (mm + i * lw), '#e9e7dd'); }
  else if (R.oneway) { for (let i = 1; i < R.lanes; i++) dash(-((R.lanes * lw) / 2) + i * lw, '#e9e7dd'); if (R.fast) { dash(-(R.lanes * lw) / 2, '#e8bf3c', true); dash((R.lanes * lw) / 2, '#e9e7dd', true); } x.fillStyle = '#f4f3ea'; for (let i = 0; i < R.lanes; i++) { const o = -((R.lanes * lw) / 2) + (i + 0.5) * lw; x.beginPath(); x.moveTo(-18, o - 1.4); x.lineTo(6, o - 1.4); x.lineTo(6, o - 5); x.lineTo(20, o); x.lineTo(6, o + 5); x.lineTo(6, o + 1.4); x.lineTo(-18, o + 1.4); x.fill(); } }
  else if (key !== 'lane') dash(0, '#e8bf3c');
  if (R.trees) for (let i = -160; i < 170; i += 44) { x.fillStyle = '#4f7a3c'; x.beginPath(); x.arc(i, 0, 11, 0, 7); x.fill(); x.fillStyle = '#6a9a4e'; x.beginPath(); x.arc(i - 2, -3, 8, 0, 7); x.fill(); }
  for (const [i, o, col] of [[-70, 1, '#c94f42'], [60, -1, '#e8e6dc'], [10, 1, '#3f7f98']]) { if (R.oneway && o < 0) continue; const off = R.median ? mm + lw * 0.5 : R.oneway ? (R.lanes > 1 ? lw * 0.5 : 0) : lw * 0.5; if (R.oneway && i === 10) continue; x.fillStyle = col; x.beginPath(); x.roundRect(i, o * off - 3.6, 17, 7.2, 2.4); x.fill(); x.fillStyle = 'rgba(20,28,32,.65)'; x.fillRect(i + 5, o * off - 2.6, 6, 5.2); }
  return (roads[key] = c.toDataURL());
}

/** Shaded relief of a map, for the new town screen. */
export function mapThumb(terrain, s = 200) {
  const c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d'), im = x.createImageData(s, s), HALF = 1024;
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
    const X = ((i + 0.5) / s) * 2048 - HALF, Z = ((j + 0.5) / s) * 2048 - HALF, h = terrain.baseAt(X, Z), dx = terrain.baseAt(X + 10, Z) - h, dz = terrain.baseAt(X, Z + 10) - h, l = Math.max(0.55, Math.min(1.4, 1 - dx * 0.09 + -dz * 0.07)); let r, g, b;
    if (h < 0) { const d = Math.min(1, -h / 12); r = 104 - 50 * d; g = 168 - 62 * d; b = 178 - 48 * d; } else if (h < 1.4) { r = 214; g = 200; b = 160; } else { const t = Math.min(1, h / 60); r = 150 + 44 * t; g = 178 - 10 * t; b = 108 + 34 * t; r *= l; g *= l; b *= l; }
    im.data.set([r, g, b, 255], (j * s + i) * 4);
  }
  x.putImageData(im, 0, 0); const t = terrain.trees; x.fillStyle = 'rgba(58,96,58,.55)'; for (let i = 0; i < t.n; i++) if (t.alive[i]) x.fillRect(((t.x[i] + HALF) / 2048) * s - 0.6, ((t.z[i] + HALF) / 2048) * s - 0.6, 1.4, 1.4); return c;
}
