import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { City, ISSUE } from '../js/sim/city.js';
import { Mayor } from '../scripts/mayor.mjs';

/** A sandbox town with one street running north from the junction. */
function start(opts = {}) {
  const m = new Mayor({ map: 'valley', sandbox: true, ...opts }), { x: X, z: Z } = m.c.gate;
  m.road('street', [[X, Z], [X, Z - 180]]);
  return { m, c: m.c, X, Z };
}
const own = (c) => [...c.net.segs.values()].filter((s) => !s.fixed);

/** A small working town: two streets, power, water, sewage, homes and jobs. */
function hamlet(opts) {
  const t = start(opts), { m, c, X, Z } = t;
  m.road('street', [[X, Z - 90], [X - 180, Z - 90]]); m.road('street', [[X, Z - 180], [X - 180, Z - 180]]); m.road('street', [[X - 180, Z - 90], [X - 180, Z - 180]]);
  m.road('lane', [[X, Z - 180], [X + 330, Z - 180]]);
  m.putNear('windmill', X - 60, Z - 200); m.putNear('tower', X - 100, Z - 200); m.putNear('outfall', X + 420, Z - 180, 260);
  m.zone(1, X - 190, Z - 175, X - 20, Z - 95); m.zone(5, X + 20, Z - 176, X + 260, Z - 60);
  assert.deepEqual(m.fails, []);
  return t;
}

test('every map gives a buildable start', () => {
  for (const map of ['valley', 'bay', 'lakes', 'heights']) {
    const { m, c } = start({ map });
    assert.deepEqual(m.fails, [], map);
    assert.ok(c.gate && own(c).length >= 1, map);
    assert.ok(c.cells.cells.size > 40, `${map} has lots along the street`);
  }
});

test('crossing roads split into a junction', () => {
  const { m, c, X, Z } = start(), before = own(c).length;
  m.road('street', [[X - 80, Z - 50], [X + 80, Z - 50]]);
  const n = c.net.nearestNode(X, Z - 50, 4);
  assert.ok(n, 'a node where the streets cross'); assert.equal(n.segs.length, 4); assert.ok(own(c).length >= before + 3);
});

test('a raised road passes over without joining', () => {
  const { m, c, X, Z } = start();
  m.road('street', [[X - 120, Z - 100], [X + 120, Z - 100]], { a: 12, b: 12 });
  assert.deepEqual(m.fails, []);
  assert.equal(c.net.nearestNode(X, Z - 100, 4)?.segs.length === 4, false);
});

test('roads cross the river on a bridge', () => {
  const { m, c } = start(), p = c.planRoad({ type: 'street', a: { x: 0, z: 200 }, b: { x: 240, z: 200 } });
  assert.ok(p.ok, p.err); assert.ok(p.bridge > 60); assert.ok(Math.min(...p.pts.map((q) => q[1])) > 0, 'the deck stays above water');
});

test('bad roads are refused with a reason', () => {
  const { c, X, Z } = start(), at = (x, z) => c.net.snap(x, z, 11) || { x, z };
  const tight = c.planRoad({ type: 'street', a: at(X, Z), b: at(X + 12, Z - 160) });
  assert.equal(tight.ok, false); assert.ok(tight.err);
  const poor = City.create({ map: 'valley' }); poor.money = 10;
  assert.equal(poor.planRoad({ type: 'street', a: poor.net.snap(X, Z, 11), b: { x: X, z: Z - 200 } }).err, 'Not enough money');
});

test('homes and jobs grow once a town is served', () => {
  const { m, c } = hamlet(); m.run(240);
  assert.ok(c.pop > 40, `population ${c.pop}`); assert.ok(c.jobs.I > 10, `industry ${c.jobs.I}`);
  assert.ok(c.ledger.in > 0); assert.ok(c.happy > 40, `happiness ${c.happy}`);
  for (const b of c.buildings.values()) assert.ok(c.net.segs.has(b.seg), 'every building faces a road');
});

test('nothing grows without zones, and power cuts are reported', () => {
  const { m, c, X, Z } = start(); m.run(60); assert.equal(c.buildings.size, 0);
  m.zone(1, X - 60, Z - 160, X - 8, Z - 40); m.run(90); assert.ok(c.buildings.size > 0);
  assert.ok([...c.buildings.values()].some((b) => b.issue & ISSUE.power.bit), 'dark homes complain');
});

test('removing a road clears its lots', () => {
  const { m, c } = hamlet(); m.run(90);
  const s = own(c).find((q) => [...c.buildings.values()].some((b) => b.seg === q.id && !b.def)), n = c.buildings.size;
  c.removeRoad(s.id); m.run(1);
  assert.ok(!c.net.segs.has(s.id)); assert.ok(c.buildings.size <= n);
  for (const b of c.buildings.values()) assert.notEqual(b.seg, s.id);
});

test('money: roads and services cost, taxes pay', () => {
  const m = new Mayor({ map: 'valley' }), c = m.c, { x: X, z: Z } = c.gate, before = c.money;
  m.road('street', [[X, Z], [X, Z - 100]]); assert.ok(before - c.money >= 850 && before - c.money <= 1000, `${before - c.money}`);
  const mid = c.money; assert.ok(m.putNear('windmill', X + 20, Z - 60)); assert.equal(mid - c.money, 4200);
  assert.equal(c.unlocked(1), false); assert.equal(c.planService('coal', X, Z - 60).ok, false);
});

test('buses run a line and carry on after loading', () => {
  const { m, c, X, Z } = hamlet(); assert.ok(m.putNear('depot', X - 100, Z - 60)); m.run(30);
  const stops = [[X - 6, Z - 40], [X - 90, Z - 96], [X - 90, Z - 174]].map(([x, z]) => c.transit.stopAt(x, z)); assert.ok(stops.every(Boolean));
  c.transit.addLine('bus', stops); m.run(40); assert.ok(c.transit.lines[0].buses.length > 0);
  const d = City.load(JSON.parse(JSON.stringify(c.save()))); for (let i = 0; i < 300; i++) d.step(0.1);
  assert.equal(d.transit.lines.length, 1); assert.ok(d.transit.lines[0].buses.length > 0);
});

test('a saved town comes back the same', () => {
  const { m, c, X, Z } = hamlet(); c.sculpt(X + 300, Z - 300, 50, 'raise', 3); m.run(120);
  const d = City.load(JSON.parse(JSON.stringify(c.save())));
  assert.equal(d.net.segs.size, c.net.segs.size); assert.equal(d.buildings.size, c.buildings.size); assert.equal(Math.round(d.money), Math.round(c.money));
  const zones = (k) => [...k.cells.cells.values()].filter((q) => q.zone).length; assert.equal(zones(d), zones(c));
  assert.ok(Math.abs(d.terrain.baseAt(X + 300, Z - 300) - c.terrain.baseAt(X + 300, Z - 300)) < 0.02);
  for (let i = 0; i < 100; i++) d.step(0.1); assert.ok(Math.abs(d.pop - c.pop) <= Math.max(6, c.pop * 0.1), `${c.pop} then ${d.pop}`);
});

test('the sample town loads and stays healthy', () => {
  const d = City.load(JSON.parse(readFileSync(new URL('../assets/sample-city.json', import.meta.url), 'utf8'))), p = d.pop;
  assert.ok(p > 5000); for (let i = 0; i < 1200; i++) d.step(0.1);
  assert.ok(d.pop > p * 0.9, `${p} then ${d.pop}`); assert.ok(d.ledger.net > 0); assert.ok(d.happy > 60);
});
