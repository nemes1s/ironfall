// Browser pixel gate for unit skins. Isolates the Hare against the ground behind it:
// - grain changes hull pixels vs a flat fill;
// - soot darkens those hull pixels.
(() => {
  const hare = playerUnits().find(u => u.type === 'hare') || playerUnits()[0];
  if (!hare) return 'SKINS_PIXELS_FAIL no player mech';
  const keptUnits = units, kept = { x: hare.x, y: hare.y, heading: hare.heading, torso: hare.torso };
  outer: for (let ty = 2; ty < MAP_H - 2; ty++) for (let tx = 2; tx < MAP_W - 2; tx++)
    if (terrain[tileIndex(tx, ty)] === TERRAIN.GROUND && terrain[tileIndex(tx + 1, ty)] === TERRAIN.GROUND) {
      hare.x = (tx + 0.5) * TILE; hare.y = (ty + 0.5) * TILE; break outer;
    }
  hare.heading = hare.torso = PI / 4;
  hare.moveBlend = 0;
  wearClear(hare);
  centerCameraOn([hare.id]);
  camera.zoom = 1.75;
  updateFog(); updateSenses(PLAYER, true);
  const k = camera.zoom * pixelRatio, [sx, sy] = toScreen(hare.x, hare.y);
  const grab = () => ctx.getImageData(Math.round((sx - 22 - camera.x) * k), Math.round((sy - 48 - camera.y) * k), Math.round(44 * k), Math.round(56 * k));

  units = keptUnits.filter(u => u.id !== hare.id);
  render();
  const bare = grab();
  units = keptUnits;

  const hull = img => {
    const d = img.data, b = bare.data, idx = [];
    for (let i = 0; i < d.length; i += 4)
      if (Math.abs(d[i] - b[i]) + Math.abs(d[i + 1] - b[i + 1]) + Math.abs(d[i + 2] - b[i + 2]) > 24) idx.push(i);
    return idx;
  };
  const meanOf = (img, idx) => {
    let sum = 0;
    for (const i of idx) sum += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    return idx.length ? sum / idx.length : 0;
  };

  setTune('skins.grain', 0);
  render();
  const flat = grab();
  setTune('skins.grain', 0.9);
  render();
  const clean = grab(), mask = hull(clean);
  let grainPx = 0;
  for (const i of mask)
    if (Math.abs(flat.data[i] - clean.data[i]) + Math.abs(flat.data[i + 1] - clean.data[i + 1]) + Math.abs(flat.data[i + 2] - clean.data[i + 2]) > 10) grainPx++;

  for (const id of Object.keys(hare.body.parts)) wearOf(hare).soot[id] = 0.9;
  render();
  const charred = grab();
  const cleanMean = meanOf(clean, mask), sootMean = meanOf(charred, mask);

  wearClear(hare);
  hare.x = kept.x; hare.y = kept.y; hare.heading = kept.heading; hare.torso = kept.torso;
  units = keptUnits;
  updateFog(); updateSenses(PLAYER, true); render();

  const checks = [
    ['body painted', mask.length > 80],
    ['armour grain', grainPx > 30],
    ['soot darkens', sootMean < cleanMean - 8],
  ];
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return JSON.stringify({
    verdict: failed.length ? `SKINS_PIXELS_FAIL ${failed.join('; ')} hull=${mask.length} grainPx=${grainPx} clean=${cleanMean.toFixed(1)} soot=${sootMean.toFixed(1)}` : `SKINS_PIXELS_OK ${checks.length}`,
    hull: mask.length, grainPx, cleanMean, sootMean,
  });
})()
