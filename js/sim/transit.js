// Bus and metro lines.
import { lerp } from '../core/util.js';
import { ROADS } from './roads.js';

export const LINE_COLORS = ['#e2574c', '#2f8fd0', '#e9a820', '#3fa36b', '#8a5cc2', '#e07fae', '#3bb0b5', '#a3713b'];
const BUS_SEATS = 34, TRAIN_SEATS = 260;

export class Transit {
  constructor(city) { this.city = city; this.lines = []; this.nextId = 1; this.links = new Set(); this.recent = 0; }

  get busLimit() { let n = 0; for (const b of this.city.services()) if (b.def.buses && b.built >= 1) n += Math.round(b.def.buses * this.city.eff('transit')); return n; }
  get busCount() { return this.lines.reduce((s, l) => s + (l.mode === 'bus' ? l.want : 0), 0); }

  /** Where on a road would a stop go? */
  stopAt(x, z) {
    const net = this.city.net, p = net.nearest(x, z, 26, (s) => ROADS[s.type].zone); if (!p) return null;
    const s = p.seg, T = ROADS[s.type], d = Math.min(Math.max(p.s, s.trimA + 6), s.len - s.trimB - 6);
    if (d < s.trimA || d > s.len - s.trimB) return null;
    const q = net.posAt(s, d, {}), side = (x - q.x) * -q.tz + (z - q.z) * q.tx >= 0 ? 1 : -1;
    const dir = T.oneway ? 1 : side, off = (T.hw - Math.max(1, T.walk * 0.5)) * side;
    return { seg: s.id, s: d, dir, side, x: q.x - q.tz * off, z: q.z + q.tx * off, y: q.y, rx: q.x, rz: q.z, ang: Math.atan2(q.tx * dir, q.tz * dir) };
  }

  addLine(mode, stops) {
    const l = { id: this.nextId++, mode, color: LINE_COLORS[(this.nextId - 2) % LINE_COLORS.length], name: (mode === 'bus' ? 'Bus ' : 'Metro ') + (this.lines.filter((q) => q.mode === mode).length + 1), stops, want: mode === 'bus' ? Math.max(2, Math.min(4, Math.ceil(stops.length / 2))) : 3, buses: [], riders: 0, load: 0, t: 0, ok: true };
    this.lines.push(l);
    this.relink();
    this.city.emit('transit');
    return l;
  }
  removeLine(id) {
    const i = this.lines.findIndex((l) => l.id === id); if (i < 0) return;
    for (const v of [...this.lines[i].buses]) this.city.traffic.remove(v);
    this.lines.splice(i, 1); this.relink(); this.city.emit('transit');
  }
  /** Roads moved: find every stop's road again. */
  relocate() {
    let changed = false;
    for (const l of [...this.lines]) {
      if (l.mode === 'bus') {
        const n = l.stops.length;
        l.stops = l.stops.map((s) => { const q = this.stopAt(s.x, s.z); return q && Math.hypot(q.x - s.x, q.z - s.z) < 14 ? q : null; }).filter(Boolean);
        if (l.stops.length !== n) { changed = true; for (const v of [...l.buses]) this.city.traffic.remove(v); }
      } else {
        const n = l.stops.length; l.stops = l.stops.filter((s) => this.city.buildings.has(s.b)); if (l.stops.length !== n) changed = true;
      }
      if (l.stops.length < 2) { this.removeLine(l.id); changed = true; }
    }
    if (changed) { this.relink(); this.city.emit('transit'); }
  }
  relink() {
    this.links.clear();
    for (const a of this.lines) for (const b of this.lines) if (a.id < b.id) {
      if (a.stops.some((p) => b.stops.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 110))) this.links.add(a.id + ':' + b.id);
    }
  }
  capacity(l) { return l.mode === 'bus' ? l.buses.length * BUS_SEATS : l.want * TRAIN_SEATS; }

  _reach(l, x, z) {
    const r = l.mode === 'bus' ? 240 : 420; let best = r, k = -1;
    l.stops.forEach((s, i) => { const d = Math.hypot(s.x - x, s.z - z); if (d < best) { best = d; k = i; } });
    return k;
  }
  /** Will this trip go by public transport? Records the riders if so. */
  tryTrip(ax, az, bx, bz, people, roll) {
    if (!this.lines.length) return false;
    const free = this.city.ordinances.freefares, from = [], to = [];
    for (const l of this.lines) {
      if (!l.ok || l.load > this.capacity(l)) continue;
      const a = this._reach(l, ax, az), b = this._reach(l, bx, bz);
      if (a >= 0) from.push([l, a]); if (b >= 0) to.push([l, b]);
    }
    let pick = null, p = 0;
    for (const [l, a] of from) for (const [m, b] of to) {
      let c = 0;
      if (l === m) { if (a !== b) c = l.mode === 'metro' ? 0.78 : 0.56; }
      else if (this.links.has(Math.min(l.id, m.id) + ':' + Math.max(l.id, m.id))) c = l.mode === 'metro' || m.mode === 'metro' ? 0.55 : 0.36;
      if (c > p) { p = c; pick = [l, m]; }
    }
    if (free) p = Math.min(0.92, p * 1.5);
    if (!pick || roll > p) return false;
    for (const l of new Set(pick)) { l.load += people; l.count = (l.count || 0) + people; }
    this.recent += people;
    return true;
  }
  /** Transit access at a point, 0 to 1. */
  access(x, z) {
    let v = 0;
    for (const l of this.lines) { const r = l.mode === 'bus' ? 240 : 420; for (const s of l.stops) { const d = Math.hypot(s.x - x, s.z - z); if (d < r) v = Math.max(v, (l.mode === 'bus' ? 0.7 : 1) * (1 - (d / r) ** 2)); } }
    return v;
  }

  update(dt) {
    const city = this.city, limit = this.busLimit; let used = 0;
    for (const l of this.lines) {
      l.load *= Math.exp(-dt / 40);
      l.t += dt; if (l.t >= 10) { l.riders = lerp(l.riders, ((l.count || 0) / l.t) * city.MONTH, l.riders ? 0.25 : 1); l.count = 0; l.t = 0; }
      if (l.mode === 'metro') { l.ok = true; continue; }
      const want = Math.min(l.want, Math.max(0, limit - used)); used += want;
      l.ok = want > 0;
      if (l.buses.length > want) city.traffic.remove(l.buses[0]);
      l.cool = (l.cool || 0) - dt;
      if (l.buses.length < want && l.cool <= 0) { l.cool = 6; this._launch(l); }
    }
  }
  _launch(l) {
    // Start from the stop with the longest wait for a bus.
    let k = 0, far = -1;
    l.stops.forEach((s, i) => { let d = 1e9; for (const b of l.buses) d = Math.min(d, (i - b.data.i + l.stops.length) % l.stops.length); if (d > far) { far = d; k = i; } });
    const a = l.stops[k], ni = (k + 1) % l.stops.length, b = l.stops[ni];
    const v = this.city.traffic.spawn('bus', { seg: a.seg, s: a.s, dir: a.dir }, { seg: b.seg, s: b.s, dir: b.dir, x: b.rx, z: b.rz }, {
      urgent: false, tint: l.color, data: { line: l.id, i: ni, at: false },
      onDone: (bus) => this._arrive(l, bus), onGone: (bus) => { const i = l.buses.indexOf(bus); if (i >= 0) l.buses.splice(i, 1); },
    });
    if (v) l.buses.push(v);
  }
  _arrive(l, v) {
    if (!v.data.at) { v.data.at = true; v.hold = 3.2; return; }
    v.data.at = false;
    v.data.i = (v.data.i + 1) % l.stops.length;
    const b = l.stops[v.data.i];
    if (!b || !this.city.traffic.redirect(v, { seg: b.seg, s: b.s, dir: b.dir, x: b.rx, z: b.rz })) this.city.traffic.remove(v);
  }

  save() { return { nextId: this.nextId, lines: this.lines.map((l) => ({ id: l.id, mode: l.mode, color: l.color, name: l.name, want: l.want, riders: Math.round(l.riders), stops: l.stops.map((s) => (l.mode === 'bus' ? [Math.round(s.x * 10) / 10, Math.round(s.z * 10) / 10] : [s.b])) })) }; }
  load(d) {
    this.nextId = d.nextId; this.lines = [];
    for (const l of d.lines) {
      const stops = l.stops.map((s) => { if (l.mode === 'bus') return this.stopAt(s[0], s[1]); const b = this.city.buildings.get(s[0]); return b && { b: b.id, x: b.x, z: b.z, y: b.y }; }).filter(Boolean);
      if (stops.length >= 2) this.lines.push({ ...l, stops, buses: [], load: 0, t: 0, ok: true });
    }
    this.relink();
  }
}
