// The refit bay: mounts around a diagram, one list of what fits the chosen mount, a preview
// of each module before it is fitted, charts of damage and heat, a lance overview and a
// test range. Fitting rules stay in salvage.js; every number here comes from the battle code.

const REFIT = {
  heatTime: 20, heatStep: 0.1, heatEvery: 10, // s of continuous fire simulated, its step, steps per chart point
  reach: 450,          // px across the damage chart, at least
  long: 300,           // px a gun must reach to count as long range
  turn: PI / 4,        // radians one press turns the model
  yaw: 0.35,
  pips: 12,            // charge pips drawn at most
  // Full length of each stat bar.
  max: { dps: 50, range: 520, sight: 480, speed: 150, maxHp: 560, jump: 3000, cooling: 2.2 },
};
const REFIT_STATS = [['dps', 'DPS', 'dps'], ['range', 'Range', 'range'], ['sight', 'Sight', 'sight'], ['speed', 'Speed', 'speed'],
  ['maxHp', 'Health', 'health'], ['cooling', 'Cooling', 'cooling'], ['jump', 'Jump', 'jump']];

const refit = { view: 'fit', look: 'diagram', sheet: 'list', offer: null, yaw: REFIT.yaw, drag: null };

// ---- Numbers ---------------------------------------------------------------------

function refitUnit(key, fit = campaignFit(key)) {
  const type = mechType(key), stats = upgradedStats(key);
  const u = { id: 0, type, lanceId: key, team: PLAYER, stats, body: buildBody(type, stats, fit), hp: stats.maxHp };
  applyFitStats(u);
  refillJets(u);
  return u;
}

// What the mech fires, as the battle would: each group { family, min, range, dps }.
function refitGuns(u) {
  const groups = weaponGroups(u);
  const guns = groups.map(g => {
    const s = groups.length > 1 ? g.spec : u.stats;
    return { key: g.key, ids: g.ids, family: refitFamily(moduleOf(u, g.ids[0])), min: 0, range: s.range, damage: s.damage, reload: s.reload, dps: s.damage / s.reload };
  });
  for (const id of modulesWith(u, 'launcher')) {
    const pod = moduleOf(u, id), m = MUNITIONS[pod.munition];
    guns.push({ key: pod.item, ids: [id], pod, family: 'missile', min: m.minRange, range: m.range, damage: m.damage * pod.salvo, reload: pod.reload, dps: m.damage * pod.salvo / pod.reload });
  }
  return guns;
}
const refitDpsAt = (r, d) => r.guns.reduce((sum, g) => sum + (d >= g.min && d <= g.range ? g.dps : 0), 0);

function refitPower(key, fit) {
  const type = mechType(key);
  const upgrades = Object.keys(UPGRADES).reduce((sum, k) => sum + levelOf(key, k) * UPGRADES[k].power, 0);
  const modules = Object.values(fit).reduce((sum, id) => sum + itemPower(id), 0);
  return { upgrades, modules, used: upgrades + modules, supply: POWER_SUPPLY[type] + stockDraw(type) + (ITEMS[fit.reactor]?.supply || 0) };
}

function refitReadout(key, fit = campaignFit(key)) {
  const u = refitUnit(key, fit), guns = refitGuns(u), s = u.stats;
  const r = { key, fit, u, guns, power: refitPower(key, fit) };
  r.dps = Math.max(0, ...guns.map(g => refitDpsAt(r, g.min)));
  r.range = Math.max(0, ...guns.map(g => g.range));
  r.sight = s.sight ?? s.aggro ?? 0;
  r.speed = s.speed;
  r.maxHp = s.maxHp;
  r.jump = jumpRange(u);
  r.cooling = (s.dissipation ?? 1) * (moduleOf(u, 'sink')?.leak ?? MODULE_ROLES.sink.leak) / MODULE_ROLES.sink.leak;
  return r;
}

// The same figures in the shape of unit stats.
function fitStats(key) {
  const r = refitReadout(key), g = r.guns[0];
  return { ...r.u.stats, ...(g && { damage: g.damage, reload: g.reload, range: r.range }) };
}

// Continuous fire at close range under heat.js and the firing rules of game.js.
const refitHeatCache = new Map();
function refitHeat(r) {
  const id = `${dollKey(r.u)}:${r.u.stats.dissipation}:${r.guns.map(g => `${g.damage}/${g.reload}`)}`;
  if (refitHeatCache.has(id)) return refitHeatCache.get(id);
  const u = refitUnit(r.key, r.fit);
  const state = r.guns.map(g => ({ at: 0, last: -1, ammo: g.pod?.ammo ?? 0 }));
  const muzzle = m => moduleOf(u, m).muzzle, parts = {};
  const curve = [0];
  let holdAt = null, dealt = 0, top = 0;
  const steps = Math.round(REFIT.heatTime / REFIT.heatStep);
  for (let i = 0; i < steps; i++) {
    const t = i * REFIT.heatStep;
    r.guns.forEach((g, n) => {
      const st = state[n];
      if (t + 1e-9 < st.at || (g.pod && !st.ammo)) return;
      const live = g.ids.filter(m => isWorking(u, m)), ready = live.filter(m => belowHold(u, m));
      if (ready.length < live.length) holdAt ??= t; // heat costs the mech a shot from here
      if (!ready.length) return;
      const m = ready.find(m => muzzle(m) > st.last) ?? ready[0];
      st.last = muzzle(m);
      addHeat(u, 'module', m, moduleOf(u, m).heat);
      st.at = t + g.reload * (g.ids.length / ready.length);
      if (g.pod) st.ammo -= g.pod.salvo;
      dealt += g.damage;
    });
    top = Math.max(top, heatShare(u));
    heatStep(u, REFIT.heatStep);
    for (const [p, part] of Object.entries(u.body.parts)) parts[p] = Math.max(parts[p] || 0, part.heat);
    if ((i + 1) % REFIT.heatEvery === 0) { curve.push(Math.max(top, heatShare(u))); top = 0; }
  }
  // Each point is the peak of the last few seconds, so single shots don't saw the line.
  const peaks = curve.map((v, i) => i ? Math.max(...curve.slice(Math.max(1, i - 2), i + 1)) : 0);
  const out = { curve: peaks, holdAt, parts, sustained: dealt / REFIT.heatTime };
  if (refitHeatCache.size > 200) refitHeatCache.clear();
  refitHeatCache.set(id, out);
  return out;
}
const refitHoldText = h => h.holdAt == null ? `Never holds fire in ${REFIT.heatTime} s` : `Holds fire after ${Math.max(1, Math.round(h.holdAt))} s`;

// ---- Mounts and offers -----------------------------------------------------------

const REFIT_LABEL = { gunL: 'Left arm', gunR: 'Right arm', cannonL: 'Left arm', cannonR: 'Right arm', rifle: 'Left arm',
  tubesL: 'Left tubes', tubesR: 'Right tubes', gun: 'Gun', jetL: 'Left jet', jetR: 'Right jet', flares: 'Counter', smoke: 'Counter', chaff: 'Counter',
  pod: 'Rockets', pd: 'Defense', bay: 'Drones', sink: 'Heat sink' };
const refitLabel = id => id.startsWith('act') ? 'Legs' : REFIT_LABEL[id] || mountLabel(id);

// One slot per mount; every leg's actuator is the first one's.
function refitSlots(type) {
  const legs = actuatorMounts(type);
  const jet = id => BODIES[type].mounts[id].accepts === 'jet';
  return Object.keys(BODIES[type].mounts).filter(id => !legs.includes(id) || id === legs[0]).sort((a, b) => jet(a) - jet(b));
}
const refitSlotParts = (type, id) => BODIES[type].mounts[id].accepts === 'actuator'
  ? actuatorMounts(type).map(m => BODIES[type].mounts[m].part) : [BODIES[type].mounts[id].part];

function refitWith(key, mount, item) {
  const type = mechType(key), next = { ...campaignFit(key) };
  const ids = BODIES[type].mounts[mount].accepts === 'actuator' ? actuatorMounts(type) : [mount];
  for (const id of ids) if (item) next[id] = item; else delete next[id];
  return next;
}

function refitBlock(key, fit) {
  if (!legalFit(key, fit)) return 'Needs one gun';
  const p = refitPower(key, fit);
  return p.used > p.supply ? `Needs ${p.used - p.supply} power` : '';
}

function refitOffers(key, mount) {
  const slot = BODIES[mechType(key)].mounts[mount], now = campaignFit(key)[mount], out = [];
  const add = (source, item, more = {}) => {
    const fit = refitWith(key, mount, item);
    out.push({ id: `${source}:${more.uid ?? item}`, source, item, fit, ...more, block: refitBlock(key, fit) || more.cost || '' });
  };
  for (const st of scrapStacks()) if (mountFitsItem(key, mount, ITEMS[st.item])) add('store', st.item, { uid: st.rows[0].uid, row: st.rows[0], count: st.rows.length });
  if (slot.stock && slot.stock !== now) add('stock', slot.stock);
  for (const [item, def] of Object.entries(ITEMS)) {
    if (item === now || item === slot.stock || !mountFitsItem(key, mount, def)) continue;
    const short = campaign.credits < def.price ? `Needs ${formatCredits(def.price - campaign.credits)} more` : '';
    if (def.shop && def.price > 0) add('shop', item, { cost: short });
    const b = SCRAP_BUILDS[item];
    if (b) add('scrap', item, { cost: scrapCount() < b.scrap ? `Needs ${b.scrap - scrapCount()} more scrap`
      : campaign.credits < b.credits ? `Needs ${formatCredits(b.credits - campaign.credits)} more` : '' });
  }
  return out;
}

function refitFit(key, mount, o) {
  if (!o || o.block) return false;
  if (o.source === 'store') return fitStore(key, mount, o.uid);
  if (o.source === 'stock') return fitStock(key, mount);
  if (!(o.source === 'shop' ? buyItem(o.item) : buildFromScrap(o.item))) return false;
  return fitStore(key, mount, campaign.stores.at(-1).uid);
}

// ---- Module art ------------------------------------------------------------------

const REFIT_FAMILY = { mg: 'ballistic', cannon: 'ballistic', laser: 'energy', mortar: 'artillery' };
const REFIT_FAMILY_NAME = { ballistic: 'Ballistic', energy: 'Energy', artillery: 'Artillery', missile: 'Missile', gear: 'Gear', core: 'Core' };
const refitFamily = def => !def ? 'none' : def.role === 'weapon' ? REFIT_FAMILY[def.kind] ?? 'ballistic'
  : def.role === 'launcher' ? 'missile' : CORE_ACCEPTS.includes(def.role) ? 'core' : 'gear';

// Silhouettes in a 64 × 24 box, muzzle to the right.
const REFIT_ART = {
  mg: 'M4 9h10v-2h22v3h22v2H36v1h18v2H36v2H22v5h-8v-5H4zM18 3h12v3H18z',
  cannon: 'M2 7h24v3h30V8h6v8h-6v-2H26v3h-8l-3 5h-7l2-5H2zM8 3h12v3H8z',
  laser: 'M2 9h16V6h16v3h28v6H34v3H18v-3H2zM38 6h3v12h-3zM45 6h3v12h-3zM52 7h3v10h-3z',
  mortar: 'M14 22l4-8 24-12 5 9-22 11zM8 22h34v-3H8zM42 1l4-1 6 11-4 1z',
  launcher: 'M12 4h40v16H12zM16 7v3h8V7zM28 7v3h8V7zM40 7v3h8V7zM16 14v3h8v-3zM28 14v3h8v-3zM40 14v3h8v-3zM6 9h5v6H6z',
  flare: 'M14 22l10-14 4 3-10 11zM28 22l4-15 5 1-4 14zM42 22l-1-12 5 0 1 12zM26 1h3v5h-3zM34 0h3v5h-3zM44 4h3v4h-3z',
  chaff: 'M12 6h8v2h-8zM24 3h8v2h-8zM36 7h8v2h-8zM46 3h7v2h-7zM18 12h8v2h-8zM30 13h8v2h-8zM42 12h8v2h-8zM22 18h20v5H22z',
  smoke: 'M14 20a6 6 0 0 1 4-11 8 8 0 0 1 14-4 7 7 0 0 1 12 4 6 6 0 0 1 6 11z',
  droneBay: 'M26 9h12l3 6H23zM30 15h4v5h-4zM12 7h40v2H12zM8 4h16v2H8zM40 4h16v2H40zM15 6h2v2h-2zM47 6h2v2h-2z',
  pd: 'M22 22l4-8h12l4 8zM26 6h12v7H26zM38 7h16v2H38zM38 11h16v2H38z',
  jet: 'M22 2h20v13l-4 3h-12l-4-3zM27 19h10l-5 5zM16 6h5v9h-5zM43 6h5v9h-5z',
  designator: 'M14 7h22v10H14zM36 11h26v2H36zM22 17h6v6h-6zM18 3h12v3H18z',
  reactor: 'M32 1l11 6v10l-11 6-11-6V7zM32 7l-5 3v4l5 3 5-3v-4z',
  sensor: 'M18 4a14 14 0 0 0 20 14zM30 10l8-8 2 2-8 8zM26 17h5v6h-5zM44 6h3v12h-3zM50 9h3v6h-3z',
  sink: 'M16 18h32v5H16zM18 2h4v15h-4zM26 2h4v15h-4zM34 2h4v15h-4zM42 2h4v15h-4z',
  actuator: 'M12 7h22v10H12zM34 10h14v4H34zM48 6h6v12h-6zM8 9h4v6H8z',
};
function refitArt(id) {
  const def = ITEMS[id];
  if (!def) return '<svg class="rf-art" data-family="none" viewBox="0 0 64 24" aria-hidden="true"><path d="M30 6h4v4h4v4h-4v4h-4v-4h-4v-4h4z"/></svg>';
  const d = REFIT_ART[def.kind] ?? REFIT_ART[def.role];
  return `<svg class="rf-art size-${def.size.toLowerCase()}" data-family="${refitFamily(def)}" viewBox="0 0 64 24" aria-hidden="true"><path fill-rule="evenodd" d="${d}"/></svg>`;
}
function refitPips(def) {
  if (!def?.ammo) return '';
  const n = Math.min(def.ammo, REFIT.pips);
  return `<span class="rf-pips" data-family="${refitFamily(def)}" title="${def.ammo} charges" aria-label="${def.ammo} charges">${'<i></i>'.repeat(n)}${def.ammo > n ? `<em>${def.ammo}</em>` : ''}</span>`;
}

const REFIT_NOTE = {
  flare: 'Decoys heat-seeking missiles', chaff: 'Decoys radar missiles', smoke: 'Blocks sight and laser guidance',
  recon: 'Scouts around the mech', picket: 'Watches close around the mech', decoy: 'Draws missiles away',
  spotter: 'Paints targets for laser rockets', relay: 'Shares enemy tracks', loiter: 'Hunts contacts with a warhead', strike: 'Heavy guided strike',
  pd: 'Shoots down missiles and drones', designator: 'Guides laser rockets', reactor: 'Powers the mech', sensor: 'Chassis sensors',
  sink: 'Sheds heat', actuator: 'Drives the legs', sensorLight: 'Optics only, −10% sight',
};
const refitNote = (id, gun) => {
  const def = ITEMS[id];
  if (!def) return 'Nothing fitted';
  if (def.role === 'weapon') return `${REFIT_FAMILY_NAME[refitFamily(def)]} · ${Math.round((gun ?? def).damage)} dmg · ${Math.round((gun ?? def).range)} range`;
  if (def.role === 'launcher') return `${def.salvo} × ${MUNITIONS[def.munition].damage} dmg · ${MUNITIONS[def.munition].range} range`;
  if (def.role === 'jet') return `Thrust ${def.thrust} · fuel ${def.fuel}`;
  return SCRAP_BUILDS[id]?.note ?? REFIT_NOTE[id] ?? REFIT_NOTE[def.kind] ?? REFIT_NOTE[def.role] ?? '';
};
const refitSize = s => s === 'S' ? 'Small' : s === 'M' ? 'Medium' : 'Core';

// ---- Pieces ----------------------------------------------------------------------

const refitNum = (k, v) => k === 'cooling' ? `×${v.toFixed(2)}` : String(Math.round(v));
const refitDiff = (k, a, b) => {
  const d = k === 'cooling' ? Math.round((b - a) * 100) : Math.round(b) - Math.round(a);
  return { d, text: `${d > 0 ? '+' : '−'}${Math.abs(d)}${k === 'cooling' ? '%' : ''}` };
};
const refitTone = d => d > 0 ? 'up' : d < 0 ? 'down' : '';
const refitDeltas = (a, b) => REFIT_STATS.map(([k, label, word]) => ({ k, label, word, ...refitDiff(k, a[k], b[k]) })).filter(x => x.d);

function refitHeadline(o, now, next) {
  const def = ITEMS[o.item];
  const all = refitDeltas(now, next);
  const lead = def.role === 'weapon' || def.role === 'launcher' ? all.find(x => x.k === 'dps') ?? all[0] : all[0];
  const tag = x => `<em class="${refitTone(x.d)}">${x.text} ${x.word}</em>`;
  const other = lead && all.find(x => x.d * lead.d < 0); // the price of a gain, or what a loss buys
  if (lead) return tag(lead) + (other ? ' ' + tag(other) : '');
  const p = next.power.supply - now.power.supply;
  if (p) return `<em class="${refitTone(p)}">${p > 0 ? '+' : '−'}${Math.abs(p)} power</em>`;
  return `<em>${now.fit[refitMount] === o.item ? 'Same' : 'No stat change'}</em>`;
}

const refitPrice = o => o.source === 'store' ? `Stored${o.count > 1 ? ` ×${o.count}` : ''}${o.row.condition < 1 ? ` · ${scrapPct(o.row.condition)}` : ''}`
  : o.source === 'stock' ? 'Stock · free' : o.source === 'shop' ? formatCredits(ITEMS[o.item].price)
  : `${SCRAP_BUILDS[o.item].scrap} scrap + ${formatCredits(SCRAP_BUILDS[o.item].credits)}`;

function refitSlot(key, id, fit) {
  const type = mechType(key), mount = BODIES[type].mounts[id], item = fit[id], def = ITEMS[item];
  const share = mountCondition(key, id, item), on = id === refitMount;
  const cls = `rf-slot${on ? ' on' : ''}${item ? '' : ' vacant'}${def?.rare ? ' rare' : ''}`;
  return `<button class="${cls}" data-action="pick-mount" data-mech="${key}" data-mount="${id}" data-family="${refitFamily(def)}" aria-pressed="${on}">
    <small>${refitLabel(id)}${mount.accepts === 'weapon' ? ` · ${mount.size}` : ''}</small>${refitArt(item)}<b>${itemLabel(item)}</b>${refitPips(def)}${item && share < 0.995
      ? `<span class="rf-wear ${wear(share)}" title="Condition ${scrapPct(share)}"><i style="width:${share * 100}%"></i></span>` : ''}</button>`;
}

function refitStage(key, now) {
  const type = now.u.type, mounts = BODIES[type].mounts, slots = refitSlots(type);
  const side = id => mounts[id].part === 'armL' || id === 'jetL' ? 'left' : mounts[id].part === 'armR' || id === 'jetR' ? 'right'
    : CORE_ACCEPTS.includes(mounts[id].accepts) ? 'core' : 'gear';
  const group = name => `<div class="rf-side ${name}">${slots.filter(id => side(id) === name).map(id => refitSlot(key, id, now.fit)).join('')}</div>`;
  const lit = refitSlotParts(type, refitMount).join(' ');
  const model = refit.look === 'model';
  const look = (id, label) => `<button class="rf-tab" data-action="refit-look" data-choice="${id}" aria-pressed="${refit.look === id}">${label}</button>`;
  const turn = (dir, label, glyph) => `<button class="rf-tab rf-turn" data-action="refit-turn" data-choice="${dir}" aria-label="${label}">${glyph}</button>`;
  return `<section class="rf-stage">
    <div class="rf-looks">${look('diagram', 'Diagram')}${look('heat', 'Heat')}${look('model', 'Model')}${model ? turn(-1, 'Turn left', '◀') + turn(1, 'Turn right', '▶') : ''}
      ${repairCost(key) ? `<button class="small buy" data-action="repair" data-mech="${key}">Repair ${repairLabel(repairCost(key))}</button>` : ''}</div>
    <div class="rf-bay">${group('left')}<div class="rf-figure">${model
      ? `<canvas class="rf-model" width="480" height="600" role="img" aria-label="${UNIT_TYPES[type].name} model. Drag to turn."></canvas>`
      : `<canvas class="doll" width="${DOLL.w * 12}" height="${DOLL.h * 12}" data-type="${type}" data-mech="${key}" data-bay="1" data-lit="${lit}" role="img" aria-label="${UNIT_TYPES[type].name} diagram"></canvas>`}</div>${group('right')}</div>
    ${group('gear')}${group('core')}
  </section>`;
}

function refitDetail(key, now, o, next) {
  const type = now.u.type, slot = BODIES[type].mounts[refitMount], fitted = now.fit[refitMount];
  const item = o ? o.item : fitted, def = ITEMS[item];
  const at = `data-mech="${key}" data-mount="${refitMount}"`;
  const facts = [];
  if (def) {
    facts.push(['Size', refitSize(def.size)]);
    if (def.role === 'weapon') {
      const g = (next ?? now).guns.find(g => g.ids.includes(refitMount));
      facts.push(['Damage', Math.round(g.damage)], ['Reload', `${g.reload} s`], ['Range', Math.round(g.range)], ['Pierce', WEAPONS[def.kind].pen], ['Heat', def.heat]);
    } else if (def.role === 'launcher') {
      const m = MUNITIONS[def.munition];
      facts.push(['Salvo', `${def.salvo}×${m.damage}`], ['Reload', `${def.reload} s`], ['Range', `${m.minRange}–${m.range}`], ['Rounds', def.ammo]);
    } else if (def.ammo) facts.push(['Charges', def.ammo]);
    if (def.power) facts.push(['Power', def.power]);
    if (def.supply) facts.push(['Supply', `+${def.supply}`]);
  }
  let acts = '';
  if (o) {
    const off = o.block ? 'disabled' : '';
    acts = o.source === 'store' ? `<button class="start-button" data-action="fit" ${at} data-uid="${o.uid}" ${off}>Fit</button>`
      : o.source === 'stock' ? `<button class="start-button" data-action="stock" ${at} ${off}>Fit stock</button>`
      : `<button class="start-button" data-action="refit-buy" ${at} data-item="${o.item}" data-choice="${o.id}" ${off}>${o.source === 'shop' ? 'Buy and fit' : 'Build and fit'} ${refitPrice(o)}</button>`;
    acts += '<button class="small" data-action="refit-cancel">Cancel</button>';
    if (o.row) {
      const s = `data-mech="${key}" data-uid="${o.uid}"`, fix = storeRepairCost(o.row);
      acts += (o.row.condition < 1 ? `<button class="small buy" data-action="fix-store" ${s} ${canPayRepair(fix) ? '' : 'disabled'}>Repair ${repairLabel(fix)}</button>` : '')
        + `<button class="small" data-action="sell-store" ${s}>Sell ${formatCredits(sellPrice(o.row))}</button>`
        + `<button class="small" data-action="scrap-store" ${s}>Scrap +${scrapYield(o.item, o.row.condition)}</button>`;
    }
  } else if (fitted && !isCoreMount(type, refitMount)) {
    const why = refitBlock(key, refitWith(key, refitMount, null));
    acts = `<button class="small" data-action="strip" ${at} ${why ? 'disabled' : ''}>${why ? `Remove: ${why.toLowerCase()}` : 'Remove'}</button>`;
  }
  const deltas = o ? refitDeltas(now, next).map(x => `<span class="${refitTone(x.d)}">${x.text} ${x.word}</span>`).join('') : '';
  return `<div class="rf-detail${o ? ' on' : ''}${def?.rare ? ' rare' : ''}" data-family="${refitFamily(def)}">
    <div class="rf-detail-head">${refitArt(item)}<div><small>${o ? 'Preview' : 'Fitted'} · ${refitLabel(refitMount)} ${scrapRareTag(item)}</small><h3>${itemLabel(item)}</h3>
      ${def && !['weapon', 'launcher'].includes(def.role) ? `<span>${refitNote(item)}</span>` : ''}</div></div>
    ${facts.length ? `<dl class="rf-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
    ${deltas ? `<div class="rf-deltas">${deltas}</div>` : ''}
    ${o?.block ? `<div class="rf-why">${o.block}</div>` : ''}
    ${acts ? `<div class="rf-acts">${acts}</div>` : ''}
  </div>`;
}

function refitList(key, now, offers, chosen, next) {
  const cards = offers.map(o => {
    const def = ITEMS[o.item], on = o === chosen, then = on ? next : refitReadout(key, o.fit);
    return `<button class="rf-offer${on ? ' on' : ''}${def.rare ? ' rare' : ''}${o.block ? ' blocked' : ''}" data-action="refit-offer" data-mech="${key}" data-mount="${refitMount}" data-item="${o.item}" data-choice="${o.id}" aria-pressed="${on}">
      ${refitArt(o.item)}<span class="rf-name"><b>${def.name}</b> <small>${scrapRareTag(o.item)}${refitNote(o.item, then.guns.find(g => g.ids.includes(refitMount)))}</small> ${refitPips(def)}</span>
      <span class="rf-side-note">${on ? `<em class="again">${o.block ? 'Blocked' : 'Tap to fit'}</em>` : refitHeadline(o, now, then)} <small class="src-${o.source}">${refitPrice(o)}</small>${o.block ? ` <small class="rf-why">${o.block}</small>` : ''}</span>
    </button>`;
  }).join('');
  return `<section class="rf-list"><h2>${refitLabel(refitMount)}</h2>${refitDetail(key, now, chosen, next)}
    <div class="rf-offers">${cards || '<p class="empty">Nothing else fits here.</p>'}</div></section>`;
}

function refitPowerBar(now, next) {
  const a = now.power, b = (next ?? now).power, n = Math.max(a.supply, b.supply, b.used);
  const cells = Array.from({ length: n }, (_, i) => {
    const kind = i < b.upgrades ? 'upg' : i < b.used ? 'modl' : '';
    const mark = i >= b.supply ? 'over' : i >= a.used && i < b.used ? 'next' : i < a.used && i >= b.used ? 'freed' : '';
    return `<i class="rf-cell ${kind} ${mark}"></i>`;
  }).join('');
  return `<div class="rf-power"><div class="rf-row"><span>Power ${b.used} / ${b.supply}</span><small><i class="rf-cell upg"></i>Upgrades ${b.upgrades} <i class="rf-cell modl"></i>Modules ${b.modules}</small></div>
    <div class="rf-cells">${cells}</div></div>`;
}

function refitBars(now, next) {
  return `<div class="rf-bars">${REFIT_STATS.filter(([k]) => k !== 'jump' || now.jump || next?.jump).map(([k, label]) => {
    const a = now[k], b = next ? next[k] : a, max = Math.max(REFIT.max[k], a, b), pc = v => (v / max * 100).toFixed(1);
    const { d, text } = refitDiff(k, a, b);
    const seg = d ? `<i class="${d > 0 ? 'rf-gain' : 'rf-loss'}" style="left:${pc(Math.min(a, b))}%;width:${pc(Math.abs(b - a))}%"></i>` : '';
    return `<div class="rf-bar" data-stat="${k}"><span>${label}</span><span class="rf-track"><i style="width:${pc(Math.min(a, b))}%"></i>${seg}</span><b>${refitNum(k, b)}</b><em class="${refitTone(d)}">${d ? text : ''}</em></div>`;
  }).join('')}</div>`;
}

// ---- Charts ----------------------------------------------------------------------

const REFIT_CHART = { w: 320, h: 110, l: 26, r: 8, t: 14, b: 16 };
function refitAxes(xMax, yMax) {
  const c = REFIT_CHART;
  return { x: v => +(c.l + v / xMax * (c.w - c.l - c.r)).toFixed(1), y: v => +(c.h - c.b - v / yMax * (c.h - c.t - c.b)).toFixed(1) };
}
const refitSvg = (label, body) => `<svg class="rf-chart" viewBox="0 0 ${REFIT_CHART.w} ${REFIT_CHART.h}" role="img" aria-label="${label}">${body}</svg>`;
const refitReach = list => Math.max(REFIT.reach, Math.ceil(Math.max(0, ...list.flatMap(r => [r.range, r.sight])) / 100) * 100);

function refitRangeChart(now, next) {
  const list = next ? [now, next] : [now], reach = refitReach(list);
  const top = Math.max(10, Math.ceil(Math.max(...list.map(r => r.dps)) / 10) * 10), { x, y } = refitAxes(reach, top);
  const path = r => {
    const edges = [...new Set([0, reach, ...r.guns.flatMap(g => [g.min, g.range])])].sort((a, b) => a - b);
    let d = `M${x(0)} ${y(0)}`;
    for (let i = 0; i < edges.length - 1; i++) {
      const v = y(refitDpsAt(r, (edges[i] + edges[i + 1]) / 2));
      d += `L${x(edges[i])} ${v}L${x(edges[i + 1])} ${v}`;
    }
    return d + `L${x(reach)} ${y(0)}`;
  };
  const sight = x((next ?? now).sight);
  let ticks = '';
  for (let t = 0; t <= reach; t += 100) ticks += `<text x="${x(t)}" y="${REFIT_CHART.h - 3}" text-anchor="middle">${t}</text>`;
  const pods = list.some(r => r.guns.some(g => g.pod));
  return `<div class="rf-panel"><div class="rf-row"><span>DPS over distance</span>${refitLegend(next)}</div>
    ${refitSvg(`Damage per second over distance, up to ${Math.round(now.dps)}`, `<path class="rf-axis" d="M${x(0)} ${y(top)}V${y(0)}H${x(reach)}"/>
      <text x="${x(0) - 4}" y="${y(top) + 4}" text-anchor="end">${top}</text><text x="${x(0) - 4}" y="${y(0)}" text-anchor="end">0</text>${ticks}
      <path class="rf-fill" d="${path(now)}Z"/><path class="rf-chart-now" d="${path(now)}"/>${next ? `<path class="rf-chart-next" d="${path(next)}"/>` : ''}
      <path class="rf-sight" d="M${sight} ${y(top) - 2}V${y(0)}"/><text class="rf-sight-t" x="${sight}" y="9" text-anchor="${sight > 270 ? 'end' : 'middle'}">Sight</text>`)}
    ${pods ? '<small class="rf-foot">Includes rockets while they last</small>' : ''}</div>`;
}
const refitLegend = next => next ? '<small class="rf-legend"><i></i>Now <i class="n"></i>Preview</small>' : '';

function refitHeatChart(now, next) {
  const a = refitHeat(now), b = next && refitHeat(next), { x, y } = refitAxes(REFIT.heatTime, 1);
  const path = h => h.curve.map((v, i) => `${i ? 'L' : 'M'}${x(i / (h.curve.length - 1) * REFIT.heatTime)} ${y(v)}`).join('');
  let ticks = '';
  for (let t = 0; t <= REFIT.heatTime; t += 5) ticks += `<text x="${x(t)}" y="${REFIT_CHART.h - 3}" text-anchor="${t === REFIT.heatTime ? 'end' : 'middle'}">${t} s</text>`;
  const shown = b ?? a;
  return `<div class="rf-panel"><div class="rf-row"><span>Heat, ${REFIT.heatTime} s of fire</span><small class="${shown.holdAt == null ? '' : 'hot'}">${refitHoldText(shown)}</small></div>
    ${refitSvg(`Heat over ${REFIT.heatTime} seconds. ${refitHoldText(shown)}`, `<path class="rf-axis" d="M${x(0)} ${y(1)}V${y(0)}H${x(REFIT.heatTime)}"/>
      <path class="rf-hold" d="M${x(0)} ${y(HEAT.hold)}H${x(REFIT.heatTime)}"/><text x="${x(0) - 4}" y="${y(1) + 4}" text-anchor="end">100</text><text x="${x(0) - 4}" y="${y(0)}" text-anchor="end">0</text>${ticks}
      <path class="rf-fill heat" d="${path(a)}L${x(REFIT.heatTime)} ${y(0)}Z"/><path class="rf-chart-now" d="${path(a)}"/>${b ? `<path class="rf-chart-next" d="${path(b)}"/>` : ''}`)}
    <small class="rf-foot">Sustained ${Math.round(shown.sustained)} dps${b && Math.round(b.sustained) !== Math.round(a.sustained) ? `, now ${Math.round(a.sustained)}` : ''}</small></div>`;
}

// ---- Lance -----------------------------------------------------------------------

const refitHas = (r, test) => Object.values(modulesOf(r.u)).some(test);
function refitGaps(keys) {
  const all = keys.map(k => refitReadout(k)), gaps = [];
  const any = test => all.some(r => refitHas(r, test));
  if (!all.some(r => r.range >= REFIT.long)) gaps.push(`No long range (${REFIT.long}+)`);
  if (!any(m => m.role === 'cm' || m.role === 'pd')) gaps.push('No countermeasures');
  if (any(m => m.role === 'launcher' && MUNITIONS[m.munition].guidance === 'laser') && !any(m => m.role === 'designator' || (m.role === 'droneBay' && m.kind === 'spotter')))
    gaps.push('Laser rockets without a designator');
  if (all.length && all.every(r => r.guns.every(g => g.family === 'artillery'))) gaps.push('No close-range guns');
  return gaps;
}

function refitLance() {
  const keys = lanceIds(), all = keys.map(k => refitReadout(k)), reach = refitReach(all);
  const pc = v => (v / reach * 100).toFixed(1), total = { guns: all.flatMap(r => r.guns) };
  const edges = [...new Set([0, ...total.guns.flatMap(g => [g.min, g.range])])].sort((a, b) => a - b);
  const segs = edges.slice(0, -1).map((e, i) => ({ from: e, to: edges[i + 1], v: refitDpsAt(total, (e + edges[i + 1]) / 2) }));
  const top = Math.max(1, ...segs.map(s => s.v));
  const rows = all.map(r => {
    const type = r.u.type, gear = Object.values(modulesOf(r.u)).filter(m => ['cm', 'pd', 'droneBay', 'designator'].includes(m.role));
    return `<button class="rf-lrow" data-action="refit-pick" data-mech="${r.key}">
      ${dollCanvas(`data-type="${type}" data-mech="${r.key}"`)}
      <span class="rf-lname"><b>${UNIT_TYPES[type].name}</b><small>${Math.round(r.dps)} dps · ${Math.round(r.range)} range</small><small>${gear.map(m => m.name).join(', ') || 'No support gear'}</small></span>
      <span class="rf-lanes">${r.guns.map(g => `<i class="rf-band" data-family="${g.family}" style="left:${pc(g.min)}%;width:${pc(g.range - g.min)}%" title="${itemLabel(g.key)}: ${Math.round(g.dps)} dps"></i>`).join('')}<s style="left:${pc(r.sight)}%" title="Sight ${Math.round(r.sight)}"></s></span>
    </button>`;
  }).join('');
  let ticks = '';
  for (let t = 0; t <= reach; t += 100) ticks += `<span style="left:${pc(t)}%">${t}</span>`;
  const gaps = refitGaps(keys);
  return `<section class="rf-lance">
    <div class="rf-gaps">${gaps.length ? gaps.map(g => `<span class="gap">${g}</span>`).join('') : '<span class="ok">Range and defense covered</span>'}</div>
    <div class="rf-lrow rf-total"><span></span><span class="rf-lname"><b>Whole lance</b><small>${Math.round(top)} dps peak</small></span>
      <span class="rf-sum">${segs.map(s => `<i style="left:${pc(s.from)}%;width:${pc(s.to - s.from)}%;height:${(s.v / top * 100).toFixed(1)}%" title="${Math.round(s.v)} dps"></i>`).join('')}</span></div>
    ${rows}
    <div class="rf-lrow rf-scale"><span></span><span></span><span class="rf-ticks">${ticks}</span></div>
    <div class="rf-key">${['ballistic', 'energy', 'artillery', 'missile'].map(f => `<span data-family="${f}"><i></i>${REFIT_FAMILY_NAME[f]}</span>`).join('')}<span><s></s>Sight</span></div>
  </section>`;
}

function refitStorage(key) {
  const mounts = refitSlots(mechType(key)).map(id => `<button class="rf-tab" data-action="pick-mount" data-mech="${key}" data-mount="${id}" aria-pressed="${id === refitMount}">${refitLabel(id)}</button>`).join('');
  return `<section class="racks rf-storage"><h2>Stores · fitting to ${refitLabel(refitMount)}</h2><div class="rf-mounts">${mounts}</div>${scrapStoresHtml(key)}${scrapBuildsHtml(key)}<h2>Shop</h2>${shopHtml(key, { lead: '' })}</section>`;
}

// ---- Screen ----------------------------------------------------------------------

function openRefit(key) {
  Object.assign(refit, { view: 'fit', offer: null, sheet: 'list' });
  showRefit(key);
}
function pickRefitMount(key, mount) {
  const legs = actuatorMounts(mechType(key));
  refitType = key;
  refitMount = legs.includes(mount) ? legs[0] : mount;
  Object.assign(refit, { offer: null, sheet: 'list' });
  showRefit(key);
}

function showRefit(key) {
  phase = 'lab';
  const type = mechType(key);
  if (key !== refitType || !refitMount || !BODIES[type].mounts[refitMount]) { refitMount = firstGunMount(key); refit.offer = null; }
  refitType = key;
  const back = mode === 'run' && !campaign.contract;
  const nav = onRunHub() ? runNav('lab') : screenNav(`<button class="start-button" data-action="lab" data-focus>Back to lab</button>
      <button class="secondary" data-action="${back ? 'starmap' : 'brief'}">${back ? 'Star map' : 'Briefing'}</button>`);
  const keys = lanceIds().includes(key) ? lanceIds() : [...lanceIds(), key];
  const chips = keys.map(id => `<button class="rf-chip" data-action="refit-pick" data-mech="${id}" aria-pressed="${id === key}">${dollCanvas(`data-type="${mechType(id)}" data-mech="${id}"`)}<span>${UNIT_TYPES[mechType(id)].name}</span></button>`).join('');
  const view = (id, label) => `<button class="rf-tab" data-action="refit-view" data-choice="${id}" aria-pressed="${refit.view === id}">${label}</button>`;
  let body, now = refitReadout(key), shown = now;
  if (refit.view === 'lance') body = refitLance();
  else if (refit.view === 'storage') body = refitStorage(key);
  else {
    const offers = refitOffers(key, refitMount), chosen = offers.find(o => o.id === refit.offer) ?? null;
    if (!chosen) refit.offer = null;
    const next = chosen && refitReadout(key, chosen.fit);
    shown = next ?? now;
    const sheet = (id, label) => `<button class="rf-tab" data-action="refit-sheet" data-choice="${id}" aria-pressed="${refit.sheet === id}">${label}</button>`;
    body = `<div class="hangar" data-sheet="${refit.sheet}">${refitStage(key, now)}
      <div class="rf-sheet"><div class="rf-sheet-tabs">${sheet('list', 'Modules')}${sheet('stats', 'Stats')}</div>
        ${refitList(key, now, offers, chosen, next)}
        <section class="rf-stats">${refitPowerBar(now, next)}${refitBars(now, next)}${refitRangeChart(now, next)}${refitHeatChart(now, next)}</section></div></div>`;
  }
  const kept = ['.rf-list', '.rf-stats', '.rf-sheet'].map(s => [s, dialog.querySelector(s)?.scrollTop || 0]);
  const focus = refit.focus;
  refit.focus = null;
  showScreen(`${nav}<div class="refit" data-view="${refit.view}">
    <header class="rf-head"><h1>Refit ${UNIT_TYPES[type].name}</h1>
      <div class="rf-purse"><span><small>Credits</small><b>${formatCredits(campaign.credits)}</b></span><span class="scrap-stat"><small>Scrap</small><b>${scrapCount()}</b></span></div></header>
    <div class="rf-tools"><div class="rf-chips">${chips}</div>
      <div class="rf-views">${view('fit', 'Fit')}${view('lance', 'Lance')}${view('storage', `Storage ${campaign.stores.length}`)}<button class="rf-tab go" data-action="refit-range" data-mech="${key}">Test range</button></div></div>
    ${body}</div>`, true);
  for (const [s, top] of kept) { const el = dialog.querySelector(s); if (el && top) el.scrollTop = top; }
  if (focus) dialog.querySelector(focus)?.focus({ preventScroll: true });
  if (refit.reveal) { refit.reveal = false; dialog.querySelector('.rf-detail')?.scrollIntoView?.({ block: 'nearest' }); }
  for (const c of dialog.querySelectorAll('canvas.doll')) {
    const u = previewMech(c.dataset.mech || c.dataset.type, c.dataset.type);
    if (c.dataset.bay) drawRefitDoll(c, u, shown);
    else drawDoll(c, u);
  }
  drawRefitModel(shown.u);
  for (const spec of dialog.querySelectorAll('.racks .part .spec')) {
    const card = spec.parentElement.getBoundingClientRect();
    const left = card.right + 6 + 250 > innerWidth - 8;
    spec.style.left = left ? 'auto' : 'calc(100% + 6px)';
    spec.style.right = left ? 'calc(100% + 6px)' : 'auto';
  }
}

// ---- Diagram and model -----------------------------------------------------------

const refitMix = (a, b, t) => '#' + [1, 3, 5].map(i => {
  const p = parseInt(a.slice(i, i + 2), 16), q = parseInt(b.slice(i, i + 2), 16);
  return Math.round(p + (q - p) * t).toString(16).padStart(2, '0');
}).join('');

function drawRefitDoll(c, u, shown) {
  const g = c.getContext('2d'), { shapes } = dollLayout(u), lit = refitSlotParts(u.type, refitMount);
  const heat = refitHeat(shown).parts, hot = refit.look === 'heat';
  g.setTransform(c.width / DOLL.w, 0, 0, c.height / DOLL.h, 0, 0);
  g.clearRect(0, 0, DOLL.w, DOLL.h);
  g.lineJoin = 'round';
  const order = Object.keys(shapes).sort((a, b) => lit.includes(a) - lit.includes(b));
  for (const id of order) {
    const p = u.body.parts[id], share = p.state === 'ok' ? p.hp / p.max : 0, on = lit.includes(id);
    const warm = clamp(heat[id] / (hot ? 36 : 60), 0, 1);
    let fill = refitMix('#1b2650', PALETTE.signal, warm * (hot ? 1 : 0.45)), line = refitMix('#8c9ed3', PALETTE.signal, warm * (hot ? 1 : 0.5));
    if (hot && warm > 0.7) fill = refitMix(PALETTE.signal, PALETTE.alert, (warm - 0.7) / 0.3);
    if (!hot && share < 0.995) { line = share < DOLL.criticalAt ? DOLL.critical : DOLL.worn; fill = refitMix('#1b2650', line, 0.35); }
    if (on) { line = PALETTE.key; if (!hot) fill = refitMix('#1b2650', PALETTE.key, 0.55); }
    for (const pts of shapes[id]) {
      tracePath(g, pts);
      g.fillStyle = fill; g.fill();
      g.strokeStyle = line; g.lineWidth = on ? 0.4 : 0.22;
      g.setLineDash(p.state === 'severed' ? [1, 1] : []);
      g.stroke();
    }
    g.setLineDash([]);
  }
}

function refitInside([x, y], pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

// A tap on the diagram, in doll units: the part's first mount, or its next one.
function refitTap(x, y) {
  const u = previewMech(refitType), { shapes, frames } = dollLayout(u);
  const slots = refitSlots(u.type);
  const on = part => slots.filter(id => refitSlotParts(u.type, id).includes(part));
  const parts = Object.keys(shapes).filter(p => on(p).length);
  const gap = p => { const [fx, fy, w, h] = frames[p]; return Math.hypot(Math.max(fx - x, 0, x - fx - w), Math.max(fy - y, 0, y - fy - h)); };
  const hit = parts.filter(p => shapes[p].some(pts => refitInside([x, y], pts))).sort((a, b) => (a === 'torso') - (b === 'torso'))[0]
    ?? parts.filter(p => gap(p) < 3).sort((a, b) => gap(a) - gap(b) || frames[a][2] * frames[a][3] - frames[b][2] * frames[b][3])[0];
  if (!hit) return null;
  const ids = on(hit), next = ids[(ids.indexOf(refitMount) + 1) % ids.length];
  pickRefitMount(refitType, next);
  return next;
}

function refitModelFaces(u) {
  const pose = { ...dollPose(u), lanceId: u.lanceId, heading: refit.yaw, torso: refit.yaw };
  const size = UNIT_TYPES[u.type].size;
  pendingBoxes = [];
  drawMech(pose, size, RIGS[u.type], heraldryColors(pose));
  const faces = pendingBoxes.sort((a, b) => a.depth - b.depth).flatMap(b => b.faces);
  pendingBoxes = [];
  return { faces, size, top: RIGS[u.type].topHeight * size };
}

function drawRefitModel(u) {
  const c = dialog.querySelector('canvas.rf-model');
  if (!c) return;
  refit.shown = u;
  const g = c.getContext('2d'), { faces, size, top } = refitModelFaces(u);
  const k = Math.min(c.width / (size * 3.5), c.height / (top + size * 1.8));
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, c.width, c.height);
  g.setTransform(k, 0, 0, k, c.width / 2, c.height / 2 + top * k / 2);
  g.strokeStyle = 'rgba(140,158,211,.35)'; g.lineWidth = 1.5 / k;
  g.beginPath(); g.ellipse(0, 0, size * 1.4, size * 0.7, 0, 0, 2 * PI); g.stroke();
  for (const f of faces) {
    g.fillStyle = g.strokeStyle = shade(f.color, f.light * 1.15);
    g.lineWidth = 1 / k;
    tracePath(g, f.points); g.fill(); g.stroke();
  }
}

dialog.addEventListener('click', e => {
  const c = e.target.closest?.('canvas[data-bay]');
  if (!c?.dataset.bay) return;
  const r = c.getBoundingClientRect(), k = Math.min(r.width / DOLL.w, r.height / DOLL.h);
  refitTap((e.clientX - r.left - (r.width - DOLL.w * k) / 2) / k, (e.clientY - r.top - (r.height - DOLL.h * k) / 2) / k);
});
dialog.addEventListener('pointerdown', e => {
  const c = e.target.closest?.('canvas.rf-model');
  if (!c) return;
  refit.drag = { x: e.clientX, yaw: refit.yaw };
  c.setPointerCapture?.(e.pointerId);
});
dialog.addEventListener('pointermove', e => {
  if (!refit.drag) return;
  refit.yaw = refit.drag.yaw + (e.clientX - refit.drag.x) * 0.012;
  drawRefitModel(refit.shown);
});
for (const end of ['pointerup', 'pointercancel']) dialog.addEventListener(end, () => { refit.drag = null; });

// ---- Test range ------------------------------------------------------------------
// One mech against unarmed turrets. Nothing is settled or saved.

const TEST_RANGE = {
  name: 'Test range', conditions: { hour: 'noon', air: 'dust' }, briefing: '', reward: 0, hp: 4000,
  map: { seed: 4242, biome: { rock: 2, water: -1, scrub: 2 }, roads: [], clearings: [[30, 24, 14]] },
  start: [[24, 24]],
  spawns: [['turret', 28, 24, 'dummy'], ['turret', 32, 21, 'dummy'], ['turret', 36, 26, 'dummy']],
  objectives: [{ primary: true, type: 'range', text: 'Damage dealt' }],
};
const rangeDps = () => testRange.first == null ? 0 : testRange.dealt / Math.max(1, missionTime - testRange.first);

function armDummy(u) {
  u.stats = { ...u.stats, name: 'Target', maxHp: TEST_RANGE.hp, range: 0, bounty: 0 };
  u.hp = TEST_RANGE.hp;
  u.armor = { front: 0, side: 0, rear: 0, top: 0 };
  u.heading = u.torso = PI;
}

OBJECTIVE_TYPES.range = {
  fields: [],
  label: () => testRange ? ` ${Math.round(testRange.dealt)}` : '',
  check: () => {
    if (!testRange) return null;
    for (const u of units) if (u.tag === 'dummy' && u.hp < TEST_RANGE.hp / 2) u.hp = TEST_RANGE.hp;
    if (missionTime >= testRange.paint) { testRange.paint = missionTime + 0.5; renderTestRange(); }
    return null;
  },
};
on('damage', e => {
  if (!testRange || e.target.tag !== 'dummy') return;
  testRange.first ??= missionTime;
  testRange.dealt += e.amount;
});

function renderTestRange() {
  tourPanel.hidden = false;
  const text = `${Math.round(testRange.dealt)} damage · ${Math.round(rangeDps())} dps`;
  if (!tourHtml.includes('data-range')) {
    tourPanel.innerHTML = tourHtml = `<p class="kicker"><span>Test range</span><em>No cost</em></p>
      <p class="do"></p><p class="tip">Pick a target. Damage here never carries over.</p>
      <div class="acts"><button class="secondary" data-range="reset">Reset</button><button class="secondary" data-range="leave">Back to refit</button></div>`;
  }
  const line = tourPanel.querySelector('.do');
  if (line) line.textContent = text;
}
tourPanel.addEventListener('click', e => {
  const b = e.target.closest?.('[data-range]');
  if (!b || !testRange || phase !== 'play') return;
  b.blur();
  if (b.dataset.range === 'reset') startTestRange(testRange.key); else leaveTestRange();
});

function startTestRange(key) {
  testRange = { key, dealt: 0, first: null, paint: 0 };
  aiming = -1; follow = -1; jumpArmed = false;
  startMission({ ...TEST_RANGE, lance: [key] }, upgradedStats);
  const u = playerUnits()[0];
  u.heading = u.torso = 0;
  u.ultAt = 0;
  for (const d of units) if (d.tag === 'dummy') armDummy(d);
  explored.fill(1);
  updateFog();
  updateSenses(PLAYER, true);
  const mid = tileSpot([28, 24]);
  centerCameraAt(mid.x, mid.y);
  phase = 'play';
  overlay.hidden = true;
  renderTestRange();
  updateHud();
}

function leaveTestRange() {
  const { key } = testRange;
  testRange = null;
  aiming = -1; follow = -1; jumpArmed = false;
  units = []; shots = []; missiles = []; clouds = []; drones = []; beams = []; crates = []; objectives = [];
  selected = new Set();
  tourHtml = '';
  renderTour();
  showRefit(key);
}

// ---- Actions ---------------------------------------------------------------------

const refitAct = (act, focus) => b => {
  const d = b.dataset;
  refit.focus = focus?.(d) ?? null;
  act(d);
  showRefit(d.mech || refitType);
};
const refitChosen = d => refitOffers(d.mech || refitType, d.mount || refitMount).find(o => o.id === d.choice);
const REFIT_ACTIONS = {
  'refit-view': refitAct(d => { refit.view = d.choice; refit.offer = null; }, d => `[data-action="refit-view"][data-choice="${d.choice}"]`),
  'refit-look': refitAct(d => { refit.look = d.choice; }, d => `[data-action="refit-look"][data-choice="${d.choice}"]`),
  'refit-sheet': refitAct(d => { refit.sheet = d.choice; }),
  'refit-turn': refitAct(d => { refit.yaw += +d.choice * REFIT.turn; }, d => `[data-action="refit-turn"][data-choice="${d.choice}"]`),
  'refit-cancel': refitAct(() => { refit.offer = null; }),
  'refit-offer': refitAct(d => {
    const o = refitChosen(d);
    if (refit.offer === d.choice && o && !o.block) { refitFit(d.mech, d.mount, o); refit.offer = null; refit.focus = null; }
    else { refit.offer = d.choice; refit.reveal = true; }
  }, d => `[data-action="refit-offer"][data-choice="${d.choice}"]`),
  'refit-buy': refitAct(d => { if (refitFit(d.mech, d.mount, refitChosen(d))) refit.offer = null; }),
  'refit-range': b => startTestRange(b.dataset.mech || refitType),
  'range-leave': () => { if (testRange) leaveTestRange(); },
};
