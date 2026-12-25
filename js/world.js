// Crimson Archipelago: Houses, the Inner Empire, the Covenant, minor polities, worlds, jump lanes.
// Content is data. Combat still uses UNIT_TYPES; a faction's kit is the mix it fields.

const START_WORLD = 'ashfall';

const FACTIONS = {
  empire:     { id: 'empire', name: 'Inner Empire', kind: 'empire', home: 'lattice', kit: ['tank', 'turret', 'hawk', 'bunker'], brief: 'Coreward clerks still stamp the Archipelago as a march. They hire for relays, garrisons, and quiet roads.' },
  covenant:   { id: 'covenant', name: 'The Covenant', kind: 'covenant', home: 'ritefall', kit: ['raider', 'viper', 'nest', 'jammer'], brief: 'A techno-religious cult pushing in from the rim. Conversion raids, jamming, and drone nests.' },

  vesper:     { id: 'vesper', name: 'House Vesper', kind: 'house', home: 'nightwell', kit: ['raider', 'raider', 'viper'], brief: 'Dusk raids and silent work. They pay for jobs that leave no banner behind.' },
  kade:       { id: 'kade', name: 'House Kade', kind: 'house', home: 'anvilreach', kit: ['tank', 'tank', 'turret'], brief: 'Foundry House. Their columns are tanks, their gates are guns.' },
  orun:       { id: 'orun', name: 'House Orun', kind: 'house', home: 'tidemark', kit: ['relay', 'raider', 'hawk'], brief: 'River House. Sensors, fords, and the towers that watch them.' },
  sablewake:  { id: 'sablewake', name: 'House Sablewake', kind: 'house', home: 'duskcut', kit: ['raider', 'viper', 'jammer'], brief: 'Quiet kills. Heat-seekers and jammed channels.' },
  meridian:   { id: 'meridian', name: 'House Meridian', kind: 'house', home: 'chartgate', kit: ['relay', 'turret', 'hawk'], brief: 'Chart House. Relays first, then the turrets that keep them.' },
  brannoc:    { id: 'brannoc', name: 'House Brannoc', kind: 'house', home: 'ironvale', kit: ['brute', 'brute', 'tank'], brief: 'Heavy assault. Brutes walk where other Houses send paper.' },
  ilex:       { id: 'ilex', name: 'House Ilex', kind: 'house', home: 'magazine', kit: ['depot', 'barrel', 'turret'], brief: 'Magazine House. Fuel, dumps, and the guns that sit on them.' },
  quill:      { id: 'quill', name: 'House Quill', kind: 'house', home: 'ledgerbay', kit: ['tank', 'raider', 'hawk'], brief: 'Ledger House. High pay, mixed escorts, contracts written twice.' },
  hale:       { id: 'hale', name: 'House Hale', kind: 'house', home: 'wallhaven', kit: ['turret', 'bunker', 'tank'], brief: 'Garrison House. Walls, bunkers, and a slow advance.' },
  nacre:      { id: 'nacre', name: 'House Nacre', kind: 'house', home: 'pearlroad', kit: ['raider', 'tank', 'viper'], brief: 'Broker House. Mixed columns; cheaper petitions on their worlds.' },
  cinder:     { id: 'cinder', name: 'House Cinder', kind: 'house', home: 'ashcrown', kit: ['brute', 'barrel', 'tank'], brief: 'Ash worlds. Brutes and fuel that wants a spark.' },
  riven:      { id: 'riven', name: 'House Riven', kind: 'house', home: 'splitkeep', kit: ['raider', 'brute', 'turret'], brief: 'Split succession. Civil contracts, sometimes against their own colours.' },

  glasswater:{ id: 'glasswater', name: 'Glasswater Free Ports', kind: 'minor', home: 'tidemark', kit: ['raider', 'tank'], brief: 'Harbour syndics. They hire anyone who can keep a quay open.' },
  ash:        { id: 'ash', name: 'Ash Compact', kind: 'minor', home: 'ashcrown', kit: ['raider', 'barrel'], brief: 'Ash-flat towns. Thin purses, short jobs.' },
  redwake:    { id: 'redwake', name: 'Redwake Syndicates', kind: 'minor', home: 'redwake', kit: ['raider', 'viper'], brief: 'Reef syndicates. Fast boats of a kind: raiders and heat-seekers.' },
  survey:     { id: 'survey', name: 'Survey Communes', kind: 'minor', home: 'range', kit: ['relay', 'raider'], brief: 'Chart communes. They pay to keep a mast standing.' },
  pilgrim:    { id: 'pilgrim', name: 'Pilgrim Holds', kind: 'minor', home: 'hallow', kit: ['turret', 'raider'], brief: 'Holdfasts on the Covenant fringe. Guns pointed both ways.' },
  reef:       { id: 'reef', name: 'Reef Clans', kind: 'minor', home: 'redwake', kit: ['raider', 'brute'], brief: 'Clan boats and borrowed brutes.' },
  debt:       { id: 'debt', name: 'Debt Colonies', kind: 'minor', home: 'ledgerbay', kit: ['tank', 'turret'], brief: 'Company towns. They hire muscle when the ledger fails.' },
  unsworn:    { id: 'unsworn', name: 'The Unsworn', kind: 'minor', home: 'ashfall', kit: ['raider', 'raider'], brief: 'No House banner. Free lances start here.' },
};

const WORLDS = [
  { id: 'nightwell',  name: 'Nightwell',     holder: 'vesper',    x: 50, y: 34, conditions: { hour: 'dusk', air: 'mist' } },
  { id: 'anvilreach', name: 'Anvilreach',    holder: 'kade',      x: 26, y: 56, conditions: { hour: 'noon', air: 'smoke' } },
  { id: 'tidemark',   name: 'Tidemark',      holder: 'orun',      x: 32, y: 40, conditions: { hour: 'dawn', air: 'mist' } },
  { id: 'duskcut',    name: 'Duskcut',       holder: 'sablewake', x: 74, y: 30, conditions: { hour: 'dusk', air: 'dust' } },
  { id: 'chartgate',  name: 'Chartgate',     holder: 'meridian',  x: 14, y: 42, conditions: { hour: 'noon', air: 'mist' } },
  { id: 'ironvale',   name: 'Ironvale',      holder: 'brannoc',   x: 30, y: 18, conditions: { hour: 'noon', air: 'dust' } },
  { id: 'magazine',   name: 'Magazine',      holder: 'ilex',      x: 12, y: 26, conditions: { hour: 'dawn', air: 'smoke' } },
  { id: 'ledgerbay',  name: 'Ledgerbay',     holder: 'quill',     x: 50, y: 78, conditions: { hour: 'noon', air: 'mist' } },
  { id: 'wallhaven',  name: 'Wallhaven',     holder: 'hale',      x: 32, y: 74, conditions: { hour: 'dusk', air: 'smoke' } },
  { id: 'pearlroad',  name: 'Pearlroad',     holder: 'nacre',     x: 74, y: 66, conditions: { hour: 'dawn', air: 'dust' } },
  { id: 'ashcrown',   name: 'Ashcrown',      holder: 'cinder',    x: 50, y: 16, conditions: { hour: 'dusk', air: 'smoke' } },
  { id: 'splitkeep',  name: 'Splitkeep',     holder: 'riven',     x: 68, y: 12, conditions: { hour: 'noon', air: 'dust' } },
  { id: 'ashfall',    name: 'Ashfall',       holder: 'unsworn',   x: 50, y: 50, conditions: { hour: 'dawn', air: 'dust' } },
  { id: 'redwake',    name: 'Redwake',       holder: 'redwake',   x: 82, y: 48, conditions: { hour: 'dusk', air: 'mist' } },
  { id: 'hallow',     name: 'Hallow',        holder: 'pilgrim',   x: 68, y: 90, conditions: { hour: 'dawn', air: 'smoke' } },
  { id: 'range',      name: 'The Range',     holder: 'survey',    x: 8,  y: 60, conditions: { hour: 'noon', air: 'dust' } },
  { id: 'lattice',    name: 'Lattice March', holder: 'empire',    x: 12, y: 86, conditions: { hour: 'noon', air: 'mist' } },
  { id: 'ritefall',   name: 'Ritefall',      holder: 'covenant',  x: 88, y: 16, conditions: { hour: 'dusk', air: 'smoke' } },
];

// Undirected jump lanes. The graph is connected; Ashfall is the Outer Worlds start.
const LANES = [
  ['nightwell', 'tidemark'], ['tidemark', 'anvilreach'], ['anvilreach', 'wallhaven'],
  ['wallhaven', 'ledgerbay'], ['ledgerbay', 'pearlroad'], ['pearlroad', 'chartgate'],
  ['chartgate', 'magazine'], ['magazine', 'ironvale'], ['ironvale', 'ashcrown'],
  ['ashcrown', 'splitkeep'], ['splitkeep', 'duskcut'], ['duskcut', 'nightwell'],
  ['ashfall', 'nightwell'], ['ashfall', 'ashcrown'], ['ashfall', 'redwake'],
  ['redwake', 'duskcut'], ['redwake', 'pearlroad'],
  ['range', 'chartgate'], ['range', 'magazine'], ['range', 'lattice'],
  ['lattice', 'wallhaven'],
  ['hallow', 'ritefall'], ['hallow', 'wallhaven'], ['ritefall', 'duskcut'],
];

const worldById = id => WORLDS.find(w => w.id === id);
const adjacent = (a, b) => LANES.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
