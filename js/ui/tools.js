// What happens when the player clicks the ground.
import { ROADS, BRIDGE_GAP } from '../sim/roads.js';
import { ZONES } from '../sim/cells.js';
import { SERVICES, TIERS, ZONE_UNLOCK } from '../sim/catalog.js';
import { MinHeap, clamp, fmtMoney, lerp, wrapAngle } from '../core/util.js';

export const ELEV_STEP = 6, ELEV_MAX = 18;
export const BRUSH = { S: 9, M: 20, L: 38 };
const GRID = 88;                         // room for two rows of the deepest lots
const VIEW_OF = { power: 'power', water: 'water', waste: 'waste', health: 'health', fire: 'fire', police: 'police', education: 'education', parks: 'parks', transit: 'transit' };

export class Tools {
  constructor(game) {
    this.game = game; this.tool = null; this.sx = -1; this.sy = -1; this.over = false;
    this.elev = 0; this.snap = true; this.brush = 'M'; this.rot = 0; this.label = null; this.roadMode = 'straight'; this.zoneMode = 'brush';
    this.strength = 1; this.pts = []; this.dirty = true; this.pressed = false; this.touch = false; this.ready = false;
    this.heap = new MinHeap();
  }
  get city() { return this.game.city; }
  get ghost() { return this.game.ghost; }
  get zone() { return this.tool?.kind === 'zone' ? this.tool.zone : 0; }
  get busy() { return this.pts.length > 0; }

  set(tool) {
    this.finish();
    this.tool = tool; this.pts = []; this.dir = null; this.dirty = true; this.pressed = false; this.ready = false; this.last = null; this.hit = null;
    const g = this.ghost; g.clear(); g.showCells(tool && (tool.kind === 'zone' || tool.kind === 'road'), false);
    this.game.setAutoView(tool?.kind === 'service' ? VIEW_OF[SERVICES[tool.key].cat] : tool?.kind === 'line' ? 'transit' : null);
    this.label = null; this.game.emit('tool', tool);
  }
  /** Step back: drop the current run first, then the tool. */
  cancel() {
    if (this.pts.length) { this.pts.pop(); if (this.tool.kind === 'road' && this.roadMode !== 'grid') this.pts.length = 0; this.dir = null; this.ready = false; this.dirty = true; this.game.emit('tool', this.tool); return true; }
    if (this.tool) { this.set(null); return true; }
    return false;
  }
  setElev(d) { this.elev = clamp(this.elev + d * ELEV_STEP, 0, ELEV_MAX); this.dirty = true; this.game.emit('tool', this.tool); }
  setMode(m) { if (this.tool?.kind === 'road') this.roadMode = m; else if (this.tool?.kind === 'zone') this.zoneMode = m; this.pts = []; this.dir = null; this.ready = false; this.dirty = true; this.game.emit('tool', this.tool); }

  // ---- Pointer ------------------------------------------------------------------------
  move(sx, sy) { this.sx = sx; this.sy = sy; this.over = true; this.dirty = true; if (this.pressed) this._drag(); }
  leave() { if (this.touch) return; this.over = false; this.label = null; this.ghost.clear(); this.dirty = false; }

  /** Ground under a screen point, optionally on a plane `up` metres above it. */
  ground(sx = this.sx, sy = this.sy, up = 0) {
    const r = this.game.stage.ray(sx, sy), p = this.city.terrain.raycast(r.o, r.d, {}); if (!p) return null;
    if (up && r.d.y < -0.05) { const k = -up / r.d.y; p.x -= r.d.x * k; p.z -= r.d.z * k; p.y = this.city.terrain.heightAt(p.x, p.z) + up; }
    return p;
  }
  /** Road under a screen point, bridges first. */
  road(sx = this.sx, sy = this.sy, slack = 1.5) {
    const net = this.city.net, r = this.game.stage.ray(sx, sy), p = this.city.terrain.raycast(r.o, r.d, {}); if (!p || r.d.y > -0.03) return null;
    for (let up = 27; up >= 0; up -= 1.5) {
      const k = -up / r.d.y, x = p.x - r.d.x * k, z = p.z - r.d.z * k, y = p.y + up, q = net.nearest(x, z, 16);
      if (q && q.d < ROADS[q.seg.type].hw + slack && Math.abs(q.y - y) < (up ? 1.2 : 2.6)) return q;
    }
    return null;
  }
  building(sx = this.sx, sy = this.sy) {
    const r = this.game.stage.ray(sx, sy), p = this.city.terrain.raycast(r.o, r.d, {}), t = p ? Math.hypot(p.x - r.o.x, p.y - r.o.y, p.z - r.o.z) + 4 : 1e9;
    return this.game.buildings.pick(r.o, r.d, t)?.b || null;
  }

  press(sx, sy) {
    this.sx = sx; this.sy = sy; this.over = true; const t = this.tool; if (!t) return;
    this.pressed = true; this.last = null; this.dragT = 0;
    if (t.kind === 'zone' && this.zoneMode === 'brush') this._drag();
    else if (t.kind === 'land') { const p = this.ground(); this.level = p ? this.city.terrain.baseAt(p.x, p.z) : 0; }
    else if (t.kind === 'raze' || t.kind === 'upgrade') this.hitFirst = true;
  }
  release(moved) {
    const t = this.tool; if (!t || !this.pressed) return; this.pressed = false;
    if (t.kind === 'land') { this.city.endSculpt(); this.dirty = true; }
    else if (t.kind === 'zone' && this.zoneMode === 'brush') this.dirty = true;
    else if (!moved || (t.kind !== 'raze' && t.kind !== 'upgrade' && !this.touch)) this.click();
  }
  _drag() {
    const t = this.tool, c = this.city;
    if (t.kind === 'zone' && this.zoneMode === 'brush') {
      const p = this.ground(); if (!p) return; const r = BRUSH[this.brush], a = this.last || p, n = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.z - a.z) / (r * 0.6))); let k = 0;
      for (let i = 1; i <= n; i++) k += c.paintZone(lerp(a.x, p.x, i / n), lerp(a.z, p.z, i / n), r, t.zone);
      this.last = p; if (k) this.game.sound('zone');
    } else if (t.kind === 'upgrade') {
      const q = this.road(); if (q && q.seg.id !== this.lastSeg) { this.lastSeg = q.seg.id; if (q.seg.type !== t.type) this._upgrade(q.seg, true); }
    } else if (t.kind === 'raze') { this.razeDrag = true; }
  }
  tick(dt) {
    const t = this.tool; if (!t) return;
    if (this.pressed && t.kind === 'land') this._landscape(dt);
    if (this.pressed && t.kind === 'raze' && this.razeDrag) { this.dragT += dt; if (this.dragT > 0.09) { this.dragT = 0; this._raze(true); } }
    if (!this.pressed) { this.razeDrag = false; this.lastSeg = 0; }
    if (this.dirty && this.over) { this.dirty = false; this._refresh(); }
    this.ghost.showCells(t.kind === 'zone' || t.kind === 'road', false);
  }
  /** Commit whatever the preview shows. */
  click() {
    const t = this.tool; if (!t) return; this._refresh();
    ({ road: () => this._clickRoad(), upgrade: () => { const q = this.road(); if (q) this._upgrade(q.seg); }, zone: () => { const p = this.ground(); if (p && this.zoneMode === 'fill' && this.city.fillZone(p.x, p.z, t.zone)) this.game.sound('zone'); }, service: () => this._place(), raze: () => this._raze(), line: () => this._clickLine() })[t.kind]?.();
    this.dirty = true; this.game.emit('tool', t);
  }
  say(text, bad, p) { this.label = { text, bad, p }; }

  // ---- Previews ---------------------------------------------------------------------------
  _refresh() {
    const g = this.ghost, t = this.tool; g.clear(); this.label = null; this.ready = false; if (!t) return;
    ({ road: () => this._previewRoad(), upgrade: () => this._previewUpgrade(), zone: () => this._previewZone(), service: () => this._previewService(), raze: () => this._previewRaze(), land: () => this._previewLand(), line: () => this._previewLine() })[t.kind]?.();
  }

  // Roads
  /** Where the pointer lands once snapping has had its say. */
  _end() {
    const net = this.city.net, up = this.elev, direct = this.road(this.sx, this.sy, 5);
    let p = direct && Math.abs(direct.y - this.city.terrain.baseAt(direct.x, direct.z)) > BRIDGE_GAP ? { x: direct.x, y: direct.y, z: direct.z } : this.ground(this.sx, this.sy, up); if (!p) return null;
    const s = net.snap(p.x, p.z, 11), want = direct && p.x === direct.x ? p.y : this.city.terrain.heightAt(p.x, p.z) + up;
    if (s && Math.abs(s.y - want) < 3.4) return { ...s, elev: 0 };
    const e = { x: p.x, z: p.z, y: Math.max(p.y, 0.4) + (up && !direct ? 0 : 0), elev: up }, a = this.pts[this.pts.length - 1];
    if (a && this.snap) {
      const dx = e.x - a.x, dz = e.z - a.z, L = Math.hypot(dx, dz); if (L < 4) return e;
      const ang = Math.atan2(dx, dz); let best = null, bd = 1;
      for (const r of this._refs(a)) for (let k = 0; k < 8; k++) { const d = Math.abs(wrapAngle(ang - r - k * Math.PI / 4)), tol = k % 2 ? 0.07 : 0.13; if (d < tol && d / tol < bd) { bd = d / tol; best = r + k * Math.PI / 4; } }
      const q = Math.max(16, Math.round(L / 8) * 8), use = best ?? ang; e.x = a.x + Math.sin(use) * q; e.z = a.z + Math.cos(use) * q; e.line = best !== null;
      const s2 = net.snap(e.x, e.z, 6); if (s2 && Math.abs(s2.y - want) < 3.4) return { ...s2, elev: 0 };
    }
    return e;
  }
  _refs(a) {
    const net = this.city.net, out = [];
    if (this.dir !== null && this.dir !== undefined) out.push(this.dir);
    if (a.node && net.nodes.has(a.node)) for (const id of net.nodes.get(a.node).segs) { const s = net.segs.get(id), i = s.a === a.node ? 0 : s.n; out.push(Math.atan2(s.tx[i], s.tz[i])); }
    else if (a.seg && net.segs.has(a.seg)) { const q = net.posAt(net.segs.get(a.seg), a.s, {}); out.push(Math.atan2(q.tx, q.tz)); }
    if (!out.length) out.push(0);
    return out;
  }
  /** Heading a road would leave this point on, if it simply carried on. */
  _onward(a) {
    if (this.dir !== null && this.dir !== undefined) return this.dir;
    const n = a.node && this.city.net.nodes.get(a.node); if (!n || n.segs.length !== 1) return null;
    const s = this.city.net.segs.get(n.segs[0]), i = s.a === a.node ? 0 : s.n, k = i ? 1 : -1; return Math.atan2(s.tx[i] * k, s.tz[i] * k);
  }
  _req(type, a, b, c) { return { type, a, b, cx: c?.x, cz: c?.z, elevA: a.elev || 0, elevB: b.elev || 0 }; }
  _previewRoad() {
    const c = this.city, g = this.ghost, T = ROADS[this.tool.type], P = this._end(); if (!P) return; this.P = P; const hw = T.hw, S = this.pts;
    const spot = (q, col) => g.dot(q.x, q.y ?? c.terrain.heightAt(q.x, q.z), q.z, Math.max(3, hw * 0.55), col);
    if (!c.unlocked(T.unlock)) { this.say(`Opens at ${TIERS[T.unlock].name}`, true); return; }
    if (!S.length) { spot(P, P.node || P.seg ? '#ffd34d' : '#eaf6ff'); this.say(this.elev ? `Start, ${this.elev} m up` : P.node || P.seg ? 'Join here' : 'Start'); if (this.touch) this.ready = false; return; }
    S.forEach((q) => spot(q, '#ffd34d'));
    if (this.roadMode === 'grid') { this._previewGrid(P); return; }
    if (this.roadMode === 'curve' && S.length === 1) { const a = S[0]; g.ribbon([{ pts: [[a.x, a.y ?? 0, a.z], [P.x, P.y ?? 0, P.z]].map(([x, y, z]) => [x, Math.max(y, c.terrain.heightAt(x, z)), z]), hw: 0.6 }], 'good'); spot(P); this.say('Click to set the bend'); this.plan = null; this.ready = true; return; }
    const a = S[0]; let ctrl = null;
    if (this.roadMode === 'curve') ctrl = S[1];
    else if (this.roadMode === 'flow') { const d = this._onward(a); if (d !== null) { const dx = P.x - a.x, dz = P.z - a.z, f = dx * Math.sin(d) + dz * Math.cos(d), L2 = dx * dx + dz * dz; if (f > Math.sqrt(L2) * 0.2) { const t = Math.min(L2 / (2 * f), Math.sqrt(L2) * 1.1); ctrl = { x: a.x + Math.sin(d) * t, z: a.z + Math.cos(d) * t }; } } }
    const p = this.plan = c.planRoad(this._req(this.tool.type, a, P, ctrl)); this.ctrl = ctrl;
    if (p.pts) { g.ribbon([{ pts: p.pts, hw }], p.ok ? (p.demolish.length ? 'warn' : 'good') : 'bad'); g.mark(p.demolish.map((id) => c.buildings.get(id))); }
    spot(P, P.node || P.seg ? '#ffd34d' : p.ok ? '#eaf6ff' : '#ff5a45');
    if (p.ok) this.say(`${fmtMoney(p.cost)}, ${Math.round(p.len)} m${p.bridge > 8 ? ', bridge' : ''}${p.demolish.length ? `, clears ${p.demolish.length}` : ''}`); else if (p.len > 8) this.say(p.err, true);
    this.ready = p.ok;
  }
  _gridLines(P) {
    const [a, b] = this.pts, end = b || P, dx = end.x - a.x, dz = end.z - a.z, L = Math.hypot(dx, dz); if (L < 20) return null;
    const ux = dx / L, uz = dz / L, side = b ? (P.x - b.x) * -uz + (P.z - b.z) * ux : 0, nx = -uz * Math.sign(side || 1), nz = ux * Math.sign(side || 1), W = Math.abs(side), nu = Math.max(1, Math.round(L / GRID)), nv = b ? Math.max(1, Math.round(W / GRID)) : 0;
    const at = (u, v) => ({ x: a.x + ux * u + nx * v, z: a.z + uz * u + nz * v, elev: 0 }), out = [], LL = nu * GRID, WW = nv * GRID;
    for (let i = 0; i <= nv; i++) out.push([at(0, i * GRID), at(LL, i * GRID)]);
    if (b) for (let i = 0; i <= nu; i++) out.push([at(i * GRID, 0), at(i * GRID, WW)]);
    return { out, nu, nv };
  }
  _previewGrid(P) {
    const g = this.ghost, c = this.city, q = this._gridLines(P); if (!q) return; const hw = ROADS[this.tool.type].hw; let cost = 0; const rib = [];
    for (const [a, b] of q.out) { const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(L / 8), pts = []; for (let i = 0; i <= n; i++) { const x = lerp(a.x, b.x, i / n), z = lerp(a.z, b.z, i / n); pts.push([x, Math.max(0.5, c.terrain.heightAt(x, z)), z]); } rib.push({ pts, hw }); cost += L * ROADS[this.tool.type].cost; }
    const ok = c.canAfford(cost); g.ribbon(rib, ok ? 'good' : 'bad'); this.grid = q; this.ready = true;
    this.say(this.pts.length === 1 ? `${q.nu} ${q.nu === 1 ? 'block' : 'blocks'} long` : `${q.nu} × ${q.nv} blocks, about ${fmtMoney(cost)}`, !ok);
  }
  _clickRoad() {
    const P = this.P, c = this.city, game = this.game; if (!P || !c.unlocked(ROADS[this.tool.type].unlock)) { if (P) game.sound('no'); return; }
    if (!this.pts.length) { this.pts = [P]; game.sound('tap'); return; }
    const a = this.pts[0], far = Math.hypot(P.x - a.x, P.z - a.z) > 13;
    if (this.roadMode === 'grid') {
      if (this.pts.length === 1) { if (far) { const q = this.grid; this.pts.push({ ...q.out[0][1], y: c.terrain.heightAt(q.out[0][1].x, q.out[0][1].z) }); game.sound('tap'); } return; }
      let n = 0, err = ''; for (const [s, e] of this.grid.out) { const p = c.planRoad(this._req(this.tool.type, c.net.snap(s.x, s.z, 9) || s, c.net.snap(e.x, e.z, 9) || e)); if (p.ok) { c.buildRoad(p); n++; } else err ||= p.err; }
      if (n) game.sound('road'); if (err) { game.toast(n ? 'info' : 'warn', n ? `Some streets were left out: ${err.toLowerCase()}.` : `${err}.`); } this.pts = []; return;
    }
    if (this.roadMode === 'curve' && this.pts.length === 1) { if (far) { this.pts.push({ x: P.x, y: P.y, z: P.z }); game.sound('tap'); } return; }
    if (!this.plan?.ok) { if (far) game.sound('no'); return; }
    const L = this.plan.pts, m = L.length - 1; c.buildRoad(this.plan); game.sound('road');
    // Carry on from the end of what was just built.
    this.dir = Math.atan2(L[m][0] - L[m - 1][0], L[m][2] - L[m - 1][2]);
    const n = c.net.nearestNode(P.x, P.z, 8); this.pts = n && !P.seg && !(P.node && n.segs.length > 1) ? [{ x: n.x, y: n.y, z: n.z, node: n.id, elev: 0 }] : []; if (!this.pts.length) this.dir = null; this.plan = null;
  }

  _previewUpgrade() {
    const q = this.road(); if (!q) { this.say('Point at a road'); return; } const r = this.city.upgradeRoad(q.seg.id, this.tool.type);
    this.ghost.segment(q.seg, r.err ? 'bad' : r.demolish?.length ? 'warn' : 'good'); if (r.demolish) this.ghost.mark(r.demolish.map((i) => this.city.buildings.get(i)));
    this.say(r.err || (r.flip ? 'Reverse direction' : `${fmtMoney(r.cost)} to become ${ROADS[this.tool.type].name.toLowerCase()}`), !!r.err); this.ready = !r.err;
  }
  _upgrade(seg, quiet) { const r = this.city.upgradeRoad(seg.id, this.tool.type); if (r.err) { if (!quiet) { this.game.sound('no'); this.game.toast('warn', r.err + '.'); } return; } r.go(); this.game.sound('road'); this.dirty = true; }

  // Zones
  _previewZone() {
    const p = this.ground(); if (!p) return; const t = this.tool, Z = ZONES[t.zone], lock = ZONE_UNLOCK[t.zone]; if (!this.city.unlocked(lock)) { this.say(`Opens at ${TIERS[lock].name}`, true); return; }
    if (this.zoneMode === 'fill') { this.ghost.dot(p.x, p.y, p.z, 5, Z.color || '#fff'); this.ready = true; } else this.ghost.circle(p.x, p.y, p.z, BRUSH[this.brush], Z.color || '#ffffff');
  }

  // Services
  _previewService() {
    const p0 = this.ground(); if (!p0) return; const c = this.city, p = this.sp = c.planService(this.tool.key, p0.x, p0.z, this.rot), d = p.def, g = this.ghost;
    g.building(p); if (p.demolish.length) g.mark(p.demolish.map((i) => c.buildings.get(i)));
    if (d.parkR) g.circle(p.x, p.y, p.z, d.parkR, '#bfe8b0'); else if (d.cover && p.seg) g.ribbon(this._reach(p, d.range * 0.82), 'good');
    this.say(p.ok ? `${fmtMoney(d.cost)}${p.demolish.length ? `, clears ${p.demolish.length}` : ''}` : p.err, !p.ok); this.ready = p.ok;
  }
  /** Streets within reach of a spot, as ribbons. */
  _reach(p, R) {
    const k = p.seg + ':' + Math.round(p.s / 24) + ':' + R; if (this._rk === k) return this._rv; const net = this.city.net, out = [], done = new Set(), seen = new Set(), H = this.heap, s0 = net.segs.get(p.seg); H.clear();
    const put = (s) => { if (seen.has(s.id)) return; seen.add(s.id); const pts = []; for (let i = 0; i <= s.n; i++) pts.push([s.px[i], s.py[i], s.pz[i]]); out.push({ pts, hw: ROADS[s.type].hw * 0.42 }); };
    put(s0); H.push(p.s, s0.a); H.push(s0.len - p.s, s0.b);
    while (H.size && out.length < 500) { const id = H.pop(), c = H.lastKey; if (done.has(id) || c > R) continue; done.add(id); for (const sid of net.nodes.get(id).segs) { const s = net.segs.get(sid); put(s); const o = net.other(s, id); if (!done.has(o)) H.push(c + s.len, o); } }
    this._rk = k; this._rv = out; return out;
  }
  _place() { const p = this.sp; if (!p) return; if (!p.ok) { this.game.sound('no'); return; } this.city.placeService(p); this.game.sound('build'); this._rk = null; if (p.def.unique) this.set(null); }

  // Bulldozing
  _target() {
    const b = this.building(), q = this.road(this.sx, this.sy, 0); if (b && q) { const s = this.game.stage.ray(this.sx, this.sy), d = (x, y, z) => Math.hypot(x - s.o.x, y - s.o.y, z - s.o.z); return d(b.x, b.y, b.z) - Math.max(b.hw, b.hd) < d(q.x, q.y, q.z) ? { b } : { q }; }
    return b ? { b } : q ? { q } : null;
  }
  _previewRaze() {
    const t = this._target(), c = this.city; if (!t) { this.say('Point at a building or road'); return; }
    if (t.b) { this.ghost.mark([t.b]); const back = t.b.def && !c.sandbox ? `, ${fmtMoney(t.b.def.cost * 0.35)} back` : ''; this.say(`${c.address(t.b)}${back}`, true); }
    else { this.ghost.segment(t.q.seg, 'bad'); this.say(t.q.seg.fixed ? 'The state maintains this road' : `${t.q.seg.name}${c.sandbox ? '' : `, ${fmtMoney(t.q.seg.len * ROADS[t.q.seg.type].cost * 0.25)} back`}`, true); }
    this.ready = true;
  }
  _raze(drag) {
    const t = this._target(), c = this.city; if (!t) return;
    // Dragging never takes services: too easy to regret.
    if (t.b) { if (drag && t.b.def) return; c.bulldoze(t.b.id); } else { if (t.q.seg.fixed) { if (!drag) { this.game.sound('no'); this.game.toast('info', 'The state maintains this road.'); } return; } c.removeRoad(t.q.seg.id); }
    this.game.sound('raze'); this.dirty = true;
  }

  // Landscape
  _previewLand() { const p = this.ground(); if (!p) return; const t = this.tool; this.ghost.circle(p.x, p.y, p.z, this._landR(), t.mode === 'lower' || t.mode === 'fell' ? '#ff9a5a' : '#f3ecd0'); const e = Math.round(this.city.terrain.heightAt(p.x, p.z)); this.say(p.y <= 0.02 ? `${Math.round(-this.city.terrain.baseAt(p.x, p.z))} m deep` : `${e} m above water`); }
  _landR() { return { S: 26, M: 52, L: 100 }[this.brush]; }
  _landscape(dt) {
    const p = this.ground(); if (!p) return; const c = this.city, t = this.tool, r = this._landR(); this.dirty = true;
    if (t.mode === 'fell') { this.tt = (this.tt || 0) + dt; if (this.tt > 0.08) { this.tt = 0; c.fell([p.x - r, p.z - r, p.x + r, p.z + r], (x, z) => Math.hypot(x - p.x, z - p.z) < r); } return; }
    if (t.mode === 'plant') {
      this.tt = (this.tt || 0) + dt; if (this.tt < 0.07) return; this.tt = 0; let n = 0; const k = Math.ceil((r / 20) ** 2);
      for (let i = 0; i < k; i++) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * r; if (c.canAfford(8) && c.plantTree(p.x + Math.sin(a) * d, p.z + Math.cos(a) * d, t.tree === 1 ? 1 : Math.random() < 0.15 ? 2 : 0)) { c.spend(8); n++; } }
      if (n) c.emit('trees'); return;
    }
    const price = (r * r * 0.05 + 20) * dt; if (!c.canAfford(price)) { this.say('Not enough money', true); return; } c.spend(price);
    c.sculpt(p.x, p.z, r, t.mode, t.mode === 'level' || t.mode === 'soften' ? dt * 14 * this.strength : dt * 9 * this.strength, this.level);
  }

  // Transit lines
  _stop() {
    const c = this.city, p = this.ground(); if (!p) return null; if (this.tool.mode === 'bus') return c.transit.stopAt(p.x, p.z);
    let best = null, bd = 34; for (const b of c.services()) if (b.def.station) { const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < bd) { bd = d; best = { b: b.id, x: b.x, z: b.z, y: b.y }; } } return best;
  }
  _leg(a, b) {
    if (this.tool.mode !== 'bus') return [[a.x, a.y + 6, a.z], [b.x, b.y + 6, b.z]]; const net = this.city.net, r = this.city.traffic.route({ seg: a.seg, s: a.s, dir: a.dir }, { seg: b.seg, s: b.s, dir: b.dir, x: b.rx, z: b.rz }); if (!r) return null; const pts = [], P = {};
    r.forEach((e, k) => { const s = net.segs.get(e.seg), from = k ? 0 : e.dir > 0 ? a.s : s.len - a.s, to = k === r.length - 1 ? (e.dir > 0 ? b.s : s.len - b.s) : s.len; for (let d = from; ; d += 8) { const q = Math.min(d, to); net.posAt(s, e.dir > 0 ? q : s.len - q, P); pts.push([P.x - P.tz * e.dir * 2.4, P.y + 0.6, P.z + P.tx * e.dir * 2.4]); if (d >= to) break; } }); return pts;
  }
  _previewLine() {
    const s = this._stop(), g = this.ghost, S = this.pts, bus = this.tool.mode === 'bus'; const legs = []; let ok = true; for (let i = 1; i < S.length; i++) { const l = this._leg(S[i - 1], S[i]); if (l) legs.push({ pts: l, hw: 2 }); }
    S.forEach((q, i) => g.dot(q.x, q.y + 1, q.z, i ? 4 : 5.5, i ? '#eaf6ff' : '#ffd34d'));
    if (!s) { this.say(bus ? 'Point at a street' : 'Point at a metro station'); if (legs.length) g.ribbon(legs, 'good'); return; }
    const close = S.length > 1 && Math.hypot(s.x - S[0].x, s.z - S[0].z) < 22, a = S[S.length - 1];
    if (a) { const l = this._leg(a, close ? S[0] : s); if (l) legs.push({ pts: l, hw: 2 }); else ok = false; } if (legs.length) g.ribbon(legs, ok ? 'good' : 'bad'); g.dot(s.x, s.y + 1, s.z, 4.5, ok ? '#ffd34d' : '#ff5a45');
    this.st = ok ? s : null; this.close = close; this.say(!ok ? 'No route to this stop' : close ? 'Close the loop' : S.length ? `Add stop ${S.length + 1}` : 'First stop', !ok); this.ready = ok;
  }
  _clickLine() {
    const s = this.st; if (!s || !this.ready) { this.game.sound('no'); return; } if (this.close) { this.finishLine(); return; }
    const l = this.pts[this.pts.length - 1]; if (l && Math.hypot(l.x - s.x, l.z - s.z) < 20) return; this.pts.push(s); this.game.sound('tap');
  }
  finishLine() { if (this.tool?.kind !== 'line' || this.pts.length < 2) return; const l = this.city.transit.addLine(this.tool.mode, this.pts); this.pts = []; this.dirty = true; this.game.sound('build'); const bus = l.mode === 'bus'; this.game.toast('good', `${l.name} opens with ${l.stops.length} stops.${bus && this.city.transit.busLimit - this.city.transit.busCount < 1 ? ' Buses set off once a finished depot has one to spare.' : ''}`); this.game.emit('tool', this.tool); }
  finish() { if (this.tool?.kind === 'land' && this.pressed) this.city.endSculpt(); }

  rotate(d) { this.rot = wrapAngle(this.rot + (d * Math.PI) / 8); this.dirty = true; }
}
