// Fieldcraft: what a generated contract's biome does in battle, how its ground looks, and
// charted maps. Maps without `landform` (campaign, tour, old saves) leave all of this off.

// tint: [colour, strength] laid over the muted terrain; rock: strength on rock and plants.
// road, floor, water, patch: washes over roads, scrub, water and the rule's zone.
// soil: [hue, saturation, lightness] under the layers. layers: id → [strength ×, ground weight?].
// plants: share of each kind. water: colour wash over open water.
// rule: on = terrain kind or 'zone' or 'foot'; speed, hide (per channel), heat (units/s), cool (share/s).
const FIELDCRAFT = {
  dust: { tint: ['#b8864e', 0.2], rock: 0.1, soil: [34, 40, 44], road: ['#e6d6b4', 0.32], plants: { brush: 0.7, dead: 0.25, snag: 0.05 },
    layers: { cracks: [1.5, 1], gravel: [1.2, 0.7], ash: [0.2], scrub: [0.6, 0.05], craters: [0.6], oil: [0.3] },
    rule: { name: 'Hardpack roads', text: 'Mechs move 25% faster on roads', on: 'ROAD', speed: 1.25, cost: 0.8 } },
  crags: { tint: ['#6c7c88', 0.26], rock: 0.22, soil: [205, 8, 42], plants: { pine: 0.55, dead: 0.3, brush: 0.15 },
    layers: { rubble: [1.2, 0.8], gravel: [1.25, 1], cracks: [0.8, 0.5], scrub: [0.8, 0.08], ruts: [0.5, 0.05], craters: [0.5] },
    rule: { name: 'Cliff shadow', text: 'Units beside rock are harder to spot', on: 'foot', hide: { visual: 0.7, radar: 0.55 } } },
  marsh: { tint: ['#6f6c40', 0.28], rock: 0.12, soil: [50, 26, 36], plants: { dead: 0.5, brush: 0.35, snag: 0.15 },
    layers: { ruts: [1.2, 0.9], oil: [1.4, 0.6], scrub: [1, 0.6], cracks: [0], gravel: [0.4, 0.15], craters: [0.8] },
    water: ['#4d5a2c', 0.35], patch: ['#4f6a66', 0.5, '#a8bcae'],
    rule: { name: 'Shallows', text: 'Flooded ground can be waded, slowly', on: 'zone', speed: 0.65, cost: 1.5 } },
  woods: { tint: ['#6a8a48', 0.24], rock: 0.14, soil: [75, 24, 42], floor: ['#26301c', 0.4], plants: { pine: 0.8, brush: 0.15, dead: 0.05 },
    layers: { scrub: [1.05, 0.7], cracks: [0.1], gravel: [0.4, 0.1], ash: [0.3], craters: [0.3], casings: [0.3], oil: [0.3] },
    rule: { name: 'Deep cover', text: 'Forest hides units far better than scrub', on: 'SCRUB', hide: { visual: 0.6, thermal: 0.7, radar: 0.7 } } },
  foundry: { tint: ['#4a3c3c', 0.34], rock: 0.16, soil: [15, 12, 34], plants: { snag: 0.8, dead: 0.2 },
    layers: { ash: [2.2, 1], oil: [1.8, 0.8], casings: [1.25, 0.8], craters: [1.6, 1], scrub: [0.5, 0], cracks: [0.5] },
    water: ['#3a3036', 0.4], patch: ['#2a1d1a', 0.7, '#b85a30'],
    rule: { name: 'Hot slag', text: 'Standing on slag beds heats mechs up', on: 'zone', heat: 3, cost: 2.5 } },
  coast: { tint: ['#a39a80', 0.18], rock: 0.1, soil: [42, 22, 44], plants: { brush: 0.6, pine: 0.25, dead: 0.15 },
    layers: { cracks: [0.3], gravel: [1, 0.6], ash: [0.2], craters: [0.4], ruts: [0.8, 0.3], scrub: [1, 0.45], casings: [0.4] },
    water: ['#2f6f9a', 0.3], patch: ['#c8bb9a', 0.5, '#e8dfc6'],
    rule: { name: 'Sea breeze', text: 'Mechs on the shore shed heat faster', on: 'zone', cool: 0.12 } },
};

let fieldLook = null;   // FIELDCRAFT row of the loaded map
let fieldBiome = '';
let fieldZone = null;   // per tile: 1 where the biome's rule acts
let fieldWall = null;   // per tile: 1 on built walls
let fieldChart = null;  // charted map: intel tiles already seen
const fieldTrees = {};    // biome → its own tree sprite cache

function loadLandform(seed, land) {
  seedRandom(seed);
  const { t, zone, wall } = LANDFORM.unpack(land.tiles);
  terrain = t;
  fieldLook = FIELDCRAFT[land.biome] || null;
  fieldWall = wall;
  fieldChart = land.charted ? new Set() : null;
  fieldZone = null;
  if (!fieldLook) return;
  fieldBiome = land.biome;
  const on = fieldLook.rule.on;
  fieldZone = zone;
  if (on !== 'zone') for (let i = 0; i < t.length; i++) {
    const x = i % MAP_W, y = (i / MAP_W) | 0;
    if (on === 'foot') zone[i] = WALKABLE.includes(t[i]) && [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dy]) => isRock(x + dx, y + dy)) ? 1 : 0;
    else zone[i] = t[i] === TERRAIN[on] ? 1 : 0;
  }
}

// Called for maps on the old path.
function clearLandform() { fieldLook = fieldZone = fieldWall = fieldChart = null; }

const fieldRule = u => fieldZone && fieldZone[tileIndexOf(u)] ? fieldLook.rule : null;
const fieldSpeed = (u, slow) => slow * (fieldRule(u)?.speed ?? 1);
const fieldHide = (u, channel) => fieldRule(u)?.hide?.[channel] ?? 1;
const fieldCost = i => fieldZone[i] ? fieldLook.rule.cost ?? 1 : 1;

function updateFieldcraft(dt) {
  if (fieldChart) for (const o of objectives) for (const s of o.intel || []) { const i = tileIndex(s[0], s[1]); if (visible[i]) fieldChart.add(i); }
  const rule = fieldZone && fieldLook.rule;
  if (!rule || !(rule.heat || rule.cool)) return;
  for (const u of units) {
    if (u.hp <= 0 || !u.body || u.jump || !fieldZone[tileIndexOf(u)]) continue;
    for (const kind of ['part', 'module']) {
      const nodes = nodesOf(u, kind);
      for (const id in nodes) {
        const n = nodes[id];
        if (rule.cool) n.heat -= n.heat * Math.min(1, rule.cool * dt);
        // Slag warms toward a ceiling under the hold point; it never cooks a mech alone.
        else if (n.heat < FIELD_SLAG_CAP) n.heat = Math.min(FIELD_SLAG_CAP, n.heat + rule.heat * dt);
      }
    }
  }
}
const FIELD_SLAG_CAP = 45;

// On a charted map every tile is explored, so intel marks stay until the spot is in sight.
const fieldUnseen = i => fieldChart ? !fieldChart.has(i) && !visible[i] : !explored[i];

on('missionStart', () => {
  if (!fieldChart) return;
  explored.fill(1);
  updateFog();
});

// ---- Look ----------------------------------------------------------------------------

function fieldLayers() {
  if (!fieldLook) return GROUND_LAYERS;
  return GROUND_LAYERS.map(l => {
    const w = fieldLook.layers[l.id];
    if (!w) return l;
    return { ...l, strength: Math.min(1, l.strength * w[0]), on: w[1] === undefined ? l.on : { ...l.on, ground: w[1] } };
  }).filter(l => l.strength > 0);
}
const fieldSoil = v => { const [h, s, l] = fieldLook.soil; return `hsl(${h + v * 8},${s + v * 8}%,${l + v * 10}%)`; };

// Laid over terrain art inside muteTone, after the muting.
function fieldTint(g, canvas) {
  if (!fieldLook) return;
  const [color, strength] = fieldLook.tint;
  g.globalCompositeOperation = 'source-atop';
  g.globalAlpha = canvas === groundCanvas ? strength : fieldLook.rock;
  g.fillStyle = color;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.globalAlpha = 1;
}
const fieldTreeCache = () => fieldLook ? (fieldTrees[fieldBiome] ??= new Map()) : null;

// Built walls stand flat-topped and square.
function fieldFlatten() {
  if (!fieldWall) return;
  for (let j = 0; j < MESH_H; j++) for (let i = 0; i < MESH_W; i++) {
    const v = massifVertex(i, j);
    if (!v) continue;
    const rock = tilesAt(i, j).filter(([x, y]) => isRock(x, y));
    if (!rock.every(([x, y]) => fieldWall[tileIndex(x, y)])) continue;
    v[0] = i * MESH + (v[0] - i * MESH) * 0.3;
    v[1] = j * MESH + (v[1] - j * MESH) * 0.3;
    v[2] = ROCK_HEIGHT + 4;
  }
}

// One pixel per tile, smoothed over the ground.
function fieldWash(g, pick, color, alpha) {
  const c = canvasOf(MAP_W, MAP_H), cx = c.getContext('2d'), img = cx.createImageData(MAP_W, MAP_H), [r, gr, b] = rgbOf(color);
  let any = false;
  for (let i = 0; i < MAP_W * MAP_H; i++) {
    img.data[i * 4] = r; img.data[i * 4 + 1] = gr; img.data[i * 4 + 2] = b;
    if (pick(i)) { img.data[i * 4 + 3] = 255; any = true; }
  }
  if (!any) return false;
  cx.putImageData(img, 0, 0);
  g.save();
  g.imageSmoothingEnabled = true;
  g.globalAlpha = alpha;
  g.drawImage(c, 0, 0, MAP_W, MAP_H, 0, 0, WORLD_W, WORLD_H);
  g.restore();
  return true;
}

// After muting and water: the biome's patches, its water colour, and bridge decks.
function fieldPaint(g, seed) {
  if (!fieldLook) return;
  const { patch, water, road, floor } = fieldLook;
  if (road) fieldWash(g, i => terrain[i] === TERRAIN.ROAD, road[0], road[1]);
  if (floor) fieldWash(g, i => terrain[i] === TERRAIN.SCRUB, floor[0], floor[1]);
  if (water) fieldWash(g, i => terrain[i] === TERRAIN.WATER, water[0], water[1]);
  g.save();
  if (patch && fieldWash(g, i => fieldZone[i], patch[0], patch[1])) {
    const hot = !!fieldLook.rule.heat;
    g.strokeStyle = patch[2]; g.lineWidth = hot ? 1.6 : 2; g.globalAlpha = hot ? 0.55 : 0.35;
    g.beginPath();
    for (let i = 0; i < fieldZone.length; i++) {
      if (!fieldZone[i]) continue;
      const x = (i % MAP_W) * TILE, y = ((i / MAP_W) | 0) * TILE;
      for (let k = 0; k < 2; k++) {
        const r = n => hash3(i, k * 7 + n, seed);
        if (r(0) < 0.3) continue;
        let px = x + r(1) * TILE, py = y + r(2) * TILE;
        const l = 4 + r(3) * 9;
        g.moveTo(px, py);
        if (!hot) { g.lineTo(px + l, py - l); continue; }
        let a = r(4) * 2 * PI;
        for (let s = 0; s < 3; s++) { a += (r(5 + s) - 0.5) * 1.8; px += Math.cos(a) * l * 0.6; py += Math.sin(a) * l * 0.6; g.lineTo(px, py); }
      }
    }
    g.stroke();
  }
  // Planks where a road runs over water.
  g.globalAlpha = 0.55; g.strokeStyle = '#3b3128'; g.lineWidth = 2;
  g.beginPath();
  // Water within three tiles that way, over road only.
  const wet = (x, y, dx, dy) => {
    for (let s = 1; s <= 3; s++) { if (isWater(x + dx * s, y + dy * s)) return true; if (!inBounds(x + dx * s, y + dy * s) || terrain[tileIndex(x + dx * s, y + dy * s)] !== TERRAIN.ROAD) return false; }
    return false;
  };
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (terrain[tileIndex(x, y)] !== TERRAIN.ROAD) continue;
    const across = wet(x, y, 0, 1) && wet(x, y, 0, -1), down = wet(x, y, 1, 0) && wet(x, y, -1, 0);
    if (!across && !down) continue;
    for (let k = 4; k < TILE; k += 8) {
      if (across) { g.moveTo(x * TILE + k, y * TILE); g.lineTo(x * TILE + k, y * TILE + TILE); }
      else { g.moveTo(x * TILE, y * TILE + k); g.lineTo(x * TILE + TILE, y * TILE + k); }
    }
  }
  g.stroke();
  g.restore();
}
