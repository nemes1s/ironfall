// Campaign: progress between missions, credits, the mech lab, and the screens
// shown between battles (briefing, lab, debrief).

const SAVE_KEY = 'ironfall-campaign';

const newCampaign = () => ({
  mission: 0,
  credits: STARTING_CREDITS,
  upgrades: Object.fromEntries(ROSTER.map(type => [type, {}])), // type -> {upgradeKey: level}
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
const powerUsed = type => Object.keys(UPGRADES).reduce((sum, key) => sum + levelOf(type, key) * UPGRADES[key].power, 0);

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
  if (powerUsed(type) + upgrade.power > POWER_SUPPLY[type]) return 'Not enough power';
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
    <h2>Situation</h2>
    <p>${m.briefing}</p>
    <h2>Objectives</h2>
    ${objectiveRows(m.objectives)}
    <h2>Pay</h2>
    <p>Mission reward <b>${formatCredits(m.reward)}</b>, plus salvage for every enemy destroyed. You have <b>${formatCredits(campaign.credits)}</b>.</p>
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
    const base = UNIT_TYPES[type], now = upgradedStats(type), used = powerUsed(type), supply = POWER_SUPPLY[type];
    const rows = Object.entries(UPGRADES).map(([key, upgrade]) => {
      const level = levelOf(type, key), blocker = buyBlocker(type, key), maxed = level >= MAX_UPGRADE_LEVEL;
      return `
        <li>
          <div class="upgrade-name"><b>${upgrade.name}</b><small>${upgrade.effect} · ${upgrade.power} power</small></div>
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
            <div class="power"><span>Power ${used} / ${supply}</span><div class="meter"><i style="width:${used / supply * 100}%"></i></div></div>
          </div>
        </header>
        <ul>${rows}</ul>
        <p class="stats">Health ${now.maxHp} · Damage ${now.damage.toFixed(1)} · Range ${Math.round(now.range)} · Speed ${Math.round(now.speed)} · Reload ${now.reload.toFixed(2)} s · Cooling ×${now.dissipation.toFixed(2)}</p>
      </section>`;
  }).join('');
  showScreen(`
    <h1>Mech lab</h1>
    <p>You have <b class="credits">${formatCredits(campaign.credits)}</b>. Each upgrade draws power from the mech's supply. Removing one refunds it in full.</p>
    <div class="lab">${cards}</div>
    <div class="actions"><button class="start-button" data-action="brief" data-focus>Back to briefing</button></div>`, true);
  for (const canvas of dialog.querySelectorAll('canvas.doll')) { // each mech as it will deploy
    const type = canvas.dataset.type, stats = upgradedStats(type);
    drawDoll(canvas, { id: 0, type, team: PLAYER, stats, body: buildBody(type, stats) }); // no unit has id 0
  }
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
    [`Salvage from ${kills} kills`, salvage, 'done'],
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
