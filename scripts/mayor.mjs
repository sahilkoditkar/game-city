// A scripted player. Used by the tests and to grow the sample city.
import { City } from '../js/sim/city.js';
import { SERVICES } from '../js/sim/catalog.js';

export class Mayor {
  constructor(opts) { this.c = City.create(opts); this.fails = []; this.dt = 0.1; }
  pt(x, z, elev) { return (!elev && this.c.net.snap(x, z, 11)) || { x, z }; }
  road(type, pts, opt = {}) {
    const [a, b, ctrl] = pts, c = this.c;
    const p = c.planRoad({ type, a: this.pt(...a), b: this.pt(...b), cx: ctrl?.[0], cz: ctrl?.[1], elevA: opt.a, elevB: opt.b });
    if (!p.ok) { this.fails.push(`${type} ${JSON.stringify(pts)}: ${p.err}`); return null; }
    return c.buildRoad(p);
  }
  put(key, x, z) {
    const p = this.c.planService(key, x, z);
    if (!p.ok) { this.fails.push(`${key} at ${x},${z}: ${p.err}`); return null; }
    return this.c.placeService(p);
  }
  /** Search outward for somewhere a building will fit. */
  putNear(key, x, z, r = 200) {
    let err = '';
    for (let d = 0; d <= r; d += 12) for (let a = 0; a < (d ? 12 : 1); a++) {
      const px = x + Math.cos(a * 0.5236) * d, pz = z + Math.sin(a * 0.5236) * d, p = this.c.planService(key, px, pz);
      if (p.ok && !p.demolish.length && (p.snapped || p.def.reach)) return this.c.placeService(p); err ||= p.err;
    }
    this.fails.push(`${key} near ${x},${z}: ${err}`); return null;
  }
  zone(z, x0, z0, x1, z1) {
    const ids = new Set(); let n = 0;
    for (let x = x0; x <= x1; x += 12) for (let y = z0; y <= z1; y += 12) this.c.cells.near(x, y, 9, (k) => { if (!k.bld && k.x >= x0 && k.x <= x1 && k.z >= z0 && k.z <= z1 && !ids.has(k.id)) { ids.add(k.id); k.zone = z; n++; } });
    this.c.cells.version++; return n;
  }
  run(sec) { for (let t = 0; t < sec; t += this.dt) this.c.step(this.dt); }
  status() {
    const c = this.c, iss = {}; let lv = [0, 0, 0, 0, 0, 0];
    for (const b of c.buildings.values()) { if (!b.def) lv[b.level]++; if (b.issue) for (let i = 0; i < 14; i++) if (b.issue & (1 << i)) iss[i] = (iss[i] || 0) + 1; }
    return `t=${(c.time / 240).toFixed(1)}mo pop=${c.pop} homes=${c.homes} jobs=${JSON.stringify(c.jobs)} $${Math.round(c.money)} net=${Math.round(c.ledger.net)} in=${Math.round(c.ledger.in)} out=${Math.round(c.ledger.out)} happy=${c.happy.toFixed(0)} dem=${Object.values(c.demand).map((v) => v.toFixed(0))} edu=${c.edu.toFixed(2)} une=${c.unemployment.toFixed(2)} flow=${c.traffic.flow.toFixed(2)} veh=${c.traffic.list.length} bld=${c.buildings.size} lv=${lv.slice(1)} iss=${JSON.stringify(iss)} tier=${c.tier} trash=${c.util.store | 0} pw=${c.util.powerUse.toFixed(1)}/${c.util.power} wt=${c.util.waterUse | 0}/${c.util.water} aband=${c.abandoned} gaveUp=${c.gaveUp || 0}`;
  }
}
export { SERVICES };
