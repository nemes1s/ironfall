// Browser-only pixel gate for sensor contacts. Evaluate in a page with a battle in play (paste
// into the console, or CDP Runtime.evaluate). Plants a lost track next to the Hare for an
// enemy it can't see, renders, and looks for the blip on the battlefield and the minimap;
// then removes it and checks they are gone. Restores the track table after.
(() => {
  const hare = playerUnits().find(o => o.type === 'hare');
  const enemy = units.find(u => u.team === ENEMY && u.hp > 0 && statsOf(u).kind !== 'structure' && distance(u, hare) > 600);
  if (!hare || !enemy) return 'SENSE_PIXELS_FAIL no hare or no far enemy';
  const saved = tracks[PLAYER], spot = { x: hare.x + 120, y: hare.y - 40 };
  centerCameraOn([hare.id]);
  const red = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const found = (context, px, py) => { // the blip colour anywhere in a 5×5 patch
    const d = context.getImageData(Math.round(px) - 2, Math.round(py) - 2, 5, 5).data, want = red(TEAM_DOT[ENEMY]);
    for (let i = 0; i < d.length; i += 4) if (want.every((c, j) => Math.abs(c - d[i + j]) < 60)) return true;
    return false;
  };
  const look = () => {
    render(); drawMinimap();
    const [sx, sy] = toScreen(spot.x, spot.y), k = camera.zoom * pixelRatio;
    const edge = [[3.5, -3.5], [3.5, 3.5], [-3.5, 3.5], [-3.5, -3.5]]; // middles of the diamond's sides
    const field = edge.filter(([dx, dy]) => found(ctx, (sx + dx - camera.x) * k, (sy + dy - camera.y) * k)).length;
    const [mx, my] = toScreen(spot.x - 26, spot.y - 26); // a corner of the minimap square
    const mini = found(minimapCtx, (mx - CAMERA_BOUNDS.left) * MINIMAP_SCALE, my * MINIMAP_SCALE);
    return { field, mini };
  };

  tracks[PLAYER] = new Map([[enemy.id, { q: 0, level: 1, x: spot.x, y: spot.y, err: 60, age: 1, by: [hare.x, hare.y], at: [spot.x, spot.y] }]]);
  const shown = look();
  tracks[PLAYER] = new Map();
  const cleared = look();
  tracks[PLAYER] = saved;
  render(); drawMinimap();

  const checks = [['blip on the field', shown.field >= 3], ['blip on the minimap', shown.mini],
    ['field clear without the track', cleared.field === 0], ['minimap clear without the track', !cleared.mini]];
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return failed.length ? `SENSE_PIXELS_FAIL ${failed.join('; ')} ${JSON.stringify({ shown, cleared })}` : `SENSE_PIXELS_OK ${checks.length} checks`;
})();
