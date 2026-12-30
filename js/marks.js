// What the HUD draws on the battlefield (grid, selection, callouts, brackets, target), and
// the muted terrain under it.

// Greys and darkens terrain art so mechs and marks stand out. Keeps its transparency.
function muteTone(canvas) {
  const g = canvas.getContext('2d'), alpha = canvasOf(canvas.width, canvas.height);
  alpha.getContext('2d').drawImage(canvas, 0, 0);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (const [mode, color, strength] of [['saturation', '#808080', 0.75], ['multiply', '#d4dada', 1]]) {
    g.globalCompositeOperation = mode;
    g.globalAlpha = strength;
    g.fillStyle = color;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  g.globalAlpha = 1;
  fieldTint(g, canvas);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(alpha, 0, 0);
  g.restore();
}
// Water keeps its colour, or it stops reading as water: paint it again over the muted ground.
const CM_CALL = 1.2; // s a throw stays named over the mech
const CM_NAME = { flare: 'FLARE', chaff: 'CHAFF', smoke: 'SMOKE', ...TACTICS_CALLS, ...Object.fromEntries(Object.entries(ULTIMATES).map(([type, p]) => [type, p.name.toUpperCase()])) };
let cmCalls = []; // { id, kind, until }
on('missionStart', () => {
  muteTone(groundCanvas);
  paintWater(groundCanvas.getContext('2d'), waterSeed);
  fieldPaint(groundCanvas.getContext('2d'), waterSeed);
  cmCalls = [];
});
on('countermeasure', ({ unit, kind }) => { cmCalls.push({ id: unit.id, kind, until: missionTime + CM_CALL }); });
on('tactics', ({ unit, kind }) => { cmCalls = cmCalls.filter(c => missionTime < c.until); cmCalls.push({ id: unit.id, kind, until: missionTime + TACTICS.call }); });
on('ultimate', ({ unit }) => { cmCalls.push({ id: unit.id, kind: unit.type, until: missionTime + CM_CALL }); });

// Survey lines every `step` tiles, in ground coordinates.
function drawGrid(c, step, color, width) {
  c.lineWidth = width;
  c.strokeStyle = color;
  c.beginPath();
  for (let x = 0; x <= MAP_W; x += step) { c.moveTo(x * TILE, 0); c.lineTo(x * TILE, WORLD_H); }
  for (let y = MAP_H; y >= 0; y -= step) { c.moveTo(0, y * TILE); c.lineTo(WORLD_W, y * TILE); }
  c.stroke();
}

// A ring with four ticks under a selected unit. Expects the ground transform.
function drawSelectionRing(x, y, r) {
  ctx.strokeStyle = PALETTE.key;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * PI); ctx.stroke();
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const cos = Math.cos(i * PI / 2), sin = Math.sin(i * PI / 2);
    ctx.moveTo(x + cos * r, y + sin * r);
    ctx.lineTo(x + cos * (r + 8), y + sin * (r + 8));
  }
  ctx.stroke();
}

// Where powers are at work, and where the one being aimed would go. Expects the ground transform.
function drawPowerMarks() {
  const ring = (x, y, r, color, dash = []) => {
    ctx.strokeStyle = color;
    ctx.setLineDash(dash);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * PI); ctx.stroke();
  };
  ctx.save();
  ctx.lineWidth = 2.5;
  for (const u of playerUnits()) {
    if (planted(u)) ring(u.x, u.y, ULTIMATES.bulwark.radius, PALETTE.key);
    if (u.barrage) ring(u.barrage.x, u.barrage.y, ULTIMATES.mortar.radius, PALETTE.signal, [10, 6]);
  }
  const u = liveUnit(aiming), rules = u && ULTIMATES[u.type];
  if (u) {
    const reach = rules.range ?? statsOf(u).range * rules.reach;
    ring(u.x, u.y, reach, PALETTE.key, [3, 9]);
    if (mouse.inside) {
      const spot = screenToGround(...fromClient(mouse.x, mouse.y)), [x, y] = withinReach(u, spot.x, spot.y, reach);
      if (rules.range) ring(x, y, rules.radius ?? DRONES.overwatch.sight, PALETTE.signal, [10, 6]);
      else {
        const k = reach / (Math.hypot(spot.x - u.x, spot.y - u.y) || 1);
        ctx.strokeStyle = PALETTE.signal; ctx.setLineDash([10, 6]);
        ctx.beginPath(); ctx.moveTo(u.x, u.y); ctx.lineTo(u.x + (spot.x - u.x) * k, u.y + (spot.y - u.y) * k); ctx.stroke();
      }
    }
  }
  ctx.restore();
}

// The zone of a secure objective, with the share held drawn solid. Expects the ground transform.
function drawZoneMarks() {
  for (const o of objectives) {
    if (o.type !== 'secure' || !objectiveLive(o)) continue;
    const { x, y } = tileSpot(o.at), r = secureRadius(o), share = (o.held || 0) / o.seconds;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = o.contested ? PALETTE.alert : PALETTE.signal;
    ctx.globalAlpha = 0.1; ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * PI); ctx.fill();
    ctx.globalAlpha = 0.8; ctx.lineWidth = 2; ctx.setLineDash([10, 8]); ctx.stroke();
    ctx.globalAlpha = 1; ctx.lineWidth = 6; ctx.setLineDash([]);
    if (share > 0) { ctx.beginPath(); ctx.arc(x, y, r, -PI / 2, -PI / 2 + share * 2 * PI); ctx.stroke(); }
    ctx.restore();
  }
}

// A diamond over each place the briefing named.
function drawIntelMarks() {
  const spots = intelSpots(), px = 1 / camera.zoom;
  if (!spots.length) return;
  ctx.save();
  ctx.strokeStyle = PALETTE.signal; ctx.lineWidth = 2 * px;
  for (const s of spots) {
    const [x, y] = toScreen(s.x, s.y), r = 9 * px;
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); ctx.stroke();
  }
  ctx.restore();
}

// Above everything: our mechs named (picked) or numbered, hostiles bracketed, and a reticle
// on whatever the selection was ordered to attack. Marks keep their screen size at any zoom.
function drawUnitMarks(visibleUnits) {
  const px = 1 / camera.zoom;
  const targets = new Set([...selected].map(liveUnit).filter(u => u?.order === 'attack').map(u => u.targetId));
  const text = (s, x, y, color) => {
    ctx.font = `600 ${11 * px}px "Saira Semi Condensed", sans-serif`;
    ctx.lineWidth = 3 * px; ctx.strokeStyle = '#000c'; ctx.strokeText(s, x, y);
    ctx.fillStyle = color; ctx.fillText(s, x, y);
  };
  const bar = (x, y, w, share, color) => {
    ctx.fillStyle = '#000b'; ctx.fillRect(x - px, y - px, w + 2 * px, 5 * px);
    ctx.fillStyle = color; ctx.fillRect(x, y, w * clamp(share, 0, 1), 3 * px);
  };
  const lines = (color, ...paths) => {
    ctx.strokeStyle = color; ctx.lineWidth = 1.5 * px;
    ctx.beginPath();
    for (const [[x, y], ...rest] of paths) { ctx.moveTo(x, y); for (const [a, b] of rest) ctx.lineTo(a, b); }
    ctx.stroke();
  };
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const u of visibleUnits) {
    const stats = statsOf(u), share = u.hp / stats.maxHp, [sx, sy] = toScreen(u.x, u.y), top = sy - unitTop(u);
    const call = cmCalls.find(c => c.id === u.id && missionTime < c.until);
    if (call) text(CM_NAME[call.kind], sx - 16 * px, top - 28 * px, PALETTE.signal);
    if (u.team === PLAYER) {
      const color = share < DOLL.criticalAt ? PALETTE.alert : share < DOLL.wornAt ? PALETTE.signal : PALETTE.key;
      if (selected.has(u.id) && !compactView()) {
        const x = sx + 24 * px, y = top - 14 * px;
        lines(PALETTE.key, [[sx + 6 * px, top + 4 * px], [x, y], [x + 58 * px, y]]);
        text(`${u.slot + 1}  ${UNIT_TYPES[u.type].name.toUpperCase()}`, x + 2 * px, y - 4 * px, PALETTE.bone);
        bar(x + 2 * px, y + 4 * px, 54 * px, share, color);
      } else {
        text(String(u.slot + 1), sx - 3 * px, top - 10 * px, owners ? PLAYER_COLORS[owners[u.slot]] : PALETTE.key);
        if (share < 1) bar(sx - 14 * px, top - 6 * px, 28 * px, share, color);
      }
      continue;
    }
    // Barrels are scenery until aimed at or hit.
    if (u.team === NEUTRAL && !targets.has(u.id) && share >= 1) continue;
    const color = TEAM_DOT[u.team], cy = sy - unitTop(u) / 2, r = Math.max(stats.size * 1.15, unitTop(u) * 0.62), arm = 7 * px;
    lines(color, ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]) =>
      [[sx + dx * r, cy + dy * (r - arm)], [sx + dx * r, cy + dy * r], [sx + dx * (r - arm), cy + dy * r]]));
    bar(sx - r, cy + r + 4 * px, 2 * r, share, color);
    if (u.mark) {
      ctx.textAlign = 'center';
      text(u.mark.toUpperCase(), sx, cy - r - 5 * px, PALETTE.signal);
      ctx.textAlign = 'left';
    }
    if (targets.has(u.id)) {
      lines(PALETTE.signal, ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) =>
        [[sx + dx * r * 1.4, cy + dy * r * 1.4], [sx + dx * r * 1.9, cy + dy * r * 1.9]]));
      ctx.setLineDash([6 * px, 5 * px]);
      ctx.beginPath(); ctx.arc(sx, cy, r * 1.55, 0, 2 * PI); ctx.stroke();
      ctx.setLineDash([]);
      text(`TARGET  ${(UNIT_TYPES[u.type].name || u.type).toUpperCase()}`, sx + r * 1.7, cy - r * 1.2, PALETTE.signal);
    }
  }
  ctx.restore();
}
