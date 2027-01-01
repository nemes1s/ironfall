// Lance identity. Campaign keys mechs by chassis (`ROSTER`). Contract Run keys
// them by hangar instance id so types can repeat and the fielded set can be 1–4.

const LANCE_CAP = 4;
const RUN_STARTERS = ['hare', 'bulwark'];
let nextHangarId = 1;

const hangarMech = id => campaign.hangar?.find(m => m.id === id);
const mechType = key => hangarMech(key)?.type ?? key;
const unitKey = u => u?.lanceId ?? u?.type;
const runLance = () => mode === 'run' && Array.isArray(campaign?.hangar);

function lanceIds() {
  if (!runLance()) return ROSTER.slice();
  const ids = (campaign.deployed || []).filter(id => hangarMech(id));
  if (ids.length) return ids.slice(0, LANCE_CAP);
  return campaign.hangar.slice(0, LANCE_CAP).map(m => m.id);
}
const lanceSize = () => lanceIds().length;
const lanceTypes = () => lanceIds().map(mechType);
const hangarCap = () => SHIPS[campaign.ship?.hull]?.hangar ?? LANCE_CAP;

function floorDamage(type) {
  const floor = typeof shipFieldFloor === 'function' ? shipFieldFloor() : FIELD_FLOOR;
  const parts = {};
  for (const [id, p] of Object.entries(BODIES[type].parts)) {
    parts[id] = {
      share: floor, state: 'ok',
      armor: Object.fromEntries(['front', 'side', 'rear', 'top'].map(f => [f, Math.round((p.armor?.[f] ?? 0) * floor)])),
    };
  }
  return { parts, modules: {}, wrecked: false };
}

function makeHangarMech(type, { damaged = false, loadout, fitted, upgrades, damage } = {}) {
  return {
    id: 'm' + nextHangarId++,
    type,
    loadout: loadout ? { ...loadout } : stockFit(type),
    fitted: fitted ? { ...fitted } : {},
    upgrades: upgrades ? { ...upgrades } : {},
    damage: damage ?? (damaged ? floorDamage(type) : null),
    pilotId: null,
  };
}

function mapsFromHangar(hangar) {
  return {
    loadouts: Object.fromEntries(hangar.map(m => [m.id, m.loadout])),
    fitted: Object.fromEntries(hangar.map(m => [m.id, m.fitted])),
    upgrades: Object.fromEntries(hangar.map(m => [m.id, m.upgrades])),
    damage: Object.fromEntries(hangar.filter(m => m.damage).map(m => [m.id, m.damage])),
  };
}

function blankRunLance() {
  nextHangarId = 1;
  const hangar = RUN_STARTERS.map(type => makeHangarMech(type, { damaged: true }));
  return { hangar, deployed: hangar.map(m => m.id), ...mapsFromHangar(hangar) };
}

function syncHangarFromMaps() {
  if (!runLance()) return;
  for (const m of campaign.hangar) {
    if (campaign.loadouts?.[m.id]) m.loadout = campaign.loadouts[m.id];
    if (campaign.fitted?.[m.id]) m.fitted = campaign.fitted[m.id];
    if (campaign.upgrades?.[m.id]) m.upgrades = campaign.upgrades[m.id];
    m.damage = campaign.damage?.[m.id] ?? null;
  }
}

function applyHangarMaps() {
  if (!campaign.hangar) return;
  Object.assign(campaign, mapsFromHangar(campaign.hangar));
}

function migrateRunLance(c) {
  if (c.hangar?.length) {
    nextHangarId = Math.max(1, ...c.hangar.map(m => (parseInt(String(m.id).replace(/\D/g, ''), 10) || 0) + 1));
    for (const m of c.hangar) {
      m.loadout ??= c.loadouts?.[m.id] ?? stockFit(m.type);
      m.fitted ??= c.fitted?.[m.id] ?? {};
      m.upgrades ??= c.upgrades?.[m.id] ?? {};
      m.damage ??= c.damage?.[m.id] ?? null;
      m.pilotId ??= null;
    }
    c.deployed = (c.deployed || []).filter(id => c.hangar.some(m => m.id === id));
    if (!c.deployed.length) c.deployed = c.hangar.slice(0, LANCE_CAP).map(m => m.id);
    Object.assign(c, mapsFromHangar(c.hangar));
    return c;
  }
  nextHangarId = 1;
  c.hangar = ROSTER.filter(type => c.loadouts?.[type] || UNIT_TYPES[type]).map(type => makeHangarMech(type, {
    loadout: c.loadouts?.[type], fitted: c.fitted?.[type], upgrades: c.upgrades?.[type], damage: c.damage?.[type],
  }));
  if (!c.hangar.length) Object.assign(c, blankRunLance());
  else {
    c.deployed = c.hangar.slice(0, LANCE_CAP).map(m => m.id);
    Object.assign(c, mapsFromHangar(c.hangar));
  }
  return c;
}

function fightableHangar() {
  return (campaign.hangar || []).filter(m => !m.damage?.wrecked);
}

function dropDeployed(ids) {
  if (!runLance()) return;
  const gone = new Set(ids);
  campaign.hangar = campaign.hangar.filter(m => !gone.has(m.id));
  campaign.deployed = campaign.deployed.filter(id => !gone.has(id) && hangarMech(id));
  if (!campaign.deployed.length) campaign.deployed = campaign.hangar.slice(0, LANCE_CAP).map(m => m.id);
  applyHangarMaps();
}

function settleRunLance(won) {
  if (!runLance()) return false;
  syncHangarFromMaps();
  if (!won) {
    dropDeployed(campaign.deployed.slice());
  } else {
    // In this order: pilots while their mechs are still listed, then the losses, then what comes home into the free bays.
    settleCrewBattle();
    dropDeployed(lanceIds().filter(id => {
      const u = units.find(o => o.team === PLAYER && unitKey(o) === id);
      return !u || u.hp <= 0 && !torsoRecoverable(u);
    }));
    recoverSalvage();
    surfFieldRepair();
    syncHangarFromMaps();
  }
  return fightableHangar().length === 0;
}

function addHangarMech(type, opts = {}) {
  if (!runLance() || campaign.hangar.length >= hangarCap()) return null;
  const mech = makeHangarMech(type, opts);
  campaign.hangar.push(mech);
  campaign.loadouts[mech.id] = mech.loadout;
  campaign.fitted[mech.id] = mech.fitted;
  campaign.upgrades[mech.id] = mech.upgrades;
  if (mech.damage) campaign.damage[mech.id] = mech.damage;
  if (campaign.deployed.length < LANCE_CAP) campaign.deployed.push(mech.id);
  return mech;
}

const MECH_PRICE = { raider: 900, hare: 1400, bulwark: 1800, brute: 2000, mortar: 2100, lancer: 2200 };
const MARKET_MECHS = Object.keys(UNIT_TYPES).filter(t => UNIT_TYPES[t].kind === 'mech');
const mechPrice = type => MECH_PRICE[type] ?? Math.round((UNIT_TYPES[type]?.maxHp || 120) * 7);

function localMechPool() {
  const pool = new Set(['hare', 'bulwark', 'lancer', 'mortar', 'raider', 'brute']);
  for (const id of localPowers()) for (const t of FACTIONS[id].kit) if (MARKET_MECHS.includes(t)) pool.add(t);
  return [...pool];
}

function refreshMechStock() {
  if (mode !== 'run') return [];
  const rand = seededRandom(hashSeed(campaign.seed, campaign.world, campaign.hop, campaign.contractsWon, 'mechs'));
  const n = Math.floor(rand() * 3);
  const pool = localMechPool();
  const stock = [];
  for (let i = 0; i < n; i++) {
    const type = pool[Math.floor(rand() * pool.length)];
    const wear = 0.55 + rand() * 0.45;
    stock.push({ id: 's' + i, type, price: Math.round(mechPrice(type) * (0.7 + wear * 0.3)), condition: wear });
  }
  campaign.mechStock = stock;
  return stock;
}

function buyMarketMech(id) {
  const row = (campaign.mechStock || []).find(s => s.id === id);
  if (!row || campaign.credits < row.price || campaign.hangar.length >= hangarCap()) return false;
  campaign.credits -= row.price;
  const damage = row.condition < 0.99 ? floorDamage(row.type) : null;
  if (damage && row.condition > 0.5) {
    for (const p of Object.values(damage.parts)) p.share = row.condition;
  }
  addHangarMech(row.type, { damage, damaged: !!damage });
  campaign.mechStock = campaign.mechStock.filter(s => s.id !== id);
  saveCampaign();
  return true;
}

function sellHangarMech(id) {
  if (!runLance() || campaign.hangar.length <= 1) return 0;
  const mech = hangarMech(id);
  if (!mech) return 0;
  const refund = Math.floor(mechPrice(mech.type) / 2);
  campaign.hangar = campaign.hangar.filter(m => m.id !== id);
  campaign.deployed = campaign.deployed.filter(x => x !== id);
  if (!campaign.deployed.length) campaign.deployed = campaign.hangar.slice(0, LANCE_CAP).map(m => m.id);
  applyHangarMaps();
  campaign.credits += refund;
  saveCampaign();
  return refund;
}

function toggleDeploy(id) {
  if (!hangarMech(id)) return false;
  if (campaign.deployed.includes(id)) {
    if (campaign.deployed.length <= 1) return false;
    campaign.deployed = campaign.deployed.filter(x => x !== id);
  } else {
    if (campaign.deployed.length >= LANCE_CAP) return false;
    campaign.deployed.push(id);
  }
  saveCampaign();
  return true;
}

function torsoRecoverable(u) {
  const torso = u.body?.parts?.torso;
  return !!(torso && torso.hp > 0 && torso.state === 'ok');
}

function recoverMechHulls(list) {
  const recovered = [];
  if (!runLance()) return recovered;
  for (const u of list) {
    if (!MARKET_MECHS.includes(u.type) || !torsoRecoverable(u)) continue;
    const own = u.team === PLAYER && hangarMech(unitKey(u)); // comes home under its own id, so with its pilot
    if (!own && campaign.hangar.length >= hangarCap()) break;
    const damage = captureMech(u);
    if (damage) {
      damage.wrecked = false;
      for (const p of Object.values(damage.parts)) {
        p.share = Math.min(p.share, 0.5);
        if (p.share <= 0) { p.share = 0.5; p.state = 'ok'; }
      }
    }
    const hull = { damage, loadout: stockFit(u.type) };
    recovered.push(own ? Object.assign(own, hull, { fitted: {}, upgrades: {} }) : addHangarMech(u.type, hull));
  }
  applyHangarMaps();
  return recovered;
}
