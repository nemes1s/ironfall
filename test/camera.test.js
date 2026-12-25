// Camera: touch pan and pinch, wheel and middle-drag, fling, edge scroll, follow, zoomed clicks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// A battle in progress, camera parked mid-map so moves aren't clamped.
function battle(opts) {
  const g = loadGame(opts);
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;
    camera.x = (CAMERA_BOUNDS.left + CAMERA_BOUNDS.right) / 2 - viewW / 2; camera.y = 200;`);
  return g;
}
const cam = g => JSON.parse(g.run('JSON.stringify(camera)'));
const zoomOf = c => c.zoom ?? 1;
// The projected (pre-camera) point under a client position.
const under = (c, x, y) => [c.x + x / zoomOf(c), c.y + y / zoomOf(c)];
const near = (a, b, tol, msg) => assert.ok(Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol, `${msg}: ${a} vs ${b}`);

const touch = (g, type, id, x, y) => g.dispatch('view', type, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, button: 0, buttons: 1, shiftKey: false, ctrlKey: false, preventDefault() {} });
const mouse = (g, type, x, y, button = 0) => g.dispatch('view', type, { pointerType: 'mouse', pointerId: 1, clientX: x, clientY: y, button, buttons: 1 << button, shiftKey: false, ctrlKey: false, preventDefault() {} });
const wheel = (g, e) => g.dispatch('view', 'wheel', { clientX: 300, clientY: 200, deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, preventDefault() {}, ...e });
const clickCard = (g, slot) => g.dispatch('cards', 'click', { shiftKey: false, target: { closest: () => ({ dataset: { slot: String(slot) } }) } });

test('a one-finger touch drag pans the camera with the finger, without selecting or ordering', () => {
  const g = battle();
  const before = cam(g), selected = g.run('selected.size');
  touch(g, 'pointerdown', 1, 600, 400);
  touch(g, 'pointermove', 1, 500, 350);
  touch(g, 'pointerup', 1, 500, 350);
  const after = cam(g);
  assert.deepEqual([after.x - before.x, after.y - before.y], [100, 50]);
  assert.equal(g.run('selected.size'), selected, 'drag changed the selection');
  assert.equal(g.run('playerUnits().filter(u => u.path.length).length'), 0, 'drag gave an order');
});

test('a touch tap still orders the selection to move there', () => {
  const g = battle();
  touch(g, 'pointerdown', 1, 640, 300);
  touch(g, 'pointerup', 1, 640, 300);
  assert.ok(g.run('playerUnits().some(u => u.order === "move")'), 'tap gave no order');
});

test('a wobbly touch tap is still a tap, not a pan', () => {
  const g = battle();
  const before = cam(g);
  touch(g, 'pointerdown', 1, 640, 300);
  touch(g, 'pointermove', 1, 647, 306); // 9px: more than a mouse's slack, less than a finger's
  touch(g, 'pointerup', 1, 647, 306);
  assert.deepEqual(cam(g), before, 'the wobble panned');
  assert.ok(g.run('playerUnits().some(u => u.order === "move")'), 'wobbly tap gave no order');
});

test('pinch zooms by the finger spread and keeps the ground under the fingers', () => {
  const g = battle();
  const c0 = cam(g), anchor = under(c0, 500, 400);
  touch(g, 'pointerdown', 1, 400, 400);
  touch(g, 'pointerdown', 2, 600, 400);
  touch(g, 'pointermove', 1, 350, 420);
  touch(g, 'pointermove', 2, 650, 420);
  const c1 = cam(g);
  assert.ok(Math.abs(zoomOf(c1) - 1.5 * zoomOf(c0)) < 1e-9, `zoom ${zoomOf(c1)}`);
  near(under(c1, 500, 420), anchor, 1, 'ground under the midpoint moved');
  touch(g, 'pointerup', 1, 350, 420);
  touch(g, 'pointerup', 2, 650, 420);
  assert.equal(g.run('playerUnits().filter(u => u.order).length'), 0, 'lifting a pinch gave an order');
});

test('zoom stays between ZOOM_MIN and ZOOM_MAX', () => {
  const g = battle();
  const [min, max] = JSON.parse(g.run('JSON.stringify([ZOOM_MIN, ZOOM_MAX])'));
  touch(g, 'pointerdown', 1, 630, 400); touch(g, 'pointerdown', 2, 650, 400);
  touch(g, 'pointermove', 2, 1250, 400);
  assert.equal(zoomOf(cam(g)), max);
  touch(g, 'pointermove', 1, 1249, 400);
  assert.equal(zoomOf(cam(g)), min);
});

test('mouse wheel and trackpad pinch zoom at the cursor; trackpad scroll pans', () => {
  const g = battle();
  let c = cam(g);
  const anchor = under(c, 300, 200);
  wheel(g, { deltaY: -100 }); // one mouse-wheel notch
  const zoomed = cam(g);
  assert.ok(zoomOf(zoomed) > zoomOf(c), 'wheel did not zoom in');
  near(under(zoomed, 300, 200), anchor, 1, 'ground under the cursor moved');
  wheel(g, { deltaY: 6.5, ctrlKey: true }); // trackpad pinch
  c = cam(g);
  assert.ok(zoomOf(c) < zoomOf(zoomed), 'trackpad pinch did not zoom out');
  wheel(g, { deltaX: 7, deltaY: 13.5 }); // two-finger trackpad scroll
  const panned = cam(g);
  assert.equal(zoomOf(panned), zoomOf(c), 'trackpad scroll zoomed');
  near([panned.x - c.x, panned.y - c.y], [7 / zoomOf(c), 13.5 / zoomOf(c)], 1e-9, 'trackpad scroll pan');
});

test('middle-drag pans the camera', () => {
  const g = battle();
  const before = cam(g);
  mouse(g, 'pointerdown', 600, 400, 1);
  mouse(g, 'pointermove', 500, 450, 1);
  mouse(g, 'pointerup', 500, 450, 1);
  const after = cam(g);
  assert.deepEqual([after.x - before.x, after.y - before.y], [100, -50]);
});

test('long-press then drag draws a selection box on touch', () => {
  const g = battle();
  const [x, y] = JSON.parse(g.run(`{ const u = playerUnits()[0]; centerCameraOn([u.id]); selected = new Set();
    const [sx, sy] = toScreen(u.x, u.y, unitTop(u) * 0.5); JSON.stringify([(sx - camera.x) * camera.zoom, (sy - camera.y) * camera.zoom]); }`));
  const before = cam(g);
  touch(g, 'pointerdown', 1, x - 30, y - 30);
  g.advance(600);
  touch(g, 'pointermove', 1, x + 30, y + 30);
  touch(g, 'pointerup', 1, x + 30, y + 30);
  assert.ok(g.run('selected.has(playerUnits()[0].id)'), 'box did not select the mech');
  assert.deepEqual(cam(g), before, 'box drag panned');
});

test('a fast swipe keeps gliding after release, then stops', () => {
  const g = battle();
  touch(g, 'pointerdown', 1, 600, 400);
  for (const x of [570, 540, 510]) { g.advance(16); touch(g, 'pointermove', 1, x, 400); }
  touch(g, 'pointerup', 1, 510, 400);
  const released = cam(g).x;
  g.step();
  assert.ok(cam(g).x > released, 'no glide after release');
  for (let i = 0; i < 180; i++) g.step();
  const settled = cam(g).x;
  g.step();
  assert.equal(cam(g).x, settled, 'still gliding after 3 s');
});

// Frames run between a real finger's moves; the glide used to run in them too, doubling the pan.
test('the map stays under the finger while frames run during a drag', () => {
  const g = battle();
  const before = cam(g);
  touch(g, 'pointerdown', 1, 700, 400);
  for (let x = 680; x >= 500; x -= 20) { touch(g, 'pointermove', 1, x, 400); g.step(); }
  near([cam(g).x - before.x, cam(g).y - before.y], [200, 0], 1e-6, 'map ran ahead of the finger');
});

test('a glide is short, even when the last two touch events arrive almost together', () => {
  for (const lastGap of [16, 1]) {
    const g = battle();
    touch(g, 'pointerdown', 1, 700, 400);
    for (const [gap, x] of [[16, 670], [16, 640], [16, 610], [lastGap, 580]]) { g.advance(gap); touch(g, 'pointermove', 1, x, 400); }
    touch(g, 'pointerup', 1, 580, 400);
    const released = cam(g).x;
    for (let i = 0; i < 180; i++) g.step();
    const glide = cam(g).x - released;
    assert.ok(glide > 20 && glide < 150, `last gap ${lastGap} ms: glided ${Math.round(glide)}px after a 120px swipe`);
  }
});

test('a selection box near the screen edge scrolls the camera, anchored to the ground', () => {
  const g = battle();
  const before = cam(g);
  mouse(g, 'pointerdown', 600, 400);
  mouse(g, 'pointermove', 1275, 400);
  for (let i = 0; i < 20; i++) g.step();
  const after = cam(g), startX = g.run('drag.startX');
  assert.ok(after.x > before.x + 20, 'box at the edge did not scroll');
  assert.ok(Math.abs(startX - (600 - (after.x - before.x) * zoomOf(after))) < 1e-6, `box start drifted: ${startX}`);
  mouse(g, 'pointerup', 1275, 400);
});

test('clicking a selected mech card again follows it until the player pans', () => {
  const g = battle();
  g.run(`{ const u = unitInSlot(0); u.x = WORLD_W / 2; u.y = WORLD_H / 2; }`);
  clickCard(g, 0);
  clickCard(g, 0);
  const offCentre = () => JSON.parse(g.run(`{ const u = unitInSlot(0), [sx, sy] = toScreen(u.x, u.y);
    JSON.stringify([sx - (camera.x + viewW / (camera.zoom ?? 1) / 2), sy - (camera.y + viewH / (camera.zoom ?? 1) / 2)]); }`));
  g.run('unitInSlot(0).x += 150');
  g.step();
  near(offCentre(), [0, 0], 1, 'camera did not follow the mech');
  touch(g, 'pointerdown', 1, 600, 400); touch(g, 'pointermove', 1, 640, 400); touch(g, 'pointerup', 1, 640, 400);
  g.run('unitInSlot(0).x += 150');
  g.step();
  assert.ok(Math.abs(offCentre()[0]) > 50, 'still following after a pan');
});

test('clicks land on the ground and units under the pointer at any zoom', () => {
  for (const zoom of [0.5, 1.6]) {
    const g = battle();
    const [cx, cy, wx, wy] = JSON.parse(g.run(`{ camera.zoom = ${zoom}; centerCameraOn([playerUnits()[0].id]);
      const u = playerUnits()[0], wx = u.x + 90, wy = u.y - 60, [sx, sy] = toScreen(wx, wy);
      JSON.stringify([(sx - camera.x) * camera.zoom, (sy - camera.y) * camera.zoom, wx, wy]); }`));
    mouse(g, 'pointerdown', cx, cy, 2);
    const ping = JSON.parse(g.run('JSON.stringify(pings.at(-1))'));
    near([ping.x, ping.y], [wx, wy], 2, `zoom ${zoom}: order landed off the pointer`);

    const [ux, uy, id] = JSON.parse(g.run(`{ const u = playerUnits()[1], [sx, sy] = toScreen(u.x, u.y, unitTop(u) * 0.5);
      selected = new Set(); JSON.stringify([(sx - camera.x) * camera.zoom, (sy - camera.y) * camera.zoom, u.id]); }`));
    mouse(g, 'pointerdown', ux, uy); mouse(g, 'pointerup', ux, uy);
    assert.deepEqual(JSON.parse(g.run('JSON.stringify([...selected])')), [id], `zoom ${zoom}: click missed the mech`);
  }
});

test('phones start zoomed out; desktops start at 1', () => {
  assert.equal(zoomOf(cam(loadGame())), 1);
  const phone = loadGame({ width: 390, height: 844 });
  const z = zoomOf(cam(phone)), min = phone.run('ZOOM_MIN');
  assert.ok(z < 1 && z >= min, `phone zoom ${z}`);
});

// Key '2' pressed at each of `times` (ms apart), after scrolling away. Did the view land on mech 2?
const pressSlot = (gaps, { between = '', extra = {} } = {}) => {
  const g = loadGame();
  g.run(`phase = 'play'; overlay.hidden = true; update = () => {}; units = playerUnits();
    units.forEach((u, i) => { u.x = WORLD_W / 2 + i * 60; u.y = WORLD_H / 2; }); follow = units[0].id; centerCameraOn([units[0].id]); camera.x += 300; clampCamera();`);
  const press = (key, more = {}) => g.dispatchWindow('keydown', { key, target: {}, preventDefault() {}, ...more });
  press('2');
  for (const gap of gaps) { if (between) press(between); g.advance(gap); press('2', extra); }
  return JSON.parse(g.run(`{ const u = unitInSlot(1), [sx, sy] = toScreen(u.x, u.y), [w, h] = viewSpan();
    JSON.stringify({ centred: Math.hypot(camera.x + w / 2 - sx, camera.y + h / 2 - sy) < 1, picked: [...selected].join() === String(u.id), follow }); }`));
};

test('pressing a mech number twice quickly centres the view on it, and stops following another', () => {
  assert.deepEqual(pressSlot([200]), { centred: true, picked: true, follow: -1 });
});

test('one press, a slow second one, another key between or a held key only selects', () => {
  for (const [why, got] of Object.entries({ once: pressSlot([]), slow: pressSlot([900]),
    between: pressSlot([200], { between: '3' }), held: pressSlot([200, 30, 30], { extra: { repeat: true } }) })) {
    assert.equal(got.centred, false, why + ' moved the view');
    assert.equal(got.picked, true, why + ' did not select');
  }
});
