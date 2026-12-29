// Vehicles: routing over the road graph, lane following, signals and queues.
import { MinHeap, clamp, wrapAngle, lerp } from '../core/util.js';
import { ROADS } from './roads.js';

const LEN = { car: 4.4, van: 5.4, lorry: 8.6, bus: 11, bin: 8, fire: 8.4, police: 4.6, ambulance: 5.6 };
const GREEN_MIN = 4, GREEN_MAX = 15, ALL_RED = 1.3;

export function laneOffset(T, lane) {
  return T.oneway ? (lane - (T.lanes - 1) / 2) * T.lw : T.median / 2 + (lane + 0.5) * T.lw;
}

export class Traffic {
  constructor(city) {
    this.city = city;
    this.net = city.net;
    this.list = [];
    this.lanes = new Map();
    this.sig = new Map();
    this.nextId = 1;
    this.stamp = 0;
    this.flow = 1;             // share of free-flow speed, smoothed
    this.max = 650;
    this.arrivals = 0;
    this._cap = 0;
    this._t = 0;
    this._p = {}; this._q = {};
    this.heap = new MinHeap();
  }

  laneSet(seg) {
    let l = this.lanes.get(seg.id);
    if (!l) {
      const T = ROADS[seg.type], mk = () => Array.from({ length: T.lanes }, () => ({ q: [], inc: [] }));
      l = { 1: mk(), '-1': T.oneway ? null : mk() };
      this.lanes.set(seg.id, l);
    }
    return l;
  }

  // ---- Graph upkeep -----------------------------------------------------------
  onSplit({ old, first, second, at }) {
    for (const v of this.list) {
      let hit = false;
      for (let i = 0; i < v.path.length; i++) {
        const e = v.path[i]; if (e.seg !== old.id) continue;
        hit = true;
        const parts = e.dir > 0 ? [{ seg: first.id, dir: 1 }, { seg: second.id, dir: 1 }] : [{ seg: second.id, dir: -1 }, { seg: first.id, dir: -1 }];
        const cut = e.dir > 0 ? at : old.len - at;
        const last = i === v.path.length - 1, cur = i === v.pi;
        const startsLate = i === 0 && cur && v.s >= cut;
        if (last && v.goal < cut) { v.path.splice(i, 1, parts[0]); }
        else if (startsLate) { v.path.splice(i, 1, parts[1]); v.s -= cut; if (last) v.goal -= cut; }
        else if (cur && v.s >= cut) { v.path.splice(i, 1, ...parts); v.pi++; v.s -= cut; if (last) v.goal -= cut; i++; }
        else { v.path.splice(i, 1, ...parts); if (v.pi > i) v.pi++; if (last) v.goal -= cut; i++; }
      }
      if (hit) v.moved = true;
    }
    this.lanes.delete(old.id);
    this._rebuildQueues();
  }
  onRemoved({ seg }) {
    this.lanes.delete(seg.id);
    for (const v of [...this.list]) {
      const i = v.path.findIndex((e, k) => k >= v.pi && e.seg === seg.id);
      if (i >= 0) this.remove(v);
    }
  }
  onRetyped({ seg }) {
    for (const v of [...this.list]) if (v.path.some((e, k) => k >= v.pi && e.seg === seg.id)) this.remove(v);
    this.lanes.delete(seg.id);
  }
  _rebuildQueues() {
    this.lanes.clear();
    for (const v of this.list) {
      const e = v.path[v.pi], seg = this.net.segs.get(e.seg);
      if (!seg) { v.dead = true; continue; }
      const set = this.laneSet(seg)[e.dir]; v.lane = Math.min(v.lane, set.length - 1);
      if (v.con) { const f = v.path[v.pi + 1]; const s2 = f && this.net.segs.get(f.seg); if (!s2) { v.dead = true; continue; } const L = this.laneSet(s2)[f.dir]; v.next = Math.min(v.next, L.length - 1); L[v.next].inc.push(v); }
      else set[v.lane].q.push(v);
    }
    for (const l of this.lanes.values()) for (const d of [l[1], l[-1]]) if (d) for (const k of d) { k.q.sort((a, b) => b.s - a.s); k.inc.sort((a, b) => (b.cs / b.con.L) - (a.cs / a.con.L)); }
    for (const v of this.list) if (v.dead) v.onGone?.(v);
    this.list = this.list.filter((v) => !v.dead);
  }
  refreshSignals(nodeIds) {
    for (const id of nodeIds) {
      const n = this.net.nodes.get(id);
      if (!n || n.arms.length < 3) { this.sig.delete(id); continue; }
      const inc = n.arms.filter((a) => { const s = this.net.segs.get(a.seg); return !ROADS[s.type].oneway || !a.atA; });
      const allFast = n.arms.every((a) => ROADS[this.net.segs.get(a.seg).type].fast);
      if (allFast || inc.length <= 1) { this.sig.delete(id); continue; }
      const phases = [], used = new Set();
      for (const a of inc) {
        if (used.has(a.seg)) continue; used.add(a.seg);
        const ph = [a.seg];
        for (const b of inc) if (!used.has(b.seg) && Math.abs(Math.abs(wrapAngle(b.ang - a.ang)) - Math.PI) < 0.62) { ph.push(b.seg); used.add(b.seg); break; }
        phases.push(ph);
      }
      const lights = n.arms.some((a) => ROADS[this.net.segs.get(a.seg).type].hw > 9);
      this.sig.set(id, { phases, cur: 0, t: 0, red: 0, lights });
    }
  }

  // ---- Routing -------------------------------------------------------------------
  _reserve() {
    const n = this.net.nextId + 8;
    if (this._cap >= n) return;
    this._cap = n + 2048;
    this.g = new Float64Array(this._cap); this.mark = new Uint32Array(this._cap); this.done = new Uint32Array(this._cap); this.via = new Int32Array(this._cap); this.prev = new Int32Array(this._cap);
    this.run = 0;
  }
  /**
   * Quickest way between two places on the network.
   * Places are { seg, s, dir? } on a road or { node } at a junction.
   */
  route(from, to) {
    this._reserve();
    const { net, heap, g, mark, done, via, prev } = this, run = ++this.run;
    heap.clear();
    const tx = to.x ?? 0, tz = to.z ?? 0, useH = to.x !== undefined;
    const h = (n) => (useH ? Math.hypot(n.x - tx, n.z - tz) / 27 : 0);
    const w = (s) => (s.len / ROADS[s.type].speed) * (1 + 3 * s.cong) + 0.8;
    const open = (id, c, v, pr) => { if (mark[id] !== run || c < g[id]) { mark[id] = run; g[id] = c; via[id] = v; prev[id] = pr; heap.push(c + h(net.nodes.get(id)), id); } };
    if (from.node) open(from.node, 0, 0, 0);
    else {
      const s = net.segs.get(from.seg); if (!s) return null;
      const T = ROADS[s.type];
      if (to.seg === from.seg) {
        const dir = to.s >= from.s ? 1 : -1;
        if ((dir > 0 || !T.oneway) && (!from.dir || from.dir === dir) && (!to.dir || to.dir === dir)) return [{ seg: s.id, dir }];
      }
      if (from.dir !== -1) open(s.b, ((s.len - from.s) / T.speed) * (1 + 3 * s.cong), s.id, 0);
      if (from.dir !== 1 && !T.oneway) open(s.a, (from.s / T.speed) * (1 + 3 * s.cong), s.id, 0);
    }
    const tseg = to.seg ? net.segs.get(to.seg) : null;
    if (to.seg && !tseg) return null;
    let best = 1e18, end = 0, endDir = 0;
    while (heap.size) {
      const id = heap.pop(); if (heap.lastKey >= best) break;
      if (done[id] === run) continue; done[id] = run;
      const n = net.nodes.get(id), c = g[id];
      if (to.node === id) { end = id; best = c; break; }
      if (tseg) {
        const T = ROADS[tseg.type];
        if (tseg.a === id && to.dir !== -1 && c + to.s / T.speed < best) { best = c + to.s / T.speed; end = id; endDir = 1; }
        if (tseg.b === id && !T.oneway && to.dir !== 1 && c + (tseg.len - to.s) / T.speed < best) { best = c + (tseg.len - to.s) / T.speed; end = id; endDir = -1; }
      }
      for (const sid of n.segs) {
        const s = net.segs.get(sid), fwd = s.a === id;
        if (!fwd && ROADS[s.type].oneway) continue;
        const o = fwd ? s.b : s.a; if (done[o] === run) continue;
        open(o, c + w(s) + (sid === via[id] ? 25 : 0), sid, id);
      }
    }
    if (!end) return null;
    const path = [];
    if (tseg) path.push({ seg: tseg.id, dir: endDir });
    for (let cur = end; via[cur]; cur = prev[cur]) {
      path.push({ seg: via[cur], dir: net.segs.get(via[cur]).b === cur ? 1 : -1 });
      if (!prev[cur]) break;
    }
    return path.reverse();
  }

  // ---- Spawning ----------------------------------------------------------------------
  /** Put a vehicle on the road. Returns it, or null when there is no room or no way through. */
  spawn(type, from, to, opt = {}) {
    if (!opt.urgent && this.list.length >= this.max) return null;
    const path = opt.path || this.route(from, to); if (!path || !path.length) return null;
    const e = path[0], seg = this.net.segs.get(e.seg), T = ROADS[seg.type];
    const L = seg.len, last = this.net.segs.get(path[path.length - 1].seg), ld = path[path.length - 1].dir;
    const v = {
      id: this.nextId++, type, len: LEN[type], path, pi: 0, lane: 0, s: 0, v: 3, con: null, cs: 0, next: 0,
      goal: to.node ? last.len : ld > 0 ? to.s : last.len - to.s, exit: !!to.node, wait: 0, hold: 0, tint: opt.tint ?? 0, urgent: !!opt.urgent, onDone: opt.onDone, onGone: opt.onGone, data: opt.data, turn: 0,
    };
    v.s = from.node ? 0 : e.dir > 0 ? from.s : L - from.s;
    if (from.node) v.v = T.speed * 0.8;
    if (path.length === 1 && v.goal <= v.s + 2) return null;
    const lanes = this.laneSet(seg)[e.dir]; if (!lanes) return null;
    v.lane = this._pickLane(v, 0);
    const q = lanes[v.lane].q;
    let k = q.length; while (k > 0 && q[k - 1].s < v.s) k--;
    if (!v.urgent) {
      if (k > 0 && q[k - 1].s - v.s < (q[k - 1].len + v.len) / 2 + 2) return null;
      if (k < q.length && v.s - q[k].s < (q[k].len + v.len) / 2 + 3) return null;
    }
    q.splice(k, 0, v);
    this.list.push(v);
    return v;
  }
  remove(v) {
    if (v.dead) return; v.dead = true;
    const e = v.path[v.pi], l = e && this.lanes.get(e.seg)?.[e.dir]?.[v.lane];
    if (l) { const i = l.q.indexOf(v); if (i >= 0) l.q.splice(i, 1); }
    if (v.con) { const f = v.path[v.pi + 1], m = f && this.lanes.get(f.seg)?.[f.dir]?.[v.next]; if (m) { const i = m.inc.indexOf(v); if (i >= 0) m.inc.splice(i, 1); } }
    const i = this.list.indexOf(v); if (i >= 0) { this.list[i] = this.list[this.list.length - 1]; this.list.pop(); }
    v.onGone?.(v);
  }
  /** Give a vehicle that has just stopped a new destination. */
  redirect(v, to) {
    const e = v.path[v.pi], seg = this.net.segs.get(e.seg);
    const path = this.route({ seg: e.seg, s: e.dir > 0 ? v.s : seg.len - v.s, dir: e.dir }, to); if (!path) return false;
    if (path[0].seg !== e.seg || path[0].dir !== e.dir) return false;
    const last = this.net.segs.get(path[path.length - 1].seg);
    v.path = path; v.pi = 0; v.goal = to.node ? last.len : path[path.length - 1].dir > 0 ? to.s : last.len - to.s;
    v.exit = !!to.node; v.arrived = false; v.turn = this._turn(v, 0);
    return true;
  }

  _heading(e, atEnd, out) {
    const s = this.net.segs.get(e.seg), i = (e.dir > 0) === atEnd ? s.n : 0;
    out.x = s.tx[i] * e.dir; out.z = s.tz[i] * e.dir; return out;
  }
  _turn(v, i) {
    const a = v.path[i], b = v.path[i + 1]; if (!b) return 0;
    const h = this._heading(a, true, this._p), k = this._heading(b, false, this._q);
    const cr = h.x * k.z - h.z * k.x, dot = h.x * k.x + h.z * k.z;
    return dot < -0.8 ? -1 : cr > 0.38 ? 1 : cr < -0.38 ? -1 : 0;
  }
  _pickLane(v, i) {
    const e = v.path[i], seg = this.net.segs.get(e.seg), L = this.laneSet(seg)[e.dir], n = L.length;
    v.nextTurn = this._turn(v, i);
    if (n === 1) return 0;
    if (i === v.path.length - 1 && !v.exit) return n - 1;
    if (v.nextTurn > 0) return n - 1;
    if (v.nextTurn < 0) return 0;
    let b = 0, bc = 1e9;
    for (let k = 0; k < n; k++) { const c = L[k].q.length + L[k].inc.length + ((v.id * 7 + k * 3) % 5) * 0.3; if (c < bc) { bc = c; b = k; } }
    return b;
  }

  // ---- Movement ------------------------------------------------------------------------
  _green(nodeId, segId) {
    const g = this.sig.get(nodeId); if (!g) return true;
    return g.red <= 0 && g.phases[g.cur].includes(segId);
  }
  _signals(dt) {
    for (const [id, g] of this.sig) {
      if (g.phases.length < 2) continue;
      if (g.red > 0) { g.red -= dt; continue; }
      g.t += dt;
      if (g.t < GREEN_MIN) continue;
      const busy = (ph) => ph.some((sid) => {
        const s = this.net.segs.get(sid), l = s && this.lanes.get(sid); if (!l) return false;
        const d = s.b === id ? 1 : -1, stop = s.len - (d > 0 ? s.trimB : s.trimA);
        return l[d]?.some((k) => k.q.length && !k.q[0].arrived && stop - k.q[0].s < 34);
      });
      const mine = busy(g.phases[g.cur]);
      if (mine && g.t < GREEN_MAX) continue;
      for (let k = 1; k < g.phases.length; k++) {
        const n = (g.cur + k) % g.phases.length;
        if (busy(g.phases[n])) { g.cur = n; g.t = 0; g.red = ALL_RED; break; }
      }
    }
  }
  _mayEnter(v, seg, e) {
    const f = v.path[v.pi + 1], nodeId = e.dir > 0 ? seg.b : seg.a, s2 = this.net.segs.get(f.seg); if (!s2) return false;
    const set = this.laneSet(s2)[f.dir]; if (!set) return false;
    if (v.urgent) { v.nl = this._pickLane(v, v.pi + 1); return true; }
    if (!this._green(nodeId, e.seg)) return false;
    // Left turns give way to oncoming traffic, though not for ever.
    if (v.turn < 0 && v.wait < 5) {
      const g = this.sig.get(nodeId);
      if (g) for (const sid of g.phases[g.cur]) if (sid !== e.seg) {
        const o = this.net.segs.get(sid), l = o && this.lanes.get(sid); if (!l) continue;
        const d = o.b === nodeId ? 1 : -1, stop = o.len - (d > 0 ? o.trimB : o.trimA);
        for (const k of l[d]) { const q = k.q[0]; if (q && q.turn >= 0 && !q.arrived && stop - q.s < 9 + q.v * 1.5) return false; }
      }
    }
    const nl = this._pickLane(v, v.pi + 1), L = set[nl], tail = L.q[L.q.length - 1], start = f.dir > 0 ? s2.trimA : s2.trimB;
    let room = tail ? tail.s - tail.len / 2 - start : s2.len;
    for (const w of L.inc) room -= w.len + 2.5;
    if ((tail || L.inc.length) && room < v.len + 1.5) return false;
    v.nl = nl;
    return true;
  }
  _enter(v, seg, e, over) {
    const f = v.path[v.pi + 1], s2 = this.net.segs.get(f.seg), nl = v.nl;
    const l = this.laneSet(seg)[e.dir][v.lane]; const i = l.q.indexOf(v); if (i >= 0) l.q.splice(i, 1);
    const T1 = ROADS[seg.type], T2 = ROADS[s2.type], p = this._p, q = this._q;
    this.net.posAt(seg, e.dir > 0 ? seg.len - seg.trimB : seg.trimA, p);
    this.net.posAt(s2, f.dir > 0 ? s2.trimA : s2.len - s2.trimB, q);
    const h0x = p.tx * e.dir, h0z = p.tz * e.dir, h1x = q.tx * f.dir, h1z = q.tz * f.dir, o0 = laneOffset(T1, v.lane), o1 = laneOffset(T2, nl);
    const ax = p.x - h0z * o0, az = p.z + h0x * o0, bx = q.x - h1z * o1, bz = q.z + h1x * o1;
    const D = Math.hypot(bx - ax, bz - az), k = Math.max(D * 0.42, v.path[v.pi + 1].seg === e.seg ? 5 : 0);
    const c = { ax, az, bx, bz, ay: p.y, by: q.y, c0x: ax + h0x * k, c0z: az + h0z * k, c1x: bx - h1x * k, c1z: bz - h1z * k, L: 0 };
    if (D > 0.8) { let px = ax, pz = az; for (let t = 1; t <= 6; t++) { const [x, z] = bez(c, t / 6); c.L += Math.hypot(x - px, z - pz); px = x; pz = z; } }
    v.con = c; v.cs = over; v.next = nl; v.wait = 0;
    const L = this.laneSet(s2)[f.dir][nl]; L.inc.push(v);
    s2.pass = (s2.pass || 0) + 1;
    if (v.cs >= c.L) this._leave(v);
  }
  _leave(v) {
    const f = v.path[v.pi + 1], s2 = this.net.segs.get(f.seg), L = this.laneSet(s2)[f.dir][v.next];
    const i = L.inc.indexOf(v); if (i >= 0) L.inc.splice(i, 1);
    v.pi++; v.lane = v.next; v.s = (f.dir > 0 ? s2.trimA : s2.trimB) + Math.max(0, v.cs - v.con.L); v.con = null;
    v.turn = this._turn(v, v.pi);
    let k = L.q.length; while (k > 0 && L.q[k - 1].s < v.s) k--;
    L.q.splice(k, 0, v);
    this.city.onTraverse?.(v, s2);
  }

  step(dt) {
    const st = ++this.stamp, A = 2.6, B = 4.2;
    this._signals(dt);
    for (const [sid, sets] of this.lanes) {
      const seg = this.net.segs.get(sid); if (!seg) continue;
      const T = ROADS[seg.type];
      for (let dir = 1; dir >= -1; dir -= 2) {
        const set = sets[dir]; if (!set) continue;
        const stop = seg.len - (dir > 0 ? seg.trimB : seg.trimA);
        for (let li = 0; li < set.length; li++) {
          const L = set[li];
          // Junction crossers bound for this lane.
          for (let k = 0; k < L.inc.length; k++) {
            const v = L.inc[k]; if (v.stamp === st) continue; v.stamp = st;
            const rem = v.con.L - v.cs;
            let gap = 1e3, lv = 0;
            if (k > 0) { const w = L.inc[k - 1]; gap = rem - (w.con.L - w.cs) - (v.len + w.len) / 2; lv = w.v; }
            else if (L.q.length) { const w = L.q[L.q.length - 1]; gap = rem + w.s - (dir > 0 ? seg.trimA : seg.trimB) - (v.len + w.len) / 2; lv = w.v; }
            const v0 = v.turnV ?? 8;
            v.v = follow(v.v, v.urgent ? v0 * 1.4 : v0, v.urgent ? 1e3 : gap, lv, A, B, dt);
            v.cs += v.v * dt;
            if (v.cs >= v.con.L) { this._leave(v); k--; }
          }
          for (let k = 0; k < L.q.length; k++) {
            const v = L.q[k]; if (v.stamp === st) continue; v.stamp = st;
            const e = v.path[v.pi], last = v.pi === v.path.length - 1;
            if (v.hold > 0) { v.hold -= dt; v.v = 0; if (v.hold <= 0 && v.onDone) { v.onDone(v); if (v.dead) k--; } continue; }
            let gap = 1e3, lv = 0, v0 = T.speed * (0.9 + ((v.id * 13) % 21) / 100);
            if (v.type === 'lorry' || v.type === 'bin') v0 *= 0.85;
            if (v.urgent) v0 *= 1.35;
            const ahead = k > 0 ? L.q[k - 1] : null;
            if (ahead && !v.urgent) { gap = ahead.s - v.s - (ahead.len + v.len) / 2; lv = ahead.v; }
            const toStop = stop - v.s;
            let enter = false;
            if (last) {
              const g = v.goal - v.s;
              if (g < 24 && !v.exit) v0 = Math.min(v0, Math.max(2.2, Math.sqrt(4 + 2 * B * 0.7 * Math.max(0, g))));
              if (g <= 0.6) {
                if (v.exit) { this.arrivals++; const d = v.onDone; this.remove(v); d?.(v); k--; continue; }
                v.arrived = true; v.v = 0;
                if (v.onDone) { v.onDone(v); if (v.dead) k--; } else { this.arrivals++; this.remove(v); k--; }
                continue;
              }
            } else {
              v.turnV = v.turn ? 6.2 : Math.min(T.speed, ROADS[this.net.segs.get(v.path[v.pi + 1].seg)?.type || seg.type].speed);
              const vt = v.turnV, d = Math.max(0, toStop);
              if (d < 60) v0 = Math.min(v0, Math.max(vt, Math.sqrt(vt * vt + 2 * B * 0.75 * d)));
              if ((!ahead || v.urgent) && d < 6 + (v.v * v.v) / (2 * B * 0.7) + v.v * 0.6) {
                enter = this._mayEnter(v, seg, e);
                if (!enter) { const g = toStop - v.len / 2 + 0.6; if (g < gap) { gap = g; lv = 0; } }
              }
            }
            v.v = follow(v.v, v0, gap, lv, A, B, dt);
            let ns = v.s + v.v * dt;
            if (!last && ns >= stop) {
              if (!ahead && !enter) enter = this._mayEnter(v, seg, e);
              if (enter) { this._enter(v, seg, e, ns - stop); k--; continue; }
              ns = Math.max(v.s, stop - 0.05); v.v = 0;
            }
            v.s = ns;
            if (v.v < 0.4) { v.wait += dt; if (v.wait > 75 && !v.urgent && v.type !== 'bus') { this.city.gaveUp = (this.city.gaveUp || 0) + 1; this.remove(v); k--; } } else if (v.v > 2) v.wait = 0;
          }
        }
      }
    }
    this._t += dt;
    if (this._t >= 1) { this._measure(this._t); this._t = 0; }
  }

  _measure(dt) {
    let sum = 0, n = 0;
    for (const s of this.net.segs.values()) {
      const l = this.lanes.get(s.id); let c = 0, r = 0;
      if (l) { const v0 = ROADS[s.type].speed; for (const d of [l[1], l[-1]]) if (d) for (const k of d) for (const v of k.q) if (!v.hold) { c++; r += Math.min(1, v.v / v0); } }
      const T = ROADS[s.type], dens = c ? (c * 7.5) / (s.len * T.lanes * (T.oneway ? 1 : 2)) : 0;
      const target = c ? clamp((1 - r / c) * Math.min(1, dens * 3.2)) : 0;
      s.cong = lerp(s.cong, target, 0.06 * dt);
      s.flow = lerp(s.flow, (s.pass || 0) / dt, 0.05 * dt); s.pass = 0;
      sum += r; n += c;
    }
    if (n > 5) this.flow = lerp(this.flow, clamp(sum / n / 0.72), 0.05); else this.flow = lerp(this.flow, 1, 0.02);
  }

  /** World position and heading of a vehicle. */
  pose(v, out) {
    if (v.con) {
      const t = clamp(v.cs / (v.con.L || 1)), c = v.con, [x, z] = bez(c, t), [x2, z2] = bez(c, Math.min(1, t + 0.05)), [x1, z1] = bez(c, Math.max(0, t - 0.05));
      out.x = x; out.z = z; out.y = lerp(c.ay, c.by, t); out.hx = x2 - x1; out.hz = z2 - z1; out.pitch = 0;
      const l = Math.hypot(out.hx, out.hz) || 1; out.hx /= l; out.hz /= l;
      return out;
    }
    const e = v.path[v.pi], s = this.net.segs.get(e.seg); if (!s) return null;
    const d = e.dir > 0 ? v.s : s.len - v.s, p = this.net.posAt(s, d, this._p), off = laneOffset(ROADS[s.type], v.lane);
    const hx = p.tx * e.dir, hz = p.tz * e.dir;
    out.x = p.x - hz * off; out.z = p.z + hx * off; out.y = p.y; out.hx = hx; out.hz = hz;
    const i = Math.min(s.n - 1, Math.floor(d / s.ds)); out.pitch = Math.atan2((s.py[i + 1] - s.py[i]) * e.dir, s.ds);
    return out;
  }
}

function follow(v, v0, gap, lv, A, B, dt) {
  const sStar = 2 + Math.max(0, v * 1.1 + (v * (v - lv)) / (2 * Math.sqrt(A * B)));
  let a = A * (1 - (v / v0) ** 4);
  if (gap < 200) a -= A * (sStar / Math.max(0.3, gap)) ** 2;
  return Math.max(0, v + clamp(a, -9, A) * dt);
}
function bez(c, t) {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t;
  return [a * c.ax + b * c.c0x + d * c.c1x + e * c.bx, a * c.az + b * c.c0z + d * c.c1z + e * c.bz];
}
