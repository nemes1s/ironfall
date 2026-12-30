// Campaign: progress between missions, credits, the mech lab, and the screens
// shown between battles (briefing, lab, debrief).

const SAVE_KEY = 'ironfall-campaign';

const newCampaign = () => ({
  mission: 0,
  credits: STARTING_CREDITS,
  upgrades: Object.fromEntries(ROSTER.map(type => [type, {}])), // type -> {upgradeKey: level}
  stores: [],
  loadouts: Object.fromEntries(ROSTER.map(type => [type, stockFit(type)])),
  fitted: Object.fromEntries(ROSTER.map(type => [type, {}])),
  damage: {},
  ship: blankShip(),
  shipStores: [],
});

// Progress lives in this browser only. If storage is unavailable the campaign
// still works, it just won't survive closing the page.
function loadCampaign() {
  return savedCampaign() ?? newCampaign();
}
function savedCampaign() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (saved && saved.upgrades && MISSIONS[saved.mission]) return saved;
  } catch {}
  return null;
}
function saveCampaign() {
  if (mode === 'coop' || mode === 'duel' || mode === 'tour') return;
  if (mode === 'run') { saveRun(); return; }
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(campaign)); } catch {}
}
let campaign = loadCampaign();

const currentMission = () => mode === 'run'
  ? (campaign.contract?.mission ?? campaign.board?.[0]?.mission ?? MISSIONS[0])
  : mode === 'tour' ? TOUR : mode === 'duel' ? duelGround : MISSIONS[campaign.mission];
const formatCredits = n => `${Math.round(n).toLocaleString('en-US')} cr`;

// ---- Upgrades -------------------------------------------------------------------

const levelOf = (type, key) => campaign.upgrades[type]?.[key] || 0;
const itemPower = id => ITEMS[id]?.power || 0;
const chassisOf = key => typeof mechType === 'function' ? mechType(key) : key;
const stockDraw = type => Object.values(stockFit(chassisOf(type))).reduce((sum, id) => sum + itemPower(id), 0);
const fitDraw = type => Object.values(campaignFit(type)).reduce((sum, id) => sum + itemPower(id), 0);
const powerSupply = type => POWER_SUPPLY[chassisOf(type)] + stockDraw(type) + (ITEMS[campaignFit(type).reactor]?.supply || 0);
const powerUsed = type => Object.keys(UPGRADES).reduce((sum, key) => sum + levelOf(type, key) * UPGRADES[key].power, 0) + fitDraw(type);

function upgradedStats(key) {
  const type = chassisOf(key);
  const base = UNIT_TYPES[type], bonus = up => levelOf(key, up) * UPGRADES[up].perLevel;
  const stats = {
    ...base,
    maxHp: Math.round(base.maxHp * (1 + bonus('armor'))),
    damage: base.damage * (1 + bonus('weapons')),
    range: base.range * (1 + bonus('targeting')),
    sight: base.sight * (1 + bonus('targeting')),
    speed: base.speed * (1 + bonus('actuators')),
    twist: 1 + bonus('actuators'),
    dissipation: 1 + bonus('cooling'),
  };
  const pilot = typeof pilotBonus === 'function' ? pilotBonus(key) : 0;
  if (pilot) {
    stats.damage *= 1 + pilot;
    stats.sight *= 1 + pilot * 0.5;
  }
  return stats;
}

// Why an upgrade can't be bought right now, or '' if it can.
function buyBlocker(type, key) {
  const level = levelOf(type, key), upgrade = UPGRADES[key];
  if (level >= MAX_UPGRADE_LEVEL) return 'Fully upgraded';
  if (powerUsed(type) + upgrade.power > powerSupply(type)) return 'Not enough power';
  if (campaign.credits < upgrade.cost[level]) return 'Not enough credits';
  return '';
}

function buyUpgrade(type, key) {
  if (buyBlocker(type, key)) return;
  const level = levelOf(type, key);
  campaign.credits -= UPGRADES[key].cost[level];
  campaign.upgrades[type][key] = level + 1;
  saveCampaign();
}

function sellUpgrade(type, key) {
  const level = levelOf(type, key);
  if (!level) return;
  campaign.upgrades[type][key] = level - 1;
  campaign.credits += UPGRADES[key].cost[level - 1];
  saveCampaign();
}

// ---- Screens ------------------------------------------------------------------

const screenNav = buttons => `<nav class="screen-nav" aria-label="Between battles">${buttons}</nav>`;

const runOptions = document.getElementById('options-run');
runOptions.hidden = true;
runOptions.addEventListener('click', e => {
  if (!e.target.closest('button[data-action="modes"]')) return;
  optionsPanel.hidePopover?.();
  showModeSelect();
});

function showScreen(html, wide = false) {
  overlay.hidden = false;
  dialog.classList.toggle('wide', wide);
  const before = dialog.querySelector('h1')?.textContent;
  dialog.innerHTML = html;
  const hub = html.includes('run-tabs');
  dialog.classList.toggle('hub', hub);
  runOptions.hidden = !hub;
  runOptions.innerHTML = hub ? `<small>Contract Run · Seed ${campaign.seed}</small><button class="secondary" data-action="modes">Modes</button>` : '';
  // A new screen opens at its title, even where the focused button is further down.
  if (dialog.querySelector('h1')?.textContent !== before) overlay.scrollTop = 0;
  dialog.querySelector('[data-focus]')?.focus({ preventScroll: true });
}

const statCard = (label, value, kind = 'stat-card') =>
  `<article class="${kind} fr"><small>${label}</small><b>${value}</b></article>`;
const cardGrid = html => `<div class="card-grid">${html}</div>`;

// Categories in reading order; `mouse` or `touch` shows by pointer, `both` always.
const HELP = {
  Selection: {
    mouse: [['Select', 'Click a mech, or drag a box'], ['Pick', '1–4, twice to centre'], ['Add', 'Shift + 1–4, or Shift-click'], ['All', 'Q']],
    touch: [['Select', 'Tap a mech'], ['Box', 'Hold, then drag'], ['All', 'All button']],
  },
  Orders: {
    mouse: [
      ['Move', 'Click the ground'], ['Attack', 'Click an enemy or a barrel'], ['Stop', 'X'],
      ['Power', 'F, then click where'], ['Jump', 'J, then click a landing'],
    ],
    touch: [['Move', 'Tap the ground'], ['Attack', 'Tap an enemy or barrel'], ['Power', 'Power, then tap the ground']],
  },
  Systems: {
    mouse: [['Override', 'H, fire through heat'], ['Silent', 'E'], ['Hold CM', 'C']],
    touch: [['Hold CM', 'Keeps CM from firing']],
  },
  Screen: {
    mouse: [['Map', 'WASD, drag, minimap'], ['Zoom', 'Wheel'], ['Find', 'V'], ['Follow', 'Click a selected card'], ['Pause', 'Space or Esc']],
    touch: [['Map', 'Drag'], ['Zoom', 'Pinch'], ['Follow', 'Tap a selected card']],
  },
  Mechs: {
    both: [
      ['Mortar', 'Needs a spotter'], ['Lancer', 'Hits hardest far away'],
      ['Hare', 'Sees furthest'], ['Bulwark', 'Soaks fire'],
    ],
  },
  Field: { both: [['Barrels', 'Explode and hurt nearby'], ['Crates', 'Wrecks sometimes drop them']] },
};
const helpCard = (kind, title, text) =>
  `<article class="help-card fr ${kind}"><b>${title}</b><span>${text}</span></article>`;
function controlsHelp() {
  const cards = (kind, list = []) => list.map(([title, text]) => helpCard(kind, title, text)).join('');
  return `<div class="help">${Object.entries(HELP).map(([name, { mouse, touch, both }]) =>
    `<section><h3>${name}</h3>${cardGrid(cards('mouse-help', mouse) + cards('touch-help', touch) + cards('', both))}</section>`).join('')}</div>`;
}

function objectiveRows(list) {
  return cardGrid(list.map(o => `
    <article class="obj-card fr${o.primary ? ' primary' : ''}">
      <small>${!o.primary ? 'Side' : o.group ? 'Either' : o.after ? `Stage ${list.filter(p => p.primary).indexOf(o) + 1}` : o.id && list.some(p => p.after?.includes(o.id)) ? 'Stage 1' : 'Primary'}</small>
      <span>${o.text}${o.deadline ? ` before ${formatTime(o.deadline)}` : ''}</span>
      ${o.reward ? `<b>+${formatCredits(o.reward)}</b>` : ''}
    </article>`).join(''));
}

// Builds the mission's battlefield (it shows behind the briefing) and describes it.
function showBriefing() {
  if (mode === 'tour') return startTour();
  phase = 'brief';
  if (mode === 'run' && !campaign.contract) return showStarMap();
  const m = currentMission();
  if (!m) { if (mode === 'run') return showStarMap(); return showModeSelect(); }
  startMission(m, upgradedStats);
  const run = mode === 'run' && campaign.contract;
  fromBriefing = true;
  const chips = lanceIds().map(id => {
    const type = mechType(id);
    return `<span class="chip fr">${dollCanvas(`data-type="${type}" data-mech="${id}"`)}<span>${UNIT_TYPES[type].name}</span></span>`;
  }).join('');
  showScreen(`
    <p class="kicker"><span>Briefing</span><em>${run ? `${campaign.contractsWon} won · ${FACTIONS[run.employer].name}` : `Mission ${campaign.mission + 1} of ${MISSIONS.length}`}</em></p>
    <h1>${m.name}</h1>
    <p class="conditions">${conditionsLabel(m)}</p>
    ${screenNav(`
      <button class="start-button" data-action="deploy" data-focus>Deploy lance</button>
      <button class="secondary" data-action="lab">Mech lab</button>
      <button class="secondary" data-action="yard">Ship yard</button>
      ${run ? '<button class="secondary" data-action="hangar">Hangar</button><button class="secondary" data-action="starmap">Star map</button>' : ''}`)}
    ${shipStripHtml()}
    <div class="lance-strip">${chips}</div>
    <h2>Situation</h2>
    <article class="info-card fr">${m.briefing}</article>
    <h2>Objectives</h2>
    ${objectiveRows(m.objectives)}
    ${m.intel?.length ? `<h2>Intel</h2>${cardGrid(m.intel.map(([title, text]) => helpCard('intel', title, text)).join(''))}` : ''}
    <h2>Pay</h2>
    ${cardGrid(
      statCard('Reward', formatCredits(m.reward), 'pay-card')
      + statCard('Bounty', 'Per kill', 'pay-card')
      + statCard('Credits', formatCredits(campaign.credits)),
    )}
    <details><summary>Controls and info</summary>${controlsHelp()}</details>
    ${run ? '' : '<button class="link" data-action="restart">Restart campaign</button>'}`);
  // On a wide window the briefing is a column on the right: centre the lance in what is left.
  const column = dialog.getBoundingClientRect().width;
  if (column < viewW) centerCameraOn([...selected], (viewW - column) / 2);
  for (const canvas of dialog.querySelectorAll('canvas.doll')) {
    const key = canvas.dataset.mech || canvas.dataset.type, type = canvas.dataset.type, stats = upgradedStats(key);
    drawDoll(canvas, { id: 0, type, team: PLAYER, stats, body: buildBody(type, stats, spawnFit(key)) });
  }
}

function showLab() {
  phase = 'lab';
  const cards = lanceIds().map(key => {
    const type = mechType(key);
    const base = UNIT_TYPES[type], now = upgradedStats(key), used = powerUsed(key), supply = powerSupply(key);
    const rows = Object.entries(UPGRADES).map(([up, upgrade]) => {
      const level = levelOf(key, up), blocker = buyBlocker(key, up), maxed = level >= MAX_UPGRADE_LEVEL;
      return `
        <li>
          <div class="upgrade-name">${icon(up)}<span><b>${upgrade.name}</b><small>${upgrade.effect} · ${upgrade.power} power</small></span></div>
          <span class="pips" aria-label="Level ${level} of ${MAX_UPGRADE_LEVEL}">${Array.from({ length: MAX_UPGRADE_LEVEL }, (_, i) => (i < level ? '<i class="on"></i>' : '<i></i>')).join('')}</span>
          <button class="small" data-action="sell" data-mech="${key}" data-upgrade="${up}" ${level ? '' : 'disabled'}
            aria-label="Remove a level of ${upgrade.name} from ${base.name}">−</button>
          <button class="small buy" data-action="buy" data-mech="${key}" data-upgrade="${up}" ${blocker ? 'disabled' : ''}
            title="${blocker}" aria-label="Buy ${upgrade.name} for ${base.name}">${maxed ? 'Max' : formatCredits(upgrade.cost[level])}</button>
        </li>`;
    }).join('');
    return `
      <section class="mech fr">
        <header>
          ${dollCanvas(`data-type="${type}" data-mech="${key}"`)}
          <div>
            <h3>${base.name} <small>${base.role}</small></h3>
            <div class="power"><span>${icon('power')}Power ${used} / ${supply}</span><div class="meter"><i style="width:${used / supply * 100}%"></i></div></div>
          </div>
        </header>
        <ul>${rows}</ul>
        <button class="secondary" data-action="refit" data-mech="${key}">Refit</button>
        ${repairCost(key) ? `<button class="small buy" data-action="repair" data-mech="${key}">Repair ${formatCredits(repairCost(key))}</button>` : ''}
        <dl class="stats">${[
          ['health', 'Health', now.maxHp], ['damage', 'Damage', now.damage.toFixed(1)], ['range', 'Range', Math.round(now.range)],
          ['speed', 'Speed', Math.round(now.speed)], ['reload', 'Reload', `${now.reload.toFixed(2)} s`], ['cooling', 'Cooling', `×${now.dissipation.toFixed(2)}`],
        ].map(([key, label, value]) => `<div><dt>${icon(key)}${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
      </section>`;
  }).join('');
  showScreen(`
    ${onRunHub() ? `<p class="kicker"><span>Contract Run</span><em>Hangar ${campaign.hangar.length} / ${hangarCap()}</em></p>` : ''}
    <h1>Mech lab</h1>
    ${onRunHub() ? runNav('lab') : screenNav(`<button class="start-button" data-action="${mode === 'run' && !campaign.contract ? 'starmap' : 'brief'}" data-focus>${mode === 'run' && !campaign.contract ? 'Back to star map' : 'Back to briefing'}</button>
      <button class="secondary" data-action="yard">Ship yard</button>
      <button class="secondary" data-action="heraldry">Heraldry</button>
      <button class="secondary" data-action="logo">Logo</button>`)}
    ${cardGrid(
      statCard('Credits', formatCredits(campaign.credits))
      + statCard('Power', 'Upgrade draws supply')
      + statCard('Refund', 'Full on remove'),
    )}
    <div class="lab">${cards}</div>`, true);
  for (const canvas of dialog.querySelectorAll('canvas.doll')) { // each mech as it will deploy
    const key = canvas.dataset.mech || canvas.dataset.type, type = canvas.dataset.type, stats = upgradedStats(key);
    drawDoll(canvas, { id: 0, type, team: PLAYER, stats, body: buildBody(type, stats, spawnFit(key)) }); // no unit has id 0
  }
}

const MOUNT_LABEL = {
  reactor: 'Reactor', sensor: 'Sensors', sink: 'Heat sink', actL: 'L actuator', actR: 'R actuator',
  gunL: 'L gun', gunR: 'R gun', cannonL: 'L cannon', cannonR: 'R cannon', rifle: 'Rifle',
  tubesL: 'L tubes', tubesR: 'R tubes', gun: 'Gun', pod: 'Pod', designator: 'Designator',
  flares: 'Flares', bay: 'Drone bay', smoke: 'Smoke', pd: 'Point defense', chaff: 'Chaff',
};
const mountLabel = id => MOUNT_LABEL[id] || id;
const itemLabel = id => ITEMS[id]?.name || 'Empty';

function fitStats(key) {
  const type = mechType(key);
  const now = upgradedStats(key), fit = campaignFit(key);
  const guns = Object.values(fit).map(id => ITEMS[id]).filter(item => item?.role === 'weapon');
  if (!guns.length) return now;
  return {
    ...now,
    damage: guns.reduce((s, g) => s + g.damage, 0) / guns.length * (now.damage / UNIT_TYPES[type].damage),
    range: Math.max(...guns.map(g => g.range)) * (now.range / UNIT_TYPES[type].range),
    reload: Math.min(...guns.map(g => g.reload)),
  };
}

let refitType = 'hare';
let refitMount = null;
const firstGunMount = key => {
  const type = mechType(key);
  return Object.entries(BODIES[type].mounts).find(([, m]) => m.accepts === 'weapon')?.[0]
    || Object.keys(BODIES[type].mounts)[0];
};
const mountFitsItem = (key, mountId, item) => {
  const mount = BODIES[mechType(key)].mounts[mountId];
  return !!(item && mount && item.role === mount.accepts && SIZE_RANK[item.size] <= SIZE_RANK[mount.size] && bayKindOk(item, mount));
};
const mountCondition = (type, id, item) => campaign.fitted[type]?.[id]?.condition ?? (item ? 1 : 0);
function previewMech(key, type = mechType(key)) {
  const stats = upgradedStats(key);
  const u = { id: 0, type, lanceId: key, team: PLAYER, stats, body: buildBody(type, stats, spawnFit(key)) };
  applyCondition(u);
  applyFittedCondition(u);
  return u;
}
function salvageReport() {
  const rec = lastSalvage.recovered, lost = lastSalvage.lost;
  if (!rec.length && !lost.length) return `<h2>Salvage</h2>${cardGrid(statCard('Salvage', 'None recovered', 'result-card'))}`;
  return `<h2>Salvage</h2>${cardGrid(
    rec.map(s => statCard(itemLabel(s.item), Math.round(s.condition * 100) + '%', 'result-card')).join('')
    + lost.map(id => statCard('Lost', itemLabel(id), 'result-card')).join(''),
  )}`;
}

function showRefit(type) {
  phase = 'lab';
  const chassis = mechType(type);
  if (type !== refitType || !refitMount || !BODIES[chassis].mounts[refitMount]) refitMount = firstGunMount(type);
  refitType = type;
  const fit = campaignFit(type), used = powerUsed(type), supply = powerSupply(type), now = fitStats(type);
  const selected = BODIES[chassis].mounts[refitMount], fitted = fit[refitMount];
  const chips = lanceIds().map(id => {
    const chassisId = mechType(id);
    return `<button class="chip fr${id === type ? ' on' : ''}" data-action="refit-pick" data-mech="${id}">
      ${dollCanvas(`data-type="${chassisId}" data-mech="${id}"`)}<span>${UNIT_TYPES[chassisId].name}</span>
    </button>`;
  }).join('');
  const byPart = {};
  for (const [id, mount] of Object.entries(BODIES[chassis].mounts)) (byPart[mount.part] ??= []).push([id, mount]);
  const bays = Object.keys(BODIES[chassis].parts).filter(part => byPart[part]).map(part => `
    <section class="bay">
      <h2>${PART_NAMES[part] || part}</h2>
      ${byPart[part].map(([id, mount]) => {
        const item = fit[id], share = mountCondition(type, id, item);
        return `<button class="mount fr${id === refitMount ? ' on' : ''}" data-action="pick-mount" data-mech="${type}" data-mount="${id}">
          ${icon(mount.accepts)}<b>${mountLabel(id)}</b>
          <span>${itemLabel(item)}</span>
          <i class="meter"><i style="width:${share * 100}%"></i></i>
          <small>${item ? Math.round(share * 100) + '%' : '—'} · ${mount.size}</small>
        </button>`;
      }).join('')}
    </section>`).join('');
  const stock = selected.stock && fitted !== selected.stock
    ? `<button class="small" data-action="stock" data-mech="${type}" data-mount="${refitMount}">Stock</button>` : '';
  const empty = !isCoreMount(chassis, refitMount) && fitted
    ? `<button class="small" data-action="strip" data-mech="${type}" data-mount="${refitMount}">Empty</button>` : '';
  const stores = campaign.stores.map(s => {
    const item = ITEMS[s.item], ok = mountFitsItem(type, refitMount, item);
    const face = `${icon(item?.role)}<b>${itemLabel(s.item)}</b><small>${item?.size || ''} · ${Math.round(s.condition * 100)}%</small>
      <i class="meter"><i style="width:${s.condition * 100}%"></i></i>`;
    return `<article class="mod fr${ok ? '' : ' dim'}">
      ${ok ? `<button class="mod-fit" data-action="fit" data-mech="${type}" data-mount="${refitMount}" data-uid="${s.uid}">${face}</button>`
        : `<div class="mod-fit">${face}</div>`}
      <div class="mod-acts">
        ${s.condition < 1 ? `<button class="small buy" data-action="fix-store" data-mech="${type}" data-uid="${s.uid}">Repair</button>` : ''}
        <button class="small" data-action="sell-store" data-mech="${type}" data-uid="${s.uid}">Sell ${formatCredits(Math.floor((item?.price || 0) / 2))}</button>
      </div>
    </article>`;
  }).join('') || '<p class="empty">No spare modules.</p>';
  const shop = Object.entries(ITEMS).filter(([, item]) => item.shop && item.price > 0).map(([id, item]) => `
    <button class="mod shop fr" data-action="shop" data-mech="${type}" data-item="${id}" ${campaign.credits < item.price ? 'disabled' : ''}>
      ${icon(item.role)}<b>${item.name}</b>
      <small>${item.size} · ${item.power || 0} power</small>
      <em>${formatCredits(item.price)}</em>
    </button>`).join('');
  showScreen(`
    ${onRunHub() ? '<p class="kicker"><span>Mech lab</span><em>Refit</em></p>' : ''}
    <h1>Refit ${UNIT_TYPES[chassis].name}</h1>
    ${onRunHub() ? runNav('lab') : screenNav(`<button class="start-button" data-action="lab" data-focus>Back to lab</button>
      <button class="secondary" data-action="${mode === 'run' && !campaign.contract ? 'starmap' : 'brief'}">${mode === 'run' && !campaign.contract ? 'Star map' : 'Briefing'}</button>`)}
    <div class="lance-strip">${chips}</div>
    ${cardGrid(
      statCard('Credits', formatCredits(campaign.credits))
      + statCard('Power', `${used} / ${supply}`)
      + statCard('Stock', 'Free to refit'),
    )}
    <div class="power hangar-power"><span>${icon('power')}Power ${used} / ${supply}</span><div class="meter"><i style="width:${supply ? used / supply * 100 : 0}%"></i></div></div>
    <div class="hangar">
      <div class="bays">${bays}</div>
      <section class="bay-doll">
        ${dollCanvas(`data-type="${chassis}" data-mech="${type}" data-bay="1"`)}
        <div class="slot-acts">${stock}${empty}</div>
        ${repairCost(type) ? `<button class="small buy" data-action="repair" data-mech="${type}">Repair mech ${formatCredits(repairCost(type))}</button>` : ''}
        <dl class="stats">${[
          ['health', 'Health', now.maxHp], ['damage', 'Damage', now.damage.toFixed(1)], ['range', 'Range', Math.round(now.range)],
          ['speed', 'Speed', Math.round(now.speed)], ['reload', 'Reload', `${now.reload.toFixed(2)} s`], ['cooling', 'Cooling', `×${now.dissipation.toFixed(2)}`],
        ].map(([key, label, value]) => `<div><dt>${icon(key)}${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
      </section>
      <section class="racks">
        <h2>Stores</h2>
        <div class="mods">${stores}</div>
        <h2>Shop</h2>
        <div class="mods">${shop}</div>
      </section>
    </div>`, true);
  for (const canvas of dialog.querySelectorAll('canvas.doll')) drawDoll(canvas, previewMech(canvas.dataset.mech || canvas.dataset.type, canvas.dataset.type));
}

function togglePause() {
  if (mode === 'coop') { coopTogglePause(); return; }
  if (mode === 'duel') { toggleDuelMenu(); return; }
  if (phase === 'paused') { phase = 'play'; overlay.hidden = true; return; }
  if (phase !== 'play') return;
  phase = 'paused';
  drag = null; // letting go of the mouse now must not give an order
  showScreen(`
    <h1>Paused</h1>
    ${screenNav(`<button class="start-button" data-action="resume" data-focus>Resume</button>${mode === 'tour' ? '<button class="secondary" data-action="tour-leave">Leave tour</button>' : ''}`)}
    ${controlsHelp()}`, true);
}

// Called by the simulation when the lance is wiped out or the primaries are done.
function endMission(won) {
  if (phase !== 'play') return;
  phase = 'over';
  if (won) SOUNDS.victory(); else SOUNDS.defeat();
  const m = currentMission(), time = formatTime(missionTime);
  if (won) settleObjectives();
  if (mode === 'coop') { emit('missionEnd', { mission: m, won }); endCoopBattle(won); return; }
  if (mode === 'tour') { emit('missionEnd', { mission: m, won }); endTour(won); return; }
  if (won) {
    snapshotLance(); recoverSalvage();
    if (mode === 'run') { settleRunLance(true); settleCrewBattle(); settleCrewUpkeep(); refreshHirePool(); }
    wearShip('battle');
    if (typeof grantLogoWin === 'function') grantLogoWin();
  }
  emit('missionEnd', { mission: m, won });
  if (!won) {
    if (mode === 'run') {
      if (settleRunLance(false)) {
        endRun();
        showRunOver();
        return;
      }
      campaign.contract = null;
      saveRun();
      showStarMap();
      return;
    }
    const why = !playerUnits().length ? 'All four down' : playerUnits().every(stranded) ? 'Cannot walk' : 'No guns left';
    showScreen(`
      <h1>Lance lost</h1>
      ${cardGrid(
        statCard('Cause', why, 'result-card')
        + statCard('Time', time, 'result-card')
        + statCard('Earned', 'Nothing', 'result-card')
        + statCard('Lance', 'As before', 'result-card')
        + (option('difficulty') === 'easy' ? '' : statCard('Difficulty', 'Options, top right', 'result-card')),
      )}
      <div class="actions">
        <button class="start-button" data-action="brief" data-focus>Retry mission</button>
        <button class="secondary" data-action="lab">Mech lab</button>
      </div>`);
    return;
  }

  const lines = [
    ['Mission reward', m.reward, 'done'],
    ...objectives.filter(o => !o.primary).map(o => [o.text, o.status === 'done' ? o.reward : 0, o.status]),
    [`Bounty from ${kills} kills`, bounty, 'done'],
  ];
  const earned = lines.reduce((sum, [, amount]) => sum + amount, 0);
  campaign.credits += earned;
  if (mode === 'run') {
    const hired = campaign.contract;
    saveCampaign();
    if (!fightableHangar().length) { endRun(); showRunOver(); return; }
    finishContractWin();
    showScreen(`
      <h1>Contract complete</h1>
      ${cardGrid(
        statCard('Drop', m.name, 'result-card')
        + statCard('Time', time, 'result-card')
        + statCard('Lance', `${playerUnits().length} / ${lanceSize()}`, 'result-card')
        + statCard('Standing with', FACTIONS[hired?.employer]?.name ?? 'Employers', 'result-card'),
      )}
      <table class="payout">${lines.map(([label, amount, status]) => `
        <tr class="${status}"><td>${label}</td><td>${status === 'done' ? '+' + formatCredits(amount) : 'missed'}</td></tr>`).join('')}
        <tr class="total"><td>Earned</td><td>+${formatCredits(earned)}</td></tr>
      </table>
      ${cardGrid(statCard('Credits', formatCredits(campaign.credits), 'result-card'))}
      ${salvageReport()}
      <div class="actions">
        <button class="start-button" data-action="starmap" data-focus>Star map</button>
        <button class="secondary" data-action="lab">Mech lab</button>
      </div>`);
    return;
  }
  const last = campaign.mission === MISSIONS.length - 1;
  if (!last) campaign.mission++;
  saveCampaign();

  showScreen(`
    <h1>${last ? 'Campaign complete' : 'Mission complete'}</h1>
    ${cardGrid(
      statCard('Drop', m.name, 'result-card')
      + statCard('Time', time, 'result-card')
      + statCard('Standing', `${playerUnits().length} / ${lanceSize()}`, 'result-card')
      + statCard('Credits', formatCredits(campaign.credits), 'result-card'),
    )}
    <table class="payout">${lines.map(([label, amount, status]) => `
      <tr class="${status}"><td>${label}</td><td>${status === 'done' ? '+' + formatCredits(amount) : 'missed'}</td></tr>`).join('')}
      <tr class="total"><td>Earned</td><td>+${formatCredits(earned)}</td></tr>
    </table>
    ${salvageReport()}
    <div class="actions">
      ${last
        ? `<button class="start-button" data-action="restart-now" data-focus>New campaign</button>
           <button class="secondary" data-action="brief">Replay ${m.name}</button>`
        : `<button class="start-button" data-action="brief" data-focus>Next mission</button>
           <button class="secondary" data-action="lab">Mech lab</button>`}
    </div>`);
}

// All screen buttons are re-rendered, so listen on the dialog itself.
dialog.addEventListener('click', e => {
  const button = e.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const { action, mech, upgrade } = button.dataset;

  if (Object.hasOwn(COOP_ACTIONS, action)) COOP_ACTIONS[action](button);
  else if (Object.hasOwn(TOUR_ACTIONS, action)) TOUR_ACTIONS[action]();
  else if (action === 'deploy') { phase = 'play'; overlay.hidden = true; centerCameraOn([...selected]); }
  else if (action === 'resume') togglePause();
  else if (action === 'brief') showBriefing();
  else if (action === 'lab') showLab();
  else if (action === 'campaign') enterCampaign();
  else if (action === 'new-run') { if (loadRun()) showModeSelect('new-run'); else startRun(); }
  else if (action === 'new-run-now') startRun();
  else if (action === 'continue-run') continueRun();
  else if (action === 'restart-campaign') showModeSelect('restart-campaign');
  else if (action === 'modes') showModeSelect();
  else if (action === 'starmap') showStarMap();
  else if (action === 'yard') showShipYard();
  else if (action === 'hangar') showHangar();
  else if (action === 'crew') showCrew();
  else if (action === 'hire-crew') { hireCrew(button.dataset.crew); showCrew(); }
  else if (action === 'dismiss-crew') { dismissCrew(button.dataset.crew); showCrew(); }
  else if (action === 'assign-pilot') { assignPilot(button.dataset.mech, button.dataset.crew); showCrew(); }
  else if (action === 'buy-mech') { buyMarketMech(button.dataset.stock); if (dialog.querySelector('h1')?.textContent === 'Hangar') showHangar(); else showStarMap(); }
  else if (action === 'sell-mech') { sellHangarMech(button.dataset.mech); showHangar(); }
  else if (action === 'deploy-mech') { toggleDeploy(button.dataset.mech); showHangar(); }
  else if (action === 'ship-mount') { shipMount = button.dataset.mount; showShipYard(); }
  else if (action === 'ship-fit') { fitShipStore(+button.dataset.uid, button.dataset.mount); showShipYard(); }
  else if (action === 'ship-shop') { buyShipItem(button.dataset.item); showShipYard(); }
  else if (action === 'ship-repair') { repairShip(); showShipYard(); }
  else if (action === 'ship-fix') { repairShipModule(button.dataset.mount); showShipYard(); }
  else if (action === 'buy-ship') { buyShip(button.dataset.ship); showShipYard(); }
  else if (action === 'jump') showJump();
  else if (action === 'diplomacy') showDiplomacy();
  else if (action === 'travel') { travelTo(button.dataset.world); showStarMap(); }
  else if (action === 'petition') { openFactionTalk(button.dataset.faction, 'petition'); }
  else if (action === 'broker') { openFactionTalk(localRivals()[0], 'broker'); }
  else if (action === 'take') { const job = campaign.board.find(c => c.id === button.dataset.contract); if (job) openFactionTalk(job.employer, 'take', job.id); }
  else if (action === 'talk-choice') applyTalkChoice(button.dataset.choice);
  else if (action === 'crew-talk') openCrewTalk(button.dataset.crew);
  else if (action === 'heraldry') showHeraldry();
  else if (action === 'logo') showLogo();
  else if (action === 'wear-logo') { wearLogo(button.dataset.slot, button.dataset.item); showLogo(); }
  else if (action === 'buy-skin') { buyHeraldry('skin', button.dataset.item); showHeraldry(); }
  else if (action === 'buy-holo') { buyHeraldry('holo', button.dataset.item); showHeraldry(); }
  else if (action === 'wear-skin') { equipHeraldry(button.dataset.mech, 'skin', button.dataset.item); showHeraldry(); }
  else if (action === 'wear-holo') { equipHeraldry(button.dataset.mech, 'holo', button.dataset.item); showHeraldry(); }
  else if (action === 'refit' || action === 'refit-pick') showRefit(mech);
  else if (action === 'pick-mount') { refitMount = button.dataset.mount; showRefit(mech); }
  else if (action === 'shop') { buyItem(button.dataset.item); showRefit(mech || lanceIds()[0]); }
  else if (action === 'fit') { fitStore(mech, button.dataset.mount, +button.dataset.uid); showRefit(mech); }
  else if (action === 'stock') { fitStock(mech, button.dataset.mount); showRefit(mech); }
  else if (action === 'strip') { stripMount(mech, button.dataset.mount); showRefit(mech); }
  else if (action === 'sell-store') { sellStore(+button.dataset.uid); showRefit(mech || refitType); }
  else if (action === 'fix-store') { repairStore(+button.dataset.uid); showRefit(mech || refitType); }
  else if (action === 'repair') { repairMech(mech); if (dialog.querySelector('h1')?.textContent.startsWith('Refit')) showRefit(mech); else showLab(); }
  else if (action === 'buy' || action === 'sell') {
    (action === 'buy' ? buyUpgrade : sellUpgrade)(mech, upgrade);
    showLab();
    // Keep keyboard focus on the same button, or its neighbour if it became disabled.
    const same = dialog.querySelector(`[data-action="${action}"][data-mech="${mech}"][data-upgrade="${upgrade}"]`);
    const other = dialog.querySelector(`[data-action="${action === 'buy' ? 'sell' : 'buy'}"][data-mech="${mech}"][data-upgrade="${upgrade}"]`);
    (same && !same.disabled ? same : other)?.focus();
  }
  else if (action === 'restart') { // ask twice: this erases progress
    button.textContent = 'Click again to erase all progress';
    button.dataset.action = 'restart-now';
  }
  else if (action === 'restart-now') { mode = 'campaign'; campaign = newCampaign(); saveCampaign(); showBriefing(); }
});
