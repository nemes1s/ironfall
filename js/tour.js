// The training tour: an ordinary mission (TOUR, missions.js) whose objectives are lessons, done
// one after another. It plays with a stock lance and never reads or writes a save.
//   LESSONS  begin  sets the lesson up when its turn comes; optional
//            done   true once the player has done it
// A row's `spawns` join the battle when its turn comes, tagged with the lesson's name, so nothing
// is shot before it is asked for. They are put on the map for the player, unless `hidden`.

const TOUR_KEY = 'ironfall-tour'; // set once the first-visit hint has been answered
const TOUR_WARM = { module: 84, part: 70 }; // heat the guns start the heat lesson with; under the limit, so nothing burns

const currentLesson = () => objectives.find(o => o.type === 'lesson' && o.status === 'open');
const lessonFoes = o => units.filter(u => u.tag === o.lesson && u.hp > 0);
const foesGone = o => !lessonFoes(o).length;
const anyOverride = () => playerUnits().some(u => u.heatOverride);

const LESSONS = {
  select: { done: () => selected.size === 1 && liveUnit([...selected][0])?.type === 'hare' },
  move: { done: o => OBJECTIVE_TYPES.reach.check(o) === 'done' },
  attack: { done: foesGone },
  range: { done: foesGone },
  sight: { done: o => lessonFoes(o).every(u => canSee(PLAYER, u)) },
  lob: { done: foesGone },
  power: {
    begin: () => { for (const u of playerUnits()) u.ultAt = 0; }, // charged, even if used before
    done: () => playerUnits().some(u => u.ultAt > 0) && !playerUnits().some(u => u.barrage), // and the shells are down
  },
  heat: {
    begin: () => {
      for (const u of playerUnits()) {
        u.heatOverride = false;
        for (const id of modulesWith(u, 'weapon')) {
          const m = u.body.modules[id], part = u.body.parts[moduleOf(u, id).part];
          m.heat = Math.max(m.heat, TOUR_WARM.module);
          part.heat = Math.max(part.heat, TOUR_WARM.part);
        }
      }
    },
    done: anyOverride,
  },
  cool: { done: () => !anyOverride() },
  damage: { // they walk into the Bulwark, which can take it, not the Hare out on its own
    begin: o => {
      const near = playerUnits().find(u => u.type === 'bulwark') ?? playerUnits()[0];
      for (const u of lessonFoes(o)) {
        Object.assign(u, { homeX: near.x, homeY: near.y });
        u.path = findPath(u.x, u.y, near.x, near.y);
      }
    },
    done: foesGone,
  },
  repair: {
    begin: o => { crates.push(tileSpot(o.at)); },
    done: o => { const { x, y } = tileSpot(o.at); return !crates.some(c => c.x === x && c.y === y); },
  },
};

// Lifts the fog around a target for good, so there is something to click on.
function chartAround({ x, y }) {
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  for (let j = ty - 2; j <= ty + 2; j++) for (let i = tx - 2; i <= tx + 2; i++) if (inBounds(i, j)) explored[tileIndex(i, j)] = 1;
}

// Where a lesson happens: its `at` tile, or else its target.
function lessonSpot(o) {
  if (o.at) return tileSpot(o.at);
  const foe = lessonFoes(o)[0];
  return foe ? { x: foe.x, y: foe.y } : null;
}

OBJECTIVE_TYPES.lesson = {
  fields: ['lesson', 'mouse', 'touch', 'tip'],
  spots: o => { // in tiles; a target on the move is between them
    const at = o === currentLesson() && lessonSpot(o);
    return at ? [[at.x / TILE - 0.5, at.y / TILE - 0.5]] : [];
  },
  check: o => {
    if (o !== currentLesson()) return null; // one at a time
    const rules = LESSONS[o.lesson];
    if (!o.begun) {
      o.begun = true;
      for (const [type, x, y] of o.spawns ?? []) {
        const foe = spawnFoe([type, x, y, o.lesson]);
        if (!o.hidden) chartAround(foe);
      }
      for (const tile of o.chart ?? []) chartAround(tileSpot(tile));
      rules.begin?.(o);
      return null;
    }
    return rules.done(o) ? 'done' : null;
  },
};

// ---- Panel -------------------------------------------------------------------------

const tourPanel = document.getElementById('tour');
let tourHtml = '';
function renderTour() {
  if (testRange) return renderTestRange();
  const o = mode === 'tour' && currentLesson();
  tourPanel.hidden = !o;
  if (!o) return;
  const html = `
    <p class="kicker"><span>${o.text}</span><em>${objectives.indexOf(o) + 1} / ${objectives.length}</em></p>
    <p class="do mouse-help">${o.mouse}</p><p class="do touch-help">${o.touch}</p>
    <p class="tip">${o.tip}</p>
    <div class="acts">${o.at || o.spawns ? '<button class="secondary" data-tour="show">Show me</button>' : ''}<button class="secondary" data-tour="skip">Skip step</button></div>`;
  if (html !== tourHtml) tourPanel.innerHTML = tourHtml = html;
}
on('missionStart', renderTour);
on('objective', renderTour);

const TOUR_COMMANDS = {
  show(o) {
    const spot = lessonSpot(o);
    if (!spot) return;
    follow = -1;
    fling = { x: 0, y: 0 };
    centerCameraAt(spot.x, spot.y);
    // On a phone the panel sits over the middle: aim for the gap above it.
    const r = tourPanel.getBoundingClientRect();
    if (r.width > viewW / 2) moveCamera(0, (viewH / 2 - (hudCover().top + r.top) / 2) / camera.zoom);
  },
  skip: o => setObjectiveStatus(o, 'done'),
};
tourPanel.addEventListener('click', e => {
  const button = e.target.closest('[data-tour]'), o = currentLesson();
  if (!button || !o || phase !== 'play') return;
  button.blur(); // or the next Space would press it again
  TOUR_COMMANDS[button.dataset.tour](o);
});

// ---- In and out ----------------------------------------------------------------------

function answerTourHint() { try { localStorage.setItem(TOUR_KEY, '1'); } catch {} }
function tourHintDue() {
  try { return !localStorage.getItem(TOUR_KEY) && !lastMode() && !savedCampaign() && !loadRun(); } catch { return false; }
}

const tourHint = () => `
  <article class="info-card tour-hint fr">
    <h2>New here?</h2>
    <span>A short training tour teaches moving, targeting, range, line of sight, powers, heat and damage.</span>
    <button class="start-button" data-action="tour" data-focus>Start the tour</button>
    <button class="link" data-action="tour-dismiss">Not now</button>
  </article>`;

function startTour() {
  answerTourHint();
  mode = 'tour';
  campaign = newCampaign();
  aiming = -1;
  follow = -1;
  startMission(TOUR, upgradedStats);
  phase = 'play';
  overlay.hidden = true;
}

function leaveTour() {
  mode = 'campaign';
  campaign = migrateCampaign(loadCampaign());
  aiming = -1;
  showModeSelect();
}

function endTour(won) {
  showScreen(won ? `
    <h1>Tour complete</h1>
    ${cardGrid(
      statCard('Time', formatTime(missionTime), 'result-card')
      + statCard('Next', 'Three drops, or an endless run', 'result-card')
      + statCard('Reminder', 'Controls are on the pause screen', 'result-card'),
    )}
    <div class="actions">
      <button class="start-button" data-action="campaign" data-focus>${savedCampaign() ? 'Continue campaign' : 'Start campaign'}</button>
      <button class="secondary" data-action="tour-leave">Main menu</button>
    </div>` : `
    <h1>Lance lost</h1>
    ${cardGrid(statCard('Cost', 'Nothing, this is training', 'result-card') + statCard('Lance', 'Whole again', 'result-card'))}
    <div class="actions">
      <button class="start-button" data-action="tour" data-focus>Start again</button>
      <button class="secondary" data-action="tour-leave">Main menu</button>
    </div>`);
}

const TOUR_ACTIONS = {
  tour: startTour,
  'tour-leave': leaveTour,
  'tour-dismiss': () => { answerTourHint(); showModeSelect(); },
};
