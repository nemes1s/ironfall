// Contract Run: seeded mercenary run across the Archipelago. Wipe ends it.

const RUN_SAVE_KEY = 'ironfall-run';
const MODE_KEY = 'ironfall-mode';
const JUMP_FEE = 150;
const PETITION_COST = 200;
const BROKER_COST = 250;
const HIRE_FLOOR = -40;
const HOUSE_JOBS_FOR_CLASH = 3;
const STANDING_WIN = 12;
const STANDING_LOSS = 10;
const PETITION_GAIN = 14;
const BROKER_GAIN = 6;

let mode = 'campaign';

const clampStanding = n => clamp(Math.round(n), -100, 100);
const factionIds = () => Object.keys(FACTIONS);
const blankStanding = () => Object.fromEntries(factionIds().map(id => [id, 0]));

const lanceState = () => ({
  credits: RUN_START_CREDITS,
  scrap: 0,
  stores: [],
  ship: blankShip(),
  shipStores: [],
  crew: [],
  hirePool: [],
  ...blankRunLance(),
});

function newRun(seed) {
  const run = {
    ...lanceState(),
    seed: seed >>> 0 || 1,
    world: START_WORLD,
    hop: 0,
    standing: blankStanding(),
    contractsWon: 0,
    houseJobs: 0,
    board: [],
    contract: null,
    mission: 0,
  };
  return run;
}

function migrateRun(saved) {
  const base = newRun(saved?.seed || 1);
  const r = { ...base, ...saved };
  r.stores ??= [];
  r.damage ??= {};
  r.standing = { ...blankStanding(), ...saved.standing };
  r.board ??= [];
  surfMigrate(r);
  for (const job of r.board) if (job?.mission && !job.mission.summary) job.mission.summary = job.mission.briefing;
  if (r.contract?.mission && !r.contract.mission.summary) r.contract.mission.summary = r.contract.mission.briefing;
  migrateRunLance(r);
  r.mechStock ??= [];
  r.crew ??= [];
  r.hirePool ??= [];
  nextCrewId = Math.max(1, ...[...r.crew, ...r.hirePool].map(c => +c.id.slice(1) + 1));
  if (typeof migrateScrap === 'function') migrateScrap(r);
  return ensureShip(r);
}

function loadRun() {
  try {
    const saved = JSON.parse(localStorage.getItem(RUN_SAVE_KEY));
    if (saved && saved.seed && saved.standing) return migrateRun(saved);
  } catch {}
  return null;
}

function saveRun() {
  if (mode !== 'run' || !campaign?.seed) return;
  if (typeof syncHangarFromMaps === 'function') syncHangarFromMaps();
  try { localStorage.setItem(RUN_SAVE_KEY, JSON.stringify(campaign)); } catch {}
}

function clearRunSave() {
  try { localStorage.removeItem(RUN_SAVE_KEY); } catch {}
}

function rememberMode(next) {
  try { localStorage.setItem(MODE_KEY, next); } catch {}
}

function lastMode() {
  try { return localStorage.getItem(MODE_KEY); } catch { return null; }
}

const payFor = (base, standing) => Math.max(200, Math.round(base * (1 + standing / 200)));

function hireable(id) {
  if ((campaign.standing[id] ?? 0) < HIRE_FLOOR) return false;
  const kind = FACTIONS[id].kind;
  if ((kind === 'empire' || kind === 'covenant') && (campaign.houseJobs || 0) < HOUSE_JOBS_FOR_CLASH) return false;
  return true;
}

function localPowers() {
  const w = worldById(campaign.world);
  const ids = [];
  const add = id => { if (FACTIONS[id] && !ids.includes(id)) ids.push(id); };
  add(worldHolder(w.id));
  add(w.holder);
  for (const id of Object.keys(FACTIONS)) if (FACTIONS[id].home === w.id) add(id);
  for (const o of WORLDS) if (adjacent(w.id, o.id)) {
    add(worldHolder(o.id));
    add(o.holder);
    for (const id of Object.keys(FACTIONS)) if (FACTIONS[id].kind === 'minor' && FACTIONS[id].home === o.id) add(id);
  }
  if ((campaign.houseJobs || 0) >= HOUSE_JOBS_FOR_CLASH) {
    add('empire');
    add('covenant');
  }
  return ids;
}

function localRivals() {
  const holder = worldHolder(campaign.world);
  const others = WORLDS.filter(w => adjacent(campaign.world, w.id)).map(w => worldHolder(w.id)).filter(id => id !== holder);
  const pool = others.length ? others : localPowers().filter(id => id !== holder);
  const a = holder, b = pool[hashSeed(campaign.seed, campaign.world, campaign.hop) % pool.length];
  return [a, b];
}

function pickEnemy(rand, employer) {
  const pool = factionIds().filter(id => id !== employer);
  if (employer === 'riven' && rand() < 0.45) return 'riven';
  if (FACTIONS[employer].kind === 'house') {
    const houses = pool.filter(id => FACTIONS[id].kind === 'house');
    if (houses.length && rand() < 0.7) return houses[Math.floor(rand() * houses.length)];
  }
  return pool[Math.floor(rand() * pool.length)];
}

function refreshBoard() {
  const rand = seededRandom(hashSeed(campaign.seed, campaign.world, campaign.hop, campaign.contractsWon, 'board'));
  const locals = localPowers();
  const employers = locals.filter(hireable);
  const pool = employers.length ? employers : locals;
  const board = [], last = campaign.lastJob;
  // Half of wins open a follow-up from the same employer against the same enemy.
  const follow = last && last.hop === campaign.hop && last.world === campaign.world && pool.includes(last.employer)
    && CONTRACT_JOBS[last.template] && hashSeed(campaign.seed, last.hop, 'chain') % 2 === 0 ? last : null;
  const used = follow ? [CONTRACT_JOBS[follow.template].next] : [];
  ['low', 'mid', 'high'].forEach((risk, i) => {
    const chained = follow && i === 1;
    const employer = chained ? follow.employer : pool[Math.floor(rand() * pool.length)] ?? 'unsworn';
    let enemy = chained ? follow.enemy : pickEnemy(rand, employer);
    if (enemy === employer && employer !== 'riven') enemy = employer === 'kade' ? 'vesper' : 'kade';
    const fresh = list => list.filter(t => !used.includes(t) && t !== last?.template);
    const jobs = fresh(jobsFor(employer)).length ? fresh(jobsFor(employer)) : fresh(CONTRACT_TEMPLATES);
    const template = chained ? used[0] : jobs[Math.floor(rand() * jobs.length)];
    used.push(template);
    const chain = chained ? follow.name : undefined;
    const seed = hashSeed(campaign.seed, campaign.world, campaign.hop, i, employer, enemy, template);
    const avoid = [last?.layout, ...board.map(b => b.mission.layout)];
    const mission = generateMission({
      seed, world: campaign.world, employer, enemy, template, risk, chain,
      depth: campaign.contractsWon, standing: campaign.standing[employer] ?? 0,
      site: { avoid },
    });
    mission.reward = payFor(mission.reward, campaign.standing[employer] ?? 0);
    mission.sized = { worth: lanceStamp(), depth: campaign.contractsWon, site: { avoid } };
    board.push({
      id: `${campaign.world}-${campaign.hop}-${i}`,
      employer, enemy, template, world: campaign.world, seed, mission, ...(chain && { chain }),
    });
  });
  campaign.board = board;
  return board;
}

function startRun(seed) {
  mode = 'run';
  rememberMode('run');
  campaign = newRun(seed ?? ((Date.now() % 1e9) || 1));
  refreshBoard();
  refreshMechStock();
  saveRun();
  showStarMap();
}

function enterCampaign() {
  mode = 'campaign';
  rememberMode('campaign');
  campaign = migrateCampaign(loadCampaign());
  showBriefing();
}

function travelTo(id) {
  if (mode !== 'run' || !adjacent(campaign.world, id) || surfOp()) return false;
  if ((campaign.ship?.hp ?? 0) <= 0) return false;
  const fee = jumpFee();
  if (campaign.credits < fee) return false;
  campaign.credits -= fee;
  campaign.world = id;
  campaign.hop++;
  campaign.contract = null;
  wearShip('jump');
  refreshBoard();
  refreshMechStock();
  saveCampaign();
  return true;
}

function petitionCost(id) {
  const base = FACTIONS[id]?.home === campaign.world && id === 'nacre' || worldHolder(campaign.world) === 'nacre'
    ? Math.round(PETITION_COST * 0.6) : PETITION_COST;
  return Math.round(base * (shipItem('sensors')?.petition ?? 1));
}

function petition(id) {
  if (mode !== 'run' || !FACTIONS[id]) return false;
  const cost = petitionCost(id);
  if (campaign.credits < cost) return false;
  campaign.credits -= cost;
  campaign.standing[id] = clampStanding((campaign.standing[id] ?? 0) + PETITION_GAIN);
  refreshBoard();
  if (typeof refreshHirePool === 'function') refreshHirePool({ petitionOrigin: id });
  saveCampaign();
  return true;
}

function broker() {
  if (mode !== 'run') return false;
  if (campaign.credits < BROKER_COST) return false;
  const [a, b] = localRivals();
  campaign.credits -= BROKER_COST;
  campaign.standing[a] = clampStanding((campaign.standing[a] ?? 0) + BROKER_GAIN);
  campaign.standing[b] = clampStanding((campaign.standing[b] ?? 0) + BROKER_GAIN);
  refreshBoard();
  saveCampaign();
  return true;
}

// Rebuilds a contract's force for the lance as it stands. Terms and ground stay.
function resizeContract(job) {
  const m = job?.mission, was = m?.sized;
  if (!was || was.worth === lanceStamp()) return false;
  const { seed, world, employer, enemy, template, chain } = job;
  const next = generateMission({ seed, world, employer, enemy, template, chain, risk: m.risk, mods: m.mods,
    depth: was.depth, standing: campaign.standing[employer] ?? 0, site: was.site });
  job.mission = { ...next, name: m.name, summary: m.summary, briefing: m.briefing, reward: m.reward,
    objectives: was.sides ? next.objectives.map(o => o.reward ? { ...o, reward: Math.round(o.reward * was.sides) } : o) : next.objectives,
    sized: { ...was, worth: lanceStamp() } };
  return true;
}

function takeContract(id) {
  if (mode !== 'run') return false;
  const job = campaign.board.find(c => c.id === id);
  if (!job || !hireable(job.employer) || surfOp()) return false;
  resizeContract(job);
  campaign.contract = job;
  campaign.mission = campaign.contractsWon;
  saveCampaign();
  return true;
}

function shiftStanding(id, delta) {
  if (!FACTIONS[id]) return;
  campaign.standing[id] = clampStanding((campaign.standing[id] ?? 0) + delta);
}

function finishContractWin() {
  const job = campaign.contract;
  if (!job || surfWon(job)) return;
  shiftStanding(job.employer, STANDING_WIN);
  shiftStanding(job.enemy, -STANDING_LOSS);
  campaign.contractsWon++;
  if (typeof grantHeraldryMarks === 'function') grantHeraldryMarks(MARKS_PER_WIN);
  if (FACTIONS[job.employer].kind === 'house') campaign.houseJobs++;
  campaign.contract = null;
  campaign.hop++;
  campaign.lastJob = { employer: job.employer, enemy: job.enemy, template: job.template, name: job.mission.name, world: campaign.world, hop: campaign.hop, layout: job.mission.layout };
  campaign.mission = campaign.contractsWon;
  refreshBoard();
  refreshMechStock();
  saveRun();
}

function endRun() {
  clearRunSave();
  campaign.contract = null;
}

function showModeSelect(ask) {
  phase = 'brief';
  leaveAccountLink();
  startMission(MISSIONS[0], upgradedStats);
  const savedRun = loadRun();
  const savedCamp = savedCampaign();
  if (ask === 'new-run' && savedRun) {
    const world = worldById(savedRun.world);
    showScreen(`
      <p class="kicker"><span>Contract Run</span><em>Confirm</em></p>
      <h1>New run</h1>
      ${screenNav(`<button class="start-button" data-action="new-run-now" data-focus>New run</button>
        <button class="secondary" data-action="modes">Keep run</button>`)}
      ${cardGrid(
        statCard('Live', `${savedRun.contractsWon} won`)
        + statCard('World', world?.name ?? savedRun.world),
      )}
      <article class="info-card fr">The live run ends. Campaign, Heraldry, and Logo stay.</article>`);
    return;
  }
  if (ask === 'restart-campaign' && savedCamp) {
    showScreen(`
      <p class="kicker"><span>Campaign</span><em>Confirm</em></p>
      <h1>Restart campaign</h1>
      ${screenNav(`<button class="start-button" data-action="restart-now" data-focus>Restart</button>
        <button class="secondary" data-action="modes">Keep campaign</button>`)}
      ${cardGrid(
        statCard('Mission', `${savedCamp.mission + 1} of ${MISSIONS.length}`)
        + statCard('Drop', MISSIONS[savedCamp.mission].name),
      )}
      <article class="info-card fr">This erases campaign progress. Heraldry and Logo stay.</article>`);
    return;
  }
  const remembered = lastMode();
  const runAction = savedRun ? 'continue-run' : 'new-run';
  const hint = tourHintDue(); // the tour takes the lead on a first visit
  const focus = hint ? 'tour' : remembered === 'run' ? runAction : 'campaign';
  const mark = action => action === focus ? ' data-focus' : '';
  const kind = action => action === focus ? 'start-button' : 'secondary';
  const campLine = savedCamp
    ? `<b class="mode-progress">Mission ${savedCamp.mission + 1} of ${MISSIONS.length} · ${MISSIONS[savedCamp.mission].name}</b>`
    : '';
  const runLine = savedRun
    ? `<b class="mode-progress">${savedRun.contractsWon} won · ${worldById(savedRun.world)?.name ?? savedRun.world}</b>`
    : '';
  showScreen(`
    <h1>${GAME_NAME}</h1>
    ${typeof logoShieldHtml === 'function' ? `<button class="logo-plate" data-action="logo" aria-label="Logo">${logoShieldHtml()}</button>` : ''}
    ${accountButton()}
    ${hint ? tourHint() : ''}
    <h2>Play</h2>
    <div class="mode-cards">
      <article class="mode-card fr">
        <h2>Campaign</h2>
        <span>Three drops. Retry keeps the lance. Deploy four.</span>
        ${campLine}
        <button class="${kind('campaign')}" data-action="campaign"${mark('campaign')}>${savedCamp ? 'Continue campaign' : 'Start campaign'}</button>
        ${savedCamp ? '<button class="link" data-action="restart-campaign">Restart campaign</button>' : ''}
      </article>
      <article class="mode-card fr">
        <h2>Contract Run</h2>
        <span>No win cap. Wipe ends the run. Start with two.</span>
        ${runLine}
        ${savedRun
          ? `<button class="${kind('continue-run')}" data-action="continue-run"${mark('continue-run')}>Continue run</button>
             <button class="link" data-action="new-run">New run</button>`
          : `<button class="${kind('new-run')}" data-action="new-run"${mark('new-run')}>Start run</button>`}
      </article>${coopCard()}
    </div>
    ${hint ? '' : '<button class="secondary" data-action="tour">Training tour</button>'}
    <h2>Company</h2>
    <span class="mode-rule">Marks, skins, and the shield persist across both modes.</span>
    <div class="company-actions">
      <button class="secondary" data-action="heraldry">Heraldry</button>
      <button class="secondary" data-action="logo">Logo</button>
    </div>
    <details><summary>Controls and info</summary>${controlsHelp()}</details>`);
}

function standingRows() {
  return `<ul class="standing">${factionIds().map(id => {
    const n = campaign.standing[id] ?? 0;
    const pct = (n + 100) / 2;
    return `<li><span>${FACTIONS[id].name}</span><i class="meter"><i style="width:${pct}%"></i></i><b>${n}</b></li>`;
  }).join('')}</ul>`;
}

function starMapHtml() {
  const here = campaign.world;
  const lanes = LANES.map(([a, b]) => {
    const A = worldById(a), B = worldById(b);
    return `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" />`;
  }).join('');
  const nodes = WORLDS.map(w => {
    const cls = w.id === here ? 'here' : adjacent(here, w.id) ? 'lane' : '';
    const labelY = w.y < 20 ? w.y + 5.2 : w.y - 3.8;
    return `<g class="${cls}" data-world="${w.id}"><circle cx="${w.x}" cy="${w.y}" r="2.4" /><text x="${w.x}" y="${labelY}">${w.name}</text></g>`;
  }).join('');
  return `<svg class="star-map" viewBox="-6 -4 112 104" role="img" aria-label="Star map of the Crimson Archipelago">${lanes}${nodes}</svg>`;
}

function hopButtons() {
  const fee = jumpFee();
  return WORLDS.filter(o => adjacent(campaign.world, o.id)).map(o => `
    <button class="secondary" data-action="travel" data-world="${o.id}" ${campaign.credits < fee || campaign.ship.hp <= 0 || surfOp() ? 'disabled' : ''}>
      Jump to ${o.name} · ${formatCredits(fee)}
    </button>`).join('');
}

function petitionButtons() {
  return localPowers().map(id => `
    <button class="secondary" data-action="petition" data-faction="${id}" ${campaign.credits < petitionCost(id) ? 'disabled' : ''}>
      Petition ${FACTIONS[id].name} · ${formatCredits(petitionCost(id))}
    </button>`).join('');
}

// The hub between contracts: one tab per group, its screens as sub-tabs. The first screen
// of a group is where its tab leads. RUN_MARKS names what waits on a screen and can be paid for now.
const affordable = cost => cost > 0 && campaign.credits >= cost;
const RUN_TABS = [
  { name: 'Surface', icon: 'contracts', screens: [['surface', 'Map'], ['starmap', 'List']] },
  { name: 'Hangar', icon: 'lance', screens: [['hangar', 'Roster'], ['lab', 'Mech lab'], ['heraldry', 'Heraldry']] },
  { name: 'Ship', icon: 'vessel', screens: [['yard', 'Yard'], ['crew', 'Crew']] },
  { name: 'Jump', icon: 'warp', screens: [['jump', 'Jump']] },
  { name: 'Diplomacy', icon: 'envoy', screens: [['diplomacy', 'Diplomacy']] },
];
const RUN_MARKS = {
  lab: () => lanceIds().some(id => repairCost(id) > 0 && canPayRepair(repairCost(id))) && 'Repairs available',
  yard: () => shipRepairCost() > 0 && canPayRepair(shipRepairCost()) && 'Hull repair available',
  crew: () => (campaign.crew || []).length < crewCap() && (campaign.hirePool || []).some(c => affordable(c.hire)) && 'Crew for hire',
};
let fromBriefing = false; // screens opened from a briefing lead back to it
const onRunHub = () => mode === 'run' && !(campaign.contract && fromBriefing);

function runNav(here) {
  if (!campaign.ship) ensureShip(campaign);
  const markOf = id => RUN_MARKS[id]?.() || '';
  const tab = (action, name, on, mark, art = '', focus = on) => `<button class="run-tab" data-action="${action}"${on ? ' aria-current="page"' : ''}${focus ? ' data-focus' : ''}>${art}<span>${name}</span>${mark ? `<i class="tab-mark" role="img" aria-label="${mark}" title="${mark}"></i>` : ''}</button>`;
  const group = RUN_TABS.find(t => t.screens.some(([id]) => id === here)), nested = group.screens.length > 1;
  const bar = RUN_TABS.map(t => tab(t.screens[0][0], t.name, t === group, t.screens.map(([id]) => markOf(id)).filter(Boolean).join(', '), icon(t.icon), t === group && !nested)).join('');
  const subs = nested
    ? `<nav class="run-subtabs" aria-label="${group.name}">${group.screens.map(([id, name]) => tab(id, name, id === here, markOf(id))).join('')}</nav>` : '';
  return `<nav class="screen-nav run-tabs" aria-label="Between battles">${bar}</nav>${subs}`;
}

function showJump() {
  if (mode !== 'run') return;
  phase = 'brief';
  const w = worldById(campaign.world);
  showScreen(`
    <p class="kicker"><span>Contract Run</span><em>${w.name}</em></p>
    <h1>Jump</h1>
    ${runNav('jump')}
    ${surfJumpNote()}
    ${cardGrid(
      statCard('Credits', formatCredits(campaign.credits))
      + statCard('Fee', formatCredits(jumpFee()))
      + statCard('Hull', `${Math.round(campaign.ship.hp)} / ${shipHullMax()}`),
    )}
    <div class="jump-board">
      ${starMapHtml()}
      <div class="card-grid hops">${hopButtons()}</div>
    </div>`, true);
}

function showDiplomacy() {
  if (mode !== 'run') return;
  phase = 'brief';
  const w = worldById(campaign.world);
  showScreen(`
    <p class="kicker"><span>Contract Run</span><em>${w.name}</em></p>
    <h1>Diplomacy</h1>
    ${runNav('diplomacy')}
    ${cardGrid(
      statCard('Credits', formatCredits(campaign.credits))
      + statCard('Petition', formatCredits(PETITION_COST))
      + statCard('Broker', formatCredits(BROKER_COST)),
    )}
    <div class="card-grid hops">${petitionButtons()}
      <button class="secondary" data-action="broker" ${campaign.credits < BROKER_COST ? 'disabled' : ''}>Broker · ${formatCredits(BROKER_COST)}</button>
    </div>
    <h2>Standing</h2>
    ${standingRows()}`, true);
}

// Risk, follow-up and modifiers under the enemy's name. Older saves have none.
function contractTags({ mission: m, chain }) {
  if (!CONTRACT_RISKS[m.risk]) return '';
  const rest = [...(chain ? ['Follow-up'] : []), ...(m.mods || []).map(id => CONTRACT_MODS[id]?.name).filter(Boolean)];
  return `<span class="tags"><b class="risk ${m.risk}">${CONTRACT_RISKS[m.risk].name}</b>${rest.map(t => ` · ${t}`).join('')}</span>`;
}

function showStarMap() {
  phase = 'brief';
  mode = 'run';
  fromBriefing = false;
  if (surfOp()) return showSurfList();
  const w = worldById(campaign.world);
  startMission(campaign.board[0]?.mission ?? generateMission({ seed: campaign.seed, world: campaign.world, employer: w.holder, enemy: 'kade', template: 'assault' }), upgradedStats);
  const jobs = campaign.board.map(c => `
    <article class="contract fr" data-kind="${FACTIONS[c.employer].kind}" data-template="${c.template}">
      <p class="kicker"><span>${FACTIONS[c.employer].name}</span><em>${c.template}</em></p>
      <h3>${c.mission.name}</h3>
      <p>vs ${FACTIONS[c.enemy].name}${contractTags(c)}</p>
      <p class="summary">${c.mission.summary || c.mission.briefing}</p>
      <p class="pay">Pay <b>${formatCredits(c.mission.reward)}</b></p>
      <button class="start-button" data-action="take" data-contract="${c.id}">Take contract</button>
    </article>`).join('');
  showScreen(`
    <p class="kicker"><span>Contract Run</span><em>${campaign.contractsWon} won</em></p>
    ${runNav('starmap')}
    <header class="run-head">
      <div>
        <h1>${w.name}</h1>
        <p class="conditions">${FACTIONS[worldHolder(w.id)].name} · ${conditionsLabel({ conditions: w.conditions })}</p>
      </div>
      <button class="run-logo" data-action="logo" aria-label="Logo" title="Logo">${logoShieldHtml()}</button>
    </header>
    <div class="run-status">
      ${statCard('Credits', formatCredits(campaign.credits))}
      ${shipStripHtml()}
    </div>
    <h2>Contracts</h2>
    <div class="board">${jobs}</div>`, true);
}

function mechMarketHtml() {
  const stock = campaign.mechStock || [];
  if (!stock.length) return '<p>No hulls on the local market.</p>';
  return `<div class="card-grid">${stock.map(s => `
    <article class="stat-card fr">
      <small>${UNIT_TYPES[s.type].name}</small>
      <b>${formatCredits(s.price)}</b>
      <button class="secondary" data-action="buy-mech" data-stock="${s.id}" ${campaign.credits < s.price || campaign.hangar.length >= hangarCap() ? 'disabled' : ''}>Buy</button>
    </article>`).join('')}</div>`;
}

function showCrew() {
  if (mode !== 'run') return showLab();
  phase = 'brief';
  const hired = (campaign.crew || []).map(c => `<article class="stat-card fr">
    <small>${c.role}${c.wound ? ' · wounded' : ''} · ${formatCredits(c.upkeep)} per win</small>
    <b>${c.name}</b>
    <span>${crewTalkLine(c)}</span>
    <button class="secondary" data-action="crew-talk" data-crew="${c.id}">Talk</button>
    <button class="secondary" data-action="dismiss-crew" data-crew="${c.id}">Dismiss</button>
    ${c.canPilot ? campaign.hangar.map(m => `<button class="secondary" data-action="assign-pilot" data-crew="${c.id}" data-mech="${m.id}">Seat on ${UNIT_TYPES[m.type].name}</button>`).join('') : ''}
  </article>`).join('') || '<p>No hired hands.</p>';
  const pool = (campaign.hirePool || []).map(c => `<article class="stat-card fr">
    <small>${FACTIONS[c.origin]?.name ?? c.origin} · ${c.role} · ${formatCredits(c.upkeep)} per win</small>
    <b>${c.name}</b>
    <button class="secondary" data-action="hire-crew" data-crew="${c.id}" ${campaign.credits < c.hire || campaign.crew.length >= crewCap() ? 'disabled' : ''}>Hire ${formatCredits(c.hire)}</button>
  </article>`).join('') || '<p>No one is looking for a berth. Win a local contract.</p>';
  showScreen(`
    <p class="kicker"><span>Contract Run</span><em>Crew ${campaign.crew.length} / ${crewCap()}</em></p>
    <h1>Crew</h1>
    ${runNav('crew')}
    <h2>Aboard</h2>
    <div class="card-grid">${hired}</div>
    <h2>For hire</h2>
    <div class="card-grid">${pool}</div>`, true);
}

function showHangar() {
  if (mode !== 'run') return showLab();
  phase = 'brief';
  const rows = campaign.hangar.map(m => {
    const on = campaign.deployed.includes(m.id);
    return `<article class="stat-card fr">
      <small>${UNIT_TYPES[m.type].name}${on ? ' · deployed' : ''}</small>
      <b>${m.damage ? 'Damaged' : 'Ready'}</b>
      <button class="secondary" data-action="deploy-mech" data-mech="${m.id}">${on ? 'Stand down' : 'Deploy'}</button>
      <button class="secondary" data-action="sell-mech" data-mech="${m.id}" ${campaign.hangar.length <= 1 ? 'disabled' : ''}>Sell ${formatCredits(Math.floor(mechPrice(m.type) / 2))}</button>
    </article>`;
  }).join('');
  showScreen(`
    <p class="kicker"><span>Contract Run</span><em>Hangar ${campaign.hangar.length} / ${hangarCap()}</em></p>
    <h1>Hangar</h1>
    ${onRunHub() ? runNav('hangar') : screenNav(`<button class="start-button" data-action="starmap" data-focus>Star map</button>
      <button class="secondary" data-action="lab">Mech lab</button>`)}
    ${cardGrid(statCard('Credits', formatCredits(campaign.credits)) + callsignCard())}
    <p>Deploy up to ${LANCE_CAP}. Spare hulls stay aboard.</p>
    <div class="card-grid">${rows}</div>
    <h2>Mechs for sale</h2>
    ${mechMarketHtml()}`, true);
}

function showRunOver() {
  phase = 'over';
  showScreen(`
    <h1>Run over</h1>
    ${cardGrid(
      statCard('Run', 'Gone', 'result-card')
      + statCard('Campaign', 'Save kept', 'result-card'),
    )}
    <div class="actions">
      <button class="start-button" data-action="new-run" data-focus>New Contract Run</button>
      <button class="secondary" data-action="campaign">Campaign</button>
    </div>`);
}

function continueRun() {
  const saved = loadRun();
  if (!saved) return startRun();
  mode = 'run';
  rememberMode('run');
  campaign = saved;
  if (!campaign.board?.length) refreshBoard();
  showStarMap();
}
