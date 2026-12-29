// Road graph: nodes joined by quadratic curves that may bend, climb and bridge.
import { Emitter, SpatialHash, RNG, clamp, lerp, wrapAngle, TAU } from '../core/util.js';
import { WATER, HALF } from './terrain.js';

/**
 * hw      half of the full width, pavements included
 * walk    pavement width on each side
 * lanes   lanes per direction (or in total when one-way)
 * speed   free-flow speed, m/s
 * cost    dollars per metre; upkeep is dollars per metre per month
 */
export const ROADS = {
  lane:      { name: 'Country lane',     hw: 4.6, walk: 0,   lanes: 1, lw: 3.4, median: 0, speed: 9,  cost: 5,  upkeep: 0.1, zone: true,  noise: 0.4, unlock: 0, note: 'Cheap and slow. Good for the edge of town.' },
  street:    { name: 'Street',           hw: 6.8, walk: 2.4, lanes: 1, lw: 3.5, median: 0, speed: 12, cost: 9, upkeep: 0.16, zone: true,  noise: 0.7, unlock: 0, note: 'One lane each way with pavements.' },
  oneway:    { name: 'One-way street',   hw: 6.8, walk: 2.4, lanes: 2, lw: 3.5, median: 0, speed: 12, cost: 10, upkeep: 0.16, zone: true,  noise: 0.7, oneway: true, unlock: 1, note: 'Two lanes, one direction. Drawn in the direction of travel.' },
  avenue:    { name: 'Avenue',           hw: 11,  walk: 3,   lanes: 2, lw: 3.5, median: 1.6, speed: 15, cost: 20, upkeep: 0.34, zone: true,  noise: 1.0, unlock: 1, note: 'Two lanes each way. Signals at junctions.' },
  boulevard: { name: 'Boulevard',        hw: 16,  walk: 3.4, lanes: 3, lw: 3.5, median: 4, speed: 17, cost: 36, upkeep: 0.6, zone: true,  noise: 1.2, unlock: 3, trees: true, note: 'Three lanes each way around a planted median.' },
  ramp:      { name: 'Slip road',        hw: 3.8, walk: 0,   lanes: 1, lw: 4,   median: 0, speed: 17, cost: 18, upkeep: 0.3, zone: false, noise: 1.0, oneway: true, fast: true, unlock: 2, note: 'One-way, single lane. Joins highways at shallow angles.' },
  highway:   { name: 'Highway',          hw: 6.6, walk: 0,   lanes: 2, lw: 3.8, median: 0, speed: 27, cost: 40, upkeep: 0.64, zone: false, noise: 1.8, oneway: true, fast: true, unlock: 2, note: 'One-way, fast, no frontage. Build one each way.' },
};

export const BRIDGE_GAP = 3.5;     // road this far above ground becomes a bridge
const LINK_DY = 3.2;               // roads closer than this vertically will join
const CLEAR_DY = 4.9;              // and further than this may pass over each other
const MAX_PIECE = 96;
const MAX_GRADE = 0.2;

const NAMES = ('Alder Ash Aster Barley Beacon Bellamy Birch Bracken Bramble Bridge Briar Brook Calder Candlewick Canning Cedar Chandler Chapel Clover Cobbler Cooper Copper Corn Cotter Cresset Dahlia Dairy Dove Drover Elder Elm Fairfield Fennel Fern Ferry Finch Forge Foundry Foxglove Garnet Gorse Granary Hawthorn Hazel Heather Heron Hollin Hopper Juniper Kestrel Kiln Lantern Larch Linden Lock Lupin Mallow Maple Marigold Marsh Mason Meadow Mercer Mill Millrace Miller Mint Moss Nettle Nettlefield Oak Orchard Osprey Otter Pear Pippin Plover Poplar Priory Quarry Quill Ropewalk Rowan Rush Saffron Saltbox Sexton Shearwater Shuttle Sorrel Spindle Spring Starling Sycamore Tanner Teasel Thatcher Thistle Tilia Union Vesper Walnut Warbler Weaver Weir Wharf Wheelwright Willow Wren Yarrow Yew').split(' ');
const SUFFIX = { lane: ['Lane', 'Track', 'End'], street: ['Street', 'Street', 'Road', 'Row', 'Place'], oneway: ['Street', 'Row', 'Way'], avenue: ['Avenue', 'Road'], boulevard: ['Boulevard', 'Parade'], ramp: ['Slip'], highway: ['Highway'] };

export class RoadNetwork extends Emitter {
  constructor(terrain) {
    super();
    this.terrain = terrain;
    this.nodes = new Map();
    this.segs = new Map();
    this.hash = new SpatialHash(48);
    this.nextId = 1;
    this.rng = new RNG(terrain.seed ^ 0x77aa);
    this.usedNames = new Set();
    this.version = 0;
  }

  // ---- Raw graph edits ------------------------------------------------------
  addNode(x, y, z, extra) {
    const n = { id: this.nextId++, x, y, z, segs: [], arms: [], ...extra };
    this.nodes.set(n.id, n);
    return n;
  }
  addSeg(a, b, type, cx, cz, extra) {
    const s = { id: this.nextId++, a: a.id, b: b.id, type, cx, cz, name: '', fixed: false, trimA: 0, trimB: 0, cong: 0, flow: 0, ...extra };
    this.segs.set(s.id, s);
    a.segs.push(s.id); b.segs.push(s.id);
    return s;
  }
  _dropSeg(s) {
    this.segs.delete(s.id); this.hash.remove(s.id);
    for (const id of [s.a, s.b]) {
      const n = this.nodes.get(id); if (!n) continue;
      const i = n.segs.indexOf(s.id); if (i >= 0) n.segs.splice(i, 1);
    }
  }
  other(seg, nodeId) { return seg.a === nodeId ? seg.b : seg.a; }

  // ---- Geometry ---------------------------------------------------------------
  /** Resample a segment at even spacing: positions, tangents, heights. */
  _shape(s) {
    const A = this.nodes.get(s.a), B = this.nodes.get(s.b);
    const M = Math.max(6, Math.ceil(Math.hypot(B.x - A.x, B.z - A.z) / 3));
    const cum = new Float32Array(M + 1);
    let px = A.x, pz = A.z;
    for (let i = 1; i <= M; i++) {
      const t = i / M, u = 1 - t;
      const x = u * u * A.x + 2 * u * t * s.cx + t * t * B.x, z = u * u * A.z + 2 * u * t * s.cz + t * t * B.z;
      cum[i] = cum[i - 1] + Math.hypot(x - px, z - pz); px = x; pz = z;
    }
    const len = s.len = Math.max(0.01, cum[M]);
    const bend = Math.hypot(s.cx - (A.x + B.x) / 2, s.cz - (A.z + B.z) / 2);
    s.straight = bend < 0.4;
    const n = s.n = Math.max(2, Math.ceil(len / (s.straight ? 8 : 4)));
    s.ds = len / n;
    for (const k of ['px', 'py', 'pz', 'tx', 'tz', 'ts']) if (!s[k] || s[k].length !== n + 1) s[k] = new Float32Array(n + 1);
    let j = 0, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let i = 0; i <= n; i++) {
      const d = i * s.ds;
      while (j < M - 1 && cum[j + 1] < d) j++;
      const t = i === n ? 1 : (j + clamp((d - cum[j]) / (cum[j + 1] - cum[j] || 1))) / M, u = 1 - t;
      const x = u * u * A.x + 2 * u * t * s.cx + t * t * B.x, z = u * u * A.z + 2 * u * t * s.cz + t * t * B.z;
      let dx = 2 * u * (s.cx - A.x) + 2 * t * (B.x - s.cx), dz = 2 * u * (s.cz - A.z) + 2 * t * (B.z - s.cz);
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      s.px[i] = x; s.pz[i] = z; s.tx[i] = dx; s.tz[i] = dz; s.ts[i] = t;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const w = ROADS[s.type].hw;
    this.hash.add(s.id, x0 - w, z0 - w, x1 + w, z1 + w);
  }
  _slopeAway(node, seg) {
    const o = this.nodes.get(this.other(seg, node.id));
    if (node.segs.length === 1) return (o.y - node.y) / seg.len;
    if (node.segs.length === 2) {
      const s2 = this.segs.get(node.segs[0] === seg.id ? node.segs[1] : node.segs[0]);
      const p = this.nodes.get(this.other(s2, node.id));
      return (o.y - p.y) / (seg.len + s2.len);
    }
    return 0;
  }
  _profile(s) {
    const A = this.nodes.get(s.a), B = this.nodes.get(s.b), L = s.len;
    const ma = this._slopeAway(A, s) * L, mb = -this._slopeAway(B, s) * L;
    for (let i = 0; i <= s.n; i++) {
      const t = i / s.n, t2 = t * t, t3 = t2 * t;
      s.py[i] = (2 * t3 - 3 * t2 + 1) * A.y + (t3 - 2 * t2 + t) * ma + (-2 * t3 + 3 * t2) * B.y + (t3 - t2) * mb;
    }
  }
  /** Sort a node's arms and work out how far each road stops short of the centre. */
  _junction(node) {
    const arms = node.arms = node.segs.map((id) => {
      const s = this.segs.get(id), atA = s.a === node.id, i = atA ? 0 : s.n, k = atA ? 1 : -1;
      const dx = s.tx[i] * k, dz = s.tz[i] * k;
      return { seg: id, atA, dx, dz, ang: Math.atan2(dz, dx), hw: ROADS[s.type].hw, trim: 0 };
    }).sort((p, q) => p.ang - q.ang);
    const n = arms.length;
    node.smooth = false;
    if (n === 2) {
      const s0 = this.segs.get(arms[0].seg), s1 = this.segs.get(arms[1].seg);
      const off = Math.abs(Math.abs(wrapAngle(arms[1].ang - arms[0].ang)) - Math.PI);
      if (s0.type === s1.type && off < 0.62) {
        // Same road carrying on: share one mitred cross-section, no junction surface.
        node.smooth = true;
        const mx = arms[1].dx - arms[0].dx, mz = arms[1].dz - arms[0].dz, l = Math.hypot(mx, mz) || 1;
        arms[0].mx = -mx / l; arms[0].mz = -mz / l; arms[1].mx = mx / l; arms[1].mz = mz / l;
      } else if (off < 0.3) { arms[0].trim = arms[1].trim = 5; }
    }
    if (n >= 2 && !node.smooth) {
      for (let i = 0; i < n; i++) {
        const p = arms[i], q = arms[(i + 1) % n];
        let th = q.ang - p.ang; if (th <= 0) th += TAU;
        if (th >= Math.PI - 0.12) continue;
        const sn = Math.max(0.12, Math.sin(th)), cs = Math.cos(th), r = n >= 3 ? 3.4 : 2;
        p.trim = Math.max(p.trim, (q.hw + p.hw * cs) / sn + r);
        q.trim = Math.max(q.trim, (p.hw + q.hw * cs) / sn + r);
      }
    }
    for (const a of arms) {
      const s = this.segs.get(a.seg);
      a.trim = clamp(a.trim, 0, Math.min(30, s.len * 0.44));
      if (a.atA) { s.trimA = a.trim; s.miterA = a.mx !== undefined ? [a.mx, a.mz] : null; }
      else { s.trimB = a.trim; s.miterB = a.mx !== undefined ? [-a.mx, -a.mz] : null; }
    }
  }
  /** Recompute everything touched by the given node ids and announce it. */
  refresh(nodeIds) {
    const segs = new Set(), nodes = new Set();
    for (const id of nodeIds) { const n = this.nodes.get(id); if (n) { nodes.add(id); n.segs.forEach((s) => segs.add(s)); } }
    for (const id of segs) this._shape(this.segs.get(id));
    const prof = new Set(segs);
    for (const id of segs) { const s = this.segs.get(id); for (const e of [s.a, s.b]) { nodes.add(e); this.nodes.get(e).segs.forEach((q) => prof.add(q)); } }
    for (const id of prof) this._profile(this.segs.get(id));
    for (const id of nodes) this._junction(this.nodes.get(id));
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const id of prof) { const b = this.hash.boxes.get(id); x0 = Math.min(x0, b[0]); z0 = Math.min(z0, b[1]); x1 = Math.max(x1, b[2]); z1 = Math.max(z1, b[3]); }
    this.version++;
    this.emit('change', { box: [x0, z0, x1, z1], segs: prof, nodes });
  }

  posAt(s, d, out) {
    const f = clamp(d / s.ds, 0, s.n), i = Math.min(s.n - 1, Math.floor(f)), u = f - i;
    out.x = s.px[i] + (s.px[i + 1] - s.px[i]) * u; out.y = s.py[i] + (s.py[i + 1] - s.py[i]) * u; out.z = s.pz[i] + (s.pz[i + 1] - s.pz[i]) * u;
    let tx = s.tx[i] + (s.tx[i + 1] - s.tx[i]) * u, tz = s.tz[i] + (s.tz[i + 1] - s.tz[i]) * u;
    const l = Math.hypot(tx, tz) || 1; out.tx = tx / l; out.tz = tz / l;
    return out;
  }
  tAt(s, d) { const f = clamp(d / s.ds, 0, s.n), i = Math.min(s.n - 1, Math.floor(f)); return lerp(s.ts[i], s.ts[i + 1], f - i); }

  nearestOnSeg(s, x, z) {
    let best = 1e18, bs = 0, bx = 0, bz = 0, by = 0;
    for (let i = 0; i < s.n; i++) {
      const ax = s.px[i], az = s.pz[i], dx = s.px[i + 1] - ax, dz = s.pz[i + 1] - az;
      const u = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1));
      const qx = ax + dx * u, qz = az + dz * u, d = (qx - x) ** 2 + (qz - z) ** 2;
      if (d < best) { best = d; bs = (i + u) * s.ds; bx = qx; bz = qz; by = lerp(s.py[i], s.py[i + 1], u); }
    }
    return { seg: s, d: Math.sqrt(best), s: bs, x: bx, y: by, z: bz };
  }
  /** Closest road to a point. `filter` may veto segments. */
  nearest(x, z, r = 40, filter) {
    let best = null;
    for (const id of this.hash.query(x - r, z - r, x + r, z + r)) {
      const s = this.segs.get(id); if (filter && !filter(s)) continue;
      const p = this.nearestOnSeg(s, x, z);
      if (p.d <= r && (!best || p.d < best.d)) best = p;
    }
    return best;
  }
  nearestNode(x, z, r = 12) {
    let best = null, bd = r;
    for (const id of this.hash.query(x - r, z - r, x + r, z + r)) {
      const s = this.segs.get(id);
      for (const e of [s.a, s.b]) { const n = this.nodes.get(e), d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } }
    }
    return best;
  }
  isBridge(s, i) { return s.py[i] - this.terrain.baseAt(s.px[i], s.pz[i]) > BRIDGE_GAP; }

  // ---- Editing ------------------------------------------------------------------
  splitSeg(s, d, quiet) {
    const A = this.nodes.get(s.a), B = this.nodes.get(s.b), p = this.posAt(s, d, {}), t = this.tAt(s, d);
    const n = this.addNode(p.x, p.y, p.z);
    const c1x = lerp(A.x, s.cx, t), c1z = lerp(A.z, s.cz, t), c2x = lerp(s.cx, B.x, t), c2z = lerp(s.cz, B.z, t);
    const keep = { name: s.name, fixed: s.fixed, cong: s.cong, flow: s.flow };
    this._dropSeg(s);
    const s1 = this.addSeg(A, n, s.type, c1x, c1z, keep), s2 = this.addSeg(n, B, s.type, c2x, c2z, keep);
    this._shape(s1); this._shape(s2);
    this.emit('split', { old: s, first: s1, second: s2, at: d });
    if (!quiet) this.refresh([n.id, A.id, B.id]);
    return n;
  }
  removeSeg(id) {
    const s = this.segs.get(id); if (!s) return;
    const box = this.hash.boxes.get(id);
    this._dropSeg(s);
    this.emit('removed', { seg: s, box });
    const keep = [];
    for (const e of [s.a, s.b]) { const n = this.nodes.get(e); if (!n.segs.length) this.nodes.delete(e); else keep.push(e); }
    if (keep.length) this.refresh(keep); else this.version++;
    this.emit('change', { box, segs: new Set(), nodes: new Set() });
  }
  retype(id, type) {
    const s = this.segs.get(id); if (!s) return;
    const old = s.type;
    if (old === type && ROADS[type].oneway) { const a = s.a; s.a = s.b; s.b = a; }
    s.type = type;
    this.emit('retyped', { seg: s, old });
    this.refresh([s.a, s.b]);
  }

  newName(type) {
    for (let i = 0; i < 60; i++) {
      const nm = this.rng.pick(NAMES) + ' ' + this.rng.pick(SUFFIX[type]);
      if (!this.usedNames.has(nm)) { this.usedNames.add(nm); return nm; }
    }
    return this.rng.pick(NAMES) + ' ' + this.rng.pick(SUFFIX[type]) + ' ' + this.rng.int(2, 99);
  }

  /** What would the pointer attach to here? */
  snap(x, z, r = 11) {
    const n = this.nearestNode(x, z, r + 2);
    if (n) return { x: n.x, y: n.y, z: n.z, node: n.id };
    const p = this.nearest(x, z, r + 6);
    if (p && p.d < Math.max(r, ROADS[p.seg.type].hw)) {
      if (p.s < 12) { const q = this.nodes.get(p.seg.a); return { x: q.x, y: q.y, z: q.z, node: q.id }; }
      if (p.s > p.seg.len - 12) { const q = this.nodes.get(p.seg.b); return { x: q.x, y: q.y, z: q.z, node: q.id }; }
      return { x: p.x, y: p.y, z: p.z, seg: p.seg.id, s: p.s };
    }
    return null;
  }

  groundY(x, z, elev = 0) {
    const h = this.terrain.heightAt(x, z);
    return h < 1 ? Math.max(6 + elev, h + elev) : h + elev;
  }

  /**
   * Work out a new road without building it.
   * req: { type, a, b, cx, cz, elevA, elevB } with a and b as returned by snap() or { x, z }.
   */
  plan(req) {
    const T = ROADS[req.type], { a, b } = req;
    const res = { ok: false, err: '', req, stops: [], cost: 0, len: 0, bridge: 0, pts: null };
    const fail = (m) => { if (!res.err) res.err = m; return res; };
    const cx = req.cx ?? (a.x + b.x) / 2, cz = req.cz ?? (a.z + b.z) / 2;
    const at = (t) => { const u = 1 - t; return [u * u * a.x + 2 * u * t * cx + t * t * b.x, u * u * a.z + 2 * u * t * cz + t * t * b.z]; };
    const dir = (t) => { const u = 1 - t, dx = 2 * u * (cx - a.x) + 2 * t * (b.x - cx), dz = 2 * u * (cz - a.z) + 2 * t * (b.z - cz), l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    const M = Math.max(4, Math.ceil((Math.hypot(cx - a.x, cz - a.z) + Math.hypot(b.x - cx, b.z - cz)) / 3));
    const P = [], cum = [0];
    for (let i = 0; i <= M; i++) { const p = at(i / M); P.push(p); if (i) cum.push(cum[i - 1] + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1])); }
    const len = res.len = cum[M];
    const tOf = (d) => { let i = 0; while (i < M - 1 && cum[i + 1] < d) i++; return (i + clamp((d - cum[i]) / (cum[i + 1] - cum[i] || 1))) / M; };
    const ya = a.node || a.seg ? a.y : this.groundY(a.x, a.z, req.elevA || 0);
    const yb = b.node || b.seg ? b.y : this.groundY(b.x, b.z, req.elevB || 0);
    const ea = a.node || a.seg ? Math.max(0, ya - this.terrain.heightAt(a.x, a.z) > 3 ? ya - this.groundY(a.x, a.z) : 0) : req.elevA || 0;
    const eb = b.node || b.seg ? Math.max(0, yb - this.terrain.heightAt(b.x, b.z) > 3 ? yb - this.groundY(b.x, b.z) : 0) : req.elevB || 0;
    const yAt = (d) => { const f = d / len, p = at(tOf(d)); return d <= 0 ? ya : d >= len ? yb : this.groundY(p[0], p[1], lerp(ea, eb, f)); };
    const Y = cum.map((d) => yAt(d));
    // Ease the profile so that it honours both ends and a sensible gradient.
    const lim = (g) => {
      for (let i = 1; i < M; i++) Y[i] = clamp(Y[i], Y[i - 1] - g * (cum[i] - cum[i - 1]), Y[i - 1] + g * (cum[i] - cum[i - 1]));
      for (let i = M - 1; i > 0; i--) Y[i] = clamp(Y[i], Y[i + 1] - g * (cum[i + 1] - cum[i]), Y[i + 1] + g * (cum[i + 1] - cum[i]));
    };
    lim(0.13);
    const yInterp = (d) => { let i = 0; while (i < M - 1 && cum[i + 1] < d) i++; return lerp(Y[i], Y[i + 1], clamp((d - cum[i]) / (cum[i + 1] - cum[i] || 1))); };
    res.pts = P.map((p, i) => [p[0], Y[i], p[1]]);
    if (len < 14) return fail('Too short');
    if (T.oneway && T.fast && len < 24) return fail('Too short');
    for (const p of P) if (!this.terrain.inside(p[0], p[1], 8)) return fail('Outside the map');
    if (Math.abs(yb - ya) / len > MAX_GRADE) return fail('Too steep');

    // Where does it meet other roads?
    const stops = [{ d: 0, ...a }, { d: len, ...b }];
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    const pad = T.hw + 18, near = this.hash.query(x0 - pad, z0 - pad, x1 + pad, z1 + pad).map((id) => this.segs.get(id));
    const touches = (stop, s) => stop.seg === s.id || stop.node === s.a || stop.node === s.b;
    for (const s of near) {
      for (let i = 0; i < M; i++) {
        const [ax, az] = P[i], [bx, bz] = P[i + 1], rx = bx - ax, rz = bz - az;
        for (let k = 0; k < s.n; k++) {
          const cx2 = s.px[k], cz2 = s.pz[k], qx = s.px[k + 1] - cx2, qz = s.pz[k + 1] - cz2;
          const den = rx * qz - rz * qx; if (Math.abs(den) < 1e-6) continue;
          const u = ((cx2 - ax) * qz - (cz2 - az) * qx) / den, v = ((cx2 - ax) * rz - (cz2 - az) * rx) / den;
          if (u < 0 || u > 1 || v < 0 || v > 1) continue;
          const d = lerp(cum[i], cum[i + 1], u), sd = (k + v) * s.ds;
          if (d < 10 && touches(stops[0], s)) continue;
          if (d > len - 10 && touches(stops[1], s)) continue;
          const dy = Math.abs(yInterp(d) - lerp(s.py[k], s.py[k + 1], v));
          if (dy >= CLEAR_DY) continue;
          if (dy > LINK_DY) return fail('Not enough clearance over the road below');
          if (sd < 11) { const n = this.nodes.get(s.a); stops.push({ d, x: n.x, y: n.y, z: n.z, node: n.id }); }
          else if (sd > s.len - 11) { const n = this.nodes.get(s.b); stops.push({ d, x: n.x, y: n.y, z: n.z, node: n.id }); }
          else stops.push({ d, x: ax + rx * u, y: lerp(s.py[k], s.py[k + 1], v), z: az + rz * u, seg: s.id, s: sd });
        }
      }
    }
    // Loose ends lying on the new line join it too.
    const seenN = new Set(stops.map((q) => q.node).filter(Boolean));
    for (const s of near) for (const e of [s.a, s.b]) {
      if (seenN.has(e)) continue; seenN.add(e);
      const n = this.nodes.get(e);
      for (let i = 1; i < M; i++) if (Math.hypot(P[i][0] - n.x, P[i][1] - n.z) < 5.5 && Math.abs(Y[i] - n.y) < LINK_DY) {
        stops.push({ d: cum[i], x: n.x, y: n.y, z: n.z, node: e }); break;
      }
    }
    stops.sort((p, q) => p.d - q.d);
    const uniq = [];
    for (const q of stops) {
      const l = uniq[uniq.length - 1];
      if (l && (q.node && l.node === q.node)) continue;
      if (l && q.d - l.d < 13) { if (l.seg && l.seg === q.seg) continue; return fail('Junctions too close together'); }
      uniq.push(q);
    }
    // Meeting angles.
    for (const q of uniq) {
      const arms = [];
      if (q.node) for (const id of this.nodes.get(q.node).segs) { const s = this.segs.get(id), i = s.a === q.node ? 0 : s.n, k = i ? -1 : 1; arms.push([s.tx[i] * k, s.tz[i] * k, s.type]); }
      else if (q.seg) { const s = this.segs.get(q.seg), p = this.posAt(s, q.s, {}); arms.push([p.tx, p.tz, s.type], [-p.tx, -p.tz, s.type]); }
      if (arms.length > 6) return fail('Too many roads at one junction');
      const [dx, dz] = dir(tOf(q.d)), mine = [];
      if (q.d < len - 0.01) mine.push([dx, dz]);
      if (q.d > 0.01) mine.push([-dx, -dz]);
      for (const m of mine) for (const r of arms) {
        const ang = Math.acos(clamp(m[0] * r[0] + m[1] * r[1], -1, 1));
        if (ang < (T.fast || ROADS[r[2]].fast ? 0.13 : 0.45)) return fail('Angle too tight');
      }
    }
    // Running alongside something already there.
    for (let i = 0; i <= M; i += 2) for (const s of near) {
      const reach = T.hw + ROADS[s.type].hw + 4;
      if (uniq.some((q) => touches(q, s) || ((q.seg || q.node) && Math.abs(q.d - cum[i]) < reach))) continue;
      const p = this.nearestOnSeg(s, P[i][0], P[i][1]);
      if (p.d < T.hw + ROADS[s.type].hw - 1 && Math.abs(p.y - Y[i]) < CLEAR_DY - 0.4) return fail('Too close to another road');
    }
    // Break long runs into pieces so that the road can follow the ground.
    for (let i = 0; i < uniq.length - 1; i++) {
      const p = uniq[i], q = uniq[i + 1], gap = q.d - p.d, k = Math.ceil(gap / MAX_PIECE);
      p.y ??= yInterp(p.d);
      for (let j = 1; j < k; j++) {
        const d = p.d + (gap * j) / k, w = at(tOf(d));
        uniq.splice(i + 1, 0, { d, x: w[0], y: yInterp(d), z: w[1] }); i++;
      }
    }
    uniq[uniq.length - 1].y ??= yb; uniq[0].y ??= ya;
    for (let i = 0; i < uniq.length - 1; i++) {
      const g = Math.abs(uniq[i + 1].y - uniq[i].y) / (uniq[i + 1].d - uniq[i].d);
      if (g > MAX_GRADE + 0.04) return fail('Too steep');
    }
    for (let i = 0; i < M; i++) if (Y[i] - this.terrain.baseAt(P[i][0], P[i][1]) > BRIDGE_GAP) res.bridge += cum[i + 1] - cum[i];
    res.stops = uniq; res.tOf = tOf; res.ctrl = [cx, cz];
    res.cost = Math.round(((len - res.bridge) * T.cost + res.bridge * T.cost * 2.4) / 10) * 10;
    res.ok = true;
    return res;
  }

  /** Build a planned road. Returns the new segments. */
  commit(plan, extra) {
    const { a, b, type } = plan.req, [cx, cz] = plan.ctrl, touched = new Set(), made = [];
    const nodes = plan.stops.map((q) => {
      if (q.node && this.nodes.has(q.node)) return this.nodes.get(q.node);
      if (q.seg) {
        const p = this.nearest(q.x, q.z, 6, (s) => Math.abs(this.nearestOnSeg(s, q.x, q.z).y - q.y) < 2.5);
        if (p) {
          if (p.s < 7) return this.nodes.get(p.seg.a);
          if (p.s > p.seg.len - 7) return this.nodes.get(p.seg.b);
          touched.add(p.seg.a); touched.add(p.seg.b);
          return this.splitSeg(p.seg, p.s, true);
        }
      }
      return this.addNode(q.x, q.y, q.z);
    });
    const first = nodes[0], last = nodes[nodes.length - 1];
    let name = extra?.name;
    if (!name) for (const [n, toward] of [[first, nodes[1]], [last, nodes[nodes.length - 2]]]) {
      if (!toward || name) continue;
      const dx = toward.x - n.x, dz = toward.z - n.z, l = Math.hypot(dx, dz);
      for (const id of n.segs) {
        const s = this.segs.get(id); if (s.fixed || !!ROADS[s.type].fast !== !!ROADS[type].fast) continue;
        const i = s.a === n.id ? 0 : s.n, k = i ? -1 : 1;
        if ((s.tx[i] * k * dx + s.tz[i] * k * dz) / l < -0.82) { name = s.name; break; }
      }
    }
    name ||= this.newName(type);
    for (let i = 0; i < nodes.length - 1; i++) {
      const p = nodes[i], q = nodes[i + 1]; if (p === q) continue;
      if (p.segs.some((id) => { const s = this.segs.get(id); return this.other(s, p.id) === q.id && Math.abs(s.len - Math.hypot(p.x - q.x, p.z - q.z)) < 6; })) continue;
      const t0 = plan.tOf(plan.stops[i].d), t1 = plan.tOf(plan.stops[i + 1].d);
      const w0 = (1 - t0) * (1 - t1), w1 = (1 - t0) * t1 + t0 * (1 - t1), w2 = t0 * t1;
      let qx = w0 * a.x + w1 * cx + w2 * b.x, qz = w0 * a.z + w1 * cz + w2 * b.z;
      // Straight pieces keep a centred control point even if an end was nudged onto a node.
      const dx = q.x - p.x, dz = q.z - p.z, L = Math.hypot(dx, dz), offc = Math.abs((qx - p.x) * dz - (qz - p.z) * dx) / L;
      if (offc < 0.6) { qx = (p.x + q.x) / 2; qz = (p.z + q.z) / 2; }
      made.push(this.addSeg(p, q, type, qx, qz, { name, ...extra }));
      touched.add(p.id); touched.add(q.id);
    }
    this.refresh(touched);
    return made;
  }

  /** Level the ground under roads and building lots inside a box. */
  conform(box, lots) {
    const T = this.terrain, RES = 8, V = T.h.length ** 0.5 | 0, pad = 30;
    const i0 = Math.max(0, Math.floor((box[0] - pad + HALF) / RES)), i1 = Math.min(V - 1, Math.ceil((box[2] + pad + HALF) / RES));
    const j0 = Math.max(0, Math.floor((box[1] - pad + HALF) / RES)), j1 = Math.min(V - 1, Math.ceil((box[3] + pad + HALF) / RES));
    if (i1 < i0 || j1 < j0) return null;
    const X0 = i0 * RES - HALF, Z0 = j0 * RES - HALF, X1 = i1 * RES - HALF, Z1 = j1 * RES - HALF;
    const segs = this.hash.query(X0 - 26, Z0 - 26, X1 + 26, Z1 + 26).map((id) => this.segs.get(id));
    const boxes = segs.map((s) => this.hash.boxes.get(s.id));
    const pads = lots ? lots(X0 - 20, Z0 - 20, X1 + 20, Z1 + 20) : [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * RES - HALF, z = j * RES - HALF, k = j * V + i, base = T.base[k];
      let edge = 25, y = 0;
      for (let q = 0; q < segs.length; q++) {
        const bb = boxes[q]; if (x < bb[0] - 25 || x > bb[2] + 25 || z < bb[1] - 25 || z > bb[3] + 25) continue;
        const p = this.nearestOnSeg(segs[q], x, z), e = p.d - ROADS[segs[q].type].hw;
        if (e < edge && p.y - base <= BRIDGE_GAP) { edge = e; y = p.y; }
      }
      let h = base;
      if (edge < 25) {
        const w = edge <= 11.5 ? 1 : 1 - (edge - 11.5) / 13.5;
        h = lerp(base, y - 0.32, w * w * (3 - 2 * w));
      }
      if (pads.length && edge > 3) {
        let pd = 16, py = 0;
        for (const b of pads) {
          const dx = x - b.x, dz = z - b.z, c = Math.cos(b.angle), sn = Math.sin(b.angle);
          const lx = Math.abs(dx * c - dz * sn) - b.hw, lz = Math.abs(dx * sn + dz * c) - b.hd;
          const d = Math.hypot(Math.max(0, lx), Math.max(0, lz));
          if (d < pd) { pd = d; py = b.y; }
        }
        if (pd < 16) { const w = pd <= 6 ? 1 : 1 - (pd - 6) / 10; h = lerp(h, py - 0.12, edge < 11.5 ? w * 0.5 : w * w * (3 - 2 * w)); }
      }
      T.h[k] = h;
    }
    return [i0, j0, i1, j1];
  }

  save() {
    const r = (v) => Math.round(v * 100) / 100;
    return {
      nextId: this.nextId,
      nodes: [...this.nodes.values()].map((n) => [n.id, r(n.x), r(n.y), r(n.z), n.gate || 0]),
      segs: [...this.segs.values()].map((s) => [s.id, s.a, s.b, s.type, r(s.cx), r(s.cz), s.name, s.fixed ? 1 : 0]),
    };
  }
  load(d) {
    this.nodes.clear(); this.segs.clear(); this.hash.clear();
    for (const [id, x, y, z, gate] of d.nodes) this.nodes.set(id, { id, x, y, z, segs: [], arms: [], ...(gate ? { gate } : {}) });
    for (const [id, a, b, type, cx, cz, name, fixed] of d.segs) {
      this.segs.set(id, { id, a, b, type, cx, cz, name, fixed: !!fixed, trimA: 0, trimB: 0, cong: 0, flow: 0 });
      this.nodes.get(a).segs.push(id); this.nodes.get(b).segs.push(id); this.usedNames.add(name);
    }
    this.nextId = d.nextId;
    this.refresh(this.nodes.keys());
  }
}

/** Lay the state highway and its first junction on a fresh map. */
export function layHighway(net, z0) {
  const T = net.terrain;
  // Choose the driest, flattest stretch near the middle for the junction.
  let bestX = 0, best = 1e9;
  for (let x = -420; x <= 420; x += 30) {
    let c = Math.abs(x) / 260;
    for (let dz = -340; dz <= 90; dz += 30) for (let dx = -200; dx <= 200; dx += 40) {
      const h = T.baseAt(x + dx, z0 + dz);
      if (h < 2) c += dz < -90 ? 0.8 : 3;
      c += T.slopeAt(x + dx, z0 + dz) * 2;
    }
    if (c < best) { best = c; bestX = x; }
  }
  const X = bestX, gap = 15;
  // Smoothed profile along the highway.
  const prof = (x) => {
    let s = 0, n = 0, wet = false;
    for (let d = -160; d <= 160; d += 20) { const h = T.baseAt(clamp(x + d, -HALF, HALF), z0); if (Math.abs(d) < 60 && h < 1.5) wet = true; s += Math.max(h, 2); n++; }
    return Math.max(s / n, wet ? 8 : 3.2);
  };
  const xs = [];
  const marks = [X - 170, X + 170];
  for (let i = 0; i < 24; i++) xs.push(-HALF + (i * HALF * 2) / 24);
  xs.push(HALF);
  const all = xs.filter((x) => marks.every((m) => Math.abs(m - x) > 32) || Math.abs(x) === HALF).concat(marks).sort((p, q) => p - q);
  const mid = prof(X);
  const yHw = (x) => lerp(mid, prof(x), clamp((Math.abs(x - X) - 170) / 260));
  const lay = (z, rev, name) => {
    const ns = all.map((x) => net.addNode(x, yHw(x), z));
    ns[0].gate = rev ? 'out' : 'in'; ns[ns.length - 1].gate = rev ? 'in' : 'out';
    for (let i = 0; i < ns.length - 1; i++) {
      const [p, q] = rev ? [ns[i + 1], ns[i]] : [ns[i], ns[i + 1]];
      net.addSeg(p, q, 'highway', (p.x + q.x) / 2, (p.z + q.z) / 2, { fixed: true, name });
    }
    return new Map(ns.map((n) => [n.x, n]));
  };
  // Traffic keeps right: the far (-z) carriageway heads west, the near one east.
  const west = lay(z0 - gap, true, 'Tollgate Highway'), east = lay(z0 + gap, false, 'Tollgate Highway');
  const S = (x, z, y) => net.addNode(x, y, z);
  const nN = S(X, z0 - 92, mid), nS = S(X, z0 + 92, mid), oN = S(X, z0 - 36, mid + 6.4), oS = S(X, z0 + 36, mid + 6.4);
  const st = (p, q, type, name, cx, cz) => net.addSeg(p, q, type, cx ?? (p.x + q.x) / 2, cz ?? (p.z + q.z) / 2, { fixed: true, name });
  st(nN, oN, 'avenue', 'Tollgate Road'); st(oN, oS, 'avenue', 'Tollgate Road'); st(oS, nS, 'avenue', 'Tollgate Road');
  st(west.get(X + 170), nN, 'ramp', 'Tollgate Exit', X + 80, z0 - 78);
  st(nN, west.get(X - 170), 'ramp', 'Tollgate Entry', X - 80, z0 - 78);
  st(east.get(X - 170), nS, 'ramp', 'Tollgate Exit', X - 80, z0 + 78);
  st(nS, east.get(X + 170), 'ramp', 'Tollgate Entry', X + 80, z0 + 78);
  const stubY = clamp(T.baseAt(X, z0 - 170), mid - 8, mid + 8);
  const stub = S(X, z0 - 170, Math.max(2.5, stubY));
  st(stub, nN, 'avenue', 'Tollgate Road');
  net.usedNames.add('Tollgate Road');
  net.refresh(net.nodes.keys());
  // Clear the trees along the works.
  for (const s of net.segs.values()) {
    const b = net.hash.boxes.get(s.id), w = ROADS[s.type].hw + 5;
    T.eachTree(b[0] - 6, b[1] - 6, b[2] + 6, b[3] + 6, (x, z) => net.nearestOnSeg(s, x, z).d < w);
  }
  return { x: X, z: z0 - 170, stub: stub.id };
}
