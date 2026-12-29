// First steps for a new town, checked against the city itself.
const has = (c, f) => { for (const b of c.services()) if (f(b.def) && b.built >= 1 && b.comp) return true; return false; };
const zoned = (c, cat, n) => { let k = 0; for (const b of c.buildings.values()) if (!b.def && cat.includes(b.zone)) k += b.w; if (k >= n) return true; for (const q of c.cells.cells.values()) if (cat.includes(q.zone) && ++k >= n) return true; return false; };

export const GRANT = 1500;   // paid by the county for each goal met
export const GOALS = [
  { text: 'Build a street from the highway junction', help: 'The junction sits at the edge of the land. Join your first road to its loose end.', open: 'roads', at: (c) => [c.gate.x, c.gate.z], done: (c) => { const g = c.net.nearestNode(c.gate.x, c.gate.z, 14), k = g && c.compOf.get(g.id); let L = 0; for (const s of c.net.segs.values()) if (!s.fixed && c.compOf.get(s.a) === k) L += s.len; return L > 90; } },
  { text: 'Put up a wind turbine', help: 'It needs a road nearby. Buildings on connected roads share its power.', open: 'power', done: (c) => has(c, (d) => d.power) },
  { text: 'Supply fresh water', help: 'A river pump goes on the shoreline. A water tower works anywhere.', open: 'water', done: (c) => has(c, (d) => d.water) },
  { text: 'Give the sewage somewhere to go', help: 'Place an outfall on the shore, well away from your pump.', open: 'water', done: (c) => has(c, (d) => d.sewage) },
  { text: 'Zone some low homes', help: 'Paint along a quiet street. Families move in by themselves.', open: 'zones', zone: 1, done: (c) => zoned(c, [1, 2], 12) },
  { text: 'Zone industry for jobs', help: 'Keep it away from the homes: it is noisy and dirties the ground.', open: 'zones', zone: 5, done: (c) => zoned(c, [5, 6], 8) },
  { text: 'Zone a few local shops', help: 'Shops want customers, so put them between homes and work.', open: 'zones', zone: 3, done: (c) => zoned(c, [3, 4], 5) },
  { text: 'Open a landfill', help: 'Bins fill up. Lorries need a road route to every home.', open: 'waste', done: (c) => has(c, (d) => d.store) },
  { text: 'Protect the town: clinic and fire house', help: 'Their reach runs along the streets, shown while you place them.', open: 'health', done: (c) => has(c, (d) => d.cover === 'health') && has(c, (d) => d.cover === 'fire') },
  { text: 'Build a primary school and a park', help: 'Both raise land value, so homes improve.', open: 'education', done: (c) => has(c, (d) => d.cover === 'school') && has(c, (d) => d.park) },
];
