// Module catalog and fitting. Chassis mounts live on BODIES; a unit's fitted
// modules are built here and stored on `u.body.defs`. Stock fits must match the
// modules each mech carried before items existed, so seeded battles stay identical.

const ITEMS = {
  // Core (every mech gets these free; salvaged ones are scrap).
  reactor:   { name: 'Reactor', role: 'reactor', size: 'core', hp: 0.2, power: 0, price: 0, shop: true, stock: true },
  sensor:    { name: 'Sensors', role: 'sensor', size: 'core', hp: 0.12, power: 0, price: 0, shop: true, stock: true },
  sink:      { name: 'Heat sink', role: 'sink', size: 'core', hp: 0.12, power: 0, price: 0, shop: true, stock: true },
  actuator:  { name: 'Actuator', role: 'actuator', size: 'core', hp: 0.12, power: 0, price: 0, shop: true, stock: true },

  // Guns. Combat numbers match the chassis they used to live on (UNIT_TYPES).
  hareMg:        { name: 'Light machine gun', role: 'weapon', kind: 'mg', size: 'S', hp: 0.12, heat: 24, damage: 7, reload: 0.35, range: 170, projectileSpeed: 650, power: 0, price: 250, shop: true, stock: true },
  raiderMg:      { name: 'Raider machine gun', role: 'weapon', kind: 'mg', size: 'S', hp: 0.12, heat: 22, damage: 6, reload: 0.55, range: 160, projectileSpeed: 600, power: 0, price: 200, shop: false, stock: true },
  bulwarkCannon: { name: 'Autocannon', role: 'weapon', kind: 'cannon', size: 'M', hp: 0.12, heat: 46, damage: 16, reload: 0.8, range: 140, projectileSpeed: 480, power: 0, price: 400, shop: true, stock: true },
  bruteCannon:   { name: 'Brute autocannon', role: 'weapon', kind: 'cannon', size: 'M', hp: 0.12, heat: 46, damage: 15, reload: 0.9, range: 150, projectileSpeed: 460, power: 0, price: 360, shop: false, stock: true },
  lancerLaser:   { name: 'Particle lance', role: 'weapon', kind: 'laser', size: 'M', hp: 0.12, heat: 55, damage: 34, reload: 2.2, range: 330, power: 0, price: 500, shop: true, stock: true },
  mortarTube:    { name: 'Mortar tube', role: 'weapon', kind: 'mortar', size: 'M', hp: 0.12, heat: 65, damage: 26, reload: 3.2, range: 400, projectileSpeed: 260, splash: 55, power: 0, price: 450, shop: true, stock: true },
  lightLaser:    { name: 'Light laser', role: 'weapon', kind: 'laser', size: 'S', hp: 0.1, heat: 28, damage: 8, reload: 0.7, range: 220, power: 1, price: 300, shop: true, stock: false },

  // Gear.
  designator: { name: 'Designator', role: 'designator', size: 'M', hp: 0.08, power: 0, price: 200, shop: true, stock: true },
  flare:      { name: 'Flares', role: 'cm', kind: 'flare', ammo: 6, size: 'M', hp: 0.06, capacity: 0.2, power: 0, price: 150, shop: true, stock: true },
  chaff:      { name: 'Chaff', role: 'cm', kind: 'chaff', ammo: 4, size: 'M', hp: 0.06, capacity: 0.2, power: 0, price: 150, shop: true, stock: true },
  smoke:      { name: 'Smoke', role: 'cm', kind: 'smoke', ammo: 2, size: 'M', hp: 0.06, capacity: 0.2, power: 0, price: 150, shop: true, stock: true },
  reconBay:   { name: 'Recon bay', role: 'droneBay', kind: 'recon', ammo: 2, size: 'M', hp: 0.08, capacity: 0.2, power: 0, price: 250, shop: true, stock: true },
  picketBay:  { name: 'Picket bay', role: 'droneBay', kind: 'picket', ammo: 2, size: 'M', hp: 0.08, capacity: 0.2, power: 0, price: 180, shop: true, stock: false },
  decoyBay:   { name: 'Decoy bay', role: 'droneBay', kind: 'decoy', ammo: 2, size: 'M', hp: 0.08, capacity: 0.2, power: 0, price: 200, shop: true, stock: false },
  spotterBay: { name: 'Spotter bay', role: 'droneBay', kind: 'spotter', ammo: 2, size: 'M', hp: 0.08, capacity: 0.2, power: 0, price: 500, shop: false, rare: true, stock: false },
  relayBay:   { name: 'Relay bay', role: 'droneBay', kind: 'relay', ammo: 2, size: 'M', hp: 0.08, capacity: 0.2, power: 1, price: 600, shop: false, rare: true, stock: false },
  loiterBay:  { name: 'Loiter bay', role: 'droneBay', kind: 'loiter', ammo: 2, size: 'M', hp: 0.08, capacity: 0.2, power: 1, price: 600, shop: false, rare: true, stock: false },
  strikeBay:  { name: 'Strike bay', role: 'droneBay', kind: 'strike', ammo: 2, size: 'M', hp: 0.08, capacity: 0.2, power: 1, price: 700, shop: false, rare: true, stock: false },
  pd:         { name: 'Point defense', role: 'pd', ammo: 30, size: 'M', hp: 0.08, capacity: 0.4, power: 0, price: 300, shop: false, stock: true },
  laserPod:   { name: 'Laser rocket pod', role: 'launcher', munition: 'laserRocket', ammo: 12, salvo: 4, reload: 9, heat: 30, cookoff: 2, size: 'M', hp: 0.12, power: 0, price: 400, shop: true, stock: true },
  hePod:      { name: 'HE rocket pod', role: 'launcher', munition: 'rocket', ammo: 8, salvo: 2, reload: 8, heat: 28, cookoff: 2, size: 'M', hp: 0.12, power: 1, price: 350, shop: true, stock: false },
  tankCannon: { name: 'Tank cannon', role: 'weapon', kind: 'cannon', size: 'M', hp: 0.12, heat: 46, damage: 14, reload: 1.3, range: 180, projectileSpeed: 460, power: 0, price: 300, shop: false, stock: false },
  turretMg:   { name: 'Turret machine gun', role: 'weapon', kind: 'mg', size: 'S', hp: 0.12, heat: 22, damage: 12, reload: 1, range: 340, projectileSpeed: 520, power: 0, price: 220, shop: false, stock: false },
  bunkerCannon: { name: 'Bunker cannon', role: 'weapon', kind: 'cannon', size: 'M', hp: 0.12, heat: 50, damage: 20, reload: 1.5, range: 350, projectileSpeed: 420, power: 0, price: 500, shop: false, stock: false },

  // Salvage-only cores. `rare` modules rank first in salvage and can be built from scrap.
  reactorHeavy: { name: 'Heavy reactor', role: 'reactor', size: 'core', hp: 0.24, power: 0, supply: 2, heat: 2.4, price: 800, shop: false, rare: true, stock: false },
  sensorSuite:  { name: 'Sensor suite', role: 'sensor', size: 'core', hp: 0.12, sensors: ['optics', 'ir', 'radar', 'esm'], sight: 1.1, price: 700, shop: false, rare: true, stock: false },
  sensorLight:  { name: 'Light sensors', role: 'sensor', size: 'core', hp: 0.1, sensors: ['optics'], sight: 0.9, price: 200, shop: true, stock: false },
  sinkDeep:     { name: 'Deep sink', role: 'sink', size: 'core', hp: 0.12, leak: 1, price: 600, shop: false, rare: true, stock: false },
  actuatorFast: { name: 'Tuned actuators', role: 'actuator', size: 'core', hp: 0.12, speed: 1.1, price: 600, shop: false, rare: true, stock: false },

  // Jump packs. Not stock: fitted in the hangar. Fuel is per battle.
  jetLight: { name: 'Light jump pack', role: 'jet', size: 'M', hp: 0.08, power: 1, price: 280, shop: true, stock: false, thrust: 90, fuel: 7 },
  jetMid:   { name: 'Jump pack', role: 'jet', size: 'M', hp: 0.09, power: 1, price: 360, shop: true, stock: false, thrust: 120, fuel: 8 },
  jetHeavy: { name: 'Heavy jump pack', role: 'jet', size: 'M', hp: 0.1, power: 2, price: 480, shop: true, stock: false, thrust: 160, fuel: 9 },
  jetDrop:  { name: 'Drop pack', role: 'jet', size: 'M', hp: 0.1, power: 2, price: 520, shop: true, stock: false, thrust: 140, fuel: 12 },
};

const SIZE_RANK = { core: 0, S: 1, M: 2 };
const bayKindOk = (item, mount) => !mount?.kinds || !!(item?.kind && mount.kinds.includes(item.kind));

const stockFit = type => Object.fromEntries(Object.entries(BODIES[type].mounts).filter(([, m]) => m.stock).map(([id, m]) => [id, m.stock]));

// Module definitions for a fit. Empty optional mounts are omitted. Stock when `fit` is missing.
function modulesFromFit(type, fit) {
  const mounts = BODIES[type].mounts, chosen = fit ?? stockFit(type), out = {};
  for (const [id, mount] of Object.entries(mounts)) {
    const itemId = chosen[id];
    if (!itemId) continue;
    const item = ITEMS[itemId];
    if (!item) continue;
    out[id] = { ...item, part: mount.part, ...(mount.muzzle != null && { muzzle: mount.muzzle }), item: itemId };
  }
  return out;
}

const modulesOf = u => u.body?.defs ?? BODIES[u.type]?.modules;
const moduleOf = (u, id) => modulesOf(u)?.[id];

// Upgrade multipliers live on `u.stats`; gun rows keep the un-upgraded numbers.
const gunScale = (u, key) => {
  if (statsOf(u)?.gunMul) return statsOf(u).gunMul[key];
  const base = UNIT_TYPES[u.type]?.[key], now = statsOf(u)?.[key];
  return base > 0 && now > 0 ? now / base : 1;
};
function gunSpec(u, id) {
  const g = moduleOf(u, id), s = statsOf(u);
  if (!g || g.role !== 'weapon') return s;
  return {
    weapon: g.kind ?? s.weapon,
    damage: (g.damage ?? s.damage) * gunScale(u, 'damage'),
    reload: g.reload ?? s.reload,
    range: (g.range ?? s.range) * gunScale(u, 'range'),
    projectileSpeed: g.projectileSpeed ?? s.projectileSpeed ?? 0,
    splash: g.splash ?? 0,
    heat: g.heat,
  };
}
function weaponGroups(u) {
  if (!u.body) return [];
  const groups = [], at = {};
  for (const id of Object.keys(modulesOf(u)).filter(id => moduleOf(u, id).role === 'weapon')) {
    const key = moduleOf(u, id).item || id;
    if (at[key] == null) { at[key] = groups.length; groups.push({ key, ids: [], spec: gunSpec(u, id) }); }
    groups[at[key]].ids.push(id);
  }
  return groups;
}
const mixedGuns = u => weaponGroups(u).length > 1;
// One kind of gun that is not this chassis' own: the mech fights with its numbers.
function swappedGun(u) {
  const groups = weaponGroups(u);
  if (groups.length !== 1) return null;
  const own = Object.values(BODIES[u.type].mounts).some(m => m.accepts === 'weapon' && m.stock === groups[0].key);
  return own || !ITEMS[groups[0].key] ? null : groups[0].spec;
}
const gunKindOf = (u, part) => {
  const id = Object.keys(modulesOf(u) || {}).find(m => moduleOf(u, m)?.part === part && moduleOf(u, m).role === 'weapon');
  return id ? (moduleOf(u, id).kind || statsOf(u).weapon) : null;
};
const shotWeapon = (u, module) => module ? gunSpec(u, module).weapon : statsOf(u).weapon;
function engageRange(u) {
  if (!u.body) return statsOf(u).range || 0;
  let best = -1, range = 0;
  for (const g of weaponGroups(u)) {
    const dps = g.ids.length * g.spec.damage / g.spec.reload;
    if (dps > best) { best = dps; range = g.spec.range; }
  }
  return range || statsOf(u).range || 0;
}
function maxGunRange(u) {
  if (!u.body) return statsOf(u).range || 0;
  return Math.max(0, ...weaponGroups(u).map(g => g.spec.range), 0);
}

// Stock module tables, so content checks and anything that still names BODIES.modules
// see the same shape as before items existed.
function refreshBodyModules() {
  for (const type of Object.keys(BODIES)) BODIES[type].modules = modulesFromFit(type);
}
refreshBodyModules();
// Brute keeps its own cannons. Tests that strip Bulwark PD must also strip the brute's.
