// Smoke, flames, dust, warning signs, bus stops and transit lines.
import * as T from '../../vendor/three.bundle.min.js';
import { U, cityMaterial } from './material.js';
import { Geo, S } from './geo.js';

const POINT_VS = `attribute vec4 aP; attribute vec4 aQ; uniform float uT, uPx; varying float vA; varying float vK;
void main(){ float life=aQ.y, age=fract(uT/life+aQ.x); vK=aP.w; vec3 p=aP.xyz; float up=vK<.5?9.:vK<1.5?12.:vK<2.5?7.:1.6;
 float t=age*life; p.y+=up*age*life*.32*(1.-age*.35); p.x+=t*(1.4+aQ.z*.8)+sin(uT*.7+aQ.x*40.)*age*1.4; p.z+=t*(.5+aQ.w*.8)+cos(uT*.6+aQ.x*31.)*age*1.4;
 if(vK>1.5&&vK<2.5){ p.x=aP.x+aQ.z*2.+sin(uT*3.+aQ.x*50.)*.6; p.z=aP.z+aQ.w*2.; }
 float size=vK<.5?mix(2.2,9.5,age):vK<1.5?mix(5.,17.,age):vK<2.5?mix(4.2,1.2,age):mix(3.,8.,age);
 vA=(vK<.5?.42:vK<1.5?.5:vK<2.5?.9:.3)*smoothstep(0.,.1,age)*(1.-smoothstep(.35,1.,age));
 vec4 m=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*m; gl_PointSize=min(size*uPx/-m.z,260.); }`;
const POINT_FS = `varying float vA; varying float vK; uniform float uN; void main(){ vec2 c=gl_PointCoord-.5; float d=length(c)*2.; float a=vA*smoothstep(1.,.25,d); vec3 k=vK<.5?vec3(.50,.48,.46):vK<1.5?vec3(.90,.91,.92):vK<2.5?mix(vec3(1.,.62,.12),vec3(1.,.24,.05),d):vec3(.70,.63,.52); if(vK<1.5||vK>2.5) k*=mix(1.,.32,uN); if(a<.01) discard; gl_FragColor=vec4(k,a);
#include <colorspace_fragment>
}`;

const GLYPH = { // drawn on yellow diamonds, like road warnings
  fire: (x) => { x.beginPath(); x.moveTo(0, -17); x.bezierCurveTo(4, -8, 14, -2, 11, 9); x.bezierCurveTo(9, 17, -9, 17, -11, 9); x.bezierCurveTo(-13, 2, -7, -1, -6, -7); x.bezierCurveTo(-2, -5, -1, -9, 0, -17); x.fill(); },
  road: (x) => { x.beginPath(); x.moveTo(-5, -15); x.lineTo(5, -15); x.lineTo(12, 15); x.lineTo(-12, 15); x.fill(); x.globalCompositeOperation = 'destination-out'; x.fillRect(-1.5, -11, 3, 6); x.fillRect(-1.5, -2, 3, 6); x.fillRect(-1.5, 7, 3, 6); x.globalCompositeOperation = 'source-over'; },
  power: (x) => { x.beginPath(); x.moveTo(4, -17); x.lineTo(-9, 3); x.lineTo(-1, 3); x.lineTo(-4, 17); x.lineTo(9, -4); x.lineTo(1, -4); x.closePath(); x.fill(); },
  water: (x) => { x.beginPath(); x.moveTo(0, -17); x.bezierCurveTo(8, -5, 11, 1, 11, 6); x.arc(0, 6, 11, 0, Math.PI); x.bezierCurveTo(-11, 1, -8, -5, 0, -17); x.fill(); },
  sewage: (x) => { x.fillRect(-14, -12, 18, 8); x.fillRect(-2, -12, 8, 15); for (const [a, b] of [[-3, 9], [4, 12], [9, 7]]) { x.beginPath(); x.arc(a, b, 3, 0, 7); x.fill(); } },
  foul: (x) => { GLYPH.water(x); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(-3.5, 5, 2.6, 0, 7); x.arc(4, 5, 2.6, 0, 7); x.fill(); x.fillRect(-3, 10, 6, 2); x.globalCompositeOperation = 'source-over'; },
  waste: (x) => { x.fillRect(-11, -11, 22, 3.5); x.fillRect(-4, -15, 8, 4); x.beginPath(); x.moveTo(-9, -5); x.lineTo(9, -5); x.lineTo(7, 15); x.lineTo(-7, 15); x.fill(); },
  crime: (x) => { x.beginPath(); x.arc(0, -8, 7, 0, 7); x.fill(); x.fillRect(-13, 1, 26, 14); x.globalCompositeOperation = 'destination-out'; x.fillRect(-7, -10, 14, 3.4); x.globalCompositeOperation = 'source-over'; },
  health: (x) => { x.fillRect(-4.5, -14, 9, 28); x.fillRect(-14, -4.5, 28, 9); },
  pollution: (x) => { x.fillRect(-13, 0, 26, 14); x.fillRect(-11, -12, 6, 13); x.fillRect(-1, -8, 6, 9); x.beginPath(); x.arc(-5, -15, 3.4, 0, 7); x.arc(6, -13, 3, 0, 7); x.fill(); },
  workers: (x) => { x.beginPath(); x.arc(0, -8, 6.5, 0, 7); x.fill(); x.beginPath(); x.moveTo(-12, 15); x.bezierCurveTo(-12, -2, 12, -2, 12, 15); x.fill(); },
  customers: (x) => { x.beginPath(); x.moveTo(-15, -11); x.lineTo(-9, -11); x.lineTo(-5, 5); x.lineTo(10, 5); x.lineTo(14, -7); x.lineTo(-7, -7); x.lineWidth = 3.5; x.stroke(); x.beginPath(); x.arc(-3, 11, 3, 0, 7); x.arc(8, 11, 3, 0, 7); x.fill(); },
  school: (x) => { x.beginPath(); x.moveTo(0, -12); x.lineTo(17, -4); x.lineTo(0, 4); x.lineTo(-17, -4); x.fill(); x.fillRect(-9, 1, 18, 9); x.fillRect(13, -4, 2.5, 13); },
  tax: (x) => { x.font = '700 32px Overpass, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('$', 0, 2); },
};
export const ISSUE_KEYS = Object.keys(GLYPH);
/** Draw a warning diamond on a canvas. */
export function diamond(x, cx, cy, r, key) {
  x.save(); x.translate(cx, cy); x.save(); x.rotate(Math.PI / 4); const s = r * 1.24, rr = r * 0.2; x.beginPath(); x.roundRect(-s / 2, -s / 2, s, s, rr); x.fillStyle = key === 'fire' ? '#e2452f' : '#f6c21c'; x.fill(); x.beginPath(); x.roundRect(-s / 2 + r * 0.08, -s / 2 + r * 0.08, s - r * 0.16, s - r * 0.16, rr * 0.8); x.lineWidth = r * 0.055; x.strokeStyle = '#1c1f1d'; x.stroke(); x.restore();
  const g = document.createElement('canvas'); g.width = g.height = 64; const y = g.getContext('2d'); y.translate(32, 32); y.fillStyle = y.strokeStyle = '#1c1f1d'; GLYPH[key](y); const k = r * 1.5; x.drawImage(g, -k / 2, -k / 2, k, k); x.restore();
}

export class Fx {
  constructor(scene) {
    this.group = new T.Group(); scene.add(this.group); this.smoke = new Map(); this.puffs = []; this.uT = { value: 0 }; this.uPx = { value: 900 };
    this.pmat = new T.ShaderMaterial({ uniforms: { uT: this.uT, uPx: this.uPx, uN: U.uNight }, vertexShader: POINT_VS, fragmentShader: POINT_FS, transparent: true, depthWrite: false }); this.pmat.toneMapped = false;
    this.points = new T.Points(new T.BufferGeometry(), this.pmat); this.points.frustumCulled = false; this.points.renderOrder = 6; this.group.add(this.points);
    this._signs(); this.stops = new T.Group(); this.lines = new T.Group(); this.group.add(this.stops, this.lines);
  }
  bind(city) { this.city = city; this.smoke.clear(); this.dirty = true; this.off?.(); this.off = city.on('transit', () => { this.stopsDirty = true; }); this.stopsDirty = true; }
  addSmoke(id, l) { this.smoke.set(id, l); this.dirty = true; }
  dropSmoke(id) { if (this.smoke.delete(id)) this.dirty = true; }
  dust(x, y, z, r) { this.puffs.push({ x, y, z, r, t: 1.4 }); this.dirty = true; }
  _rebuild() {
    this.dirty = false; const p = [], q = []; const put = (x, y, z, k, n, life) => { for (let i = 0; i < n; i++) { p.push(x, y, z, k); q.push(Math.random(), life * (0.8 + Math.random() * 0.4), Math.random() - 0.5, Math.random() - 0.5); } };
    for (const l of this.smoke.values()) for (const [x, y, z, k] of l) put(x, y, z, k, k ? 18 : 13, k ? 11 : 9);
    for (const f of this.puffs) for (let i = 0; i < 12; i++) put(f.x + (Math.random() - 0.5) * f.r * 2, f.y, f.z + (Math.random() - 0.5) * f.r * 2, 3, 1, 1.6);
    if (this.city) for (const b of this.city.buildings.values()) if (b.fire > 0) { const h = Math.min(b.height || 8, 30); for (let i = 0; i < 6; i++) { const x = b.x + (Math.random() - 0.5) * b.hw * 1.4, z = b.z + (Math.random() - 0.5) * b.hd * 1.2; put(x, b.y + h * (0.35 + 0.6 * Math.random()), z, 2, 8, 1.1); } put(b.x, b.y + h, b.z, 0, 26, 7); }
    const g = this.points.geometry; g.dispose(); this.points.geometry = new T.BufferGeometry(); this.points.geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(p.length / 4 * 3), 3)); this.points.geometry.setAttribute('aP', new T.BufferAttribute(new Float32Array(p), 4)); this.points.geometry.setAttribute('aQ', new T.BufferAttribute(new Float32Array(q), 4)); this.points.visible = p.length > 0;
  }

  _signs() {
    const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); ISSUE_KEYS.forEach((k, i) => diamond(x, (i % 4) * 128 + 64, Math.floor(i / 4) * 128 + 64, 58, k));
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; this.signTex = t; const N = 700;
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute('aI', new T.BufferAttribute(new Float32Array(N), 1)); g.setDrawRange(0, 0);
    const m = new T.ShaderMaterial({ uniforms: { map: { value: t }, uT: this.uT, uPx: this.uPx, uDpr: { value: 1 } }, transparent: true, depthWrite: false, depthTest: false, vertexShader: 'attribute float aI; varying float vI; uniform float uT,uPx,uDpr; void main(){ vI=aI; vec3 p=position; p.y+=sin(uT*2.2+p.x)*.8; vec4 m=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*m; gl_PointSize=clamp(13.*uPx/-m.z,15.*uDpr,40.*uDpr); }', fragmentShader: 'varying float vI; uniform sampler2D map; void main(){ vec2 c=vec2(mod(vI,4.),floor(vI/4.)); vec2 uv=(c+gl_PointCoord)/4.; vec4 k=texture2D(map,vec2(uv.x,1.-uv.y)); if(k.a<.4) discard; gl_FragColor=k;\n#include <colorspace_fragment>\n}' });
    this.signs = new T.Points(g, m); this.signs.frustumCulled = false; this.signs.renderOrder = 9; this.group.add(this.signs); this.showSigns = true;
  }
  _placeSigns() {
    const g = this.signs.geometry, p = g.attributes.position.array, a = g.attributes.aI.array; let n = 0;
    if (this.showSigns && this.city) for (const b of this.city.buildings.values()) { if (!b.issue || n >= a.length) continue; let k = 0; while (!(b.issue & (1 << k))) k++; p[n * 3] = b.x; p[n * 3 + 1] = b.y + (b.height || 8) + 5; p[n * 3 + 2] = b.z; a[n++] = k; }
    g.setDrawRange(0, n); g.attributes.position.needsUpdate = g.attributes.aI.needsUpdate = true;
  }

  _stops() {
    this.stopsDirty = false; for (const c of [...this.stops.children, ...this.lines.children]) c.geometry.dispose(); this.stops.clear(); this.lines.clear(); if (!this.city) return;
    const g = new Geo(), seen = new Set();
    for (const l of this.city.transit.lines) if (l.mode === 'bus') for (const s of l.stops) { const k = Math.round(s.x / 6) + ':' + Math.round(s.z / 6); if (seen.has(k)) continue; seen.add(k); const q = new Geo(); q.box(-2, 0, -0.55, -1.9, 2.5, 0.35, '#3d4a4a'); q.box(1.9, 0, -0.55, 2, 2.5, 0.35, '#3d4a4a'); q.box(-2, 0.2, -0.55, 2, 2.2, -0.48, '#9fc0c4'); q.box(-2.2, 2.5, -0.7, 2.2, 2.62, 0.7, '#3d4a4a'); q.box(-1.4, 0.45, -0.4, 1.4, 0.55, 0, '#a58563'); q.box(2.5, 0, 0.3, 2.58, 2.9, 0.38, '#d9d7cf'); q.box(2.2, 2.3, 0.28, 2.9, 3, 0.4, l.color, { st: S.sign }); g.append(q, s.x, s.y + 0.17, s.z, s.ang - Math.PI / 2 * 1 + (s.side * s.dir > 0 ? 0 : Math.PI)); }
    if (g.count) { const m = new T.Mesh(g.build(), this.stopMat ||= cityMaterial()); m.castShadow = true; this.stops.add(m); }
    this._drawLines();
  }
  /** Coloured ribbons for the transit map view. */
  _drawLines() {
    const net = this.city.net, tr = this.city.traffic;
    this.city.transit.lines.forEach((l, li) => {
      const pts = [], P = {}, off = (li % 3 - 1) * 1.6;
      l.stops.forEach((a, i) => { const b = l.stops[(i + 1) % l.stops.length]; if (l.mode === 'metro') { if (i === l.stops.length - 1 && l.stops.length < 3) return; pts.push([a.x, (a.y || 5) + 6, a.z], [b.x, (b.y || 5) + 6, b.z]); return; }
        const r = tr.route({ seg: a.seg, s: a.s, dir: a.dir }, { seg: b.seg, s: b.s, dir: b.dir, x: b.rx, z: b.rz }); if (!r) return; r.forEach((e, k) => { const s = net.segs.get(e.seg); let from = k ? 0 : e.dir > 0 ? a.s : s.len - a.s, to = k === r.length - 1 ? (e.dir > 0 ? b.s : s.len - b.s) : s.len; for (let d = from; d <= to + 0.1; d += 8) { net.posAt(s, e.dir > 0 ? Math.min(d, to) : s.len - Math.min(d, to), P); pts.push([P.x - P.tz * e.dir * (2.4 + off), P.y + 1.4, P.z + P.tx * e.dir * (2.4 + off)]); } }); });
      if (pts.length < 2) return; const p = [], ix = []; const w = l.mode === 'metro' ? 3.2 : 2;
      pts.forEach((q, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[2] - a[2]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L; p.push(q[0] - dz * w, q[1], q[2] + dx * w, q[0] + dz * w, q[1], q[2] - dx * w); if (i && Math.hypot(q[0] - pts[i - 1][0], q[2] - pts[i - 1][2]) < 2500) { const k = i * 2; ix.push(k - 2, k - 1, k, k - 1, k + 1, k); } });
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(p), 3)); g.setIndex(ix); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: l.color, transparent: true, opacity: 0.92, side: T.DoubleSide, depthTest: false, toneMapped: false })); m.renderOrder = 7; m.frustumCulled = false; this.lines.add(m);
    });
    this.lines.visible = !!this.showLines;
  }
  setLines(on) { this.showLines = on; this.lines.visible = on; }

  tick(dt, time, h, dpr) {
    this.uT.value = time; this.uPx.value = h * dpr * 1.54; this.signs.material.uniforms.uDpr.value = dpr;
    if (this.puffs.length) { this.puffs.forEach((p) => { p.t -= dt; }); const n = this.puffs.length; this.puffs = this.puffs.filter((p) => p.t > 0); if (n !== this.puffs.length) this.dirty = true; }
    this._s = (this._s || 0) + dt; if (this._s > 0.4) { this._s = 0; this._placeSigns(); let f = 0; if (this.city) for (const b of this.city.buildings.values()) if (b.fire > 0) f += b.id; if (f !== this._f) { this._f = f; this.dirty = true; } }
    if (this.dirty) this._rebuild(); if (this.stopsDirty) this._stops();
  }
}
