// Dropship: hulls, ship modules, wear, yard repairs, buying a new ship.
// Content is data. Between-battle only; the lance still fights as mechs.

const SHIP_REPAIR_RATE = 3;
const SHIP_MODULE_RATE = 80;
const BATTLE_WEAR = 6;
const RUN_SHIP_REPAIR_RATE = 24; // Contract Run hulls: 144 cr a battle

const SHIP_ITEMS = {
  driveStock:  { name: 'Stock drive',     role: 'drive',  jump: 150, wear: 8,  price: 0,   shop: false },
  driveTuned:  { name: 'Tuned drive',     role: 'drive',  jump: 110, wear: 6,  price: 420, shop: true },
  arrayStock:  { name: 'Stock array',     role: 'array',  petition: 1,         price: 0,   shop: false },
  arrayDeep:   { name: 'Deep array',      role: 'array',  petition: 0.75,      price: 360, shop: true },
  holdStock:   { name: 'Stock hold',      role: 'hold',   repair: 1,           price: 0,   shop: false },
  holdWide:    { name: 'Wide hold',       role: 'hold',   repair: 0.7,         price: 340, shop: true },
  bayStock:    { name: 'Stock bay',       role: 'bay',    floor: 0.5,          price: 0,   shop: false },
  bayShop:     { name: 'Yard bay',        role: 'bay',    floor: 0.62,         price: 480, shop: true },
  plateStock:  { name: 'Stock plate',     role: 'plate',  soak: 0,             price: 0,   shop: false },
  plateHeavy:  { name: 'Heavy plate',     role: 'plate',  soak: 0.25,          price: 390, shop: true },
  berthStock:  { name: 'Stock berths',    role: 'berth',  extra: 0,            price: 0,   shop: false },
  berthCrew:   { name: 'Crew berths',     role: 'berth',  extra: 2,            price: 380, shop: true },
};

const SHIP_MOUNTS = {
  drive:   { accepts: 'drive',  stock: 'driveStock' },
  sensors: { accepts: 'array',  stock: 'arrayStock' },
  hold:    { accepts: 'hold',   stock: 'holdStock' },
  bay:     { accepts: 'bay',    stock: 'bayStock' },
  plate:   { accepts: 'plate',  stock: 'plateStock' },
  quarters:{ accepts: 'berth',  stock: 'berthStock' },
};

const SHIPS = {
  skiff:  { id: 'skiff',  name: 'Ashfall Skiff',   price: 0,    hull: 160, hangar: 4, berths: 2, mounts: SHIP_MOUNTS, brief: 'A tired drop-cutter. Enough bay for four mechs and a short hop.',
    silhouette: '<path d="M20 30 C22 16 38 10 56 10 L108 12 C126 14 140 22 144 30 C140 38 126 44 108 46 L56 46 C38 46 22 40 20 30 Z" fill="currentColor" fill-opacity=".14"/><path d="M34 22 Q42 16 54 18 L52 30 L34 28 Z" fill="currentColor" fill-opacity=".28"/><path d="M62 16 L104 16" stroke="var(--line)" stroke-width="1"/><path d="M62 40 L104 40" stroke="var(--line)" stroke-width="1"/><rect x="64" y="20" width="28" height="16" stroke="var(--line)"/><rect x="96" y="22" width="14" height="12"/><path d="M112 18 L128 16 L132 28 L128 40 L112 38 Z"/><circle cx="120" cy="24" r="3"/><circle cx="120" cy="34" r="3"/><path d="M28 40 L24 50 L40 46"/><path d="M108 44 L116 52 L124 44"/><circle cx="30" cy="28" r="2" fill="currentColor" stroke="none"/>' },
  cutter: { id: 'cutter', name: 'Redwake Cutter',  price: 1800, hull: 190, hangar: 5, berths: 3, mounts: SHIP_MOUNTS, brief: 'Reef-built. Hull 190, same five bays.',
    silhouette: '<path d="M8 30 C18 18 36 10 58 10 L118 14 C136 16 150 24 154 30 C150 36 136 42 118 44 L58 48 C36 48 16 40 8 30 Z" fill="currentColor" fill-opacity=".14"/><path d="M42 12 L18 4 L28 16 L46 18 Z" fill="currentColor" fill-opacity=".2"/><path d="M42 46 L18 54 L28 42 L46 40 Z" fill="currentColor" fill-opacity=".2"/><path d="M52 16 Q64 12 78 16 L76 30 L52 28 Z" fill="currentColor" fill-opacity=".28"/><path d="M84 16 L118 18" stroke="var(--line)" stroke-width="1"/><path d="M84 42 L118 40" stroke="var(--line)" stroke-width="1"/><rect x="86" y="20" width="26" height="16" stroke="var(--line)"/><path d="M122 16 L140 18 L146 30 L140 40 L122 42 Z"/><circle cx="132" cy="24" r="3"/><circle cx="132" cy="34" r="3"/><path d="M70 12 L74 6 L80 12"/><circle cx="28" cy="30" r="2" fill="currentColor" stroke="none"/>' },
  hauler: { id: 'hauler', name: 'Nacre Hauler',    price: 2600, hull: 230, hangar: 6, berths: 4, mounts: SHIP_MOUNTS, brief: 'Broker hull. Thickest plate in the yard.',
    silhouette: '<path d="M16 12 C10 12 6 20 6 28 C6 36 10 44 16 44 L132 46 C142 46 148 38 148 28 C148 18 142 10 132 10 Z" fill="currentColor" fill-opacity=".14"/><path d="M22 8 L48 6 L52 12 L22 14 Z" fill="currentColor" fill-opacity=".28"/><rect x="28" y="16" width="36" height="24" stroke="var(--line)"/><rect x="68" y="16" width="36" height="24" stroke="var(--line)"/><path d="M28 28 L104 28" stroke="var(--line)" stroke-width="1"/><rect x="110" y="16" width="20" height="24"/><path d="M132 14 L146 16 L150 28 L146 40 L132 42 Z"/><circle cx="140" cy="22" r="3"/><circle cx="140" cy="34" r="3"/><path d="M24 44 L20 52 L36 46"/><path d="M108 46 L116 52 L124 46"/><rect x="36" y="20" width="8" height="6"/><rect x="76" y="20" width="8" height="6"/>' },
  lance:  { id: 'lance',  name: 'Vesper Lancer',   price: 3400, hull: 210, hangar: 5, berths: 3, mounts: SHIP_MOUNTS, brief: 'Dusk-run hull. Hull 210, same five bays.',
    silhouette: '<path d="M4 30 C16 22 34 20 52 20 L132 22 C146 22 156 26 158 30 C156 34 146 36 132 36 L52 38 C34 38 16 36 4 30 Z" fill="currentColor" fill-opacity=".14"/><path d="M46 20 L58 8 L72 20" /><path d="M70 22 Q80 18 92 22 L90 30 L70 30 Z" fill="currentColor" fill-opacity=".28"/><path d="M98 23 L128 24" stroke="var(--line)" stroke-width="1"/><path d="M98 35 L128 34" stroke="var(--line)" stroke-width="1"/><rect x="100" y="24" width="22" height="10" stroke="var(--line)"/><path d="M136 22 L150 24 L156 30 L150 34 L136 36 Z"/><circle cx="146" cy="27" r="2.5"/><circle cx="146" cy="33" r="2.5"/><path d="M58 36 L62 46 L70 36"/><path d="M40 22 L36 14 L48 20"/><circle cx="24" cy="30" r="2" fill="currentColor" stroke="none"/>' },
};

const SHIP_MOUNT_LABEL = { drive: 'Drive', sensors: 'Array', hold: 'Hold', bay: 'Bay', plate: 'Plate', quarters: 'Berths' };

let nextShipStore = 1;
let shipMount = 'drive';

const shipStockFit = hull => Object.fromEntries(Object.entries(SHIPS[hull].mounts).map(([id, m]) => [id, m.stock]));
const shipBlurb = item => item.jump ? `Jump ${item.jump}`
  : item.petition ? `Petition ×${item.petition}`
  : item.repair ? `Repair ×${item.repair}`
  : item.floor ? `Field floor ${Math.round(item.floor * 100)}%`
  : item.soak != null ? `Soak ${Math.round(item.soak * 100)}%`
  : item.extra != null ? `Berths +${item.extra}` : item.role;
const shipItem = id => SHIP_ITEMS[campaign.ship?.fit?.[id]];
const shipHullMax = () => SHIPS[campaign.ship?.hull]?.hull ?? SHIPS.skiff.hull;
const jumpFee = () => shipItem('drive')?.jump ?? JUMP_FEE;
const shipFieldFloor = () => shipItem('bay')?.floor ?? 0.5;
const shipRepairMul = () => shipItem('hold')?.repair ?? 1;

function blankShip(hull = 'skiff') {
  const fit = shipStockFit(hull);
  return { hull, hp: SHIPS[hull].hull, fit, condition: Object.fromEntries(Object.keys(fit).map(id => [id, 1])) };
}

function migrateShip(saved) {
  const hull = SHIPS[saved?.hull] ? saved.hull : 'skiff';
  const base = blankShip(hull);
  const ship = { ...base, ...saved, hull };
  ship.fit = { ...base.fit, ...saved?.fit };
  ship.condition = { ...base.condition, ...saved?.condition };
  ship.hp = clamp(Math.round(ship.hp ?? base.hp), 0, SHIPS[hull].hull);
  return ship;
}

function ensureShip(c) {
  c.ship = migrateShip(c.ship);
  c.shipStores ??= [];
  nextShipStore = Math.max(1, ...c.shipStores.map(s => s.uid + 1), nextShipStore);
  return c;
}

function addShipStore(item, condition = 1) {
  const row = { uid: nextShipStore++, item, condition: clamp(condition, 0, 1) };
  campaign.shipStores.push(row);
  return row;
}

function wearShip(kind) {
  if (!campaign.ship) ensureShip(campaign);
  const drive = shipItem('drive') ?? SHIP_ITEMS.driveStock;
  const soak = shipItem('plate')?.soak ?? 0;
  const raw = kind === 'jump' ? drive.wear : BATTLE_WEAR;
  campaign.ship.hp = Math.max(0, campaign.ship.hp - Math.max(1, Math.round(raw * (1 - soak))));
  const mounts = Object.keys(campaign.ship.fit);
  const pick = mounts[hashSeed(campaign.seed || 1, campaign.hop || campaign.mission || 0, kind) % mounts.length];
  campaign.ship.condition[pick] = Math.max(0.2, (campaign.ship.condition[pick] ?? 1) - 0.12);
}

function shipRepairCost() {
  const missing = shipHullMax() - (campaign.ship?.hp ?? 0);
  return Math.round(missing * (mode === 'run' ? RUN_SHIP_REPAIR_RATE : SHIP_REPAIR_RATE) * shipRepairMul());
}

function repairShip() {
  const cost = shipRepairCost();
  if (!cost || !payRepair(cost)) return false;
  campaign.ship.hp = shipHullMax();
  saveCampaign();
  return true;
}

function repairShipModule(mount) {
  const share = campaign.ship.condition[mount] ?? 1;
  if (share >= 1) return false;
  const cost = Math.round((1 - share) * SHIP_MODULE_RATE * shipRepairMul());
  if (!payRepair(cost)) return false;
  campaign.ship.condition[mount] = 1;
  saveCampaign();
  return true;
}

function buyShipItem(id) {
  const item = SHIP_ITEMS[id];
  if (!item?.shop || campaign.credits < item.price) return false;
  campaign.credits -= item.price;
  addShipStore(id, 1);
  saveCampaign();
  return true;
}

function fitShipStore(uid, mount) {
  const row = campaign.shipStores.find(s => s.uid === uid);
  const spec = SHIPS[campaign.ship.hull].mounts[mount];
  const item = SHIP_ITEMS[row?.item];
  if (!row || !spec || item?.role !== spec.accepts) return false;
  const prev = campaign.ship.fit[mount], prevShare = campaign.ship.condition[mount] ?? 1;
  campaign.ship.fit[mount] = row.item;
  campaign.ship.condition[mount] = row.condition;
  campaign.shipStores = campaign.shipStores.filter(s => s.uid !== uid);
  if (prev && !SHIP_ITEMS[prev]?.shop && prev === spec.stock) { /* stock returns to the yard, not stores */ }
  else if (prev) addShipStore(prev, prevShare);
  saveCampaign();
  return true;
}

// Why everything aboard does not fit in another hull, or ''. It comes with stock berths.
function shipTooSmall(next) {
  const mechs = campaign.hangar?.length ?? 0, hands = campaign.crew?.length ?? 0;
  if (mechs > next.hangar) return `Room for ${next.hangar} mechs, you have ${mechs}`;
  return hands > next.berths ? `Room for ${next.berths} crew, you have ${hands}` : '';
}

function buyShip(id) {
  const next = SHIPS[id];
  if (!next || id === campaign.ship.hull || campaign.credits < next.price || shipTooSmall(next)) return false;
  const old = SHIPS[campaign.ship.hull];
  campaign.credits -= next.price;
  campaign.credits += Math.floor((old.price || 0) / 2);
  for (const [mount, item] of Object.entries(campaign.ship.fit)) {
    if (item && item !== old.mounts[mount].stock) addShipStore(item, campaign.ship.condition[mount] ?? 1);
  }
  campaign.ship = blankShip(id);
  saveCampaign();
  return true;
}

function shipHullSvg(id = campaign.ship?.hull, share) {
  const hull = SHIPS[id] ? id : 'skiff';
  const ship = SHIPS[hull];
  const hpShare = share ?? (hull === campaign.ship?.hull ? (campaign.ship.hp / ship.hull) : 1);
  const tone = hpShare > 0.6 ? 'var(--key)' : hpShare > 0.3 ? 'var(--signal)' : 'var(--alert)';
  return `<svg class="ship-hull" data-hull="${hull}" viewBox="0 0 160 56" role="img" aria-label="${ship.name} hull" style="color:${tone}">
    <g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${ship.silhouette}</g>
  </svg>`;
}

function shipStripHtml() {
  if (!campaign.ship) ensureShip(campaign);
  const ship = SHIPS[campaign.ship.hull];
  const pct = Math.round(campaign.ship.hp / ship.hull * 100);
  return `<section class="ship-strip fr">
    ${shipHullSvg()}
    <div>
      <b>${ship.name}</b>
      <small>Hull ${campaign.ship.hp} / ${ship.hull} · Jump ${formatCredits(jumpFee())}</small>
      <i class="meter"><i style="width:${pct}%"></i></i>
    </div>
    ${onRunHub() ? '' : '<button class="secondary" data-action="yard">Ship yard</button>'}
  </section>`;
}

function showShipYard() {
  phase = 'lab';
  if (!campaign.ship) ensureShip(campaign);
  if (!SHIPS[campaign.ship.hull].mounts[shipMount]) shipMount = 'drive';
  const hull = SHIPS[campaign.ship.hull];
  const mounts = Object.entries(hull.mounts).map(([id, spec]) => {
    const item = SHIP_ITEMS[campaign.ship.fit[id]];
    const share = campaign.ship.condition[id] ?? 1;
    return `<button class="mount fr${id === shipMount ? ' on' : ''}" data-action="ship-mount" data-mount="${id}">
      ${icon(spec.accepts)}<b>${SHIP_MOUNT_LABEL[id]}</b>
      <span>${item?.name ?? 'Empty'}</span>
      <i class="meter"><i style="width:${share * 100}%"></i></i>
      <small>${Math.round(share * 100)}%</small>
    </button>`;
  }).join('');
  const stores = (campaign.shipStores || []).map(s => {
    const item = SHIP_ITEMS[s.item];
    const ok = item?.role === hull.mounts[shipMount].accepts;
    return `<article class="mod fr${ok ? '' : ' dim'}">
      ${ok ? `<button class="mod-fit" data-action="ship-fit" data-uid="${s.uid}" data-mount="${shipMount}">${icon(item.role)}<b>${item.name}</b><small>${Math.round(s.condition * 100)}%</small></button>`
        : `<div class="mod-fit">${icon(item?.role)}<b>${item?.name ?? s.item}</b></div>`}
      ${scrapShipSellHtml(s)}
    </article>`;
  }).join('') || '<p class="empty">No spare ship modules.</p>';
  const shop = Object.entries(SHIP_ITEMS).filter(([, item]) => item.shop).map(([id, item]) => `
    <button class="mod shop fr" data-action="ship-shop" data-item="${id}" ${campaign.credits < item.price ? 'disabled' : ''}>
      ${icon(item.role)}<b>${item.name}</b><small>${shipBlurb(item)}</small><em>${formatCredits(item.price)}</em>
    </button>`).join('');
  const yard = Object.values(SHIPS).filter(s => s.price > 0).map(s => `
    <article class="hull-card fr">
      ${shipHullSvg(s.id, 1)}
      <h3>${s.name}</h3>
      <span>${s.brief}</span>
      <small>Hull ${s.hull} · ${formatCredits(s.price)}</small>
      ${s.id !== hull.id && shipTooSmall(s) ? `<small>${shipTooSmall(s)}</small>` : ''}
      <button class="start-button" data-action="buy-ship" data-ship="${s.id}" ${campaign.credits < s.price || s.id === hull.id || shipTooSmall(s) ? 'disabled' : ''}>Buy hull</button>
    </article>`).join('');
  const repair = shipRepairCost();
  const modShare = campaign.ship.condition[shipMount] ?? 1;
  const modCost = Math.round((1 - modShare) * SHIP_MODULE_RATE * shipRepairMul());
  showScreen(`
    <p class="kicker"><span>Ship yard</span><em>${hull.name}</em></p>
    <h1>${hull.name}</h1>
    ${onRunHub() ? runNav('yard') : screenNav(`<button class="start-button" data-action="${mode === 'run' && !campaign.contract ? 'starmap' : 'brief'}" data-focus>${mode === 'run' && !campaign.contract ? 'Star map' : 'Briefing'}</button>
      <button class="secondary" data-action="lab">Mech lab</button>`)}
    <article class="info-card fr">${hull.brief}</article>
    ${cardGrid(
      statCard('Credits', formatCredits(campaign.credits))
      + statCard('Hull', `${campaign.ship.hp} / ${hull.hull}`)
      + statCard('Jump', formatCredits(jumpFee()))
      + (scrapCount() ? scrapStat() : ''),
    )}
    <div class="yard">
      <section class="bay-doll">${shipHullSvg()}
        <small>Hull ${campaign.ship.hp} / ${hull.hull}</small>
        ${repair ? `<button class="small buy" data-action="ship-repair" ${!canPayRepair(repair) ? 'disabled' : ''}>Repair hull ${repairLabel(repair)}</button>` : ''}
        ${modShare < 1 ? `<button class="small buy" data-action="ship-fix" data-mount="${shipMount}" ${!canPayRepair(modCost) ? 'disabled' : ''}>Repair ${SHIP_MOUNT_LABEL[shipMount]} ${repairLabel(modCost)}</button>` : ''}
      </section>
      <section class="bays"><h2>Bays</h2>${mounts}</section>
      <section class="racks">
        <h2>Inventory</h2><div class="mods">${stores}</div>
        <h2>Yard shop</h2><div class="mods">${shop}</div>
      </section>
    </div>
    <h2>Hulls for sale</h2>
    <div class="board">${yard}</div>`, true);
}
