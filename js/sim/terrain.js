// Heightfield, map generation and trees.
import { Noise2, RNG, clamp, lerp, smoothstep, smooth } from '../core/util.js';

export const SIZE = 2048;          // world edge in metres
export const HALF = SIZE / 2;
export const RES = 8;              // metres between height samples
export const N = SIZE / RES;       // quads per side
export const V = N + 1;            // vertices per side
export const WATER = 0;            // water surface height
export const FLOOR = -26;          // underside of the model

export const MAPS = {
  valley: {
    name: 'Alder Reach', blurb: 'A slow river splits broad meadows. Easy ground, plenty of water.',
    difficulty: 'Gentle', seed: 4127, highwayZ: 700,
  },
  bay: {
    name: 'Gannet Bay', blurb: 'A curved shoreline with a sheltered cove and one good headland.',
    difficulty: 'Gentle', seed: 9310, highwayZ: 720,
  },
  lakes: {
    name: 'Threewater', blurb: 'Flat land broken up by lakes. Bridges will earn their keep.',
    difficulty: 'Moderate', seed: 2266, highwayZ: 700,
  },
  heights: {
    name: 'Stonecrop Heights', blurb: 'Terraced hills over a narrow reservoir. Little flat land, long views.',
    difficulty: 'Demanding', seed: 7741, highwayZ: 690,
  },
};

export class Terrain {
  constructor(map = 'valley', seed) {
    this.map = map;
    this.seed = seed ?? MAPS[map].seed;
    this.base = new Float32Array(V * V);   // natural ground plus the player's landscaping
    this.h = new Float32Array(V * V);      // ground after roads and lots are levelled in
    this.trees = { n: 0, x: new Float32Array(0), z: new Float32Array(0), kind: new Uint8Array(0), scale: new Float32Array(0), alive: new Uint8Array(0) };
    this.treeCells = new Map();
  }

  generate() {
    const n = new Noise2(this.seed), n2 = new Noise2(this.seed + 77);
    const f = GENERATORS[this.map](n, n2);
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
      this.base[j * V + i] = f(i * RES - HALF, j * RES - HALF);
    }
    this.h.set(this.base);
    this._growForest(n2);
    return this;
  }

  _growForest(n) {
    const r = new RNG(this.seed ^ 0x5bd1);
    const xs = [], zs = [], ks = [], ss = [];
    const step = 13;
    for (let z = -HALF + 10; z < HALF - 10; z += step) for (let x = -HALF + 10; x < HALF - 10; x += step) {
      const px = x + r.range(-5.5, 5.5), pz = z + r.range(-5.5, 5.5);
      const h = this.heightAt(px, pz);
      if (h < 1.6) continue;
      const wood = n.fbm(px / 300 + 9, pz / 300 - 4, 3) + smoothstep(26, 60, h) * 0.22;
      const p = smoothstep(0.12, 0.4, wood) * 0.86 + 0.018;
      if (!r.chance(p)) continue;
      const conifer = smoothstep(16, 46, h + n.get(px / 120, pz / 120) * 16);
      xs.push(px); zs.push(pz);
      ks.push(r.chance(conifer) ? 1 : r.chance(0.14) ? 2 : 0);
      ss.push(r.range(0.75, 1.3));
    }
    this.setTrees(xs, zs, ks, ss);
  }

  setTrees(xs, zs, ks, ss) {
    const n = xs.length, cap = n + 4000;
    const t = this.trees = {
      n, cap, x: new Float32Array(cap), z: new Float32Array(cap), kind: new Uint8Array(cap),
      scale: new Float32Array(cap), alive: new Uint8Array(cap),
    };
    this.treeCells.clear();
    for (let i = 0; i < n; i++) {
      t.x[i] = xs[i]; t.z[i] = zs[i]; t.kind[i] = ks[i]; t.scale[i] = ss[i]; t.alive[i] = 1;
      this._indexTree(i);
    }
  }
  _treeKey(x, z) { return Math.floor((x + HALF) / 32) * 100 + Math.floor((z + HALF) / 32); }
  _indexTree(i) {
    const k = this._treeKey(this.trees.x[i], this.trees.z[i]);
    let c = this.treeCells.get(k); if (!c) this.treeCells.set(k, (c = [])); c.push(i);
  }
  addTree(x, z, kind, scale) {
    const t = this.trees; if (t.n >= t.cap) return -1;
    const i = t.n++;
    t.x[i] = x; t.z[i] = z; t.kind[i] = kind; t.scale[i] = scale; t.alive[i] = 1;
    this._indexTree(i);
    return i;
  }
  /** Visit living trees in a box; the callback returns true to fell the tree. */
  eachTree(x0, z0, x1, z1, fn) {
    const t = this.trees; let felled = 0;
    for (let a = Math.floor((x0 + HALF) / 32); a <= Math.floor((x1 + HALF) / 32); a++)
      for (let b = Math.floor((z0 + HALF) / 32); b <= Math.floor((z1 + HALF) / 32); b++) {
        const c = this.treeCells.get(a * 100 + b); if (!c) continue;
        for (const i of c) if (t.alive[i] && t.x[i] >= x0 && t.x[i] <= x1 && t.z[i] >= z0 && t.z[i] <= z1) {
          if (fn(t.x[i], t.z[i], i)) { t.alive[i] = 0; felled++; }
        }
      }
    return felled;
  }

  inside(x, z, pad = 0) { return x >= -HALF + pad && x <= HALF - pad && z >= -HALF + pad && z <= HALF - pad; }

  sample(arr, x, z) {
    const fx = clamp((x + HALF) / RES, 0, N - 1e-4), fz = clamp((z + HALF) / RES, 0, N - 1e-4);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * V + i;
    const a = arr[k], b = arr[k + 1], c = arr[k + V], d = arr[k + V + 1];
    // Match the mesh: each quad is split along the b-c diagonal.
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  heightAt(x, z) { return this.sample(this.h, x, z); }
  baseAt(x, z) { return this.sample(this.base, x, z); }
  slopeAt(x, z) {
    const e = RES;
    const gx = (this.baseAt(x + e, z) - this.baseAt(x - e, z)) / (2 * e), gz = (this.baseAt(x, z + e) - this.baseAt(x, z - e)) / (2 * e);
    return Math.hypot(gx, gz);
  }
  isWater(x, z) { return this.baseAt(x, z) < WATER + 0.25; }

  /** March a ray to the ground (or water). Returns the hit point or null. */
  raycast(o, d, out) {
    let t = 0;
    const top = 140;
    if (o.y > top) { if (d.y >= 0) return null; t = (top - o.y) / d.y; }
    let px = 0, py = 0, pz = 0, prevT = t;
    for (let i = 0; i < 700; i++) {
      px = o.x + d.x * t; py = o.y + d.y * t; pz = o.z + d.z * t;
      const h = this.inside(px, pz) ? Math.max(this.heightAt(px, pz), WATER) : FLOOR;
      const gap = py - h;
      if (gap <= 0) {
        let a = prevT, b = t;
        for (let k = 0; k < 12; k++) {
          const m = (a + b) / 2, y = o.y + d.y * m;
          const x = o.x + d.x * m, z = o.z + d.z * m;
          const hh = this.inside(x, z) ? Math.max(this.heightAt(x, z), WATER) : FLOOR;
          if (y - hh <= 0) b = m; else a = m;
        }
        out.x = o.x + d.x * b; out.y = o.y + d.y * b; out.z = o.z + d.z * b;
        return out;
      }
      prevT = t;
      t += Math.max(1.2, gap * 0.45);
      if (t > 9000) return null;
    }
    return null;
  }

  /** Raise, lower, level or soften the natural ground under a round brush. */
  sculpt(x, z, radius, mode, strength, target = 0) {
    const i0 = Math.max(0, Math.floor((x - radius + HALF) / RES)), i1 = Math.min(N, Math.ceil((x + radius + HALF) / RES));
    const j0 = Math.max(0, Math.floor((z - radius + HALF) / RES)), j1 = Math.min(N, Math.ceil((z + radius + HALF) / RES));
    const b = this.base;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = i * RES - HALF - x, dz = j * RES - HALF - z, d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const w = smooth(1 - d / radius), k = j * V + i;
      if (mode === 'raise') b[k] += strength * w;
      else if (mode === 'lower') b[k] -= strength * w;
      else if (mode === 'level') b[k] = lerp(b[k], target, clamp(w * strength * 0.35));
      else if (mode === 'soften') {
        const l = b[j * V + Math.max(0, i - 1)], r = b[j * V + Math.min(N, i + 1)], u = b[Math.max(0, j - 1) * V + i], q = b[Math.min(N, j + 1) * V + i];
        b[k] = lerp(b[k], (l + r + u + q) / 4, clamp(w * strength * 0.5));
      }
      b[k] = clamp(b[k], -16, 120);
    }
    return [i0 * RES - HALF, j0 * RES - HALF, i1 * RES - HALF, j1 * RES - HALF];
  }
}

const hillsAway = (d, from, to) => smoothstep(from, to, d);

const GENERATORS = {
  valley(n, m) {
    return (x, z) => {
      const cx = 150 * Math.sin(z / 390 + 0.6) + 70 * Math.sin(z / 170 + 2.1) - 40;
      const w = 46 + 16 * Math.sin(z / 260 + 1);
      const d = Math.abs(x - cx);
      const plain = 6.5 + n.fbm(x / 420, z / 420, 3) * 5 + smoothstep(120, 520, d) * 5;
      const hill = hillsAway(d + n.get(x / 260, z / 260) * 150, 640, 1040);
      let h = plain + hill * (24 + 46 * m.ridge(x / 420, z / 420, 4)) * (z > 480 ? 1 - smoothstep(480, 640, z) * 0.75 : 1);
      const bed = -8.5;
      return lerp(bed, h, smoothstep(w, w + 46, d));
    };
  },
  bay(n, m) {
    return (x, z) => {
      const shore = -300 + 190 * Math.sin(x / 460 + 1.1) + 60 * Math.sin(x / 170) + n.get(x / 140, 3) * 40;
      const head = Math.exp(-(((x + 420) / 170) ** 2)) * 300;
      const d = z - (shore - head);
      let h = 5 + n.fbm(x / 380, z / 380, 3) * 4.5 + smoothstep(100, 700, d) * 8;
      const hill = hillsAway(Math.abs(x) + n.get(x / 240, z / 240) * 160, 700, 1040);
      h += hill * (16 + 34 * m.ridge(x / 380, z / 380, 4)) * (z > 480 ? 1 - smoothstep(480, 640, z) * 0.7 : 1);
      h = lerp(-11, h, smoothstep(-36, 52, d));
      const isle = Math.hypot((x - 330) / 1.5, z + 760);
      return Math.max(h, lerp(13 + n.get(x / 60, z / 60) * 5, -14, smoothstep(40, 130, isle)));
    };
  },
  lakes(n, m) {
    const L = [[-430, -330, 210, 150], [330, -120, 170, 230], [-120, 270, 190, 95], [660, -640, 190, 170], [-800, 260, 130, 190]];
    return (x, z) => {
      let h = 6.5 + n.fbm(x / 340, z / 340, 4) * 6;
      const e = Math.max(Math.abs(x), Math.abs(z) * 0.98);
      const hill = hillsAway(e + n.get(x / 220, z / 220) * 170, 800, 1100);
      h += hill * (12 + 22 * m.ridge(x / 330, z / 330, 4)) * (z > 480 ? 0.3 : 1);
      for (const [lx, lz, rx, rz] of L) {
        const a = Math.hypot((x - lx) / rx, (z - lz) / rz) + n.get(x / 130, z / 130) * 0.2;
        h = lerp(-8, h, smoothstep(0.78, 1.12, a));
      }
      return h;
    };
  },
  heights(n, m) {
    return (x, z) => {
      const cz = -80 + 150 * Math.sin(x / 420 + 0.4) + 40 * Math.sin(x / 150);
      const d = Math.abs(z - cz);
      const raw = 7 + smoothstep(90, 760, d) * 44 + n.fbm(x / 360, z / 360, 4) * 13 + m.ridge(x / 500, z / 500, 3) * 9;
      // Terraces: push heights toward steps so there is buildable land between slopes.
      const st = 12, q = raw / st, fl = Math.floor(q), fr = q - fl;
      let h = (fl + smoothstep(0.5, 0.96, fr)) * st + 3;
      if (z > 470) h = lerp(h, 17 + n.fbm(x / 400, z / 400, 2) * 5, smoothstep(470, 620, z));
      return lerp(-10, h, smoothstep(38, 100, d));
    };
  },
};
