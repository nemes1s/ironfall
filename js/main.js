// Game loop and start-up.

const MAX_FRAME_TIME = 0.05; // longer frames (tab switches) are clamped so nothing jumps
const HUD_INTERVAL = 0.25;
let lastFrame = performance.now();
let hudTimer = 0;

function gameLoop(now) {
  const dt = Math.min(MAX_FRAME_TIME, (now - lastFrame) / 1000);
  lastFrame = now;
  if (phase === 'play') {
    update(dt);
    if ((hudTimer -= dt) <= 0) { hudTimer = HUD_INTERVAL; updateHud(); }
  }
  panCamera(dt);
  render();
  requestAnimationFrame(gameLoop);
}

// When the page is updated while open, claude.ai hands back the last snapshot so
// a battle in progress survives. SAVE_VERSION skips snapshots from older code.
const SAVE_VERSION = 2;

function start(saved) {
  resize();
  newGame();
  if (saved?.version === SAVE_VERSION && saved.phase === 'play') {
    ({ units, crates, nextId, kills, missionTime, camera } = saved);
    explored = Uint8Array.from(saved.explored);
    selected = new Set(saved.selected);
    phase = 'play';
    overlay.hidden = true;
    updateFog();
  }
  updateHud();
  requestAnimationFrame(gameLoop);
}

window.claude?.hot?.snapshot?.(() => ({
  version: SAVE_VERSION, phase, units, crates, nextId, kills, missionTime, camera,
  explored: Array.from(explored || []), selected: [...selected],
}));
if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start(window.claude?.hot?.data ?? {});
