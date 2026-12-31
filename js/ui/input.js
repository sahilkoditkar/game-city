// Mouse, touch and keyboard.
import { clamp } from '../core/util.js';
import { settings } from '../core/store.js';

const FOV = Math.tan((18 * Math.PI) / 180) * 2;

export class Input {
  constructor(game, canvas) {
    this.game = game; this.c = canvas; this.keys = new Set(); this.touches = new Map(); this.mode = null; this.on = true; this.mx = -1;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => this.down(e)); canvas.addEventListener('pointermove', (e) => this.move(e)); canvas.addEventListener('pointerup', (e) => this.up(e)); canvas.addEventListener('pointercancel', (e) => this.up(e, true));
    canvas.addEventListener('pointerleave', () => { this.mx = -1; if (!this.mode) game.tools.leave(); });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (!this.on) return; const k = e.deltaMode === 1 ? 30 : 1; this.zoom(Math.exp(clamp(e.deltaY * k, -240, 240) * 0.0016), e.clientX, e.clientY); }, { passive: false });
    addEventListener('keydown', (e) => this.key(e)); addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); });
    addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { this.ex = e.clientX; this.ey = e.clientY; } });
  }
  get cam() { return this.game.stage.cam; }

  // ---- Camera -----------------------------------------------------------------------------
  pan(dx, dy) { const c = this.cam, k = (FOV * c.dist) / this.game.stage.h, s = Math.sin(c.yaw), q = Math.cos(c.yaw), f = dy / Math.max(0.35, Math.sin(c.pitch)); c.tx -= (dx * q + f * s) * k; c.tz -= (-dx * s + f * q) * k; this.game.follow = null; }
  zoom(k, sx, sy) {
    const c = this.cam, d0 = c.tdist, d1 = clamp(d0 * k, 26, 2100); if (d1 === d0) return; const p = sx >= 0 ? this.game.tools.ground(sx, sy) : null; c.tdist = d1;
    if (p && k < 1) { const t = (1 - d1 / d0) * 0.85; c.tx += (p.x - c.tx) * t; c.tz += (p.z - c.tz) * t; }
  }
  turn(dx, dy) { const c = this.cam; c.tyaw -= dx * 0.0055; c.tpitch = clamp(c.tpitch + dy * 0.0045, 0.16, 1.5); }

  /** Turn the short way round to face north. */
  north() { this.cam.tyaw = Math.round(this.cam.tyaw / (2 * Math.PI)) * 2 * Math.PI; }

  // ---- Pointer ------------------------------------------------------------------------------
  down(e) {
    if (!this.on) return; const t = this.game.tools; document.activeElement?.blur?.(); this.game.emit('ground'); this.c.setPointerCapture?.(e.pointerId);
    if (e.pointerType === 'touch') { this.touchDown(e); return; }
    t.touch = false; this.x = this.x0 = e.clientX; this.y = this.y0 = e.clientY; this.moved = false;
    if (this.mode) return;
    if (e.button === 0) { this.mode = t.tool ? 'tool' : 'pan'; if (t.tool) t.press(e.clientX, e.clientY); } else this.mode = e.button === 1 ? 'grab' : 'turn'; this.btn = e.button;
  }
  move(e) {
    if (!this.on) return; if (e.pointerType === 'touch') { this.touchMove(e); return; }
    const t = this.game.tools, dx = e.clientX - this.x, dy = e.clientY - this.y; this.mx = e.clientX; this.my = e.clientY;
    if (this.mode) { if (Math.hypot(e.clientX - this.x0, e.clientY - this.y0) > 5) this.moved = true; if (this.mode !== 'tool' && this.moved) { if (this.mode === 'turn') this.turn(dx, dy); else this.pan(dx, dy); } this.x = e.clientX; this.y = e.clientY; }
    if (this.mode === 'turn') return; t.move(e.clientX, e.clientY);
  }
  up(e, lost) {
    if (e.pointerType === 'touch') { this.touchUp(e, lost); return; } if (!this.mode || e.button !== this.btn) return; const m = this.mode, t = this.game.tools; this.mode = null;
    if (m === 'tool') t.release(this.moved); else if (!this.moved && !lost) { if (m === 'turn') { if (!t.cancel()) this.game.emit('back'); } else if (m === 'pan') this.game.select(e.clientX, e.clientY); }
  }

  // ---- Touch: one finger works, two fingers move the view -------------------------------------
  painting() { const t = this.game.tools, k = t.tool?.kind; return k === 'land' || (k === 'zone' && t.zoneMode === 'brush'); }
  touchDown(e) {
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); const t = this.game.tools; t.touch = true;
    if (this.touches.size === 1) { this.x0 = this.x = e.clientX; this.y0 = this.y = e.clientY; this.moved = false; this.mode = 'touch'; if (this.painting()) { this.mode = 'paint'; t.press(e.clientX, e.clientY); } }
    else { if (this.mode === 'paint') t.release(true); this.mode = 'pinch'; this.from = [...this.touches.values()].slice(0, 2).map((p) => ({ x: p.x, y: p.y })); this.gesture = null; }
  }
  _pinch() { const [a, b] = [...this.touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x) }; }
  /** Two fingers sliding up or down together tilt; anything else pans, zooms and turns. */
  _choose() {
    const now = [...this.touches.values()], m = this.from.map((f, i) => ({ x: now[i].x - f.x, y: now[i].y - f.y })), far = m.map((v) => Math.hypot(v.x, v.y)), top = Math.max(...far); if (top < 10 || (top < 20 && Math.min(...far) < 5)) return false;
    const [a, b] = this.from, level = Math.abs(a.x - b.x) > Math.abs(a.y - b.y), together = m[0].y * m[1].y > 0 && Math.min(...far) > top * 0.5 && m.every((v) => Math.abs(v.y) > Math.abs(v.x) * 1.8);
    this.gesture = this._pinch(); if (level && together && !this.painting()) this.mode = 'tilt'; return true;
  }
  /** Both fingers are read together, once a frame, so that the view does not wobble between them. */
  _twoFingers() {
    if (!this.fresh || this.touches.size < 2) return; this.fresh = false; if (!this.gesture && !this._choose()) return; const g = this._pinch(), o = this.gesture; this.gesture = g;
    if (this.mode === 'tilt') { this.turn(0, g.y - o.y); return; }
    this.zoom(o.d / g.d, g.x, g.y); let da = g.a - o.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; this.cam.tyaw += da; this.pan(g.x - o.x, g.y - o.y);
  }
  touchMove(e) {
    const p = this.touches.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY; const t = this.game.tools;
    if (this.mode === 'pinch' || this.mode === 'tilt') { this.fresh = true; return; }
    if (Math.hypot(e.clientX - this.x0, e.clientY - this.y0) > 9) this.moved = true;
    if (this.mode === 'paint') t.move(e.clientX, e.clientY); else if (this.mode === 'touch' && this.moved) this.pan(e.clientX - this.x, e.clientY - this.y);
    this.x = e.clientX; this.y = e.clientY;
  }
  touchUp(e, lost) {
    if (this.mode === 'pinch' || this.mode === 'tilt') this._twoFingers();
    if (!this.touches.delete(e.pointerId)) return; const t = this.game.tools, m = this.mode; if (this.touches.size) { this.mode = 'pinch-end'; return; } this.mode = null;
    if (m === 'paint') { t.release(this.moved); t.over = false; this.game.ghost.clear(); }
    else if (m === 'touch' && !this.moved && !lost) {
      if (!t.tool) { this.game.select(e.clientX, e.clientY); return; }
      // First tap previews; the Build button, or a second tap on the same spot, commits.
      const same = t.over && t.ready && Math.hypot(t.sx - e.clientX, t.sy - e.clientY) < 26; if (!same) { t.move(e.clientX, e.clientY); t._refresh(); t.dirty = false; }
      const k = t.tool.kind; if (same || k === 'line' || k === 'zone' || (k === 'road' && !t.busy)) t.click(); else this.game.emit('tool', t.tool);
    }
  }

  // ---- Keyboard ------------------------------------------------------------------------------------
  key(e) {
    if (!this.on || e.target.matches?.('input, textarea, select') || e.metaKey || e.altKey) return; const g = this.game, t = g.tools, c = e.code;
    if (e.ctrlKey) { if (c === 'KeyS') { e.preventDefault(); g.emit('quicksave'); } return; }
    this.keys.add(c); if (e.repeat) return;
    const go = { Space: () => g.togglePause(), Digit1: () => g.setSpeed(1), Digit2: () => g.setSpeed(2), Digit3: () => g.setSpeed(3), Escape: () => { if (!t.cancel()) g.emit('back', true); }, PageUp: () => t.setElev(1), PageDown: () => t.setElev(-1), KeyR: () => t.rotate(1), KeyB: () => g.emit('pick', 'raze'), KeyZ: () => g.emit('pick', 'zones'), KeyX: () => g.emit('pick', 'roads'), KeyU: () => g.emit('pick', 'upgrade'), KeyV: () => g.emit('open', 'views'), KeyM: () => g.emit('open', 'budget'), KeyN: () => this.north(), KeyH: () => g.emit('open', 'help'), KeyG: () => { t.snap = !t.snap; t.dirty = true; g.emit('tool', t.tool); }, Enter: () => t.finishLine(), BracketLeft: () => g.emit('brush', -1), BracketRight: () => g.emit('brush', 1) }[c];
    if (go) { if (e.target.matches?.('button, [tabindex]') && (c === 'Space' || c === 'Enter')) return; e.preventDefault(); go(); }
  }
  tick(dt) {
    if (!this.on) return; if (this.mode === 'pinch' || this.mode === 'tilt') this._twoFingers(); const K = this.keys, c = this.cam, d = (a, b) => (K.has(a) || (b && K.has(b)) ? 1 : 0); let x = d('KeyD', 'ArrowRight') - d('KeyA', 'ArrowLeft'), y = d('KeyS', 'ArrowDown') - d('KeyW', 'ArrowUp');
    if (settings.edge && !this.mode && this.ex !== undefined && document.hasFocus()) { const w = this.game.stage.w, h = this.game.stage.h; if (this.ex < 4) x--; else if (this.ex > w - 5) x++; if (this.ey < 4) y--; else if (this.ey > h - 5) y++; }
    if (x || y) { const v = (260 + c.dist * 0.9) * dt * (K.has('ShiftLeft') ? 2.2 : 1), s = Math.sin(c.yaw), q = Math.cos(c.yaw); c.tx += (x * q + y * s) * v; c.tz += (-x * s + y * q) * v; this.game.follow = null; this.game.tools.dirty = true; }
    const r = d('KeyQ') - d('KeyE'); if (r) { c.tyaw += r * dt * 1.7; this.game.tools.dirty = true; } const z = d('KeyF', 'NumpadSubtract') - d('KeyC', 'NumpadAdd'); if (z) c.tdist = clamp(c.tdist * Math.exp(z * dt * 1.6), 26, 2100); const p = d('KeyT') - d('KeyY'); if (p) c.tpitch = clamp(c.tpitch + p * dt, 0.16, 1.5);
  }
}
