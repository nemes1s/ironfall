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
});

// Progress lives in this browser only. If storage is unavailable the campaign
// still works, it just won't survive closing the page.
function loadCampaign() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (saved && saved.upgrades && MISSIONS[saved.mission]) return saved;
  } catch {}
  return newCampaign();
}
function saveCampaign() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(campaign)); } catch {}
}
let campaign = loadCampaign();

const currentMission = () => MISSIONS[campaign.mission];
const formatCredits = n => `${Math.round(n).toLocaleString('en-US')} cr`;

// ---- Upgrades -------------------------------------------------------------------

const levelOf = (type, key) => campaign.upgrades[type]?.[key] || 0;
const itemPower = id => ITEMS[id]?.power || 0;
const stockDraw = type => Object.values(stockFit(type)).reduce((sum, id) => sum + itemPower(id), 0);
const fitDraw = type => Object.values(campaignFit(type)).reduce((sum, id) => sum + itemPower(id), 0);
const powerSupply = type => POWER_SUPPLY[type] + stockDraw(type) + (ITEMS[campaignFit(type).reactor]?.supply || 0);
const powerUsed = type => Object.keys(UPGRADES).reduce((sum, key) => sum + levelOf(type, key) * UPGRADES[key].power, 0) + fitDraw(type);

function upgradedStats(type) {
  const base = UNIT_TYPES[type], bonus = key => levelOf(type, key) * UPGRADES[key].perLevel;
  return {
    ...base,
    maxHp: Math.round(base.maxHp * (1 + bonus('armor'))),
    damage: base.damage * (1 + bonus('weapons')),
    range: base.range * (1 + bonus('targeting')),
    sight: base.sight * (1 + bonus('targeting')),
    speed: base.speed * (1 + bonus('actuators')),
    twist: 1 + bonus('actuators'),
    dissipation: 1 + bonus('cooling'),
  };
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

function showScreen(html, wide = false) {
  overlay.hidden = false;
  dialog.classList.toggle('wide', wide);
  const before = dialog.querySelector('h1')?.textContent;
  dialog.innerHTML = html;
  // A new screen opens at its title, even where the focused button is further down.
  if (dialog.querySelector('h1')?.textContent !== before) overlay.scrollTop = 0;
  dialog.querySelector('[data-focus]')?.focus({ preventScroll: true });
}

const controlsHelp = () => document.getElementById('controls-help').innerHTML;

function objectiveRows(list) {
  return `<ul class="objectives">${list.map(o => `
    <li class="${o.primary ? 'primary' : ''}">
      <span>${o.text}</span>
      ${o.reward ? `<b>+${formatCredits(o.reward)}</b>` : ''}
    </li>`).join('')}</ul>`;
}

// Builds the mission's battlefield (it shows behind the briefing) and describes it.
function showBriefing() {
  phase = 'brief';
  const m = currentMission();
  startMission(m, upgradedStats);
  showScreen(`
    <p class="kicker"><span>Briefing</span><em>Mission ${campaign.mission + 1} of ${MISSIONS.length}</em></p>
    <h1>${m.name}</h1>
    <p class="conditions">${conditionsLabel(m)}</p>
    <h2>Situation</h2>
    <p>${m.briefing}</p>
    <h2>Objectives</h2>
    ${objectiveRows(m.objectives)}
    <h2>Pay</h2>
    <p>Mission reward <b>${formatCredits(m.reward)}</b>, plus a bounty for every enemy destroyed. You have <b>${formatCredits(campaign.credits)}</b>.</p>
    <div class="actions">
      <button class="start-button" data-action="deploy" data-focus>Deploy lance</button>
      <button class="secondary" data-action="lab">Mech lab</button>
    </div>
    <details><summary>Controls</summary>${controlsHelp()}</details>
    <button class="link" data-action="restart">Restart campaign</button>`);
  // On a wide window the briefing is a column on the right: centre the lance in what is left.
  const column = dialog.getBoundingClientRect().width;
  if (column < viewW) centerCameraOn([...selected], (viewW - column) / 2);
}

function showLab() {
  phase = 'lab';
  const cards = ROSTER.map(type => {
    const base = UNIT_TYPES[type], now = upgradedStats(type), used = powerUsed(type), supply = powerSupply(type);
    const rows = Object.entries(UPGRADES).map(([key, upgrade]) => {
      const level = levelOf(type, key), blocker = buyBlocker(type, key), maxed = level >= MAX_UPGRADE_LEVEL;
      return `
        <li>
          <div class="upgrade-name">${icon(key)}<span><b>${upgrade.name}</b><small>${upgrade.effect} · ${upgrade.power} power</small></span></div>
          <span class="pips" aria-label="Level ${level} of ${MAX_UPGRADE_LEVEL}">${Array.from({ length: MAX_UPGRADE_LEVEL }, (_, i) => (i < level ? '<i class="on"></i>' : '<i></i>')).join('')}</span>
          <button class="small" data-action="sell" data-mech="${type}" data-upgrade="${key}" ${level ? '' : 'disabled'}
            aria-label="Remove a level of ${upgrade.name} from ${base.name}">−</button>
          <button class="small buy" data-action="buy" data-mech="${type}" data-upgrade="${key}" ${blocker ? 'disabled' : ''}
            title="${blocker}" aria-label="Buy ${upgrade.name} for ${base.name}">${maxed ? 'Max' : formatCredits(upgrade.cost[level])}</button>
        </li>`;
    }).join('');
    return `
      <section class="mech fr">
        <header>
          ${dollCanvas(`data-type="${type}"`)}
          <div>
            <h3>${base.name} <small>${base.role}</small></h3>
            <div class="power"><span>${icon('power')}Power ${used} / ${supply}</span><div class="meter"><i style="width:${used / supply * 100}%"></i></div></div>
          </div>
        </header>
        <ul>${rows}</ul>
        <button class="secondary" data-action="refit" data-mech="${type}">Refit</button>
        ${repairCost(type) ? `<button class="small buy" data-action="repair" data-mech="${type}">Repair ${formatCredits(repairCost(type))}</button>` : ''}
        <dl class="stats">${[
          ['health', 'Health', now.maxHp], ['damage', 'Damage', now.damage.toFixed(1)], ['range', 'Range', Math.round(now.range)],
          ['speed', 'Speed', Math.round(now.speed)], ['reload', 'Reload', `${now.reload.toFixed(2)} s`], ['cooling', 'Cooling', `×${now.dissipation.toFixed(2)}`],
        ].map(([key, label, value]) => `<div><dt>${icon(key)}${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
      </section>`;
  }).join('');
  showScreen(`
    <h1>Mech lab</h1>
    <p>You have <b class="credits">${formatCredits(campaign.credits)}</b>. Each upgrade draws power from the mech's supply. Removing one refunds it in full.</p>
    <div class="lab">${cards}</div>
    <div class="actions"><button class="start-button" data-action="brief" data-focus>Back to briefing</button></div>`, true);
  for (const canvas of dialog.querySelectorAll('canvas.doll')) { // each mech as it will deploy
    const type = canvas.dataset.type, stats = upgradedStats(type);
    drawDoll(canvas, { id: 0, type, team: PLAYER, stats, body: buildBody(type, stats, spawnFit(type)) }); // no unit has id 0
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

function fitStats(type) {
  const now = upgradedStats(type), fit = campaignFit(type);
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
function salvageReport() {
  const rec = lastSalvage.recovered, lost = lastSalvage.lost;
  if (!rec.length && !lost.length) return '<h2>Salvage</h2><p>No modules recovered.</p>';
  return `<h2>Salvage</h2><ul class="stores">${rec.map(s => `<li>${itemLabel(s.item)} · ${Math.round(s.condition * 100)}%</li>`).join('')}${lost.map(id => `<li>Lost: ${itemLabel(id)}</li>`).join('')}</ul>`;
}

function showRefit(type) {
  phase = 'lab';
  refitType = type;
  const fit = campaignFit(type), used = powerUsed(type), supply = powerSupply(type), now = fitStats(type);
  const mounts = Object.entries(BODIES[type].mounts).map(([id, mount]) => {
    const item = fit[id], rec = campaign.fitted[type]?.[id];
    const cond = rec ? Math.round(rec.condition * 100) + '%' : (item ? '100%' : '—');
    const storeFits = campaign.stores.filter(s => {
      const it = ITEMS[s.item];
      return it && it.role === mount.accepts && SIZE_RANK[it.size] <= SIZE_RANK[mount.size];
    }).map(s => `<button class="small" data-action="fit" data-mech="${type}" data-mount="${id}" data-uid="${s.uid}">${itemLabel(s.item)} ${Math.round(s.condition * 100)}%</button>`).join('');
    const stock = mount.stock && item !== mount.stock
      ? `<button class="small" data-action="stock" data-mech="${type}" data-mount="${id}">Stock</button>` : '';
    const empty = !CORE_MOUNTS.includes(id) && item
      ? `<button class="small" data-action="strip" data-mech="${type}" data-mount="${id}">Empty</button>` : '';
    return `<li data-mount="${id}"><div><b>${mountLabel(id)}</b><small>${itemLabel(item)} · ${cond} · ${mount.size}</small></div>${storeFits}${stock}${empty}</li>`;
  }).join('');
  const stores = campaign.stores.map(s => `
    <li>
      <span>${itemLabel(s.item)} · ${Math.round(s.condition * 100)}%</span>
      ${s.condition < 1 ? `<button class="small buy" data-action="fix-store" data-mech="${type}" data-uid="${s.uid}">Repair</button>` : ''}
      <button class="small" data-action="sell-store" data-mech="${type}" data-uid="${s.uid}">Sell ${formatCredits(Math.floor((ITEMS[s.item]?.price || 0) / 2))}</button>
    </li>`).join('') || '<li>No spare modules.</li>';
  const shop = Object.entries(ITEMS).filter(([, item]) => item.shop && item.price > 0).map(([id, item]) => `
    <li>
      <span>${item.name} · ${item.size} · ${item.power || 0} power</span>
      <button class="small buy" data-action="shop" data-mech="${type}" data-item="${id}" ${campaign.credits < item.price ? 'disabled' : ''}>${formatCredits(item.price)}</button>
    </li>`).join('');
  showScreen(`
    <h1>Refit ${UNIT_TYPES[type].name}</h1>
    <p>You have <b class="credits">${formatCredits(campaign.credits)}</b>. Power ${used} / ${supply}. Stock modules are free to refit.</p>
    <div class="refit">
      <section>
        <h2>Mounts</h2>
        <ul class="mounts">${mounts}</ul>
        ${repairCost(type) ? `<button class="small buy" data-action="repair" data-mech="${type}">Repair mech ${formatCredits(repairCost(type))}</button>` : ''}
        <dl class="stats">${[
          ['health', 'Health', now.maxHp], ['damage', 'Damage', now.damage.toFixed(1)], ['range', 'Range', Math.round(now.range)],
          ['speed', 'Speed', Math.round(now.speed)], ['reload', 'Reload', `${now.reload.toFixed(2)} s`], ['cooling', 'Cooling', `×${now.dissipation.toFixed(2)}`],
        ].map(([key, label, value]) => `<div><dt>${icon(key)}${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
      </section>
      <section>
        <h2>Stores</h2>
        <ul class="stores">${stores}</ul>
        <h2>Shop</h2>
        <ul class="stores">${shop}</ul>
      </section>
    </div>
    <div class="actions">
      <button class="start-button" data-action="lab" data-focus>Back to lab</button>
      <button class="secondary" data-action="brief">Briefing</button>
    </div>`, true);
}

function togglePause() {
  if (phase === 'paused') { phase = 'play'; overlay.hidden = true; return; }
  if (phase !== 'play') return;
  phase = 'paused';
  drag = null; // letting go of the mouse now must not give an order
  showScreen(`
    <h1>Paused</h1>
    ${controlsHelp()}
    <div class="actions"><button class="start-button" data-action="resume" data-focus>Resume</button></div>`);
}

// Called by the simulation when the lance is wiped out or the primaries are done.
function endMission(won) {
  if (phase !== 'play') return;
  phase = 'over';
  if (won) SOUNDS.victory(); else SOUNDS.defeat();
  const m = currentMission(), time = formatTime(missionTime);
  if (won) settleObjectives();
  if (won) { snapshotLance(); recoverSalvage(); }
  emit('missionEnd', { mission: m, won });
  if (!won) {
    showScreen(`
      <h1>Lance lost</h1>
      <p>${!playerUnits().length ? 'All four mechs are down' : playerUnits().every(stranded) ? 'Your last mechs can no longer walk' : 'Your last mechs have no guns left'} after ${time}. Nothing is earned; your credits and upgrades are as they were before the mission.</p>
      ${option('difficulty') === 'easy' ? '' : '<p>Too tough? Pick an easier difficulty in Options, at the top right.</p>'}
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
  const last = campaign.mission === MISSIONS.length - 1;
  if (!last) campaign.mission++;
  saveCampaign();

  showScreen(`
    <h1>${last ? 'Campaign complete' : 'Mission complete'}</h1>
    <p>${m.name} won in ${time} with ${playerUnits().length} of ${ROSTER.length} mechs standing.</p>
    <table class="payout">${lines.map(([label, amount, status]) => `
      <tr class="${status}"><td>${label}</td><td>${status === 'done' ? '+' + formatCredits(amount) : 'missed'}</td></tr>`).join('')}
      <tr class="total"><td>Earned</td><td>+${formatCredits(earned)}</td></tr>
    </table>
    <p>You now have <b>${formatCredits(campaign.credits)}</b>.</p>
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

  if (action === 'deploy') { phase = 'play'; overlay.hidden = true; centerCameraOn([...selected]); }
  else if (action === 'resume') togglePause();
  else if (action === 'brief') showBriefing();
  else if (action === 'lab') showLab();
  else if (action === 'refit') showRefit(mech);
  else if (action === 'shop') { buyItem(button.dataset.item); showRefit(mech || ROSTER[0]); }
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
  else if (action === 'restart-now') { campaign = newCampaign(); saveCampaign(); showBriefing(); }
});
