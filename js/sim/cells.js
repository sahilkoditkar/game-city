// Buildable frontage: rows of 8 m cells laid out along both sides of each road.
import { rectsOverlap, clamp } from '../core/util.js';
import { ROADS, BRIDGE_GAP } from './roads.js';

export const CELL = 8;
export const DEPTH = 4;

export const ZONES = [
  { id: 0, key: 'none', name: 'Unzoned' },
  { id: 1, key: 'rl', name: 'Low homes', cat: 'R', color: '#f2d04b', hint: 'Houses and gardens. Quiet, roomy, light on services.' },
  { id: 2, key: 'rh', name: 'Apartments', cat: 'R', color: '#e8963a', hint: 'Blocks and towers. Many homes on little land.' },
  { id: 3, key: 'cl', name: 'Local shops', cat: 'C', color: '#ef7d74', hint: 'Shops and cafés that serve nearby homes.' },
  { id: 4, key: 'ch', name: 'Downtown retail', cat: 'C', color: '#c93b3f', hint: 'Department stores and hotels. Busy and loud.' },
  { id: 5, key: 'in', name: 'Industry', cat: 'I', color: '#9a72c7', hint: 'Plenty of jobs, plenty of lorries. Pollutes the ground.' },
  { id: 6, key: 'of', name: 'Offices', cat: 'O', color: '#4a8fd6', hint: 'Clean jobs for educated workers.' },
];

export class CellGrid {
  constructor(net) {
    this.net = net;
    this.cells = new Map();       // id -> cell
    this.bySeg = new Map();       // segment id -> cells
    this.grid = new Map();        // position hash -> cells
    this.nextId = 1;
    this.version = 0;
  }
  _key(x, z) { return (Math.floor(x / 16) + 512) * 1024 + Math.floor(z / 16) + 512; }
  _put(c) {
    this.cells.set(c.id, c);
    let l = this.bySeg.get(c.seg); if (!l) this.bySeg.set(c.seg, (l = [])); l.push(c);
    const k = this._key(c.x, c.z); let g = this.grid.get(k); if (!g) this.grid.set(k, (g = [])); g.push(c);
  }
  _dropSeg(id) {
    const l = this.bySeg.get(id); if (!l) return [];
    this.bySeg.delete(id);
    for (const c of l) {
      this.cells.delete(c.id);
      const k = this._key(c.x, c.z), g = this.grid.get(k); g.splice(g.indexOf(c), 1); if (!g.length) this.grid.delete(k);
    }
    return l;
  }
  near(x, z, r, fn) {
    for (let i = Math.floor((x - r) / 16); i <= Math.floor((x + r) / 16); i++)
      for (let j = Math.floor((z - r) / 16); j <= Math.floor((z + r) / 16); j++) {
        const g = this.grid.get((i + 512) * 1024 + j + 512); if (!g) continue;
        for (const c of g) if ((c.x - x) ** 2 + (c.z - z) ** 2 <= r * r) fn(c);
      }
  }

  /** Rebuild the cells of every road that touches the box. `occupied` tells which building covers a point. */
  rebuild(box, occupied) {
    const net = this.net, pad = 46;
    const ids = new Set(net.hash.query(box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad));
    const old = [];
    for (const id of [...this.bySeg.keys()]) if (ids.has(id) || !net.segs.has(id)) old.push(...this._dropSeg(id));
    const zoneAt = new Map();
    for (const c of old) if (c.zone) { const k = this._key(c.x, c.z); let l = zoneAt.get(k); if (!l) zoneAt.set(k, (l = [])); l.push(c); }
    const oldZone = (x, z) => {
      let best = 6.2, zn = 0;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const l = zoneAt.get(this._key(x + i * 16, z + j * 16)); if (!l) continue;
        for (const c of l) { const d = Math.hypot(c.x - x, c.z - z); if (d < best) { best = d; zn = c.zone; } }
      }
      return zn;
    };
    const cand = [];
    for (const id of ids) {
      const s = net.segs.get(id), T = ROADS[s.type]; if (!T.zone) continue;
      const cols = Math.floor((s.len + 0.6) / CELL); if (!cols) continue;
      const cw = s.len / cols, p = {};
      for (let side = -1; side <= 1; side += 2) for (let i = 0; i < cols; i++) {
        net.posAt(s, (i + 0.5) * cw, p);
        const g = net.terrain.baseAt(p.x, p.z);
        if (p.y - g > BRIDGE_GAP) continue;
        const rx = -p.tz * side, rz = p.tx * side, ang = Math.atan2(-rx, -rz);
        for (let row = 0; row < DEPTH; row++) {
          const off = T.hw + (row + 0.5) * CELL + 0.2;
          cand.push({ id: 0, seg: id, side, col: i, row, x: p.x + rx * off, z: p.z + rz * off, y: p.y, angle: ang, hw: CELL / 2, hd: CELL / 2, zone: 0, bld: 0 });
        }
      }
    }
    // The front two rows win ground from the back rows, whichever road they belong to,
    // so every corner goes to one street or the other in plots deep enough to use.
    cand.sort((a, b) => (a.row >> 1) - (b.row >> 1) || a.seg - b.seg || a.col - b.col || a.row - b.row);
    const blocked = new Set();
    for (const c of cand) {
      const col = c.seg * 512 + c.col * 2 + (c.side > 0 ? 1 : 0);
      if (blocked.has(col)) continue;
      if (!this._fits(c)) { blocked.add(col); continue; }
      c.id = this.nextId++;
      c.zone = oldZone(c.x, c.z);
      c.bld = occupied(c.x, c.z);
      this._put(c);
    }
    this.version++;
  }
  _fits(c) {
    const net = this.net, T = net.terrain;
    if (!T.inside(c.x, c.z, 8)) return false;
    if (T.baseAt(c.x, c.z) < 0.9) return false;
    if (Math.abs(T.baseAt(c.x, c.z) - c.y) > 9) return false;
    const ca = Math.cos(c.angle) * 3.5, sa = Math.sin(c.angle) * 3.5;
    const pts = [[c.x, c.z], [c.x + ca + sa, c.z - sa + ca], [c.x - ca + sa, c.z + sa + ca], [c.x + ca - sa, c.z - sa - ca], [c.x - ca - sa, c.z + sa - ca]];
    for (const id of net.hash.query(c.x - 24, c.z - 24, c.x + 24, c.z + 24)) {
      const s = net.segs.get(id), hw = ROADS[s.type].hw;
      const own = id === c.seg;
      for (const p of pts) {
        const q = net.nearestOnSeg(s, p[0], p[1]);
        if (q.d < hw - (own ? 0.6 : 0.2) && Math.abs(q.y - T.baseAt(p[0], p[1])) < 12) return false;
      }
    }
    let ok = true;
    this.near(c.x, c.z, 11.4, (o) => {
      if (!ok) return;
      const d = Math.hypot(o.x - c.x, o.z - c.z);
      if (d < 6.7 || rectsOverlap(o, c, 0.75)) ok = false;
    });
    return ok;
  }

  /** Mark or free the cells under a building's footprint. */
  occupy(b, id) {
    const r = Math.hypot(b.hw, b.hd) + 6, ca = Math.cos(b.angle), sa = Math.sin(b.angle);
    this.near(b.x, b.z, r, (c) => {
      const dx = c.x - b.x, dz = c.z - b.z;
      if (Math.abs(dx * ca - dz * sa) < b.hw + 1.4 && Math.abs(dx * sa + dz * ca) < b.hd + 1.4) { if (id || c.bld === b.id) c.bld = id; }
    });
    this.version++;
  }

  /** Find a tidy free lot around a front-row cell. Returns null if nothing sensible fits. */
  lot(cell, wPref, dPref, rng) {
    const list = this.bySeg.get(cell.seg); if (!list) return null;
    const tab = new Map();
    for (const c of list) if (c.side === cell.side) tab.set(c.col * 8 + c.row, c);
    const free = (col, row) => { const c = tab.get(col * 8 + row); return c && !c.bld && c.zone === cell.zone ? c : null; };
    const deep = (col) => { let k = 0; while (k < dPref && free(col, k)) k++; return k; };
    if (deep(cell.col) < 2) return null;
    let a = cell.col, b = cell.col;
    while (deep(a - 1) > 1) a--;
    while (deep(b + 1) > 1) b++;
    const run = b - a + 1;
    let w = Math.min(run, wPref);
    if (run - w === 1) w = run <= 4 ? run : w - 1;
    if (w < 2 && !(cell.zone === 1 || rng.chance(0.25))) return null;
    w = clamp(w, 1, 5);
    // Work inwards from whichever end of the run is nearer, so gaps stay closed.
    const c0 = cell.col - a < b - cell.col ? a : b - w + 1;
    let d = dPref;
    const used = [];
    for (let i = c0; i < c0 + w; i++) d = Math.min(d, deep(i));
    let x = 0, z = 0, y = 0, sx = 0, sz = 0;
    for (let i = c0; i < c0 + w; i++) {
      const f = free(i, 0); y += f.y; sx += Math.sin(f.angle); sz += Math.cos(f.angle);
      for (let k = 0; k < d; k++) { const c = free(i, k); used.push(c); x += c.x; z += c.z; }
    }
    return { x: x / used.length, z: z / used.length, y: y / w, angle: Math.atan2(sx, sz), w, d, hw: w * CELL / 2 - 0.05, hd: d * CELL / 2 - 0.05, seg: cell.seg, cells: used };
  }
}
