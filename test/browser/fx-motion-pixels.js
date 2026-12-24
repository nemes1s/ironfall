// Browser-only gate for motion, measured on the real canvas over time: a blast flashes and
// dies down, its fire goes out, its smoke climbs; the dashes of a target line run toward the
// target; a heavy barrage stays within a frame. Evaluate in a fresh page.
(() => {
  showBriefing(); phase = 'paused'; overlay.hidden = true; setOption('sound', false);
  visible.fill(1); explored.fill(1); fogTimer = 1e9; fogCtx.clearRect(0, 0, MAP_W, MAP_H);
  setTune('post.enabled', false);
  fxRandom = seededRandom(5);
  const u = playerUnits()[1];
  units = [u]; selected = new Set();
  centerCameraOn([u.id]);
  const spot = [u.x + 90, u.y - 90];

  // The canvas around the middle of the view, every other pixel.
  const W = 640, H = 560;
  const grab = () => {
    const k = pixelRatio;
    const data = ctx.getImageData(Math.round(canvas.width / 2 - W / 2 * k), Math.round(canvas.height / 2 - H * 0.7 * k), Math.round(W * k), Math.round(H * k)).data;
    return { data, width: Math.round(W * k) };
  };
  const luma = (d, i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
  const step = seconds => { for (let i = 0; i < Math.round(seconds * 60); i++) updateParticles(1 / 60); };

  const checks = [], facts = {};
  const check = (name, ok) => checks.push([name, !!ok]);

  // A blast, seen against the same ground without it.
  setTune('fx.wreckSmoke', 0); setTune('fx.scorch', 0);
  particles = []; render();
  const base = grab();
  explosion(spot[0], spot[1], 16);
  let now = 0;
  const measure = t => {
    step(t - now); now = t; render();
    const frame = grab();
    let bright = 0, fire = 0, smoke = 0, smokeY = 0;
    for (let i = 0; i < frame.data.length; i += 8) {
      const d = frame.data, r = d[i], g = d[i + 1], b = d[i + 2], change = luma(d, i) - luma(base.data, i);
      if (change > 40 && r > 225 && g > 200) bright++;
      if (r > 170 && r - b > 90 && change > 5) fire++;
      if (change < -22) { smoke++; smokeY += Math.floor(i / 4 / frame.width); }
    }
    return { bright, fire, smoke, smokeY: smoke ? smokeY / smoke / pixelRatio : 0 };
  };
  const at = [0.03, 0.3, 1.2, 2.4].map(measure);
  facts.blast = at;
  check('it flashes', at[0].bright > 300);
  check('the flash dies', at[2].bright < at[0].bright * 0.05);
  check('the fire goes out', at[1].fire > 100 && at[2].fire < at[1].fire * 0.25);
  check('smoke is left', at[2].smoke > 150);
  check('smoke climbs', at[3].smokeY < at[2].smokeY - 8);
  resetTune('fx.');

  // The dashes of an attack order: what the line adds to the picture, sampled along it,
  // should slide toward the target as time passes.
  const foe = spawnUnit('bunker', ENEMY, [u.x + 200, u.y - 40]);
  units = [u, foe]; u.order = 'attack'; u.targetId = foe.id; selected = new Set([u.id]); particles = [];
  centerCameraOn([u.id]);
  updateSenses(PLAYER, true); fogCtx.clearRect(0, 0, MAP_W, MAP_H);
  const line = telegraphs().find(l => l.kind === 'attack');
  let shift = 0, expected = 0;
  if (line) {
    const onCanvas = ([x, y, z]) => { const [sx, sy] = toScreen(x, y, z); return [(sx - camera.x) * camera.zoom * pixelRatio, (sy - camera.y) * camera.zoom * pixelRatio]; };
    const a = onCanvas(line.from), b = onCanvas(line.to), length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const samples = () => {
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data, out = [];
      for (let s = length * 0.25; s < length * 0.75; s++)
        out.push(luma(data, (Math.round(a[1] + dir[1] * s) * canvas.width + Math.round(a[0] + dir[0] * s)) * 4));
      return out;
    };
    const lineAt = time => {
      missionTime = time;
      setTune('telegraph.enabled', false); render(); const without = samples();
      resetTune('telegraph.'); render();
      return samples().map((v, i) => v - without[i]);
    };
    const first = lineAt(10), later = lineAt(10.1);
    let best = -Infinity;
    for (let d = -14; d <= 14; d++) {
      let sum = 0;
      for (let i = 14; i < first.length - 14; i++) sum += first[i] * later[i + d];
      if (sum > best) { best = sum; shift = d; }
    }
    expected = tune('telegraph.flow') * 0.1 * pixelRatio;
    facts.dashes = { shift, expected };
  }
  check('a target line is drawn', line);
  check('its dashes run toward the target', expected && Math.abs(shift - expected) <= 2);

  // A barrage: blasts of every kind at once, then a second of frames. getImageData makes the
  // canvas finish, so the time is real.
  particles = [];
  for (let i = 0; i < 6; i++) for (const [j, kind] of ['wreck', 'shell', 'fuel', 'burst'].entries())
    explosion(u.x + (i - 3) * 60 + j * 14, u.y + (j - 2) * 50, 14, 10, kind);
  const times = [];
  for (let frame = 0; frame < 60; frame++) {
    const start = performance.now();
    updateParticles(1 / 60); render(); ctx.getImageData(0, 0, 1, 1);
    times.push(performance.now() - start);
  }
  times.sort((x, y) => x - y);
  facts.barrage = { particles: particles.length, median: +times[30].toFixed(1), p95: +times[57].toFixed(1) };
  check('particles stay under the cap', particles.length <= tune('fx.max'));
  check('a barrage fits in a frame', times[30] < 16.7);

  resetTune('post.');
  const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
  return `${failed.length ? 'FX_MOTION_PIXELS_FAIL ' + failed.join('; ') : `FX_MOTION_PIXELS_OK ${checks.length} checks`} ${JSON.stringify(facts)}`;
})();
