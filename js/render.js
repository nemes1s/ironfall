// Drawing the world and the minimap.

const minimap = document.getElementById('minimap');
const minimapCtx = minimap.getContext('2d');
const MINIMAP_SCALE = minimap.width / (CAMERA_BOUNDS.right - CAMERA_BOUNDS.left);
const cardBar = document.getElementById('cards');
const statusPanel = document.getElementById('status');
const objectivePanel = document.getElementById('objective');
const overlay = document.getElementById('overlay');
const dialog = document.getElementById('dialog');

const SELECT_COLOR = PALETTE.teal;
const TEAM_DOT = [PALETTE.teal, PALETTE.alert, PALETTE.signal]; // minimap and unit mark colour per team
const MARKER_COLOR = PALETTE.signal;
const reachSpots = () => objectives.filter(o => o.type === 'reach' && o.status === 'open')
  .map(o => ({ x: (o.at[0] + 0.5) * TILE, y: (o.at[1] + 0.5) * TILE }));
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
  drawGrid(ctx, 5, 'rgba(200, 235, 235, 0.13)', 1);
  for (const u of units) if (selected.has(u.id)) drawSelectionRing(u.x, u.y, statsOf(u).size * 1.3);
  ctx.lineWidth = 2;
  ctx.strokeStyle = MARKER_COLOR; // objective markers pulse on the ground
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
  if (option('showRange')) drawRangeRings(); // over the fog: long guns outrange their own sight
  ctx.restore();
}

// Dashed circle at each selected mech's weapon range. Expects the ground transform.
function drawRangeRings() {
  ctx.save();
  ctx.setLineDash([12, 10]);
  ctx.lineWidth = 1.6;
  ctx.globalAlpha = 0.75;
  ctx.strokeStyle = PALETTE.teal;
  for (const u of playerUnits()) {
    if (!selected.has(u.id)) continue;
    ctx.beginPath(); ctx.arc(u.x, u.y, statsOf(u).range, 0, 2 * PI); ctx.stroke();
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
  for (let ty = 0; ty < MAP_H; ty++)
    for (let tx = 0; tx < MAP_W; tx++) {
      const i = tileIndex(tx, ty);
      if (terrain[i] === TERRAIN.ROCK && explored[i] && inView((tx + 0.5) * TILE, (ty + 0.5) * TILE))
        list.push([(tx + ty + 1) * TILE, () => drawRock(tx, ty, !visible[i])]);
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
      ctx.fillStyle = '#ffb35c88'; ctx.beginPath(); ctx.arc(x, y - z, 6, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff1b0'; ctx.beginPath(); ctx.arc(x, y - z, 3, 0, 7); ctx.fill();
    } else { // tracer streak with a hot tip
      const big = s.weapon === 'cannon';
      const dx = s.targetX - s.x, dy = s.targetY - s.y, d = Math.hypot(dx, dy) || 1, len = big ? 18 : 12;
      const [tx, ty] = toScreen(s.x - dx / d * len, s.y - dy / d * len);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = s.team === PLAYER ? '#ffd36a' : '#ff8a5c';
      ctx.lineWidth = big ? 3.2 : 1.8;
      ctx.beginPath(); ctx.moveTo(tx, ty - z); ctx.lineTo(x, y - z); ctx.stroke();
      ctx.fillStyle = '#fff8dc';
      ctx.beginPath(); ctx.arc(x, y - z, big ? 2 : 1.2, 0, 7); ctx.fill();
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
    const p = u.team === PLAYER ? (warnedOf(u) ? lockProgress(u, ENEMY) : 0) : lockProgress(u, PLAYER);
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
    if (c.kind === 'flare') {
      ctx.fillStyle = '#ffb02e66'; ctx.beginPath(); ctx.arc(x, y, 7, 0, 2 * PI); ctx.fill();
      ctx.fillStyle = '#fff6c8'; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, 2 * PI); ctx.fill();
    } else if (c.kind === 'chaff') {
      ctx.fillStyle = '#e8f4ff';
      for (let i = 0; i < 16; i++) ctx.fillRect(x + (seed(i) - 0.5) * def.radius * 2, y + (seed(i + 16) - 0.5) * def.radius, 2, 1);
    } else {
      ctx.globalAlpha = fade * 0.85;
      for (let i = 0; i < 16; i++) {
        const a = seed(i) * 2 * PI, r = Math.sqrt(seed(i + 16)) * def.radius * 0.8;
        const [px, py] = toScreen(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, 8 + seed(i + 32) * 24);
        const size = 17 + seed(i + 48) * 12, puff = ctx.createRadialGradient(px, py, size * 0.2, px, py, size);
        puff.addColorStop(0, '#b4b9b5e6'); puff.addColorStop(1, '#9aa09c00');
        ctx.fillStyle = puff;
        ctx.beginPath(); ctx.arc(px, py, size, 0, 2 * PI); ctx.fill();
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
    ctx.strokeStyle = d.team === PLAYER ? '#74e0c0' : '#ff8a5c';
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
    const [x, y] = toScreen(m.x, m.y, m.z), [gx, gy] = toScreen(m.x, m.y);
    const behind = k => toScreen(m.x - m.vx * k, m.y - m.vy * k, m.z - m.vz * k);
    const [bx, by] = behind(0.035), [fx, fy] = behind(0.045); // tail; motor glow just aft of it
    ctx.fillStyle = '#0005';
    ctx.beginPath(); ctx.ellipse(gx, gy, 3, 1.5, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = m.team === PLAYER ? '#e9e4d2' : '#ff8a5c';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = '#ff8c2b'; // solid: added light would wash out to white on pale ground
    ctx.beginPath(); ctx.arc(fx, fy, 2.6, 0, 7); ctx.fill();
  }
}

// A column of light over each objective spot, visible through the fog.
function drawObjectiveBeacons() {
  ctx.globalCompositeOperation = 'lighter';
  for (const spot of reachSpots()) {
    const [x, y] = toScreen(spot.x, spot.y);
    ctx.globalAlpha = 0.35 + Math.sin(missionTime * 4) * 0.15;
    ctx.fillStyle = MARKER_COLOR;
    ctx.fillRect(x - 3, y - 90, 6, 90);
    ctx.beginPath(); ctx.arc(x, y - 90, 6, 0, 7); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function drawBeams() {
  ctx.globalCompositeOperation = 'lighter';
  for (const b of beams) {
    const from = toScreen(...b.from), to = toScreen(...b.to), fade = b.life / 0.25;
    ctx.globalAlpha = fade;
    for (const [width, color] of [[9, b.color + '40'], [4, b.color], [1.5, '#ffffff']]) { // glow, beam, white core
      ctx.strokeStyle = color;
      ctx.lineWidth = width * (0.6 + fade * 0.4);
      ctx.beginPath(); ctx.moveTo(...from); ctx.lineTo(...to); ctx.stroke();
    }
    ctx.fillStyle = b.color;
    ctx.beginPath(); ctx.arc(to[0], to[1], 6 * fade, 0, 7); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function drawParticles() {
  for (const p of particles) {
    const [x, y] = toScreen(p.x, p.y, p.z), fade = Math.max(0, p.life / p.maxLife), r = Math.max(0.1, p.radius);
    ctx.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
    ctx.globalAlpha = p.smoke ? fade * 0.5 : fade;
    ctx.fillStyle = p.color;
    if (p.flash === 'forward') { // cone pointing along the barrel, in screen space
      let dx = (Math.cos(p.angle) - Math.sin(p.angle)) * ISO, dy = (Math.cos(p.angle) + Math.sin(p.angle)) * ISO / 2;
      const n = Math.hypot(dx, dy) || 1;
      dx /= n; dy /= n;
      ctx.beginPath();
      ctx.moveTo(x - dy * r * 0.55, y + dx * r * 0.55);
      ctx.lineTo(x + dx * r * 2.8, y + dy * r * 2.8);
      ctx.lineTo(x + dy * r * 0.55, y - dx * r * 0.55);
      ctx.fill();
    } else if (p.flash === 'up') {
      ctx.beginPath(); ctx.moveTo(x - r * 0.5, y); ctx.lineTo(x, y - r * 3.2); ctx.lineTo(x + r * 0.5, y); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(x, y, p.flash ? r * 0.7 : r, 0, 7); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

// Contacts the lance can't see: a dashed circle of the uncertainty with a mark at its centre.
function drawContacts() {
  ctx.save();
  ctx.strokeStyle = TEAM_DOT[ENEMY];
  ctx.lineWidth = 1.5;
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
    ctx.strokeStyle = SELECT_COLOR;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(armed.x, armed.y, 34, 0, 7); ctx.stroke();
  }
  if (!drag || Math.hypot(drag.x - drag.startX, drag.y - drag.startY) <= DRAG_THRESHOLD) return;
  const rect = [drag.startX, drag.startY, drag.x - drag.startX, drag.y - drag.startY];
  ctx.strokeStyle = SELECT_COLOR;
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
  drawGrid(m, 8, 'rgba(188, 218, 220, 0.22)', 1 / MINIMAP_SCALE); // unexplored ground still reads as map
  for (const c of contacts()) { // blips: hollow, where last heard of
    m.strokeStyle = TEAM_DOT[ENEMY];
    m.lineWidth = 12;
    m.strokeRect(c.x - 26, c.y - 26, 52, 52);
  }
  for (const u of units) {
    if (!canSee(PLAYER, u)) continue;
    const r = statsOf(u).kind === 'structure' ? 40 : 26; // world pixels, so dots stay readable
    m.fillStyle = TEAM_DOT[u.team];
    m.fillRect(u.x - r, u.y - r, r * 2, r * 2);
  }
  m.fillStyle = MARKER_COLOR;
  for (const spot of reachSpots()) m.fillRect(spot.x - 40, spot.y - 40, 80, 80);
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
  drawUprightObjects(visibleUnits);
  drawShots();
  drawBeams();
  drawParticles();
  drawClouds();
  drawDrones();
  drawMissiles(); // above their own smoke
  drawObjectiveBeacons();
  drawContacts();
  drawUnitMarks(visibleUnits);
  drawLocks(visibleUnits);

  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  drawSelectionBox();
  drawMinimap();
}
