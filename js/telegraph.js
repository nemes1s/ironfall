// Lines that telegraph intent: who is targeting whom, and where each mech is going. Read-only:
// they show what the player's side knows, so an unseen unit never draws one.

// Per kind: colour, default strength and width factor, whether it flows as dashes and ends in a head.
const LINE_STYLE = {
  attack:     { label: 'Attack order',   color: () => PALETTE.key,   alpha: 1,    width: 1.2, dashed: true,  head: true },
  fire:       { label: 'Fire at will',   color: () => PALETTE.key,   alpha: 0.55, width: 0.8, dashed: true,  head: false },
  threat:     { label: 'Enemy aim',      color: () => PALETTE.alert, alpha: 0.85, width: 1,   dashed: true,  head: true },
  route:      { label: 'Your route',     color: () => PALETTE.key,   alpha: 0.8,  width: 1,   dashed: false },
  enemyRoute: { label: 'Enemy route',    color: () => PALETTE.alert, alpha: 0.45, width: 0.8, dashed: false },
};

tunables('telegraph', 'Targeting and movement lines', {
  enabled: ['Show lines', true],
  attack: ['Your attack orders', true],
  fire: ['Your fire at will', true],
  threat: ['Enemies targeting you', true],
  route: ['Your movement targets', true],
  enemyRoute: ['Enemy movement targets', false],
  opacity: ['Opacity', 0.85, 0.1, 1, 0.05],
  width: ['Width (px)', 1.6, 0.5, 5, 0.1],
  dash: ['Dash (px)', 10, 2, 30, 1],
  gap: ['Gap (px)', 7, 0, 30, 1],
  flow: ['Flow (px/s)', 36, 0, 120, 2],
  headSize: ['Arrowhead (px)', 7, 0, 20, 0.5],
  markerSize: ['Destination marker (px)', 12, 4, 40, 1],
  unselected: ['Unselected lines (strength)', 0.55, 0.1, 1, 0.05],
  memory: ['Aim line lingers (s)', 0.4, 0, 3, 0.1],
  ...Object.fromEntries(Object.entries(LINE_STYLE).flatMap(([kind, style]) => [
    [`${kind}Strength`, [`${style.label}: strength`, style.alpha, 0, 1, 0.05]],
    [`${kind}Width`, [`${style.label}: width ×`, style.width, 0.2, 3, 0.1]],
  ])),
});

const aimOf = u => (u.aimedAt !== undefined && missionTime - u.aimedAt < tune('telegraph.memory') ? liveUnit(u.aimId) : null);
// Where the player may draw `u`: on it when seen, else its last known spot, else nowhere.
const knownSpot = u => (canSee(PLAYER, u) ? u : trackOf(PLAYER, u) ?? null);

// An enemy's route as far as the player can watch it: `cut` where it runs into the fog.
function seenRoute(u) {
  const points = [[u.x, u.y]];
  for (const [x, y] of u.path) {
    const [ax, ay] = points.at(-1), steps = Math.max(1, Math.ceil(Math.hypot(x - ax, y - ay) / 8));
    const at = i => [ax + (x - ax) * i / steps, ay + (y - ay) * i / steps];
    for (let i = 1; i <= steps; i++) {
      const [px, py] = at(i);
      if (visible[tileIndex(Math.floor(px / TILE), Math.floor(py / TILE))]) continue;
      if (i > 1) points.push(at(i - 1));
      return { points, cut: true };
    }
    points.push([x, y]);
  }
  return { points, cut: false };
}

// Every line to draw, as data. `strong` marks the ones about a selected mech.
function telegraphs() {
  const out = [];
  if (!tune('telegraph.enabled')) return out;
  for (const u of units) {
    const mine = u.team === PLAYER;
    if (u.hp <= 0 || !(mine || (u.team === ENEMY && canSee(PLAYER, u)))) continue;
    const ordered = mine && u.order === 'attack' ? liveUnit(u.targetId) : null;
    const target = ordered ?? aimOf(u) ?? (!mine && u.targetId >= 0 ? liveUnit(u.targetId) : null);
    const spot = target && target.team !== u.team && (mine || target.team === PLAYER) && knownSpot(target);
    const kind = mine ? (ordered ? 'attack' : 'fire') : 'threat';
    if (spot && tune(`telegraph.${kind}`)) {
      out.push({ kind, unit: u.id, target: target.id, strong: selected.has(mine ? u.id : target.id),
        from: [u.x, u.y, chestHeight(u)], to: [spot.x, spot.y, chestHeight(target)],
        clear: [statsOf(u).size * 1.2, statsOf(target).size * 1.7] }); // world px left free at each end
    }
    const route = mine ? 'route' : 'enemyRoute';
    if (u.path.length && tune(`telegraph.${route}`)) {
      const { points, cut } = mine ? { points: [[u.x, u.y], ...u.path] } : seenRoute(u);
      if (points.length > 1) out.push({ kind: route, unit: u.id, strong: selected.has(u.id), points, cut });
    }
  }
  if (tune('telegraph.threat')) for (const m of missiles) {
    if (m.wait > 0 || !m.guidance || m.team !== ENEMY) continue;
    const target = liveUnit(homingOn(m));
    if (!target || target.team !== PLAYER) continue;
    out.push({ kind: 'threat', unit: m.sourceId, target: target.id, strong: selected.has(target.id),
      from: [m.x, m.y, m.z], to: [target.x, target.y, chestHeight(target)],
      clear: [10, statsOf(target).size * 1.7] });
  }
  return out;
}

// Screen space, above the graded picture so the key colours stay true.
function drawTelegraphs() {
  const list = telegraphs();
  if (!list.length) return;
  const px = 1 / camera.zoom, opacity = tune('telegraph.opacity'), base = tune('telegraph.width') * px;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  for (const line of list) {
    const style = LINE_STYLE[line.kind], color = style.color(), wide = tune(`telegraph.${line.kind}Width`);
    const points = line.points?.map(([x, y]) => toScreen(x, y)) ?? trimmed(toScreen(...line.from), toScreen(...line.to), ...line.clear);
    if (!points) continue;
    const trace = () => { ctx.beginPath(); for (const [x, y] of points) ctx.lineTo(x, y); ctx.stroke(); };
    ctx.globalAlpha = opacity * tune(`telegraph.${line.kind}Strength`) * (line.strong ? 1 : tune('telegraph.unselected'));
    ctx.setLineDash([]);
    ctx.strokeStyle = '#000a'; // a dark edge keeps the line readable on pale ground
    ctx.lineWidth = base * wide + 2 * px;
    if (!style.dashed) trace();
    ctx.strokeStyle = color;
    ctx.lineWidth = base * wide;
    if (style.dashed) {
      ctx.setLineDash([tune('telegraph.dash') * px, tune('telegraph.gap') * px]);
      ctx.lineDashOffset = -missionTime * tune('telegraph.flow') * px; // negative: runs toward the target
    }
    trace();
    ctx.setLineDash([]);
    if (style.head) drawArrowHead(points[0], points.at(-1), tune('telegraph.headSize') * px * wide, color);
    if (line.points && !line.cut) drawDestination(line.points.at(-1), color, line.strong);
  }
  ctx.restore();
}

// The segment a → b without its first `head` and last `tail` pixels, or null if nothing is left.
function trimmed([ax, ay], [bx, by], head, tail) {
  const d = Math.hypot(bx - ax, by - ay);
  if (d <= head + tail) return null;
  const ux = (bx - ax) / d, uy = (by - ay) / d;
  return [[ax + ux * head, ay + uy * head], [bx - ux * tail, by - uy * tail]];
}

function drawArrowHead([ax, ay], [bx, by], size, color) {
  const d = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / d, uy = (by - ay) / d;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx - ux * size - uy * size * 0.55, by - uy * size + ux * size * 0.55);
  ctx.lineTo(bx - ux * size + uy * size * 0.55, by - uy * size - ux * size * 0.55);
  ctx.fill();
}

// A diamond lying on the ground where a route ends.
function drawDestination([x, y], color, strong) {
  const r = tune('telegraph.markerSize') * (strong ? 1 : 2 / 3), [sx, sy] = toScreen(x, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5 / camera.zoom;
  ctx.beginPath();
  ctx.moveTo(sx, sy - r / 2); ctx.lineTo(sx + r, sy); ctx.lineTo(sx, sy + r / 2); ctx.lineTo(sx - r, sy); ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillRect(sx - 1.5, sy - 1, 3, 2);
}
