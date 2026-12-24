// Browser-only pixel gate for water. Evaluate in a page with a battle in play (paste into
// the console, or CDP Runtime.evaluate). Reads the painted ground and the rendered view:
// - shore: water does not run straight along tile borders (a bank shows);
// - depth: open water is darker than water by the shore;
// - motion: the water surface moves between two moments while the land holds still.
// Everything happens in one task, so the game loop cannot redraw in between.
(() => {
  const saved = { explored: explored.slice(), visible: visible.slice(), camera: { ...camera }, time: missionTime, fog: fogCtx.getImageData(0, 0, MAP_W, MAP_H) };
  explored.fill(1); visible.fill(1); fogCtx.clearRect(0, 0, MAP_W, MAP_H);

  const water = (tx, ty) => inBounds(tx, ty) && terrain[tileIndex(tx, ty)] === TERRAIN.WATER;
  const land = (tx, ty) => inBounds(tx, ty) && isWalkable(tx, ty);
  const tiles = [];
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) tiles.push([tx, ty]);
  const around = (tx, ty, r, is) => {
    let n = 0;
    for (let y = ty - r; y <= ty + r; y++) for (let x = tx - r; x <= tx + r; x++) if (is(x, y)) n++;
    return n;
  };

  const W = groundCanvas.width, d = groundCanvas.getContext('2d').getImageData(0, 0, W, groundCanvas.height).data;
  const lum = i => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const blue = i => d[i + 2] > d[i] + 14;

  // One pixel inside each water tile side that borders land.
  let border = 0, borderBlue = 0;
  const shoreLum = [], openLum = [];
  for (const [tx, ty] of tiles) {
    if (!water(tx, ty)) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!land(tx + dx, ty + dy)) continue;
      for (let s = 1; s < TILE; s += 3) {
        const at = inset => {
          const x = tx * TILE + (dx ? (dx > 0 ? TILE - 1 - inset : inset) : s), y = ty * TILE + (dy ? (dy > 0 ? TILE - 1 - inset : inset) : s);
          return (y * W + x) * 4;
        };
        border++; if (blue(at(1))) borderBlue++;
        if (blue(at(12))) shoreLum.push(lum(at(12)));
      }
    }
    if (around(tx, ty, 1, water) === 9)
      for (let y = 4; y < TILE; y += 5) for (let x = 4; x < TILE; x += 5) openLum.push(lum(((ty * TILE + y) * W + tx * TILE + x) * 4));
  }
  const mean = list => list.reduce((a, b) => a + b, 0) / (list.length || 1);

  // Two moments of the same view.
  const [tx, ty] = tiles.filter(([x, y]) => water(x, y)).reduce((best, t) => (!best || around(t[0], t[1], 3, water) > around(best[0], best[1], 3, water) ? t : best), null);
  const [sx, sy] = toScreen((tx + 0.5) * TILE, (ty + 0.5) * TILE);
  camera.zoom = 1.5;
  const [w, h] = viewSpan();
  camera.x = sx - w / 2; camera.y = sy - h / 2;
  const shoot = time => { missionTime = time; render(); return ctx.getImageData(0, 0, canvas.width, canvas.height).data; };
  const a = shoot(10), b = shoot(10.7);
  const changed = list => {
    let moved = 0, pixels = 0;
    for (const [x, y] of list) {
      if (units.some(u => Math.abs(u.x - (x + 0.5) * TILE) < 60 && Math.abs(u.y - (y + 0.5) * TILE) < 60)) continue;
      const [px, py] = toScreen((x + 0.5) * TILE, (y + 0.5) * TILE), k = camera.zoom * pixelRatio;
      const cx = Math.round((px - camera.x) * k), cy = Math.round((py - camera.y) * k), r = Math.round(7 * k);
      if (cx - r < 0 || cy - r < 0 || cx + r >= canvas.width || cy + r >= canvas.height) continue;
      for (let y2 = cy - r; y2 < cy + r; y2++) for (let x2 = cx - r; x2 < cx + r; x2++, pixels++) {
        const i = (y2 * canvas.width + x2) * 4;
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 12) moved++;
      }
    }
    return pixels ? moved / pixels : null;
  };
  const waterMoves = changed(tiles.filter(([x, y]) => around(x, y, 1, water) === 9));
  const landMoves = changed(tiles.filter(([x, y]) => around(x, y, 1, land) === 9));

  explored.set(saved.explored); visible.set(saved.visible); Object.assign(camera, saved.camera);
  missionTime = saved.time; fogCtx.putImageData(saved.fog, 0, 0);
  render();

  const fails = [], straight = border ? borderBlue / border : 1;
  if (!(border >= 50)) fails.push(`only ${border} shore samples`);
  if (!(straight <= 0.25)) fails.push(`shore follows the tile edges: ${(straight * 100).toFixed(0)}% of border pixels are water`);
  if (!(openLum.length >= 30 && shoreLum.length >= 30)) fails.push(`too few depth samples: ${openLum.length} open, ${shoreLum.length} shore`);
  else if (!(mean(shoreLum) - mean(openLum) >= 8)) fails.push(`no depth: shore ${mean(shoreLum).toFixed(0)} vs open ${mean(openLum).toFixed(0)}`);
  if (waterMoves === null || landMoves === null) fails.push('no open water or land in view');
  else {
    if (!(waterMoves >= 0.01)) fails.push(`water is still: ${(waterMoves * 100).toFixed(2)}% of pixels changed`);
    if (!(landMoves <= 0.002)) fails.push(`land moves: ${(landMoves * 100).toFixed(2)}%`);
  }
  const stats = `border=${(straight * 100).toFixed(0)}% shore=${mean(shoreLum).toFixed(0)} open=${mean(openLum).toFixed(0)} waterMoves=${((waterMoves ?? 0) * 100).toFixed(2)}% landMoves=${((landMoves ?? 0) * 100).toFixed(2)}%`;
  return fails.length ? `WATER_PIXELS_FAIL ${stats}: ${fails.join('; ')}` : `WATER_PIXELS_OK ${stats}`;
})()
