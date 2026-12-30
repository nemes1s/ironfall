// Camera, mouse, touch and keyboard.

const keysDown = new Set();
const mouse = { x: 0, y: 0, inside: false };
let drag = null; // selection box {startX, startY, x, y} in client pixels while it is held
const DRAG_THRESHOLD = 6;
const TOUCH_DRAG_THRESHOLD = 12; // fingers wobble more than a mouse
const PAN_SPEED = 750; // client pixels per second, at any zoom
const EDGE_PAN_MARGIN = 8;
const EDGE_DRAG_MARGIN = 40; // a selection box this close to the edge scrolls the view
const FORMATION_SPACING = 40;
const ZOOM_MIN = 0.5, ZOOM_MAX = 1.75;
const WHEEL_ZOOM = 0.0015, PINCH_WHEEL_ZOOM = 0.01; // zoom per unit of wheel delta (mouse notch ±100; trackpad pinch a few)
const DOUBLE_PRESS_MS = 400; // a mech's number pressed twice within this centres the view on it
const LONG_PRESS_MS = 400; // a finger held this still this long draws a box instead of panning
const TOUCH_SLOP = 20; // extra hit radius around units for a fingertip, client pixels
// Glide after lift-off: per-second decay, stop and top speed (client px/s), and the last ms of the drag that set it.
const FLING_DECAY = 8, FLING_STOP = 20, FLING_MAX = 1000, FLING_WINDOW_MS = 100;

// Touch and middle-button pointers on the battlefield, id -> {x, y}, and what they are doing:
// press (not moved yet) · pan · pinch · box. Mouse left-button selection uses `drag` alone.
const pointers = new Map();
let gesture = null;
let fling = { x: 0, y: 0 }; // screen pixels per second
let lastPick = { key: '', t: -Infinity }; // the last mech number pressed, and when
let aiming = -1; // id of the mech whose power the next click aims
let follow = -1; // id of the mech the camera keeps centred

const isTouch = e => e.pointerType === 'touch' || e.pointerType === 'pen';
const startZoom = () => clamp(Math.min(viewW, viewH) / 640, 0.85, 1);

// How far the HUD reaches into the view from the left, top and bottom; it changes with the
// layout (style.css @media).
function hudCover() {
  const box = id => document.getElementById(id).getBoundingClientRect();
  const cards = box('cards'), lance = box('lance');
  return {
    left: box('mfd').right, // zero where the panel breaks up into strips
    top: box('tasks').bottom,
    bottom: Math.max(0, viewH - (lance.height ? Math.min(lance.top, cards.top) : cards.top)),
  };
}

function clampCamera() {
  const fit = (pos, min, max, size) => (max - min < size ? (min + max - size) / 2 : clamp(pos, min, max - size));
  const [w, h] = viewSpan();
  // The view can scroll past an edge by as much as the panels there, or ground under them
  // could never be clicked.
  const cover = hudCover(), z = camera.zoom;
  camera.x = fit(camera.x, CAMERA_BOUNDS.left - cover.left / z, CAMERA_BOUNDS.right, w);
  camera.y = fit(camera.y, CAMERA_BOUNDS.top - cover.top / z, CAMERA_BOUNDS.bottom + cover.bottom / z, h);
}

// A move the player makes; it ends following.
function moveCamera(dx, dy) {
  follow = -1;
  camera.x += dx;
  camera.y += dy;
  clampCamera();
}

// Zoom by `factor`, moving the ground under client point `from` to client point `to`.
function zoomAt(from, to, factor) {
  const [px, py] = fromClient(from.x, from.y);
  camera.zoom = clamp(camera.zoom * factor, ZOOM_MIN, ZOOM_MAX);
  camera.x = px - to.x / camera.zoom;
  camera.y = py - to.y / camera.zoom;
  clampCamera();
}

function updateCamera(dt) {
  const held = (...keys) => keys.some(k => keysDown.has(k));
  const box = drag && Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > DRAG_THRESHOLD;
  const { x, y } = camera;
  let dx = 0, dy = 0;
  if (held('a', 'arrowleft')) dx--;
  if (held('d', 'arrowright')) dx++;
  if (held('w', 'arrowup')) dy--;
  if (held('s', 'arrowdown')) dy++;
  if (phase === 'play') {
    const edge = box ? { x: drag.x, y: drag.y, margin: EDGE_DRAG_MARGIN } : mouse.inside && !drag && { ...mouse, margin: EDGE_PAN_MARGIN };
    if (edge) {
      if (edge.x < edge.margin) dx--;
      if (edge.x > viewW - edge.margin) dx++;
      if (edge.y < edge.margin) dy--;
      if (edge.y > viewH - edge.margin) dy++;
    }
  }
  if (dx || dy) moveCamera(dx * PAN_SPEED * dt / camera.zoom, dy * PAN_SPEED * dt / camera.zoom);
  if (fling.x || fling.y) {
    moveCamera(fling.x * dt, fling.y * dt);
    const decay = Math.exp(-FLING_DECAY * dt);
    fling = Math.hypot(fling.x, fling.y) * decay < FLING_STOP ? { x: 0, y: 0 } : { x: fling.x * decay, y: fling.y * decay };
  }
  if (follow >= 0) {
    if (liveUnit(follow)) centerCameraOn([follow]);
    else follow = -1;
  }
  if (drag) { // the box's start stays on the same ground while the view scrolls
    drag.startX -= (camera.x - x) * camera.zoom;
    drag.startY -= (camera.y - y) * camera.zoom;
  }
}

function centerCameraOn(ids, screenX = viewW / 2) {
  const group = ids.map(liveUnit).filter(Boolean);
  if (!group.length) return;
  const avg = key => group.reduce((sum, u) => sum + u[key], 0) / group.length;
  centerCameraAt(avg('x'), avg('y'), screenX);
}

function centerCameraAt(x, y, screenX = viewW / 2) {
  const [sx, sy] = toScreen(x, y), [, h] = viewSpan();
  camera.x = sx - screenX / camera.zoom;
  camera.y = sy - h / 2;
  clampCamera();
}

// Glide speed of a pan let go now, averaged: touch events can arrive in bunches.
function flingOf(trail = []) {
  const now = performance.now(), recent = trail.filter(s => now - s.t <= FLING_WINDOW_MS);
  if (recent.length < 2) return { x: 0, y: 0 }; // held still before lifting
  const [a, b] = [recent[0], recent.at(-1)], dt = Math.max(16, b.t - a.t) / 1000;
  const vx = (a.x - b.x) / dt, vy = (a.y - b.y) / dt, k = Math.min(1, FLING_MAX / (Math.hypot(vx, vy) || 1)) / camera.zoom;
  return { x: vx * k, y: vy * k };
}

// The finger of a press held long enough that dragging it will draw a box.
const longPressArmed = () => (gesture?.kind === 'press' && performance.now() - gesture.t >= LONG_PRESS_MS ? gesture : null);

function resize() {
  pixelRatio = Math.min(devicePixelRatio || 1, graphics().maxRatio);
  viewW = innerWidth;
  viewH = innerHeight;
  canvas.width = viewW * pixelRatio;
  canvas.height = viewH * pixelRatio;
  clampCamera();
}

const groundUnderPointer = e => screenToGround(...fromClient(e.clientX, e.clientY));

// The visible unit under the pointer. Units stand upright, so measure to their middle.
function unitUnderPointer(e) {
  const [px, py] = fromClient(e.clientX, e.clientY), slop = (isTouch(e) ? TOUCH_SLOP : 8) / camera.zoom;
  let best = null, bestDist = Infinity;
  for (const u of units) {
    if (u.hp <= 0 || !canSee(PLAYER, u)) continue;
    const [sx, sy] = toScreen(u.x, u.y, unitTop(u) * 0.5);
    const d = Math.hypot(sx - px, sy - py);
    if (d < statsOf(u).size + slop && d < bestDist) { bestDist = d; best = u; }
  }
  return best;
}

// Order the selection to attack the enemy or object under the pointer, or move there in formation.
function issueOrder(e) {
  const ids = [...selected].filter(liveUnit);
  if (!ids.length) return;
  const target = unitUnderPointer(e);
  if (target && target.team !== PLAYER) {
    giveOrder({ kind: 'attack', ids, target: target.id });
    SOUNDS.attackOrder();
    pings.push({ x: target.x, y: target.y, life: 0.6, color: PALETTE.alert });
    return;
  }
  const { x, y } = groundUnderPointer(e);
  const jumping = typeof jumpArmed !== 'undefined' && jumpArmed;
  giveOrder({ kind: jumping ? 'jump' : 'move', ids, x, y });
  if (jumping) jumpArmed = false;
  SOUNDS.moveOrder();
  pings.push({ x, y, life: 0.6, color: PALETTE.key });
}

// An armed power takes the next click. True if this was it.
function aimPower(e) {
  const u = liveUnit(aiming);
  aiming = -1;
  if (!u) return false;
  giveOrder({ kind: 'power', ids: [u.id], ...groundUnderPointer(e) });
  return true;
}

// Arms the next picked mech whose power is ready, or puts it away after the last. Bastion needs
// no spot; it goes off at once, but only when picked alone, never by leafing through the lance.
function armPower() {
  const ready = selectedMechs().filter(canUlt).sort((a, b) => a.slot - b.slot), now = ready.filter(u => !ULTIMATES[u.type].aim), aimed = ready.filter(u => ULTIMATES[u.type].aim);
  if (now.length && selected.size === 1) { giveOrder({ kind: 'power', ids: [now[0].id], x: now[0].x, y: now[0].y }); return; }
  aiming = aimed[aimed.findIndex(u => u.id === aiming) + 1]?.id ?? -1;
}

// Left click: select own unit (shift toggles), otherwise give an order.
function handleClick(e) {
  if (aimPower(e)) return;
  const u = unitUnderPointer(e);
  if (u && u.team === PLAYER) {
    if (!isMine(u)) return; // a teammate's
    if (!e.shiftKey) selected = new Set([u.id]);
    else if (selected.has(u.id)) selected.delete(u.id);
    else selected.add(u.id);
    return;
  }
  issueOrder(e);
}

function selectInBox(box, additive) {
  const [left, top] = fromClient(Math.min(box.x, box.startX), Math.min(box.y, box.startY));
  const [right, bottom] = fromClient(Math.max(box.x, box.startX), Math.max(box.y, box.startY));
  if (!additive) selected = new Set();
  for (const u of myUnits()) {
    const [sx, sy] = toScreen(u.x, u.y, unitTop(u) * 0.5);
    if (sx >= left && sx <= right && sy >= top && sy <= bottom) selected.add(u.id);
  }
}

// ---- Event listeners ---------------------------------------------------------

addEventListener('dragstart', e => e.preventDefault()); // no native image drag
canvas.addEventListener('contextmenu', e => e.preventDefault());

// ---- Touch and middle-button gestures -------------------------------------------
// One finger: tap = click, drag = pan, hold then drag = selection box. Two fingers: pinch
// zooms and pans. A fast pan glides on after lift-off.

function pressPointer(e) {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size > 1) { gesture = { kind: 'pinch' }; drag = null; return; }
  gesture = { kind: isTouch(e) ? 'press' : 'pan', x: e.clientX, y: e.clientY, t: performance.now() };
}

function movePointer(e) {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const now = performance.now(), from = { x: p.x, y: p.y }, to = { x: e.clientX, y: e.clientY };
  if (gesture.kind === 'press') {
    if (Math.hypot(to.x - from.x, to.y - from.y) <= TOUCH_DRAG_THRESHOLD) return; // still a tap
    if (longPressArmed()) drag = { startX: from.x, startY: from.y, x: to.x, y: to.y };
    gesture = { kind: drag ? 'box' : 'pan', t: now };
  }
  p.x = to.x;
  p.y = to.y;
  if (gesture.kind === 'pan') {
    gesture.trail = [...(gesture.trail ?? [{ t: gesture.t, ...from }]).filter(s => now - s.t <= FLING_WINDOW_MS), { t: now, ...to }];
    moveCamera((from.x - to.x) / camera.zoom, (from.y - to.y) / camera.zoom);
  } else if (gesture.kind === 'pinch') {
    const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    if (!other) return;
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), spread = a => Math.hypot(a.x - other.x, a.y - other.y);
    follow = -1;
    zoomAt(mid(from, other), mid(to, other), spread(from) ? spread(to) / spread(from) : 1);
  }
}

function releasePointer(e) {
  pointers.delete(e.pointerId);
  const now = performance.now();
  if (gesture.kind === 'press') handleClick(e);
  if (gesture.kind === 'box' && drag) { selectInBox(drag, false); drag = null; }
  if (gesture.kind === 'pan' && !pointers.size) fling = flingOf(gesture.trail); // only now, or it adds to the finger's own pan
  gesture = pointers.size ? { kind: 'pan', t: now } : null; // a pinch's last finger keeps panning
}

canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (phase !== 'play') return;
  fling = { x: 0, y: 0 };
  canvas.setPointerCapture(e.pointerId);
  if (isTouch(e) || e.button === 1) { pressPointer(e); return; }
  if (e.button === 2 || e.ctrlKey) { if (!aimPower(e)) issueOrder(e); return; } // right click, or ctrl-click on a Mac
  if (e.button === 0) drag = { startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointermove', e => {
  if (!isTouch(e)) {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.inside = true;
  }
  if (drag) { drag.x = e.clientX; drag.y = e.clientY; }
  movePointer(e);
});
canvas.addEventListener('pointerleave', e => { if (!isTouch(e)) mouse.inside = false; });
canvas.addEventListener('pointerup', e => {
  if (pointers.has(e.pointerId)) { releasePointer(e); return; }
  if (!drag) return;
  const box = drag;
  drag = null;
  if (Math.hypot(box.x - box.startX, box.y - box.startY) > DRAG_THRESHOLD) selectInBox(box, e.shiftKey);
  else handleClick(e);
});
canvas.addEventListener('pointercancel', e => {
  pointers.delete(e.pointerId);
  drag = null;
  gesture = pointers.size ? { kind: 'pan', t: performance.now() } : null;
});

// Mouse wheels step in whole notches (lines, multiples of 100 or 120, or 4.000244 on macOS);
// trackpads scroll in small uneven steps, and a trackpad pinch arrives as a wheel with ctrlKey.
const isWheelNotch = e => e.deltaMode === 1 || (e.deltaX === 0 && e.deltaY !== 0 && [100, 120, 4.000244140625].some(n => e.deltaY % n === 0));
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (phase !== 'play') return;
  if (e.ctrlKey || isWheelNotch(e)) {
    const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY, at = { x: e.clientX, y: e.clientY };
    zoomAt(at, at, Math.exp(-delta * (e.ctrlKey ? PINCH_WHEEL_ZOOM : WHEEL_ZOOM)));
  } else moveCamera(e.deltaX / camera.zoom, e.deltaY / camera.zoom);
}, { passive: false });

function moveCameraFromMinimap(e) {
  if (!(e.buttons & 1)) return;
  const r = minimap.getBoundingClientRect(), [w, h] = viewSpan();
  follow = -1;
  camera.x = (e.clientX - r.left) / r.width * minimap.width / MINIMAP_SCALE + CAMERA_BOUNDS.left - w / 2;
  camera.y = (e.clientY - r.top) / r.height * minimap.height / MINIMAP_SCALE - h / 2;
  clampCamera();
}
minimap.addEventListener('pointerdown', e => {
  e.preventDefault();
  minimap.setPointerCapture(e.pointerId);
  moveCameraFromMinimap(e);
});
minimap.addEventListener('pointermove', moveCameraFromMinimap);

cardBar.addEventListener('click', e => {
  const card = e.target.closest('.card');
  const u = card && unitInSlot(+card.dataset.slot);
  if (!u) return;
  if (!isMine(u)) { follow = -1; fling = { x: 0, y: 0 }; centerCameraOn([u.id]); return; } // a teammate's: just look
  if (e.shiftKey) selected.add(u.id);
  else if (selected.size === 1 && selected.has(u.id)) { follow = u.id; fling = { x: 0, y: 0 }; } // clicked again: follow it
  else selected = new Set([u.id]);
  updateHud();
});

const selectedMechs = () => [...selected].map(liveUnit).filter(u => u?.team === PLAYER && u.body);
// A mode goes on for the selection unless every selected mech already has it.
function toggleMode(flag) {
  const mechs = selectedMechs();
  giveOrder({ kind: 'mode', ids: mechs.map(u => u.id), flag, on: !mechs.every(u => u[flag]) });
}
function zoomBy(factor) {
  const centre = { x: viewW / 2, y: viewH / 2 };
  zoomAt(centre, centre, factor);
}

// Orders that don't need a point on the ground: by key, and by button (#cmds).
const COMMANDS = {
  all: () => { selected = new Set(myUnits().map(u => u.id)); },
  stop: () => giveOrder({ kind: 'stop', ids: selectedMechs().map(u => u.id) }),
  override: () => toggleMode('heatOverride'),
  silent: () => toggleMode('silent'),
  cm: () => toggleMode('cmHold'),
  power: armPower,
  centre: () => centerCameraOn([...selected]),
  zoomIn: () => zoomBy(1.2),
  zoomOut: () => zoomBy(1 / 1.2),
  pause: () => togglePause(),
};
const KEY_COMMANDS = { q: 'all', x: 'stop', h: 'override', e: 'silent', c: 'cm', f: 'power', v: 'centre', j: 'jump' };
COMMANDS.jump = () => { jumpArmed = !jumpArmed; };

document.getElementById('cmds').addEventListener('click', e => {
  const button = e.target.closest('[data-cmd]');
  if (!button || phase !== 'play') return;
  button.blur(); // or the next Space would press it again
  COMMANDS[button.dataset.cmd]();
  updateHud();
});

addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (key === '`' || e.target.closest?.('#debug')) return; // the tuning menu's own (debug.js)
  if (key === ' ' && e.target.closest?.('#options, #options-button, #cmds, #tabs, #tour, #overlay button')) { // Space works the controls there
    if (e.repeat) e.preventDefault(); // still held from pausing, which focused Resume: letting go must not press it
    return;
  }
  if (e.target.closest?.('#options select')) return; // so do arrows and letters in a menu
  if (key === 'escape') { // with the Options panel open, Esc only closes that
    if (phase === 'play' && liveUnit(aiming)) { aiming = -1; return; }
    if (!e.repeat && !optionsPanel.matches(':popover-open')) togglePause();
    return;
  }
  if (key === ' ' && ['play', 'paused'].includes(phase)) { // pauses too: in full screen the browser takes Esc, to leave
    e.preventDefault();
    if (!e.repeat) togglePause();
    return;
  }
  keysDown.add(key);
  if (phase !== 'play') return;
  if (key.startsWith('arrow')) e.preventDefault();

  const digit = /^Digit\d$/.test(e.code) ? e.code[5] : key; // the key itself: with Shift held, `key` is '@' or '"'
  if (['1', '2', '3', '4'].includes(digit) && !e.repeat) { // a held number must not drop the others once Shift is let go
    const u = unitInSlot(+digit - 1), now = performance.now();
    if (u && isMine(u)) { if (e.shiftKey) selected.add(u.id); else selected = new Set([u.id]); }
    if (u && lastPick.key === digit && now - lastPick.t <= DOUBLE_PRESS_MS) { follow = -1; fling = { x: 0, y: 0 }; centerCameraOn([u.id]); }
    lastPick = { key: digit, t: now };
  }
  if (key in KEY_COMMANDS && !(e.repeat && ['h', 'e', 'c', 'f'].includes(key))) COMMANDS[KEY_COMMANDS[key]]();
});
addEventListener('keyup', e => keysDown.delete(e.key.toLowerCase()));
addEventListener('blur', () => keysDown.clear());
addEventListener('resize', resize);
on('option', ({ key }) => { if (key === 'graphics') resize(); });
