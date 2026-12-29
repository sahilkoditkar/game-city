// Ties the simulation, the renderer and the interface together.
import { Emitter, clamp } from './core/util.js';
import { saves, settings } from './core/store.js';
import { sound } from './core/audio.js';
import { City, MONTH } from './sim/city.js';
import { Stage } from './render/stage.js';
import { TerrainView } from './render/terrainView.js';
import { RoadsView } from './render/roadsView.js';
import { BuildingsView } from './render/buildingsView.js';
import { Actors } from './render/actors.js';
import { Fx } from './render/fx.js';
import { Overlay } from './render/overlay.js';
import { Ghost } from './render/ghost.js';
import { U } from './render/material.js';
import { Tools } from './ui/tools.js';
import { Input } from './ui/input.js';

export const SPEED = [0, 1, 3, 8];
export const START_MONTH = 3; // cities begin in April

export class Game extends Emitter {
  constructor(canvas) {
    super(); this.canvas = canvas; settings.load(); this.stage = new Stage(canvas, settings.quality);
    this.fx = new Fx(this.stage.scene); this.overlay = new Overlay(); this.ghost = new Ghost(this.stage.scene);
    this.tools = new Tools(this); this.input = new Input(this, canvas); this.speed = 1; this.last = 1; this.acc = 0; this.time = 0; this.playing = false; this.view = null; this.auto = null; this.frames = 0;
    addEventListener('resize', () => { this.stage.resize(); this.tools.dirty = true; }); document.addEventListener('visibilitychange', () => { if (document.hidden) this.autosave(); }); addEventListener('pagehide', () => this.autosave());
    addEventListener('pointerdown', () => sound.init(), { capture: true }); addEventListener('keydown', () => sound.init(), { capture: true }); this._loop = this._loop.bind(this);
  }
  sound(k) { sound.play(k); }
  toast(kind, text, at) { this.emit('toast', { kind, text, ...at }); }

  // ---- Cities -----------------------------------------------------------------------------------
  /** Swap in a city. `show` marks the title backdrop, which nobody controls. */
  use(city, { show = false, slot = null } = {}) {
    if (this.city) { this.tools.set(null); this.terrain.dispose(); this.roads.dispose(); this.buildings.dispose(); this.actors.dispose(); this.offs.forEach((f) => f()); }
    this.city = city; this.slot = slot; this.playing = !show; const s = this.stage.scene; this.fx.bind(city);
    this.terrain = new TerrainView(s, city); this.roads = new RoadsView(s, city); this.buildings = new BuildingsView(s, city, this.fx); this.actors = new Actors(s, city, this.stage); this.overlay.bind(city); this.ghost.bind(city);
    this.offs = [city.on('news', (e) => this.emit('news', e)), city.on('tier', (T, i) => { sound.play('tier'); this.emit('tier', T, i); }), city.on('refused', (t) => this.toast('warn', t + '.')), city.on('month', () => { this.emit('month'); if (this.playing && city.month % 2 === 0) this.autosave(); }), city.on('fire', () => sound.play('alarm'))];
    this.setView(null); this.setSpeed(1); this.acc = 0; this.applySettings(); this.input.on = !show;
    const c = this.stage.cam, g = city.gate; if (!show) this.jump(g.x, g.z - 30, 460, 0.3, 0.82); else this.jump(g.x - 30, g.z - 330, 560, 0.7, 0.42); c.y = city.terrain.heightAt(c.x, c.z); this.emit('city', city);
  }
  jump(x, z, dist, yaw, pitch) { const c = this.stage.cam; Object.assign(c, { x, z, tx: x, tz: z }); if (dist) c.dist = c.tdist = dist; if (yaw !== undefined) c.yaw = c.tyaw = yaw; if (pitch !== undefined) c.pitch = c.tpitch = pitch; }
  flyTo(x, z, dist = 260) { const c = this.stage.cam; c.tx = x; c.tz = z; c.tdist = Math.min(c.tdist, dist); }

  // ---- Controls ------------------------------------------------------------------------------------
  setSpeed(n) { this.speed = n; if (n) this.last = n; this.emit('speed', n); }
  togglePause() { this.setSpeed(this.speed ? 0 : this.last || 1); }
  /** Chosen by the player; tools may ask for a view of their own meanwhile. */
  setView(v) { this.view = v; this.auto = null; this._view(); }
  setAutoView(v) { this.auto = v; this._view(); }
  _view() { const v = this.auto || this.view; if (v !== this.overlay.view) { this.overlay.set(v); this.fx.setLines(v === 'transit'); this.emit('view', v); } }
  select(sx, sy) {
    const b = this.tools.building(sx, sy), q = this.tools.road(sx, sy, 0);
    if (b) { this.sound('tap'); this.emit('inspect', { b }); } else if (q) { this.sound('tap'); this.emit('inspect', { seg: q.seg.id }); } else this.emit('inspect', null);
  }
  applySettings() { this.fx.showSigns = settings.signs; this.stage.lockHour = { cycle: null, day: 11, dusk: 18.7, night: 22 }[settings.day] ?? null; sound.volume(); this.stage.envAt = -99; }

  // ---- Saving ----------------------------------------------------------------------------------------
  async save(slot) { const d = this.city.save(); await saves.put(slot, d); if (slot !== 'auto') this.slot = slot; return d; }
  autosave() { if (this.playing && this.city) this.save('auto').catch(() => {}); }

  // ---- Frame -------------------------------------------------------------------------------------------
  start() { this.t0 = performance.now(); requestAnimationFrame(this._loop); }
  _loop(now) { requestAnimationFrame(this._loop); const dt = Math.min(0.1, (now - this.t0) / 1000); this.t0 = now; if (dt > 0) this.frame(dt); }
  frame(dt) {
    const c = this.city; if (!c) return; const st = this.stage, run = this.playing ? SPEED[this.speed] : 1; this.time += dt; U.uTime.value = this.time;
    if (run) {
      this.acc += dt * run; const end = performance.now() + (run > 1 ? 18 : 12); while (this.acc >= 0.1) { c.step(0.1); this.acc -= 0.1; if (performance.now() > end) { this.acc = Math.min(this.acc, 0.1); break; } }
    }
    this.input.tick(dt); if (!this.playing) { st.cam.tyaw += dt * 0.018; }
    if (this.follow) { const b = this.follow; if (b.gone) this.follow = null; else { st.cam.tx = b.rx ?? b.x; st.cam.tz = b.rz ?? b.z; } }
    st.setHour(this.playing ? c.hour : 17.2); st.setSeason((START_MONTH + c.time / MONTH) % 12, settings.seasons && this.playing); st.updateCamera(dt, c.terrain);
    this.terrain.tick(); this.roads.tick(dt * (run || 0)); this.buildings.tick(dt * Math.min(run, 3), this.time, !!run); this.actors.update(dt, !!run); this.tools.tick(dt); this.overlay.tick(dt); this.fx.tick(dt, this.time, st.h, st.renderer.getPixelRatio()); st.render();
    this.frames++; this.busyT = (this.busyT || 0) + dt; if (this.busyT > 0.25) { this.busyT = 0; sound.tick(clamp(1 - st.cam.dist / 900), clamp(c.traffic.list.length / 120), st.hour < 6 || st.hour > 20); this.emit('tick'); }
  }
}
