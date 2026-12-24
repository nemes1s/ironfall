// Browser-only pixel gate for mountains and trees. Evaluate in a page with a battle in play
// (paste into the console, or CDP Runtime.evaluate). Renders the real view with the fog
// lifted and checks, on the canvas itself:
// - rock: the inside of a massif is textured and shaded, not flat tile tops;
// - trees: wasteland plants, not bright green crowns;
// - felling: a walker knocks a pine over, and it falls over about a second.
// Everything happens in one task, so the game loop cannot redraw in between.
(() => {
  const facts = {};
  const saved = { explored: explored.slice(), visible: visible.slice(), camera: { ...camera }, fog: fogCtx.getImageData(0, 0, MAP_W, MAP_H) };
  explored.fill(1); visible.fill(1); fogCtx.clearRect(0, 0, MAP_W, MAP_H);

  const tiles = [];
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) tiles.push([tx, ty]);
  const count = (tx, ty, r, type) => {
    let n = 0;
    for (let y = ty - r; y <= ty + r; y++) for (let x = tx - r; x <= tx + r; x++) if (inBounds(x, y) && terrain[tileIndex(x, y)] === type) n++;
    return n;
  };
  const densest = (type, r) => tiles.filter(([x, y]) => terrain[tileIndex(x, y)] === type)
    .reduce((best, t) => (!best || count(t[0], t[1], r, type) > count(best[0], best[1], r, type) ? t : best), null);

  // Draw with the camera on `tile`; returns a reader of canvas pixels around a world point.
  const view = ([tx, ty]) => {
    const [sx, sy] = toScreen((tx + 0.5) * TILE, (ty + 0.5) * TILE);
    camera.zoom = 1.5;
    const [w, h] = viewSpan();
    camera.x = sx - w / 2; camera.y = sy - h / 2;
    render();
    return (x, y, z, half) => {
      const [px, py] = toScreen(x, y, z), k = camera.zoom * pixelRatio;
      const cx = Math.round((px - camera.x) * k), cy = Math.round((py - camera.y) * k), r = Math.round(half * k);
      if (cx - r < 0 || cy - r < 0 || cx + r >= canvas.width || cy + r >= canvas.height) return null;
      return ctx.getImageData(cx - r, cy - r, r * 2, r * 2).data;
    };
  };
  const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const spread = d => {
    let s = 0, s2 = 0;
    for (let i = 0; i < d.length; i += 4) { const v = lum(d, i); s += v; s2 += v * v; }
    const n = d.length / 4;
    return Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
  };

  let read = view(densest(TERRAIN.ROCK, 3));
  const stds = tiles.filter(([x, y]) => count(x, y, 2, TERRAIN.ROCK) === 25)
    .map(([x, y]) => read((x + 0.5) * TILE, (y + 0.5) * TILE, 34, 4)).filter(Boolean).map(spread).sort((a, b) => a - b);
  const rockDetail = stds[stds.length >> 1] ?? 0;

  read = view(densest(TERRAIN.SCRUB, 3));
  let green = 0, pixels = 0;
  for (const [x, y] of tiles) {
    if (count(x, y, 1, TERRAIN.SCRUB) < 9) continue;
    const d = read((x + 0.5) * TILE, (y + 0.5) * TILE, 12, 10);
    if (!d) continue;
    for (let i = 0; i < d.length; i += 4, pixels++) if (d[i + 1] > d[i] * 1.18 && d[i + 1] > d[i + 2]) green++;
  }
  const greenShare = pixels ? green / pixels : 1;

  // A walker knocks a tree down: over the next second the crown swings from above the trunk to beside it.
  setTune('post.enabled', false);
  const pine = trees.find(t => TREE_SPRITES[t.sprite].kind === 'pine' && count(Math.floor(t.x / TILE), Math.floor(t.y / TILE), 1, TERRAIN.SCRUB) === 9) ?? trees.find(t => TREE_SPRITES[t.sprite].kind === 'pine');
  const crown = () => { // share of dark plant pixels in the band above the trunk vs the band to its right
    const [sx, sy] = toScreen(pine.x, pine.y), k = camera.zoom * pixelRatio, h = TREE_SPRITES[pine.sprite].h * pine.size * k;
    const at = (dx, dy) => ctx.getImageData(Math.round((sx - camera.x) * k + dx * h), Math.round((sy - camera.y) * k + dy * h), Math.round(h * 0.6), Math.round(h * 0.6)).data;
    const dark = d => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 150) n++; return n; };
    return { up: dark(at(-0.3, -1.0)), side: dark(at(pine.dir > 0 ? 0.55 : -1.15, -0.45)) };
  };
  camera.zoom = 2;
  const [px, py] = toScreen(pine.x, pine.y), [vw, vh] = viewSpan();
  camera.x = px - vw / 2; camera.y = py - vh / 2 + 20;
  particles = [];
  render();
  const stood = crown();
  const walker = spawnUnit('bulwark', PLAYER, [pine.x - 6, pine.y + 6]);
  const falls = [];
  for (let f = 0; f < 60; f++) { update(1 / 60); if (f % 15 === 14) { walker.x = -500; walker.y = -500; render(); walker.x = pine.x - 6; walker.y = pine.y + 6; falls.push(crown()); } }
  facts.tree = { stood, falls, fall: pine.fall };

  explored.set(saved.explored); visible.set(saved.visible); Object.assign(camera, saved.camera); fogCtx.putImageData(saved.fog, 0, 0);
  render();

  const fails = [];
  if (!(stds.length >= 10)) fails.push(`only ${stds.length} massif patches in view`);
  if (!(rockDetail >= 4)) fails.push(`rock tops are flat: luminance spread ${rockDetail.toFixed(1)} < 4`);
  if (!pixels) fails.push('no scrub stand in view');
  else if (!(greenShare <= 0.08)) fails.push(`trees read bright green: ${(greenShare * 100).toFixed(0)}% of stand pixels > 8%`);
  if (!(stood.up > stood.side)) fails.push('the test pine had no crown above its trunk to start');
  if (!(pine.fall === 1)) fails.push('the walker did not knock the pine down');
  else if (!(falls.at(-1).side > stood.side + 100 && falls.at(-1).up < stood.up * 0.6)) fails.push(`knocked pine did not fall over: ${JSON.stringify(facts.tree)}`);
  else if (!(falls[0].up > falls.at(-1).up)) fails.push('the pine was down within a quarter second');
  const stats = `rockDetail=${rockDetail.toFixed(1)} patches=${stds.length} green=${(greenShare * 100).toFixed(1)}%`;
  return fails.length ? `SCENERY_PIXELS_FAIL ${stats}: ${fails.join('; ')}` : `SCENERY_PIXELS_OK ${stats}`;
})()
