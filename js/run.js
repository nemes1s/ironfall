// Contract Run: seeded mercenary tour across the Archipelago.

const RUN_SAVE_KEY = 'ironfall-run';
const MODE_KEY = 'ironfall-mode';
const TOUR_CONTRACTS = 8;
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
  credits: STARTING_CREDITS,
  upgrades: Object.fromEntries(ROSTER.map(type => [type, {}])),
  stores: [],
  loadouts: Object.fromEntries(ROSTER.map(type => [type, stockFit(type)])),
  fitted: Object.fromEntries(ROSTER.map(type => [type, {}])),
  damage: {},
  ship: blankShip(),
  shipStores: [],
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
  r.upgrades = { ...base.upgrades, ...saved.upgrades };
  r.stores ??= [];
  r.loadouts ??= base.loadouts;
  r.fitted ??= base.fitted;
  r.damage ??= {};
  r.standing = { ...blankStanding(), ...saved.standing };
  r.board ??= [];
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
  add(w.holder);
  for (const id of Object.keys(FACTIONS)) if (FACTIONS[id].home === w.id) add(id);
  for (const o of WORLDS) if (adjacent(w.id, o.id)) {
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
  const holder = worldById(campaign.world).holder;
  const others = WORLDS.filter(w => adjacent(campaign.world, w.id)).map(w => w.holder).filter(id => id !== holder);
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
  const board = [];
  for (let i = 0; i < 3; i++) {
    const employer = pool[Math.floor(rand() * pool.length)] ?? 'unsworn';
    let enemy = pickEnemy(rand, employer);
    if (enemy === employer && employer !== 'riven') enemy = employer === 'kade' ? 'vesper' : 'kade';
    const template = CONTRACT_TEMPLATES[Math.floor(rand() * CONTRACT_TEMPLATES.length)];
    const seed = hashSeed(campaign.seed, campaign.world, campaign.hop, i, employer, enemy, template);
    const mission = generateMission({ seed, world: campaign.world, employer, enemy, template });
    mission.reward = payFor(mission.reward, campaign.standing[employer] ?? 0);
    board.push({
      id: `${campaign.world}-${campaign.hop}-${i}`,
      employer, enemy, template, world: campaign.world, seed, mission,
    });
  }
  campaign.board = board;
  return board;
}

function startRun(seed) {
  mode = 'run';
  rememberMode('run');
  campaign = newRun(seed ?? ((Date.now() % 1e9) || 1));
  refreshBoard();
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
  if (mode !== 'run' || !adjacent(campaign.world, id)) return false;
  if ((campaign.ship?.hp ?? 0) <= 0) return false;
  const fee = jumpFee();
  if (campaign.credits < fee) return false;
  campaign.credits -= fee;
  campaign.world = id;
  campaign.hop++;
  campaign.contract = null;
  wearShip('jump');
  refreshBoard();
  saveCampaign();
  return true;
}

function petitionCost(id) {
  const base = FACTIONS[id]?.home === campaign.world && id === 'nacre' || worldById(campaign.world).holder === 'nacre'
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

function takeContract(id) {
  if (mode !== 'run') return false;
  const job = campaign.board.find(c => c.id === id);
  if (!job || !hireable(job.employer)) return false;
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
  if (!job) return;
  shiftStanding(job.employer, STANDING_WIN);
  shiftStanding(job.enemy, -STANDING_LOSS);
  campaign.contractsWon++;
  if (FACTIONS[job.employer].kind === 'house') campaign.houseJobs++;
  campaign.contract = null;
  campaign.hop++;
  campaign.mission = campaign.contractsWon;
  if (campaign.contractsWon >= TOUR_CONTRACTS) {
    clearRunSave();
    showTourComplete();
    return;
  }
  refreshBoard();
  saveRun();
}

function endRun() {
  clearRunSave();
  campaign.contract = null;
}

function showModeSelect() {
  phase = 'brief';
  startMission(MISSIONS[0], upgradedStats);
  const savedRun = loadRun();
  const remembered = lastMode();
  const focus = remembered === 'run' && savedRun ? 'continue-run'
    : remembered === 'run' ? 'new-run' : 'campaign';
  const mark = action => action === focus ? ' data-focus' : '';
  showScreen(`
    <p class="kicker"><span>Ironfall</span><em>Choose a command</em></p>
    <h1>Ironfall</h1>
    <p>A lance of four mechs. An authored campaign, or a seeded Contract Run across the Crimson Archipelago.</p>
    <div class="mode-cards">
      <article class="mode-card fr">
        <h2>Campaign</h2>
        <p>Three authored drops. Retry keeps the lance.</p>
        <button class="start-button" data-action="campaign"${mark('campaign')}>Campaign</button>
      </article>
      <article class="mode-card fr">
        <h2>Contract Run</h2>
        <p>Seeded tour. Wipe ends the run.</p>
        <button class="secondary" data-action="new-run"${mark('new-run')}>New Contract Run</button>
        ${savedRun ? `<button class="secondary" data-action="continue-run"${mark('continue-run')}>Continue run</button>` : ''}
      </article>${coopCard()}
    </div>
    <details><summary>Controls</summary>${controlsHelp()}</details>`);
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

function showStarMap() {
  phase = 'brief';
  mode = 'run';
  const w = worldById(campaign.world);
  startMission(campaign.board[0]?.mission ?? generateMission({ seed: campaign.seed, world: campaign.world, employer: w.holder, enemy: 'kade', template: 'assault' }), upgradedStats);
  const fee = jumpFee();
  const hops = WORLDS.filter(o => adjacent(campaign.world, o.id)).map(o => `
    <button class="secondary" data-action="travel" data-world="${o.id}" ${campaign.credits < fee || campaign.ship.hp <= 0 ? 'disabled' : ''}>
      Jump to ${o.name} · ${formatCredits(fee)}
    </button>`).join('');
  const jobs = campaign.board.map(c => `
    <article class="contract fr" data-kind="${FACTIONS[c.employer].kind}" data-template="${c.template}">
      <p class="kicker"><span>${FACTIONS[c.employer].name}</span><em>${c.template}</em></p>
      <h3>${c.mission.name}</h3>
      <p>vs ${FACTIONS[c.enemy].name}</p>
      <p class="summary">${c.mission.briefing}</p>
      <p class="pay">Pay <b>${formatCredits(c.mission.reward)}</b></p>
      <button class="start-button" data-action="take" data-contract="${c.id}">Take contract</button>
    </article>`).join('');
  const locals = localPowers().map(id => `
    <button class="secondary" data-action="petition" data-faction="${id}" ${campaign.credits < petitionCost(id) ? 'disabled' : ''}>
      Petition ${FACTIONS[id].name} · ${formatCredits(petitionCost(id))}
    </button>`).join('');
  showScreen(`
    <p class="kicker"><span>Contract Run</span><em>${campaign.contractsWon} / ${TOUR_CONTRACTS}</em></p>
    <h1>${w.name}</h1>
    <p class="conditions">${FACTIONS[w.holder].name} · ${conditionsLabel({ conditions: w.conditions })}</p>
    <p>You have <b>${formatCredits(campaign.credits)}</b>. Seed ${campaign.seed}.</p>
    ${screenNav(`<button class="secondary" data-action="lab">Mech lab</button>
      <button class="secondary" data-action="yard">Ship yard</button>
      <button class="link" data-action="modes">Modes</button>`)}
    ${shipStripHtml()}
    ${starMapHtml()}
    <h2>Contracts</h2>
    <div class="board">${jobs}</div>
    <h2>Jump lanes</h2>
    <div class="actions">${hops}</div>
    <h2>Diplomacy</h2>
    <div class="actions">${locals}
      <button class="secondary" data-action="broker" ${campaign.credits < BROKER_COST ? 'disabled' : ''}>Broker · ${formatCredits(BROKER_COST)}</button>
    </div>
    <h2>Standing</h2>
    ${standingRows()}`, true);
}

function showTourComplete() {
  phase = 'over';
  showScreen(`
    <h1>Tour complete</h1>
    <p>Eight contracts flown. The lance stands down with <b>${formatCredits(campaign.credits)}</b>.</p>
    <div class="actions">
      <button class="start-button" data-action="new-run" data-focus>New Contract Run</button>
      <button class="secondary" data-action="modes">Modes</button>
    </div>`);
}

function showRunOver() {
  phase = 'over';
  showScreen(`
    <h1>Run over</h1>
    <p>The lance is lost. This Contract Run is gone; the campaign save is untouched.</p>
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
