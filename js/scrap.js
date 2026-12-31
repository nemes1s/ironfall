// Scrap: what junk and unkept salvage turn into. It pays for repairs before credits do
// and builds rare modules. Also the salvage picks on the debrief and the stacked inventory.

const SCRAP_RULES = {
  credits: 15,   // repair credits one scrap replaces
  floor: 0.25,   // modules below this condition are scrap
  perPrice: 60,  // credits of list price per scrap from a whole module
  core: 1,       // scrap from a free stock core
  tech: 1.25,    // salvage scrap with a healthy tech aboard
  misfit: 0.5,   // ranking weight of salvage no owned mech can fit
  rare: 1,       // rare modules one Contract Run win offers; the rest are scrap
  early: 12,     // extra scrap from a first run win, one less per win after
  shown: 12,     // picks listed before the rest fold away
};
const SCRAP_CORES = ['reactor', 'sensor', 'sink', 'actuator'];
const SCRAP_PICKS = { low: 2, mid: 3, high: 4, campaign: 4 };
// Credits match the resale value, so building never turns scrap into profit.
const SCRAP_BUILDS = {
  reactorHeavy: { scrap: 65, credits: 400, note: '+2 power, runs hot' },
  sensorSuite:  { scrap: 55, credits: 350, note: 'All sensors, +10% sight' },
  sinkDeep:     { scrap: 50, credits: 300, note: 'Sheds heat faster' },
  actuatorFast: { scrap: 50, credits: 300, note: '+10% speed' },
  spotterBay:   { scrap: 40, credits: 250, note: 'Paints targets for lasers' },
  relayBay:     { scrap: 50, credits: 300, note: 'Shares enemy tracks' },
  loiterBay:    { scrap: 50, credits: 300, note: 'Hunting warhead drones' },
  strikeBay:    { scrap: 55, credits: 350, note: 'Heavy strike drones' },
};

const scrapCount = () => campaign.scrap || 0;
function addScrap(n) {
  const add = Math.round(n);
  if (add > 0) campaign.scrap = scrapCount() + add;
  return scrapCount();
}

// ---- Value ----------------------------------------------------------------------

const scrapWear = condition => 0.5 + 0.5 * clamp(condition ?? 1, 0, 1);
const scrapResale = (price, condition) => Math.max(1, Math.floor((price || 0) / 2 * scrapWear(condition)));
const sellPrice = row => scrapResale(ITEMS[row.item]?.price, row.condition);
const scrapShipPrice = row => scrapResale(SHIP_ITEMS[row.item]?.price, row.condition);
const isScrap = (item, condition) => SCRAP_CORES.includes(item) || !(ITEMS[item]?.price > 0) || !(condition >= SCRAP_RULES.floor);
const scrapYield = (item, condition) => {
  const price = ITEMS[item]?.price;
  return price > 0 ? Math.max(1, Math.round(price / SCRAP_RULES.perPrice * scrapWear(condition))) : SCRAP_RULES.core;
};
const scrapTechMul = () => (campaign.crew || []).some(c => c.role === 'tech' && !c.wound) ? SCRAP_RULES.tech : 1;

const scrapOwned = () => runLance() ? campaign.hangar.map(m => m.id) : ROSTER;
const scrapFitsAny = item => scrapOwned().some(key => Object.keys(BODIES[mechType(key)]?.mounts || {}).some(id => mountFitsItem(key, id, ITEMS[item])));

// A module taken off a mech: too worn to keep, it goes to the scrap pile.
function stowModule(item, condition) {
  if (isScrap(item, condition)) { addScrap(scrapYield(item, condition)); return null; }
  return addStore(item, condition);
}

function migrateScrap(c) {
  c.scrap = Number.isFinite(c.scrap) && c.scrap > 0 ? Math.round(c.scrap) : 0;
  const kept = [];
  for (const s of c.stores || []) {
    if (isScrap(s.item, s.condition)) c.scrap += scrapYield(s.item, s.condition);
    else kept.push(s);
    nextStore = Math.max(nextStore, (s.uid || 0) + 1);
  }
  c.stores = kept;
  return c;
}

// ---- Spending -------------------------------------------------------------------

// How a repair bill splits: whole scrap first, credits for the rest.
function scrapBill(cost) {
  const scrap = cost > 0 ? Math.min(scrapCount(), Math.ceil(cost / SCRAP_RULES.credits)) : 0;
  return { scrap, credits: Math.max(0, cost - scrap * SCRAP_RULES.credits) };
}
const canPayRepair = cost => campaign.credits >= scrapBill(cost).credits;
function payRepair(cost) {
  if (!canPayRepair(cost)) return false;
  const bill = scrapBill(cost);
  if (bill.scrap) campaign.scrap -= bill.scrap;
  campaign.credits -= bill.credits;
  return true;
}
function repairLabel(cost) {
  const bill = scrapBill(cost);
  if (!bill.scrap) return formatCredits(cost);
  return bill.credits ? `${bill.scrap} scrap + ${formatCredits(bill.credits)}` : `${bill.scrap} scrap`;
}
const storeRepairCost = row => Math.ceil((1 - row.condition) * 100 * REPAIR_RATE);

const canBuildFromScrap = id => {
  const b = Object.hasOwn(SCRAP_BUILDS, id) && SCRAP_BUILDS[id];
  return !!b && scrapCount() >= b.scrap && campaign.credits >= b.credits;
};
function buildFromScrap(id) {
  if (!canBuildFromScrap(id)) return false;
  campaign.scrap -= SCRAP_BUILDS[id].scrap;
  campaign.credits -= SCRAP_BUILDS[id].credits;
  addStore(id, 1);
  saveCampaign();
  return true;
}

function sellShipStore(uid) {
  const row = (campaign.shipStores || []).find(s => s.uid === uid);
  if (!row) return 0;
  const paid = scrapShipPrice(row);
  campaign.shipStores = campaign.shipStores.filter(s => s !== row);
  campaign.credits += paid;
  saveCampaign();
  return paid;
}

// ---- Salvage picks --------------------------------------------------------------

const scrapPickLimit = () => mode === 'run' ? SCRAP_PICKS[currentMission()?.risk] ?? SCRAP_PICKS.mid : SCRAP_PICKS.campaign;

// One actuator item serves every leg, so a wreck gives up only its best one.
function scrapOneActuator(rows) {
  const legs = rows.filter(r => ITEMS[r.item]?.role === 'actuator');
  if (legs.length < 2) return rows;
  const best = legs.reduce((a, b) => b.condition > a.condition ? b : a);
  return rows.filter(r => r === best || !legs.includes(r));
}

const scrapHaul = (haul, picks = haul.picks) =>
  Math.round(picks.reduce((sum, p) => sum + (p.kept ? 0 : p.scrap), haul.junk) * haul.mul);

function settleSalvage(found) {
  const haul = lastSalvage;
  const run = mode === 'run';
  const early = run && found.length ? Math.max(0, SCRAP_RULES.early - (campaign.contractsWon || 0)) : 0;
  Object.assign(haul, { limit: scrapPickLimit(), junk: early, mul: scrapTechMul(), picks: [] });
  for (const { item, condition } of found) {
    const scrap = scrapYield(item, condition);
    if (isScrap(item, condition)) { haul.junk += scrap; continue; }
    const fits = scrapFitsAny(item);
    haul.picks.push({ item, condition, scrap, fits, kept: false, uid: null,
      rank: sellPrice({ item, condition }) * (fits ? 1 : SCRAP_RULES.misfit) });
  }
  haul.picks.sort((a, b) => !!ITEMS[b.item].rare - !!ITEMS[a.item].rare || b.rank - a.rank);
  if (run) haul.picks = haul.picks.filter((p, i) => {
    if (i < SCRAP_RULES.rare || !ITEMS[p.item].rare) return true;
    haul.junk += p.scrap;
    return false;
  });
  haul.picks.forEach((p, i) => {
    p.id = i;
    if (i < haul.limit) { p.kept = true; p.uid = addStore(p.item, p.condition).uid; }
  });
  haul.recovered = haul.picks.filter(p => p.kept).map(p => storeByUid(p.uid));
  haul.scrap = scrapHaul(haul);
  addScrap(haul.scrap);
}

// Keep or drop one candidate. Keeping one past the limit drops the lowest-ranked kept one.
function toggleSalvagePick(id) {
  const haul = lastSalvage, pick = haul.picks?.[id];
  if (!pick) return false;
  const kept = haul.picks.filter(p => p.kept);
  if (kept.some(p => !storeByUid(p.uid))) return false;
  const flips = [pick];
  if (!pick.kept && kept.length >= haul.limit) flips.push(kept.at(-1));
  const after = scrapHaul(haul, haul.picks.map(p => flips.includes(p) ? { ...p, kept: !p.kept } : p));
  const delta = after - haul.scrap;
  if (scrapCount() + delta < 0) return false;
  for (const p of flips) {
    if (p.kept) { campaign.stores = campaign.stores.filter(s => s.uid !== p.uid); p.uid = null; }
    else p.uid = addStore(p.item, p.condition).uid;
    p.kept = !p.kept;
  }
  campaign.scrap = scrapCount() + delta;
  haul.scrap = after;
  haul.recovered = haul.picks.filter(p => p.kept).map(p => storeByUid(p.uid));
  saveCampaign();
  return true;
}

// ---- Actuator sets --------------------------------------------------------------

// Every leg carries a record so wear shows per leg; the set is one item in stores.
function returnActuators(key, mounts) {
  const recs = mounts.map(id => campaign.fitted[key]?.[id]).filter(Boolean);
  if (!recs.length) return;
  for (const id of mounts) delete campaign.fitted[key][id];
  stowModule(recs[0].item, recs.reduce((s, r) => s + r.condition, 0) / recs.length);
}

// A fitted set survives while any leg does; the whole set takes the average wear.
function settleActuatorWear(u, modules) {
  const key = unitKey(u), recs = campaign.fitted?.[key];
  const mounts = actuatorMounts(u.type).filter(id => recs?.[id] && modules[id]);
  if (!mounts.length) return;
  const share = mounts.reduce((s, id) => s + Math.max(0, modules[id].share), 0) / mounts.length;
  for (const id of mounts) {
    if (share > 0) { modules[id].share = share; recs[id].condition = share; continue; }
    delete recs[id];
    delete modules[id];
    campaign.loadouts[key][id] = BODIES[u.type].mounts[id].stock || 'actuator';
  }
}

// ---- Stores ---------------------------------------------------------------------

function scrapStacks() {
  const by = new Map();
  for (const s of campaign.stores) {
    if (!by.has(s.item)) by.set(s.item, []);
    by.get(s.item).push(s);
  }
  return [...by].map(([item, rows]) => ({ item, rows: rows.sort((a, b) => b.condition - a.condition || a.uid - b.uid) }));
}

function scrapSurplus() {
  return scrapStacks().filter(st => !ITEMS[st.item]?.rare)
    .flatMap(st => scrapFitsAny(st.item) ? st.rows.slice(1) : st.rows);
}

function scrapStores(rows) {
  const gone = new Set(rows), got = rows.reduce((s, r) => s + scrapYield(r.item, r.condition), 0);
  if (!gone.size) return 0;
  campaign.stores = campaign.stores.filter(s => !gone.has(s));
  addScrap(got);
  saveCampaign();
  return got;
}

function sellSurplus() {
  const rows = scrapSurplus(), gone = new Set(rows), paid = rows.reduce((s, r) => s + sellPrice(r), 0);
  if (!rows.length) return 0;
  campaign.stores = campaign.stores.filter(s => !gone.has(s));
  campaign.credits += paid;
  saveCampaign();
  return paid;
}

// ---- Screens --------------------------------------------------------------------

const scrapPct = c => Math.round(c * 100) + '%';
const scrapRareTag = item => ITEMS[item]?.rare ? '<em class="scrap-rare">Rare</em>' : '';
const scrapStat = () => statCard('Scrap', scrapCount(), 'stat-card scrap-stat');

const scrapFoldOpen = rest => lastSalvage.open || rest.some(p => p.kept);
function scrapReport() {
  const { picks = [], lost = [], limit, scrap = 0, mul = 1 } = lastSalvage;
  if (!picks.length && !lost.length && !scrap) return `<h2>Salvage</h2>${cardGrid(statCard('Salvage', 'None recovered', 'result-card'))}`;
  const kept = picks.filter(p => p.kept).length;
  const card = p => {
    const act = p.kept ? 'Drop' : kept >= limit ? 'Swap in' : 'Keep';
    return `<button class="result-card scrap-pick fr${p.kept ? ' on' : ''}" data-action="scrap-pick" data-uid="${p.id}" aria-pressed="${p.kept}">
      <b>${itemLabel(p.item)}</b>
      <span>${scrapRareTag(p.item)}${scrapPct(p.condition)} · ${formatCredits(sellPrice(p))}${p.fits ? '' : ' · No fit'}</span>
      <small>${p.kept ? 'Kept' : `+${p.scrap} scrap`}<i>${act}</i></small>
    </button>`;
  };
  const grid = list => list.length ? `<div class="card-grid scrap-picks">${list.map(card).join('')}</div>` : '';
  const rest = picks.slice(SCRAP_RULES.shown);
  const gone = lost.filter(id => !SCRAP_CORES.includes(id)).length;
  return `<section class="scrap-report"><h2>Salvage</h2>${cardGrid(
    statCard(gone ? `Kept · ${gone} shot out` : 'Kept', `${kept} / ${limit ?? 0}`, 'result-card')
    + statCard(mul > 1 ? 'Scrap · tech +25%' : 'Scrap', `+${scrap}`, 'result-card scrap-stat'),
  )}${grid(picks.slice(0, SCRAP_RULES.shown))}${rest.length ? `<details class="scrap-fold"${scrapFoldOpen(rest) ? ' open' : ''}><summary><h2>${rest.length} more</h2></summary>${grid(rest)}</details>` : ''}</section>`;
}

function scrapStoresHtml(key) {
  const stacks = scrapStacks().sort((a, b) => !!ITEMS[b.item]?.rare - !!ITEMS[a.item]?.rare);
  const surplus = scrapSurplus();
  const worth = surplus.reduce((s, r) => s + sellPrice(r), 0);
  const pile = surplus.reduce((s, r) => s + scrapYield(r.item, r.condition), 0);
  const off = surplus.length ? '' : 'disabled';
  const bar = `<div class="scrap-bar">
    <span class="scrap-count"><b>${scrapCount()}</b> scrap<small>1 scrap pays ${SCRAP_RULES.credits} cr of repairs</small></span>
    ${stacks.length ? `<div class="scrap-bulk"><button class="small" data-action="scrap-sell-surplus" data-mech="${key}" ${off} title="Extra copies and modules none of your mechs fit">Sell surplus${surplus.length ? ` (${surplus.length}) ${formatCredits(worth)}` : ''}</button>
    <button class="small" data-action="scrap-surplus" data-mech="${key}" ${off} title="Extra copies and modules none of your mechs fit">Scrap surplus${surplus.length ? ` +${pile}` : ''}</button></div>` : ''}
  </div>`;
  const cards = partGroups(key, stacks.map(st => ({ ...st, condition: st.rows[0].condition })), ({ item: id, rows }, place, mount) => {
    const s = rows[0], item = ITEMS[id], at = `data-mech="${key}" data-uid="${s.uid}"`;
    const face = `${icon(item?.role)}${rows.length > 1 ? `<i class="scrap-n">×${rows.length}</i>` : ''}<b>${itemLabel(id)}</b>
      <small>${scrapRareTag(id)}${item?.size || ''} · ${scrapPct(s.condition)}</small>
      <i class="meter"><i style="width:${s.condition * 100}%"></i></i>`;
    const fix = storeRepairCost(s), short = place === 'here' ? powerShort(key, mount, id) : 0;
    return `<article class="mod scrap-mod fr">
      ${place === 'here' ? `<button class="mod-fit" data-action="fit" data-mech="${key}" data-mount="${mount}" data-uid="${s.uid}" ${short ? 'disabled' : ''}>${face}<em>${powerNote(short) || 'Fit'}</em></button>`
        : place === 'other' ? `<button class="mod-fit" data-action="pick-mount" data-mech="${key}" data-mount="${mount}">${face}<em>Go to ${mountLabel(mount)} mount</em></button>`
        : `<div class="mod-fit">${face}<em>${partOwners(id)}</em></div>`}
      <div class="mod-acts">
        ${s.condition < 1 ? `<button class="small buy" data-action="fix-store" ${at} ${canPayRepair(fix) ? '' : 'disabled'}>Repair ${repairLabel(fix)}</button>` : ''}
        <button class="small" data-action="sell-store" ${at}>Sell ${formatCredits(sellPrice(s))}</button>
        <button class="small" data-action="scrap-store" ${at}>Scrap +${scrapYield(id, s.condition)}</button>
      </div>
    </article>`;
  }, { cls: 'scrap-mods', lead: stockCard(key) });
  return bar + (cards || '<p class="empty">No spare parts. Salvage you keep, parts you buy and parts you take off a mech land here.</p>');
}

const scrapBuildsHtml = key => partGroups(key, Object.keys(SCRAP_BUILDS).map(item => ({ item })), ({ item: id }, place, mount) => `
  <button class="mod shop scrap-build fr" data-action="scrap-build" data-mech="${key}" data-item="${id}" ${canBuildFromScrap(id) ? '' : 'disabled'}>
    ${icon(ITEMS[id].role)}<b>${ITEMS[id].name}</b>
    <small>${place === 'here' ? SCRAP_BUILDS[id].note : mount ? mountLabel(mount) + ' mount' : partOwners(id)}</small>
    <em>${SCRAP_BUILDS[id].scrap} scrap + ${formatCredits(SCRAP_BUILDS[id].credits)}</em>
  </button>`, { cls: 'scrap-builds' });

const scrapShipSellHtml = row => `<div class="mod-acts"><button class="small" data-action="scrap-ship-sell" data-uid="${row.uid}">Sell ${formatCredits(scrapShipPrice(row))}</button></div>`;

const scrapRefit = act => b => { act(b.dataset); showRefit(b.dataset.mech || refitType); };
const SCRAP_ACTIONS = {
  'scrap-pick': b => {
    if (+b.dataset.uid >= SCRAP_RULES.shown) lastSalvage.open = true;
    toggleSalvagePick(+b.dataset.uid);
    const top = overlay.scrollTop; // a browser rewrites innerHTML, so match the section by its tags
    showScreen(dialog.innerHTML.replace(/<section class="scrap-report">[\s\S]*?<\/section>/, () => scrapReport()));
    overlay.scrollTop = top;
    dialog.querySelector(`[data-action="scrap-pick"][data-uid="${+b.dataset.uid}"]`)?.focus({ preventScroll: true });
  },
  'scrap-store': scrapRefit(d => { const row = storeByUid(+d.uid); if (row) scrapStores([row]); }),
  'scrap-sell-surplus': scrapRefit(() => sellSurplus()),
  'scrap-surplus': scrapRefit(() => scrapStores(scrapSurplus())),
  'scrap-build': scrapRefit(d => buildFromScrap(d.item)),
  'scrap-ship-sell': b => { sellShipStore(+b.dataset.uid); showShipYard(); },
};

// salvage.js migrated the saved campaign before this file loaded.
migrateScrap(campaign);
