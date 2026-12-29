// Map views: every overlay is painted into one texture that all materials read.
import * as T from '../../vendor/three.bundle.min.js';
import { U } from './material.js';
import { HALF, SIZE } from '../sim/terrain.js';
import { ROADS } from '../sim/roads.js';
import { F } from '../sim/city.js';
import { ZONES } from '../sim/cells.js';

const N = 512, K = N / SIZE;
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ramp = (stops) => (v) => { v = Math.max(0, Math.min(1, v)) * (stops.length - 1); const i = Math.min(stops.length - 2, Math.floor(v)); return mixc(stops[i], stops[i + 1], v - i); };
const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const BLUE = ramp([[214, 226, 238], [120, 172, 214], [44, 111, 170], [20, 62, 112]]), GREEN = ramp([[218, 230, 214], [138, 190, 134], [56, 138, 82], [18, 84, 54]]), HEAT = ramp([[232, 224, 206], [233, 178, 92], [206, 92, 52], [122, 32, 38]]);
const MOOD = ramp([[188, 62, 48], [226, 156, 88], [226, 221, 205], [118, 180, 128], [32, 118, 78]]);
const OK = [46, 142, 92], BAD = [204, 68, 48], NONE = [150, 154, 152];

/** legend: [low label, high label, ramp] or a list of [label, colour]. */
export const VIEWS = {
  zones: { name: 'Zones', legend: ZONES.slice(1).map((z) => [z.name, z.color]) },
  power: { name: 'Electricity', yes: 'Powered', no: 'No power' },
  water: { name: 'Water and sewage', yes: 'Connected', no: 'Missing water or sewer', extra: [['Dirty supply', '#b8862f']] },
  waste: { name: 'Waste', ramp: HEAT, lo: 'Empty bins', hi: 'Overflowing' },
  health: { name: 'Health care', ramp: GREEN, lo: 'No cover', hi: 'Well covered', cov: 'health' },
  fire: { name: 'Fire cover', ramp: GREEN, lo: 'No cover', hi: 'Well covered', cov: 'fire' },
  police: { name: 'Police and crime', ramp: GREEN, lo: 'No cover', hi: 'Well covered', cov: 'police' },
  education: { name: 'Education', ramp: GREEN, lo: 'No schooling', hi: 'All levels', cov: 'edu' },
  parks: { name: 'Parks', ramp: GREEN, lo: 'Nothing near', hi: 'Leafy', field: 'park' },
  happy: { name: 'Happiness', ramp: MOOD, lo: 'Miserable', hi: 'Delighted' },
  land: { name: 'Land value', ramp: BLUE, lo: 'Cheap', hi: 'Prized', field: 'land' },
  level: { name: 'Building level', ramp: BLUE, lo: 'Level 1', hi: 'Level 5' },
  traffic: { name: 'Traffic', ramp: ramp([[72, 160, 104], [226, 200, 92], [214, 96, 50], [138, 26, 34]]), lo: 'Flowing', hi: 'Jammed' },
  pollution: { name: 'Ground pollution', ramp: HEAT, lo: 'Clean', hi: 'Toxic', field: 'pollution' },
  noise: { name: 'Noise', ramp: HEAT, lo: 'Quiet', hi: 'Deafening', field: 'noise' },
  transit: { name: 'Transit', ramp: BLUE, lo: 'No stop near', hi: 'Good access' },
};
export const viewCss = css;

export class Overlay {
  constructor() {
    const c = this.c = document.createElement('canvas'); c.width = c.height = N; this.x = c.getContext('2d', { willReadFrequently: false }); this.f = document.createElement('canvas'); this.f.width = this.f.height = F; this.fx = this.f.getContext('2d');
    const t = this.tex = new T.CanvasTexture(c); t.flipY = false; t.colorSpace = T.SRGBColorSpace; t.minFilter = t.magFilter = T.LinearFilter; t.generateMipmaps = false; U.uOver.value = t; this.view = null; this.t = 0;
  }
  bind(city) { this.city = city; this.t = 0; }
  set(view) { this.view = view; this.t = 0; }
  tick(dt) { U.uOverOn.value += ((this.view ? 1 : 0) - U.uOverOn.value) * Math.min(1, dt * 9); if (U.uOverOn.value < 0.005 && !this.view) U.uOverOn.value = 0; if (!this.view) return; this.t -= dt; if (this.t <= 0) { this.t = 0.8; this.paint(); } }

  paint() {
    const x = this.x, city = this.city, V = VIEWS[this.view], v = this.view; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, N, N); x.fillStyle = 'rgba(150,154,152,0)'; x.fillRect(0, 0, N, N);
    const field = V.field || (v === 'transit' ? 'transit' : v === 'happy' ? null : null);
    if (field) {
      const im = this.fx.createImageData(F, F), arr = field === 'transit' ? null : city[field];
      for (let i = 0; i < F * F; i++) { const q = arr ? arr[i] : city.transit.access(((i % F) + 0.5) * (SIZE / F) - HALF, (Math.floor(i / F) + 0.5) * (SIZE / F) - HALF), c = V.ramp(field === 'land' ? (q - 0.12) * 1.45 : q * (field === 'noise' ? 1.4 : 1)); im.data[i * 4] = c[0]; im.data[i * 4 + 1] = c[1]; im.data[i * 4 + 2] = c[2]; im.data[i * 4 + 3] = 255 * Math.min(0.86, field === 'land' ? 0.8 : 0.14 + q * 2.2); }
      this.fx.putImageData(im, 0, 0); x.imageSmoothingEnabled = true; x.drawImage(this.f, 0, 0, N, N);
    }
    const P = (a) => (a + HALF) * K;
    const roads = (color) => { x.lineCap = 'round'; for (const s of city.net.segs.values()) { const c = color(s); if (!c) continue; x.strokeStyle = c; x.lineWidth = Math.max(3, (ROADS[s.type].hw * 2 + 1) * K); x.beginPath(); x.moveTo(P(s.px[0]), P(s.pz[0])); for (let i = 1; i <= s.n; i++) x.lineTo(P(s.px[i]), P(s.pz[i])); x.stroke(); } };
    const blds = (color) => { for (const b of city.buildings.values()) { const c = color(b); if (!c) continue; x.save(); x.translate(P(b.x), P(b.z)); x.rotate(-b.angle); x.fillStyle = c; x.fillRect(-b.hw * K - 0.4, -b.hd * K - 0.4, b.hw * 2 * K + 0.8, b.hd * 2 * K + 0.8); x.restore(); } };
    const cov = (s) => { const c = s?.cov; if (!c) return 0; return V.cov === 'edu' ? c.school * 0.4 + c.college * 0.3 + c.university * 0.3 : c[V.cov]; };
    if (v === 'traffic') { roads((s) => css(V.ramp(s.cong * 1.5))); }
    else if (V.cov) { roads((s) => (ROADS[s.type].zone ? css(V.ramp(cov(s))) : null)); blds((b) => (b.def ? (b.def.cover === V.cov || (V.cov === 'edu' && b.def.cat === 'education') ? '#e6a01f' : css(NONE, 0.5)) : v === 'police' && b.crime > 0.42 ? css(BAD) : css(V.ramp(cov(city.net.segs.get(b.seg)))))); }
    else if (v === 'power' || v === 'water') { roads((s) => (s.fixed ? null : css([196, 200, 196], 0.9))); blds((b) => { if (b.def && b.def.cat === v) return '#2f7fb8'; if (b.built < 1) return css(NONE, 0.7); if (v === 'power') return css(b.power ? OK : BAD); if (b.foul) return '#b8862f'; return css(b.water && b.sewage ? OK : BAD); }); }
    else if (v === 'waste') { roads(() => css([196, 200, 196], 0.7)); blds((b) => (b.def?.store ? '#2f7fb8' : css(V.ramp(b.trash / ((b.cap ? b.cap * 0.8 : (b.jobs || 4) * 1.3) + 3))))); }
    else if (v === 'happy') { blds((b) => (b.def ? css(NONE, 0.5) : css(V.ramp(b.happy / 100)))); }
    else if (v === 'level') { blds((b) => (b.def ? css(NONE, 0.5) : css(V.ramp((b.level - 1) / 4)))); }
    else if (v === 'zones') { blds((b) => (b.def ? css(NONE, 0.7) : ZONES[b.zone].color)); }
    else if (v === 'transit') { roads(() => css([196, 200, 196], 0.55)); blds((b) => (b.def?.cat === 'transit' ? '#e6a01f' : null)); }
    this.tex.needsUpdate = true;
  }
}
