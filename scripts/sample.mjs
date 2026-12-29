// Lays out and grows the sample town, then writes assets/sample-city.json.
// node scripts/sample.mjs [months] [out]
import { writeFileSync } from 'node:fs';
import { Mayor } from './mayor.mjs';

const months = +process.argv[2] || 9, out = process.argv[3] || 'assets/sample-city.json';
const m = new Mayor({ map: 'valley', name: 'Aldermouth', sandbox: true }), c = m.c, T = c.terrain;
const G = c.gate, mix = (a, b, t) => a + (b - a) * t, built = [];
const line = (type, ...pts) => { for (let i = 1; i < pts.length; i++) m.road(type, [pts[i - 1], pts[i]]); };
const bend = (type, a, ctrl, b, o) => m.road(type, [a, b, ctrl], o);

// ---- The spine: avenue from the highway to a roundabout ------------------------------------
const R = 52, RX = -390, RZ = 262, ring = [[RX, RZ + R], [RX + R, RZ], [RX, RZ - R], [RX - R, RZ]];
line('avenue', [G.x, G.z], [RX, 440], [RX, 352], ring[0]);
for (let i = 0; i < 4; i++) { const a = ring[i], b = ring[(i + 1) % 4], k = 0.17; bend('oneway', a, [RX + (a[0] + b[0] - 2 * RX) * (1 - k / 2), RZ + (a[1] + b[1] - 2 * RZ) * (1 - k / 2)], b); }

// ---- The old town: a warped grid between the avenue and the river --------------------------
const bank = (z) => { let x = -300; while (x < 300 && T.baseAt(x, z) > 2.4) x += 4; return x; };
const quay = (z) => (bank(z - 60) + bank(z) + bank(z + 60)) / 3 - 34;
const rows = [440, 352, RZ, 172, 84, -4, -92], N = 4;
const P = (u, v) => { const z = rows[v], q = quay(z), t = u / N; return [mix(RX, q, t), z + (v === 2 ? 0 : Math.sin(t * 2.6) * 9 * (v - 2) * 0.4)]; };
line('boulevard', ring[1], P(1, 2), P(2, 2), P(3, 2), P(4, 2));
for (const v of [0, 1, 3, 4, 5, 6]) for (let u = 0; u < N; u++) m.road(v === 4 ? 'avenue' : 'street', [P(u, v), P(u + 1, v)]);
line('avenue', ring[2], P(0, 3), P(0, 4), P(0, 5), P(0, 6));
for (const u of [1, 2, 3]) for (let v = 0; v < 6; v++) if (!(u === 2 && v === 3)) m.road('street', [P(u, v), P(u, v + 1)]);
for (let v = 0; v < 6; v++) m.road('avenue', [P(4, v), P(4, v + 1)]);

// ---- Across the river -----------------------------------------------------------------------
const far = (z) => { let x = bank(z) + 20; while (x < 500 && T.baseAt(x, z) < 2.6) x += 4; return x + 34; };
const E = (i, v) => [far(rows[v]) + i * 92, rows[v] + i * 5];
m.road('boulevard', [P(4, 2), E(0, 2)]); m.road('avenue', [P(4, 5), E(0, 5)]);
line('boulevard', E(0, 2), E(1, 2), E(2, 2)); line('avenue', E(2, 2), E(3, 2), E(4, 2));
for (let v = 1; v < 5; v++) m.road('avenue', [E(0, v), E(0, v + 1)]);
for (const v of [1, 3, 4, 5]) for (let i = 0; i < 4; i++) m.road('street', [E(i, v), E(i + 1, v)]);
for (const i of [1, 2, 3, 4]) for (let v = 1; v < 5; v++) m.road('street', [E(i, v), E(i, v + 1)]);

// ---- Western suburbs: crescents ----------------------------------------------------------------
const W = [-478, -566, -654];
line('street', ring[3], [W[0], RZ], [W[1], RZ - 6], [W[2], RZ - 20]);
line('street', P(0, 4), [W[0], 84], [W[1], 92], [W[2], 112]);
line('street', P(0, 6), [W[0], -92], [W[1], -84], [W[2], -60]);
line('street', [W[0], RZ], [W[0], 172], [W[0], 84], [W[0], -4], [W[0], -92]);
bend('lane', [W[1], RZ - 6], [W[1] - 34, 170], [W[1], 92]); bend('lane', [W[1], 92], [W[1] + 26, 4], [W[1], -84]);
bend('lane', [W[2], RZ - 20], [W[2] - 70, 176], [W[2], 112]); bend('lane', [W[2], 112], [W[2] - 80, 26], [W[2], -60]);
line('street', P(0, 1), [W[0], 352]); m.road('street', [[W[0], 352], [W[0], RZ]]);

// ---- North: river lanes ----------------------------------------------------------------------------
const NP = (u, k) => { const z = -92 - k * 90, q = quay(z); return [mix(RX, q, u / 3), z]; };
line('avenue', P(0, 6), NP(0, 1), NP(0, 2)); line('street', P(4, 6), NP(3, 1), NP(3, 2));
for (const k of [1, 2]) for (let u = 0; u < 3; u++) m.road('street', [NP(u, k), NP(u + 1, k)]);
for (const u of [1, 2]) m.road('street', [NP(u, 1), NP(u, 2)]);
bend('lane', NP(0, 2), [-420, -350], [-330, -390]); bend('lane', [-330, -390], [-230, -420], NP(3, 2));
bend('lane', NP(0, 1), [-470, -200], [-540, -230]); bend('lane', [-540, -230], [-600, -170], [W[1], -84]);

// ---- Works and industry by the highway -------------------------------------------------------------
line('avenue', [RX, 440], [W[0], 440], [W[1], 440], [W[2], 440]);
line('street', [W[0], 440], [W[0], 526], [W[1], 526], [W[2], 526], [W[2], 440]); m.road('street', [[W[1], 440], [W[1], 526]]);
line('street', [W[2], 440], [W[2], 352], [W[1], 352], [W[1], 440]);
console.log('roads', [...c.net.segs.values()].filter((s) => !s.fixed).length, m.fails); m.fails.length = 0;

// ---- Services ----------------------------------------------------------------------------------------
const put = (k, x, z, r) => { const b = m.putNear(k, x, z, r); if (b) built.push(k); return b; };
put('plaza', RX, RZ + 24, 30);
put('pump', quay(-272) + 30, -272, 120); put('pump', quay(-272) + 20, -200, 120); put('pump', far(-60) - 30, -92, 120); put('pump', far(-60) - 30, -30, 120); put('pump', far(60) - 30, 60, 120); put('pump', far(330) - 30, 330, 140); put('pump', quay(-330) + 20, -330, 140); put('pump', quay(-380) + 20, -400, 160); put('treatment', quay(440) + 30, 480, 200); put('treatment', E(0, 1)[0] - 20, 420, 200);
put('solar', -720, 400); put('solar', -720, 500); put('solar', -800, 330); put('incinerator', W[2] + 40, 484); put('landfill', W[2] - 60, 470); put('recycler', W[0] + 40, 400); put('recycler', E(4, 5)[0], 20, 260); put('incinerator', E(4, 1)[0] + 40, 380, 260);
for (const [x, z] of [[-740, 40], [-748, 110], [-744, -20], [-640, -160], [-480, -280]]) put('windmill', x, z, 80);
put('townhall', P(2, 3)[0], P(2, 3)[1] + 24, 60); put('garden', P(2, 4)[0] + 34, P(2, 4)[1] + 40, 60); put('plaza', P(2, 3)[0] + 50, P(2, 3)[1] + 20, 40); put('library', P(2, 4)[0] - 44, P(2, 4)[1] + 26, 50);
put('hospital', P(1, 5)[0], P(1, 5)[1] + 40); put('firestation', P(1, 1)[0], P(1, 1)[1] + 30); put('precinct', P(3, 1)[0], P(3, 1)[1] + 40); put('university', E(3, 4)[0], E(3, 4)[1] + 40); put('college', W[0] - 40, 20);
for (const [x, z] of [[W[1] + 40, 130], [NP(1, 1)[0], -150], [E(1, 3)[0] + 40, 140], [P(1, 0)[0] + 40, 410]]) put('school', x, z);
for (const [x, z] of [[W[1], -40], [E(2, 3)[0], 200], [NP(2, 1)[0], -220]]) { put('clinic', x, z); put('firehouse', x + 40, z + 20); put('police', x + 60, z - 20); }
for (const [x, z] of [[W[0] - 30, 150], [W[1] - 20, 200], [W[1] + 30, -30], [NP(1, 2)[0], -300], [E(1, 4)[0], 60], [P(1, 0)[0], 400], [E(3, 2)[0], 280]]) put('playground', x, z);
for (const [x, z] of [[W[2] - 20, 60], [P(3, 5)[0], 20], [NP(2, 2)[0], -300], [E(2, 5)[0], 20], [P(3, 0)[0], 420], [W[0] + 30, 210], [P(1, 3)[0] + 40, 190]]) put('green', x, z);
put('courts', W[2] - 40, 180); put('courts', E(1, 5)[0] + 30, 20); put('stadium', E(3, 1)[0] + 30, 400, 240); put('wheel', E(0, 3)[0] - 10, 130, 160); put('depot', W[0] - 20, 400);
for (const [x, z] of [P(1, 2), P(3, 2), E(2, 2), P(2, 5), W && [W[0], 90]]) put('metro', x + 20, z + 24, 80);
console.log('services', built.length, m.fails); m.fails.length = 0;

// ---- Zones ----------------------------------------------------------------------------------------------
const heart = [P(2, 2)[0], RZ + 10], eastX = far(RZ) - 60;
for (const q of c.cells.cells.values()) {
  const d = Math.hypot((q.x - heart[0]) * 0.8, q.z - heart[1]), onMain = Math.abs(q.z - RZ) < 44, s = c.net.segs.get(q.seg);
  let z;
  if (q.x < -430 && q.z > 330) z = 5; else if (q.x < RX - 30) z = Math.abs(q.z - 92) < 40 && q.x > -520 ? 3 : 1;
  else if (q.z < -140) z = q.z > -200 && Math.abs(q.x + 250) < 70 ? 3 : 1;
  else if (q.x > eastX) z = q.x > eastX + 400 ? 1 : onMain ? 4 : q.z < 60 ? 2 : q.x > eastX + 260 ? 1 : 2;
  else if (d < 95) z = onMain ? 4 : 6; else if (d < 150) z = q.z > RZ ? 6 : q.x > heart[0] ? 4 : 2; else z = s?.type === 'avenue' && (q.col % 9) < 3 ? 3 : q.z > 380 && q.x < -300 ? 6 : 2;
  q.zone = z;
}
c.cells.version++;

// ---- Buses and the metro --------------------------------------------------------------------------------
const L = c.transit, route = (mode, pts) => { const st = pts.map(([x, z]) => L.stopAt(x, z)).filter(Boolean); const l = L.addLine(mode, st); if (!l) console.log('no line', mode, st.length); };
if (process.env.LINES !== '0') {
  route('bus', [P(0, 1), P(2, 2), P(4, 2), E(1, 2), E(2, 3), E(1, 4), E(0, 3)].map(([x, z]) => [x + 26, z + 8]));
  route('bus', [[W[2] + 30, 104], [W[0] + 40, 86], P(1, 4), P(3, 4), P(3, 5), P(1, 5), [W[0] + 30, -92]].map(([x, z]) => [x + 22, z + 6]));
  route('bus', [[RX, 400], [RX, 130], NP(0, 1), NP(1, 1), NP(2, 1), P(4, 5), P(4, 3)].map(([x, z]) => [x + 8, z + 24]));
  const ms = [...c.buildings.values()].filter((b) => b.key === 'metro').sort((a, b) => a.x - b.x); console.log('stations', ms.length); if (ms.length > 1) { const l = L.addLine('metro', ms.map((b) => L.stopAt(b.x, b.z) || b)); if (!l) console.log('no metro'); }
}
for (const o of ['meters', 'recycle', 'alarms', 'insulation', 'watch', 'greenroofs']) c.ordinances[o] = true;
const t0 = Date.now(); m.run(20);
for (let i = 0; i < months * 2; i++) { m.run(120); if (i % 4 === 3) console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', m.status()); }
c.sandbox = false; c.tier = 6; c.money = 180000; c.goal = 99;
const d = JSON.stringify(c.save()); writeFileSync(out, d); console.log('saved', out, (d.length / 1024).toFixed(0) + ' KB');
