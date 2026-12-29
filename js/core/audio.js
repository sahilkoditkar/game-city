// All sound is synthesised: a quiet generative score, street ambience and interface ticks.
import { settings } from './store.js';

class Sound {
  init() {
    if (this.c) { this.c.resume?.(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = this.c = new A(); this.out = c.createDynamicsCompressor(); this.out.connect(c.destination);
    this.fx = c.createGain(); this.fx.connect(this.out); this.mus = c.createGain(); this.mus.connect(this.out);
    // Shared echo for the score.
    const d = this.echo = c.createDelay(2), f = c.createGain(), lp = c.createBiquadFilter(); d.delayTime.value = 0.62; f.gain.value = 0.42; lp.type = 'lowpass'; lp.frequency.value = 1500; d.connect(lp); lp.connect(f); f.connect(d); lp.connect(this.mus);
    const n = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), a = n.getChannelData(0); let b = 0; for (let i = 0; i < a.length; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; a[i] = b * 3.5; }
    this.noise = n; const loop = (freq, q) => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; const bf = c.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = freq; bf.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(bf); bf.connect(g); g.connect(this.fx); s.start(); return g; };
    this.wind = loop(420, 0.5); this.street = loop(130, 0.7); this.volume(); this.next = c.currentTime + 1.5; this.step = 0;
  }
  volume() { if (!this.c) return; this.fx.gain.setTargetAtTime(settings.sound, this.c.currentTime, 0.1); this.mus.gain.setTargetAtTime(settings.music * 0.5, this.c.currentTime, 0.4); }
  tone(f, t, len, vol, type = 'sine', to, bus) { const c = this.c, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + len); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g); g.connect(bus || this.fx); o.start(t); o.stop(t + len + 0.05); return g; }
  hiss(t, len, vol, f) { const c = this.c, s = c.createBufferSource(); s.buffer = this.noise; const b = c.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = f; const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(b); b.connect(g); g.connect(this.fx); s.start(t, Math.random() * 2, len + 0.05); }
  play(k) {
    const c = this.c; if (!c || settings.sound <= 0) return; const t = c.currentTime;
    if (k === 'tap') this.tone(620, t, 0.05, 0.05, 'triangle', 480);
    else if (k === 'road') { this.hiss(t, 0.3, 0.5, 700); this.tone(150, t, 0.16, 0.16, 'sine', 90); }
    else if (k === 'build') { this.tone(196, t, 0.12, 0.13, 'triangle', 150); this.tone(294, t + 0.07, 0.16, 0.1, 'triangle'); this.hiss(t, 0.25, 0.35, 900); }
    else if (k === 'zone') { if (t - (this.lz || 0) > 0.07) { this.lz = t; this.tone(420 + Math.random() * 90, t, 0.06, 0.035, 'triangle'); } }
    else if (k === 'raze') { this.hiss(t, 0.5, 0.9, 420); this.tone(90, t, 0.3, 0.2, 'sine', 42); }
    else if (k === 'no') { this.tone(190, t, 0.11, 0.07, 'square', 150); }
    else if (k === 'tier') [392, 494, 587, 784].forEach((f, i) => this.tone(f, t + i * 0.13, 0.9, 0.09, 'triangle'));
    else if (k === 'alarm') for (let i = 0; i < 3; i++) this.tone(i % 2 ? 660 : 880, t + i * 0.18, 0.17, 0.05, 'triangle');
    else if (k === 'note') this.tone(740, t, 0.25, 0.05, 'sine', 990);
  }
  /** Called every frame with how close and how busy the city is. */
  tick(near, busy, night) {
    const c = this.c; if (!c || c.state !== 'running') return; const t = c.currentTime;
    this.wind.gain.setTargetAtTime(0.05 + (1 - near) * 0.16, t, 0.5); this.street.gain.setTargetAtTime(near * busy * 0.6, t, 0.5);
    if (settings.music <= 0) { this.next = t + 0.5; return; }
    while (this.next < t + 0.4) {
      // Slow chords over a pentatonic bell line; darker voicings at night.
      const CH = night ? [[45, 52, 60, 64], [41, 48, 57, 64], [43, 50, 59, 62], [40, 52, 55, 59]] : [[48, 55, 64, 67], [45, 52, 60, 67], [41, 53, 60, 69], [43, 50, 62, 67]], hz = (m) => 440 * 2 ** ((m - 69) / 12), T = this.next, s = this.step++, ch = CH[Math.floor(s / 16) % 4];
      if (s % 16 === 0) ch.forEach((m, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = hz(m) * (1 + (Math.random() - 0.5) * 0.002); g.gain.setValueAtTime(0, T); g.gain.linearRampToValueAtTime(0.1 / (1 + i * 0.35), T + 2.4); g.gain.linearRampToValueAtTime(0, T + 8.4); o.connect(g); g.connect(this.mus); o.start(T); o.stop(T + 8.6); });
      if (Math.random() < 0.34) { const sc = [0, 2, 4, 7, 9], m = 72 + sc[Math.floor(Math.random() * 5)] + (Math.random() < 0.25 ? 12 : 0) - (night ? 12 : 0); const g = this.tone(hz(m), T, 1.6, 0.055, 'triangle', null, this.mus); g.connect(this.echo); }
      this.next += 0.47;
    }
  }
}
export const sound = new Sound();
