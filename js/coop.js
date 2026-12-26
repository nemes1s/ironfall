// Co-op: 2–4 browsers play one lance. The server (server/) puts everyone's orders into numbered
// turns, 100 ms each; every browser runs the same turns through the same simulation. The leader,
// the first player there, also sends the server a snapshot now and then, for anyone who drops
// out and comes back or whose battle has come to differ. Design: docs/MULTIPLAYER.md.

const COOP_KEY = 'ironfall-coop'; // this tab's seat: { token, seatKey }
const COOP_TICK = 1 / 60, TICKS_PER_TURN = 6;
const SNAP_TURNS = 100, HASH_TURNS = 50;
const AWAKE_MS = 4 * 60 * 1000; // the hosted server sleeps 10 min after the last request; an open socket may not count
const SPRINT_MS = 12; // time a frame may spend catching up
const PLAYER_COLORS = ['#ffd62e', '#ff9ad5', '#a5e06a', '#cdb0ff'];
const COOP_ERRORS = {
  gone: 'This link no longer leads anywhere. Ask for a new one.',
  full: 'All four places in this lance are taken.',
  started: 'This battle has already begun. Ask to be let in before the next one.',
  moved: 'You opened this battle in another tab or window.',
};

let coop = null; // { token, socket, room, turns, turn, tick, time, begun, mission, difficulty, note, over }

const coopOffered = () => !!globalThis.COOP_BUILD; // only pages from the co-op server have one
const playerName = seat => `Player ${seat + 1}${seat === localPlayer ? ' (you)' : ''}`;
const playerTag = seat => `<b class="player" style="--who:${PLAYER_COLORS[seat]}">${playerName(seat)}</b>`;
const isLeader = () => coop?.room?.leader === localPlayer;
const coopSend = message => { if (coop?.socket?.readyState === 1) coop.socket.send(JSON.stringify(message)); };

// ---- Getting in and out ---------------------------------------------------------------

function savedSeat() {
  try { return JSON.parse(sessionStorage.getItem(COOP_KEY)) ?? {}; } catch { return {}; }
}
function saveSeat(seat) {
  try { sessionStorage.setItem(COOP_KEY, JSON.stringify(seat)); } catch {}
}
const linkedRoom = () => /^#coop=([\w-]{22})$/.exec(globalThis.location?.hash ?? '')?.[1];
const coopLink = () => `${location.origin}${location.pathname}#coop=${coop.token}`;

async function createCoop(password = '') {
  try {
    const answer = await fetch('/rooms', { method: 'POST', body: password });
    if (answer.status === 401) { askCoopPassword(password && 'That is not the password.'); return; }
    if (!answer.ok) throw new Error(answer.status);
    const seat = await answer.json();
    saveSeat(seat);
    history.replaceState(null, '', '#coop=' + seat.token);
    enterCoop(seat.token);
  } catch { showCoopError('The server is not taking new battles right now. Try again in a minute.'); }
}

// The hosted server (server/cloudflare/) lets only its owner open battles; friends need just the link.
function askCoopPassword(wrong) {
  showScreen(`<h1>Co-op</h1><p>${wrong || 'Opening a battle here needs the creator password. Friends join with just the link.'}</p>
    <div class="invite"><input type="password" id="coop-password" autocomplete="current-password" aria-label="Creator password" data-focus></div>
    <div class="actions"><button class="start-button" data-action="coop-create">Open the battle</button>
    <button class="secondary" data-action="modes">Back to menu</button></div>`);
  dialog.querySelector('#coop-password')?.addEventListener('keydown', e => {
    e.stopPropagation(); // typing is not playing
    if (e.key === 'Enter') createCoop(e.target.value);
  });
}

function enterCoop(token) {
  coop = { token, socket: null, room: null, turns: [], turn: 0, tick: 0, time: 0, begun: null, mission: 0, difficulty: option('difficulty'), note: '', over: false };
  if (!explored) startMission(MISSIONS[0], upgradedStats); // opened by a link: a field to show behind the lobby
  mode = 'coop';
  phase = 'brief';
  sendOrder = order => coopSend({ t: 'cmd', order });
  showScreen('<h1>Co-op</h1><p>Connecting…</p>');
  const mine = coop, awake = setInterval(() => {
    if (coop !== mine) clearInterval(awake);
    else fetch('/style.css', { method: 'HEAD', cache: 'no-store' }).catch(() => {});
  }, AWAKE_MS);
  connectCoop();
}

// True if the page was opened with a co-op link.
function openCoopLink() {
  const token = coopOffered() && linkedRoom();
  if (token) enterCoop(token);
  return !!token;
}

function connectCoop() {
  const mine = coop, saved = savedSeat();
  const socket = coop.socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  socket.onopen = () => socket.send(JSON.stringify({ t: 'hello', token: mine.token, build: COOP_BUILD, seatKey: saved.token === mine.token ? saved.seatKey : '' }));
  socket.onmessage = e => { if (coop?.socket === socket) COOP_MESSAGES[JSON.parse(e.data).t]?.(JSON.parse(e.data)); };
  socket.onclose = () => {
    if (coop?.socket !== socket) return;
    coop.note = 'Connection lost. Reconnecting…';
    setTimeout(() => { if (coop === mine && coop.socket === socket) connectCoop(); }, 1000);
  };
}

function leaveCoop() {
  const socket = coop?.socket;
  coop = null;
  socket?.close();
  owners = null; localPlayer = 0; sendOrder = null; battleDifficulty = null; aiming = -1;
  usePortableMath(false);
  try { sessionStorage.removeItem(COOP_KEY); } catch {}
  history.replaceState(null, '', location.pathname);
  mode = 'campaign';
  campaign = migrateCampaign(loadCampaign());
}

function showCoopError(text) {
  if (coop) leaveCoop();
  phase = 'brief';
  showScreen(`<h1>Co-op</h1><p>${text}</p><div class="actions"><button class="start-button" data-action="modes" data-focus>Back to menu</button></div>`);
}

// ---- From the server --------------------------------------------------------------------

const COOP_MESSAGES = {
  seat({ seatKey }) { saveSeat({ token: coop.token, seatKey }); coop.note = ''; },
  room(m) {
    const before = coop.room;
    coop.room = m;
    localPlayer = m.you;
    if (!coop.begun) { owners = null; showLobby(); return; }
    if (coop.lobby) showLobby();
    if (coop.over && m.phase === 'battle' && isLeader()) coopSend({ t: 'end', turn: coop.turn });
    for (const p of m.players) {
      const was = before?.players.find(q => q.seat === p.seat);
      if (was && was.here !== p.here && !coop.over) coopNotice(`${playerName(p.seat)} ${p.here ? 'is back' : 'left'}`);
    }
  },
  begin(m) { beginCoopBattle(m); },
  turn({ n, cmds }) {
    if (!coop.begun) return;
    coop.turns.push({ n, cmds });
    if (document.hidden) coopFrame(0, true); // no frames in a hidden tab, but the battle goes on
  },
  error({ code }) {
    if (code !== 'reload') { showCoopError(COOP_ERRORS[code] ?? 'The server closed this battle.'); return; }
    if (savedSeat().reloaded) { showCoopError('This page is out of date. Close it and open the link again.'); return; }
    saveSeat({ ...savedSeat(), token: coop.token, reloaded: true });
    location.reload();
  },
};

function coopNotice(text) {
  coop.notice = { text, until: performance.now() + 4000 };
}
// What the strip at the top says (hud.js): trouble first, then news.
function coopNote() {
  if (!coop) return '';
  if (coop.note) return coop.note;
  if (coop.turns.length > 20) return 'Catching up…';
  return coop.notice && performance.now() < coop.notice.until ? coop.notice.text : '';
}

// ---- The battle ---------------------------------------------------------------------------

// A new battle, one to rejoin, or this one again because ours came to differ.
function beginCoopBattle(m) {
  const again = coop.begun?.seed === m.seed, view = again && { ...camera }, picked = [...selected];
  Object.assign(coop, { begun: m, turns: [...(m.turns ?? [])], turn: m.turn ?? 0, tick: 0, time: 0, over: false, lobby: false, note: '' });
  coop.mission = m.mission ?? 0;
  mode = 'coop';
  usePortableMath(true);
  battleDifficulty = m.difficulty;
  owners = [...m.owners];
  campaign = newCampaign(); // stock mechs; the player's own save is never touched
  campaign.mission = MISSIONS[coop.mission] ? coop.mission : 0;
  startMission(currentMission(), upgradedStats);
  seedRandom(m.seed);
  phase = 'play';
  if (m.state && !loadBattleState(m.state)) { showCoopError('This battle could not be loaded.'); return; }
  if (view) { Object.assign(camera, view); selected = new Set(picked.filter(id => { const u = liveUnit(id); return u && isMine(u); })); }
  else centerCameraOn([...selected]);
  if (phase === 'paused') showCoopPause();
  else overlay.hidden = true;
  updateHud();
}

// Runs as many ticks as the time calls for and the turns in hand allow; faster when behind.
function coopFrame(dt, all = false) {
  if (!coop.begun) return;
  const from = performance.now(), sprint = all || coop.turns.length > 3;
  coop.time += dt;
  while (coop && (coop.time >= COOP_TICK || (sprint && (all || coop.turns.length > 1) && (all || performance.now() - from < SPRINT_MS)))) {
    if (!coopTick()) { if (coop) coop.time = 0; return; } // nothing to run yet: wait for the server
    coop.time = Math.max(0, coop.time - COOP_TICK);
  }
}

function coopTick() {
  if (coop.tick === 0) {
    const next = coop.turns.shift();
    if (!next) { if (!coop.over && coop.room.phase !== 'battle') missedCoopEnd(); return false; }
    if (next.n !== coop.turn + 1) { coop.socket.close(); return false; } // a gap: come back and sync
    coop.turn = next.n;
    for (const { player, order } of next.cmds ?? []) runCoopOrder(order, player);
  }
  if (phase === 'play') update(COOP_TICK);
  coop.tick = (coop.tick + 1) % TICKS_PER_TURN;
  if (coop.tick === 0) {
    if (coop.turn % HASH_TURNS === 0) coopSend({ t: 'hash', turn: coop.turn, h: battleHash() });
    if (coop.turn % SNAP_TURNS === 0 && isLeader() && !coop.over) coopSend({ t: 'snap', turn: coop.turn, state: battleState() });
  }
  return true;
}

function runCoopOrder(order, player) {
  if (coop.over) return;
  if (player === -1) { // the server: a player left or came back
    if (order.kind !== 'owners') return;
    owners = [...order.owners];
    selected = new Set([...selected].filter(id => { const u = liveUnit(id); return u && isMine(u); }));
    if (!selected.has(aiming)) aiming = -1;
    updateHud();
  } else if (order?.kind === 'pause') {
    if (order.on && phase === 'play') { phase = 'paused'; coop.pausedBy = player; showCoopPause(); }
    else if (!order.on && phase === 'paused') { phase = 'play'; overlay.hidden = true; }
  } else if (phase === 'play') applyOrder(order, player);
}

const coopTogglePause = () => { if (['play', 'paused'].includes(phase)) giveOrder({ kind: 'pause', on: phase === 'play' }); };
function showCoopPause() {
  drag = null;
  showScreen(`<h1>Paused</h1>${coop.pausedBy === undefined ? '' : `<p>by ${playerTag(coop.pausedBy)}</p>`}${controlsHelp()}
    <div class="actions"><button class="start-button" data-action="resume" data-focus>Resume for everyone</button>
    <button class="secondary" data-action="coop-leave">Leave</button></div>`);
}

// From endMission: nothing is banked, everyone goes back to the same lobby.
function endCoopBattle(won) {
  coop.over = true;
  if (won && coop.mission < MISSIONS.length - 1) coop.mission++;
  if (isLeader()) coopSend({ t: 'end', turn: coop.turn });
  showScreen(`
    <h1>${won ? 'Mission complete' : 'Lance lost'}</h1>
    <p>${currentMission().name} ${won ? 'won' : 'lost'} after ${formatTime(missionTime)} with ${playerUnits().length} of ${ROSTER.length} mechs standing and ${kills} kills.</p>
    ${objectiveRows(objectives.map(o => ({ ...o, text: `${o.text}: ${o.status === 'done' ? 'done' : 'missed'}`, reward: 0 })))}
    <div class="actions"><button class="start-button" data-action="coop-lobby" data-focus>Back to the lobby</button></div>`);
}

// The leader's battle ended while we were away or apart: no more turns will come for ours.
function missedCoopEnd() {
  coop.over = true;
  phase = 'brief';
  showScreen(`<h1>Battle over</h1><p>It ended while you were out of step with the others.</p>
    <div class="actions"><button class="start-button" data-action="coop-lobby" data-focus>Back to the lobby</button></div>`);
}

// ---- Snapshots ------------------------------------------------------------------------------

const flags = bytes => Array.from(bytes).join('');
const unflags = text => Uint8Array.from(text, Number);

// All the simulation goes by, as text. Terrain comes from the mission; looks are left out.
function battleState() {
  return JSON.stringify({ rngSeed, nextId, kills, bounty, missionTime, winCountdown, strandedTimer, fogTimer, units, shots, missiles, clouds, drones, crates, debris, owners,
    paused: phase === 'paused', statuses: objectives.map(o => o.status), tracks: tracks.map(t => [...t]), explored: flags(explored), visible: flags(visible) });
}
function battleHash() {
  const text = battleState();
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}

// Comes from another player's browser, and the HUD writes names into the page as HTML: text that
// could hold markup is refused. False if it can't be used.
function loadBattleState(text) {
  if (/[<>&\\]/.test(text)) return false;
  let s;
  try { s = JSON.parse(text); } catch { return false; }
  if (!Array.isArray(s.units) || !s.units.every(u => Object.hasOwn(UNIT_TYPES, u.type))) return false;
  rngSeed = s.rngSeed;
  ({ nextId, kills, bounty, missionTime, winCountdown, strandedTimer, fogTimer, units, shots, missiles, clouds, drones, crates, debris, owners } = s);
  for (const u of units) if (u.dodgeSpot && String(u.path[0]) === String(u.dodgeSpot)) u.dodgeSpot = u.path[0]; // compared by identity
  objectives.forEach((o, i) => { o.status = s.statuses[i]; });
  tracks = s.tracks.map(t => new Map(t));
  explored = unflags(s.explored);
  visible = unflags(s.visible);
  beams = []; pings = [];
  phase = s.paused ? 'paused' : 'play';
  selected = new Set(myUnits().map(u => u.id));
  return true;
}

// ---- Lobby -------------------------------------------------------------------------------------

const coopCard = () => !coopOffered() ? '' : `
  <article class="mode-card fr">
    <h2>Co-op</h2>
    <p>Two to four players share the lance. Send them a link.</p>
    <button class="secondary" data-action="coop-create">New co-op battle</button>
  </article>`;

function showLobby() {
  coop.lobby = true;
  phase = 'brief';
  const { players, owners: shared, phase: at } = coop.room, me = players.find(p => p.seat === localPlayer), here = players.filter(p => p.here);
  const waiting = here.length < 2 ? 'Waiting for another player.' : here.some(p => !p.ready && p.seat !== coop.room.leader) ? 'Waiting for everyone to be ready.' : '';
  const choice = (key, options) => `<select data-coop="${key}">${options.map(([value, label]) => `<option value="${value}" ${String(coop[key]) === String(value) ? 'selected' : ''}>${label}</option>`).join('')}</select>`;
  showScreen(`
    <p class="kicker"><span>Co-op</span><em>${here.length} of 4 here</em></p>
    <h1>Lobby</h1>
    ${screenNav(`${at === 'battle' ? '<button class="start-button" disabled>Others are still fighting</button>' : isLeader()
      ? `<button class="start-button" data-action="coop-start" ${waiting ? 'disabled' : 'data-focus'}>Start</button>`
      : `<button class="start-button" data-action="coop-ready" data-focus>${me?.ready ? 'Not ready' : 'Ready'}</button>`}
      <button class="secondary" data-action="coop-leave">Leave</button>`)}
    <p>${waiting || (isLeader() ? 'Everyone is ready.' : 'Waiting for the start.')}</p>
    <h2>Invite</h2>
    <p>Anyone with this link can join until the battle starts.</p>
    <div class="invite"><input readonly aria-label="Invite link" value="${coopLink()}"><button class="small buy" data-action="coop-copy">Copy</button>
      ${globalThis.navigator?.share ? '<button class="small" data-action="coop-share">Share</button>' : ''}</div>
    <h2>Players</h2>
    <ul class="objectives">${players.map(p => `<li><span>${playerTag(p.seat)}</span><em>${!p.here ? 'away' : p.seat === coop.room.leader ? 'leads' : p.ready ? 'ready' : 'not ready'}</em></li>`).join('')}</ul>
    <h2>Mechs</h2>
    <p>Tap a mech to swap it for one of yours.</p>
    <div class="lance-strip">${ROSTER.map((type, i) => `
      <button class="chip fr${shared[i] === localPlayer ? ' on' : ''}" data-action="coop-swap" data-slot="${i}">${dollCanvas(`data-type="${type}"`)}
        <span>${UNIT_TYPES[type].name}</span>${playerTag(shared[i])}<small>${ULTIMATES[type].name}</small></button>`).join('')}</div>
    <h2>Mission</h2>
    ${isLeader() ? `<p class="choices">${choice('mission', MISSIONS.map((m, i) => [i, m.name]))} ${choice('difficulty', Object.entries(DIFFICULTY).map(([k, d]) => [k, d.label]))}</p>` : `<p>${playerTag(coop.room.leader)} picks the mission.</p>`}
    <details><summary>Controls</summary>${controlsHelp()}</details>`);
  for (const canvas of dialog.querySelectorAll('canvas.doll')) {
    const type = canvas.dataset.type, stats = UNIT_TYPES[type];
    drawDoll(canvas, { id: 0, type, team: PLAYER, stats, body: buildBody(type, stats, stockFit(type)) });
  }
}

const COOP_ACTIONS = {
  'coop-create': () => createCoop(dialog.querySelector('#coop-password')?.value),
  'coop-leave': () => { leaveCoop(); showModeSelect(); },
  'coop-lobby': showLobby,
  'coop-ready': () => coopSend({ t: 'ready' }),
  'coop-swap': button => coopSend({ t: 'swap', mech: +button.dataset.slot }),
  'coop-start': () => coopSend({ t: 'start', mission: +coop.mission, difficulty: coop.difficulty }),
  'coop-share': () => navigator.share({ title: 'Ironfall co-op', url: coopLink() }).catch(() => {}), // closed without sharing
  'coop-copy': async button => {
    const field = dialog.querySelector('.invite input');
    field.select();
    try { await navigator.clipboard.writeText(field.value); } catch { document.execCommand('copy'); } // no clipboard over plain http
    button.textContent = 'Copied';
  },
};
dialog.addEventListener('change', e => { const key = e.target.dataset?.coop; if (key && coop) coop[key] = e.target.value; });
