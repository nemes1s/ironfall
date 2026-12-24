// Browser-only pixel gate for rockets, locks, countermeasures and drones. Evaluate in a page with a battle in play (paste into
// the console, or CDP Runtime.evaluate). Puts a rocket in the air above open ground next to
// the mortar, renders, and looks for its body and motor; then removes it and checks they are
// gone. Also checks the mortar's cell counts its rockets and keeps its layout, that a building
// and a complete lock draw their ring on an enemy, that a locked Hare's cell warns and counts
// its flares, that an inbound missile rings and flags a Bulwark, and that smoke, flares, chaff
// and both sides' drones show where they are and nowhere else.
(() => {
  const mortar = playerUnits().find(o => o.type === 'mortar');
  if (!mortar) return 'MISSILE_PIXELS_FAIL no mortar';
  const saved = missiles;
  setTune('post.enabled', false); // world colours are checked ungraded; post-pixels.js checks the grade
  centerCameraOn([mortar.id]);
  const rocket = makeMissile(mortar, mortar, 'rocket', [mortar.x + 160, mortar.y + 60, 40], [1, 0, 0]);
  const patch = ([sx, sy]) => {
    const k = camera.zoom * pixelRatio;
    return ctx.getImageData(Math.round((sx - camera.x) * k) - 1, Math.round((sy - camera.y) * k) - 1, 3, 3).data;
  };
  const any = (data, test) => { for (let i = 0; i < data.length; i += 4) if (test(data[i], data[i + 1], data[i + 2])) return true; return false; };
  const look = list => {
    missiles = list; render();
    const head = patch(toScreen(rocket.x - rocket.vx * 0.006, rocket.y, rocket.z));
    const motor = patch(toScreen(rocket.x - rocket.vx * 0.049, rocket.y, rocket.z));
    return { body: any(head, (r, g, b) => r > 200 && g > 195 && b > 180), motor: any(motor, (r, g, b) => r > 220 && g > 110 && g < 180 && b < 90) };
  };
  const shown = look([rocket]), cleared = look([]);
  missiles = saved; updateHud(); render();

  const card = [...document.querySelectorAll('#cards .card')].find(c => unitInSlot(+c.dataset.slot) === mortar);
  const count = card.querySelector('.rkt'), box = card.getBoundingClientRect(), counted = count?.getBoundingClientRect();
  const checks = [['rocket body', shown.body], ['rocket motor', shown.motor],
    ['sky clear without it', !cleared.body && !cleared.motor],
    ['cell counts rockets', count?.textContent === 'RKT ' + roundsLeft(mortar)],
    ['count inside its cell', !!counted && counted.width > 0 && counted.left >= box.left && counted.right <= box.right && counted.bottom <= box.bottom],
    ['count not clipped', !!count && count.parentElement.scrollWidth <= count.parentElement.clientWidth]];
  // Lock ring on an enemy moved next to the mortar; warning on the Hare when it is locked.
  const hare = playerUnits().find(o => o.type === 'hare'), foe = units.find(o => o.team === ENEMY && o.body);
  const before = { x: foe.x, y: foe.y, lock: mortar.lock, foeLock: foe.lock };
  foe.x = mortar.x + 110; foe.y = mortar.y - 40;
  updateSenses(PLAYER, true); updateFog(); centerCameraOn([mortar.id]);
  const r = statsOf(foe).size * 1.9, [fx, fy] = toScreen(foe.x, foe.y);
  const [lr, lg, lb] = [1, 3, 5].map(i => parseInt(DOLL.lock.slice(i, i + 2), 16));
  const red = ([x, y]) => any(patch([x, y]), (r, g, b) => Math.abs(r - lr) < 30 && Math.abs(g - lg) < 40 && Math.abs(b - lb) < 40);
  const ring = t => {
    mortar.lock = t === null ? null : { id: foe.id, t, time: 1, at: missionTime };
    render();
    // the arc starts at the top and runs clockwise; ticks mark a complete lock
    return { right: red([fx + r * Math.cos(0.5), fy + r / 2 * Math.sin(0.5)]), left: red([fx - r * Math.cos(0.5), fy + r / 2 * Math.sin(0.5)]), tick: red([fx + r * 1.22, fy]) };
  };
  const none = ring(null), half = ring(0.5), full = ring(1);
  const warning = () => {
    updateHud(); render();
    const card = [...document.querySelectorAll('#cards .card')].find(c => unitInSlot(+c.dataset.slot) === hare);
    const doll = card.querySelector('canvas.doll'), k = doll.width / DOLL.w;
    const edge = doll.getContext('2d').getImageData(Math.floor(0.5 * k), Math.floor(DOLL.h / 2 * k), 1, 1).data;
    return { frame: edge[0] > 225 && edge[1] < 105 && edge[3] > 200, flag: card.querySelector('.lck')?.textContent };
  };
  foe.lock = null; const quiet = warning();
  foe.lock = { id: hare.id, t: 0.5, time: 1, at: missionTime }; const warned = warning();
  foe.x = before.x; foe.y = before.y; foe.lock = before.foeLock; mortar.lock = before.lock;
  updateSenses(PLAYER, true); updateFog(); updateHud(); render();
  checks.push(['no ring without a lock', !none.right && !none.left && !none.tick],
    ['half lock draws half a ring', half.right && !half.left && !half.tick],
    ['full lock closes and ticks', full.right && full.left && full.tick],
    ['no warning when not locked', !quiet.frame && !quiet.flag],
    ['locked Hare warns', warned.frame && warned.flag === 'LOCK'],
    ['Hare cell counts flares', [...document.querySelectorAll('#cards .card')].find(c => unitInSlot(+c.dataset.slot) === hare)?.querySelector('.cm')?.textContent === 'FLR ' + hare.body.modules.flares.ammo]);

  // A missile after the Bulwark: no receiver, so the inbound shot itself has to raise the ring.
  const bulwark = playerUnits().find(o => o.type === 'bulwark');
  missiles = [{ ...makeMissile(foe, bulwark, 'irMissile', [foe.x, foe.y, 24], [-1, 0, 0]), guidance: 'ir', wait: 0 }];
  centerCameraOn([bulwark.id]); updateHud(); render();
  const br = statsOf(bulwark).size * 1.9, [bx, by] = toScreen(bulwark.x, bulwark.y);
  const inboundRing = red([bx + br * 1.22, by]);
  const bcard = [...document.querySelectorAll('#cards .card')].find(c => unitInSlot(+c.dataset.slot) === bulwark);
  checks.push(['inbound missile rings the Bulwark', inboundRing],
    ['inbound missile flags the Bulwark', bcard.querySelector('.lck')?.textContent === 'LOCK']);
  missiles = saved; foe.lock = before.foeLock; updateHud(); render();

  // Countermeasure clouds on open ground beside the mortar, against the same frame without them.
  const at = [mortar.x + 120, mortar.y + 40], keptClouds = clouds;
  const frame = list => { clouds = list; render(); return toScreen(at[0], at[1], 20); };
  const rgb = ([x, y]) => Array.from(patch([x, y])).slice(0, 3);
  centerCameraOn([mortar.id]);
  const spot = frame([]), bare = rgb(spot);
  frame([makeCloud('smoke', [...at, 0])]); const smoke = rgb(spot);
  const flare = frame([makeCloud('flare', [...at, 20])]), lit = any(patch(flare), (r, g, b) => r > 235 && g > 220 && b > 160);
  const chaffPixels = () => { const [x, y] = spot, k = camera.zoom * pixelRatio; return ctx.getImageData(Math.round((x - 35 - camera.x) * k), Math.round((y - 20 - camera.y) * k), Math.round(70 * k), Math.round(40 * k)).data; };
  const bright = d => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 210 && d[i + 1] > 225 && d[i + 2] > 235) n++; return n; };
  frame([]); const noChaff = bright(chaffPixels());
  frame([makeCloud('chaff', [...at, 20])]); const chaff = bright(chaffPixels());
  clouds = keptClouds; render();
  const grey = ([r, g, b]) => r > 120 && Math.abs(r - g) < 16 && Math.abs(g - b) < 16;
  checks.push(['smoke covers the ground', grey(smoke) && smoke.reduce((n, v, i) => n + Math.abs(v - bare[i]), 0) > 30],
    ['flare burns bright', lit], ['chaff glitters', chaff >= noChaff + 8]);

  // Drones: white hub in team-coloured rotors, over open ground beside the mortar.
  const keptDrones = drones, hover = [mortar.x + 120, mortar.y + 40];
  const fly = team => {
    drones = team === null ? [] : [{ id: -1, drone: true, kind: 'recon', team, x: hover[0], y: hover[1], z: DRONE_HEIGHT, life: 9, hp: 20, angle: 0 }];
    render();
    const [x, y] = toScreen(hover[0], hover[1], DRONE_HEIGHT), arms = [[6, 3], [-6, -3], [6, -3], [-6, 3]];
    const near = test => arms.some(([dx, dy]) => any(patch([x + dx * 0.5, y + dy * 0.5]), test));
    return { hub: any(patch([x, y]), (r, g, b) => r > 215 && g > 228 && b > 225),
      key: near((r, g, b) => r > 215 && g > 185 && b < 110), orange: near((r, g, b) => r > 220 && g > 100 && g < 185 && b < 140) };
  };
  centerCameraOn([mortar.id]);
  const clear = fly(null), ours = fly(PLAYER), theirs = fly(ENEMY);
  drones = keptDrones; render();
  checks.push(['no drone, no mark', !clear.hub && !clear.key && !clear.orange],
    ['own drone shows yellow', ours.hub && ours.key], ['enemy drone shows orange', theirs.hub && theirs.orange]);

  resetTune('post.');
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return failed.length ? `MISSILE_PIXELS_FAIL ${failed.join('; ')} ${JSON.stringify({ shown, cleared, none, half, full, quiet, warned, bare, smoke, lit, noChaff, chaff, clear, ours, theirs })}` : `MISSILE_PIXELS_OK ${checks.length} checks`;
})();
