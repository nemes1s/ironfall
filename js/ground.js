// The painted ground: generated tiles layered into one top-down canvas at mission start.
// Every tile comes from periodic noise, so it wraps without a seam and no image files ship.
// Layers repeat at different angles and scales so their repeats never line up, fade in and out
// over slow "macro" waves, and are weighted per terrain type. Painting is cosmetic: it uses its
// own seeded generator and never draws from the battle's random().

let groundCanvas;     // top-down painted ground, drawn through the isometric transform

const GROUND_TILE = 128; // texels per tile side

// Tiled layers, painted in order.
//   tile: generator in GROUND_TILES · color: flat fill instead of a tile
//   scale: world pixels per texel · angle: degrees · strength: opacity
//   on: weight per terrain (ground, scrub, road, water) or tile next to rock (foot) / water (shore)
//   blend: canvas composite · macro: fade by slow waves (default on) · hard: keep tile edges
//   opaque: tile has no transparency
const LAND = { ground: 1, scrub: 1, road: 1 };
const GROUND_LAYERS = [
  { id: 'base', tile: 'base', scale: 2, angle: 0, strength: 1, on: LAND, blend: 'soft-light', macro: false, opaque: true },
  { id: 'grain', tile: 'grain', scale: 1.37, angle: 97, strength: 0.7, on: LAND, blend: 'soft-light', macro: false, opaque: true },
  { id: 'packed', tile: 'packed', scale: 2.3, angle: 14, strength: 1, on: { road: 1 }, macro: false, opaque: true },
  { id: 'ruts', tile: 'ruts', scale: 2.11, angle: 201, strength: 0.85, on: { road: 1, ground: 0.2 } },
  { id: 'gravel', tile: 'gravel', scale: 1.83, angle: 28, strength: 0.8, on: { road: 0.8, ground: 0.45, scrub: 0.3 } },
  { id: 'cracks', tile: 'cracks', scale: 2.47, angle: 125, strength: 0.55, on: { ground: 0.9, scrub: 0.2 } },
  { id: 'ash', tile: 'ash', scale: 2.93, angle: 42, strength: 0.45, on: { ground: 0.6, scrub: 0.3, road: 0.2 } },
  { id: 'craters', tile: 'craters', scale: 2.71, angle: 319, strength: 0.5, on: { ground: 0.7, scrub: 0.3 } },
  { id: 'oil', tile: 'oil', scale: 2.39, angle: 56, strength: 0.5, on: { road: 0.6, ground: 0.15 } },
  { id: 'scrub', tile: 'scrub', scale: 1.71, angle: 63, strength: 0.95, on: { scrub: 1, ground: 0.25, shore: 0.6 } },
  { id: 'rubble', tile: 'rubble', scale: 1.59, angle: 250, strength: 0.85, on: { foot: 1, ground: 0.12 } },
  { id: 'casings', tile: 'casings', scale: 1.47, angle: 167, strength: 0.8, on: { ground: 0.25, road: 0.3 } },
  { id: 'shore', color: '#4a3826', strength: 0.35, on: { shore: 1 } },
];

// ---- Tile generators -------------------------------------------------------
// Hot loops (~16k texels × several noise octaves per tile) use these local Math aliases.
const { floor, sqrt, imul } = Math;

// Integer hash to 0..1.
function hash3(x, y, z) {
  let h = imul(x | 0, 374761393) ^ imul(y | 0, 668265263) ^ imul(z | 0, 1442695041);
  h = imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const wrap = (i, n) => ((i % n) + n) % n;
const smoothstep = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const rgbCache = new Map();
const rgbOf = hex => {
  if (!rgbCache.has(hex)) rgbCache.set(hex, [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
  return rgbCache.get(hex);
};

// Value noise with `cells` lattice cells across the tile, wrapping at its edges. u, v in 0..1.
function wrapNoise(u, v, cells, seed) {
  const x = u * cells, y = v * cells, ix = floor(x), iy = floor(y);
  const fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const x0 = wrap(ix, cells), x1 = wrap(ix + 1, cells), y0 = wrap(iy, cells), y1 = wrap(iy + 1, cells);
  const a = hash3(x0, y0, seed), b = hash3(x1, y0, seed), c = hash3(x0, y1, seed), d = hash3(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function wrapFbm(u, v, cells, octaves, seed) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < octaves; o++) { sum += wrapNoise(u, v, cells << o, seed + o * 101) * amp; norm += amp; amp /= 2; }
  return sum / norm;
}
// Wrapping cellular noise: distances (in cells) to the nearest and second-nearest feature point.
function wrapCells(u, v, cells, seed) {
  const x = u * cells, y = v * cells, ix = floor(x), iy = floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = wrap(ix + i, cells), cy = wrap(iy + j, cells);
    const dx = ix + i + hash3(cx, cy, seed) - x, dy = iy + j + hash3(cx, cy, seed + 7) - y, d = sqrt(dx * dx + dy * dy);
    if (d < f1) { f2 = f1; f1 = d; id = cy * cells + cx; } else if (d < f2) f2 = d;
  }
  return { f1, f2, id };
}

// A blank tile with helpers: `each` paints every texel from (u, v, x, y) → [hex, alpha] or null;
// `dot` stamps a wrapped rectangle.
function newTile() {
  const N = GROUND_TILE, data = new Uint8ClampedArray(N * N * 4);
  const set = (x, y, [r, g, b], a) => { const i = (wrap(y, N) * N + wrap(x, N)) * 4; data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a * 255; };
  return {
    size: N, data, set,
    each(paint) {
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const got = paint(x / N, y / N, x, y);
        if (got) set(x, y, typeof got[0] === 'string' ? rgbOf(got[0]) : got[0], got[1]);
      }
    },
    dot(x, y, w, h, hex, a = 1) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, rgbOf(hex), a); },
  };
}

// Scattered stamps: `count` candidates kept where a clumping noise passes `clump`.
function scatterStamps(t, count, seed, clump, stamp) {
  for (let k = 0; k < count; k++) {
    const x = floor(hash3(k, 1, seed) * t.size), y = floor(hash3(k, 2, seed) * t.size);
    if (wrapFbm(x / t.size, y / t.size, 6, 2, seed + 3) < clump) continue;
    stamp(x, y, hash3(k, 3, seed), hash3(k, 4, seed));
  }
}
const pick = (list, r) => list[Math.floor(r * list.length) % list.length];
const mixRgb = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

const GROUND_TILES = {
  // Grey relief around 128 for soft-light: noise heights lit from LIGHT_DIR, plus grit.
  base(t) {
    const N = t.size, h = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) h[y * N + x] = wrapFbm(x / N, y / N, 8, 4, 11);
    const at = (x, y) => h[wrap(y, N) * N + wrap(x, N)];
    t.each((u, v, x, y) => {
      const gx = at(x + 1, y) - at(x - 1, y), gy = at(x, y + 1) - at(x, y - 1);
      const slope = (gx * LIGHT_DIR[0] + gy * LIGHT_DIR[1]) * -700, lit = slope < -38 ? -38 : slope > 38 ? 38 : slope;
      const g = 128 + (at(x, y) - 0.5) * 80 + lit + (hash3(x, y, 13) - 0.5) * 16;
      return [[g, g, g], 1];
    });
  },
  grain(t) {
    t.each((u, v, x, y) => { const g = 128 + (wrapFbm(u, v, 16, 3, 21) - 0.5) * 70 + (hash3(x, y, 23) - 0.5) * 22; return [[g, g, g], 1]; });
  },
  // Packed road dirt with grit.
  packed(t) {
    const lo = rgbOf('#b39466'), hi = rgbOf('#d0b583');
    t.each((u, v, x, y) => {
      const r = hash3(x, y, 33);
      if (r < 0.07) return ['#8a7050', 1];
      if (r > 0.965) return ['#e2cca2', 1];
      return [mixRgb(lo, hi, smoothstep(0.3, 0.7, wrapFbm(u, v, 16, 3, 31))), 1];
    });
  },
  // Meandering wheel tracks from ridged noise, wet where they dip.
  ruts(t) {
    t.each((u, v) => {
      const breakup = smoothstep(0.38, 0.55, wrapFbm(u, v, 8, 2, 41));
      for (const seed of [43, 47]) {
        const d = Math.abs(wrapFbm(u, v, 3, 3, seed) - 0.5);
        if (d < 0.011) return [wrapFbm(u, v, 12, 2, 49) > 0.6 ? '#46382a' : '#6b5238', 0.85 * breakup];
        if (d < 0.019) return ['#d6bd92', 0.5 * breakup];
      }
      return null;
    });
  },
  gravel(t) {
    scatterStamps(t, 900, 51, 0.47, (x, y, a, b) => {
      const big = b < 0.3, hex = a < 0.55 ? '#5f4d3b' : a < 0.8 ? '#8a7458' : '#dccca9';
      t.dot(x, y, big ? 2 : 1, big ? 2 : 1, hex);
      if (a >= 0.8) t.dot(x + 1, y + (big ? 2 : 1), big ? 2 : 1, 1, '#4a3b2c', 0.6);
    });
  },
  // Dry plates broken by cellular fissures.
  cracks(t) {
    t.each((u, v) => {
      const plate = wrapFbm(u, v, 4, 3, 61);
      if (plate < 0.5) return null;
      const body = smoothstep(0.5, 0.58, plate);
      const big = wrapCells(u, v, 12, 63), small = wrapCells(u, v, 24, 67);
      if (big.f2 - big.f1 < 0.07) return ['#4b3725', 0.9 * body];
      if (plate > 0.56 && small.f2 - small.f1 < 0.05) return ['#5a4430', 0.55 * body];
      return ['#c2a77d', 0.25 * body];
    });
  },
  ash(t) {
    const light = rgbOf('#3a3029'), dark = rgbOf('#221c17');
    t.each((u, v) => {
      const n = wrapFbm(u, v, 5, 4, 71), a = smoothstep(0.56, 0.72, n);
      return a > 0 ? [mixRgb(light, dark, smoothstep(0.6, 0.75, n)), 0.85 * a] : null;
    });
  },
  // Shell pits: dark floor, pale rim, thrown specks.
  craters(t) {
    t.each((u, v, x, y) => {
      const c = wrapCells(u, v, 3, 81);
      if (hash3(c.id, 2, 83) < 0.3) return null;
      const r = 0.18 + 0.16 * hash3(c.id, 1, 83);
      if (c.f1 < r * 0.7) return ['#5c4530', 0.55 + 0.3 * wrapFbm(u, v, 16, 2, 85)];
      if (c.f1 < r) return ['#cbae84', 0.6 * (1 - smoothstep(r * 0.85, r, c.f1))];
      if (c.f1 < r * 1.7 && hash3(x, y, 87) < 0.1) return ['#6d553d', 0.75];
      return null;
    });
  },
  oil(t) {
    t.each((u, v) => {
      const n = wrapFbm(u, v, 6, 3, 91);
      if (n < 0.61) return null;
      return [n > 0.7 ? '#3a393e' : '#221d19', 0.85 * smoothstep(0.61, 0.66, n)];
    });
  },
  // Clumps of dry grass: a soft underlay with short strokes.
  scrub(t) {
    t.each((u, v) => { const n = wrapFbm(u, v, 6, 2, 104); return n > 0.53 ? ['#6b6a3a', 0.4 * smoothstep(0.53, 0.62, n)] : null; });
    scatterStamps(t, 1400, 101, 0.53, (x, y, a, b) => {
      const len = 2 + Math.floor(b * 3), hex = pick(['#56622f', '#6f7a3c', '#3e4724', '#8a8a4a'], a);
      t.dot(x, y - len + 1, 1, len, hex);
      t.dot(x, y - len, 1, 1, '#a4a060', 0.8);
    });
  },
  rubble(t) {
    scatterStamps(t, 380, 111, 0.48, (x, y, a, b) => {
      const w = 2 + Math.floor(a * 3), h = 1 + Math.floor(b * 3);
      t.dot(x + 1, y + 1, w, h, '#2e2620', 0.5);
      t.dot(x, y, w, h, pick(['#6e5a48', '#9c8268', '#4e4136', '#a58a6f'], (a + b) / 2));
      t.dot(x, y, w, 1, '#b39a7c');
    });
  },
  casings(t) {
    scatterStamps(t, 640, 121, 0.5, (x, y, a, b) => {
      if (a < 0.5) t.dot(x, y, 2, 1, '#c9a640'); else t.dot(x, y, 1, 2, '#c9a640');
      t.dot(x, y, 1, 1, '#ecd47a');
      if (b < 0.5) t.dot(x + 1, y + 2, 1, 1, '#3a2e22', 0.5);
    });
  },
};

const groundTiles = new Map();
// The generated tile `name` as {size, data}, cached for the page.
function groundTile(name) {
  if (!groundTiles.has(name)) {
    const t = newTile();
    GROUND_TILES[name](t);
    groundTiles.set(name, { size: t.size, data: t.data });
  }
  return groundTiles.get(name);
}

// ---- Painting --------------------------------------------------------------

const TERRAIN_NAME = Object.fromEntries(Object.entries(TERRAIN).map(([k, v]) => [v, k.toLowerCase()]));
const touches = (tx, ty, type) => {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
    if (inBounds(tx + dx, ty + dy) && terrain[tileIndex(tx + dx, ty + dy)] === type) return true;
  return false;
};

// How strongly `layer` paints tile (tx, ty), before its macro fade. Under rock it is rubble
// ground: the massif's rounded corners leave slivers of the tile bare.
function layerWeight(layer, tx, ty) {
  const t = terrain[tileIndex(tx, ty)];
  if (t === TERRAIN.ROCK) return layer.on.foot ?? layer.on.ground ?? 0;
  if (t === TERRAIN.WATER) return layer.on.shore ?? layer.on.ground ?? 0; // the bank water.js leaves bare
  let w = layer.on[TERRAIN_NAME[t]] ?? 0;
  if (layer.on.foot && touches(tx, ty, TERRAIN.ROCK)) w = Math.max(w, layer.on.foot);
  if (layer.on.shore && touches(tx, ty, TERRAIN.WATER)) w = Math.max(w, layer.on.shore);
  return w;
}

// Slow two-wave fade (0.2..1) at world point (x, y), so each layer clumps into zones.
function macroFade(i, seed, x, y) {
  const a = i * 2.4 + hash3(seed, i, 5) * 6, b = a + 1.9, phase = hash3(seed, i, 6) * 2 * PI;
  const ka = 0.0045 + 0.003 * hash3(seed, i, 7), kb = 0.006;
  const w = 0.5 + 0.3 * Math.sin((x * Math.cos(a) + y * Math.sin(a)) * ka + phase) + 0.2 * Math.cos((x * Math.cos(b) + y * Math.sin(b)) * kb - phase * 0.7);
  return smoothstep(0.18, 0.85, clamp(w, 0, 1)) * 0.8 + 0.2;
}

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const groundScratch = canvasOf(WORLD_W, WORLD_H);
const tileCanvases = new Map();
function tileCanvas(name) {
  if (!tileCanvases.has(name)) {
    const { size, data } = groundTile(name), c = canvasOf(size, size), cx = c.getContext('2d');
    const img = cx.createImageData(size, size);
    img.data.set(data);
    cx.putImageData(img, 0, 0);
    tileCanvases.set(name, c);
  }
  return tileCanvases.get(name);
}

// One pixel per map tile, alpha = layer weight × macro fade.
function layerMask(layer, i, seed) {
  const c = canvasOf(MAP_W, MAP_H), cx = c.getContext('2d'), img = cx.createImageData(MAP_W, MAP_H);
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    const w = layerWeight(layer, tx, ty);
    const fade = w && layer.macro !== false ? macroFade(i, seed, (tx + 0.5) * TILE, (ty + 0.5) * TILE) : 1;
    img.data[(ty * MAP_W + tx) * 4 + 3] = w * fade * 255;
  }
  cx.putImageData(img, 0, 0);
  return c;
}

function paintLayer(g, layer, i, seed) {
  if (layer.tile && !GROUND_TILES[layer.tile]) return; // unknown tile: content test reports it
  const s = groundScratch.getContext('2d');
  s.globalCompositeOperation = 'source-over';
  s.clearRect(0, 0, WORLD_W, WORLD_H);
  if (layer.tile) { // nearest texels, rotated and offset per mission
    const period = GROUND_TILE, ox = hash3(seed, i, 1) * period, oy = hash3(seed, i, 2) * period;
    const reach = Math.hypot(WORLD_W, WORLD_H) / 2 / layer.scale + period;
    s.save();
    s.imageSmoothingEnabled = false;
    s.fillStyle = s.createPattern(tileCanvas(layer.tile), 'repeat');
    s.translate(WORLD_W / 2, WORLD_H / 2);
    s.rotate(layer.angle * PI / 180);
    s.scale(layer.scale, layer.scale);
    s.translate(ox, oy);
    s.fillRect(-ox - reach, -oy - reach, reach * 2, reach * 2);
    s.restore();
  } else {
    s.fillStyle = layer.color;
    s.fillRect(0, 0, WORLD_W, WORLD_H);
  }
  s.globalCompositeOperation = 'destination-in';
  s.imageSmoothingEnabled = !layer.hard; // soft masks blend terrain edges over about a tile
  s.drawImage(layerMask(layer, i, seed), 0, 0, MAP_W, MAP_H, 0, 0, WORLD_W, WORLD_H);
  s.globalCompositeOperation = 'source-over';
  g.globalCompositeOperation = layer.blend ?? 'source-over';
  g.globalAlpha = layer.strength;
  g.drawImage(groundScratch, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
}

// Paints the ground once per mission. Scorch marks are added to it later as units die.
function paintGround(seed) {
  const rand = seededRandom(seed);
  buildScenery(seed);
  groundCanvas = canvasOf(WORLD_W, WORLD_H);
  const g = groundCanvas.getContext('2d');

  // Broad colour drift, one pixel per map tile, smoothed out.
  const tint = valueNoise(4, rand), tints = canvasOf(MAP_W, MAP_H), tc = tints.getContext('2d');
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const v = tint(x, y);
    tc.fillStyle = fieldLook ? fieldSoil(v) : `hsl(${30 + v * 8},${34 + v * 10}%,${40 + v * 12}%)`;
    tc.fillRect(x, y, 1, 1);
  }
  g.imageSmoothingEnabled = true;
  g.drawImage(tints, 0, 0, MAP_W, MAP_H, 0, 0, WORLD_W, WORLD_H);

  fieldLayers().forEach((layer, i) => paintLayer(g, layer, i, seed));
  paintWater(g, seed);

  // The massif and plants are drawn upright later; here only what lies on the ground.
  paintMassifBase(g);
  paintTreeShadows(g);
}
