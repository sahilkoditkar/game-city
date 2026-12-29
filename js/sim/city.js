// The city itself: growth, utilities, services, money and events.
import { Emitter, RNG, SpatialHash, clamp, lerp, smoothstep, hash2, rectsOverlap, rectBounds, rectDistance, pointInRect, packBytes, unpackBytes, fmtMoney } from '../core/util.js';
import { Terrain, MAPS, HALF, SIZE, V } from './terrain.js';
import { RoadNetwork, ROADS, layHighway } from './roads.js';
import { CellGrid, CELL, ZONES } from './cells.js';
import { Traffic } from './traffic.js';
import { Transit } from './transit.js';
import { SERVICES, BUDGETS, COVER, ORDINANCES, TIERS, GROW } from './catalog.js';

export const MONTH = 240;            // simulated seconds per month, which is also one day and night
export const F = 64;                 // influence grids are F x F
export const FS = SIZE / F;

/** Problems a building can report, most urgent first. */
export const ISSUE = {
  fire:     { bit: 1, name: 'On fire' },
  road:     { bit: 2, name: 'No road access' },
  power:    { bit: 4, name: 'No electricity' },
  water:    { bit: 8, name: 'No running water' },
  sewage:   { bit: 16, name: 'Sewage backing up' },
  foul:     { bit: 32, name: 'Dirty drinking water' },
  waste:    { bit: 64, name: 'Rubbish piling up' },
  crime:    { bit: 128, name: 'High crime' },
  health:   { bit: 256, name: 'No health care nearby' },
  pollution:{ bit: 512, name: 'Polluted ground' },
  workers:  { bit: 1024, name: 'Not enough workers' },
  customers:{ bit: 2048, name: 'Not enough customers' },
  school:   { bit: 4096, name: 'Not enough skilled workers' },
  tax:      { bit: 8192, name: 'Taxes too high' },
};
const HARD = ISSUE.road.bit | ISSUE.power.bit | ISSUE.water.bit | ISSUE.sewage.bit | ISSUE.waste.bit | ISSUE.customers.bit | ISSUE.workers.bit | ISSUE.foul.bit;

export class City extends Emitter {
  constructor(opts = {}) {
    super();
    this.MONTH = MONTH;
    this.name = opts.name || 'Alder Reach';
    this.map = opts.map || 'valley';
    this.sandbox = !!opts.sandbox;
    this.seed = opts.seed ?? MAPS[this.map].seed;
    this.terrain = new Terrain(this.map, this.seed);
    this.net = new RoadNetwork(this.terrain);
    this.cells = new CellGrid(this.net);
    this.rng = new RNG((this.seed * 31 + 7) >>> 0);
    this.buildings = new Map();
    this.bhash = new SpatialHash(32);
    this.nextB = 1;
    this.traffic = new Traffic(this);
    this.transit = new Transit(this);
    this.time = MONTH * 0.34;        // begin on a bright morning
    this.money = this.sandbox ? 1e7 : 70000;
    this.loans = [];
    this.tax = { R: 9, C: 9, I: 9, O: 9 };
    this.budget = Object.fromEntries(Object.keys(BUDGETS).map((k) => [k, 100]));
    this.ordinances = {};
    this.tier = this.sandbox ? TIERS.length - 1 : 0;
    this.pop = 0; this.happy = 60; this.jobs = { C: 0, I: 0, O: 0, S: 0 }; this.homes = 0;
    this.workers = 0; this.edu = 0.1; this.unemployment = 0;
    this.demand = { R: 60, C: 0, I: 30, O: 0 };
    this.util = { power: 0, powerUse: 0, water: 0, waterUse: 0, sewage: 0, sewageUse: 0, trash: 0, store: 0, storeMax: 0, burn: 0 };
    this.ledger = { income: {}, expense: {}, net: 0 };
    this.history = [];
    this.log = [];
    this.pollution = new Float32Array(F * F); this.noise = new Float32Array(F * F); this.park = new Float32Array(F * F);
    this.land = new Float32Array(F * F).fill(0.3); this.shore = new Float32Array(F * F); this.cellSeg = new Int32Array(F * F);
    this.compOf = new Map();
    this.dirtyBox = null; this.graphDirty = true; this.coverDirty = true; this.parkDirty = true;
    this.slice = 0; this.acc = 0; this.tick = 0; this.growAcc = 0; this.tripAcc = 0;
    this.lots = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] }; this.lotsVer = -1;
    this.stats = { built: 0, burned: 0, trips: 0 };
    this.avg = {};
    this._wire();
  }

  _wire() {
    const n = this.net;
    n.on('split', (e) => {
      for (const b of this.buildings.values()) if (b.seg === e.old.id) this._attach(b);
      this.traffic.onSplit(e);
      this.graphDirty = true;
    });
    n.on('removed', (e) => { this.traffic.onRemoved(e); for (const b of this.buildings.values()) if (b.seg === e.seg.id) this._attach(b); this._mark(e.box); this.graphDirty = true; });
    n.on('retyped', (e) => { this.traffic.onRetyped(e); this.graphDirty = true; });
    n.on('change', (e) => { this._mark(e.box); this.graphDirty = true; });
  }
  _mark(b) { const d = this.dirtyBox; this.dirtyBox = d ? [Math.min(d[0], b[0]), Math.min(d[1], b[1]), Math.max(d[2], b[2]), Math.max(d[3], b[3])] : [...b]; }

  static create(opts) {
    const c = new City(opts);
    c.terrain.generate();
    c.gate = layHighway(c.net, MAPS[c.map].highwayZ);
    c.settle();
    c._measureShore();
    c._cycle(0.1);
    return c;
  }

  /** Bring ground, cells and lookups up to date after an edit. */
  settle() {
    const box = this.dirtyBox;
    if (box) {
      this.dirtyBox = null;
      const r = this.net.conform(box, (a, b, c, d) => this.bhash.query(a, b, c, d).map((id) => this.buildings.get(id)).filter((q) => !q.def?.shore));
      if (r) this.emit('ground', r);
      this.cells.rebuild(box, (x, z) => this.buildingAt(x, z, 2.8)?.id || 0);
      this.emit('cells');
    }
    if (this.graphDirty) {
      this.graphDirty = false;
      this.traffic.refreshSignals(new Set([...this.net.nodes.keys(), ...this.traffic.sig.keys()]));
      this._components(); this._nearestRoads();
      for (const b of this.buildings.values()) if (!this.net.segs.has(b.seg)) this._attach(b);
      this.transit.relocate();
      this.coverDirty = true;
      this.emit('roads');
    }
  }

  // ---- Lookups ---------------------------------------------------------------------
  *services() { for (const b of this.buildings.values()) if (b.def) yield b; }
  buildingAt(x, z, pad = 0) {
    for (const id of this.bhash.query(x - 1, z - 1, x + 1, z + 1)) { const b = this.buildings.get(id); if (pointInRect(x, z, b, pad)) return b; }
    return null;
  }
  eff(k) { const b = this.budget[k] / 100; return b <= 1 ? b : 1 + (b - 1) * 0.6; }
  unlocked(level) { return this.sandbox || this.tier >= level; }
  canAfford(c) { return this.sandbox || this.money >= c; }
  spend(c) { if (!this.sandbox) this.money -= c; }
  field(arr, x, z) {
    const fx = clamp((x + HALF) / FS - 0.5, 0, F - 1.001), fz = clamp((z + HALF) / FS - 0.5, 0, F - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * F + i;
    return lerp(lerp(arr[k], arr[k + 1], u), lerp(arr[k + F], arr[k + F + 1], u), v);
  }
  get month() { return Math.floor(this.time / MONTH); }
  /** Hour of day, 0 to 24. */
  get hour() { return ((this.time / MONTH) % 1) * 24; }
  news(kind, text, at) { const e = { kind, text, t: this.time, x: at?.x, z: at?.z }; this.log.push(e); if (this.log.length > 60) this.log.shift(); this.emit('news', e); }

  _attach(b) {
    const r = b.def ? Math.max(b.def.reach || 0, b.hd + 24) + Math.max(b.hw, b.hd) : b.hd + 26;
    const p = this.net.nearest(b.x, b.z, r, (s) => ROADS[s.type].zone);
    b.seg = p ? p.seg.id : 0; b.s = p ? p.s : 0;
  }
  _components() {
    this.compOf.clear(); let c = 0;
    for (const id of this.net.nodes.keys()) {
      if (this.compOf.has(id)) continue; c++;
      const st = [id]; this.compOf.set(id, c);
      while (st.length) for (const sid of this.net.nodes.get(st.pop()).segs) { const s = this.net.segs.get(sid); for (const o of [s.a, s.b]) if (!this.compOf.has(o)) { this.compOf.set(o, c); st.push(o); } }
    }
  }
  _nearestRoads() {
    this.cellSeg.fill(0); const best = new Float32Array(F * F).fill(1e9);
    for (const s of this.net.segs.values()) {
      if (!ROADS[s.type].zone) continue;
      for (let i = 0; i <= s.n; i++) {
        const cx = (s.px[i] + HALF) / FS - 0.5, cz = (s.pz[i] + HALF) / FS - 0.5;
        for (let a = Math.max(0, Math.floor(cx - 2.4)); a <= Math.min(F - 1, cx + 3.4); a++) for (let b = Math.max(0, Math.floor(cz - 2.4)); b <= Math.min(F - 1, cz + 3.4); b++) {
          const d = (a - cx) ** 2 + (b - cz) ** 2, k = b * F + a; if (d < best[k] && d < 9) { best[k] = d; this.cellSeg[k] = s.id; }
        }
      }
    }
  }
  _measureShore() {
    for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) {
      const x = (i + 0.5) * FS - HALF, z = (j + 0.5) * FS - HALF; let v = 0;
      for (let r = 30; r <= 150 && !v; r += 40) for (let a = 0; a < 8; a++) if (this.terrain.baseAt(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r) < 0) { v = 1 - r / 190; break; }
      this.shore[j * F + i] = v;
    }
  }

  // ---- Player actions: roads -----------------------------------------------------------
  planRoad(req) {
    const p = this.net.plan(req);
    p.demolish = [];
    if (!p.pts || p.pts.length < 2) return p;
    const hw = ROADS[req.type].hw, seen = new Set();
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const [x, , z] of p.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (const id of this.bhash.query(x0 - hw, z0 - hw, x1 + hw, z1 + hw)) {
      const b = this.buildings.get(id);
      for (const q of p.pts) if (rectDistance(q[0], q[2], b) < hw - 0.8) { seen.add(b); break; }
    }
    for (const b of seen) { if (b.def) { if (p.ok) { p.ok = false; p.err = `${b.def.name} is in the way`; } } else p.demolish.push(b.id); }
    if (p.ok && !this.canAfford(p.cost)) { p.ok = false; p.err = 'Not enough money'; }
    if (p.ok && !this.unlocked(ROADS[req.type].unlock)) { p.ok = false; p.err = `Opens at ${TIERS[ROADS[req.type].unlock].name}`; }
    return p;
  }
  buildRoad(p) {
    if (!p.ok) return null;
    for (const id of p.demolish) this._remove(this.buildings.get(id), 'road');
    this.spend(p.cost);
    const made = this.net.commit(p);
    for (const s of made) {
      const b = this.net.hash.boxes.get(s.id), w = ROADS[s.type].hw + 2.5;
      this.fell(b, (x, z) => this.net.nearestOnSeg(s, x, z).d < w);
    }
    this.settle();
    this.emit('built', { x: p.pts[p.pts.length >> 1][0], z: p.pts[p.pts.length >> 1][2], road: true });
    return made;
  }
  upgradeRoad(id, type) {
    const s = this.net.segs.get(id); if (!s) return { err: 'No road here' };
    if (s.fixed) return { err: 'The state maintains this road' };
    const T = ROADS[type], O = ROADS[s.type], flip = s.type === type;
    if (flip && !T.oneway) return { err: 'Already this type' };
    if (!this.unlocked(T.unlock)) return { err: `Opens at ${TIERS[T.unlock].name}` };
    const cost = flip ? 0 : Math.round(Math.max(T.cost - O.cost * 0.6, T.cost * 0.3) * s.len / 10) * 10;
    if (!this.canAfford(cost)) return { err: 'Not enough money', cost };
    const hit = [], b = this.net.hash.boxes.get(id);
    if (T.hw > O.hw) for (const bid of this.bhash.query(b[0] - 12, b[1] - 12, b[2] + 12, b[3] + 12)) {
      const q = this.buildings.get(bid); let min = 1e9;
      for (let i = 0; i <= s.n; i++) min = Math.min(min, rectDistance(s.px[i], s.pz[i], q));
      if (min < T.hw - 1) { if (q.def) return { err: `${q.def.name} is in the way`, cost }; hit.push(bid); }
    }
    return { cost, flip, demolish: hit, go: () => {
      for (const h of hit) this._remove(this.buildings.get(h), 'road');
      this.spend(cost); this.net.retype(id, type);
      const nb = this.net.hash.boxes.get(id), w = T.hw + 2;
      this.fell(nb, (x, z) => this.net.nearestOnSeg(s, x, z).d < w);
      this.settle();
    } };
  }
  removeRoad(id) {
    const s = this.net.segs.get(id); if (!s) return false;
    if (s.fixed) { this.emit('refused', 'The state maintains this road'); return false; }
    if (!this.sandbox) this.money += Math.round(s.len * ROADS[s.type].cost * 0.25);
    this.net.removeSeg(id); this.settle(); return true;
  }
  fell(box, test) { const n = this.terrain.eachTree(box[0], box[1], box[2], box[3], test); if (n) this.emit('trees'); return n; }

  // ---- Player actions: zoning, services, landscape --------------------------------------
  paintZone(x, z, r, zone) {
    let n = 0;
    this.cells.near(x, z, r, (c) => { if (!c.bld && c.zone !== zone) { c.zone = zone; n++; } });
    if (n) { this.cells.version++; this.emit('cells'); }
    return n;
  }
  /** Zone the whole frontage around a point, up to the next gap. */
  fillZone(x, z, zone) {
    let start = null, bd = 9; this.cells.near(x, z, 9, (c) => { const d = Math.hypot(c.x - x, c.z - z); if (d < bd) { bd = d; start = c; } });
    if (!start) return 0;
    const from = start.zone, seen = new Set([start.id]), st = [start]; let n = 0;
    if (from === zone) return 0;
    while (st.length && n < 900) {
      const c = st.pop(); if (!c.bld) { c.zone = zone; n++; }
      this.cells.near(c.x, c.z, 10, (o) => { if (!seen.has(o.id) && o.zone === from) { seen.add(o.id); st.push(o); } });
    }
    if (n) { this.cells.version++; this.emit('cells'); }
    return n;
  }

  /** How far the kerb bulges towards a frontage `hw` either side of `d`, on the inside of a bend. */
  _bow(s, d, side, hw) {
    const q = this.net.posAt(s, d, {}), nx = -q.tz * side, nz = q.tx * side; let m = 0;
    for (const o of [-hw, -hw / 2, hw / 2, hw]) { const e = d + o; if (e < 0 || e > s.len) continue; const p = this.net.posAt(s, e, {}); m = Math.max(m, (p.x - q.x) * nx + (p.z - q.z) * nz); }
    return m < 5 ? m : 0;
  }
  planService(key, x, z, rot = 0) {
    const def = SERVICES[key], hw = def.w * CELL / 2, hd = def.d * CELL / 2, T = this.terrain;
    const p = { key, def, x, z, angle: rot, hw: hw - 0.1, hd: hd - 0.1, y: 0, seg: 0, s: 0, ok: false, err: '', cost: def.cost, demolish: [] };
    const fail = (m) => { if (!p.err) p.err = m; return p; };
    if (def.shore) {
      // Slide to the waterline and turn to face away from it.
      const e = 10; let gx = 0, gz = 0;
      for (let k = 0; k < 14; k++) {
        gx = T.baseAt(p.x + e, p.z) - T.baseAt(p.x - e, p.z); gz = T.baseAt(p.x, p.z + e) - T.baseAt(p.x, p.z - e);
        const l = Math.hypot(gx, gz); if (l < 0.02) break;
        const diff = T.baseAt(p.x, p.z) - 1.2; if (Math.abs(diff) < 0.3) break;
        const m = clamp(diff / (l / (2 * e)), -8, 8); p.x -= (gx / l) * m; p.z -= (gz / l) * m;
      }
      if (Math.hypot(p.x - x, p.z - z) > 46 || Math.abs(T.baseAt(p.x, p.z) - 1.2) > 2) { p.x = x; p.z = z; p.y = Math.max(0.6, T.heightAt(x, z)); fail('Place it on the shoreline'); }
      else { p.angle = Math.atan2(gx, gz); const push = hd - 4; p.x += Math.sin(p.angle) * push * 0.6; p.z += Math.cos(p.angle) * push * 0.6; p.y = 1.7; }
    } else {
      const r = this.net.nearest(x, z, hd + 34, (s) => ROADS[s.type].zone);
      if (r) {
        const s = r.seg, W = ROADS[s.type].hw, d = clamp(Math.round(r.s / 4) * 4, 0, s.len), q = this.net.posAt(s, d, {});
        const side = (x - q.x) * -q.tz + (z - q.z) * q.tx >= 0 ? 1 : -1, rx = -q.tz * side, rz = q.tx * side, off = W + hd + 0.4 + this._bow(s, d, side, hw);
        p.x = q.x + rx * off; p.z = q.z + rz * off; p.angle = Math.atan2(-rx, -rz); p.y = q.y; p.seg = s.id; p.s = d; p.snapped = true;
      } else p.y = T.heightAt(x, z);
    }
    if (def.unique) for (const b of this.services()) if (b.key === key) fail('There can be only one');
    if (!this.unlocked(def.unlock)) fail(`Opens at ${TIERS[def.unlock].name}`);
    if (!T.inside(p.x, p.z, Math.max(hw, hd) + 4)) fail('Outside the map');
    let lo = 1e9, hi = -1e9, wet = 0;
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
      const c = Math.cos(p.angle), sn = Math.sin(p.angle), px = p.x + a * hw * c + b * hd * sn, pz = p.z - a * hw * sn + b * hd * c, h = T.baseAt(px, pz);
      lo = Math.min(lo, h); hi = Math.max(hi, h); if (h < 0.7) wet++;
    }
    if (!def.shore) {
      if (wet) fail('Too close to the water');
      if (hi - lo > 5 + Math.max(def.w, def.d) * 0.9) fail('Ground too steep');
      if (!p.snapped) p.y = (lo + hi) / 2;
    }
    const near = this.net.hash.query(p.x - hw - hd - 20, p.z - hw - hd - 20, p.x + hw + hd + 20, p.z + hw + hd + 20);
    for (const id of near) {
      const s = this.net.segs.get(id), w = ROADS[s.type].hw;
      for (let d = 0; d <= s.len; d += 3) { const q = this.net.posAt(s, d, this._tmp ||= {}); if (rectDistance(q.x, q.z, p) < w - 0.4) { fail('A road is in the way'); break; } }
    }
    for (const id of this.bhash.query(...rectBounds(p, 1))) {
      const b = this.buildings.get(id); if (!rectsOverlap(p, b, 0.6)) continue;
      if (b.def) fail(`${b.def.name} is in the way`); else p.demolish.push(id);
    }
    if (!p.seg) {
      const q = this.net.nearest(p.x, p.z, Math.max(def.reach || 0, 24) + hd, (s) => ROADS[s.type].zone);
      if (q) { p.seg = q.seg.id; p.s = q.s; } else fail(def.reach ? 'Needs a road nearby' : 'Must face a road');
    }
    if (!this.canAfford(def.cost)) fail('Not enough money');
    p.ok = !p.err;
    return p;
  }
  placeService(p) {
    if (!p.ok) return null;
    for (const id of p.demolish) this._remove(this.buildings.get(id), 'cleared');
    this.spend(p.def.cost);
    const b = this._add({ key: p.key, x: p.x, y: p.y, z: p.z, angle: p.angle, hw: p.hw, hd: p.hd, w: p.def.w, d: p.def.d, seg: p.seg, s: p.s, built: 0, dur: 4 });
    this.settle(); this.coverDirty = this.parkDirty = true;
    this.emit('built', b);
    return b;
  }
  _add(o) {
    const b = { id: this.nextB++, level: 1, pop: 0, cap: 0, jobs: 0, staff: 0, happy: 60, land: 0.3, trash: 0, crime: 0, issue: 0, bad: 0, xp: 0, state: 'build', fire: 0, seed: this.rng.int(1, 1e9), born: this.time, power: true, water: true, sewage: true, foul: false, ...o };
    b.def = b.key ? SERVICES[b.key] : null;
    if (b.def) b.jobs = b.def.jobs || 0;
    this.buildings.set(b.id, b);
    this.bhash.add(b.id, ...rectBounds(b, 0));
    this.cells.occupy(b, b.id);
    this.fell(rectBounds(b, 1), (x, z) => pointInRect(x, z, b, 1.2));
    this._mark(rectBounds(b, 0));
    const r = this.net.conform(this.dirtyBox, (a, c, d, e) => this.bhash.query(a, c, d, e).map((id) => this.buildings.get(id)).filter((q) => !q.def?.shore));
    this.dirtyBox = null;
    if (r) this.emit('ground', r);
    this.emit('building+', b);
    return b;
  }
  _remove(b, why) {
    if (!b || !this.buildings.has(b.id)) return;
    this.buildings.delete(b.id); this.bhash.remove(b.id); this.cells.occupy(b, 0);
    b.gone = true;
    this.emit('building-', b, why);
    this.emit('cells');
    if (b.def) { this.coverDirty = this.parkDirty = true; if (b.def.station) this.transit.relocate(); }
  }
  bulldoze(id) {
    const b = this.buildings.get(id); if (!b) return;
    if (b.def && !this.sandbox) this.money += Math.round(b.def.cost * 0.35);
    this._remove(b, 'bulldozed');
  }
  sculpt(x, z, r, mode, k, target) {
    const box = this.terrain.sculpt(x, z, r, mode, k, target);
    const g = this.net.conform(box, (a, b, c, d) => this.bhash.query(a, b, c, d).map((id) => this.buildings.get(id)).filter((q) => !q.def?.shore));
    if (g) this.emit('ground', g);
    this._sculpted = true;
    this.terrain.eachTree(box[0], box[1], box[2], box[3], (tx, tz) => this.terrain.heightAt(tx, tz) < 0.8) && this.emit('trees');
  }
  endSculpt() { if (!this._sculpted) return; this._sculpted = false; this._measureShore(); this._mark([-HALF, -HALF, HALF, HALF]); const b = this.dirtyBox; this.dirtyBox = null; this.cells.rebuild(b, (x, z) => this.buildingAt(x, z, 2.8)?.id || 0); this.emit('cells'); this.emit('trees'); }
  plantTree(x, z, kind) {
    const T = this.terrain; if (!T.inside(x, z, 4) || T.heightAt(x, z) < 1 || this.buildingAt(x, z, 1)) return false;
    const r = this.net.nearest(x, z, 20); if (r && r.d < ROADS[r.seg.type].hw + 1.5) return false;
    let close = false; T.eachTree(x - 4, z - 4, x + 4, z + 4, () => { close = true; return false; }); if (close) return false;
    return T.addTree(x, z, kind, this.rng.range(0.8, 1.25)) >= 0;
  }

  takeLoan(i) {
    const L = LOANS[i]; if (!L || this.loans.some((l) => l.i === i) || !this.unlocked(L.unlock)) return false;
    this.loans.push({ i, left: L.amount * (1 + L.rate), pay: (L.amount * (1 + L.rate)) / L.months }); this.money += L.amount; return true;
  }
  repayLoan(i) { const k = this.loans.findIndex((l) => l.i === i); if (k < 0 || this.money < this.loans[k].left) return false; this.money -= this.loans[k].left; this.loans.splice(k, 1); return true; }

  // ---- Time ---------------------------------------------------------------------------------
  step(dt) {
    this.time += dt;
    this.acc += dt;
    this.traffic.step(dt);
    while (this.acc >= 0.25) { this.acc -= 0.25; this._cycle(0.25); }
  }
  _cycle(dt) {
    this.tick++;
    const parts = 8, k = this.tick % parts;
    let i = 0;
    for (const b of this.buildings.values()) {
      if (b.built < 1) { b.built += dt / b.dur; if (b.built >= 1) this._finish(b); }
      if (b.fire > 0) this._burn(b, dt);
      if (i++ % parts === k) this._update(b, dt * parts);
    }
    if (this.coverDirty && this.tick % 4 === 0) { this.coverDirty = false; this._coverage(); }
    if (this.parkDirty) { this.parkDirty = false; this._parks(); }
    if (this.tick % 8 === 1) { this._utilities(); this._totals(); this._demand(); this._economy(); }
    if (this.tick % 12 === 5) this._fields(3);
    if (this.tick % 40 === 7) this.coverDirty = true;
    this._grow(dt); this._trips(dt); this._waste(dt);
    this.transit.update(dt);
    if (!this.sandbox) this.money += (this.ledger.net * dt) / MONTH;
    const m = this.month; if (this._m === undefined) this._m = m; if (m !== this._m) { this._m = m; this._newMonth(); }
  }

  _finish(b) {
    b.built = 1;
    if (b.state === 'build') b.state = 'ok';
    this.stats.built++;
    if (b.def) { this.coverDirty = this.parkDirty = true; if (b.def.jobs) b.jobs = b.def.jobs; }
    this.emit('building!', b);
  }

  // ---- Networks -------------------------------------------------------------------------------
  _utilities() {
    const S = new Map(), O = this.ordinances, get = (c) => { let s = S.get(c); if (!s) S.set(c, (s = { p: 0, pu: 0, w: 0, wu: 0, s: 0, su: 0, foul: 0 })); return s; };
    const comp = (b) => { const s = this.net.segs.get(b.seg); return s ? this.compOf.get(s.a) || 0 : 0; };
    const outs = []; for (const b of this.services()) if (b.def.fouls && b.built >= 1) outs.push(b);
    const kp = O.insulation ? 0.82 : 1, kw = O.meters ? 0.8 : 1;
    for (const b of this.buildings.values()) {
      const c = b.comp = comp(b); if (!c || b.built < 1) continue; const s = get(c);
      if (b.def) {
        const d = b.def;
        if (d.power) s.p += d.power * this.eff(d.budget === 'waste' ? 'waste' : 'power') * (b.key === 'incinerator' ? (this.util.store > 200 ? 1 : 0.2) : 1);
        if (d.water) {
          const out = d.water * this.eff('water'); s.w += out;
          b.foulSrc = (d.shore && outs.some((o) => o.def.fouls > 0.5 && Math.hypot(o.x - b.x, o.z - b.z) < 330)) || this.field(this.pollution, b.x, b.z) > 0.3;
          if (b.foulSrc) s.foul += out;
        }
        if (d.sewage) s.s += d.sewage * this.eff('water');
        s.pu += (d.jobs || 0) * 0.006 * kp + 0.03; s.wu += (d.jobs || 0) * 0.5 + 2; s.su += (d.jobs || 0) * 0.5;
      } else {
        const n = b.pop + b.staff * 0.8;
        s.pu += (n * 0.0042 + b.w * b.d * 0.0035) * kp * (b.zone === 5 ? 1.7 : 1); s.wu += (n * 0.62 + 1) * kw * (b.zone === 5 ? 1.5 : 1); s.su += (n * 0.62 + 1) * kw;
      }
    }
    const u = this.util; u.power = u.powerUse = u.water = u.waterUse = u.sewage = u.sewageUse = 0;
    for (const s of S.values()) { u.power += s.p; u.powerUse += s.pu; u.water += s.w; u.waterUse += s.wu; u.sewage += s.s; u.sewageUse += s.su; }
    for (const b of this.buildings.values()) {
      const s = S.get(b.comp), r = hash2(b.id, 5) * (b.def ? 0.15 : 1);
      b.power = !!s && s.p > 0 && r <= s.p / Math.max(0.001, s.pu);
      b.water = !!s && s.w > 0 && r <= s.w / Math.max(0.001, s.wu);
      b.sewage = !!s && s.s > 0 && r <= s.s / Math.max(0.001, s.su);
      b.foul = !!s && s.w > 0 && s.foul / s.w > 0.3;
    }
  }

  _coverage() {
    const net = this.net;
    for (const s of net.segs.values()) s.cov = { health: 0, fire: 0, police: 0, school: 0, college: 0, university: 0 };
    const cap = { health: 0, school: 0, college: 0, university: 0 }, need = { health: this.pop, school: this.pop * 0.12, college: this.pop * 0.08, university: this.pop * 0.05 };
    const list = []; for (const b of this.services()) if (b.def.cover && b.built >= 1 && b.seg) { list.push(b); if (b.def.capacity) cap[b.def.cover] += b.def.capacity * this.eff(b.def.budget); }
    this.serve = { cap, need };
    const heap = this.traffic.heap, dist = new Map();
    for (const b of list) {
      const d = b.def, s0 = net.segs.get(b.seg); if (!s0) continue;
      const k = this.eff(d.budget), q = (b.power ? 1 : 0.35) * (b.water ? 1 : 0.6) * Math.min(1.1, k) * (cap[d.cover] ? clamp(cap[d.cover] / Math.max(1, need[d.cover]), 0.25, 1) : 1), R = d.range * (0.7 + 0.3 * k);
      dist.clear(); heap.clear(); heap.push(b.s, s0.a); heap.push(s0.len - b.s, s0.b);
      const put = (s, dd) => { const v = q * (1 - smoothstep(0.5, 1, dd / R)); if (v > 0) s.cov[d.cover] = 1 - (1 - s.cov[d.cover]) * (1 - v); };
      const seen = new Set([s0.id]); put(s0, 0);
      while (heap.size) {
        const id = heap.pop(), c = heap.lastKey; if (dist.has(id) || c > R) continue; dist.set(id, c);
        for (const sid of net.nodes.get(id).segs) { const s = net.segs.get(sid); if (!seen.has(sid)) { seen.add(sid); put(s, c + s.len / 2); } const o = net.other(s, id); if (!dist.has(o)) heap.push(c + s.len, o); }
      }
    }
  }
  cov(b, k) { const s = this.net.segs.get(b.seg); return s?.cov ? s.cov[k] : 0; }

  _parks() {
    this.park.fill(0);
    for (const b of this.services()) {
      const d = b.def; if (!d.park || b.built < 1) continue;
      const R = d.parkR, q = d.park * Math.min(1.15, this.eff(d.budget)), i0 = Math.max(0, Math.floor((b.x - R + HALF) / FS)), i1 = Math.min(F - 1, Math.floor((b.x + R + HALF) / FS)), j0 = Math.max(0, Math.floor((b.z - R + HALF) / FS)), j1 = Math.min(F - 1, Math.floor((b.z + R + HALF) / FS));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dd = Math.hypot((i + 0.5) * FS - HALF - b.x, (j + 0.5) * FS - HALF - b.z), v = clamp(q * (1 - dd / R), 0, 0.95), k = j * F + i;
        this.park[k] = 1 - (1 - this.park[k]) * (1 - v);
      }
    }
  }

  _fields(dt) {
    const P = this.pollution, n = new Float32Array(F * F), green = this.ordinances.greenroofs ? 0.8 : 1;
    const add = (arr, x, z, v) => { const i = clamp(Math.floor((x + HALF) / FS), 0, F - 1), j = clamp(Math.floor((z + HALF) / FS), 0, F - 1); arr[j * F + i] += v; };
    for (const b of this.buildings.values()) {
      if (b.built < 1) continue;
      let e = 0, q = 0;
      if (b.def) { e = b.def.pollute || 0; q = (b.def.noise || 0) * 0.9; }
      else if (b.zone === 5) { e = b.w * b.d * 0.017 * (1.25 - b.level * 0.15) * (b.staff / (b.jobs || 1)); q = 0.16; }
      else if (b.zone === 4) q = 0.14; else if (b.zone === 3) q = 0.05;
      if (e) add(P, b.x, b.z, e * 0.034 * dt * green);
      if (q) add(n, b.x, b.z, q);
    }
    for (const s of this.net.segs.values()) { const v = Math.min(0.5, s.flow * 0.55 + 0.02) * ROADS[s.type].noise * s.len / 90; for (let d = 12; d < s.len; d += 30) { const p = this.net.posAt(s, d, this._tmp ||= {}); add(n, p.x, p.z, v * 30 / s.len); } }
    const tmp = this._blur ||= new Float32Array(F * F);
    const blur = (a, k) => { for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) { const c = j * F + i, l = i ? a[c - 1] : a[c], r = i < F - 1 ? a[c + 1] : a[c], u = j ? a[c - F] : a[c], d = j < F - 1 ? a[c + F] : a[c]; tmp[c] = a[c] * (1 - k) + (l + r + u + d) * k * 0.25; } a.set(tmp); };
    blur(P, 0.1); for (let i = 0; i < P.length; i++) P[i] = clamp(P[i] * 0.982, 0, 1.4);
    blur(n, 0.5); blur(n, 0.4);
    for (let i = 0; i < n.length; i++) this.noise[i] = lerp(this.noise[i], clamp(n[i]), 0.3);
    const L = this.land;
    for (let i = 0; i < L.length; i++) {
      const s = this.net.segs.get(this.cellSeg[i]), c = s?.cov, svc = c ? c.health * 0.3 + c.police * 0.25 + c.fire * 0.15 + c.school * 0.3 : 0;
      const v = 0.2 + this.park[i] * 0.34 + svc * 0.26 + (c ? c.college * 0.05 + c.university * 0.06 : 0) + this.shore[i] * 0.12 + (this.ordinances.greenroofs ? 0.04 : 0) + Math.min(0.12, this.pop / 120000) - Math.min(1, P[i]) * 0.55 - this.noise[i] * 0.22;
      L[i] = lerp(L[i], clamp(v), 0.12);
    }
    if (this.tick % 48 < 12) blur(L, 0.25);
  }

  // ---- People and jobs -------------------------------------------------------------------------
  _totals() {
    let pop = 0, homes = 0, hs = 0, hw = 0; const j = { C: 0, I: 0, O: 0, S: 0 }, plan = { C: 0, I: 0, O: 0 }; let abandoned = 0, planHomes = 0, tourism = 0;
    for (const b of this.buildings.values()) {
      if (b.def) { if (b.built >= 1) { j.S += b.jobs; tourism += b.def.tourism || 0; } continue; }
      if (b.state === 'empty') { abandoned++; continue; }
      const cat = ZONES[b.zone].cat;
      if (cat === 'R') { planHomes += b.cap; if (b.built >= 1) { pop += b.pop; homes += b.cap; hs += b.happy * b.pop; hw += b.pop; } }
      else { plan[cat] += b.jobs; if (b.built >= 1) j[cat] += b.jobs; }
    }
    this.pop = Math.round(pop); this.homes = homes; this.planHomes = planHomes; this.jobs = j; this.planJobs = plan; this.abandoned = abandoned; this.tourism = tourism;
    this.workers = pop * 0.5; const total = j.C + j.I + j.O + j.S; this.jobTotal = total;
    this.unemployment = this.workers > 5 ? clamp(1 - total / this.workers) : 0;
    this.fill = total > 0 ? clamp(this.workers / total) : 1;
    this.happy = hw > 0 ? lerp(this.happy, hs / hw, 0.2) : lerp(this.happy, 60, 0.05);
    let e = 0, w = 0; for (const b of this.buildings.values()) if (!b.def && b.zone <= 2 && b.pop > 0) { const c = this.net.segs.get(b.seg)?.cov; if (c) e += b.pop * (c.school * 0.25 + c.college * 0.4 + c.university * 0.35); w += b.pop; }
    this.edu = lerp(this.edu, w ? e / w : 0, 0.02);
    while (!this.sandbox && this.tier < TIERS.length - 1 && this.pop >= TIERS[this.tier + 1].pop) {
      const T = TIERS[++this.tier]; this.money += T.reward; this.emit('tier', T, this.tier); this.news('tier', `${this.name} is now a ${T.name.toLowerCase()}. ${T.news}`);
    }
  }
  _demand() {
    const { pop, jobs, planJobs: pj, workers, tax, ordinances: o } = this, tx = (k) => (9 - tax[k]) * (tax[k] > 9 ? 5 : 2.6);
    const wantC = (pop * 0.15 + this.tourism * 0.08) * (o.smallbiz ? 1.1 : 1), wantO = this.tier >= 2 ? workers * (0.03 + 0.62 * this.edu) * (o.incubators ? 1.25 : 1) : 0;
    const wantI = Math.max(10, workers * 1.03 - wantC - Math.min(wantO, Math.max(pj.O, wantO * 0.6)) - jobs.S);
    const gap = (want, have, soft) => clamp(((want - have) / (want * 0.18 + soft)) * 100, 0, 100);
    const d = this.demand, ease = 0.2;
    const vac = this.homes > 0 ? 1 - pop / this.homes : 0, pend = Math.max(0, this.planHomes - pop) / (pop + 60);
    const jobPull = clamp((this.jobTotal - workers) / (workers * 0.12 + 20), -1, 1) * 45;
    const R = 24 + 52 * Math.exp(-pop / 420) + jobPull + (this.happy - 55) * 0.9 - vac * 60 - pend * 70 + tx('R');
    d.R = lerp(d.R, clamp(R, 0, 100), ease);
    d.C = lerp(d.C, clamp(pop > 15 ? gap(wantC, pj.C, 6) + (pj.C < wantC * 1.15 ? tx('C') : 0) : 0, 0, 100), ease);
    d.I = lerp(d.I, clamp(gap(wantI, pj.I, 12) + (pj.I < wantI * 1.1 ? tx('I') : 0), 0, 100), ease);
    d.O = lerp(d.O, clamp(wantO > 4 ? gap(wantO, pj.O, 12) + (pj.O < wantO * 1.1 ? tx('O') : 0) : 0, 0, 100), ease);
    this.sales = pj.C > 0 ? clamp((wantC + 4) / Math.max(1, jobs.C), 0, 1.3) * (0.75 + 0.25 * this.traffic.flow) : 1;
  }

  _grow(dt) {
    this.growAcc += dt; if (this.growAcc < 0.5) return; this.growAcc = 0;
    if (this.lotsVer !== this.cells.version && (this._lotT = (this._lotT || 0) + 1) % 2) {
      this.lotsVer = this.cells.version; for (const k in this.lots) this.lots[k].length = 0;
      for (const c of this.cells.cells.values()) if (c.zone && !c.bld && c.row === 0) this.lots[c.zone].push(c);
    }
    const pace = 0.24 + Math.sqrt(this.pop) / 280;
    for (const [cat, zs] of [['R', [1, 2]], ['C', [3, 4]], ['I', [5]], ['O', [6]]]) {
      const d = this.demand[cat]; if (d < 4) continue;
      let tries = (d / 100) * pace; tries = Math.floor(tries) + (this.rng.chance(tries % 1) ? 1 : 0);
      while (tries-- > 0) {
        const open = zs.filter((z) => this.lots[z].length); if (!open.length) break;
        const tot = open.reduce((s, z) => s + this.lots[z].length, 0); let r = this.rng.next() * tot, zone = open[0]; for (const z of open) { r -= this.lots[z].length; if (r <= 0) { zone = z; break; } }
        this._growOne(zone);
      }
    }
  }
  _growOne(zone) {
    const L = this.lots[zone], G = GROW[zone]; let best = null, bs = -1;
    for (let i = 0; i < 5; i++) { const c = this.rng.pick(L); if (c.bld || c.zone !== zone || !this.cells.cells.has(c.id)) continue; const s = this.field(this.land, c.x, c.z) * (zone === 5 ? -0.3 : 1) + this.rng.next() * 0.5 + 1; if (s > bs) { bs = s; best = c; } }
    if (!best) return;
    const seg = this.net.segs.get(best.seg); if (!seg) return;
    const lot = this.cells.lot(best, this.rng.int(G.w[0], G.w[1]), this.rng.int(G.d[0], G.d[1]), this.rng);
    if (!lot) { if (this.rng.chance(0.2)) L.splice(L.indexOf(best), 1); return; }
    for (const id of this.bhash.query(...rectBounds(lot, 0))) if (rectsOverlap(lot, this.buildings.get(id), 0.9)) { L.splice(L.indexOf(best), 1); return; }
    const p = this.net.nearestOnSeg(seg, lot.x, lot.z), g = this.terrain.heightAt(lot.x, lot.z);
    const b = this._add({ zone, x: lot.x, z: lot.z, y: lot.y + clamp((g - lot.y) * 0.3, -1.2, 1.2), angle: lot.angle, hw: lot.hw, hd: lot.hd, w: lot.w, d: lot.d, seg: lot.seg, s: p.s, built: 0, dur: this.rng.range(5, 9) * (zone === 2 || zone === 4 || zone === 6 ? 1.6 : 1) });
    this._capacity(b);
  }
  _capacity(b) {
    const G = GROW[b.zone], a = b.w * b.d, c = Math.max(1, Math.round((G.homes || G.jobs)(a, b.level)));
    if (G.homes) b.cap = c; else b.jobs = c;
  }

  _update(b, dt) {
    if (b.built < 1) return;
    let is = b.fire > 0 ? 1 : 0;
    if (!b.seg || !this.net.segs.has(b.seg)) is |= ISSUE.road.bit;
    const land = b.land = this.field(this.land, b.x, b.z), pol = this.field(this.pollution, b.x, b.z), noi = this.field(this.noise, b.x, b.z), prk = this.field(this.park, b.x, b.z);
    b.pol = pol; b.noi = noi; b.prk = prk;
    if (b.def) {
      if (!b.power && !b.def.power) is |= ISSUE.power.bit;
      if (b.def.jobs && !b.water && !b.def.water && !b.def.sewage) is |= ISSUE.water.bit;
      if (b.foulSrc) is |= ISSUE.foul.bit;
      b.staff = Math.round(b.jobs * this.fill); b.issue = is; b.trash += b.jobs * 0.0012 * dt;
      return;
    }
    if (b.state === 'empty') { b.bad += dt; b.issue = 0; if (b.bad > 60) this._remove(b, 'collapsed'); return; }
    const early = this.time - b.born < 40, cat = ZONES[b.zone].cat, home = cat === 'R', big = this.pop;
    if (!b.power) is |= ISSUE.power.bit;
    if (!b.water) is |= ISSUE.water.bit; else if (b.foul) is |= ISSUE.foul.bit;
    if (!b.sewage && b.water) is |= ISSUE.sewage.bit;
    b.trash += (b.pop * 0.0008 + b.staff * 0.0014) * (this.ordinances.recycle ? 0.75 : 1) * dt;
    const bin = (home ? b.cap * 0.8 : b.jobs * 1.3) + 3; if (b.trash > bin) is |= ISSUE.waste.bit;
    const c = this.net.segs.get(b.seg)?.cov || {};
    const cr = big > 600 ? clamp(0.16 + Math.min(0.3, big / 40000) + this.unemployment * 0.8 + (b.zone === 4 ? 0.15 : 0) - (c.police || 0) * 0.62 - land * 0.18) * (this.ordinances.watch ? 0.8 : 1) : 0;
    b.crime = lerp(b.crime, cr, 0.15); if (b.crime > 0.42) is |= ISSUE.crime.bit;
    const T = this.tax[cat]; if (T > 13) is |= ISSUE.tax.bit;
    if (home) {
      if (pol > 0.3) is |= ISSUE.pollution.bit;
      if (big > 450 && (c.health || 0) < 0.12) is |= ISSUE.health.bit;
      let h = 49 + (9 - T) * 2 + land * 12;
      h += b.power ? 4 : -28; h += b.water ? 4 : -24; if (b.water && !b.sewage) h -= 18; if (b.foul) h -= 22;
      h += (c.health || 0) * 7 - (big > 450 ? 4 : 0); h += (c.fire || 0) * 4 - (big > 300 ? 2 : 0); h += (c.police || 0) * 4; h += (c.school || 0) * 6 + (c.college || 0) * 4 + (c.university || 0) * 3;
      h += prk * 13 + this.transit.access(b.x, b.z) * 6;
      h -= Math.min(1, pol) * 34 + noi * (b.zone === 1 ? 22 : 13) + b.crime * 24 + this.unemployment * 30 + (1 - this.traffic.flow) * 12; if (is & ISSUE.waste.bit) h -= 16; if (b.fire > 0) h -= 40;
      if (this.ordinances.meters) h -= 1.5; for (const k of this.civicBonus()) h += k;
      b.happy = lerp(b.happy, clamp(h, 0, 100), 0.12);
      const full = b.cap * clamp(0.5 + b.happy / 100, 0.2, 1);
      if (b.pop < full && this.demand.R > 1) { const n = Math.min(full - b.pop, Math.max(0.6, b.cap * 0.07) * dt * 0.5); b.pop += n; b.moved = (b.moved || 0) + n; }
      else if (b.pop > full) b.pop -= Math.min(b.pop - full, b.cap * 0.02 * dt);
      const score = land * 0.62 + (c.school || 0) * 0.16 + (c.college || 0) * 0.12 + (c.university || 0) * 0.1 + (b.happy - 50) * 0.002;
      this._level(b, score, is, dt, [0, 0.38, 0.56, 0.72, 0.87]);
    } else {
      b.staff = b.jobs * this.fill;
      if (!early && this.fill < 0.45 && this.pop > 60) is |= ISSUE.workers.bit;
      let h = 60 + (9 - T) * 2; if (!b.power) h -= 40; if (!b.water) h -= 20; if (is & ISSUE.waste.bit) h -= 15; h -= b.crime * 25; h += (c.fire || 0) * 8 + (c.police || 0) * 6;
      let score = 0;
      if (cat === 'C') { if (!early && this.sales < 0.5 && this.pop > 60) is |= ISSUE.customers.bit; h += (this.sales - 0.8) * 40 + prk * 8; score = land * 0.72 + clamp(this.sales) * 0.2 + (c.police || 0) * 0.08; }
      else if (cat === 'I') { h += 6 * this.fill; score = 0.12 + (c.fire || 0) * 0.26 + (c.police || 0) * 0.16 + this.edu * 0.42 + this.traffic.flow * 0.14; }
      else { if (this.edu < 0.14) is |= ISSUE.school.bit; h += this.edu * 24; score = land * 0.5 + this.edu * 0.58 + this.transit.access(b.x, b.z) * 0.08; }
      b.happy = lerp(b.happy, clamp(h, 0, 100), 0.12);
      this._level(b, score, is, dt, cat === 'I' ? [0, 0.42, 0.56, 0.7, 0.84] : [0, 0.42, 0.57, 0.72, 0.86]);
    }
    b.issue = early ? is & ~(ISSUE.power.bit | ISSUE.water.bit | ISSUE.sewage.bit) | (is & 1) : is;
    if (b.issue & HARD || b.happy < 14) b.bad += dt * (b.issue & (ISSUE.power.bit | ISSUE.water.bit | ISSUE.road.bit) ? 1 : b.issue & HARD & ~ISSUE.waste.bit ? 0.5 : 0.22); else b.bad = Math.max(0, b.bad - dt * 2);
    if (b.bad > 95) { b.state = 'empty'; b.bad = 0; b.pop = 0; b.staff = 0; b.issue = 0; this.emit('building~', b); if (!this._lastAb || this.time - this._lastAb > 45) { this._lastAb = this.time; this.news('warn', 'Buildings are being abandoned. Check what their owners are missing.', b); } }
    if (b.fire <= 0 && this.pop > 150) {
      let p = 0.000014 * (b.zone === 5 ? 2.2 : 1) * (1 - 0.7 * (c.fire || 0)) * (this.ordinances.alarms ? 0.55 : 1) * dt;
      if (this.rng.chance(p)) this.ignite(b);
    }
  }
  civicBonus() { if (this._civT !== this.tick) { this._civT = this.tick; this._civ = []; for (const b of this.services()) if (b.def.civic && b.built >= 1) this._civ.push(b.def.civic); } return this._civ; }
  _level(b, score, is, dt, steps) {
    let t = 1; for (let i = 1; i < 5; i++) if (score >= steps[i]) t = i + 1;
    b.target = t; b.score = score; b.nextAt = steps[b.level] ?? 1;
    if (t > b.level && !(is & HARD) && b.happy > 45) {
      b.xp += dt; if (b.xp > 45 + b.level * 24) { b.xp = 0; b.level++; this._capacity(b); b.built = 0.35; b.dur = 7; b.rebuild = true; this.emit('building~', b, 'level'); }
    } else b.xp = Math.max(0, b.xp - dt * 0.3);
  }

  // ---- Fire -----------------------------------------------------------------------------------
  ignite(b) { if (b.fire > 0 || b.built < 1) return; b.fire = 0.02; b.crew = 0; b.issue |= 1; this.news('fire', `Fire at ${this.address(b)}`, b); this._callFire(b); this.emit('fire', b); }
  _callFire(b) {
    let best = null, bd = 1e9;
    for (const s of this.services()) if (s.def.cover === 'fire' && s.built >= 1 && (s.out || 0) < Math.round(s.def.vehicles * this.eff('fire'))) { const d = Math.hypot(s.x - b.x, s.z - b.z); if (d < bd) { bd = d; best = s; } }
    if (!best) return false;
    const v = this.traffic.spawn('fire', { seg: best.seg, s: best.s }, { seg: b.seg, s: b.s, x: b.x, z: b.z }, {
      urgent: true, onDone: (t) => {
        if (t.data.home) { this.traffic.remove(t); return; }
        if (!t.data.there) { t.data.there = true; if (b.fire > 0 && !b.gone) { b.crew++; t.data.b = b; } t.hold = 1; return; }
        if (b.fire > 0 && !b.gone) { t.hold = 1; return; }
        if (t.data.b) b.crew--; t.data.home = true; t.urgent = false;
        if (!this.traffic.redirect(t, { seg: best.seg, s: best.s, x: best.x, z: best.z })) this.traffic.remove(t);
      }, onGone: () => { best.out = Math.max(0, (best.out || 1) - 1); }, data: {},
    });
    if (v) { best.out = (best.out || 0) + 1; b.called = true; return true; }
    // Next door: the crew walks over.
    if (bd < 60) { b.crew++; b.called = true; return true; }
    return false;
  }
  _burn(b, dt) {
    if (b.crew > 0) b.fire -= (dt / 9) * b.crew; else b.fire += dt / 62;
    if (!b.called && this.tick % 12 === 0) this._callFire(b);
    if (b.fire <= 0) { b.fire = 0; b.called = false; b.crew = 0; this.emit('building~', b); return; }
    if (b.fire > 0.7 && this.rng.chance(dt * 0.006)) { const n = this.bhash.query(b.x - 26, b.z - 26, b.x + 26, b.z + 26).map((i) => this.buildings.get(i)).filter((q) => q !== b && !q.fire && !q.def); if (n.length) this.ignite(this.rng.pick(n)); }
    if (b.fire >= 1) {
      this.stats.burned++; const a = this.address(b);
      if (b.def) { b.fire = 0; b.called = false; b.crew = 0; b.built = 0.2; b.dur = 40; b.state = 'build'; this.emit('building~', b); this.news('fire', `${b.def.name} was gutted by fire and is being rebuilt.`, b); }
      else { this._remove(b, 'burned'); this.news('fire', `${a} burned to the ground.`, b); }
    }
  }
  address(b) { const s = this.net.segs.get(b.seg); return b.def ? b.def.name : `${1 + Math.floor((b.s || 0) / 8) * 2 + (b.id % 2)} ${s ? s.name : 'an unnamed track'}`; }

  // ---- Waste -------------------------------------------------------------------------------------
  _waste(dt) {
    const u = this.util; let max = 0, burn = 0; const plants = [];
    for (const b of this.services()) if (b.def.store && b.built >= 1 && b.seg) { max += b.def.store; if (b.power) burn += (b.def.burn || 0) * this.eff('waste'); plants.push(b); }
    u.storeMax = max; u.burn = burn; u.store = Math.max(0, u.store - (burn * dt) / MONTH);
    if (this.tick % 4 !== 0 || !plants.length || u.store >= max) return;
    let worst = null, w = 0;
    for (let i = 0; i < 40; i++) { const b = this._sampleB(); if (!b || b.binT > this.time) continue; const s = b.trash / (1 + ((b.cap || b.jobs || 4) * 0.8 + 3)); if (s > w) { w = s; worst = b; } }
    if (!worst || w < 0.22) return;
    let best = null, bd = 1e9; for (const p of plants) if ((p.out || 0) < Math.round(p.def.trucks * this.eff('waste')) && p.comp === worst.comp) { const d = Math.hypot(p.x - worst.x, p.z - worst.z); if (d < bd) { bd = d; best = p; } }
    if (!best) return;
    worst.binT = this.time + 45;
    const v = this.traffic.spawn('bin', { seg: best.seg, s: best.s }, { seg: worst.seg, s: worst.s, x: worst.x, z: worst.z }, {
      urgent: false, data: { load: 0 }, onDone: (t) => {
        if (t.data.home) { this._tip(t); this.traffic.remove(t); return; }
        if (!t.data.there) { t.data.there = true; t.hold = 2.5; this._collect(t, this.net.segs.get(t.path[t.pi].seg)); return; }
        t.data.home = true; if (!this.traffic.redirect(t, { seg: best.seg, s: best.s, x: best.x, z: best.z })) { this._tip(t); this.traffic.remove(t); }
      }, onGone: (t) => { this._tip(t); best.out = Math.max(0, (best.out || 1) - 1); },
    });
    if (v) best.out = (best.out || 0) + 1;
    else if (bd < 70) { u.store += worst.trash; worst.trash = 0; }
  }
  _tip(t) { this.util.store = Math.min(this.util.storeMax || 0, this.util.store + t.data.load); t.data.load = 0; }
  _collect(v, seg) {
    if (!seg) return; const room = 170;
    const bb = this.net.hash.boxes.get(seg.id);
    for (const id of this.bhash.query(bb[0] - 30, bb[1] - 30, bb[2] + 30, bb[3] + 30)) { const b = this.buildings.get(id); if (b.seg !== seg.id || v.data.load >= room) continue; const t = Math.min(b.trash, room - v.data.load); b.trash -= t; v.data.load += t; }
  }
  onTraverse(v, seg) { if (v.type === 'bin' && !v.data.home) this._collect(v, seg); }
  _sampleB() {
    if (this._ids === undefined || this._idsT !== this.buildings.size || this.tick - this._idsTick > 40) { this._ids = [...this.buildings.keys()]; this._idsT = this.buildings.size; this._idsTick = this.tick; }
    return this._ids.length ? this.buildings.get(this._ids[Math.floor(this.rng.next() * this._ids.length)]) : null;
  }

  // ---- Trips ------------------------------------------------------------------------------------------
  /** How busy the streets are at this hour, around 1 on average. */
  rush() { const h = this.hour; return 0.42 + 1.0 * Math.exp(-(((h - 8.2) / 1.5) ** 2)) + 1.1 * Math.exp(-(((h - 17.3) / 1.9) ** 2)) + 0.55 * Math.exp(-(((h - 12.6) / 2.2) ** 2)) - 0.26 * Math.exp(-(((h - 2.8) / 2.4) ** 2)); }
  _pickOf(test) { for (let i = 0; i < 26; i++) { const b = this._sampleB(); if (b && b.built >= 1 && b.seg && b.state === 'ok' && test(b)) return b; } return null; }
  _gate(kind) { const l = []; for (const n of this.net.nodes.values()) if (n.gate === kind) l.push(n); return l.length ? this.rng.pick(l) : null; }
  _trips(dt) {
    const rush = this.rush(), rate = (0.05 + 0.016 * this.pop ** 0.58) * rush;
    this.tripAcc += (rate + 0.32 * (0.5 + rush * 0.5)) * dt;
    while (this.tripAcc >= 1) {
      this.tripAcc--;
      const r = this.rng.next();
      if (r < 0.32 / (rate + 0.32) || this.pop < 5) { this._through(); continue; }
      const q = this.rng.next(), h = this.hour, scale = Math.max(1, this.pop / 900); this.stats.trips++;
      const night = this.ordinances.nightfreight && h > 6.5 && h < 20;
      if (q < 0.46) {
        const a = this._pickOf((b) => b.zone <= 2 && b.zone && b.pop > 0), b = this._pickOf((c) => c.jobs > 0 && c.staff > 0); if (!a || !b) continue;
        if (h > 13 || (h > 12 && this.rng.chance(0.5))) this._go(b, a, scale); else this._go(a, b, scale);
      } else if (q < 0.74) {
        const a = this._pickOf((b) => b.zone <= 2 && b.zone && b.pop > 0), b = this._pickOf((c) => c.zone === 3 || c.zone === 4 || (c.def && c.def.park)); if (!a || !b) continue;
        if (this.rng.chance(0.5)) this._go(b, a, scale); else this._go(a, b, scale);
      } else if (q < 0.9) {
        if (night && this.rng.chance(0.8)) continue;
        const a = this._pickOf((b) => b.zone === 5); if (!a) continue;
        const b = this.rng.chance(0.6) ? this._pickOf((c) => c.zone === 3 || c.zone === 4) : null;
        if (b) this.traffic.spawn('lorry', a, b, { tint: this.rng.next() }); else { const g = this._gate('out'); if (g) this.traffic.spawn('lorry', a, { node: g.id, x: g.x, z: g.z }, { tint: this.rng.next() }); }
      } else {
        const g = this._gate('in'), b = this._pickOf(() => true); if (!g || !b) continue;
        if (this.rng.chance(0.55)) this.traffic.spawn(this.rng.chance(0.15) ? 'van' : 'car', { node: g.id }, b, { tint: this.rng.next() });
        else { const o = this._gate('out'); if (o) this.traffic.spawn('car', b, { node: o.id, x: o.x, z: o.z }, { tint: this.rng.next() }); }
      }
    }
    // Patrols and ambulances keep the streets honest.
    if (this.tick % 90 === 0) for (const s of this.services()) if ((s.def.cover === 'police' || s.def.cover === 'health') && s.built >= 1 && (s.out || 0) < 1 && this.pop > 80) {
      const b = this._pickOf((c) => !c.def && Math.hypot(c.x - s.x, c.z - s.z) < s.def.range * 0.8); if (!b) continue;
      const kind = s.def.cover === 'police' ? 'police' : 'ambulance';
      const v = this.traffic.spawn(kind, s, b, { onDone: (t) => { if (t.data.home) { this.traffic.remove(t); return; } if (!t.data.w) { t.data.w = 1; t.hold = 3; return; } t.data.home = true; if (!this.traffic.redirect(t, { seg: s.seg, s: s.s, x: s.x, z: s.z })) this.traffic.remove(t); }, onGone: () => { s.out = Math.max(0, (s.out || 1) - 1); }, data: {} });
      if (v) s.out = (s.out || 0) + 1;
    }
  }
  _go(a, b, scale) {
    if (a === b) return;
    const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < 130) return; // close enough to walk
    if (this.transit.tryTrip(a.x, a.z, b.x, b.z, scale, this.rng.next())) return;
    this.traffic.spawn(this.rng.chance(0.08) ? 'van' : 'car', a, b, { tint: this.rng.next() });
  }
  _through() {
    const gi = [...this.net.nodes.values()].filter((n) => n.gate === 'in'); if (!gi.length) return;
    const a = this.rng.pick(gi), out = [...this.net.nodes.values()].filter((n) => n.gate === 'out' && Math.sign(n.x) !== Math.sign(a.x))[0]; if (!out) return;
    this.traffic.spawn(this.rng.chance(0.22) ? 'lorry' : this.rng.chance(0.12) ? 'van' : 'car', { node: a.id }, { node: out.id, x: out.x, z: out.z }, { tint: this.rng.next() });
  }

  // ---- Money -----------------------------------------------------------------------------------------
  /** Monthly tax from one grown building. */
  taxOf(b) {
    const L = b.level, ok = b.power ? 1 : 0.5, t = this.tax;
    if (b.zone <= 2) return b.pop * (b.zone === 1 ? 6.4 + 1.4 * L : 3.2 + 0.8 * L) * (t.R / 9);
    if (b.zone <= 4) return b.staff * (b.zone === 3 ? 10.5 + 2.8 * L : 5.5 + 1.5 * L) * (t.C / 9) * Math.min(1.1, this.sales || 1) * ok * (this.ordinances.nightfreight ? 0.95 : 1);
    if (b.zone === 5) return b.staff * (9.5 + 2.3 * L) * (t.I / 9) * ok * (0.6 + 0.4 * this.traffic.flow);
    return b.staff * (5.5 + 1.4 * L) * (t.O / 9) * ok * (0.6 + 0.4 * Math.min(1, this.edu * 3));
  }
  _economy() {
    const inc = { homes: 0, shops: 0, industry: 0, offices: 0, fares: 0, visitors: 0 }, exp = {};
    for (const k in BUDGETS) exp[k] = 0;
    for (const b of this.buildings.values()) {
      if (b.def) { exp[b.def.budget] += b.def.upkeep * (this.budget[b.def.budget] / 100); continue; }
      if (b.built < 1 && !b.rebuild) continue;
      inc[b.zone <= 2 ? 'homes' : b.zone <= 4 ? 'shops' : b.zone === 5 ? 'industry' : 'offices'] += this.taxOf(b);
    }
    for (const s of this.net.segs.values()) if (!s.fixed) exp.roads += s.len * ROADS[s.type].upkeep * (this.budget.roads / 100);
    for (const l of this.transit.lines) { exp.transit += (l.mode === 'bus' ? l.buses.length * 60 : l.want * 200 + l.stops.length * 40) * (this.budget.transit / 100); if (!this.ordinances.freefares) inc.fares += l.riders * 0.55; }
    inc.visitors = this.tourism * 1.8 * clamp(this.happy / 60, 0.4, 1.2);
    exp.council = this.pop * (0.5 + 5 * clamp(this.pop / 12000));
    let ord = 0; for (const k in this.ordinances) if (this.ordinances[k]) ord += ORDINANCES[k].flat + ORDINANCES[k].per * this.pop;
    if (ord) exp.ordinances = ord;
    if (this.loans.length) exp.loans = this.loans.reduce((s, l) => s + l.pay, 0);
    const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    this.ledger = { income: inc, expense: exp, in: sum(inc), out: sum(exp), net: sum(inc) - sum(exp) };
    if (!this.sandbox && this.money < 0 && (!this._warnT || this.time - this._warnT > MONTH * 0.7)) { this._warnT = this.time; this.news('money', 'The treasury is overdrawn. Raise taxes, trim budgets or take a loan.'); }
  }
  _newMonth() {
    for (const l of [...this.loans]) { l.left -= l.pay; if (l.left <= 1) this.loans.splice(this.loans.indexOf(l), 1); }
    this.history.push({ m: this.month, pop: this.pop, money: Math.round(this.money), happy: Math.round(this.happy), in: Math.round(this.ledger.in), out: Math.round(this.ledger.out), flow: Math.round(this.traffic.flow * 100), riders: Math.round(this.transit.lines.reduce((s, l) => s + l.riders, 0)) });
    if (this.history.length > 240) this.history.shift();
    if (this.util.storeMax && this.util.store > this.util.storeMax * 0.9) this.news('warn', 'Waste storage is nearly full.');
    this.emit('month');
  }

  // ---- Saving ----------------------------------------------------------------------------------------------
  save() {
    const T = this.terrain, t = T.trees, live = []; for (let i = 0; i < t.n; i++) if (t.alive[i]) live.push(i);
    const tx = new Int16Array(live.length * 2), tk = new Uint8Array(live.length * 2);
    live.forEach((i, k) => { tx[k * 2] = Math.round(t.x[i] * 16); tx[k * 2 + 1] = Math.round(t.z[i] * 16); tk[k * 2] = t.kind[i]; tk[k * 2 + 1] = Math.round(t.scale[i] * 100); });
    const q = new Int16Array(V * V); for (let i = 0; i < q.length; i++) q[i] = Math.round(T.base[i] * 200);
    const r = (v, k = 100) => Math.round(v * k) / k;
    const zones = []; for (const c of this.cells.cells.values()) if (c.zone) zones.push(Math.round(c.x * 10), Math.round(c.z * 10), c.zone);
    return {
      v: 1, name: this.name, map: this.map, seed: this.seed, sandbox: this.sandbox, saved: Date.now(), time: r(this.time), money: Math.round(this.money), loans: this.loans, tax: this.tax, budget: this.budget,
      ordinances: this.ordinances, tier: this.tier, pop: this.pop, happy: r(this.happy), edu: r(this.edu, 1e4), demand: this.demand, store: r(this.util.store), history: this.history, stats: this.stats, gate: this.gate, goal: this.goal || 0, nextB: this.nextB,
      ground: packBytes(new Uint8Array(q.buffer)), trees: packBytes(new Uint8Array(tx.buffer)), treeK: packBytes(tk),
      pol: packBytes(new Uint8Array(Float32Array.from(this.pollution).buffer)), land: packBytes(new Uint8Array(Float32Array.from(this.land).buffer)),
      roads: this.net.save(), zones,
      buildings: [...this.buildings.values()].map((b) => [b.id, b.key || b.zone, r(b.x), r(b.y), r(b.z), r(b.angle, 1e4), b.w, b.d, b.level, b.seed, r(Math.min(1, b.built)), r(b.pop), r(b.trash), r(b.happy), b.state === 'empty' ? 1 : 0, r(b.xp), b.jobs]),
      transit: this.transit.save(),
    };
  }
  static load(d) {
    const c = new City({ name: d.name, map: d.map, seed: d.seed, sandbox: d.sandbox }), T = c.terrain;
    const q = new Int16Array(unpackBytes(d.ground).buffer); for (let i = 0; i < q.length; i++) T.base[i] = q[i] / 200; T.h.set(T.base);
    const tx = new Int16Array(unpackBytes(d.trees).buffer), tk = unpackBytes(d.treeK), n = tk.length / 2, xs = [], zs = [], ks = [], ss = [];
    for (let i = 0; i < n; i++) { xs.push(tx[i * 2] / 16); zs.push(tx[i * 2 + 1] / 16); ks.push(tk[i * 2]); ss.push(tk[i * 2 + 1] / 100); }
    T.setTrees(xs, zs, ks, ss);
    Object.assign(c, { time: d.time, money: d.money, loans: d.loans, tax: d.tax, budget: { ...c.budget, ...d.budget }, ordinances: d.ordinances, tier: d.tier, happy: d.happy, edu: d.edu, demand: d.demand, history: d.history, stats: d.stats, gate: d.gate, goal: d.goal });
    c.util.store = d.store;
    c.pollution.set(new Float32Array(unpackBytes(d.pol).buffer)); c.land.set(new Float32Array(unpackBytes(d.land).buffer));
    c.net.load(d.roads);
    for (const a of d.buildings) {
      const [id, kind, x, y, z, angle, w, dd, level, seed, built, pop, trash, happy, empty, xp, jobs] = a, key = typeof kind === 'string' ? kind : undefined;
      if (key && !SERVICES[key]) continue;
      const b = { id, key, zone: key ? undefined : kind, x, y, z, angle, w, d: dd, hw: w * CELL / 2 - 0.05, hd: dd * CELL / 2 - 0.05, level, seed, built, dur: 6, pop, trash, happy, xp, jobs, cap: 0, staff: 0, land: 0.3, crime: 0, issue: 0, bad: 0, fire: 0, state: empty ? 'empty' : built < 1 ? 'build' : 'ok', born: d.time - 60, power: true, water: true, sewage: true, foul: false, seg: 0, s: 0 };
      b.def = key ? SERVICES[key] : null; if (!b.def) c._capacity(b);
      c.buildings.set(id, b); c.bhash.add(id, ...rectBounds(b, 0)); c._attach(b);
    }
    c.nextB = d.nextB;
    c.settle();
    for (let i = 0; i < d.zones.length; i += 3) { let best = null, bd = 5; const x = d.zones[i] / 10, z = d.zones[i + 1] / 10; c.cells.near(x, z, 5, (k) => { const q2 = Math.hypot(k.x - x, k.z - z); if (q2 < bd) { bd = q2; best = k; } }); if (best) best.zone = d.zones[i + 2]; }
    c.cells.version++;
    c._measureShore(); c.transit.load(d.transit); c._coverage(); c._parks(); c._utilities(); c._totals(); c._demand(); c._economy();
    c._m = c.month;
    return c;
  }
}

export const LOANS = [
  { name: 'Local bank', amount: 25000, rate: 0.12, months: 18, unlock: 0 },
  { name: 'Regional fund', amount: 80000, rate: 0.16, months: 30, unlock: 2 },
  { name: 'Municipal bond', amount: 260000, rate: 0.2, months: 48, unlock: 4 },
];
export { fmtMoney };
