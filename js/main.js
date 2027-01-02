// Game loop and start-up.

const MAX_FRAME_TIME = 0.05; // longer frames (tab switches) are clamped so nothing jumps
const HUD_INTERVAL = 0.25;
let lastFrame = performance.now();
let hudTimer = 0;

function gameLoop(now) {
  const dt = Math.min(MAX_FRAME_TIME, (now - lastFrame) / 1000);
  lastFrame = now;
  if (coop) coopFrame(dt);
  if (phase === 'play') {
    if (!coop) update(dt);
    if ((hudTimer -= dt) <= 0) { hudTimer = HUD_INTERVAL; updateHud(); }
  }
  updateNote();
  updateCamera(dt);
  render();
  requestAnimationFrame(gameLoop);
}

// When the page is updated while open, claude.ai hands back the last snapshot so
// a battle in progress survives. SAVE_VERSION skips snapshots from older code.
const SAVE_VERSION = 14;

function start(saved) {
  resize();
  camera.zoom = startZoom();
  if (saved?.version === SAVE_VERSION && saved.campaign) {
    mode = saved.mode || 'campaign';
    campaign = mode === 'run' ? migrateRun(saved.campaign) : migrateCampaign(saved.campaign);
  }
  if (saved?.version === SAVE_VERSION && ['play', 'paused'].includes(saved.phase)) { if (saved.testRange) startTestRange(saved.testRange.key); else showBriefing(); }
  else if (!openCoopLink() && !openAccountLink()) { showModeSelect(); resumeBattle(); }
  if (saved?.version === SAVE_VERSION && ['play', 'paused'].includes(saved.phase)) {
    ({ units, missiles, clouds, drones, crates, debris, nextId, kills, bounty, missionTime, camera, objectives } = saved);
    testRange = saved.testRange ?? null;
    explored = Uint8Array.from(saved.explored);
    selected = new Set(saved.selected);
    phase = 'play';
    overlay.hidden = true;
    updateFog();
    updateSenses(PLAYER, true);
    renderTour();
    if (saved.phase === 'paused') togglePause();
    for (const [i, fall, dir] of saved.felled ?? []) if (trees[i]) Object.assign(trees[i], { hit: true, fall, dir });
  }
  updateHud();
  requestAnimationFrame(gameLoop);
}

window.claude?.hot?.snapshot?.(() => ({
  version: SAVE_VERSION, phase, mode, campaign, units, missiles, clouds, drones, crates, debris, nextId, kills, bounty, missionTime, camera, objectives, testRange,
  explored: Array.from(explored || []), selected: [...selected],
  felled: trees.flatMap((t, i) => (t.hit ? [[i, t.fall, t.dir]] : [])),
}));
if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start(window.claude?.hot?.data ?? {});
