// Camera, mouse, touch and keyboard.

const keysDown = new Set();
const mouse = { x: 0, y: 0, inside: false };
// While the left button or a finger is down: {id, startX, startY, x, y, mode} in screen pixels.
// `mode` is null until it moves far enough, then 'box' (select) or 'pan' (move the map).
let drag = null;
const DRAG_THRESHOLD = 6;
const TOUCH_DRAG_THRESHOLD = 12; // fingers wobble more than a mouse
const TOUCH_BOX_DELAY = 350; // ms a finger must rest before dragging draws a box instead of panning
const PAN_SPEED = 750;
const EDGE_PAN_MARGIN = 8;
const FORMATION_SPACING = 40;

function clampCamera() {
  const fit = (pos, min, max, size) => (max - min < size ? (min + max - size) / 2 : clamp(pos, min, max - size));
  camera.x = fit(camera.x, CAMERA_BOUNDS.left, CAMERA_BOUNDS.right, viewW);
  camera.y = fit(camera.y, CAMERA_BOUNDS.top, CAMERA_BOUNDS.bottom, viewH);
}

function panCamera(dt) {
  const held = (...keys) => keys.some(k => keysDown.has(k));
  let dx = 0, dy = 0;
  if (held('a', 'arrowleft')) dx--;
  if (held('d', 'arrowright')) dx++;
  if (held('w', 'arrowup')) dy--;
  if (held('s', 'arrowdown')) dy++;
  if (mouse.inside && !drag && phase === 'play') {
    if (mouse.x < EDGE_PAN_MARGIN) dx--;
    if (mouse.x > viewW - EDGE_PAN_MARGIN) dx++;
    if (mouse.y < EDGE_PAN_MARGIN) dy--;
    if (mouse.y > viewH - EDGE_PAN_MARGIN) dy++;
  }
  camera.x += dx * PAN_SPEED * dt;
  camera.y += dy * PAN_SPEED * dt;
  clampCamera();
}

function centerCameraOn(ids) {
  const group = ids.map(liveUnit).filter(Boolean);
  if (!group.length) return;
  const avg = key => group.reduce((sum, u) => sum + u[key], 0) / group.length;
  const [sx, sy] = toScreen(avg('x'), avg('y'));
  camera.x = sx - viewW / 2;
  camera.y = sy - viewH / 2;
  clampCamera();
}

function resize() {
  pixelRatio = devicePixelRatio || 1;
  viewW = innerWidth;
  viewH = innerHeight;
  canvas.width = viewW * pixelRatio;
  canvas.height = viewH * pixelRatio;
  clampCamera();
}

const groundUnderPointer = e => screenToGround(e.clientX + camera.x, e.clientY + camera.y);

// The visible unit under the pointer. Units stand upright, so measure to their middle.
function unitUnderPointer(e) {
  const px = e.clientX + camera.x, py = e.clientY + camera.y;
  let best = null, bestDist = Infinity;
  for (const u of units) {
    if (!isVisibleToPlayer(u)) continue;
    const [sx, sy] = toScreen(u.x, u.y, unitTop(u) * 0.5);
    const d = Math.hypot(sx - px, sy - py);
    if (d < statsOf(u).size + 8 && d < bestDist) { bestDist = d; best = u; }
  }
  return best;
}

// Order the selection to attack the enemy or object under the pointer, or move there in formation.
function issueOrder(e) {
  if (!selected.size) return;
  const group = [...selected].map(liveUnit).filter(Boolean);
  const target = unitUnderPointer(e);
  if (target && target.team !== PLAYER) {
    for (const u of group) { u.order = 'attack'; u.targetId = target.id; u.repathTimer = 0; }
    SOUNDS.attackOrder();
    pings.push({ x: target.x, y: target.y, life: 0.6, color: '#ff5a46' });
    return;
  }
  const dest = groundUnderPointer(e);
  const cols = Math.ceil(Math.sqrt(group.length)), rows = Math.ceil(group.length / cols);
  group.forEach((u, i) => {
    const ox = (i % cols - (cols - 1) / 2) * FORMATION_SPACING;
    const oy = (Math.floor(i / cols) - (rows - 1) / 2) * FORMATION_SPACING;
    u.order = 'move';
    u.targetId = -1;
    u.path = findPath(u.x, u.y, dest.x + ox, dest.y + oy);
  });
  SOUNDS.moveOrder();
  pings.push({ x: dest.x, y: dest.y, life: 0.6, color: SELECT_COLOR });
}

// Left click: select own unit (shift toggles), otherwise give an order.
function handleClick(e) {
  const u = unitUnderPointer(e);
  if (u && u.team === PLAYER) {
    if (!e.shiftKey) selected = new Set([u.id]);
    else if (selected.has(u.id)) selected.delete(u.id);
    else selected.add(u.id);
    return;
  }
  issueOrder(e);
}

function selectInBox(box, additive) {
  const left = Math.min(box.x, box.startX) + camera.x, right = Math.max(box.x, box.startX) + camera.x;
  const top = Math.min(box.y, box.startY) + camera.y, bottom = Math.max(box.y, box.startY) + camera.y;
  if (!additive) selected = new Set();
  for (const u of playerUnits()) {
    const [sx, sy] = toScreen(u.x, u.y, unitTop(u) * 0.5);
    if (sx >= left && sx <= right && sy >= top && sy <= bottom) selected.add(u.id);
  }
}

// ---- Event listeners ---------------------------------------------------------

addEventListener('dragstart', e => e.preventDefault()); // no native image drag
canvas.addEventListener('contextmenu', e => e.preventDefault());

canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (phase !== 'play') return;
  if (e.button === 2 || e.ctrlKey) { issueOrder(e); return; } // right click, or ctrl-click on a Mac
  if (e.button === 0 && !drag) { // ignore extra fingers
    drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, startTime: e.timeStamp, mode: null };
    canvas.setPointerCapture(e.pointerId);
  }
});
canvas.addEventListener('pointermove', e => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.inside = e.pointerType !== 'touch'; // fingers don't scroll at the screen edge
  if (drag?.id !== e.pointerId) return;
  if (!drag.mode) {
    const touch = e.pointerType === 'touch';
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > (touch ? TOUCH_DRAG_THRESHOLD : DRAG_THRESHOLD))
      drag.mode = touch && e.timeStamp - drag.startTime < TOUCH_BOX_DELAY ? 'pan' : 'box';
  }
  if (drag.mode === 'pan') {
    camera.x -= e.clientX - drag.x;
    camera.y -= e.clientY - drag.y;
    clampCamera();
  }
  if (drag.mode) { drag.x = e.clientX; drag.y = e.clientY; }
});
canvas.addEventListener('pointerleave', () => { mouse.inside = false; });
canvas.addEventListener('pointerup', e => {
  if (drag?.id !== e.pointerId) return;
  const done = drag;
  drag = null;
  if (done.mode === 'box') selectInBox(done, e.shiftKey);
  else if (!done.mode) handleClick(e);
});
canvas.addEventListener('pointercancel', e => { if (drag?.id === e.pointerId) drag = null; });

// Two-finger scroll on a touchpad (or a mouse wheel) moves the map.
canvas.addEventListener('wheel', e => {
  if (e.ctrlKey) return; // a pinch: leave zooming to the browser
  e.preventDefault(); // or a sideways swipe would go back a page
  const unit = e.deltaMode === 1 ? 16 : 1; // some mice report lines, not pixels
  camera.x += e.deltaX * unit;
  camera.y += e.deltaY * unit;
  clampCamera();
}, { passive: false });

function moveCameraFromMinimap(e) {
  if (!(e.buttons & 1)) return;
  const r = minimap.getBoundingClientRect();
  camera.x = (e.clientX - r.left) / r.width * minimap.width / MINIMAP_SCALE + CAMERA_BOUNDS.left - viewW / 2;
  camera.y = (e.clientY - r.top) / r.height * minimap.height / MINIMAP_SCALE - viewH / 2;
  clampCamera();
}
minimap.addEventListener('pointerdown', e => {
  e.preventDefault();
  minimap.setPointerCapture(e.pointerId);
  moveCameraFromMinimap(e);
});
minimap.addEventListener('pointermove', moveCameraFromMinimap);

// Select these mechs, or find them on the map if they already are the selection.
function selectOrFind(ids) {
  if (ids.length === selected.size && ids.every(id => selected.has(id))) centerCameraOn(ids);
  else selected = new Set(ids);
}
const allMechIds = () => playerUnits().map(u => u.id);

cardBar.addEventListener('click', e => {
  if (e.target.closest('#select-all')) { selectOrFind(allMechIds()); updateHud(); return; }
  const card = e.target.closest('.card');
  const u = card && unitInSlot(+card.dataset.slot);
  if (!u) return;
  if (e.shiftKey) selected.add(u.id);
  else selectOrFind([u.id]);
  updateHud();
});

document.getElementById('pause-button').addEventListener('click', () => togglePause()); // small screens only: no Esc key there

// On small screens the objectives are folded to one line; tap to unfold.
objectivePanel.addEventListener('click', () => objectivePanel.classList.toggle('unfolded'));

addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (key === ' ' && e.target.closest?.('#options, #options-button')) return; // Space works the controls there
  if (e.target.closest?.('#options select')) return; // so do arrows and letters in a menu
  if (key === 'escape') { // with the Options panel open, Esc only closes that
    if (!e.repeat && !optionsPanel.matches(':popover-open')) togglePause();
    return;
  }
  keysDown.add(key);
  if (phase !== 'play') return;
  if (key.startsWith('arrow') || key === ' ') e.preventDefault();

  if (['1', '2', '3', '4'].includes(key)) {
    const u = unitInSlot(+key - 1);
    if (u) { if (e.shiftKey) selected.add(u.id); else selected = new Set([u.id]); }
  }
  if (key === 'q') selected = new Set(allMechIds());
  if (key === 'x') for (const id of selected) { const u = liveUnit(id); if (u) { u.path = []; u.order = null; } }
  if (key === ' ') centerCameraOn([...selected]);
});
addEventListener('keyup', e => keysDown.delete(e.key.toLowerCase()));
addEventListener('blur', () => keysDown.clear());
addEventListener('resize', resize);
