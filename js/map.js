// Terrain: generation, walkability and pathfinding. The painted ground is ground.js.

let terrain;          // Uint8Array of TERRAIN values, MAP_W × MAP_H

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
function valueNoise(cell, rand = random) {
  const gw = Math.ceil(MAP_W / cell) + 2, gh = Math.ceil(MAP_H / cell) + 2;
  const grid = Array.from({ length: gw * gh }, () => rand());
  const smooth = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const gx = x / cell, gy = y / cell, ix = gx | 0, iy = gy | 0;
    const u = smooth(gx - ix), v = smooth(gy - iy);
    const a = grid[iy * gw + ix], b = grid[iy * gw + ix + 1];
    const c = grid[(iy + 1) * gw + ix], d = grid[(iy + 1) * gw + ix + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

// Builds the terrain for a mission's map definition (see missions.js).
// The seed is fixed per mission, so its map always comes out the same.
// Generated maps may add `biome` thresholds and `carve` strokes [kind, ax, ay, bx, by, r].
// `mirror` turns the top half round onto the bottom one, so both corners get the same ground.
function generateMap({ seed, roads, clearings, biome = {}, carve = [], rocks = [], mirror = false, landform }) {
  if (landform) return loadLandform(seed, landform); // generated contracts: fieldcraft.js
  clearLandform();
  const { rock = 0.66, water = 0.3, scrub = 0.68 } = biome;
  seedRandom(seed);
  // Mirrored noise fades into its own reflection toward the middle, or a seam would show there.
  const shaped = f => !mirror ? f : (x, y) => { const k = clamp((y - 14) / 19, 0, 0.5); return f(x, y) * (1 - k) + f(MAP_W - 1 - x, MAP_H - 1 - y) * k; };
  const elevation = shaped(valueNoise(6)), detail = shaped(valueNoise(3)), vegetation = shaped(valueNoise(5));
  terrain = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const e = elevation(x, y) * 0.75 + detail(x, y) * 0.25;
      terrain[tileIndex(x, y)] =
        e > rock ? TERRAIN.ROCK :
        e < water ? TERRAIN.WATER :
        vegetation(x, y) > scrub ? TERRAIN.SCRUB :
        TERRAIN.GROUND;
    }
  }

  for (const [kind, ax, ay, bx, by, r] of carve) {
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1, pad = Math.ceil(r * 1.4);
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - pad)); y <= Math.min(MAP_H - 1, Math.max(ay, by) + pad); y++)
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - pad)); x <= Math.min(MAP_W - 1, Math.max(ax, bx) + pad); x++) {
        const t = clamp(((x - ax) * dx + (y - ay) * dy) / len2, 0, 1);
        if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= r * (0.7 + detail(x, y) * 0.6)) terrain[tileIndex(x, y)] = TERRAIN[kind];
      }
  }

  const fillCircle = (cx, cy, r, value) => {
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++)
        if (inBounds(x, y) && (x - cx) ** 2 + (y - cy) ** 2 <= r * r + 1) terrain[tileIndex(x, y)] = value;
  };
  // Wiggly roads guarantee the places they join are connected.
  for (const [ax, ay, bx, by] of roads) {
    for (let i = 0; i <= 200; i++) {
      const t = i / 200, wiggle = Math.sin(t * PI * 3) * 3;
      fillCircle(Math.round(ax + (bx - ax) * t + wiggle), Math.round(ay + (by - ay) * t - wiggle), 1, TERRAIN.ROAD);
    }
  }
  for (const [x, y, r] of clearings) fillCircle(x, y, r, TERRAIN.GROUND);
  for (const [x, y, r] of rocks) fillCircle(x, y, r, TERRAIN.ROCK);
  if (mirror) for (let i = 0; i < terrain.length / 2; i++) terrain[terrain.length - 1 - i] = terrain[i];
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

// Points a mover's centre cannot reach because a standing structure's body is in the way.
// Structures never move, so a unit sent through a gap narrower than itself would push
// against them forever: routes pay a detour cost to pass these points. A cost, not a
// wall, so a unit can still close in on a structure it attacks. Sampled on a half-tile
// lattice so diagonal steps between two structures are judged where they really pass.
const MOVER_CLEARANCE = Math.max(...Object.values(UNIT_TYPES).filter(t => t.kind !== 'structure').map(t => t.size));
const STRUCTURE_DETOUR = 6; // extra tiles of walking a route accepts to avoid one
const LATTICE_W = MAP_W * 2 + 1;
const structureLattice = new Uint8Array(LATTICE_W * (MAP_H * 2 + 1));
let standingStructures = [], structureKey = '';
const structureReach = s => statsOf(s).size + MOVER_CLEARANCE;
function updateStructureTiles() {
  standingStructures = duel ? duelObstacles() : units.filter(u => u.hp > 0 && statsOf(u).kind === 'structure');
  const key = standingStructures.map(u => `${u.x},${u.y}`).join(';');
  if (key === structureKey) return;
  structureKey = key;
  structureLattice.fill(0);
  const half = TILE / 2;
  for (const s of standingStructures) {
    const reach = structureReach(s);
    for (let ly = Math.max(0, Math.ceil((s.y - reach) / half)); ly <= Math.min(MAP_H * 2, Math.floor((s.y + reach) / half)); ly++)
      for (let lx = Math.max(0, Math.ceil((s.x - reach) / half)); lx <= Math.min(MAP_W * 2, Math.floor((s.x + reach) / half)); lx++)
        if (Math.hypot(lx * half - s.x, ly * half - s.y) < reach) structureLattice[ly * LATTICE_W + lx] = 1;
  }
}
// The step from tile (ax, ay) to neighbour (bx, by) passes a structure: at its midpoint or where it lands.
const stepNearStructure = (ax, ay, bx, by) =>
  structureLattice[(ay + by + 1) * LATTICE_W + ax + bx + 1] || structureLattice[(2 * by + 1) * LATTICE_W + 2 * bx + 1];
// Segment a→b keeps a mover clear of every standing structure except those whose reach covers an end.
function clearOfStructures(a, b) {
  updateStructureTiles();
  const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy || 1;
  return standingStructures.every(s => {
    const reach = structureReach(s);
    if (Math.hypot(a[0] - s.x, a[1] - s.y) < reach || Math.hypot(b[0] - s.x, b[1] - s.y) < reach) return true;
    const t = clamp(((s.x - a[0]) * dx + (s.y - a[1]) * dy) / len2, 0, 1);
    return Math.hypot(a[0] + t * dx - s.x, a[1] + t * dy - s.y) >= reach;
  });
}

// True if a unit can walk straight from a to b: every tile the line touches is walkable.
// Exact grid traversal; sampling points along the line misses clipped corners, and a
// player mech that meets one drops its route.
function hasClearPath(a, b, open = isWalkable) {
  let tx = Math.floor(a[0] / TILE), ty = Math.floor(a[1] / TILE);
  const endX = Math.floor(b[0] / TILE), endY = Math.floor(b[1] / TILE);
  const dx = b[0] - a[0], dy = b[1] - a[1], stepX = Math.sign(dx), stepY = Math.sign(dy);
  const deltaX = stepX ? TILE / Math.abs(dx) : Infinity, deltaY = stepY ? TILE / Math.abs(dy) : Infinity;
  let nextX = stepX > 0 ? ((tx + 1) * TILE - a[0]) / dx : stepX < 0 ? (tx * TILE - a[0]) / dx : Infinity;
  let nextY = stepY > 0 ? ((ty + 1) * TILE - a[1]) / dy : stepY < 0 ? (ty * TILE - a[1]) / dy : Infinity;
  if (!open(tx, ty)) return false;
  for (let n = Math.abs(endX - tx) + Math.abs(endY - ty); n > 0 && (tx !== endX || ty !== endY); n--) {
    if (Math.abs(nextX - nextY) < 1e-9) { // exactly through a corner: both side tiles must be open
      if (!open(tx + stepX, ty) || !open(tx, ty + stepY)) return false;
      tx += stepX; ty += stepY; nextX += deltaX; nextY += deltaY; n--;
    } else if (nextX < nextY) { tx += stepX; nextX += deltaX; }
    else { ty += stepY; nextY += deltaY; }
    if (!open(tx, ty)) return false;
  }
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
  updateStructureTiles();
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
        const step = (dx && dy ? 1.414 : 1) * (terrain[next] === TERRAIN.SCRUB ? SCRUB_PATH_COST : 1) * (fieldZone ? fieldCost(next) : 1) +
          (next !== end && stepNearStructure(cx, cy, nx, ny) ? STRUCTURE_DETOUR : 0);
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
    while (j > i && !(hasClearPath(from, tiles[j]) && clearOfStructures(from, tiles[j]))) j--;
    waypoints.push(tiles[j]);
    from = tiles[j];
    i = j + 1;
  }
  return waypoints;
}
