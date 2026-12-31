// Everything that opens at the side: inspector, finances, laws, charts, saves.
import { h, put, text, flag, css } from './dom.js';
import { icon } from './icons.js';
import { dateOf, warn } from './ui.js';
import { facts, rows } from './dock.js';
import { lineChart } from './chart.js';
import { saves, settings } from '../core/store.js';
import { sound } from '../core/audio.js';
import { ISSUE, LOANS } from '../sim/city.js';
import { BUDGETS, ORDINANCES, SERVICES, TIERS, ZONE_UNLOCK } from '../sim/catalog.js';
import { ROADS } from '../sim/roads.js';
import { ZONES } from '../sim/cells.js';
import { VIEWS, viewCss } from '../render/overlay.js';
import { clamp, fmtInt, fmtMoney } from '../core/util.js';

const pc = (v) => `${Math.round(clamp(v) * 100)}%`, ISS = Object.entries(ISSUE);
/** Labelled bar; `tone` maps a 0 to 1 value to good, fair or poor. */
function gauge(name, tone) { const i = h('i'), v = h('span'), e = h('div.gauge', h('span', name), h('div', i), v); return { el: e, set: (r, label) => { css(i, 'width', clamp(r) * 100 + '%'); text(v, label ?? pc(r)); if (tone) { const t = tone(r); flag(e, 'poor', t === 0); flag(e, 'fair', t === 1); } } }; }
const good = (r) => (r < 0.35 ? 0 : r < 0.6 ? 1 : 2), badHigh = (r) => (r > 0.55 ? 0 : r > 0.3 ? 1 : 2);
function table() { const el = h('dl'), m = {}; return { el, set: (k, v) => { if (v === null || v === undefined) { m[k]?.forEach((e) => e.remove()); delete m[k]; return; } if (!m[k]) { m[k] = [h('dt', k), h('dd')]; el.append(...m[k]); } text(m[k][1], v); } }; }
const button = (label, on, cls = '') => h('button.act' + cls, { onclick: on }, label);
function confirmed(label, sure, on) { const b = h('button.act.danger', { onclick: () => { if (b._a) { on(); return; } b._a = true; b.textContent = sure; setTimeout(() => { b._a = false; b.textContent = label; }, 3000); } }, label); return b; }

// ---- Inspector -------------------------------------------------------------------------------------------
export function inspector(ui, { b, seg }) { return b ? (b.def ? service(ui, b) : grown(ui, b)) : road(ui, seg); }

function issues() { const el = h('ul.issues'); let k = -1; return { el, set: (bits) => { if (bits === k) return; k = bits; put(el, ISS.filter(([, v]) => bits & v.bit).map(([key, v]) => h('li', warn(key), v.name))); el.hidden = !bits; } }; }
function grown(ui, b) {
  const g = ui.game, c = g.city, Z = ZONES[b.zone], home = Z.cat === 'R', T = table(), iss = issues(), happy = gauge(home ? 'Happiness' : 'Business mood', good), land = gauge('Land value', good), noise = gauge('Noise', badHigh), pol = gauge('Pollution', badHigh), crime = gauge('Crime', badHigh), lv = h('div.level'), adv = h('p.advice'), state = h('p.state');
  return { title: c.address(b), sub: Z.name, el: [state, lv, iss.el, T.el, happy.el, land.el, noise.el, pol.el, crime.el, adv, h('div.acts', button('Follow', () => g.flyTo(b.x, b.z, 180)), confirmed('Bulldoze', 'Click again to remove', () => { c.bulldoze(b.id); g.sound('raze'); ui.shut(); }))], update() {
    if (b.gone) { ui.shut(); return; } const cov = c.net.segs.get(b.seg)?.cov || {}; const s = b.state === 'empty' ? 'Abandoned. It will be cleared before long.' : b.built < 1 ? (b.rebuild ? `Upgrading, ${pc(b.built)}` : `Under construction, ${pc(b.built)}`) : ''; text(state, s); state.hidden = !s;
    if (this.l !== b.level) { this.l = b.level; put(lv, [1, 2, 3, 4, 5].map((i) => h('i', { class: i <= b.level ? 'on' : '' })), h('span', `Level ${b.level}`)); } iss.set(b.issue);
    if (home) { T.set('Residents', `${fmtInt(b.pop)} of ${b.cap}`); } else { T.set('Staff', `${fmtInt(b.staff)} of ${b.jobs}`); if (Z.cat === 'C') T.set('Trade', c.sales > 0.95 ? 'Brisk' : c.sales > 0.65 ? 'Steady' : 'Slow'); }
    T.set('Tax paid', `${fmtMoney(b.state === 'empty' ? 0 : c.taxOf(b))} a month`); happy.set(b.happy / 100); land.set(b.land); noise.set(Math.min(1, b.noi || 0)); pol.set(Math.min(1, b.pol || 0)); crime.set(b.crime);
    const n = [], next = ` To reach level ${b.level + 1}: `; if (b.level < 5 && b.state !== 'empty') { if (b.score >= b.nextAt) text(adv, 'Everything is in place for the next level.'); else { if (Z.cat === 'I') { if (!(cov.fire > 0.5)) n.push('fire cover'); if (!(cov.police > 0.4) && c.unlocked(1)) n.push('police'); if (c.edu < 0.5) n.push('better educated workers'); } else if (Z.cat === 'O') { if (c.edu < 0.5) n.push('more graduates'); if ((b.prk || 0) < 0.5) n.push('parks nearby'); if (c.transit.access(b.x, b.z) < 0.3) n.push('a transit stop'); } else { if (home && !(cov.school > 0.5)) n.push('a primary school'); if ((b.prk || 0) < 0.5) n.push('parks nearby'); if (!(cov.health > 0.5)) n.push('health care'); if (!(cov.police > 0.4) && c.unlocked(1)) n.push('police'); if (home && b.level >= 2 && !(cov.college > 0.4) && c.unlocked(2)) n.push('a high school'); if (home && b.level >= 3 && !(cov.university > 0.4) && c.unlocked(4)) n.push('a university'); if ((b.noi || 0) > 0.4) n.push('less noise'); if ((b.pol || 0) > 0.15) n.push('cleaner ground'); } text(adv, n.length ? next.trim() + ' ' + n.slice(0, 3).join(', ') + '.' : 'Land value is climbing. Give it time.'); } adv.hidden = false; } else adv.hidden = true;
  } };
}
function service(ui, b) {
  const g = ui.game, c = g.city, d = b.def, T = table(), iss = issues(), state = h('p.state'), cap = d.capacity || d.store ? gauge(d.store ? 'Storage' : 'In use', badHigh) : null;
  const k = d.budget, slide = slider(50, 150, 5, c.budget[k], (v) => { c.budget[k] = v; c.coverDirty = c.parkDirty = true; }, (v) => `${v}%`);
  return { title: d.name, sub: d.desc, el: [state, iss.el, T.el, cap?.el, h('label.field', h('span', `${BUDGETS[k]} budget`), slide.el), h('div.acts', button('Build another', () => { ui.shut(); ui.dock.pick(d.cat, true); if (!d.unique) g.tools.set({ kind: 'service', key: b.key }); }), confirmed('Bulldoze', `Get ${fmtMoney(d.cost * 0.35)} back`, () => { c.bulldoze(b.id); g.sound('raze'); ui.shut(); }))], update() {
    if (b.gone) { ui.shut(); return; } const s = b.built < 1 ? `Under construction, ${pc(b.built)}` : !b.comp ? 'Not joined to the town by road.' : ''; text(state, s); state.hidden = !s; iss.set(b.issue); slide.set(c.budget[k]);
    T.set('Upkeep', `${fmtMoney((d.upkeep * c.budget[k]) / 100)} a month`); for (const [n, v] of facts(d)) if (!['Upkeep', 'Jobs'].includes(n)) T.set(n, v); if (d.jobs) T.set('Staff', `${b.staff} of ${d.jobs}`); if (d.vehicles || d.trucks) T.set('Out now', `${b.out || 0} of ${d.vehicles || d.trucks}`);
    if (d.store) cap.set(c.util.storeMax ? c.util.store / c.util.storeMax : 0); else if (d.capacity && c.serve) cap.set(c.serve.need[d.cover] / Math.max(1, c.serve.cap[d.cover]));
  } };
}
function road(ui, id) {
  const g = ui.game, c = g.city, s = c.net.segs.get(id); if (!s) return null; const R = ROADS[s.type], T = table(), jam = gauge('Congestion', badHigh), name = h('input', { type: 'text', value: s.name || '', maxLength: 40, 'aria-label': 'Road name', disabled: s.fixed, onchange: () => { const old = s.name, v = name.value.trim(); if (!v) { name.value = old; return; } for (const q of c.net.segs.values()) if (q.name === old) q.name = v; ui.panel.querySelector('h2').textContent = v; }, onkeydown: (e) => { if (e.key === 'Enter') name.blur(); } });
  return { title: s.name || R.name, sub: s.fixed ? 'Maintained by the state' : R.name, el: [!s.fixed && h('label.field', h('span', 'Name'), name), T.el, jam.el, !s.fixed && h('div.acts', button('Upgrade', () => { ui.shut(); ui.dock.pick('roads', true); g.tools.set({ kind: 'upgrade', type: ui.dock.type }); }), R.oneway && button('Reverse', () => { const r = c.upgradeRoad(id, s.type); if (!r.err) { r.go(); g.sound('road'); } }), confirmed('Bulldoze', 'Click again to remove', () => { c.removeRoad(id); g.sound('raze'); ui.shut(); }))], update() {
    if (!c.net.segs.has(id)) { ui.shut(); return; } T.set('Length', `${Math.round(s.len)} m`); T.set('Speed limit', `${Math.round(R.speed * 3.6)} km/h`); if (!s.fixed) T.set('Upkeep', `${fmtMoney(s.len * R.upkeep)} a month`); T.set('Noise', R.noise > 1.1 ? 'High' : R.noise > 0.6 ? 'Moderate' : 'Low'); jam.set(clamp(s.cong), s.cong > 0.6 ? 'Jammed' : s.cong > 0.3 ? 'Busy' : 'Flowing');
  } };
}

// ---- Controls -----------------------------------------------------------------------------------------------
function slider(min, max, step, val, on, fmt) { const o = h('output', fmt(val)), i = h('input', { type: 'range', min, max, step, value: val, oninput: () => { text(o, fmt(+i.value)); on(+i.value); } }); return { el: h('span.slide', i, o), set: (v) => { if (document.activeElement !== i && +i.value !== v) { i.value = v; text(o, fmt(v)); } } }; }
function tabs(list) { const body = h('div'), bar = h('div.tabs', { role: 'tablist' }); let cur = null; const go = (i) => { cur = list[i][1](); put(body, cur.el); [...bar.children].forEach((b, j) => { flag(b, 'on', i === j); b.setAttribute('aria-selected', String(i === j)); }); cur.update?.(); }; list.forEach(([n], i) => bar.append(h('button', { role: 'tab', onclick: () => go(i) }, n))); go(0); return { el: [bar, body], update: () => cur.update?.(), go }; }

// ---- Finances --------------------------------------------------------------------------------------------------
const INC = { homes: 'Home taxes', shops: 'Shop taxes', industry: 'Industry taxes', offices: 'Office taxes', fares: 'Fares', visitors: 'Visitors' };
function budget(ui) {
  const c = ui.game.city;
  const money = () => { const inn = table(), out = table(), net = h('p.total'); return { el: [net, h('h3', 'Money in, each month'), inn.el, h('h3', 'Money out, each month'), out.el], update() { const L = c.ledger; put(net, h('b', fmtMoney(L.net, true)), ' a month'); flag(net, 'neg', L.net < 0); for (const k in INC) inn.set(INC[k], L.income[k] > 0.5 || k === 'homes' ? fmtMoney(L.income[k]) : null); for (const k in { ...BUDGETS, council: 1, ordinances: 1, loans: 1 }) out.set(BUDGETS[k] || { council: 'Town council', ordinances: 'Ordinances', loans: 'Loan repayments' }[k], L.expense[k] > 0.5 ? fmtMoney(L.expense[k]) : null); } }; };
  const tax = () => { const L = [['R', 'Homes'], ['C', 'Shops'], ['I', 'Industry'], ['O', 'Offices']].map(([k, n]) => { const u = h('small'), s = slider(0, 20, 1, c.tax[k], (v) => { c.tax[k] = v; }, (v) => `${v}%`); return { k, u, el: h('label.field', h('span', n, u), s.el) }; }); return { el: [h('p', 'Nine per cent feels fair to most people. Go lower to attract growth. Above thirteen, owners complain and may leave.'), L.map((l) => l.el)], update() { for (const l of L) text(l.u, fmtMoney(c.ledger.income[{ R: 'homes', C: 'shops', I: 'industry', O: 'offices' }[l.k]] || 0) + ' a month'); } }; };
  const svc = () => { const L = Object.entries(BUDGETS).map(([k, n]) => { const u = h('small'), s = slider(50, 150, 5, c.budget[k], (v) => { c.budget[k] = v; c.coverDirty = c.parkDirty = true; }, (v) => `${v}%`); return { k, u, el: h('label.field', h('span', n, u), s.el) }; }); return { el: [h('p', 'Less money means shorter reach and less output. More money buys a little extra of both.'), L.map((l) => l.el)], update() { for (const l of L) text(l.u, fmtMoney(c.ledger.expense[l.k] || 0) + ' a month'); } }; };
  const loans = () => { const el = h('div'); let key = ''; return { el, update() { const k = c.loans.map((l) => l.i + ':' + Math.round(l.left)).join() + c.tier + (c.money > 0); if (k === key) return; key = k; put(el, LOANS.map((L, i) => { const o = c.loans.find((l) => l.i === i), lock = !c.unlocked(L.unlock); return h('section.loan', h('h3', L.name), h('p', o ? `${fmtMoney(o.left)} left, ${fmtMoney(o.pay)} a month.` : `${fmtMoney(L.amount)} over ${L.months} months at ${Math.round(L.rate * 100)}% in all. ${fmtMoney((L.amount * (1 + L.rate)) / L.months)} a month.`), lock ? h('small', `Opens at ${TIERS[L.unlock].name}`) : h('button.act', { disabled: c.sandbox || (o && c.money < o.left), onclick: () => { if (o ? c.repayLoan(i) : c.takeLoan(i)) { ui.game.sound('build'); key = ''; c._economy(); this.update(); } } }, o ? 'Pay it off' : 'Borrow')); })); } }; };
  const t = tabs([['Summary', money], ['Taxes', tax], ['Services', svc], ['Loans', loans]]); return { title: 'Town finances', ...t };
}

function laws(ui) {
  const c = ui.game.city, L = Object.entries(ORDINANCES).map(([k, o]) => { const lock = !c.unlocked(o.unlock), i = h('input', { type: 'checkbox', checked: !!c.ordinances[k], disabled: lock, onchange: () => { c.ordinances[k] = i.checked; ui.game.sound('tap'); c._economy(); } }), p = h('small'); return { o, p, lock, el: h('label.law' + (lock ? '.locked' : ''), i, h('span', h('b', o.name), h('span', o.desc), p)) }; });
  return { title: 'Ordinances', sub: 'Town-wide rules. Each costs money while it is in force.', el: L.map((l) => l.el), update() { for (const l of L) text(l.p, l.lock ? `Opens at ${TIERS[l.o.unlock].name}` : `${fmtMoney(l.o.flat + l.o.per * c.pop)} a month`); } };
}

// ---- Statistics --------------------------------------------------------------------------------------------------------
const G = '#1f7a54';
const CHARTS = [
  ['Population', { series: [{ key: 'pop', name: 'Residents', color: G }], fmt: fmtInt }], ['Treasury', { series: [{ key: 'money', name: 'Balance', color: G }], fmt: (v) => short(v) }], ['Budget', { series: [{ key: 'in', name: 'Money in', color: '#1f6fb2' }, { key: 'out', name: 'Money out', color: '#c4572b' }], fmt: (v) => short(v) }],
  ['Happiness', { series: [{ key: 'happy', name: 'Happiness', color: G }], fmt: (v) => `${Math.round(v)}%`, max: 100 }], ['Traffic', { series: [{ key: 'flow', name: 'Traffic flow', color: G }], fmt: (v) => `${Math.round(v)}%`, max: 100 }], ['Transit', { series: [{ key: 'riders', name: 'Riders a month', color: G }], fmt: fmtInt }],
];
const short = (v) => { const a = Math.abs(v), s = a >= 1e6 ? (a / 1e6).toFixed(1).replace('.0', '') + 'M' : a >= 1e4 ? Math.round(a / 1e3) + 'k' : fmtInt(a); return (v < 0 ? '\u2212$' : '$') + s; };
function stats(ui) {
  const c = ui.game.city, T = table(), box = h('div'), pick = h('div.tabs', CHARTS.map(([n], i) => h('button', { onclick: () => draw(i) }, n))); let at = 0, len = -1;
  const draw = (i) => { at = i; len = c.history.length; [...pick.children].forEach((b, j) => flag(b, 'on', i === j)); put(box, lineChart({ rows: c.history.slice(-120), when: (r) => dateOf(r.m), ...CHARTS[i][1] })); }; draw(0);
  return { title: 'Statistics', wide: true, el: [T.el, pick, box], update() { const j = c.jobs; T.set('Residents', `${fmtInt(c.pop)} in ${fmtInt(c.homes)} places`); T.set('Jobs', `${fmtInt(j.C + j.I + j.O + j.S)} for ${fmtInt(c.workers)} workers`); T.set('Out of work', pc(c.unemployment)); T.set('Schooling', pc(c.edu)); T.set('Traffic flow', pc(c.traffic.flow)); T.set('Buildings', fmtInt(c.buildings.size)); if (c.history.length !== len && !box.querySelector('details[open]')) draw(at); } };
}

function views(ui) {
  const g = ui.game, B = {}, el = h('div.viewlist', Object.entries(VIEWS).map(([k, V]) => (B[k] = h('button', { onclick: () => { g.sound('tap'); g.setView(g.view === k ? null : k); up(); } }, h('i', { style: V.ramp ? `background:linear-gradient(90deg, ${[0, 0.33, 0.66, 1].map((q) => viewCss(V.ramp(q))).join(',')})` : V.legend ? `background:linear-gradient(90deg, ${V.legend.map(([, c], i, a) => `${c} ${(i / a.length) * 100}%, ${c} ${((i + 1) / a.length) * 100}%`).join(',')})` : 'background:linear-gradient(90deg, rgb(46,142,92) 50%, rgb(204,68,48) 50%)' }), V.name)))), up = () => { for (const k in B) { flag(B[k], 'on', g.view === k); B[k].setAttribute('aria-pressed', String(g.view === k)); } }; up();
  return { title: 'Map views', sub: 'Paints the town by what you want to know.', el, update: up };
}

function news(ui) { const c = ui.game.city, el = h('ul.news'); let n = -1; return { title: 'Town news', el, update() { const l = c.log[c.log.length - 1]?.t ?? 0; if (l === n) return; n = l; put(el, c.log.length ? [...c.log].reverse().map((e) => h('li', h('small', dateOf(Math.floor(e.t / 240))), e.x !== undefined ? h('button.link', { onclick: () => ui.game.flyTo(e.x, e.z) }, e.text) : h('span', e.text))) : h('li', 'Nothing to report yet. Fires, warnings and milestones appear here.')); } }; }

function tiers(ui) {
  const c = ui.game.city, opens = (i) => [...Object.values(ROADS).filter((r) => r.unlock === i).map((r) => r.name), ...ZONES.filter((z) => z.id && ZONE_UNLOCK[z.id] === i).map((z) => z.name), ...Object.values(SERVICES).filter((s) => s.unlock === i).map((s) => s.name), ...Object.values(ORDINANCES).filter((s) => s.unlock === i).map((s) => s.name)];
  const name = h('input', { type: 'text', value: c.name, maxLength: 28, 'aria-label': 'Town name', onchange: () => { c.name = name.value.trim() || c.name; name.value = c.name; ui.tick(); }, onkeydown: (e) => { if (e.key === 'Enter') name.blur(); } });
  return { title: 'Milestones', sub: 'More residents, more to build.', el: [h('label.field', h('span', 'Town name'), name), h('ol.tiers', TIERS.map((T, i) => { const l = i ? opens(i) : []; return h('li', { class: i <= c.tier ? 'done' : i === c.tier + 1 ? 'next' : '' }, h('b', T.name), h('span', i ? `${fmtInt(T.pop)} residents, ${fmtMoney(T.reward)}` : 'Where everyone starts'), l.length > 0 && h('small', l.join(', '))); }))] };
}

function lines(ui) {
  const c = ui.game.city, el = h('div'); let key = ''; const T = c.transit;
  return { title: 'Transit lines', el, close: () => ui.game.setAutoView(null), update() {
    if (!this.v) { this.v = 1; ui.game.setAutoView('transit'); } const k = T.lines.map((l) => [l.id, l.want, l.buses.length, l.stops.length, l.ok]).join('|') + T.busLimit; if (k !== key) { key = k; this.r = {};
      put(el, h('p', T.lines.length ? `${T.busCount} of ${T.busLimit} buses in use.` : 'No lines yet. Build a bus depot, then draw a line along your streets.'), T.lines.map((l) => h('section.lineinfo', h('i', { style: `background:${l.color}` }), h('div', h('b', l.name), h('small', `${l.stops.length} stops`), this.r[l.id] = h('small')), h('div.seg', h('button', { 'aria-label': 'Fewer vehicles', disabled: l.want <= 1, onclick: () => { l.want--; this.update(); } }, h('span', { html: icon('minus') })), h('output', { title: 'Vehicles on this line' }, l.want), h('button', { 'aria-label': 'More vehicles', disabled: l.want >= 14 || (l.mode === 'bus' && T.busCount >= T.busLimit), onclick: () => { l.want++; this.update(); } }, h('span', { html: icon('plus') }))), h('button.x', { 'aria-label': `Close ${l.name}`, title: 'Close this line', onclick: () => { T.removeLine(l.id); this.update(); } }, h('span', { html: icon('bin') })))), h('div.acts', button('Draw a bus line', () => { ui.shut(); ui.dock.pick('transit', true); if (c.unlocked(1)) ui.game.tools.set({ kind: 'line', mode: 'bus' }); }))); }
    for (const l of T.lines) if (this.r[l.id]) text(this.r[l.id], l.ok ? `${fmtInt(l.riders)} riders a month` : 'Waiting for buses');
  } };
}

// ---- Menu, saves and settings --------------------------------------------------------------------------------------------------
export const ago = (t) => { const m = (Date.now() - t) / 60000; return m < 1.5 ? 'just now' : m < 60 ? `${Math.round(m)} minutes ago` : m < 1440 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
export function saveList(onLoad, { del = true, empty } = {}) {
  const el = h('ul.saves'); const fill = async () => { const L = await saves.list(); put(el, L.length ? L.map((s) => h('li', h('button', { onclick: () => onLoad(s) }, h('b', s.name), h('small', `${s.slot === 'auto' ? 'Autosave, ' : ''}${fmtInt(s.pop)} residents, ${dateOf(s.month)}, saved ${ago(s.when)}`)), del && (() => { const b = h('button.x', { 'aria-label': `Delete ${s.name}`, title: 'Delete', onclick: async () => { if (!b._a) { b._a = true; b.classList.add('arm'); b.title = 'Click again to delete'; setTimeout(() => { b._a = false; b.classList.remove('arm'); }, 2500); return; } await saves.del(s.slot); fill(); } }, h('span', { html: icon('bin') })); return b; })())) : h('li.empty', empty || 'No saved towns in this browser yet.')); }; fill(); return { el, fill };
}
export function exportCity(c) { const d = c.save(), a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(d)], { type: 'application/json' })), download: `${c.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'town'}.townwright.json` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
export function importCity(cb, err) { const i = h('input', { type: 'file', accept: '.json,application/json', onchange: async () => { try { const d = JSON.parse(await i.files[0].text()); if (d.v !== 1 || !d.roads) throw 0; cb(d); } catch { err('That file is not a Townwright town.'); } } }); i.click(); }

function menu(ui) {
  const g = ui.game, load = saveList((s) => { ui.shut(); g.emit('load', s.slot); });
  const file = () => ({ el: [h('div.acts.stack', button('Save this town', async () => { await ui.quicksave(); load.fill(); }), button('Save as a new copy', async () => { g.slot = null; await ui.quicksave(); load.fill(); }), button('Export to a file', () => exportCity(g.city)), button('Import from a file', () => importCity((d) => { ui.shut(); g.emit('import', d); }, (t) => ui.toast({ kind: 'warn', text: t })))), h('h3', 'Load a town'), load.el, h('p.fine', 'Towns are kept in this browser. Export a file to move one to another device.'), h('div.acts', button('Leave for the title screen', () => { g.autosave(); ui.shut(); g.emit('title'); }))] });
  return { title: g.city.name, sub: 'The clock keeps running while this is open. Press Space to pause.', ...tabs([['Town', file], ['Settings', () => ({ el: settingsForm(g) })], ['Controls', () => ({ el: controls() })]]) };
}
export function settingsForm(g) {
  const s = settings, save = () => { s.save(); g.applySettings(); }, sel = (k, name, opts, note) => { const e = h('select', { onchange: () => { s[k] = e.value; save(); if (note) n.hidden = false; } }, Object.entries(opts).map(([v, t]) => h('option', { value: v, selected: s[k] === v }, t))), n = h('small', { hidden: true }, note); return h('label.field', h('span', name, n), e); }, chk = (k, name) => { const e = h('input', { type: 'checkbox', checked: s[k], onchange: () => { s[k] = e.checked; save(); } }); return h('label.check', e, name); }, vol = (k, name) => h('label.field', h('span', name), slider(0, 1, 0.05, s[k], (v) => { s[k] = v; s.save(); sound.volume(); }, pc).el);
  return [sel('quality', 'Graphics', { low: 'Low, for older machines', medium: 'Medium', high: 'High' }, 'Reload the page to apply.'), sel('day', 'Time of day', { cycle: 'Day and night', day: 'Always midday', dusk: 'Always dusk', night: 'Always night' }), vol('sound', 'Sound effects'), vol('music', 'Music'), chk('seasons', 'Seasons'), chk('signs', 'Warning signs over buildings'), chk('edge', 'Scroll at the screen edge')];
}
export function controls() {
  const k = (t) => t.split(' ').map((q) => h('kbd', q)); return [h('dl.keys', [['Move', k('W A S D')], ['Turn', [k('Q E'), ' or right-drag']], ['Tilt', [k('T Y'), ' or right-drag']], ['Zoom', ['Wheel, or ', k('C F')]], ['Face north', k('N')], ['Pan', 'Drag empty ground, or middle-drag'], ['Pause', k('Space')], ['Speed', k('1 2 3')], ['Roads', k('X')], ['Zones', k('Z')], ['Bulldoze', k('B')], ['Upgrade road', k('U')], ['Raise or lower road', k('PgUp PgDn')], ['Snap on or off', k('G')], ['Turn building', k('R')], ['Brush size', k('[ ]')], ['Map views', k('V')], ['Finances', k('M')], ['Cancel', [k('Esc'), ' or right-click']], ['Save', k('Ctrl+S')]].map(([a, b]) => [h('dt', a), h('dd', b)])), h('p.fine', 'The buttons at the lower left turn, tilt and zoom too: tap for a step, hold to keep going. On a touch screen, drag with one finger to move and tap to build. With two fingers, pinch to zoom, twist to turn, or slide up and down to tilt.')];
}
function help() { return { title: 'How to play', el: guide() }; }
export function guide() {
  return [h('h3', 'Start small'), h('p', 'Join a street to the highway junction, then add power, water and a sewage outfall. Buildings on connected roads share all of it.'), h('h3', 'Follow the demand'), h('p', 'The four bars show who wants to move in. Homes need jobs, shops need customers, and industry needs both workers and a clear run to the highway.'), h('h3', 'Keep people happy'), h('p', 'Clinics, schools and fire houses reach people by road, so placement matters. Parks and quiet streets raise land value, and buildings improve when it climbs.'), h('h3', 'Watch the traffic'), h('p', 'Every vehicle is going somewhere. Give through traffic its own avenues, spread out your junctions, and try a bus line before you try a wider road.'), h('h3', 'Read the signs'), h('p', 'A yellow diamond over a building means something is missing. Click the building to see what.')];
}

export const PANELS = { budget, laws, stats, views, news, tiers, lines, menu, help };
