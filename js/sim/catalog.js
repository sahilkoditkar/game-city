// Everything the council can place, plus ordinances and growth milestones.
//
// w, d      footprint in 8 m cells (frontage, depth)
// cost      one-off price; upkeep is per month at a 100% budget
// cover     service type spread along the road network, `range` in metres of travel
// budget    which budget slider applies

export const SERVICES = {
  // Power -------------------------------------------------------------
  windmill:   { name: 'Wind turbine', cat: 'power', w: 2, d: 2, cost: 4200, upkeep: 95, power: 7, budget: 'power', unlock: 0, reach: 70, noise: 0.35, desc: 'Clean and small. Hums a little.' },
  coal:       { name: 'Coal power station', cat: 'power', w: 7, d: 6, cost: 21000, upkeep: 990, power: 60, pollute: 3.2, jobs: 40, budget: 'power', unlock: 1, noise: 1, desc: 'Lots of cheap power. Keep it well away from homes.' },
  solar:      { name: 'Solar field', cat: 'power', w: 8, d: 6, cost: 38000, upkeep: 540, power: 42, jobs: 6, budget: 'power', unlock: 3, reach: 60, desc: 'Silent and clean, but it needs room.' },
  reactor:    { name: 'Nuclear station', cat: 'power', w: 10, d: 8, cost: 190000, upkeep: 5280, power: 460, jobs: 160, budget: 'power', unlock: 6, noise: 0.6, desc: 'Enough for a large city from a single site.' },

  // Water --------------------------------------------------------------
  pump:       { name: 'River pump', cat: 'water', w: 2, d: 2, cost: 3400, upkeep: 110, water: 2600, budget: 'water', unlock: 0, shore: true, reach: 130, desc: 'Draws fresh water. Must stand on a shoreline, upstream of any outfall.' },
  tower:      { name: 'Water tower', cat: 'water', w: 2, d: 2, cost: 5200, upkeep: 145, water: 1100, budget: 'water', unlock: 0, reach: 40, desc: 'Works anywhere the ground is clean.' },
  outfall:    { name: 'Sewage outfall', cat: 'water', w: 2, d: 2, cost: 2600, upkeep: 95, sewage: 2600, fouls: 1, budget: 'water', unlock: 0, shore: true, reach: 130, desc: 'Tips waste straight into the water. Cheap, and it shows.' },
  treatment:  { name: 'Water treatment works', cat: 'water', w: 6, d: 5, cost: 32000, upkeep: 670, sewage: 9000, jobs: 18, fouls: 0.1, budget: 'water', unlock: 3, shore: true, reach: 130, pollute: 0.3, desc: 'Cleans sewage before returning it.' },

  // Waste ---------------------------------------------------------------
  landfill:   { name: 'Landfill', cat: 'waste', w: 7, d: 6, cost: 8500, upkeep: 420, store: 34000, trucks: 5, jobs: 8, pollute: 1.6, budget: 'waste', unlock: 0, noise: 0.5, desc: 'Sends out bin lorries. Fills up in time.' },
  recycler:   { name: 'Recycling centre', cat: 'waste', w: 5, d: 4, cost: 26000, upkeep: 670, store: 9000, burn: 900, trucks: 7, jobs: 25, budget: 'waste', unlock: 2, noise: 0.4, desc: 'Sorts and processes waste with little pollution.' },
  incinerator:{ name: 'Energy-from-waste plant', cat: 'waste', w: 6, d: 5, cost: 58000, upkeep: 1440, store: 16000, burn: 2600, power: 24, trucks: 10, jobs: 30, pollute: 1.1, budget: 'waste', unlock: 4, noise: 0.6, desc: 'Burns waste and feeds the grid.' },

  // Safety and care -------------------------------------------------------
  clinic:     { name: 'Clinic', cat: 'health', w: 3, d: 3, cost: 8000, upkeep: 420, cover: 'health', range: 620, capacity: 2600, jobs: 10, budget: 'health', unlock: 0, vehicles: 2, desc: 'Everyday care for a few neighbourhoods.' },
  hospital:   { name: 'General hospital', cat: 'health', w: 7, d: 5, cost: 46000, upkeep: 2160, cover: 'health', range: 1500, capacity: 16000, jobs: 120, budget: 'health', unlock: 3, vehicles: 5, noise: 0.5, desc: 'Covers a whole side of the city.' },
  firehouse:  { name: 'Fire house', cat: 'fire', w: 3, d: 3, cost: 7500, upkeep: 420, cover: 'fire', range: 700, jobs: 10, budget: 'fire', unlock: 0, vehicles: 2, desc: 'Two engines and a pole.' },
  firestation:{ name: 'Fire headquarters', cat: 'fire', w: 5, d: 4, cost: 34000, upkeep: 1410, cover: 'fire', range: 1500, jobs: 40, budget: 'fire', unlock: 3, vehicles: 5, desc: 'Reaches further and turns out faster.' },
  police:     { name: 'Police post', cat: 'police', w: 3, d: 3, cost: 7500, upkeep: 430, cover: 'police', range: 660, jobs: 12, budget: 'police', unlock: 1, vehicles: 2, desc: 'Local patrols. Discourages crime along its beat.' },
  precinct:   { name: 'Police headquarters', cat: 'police', w: 5, d: 5, cost: 36000, upkeep: 1540, cover: 'police', range: 1500, jobs: 60, budget: 'police', unlock: 4, vehicles: 5, desc: 'City-wide policing.' },

  // Learning -----------------------------------------------------------------
  school:     { name: 'Primary school', cat: 'education', w: 5, d: 4, cost: 9500, upkeep: 510, cover: 'school', range: 640, capacity: 420, jobs: 18, budget: 'education', unlock: 0, desc: 'Basic schooling. Lets homes reach level 2 and up.' },
  college:    { name: 'High school', cat: 'education', w: 6, d: 5, cost: 26000, upkeep: 1220, cover: 'college', range: 1050, capacity: 900, jobs: 45, budget: 'education', unlock: 2, desc: 'Prepares workers for skilled jobs.' },
  university: { name: 'University', cat: 'education', w: 9, d: 7, cost: 88000, upkeep: 3360, cover: 'university', range: 2200, capacity: 3200, jobs: 180, budget: 'education', unlock: 4, desc: 'Feeds the office district with graduates.' },
  library:    { name: 'Reading room', cat: 'education', w: 3, d: 3, cost: 14000, upkeep: 380, cover: 'school', range: 420, capacity: 160, park: 0.45, parkR: 200, jobs: 8, budget: 'education', unlock: 2, desc: 'A small library that also lifts its neighbourhood.' },

  // Parks and leisure -----------------------------------------------------------
  green:      { name: 'Pocket park', cat: 'parks', w: 2, d: 2, cost: 1200, upkeep: 40, park: 0.4, parkR: 130, budget: 'parks', unlock: 0, desc: 'Benches under trees.' },
  playground: { name: 'Playground', cat: 'parks', w: 2, d: 2, cost: 1800, upkeep: 60, park: 0.5, parkR: 150, budget: 'parks', unlock: 0, desc: 'Swings, slide, scraped knees.' },
  plaza:      { name: 'Fountain square', cat: 'parks', w: 3, d: 3, cost: 4600, upkeep: 130, park: 0.7, parkR: 190, budget: 'parks', unlock: 1, desc: 'Paving, a fountain and somewhere to sit. Shops like it.' },
  courts:     { name: 'Sports courts', cat: 'parks', w: 4, d: 3, cost: 5200, upkeep: 145, park: 0.75, parkR: 230, budget: 'parks', unlock: 1, noise: 0.2, desc: 'Two courts and a running track.' },
  garden:     { name: 'Botanic garden', cat: 'parks', w: 6, d: 5, cost: 21000, upkeep: 450, park: 1, parkR: 360, jobs: 8, budget: 'parks', unlock: 3, desc: 'Glasshouse, ponds and long borders.' },
  stadium:    { name: 'Stadium', cat: 'parks', w: 12, d: 9, cost: 145000, upkeep: 2400, park: 1.2, parkR: 620, jobs: 90, tourism: 900, budget: 'parks', unlock: 5, noise: 1.3, desc: 'Match days draw visitors, and their cars.' },
  wheel:      { name: 'Observation wheel', cat: 'parks', w: 5, d: 4, cost: 62000, upkeep: 830, park: 1.1, parkR: 420, jobs: 14, tourism: 600, budget: 'parks', unlock: 4, desc: 'The skyline from sixty metres up.' },
  townhall:   { name: 'Town hall', cat: 'parks', w: 5, d: 4, cost: 18000, upkeep: 350, park: 0.8, parkR: 340, jobs: 30, budget: 'parks', unlock: 2, unique: true, desc: 'One per city. Happiness rises slightly everywhere.', civic: 2 },

  // Transit --------------------------------------------------------------------------
  depot:      { name: 'Bus depot', cat: 'transit', w: 5, d: 4, cost: 12000, upkeep: 420, jobs: 20, buses: 14, budget: 'transit', unlock: 1, noise: 0.4, desc: 'Houses 14 buses. Draw routes with the line tool.' },
  metro:      { name: 'Metro station', cat: 'transit', w: 3, d: 2, cost: 24000, upkeep: 480, jobs: 8, station: true, budget: 'transit', unlock: 4, desc: 'Link two or more with a metro line. Trains run below ground.' },
};
for (const k in SERVICES) SERVICES[k].key = k;

export const BUDGETS = {
  roads: 'Roads', power: 'Power', water: 'Water and sewage', waste: 'Waste', health: 'Health', fire: 'Fire', police: 'Police', education: 'Education', parks: 'Parks', transit: 'Transit',
};

export const COVER = ['health', 'fire', 'police', 'school', 'college', 'university'];

export const ORDINANCES = {
  alarms:    { name: 'Smoke alarm scheme', unlock: 1, per: 0.16, flat: 60, desc: 'Fires start 45% less often.' },
  recycle:   { name: 'Kerbside recycling', unlock: 1, per: 0.26, flat: 90, desc: 'Households and shops throw away 25% less.' },
  meters:    { name: 'Water meters', unlock: 1, per: 0.13, flat: 60, desc: 'Water use falls by 20%. Mild grumbling.' },
  insulation:{ name: 'Insulation grants', unlock: 2, per: 0.32, flat: 120, desc: 'Power use falls by 18%.' },
  freefares: { name: 'Free transit', unlock: 2, per: 0.16, flat: 150, desc: 'No fare income, half as many again on board.' },
  nightfreight:{ name: 'Night freight only', unlock: 2, per: 0, flat: 180, desc: 'Lorries mostly run after dark. Shops earn 5% less.' },
  smallbiz:  { name: 'Small business relief', unlock: 2, per: 0.19, flat: 90, desc: 'Local shops grow more readily.' },
  greenroofs:{ name: 'Green roofs', unlock: 3, per: 0.38, flat: 220, desc: 'Less pollution and a small lift in land value.' },
  watch:     { name: 'Neighbourhood watch', unlock: 3, per: 0.14, flat: 120, desc: 'Crime falls by 20%.' },
  incubators:{ name: 'Start-up incubators', unlock: 4, per: 0.26, flat: 450, desc: 'Office demand rises.' },
};

/** Each tier opens when the population is reached. Index = unlock level. */
export const TIERS = [
  { pop: 0, name: 'Homestead', reward: 0 },
  { pop: 320, name: 'Hamlet', reward: 12000, news: 'Avenues, police, buses and coal power are now available.' },
  { pop: 1000, name: 'Village', reward: 20000, news: 'High school, town hall, recycling and highway building are open to you.' },
  { pop: 2400, name: 'Township', reward: 32000, news: 'Hospital, solar fields, boulevards and water treatment unlocked.' },
  { pop: 5000, name: 'Town', reward: 50000, news: 'Metro, university and energy-from-waste unlocked.' },
  { pop: 9500, name: 'Borough', reward: 80000, news: 'The council can now commission a stadium.' },
  { pop: 16000, name: 'City', reward: 130000, news: 'Nuclear power is available.' },
  { pop: 28000, name: 'Great city', reward: 220000, news: 'Every neighbour now knows the name.' },
  { pop: 45000, name: 'Metropolis', reward: 400000, news: 'There is nothing left to prove. Keep building.' },
];

export const ZONE_UNLOCK = [0, 0, 2, 0, 3, 0, 2];

/** What each kind of grown building offers per cell of footprint. */
export const GROW = {
  1: { w: [2, 3], d: [3, 4], homes: (a, l) => a * (1.0 + 0.18 * (l - 1)) },
  2: { w: [2, 4], d: [3, 4], homes: (a, l) => a * (5.5 + 2.6 * l) },
  3: { w: [2, 4], d: [2, 4], jobs: (a, l) => a * (0.95 + 0.2 * l) },
  4: { w: [3, 4], d: [3, 4], jobs: (a, l) => a * (3 + 1.5 * l) },
  5: { w: [3, 5], d: [3, 4], jobs: (a, l) => a * (1.25 + 0.3 * l) },
  6: { w: [2, 4], d: [3, 4], jobs: (a, l) => a * (4 + 2.2 * l) },
};
