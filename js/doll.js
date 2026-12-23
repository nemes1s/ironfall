// The wireframe damage diagram of a mech: every part an outline filled by its hp, every module
// a pip inside its part, heat as a glow. Drawn in doll units; the caller scales.
const DOLL = {
  w: 32, h: 44,
  track: '#0c1a1d',           // behind a part's hp fill
  ok: PALETTE.teal, worn: PALETTE.signal, critical: PALETTE.alert, wornAt: 0.6, criticalAt: 0.3,
  fill: 0.2, wornFill: 0.55,  // strength of the hp fill: intact stays quiet
  dead: '#2a1512', mark: PALETTE.alert, // destroyed part, and its cross
  gone: '#5b7478',            // dashed outline left by a severed part
  pip: '#eef6f6', lost: '#33474a', hot: '#ff7a2f', pipSize: 2, // module states (worn below half hp)
  glow: 'rgba(255, 96, 32, ', glowFrom: 0.4, // part heat glows above this share of HEAT.limit
  crit: '#fff27a', critTime: 0.6, // part flash after a crit
  jammed: '#d46bff',          // pip of a jammed gun
  lock: PALETTE.alert,         // frame: a passive receiver hears a lock or a guided missile on this mech
  plate: '#cfeee6', plateFull: 60, plateMax: 1, // inner rim: width = front armor / plateFull, up to plateMax
};

// Outlines inside a part's frame (BODIES `doll`), 0..1 across and down. The first is the part
// itself; the rest hang off it and may stick out.
const mirrored = pts => pts.map(([x, y]) => [1 - x, y]);
const HULL = {
  torso: [[0, 0.31], [0.25, 0.2], [0.75, 0.2], [1, 0.31], [0.9, 0.74], [0.71, 1], [0.29, 1], [0.1, 0.74]],
  arm: [[0.1, 0.08], [0.9, 0], [1, 0.26], [0.8, 0.34], [0.9, 0.76], [0.3, 0.82], [0.2, 0.37], [0, 0.26]],
  leg: [[1, 0], [0.38, 0], [0.15, 0.32], [0.31, 0.45], [0.23, 0.82], [0, 1], [0.92, 1], [0.77, 0.82], [0.77, 0.45], [1, 0.34]],
};
const HEAD = [[0.37, 0.2], [0.42, 0.02], [0.58, 0.02], [0.63, 0.2]];
const MUZZLE = [[0.4, 0.82], [0.4, 1], [0.7, 1], [0.7, 0.82]];
const BARREL = [[0.3, 0.75], [0.3, 1.35], [0.5, 1.45], [0.7, 1.35], [0.7, 0.75]];
const TUBE = [[0, 0.3], [-0.06, 0], [0.26, 0], [0.24, 0.22]];
const WIRE = {
  torso: [HULL.torso, HEAD],
  armL: [HULL.arm, MUZZLE], armR: [mirrored(HULL.arm), mirrored(MUZZLE)],
  legL: [HULL.leg], legR: [mirrored(HULL.leg)],
};
// Panel lines inside an intact part, [x0, y0, x1, y1] in the same frame.
const LINES = {
  torso: [[0.5, 0.3, 0.5, 0.95], [0.17, 0.43, 0.42, 0.43], [0.58, 0.43, 0.83, 0.43], [0.2, 0.55, 0.42, 0.55], [0.58, 0.55, 0.8, 0.55], [0.17, 0.74, 0.83, 0.74]],
  armL: [[0, 0.22, 1, 0.16], [0.2, 0.46, 0.86, 0.46], [0.26, 0.66, 0.88, 0.66]],
  legL: [[0.2, 0.41, 0.95, 0.41], [0.32, 0.48, 0.77, 0.48], [0.55, 0.53, 0.5, 0.76], [0.15, 0.87, 0.86, 0.87]],
};
LINES.armR = LINES.armL.map(([x0, y0, x1, y1]) => [1 - x0, y0, 1 - x1, y1]);
LINES.legR = LINES.legL.map(([x0, y0, x1, y1]) => [1 - x0, y0, 1 - x1, y1]);
// Silhouette by mech: how wide it stands, and what it carries.
const BUILD = {
  hare: { width: 0.85 },
  bulwark: { width: 1.25 },
  lancer: { width: 1, extra: { armR: [mirrored(BARREL)] } },
  mortar: { width: 1.1, extra: { torso: [TUBE, mirrored(TUBE)] } },
};

function partFrame(type, id) {
  const [x, y, w, h] = BODIES[type].parts[id].doll, k = BUILD[type]?.width ?? 1;
  return [DOLL.w / 2 + (x - DOLL.w / 2) * k, y, w * k, h];
}
const inFrame = ([x, y, w, h]) => ([u, v]) => [x + u * w, y + v * h];

const dollCache = new Map(); // type -> {part id: [outline, ...]} in doll units
function dollShapes(type) {
  if (!dollCache.has(type)) dollCache.set(type, Object.fromEntries(Object.keys(BODIES[type].parts).map(id => [id,
    [...WIRE[id], ...(BUILD[type]?.extra?.[id] ?? [])].map(pts => pts.map(inFrame(partFrame(type, id))))])));
  return dollCache.get(type);
}

function tracePath(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

// Fill and rim of one outline of a part that is still attached and working.
function drawArmor(ctx, state, pts) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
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
  for (const [id, outlines] of Object.entries(dollShapes(u.type))) {
    const state = body.parts[id];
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
      } else if (state.state === 'ok') color = drawArmor(ctx, state, pts);
      tracePath(ctx, pts);
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.55;
      ctx.setLineDash(state.state === 'severed' ? [1.2, 1.2] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (state.state === 'severed') continue;
    const [x, y, w, h] = partFrame(u.type, id);
    const line = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
    if (state.state === 'destroyed') {
      const cx = x + w / 2, cy = y + h * 0.45, r = Math.min(w, 6) / 2;
      ctx.strokeStyle = DOLL.mark; ctx.lineWidth = 1;
      line(cx - r, cy - r, cx + r, cy + r);
      line(cx + r, cy - r, cx - r, cy + r);
    } else {
      const at = inFrame([x, y, w, h]);
      ctx.strokeStyle = state.hp / state.max < DOLL.criticalAt ? DOLL.critical : state.hp / state.max < DOLL.wornAt ? DOLL.worn : DOLL.ok;
      ctx.lineWidth = 0.25;
      for (const [x0, y0, x1, y1] of LINES[id]) line(...at([x0, y0]), ...at([x1, y1]));
    }
    drawPips(ctx, u, id, [x, y, w, h]);
  }
  if (warnedOf(u)) {
    ctx.strokeStyle = DOLL.lock; ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, DOLL.w - 1, DOLL.h - 1);
  }
}

// Module pips in rows inside the part, as many columns as fit.
function drawPips(ctx, u, partId, [x, y, w, h]) {
  const ids = Object.keys(BODIES[u.type].modules).filter(id => BODIES[u.type].modules[id].part === partId);
  const size = DOLL.pipSize, step = size + 1, cols = Math.max(1, Math.floor((w - 1) / step));
  const left = x + (w - Math.min(cols, ids.length) * step + 1) / 2;
  ids.forEach((id, i) => {
    const m = u.body.modules[id];
    ctx.fillStyle = m.hp <= 0 || u.body.parts[partId].state !== 'ok' ? DOLL.lost : m.jammed > 0 ? DOLL.jammed : m.hot ? DOLL.hot : m.hp < m.max / 2 ? DOLL.worn : DOLL.pip;
    ctx.fillRect(left + (i % cols) * step, y + h * 0.36 + Math.floor(i / cols) * step, size, size);
  });
}
