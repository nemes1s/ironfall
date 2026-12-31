// The parts side of the refit hangar: Inventory, Shop and Build tabs, cards grouped by where
// they fit, and specs of every part beside the one fitted now. The Inventory and Build cards
// themselves are in scrap.js.

// ---- Specs ----------------------------------------------------------------------

// role -> [label, figure of (item, the mech's upgraded stats), 1 more is better / -1 less is, unit].
// `up.damage` and `up.range` are multipliers, as gunSpec applies them in battle.
const SPEC_ROWS = {
  weapon: [
    ['Damage', (i, up) => i.damage * up.damage, 1],
    ['Reload', i => i.reload, -1, ' s'],
    ['Damage per s', (i, up) => i.damage * up.damage / i.reload, 1],
    ['Range', (i, up) => i.range * up.range, 1],
    ['Pierces armor', i => WEAPONS[i.kind].pen, 1],
    ['Blast', i => i.splash, 1],
    ['Heat per shot', i => i.heat, -1],
  ],
  launcher: [
    ['Rocket damage', i => MUNITIONS[i.munition].damage, 1],
    ['Salvo', i => i.salvo, 1],
    ['Rockets', i => i.ammo, 1],
    ['Reload', i => i.reload, -1, ' s'],
    ['Range', i => MUNITIONS[i.munition].range, 1],
    ['Pierces armor', i => MUNITIONS[i.munition].pen, 1],
    ['Blast', i => MUNITIONS[i.munition].splash, 1],
    ['Heat per salvo', i => i.heat, -1],
  ],
  droneBay: [
    ['Drones', i => i.ammo, 1],
    ['Flight', i => DRONES[i.kind].life, 1, ' s'],
    ['Drone sight', i => DRONES[i.kind].sight, 1],
    ['Warhead', i => MUNITIONS[DRONES[i.kind].warhead]?.damage, 1],
  ],
  cm: [['Charges', i => i.ammo, 1]],
  pd: [['Rounds', i => i.ammo, 1], ['Range', () => MODULE_ROLES.pd.range, 1]],
  designator: [['Range', () => MODULE_ROLES.designator.range, 1]],
  reactor: [['Extra power', i => i.supply, 1], ['Heat per s', i => i.heat ?? MODULE_ROLES.reactor.heat, -1]],
  sensor: [['Sight', (i, up) => up.sight * (i.sight ?? 1), 1], ['Sensor types', (i, up) => (i.sensors ?? up.sensors ?? []).length, 1]],
  sink: [['Heat shed per s', i => (i.leak ?? MODULE_ROLES.sink.leak) * 100, 1, '%']],
  actuator: [['Speed', (i, up) => up.speed * (i.speed ?? 1), 1]],
  jet: [['Jump reach', (i, up) => i.fuel * i.thrust / mechWeight({ stats: up }), 1]],
};
const SPEC_COMMON = [
  ['Power use', i => i.power, -1],
  ['Health', (i, up, condition) => i.hp * up.maxHp * condition, 1], // of the part itself
];
// What the figures don't say, by kind or munition, else by role. Rare modules: SCRAP_BUILDS notes.
const SPEC_NOTES = {
  mortar: 'Lobs over rock, needs a spotter',
  flare: 'Draws heat seekers away', chaff: 'Draws radar seekers away', smoke: 'Blocks laser and wire guidance',
  recon: 'Scouts around the mech', picket: 'Short watch close to the mech', decoy: 'Draws seekers away',
  laserRocket: 'Guided by a designator', rocket: 'Unguided',
  pd: 'Shoots down missiles and drones', designator: 'Lases targets for laser rockets',
  jet: 'Reach is per battle, more with two packs',
};

const specFigure = n => String(+(n || 0).toFixed(n < 10 ? 2 : 0));
const specUp = key => {
  const now = upgradedStats(key), base = UNIT_TYPES[mechType(key)], up = k => base[k] > 0 ? now[k] / base[k] : 1;
  return { ...now, damage: up('damage'), range: up('range') };
};

// Where a part would go on this mech: the selected mount if it fits, else the first that takes it.
const partMount = (key, id) => [refitMount, ...Object.keys(BODIES[mechType(key)].mounts)].find(m => mountFitsItem(key, m, ITEMS[id]));

// Specs of a part, beside what its mount holds now unless `alone`. style.css shows them on
// hover or focus, or inside the card where there is no hover.
function specHtml(key, id, condition = 1, alone = false) {
  const item = ITEMS[id], up = specUp(key), mount = alone ? null : partMount(key, id);
  const nowId = mount && campaignFit(key)[mount], now = ITEMS[nowId], wear = now && mountCondition(key, mount, nowId);
  const rows = [...SPEC_ROWS[item.role], ...SPEC_COMMON].map(([label, of, way, unit = '']) => {
    const a = specFigure(of(item, up, condition)), b = now ? specFigure(of(now, up, wear)) : null;
    if (!+a && !+b) return '';
    const gain = b === null ? 0 : Math.sign(a - b) * way;
    const verdict = gain > 0 ? 'better' : gain < 0 ? 'worse' : '';
    return `<tr class="${verdict}"><th>${label}</th><td>${a}${unit}${verdict ? `<i role="img" aria-label="${verdict}">${gain > 0 ? '▲' : '▼'}</i>` : ''}</td>${now ? `<td>${b}${unit}</td>` : ''}</tr>`;
  }).join('');
  const note = SCRAP_BUILDS[id]?.note ?? SPEC_NOTES[item.munition ?? item.kind] ?? SPEC_NOTES[item.role];
  return `<div class="spec"><b>${item.name}</b>
    ${note ? `<p>${note}</p>` : ''}
    ${mount ? `<p>${mountLabel(mount)}: ${now ? `${now.name} fitted` : 'empty now'}</p>` : ''}
    <table>${now ? '<thead><tr><th></th><td>This</td><td>Fitted</td></tr></thead>' : ''}<tbody>${rows}</tbody></table>
  </div>`;
}

// ---- Cards grouped by where they fit --------------------------------------------

const partCard = (key, id, condition, card, alone) => `<div class="part">${card}${specHtml(key, id, condition, alone)}</div>`;

const partOwners = id => {
  const names = scrapOwned().filter(key => partMount(key, id)).map(key => UNIT_TYPES[mechType(key)].name);
  return names.length ? 'Fits ' + [...new Set(names)].join(', ') : 'None of your mechs';
};
const powerNote = short => short > 0 ? `Needs ${short} more power` : '';

// `rows` hold { item, condition? }; `card(row, place, mount)` draws one, place 'here', 'other' or 'none'.
function partGroups(key, rows, card, { cls = '', lead = '' } = {}) {
  const groups = { here: [], other: [], none: [] };
  for (const row of rows) {
    const mount = partMount(key, row.item), place = !mount ? 'none' : mount === refitMount ? 'here' : 'other';
    groups[place].push(partCard(key, row.item, row.condition, card(row, place, mount)));
  }
  if (lead) groups.here.unshift(lead);
  const titles = { here: 'Fits ' + mountLabel(refitMount), other: 'Fits other mounts', none: `Does not fit ${UNIT_TYPES[mechType(key)].name}` };
  return Object.entries(groups).filter(([, cards]) => cards.length)
    .map(([place, cards]) => `<h3>${titles[place]}</h3><div class="mods ${cls}">${cards.join('')}</div>`).join('');
}

// The mount's stock part, once something else sits there. Free, so Inventory and Shop both lead with it.
function stockCard(key) {
  const { stock } = BODIES[mechType(key)].mounts[refitMount];
  if (!stock || campaignFit(key)[refitMount] === stock) return '';
  const short = powerShort(key, refitMount, stock);
  return partCard(key, stock, 1, `<button class="mod shop fr" data-action="stock" data-mech="${key}" data-mount="${refitMount}" ${short ? 'disabled' : ''}>
    ${icon(ITEMS[stock].role)}<b>${ITEMS[stock].name}</b>
    <small>Stock part</small>
    <em>${powerNote(short) || 'Fit · Free'}</em>
  </button>`);
}

function shopHtml(key, { lead = stockCard(key) } = {}) {
  const goods = Object.keys(ITEMS).filter(id => ITEMS[id].shop && ITEMS[id].price > 0).map(item => ({ item }));
  return partGroups(key, goods, ({ item: id }, place, mount) => {
    const item = ITEMS[id], owned = campaign.stores.filter(s => s.item === id).length, missing = item.price - campaign.credits;
    const facts = [item.size, item.power && `${item.power} power`, owned && `${owned} owned`].filter(Boolean).join(' · ');
    return `<button class="mod shop fr" data-action="shop" data-mech="${key}" data-item="${id}" ${missing > 0 ? 'disabled' : ''}>
      ${icon(item.role)}<b>${item.name}</b>
      <small>${facts}</small>
      ${place === 'here' ? '' : `<small>${mount ? mountLabel(mount) + ' mount' : partOwners(id)}</small>`}
      <em>${formatCredits(item.price)}${missing > 0 ? `<small>Need ${formatCredits(missing)} more</small>` : ''}</em>
    </button>`;
  }, { lead });
}

// ---- Tabs -----------------------------------------------------------------------

const RACKS = {
  inventory: { name: 'Inventory', html: scrapStoresHtml, count: () => campaign.stores.length },
  shop: { name: 'Shop', html: shopHtml },
  build: { name: 'Build', html: scrapBuildsHtml, mark: () => Object.keys(SCRAP_BUILDS).some(canBuildFromScrap) && 'Something can be built' },
};
let rackTab = null; // chosen on entry: spares if there are any, else the shop

function racksHtml(key) {
  rackTab ??= campaign.stores.length ? 'inventory' : 'shop';
  const tabs = Object.entries(RACKS).map(([id, { name, count, mark }]) => {
    const n = count?.(), hint = mark?.();
    return `<button class="run-tab" data-action="rack" data-item="${id}" data-mech="${key}"${id === rackTab ? ' aria-current="page"' : ''}><span>${name}${n ? ` ${n}` : ''}</span>${hint ? `<i class="tab-mark" role="img" aria-label="${hint}" title="${hint}"></i>` : ''}</button>`;
  }).join('');
  return `<section class="racks"><nav class="run-subtabs" aria-label="Parts">${tabs}</nav>${RACKS[rackTab].html(key)}</section>`;
}

function openRack(id, key) {
  rackTab = id;
  showRefit(key);
  dialog.querySelector(`[data-action="rack"][data-item="${id}"]`)?.focus({ preventScroll: true });
}
