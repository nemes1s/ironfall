// Drawing the world, the minimap and the HUD.

const minimap = document.getElementById('minimap');
const minimapCtx = minimap.getContext('2d');
const MINIMAP_SCALE = minimap.width / (CAMERA_BOUNDS.right - CAMERA_BOUNDS.left);
const cardBar = document.getElementById('cards');
const statusPanel = document.getElementById('status');
const objectivePanel = document.getElementById('objective');
const overlay = document.getElementById('overlay');
const dialog = document.getElementById('dialog');

const SELECT_COLOR = '#7ff3ff';
const TEAM_DOT = ['#7ff3ff', '#ff5a46', '#ffb347']; // minimap and health bar colour per team
const MARKER_COLOR = '#ffd84a';
const reachSpots = () => objectives.filter(o => o.type === 'reach' && o.status === 'open')
  .map(o => ({ x: (o.at[0] + 0.5) * TILE, y: (o.at[1] + 0.5) * TILE }));
const ROCK_HEIGHT = 26;
const ROCK_TOPS = { lit: ['#9c8268', '#a58a6f', '#947b62'], dim: ['#4a3e33', '#4e4136', '#463a30'] };

function fillRoundRect(x, y, w, h, r = 2) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function fillPolygon(points, color) {
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// A rock tile is a raised block. Sides shared with another rock tile are hidden.
// `dim` draws it as remembered terrain under the fog.
function drawRock(tx, ty, dim) {
  const x = tx * TILE, y = ty * TILE, h = ROCK_HEIGHT;
  if (!isRock(tx + 1, ty))
    fillPolygon([toScreen(x + TILE, y), toScreen(x + TILE, y + TILE), toScreen(x + TILE, y + TILE, h), toScreen(x + TILE, y, h)], dim ? '#2b221b' : '#5a4838');
  if (!isRock(tx, ty + 1))
    fillPolygon([toScreen(x, y + TILE), toScreen(x + TILE, y + TILE), toScreen(x + TILE, y + TILE, h), toScreen(x, y + TILE, h)], dim ? '#382d24' : '#78614d');
  const tops = dim ? ROCK_TOPS.dim : ROCK_TOPS.lit;
  fillPolygon([toScreen(x, y, h), toScreen(x + TILE, y, h), toScreen(x + TILE, y + TILE, h), toScreen(x, y + TILE, h)], tops[(tx * 7 + ty * 13) % 3]);
}

function drawTree(tree, dim) {
  const [x, y] = toScreen(tree.x, tree.y), r = tree.radius;
  ctx.strokeStyle = dim ? '#2a2118' : '#4a3826';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 10); ctx.stroke();
  ctx.fillStyle = dim ? '#2c3a20' : '#55703a';
  ctx.beginPath(); ctx.arc(x, y - 10 - r * 0.7, r, 0, 7); ctx.fill();
  ctx.fillStyle = dim ? '#3a4a2a' : '#7a9450';
  ctx.beginPath(); ctx.arc(x - r * 0.3, y - 12 - r, r * 0.45, 0, 7); ctx.fill();
}

function drawCrate(crate) {
  for (let z = 0; z < 8; z += 1.5) drawOnGround(crate.x, crate.y, z, () => { ctx.fillStyle = '#8f8a76'; fillRoundRect(-7, -7, 14, 14); });
  drawOnGround(crate.x, crate.y, 8, () => {
    ctx.fillStyle = '#e8e2cc'; fillRoundRect(-7, -7, 14, 14);
    ctx.fillStyle = '#3cbf5a'; ctx.fillRect(-1.5, -5, 3, 10); ctx.fillRect(-5, -1.5, 10, 3);
  });
}

// Terrain texture, selection rings, order pings and fog, all flat on the ground.
function drawGroundLayer() {
  ctx.save();
  applyGroundTransform(ctx);
  ctx.drawImage(groundCanvas, 0, 0);
  ctx.lineWidth = 2;
  ctx.strokeStyle = SELECT_COLOR;
  for (const u of units) {
    if (!selected.has(u.id)) continue;
    ctx.beginPath(); ctx.arc(u.x, u.y, statsOf(u).size * 1.35, 0, 7); ctx.stroke();
  }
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

// Dotted circle at each selected mech's weapon range. Expects the ground transform.
function drawRangeRings() {
  ctx.save();
  ctx.strokeStyle = '#ff1f1f';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.setLineDash([0, 16]); // zero-length dashes with round caps are dots
  for (const u of playerUnits()) {
    if (!selected.has(u.id)) continue;
    ctx.beginPath(); ctx.arc(u.x, u.y, statsOf(u).range, 0, 2 * PI); ctx.stroke();
  }
  ctx.restore();
}

// Rocks, trees, crates and units, painted back to front by ground depth (x + y).
function drawUprightObjects(visibleUnits) {
  const inView = (x, y) => {
    const [sx, sy] = toScreen(x, y);
    return sx > camera.x - 80 && sx < camera.x + viewW + 80 && sy > camera.y - 60 && sy < camera.y + viewH + 140;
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

// Health bars for selected or damaged units, above everything else.
function drawHealthBars(visibleUnits) {
  for (const u of visibleUnits) {
    const max = statsOf(u).maxHp, size = statsOf(u).size;
    if (u.hp >= max && !selected.has(u.id)) continue;
    const [sx, sy] = toScreen(u.x, u.y), w = size * 2.2, x = sx - w / 2, y = sy - unitTop(u) - 12;
    ctx.fillStyle = '#000a';
    ctx.fillRect(x - 1, y - 1, w + 2, 6);
    ctx.fillStyle = u.team !== PLAYER ? TEAM_DOT[u.team] : u.hp / max < 0.35 ? '#ffb23f' : SELECT_COLOR;
    ctx.fillRect(x, y, w * Math.max(0, u.hp) / max, 4);
  }
}

function drawSelectionBox() {
  if (drag?.mode !== 'box') return;
  const rect = [drag.startX, drag.startY, drag.x - drag.startX, drag.y - drag.startY];
  ctx.strokeStyle = SELECT_COLOR;
  ctx.fillStyle = '#7ff3ff18';
  ctx.lineWidth = 1;
  ctx.fillRect(...rect);
  ctx.strokeRect(...rect);
}

// The minimap is the same isometric diamond, scaled down.
function drawMinimap() {
  const m = minimapCtx;
  m.setTransform(1, 0, 0, 1, 0, 0);
  m.fillStyle = '#000';
  m.fillRect(0, 0, minimap.width, minimap.height);
  m.setTransform(MINIMAP_SCALE, 0, 0, MINIMAP_SCALE, -CAMERA_BOUNDS.left * MINIMAP_SCALE, 0);
  m.save();
  applyGroundTransform(m);
  m.imageSmoothingEnabled = true;
  m.drawImage(groundCanvas, 0, 0);
  m.drawImage(fogCanvas, 0, 0, MAP_W, MAP_H, 0, 0, WORLD_W, WORLD_H);
  for (const u of units) {
    if (!isVisibleToPlayer(u)) continue;
    const r = statsOf(u).kind === 'structure' ? 40 : 26; // world pixels, so dots stay readable
    m.fillStyle = TEAM_DOT[u.team];
    m.fillRect(u.x - r, u.y - r, r * 2, r * 2);
  }
  m.fillStyle = MARKER_COLOR;
  for (const spot of reachSpots()) m.fillRect(spot.x - 40, spot.y - 40, 80, 80);
  m.restore();
  m.strokeStyle = '#fff';
  m.lineWidth = 1 / MINIMAP_SCALE;
  m.strokeRect(camera.x, camera.y, viewW, viewH);
}

function render() {
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.fillStyle = '#0b0d0c';
  ctx.fillRect(0, 0, viewW, viewH);
  ctx.translate(-camera.x, -camera.y);

  const visibleUnits = units.filter(isVisibleToPlayer);
  drawGroundLayer();
  drawUprightObjects(visibleUnits);
  drawShots();
  drawBeams();
  drawParticles();
  drawObjectiveBeacons();
  drawHealthBars(visibleUnits);

  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  drawSelectionBox();
  drawMinimap();
}

// ---- HUD -------------------------------------------------------------------

const unitInSlot = slot => units.find(u => u.team === PLAYER && u.slot === slot);

function buildCards() {
  cardBar.innerHTML = ROSTER.map((type, i) => `
    <button class="card" data-slot="${i}">
      <b><span class="roomy">${i + 1} · </span>${UNIT_TYPES[type].name}</b>
      <small>${UNIT_TYPES[type].role}</small>
      <div class="health"><i></i></div>
    </button>`).join('') + '<button id="select-all">All</button>'; // small screens only: there is no Q key there
}

let objectivesHtml = '';
const OBJECTIVE_MARK = { open: '○', done: '✓', failed: '✗' };

// `roomy` parts are hidden on small screens.
function updateHud() {
  statusPanel.innerHTML = `${formatTime(missionTime)}<span class="roomy"> · ${kills} kills</span> · <span class="roomy">salvage </span>${formatCredits(salvage)}<span class="roomy"> · ${playerUnits().length}/${ROSTER.length} mechs</span>`;
  const current = objectives.find(o => o.status === 'open'); // the one shown while folded
  const html = `<b>${currentMission().name}</b><ul>${objectives.map(o => {
    const progress = o.total > 1 ? ` (${o.total - countLeft(o)}/${o.total})` : '';
    return `<li class="${o.status}${o === current ? ' current' : ''}">${OBJECTIVE_MARK[o.status]} ${o.text}${progress}${o.reward ? ` <small>+${formatCredits(o.reward)}</small>` : ''}</li>`;
  }).join('')}</ul>`;
  if (html !== objectivesHtml) objectivePanel.innerHTML = objectivesHtml = html; // replacing it mid-tap would lose the tap
  for (const card of cardBar.querySelectorAll('.card')) {
    const u = unitInSlot(+card.dataset.slot);
    card.classList.toggle('dead', !u);
    card.classList.toggle('selected', !!u && selected.has(u.id));
    card.querySelector('i').style.width = (u ? u.hp / statsOf(u).maxHp * 100 : 0) + '%';
  }
}
