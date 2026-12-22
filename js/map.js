// Terrain: generation, the painted ground texture, walkability and pathfinding.

let terrain;          // Uint8Array of TERRAIN values, MAP_W × MAP_H
let groundCanvas;     // top-down painted ground, drawn through the isometric transform
let trees = [];       // {x, y, radius}, drawn upright on top of the ground

const tileIndex = (tx, ty) => ty * MAP_W + tx;
const inBounds = (tx, ty) => tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H;
const isWalkable = (tx, ty) => inBounds(tx, ty) && WALKABLE.includes(terrain[tileIndex(tx, ty)]);
const isWalkableAt = (x, y) => isWalkable(Math.floor(x / TILE), Math.floor(y / TILE));
const isRock = (tx, ty) => inBounds(tx, ty) && terrain[tileIndex(tx, ty)] === TERRAIN.ROCK;

// Tile index under a world-space object, clamped to the map.
const tileIndexOf = o => tileIndex(
  clamp(Math.floor(o.x / TILE), 0, MAP_W - 1),
  clamp(Math.floor(o.y / TILE), 0, MAP_H - 1),
);

// Smooth value noise on a grid of `cell`-tile squares; returns f(tx, ty) in 0..1.
function valueNoise(cell) {
  const gw = Math.ceil(MAP_W / cell) + 2, gh = Math.ceil(MAP_H / cell) + 2;
  const grid = Array.from({ length: gw * gh }, random);
  const smooth = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const gx = x / cell, gy = y / cell, ix = gx | 0, iy = gy | 0;
    const u = smooth(gx - ix), v = smooth(gy - iy);
    const a = grid[iy * gw + ix], b = grid[iy * gw + ix + 1];
    const c = grid[(iy + 1) * gw + ix], d = grid[(iy + 1) * gw + ix + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

// Fixed seed: every mission uses the same hand-checked map.
function generateMap() {
  seedRandom(90210);
  const elevation = valueNoise(6), detail = valueNoise(3), vegetation = valueNoise(5);
  terrain = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const e = elevation(x, y) * 0.75 + detail(x, y) * 0.25;
      terrain[tileIndex(x, y)] =
        e > 0.66 ? TERRAIN.ROCK :
        e < 0.3 ? TERRAIN.WATER :
        vegetation(x, y) > 0.68 ? TERRAIN.SCRUB :
        TERRAIN.GROUND;
    }
  }

  const fillCircle = (cx, cy, r, value) => {
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++)
        if (inBounds(x, y) && (x - cx) ** 2 + (y - cy) ** 2 <= r * r + 1) terrain[tileIndex(x, y)] = value;
  };
  // Wiggly roads guarantee the start and the enemy base are connected.
  const road = (ax, ay, bx, by) => {
    for (let i = 0; i <= 200; i++) {
      const t = i / 200, wiggle = Math.sin(t * PI * 3) * 3;
      fillCircle(Math.round(ax + (bx - ax) * t + wiggle), Math.round(ay + (by - ay) * t - wiggle), 1, TERRAIN.ROAD);
    }
  };
  road(6, MAP_H - 6, 30, 26);
  road(30, 26, MAP_W - 8, 7);
  road(6, MAP_H - 6, MAP_W - 14, MAP_H - 10);
  road(MAP_W - 14, MAP_H - 10, MAP_W - 8, 7);
  fillCircle(6, MAP_H - 6, 5, TERRAIN.GROUND);  // landing zone
  fillCircle(MAP_W - 8, 7, 6, TERRAIN.GROUND);  // enemy base
}

// Paints the ground once. Scorch marks are added to it later as units die.
function paintGround() {
  groundCanvas = document.createElement('canvas');
  groundCanvas.width = WORLD_W;
  groundCanvas.height = WORLD_H;
  const g = groundCanvas.getContext('2d'), tint = valueNoise(4);

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const v = tint(x, y);
      g.fillStyle = `hsl(${30 + v * 8},${34 + v * 10}%,${40 + v * 12}%)`;
      g.fillRect(x * TILE, y * TILE, TILE, TILE);
      for (let i = 0; i < 4; i++) { // pebbles and grit
        g.fillStyle = random() < 0.5 ? '#0000001c' : '#ffffff14';
        g.fillRect(x * TILE + random() * TILE, y * TILE + random() * TILE, 2 + random() * 3, 2);
      }
    }
  }

  const eachTile = (type, paint) => {
    for (let y = 0; y < MAP_H; y++)
      for (let x = 0; x < MAP_W; x++)
        if (terrain[tileIndex(x, y)] === type) paint(x * TILE, y * TILE);
  };
  eachTile(TERRAIN.ROAD, (x, y) => {
    g.fillStyle = '#c4a77a'; g.fillRect(x, y, TILE, TILE);
    g.fillStyle = '#00000014'; g.fillRect(x + 8, y, 3, TILE); g.fillRect(x + 21, y, 3, TILE); // wheel ruts
  });
  eachTile(TERRAIN.WATER, (x, y) => { g.fillStyle = '#2b5a6a'; g.fillRect(x - 1, y - 1, TILE + 2, TILE + 2); });
  eachTile(TERRAIN.WATER, (x, y) => {
    g.fillStyle = '#4f8a9a66';
    for (let i = 0; i < 2; i++) g.fillRect(x + random() * 24, y + random() * 28, 8, 2);
  });
  // Rocks are drawn as raised blocks later; here only their cast shadow and base.
  eachTile(TERRAIN.ROCK, (x, y) => { g.fillStyle = '#00000055'; g.fillRect(x + 6, y + 8, TILE, TILE); });
  eachTile(TERRAIN.ROCK, (x, y) => { g.fillStyle = '#6e5a48'; g.fillRect(x, y, TILE, TILE); });

  trees = [];
  eachTile(TERRAIN.SCRUB, (x, y) => {
    for (let i = 0; i < 3; i++) {
      const tree = { x: x + 6 + random() * 20, y: y + 6 + random() * 20, radius: 5 + random() * 5 };
      trees.push(tree);
      g.fillStyle = '#00000040';
      g.beginPath(); g.ellipse(tree.x + 8, tree.y + 8, tree.radius, tree.radius * 0.8, 0, 0, 7); g.fill();
    }
  });
}

// Closest walkable tile to (tx, ty), searching outward in square rings.
function nearestWalkable(tx, ty) {
  for (let r = 0; r < 10; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && isWalkable(tx + dx, ty + dy)) return [tx + dx, ty + dy];
  return null;
}

// World position at the centre of the nearest walkable tile.
function spawnPoint(tx, ty) {
  const [x, y] = nearestWalkable(tx, ty);
  return [(x + 0.5) * TILE, (y + 0.5) * TILE];
}

// True if a unit can walk straight from a to b (samples every 8 px).
function hasClearPath(a, b) {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8);
  for (let i = 1; i <= steps; i++)
    if (!isWalkableAt(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps)) return false;
  return true;
}

// A* over the tile grid with 8-way moves (no corner cutting), then shortcut
// waypoints that can see each other. Returns world-space waypoints, [] if unreachable.
function findPath(fromX, fromY, toX, toY) {
  const goal = nearestWalkable(Math.floor(toX / TILE), Math.floor(toY / TILE));
  if (!goal) return [];
  const N = MAP_W * MAP_H;
  const start = tileIndex(Math.floor(fromX / TILE), Math.floor(fromY / TILE));
  const end = tileIndex(goal[0], goal[1]);
  const cost = new Float32Array(N).fill(1e9);
  const score = new Float32Array(N).fill(1e9);
  const cameFrom = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const heuristic = i => {
    const dx = Math.abs(i % MAP_W - goal[0]), dy = Math.abs(Math.floor(i / MAP_W) - goal[1]);
    return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); // octile distance
  };

  cost[start] = 0;
  score[start] = heuristic(start);
  const open = [start];
  // ponytail: linear-scan open list, fine for a 64x48 grid; use a heap if the map grows
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (score[open[i]] < score[open[best]]) best = i;
    const current = open[best];
    open[best] = open[open.length - 1];
    open.pop();
    if (current === end) break;
    if (closed[current]) continue;
    closed[current] = 1;

    const cx = current % MAP_W, cy = Math.floor(current / MAP_W);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (!isWalkable(nx, ny)) continue;
        if (dx && dy && (!isWalkable(cx + dx, cy) || !isWalkable(cx, cy + dy))) continue;
        const next = tileIndex(nx, ny);
        if (closed[next]) continue;
        const step = (dx && dy ? 1.414 : 1) * (terrain[next] === TERRAIN.SCRUB ? SCRUB_PATH_COST : 1);
        const newCost = cost[current] + step;
        if (newCost < cost[next]) {
          cost[next] = newCost;
          score[next] = newCost + heuristic(next);
          cameFrom[next] = current;
          open.push(next);
        }
      }
    }
  }
  if (start !== end && cameFrom[end] < 0) return [];

  const tiles = [];
  for (let c = end; c !== start && c >= 0; c = cameFrom[c])
    tiles.push([(c % MAP_W + 0.5) * TILE, (Math.floor(c / MAP_W) + 0.5) * TILE]);
  tiles.reverse();
  // End exactly where clicked if that point is walkable and in the goal tile.
  if (isWalkableAt(toX, toY) && Math.floor(toX / TILE) === goal[0] && Math.floor(toY / TILE) === goal[1]) {
    if (tiles.length) tiles[tiles.length - 1] = [toX, toY];
    else tiles.push([toX, toY]);
  }

  const waypoints = [];
  let from = [fromX, fromY];
  for (let i = 0; i < tiles.length;) {
    let j = tiles.length - 1;
    while (j > i && !hasClearPath(from, tiles[j])) j--;
    waypoints.push(tiles[j]);
    from = tiles[j];
    i = j + 1;
  }
  return waypoints;
}
