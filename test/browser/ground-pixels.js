// Browser-only pixel gate for the painted ground. Evaluate in a page with a battle in play (paste
// into the console, or CDP Runtime.evaluate). Reads the real ground canvas and checks:
// - detail: open ground varies inside a tile, not flat squares;
// - no tile grid: colour steps across tile borders are no bigger than steps inside tiles;
// - no repeat: the texture's fine detail does not correlate with itself one tile period away,
//   for every tiled layer's period (a repeat the eye picks up as wallpaper);
// - roads and scrub read apart from open ground; water reads as water (its look is water-pixels.js).
(() => {
  const W = groundCanvas.width, H = groundCanvas.height;
  const d = groundCanvas.getContext('2d').getImageData(0, 0, W, H).data;
  const lum = (x, y) => { const i = (y * W + x) * 4; return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; };
  const typeAt = (x, y) => terrain[tileIndex(Math.floor(x / TILE), Math.floor(y / TILE))];
  const open = (x, y) => x >= 0 && y >= 0 && x < W && y < H && typeAt(x, y) === TERRAIN.GROUND;

  // Detail and tile grid, over open-ground tiles whose right neighbour is open ground too.
  const stds = [];
  let border = 0, inside = 0, pairs = 0;
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W - 1; tx++) {
    const x0 = tx * TILE, y0 = ty * TILE;
    if (!open(x0, y0) || !open(x0 + TILE, y0)) continue;
    let s = 0, s2 = 0;
    for (let y = y0; y < y0 + TILE; y++) for (let x = x0; x < x0 + TILE; x++) { const v = lum(x, y); s += v; s2 += v * v; }
    const n = TILE * TILE;
    stds.push(Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)));
    for (let y = y0; y < y0 + TILE; y++) {
      border += Math.abs(lum(x0 + TILE - 1, y) - lum(x0 + TILE, y));
      inside += Math.abs(lum(x0 + TILE / 2 - 1, y) - lum(x0 + TILE / 2, y));
      pairs++;
    }
  }
  stds.sort((a, b) => a - b);
  const detail = stds[stds.length >> 1] ?? 0;
  border /= pairs; inside /= pairs;

  // Fine detail = horizontal gradient; correlate it with itself shifted by (sx, sy).
  const grad = (x, y) => lum(x + 1, y) - lum(x, y);
  const corr = (sx, sy) => {
    let ab = 0, aa = 0, bb = 0;
    for (let y = 8; y < H - 8; y += 3) for (let x = 8; x < W - 9; x += 3) {
      const x2 = x + sx, y2 = y + sy;
      if (!open(x, y) || !open(x2, y2) || !open(x2 + 1, y2) || !open(x + 1, y)) continue;
      const a = grad(x, y), b = grad(x2, y2);
      ab += a * b; aa += a * a; bb += b * b;
    }
    return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
  };
  const periods = [...new Set(GROUND_LAYERS.filter(l => l.tile).map(l => Math.round(GROUND_TILE * l.scale)))];
  const repeat = Math.max(...periods.flatMap(p => [corr(p, 0), corr(0, p)]));

  const meanOf = type => {
    const sum = [0, 0, 0]; let n = 0;
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      if (terrain[tileIndex(tx, ty)] !== type) continue;
      const i = ((ty * TILE + TILE / 2) * W + tx * TILE + TILE / 2) * 4;
      sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++;
    }
    return sum.map(v => v / Math.max(1, n));
  };
  const apart = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const ground = meanOf(TERRAIN.GROUND), road = meanOf(TERRAIN.ROAD), scrub = meanOf(TERRAIN.SCRUB), water = meanOf(TERRAIN.WATER);

  const checks = [
    [`detail: median tile lum std ${detail.toFixed(1)} > 6`, detail > 6],
    [`no tile grid: border step ${border.toFixed(2)} ≤ 1.5 × inside step ${inside.toFixed(2)}`, border <= 1.5 * inside],
    [`no repeat: max detail correlation at tile periods ${repeat.toFixed(3)} < 0.3 (periods ${periods.join(',')})`, repeat < 0.3],
    [`road apart from ground ${apart(road, ground).toFixed(0)} > 30`, apart(road, ground) > 30],
    [`scrub apart from ground ${apart(scrub, ground).toFixed(0)} > 20`, apart(scrub, ground) > 20],
    [`water reads as water (b ${water[2].toFixed(0)} > r ${water[0].toFixed(0)})`, water[2] > water[0] + 20],
  ];
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return (failed.length ? 'GROUND_PIXELS_FAIL ' + failed.join('; ') : 'GROUND_PIXELS_OK') + ' | ' + checks.map(([what]) => what).join('; ');
})();
