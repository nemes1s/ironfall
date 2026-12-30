// The browser's half of a duel. It runs no battle: ten times a second the referee (duel.js, on the
// server) tells it what its side can see, and it draws that a moment later, moving everything
// smoothly from one report to the next. Getting in, the lobby and lost connections are co-op's (coop.js).

const DUEL_BEHIND = 0.15; // s the picture runs behind the newest report, so that there is a next one to move toward
const DUEL_KEPT = 30;     // reports a page in the background holds on to
const DUEL_REASONS = {
  destroyed: ['Their lance is destroyed.', 'Your lance is destroyed.', 'Both lances are destroyed.'],
  crippled: ['Their mechs can no longer walk or shoot.', 'Your mechs can no longer walk or shoot.', 'No mech can walk or shoot any more.'],
  left: ['They left the battle.', 'You left the battle.', 'Everyone left.'],
  away: ['They lost connection for too long.', 'You lost connection for too long.', 'Everyone was gone for too long.'],
  time: ['Time is up, and your lance is the stronger.', 'Time is up, and their lance is the stronger.', 'Time is up, and the lances are even.'],
};

let duelBlips = null; // what contacts() answers in a duel
let duelHints = null; // squares of the map where radar found something, and when

// ---- From the referee -------------------------------------------------------------------------

// A new duel, or this one again after a lost connection: then the ground keeps its marks.
function beginDuel({ seed }) {
  const again = coop.begun?.seed === seed && mode === 'duel';
  Object.assign(coop, { begun: { seed }, over: false, lobby: false, note: '', watch: { views: [], fx: [], clock: 0, puppets: new Map(), again } });
  if (again) return;
  mode = 'duel';
  owners = null; // every mech this page is shown as its own is
  campaign = newCampaign(); // stock mechs; the player's own save is never touched
  duelGround = duelMission(seed);
  startMission(duelGround, upgradedStats);
  units = []; duelBlips = []; duelHints = null;
}

function takeReport({ v, fx = [] }) {
  const watch = coop.watch;
  if (!watch || watch.stale) return; // a change to something this page never had
  watch.views.push(mergeTree(watch.views.at(-1) ?? {}, v));
  watch.fx.push(...fx);
  if (watch.views.length === 1) enterDuel(watch);
  if (watch.views.length > DUEL_KEPT) watch.views.shift();
}

function enterDuel(watch) {
  watch.clock = watch.views[0].time;
  showDuel(0);
  if (!watch.again) { selected = new Set(playerUnits().map(u => u.id)); centerCameraOn([...selected]); }
  phase = 'play';
  overlay.hidden = true;
  updateHud();
}

function endDuelScreen({ result, reason, mine, theirs, time, code }) {
  coop.over = true;
  coop.watch = null;
  phase = 'over';
  if (code) { showDuelScreen('Duel called off', '<p>The server could not finish it. Nobody won.</p>'); return; }
  if (result === 'won') SOUNDS.victory(); else SOUNDS.defeat();
  const words = { won: ['Duel won', 0], lost: ['Duel lost', 1], draw: ['Draw', 2] }[result];
  showDuelScreen(words[0], `<p>${DUEL_REASONS[reason][words[1]]} It took ${formatTime(time)}. You had ${mine} of ${ROSTER.length} mechs standing, they had ${theirs}.</p>`);
}
const showDuelScreen = (title, text) => showScreen(`<h1>${title}</h1>${text}
  <div class="actions"><button class="start-button" data-action="coop-lobby" data-focus>Back to the lobby</button></div>`);

// ---- Drawing it --------------------------------------------------------------------------------

function duelFrame(dt) {
  const watch = coop.watch, newest = watch.views.at(-1);
  if (!newest) return;
  const before = watch.clock, gap = newest.time - DUEL_BEHIND - before;
  watch.clock = Math.min(newest.time, Math.abs(gap) > 0.5 ? newest.time - DUEL_BEHIND : before + dt * (1 + clamp(gap, -0.25, 0.25))); // eases back when out of step
  while (watch.views[1]?.time <= watch.clock) watch.views.shift();
  if (before < DUEL.reveal && watch.clock >= DUEL.reveal) coopNotice('Nobody can hide now: every mech shows on the map');
  showDuel(dt);
}

// Everything the renderer and the HUD read, as it stood at the watch's clock.
function showDuel(dt) {
  const { views: [a, b = a], fx, clock } = coop.watch, k = b === a ? 0 : clamp((clock - a.time) / (b.time - a.time), 0, 1);
  const between = (one, two, f) => one[f] + ((two?.[f] ?? one[f]) - one[f]) * k;
  missionTime = clock;
  kills = ROSTER.length - a.foes;
  showFog(a.fog);
  units = Object.values(a.units).map(one => movePuppet(one, b.units[one.id] ?? one, k, between));
  tracks[PLAYER] = new Map(units.filter(u => u.team === ENEMY).map(u => [u.id, { q: 1, level: 2, x: u.x, y: u.y, err: 0, age: 0 }])); // shown, so seen
  selected = new Set([...selected].filter(id => liveUnit(id)?.team === PLAYER));
  shots = inFlight(a, b, 'shots').map(([s, at]) => showRound(s, clock - at, between(a.shots[s.id] ?? s, b.shots[s.id], 'z')));
  missiles = inFlight(a, b, 'missiles').map(([m, at]) => showMissile(m, clock - at));
  clouds = Object.values(a.clouds).map(c => ({ ...c, x: between(c, b.clouds[c.id], 'x'), y: between(c, b.clouds[c.id], 'y'), age: c.age + clock - a.time }));
  drones = Object.values(a.drones).map(d => ({ kind: 'recon', ...d, ...Object.fromEntries(['x', 'y', 'z'].map(f => [f, between(d, b.drones[d.id], f)])) }));
  duelHints = a.hints;
  duelBlips = a.contacts.map(c => ({ ...c, age: c.age + clock - a.time }));

  while (fx.length && fx[0][0] <= clock) {
    const [at, name, ...args] = fx.shift();
    if (clock - at < 0.5 || name === 'markWreck') DUEL_FX[name](...args.map(v => v ?? undefined)); // not a whole minute's at once for a page that slept
  }
  for (const m of missiles) { const [x, y] = laneOf(m, clock); exhaust(m.x + x - m.vx * 0.04, m.y + y - m.vy * 0.04, m.z - m.vz * 0.04); }
  for (const c of clouds) if (c.kind === 'flare') flareTrail(c);
  beams = beams.filter(o => (o.life -= dt) > 0);
  pings = pings.filter(o => (o.life -= dt) > 0);
  knockTrees();
  updateTrees(dt);
  updateDebris(dt);
  updateParticles(dt);
}

function showFog(rows) {
  if (coop.watch.fog === rows) return; // the same object until a row of it changes
  coop.watch.fog = rows;
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    visible[tileIndex(x, y)] = rows[y][x] === '2' ? 1 : 0;
    explored[tileIndex(x, y)] = rows[y][x] === '0' ? 0 : 1;
  }
  paintFog();
}

const ANGLES = ['heading', 'torso', 'gaitPhase'], SLIDING = ['x', 'y', 'z', 'moveBlend', 'hitFlash'];
const UNSAID = { order: null, targetId: -1, aimId: -1, aimedAt: undefined, barrage: null, lock: null, plantedUntil: 0, ultAt: undefined }; // left out of a report when there is none

// A stand-in for a mech or barrel, dressed as the report says.
function movePuppet(one, two, k, between) {
  const { puppets } = coop.watch, { body, ...said } = one;
  let u = puppets.get(one.id);
  if (!u) puppets.set(one.id, u = spawnUnit(one.type, one.team, [one.x, one.y], { slot: one.slot, heading: one.heading, stats: BODIES[one.type] ? upgradedStats(one.type) : undefined }));
  const step = Math.floor(u.gaitPhase / PI);
  Object.assign(u, UNSAID, said);
  if (!u.body) return u; // a barrel
  for (const f of SLIDING) u[f] = between(one, two, f);
  for (const f of ANGLES) u[f] = one[f] + turnToward(0, two[f] - one[f], 9) * k;
  u.recoil = one.recoil.map((r, i) => r + (two.recoil[i] - r) * k);
  if (one.team === PLAYER) Object.assign(u.body, body);
  else for (const [id, part] of Object.entries(body.parts)) Object.assign(u.body.parts[id], part);
  if (u.moveBlend > 0.4 && Math.floor(u.gaitPhase / PI) !== step) footDust(u, statsOf(u));
  return u;
}

// Rounds to draw now, each as last reported, with the time that was.
function inFlight(a, b, kind) {
  const now = coop.watch.clock, all = { ...a[kind], ...b[kind] };
  return Object.values(all).filter(s => now >= s.since && !(now >= s.end)).map(s => [s, s.end ?? (b[kind][s.id] ? b.time : a.time)]);
}

// drawShots wants to know where a round came from and will land. This page isn't told; it only knows the line.
function showRound(s, dt, z) {
  const x = s.x + s.dx * s.v * dt, y = s.y + s.dy * s.v * dt, back = Math.max(0, s.flown + s.v * dt);
  return { x, y, startZ: z, endZ: z, targetX: x + s.dx * 1000, targetY: y + s.dy * 1000, length: 1000, weapon: s.weapon, team: s.team, muzzle: [x - s.dx * back, y - s.dy * back] };
}
function showMissile(m, dt) {
  const delay = m.lane * SALVO_GAP, homes = m.prey !== undefined;
  return { ...m, x: m.x + m.vx * dt, y: m.y + m.vy * dt, z: Math.max(0, m.z + m.vz * dt), wait: 0, delay, born: m.since - delay, guidance: homes ? 'laser' : null, targetId: m.prey ?? -1, sourceId: -1 };
}

// What the referee notes down (beReferee in duel.js), done for real.
const DUEL_FX = {
  explosion: (...args) => explosion(...args),
  sparks: (...args) => sparks(...args),
  markWreck: (...args) => markWreck(...args),
  launchPuff: at => launchPuff(at),
  backblast: (at, dir) => backblast(at, dir),
  impact: (at, weapon, color, id) => impactEffects(at, weapon, color, liveUnit(id)),
  muzzle(id, team, torso, weapon, at) { const u = coop.watch.puppets.get(id); if (u) muzzleEffects(Object.assign(Object.create(u), { torso }), { weapon }, at); },
  sound: (name, x, y, detail) => SOUNDS[name]({ x, y }, detail),
  call: (id, kind) => { cmCalls.push({ id, kind, until: missionTime + CM_CALL }); },
  beam: (from, to, life, color) => { beams.push({ from, to, life, color }); },
  debris: d => { debris.push({ vx: 0, vy: 0, vz: 0, ...d }); if (debris.length > DEBRIS.max) debris.shift(); },
};

// ---- Screens ---------------------------------------------------------------------------------------

// Space or Esc: there is no pause, the other side plays on.
function toggleDuelMenu() {
  if (phase === 'paused') { phase = 'play'; overlay.hidden = true; return; }
  if (phase !== 'play') return;
  phase = 'paused';
  drag = null;
  showScreen(`<h1>Duel</h1><p>There is no pause: the battle goes on behind this.</p>${controlsHelp()}
    <div class="actions"><button class="start-button" data-action="resume" data-focus>Back to the battle</button>
    <button class="secondary" data-action="coop-leave">Leave and lose</button></div>`);
}

function duelNote() {
  const [seat, since] = Object.entries(coop.away)[0] ?? [];
  if (seat === undefined) return '';
  const left = Math.max(5, 5 * Math.ceil((DUEL.away - (performance.now() - since) / 1000) / 5)); // by fives: read aloud on each change
  return `${playerName(+seat)} lost connection and loses in ${left} s`;
}

const duelRules = () => `
  <h2>Rules</h2>
  <p>Each of you leads a full lance from an opposite corner of new ground. Destroy the other one. You see an enemy only while your mechs do.</p>
  <p>A red square on the map: radar found something in it, not what or how many. Bulwark and Mortar carry radar, and an enemy Hare hears it from far away. Silent (E) turns it off.</p>
  <p>After ${DUEL.reveal / 60} minutes every mech shows on the map. After ${DUEL.limit / 60} the stronger lance wins.</p>`;
