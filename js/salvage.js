// Salvage, stores and the basic shop. Kill credits stay on the `bounty` counter.

let wrecks = [];
let nextStore = 1;
let lastSalvage = { recovered: [], lost: [] };

on('missionStart', () => { wrecks = []; lastSalvage = { recovered: [], lost: [] }; });
on('destroy', e => { if (e.unit.team === ENEMY) wrecks.push(e.unit); });

const storeByUid = uid => campaign.stores.find(s => s.uid === uid);

function addStore(item, condition) {
  const row = { uid: nextStore++, item, condition: Math.max(0, Math.min(1, condition)) };
  campaign.stores.push(row);
  return row;
}

function recoverWreck(u) {
  const recovered = [], lost = [];
  if (u.body) {
    for (const [id, m] of Object.entries(u.body.modules)) {
      const def = moduleOf(u, id), item = def.item;
      if (!item) continue;
      if (m.hp <= 0) { lost.push(item); continue; }
      let condition = m.hp / m.max;
      const part = u.body.parts[def.part];
      if (part && part.state !== 'ok') condition = Math.min(condition, 0.5);
      recovered.push(addStore(item, condition));
    }
  } else {
    for (const item of statsOf(u).salvage ?? []) recovered.push(addStore(item, 0.5));
  }
  return { recovered, lost };
}

function recoverSalvage() {
  lastSalvage = { recovered: [], lost: [] };
  for (const u of wrecks) {
    const got = recoverWreck(u);
    lastSalvage.recovered.push(...got.recovered);
    lastSalvage.lost.push(...got.lost);
  }
  wrecks = [];
}

function buyItem(item) {
  const def = ITEMS[item];
  if (!def?.shop || campaign.credits < def.price) return false;
  campaign.credits -= def.price;
  addStore(item, 1);
  saveCampaign();
  return true;
}

function repairStore(uid) {
  const row = storeByUid(uid);
  if (!row || row.condition >= 1) return false;
  const cost = Math.ceil((1 - row.condition) * 100 * REPAIR_RATE);
  if (campaign.credits < cost) return false;
  campaign.credits -= cost;
  row.condition = 1;
  saveCampaign();
  return true;
}

function sellStore(uid) {
  const i = campaign.stores.findIndex(s => s.uid === uid);
  if (i < 0) return 0;
  const [row] = campaign.stores.splice(i, 1);
  const refund = Math.floor((ITEMS[row.item]?.price || 0) / 2);
  campaign.credits += refund;
  saveCampaign();
  return refund;
}

function migrateCampaign(saved) {
  const base = newCampaign();
  const c = { ...base, ...saved };
  c.upgrades = { ...base.upgrades, ...saved.upgrades };
  c.stores ??= [];
  c.loadouts ??= Object.fromEntries(ROSTER.map(type => [type, stockFit(type)]));
  c.fitted ??= Object.fromEntries(ROSTER.map(type => [type, {}]));
  c.damage ??= {};
  nextStore = Math.max(1, ...c.stores.map(s => s.uid + 1), 1);
  return ensureShip(c);
}

const campaignFit = type => campaign.loadouts?.[type] ?? stockFit(type);
const sameFit = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Stock fits clone BODIES.modules so tests that patch that table still land on the unit.
const spawnFit = type => {
  const fit = campaignFit(type);
  return sameFit(fit, stockFit(type)) ? undefined : fit;
};

const sizeOk = (item, mount) => SIZE_RANK[item.size] <= SIZE_RANK[mount.size];
const CORE_MOUNTS = ['reactor', 'sensor', 'sink', 'actL', 'actR'];

function fitHasGun(type, fit) {
  return Object.entries(fit).some(([id, item]) => {
    const role = ITEMS[item]?.role, mount = BODIES[type].mounts[id];
    return mount && (role === 'weapon' || role === 'launcher');
  });
}

function legalFit(type, fit) {
  const mounts = BODIES[type].mounts;
  for (const id of CORE_MOUNTS) if (!fit[id] || ITEMS[fit[id]]?.role !== mounts[id].accepts) return false;
  if (fit.actL !== fit.actR) return false;
  for (const [id, itemId] of Object.entries(fit)) {
    if (!itemId) continue;
    const mount = mounts[id], item = ITEMS[itemId];
    if (!mount || !item || item.role !== mount.accepts || !sizeOk(item, mount)) return false;
  }
  return fitHasGun(type, fit);
}

function returnFitted(type, mount) {
  const rec = campaign.fitted[type]?.[mount];
  if (!rec) return;
  addStore(rec.item, rec.condition);
  delete campaign.fitted[type][mount];
}

function fitStore(type, mount, uid) {
  const row = storeByUid(uid), slot = BODIES[type]?.mounts[mount];
  if (!row || !slot) return false;
  const item = ITEMS[row.item];
  if (!item || item.role !== slot.accepts || !sizeOk(item, slot)) return false;
  if (item.role === 'actuator') {
    const other = mount === 'actL' ? 'actR' : 'actL';
    const mate = campaign.stores.find(s => s.uid !== uid && s.item === row.item);
    if (!mate) return false;
    return fitPair(type, row, mate);
  }
  const next = { ...campaignFit(type), [mount]: row.item };
  if (!legalFit(type, next)) return false;
  const draw = Object.values(next).reduce((s, id) => s + itemPower(id), 0);
  const supply = POWER_SUPPLY[type] + stockDraw(type) + (ITEMS[next.reactor]?.supply || 0);
  const upgrades = Object.keys(UPGRADES).reduce((sum, key) => sum + levelOf(type, key) * UPGRADES[key].power, 0);
  if (upgrades + draw > supply) return false;
  returnFitted(type, mount);
  campaign.stores = campaign.stores.filter(s => s.uid !== uid);
  campaign.loadouts[type] = next;
  campaign.fitted[type] ??= {};
  campaign.fitted[type][mount] = { item: row.item, condition: row.condition };
  saveCampaign();
  return true;
}

function fitPair(type, left, right) {
  const next = { ...campaignFit(type), actL: left.item, actR: right.item };
  if (!legalFit(type, next)) return false;
  returnFitted(type, 'actL'); returnFitted(type, 'actR');
  campaign.stores = campaign.stores.filter(s => s.uid !== left.uid && s.uid !== right.uid);
  campaign.loadouts[type] = next;
  campaign.fitted[type] ??= {};
  campaign.fitted[type].actL = { item: left.item, condition: left.condition };
  campaign.fitted[type].actR = { item: right.item, condition: right.condition };
  saveCampaign();
  return true;
}

function stripMount(type, mount) {
  if (CORE_MOUNTS.includes(mount)) return false;
  const next = { ...campaignFit(type) };
  delete next[mount];
  if (!legalFit(type, next)) return false;
  returnFitted(type, mount);
  campaign.loadouts[type] = next;
  saveCampaign();
  return true;
}

function fitStock(type, mount) {
  const stock = BODIES[type].mounts[mount]?.stock;
  if (!stock && !CORE_MOUNTS.includes(mount) && BODIES[type].mounts[mount].accepts !== 'weapon' && BODIES[type].mounts[mount].accepts !== 'cm' && BODIES[type].mounts[mount].accepts !== 'designator' && BODIES[type].mounts[mount].accepts !== 'droneBay' && BODIES[type].mounts[mount].accepts !== 'pd' && BODIES[type].mounts[mount].accepts !== 'launcher')
    return false;
  if (ITEMS[campaignFit(type)[mount]]?.role === 'actuator') {
    returnFitted(type, 'actL'); returnFitted(type, 'actR');
    campaign.loadouts[type].actL = 'actuator';
    campaign.loadouts[type].actR = 'actuator';
    saveCampaign();
    return true;
  }
  const next = { ...campaignFit(type) };
  if (stock) next[mount] = stock; else delete next[mount];
  if (!legalFit(type, next) && stock) return false;
  if (!stock && !legalFit(type, next)) return false;
  returnFitted(type, mount);
  campaign.loadouts[type] = next;
  saveCampaign();
  return true;
}

function applyFittedCondition(u) {
  const recs = campaign.fitted?.[u.type];
  if (!recs || !u.body) return;
  for (const [id, rec] of Object.entries(recs)) {
    const m = u.body.modules[id];
    if (!m || campaign.damage?.[u.type]?.modules?.[id]) continue;
    m.hp = m.max * rec.condition;
  }
  syncHp(u);
}

campaign = migrateCampaign(campaign);
