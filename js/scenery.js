// Mountains and trees, generated in code: no image files.
// Rock tiles form one massif: a height mesh with a vertex every half tile, shared between
// tiles so there are no cracks. Its rim sits at ROCK_HEIGHT (what stops a round) and the
// inside climbs to ridges. Scrub grows clumps of wasteland plants from a small set of
// generated sprites. All cosmetic: seeded by the mission, never by the battle's random().

const PEAK_HEIGHT = 56;   // under the mortar arc, low enough not to bury the units behind
const ROCK_SCALE = 1.25;  // sprite pixels per screen pixel
const MESH = TILE / 2;    // vertex spacing
const MESH_W = MAP_W * 2 + 1, MESH_H = MAP_H * 2 + 1;

let massifSeed = 0;
let massif = [];              // per mesh point: [x, y, z], or null away from rock
let trees = [];               // {x, y, sprite, size, flip, fall 0..1, dir: screen lean when down, brush: crushed}
const rockSprites = new Map(); // tile -> {canvas, left, top, w, h, dim}; one per tile, to bound memory
const rockChunks = new Map(); // 2×2 tiles with the same fog dim, so a fight blits fewer rock pictures

const massifVertex = (i, j) => massif[j * MESH_W + i] ?? null;

// ---- Massif ----------------------------------------------------------------

// The tiles that share mesh point (i, j); a point inside a tile or on its side repeats it.
const tilesAt = (i, j) => [[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([a, b]) => [Math.floor((i + a) / 2), Math.floor((j + b) / 2)]);

function buildMassif(seed) {
  massif = new Array(MESH_W * MESH_H).fill(null);
  massifSeed = seed;
  rockSprites.clear();
  rockChunks.clear();

  // Steps in from the rim, breadth first.
  const depth = new Int16Array(MESH_W * MESH_H).fill(-1), queue = [];
  const exists = (i, j) => i >= 0 && j >= 0 && i < MESH_W && j < MESH_H && tilesAt(i, j).some(([x, y]) => isRock(x, y));
  for (let j = 0; j < MESH_H; j++) for (let i = 0; i < MESH_W; i++)
    if (exists(i, j) && tilesAt(i, j).some(([x, y]) => !isRock(x, y))) { depth[j * MESH_W + i] = 0; queue.push([i, j]); }
  for (let k = 0; k < queue.length; k++) {
    const [i, j] = queue[k];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const at = (j + dj) * MESH_W + i + di;
      if (exists(i + di, j + dj) && depth[at] < 0) { depth[at] = depth[j * MESH_W + i] + 1; queue.push([i + di, j + dj]); }
    }
  }

  for (const [i, j] of queue) {
    const d = depth[j * MESH_W + i];
    let x = i * MESH, y = j * MESH, z = ROCK_HEIGHT;
    const r = hash3(i, j, seed + 1), s = hash3(i, j, seed + 2);
    if (d === 0) { // pull the rim into the rock, hardest at outer corners, to break up the stair steps
      const rock = tilesAt(i, j).filter(([tx, ty]) => isRock(tx, ty));
      const dx = rock.reduce((sum, [tx]) => sum + (tx + 0.5) * TILE, 0) / rock.length - x;
      const dy = rock.reduce((sum, [, ty]) => sum + (ty + 0.5) * TILE, 0) / rock.length - y;
      const length = Math.hypot(dx, dy);
      if (length > 1) {
        const pull = rock.length === 1 && i % 2 === 0 && j % 2 === 0 ? 7 + r * 4 : 1 + r * 6;
        x += dx / length * pull; y += dy / length * pull;
      }
    } else {
      const ridge = wrapFbm(i / 128, j / 128, 24, 3, seed);
      z = clamp(ROCK_HEIGHT + Math.min(d, 4) * 26 * (ridge - 0.34) + (s - 0.5) * 15 + 3, ROCK_HEIGHT - 4, PEAK_HEIGHT);
      x += (r - 0.5) * 8; y += (s - 0.5) * 8;
      // Seen from the camera, (-1, -1) is straight up the screen: stay under the line of
      // the back edge, so peaks hide no more than a plain ROCK_HEIGHT block would.
      let back = 1;
      while (i >= back && depth[(j - back) * MESH_W + i - back] > 0) back++;
      z = Math.min(z, ROCK_HEIGHT + back * MESH * ISO);
    }
    massif[j * MESH_W + i] = [x, y, z];
  }
}

// The ground-plane outline of rock tile (tx, ty) along its mesh points.
const RING = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];
const footprint = (tx, ty) => RING.map(([i, j]) => massifVertex(tx * 2 + i, ty * 2 + j));

// The massif's shadow and base on the painted ground (also what the minimap shows).
function paintMassifBase(g) {
  for (const [color, ox, oy] of [['#00000055', 6, 8], ['#6e5a48', 0, 0]]) {
    g.fillStyle = color;
    g.beginPath();
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      if (!isRock(tx, ty)) continue;
      const [first, ...rest] = footprint(tx, ty);
      g.moveTo(first[0] + ox, first[1] + oy);
      for (const [x, y] of rest) g.lineTo(x + ox, y + oy);
      g.closePath();
    }
    g.fill();
  }
}

// Draws rock tile (tx, ty) into `c`, whose coordinates are screen space.
function paintRockTile(c, tx, ty, tone) {
  const at = (i, j) => massifVertex(tx * 2 + i, ty * 2 + j);
  const poly = (points, color, light) => {
    c.fillStyle = c.strokeStyle = shade(color, light * tone);
    c.beginPath();
    for (const p of points) c.lineTo(...toScreen(...p));
    c.closePath();
    c.fill();
    c.stroke(); // overlap neighbours, so no ground shows through the seams
  };
  c.lineWidth = 1;
  c.lineJoin = 'round';

  // Top: two facets per half tile, lit by their slope.
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const a = at(i, j), b = at(i + 1, j), d = at(i + 1, j + 1), e = at(i, j + 1);
    const flip = hash3(tx * 2 + i, ty * 2 + j, massifSeed + 3) < 0.5;
    for (const [k, tri] of (flip ? [[a, b, e], [b, d, e]] : [[a, b, d], [a, d, e]]).entries()) {
      const n = vNormalize(vCross(vSub(tri[1], tri[0]), vSub(tri[2], tri[0])));
      const height = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
      const color = height > ROCK_HEIGHT + 16 ? '#a89275' : height > ROCK_HEIGHT + 6 ? '#927b61' : '#81694f';
      const grain = (hash3(tx * 4 + i * 2 + k, ty * 2 + j, massifSeed + 4) - 0.5) * 0.14;
      poly(tri, color, 0.35 + 0.85 * Math.max(0, vDot(n, LIGHT_DIR)) + grain);
    }
  }

  // Walls on the two camera-facing sides, in strata.
  const sides = [
    !isRock(tx + 1, ty) && { points: [[2, 0], [2, 1], [2, 2]], light: 0.66 },
    !isRock(tx, ty + 1) && { points: [[0, 2], [1, 2], [2, 2]], light: 0.95 },
  ].filter(Boolean);
  for (const { points, light } of sides) {
    for (let k = 0; k < 2; k++) {
      const [a, b] = [points[k], points[k + 1]].map(([i, j]) => ({ v: at(i, j), h: hash3(tx * 2 + i, ty * 2 + j, massifSeed + 5) }));
      const band = (p, level) => [p.v[0], p.v[1], level === 0 ? 0 : level === 3 ? p.v[2] : level * p.v[2] / 3 + (p.h - 0.5) * 6];
      ['#5a4633', '#80664b', '#6d5640'].forEach((color, level) =>
        poly([band(a, level), band(b, level), band(b, level + 1), band(a, level + 1)], color, light));
      poly([a.v, b.v, [b.v[0], b.v[1], b.v[2] - 2], [a.v[0], a.v[1], a.v[2] - 2]], '#b59d7d', light); // lit lip
    }
  }

  // Grit and fissures from the ground tiles, anchored in screen space so they run on
  // from tile to tile. Only over what is already rock.
  c.save();
  c.globalCompositeOperation = 'source-atop';
  const [sx, sy] = toScreen((tx + 0.5) * TILE, (ty + 0.5) * TILE);
  for (const [tile, alpha] of [['cracks', 0.4], ['gravel', 0.55 * tone]]) {
    c.globalAlpha = alpha;
    c.fillStyle = c.createPattern(tileCanvas(tile), 'repeat');
    c.fillRect(sx - TILE * 2, sy - PEAK_HEIGHT - TILE, TILE * 4, PEAK_HEIGHT + TILE * 2);
  }
  c.restore();

  // Fallen rubble at the foot of the walls.
  for (const { points } of sides) {
    const [ax, ay] = at(...points[0]), [bx, by] = at(...points[2]);
    for (let k = 0; k < 5; k++) {
      const r = n => hash3(tx * 8 + k, ty * 8 + n, massifSeed + 6);
      if (r(0) < 0.5) continue;
      const out = 1 + r(2) * 8, facing = points[0][0] === 2 ? [out, 0] : [0, out];
      const x = ax + (bx - ax) * r(1) + facing[0], y = ay + (by - ay) * r(1) + facing[1], size = 1.2 + r(3) * r(3) * 3.8;
      const skew = n => 0.6 + r(n) * 0.8;
      const stone = [[x - size * skew(4), y, 0], [x - size * 0.4, y - size * skew(5), size * 0.6],
        [x + size * 0.6, y - size * 0.5, size * skew(6) * 0.7], [x + size * skew(7), y + size * 0.3, 0], [x, y + size * 0.7, 0]];
      poly(stone, '#584634', 1);
      poly(stone.slice(0, 3), '#7d6750', 1);
    }
  }
}

// The cached picture of rock tile (tx, ty), baked the first time it is on screen.
function rockSprite(tx, ty, dim) {
  const key = tileIndex(tx, ty);
  let sprite = rockSprites.get(key);
  if (!sprite || sprite.dim !== dim) {
    const ground = footprint(tx, ty).map(([x, y]) => toScreen(x, y));
    const crest = [0, 1, 2].flatMap(j => [0, 1, 2].map(i => toScreen(...massifVertex(tx * 2 + i, ty * 2 + j))[1]));
    const left = Math.floor(Math.min(...ground.map(p => p[0]))) - 10;
    const top = Math.floor(Math.min(...crest)) - 2;
    const w = Math.ceil(Math.max(...ground.map(p => p[0]))) + 10 - left;
    const h = Math.ceil(Math.max(...ground.map(p => p[1]))) + 9 - top;
    const canvas = canvasOf(Math.ceil(w * ROCK_SCALE), Math.ceil(h * ROCK_SCALE)), c = canvas.getContext('2d');
    c.setTransform(ROCK_SCALE, 0, 0, ROCK_SCALE, -left * ROCK_SCALE, -top * ROCK_SCALE);
    paintRockTile(c, tx, ty, dim ? 0.47 : 1);
    muteTone(canvas);
    sprite = { canvas, left, top, w: canvas.width / ROCK_SCALE, h: canvas.height / ROCK_SCALE, dim };
    rockSprites.set(key, sprite);
  }
  return sprite;
}

// `dim` draws it as remembered terrain under the fog.
function drawRock(tx, ty, dim) {
  const s = rockSprite(tx, ty, dim);
  ctx.drawImage(s.canvas, s.left, s.top, s.w, s.h);
}

// One picture for rock tiles (cx*2, cy*2)..+1 that share a fog dim.
function rockChunkSprite(cx, cy, dim) {
  const key = `${cx},${cy},${dim ? 1 : 0}`;
  let chunk = rockChunks.get(key);
  if (chunk) return chunk;
  const tiles = [];
  for (let ty = cy * 2; ty < cy * 2 + 2 && ty < MAP_H; ty++)
    for (let tx = cx * 2; tx < cx * 2 + 2 && tx < MAP_W; tx++)
      if (isRock(tx, ty)) tiles.push({ tx, ty, s: rockSprite(tx, ty, dim) });
  if (!tiles.length) return null;
  tiles.sort((a, b) => (a.tx + a.ty) - (b.tx + b.ty));
  const left = Math.min(...tiles.map(t => t.s.left));
  const top = Math.min(...tiles.map(t => t.s.top));
  const w = Math.max(...tiles.map(t => t.s.left + t.s.w)) - left;
  const h = Math.max(...tiles.map(t => t.s.top + t.s.h)) - top;
  const canvas = canvasOf(Math.ceil(w * ROCK_SCALE), Math.ceil(h * ROCK_SCALE)), c = canvas.getContext('2d');
  c.setTransform(ROCK_SCALE, 0, 0, ROCK_SCALE, -left * ROCK_SCALE, -top * ROCK_SCALE);
  for (const { s } of tiles) c.drawImage(s.canvas, s.left, s.top, s.w, s.h);
  chunk = { canvas, left, top, w: canvas.width / ROCK_SCALE, h: canvas.height / ROCK_SCALE };
  rockChunks.set(key, chunk);
  return chunk;
}

function drawRockChunk(cx, cy, dim) {
  const s = rockChunkSprite(cx, cy, dim);
  if (s) ctx.drawImage(s.canvas, s.left, s.top, s.w, s.h);
}

// ---- Plants ----------------------------------------------------------------

const TREE_SPRITES = [
  ...[1, 2, 3].map(seed => ({ kind: 'snag', w: 14, h: 18 + seed * 3, seed })),
  ...[4, 5, 6].map(seed => ({ kind: 'dead', w: 22, h: 30 - (seed - 4) * 2, seed })),
  ...[7, 8, 9].map(seed => ({ kind: 'pine', w: 18, h: 24 + (seed - 7) * 3, seed })),
  ...[10, 11, 12].map(seed => ({ kind: 'brush', w: 17, h: 11 + (seed - 10), seed })),
];

// Painters: `put(x, y, hex)` sets one pixel; the plant stands on the bottom row.
const PLANT_PAINTERS = {
  // Burnt trunk, snapped off, with stubs of branches.
  snag({ w, h }, put, rand, line) {
    const foot = w >> 1, lean = (rand() - 0.5) * 3, top = 2 + Math.floor(rand() * 3), mid = (h + top) / 2;
    line(foot, h - 1, foot + lean / 2, mid, '#2a231e', 5);
    line(foot + lean / 2, mid, foot + lean, top, '#2a231e', 4);
    line(foot - 2, h - 2, foot - 2 + lean / 2, mid, '#5c4c3e', 1);
    line(foot - 2 + lean / 2, mid, foot - 1 + lean, top + 1, '#54463a', 1);
    line(foot + 2, h - 2, foot + 1 + lean, top + 1, '#1a1512', 1);
    for (let i = 0; i < 3; i++) {
      const y = top + 2 + rand() * (h - 10), side = rand() < 0.5 ? -1 : 1, x = foot + lean * (h - y) / h;
      line(x, y, x + side * (3 + rand() * 4), y - 1 - rand() * 3, '#342b24', 2);
    }
    for (let i = -2; i <= 2; i++) if (rand() < 0.6) line(foot + lean + i * 0.6, top + 1, foot + lean + i, top - rand() * 2, '#1c1815', 1);
    line(foot - 4, h - 1, foot + 4, h - 1, '#2a231e', 1);
  },
  // Bare, bleached branches.
  dead({ w, h }, put, rand, line) {
    const branch = (x, y, angle, length, width) => {
      const x2 = x + Math.cos(angle) * length, y2 = y - Math.sin(angle) * length;
      line(x, y, x2, y2, width > 1 ? '#5d4e3b' : '#948168', Math.max(1, width));
      if (width > 2) line(x - 1, y, x2 - 1, y2, '#948168', 1);
      if (length < 3.5) return;
      branch(x2, y2, angle + 0.45 + rand() * 0.5, length * (0.55 + rand() * 0.2), width - 1);
      branch(x2, y2, angle - 0.45 - rand() * 0.5, length * (0.55 + rand() * 0.2), width - 1);
    };
    branch(w >> 1, h - 1, PI / 2 + (rand() - 0.5) * 0.25, h * 0.42, 4);
  },
  // Ragged, dust-dulled pine: tiers of needles with gaps, lit from the left.
  pine({ w, h }, put, rand, line) {
    const foot = w >> 1;
    line(foot, h - 1, foot, 4, '#3b2e22', 2);
    for (let y = 1; y < h - 5; y++) {
      const tier = (y % 6) / 6, half = 1 + (y / h) * (w / 2 - 2) * (0.55 + tier * 0.6);
      for (let x = Math.round(foot - half - rand()); x <= Math.round(foot + half + rand()); x++) {
        if (rand() < 0.12) continue;
        const side = (x - foot) / (half + 1);
        put(x, y, pick(side < -0.25 ? ['#6a6844', '#59593a'] : side > 0.35 ? ['#2f3124', '#383a29'] : ['#46482f', '#515236', '#3d3f2b'], rand()));
      }
    }
  },
  // Dry shrub: a fan of twigs with a few leaf flecks.
  brush({ w, h }, put, rand, line) {
    const foot = w >> 1;
    for (let y = 1; y < h - 1; y++) for (let x = 0; x < w; x++) {
      const dx = (x - foot) / (w / 2), dy = (y - h + 2) / (h - 2);
      if (dx * dx + dy * dy < 0.85 && rand() < 0.5) put(x, y, pick(dx < -0.2 ? ['#857146', '#77693f'] : ['#6a5a38', '#564a30', '#4b3f2a'], rand()));
    }
    for (let i = 0; i < 16; i++) {
      const x = 1 + rand() * (w - 3), y = 1 + rand() * (h - 5) + Math.abs(x - foot) * 0.35;
      line(foot + (rand() - 0.5) * 4, h - 1, x, y, pick(['#4b3f2a', '#6a5a38', '#857146'], rand()), 1);
      put(Math.round(x), Math.round(y), '#a5905c');
      if (rand() < 0.5) put(Math.round(x) + 1, Math.round(y), '#77693f');
    }
  },
};

// RGBA pixels of sprite variant `n`.
function treePixels(n) {
  const sprite = TREE_SPRITES[n], { w, h } = sprite, data = new Uint8ClampedArray(w * h * 4);
  const put = (x, y, hex) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4, [r, g, b] = rgbOf(hex);
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  };
  const line = (x1, y1, x2, y2, hex, width) => {
    const steps = Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))) || 1;
    for (let s = 0; s <= steps; s++)
      for (let k = 0; k < Math.max(1, width); k++)
        put(Math.round(x1 + (x2 - x1) * s / steps) + k - (width >> 1), Math.round(y1 + (y2 - y1) * s / steps), hex);
  };
  PLANT_PAINTERS[sprite.kind](sprite, put, seededRandom(sprite.seed * 977), line);
  return { w, h, data };
}

const treeCanvases = new Map(), plainTrees = treeCanvases;
// Variant `n` doubled with hard pixels (drawn smoothed, it keeps an in-between look),
// optionally mirrored or dimmed for the fog.
function treeCanvas(n, flip, dim, treeCanvases = fieldTreeCache() ?? plainTrees) {
  const key = n * 4 + (flip ? 2 : 0) + (dim ? 1 : 0);
  if (!treeCanvases.has(key)) {
    const { w, h, data } = treePixels(n), canvas = canvasOf(w * 2, h * 2), c = canvas.getContext('2d');
    const img = c.createImageData(w * 2, h * 2);
    for (let y = 0; y < h * 2; y++) for (let x = 0; x < w * 2; x++) {
      const from = ((y >> 1) * w + (flip ? w - 1 - (x >> 1) : x >> 1)) * 4, to = (y * w * 2 + x) * 4;
      for (let k = 0; k < 3; k++) img.data[to + k] = data[from + k] * (dim ? 0.47 : 1);
      img.data[to + 3] = data[from + 3];
    }
    c.putImageData(img, 0, 0);
    muteTone(canvas);
    treeCanvases.set(key, canvas);
  }
  return treeCanvases.get(key);
}

function drawTree(tree, dim) {
  const [x, y] = toScreen(tree.x, tree.y), { w, h } = TREE_SPRITES[tree.sprite];
  const image = treeCanvas(tree.sprite, tree.flip, dim), left = -w * tree.size / 2, top = -(h - 1) * tree.size;
  if (!tree.fall) { ctx.drawImage(image, x + left, y + top, w * tree.size, h * tree.size); return; }
  ctx.save();
  ctx.translate(x, y);
  if (TREE_SPRITES[tree.sprite].kind === 'brush') { // trampled: splays out and flattens
    ctx.scale(1 + 0.35 * tree.fall, 1 - 0.6 * tree.fall);
  } else { // tips over away from whatever hit it, speeding up as it goes
    ctx.rotate(tree.dir * tree.fall * tree.fall * 1.45);
  }
  ctx.drawImage(image, left, top, w * tree.size, h * tree.size);
  ctx.restore();
}

// Bake every plant before the battle: the first one drawn mid-fight froze the picture for ~50 ms.
on('missionStart', () => {
  for (let n = 0; n < TREE_SPRITES.length; n++) for (const flip of [false, true]) for (const dim of [false, true]) treeCanvas(n, flip, dim);
});

const FALL_SECONDS = 0.9;

// Walkers knock down the plants they touch, away from themselves. Cosmetic: the ground under
// scrub stays slow, and nothing here draws from the battle's random().
function knockTrees() {
  for (const u of units) {
    const stats = statsOf(u);
    if (u.hp <= 0 || !stats.speed) continue;
    const reach = stats.size + 3;
    for (const tree of trees) {
      if (tree.hit || Math.abs(tree.x - u.x) > reach || Math.abs(tree.y - u.y) > reach) continue;
      const dx = tree.x - u.x, dy = tree.y - u.y;
      if (Math.hypot(dx, dy) > reach) continue;
      const lean = dx - dy || (u.vx ?? 0) - (u.vy ?? 0) || 1; // screen x of the push, iso.js
      tree.hit = true;
      tree.dir = Math.sign(lean);
    }
  }
}

function updateTrees(dt) {
  for (const tree of trees) if (tree.hit && tree.fall < 1) tree.fall = Math.min(1, tree.fall + dt / FALL_SECONDS);
}

// Chance of each kind by stand: burnt out, mixed, or still needled.
const STANDS = [
  { snag: 0.5, dead: 0.3, brush: 0.2 },
  { snag: 0.2, dead: 0.25, pine: 0.3, brush: 0.25 },
  { pine: 0.65, dead: 0.1, brush: 0.25 },
];

// Every scrub tile grows something (it marks slow ground): thick inside a stand, mostly
// brush at its edges.
function placeTrees(seed) {
  const rand = seededRandom(seed + 7);
  const open = (tx, ty) => inBounds(tx, ty) && terrain[tileIndex(tx, ty)] !== TERRAIN.SCRUB;
  trees = [];
  const thin = fieldLook && terrain.filter(t => t === TERRAIN.SCRUB).length > 600; // big forests grow sparser
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    if (terrain[tileIndex(tx, ty)] !== TERRAIN.SCRUB) continue;
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => open(tx + dx, ty + dy));
    const stand = wrapFbm(tx / MAP_W, ty / MAP_W, 7, 2, seed + 9);
    const mix = fieldLook ? fieldLook.plants : STANDS[stand < 0.45 ? 0 : stand < 0.55 ? 1 : 2];
    const count = edge ? 1 + (rand() < 0.3) : fieldLook ? 1 + Math.floor(rand() * (thin ? 1.1 : 1.8)) : 2 + Math.floor(rand() * 2.4);
    for (let i = 0; i < count; i++) {
      let roll = rand(), kind = 'brush';
      if (!(edge && rand() < 0.45 && (!fieldLook || mix.brush)))
        for (const [name, share] of Object.entries(mix)) if ((roll -= share) < 0) { kind = name; break; }
      const variants = TREE_SPRITES.map((s, n) => [s, n]).filter(([s]) => s.kind === kind);
      trees.push({
        x: tx * TILE + 3 + rand() * 26, y: ty * TILE + 3 + rand() * 26,
        sprite: pick(variants, rand())[1], size: (edge ? 0.75 : 0.9) + rand() * 0.2, flip: rand() < 0.5,
        fall: 0, hit: false, dir: 1,
      });
    }
  }
}

function paintTreeShadows(g) {
  g.fillStyle = '#00000040';
  for (const tree of trees) {
    const r = TREE_SPRITES[tree.sprite].w * tree.size * 0.3;
    g.beginPath(); g.ellipse(tree.x + 4, tree.y + 4, r, r * 0.7, PI / 4, 0, 7); g.fill();
  }
}

function buildScenery(seed) {
  buildMassif(seed);
  fieldFlatten();
  placeTrees(seed);
}
