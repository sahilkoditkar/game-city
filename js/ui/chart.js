// Line chart with a crosshair, a tooltip and a table view.
import { h, put } from './dom.js';

const NS = 'http://www.w3.org/2000/svg', S = (t, a, ...k) => { const e = document.createElementNS(NS, t); for (const i in a) e.setAttribute(i, a[i]); e.append(...k); return e; };
const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v || 1)), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; };

/**
 * rows    history entries
 * series  [{ key, name, color }]
 * fmt     value to text; when: row to date text; max fixes the top of the axis
 */
export function lineChart({ rows, series, fmt, when, max }) {
  const W = 420, H = 190, L = 52, R = 12, T = 10, B = 24, wrap = h('div.chart'); if (rows.length < 2) { wrap.append(h('p.empty', 'The first line appears after two months. A month passes each day and night.')); return wrap; }
  const vals = rows.flatMap((r) => series.map((s) => r[s.key])), lo0 = Math.min(0, ...vals), hi0 = max ?? Math.max(1, ...vals), step = nice((hi0 - lo0) / 4), hi = max ?? Math.ceil(hi0 / step) * step, lo = Math.floor(lo0 / step) * step, n = rows.length, X = (i) => L + (i / (n - 1)) * (W - L - R), Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const svg = S('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${series.map((s) => s.name).join(' and ')} by month` });
  for (let v = lo; v <= hi + step * 0.01; v += step) { svg.append(S('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: Math.abs(v) < step * 0.01 ? 'axis' : 'grid' }), S('text', { x: L - 7, y: Y(v) + 3.5, 'text-anchor': 'end' }, fmt(v))); }
  const k = Math.max(1, Math.ceil(n / 5)); for (let i = 0; i < n; i += k) if (i + k * 0.6 < n || i === 0) svg.append(S('text', { x: X(i), y: H - 7, 'text-anchor': i ? 'middle' : 'start' }, when(rows[i]).replace(', year ', ' y')));
  for (const s of series) { svg.append(S('polyline', { points: rows.map((r, i) => `${X(i).toFixed(1)},${Y(r[s.key]).toFixed(1)}`).join(' '), fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), S('circle', { cx: X(n - 1), cy: Y(rows[n - 1][s.key]), r: 4, fill: s.color, stroke: '#f7f8f4', 'stroke-width': 2 })); }
  const cross = S('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' }), dots = series.map((s) => S('circle', { r: 4.5, fill: s.color, stroke: '#f7f8f4', 'stroke-width': 2, visibility: 'hidden' })), tip = h('div.charttip', { hidden: true }), hit = S('rect', { x: L - 8, y: 0, width: W - L - R + 16, height: H, fill: 'transparent' }); svg.append(cross, ...dots, hit);
  const show = (i) => { const r = rows[i]; cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible'); dots.forEach((d, j) => { d.setAttribute('cx', X(i)); d.setAttribute('cy', Y(r[series[j].key])); d.setAttribute('visibility', 'visible'); }); put(tip, h('span', when(r)), series.map((s) => h('div', h('i', { style: `background:${s.color}` }), h('b', fmt(r[s.key])), series.length > 1 && ` ${s.name.toLowerCase()}`))); tip.hidden = false; const w = svg.clientWidth, x = (X(i) / W) * w; tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth, x < w / 2 ? x + 12 : x - tip.offsetWidth - 12)) + 'px'; };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); tip.hidden = true; };
  hit.addEventListener('pointermove', (e) => { const b = svg.getBoundingClientRect(); show(Math.max(0, Math.min(n - 1, Math.round((((e.clientX - b.left) / b.width) * W - L) / (W - L - R) * (n - 1))))); }); hit.addEventListener('pointerleave', hide); hit.addEventListener('pointerdown', (e) => hit.dispatchEvent(new PointerEvent('pointermove', e)));
  if (series.length > 1) wrap.append(h('ul.keys', series.map((s) => h('li', h('i', { style: `background:${s.color}` }), s.name)))); wrap.append(h('div.plot', svg, tip));
  wrap.append(h('details', h('summary', 'Show as a table'), h('div.scroll', h('table', h('thead', h('tr', h('th', 'Month'), series.map((s) => h('th', s.name)))), h('tbody', [...rows].reverse().map((r) => h('tr', h('td', when(r)), series.map((s) => h('td', fmt(r[s.key])))))))))); return wrap;
}
