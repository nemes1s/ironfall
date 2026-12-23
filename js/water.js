// Water, generated in code: a wobbly shore with a wet bank, depth shading, and glints that
// drift with mission time. Units cannot enter water tiles, and the water never reaches past
// them. All cosmetic: seeded by the mission, never by the battle's random().

const WATER_TEXEL = 2;  // world px per painted texel, like the ground tiles
const GLINT_LEN = 9;    // world px along each axis, at most

let waterSeed = 0;
let waterSteps = null;  // per tile: tiles to the nearest land, up to 3; 0 on land
let glintSpots = [];    // {x, y, len, phase, speed}

const isWater = (tx, ty) => inBounds(tx, ty) && terrain[tileIndex(tx, ty)] === TERRAIN.WATER;

// Bilinear blend of a per-tile value between tile centres; the map edge repeats outward.
function blendTiles(x, y, value) {
  const u = x / TILE - 0.5, v = y / TILE - 0.5, i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
  const at = (a, b) => value(tileIndex(clamp(a, 0, MAP_W - 1), clamp(b, 0, MAP_H - 1)));
  return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
}
const waterAt = i => (terrain[i] === TERRAIN.WATER ? 1 : 0);

// How far inside the water a world point is: above 0 is wet. The blend rounds off outer
// corners; noise moves the shoreline in and out.
function wetness(x, y) {
  if (!isWater(Math.floor(x / TILE), Math.floor(y / TILE))) return -1;
  const wobble = wrapFbm(x / WORLD_W, y / WORLD_W, 80, 2, waterSeed + 1) - 0.5;
  return blendTiles(x, y, waterAt) - 0.67 - wobble * 0.6;
}

function measureDepths() {
  waterSteps = new Uint8Array(MAP_W * MAP_H);
  for (let i = 0; i < terrain.length; i++) waterSteps[i] = waterAt(i) * 3;
  for (let pass = 0; pass < 3; pass++) for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    const i = tileIndex(tx, ty);
    if (!waterSteps[i]) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
      if (inBounds(tx + dx, ty + dy)) waterSteps[i] = Math.min(waterSteps[i], waterSteps[tileIndex(tx + dx, ty + dy)] + 1);
  }
}

// [r, g, b, alpha] of the texel at (x, y), or null where the ground shows as it is.
function waterTexel(x, y) {
  const n = hash3(x, y, waterSeed + 2), w = wetness(x, y) + (n - 0.5) * 0.035;
  if (w <= -0.13) return null;
  // wet bank with a few stones: grey, to sit on the muted ground
  if (w <= 0) return n < 0.06 ? [112, 110, 102, 0.7] : [35, 33, 29, 0.25 + 0.45 * (w + 0.13) / 0.13];
  if (w <= 0.04) return n < 0.3 ? [108, 120, 110, 0.85] : [80, 98, 88, 0.95]; // scum line
  const depth = blendTiles(x, y, i => waterSteps[i]);
  const k = clamp((w - 0.04) * 1.1 + (depth - 0.9) * 0.5, 0, 1);
  const swirl = (wrapFbm(x / WORLD_W, y / WORLD_W, 40, 3, waterSeed + 3) - 0.5) * 26 + (n - 0.5) * 7;
  const color = k < 0.5 ? mixRgb([79, 112, 106], [44, 84, 96], k * 2) : mixRgb([44, 84, 96], [24, 50, 66], k * 2 - 1);
  return [color[0] + swirl * 0.6, color[1] + swirl, color[2] + swirl, 0.97];
}

// Paints every water tile onto the ground, and finds the spots that glint.
function paintWater(g, seed) {
  waterSeed = seed;
  measureDepths();
  glintSpots = [];
  const size = TILE / WATER_TEXEL;
  const canvas = canvasOf(MAP_W * size, MAP_H * size), c = canvas.getContext('2d'), img = c.createImageData(canvas.width, canvas.height);
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    if (!isWater(tx, ty)) continue;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const texel = waterTexel((tx * size + i + 0.5) * WATER_TEXEL, (ty * size + j + 0.5) * WATER_TEXEL);
      if (!texel) continue;
      const at = ((ty * size + j) * canvas.width + tx * size + i) * 4;
      img.data.set([texel[0], texel[1], texel[2], texel[3] * 255], at);
    }
    for (let k = 0; k < 3; k++) {
      const r = n => hash3(tx * 4 + k, ty, seed + 10 + n);
      const x = tx * TILE + r(0) * TILE, y = ty * TILE + r(1) * TILE, len = 3 + r(2) * (GLINT_LEN - 3);
      // the whole drift must stay wet
      if ([0, len, len + 6].every(d => wetness(x + d, y - d) > 0.08)) glintSpots.push({ x, y, len, phase: r(3), speed: 0.25 + r(4) * 0.3 });
    }
  }
  c.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = false;
  g.drawImage(canvas, 0, 0, WORLD_W, WORLD_H);
  g.imageSmoothingEnabled = true;
}

// The glints at time `t`: short streaks along the screen's horizontal (world (1, -1)) that
// slide a little as they swell and fade.
function waterGlints(t) {
  return glintSpots.map(s => {
    const phase = (s.phase + t * s.speed) % 1;
    return { x: s.x + phase * 6, y: s.y - phase * 6, len: s.len, alpha: Math.sin(phase * PI) };
  });
}

// Animates the water in sight. Expects the ground transform; remembered water lies still.
function drawWaterGlints() {
  const lit = waterGlints(missionTime).filter(s => visible[tileIndex(Math.floor(s.x / TILE), Math.floor(s.y / TILE))]);
  ctx.save();
  ctx.strokeStyle = '#a9c4bd';
  ctx.lineWidth = 1.6;
  for (const [from, to] of [[0.15, 0.45], [0.45, 0.75], [0.75, 1.01]]) { // a path per brightness
    ctx.globalAlpha = from * 0.8;
    ctx.beginPath();
    for (const s of lit) if (s.alpha >= from && s.alpha < to) { ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + s.len, s.y - s.len); }
    ctx.stroke();
  }
  ctx.restore();
}
