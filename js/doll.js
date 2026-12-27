// The wireframe damage diagram of a mech: every part an outline filled by its hp, every module
// a pip inside its part, heat as a glow. Drawn in doll units; the caller scales.
// Outlines are the mech's own boxes, rest pose. Bipeds seen from behind; quads and hexes
// from above so every leg stays a distinct pad (left on the left, front at the top).
const DOLL = {
  w: 32, h: 44,
  track: '#0a1233',           // behind a part's hp fill
  ok: PALETTE.key, worn: PALETTE.signal, critical: PALETTE.alert, wornAt: 0.6, criticalAt: 0.3,
  fill: 0.2, wornFill: 0.55,  // strength of the hp fill: intact stays quiet
  dead: '#2a1512', mark: PALETTE.alert, // destroyed part, and its cross
  gone: '#5f6c9a',            // dashed outline left by a severed part
  pip: '#eef1fa', lost: '#38405f', hot: '#ff7a2f', pipSize: 2, // module states (worn below half hp)
  glow: 'rgba(255, 96, 32, ', glowFrom: 0.4, // part heat glows above this share of HEAT.limit
  crit: '#ffffff', critTime: 0.6, // part flash after a crit
  jammed: '#d46bff',          // pip of a jammed gun
  lock: PALETTE.alert,         // frame: a passive receiver hears a lock or a guided missile on this mech
  plate: '#d3dcf7', plateFull: 60, plateMax: 1, // inner rim: width = front armor / plateFull, up to plateMax
  pad: 1.2,
};

const dollCache = new Map(); // type+fit -> { shapes, frames }

const rear = ([x, y, z]) => [-y, -z];
const topDown = ([x, y, z]) => [-y, -x];
function dollProject(type) {
  return (RIGS[type]?.legs?.length > 2) ? topDown : rear;
}
function boxCorners({ center: c, ax, ay, az }) {
  const out = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
    out.push([c[0] + sx * ax[0] + sy * ay[0] + sz * az[0], c[1] + sx * ax[1] + sy * ay[1] + sz * az[1], c[2] + sx * ax[2] + sy * ay[2] + sz * az[2]]);
  return out;
}
function convexHull(pts) {
  const cs = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of cs) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (let i = cs.length - 1; i >= 0; i--) { const p = cs[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
const boundsOfPts = pts => {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
};

function fitOf(u) {
  if (!u.body?.defs) return stockFit(u.type);
  return Object.fromEntries(Object.entries(BODIES[u.type].mounts).map(([id]) => [id, u.body.defs[id]?.item]).filter(([, item]) => item));
}
function dollKey(u) {
  return u.type + ':' + Object.entries(fitOf(u)).sort(([a], [b]) => a.localeCompare(b)).map(([id, item]) => id + '=' + item).join(',');
}
function dollPose(u) {
  const stats = u.stats || UNIT_TYPES[u.type];
  return { type: u.type, team: u.team ?? 0, stats, body: buildBody(u.type, stats, fitOf(u)),
    x: 0, y: 0, heading: 0, torso: 0, gaitPhase: 0, moveBlend: 0, recoil: [0, 0] };
}
function asDollUnit(typeOrUnit) {
  if (typeof typeOrUnit !== 'string') return typeOrUnit;
  const type = typeOrUnit, stats = UNIT_TYPES[type];
  return { type, team: 0, stats, body: buildBody(type, stats, stockFit(type)) };
}

function recordBoxes(u) {
  const pose = dollPose(u);
  boxLog = [];
  const look = pose.team === PLAYER && typeof heraldryColors === 'function' ? heraldryColors(pose) : (TEAM_COLORS[pose.team] || TEAM_COLORS[0]);
  drawMech(pose, UNIT_TYPES[pose.type].size, RIGS[pose.type], look);
  const boxes = boxLog;
  boxLog = null;
  pendingBoxes = [];
  return boxes;
}

function layoutDoll(u) {
  const boxes = recordBoxes(u).filter(b => BODIES[u.type].parts[b.part]);
  const project = dollProject(u.type);
  const projected = boxes.map(b => ({ part: b.part, pts: convexHull(boxCorners(b).map(project)) })).filter(b => b.pts.length >= 3);
  const all = projected.flatMap(b => b.pts);
  const [minX, minY, w, h] = boundsOfPts(all);
  const innerW = DOLL.w - 2 * DOLL.pad, innerH = DOLL.h - 2 * DOLL.pad;
  const s = Math.min(innerW / Math.max(w, 1e-6), innerH / Math.max(h, 1e-6));
  const ox = DOLL.pad + (innerW - w * s) / 2 - minX * s, oy = DOLL.pad + (innerH - h * s) / 2 - minY * s;
  const map = ([x, y]) => [ox + x * s, oy + y * s];
  const shapes = Object.fromEntries(Object.keys(BODIES[u.type].parts).map(id => [id, []]));
  for (const box of projected) shapes[box.part].push(box.pts.map(map));
  const frames = Object.fromEntries(Object.entries(shapes).map(([id, outlines]) => [id, outlines.length ? boundsOfPts(outlines.flat()) : [0, 0, 1, 1]]));
  return { shapes, frames };
}

function dollLayout(typeOrUnit) {
  const u = asDollUnit(typeOrUnit), key = dollKey(u);
  if (!dollCache.has(key)) dollCache.set(key, layoutDoll(u));
  return dollCache.get(key);
}
function dollShapes(typeOrUnit) { return dollLayout(typeOrUnit).shapes; }
function partFrame(typeOrUnit, id) { return dollLayout(typeOrUnit).frames[id]; }

function tracePath(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

// Fill and rim of one outline of a part that is still attached and working.
// `band` is the part's full frame, so every box of the part shares one hp bar.
function drawArmor(ctx, state, pts, band) {
  const [x, y, w, h] = band;
  const share = state.hp / state.max, color = share < DOLL.criticalAt ? DOLL.critical : share < DOLL.wornAt ? DOLL.worn : DOLL.ok;
  const box = (style, top = y, height = h) => { ctx.fillStyle = style; ctx.fillRect(x, top, w, height); };
  ctx.save();
  tracePath(ctx, pts);
  ctx.clip();
  box(DOLL.track);
  ctx.globalAlpha = color === DOLL.ok ? DOLL.fill : DOLL.wornFill;
  box(color, y + h * (1 - share), h * share);
  ctx.globalAlpha = 1;
  const heat = state.heat / HEAT.limit - DOLL.glowFrom;
  if (heat > 0) box(DOLL.glow + Math.min(0.8, heat * 1.2).toFixed(2) + ')');
  if (missionTime - (state.critAt ?? -Infinity) < DOLL.critTime) box(DOLL.crit);
  const rim = Math.min(DOLL.plateMax, state.armor.front / DOLL.plateFull);
  if (rim > 0) { // clipped, so only the inner half of the stroke shows
    tracePath(ctx, pts);
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = DOLL.plate; ctx.lineWidth = rim * 2;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  return color;
}

function drawPaperdoll(ctx, u) {
  const body = u.body;
  ctx.clearRect(0, 0, DOLL.w, DOLL.h);
  for (const [id, outlines] of Object.entries(dollShapes(u))) {
    const state = body.parts[id];
    const band = partFrame(u, id);
    for (const pts of outlines) {
      let color = DOLL.gone;
      if (state.state === 'destroyed') {
        ctx.save();
        tracePath(ctx, pts);
        ctx.clip();
        ctx.fillStyle = DOLL.dead;
        ctx.fillRect(0, 0, DOLL.w, DOLL.h);
        ctx.restore();
        color = DOLL.mark;
      } else if (state.state === 'ok') color = drawArmor(ctx, state, pts, band);
      tracePath(ctx, pts);
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.55;
      ctx.setLineDash(state.state === 'severed' ? [1.2, 1.2] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (state.state === 'severed') continue;
    const [x, y, w, h] = band;
    const line = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
    if (state.state === 'destroyed') {
      const cx = x + w / 2, cy = y + h * 0.45, r = Math.min(w, 6) / 2;
      ctx.strokeStyle = DOLL.mark; ctx.lineWidth = 1;
      line(cx - r, cy - r, cx + r, cy + r);
      line(cx + r, cy - r, cx - r, cy + r);
    }
    drawPips(ctx, u, id, band);
  }
  if (threatened(u)) {
    ctx.strokeStyle = DOLL.lock; ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, DOLL.w - 1, DOLL.h - 1);
  }
}

// Module pips in rows inside the part, as many columns as fit.
function drawPips(ctx, u, partId, [x, y, w, h]) {
  const ids = Object.keys(modulesOf(u)).filter(id => moduleOf(u, id).part === partId);
  const size = DOLL.pipSize, step = size + 1, cols = Math.max(1, Math.floor((w - 1) / step));
  const left = x + (w - Math.min(cols, ids.length) * step + 1) / 2;
  ids.forEach((id, i) => {
    const m = u.body.modules[id];
    ctx.fillStyle = m.hp <= 0 || u.body.parts[partId].state !== 'ok' ? DOLL.lost : m.jammed > 0 ? DOLL.jammed : m.hot ? DOLL.hot : m.hp < m.max / 2 ? DOLL.worn : DOLL.pip;
    ctx.fillRect(left + (i % cols) * step, y + h * 0.36 + Math.floor(i / cols) * step, size, size);
  });
}
