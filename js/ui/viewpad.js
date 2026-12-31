// On-screen camera controls: turn, tilt, zoom and a compass.
import { h, css } from './dom.js';
import { icon } from './icons.js';
import { clamp } from '../core/util.js';

const EIGHTH = Math.PI / 4, HOLD = 0.32;       // seconds before a press becomes a steady turn
export class ViewPad {
  constructor(game) {
    this.game = game; this.act = null; this.held = 0;
    const b = (cls, ic, name, key, act) => h('button.' + cls, {
      title: `${name} (${key})`, 'aria-label': name, oncontextmenu: (e) => e.preventDefault(),
      onpointerdown: (e) => { if (e.button) return; e.currentTarget.setPointerCapture?.(e.pointerId); game.sound('tap'); act.step(); this.act = act; this.held = 0; },
      onpointerup: () => this.stop(), onpointercancel: () => this.stop(), onlostpointercapture: () => this.stop(),
      onclick: (e) => { if (!e.detail) act.step(); },            // keyboard presses arrive as plain clicks
    }, h('span', { html: icon(ic) }));
    const turn = (d) => ({ step: () => { const c = this.cam; c.tyaw = (d > 0 ? Math.floor(c.tyaw / EIGHTH + 1.01) : Math.ceil(c.tyaw / EIGHTH - 1.01)) * EIGHTH; }, run: (dt) => { this.cam.tyaw += d * dt * 1.5; } });
    const tilt = (d) => ({ step: () => this._tilt(d * 0.2), run: (dt) => this._tilt(d * dt * 0.8) });
    const zoom = (d) => ({ step: () => game.input.zoom(Math.exp(d * 0.3)), run: (dt) => game.input.zoom(Math.exp(d * dt * 1.5)) });
    this.el = h('div.viewpad.board', { role: 'group', 'aria-label': 'View' },
      b('tl', 'turn', 'Turn left', 'Q', turn(1)), b('tr', 'turn', 'Turn right', 'E', turn(-1)),
      b('th', 'tilthigh', 'Look from higher up', 'T', tilt(1)), b('tw', 'tiltlow', 'Look from lower down', 'Y', tilt(-1)),
      h('button.compass', { title: 'Face north (N)', 'aria-label': 'Face north', onclick: () => { game.sound('tap'); game.input.north(); } }, this.dial = h('span.dial', { html: '<svg viewBox="0 0 48 48" aria-hidden="true"><path class="n" d="M24 15 30 25H18L24 15Z"/><path class="s" d="M24 41 18 27h12l-6 14Z"/><text x="24" y="12.500" text-anchor="middle">N</text></svg>' })),
      b('zi', 'plus', 'Zoom in', 'C', zoom(-1)), b('zo', 'minus', 'Zoom out', 'F', zoom(1)));
  }
  get cam() { return this.game.stage.cam; }
  _tilt(d) { const c = this.cam; c.tpitch = clamp(c.tpitch + d, 0.16, 1.5); }
  stop() { this.act = null; }
  tick(dt) {
    if (this.act && (this.held += dt) > HOLD) this.act.run(dt);
    css(this.dial, 'transform', `rotate(${((this.cam.yaw * 180) / Math.PI).toFixed(1)}deg)`);
  }
}
