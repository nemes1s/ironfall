// Drawing the world and the minimap.

const minimap = document.getElementById('minimap');
const minimapCtx = minimap.getContext('2d');
const MINIMAP_SCALE = minimap.width / (CAMERA_BOUNDS.right - CAMERA_BOUNDS.left);
const cardBar = document.getElementById('cards');
const statusPanel = document.getElementById('status');
const objectivePanel = document.getElementById('objective');
const overlay = document.getElementById('overlay');
const dialog = document.getElementById('dialog');

const TEAM_DOT = [PALETTE.key, PALETTE.alert, PALETTE.signal]; // minimap and unit mark colour per team
const reachSpots = () => objectives.flatMap(objectiveSpots);
// Where the briefing put an objective's targets, until that ground has been seen.
const intelSpots = () => objectives.filter(o => o.intel && objectiveLive(o)).flatMap(o => o.intel.map(tileSpot))
  .filter(s => fieldUnseen(tileIndexOf(s)));
const ROCK_HEIGHT = 26;
function fillRoundRect(x, y, w, h, r = 2) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function drawCrate(crate) {
  for (let z = 0; z < 8; z += 1.5) drawOnGround(crate.x, crate.y, z, () => { ctx.fillStyle = '#8f8a76'; fillRoundRect(-7, -7, 14, 14); });
  drawOnGround(crate.x, crate.y, 8, () => {
    ctx.fillStyle = '#e8e2cc'; fillRoundRect(-7, -7, 14, 14);
    ctx.fillStyle = '#3cbf5a'; ctx.fillRect(-1.5, -5, 3, 10); ctx.fillRect(-5, -1.5, 10, 3);
  });
}

// Terrain texture, selection marks, order pings and fog, all flat on the ground.
function drawGroundLayer() {
  ctx.save();
  applyGroundTransform(ctx);
  ctx.drawImage(groundCanvas, 0, 0);
  drawWaterGlints();
  drawGrid(ctx, 5, 'rgba(196, 212, 255, 0.13)', 1);
  for (const u of units) if (selected.has(u.id)) drawSelectionRing(u.x, u.y, statsOf(u).size * 1.3);
  ctx.lineWidth = 2;
  ctx.strokeStyle = PALETTE.signal; // objective markers pulse on the ground
  for (const spot of reachSpots()) {
    ctx.globalAlpha = 0.5 + Math.sin(missionTime * 4) * 0.3;
    ctx.beginPath(); ctx.arc(spot.x, spot.y, TILE * 1.5, 0, 7); ctx.stroke();
  }
  for (const p of pings) {
    ctx.globalAlpha = p.life / 0.6;
    ctx.strokeStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 6 + (0.6 - p.life) * 30, 0, 7); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true; // blurs the one-pixel-per-tile fog into soft edges
  ctx.drawImage(fogCanvas, 0, 0, MAP_W, MAP_H, 0, 0, WORLD_W, WORLD_H);
  drawZoneMarks();
  drawPowerMarks();
  if (option('showRange')) drawRangeRings(); // over the fog: long guns outrange their own sight
  ctx.restore();
}

// Dashed circle at each selected mech's weapon range. Expects the ground transform.
function drawRangeRings() {
  if (compactView() && selected.size > 2) return; // more rings fill a phone's screen; two are a co-op player's own
  ctx.save();
  ctx.setLineDash([3, 9]); // dotted and quiet, so it isn't read as a targeting line
  ctx.lineWidth = 1.6;
  ctx.globalAlpha = 0.6;
  ctx.strokeStyle = PALETTE.key;
  for (const u of playerUnits()) {
    if (!selected.has(u.id)) continue;
    ctx.beginPath(); ctx.arc(u.x, u.y, mixedGuns(u) ? maxGunRange(u) : statsOf(u).range, 0, 2 * PI); ctx.stroke();
  }
  ctx.restore();
}

// Rocks, trees, crates and units, painted back to front by ground depth (x + y).
function drawUprightObjects(visibleUnits) {
  const [w, h] = viewSpan();
  const inView = (x, y) => {
    const [sx, sy] = toScreen(x, y);
    return sx > camera.x - 80 && sx < camera.x + w + 80 && sy > camera.y - 60 && sy < camera.y + h + 140;
  };
  const list = [];
  for (let cy = 0; cy < Math.ceil(MAP_H / 2); cy++)
    for (let cx = 0; cx < Math.ceil(MAP_W / 2); cx++) {
      const cells = [];
      for (let ty = cy * 2; ty < Math.min(MAP_H, cy * 2 + 2); ty++)
        for (let tx = cx * 2; tx < Math.min(MAP_W, cx * 2 + 2); tx++) {
          const i = tileIndex(tx, ty);
          if (terrain[i] === TERRAIN.ROCK && explored[i] && inView((tx + 0.5) * TILE, (ty + 0.5) * TILE))
            cells.push({ tx, ty, dim: !visible[i] });
        }
      if (!cells.length) continue;
      if (cells.length > 1 && cells.every(c => c.dim === cells[0].dim)) {
        const depth = Math.max(...cells.map(c => (c.tx + c.ty + 1) * TILE));
        list.push([depth, () => drawRockChunk(cx, cy, cells[0].dim)]);
      } else {
        for (const c of cells) list.push([(c.tx + c.ty + 1) * TILE, () => drawRock(c.tx, c.ty, c.dim)]);
      }
    }
  for (const tree of trees) {
    const i = tileIndexOf(tree);
    if (explored[i] && inView(tree.x, tree.y)) list.push([tree.x + tree.y, () => drawTree(tree, !visible[i])]);
  }
  for (const crate of crates) if (visible[tileIndexOf(crate)]) list.push([crate.x + crate.y, () => drawCrate(crate)]);
  for (const d of debris) { // settled wreckage is remembered under the fog, like terrain
    const i = tileIndexOf(d);
    if ((visible[i] || (d.settled && explored[i])) && inView(d.x, d.y)) list.push([d.x + d.y, () => drawDebris(d)]);
  }
  for (const u of visibleUnits) if (inView(u.x, u.y)) list.push([u.x + u.y, () => drawUnit(u)]);
  list.sort((a, b) => a[0] - b[0]);
  for (const [, draw] of list) draw();
}

function drawShots() {
  ctx.lineCap = 'round';
  for (const s of shots) {
    const t = shotProgress(s);
    const z = s.startZ + (s.endZ - s.startZ) * t + (s.weapon === 'mortar' ? Math.sin(t * PI) * 80 : 0);
    const [x, y] = toScreen(s.x, s.y);
    if (s.weapon === 'mortar') { // ground shadow, glowing shell high above
      ctx.fillStyle = '#0005';
      ctx.beginPath(); ctx.ellipse(x, y, 3, 1.5, 0, 0, 7); ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      stamp(sprite('glow', '#ff9a3c'), x, y - z, 9 * tune('fx.glow'));
      stamp(sprite('glow', '#fff4c0'), x, y - z, 3.5);
    } else { // tracer: a streak that thins and dims toward its tail
      const big = s.weapon === 'cannon';
      const dx = s.targetX - s.x, dy = s.targetY - s.y, d = Math.hypot(dx, dy) || 1, len = big ? 22 : 16;
      const along = k => toScreen(s.x - dx / d * len * k, s.y - dy / d * len * k, z);
      const color = s.team === PLAYER ? '#ffc65a' : '#ff7a4a', width = big ? 2.8 : 1.6;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = color;
      const flown = Math.hypot(s.x - s.muzzle[0], s.y - s.muzzle[1]);
      for (let round = 0; round < (big ? 1 : 3); round++) { // a machine gun's burst follows its first tracer
        const back = round * 26;
        if (back > flown) break;
        const at = k => (back ? along(k + back / len) : along(k));
        for (const [from, to, share, alpha] of [[1, 0.55, 0.5, 0.3], [0.55, 0.2, 0.8, 0.65], [0.25, 0, 1, 1]]) {
          ctx.globalAlpha = alpha;
          ctx.lineWidth = width * share;
          ctx.beginPath(); ctx.moveTo(...at(from)); ctx.lineTo(...at(to)); ctx.stroke();
        }
        const [hx, hy] = at(0);
        ctx.globalAlpha = Math.min(1, 0.7 * tune('fx.glow'));
        stamp(sprite('glow', color), hx, hy, big ? 7 : 4.5);
        ctx.globalAlpha = 1;
        stamp(sprite('glow', '#fffaf0'), hx, hy, big ? 2.6 : 1.7);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

// A red ring that closes as a lock builds, with ticks once it is complete: on enemies the
// lance is locking, and on own mechs that can tell they are being locked.
function drawLocks(visibleUnits) {
  ctx.strokeStyle = DOLL.lock;
  ctx.lineWidth = 2;
  for (const u of visibleUnits) {
    const p = u.team === PLAYER ? (threatened(u) ? lockProgress(u, ENEMY) : 0) : lockProgress(u, PLAYER);
    if (!p) continue;
    const [x, y] = toScreen(u.x, u.y), r = statsOf(u).size * 1.9;
    ctx.beginPath(); ctx.ellipse(x, y, r, r / 2, 0, -PI / 2, -PI / 2 + p * 2 * PI); ctx.stroke();
    if (p < 1) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 0.5], [0, -0.5]]) {
      ctx.beginPath(); ctx.moveTo(x + dx * r, y + dy * r); ctx.lineTo(x + dx * r * 1.35, y + dy * r * 1.35); ctx.stroke();
    }
  }
}

// Flares burn bright, chaff glitters, smoke is a bank of grey puffs. Positions within a cloud
// come from its id, so they hold still from frame to frame.
function drawClouds() {
  for (const c of clouds) {
    const def = COUNTERMEASURES[c.kind], fade = clamp((def.life - c.age) / (def.life * 0.3), 0, 1);
    const [x, y] = toScreen(c.x, c.y, c.z), seed = i => Math.abs(Math.sin(c.id * 12.9898 + i * 78.233) * 43758.5453) % 1;
    ctx.globalAlpha = fade;
    if (c.kind === 'flare') { // magnesium: a hard white point in a flickering orange bloom, lofted then falling
      const flicker = 0.75 + 0.25 * Math.sin(c.age * 47 + c.id) * Math.sin(c.age * 19);
      const [fx, fy] = toScreen(c.x, c.y, flareHeight(c));
      const [gx, gy] = toScreen(c.x, c.y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fade * 0.3 * flicker * tune('fx.glow');
      stamp(sprite('glow', '#ff8a2a'), gx, gy, 46, 23); // light on the ground under it
      ctx.globalAlpha = fade;
      stamp(sprite('glow', '#ff9a22'), fx, fy, 14 * flicker * tune('fx.glow'));
      stamp(sprite('glow', '#ffe9a0'), fx, fy, 6 * flicker);
      ctx.fillStyle = '#fffbe8';
      for (let i = 0; i < 4; i++) { // the ragged core
        const a = c.age * 23 + i * 1.7;
        ctx.beginPath(); ctx.arc(fx + Math.cos(a) * 1.4, fy + Math.sin(a * 1.3) * 1.4, 1.3 * flicker, 0, 2 * PI); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    } else if (c.kind === 'chaff') { // foil strips burst outward, then spin and sink, glinting in turn
      const spread = 0.2 + 0.8 * (1 - (1 - Math.min(1, c.age / 0.9)) ** 3), lift = Math.max(0, 34 * Math.min(1, c.age * 3) - 11 * c.age);
      const thinning = 1 - c.age / def.life;
      for (let i = 0; i < 80; i++) {
        const a = seed(i) * 2 * PI, d = Math.sqrt(seed(i + 90)) * def.radius * 1.15 * (0.1 + 0.9 * spread);
        const glint = Math.abs(Math.sin(c.age * (5 + seed(i + 180) * 9) + i * 2.1));
        const px = x + Math.cos(a) * d + Math.sin(c.age * 3 + i) * 3, py = y + Math.sin(a) * d / 2 - lift * seed(i + 270) + c.age * 3 * seed(i + 8);
        const turn = seed(i + 360) * PI + c.age * (seed(i + 450) - 0.5) * 9, long = (0.25 + 1.4 * seed(i + 540)) * (0.5 + 0.5 * glint);
        ctx.globalAlpha = fade * thinning * Math.max(0.1 + 0.9 * glint ** 5, 1 - c.age * 2.5); // a bright bloom first
        ctx.strokeStyle = ['#ffffff', '#d5e6f5', '#b4c2cf'][i % 3];
        ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(px - Math.cos(turn) * long, py - Math.sin(turn) * long); ctx.lineTo(px + Math.cos(turn) * long, py + Math.sin(turn) * long); ctx.stroke();
      }
    } else {
      const born = 0.45 + 0.55 * (1 - (1 - Math.min(1, c.age / 1.4)) ** 2); // there at once, as the rules say, then billows
      const thin = fade * Math.min(1, tune('fx.smoke'));
      ctx.globalAlpha = 0.4 * thin * born;
      stamp(sprite('glow', '#171512'), x, y + 4, def.radius * 1.5 * born, def.radius * 0.7 * born); // its shadow
      for (let i = 0; i < 40; i++) {
        const source = i % 5, out = def.radius * 0.62 * born, spot = source * 1.2566 + c.id; // five canisters around the middle
        const turn = (seed(i + 64) - 0.5) * 0.7, a = seed(i) * 2 * PI + c.age * turn;
        const r = Math.sqrt(seed(i + 16)) * def.radius * 0.45 * born * (1 + Math.min(4, c.age) * 0.08);
        const breathe = 1 + 0.14 * Math.sin(c.age * (0.9 + seed(i + 80)) + i);
        const [px, py] = toScreen(c.x + Math.cos(spot) * out + Math.cos(a) * r, c.y + Math.sin(spot) * out + Math.sin(a) * r,
          3 + seed(i + 32) * 17 * born + c.age * 1.5 * seed(i + 96));
        ctx.globalAlpha = thin * (0.3 + 0.24 * seed(i + 112));
        const puff = (12 + seed(i + 48) * 13) * 1.2 * born * breathe;
        stamp(sprite(i % PUFF_SHAPES, ['#a2a6a2', '#b8bbb4', '#8d918e'][i % 3]), px, py, puff * 1.2, puff * 0.82);
      }
    }
  }
  ctx.globalAlpha = 1;
}

// Drones: a small quadcopter over its shadow; enemy ones only over ground the lance can see.
function drawDrones() {
  for (const d of drones) {
    if (d.team === ENEMY && !visible[tileIndexOf(d)]) continue;
    const [x, y] = toScreen(d.x, d.y, d.z), [sx, sy] = toScreen(d.x, d.y);
    ctx.fillStyle = '#00000050';
    ctx.beginPath(); ctx.ellipse(sx, sy, 6, 3, 0, 0, 2 * PI); ctx.fill();
    ctx.strokeStyle = d.team === PLAYER ? PALETTE.key : '#ff8a5c';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x - 6, y - 3); ctx.lineTo(x + 6, y + 3); ctx.moveTo(x - 6, y + 3); ctx.lineTo(x + 6, y - 3); ctx.stroke();
    for (const [dx, dy] of [[-6, -3], [6, 3], [-6, 3], [6, -3]]) { ctx.beginPath(); ctx.ellipse(x + dx, y + dy, 3.5, 1.6, 0, 0, 2 * PI); ctx.stroke(); }
    ctx.fillStyle = '#e9f4f2';
    ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  }
}

// Rockets: a short body along the flight path, a bright motor behind it, a shadow below.
function drawMissiles() {
  for (const m of missiles) {
    if (m.wait > 0) continue;
    const [lx, ly] = laneOf(m, missionTime), mx = m.x + lx, my = m.y + ly;
    const [x, y] = toScreen(mx, my, m.z), [gx, gy] = toScreen(mx, my);
    const behind = k => toScreen(mx - m.vx * k, my - m.vy * k, m.z - m.vz * k);
    const [bx, by] = behind(0.035), [fx, fy] = behind(0.045); // tail; motor glow just aft of it
    ctx.fillStyle = '#0005';
    ctx.beginPath(); ctx.ellipse(gx, gy, 3, 1.5, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = m.team === PLAYER ? '#e9e4d2' : '#ff8a5c';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(x, y); ctx.stroke();
    const flicker = 0.8 + 0.2 * Math.sin(missionTime * 80 + m.x);
    // the flame: flush with the tail, white-hot at the nozzle, cooling and narrowing aft
    for (const [color, back, size] of [['#e0521a', 0.07, 2], ['#e0521a', 0.058, 2.8], ['#ff8c2b', 0.047, 4.2]]) {
      const [px, py] = behind(0.035 + (back - 0.035) * flicker);
      stamp(sprite('glow', color), px, py, size * flicker * Math.min(1.4, tune('fx.glow')));
    }
    ctx.fillStyle = '#ff8c2b';
    ctx.beginPath(); ctx.arc(fx, fy, 1.8 * flicker, 0, 7); ctx.fill();
    stamp(sprite('glow', '#fff1b0'), ...behind(0.037), 2.4);
  }
}

// A column of light over each objective spot, visible through the fog.
function drawObjectiveBeacons() {
  ctx.globalCompositeOperation = 'lighter';
  for (const spot of reachSpots()) {
    const [x, y] = toScreen(spot.x, spot.y);
    ctx.globalAlpha = 0.35 + Math.sin(missionTime * 4) * 0.15;
    ctx.fillStyle = PALETTE.signal;
    ctx.fillRect(x - 3, y - 90, 6, 90);
    ctx.beginPath(); ctx.arc(x, y - 90, 6, 0, 7); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function drawBeams() {
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const b of beams) {
    const from = toScreen(...b.from), to = toScreen(...b.to), fade = b.life / 0.25;
    const flicker = 0.88 + 0.12 * Math.sin(b.life * 190), glow = tune('fx.glow');
    // halo, sheath, beam, white-hot core
    for (const [width, color, alpha] of [[5.5, b.color, 0.12 * glow], [2.4, b.color, 0.45], [1.1, b.color, 1], [0.45, '#ffffff', 1]]) {
      ctx.globalAlpha = Math.min(1, alpha * fade);
      ctx.strokeStyle = color;
      ctx.lineWidth = width * (0.45 + fade * 0.55) * flicker;
      ctx.beginPath(); ctx.moveTo(...from); ctx.lineTo(...to); ctx.stroke();
    }
    ctx.globalAlpha = Math.min(1, fade * glow);
    stamp(sprite('glow', b.color), ...from, 7 * fade);
    stamp(sprite('glow', b.color), ...to, 13 * fade * flicker);
    stamp(sprite('glow', '#ffffff'), ...to, 2.8 * fade);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

// Contacts the lance can't see: a dashed circle of the uncertainty with a mark at its centre.
// A duel's radar hints as [x, y, size, fade]: bright when found, dim by the time they are renewed.
const hintSquares = () => (duelHints?.squares ?? []).map(i => {
  const across = MAP_W / DUEL.square, size = DUEL.square * TILE;
  return [i % across * size, Math.floor(i / across) * size, size, 1 - 0.6 * clamp((missionTime - duelHints.at) / DUEL.sweep, 0, 1)];
});

function drawContacts() {
  ctx.save();
  ctx.strokeStyle = TEAM_DOT[ENEMY];
  ctx.lineWidth = 1.5;
  for (const [x, y, size, fade] of hintSquares()) {
    const corners = [[x, y], [x + size, y], [x + size, y + size], [x, y + size]].map(([cx, cy]) => toScreen(cx, cy));
    ctx.beginPath();
    for (const corner of corners) ctx.lineTo(...corner);
    ctx.closePath();
    ctx.fillStyle = TEAM_DOT[ENEMY];
    ctx.globalAlpha = 0.14 * fade; ctx.fill();
    ctx.globalAlpha = 0.7 * fade; ctx.setLineDash([10, 8]); ctx.stroke();
  }
  for (const c of contacts()) {
    const [sx, sy] = toScreen(c.x, c.y), r = c.err * ISO * Math.SQRT2;
    ctx.globalAlpha = Math.max(0.35, 1 - c.age / DETECT.memory);
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.ellipse(sx, sy, r, r / 2, 0, 0, 7); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(sx, sy - 7); ctx.lineTo(sx + 7, sy); ctx.lineTo(sx, sy + 7); ctx.lineTo(sx - 7, sy); ctx.closePath(); ctx.stroke();
  }
  ctx.restore();
}

function drawSelectionBox() {
  const armed = longPressArmed();
  if (armed) { // the finger has held long enough: dragging now draws a box
    ctx.strokeStyle = PALETTE.key;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(armed.x, armed.y, 34, 0, 7); ctx.stroke();
  }
  if (!drag || Math.hypot(drag.x - drag.startX, drag.y - drag.startY) <= DRAG_THRESHOLD) return;
  const rect = [drag.startX, drag.startY, drag.x - drag.startX, drag.y - drag.startY];
  ctx.strokeStyle = PALETTE.key;
  ctx.fillStyle = PALETTE.bone + '18';
  ctx.lineWidth = 1;
  ctx.fillRect(...rect);
  ctx.strokeRect(...rect);
}

// The minimap is the same isometric diamond, scaled down.
function drawMinimap() {
  const m = minimapCtx;
  m.setTransform(1, 0, 0, 1, 0, 0);
  m.fillStyle = '#05080a';
  m.fillRect(0, 0, minimap.width, minimap.height);
  m.setTransform(MINIMAP_SCALE, 0, 0, MINIMAP_SCALE, -CAMERA_BOUNDS.left * MINIMAP_SCALE, 0);
  m.save();
  applyGroundTransform(m);
  m.imageSmoothingEnabled = true;
  m.drawImage(groundCanvas, 0, 0);
  m.drawImage(fogCanvas, 0, 0, MAP_W, MAP_H, 0, 0, WORLD_W, WORLD_H);
  drawGrid(m, 8, 'rgba(130, 164, 255, 0.3)', 1 / MINIMAP_SCALE); // unexplored ground still reads as map
  for (const [x, y, size, fade] of hintSquares()) {
    m.globalAlpha = 0.45 * fade;
    m.fillStyle = TEAM_DOT[ENEMY];
    m.fillRect(x, y, size, size);
    m.globalAlpha = 1;
  }
  for (const c of contacts()) { // blips: hollow, where last heard of
    m.strokeStyle = TEAM_DOT[ENEMY];
    m.lineWidth = 1.5 / MINIMAP_SCALE; // a thinner line washes into the fog
    m.strokeRect(c.x - 26, c.y - 26, 52, 52);
  }
  for (const u of units) {
    if (!canSee(PLAYER, u)) continue;
    const r = statsOf(u).kind === 'structure' ? 40 : 26; // world pixels, so dots stay readable
    m.fillStyle = TEAM_DOT[u.team];
    m.fillRect(u.x - r, u.y - r, r * 2, r * 2);
  }
  m.fillStyle = PALETTE.signal;
  for (const spot of reachSpots()) m.fillRect(spot.x - 40, spot.y - 40, 80, 80);
  m.strokeStyle = PALETTE.signal;
  m.lineWidth = 2 / MINIMAP_SCALE;
  for (const spot of intelSpots()) { m.beginPath(); m.arc(spot.x, spot.y, 60, 0, 7); m.stroke(); }
  m.restore();
  m.strokeStyle = '#fff';
  m.lineWidth = 1 / MINIMAP_SCALE;
  m.strokeRect(camera.x, camera.y, ...viewSpan());
}

function render() {
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.fillStyle = '#0b0d0c';
  ctx.fillRect(0, 0, viewW, viewH);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  const visibleUnits = units.filter(u => canSee(PLAYER, u));
  drawGroundLayer();
  drawScorch();
  ctx.imageSmoothingEnabled = false; // rock and tree sprites are already near canvas size
  drawUprightObjects(visibleUnits);
  ctx.imageSmoothingEnabled = true;
  drawShots();
  drawBeams();
  drawParticles();
  drawClouds();
  drawDrones();
  drawMissiles(); // above their own smoke
  drawObjectiveBeacons();
  applyPost(); // the picture so far is the world; everything after is marks on top of it
  drawContacts();
  drawTelegraphs();
  drawIntelMarks();
  drawUnitMarks(visibleUnits);
  drawLocks(visibleUnits);

  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  drawSelectionBox();
  drawMinimap();
}
