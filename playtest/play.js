// Plays one job headless and returns { id, outcome, missions, findings, stats, hash, trace }.
// A job id is its own repro:  <mode>-<persona>-<difficulty>[-m<mission>]-s<seed>
//   mission-tactician-normal-m2-s1   one mission, as a returning player with expected credits
//   campaign-tactician-hard-s3       the whole campaign from a fresh save, lab included
//   campaign-refitter-normal-s1      the same chain, fitting random legal loadouts between missions
//   run-tactician-normal-s1          a Contract Run from the star map until wipe or the sample cap
//   fuzz-monkey-normal-m1-s2         random input for FUZZ_SECONDS
const { loadGame } = require('../test/harness');
const { Driver } = require('./driver');
const { PERSONAS } = require('./bots');
const { Watcher, severityOf } = require('./invariants');
const metrics = require('./metrics');

const FRAME_MS = 1000 / 30;
const RENDER_EVERY = 10;          // draw every Nth frame: still catches bad geometry, 10× faster
const MISSION_CAP = 1200;         // battle seconds before a mission counts as a stalemate
const FUZZ_SECONDS = 240;
const CAMPAIGN_RETRIES = 2;
const RUN_SAMPLE = 8;             // playtest sample of an otherwise endless run

const parseJob = id => {
  const m = id.match(/^(mission|campaign|fuzz|run)-(\w+)-(easy|normal|hard)(?:-m(\d+))?-s(\d+)$/);
  if (!m) throw new Error('bad job id ' + id);
  return { id, mode: m[1], persona: m[2], difficulty: m[3], mission: m[4] ? +m[4] - 1 : 0, seed: +m[5] };
};
const jobId = ({ mode, persona, difficulty, mission, seed }) =>
  `${mode}-${persona}-${difficulty}${mode === 'campaign' || mode === 'run' ? '' : '-m' + (mission + 1)}-s${seed}`;

// Small seeded generator for bot decisions (mulberry32).
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashOf = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16); };

// Patches cross to worker threads as data: { 'js/game.js': [[find, replace], ...] }.
// A `find` missing from the file throws, so a stale patch can't pass as a test.
const patchFns = patch => patch && Object.fromEntries(Object.entries(patch).map(([file, edits]) => [file, typeof edits === 'function' ? edits
  : src => edits.reduce((s, [find, replace]) => {
    if (!s.includes(find)) throw new Error(`patch for ${file}: "${find}" not found`);
    return s.replace(find, replace);
  }, src)]));

function playJob(jobOrId, { trace = false, patch, cap = MISSION_CAP } = {}) {
  const job = typeof jobOrId === 'string' ? parseJob(jobOrId) : jobOrId;
  patch = patchFns(patch);
  const persona = PERSONAS[job.persona];
  if (!persona) throw new Error('unknown persona ' + job.persona);
  const errors = [], lines = [], findings = [];
  const quiet = { ...console, log() {}, warn() {}, error: (...a) => errors.push(a.map(String).join(' ').slice(0, 300)) };
  const g = loadGame({ console: quiet, patch });
  let elapsed = 0;
  const log = msg => {
    const line = `[${elapsed.toFixed(1)}s] ${msg}`;
    lines.push(line);
    if (lines.length > 60) lines.shift();
    if (trace) console.error(line);
  };
  const bot = persona(), rng = seeded(job.seed * 9973 + job.mission);
  const d = new Driver(g, { rng, log });
  const add = (kind, detail, t = elapsed, state) =>
    findings.push({ kind, severity: severityOf(kind), detail, t: +(+t).toFixed(1), context: lines.slice(-12), ...(state && { state }) });

  // Harness setup, done once before the bot touches anything: fast drawing, a seeded
  // battle per mission, and (mission mode) a returning player's save at that mission.
  g.run(`{ const draw = render; let n = 0; render = () => { if (++n % ${RENDER_EVERY} === 0) draw(); }; }`);
  g.run(`on('missionStart', () => seedRandom(${job.seed} * 7919 + campaign.mission * 31 + 1));`);
  metrics.install(g);
  if (job.mode === 'campaign') g.run('enterCampaign()');
  else if (job.mode === 'run') g.run(`startRun(${job.seed});`);
  else g.run(`{
    campaign = newCampaign(); campaign.mission = ${job.mission};
    campaign.credits = STARTING_CREDITS + MISSIONS.slice(0, ${job.mission}).reduce((s, m) => s + m.reward, 0);
    showBriefing();
  }`);
  d.setOption('difficulty', job.difficulty);

  const watcher = new Watcher(g, { orders: !bot.randomFrames });
  const tryAct = (what, fn) => {
    try { fn(); return true; }
    catch (e) { add('crash', `${what}: ${e.message}\n${e.stack.split('\n').slice(1, 4).join('\n')}`); return false; }
  };
  let nextThink = 0, retries = 0, done = false, outcome = 'running', lastMissionCount = 0;
  const legs = job.mode === 'campaign' ? 3 * (1 + CAMPAIGN_RETRIES) : job.mode === 'run' ? RUN_SAMPLE : 1;
  const budget = job.mode === 'fuzz' ? FUZZ_SECONDS : (cap + 120) * legs;

  while (!done) {
    const ms = bot.randomFrames ? (rng() < 0.02 ? 2000 : 4 + rng() * 60) : FRAME_MS;
    if (!tryAct('frame', () => g.step(ms))) { outcome = 'crash'; break; }
    elapsed += ms / 1000;
    if (elapsed < nextThink) continue;
    nextThink = elapsed + bot.thinkEvery;

    for (const f of watcher.check()) add(f.kind, f.detail, elapsed, f.state);
    while (errors.length) add('listener-error', errors.shift());
    if (findings.some(f => f.kind === 'crash')) { outcome = 'crash'; break; }

    const v = d.view();
    const played = metrics.collect(g);
    if (played.length > lastMissionCount && played.at(-1).won !== null) {
      lastMissionCount = played.length;
      const last = played.at(-1);
      log(`mission ${last.mission} ${last.won ? 'won' : 'lost'} in ${last.time.toFixed(0)}s`);
      if (job.mode === 'mission') { outcome = last.won ? 'won' : 'lost'; break; }
      if (job.mode === 'run') {
        if (!last.won) {
          if (!g.run('typeof fightableHangar === "function" && fightableHangar().length')) { outcome = 'lost'; break; }
        } else if (g.run(`campaign.contractsWon >= ${RUN_SAMPLE}`)) { outcome = 'survived'; break; }
      }
      if (job.mode === 'campaign') {
        if (last.won && v.buttons.some(b => b.action === 'restart-now')) { outcome = 'won'; break; }
        if (!last.won && ++retries > CAMPAIGN_RETRIES) { outcome = 'lost'; break; }
      }
    }
    if (job.mode === 'fuzz' && elapsed > FUZZ_SECONDS) { outcome = 'survived'; break; }
    if (v.phase === 'play' && v.time > cap) { add('timeout', `no result after ${cap}s of battle: ${v.mine.length} mechs, ${v.unexplored.length} areas unexplored`, elapsed); outcome = 'timeout'; break; }
    if (elapsed > budget) { add('timeout', `job ran ${budget}s without finishing (phase ${v.phase})`); outcome = 'timeout'; break; }

    if (v.phase === 'play') tryAct('think', () => bot.think(d, v));
    else if (v.phase === 'paused' && !bot.randomFrames) tryAct('resume', () => d.pause());
    else tryAct('screen', () => bot.screen(d, v));
    for (const f of watcher.check({ afterInput: true })) add(f.kind, f.detail, elapsed, f.state); // see fresh orders before they can vanish
  }

  if (job.persona !== 'monkey') {
    const s = d.stats;
    if (s.attackClicks >= 10 && s.missedAttacks / s.attackClicks > 0.15)
      add('misclick', `${s.missedAttacks} of ${s.attackClicks} attack clicks on a visible enemy gave no attack order`);
    if (s.hudBlocked >= 5) add('hud-blocked', `${s.hudBlocked} clicks needed were covered by HUD panels`);
  }
  const state = g.run(`JSON.stringify(units.map(u => [u.type, +u.x.toFixed(2), +u.y.toFixed(2), +u.hp.toFixed(2)]).concat([missionTime.toFixed(3), campaign.credits]))`);
  const missions = metrics.collect(g);
  return { id: job.id ?? jobId(job), job, outcome, missions, findings, stats: d.stats, seconds: +elapsed.toFixed(1), hash: hashOf(state + JSON.stringify(missions)) };
}

// Worker entry: run.js posts job ids, gets results back.
const { isMainThread, parentPort, workerData } = require('node:worker_threads');
if (!isMainThread && workerData?.playtestWorker) {
  parentPort.on('message', ({ id, opts }) => {
    try { parentPort.postMessage({ id, result: playJob(id, opts) }); }
    catch (e) { parentPort.postMessage({ id, error: e.stack }); }
  });
}

module.exports = { playJob, parseJob, jobId, seeded, MISSION_CAP };
