// Pixel gate for biome looks: the same generated ground, painted as each biome, must read
// apart in the rendered view and still stay muted. Also: biome patches and roads show.
(() => {
  const checks = [], check = (what, ok) => checks.push([what, !!ok]);
  const base = generateMission({ seed: 11, world: 'ashfall', employer: 'unsworn', enemy: 'kade', template: 'assault', mods: [], site: { layouts: ['spine'], biome: 'dust', shape: 'push' } });
  const mean = (d, step = 4) => {
    const s = [0, 0, 0]; let n = 0;
    for (let i = 0; i < d.length; i += step) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++; }
    return s.map(v => v / n);
  };
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const sat = ([r, g, b]) => { const hi = Math.max(r, g, b); return hi ? (hi - Math.min(r, g, b)) / hi : 0; };
  const tiles = pick => {
    const d = groundCanvas.getContext('2d').getImageData(0, 0, WORLD_W, WORLD_H).data, s = [0, 0, 0];
    let n = 0, sq = 0;
    for (let i = 0; i < terrain.length; i++) {
      if (!pick(i)) continue;
      const x0 = (i % MAP_W) * TILE, y0 = ((i / MAP_W) | 0) * TILE;
      for (let y = 8; y < 24; y += 3) for (let x = 8; x < 24; x += 3) {
        const p = ((y0 + y) * WORLD_W + x0 + x) * 4;
        s[0] += d[p]; s[1] += d[p + 1]; s[2] += d[p + 2]; sq += d[p + 1] ** 2; n++;
      }
    }
    return n ? { c: s.map(v => v / n), sd: Math.sqrt(Math.max(0, sq / n - (s[1] / n) ** 2)) } : null;
  };
  const open = m => {
    MISSIONS[0] = { ...m, spawns: [], events: [], conditions: { hour: 'noon', air: 'mist' } };
    showBriefing(); phase = 'play'; overlay.hidden = true;
  };

  const looks = {};
  for (const biome of Object.keys(BIOMES)) {
    open({ ...base, biome, map: { ...base.map, landform: { ...base.map.landform, biome } } });
    explored.fill(1); visible.fill(1); fogCtx.clearRect(0, 0, MAP_W, MAP_H);
    units.forEach(u => { u.x = 16; u.y = 16; });
    const [sx, sy] = toScreen(WORLD_W / 2, WORLD_H / 2), [w, h] = viewSpan();
    camera.x = sx - w / 2; camera.y = sy - h / 2;
    render();
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const view = mean(ctx.getImageData(W * 0.35, H * 0.3, W * 0.3, H * 0.3).data, 28);
    const ground = tiles(i => terrain[i] === TERRAIN.GROUND), road = tiles(i => terrain[i] === TERRAIN.ROAD);
    looks[biome] = { view, ground: ground.c };
    check(`${biome} muted (sat ${sat(ground.c).toFixed(2)})`, sat(ground.c) < 0.45);
    check(`${biome} textured (sd ${ground.sd.toFixed(1)})`, ground.sd > 4);
    check(`${biome} road shows (${apart(road.c, ground.c).toFixed(0)})`, apart(road.c, ground.c) > 12);
  }
  const ids = Object.keys(looks);
  let least = Infinity, pair = '';
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const d = apart(looks[ids[i]].view, looks[ids[j]].view);
    if (d < least) { least = d; pair = ids[i] + '/' + ids[j]; }
  }
  check(`biomes render apart (closest ${pair} ${least.toFixed(1)})`, least > 8);

  for (const [biome, layout] of [['marsh', 'delta'], ['foundry', 'grid'], ['coast', 'coastline']]) {
    open(generateMission({ seed: 5, world: 'ashfall', employer: 'unsworn', enemy: 'kade', template: 'assault', mods: [], site: { layouts: [layout], biome } }));
    const on = tiles(i => fieldZone[i]), off = tiles(i => !fieldZone[i] && terrain[i] === TERRAIN.GROUND);
    check(`${biome} patches show (${on && off ? apart(on.c, off.c).toFixed(0) : 'none'})`, on && off && apart(on.c, off.c) > 10);
  }

  const failed = checks.filter(([, ok]) => !ok).map(([w]) => w);
  return failed.length ? 'LANDFORM_PIXELS_FAIL ' + failed.join('; ') : `LANDFORM_PIXELS_OK ${checks.length} checks, closest ${pair} ${least.toFixed(1)}`;
})();
