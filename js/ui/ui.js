// Head-up display: everything on screen that is not the city.
import { h, put, text, flag, css } from './dom.js';
import { icon } from './icons.js';
import { Dock } from './dock.js';
import { ViewPad } from './viewpad.js';
import { PANELS, inspector } from './panels.js';
import { GOALS, GRANT } from './goals.js';
import { VIEWS, viewCss } from '../render/overlay.js';
import { diamond } from '../render/fx.js';
import { TIERS } from '../sim/catalog.js';
import { ZONES } from '../sim/cells.js';
import { START_MONTH } from '../game.js';
import { fmtInt, fmtMoney, clamp } from '../core/util.js';
import { MONTH } from '../sim/city.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dateOf = (m) => `${MON[(START_MONTH + m) % 12]}, year ${Math.floor((START_MONTH + m) / 12) + 1}`;
const mood = (v) => (v >= 62 ? ['happy', 'Content'] : v >= 42 ? ['meh', 'Uneasy'] : ['sad', 'Unhappy']);
/** Yellow warning diamond as an image. */
const signs = {}; export function warn(key) { if (!signs[key]) { const c = document.createElement('canvas'); c.width = c.height = 64; diamond(c.getContext('2d'), 32, 32, 30, key); signs[key] = c.toDataURL(); } return h('img.warn', { src: signs[key], alt: '', width: 22, height: 22 }); }

export class UI {
  constructor(game, root) {
    this.game = game; this.root = root; this.name = null; this.dock = new Dock(this); this.side = {};
    const S = (id, ic, name, key) => (this.side[id] = h('button', { title: key ? `${name} (${key})` : name, 'aria-label': name, onclick: () => { game.sound('tap'); this.open(id); } }, h('span', { html: icon(ic) }))), sp = (n, ic, name) => h('button', { title: `${name} (${n || 'Space'})`, 'aria-label': name, onclick: () => { game.sound('tap'); if (n) game.setSpeed(n); else game.togglePause(); } }, h('span', { html: icon(ic) }));
    this.speeds = [sp(0, 'pause', 'Pause'), sp(1, 'play', 'Normal speed'), sp(2, 'play2', 'Fast'), sp(3, 'play3', 'Fastest')];
    this.bars = ['R', 'C', 'I', 'O'].map((k, i) => { const f = h('i', { style: `--c:${['#f2d04b', '#e2635c', '#9a72c7', '#4a8fd6'][i]}` }); return { k, f, el: h('div.bar', h('div', f), h('span', ['Homes', 'Shops', 'Industry', 'Offices'][i])) }; });
    this.hud = h('div.hud',
      h('div.lead', this.sign = h('button.sign.town', { title: 'Milestones', onclick: () => this.open('tiers') }, this.tName = h('b'), h('span.line', this.tPop = h('span'), this.tMood = h('span.mood'))), this.goal = h('section.goal')),
      h('div.sign.clock', h('div.when', this.tDate = h('span'), this.tHour = h('b')), h('div.speeds', this.speeds)),
      h('button.sign.purse', { title: 'Town finances (M)', onclick: () => this.open('budget') }, this.tMoney = h('b'), this.tNet = h('span')),
      h('div.side', S('budget', 'money', 'Finances', 'M'), S('laws', 'law', 'Ordinances'), S('stats', 'chart', 'Statistics'), S('views', 'views', 'Map views', 'V'), S('news', 'flag', 'Town news'), S('menu', 'menu', 'Menu', 'Esc')),
      this.toasts = h('div.toasts', { role: 'status', 'aria-live': 'polite' }), h('div.demand.board', { title: 'How much new building people want' }, h('h2', 'Demand'), h('div.bars', this.bars.map((b) => b.el))),
      (this.pad = new ViewPad(game)).el, this.legend = h('div.legend.board', { hidden: true }), this.dock.el, this.panel = h('aside.panel', { hidden: true }));
    root.append(this.hud, this.cursor = h('div.cursor', { hidden: true }), this.tipEl = h('div.tipbox.board', { hidden: true, role: 'tooltip' }));

    // Small screens park the view buttons just above the build menu, whatever its height.
    new ResizeObserver(() => this.hud.style.setProperty('--dock', this.dock.el.offsetHeight + 'px')).observe(this.dock.el);

    game.on('city', () => { this.shut(); this.dock.close(); this.toasts.replaceChildren(); this.gi = game.city.goal || 0; this.gk = null; this.tick(); this._speed(); });
    game.on('tick', () => this.tick()); game.on('speed', () => this._speed()); game.on('view', () => this._legend()); game.on('toast', (t) => this.toast(t));
    game.on('news', (e) => { if (e.kind !== 'tier') this.toast({ ...e, kind: e.kind === 'money' ? 'warn' : e.kind }); }); game.on('tier', (T, i) => this.milestone(T, i));
    game.on('inspect', (w) => { if (w) this.inspect(w); else if (this.name === 'inspect') this.shut(); }); game.on('back', (esc) => { if (this.big?.isConnected) this.big.remove(); else if (this.name) this.shut(); else if (this.dock.cat) this.dock.close(); else if (esc) this.open('menu'); });
    game.on('open', (n) => this.open(n)); game.on('pick', (w) => { if (w === 'upgrade') { this.dock.pick('roads', true); game.tools.set({ kind: 'upgrade', type: this.dock.type }); } else this.dock.pick(w); }); game.on('brush', (d) => this.dock.brush(d)); game.on('quicksave', () => this.quicksave());
    game.on('tool', (t) => { if (t && this.name) this.shut(); }); this.frame = this.frame.bind(this); requestAnimationFrame(this.frame);
  }

  // ---- Panels --------------------------------------------------------------------------------------------
  open(name, arg) {
    if (this.name === name && name !== 'inspect') { this.shut(); return; } this.shut(); this.tip(null); this.big?.remove(); const p = PANELS[name](this, arg); this.name = name; this.cur = p; if (this.game.tools.tool || this.dock.cat) this.dock.close();
    this._mount(p); if (this.side[name]) flag(this.side[name], 'on', true);
  }
  inspect(w) { this.shut(); const p = inspector(this, w); if (!p) return; this.name = 'inspect'; this.cur = p; if (this.dock.cat) this.dock.close(); this._mount(p); if (w.b) this.marked = w.b; else this.markSeg = w.seg; }
  _mount(p) { this.panel.className = 'panel' + (p.wide ? ' wide' : ''); put(this.panel, h('header.sign', h('div', h('h2', p.title), p.sub && (this.pSub = h('p', p.sub))), h('button.x', { 'aria-label': 'Close', onclick: () => this.shut() }, h('span', { html: icon('close') }))), h('div.body', p.el)); this.panel.hidden = false; this.panel.lastChild.scrollTop = 0; p.update?.(); }
  shut() { if (!this.name) return; this.cur?.close?.(); if (this.side[this.name]) flag(this.side[this.name], 'on', false); this.name = null; this.cur = null; this.panel.hidden = true; this.marked = null; this.markSeg = 0; if (!this.game.tools.tool) this.game.ghost.clear(); }

  // ---- Regular refresh --------------------------------------------------------------------------------------
  tick() {
    const c = this.game.city; if (!this.game.playing) return; const [mi, mt] = mood(c.happy); text(this.tName, c.name); text(this.tPop, `Pop. ${fmtInt(c.pop)}`); if (this._mi !== mi) { this._mi = mi; this.tMood.innerHTML = icon(mi); } this.tMood.title = `${mt}, ${Math.round(c.happy)}%`;
    text(this.tDate, dateOf(c.month)); const H = c.hour, m = Math.floor(((H % 1) * 60) / 10) * 10; text(this.tHour, `${String(Math.floor(H)).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    text(this.tMoney, c.sandbox ? 'Sandbox' : fmtMoney(c.money)); text(this.tNet, c.sandbox ? 'No limits' : `${fmtMoney(c.ledger.net, true)} a month`); flag(this.tNet, 'neg', !c.sandbox && c.ledger.net < 0); flag(this.tMoney, 'neg', !c.sandbox && c.money < 0);
    for (const b of this.bars) { css(b.f, 'height', Math.round(clamp(c.demand[b.k], 2, 100)) + '%'); } this.dock.tick(); this._goal(); if (this.name) this.cur.update?.(); if (this._lt) this._lt();
  }
  frame(now) {
    requestAnimationFrame(this.frame); this.pad.tick(Math.min(0.1, (now - (this.last || now)) / 1000)); this.last = now; const t = this.game.tools, l = this.game.playing && t.over && t.label, c = this.cursor; if (!l) { if (!c.hidden) c.hidden = true; } else { c.hidden = false; text(c, l.text); flag(c, 'bad', l.bad); const x = Math.min(innerWidth - c.offsetWidth - 8, t.sx + 18), y = t.touch ? t.sy - 64 : t.sy + 20; c.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`; }
    if (!t.tool && this.name === 'inspect') { const g = this.game.ghost; g.clear(); if (this.marked && !this.marked.gone) g.mark([this.marked], '#ffe9a0'); else if (this.markSeg) { const s = this.game.city.net.segs.get(this.markSeg); if (s) g.segment(s, 'warn'); } }
  }
  _speed() { this.speeds.forEach((b, i) => { flag(b, 'on', i === this.game.speed); b.setAttribute('aria-pressed', String(i === this.game.speed)); }); }

  // ---- Goals ----------------------------------------------------------------------------------------------------
  _goal() {
    const c = this.game.city; let i = this.gi ?? 0; const was = i; if (!c.sandbox) while (i < GOALS.length && GOALS[i].done(c)) i++; if (i !== was) { this.game.sound('note'); this.gi = c.goal = i; c.money += GRANT * (i - was); this.toast({ kind: 'good', text: `Goal met. The county sends a ${fmtMoney(GRANT * (i - was))} grant.` }); }
    const n = TIERS[c.tier + 1], key = c.sandbox ? 's' : i < GOALS.length ? 'g' + i + (this.gHide ? 'h' : '') : 't' + c.tier + (this.gHide ? 'h' : '');
    if (key !== this.gk) {
      this.gk = key; this.goal.hidden = c.sandbox || (i >= GOALS.length && !n); const fold = h('button.fold', { 'aria-label': this.gHide ? 'Show' : 'Hide', title: this.gHide ? 'Show' : 'Hide', onclick: () => { this.gHide = !this.gHide; this._goal(); } }, h('span', { html: icon(this.gHide ? 'plus' : 'minus') }));
      if (this.goal.hidden) return;
      if (i < GOALS.length) { const G = GOALS[i]; put(this.goal, h('header', h('span', `Getting started, ${i + 1} of ${GOALS.length}`), fold), !this.gHide && [h('b', G.text), h('p', G.help), h('button.link', { onclick: () => { if (G.at) { const [x, z] = G.at(c); this.game.flyTo(x, z - 60, 380); } if (G.zone) this.dock.zone = G.zone; this.dock.pick(G.open, true); } }, 'Show me')]); this.gBar = null; }
      else { const g = this.gBar = h('i'); this.gText = h('p'); put(this.goal, h('header', h('span', `Next: ${n.name}`), fold), !this.gHide && [h('div.progress', g), this.gText]); }
    }
    if (this.gBar && n) { const a = TIERS[c.tier].pop; css(this.gBar, 'width', clamp((c.pop - a) / (n.pop - a)) * 100 + '%'); text(this.gText, `${fmtInt(c.pop)} of ${fmtInt(n.pop)} residents. Brings a ${fmtMoney(n.reward)} grant.`); }
  }

  // ---- Messages -----------------------------------------------------------------------------------------------------
  toast({ kind, text: s, x, z }) {
    for (const e of this.toasts.children) if (e._s === s) return; const k = { fire: 'fire', warn: 'tax' }[kind], go = x !== undefined, e = h((go ? 'button' : 'div') + '.toast.' + kind, go ? { title: 'Go there', onclick: () => { this.game.flyTo(x, z); e.remove(); } } : null, kind === 'fire' ? warn(k) : h('span.pip', { html: icon({ warn: 'flag', good: 'check', info: 'flag', tier: 'flag' }[kind] || 'flag') }), h('span', s)); e._s = s;
    this.toasts.append(e); while (this.toasts.children.length > 3) this.toasts.firstChild.remove(); setTimeout(() => { e.classList.add('out'); setTimeout(() => e.remove(), 400); }, kind === 'fire' || kind === 'warn' ? 8000 : 5000);
  }
  milestone(T, i) { this.big?.remove(); const e = this.big = h('div.sign.milestone', h('small', `Population ${fmtInt(T.pop)}`), h('b', T.name), h('p', T.news), h('p', `The state sends ${fmtMoney(T.reward)}.`), h('button', { onclick: () => e.remove() }, 'Carry on')); this.hud.append(e); setTimeout(() => { e.classList.add('out'); setTimeout(() => e.remove(), 500); }, 14000); }
  tip(at, make) {
    const t = this.tipEl; if (!at) { t.hidden = true; return; } put(t, make()); t.hidden = false; const r = at.getBoundingClientRect(), w = t.offsetWidth, H = t.offsetHeight; t.style.left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8) + 'px'; t.style.top = Math.max(8, r.top - H - 10) + 'px';
  }
  async quicksave() { try { const s = this.game.slot || 'slot-' + Date.now(); await this.game.save(s); this.toast({ kind: 'good', text: 'Town saved.' }); } catch { this.toast({ kind: 'warn', text: 'The browser refused to store the save. Export it from the menu instead.' }); } }

  // ---- Legend for the active map view ------------------------------------------------------------------------------------
  _legend() {
    const v = this.game.overlay.view, V = VIEWS[v], e = this.legend; this._lt = null; e.hidden = !V || !this.game.playing; if (!V) return; const key = (n, c) => h('li', h('i', { style: `background:${c}` }), n), fig = h('p');
    const ramp = V.ramp && h('div.ramp', h('i', { style: `background:linear-gradient(90deg, ${[0, 0.2, 0.4, 0.6, 0.8, 1].map((q) => viewCss(V.ramp(q))).join(',')})` }), h('span', V.lo), h('span', V.hi)), list = V.legend ? V.legend.map(([n, c]) => key(n, c)) : V.yes ? [key(V.yes, 'rgb(46,142,92)'), key(V.no, 'rgb(204,68,48)'), key('Source', '#2f7fb8'), ...(V.extra || []).map(([n, c]) => key(n, c))] : [];
    put(e, h('header', h('h2', V.name), this.game.view === v && h('button.x', { 'aria-label': 'Close map view', onclick: () => this.game.setView(null) }, h('span', { html: icon('close') }))), ramp, list.length > 0 && h('ul', list), fig);
    const c = () => this.game.city, F = { traffic: () => `Average flow ${Math.round(c().traffic.flow * 100)}%, ${fmtInt(c().traffic.list.length)} vehicles out`, happy: () => `Average ${Math.round(c().happy)}%`, power: () => `${c().util.powerUse.toFixed(1)} of ${c().util.power.toFixed(0)} MW in use`, water: () => `${fmtInt(c().util.waterUse)} of ${fmtInt(c().util.water)} m³ in use`, transit: () => `${fmtInt(c().transit.lines.reduce((s, l) => s + l.riders, 0))} riders a month`, zones: () => ZONES.length && `${fmtInt(c().buildings.size)} buildings`, education: () => `Schooling level ${Math.round(c().edu * 100)}%`, waste: () => `${fmtInt(c().util.store / 1000)} of ${fmtInt(c().util.storeMax / 1000)} t stored` }[v]; if (F) { this._lt = () => text(fig, F()); this._lt(); } else fig.remove();
  }
}
export { MONTH };
