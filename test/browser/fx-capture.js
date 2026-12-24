#!/usr/bin/env node
// Frame strips of each effect, as the game really draws them, for review by eye.
//   node test/browser/fx-capture.js [outDir] [mission 1-3]
// Each strip is one effect stepped at 60 Hz; the label on a frame is seconds since it began.
const fs = require('fs'), path = require('path');
const { openBrowser } = require('./run');

const out = process.argv[2] || path.join(__dirname, '../../playtest/out/fx');
const mission = +(process.argv[3] || 1) - 1;

// name: [frame times, set-up code]. `A` is the shooter, `at(dx, dy)` a spot beside the stage.
const SCENES = {
  explosion: [[0.017, 0.07, 0.15, 0.3, 0.55, 1, 2, 3.5], `explosion(...at(0, 0), 16)`],
  'mortar-impact': [[0.017, 0.07, 0.15, 0.3, 0.55, 1, 1.8, 3], `explosion(...at(0, 0), 12, 6, 'shell')`],
  'fuel-barrel': [[0.05, 0.2, 0.4, 0.7, 1.2, 2.5, 5, 8], `explosion(...at(0, 0), 16); explosion(...at(0, 0), 20, 16, 'fuel')`],
  'cannon-fire': [[0.017, 0.05, 0.12, 0.2, 0.3, 0.45, 0.8, 1.3], `fire(B, dummy, statsOf(B))`, 70],
  'machine-gun': [[0.017, 0.05, 0.1, 0.15, 0.22, 0.3, 0.45, 0.8], `fire(A, dummy, statsOf(A))`, 70],
  laser: [[0.017, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 0.8], `fire(C, dummy, statsOf(C))`, 70],
  'rocket-salvo': [[0.12, 0.3, 0.45, 0.6, 0.75, 0.9, 1.2, 2], `[D.x, D.y] = at(-80, 0); [A.x, A.y] = at(-80, -90); D.torso = Math.atan2(dummy.y - D.y, dummy.x - D.x); tryLaunch(D, dummy, 30)`, 150],
  footsteps: [[0.1, 0.35, 0.6, 0.85, 1.1, 1.35, 1.6, 1.85], `B.path = [[B.x + 400, B.y]]`],
  countermeasures: [[0.1, 0.3, 0.6, 1, 1.5, 2.2, 3, 4], `clouds.push(makeCloud('smoke', [...at(-50, 0), 0]), makeCloud('flare', [...at(60, 0), 20], [40, -30]), makeCloud('chaff', [...at(20, 50), 20]))`],
};

const stage = (mission, code, range) => `(() => {
  campaign.mission = ${mission}; showBriefing(); phase = 'paused'; overlay.hidden = true;
  setOption('sound', false); setTune('telegraph.enabled', false);
  const [A, B, C, D] = playerUnits();
  // the flattest open patch near the landing zone
  let spot = null;
  for (let ty = 6; ty < MAP_H - 6 && !spot; ty++) for (let tx = 6; tx < MAP_W - 12 && !spot; tx++) {
    let clear = true;
    for (let y = -4; y <= 4; y++) for (let x = -5; x <= 8; x++) if (terrain[tileIndex(tx + x, ty + y)] !== TERRAIN.GROUND) clear = false;
    if (clear) spot = [(tx + 0.5) * TILE, (ty + 0.5) * TILE];
  }
  if (!spot) spot = [A.x, A.y];
  const at = (dx, dy) => [spot[0] + dx, spot[1] + dy];
  const dummy = spawnUnit('bunker', ENEMY, at(${range}, -30));
  units = [A, B, C, D, dummy];
  const park = [[-60, 0], [-40, 0], [-60, 0], [-70, 0]];
  [A, B, C, D].forEach((u, i) => { [u.x, u.y] = at(park[i][0], park[i][1] + (i - 1.5) * 260); u.path = []; u.order = null; u.torso = u.heading = 0; u.cooldown = 99; });
  // only the mech a scene uses stands on the stage
  const uses = ${JSON.stringify(code)}.match(/\\b[ABCD]\\b/g)?.[0];
  if (uses) { const u = { A, B, C, D }[uses]; [u.x, u.y] = at(-80, 0); }
  selected = new Set();
  visible.fill(1); explored.fill(1); fogTimer = 1e9;
  fogCtx.clearRect(0, 0, MAP_W, MAP_H);
  camera.zoom = 1.75; const [sx, sy] = toScreen(...at(${range > 200 ? 40 : (range - 80) / 2}, -10)), [w, h] = viewSpan(); camera.x = sx - w / 2; camera.y = sy - h / 2; clampCamera();
  particles = []; shots = []; beams = []; missiles = []; clouds = [];
  const freeze = dummy.hp;
  window.fxStep = seconds => { for (let i = 0; i < Math.round(seconds * 60); i++) { dummy.hp = freeze; for (const u of [A, B, C, D]) u.cooldown = 99; update(1 / 60); fogCtx.clearRect(0, 0, MAP_W, MAP_H); } };
  ${code};
  return 1;
})()`;

const frameAt = (seconds, i, count) => `(() => {
  const cols = 2, W = 520, H = 360;
  window.sheet ??= Object.assign(document.createElement('canvas'), { width: cols * W, height: Math.ceil(${count} / cols) * H });
  render();
  const g = window.sheet.getContext('2d'), x = ${i} % cols * W, y = Math.floor(${i} / cols) * H;
  g.drawImage(canvas, canvas.width / 2 - 390, canvas.height / 2 - 270, 780, 540, x, y, W, H);
  g.fillStyle = '#000c'; g.fillRect(x, y, 92, 24); g.fillStyle = '#fff'; g.font = '600 15px sans-serif'; g.fillText('t = ' + ${seconds} + ' s', x + 8, y + 17);
  g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeRect(x, y, W, H);
  return 1;
})()`;

(async () => {
  const browser = await openBrowser({ width: 1280, height: 800 });
  fs.mkdirSync(out, { recursive: true });
  try {
    for (const [name, [times, code, range = 230]] of Object.entries(SCENES)) {
      await browser.load();
      await browser.evaluate(stage(mission, code, range));
      let now = 0;
      for (const [i, t] of times.entries()) {
        await browser.evaluate(`fxStep(${t - now})`);
        now = t;
        await browser.evaluate(frameAt(t, i, times.length));
      }
      const url = await browser.evaluate(`window.sheet.toDataURL('image/png')`);
      fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
      console.log(path.join(out, `${name}.png`), browser.errors.length ? browser.errors.join('; ') : '');
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
