// Plays the game on its own: lays blocks when there is demand, adds services when they run short.
// node scripts/automayor.mjs [map] [months]
import { Mayor } from './mayor.mjs';
import { TIERS, SERVICES, ZONE_UNLOCK } from '../js/sim/catalog.js';

const B = 88;
export class AutoMayor extends Mayor {
  constructor(opts) {
    super(opts); const c = this.c; c.money += 15000; // what the starter goals pay a player
    this.gx = c.gate.x; this.gz = c.gate.z; this.edges = new Set(); this.blocks = new Map(); this.queue = []; this.when = [0]; this.every = opts.every || 3; this.trace = opts.trace;
    const L = []; for (let j = 0; j < 9; j++) for (let i = -6; i < 7; i++) L.push([i, j]); L.sort((p, q) => this._far(p) - this._far(q)); this.order = L; c.on('tier', () => this.when.push(c.time / 240));
  }
  _far([i, j]) { return Math.hypot(i + 0.5, j * 1.05) + (i > 0 ? 0.3 : 0); }
  P(i, j) { return [this.gx + i * B, this.gz - 26 - j * B]; }
  edge(i, j, k, l) { const id = [i, j, k, l].join(); if (this.edges.has(id)) return true; const [mx, mz] = [(this.P(i, j)[0] + this.P(k, l)[0]) / 2, (this.P(i, j)[1] + this.P(k, l)[1]) / 2], q = this.c.net.nearest(mx, mz, 8); if (q && q.d < 3) { this.edges.add(id); return true; } const spine = i === 0 && k === 0 && this.c.unlocked(1), r = this.road(spine ? 'avenue' : 'street', [this.P(i, j), this.P(k, l)]); if (r) { this.edges.add(id); return true; } return false; }
  fits([i, j]) { const T = this.c.terrain, [x, z] = this.P(i, j); let lo = 1e9, hi = -1e9; for (let a = 0; a <= B; a += 22) for (let b = 0; b <= B; b += 22) { if (!T.inside(x + a, z - b, 30)) return false; const h = T.baseAt(x + a, z - b); lo = Math.min(lo, h); hi = Math.max(hi, h); } return lo > 1.5 && hi - lo < 14; }
  open(kind, zone) {
    const c = this.c, cand = this.order.filter((b) => !this.blocks.has(b.join()) && this.fits(b)); if (!cand.length) return false;
    // Industry stays east by the highway; homes go west; shops near the spine.
    const ok = (b) => (kind === 'I' ? b[0] >= 2 && b[1] <= 5 : kind === 'O' || kind === 'C' ? Math.abs(b[0] + 0.5) < 2 : b[0] < 1 || b[1] > 5), near = ([i, j]) => this.blocks.size === 0 || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => this.blocks.has([i + a, j + b].join())), b = cand.find((q) => ok(q) && near(q)) || cand.find(near); if (!b) return false;
    const [i, j] = b; if (c.money < B * 4 * 9 + 400) return false; this.blocks.set(b.join(), kind);
    // Always link through to the spine first.
    for (let k = 0; k < Math.max(1, j); k++) this.edge(0, k, 0, k + 1); const s = [[i, j, i + 1, j], [i + 1, j, i + 1, j + 1], [i, j + 1, i + 1, j + 1], [i, j, i, j + 1]]; for (const e of s) this.edge(...e);
    const [x, z] = this.P(i, j); this.zoneBlock(x, z, zone); this.last = [x + B / 2, z - B / 2]; return true;
  }
  zoneBlock(x, z, zone) { return this.zone(zone, x, z - B, x + B, z); }
  vacant(cat) { const c = this.c; c.lotsVer = -1; const z = { R: [1, 2], C: [3, 4], I: [5], O: [6] }[cat]; let n = 0; for (const q of c.cells.cells.values()) if (z.includes(q.zone) && !q.bld && q.row === 0 && c.cells.lot(q, 3, 3, c.rng)?.w > 2) n++; return n; }
  /** Put a service near a point, always inside a block so that later streets stay clear. */
  build(key, x, z) {
    const c = this.c, d = SERVICES[key]; if (!c.unlocked(d.unlock) || c.money < d.cost + 1500) return null; const r = Math.max(d.w, d.d) * 4 + 3, off = (v, o) => { const m = ((v - o) % B + B) % B; return m > r && m < B - r; }, clean = key === 'tower';
    for (let q = 0; q < 620; q += 11) for (let a = 0; a < (q ? 14 : 1); a++) { const p = c.planService(key, x + Math.cos(a * 0.449) * q, z + Math.sin(a * 0.449) * q); if (!p.ok || !p.snapped || p.demolish.length > (c.pop > 600 ? 2 : 0) || (r < 42 && !(off(p.x, this.gx) && off(p.z, this.gz - 26))) || (clean && c.field(c.pollution, p.x, p.z) > 0.05)) continue; return c.placeService(p); }
    return null;
  }
  has(key) { for (const b of this.c.services()) if (b.key === key) return b; return null; }
  think() {
    const c = this.c, u = c.util, net = c.ledger.net, cx = this.gx, cz = this.gz - 100, d = c.demand;
    if (!this.blocks.size) { this.road('street', [[this.gx, this.gz], this.P(0, 0)]); this.shore('outfall'); this.open('R', 1); this.util = [cx - 30, cz]; this.build('windmill', cx + 30, cz); this.build('tower', cx - 30, cz); return; }
    const [ux, uz] = this.util;
    if (u.power < u.powerUse * 1.2 + 2) { if (!(c.unlocked(1) && net > 400 && this.build('coal', this.gx + 5 * B, this.gz - 60))) this.build('windmill', ux, uz); }
    if (u.water < u.waterUse * 1.15 + 60) this.build('tower', ux, uz); if (u.sewage < u.sewageUse * 1.15 + 60) this.shore('outfall');
    let dirty = 0; for (const b of c.buildings.values()) if (b.issue & 64) dirty++; const more = dirty > c.buildings.size * 0.02 && c.time > (this._dirt || 0); if (more) this._dirt = c.time + 200;
    if (c.pop > 90 && (more || !u.storeMax || u.store > u.storeMax * 0.8)) this.build('landfill', this.gx + 4 * B, this.gz - 60);
    if (net > 60) {
      const poor = (k, t) => { let w = null, s = 1e9; for (const b of c.buildings.values()) if (b.zone && b.zone <= 4 && b.seg) { const v = c.cov(b, k); if (v < t && v < s) { s = v; w = b; } } return w; };
      for (const [k, key, pop, m] of [['health', 'clinic', 250, 260], ['fire', 'firehouse', 180, 260], ['school', 'school', 320, 320], ['police', 'police', 700, 270], ['college', 'college', 1500, 760], ['university', 'university', 5200, 2100]]) if (c.pop > pop && net > m * 0.8) { const w = poor(k, 0.25); if (w && this.build(key, w.x, w.z)) return; const s = c.serve; if (s && s.cap[k] !== undefined && s.need[k] > s.cap[k] * 0.95 && this.build(key, cx - 2 * B, cz - 2 * B)) return; }
      if (net > 200 && this.rnd() < 0.5) { let w = null, s = 0.35; for (const b of c.buildings.values()) if (b.zone && b.zone <= 2 && (b.prk || 0) < s) { s = b.prk || 0; w = b; } if (w) this.build(net > 900 && c.unlocked(1) ? 'plaza' : 'playground', w.x, w.z); }
      if (c.unlocked(2) && !this.has('townhall') && net > 500) this.build('townhall', cx, cz - B);
    }
    const reserve = c.pop < 100 ? 3000 : c.pop < 2000 ? 1500 : 5000;
    if (c.money > reserve) for (const k of ['I', 'C', 'R', 'O']) if (d[k] > 28 && this.vacant(k) < (k === 'R' ? 8 : 5)) { const z = { R: c.unlocked(ZONE_UNLOCK[2]) && this.rnd() < 0.55 ? 2 : 1, C: c.unlocked(ZONE_UNLOCK[4]) && this.rnd() < 0.5 ? 4 : 3, I: 5, O: 6 }[k]; if (c.unlocked(ZONE_UNLOCK[z])) this.open(k, z); }
  }
  rnd() { return (this._r ||= this.c.rng).next(); }
  /** Find a waterside spot; the first call also runs a lane out to the nearest shore. */
  shore(key) {
    const T = this.c.terrain, c = this.c; let best = null, bd = 1e9;
    for (let x = -980; x < 980; x += 14) for (let z = -900; z < this.gz; z += 14) { const h = T.baseAt(x, z); if (h < 0.3 || h > 2.2) continue; const q = c.net.nearest(x, z, 120, (s) => !s.fixed); if (q && q.d < bd) { const p = c.planService(key, x, z); if (p.ok && !p.demolish.length) { bd = q.d; best = p; } } }
    if (best) return c.placeService(best); if (this._sh) return null; this._sh = 1;
    for (const j of [1, 2, 3, 4]) for (const s of [1, -1]) { const [x0, z] = this.P(0, j); let x = x0; while (Math.abs(x - x0) < 900 && T.baseAt(x, z) > 2) x += 6 * s; if (Math.abs(x - x0) >= 520) continue; for (let k = 0; k < j; k++) this.edge(0, k, 0, k + 1); if (this.road('lane', [[x0, z], [x - s * 16, z]])) return this.shore(key); }
    // Nothing to either side: carry the main street on until it meets the water.
    const [x, z0] = this.P(0, 0); let z = z0; while (z > -960 && T.baseAt(x, z) > 2) z -= 6; if (z > -960 && this.road('street', [[x, z0], [x, z + 16]])) return this.shore(key);
    return null;
  }
  play(months, log) { const end = this.c.time + months * 240; let n = Math.floor(this.c.time / 240); while (this.c.time < end) { this.run(this.every); this.think(); const m = Math.floor(this.c.time / 240); if (log && m !== n && m % log === 0) { n = m; console.log(this.status()); } } }
}
if (process.argv[1]?.endsWith('automayor.mjs')) { const m = new AutoMayor({ map: process.argv[2] || 'valley' }), t = Date.now(); m.play(+process.argv[3] || 12, +process.argv[4] || 2); console.log('tiers at months', m.when.map((v) => v.toFixed(1)).join(' '), '\nblocks', m.blocks.size, 'fails', m.fails.length, m.fails.slice(-5), `${((Date.now() - t) / 1000).toFixed(1)} s`); }
