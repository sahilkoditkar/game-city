// The build menu along the bottom.
import { h, put, text, flag, css } from './dom.js';
import { icon } from './icons.js';
import { studio, roadThumb } from './thumbs.js';
import { SERVICES, TIERS, ZONE_UNLOCK } from '../sim/catalog.js';
import { ROADS } from '../sim/roads.js';
import { ZONES } from '../sim/cells.js';
import { fmtInt, fmtMoney, clamp } from '../core/util.js';

export const CATS = [
  { id: 'roads', name: 'Roads', icon: 'road', tint: 'green' }, { id: 'zones', name: 'Zones', icon: 'zone', tint: 'green' },
  { id: 'power', name: 'Electricity', icon: 'power', tint: 'blue' }, { id: 'water', name: 'Water and sewage', icon: 'water', tint: 'blue' }, { id: 'waste', name: 'Waste', icon: 'waste', tint: 'blue' },
  { id: 'health', name: 'Health care', icon: 'health', tint: 'blue' }, { id: 'fire', name: 'Fire service', icon: 'fire', tint: 'blue' }, { id: 'police', name: 'Police', icon: 'police', tint: 'blue' }, { id: 'education', name: 'Education', icon: 'education', tint: 'blue' },
  { id: 'parks', name: 'Parks and leisure', icon: 'parks', tint: 'brown' }, { id: 'transit', name: 'Public transport', icon: 'transit', tint: 'blue' },
  { id: 'land', name: 'Landscape', icon: 'land', tint: 'orange' }, { id: 'raze', name: 'Bulldoze', icon: 'dozer', tint: 'red' },
];
const LAND = [['raise', 'Raise ground', 'up'], ['lower', 'Lower ground', 'down'], ['level', 'Level', 'level'], ['soften', 'Soften', 'soften'], ['plant', 'Broadleaf trees', 'tree2', 0], ['plant', 'Conifers', 'tree1', 1], ['fell', 'Clear trees', 'erase']];
const MODES = [['straight', 'Straight'], ['curve', 'Curve: start, bend, end'], ['flow', 'Flowing: each piece carries on from the last'], ['grid', 'Grid of blocks']];

const HINT_TOUCH = { 'Click to build. Right-click to stop.': 'Tap where it should end, then Build.', 'Click to start a road. Zones appear along both sides.': 'Tap to start a road. Two fingers move the view.', 'Click to remove. Drag to clear streets and houses, not services.': 'Tap something, then Remove.' };

export class Dock {
  constructor(ui) {
    this.ui = ui; this.game = ui.game; this.cat = null; this.type = 'street'; this.zone = 1; this.btn = {};
    this.el = h('nav.dock', { 'aria-label': 'Build' }, this.opts = h('div.opts'), this.tray = h('div.tray', { hidden: true }), this.cats = h('div.cats', CATS.map((c) => (this.btn[c.id] = h('button.cat.' + c.tint, { title: c.name, 'aria-label': c.name, onclick: () => this.pick(c.id) }, h('span', { html: icon(c.icon) }), h('i.alert', { hidden: true }))))));
    const wheel = (e) => { if (!e.deltaX && this.row) { this.row.scrollLeft += e.deltaY; e.preventDefault(); } }; this.tray.addEventListener('wheel', wheel, { passive: false });
    this.game.on('tool', () => this.sync());
  }
  get tools() { return this.game.tools; }

  pick(id, keep) {
    if (id === 'raze') { const on = this.tools.tool?.kind === 'raze'; this.close(); if (!on) this.tools.set({ kind: 'raze' }); return; }
    if (this.cat === id && !keep) { this.close(); return; }
    this.cat = id; this.ui.shut(); this._tray();
    if (id === 'roads') this.tools.set({ kind: 'road', type: this.type }); else if (id === 'zones') this.tools.set({ kind: 'zone', zone: this.zone }); else this.tools.set(null);
    this.sync();
  }
  close() { this.cat = null; this.tray.hidden = true; this.tools.set(null); this.sync(); }

  // ---- Cards ------------------------------------------------------------------------------------
  _card(o) {
    const img = h('img', { alt: '', width: 112, height: 74 }), lock = !!o.unlock && !this.game.city.unlocked(o.unlock);
    const e = h('button.card', { onclick: () => { if (lock) { this.game.sound('no'); this.game.toast('info', `${o.name} opens when you reach ${TIERS[o.unlock].pop.toLocaleString('en-US')} residents.`); return; } this.game.sound('tap'); o.go(); this.sync(); }, onpointerenter: (ev) => { if (ev.pointerType === 'mouse') this.ui.tip(e, o.tip); }, onpointerleave: () => this.ui.tip(null), onfocus: () => { if (e.matches(':focus-visible')) this.ui.tip(e, o.tip); }, onblur: () => this.ui.tip(null) },
      h('span.pic', { style: o.color ? `--c:${o.color}` : '' }, o.icon ? h('span.glyph', { html: icon(o.icon) }) : img, lock && h('span.lock', { html: icon('lock') })), h('b', o.name), h('small', lock ? TIERS[o.unlock].name : o.price));
    flag(e, 'locked', lock); flag(e, 'zoned', o.color); if (o.src) img.src = o.src; else if (!o.icon) o.pic.then((u) => { if (u) img.src = u; }); e.is = o.is; return e;
  }
  _tray() {
    const g = this.game, t = this.tools, C = CATS.find((c) => c.id === this.cat), cards = [];
    if (C.id === 'roads') for (const k in ROADS) { const R = ROADS[k]; cards.push(this._card({ name: R.name, price: `$${R.cost} a metre`, src: roadThumb(k), unlock: R.unlock, is: (q) => (q?.kind === 'road' || q?.kind === 'upgrade') && q.type === k, go: () => { this.type = k; t.set({ kind: t.tool?.kind === 'upgrade' ? 'upgrade' : 'road', type: k }); }, tip: () => [h('b', R.name), h('p', R.note), rows([['Speed', `${Math.round(R.speed * 3.6)} km/h`], ['Lanes', R.oneway ? `${R.lanes}, one way` : `${R.lanes} each way`], ['Upkeep', `$${Math.round(R.upkeep * 100)} per 100 m a month`], ['Frontage', R.zone ? 'Yes' : 'None']])] })); }
    else if (C.id === 'zones') { for (const Z of [...ZONES.slice(1), ZONES[0]]) cards.push(this._card({ name: Z.id ? Z.name : 'Unzone', price: Z.id ? { R: 'Homes', C: 'Shops', I: 'Jobs', O: 'Jobs' }[Z.cat] : 'Clear', color: Z.color || '#d5d6cd', icon: Z.id ? null : 'erase', pic: Z.id ? studio.get(null, Z.id) : null, unlock: ZONE_UNLOCK[Z.id], is: (q) => q?.kind === 'zone' && q.zone === Z.id, go: () => { this.zone = Z.id; t.set({ kind: 'zone', zone: Z.id }); }, tip: () => [h('b', Z.id ? Z.name : 'Unzone'), h('p', Z.hint || 'Removes zoning from empty lots. Buildings stay until you bulldoze them.')] })); }
    else if (C.id === 'land') for (const [mode, name, ic, tree] of LAND) cards.push(this._card({ name, price: mode === 'plant' ? '$8 a tree' : mode === 'fell' ? 'Free' : 'By area', icon: ic, is: (q) => q?.kind === 'land' && q.mode === mode && q.tree === tree, go: () => t.set({ kind: 'land', mode, tree }), tip: () => [h('b', name), h('p', { raise: 'Hold to build the ground up.', lower: 'Hold to dig. Below the waterline it floods.', level: 'Flattens to the height where you press.', soften: 'Smooths out sharp edges.', plant: 'Hold to plant. Trees soak up a little noise and look better than tarmac.', fell: 'Hold to clear a patch.' }[mode])] }));
    else {
      for (const k in SERVICES) { const d = SERVICES[k]; if (d.cat !== C.id) continue; cards.push(this._card({ name: d.name, price: fmtMoney(d.cost), pic: studio.get(k), unlock: d.unlock, is: (q) => q?.kind === 'service' && q.key === k, go: () => t.set({ kind: 'service', key: k }), tip: () => [h('b', d.name), h('p', d.desc), rows(facts(d))] })); }
      if (C.id === 'transit') { const line = (mode, name, unlock, p) => cards.push(this._card({ name, price: 'Draw a route', icon: mode === 'bus' ? 'transit' : 'flow', unlock, is: (q) => q?.kind === 'line' && q.mode === mode, go: () => t.set({ kind: 'line', mode }), tip: () => [h('b', name), h('p', p)] })); line('bus', 'Bus line', 1, 'Click along streets to add stops, then click the first stop again. Buses come from your depots.'); line('metro', 'Metro line', 4, 'Click two or more metro stations, then finish the line.'); cards.push(this._card({ name: 'Your lines', price: 'Manage', icon: 'menu', is: () => false, go: () => this.ui.open('lines'), tip: () => [h('b', 'Your lines'), h('p', 'Add or remove vehicles, check riders, close lines.')] })); }
    }
    this.cards = cards; this.meter = this._meter(C.id); put(this.tray, this.top = h('div.traytop', h('h2', C.name), this.meter?.el), this.row = h('div.row', cards)); this.tray.hidden = false; this.meter?.set();
  }
  /** Supply and demand figures shown beside the cards. */
  _meter(id) {
    const c = () => this.game.city, bars = [], bar = (name, f) => { const v = h('span'), i = h('i'), e = h('div.meter', h('span', name), h('div', i), v); bars.push(() => { const [use, max, unit] = f(), r = max ? use / max : use > 0 ? 1.01 : 0; css(i, 'width', clamp(r, 0, 1) * 100 + '%'); flag(e, 'bad', r > 1); flag(e, 'warn', r > 0.88 && r <= 1); text(v, unit(use, max)); }); return e; };
    const u = (k, m, f) => () => [c().util[k], c().util[m], f], mw = (a, b) => `${a.toFixed(1)} of ${b.toFixed(0)} MW`, m3 = (a, b) => `${fmtInt(a)} of ${fmtInt(b)} m³`, seats = (k) => () => [c().serve?.need[k] || 0, c().serve?.cap[k] || 0, (a, b) => `${fmtInt(a)} need, ${fmtInt(b)} places`];
    const L = { power: () => [bar('Use', u('powerUse', 'power', mw))], water: () => [bar('Water', u('waterUse', 'water', m3)), bar('Sewage', u('sewageUse', 'sewage', m3))], waste: () => [bar('Stored', u('store', 'storeMax', (a, b) => `${fmtInt(a / 1000)} of ${fmtInt(b / 1000)} t`))], health: () => [bar('Patients', seats('health'))], education: () => [bar('Primary', seats('school')), bar('High school', seats('college')), bar('University', seats('university'))], transit: () => [bar('Buses', () => [c().transit.busCount, c().transit.busLimit, (a, b) => `${a} of ${b} in service`])] }[id];
    return L && { el: h('div.meters', L()), set: () => bars.forEach((f) => f()) };
  }

  // ---- Options for the tool in hand -----------------------------------------------------------------
  sync() {
    const t = this.tools, q = t.tool; for (const c of CATS) flag(this.btn[c.id], 'on', c.id === this.cat || (c.id === 'raze' && q?.kind === 'raze')); if (this.cat) for (const e of this.cards) flag(e, 'on', e.is(q));
    const o = [], seg = (...k) => h('div.seg', k), b = (ic, title, on, go, label) => h('button', { title, 'aria-label': title, 'aria-pressed': String(!!on), class: on ? 'on' : '', onclick: () => { this.game.sound('tap'); go(); } }, h('span', { html: icon(ic) }), label), size = () => seg(['S', 'M', 'L'].map((s) => h('button.txt', { title: { S: 'Small brush', M: 'Medium brush', L: 'Large brush' }[s], class: t.brush === s ? 'on' : '', 'aria-pressed': String(t.brush === s), onclick: () => this.brush(s) }, s))); let hint = '';
    if (q?.kind === 'road' || q?.kind === 'upgrade') {
      const up = q.kind === 'upgrade'; o.push(seg(MODES.map(([m, n]) => b(m, n, !up && t.roadMode === m, () => { if (up) t.set({ kind: 'road', type: q.type }); t.setMode(m); })), b('upgrade', 'Upgrade or reverse roads (U)', up, () => t.set(up ? { kind: 'road', type: q.type } : { kind: 'upgrade', type: q.type }))));
      if (!up) o.push(seg(b('minus', 'Lower (Page Down)', false, () => t.setElev(-1)), h('output', { title: 'Height above ground' }, t.elev ? `${t.elev} m` : 'Ground'), b('plus', 'Raise (Page Up)', false, () => t.setElev(1))), seg(b('snap', 'Snap to angles and lengths (G)', t.snap, () => { t.snap = !t.snap; t.dirty = true; this.sync(); })));
      hint = up ? 'Click or drag along roads to change them. A one-way street of the same type turns round.' : t.busy ? (t.roadMode === 'curve' && t.pts.length === 1 ? 'Click where the road should bend towards.' : t.roadMode === 'grid' && t.pts.length === 1 ? 'Click to set the length.' : t.roadMode === 'grid' ? 'Click to set the depth.' : 'Click to build. Right-click to stop.') : 'Click to start a road. Zones appear along both sides.';
    } else if (q?.kind === 'zone') { o.push(seg(b('brush', 'Paint', t.zoneMode === 'brush', () => t.setMode('brush')), b('fill', 'Fill a block', t.zoneMode === 'fill', () => t.setMode('fill')))); if (t.zoneMode === 'brush') o.push(size()); hint = t.zoneMode === 'fill' ? 'Click a lot to zone everything joined to it.' : 'Drag along streets. Building starts once there is demand.'; }
    else if (q?.kind === 'service') { hint = SERVICES[q.key].shore ? 'Hold it near the water and it will find the shoreline.' : 'Hold it near a road and it will turn to face it.'; if (!SERVICES[q.key].shore) o.push(seg(b('turn', 'Turn (R)', false, () => t.rotate(1)))); }
    else if (q?.kind === 'land') { o.push(size()); hint = 'Hold and drag.'; }
    else if (q?.kind === 'raze') hint = 'Click to remove. Drag to clear streets and houses, not services.';
    else if (q?.kind === 'line') { hint = t.pts.length > 1 ? 'Click the first stop again to close the loop.' : 'Click to add stops in order.'; if (t.pts.length > 1) o.push(h('button.go', { onclick: () => t.finishLine() }, 'Finish line')); }
    if (q && t.touch) { if (t.ready && q.kind !== 'zone' && q.kind !== 'land' && q.kind !== 'line' && (q.kind !== 'road' || t.busy)) o.push(h('button.go', { onclick: () => { t.click(); t.ready = false; this.sync(); } }, { raze: 'Remove', upgrade: 'Change', service: 'Place' }[q.kind] || 'Build')); o.push(h('button.stop', { onclick: () => t.cancel() }, t.busy ? 'Undo' : 'Done')); }
    if (hint) o.push(h('p', t.touch ? (HINT_TOUCH[hint] || hint).replace(/\bClick\b/g, 'Tap') : hint)); put(this.opts, o); this.opts.hidden = !o.length;
    const home = this.tray.hidden ? this.el : this.top; if (this.opts.parentNode !== home) { if (home === this.el) home.prepend(this.opts); else home.append(this.opts); }
  }
  brush(s) { const L = ['S', 'M', 'L'], t = this.tools; t.brush = typeof s === 'number' ? L[clamp(L.indexOf(t.brush) + s, 0, 2)] : s; t.dirty = true; this.sync(); }
  tick() {
    this.meter?.set(); const u = this.game.city.util, p = this.game.city.pop, over = (a, b) => p > 0 && a > b, A = { power: over(u.powerUse, u.power), water: over(u.waterUse, u.water) || over(u.sewageUse, u.sewage), waste: u.storeMax > 0 && u.store > u.storeMax * 0.92 };
    for (const k in A) { const a = this.btn[k].lastChild; if (a.hidden === !!A[k]) a.hidden = !A[k]; }
  }
}
const rows = (l) => h('dl', l.filter(Boolean).map(([a, b]) => [h('dt', a), h('dd', b)]));
export function facts(d) {
  return [['Upkeep', `${fmtMoney(d.upkeep)} a month`], d.power && ['Output', `${d.power} MW`], d.water && ['Pumps', `${fmtInt(d.water)} m³`], d.sewage && ['Handles', `${fmtInt(d.sewage)} m³`], d.store && ['Holds', `${fmtInt(d.store / 1000)} t`], d.burn && ['Processes', `${(d.burn / 1000).toFixed(1)} t a month`], d.trucks && ['Bin lorries', d.trucks], d.range && ['Reach', `${(d.range / 1000).toFixed(1)} km by road`], d.capacity && ['Places', fmtInt(d.capacity)], d.parkR && ['Lifts homes within', `${d.parkR} m`], d.buses && ['Buses', d.buses], d.jobs && ['Jobs', d.jobs], d.tourism && ['Visitors', `${fmtInt(d.tourism)} a month`], (d.pollute || 0) > 0.2 && ['Pollution', d.pollute > 2 ? 'Heavy' : d.pollute > 1 ? 'Moderate' : 'Light'], ['Footprint', `${d.w * 8} × ${d.d * 8} m`]].filter(Boolean);
}
export { rows };
