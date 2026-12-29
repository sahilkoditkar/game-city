// The way in: signs over a living town.
import { h, put, flag } from './dom.js';
import { icon } from './icons.js';
import { mapThumb } from './thumbs.js';
import { saveList, settingsForm, controls, guide, importCity, ago } from './panels.js';
import { saves } from '../core/store.js';
import { Terrain, MAPS } from '../sim/terrain.js';
import { fmtInt } from '../core/util.js';

const thumbs = {};
export class Title {
  /** go: { play(slot), create(opts), sample(), load(json) } */
  constructor(game, root, go) { this.game = game; this.go = go; root.append(this.el = h('main.title', { hidden: true })); }
  async show() { this.el.hidden = false; this.home(); const [last] = await saves.list(); if (last && !this.sub) { this.last = last; this.home(); } }
  hide() { this.el.hidden = true; this.sub = null; }

  _exit(n, name, note, on, first) { return h('button.exit' + (first ? '.first' : ''), { onclick: () => { this.game.sound('tap'); on(); } }, h('span.tab', n), h('b', name), note && h('span', note)); }
  home() {
    this.sub = null; const L = this.last, list = [L && ['Continue', `${L.name}, ${fmtInt(L.pop)} residents, ${ago(L.when)}`, () => this.go.play(L.slot)], ['New town', 'Four maps, from meadows to cliffs', () => this.fresh()], this.sample && ['Visit the sample town', 'Take over a place that already works', () => this.go.sample()], L && ['Load a town', null, () => this.load()], ['How to play', null, () => this.page('How to play', [...guide(), h('h3', 'Controls'), ...controls()])], ['Settings', null, () => this.page('Settings', settingsForm(this.game))]].filter(Boolean);
    put(this.el, h('div.gantry', h('h1.sign', 'Townwright', h('small', 'Lay the roads. The town will follow.')), h('div.exits', list.map(([a, b, c], i) => this._exit(`Exit ${i + 1}`, a, b, c, i === 0)))));
  }
  page(title, body, cls = '') { this.sub = title; put(this.el, h('div.sheet' + cls, h('header.sign', h('h2', title), h('button.x', { 'aria-label': 'Back', onclick: () => this.home() }, h('span', { html: icon('close') }))), h('div.body', body))); this.el.querySelector('.sheet input, .sheet button')?.focus({ preventScroll: true }); }
  load() { this.page('Load a town', [saveList((s) => this.go.play(s.slot)).el, h('div.acts', h('button.act', { onclick: () => importCity((d) => this.go.load(d), (t) => this.game.toast('warn', t)) }, 'Import from a file'))]); }
  fresh() {
    let map = 'valley', named = false; const name = h('input', { type: 'text', value: MAPS.valley.name, maxLength: 28, oninput: () => { named = true; } }), box = h('input', { type: 'checkbox' }), cards = Object.entries(MAPS).map(([k, M]) => { const pic = h('span.map'); const e = h('button.mapcard', { onclick: () => pick(k) }, pic, h('b', M.name), h('small', M.difficulty), h('span', M.blurb)); e._k = k; if (thumbs[k]) pic.append(thumbs[k]); else setTimeout(() => { const t = new Terrain(k); t.generate(); thumbs[k] = mapThumb(t); pic.replaceChildren(thumbs[k]); }, 60 + 40 * Object.keys(MAPS).indexOf(k)); return e; });
    const pick = (k) => { map = k; if (!named) name.value = MAPS[k].name; for (const c of cards) { flag(c, 'on', c._k === k); c.setAttribute('aria-pressed', String(c._k === k)); } };
    this.page('New town', [h('div.maps', cards), h('div.newrow', h('label.field', h('span', 'Town name'), name), h('label.check', box, h('span', h('b', 'Sandbox'), ' Endless money, everything open')), h('button.act.primary', { onclick: () => this.go.create({ map, name: name.value.trim() || MAPS[map].name, sandbox: box.checked }) }, 'Break ground'))], '.big'); pick('valley');
  }
}
