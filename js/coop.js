// Co-op: 2–4 browsers play one lance. (Rooms, seats and the lobby serve duels too; those battles
// are quite different: duel.js.) The server (server/) puts everyone's orders into numbered
// turns, 100 ms each; every browser runs the same turns through the same simulation. The leader,
// the first player there, also sends the server a snapshot now and then, for anyone who drops
// out and comes back or whose battle has come to differ. Design: docs/MULTIPLAYER.md.

const COOP_KEY = 'ironfall-coop'; // this tab's seat: { token: the room in the link, battle: its name on the battle server if that is another, seatKey }
const NAME_LENGTH = 20; // also `maxName` in server/room.go
const COOP_TICK = 1 / 60, TICKS_PER_TURN = 6;
const SNAP_TURNS = 100, HASH_TURNS = 50;
const AWAKE_MS = 4 * 60 * 1000; // the hosted server sleeps 10 min after the last request; an open socket may not count
const RETRY_MS = [500, 1000, 2000, 4000, 8000]; // waits between tries; the last one repeats
const QUIET_MS = { connecting: 15000, battle: 5000, lobby: 25000 }; // silence that means the line is dead: turns come 10 times a second, beats every 10 s
const HANDOVER_MS = 15000; // `handOver` in server/room.go
const LOST_MS = 2000; // a shorter gap gets no screen, only the note
const CATCH_UP = 1.25; // speed with 2 or 3 turns in hand, so a hiccup's delay does not stay
const SPRINT_MS = 12; // time a frame may spend catching up
const PLAYER_COLORS = ['#ffd62e', '#ff9ad5', '#a5e06a', '#cdb0ff'];
const COOP_ERRORS = {
  gone: 'This link no longer leads anywhere. Ask for a new one.',
  full: 'All the places in this battle are taken.',
  started: 'This battle has already begun. Ask to be let in before the next one.',
  moved: 'Your battle goes on in another window or on another device.',
  elsewhere: 'You have another battle open, and can be in only one at a time.',
  busy: 'The server is not taking new battles right now. Try again in a minute.',
};
const restText = rest => `The next battle can begin in ${formatTime(rest)}: five minutes after the last one began.`;

let joining = null; // the room the invite, or Play here, leads to
let coop = null; // { token, battle, socket, room, turns, turn, tick, time, begun, mission, difficulty, note, over, tries, heard, lostAt, lost, away }

const coopOffered = () => !!globalThis.COOP_BUILD; // only pages from the co-op server have one
const coopAt = () => globalThis.COOP_AT ?? location.origin; // hosted, the battles have an address of their own
// Goes into the page as HTML, so nothing that could be markup; the server cleans it too.
const cleanName = name => [...String(name ?? '').replace(/[<>&"'`\\]/g, '').trim()].slice(0, NAME_LENGTH).join('');
const playerName = seat => `${coop?.names[seat] || `Player ${seat + 1}`}${seat === localPlayer ? ' (you)' : ''}`;
const playerTag = seat => `<b class="player" style="--who:${PLAYER_COLORS[seat]}">${playerName(seat)}</b>`;
const isLeader = () => coop?.room?.leader === localPlayer;
const coopSend = message => { if (coop?.socket?.readyState === 1) coop.socket.send(JSON.stringify(message)); };

// ---- Getting in and out ---------------------------------------------------------------

function savedSeat() {
  try { return JSON.parse(sessionStorage.getItem(COOP_KEY)) ?? {}; } catch { return {}; }
}
function saveSeat(seat) {
  try { sessionStorage.setItem(COOP_KEY, JSON.stringify(seat)); } catch {}
  try { localStorage.setItem(COOP_KEY, JSON.stringify(seat)); } catch {} // for a tab closed by mistake
}
function keptSeat() {
  try { return JSON.parse(localStorage.getItem(COOP_KEY)) ?? {}; } catch { return {}; }
}
const linkedRoom = () => /^#(?:coop|duel)=([\w-]{22})$/.exec(globalThis.location?.hash ?? '')?.[1];
const duelLink = () => /^#duel=/.test(globalThis.location?.hash ?? '');
const coopLink = () => `${location.origin}${location.pathname}#${coop.room.duel ? 'duel' : 'coop'}=${coop.token}`;
const roomKind = () => (coop?.room?.duel || duelLink() ? 'Duel' : coop || linkedRoom() ? 'Co-op' : 'Battle');

// Hosted, our own server gives the seats, to who is signed in (server/world/api.mjs). Under `npm run coop` there
// are no accounts: whoever has the link takes one.
// `quiet`: say nothing unless there is a battle to go to.
async function toBattle(what, body = {}, quiet = false) {
  if (!quiet) { phase = 'brief'; showScreen(`<h1>${roomKind()}</h1><p>Connecting…</p>`); }
  const before = dialog.innerHTML;
  let seat = {}, no = null;
  try { seat = await askAccount(what, body); } catch (e) { no = e; }
  if (phase !== 'brief' || dialog.innerHTML !== before) return; // the player went on to something else meanwhile
  if (seat.room) {
    saveSeat({ token: seat.room, battle: seat.token, seatKey: seat.seatKey });
    enterCoop(seat.room, seat.duel);
  } else if (quiet) return;
  else if (!no) showCoopError('That battle is over.');
  else if (no.message === 'signed out') signInFirst(() => toBattle(what, body));
  else showCoopError(no.message === 'rest' ? restText(no.rest) : COOP_ERRORS[no.message] ?? accountError(no), no.message === 'elsewhere' && 'Go there');
}
// Opening the game brings the player's battle here, from whatever window or device it was on.
function resumeBattle() { if (knownAccount()) toBattle('battle', {}, true); }

async function createCoop(duel) {
  if (accountsHere()) { toBattle('room', { duel }); return; }
  try {
    const answer = await fetch(coopAt() + '/rooms', { method: 'POST' });
    if (!answer.ok) throw new Error(answer.status);
    const seat = await answer.json();
    saveSeat(seat);
    enterCoop(seat.token, duel);
  } catch { showCoopError(COOP_ERRORS.busy); }
}

// Nothing is sent before Join: chat apps open links in a browser of their own, which would take a place.
function askCoopJoin(token) {
  if (!explored) startMission(MISSIONS[0], upgradedStats); // a field to show behind the screen
  phase = 'brief';
  joining = token;
  showScreen(`<h1>${roomKind()}</h1><p>${seatFor(token).seatKey ? 'Your place is kept for you.' : duelLink() ? 'You are challenged to a duel.' : 'You are invited to share a lance.'}</p>
    <p>Opened from a chat app? Switch to your own browser first, then join.</p>
    <div class="actions"><button class="start-button" data-action="coop-join" data-focus>Join</button>
    <button class="secondary" data-action="modes">Back to menu</button></div>`);
}

function enterCoop(token, duel) {
  history.replaceState(null, '', `#${duel ? 'duel' : 'coop'}=${token}`);
  coop = { token, socket: null, room: null, turns: [], turn: 0, tick: 0, time: 0, begun: null, mission: 0, difficulty: option('difficulty'), note: '', over: false, tries: 0, lost: false, away: {}, names: {} };
  if (!explored) startMission(MISSIONS[0], upgradedStats); // reloaded: a field to show behind the lobby
  mode = 'coop';
  phase = 'brief';
  sendOrder = order => coopSend({ t: 'cmd', order });
  showScreen(`<h1>${roomKind()}</h1><p>Connecting…</p>`);
  const mine = coop, awake = setInterval(() => {
    if (coop !== mine) clearInterval(awake);
    else fetch(coopAt() + '/awake', { method: 'POST', mode: 'no-cors' }).catch(() => {});
  }, AWAKE_MS);
  connectCoop();
}

// True if the page was opened with a co-op link. A reloaded page goes straight back in.
function openCoopLink() {
  const token = coopOffered() && linkedRoom();
  if (token) (savedSeat().token === token ? enterCoop : askCoopJoin)(token, duelLink());
  return !!token;
}

// This tab's seat, else the one this browser had: one browser, one place.
const seatFor = token => [savedSeat(), keptSeat()].find(s => s.token === token && s.seatKey) ?? {};

function connectCoop() {
  const mine = coop, old = coop.socket;
  coop.socket = null; old?.close();
  if (coop.watch) coop.watch.stale = true; // until the referee starts over
  coop.heard = performance.now();
  const { battle = mine.token, seatKey = '' } = seatFor(mine.token);
  mine.battle = battle;
  const socket = coop.socket = new WebSocket(`${coopAt().replace(/^http/, 'ws')}/ws?room=${battle}`); // the door wants to know which (gate.mjs)
  socket.onopen = () => socket.send(JSON.stringify({ t: 'hello', token: battle, build: COOP_BUILD, seatKey }));
  socket.onmessage = e => { if (coop?.socket !== socket) return; coop.heard = performance.now(); COOP_MESSAGES[JSON.parse(e.data).t]?.(JSON.parse(e.data)); };
  socket.onclose = () => { if (coop?.socket === socket) lostCoop(); };
}

// The line is gone: let go of it and try again, a little later each time, until it works or the player leaves.
function lostCoop() {
  const mine = coop, socket = coop.socket, tries = ++coop.tries;
  coop.socket = null; socket?.close();
  coop.note = 'Connection lost. Reconnecting…';
  if (tries === 1) coop.lostAt = performance.now();
  setTimeout(() => { if (coop === mine && !coop.socket && coop.tries === tries) connectCoop(); }, RETRY_MS[Math.min(tries, RETRY_MS.length) - 1]);
}

// Each frame: a phone that changed networks or woke up may never be told its connection died.
function watchCoopLine() {
  const now = performance.now(), { socket, room, begun, over } = coop;
  if (socket && now - coop.heard > QUIET_MS[socket.readyState === 0 ? 'connecting' : begun && !over && room?.phase === 'battle' ? 'battle' : 'lobby']) lostCoop();
  if (!coop.tries || coop.lost || now - coop.lostAt < LOST_MS) return;
  coop.lost = true;
  drag = null;
  showScreen(`<h1>Connection lost</h1><p>Trying to reconnect by itself.${begun && !over ? room?.duel ? ` The duel goes on. After ${DUEL.away} seconds away you lose it.` : ' The others fight on. After 15 seconds your mechs pass to them, and you get them back when you return.' : ''}</p>
    <div class="actions"><button class="start-button" data-action="coop-retry" data-focus>Try now</button>
    <button class="secondary" data-action="coop-leave">Leave</button></div>`);
}
globalThis.addEventListener?.('online', () => { if (coop?.tries) connectCoop(); });

// Leaving on purpose: the seat is given up, so the others get the mechs at once.
function quitCoop() {
  if (phase === 'paused' && coop.pausedBy === localPlayer) giveOrder({ kind: 'pause', on: false }); // or it stays paused for them
  coopSend({ t: 'leave' });
  try { localStorage.removeItem(COOP_KEY); } catch {}
  leaveCoop();
  showModeSelect();
}

function leaveCoop() {
  const socket = coop?.socket;
  coop = null;
  socket?.close();
  owners = null; localPlayer = 0; sendOrder = null; battleDifficulty = null; aiming = -1; duelBlips = null; duelHints = null;
  usePortableMath(false);
  try { sessionStorage.removeItem(COOP_KEY); } catch {}
  history.replaceState(null, '', location.pathname);
  mode = 'campaign';
  campaign = migrateCampaign(loadCampaign());
}

// `there`: what the button to the battle this player still has should say.
function showCoopError(text, there) {
  const kind = roomKind();
  if (coop) { joining = coop.token; leaveCoop(); }
  phase = 'brief';
  showScreen(`<h1>${kind}</h1><p>${text}</p><div class="actions">${there ? `<button class="start-button" data-action="coop-here" data-focus>${there}</button>
    <button class="secondary" data-action="modes">Back to menu</button>` : '<button class="start-button" data-action="modes" data-focus>Back to menu</button>'}</div>`);
}

// ---- From the server --------------------------------------------------------------------

const COOP_MESSAGES = {
  seat({ seatKey }) { saveSeat({ token: coop.token, battle: coop.battle, seatKey }); coop.note = ''; coop.tries = 0; },
  // The server restarted and forgot us: hand it our copy of the battle, run up to the last turn we have.
  recover() {
    if (coop.begun && !coop.over && !coop.watch) coopFrame(0, true);
    if (!coop) return;
    const { begun, turn, room } = coop, copy = begun && !coop.over && { turn, state: battleState(), seed: begun.seed, mission: begun.mission ?? 0, difficulty: begun.difficulty, home: begun.owners, owners };
    coopSend({ t: 'restore', players: room?.players, ...(room?.duel ? { duel: true } : copy) }); // a duel's only copy is gone with the server
  },
  room(m) {
    const before = coop.room;
    coop.room = m;
    for (const p of m.players) coop.names[p.seat] = cleanName(p.name);
    coop.note = m.phase === 'recover' ? 'The server restarted. Bringing the battle back…' : '';
    localPlayer = m.you;
    coop.busy = '';
    if (duelLink() && !m.duel && m.phase === 'lobby' && isLeader()) { coopSend({ t: 'duel' }); return; } // opened as one
    if (coop.watch && !coop.over && m.phase === 'lobby') { missedCoopEnd(); return; }
    if (!coop.begun) { owners = null; showLobby(); return; }
    if (coop.lobby || (coop.lost && coop.over)) showLobby();
    coop.lost = false;
    coop.away = Object.fromEntries(m.players.filter(p => !p.here).map(p => [p.seat, coop.away[p.seat] ?? performance.now()]));
    if (coop.over && m.phase === 'battle' && isLeader()) coopSend({ t: 'end', turn: coop.turn });
    for (const p of m.players) {
      const was = before?.players.find(q => q.seat === p.seat);
      if (was && was.here !== p.here && !coop.over) coopNotice(`${playerName(p.seat)} ${p.here ? 'is back' : 'lost connection'}`);
    }
    if (m.phase !== 'recover') for (const q of before?.players ?? []) if (!coop.over && !m.players.some(p => p.seat === q.seat)) coopNotice(`${playerName(q.seat)} left the battle`);
  },
  begin(m) { (m.duel ? beginDuel : beginCoopBattle)(m); },
  view(m) { takeReport(m); },
  over(m) { if (coop.begun) endDuelScreen(m); },
  turn({ n, cmds }) {
    if (!coop.begun) return;
    coop.turns.push({ n, cmds });
    if (document.hidden) coopFrame(0, true); // no frames in a hidden tab, but the battle goes on
  },
  error({ code, rest }) {
    if (code === 'busy' || code === 'rest') { coop.busy = code === 'rest' ? restText(rest) : 'The server has no room for another duel right now. Try again in a few minutes.'; showLobby(); return; }
    if (code === 'moved') { showCoopError(COOP_ERRORS.moved, 'Play here'); return; } // and no trying again: the two would take it from each other for ever
    if (code === 'freed') { const { token } = coop; leaveCoop(); toBattle('room/join', { room: token }); return; } // our place in the lobby was kept only for a while
    if (code === 'gone' && coop.room) { showCoopError('The server no longer has this battle. Start a new one.'); return; }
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
  if (coop.notice && performance.now() < coop.notice.until) return coop.notice.text;
  if (coop.turns.length > 20) return 'Catching up…';
  if (!coop.begun || coop.over) return '';
  if (coop.room.duel) return duelNote();
  return Object.entries(coop.away).map(([seat, since]) => { // for as long as they are missing
    if (!owners.includes(+seat)) return `${playerName(+seat)} is away`;
    const left = Math.max(5, 5 * Math.ceil((HANDOVER_MS - performance.now() + since) / 5000)); // by fives: read aloud on each change
    return `${playerName(+seat)} lost connection. Their mechs pass on in ${left} s`;
  }).join('. ');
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
  watchCoopLine();
  if (coop.watch) { duelFrame(dt); return; }
  if (!coop.begun) return;
  const from = performance.now(), sprint = all || coop.turns.length > 3;
  coop.time += dt * (coop.turns.length > 1 ? CATCH_UP : 1);
  while (coop && (coop.time >= COOP_TICK || (sprint && (all || coop.turns.length > 1) && (all || performance.now() - from < SPRINT_MS)))) {
    if (!coopTick()) { if (coop) coop.time = 0; return; } // nothing to run yet: wait for the server
    coop.time = Math.max(0, coop.time - COOP_TICK);
  }
}

function coopTick() {
  if (coop.tick === 0) {
    const next = coop.turns.shift();
    if (!next) { if (!coop.over && coop.room.phase === 'lobby') missedCoopEnd(); return false; }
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
    const gained = ROSTER.filter((type, i) => order.owners[i] === localPlayer && owners[i] !== localPlayer).map(type => UNIT_TYPES[type].name);
    owners = [...order.owners];
    if (gained.length) coopNotice(`${coop.notice && performance.now() < coop.notice.until ? coop.notice.text + '. ' : ''}You now command ${gained.join(', ')}`);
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
    <button class="secondary" data-action="coop-quit">Leave</button></div>`);
}
function askCoopQuit() {
  showScreen(`<h1>Leave the battle?</h1><p>Your mechs pass to the others, and you can't come back to this battle.</p>
    <div class="actions"><button class="start-button" data-action="coop-stay" data-focus>Stay</button>
    <button class="secondary" data-action="coop-leave">Leave the battle</button></div>`);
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
  coop.watch = null;
  phase = 'brief';
  showScreen(`<h1>Battle over</h1><p>It ended while you were ${coop.room.duel ? 'away' : 'out of step with the others'}.</p>
    <div class="actions"><button class="start-button" data-action="coop-lobby" data-focus>Back to the lobby</button></div>`);
}

// ---- Snapshots ------------------------------------------------------------------------------

const flags = bytes => Array.from(bytes).join('');
const unflags = text => Uint8Array.from(text, Number);

// All the simulation goes by, as text. Terrain comes from the mission; looks are left out.
function battleState() {
  return JSON.stringify({ rngSeed, nextId, kills, bounty, missionTime, winCountdown, strandedTimer, fogTimer, units, shots, missiles, clouds, drones, crates, debris, owners,
    paused: phase === 'paused', statuses: objectives.map(o => o.status), tactics: tactics(), tracks: tracks.map(t => [...t]), explored: flags(explored), visible: flags(visible) });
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
  if (s.tactics && objectives[0]) objectives[0].tactics = s.tactics;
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
  </article>
  <article class="mode-card fr">
    <h2>Duel</h2>
    <p>Your lance against a friend's. Send them a link.</p>
    <button class="secondary" data-action="duel-create">New duel</button>
  </article>`;

function showLobby() {
  coop.lobby = true;
  phase = 'brief';
  const { players, owners: shared, phase: at, duel: versus } = coop.room, me = players.find(p => p.seat === localPlayer), here = players.filter(p => p.here);
  const waiting = coop.busy || (here.length < 2 ? 'Waiting for another player.' : here.some(p => !p.ready && p.seat !== coop.room.leader) ? 'Waiting for everyone to be ready.' : '');
  const choice = (key, options) => `<select data-coop="${key}">${options.map(([value, label]) => `<option value="${value}" ${String(coop[key]) === String(value) ? 'selected' : ''}>${label}</option>`).join('')}</select>`;
  showScreen(`
    <p class="kicker"><span>${roomKind()}</span><em>${here.length} of ${versus ? 2 : 4} here</em></p>
    <h1>Lobby</h1>
    ${screenNav(`${at === 'recover' ? '<button class="start-button" disabled>Restoring…</button>' : at === 'battle' ? `<button class="start-button" disabled>${versus ? 'Starting…' : 'Others are still fighting'}</button>` : isLeader()
      ? `<button class="start-button" data-action="coop-start" ${waiting && !coop.busy ? 'disabled' : 'data-focus'}>Start</button>`
      : `<button class="start-button" data-action="coop-ready" data-focus>${me?.ready ? 'Not ready' : 'Ready'}</button>`}
      <button class="secondary" data-action="coop-leave">Leave</button>`)}
    <p>${waiting || (isLeader() ? 'Everyone is ready.' : 'Waiting for the start.')}</p>
    <h2>Invite</h2>
    <p>${accountsHere() ? 'Friends with this link can join until the battle starts. They sign in first.' : 'Anyone with this link can join until the battle starts.'}</p>
    <div class="invite"><input readonly aria-label="Invite link" value="${coopLink()}"><button class="small buy" data-action="coop-copy">Copy</button>
      ${globalThis.navigator?.share ? '<button class="small" data-action="coop-share">Share</button>' : ''}</div>
    <h2>Players</h2>
    <ul class="objectives">${players.map(p => `<li><span>${playerTag(p.seat)}</span><em>${!p.here ? 'away' : p.seat === coop.room.leader ? 'leads' : p.ready ? 'ready' : 'not ready'}</em></li>`).join('')}</ul>
    ${versus ? duelRules() : `<h2>Mechs</h2>
    <p>Tap a mech to swap it for one of yours.</p>
    <div class="lance-strip">${ROSTER.map((type, i) => `
      <button class="chip fr${shared[i] === localPlayer ? ' on' : ''}" data-action="coop-swap" data-slot="${i}">${dollCanvas(`data-type="${type}"`)}
        <span>${UNIT_TYPES[type].name}</span>${playerTag(shared[i])}<small>${ULTIMATES[type].name}</small></button>`).join('')}</div>
    <h2>Mission</h2>
    ${isLeader() ? `<p class="choices">${choice('mission', MISSIONS.map((m, i) => [i, m.name]))} ${choice('difficulty', Object.entries(DIFFICULTY).map(([k, d]) => [k, d.label]))}</p>` : `<p>${playerTag(coop.room.leader)} picks the mission.</p>`}`}
    <details><summary>Controls and info</summary>${controlsHelp()}</details>`);
  for (const canvas of dialog.querySelectorAll('canvas.doll')) {
    const type = canvas.dataset.type, stats = UNIT_TYPES[type];
    drawDoll(canvas, { id: 0, type, team: PLAYER, stats, body: buildBody(type, stats, stockFit(type)) });
  }
}

const COOP_ACTIONS = {
  'coop-create': () => createCoop(false),
  'duel-create': () => createCoop(true),
  'coop-join': () => (accountsHere() ? toBattle('room/join', { room: joining }) : enterCoop(joining, duelLink())),
  'coop-here': () => (accountsHere() ? toBattle('battle') : enterCoop(joining)),
  'coop-leave': quitCoop,
  'coop-quit': askCoopQuit,
  'coop-stay': showCoopPause,
  'coop-retry': connectCoop,
  'coop-lobby': showLobby,
  'coop-ready': () => coopSend({ t: 'ready' }),
  'coop-swap': button => coopSend({ t: 'swap', mech: +button.dataset.slot }),
  'coop-start': () => coopSend({ t: 'start', mission: +coop.mission, difficulty: coop.difficulty }),
  'coop-share': () => navigator.share({ title: `${GAME_NAME} ${roomKind().toLowerCase()}`, url: coopLink() }).catch(() => {}), // closed without sharing
  'coop-copy': async button => {
    const field = dialog.querySelector('.invite input');
    field.select();
    try { await navigator.clipboard.writeText(field.value); } catch { document.execCommand('copy'); } // no clipboard over plain http
    button.textContent = 'Copied';
  },
};
dialog.addEventListener('change', e => { const key = e.target.dataset?.coop; if (key && coop) coop[key] = e.target.value; });
