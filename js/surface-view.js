// The surface screen: an isometric hex map on a canvas, a panel beside it (below on phones),
// the contact card and the event plate. Rules live in surface.js.

const SURF_INK = {
  back: '#0b0d18', edge: '#12141f', fog: '#1a1c2a', fogMark: '#4a4f68', dark: '#0b0d18',
  factions: ['#b9a6ff', '#ff7d9c', '#7fb0ff'],
  supply: ['#8fb4ff', '#5d6f9e', '#4a4560', '#7a3550'],
  threat: ['#3a3d52', '#7a4a3a', '#b5532c', '#d92f55'],
};
const SURF_GROUND = {
  road: '#6b6570', plains: '#5d5b68', slag: '#5a4f55', hills: '#6f6a78', forest: '#46523f',
  marsh: '#4b5250', shore: '#7d7364', mountain: '#7b7686', ford: '#4a5a86', water: '#2b3a66',
};
const SURF_TINT = { dust: '#7a6650', crags: '#6a6474', marsh: '#4f5a48', woods: '#55604a', foundry: '#5e5258', coast: '#6f6a5c' };
const SURF_R = 32, SURF_SQUASH = 0.6, SURF_LIFT = 7;

const surfView = { sel: -1, layer: 'terrain', x: 0, y: 0, zoom: 1, key: '', drag: null, pinch: null, touches: new Map(), hover: -1, sizes: {}, battles: {} };

const surfColor = f => SURF_INK.factions[Math.max(0, surfWorld().factions.indexOf(f)) % 3];
const surfCap = s => proseCap(String(s));
const surfPlural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const surfHexes = n => `${n} hex${n === 1 ? '' : 'es'}`;
const surfWhen = d => d === Infinity ? 'No route' : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`;
const surfLeft = c => { const d = c.until - surfOp().day; return d <= 0 ? 'expires tonight' : `expires in ${surfPlural(d, 'day')}`; };
const surfBtn = (action, label, { main = false, off = false, choice, contract } = {}) =>
  `<button class="${main ? 'start-button' : 'secondary'}" data-action="${action}"${choice != null ? ` data-choice="${choice}"` : ''}${contract != null ? ` data-contract="${contract}"` : ''}${off ? ' disabled' : ''}>${label}</button>`;
const surfFact = (label, value, tone = '') => `<article class="stat-card surf-fact ${tone}"><small>${label}</small><b>${value}</b></article>`;
const surfFacts = (...f) => `<div class="surf-facts">${f.join('')}</div>`;
const surfNote = text => `<article class="info-card surf-note">${text}</article>`;
const surfRow = (a, b, tone = '') => `<div class="surf-row ${tone}"><span>${a}</span><b>${b}</b></div>`;
const surfHead = (kicker, title, sub = '', tone = '') => `<div class="surf-head"><small>${kicker}</small><h3>${title}</h3>${sub ? `<em class="${tone}">${sub}</em>` : ''}</div>`;
const surfActs = html => `<div class="surf-acts">${html}</div>`;

// ---- Layers -------------------------------------------------------------------------
const SURF_LAYERS = {
  terrain: { name: 'Terrain', orbit: true },
  control: { name: 'Control', orbit: true, prep: () => i => mixHex('#2a2c3c', surfColor(surfOwner(i)), 0.5) },
  supply: { name: 'Supply', prep: () => {
    const op = surfOp(), best = surfMap().cells.map(() => Infinity);
    for (const s of op ? surfSupplyPoints() : []) surfFlood(s).forEach((d, i) => { best[i] = Math.min(best[i], d); });
    return i => SURF_INK.supply[Math.min(3, Math.floor(best[i] / SURF.moves))];
  } },
  threat: { name: 'Threat', prep: () => {
    const op = surfOp(), foes = op ? op.forces.filter(f => surfHostile(f) && surfKnown(f)) : [];
    return i => {
      const d = Math.min(99, ...foes.map(f => surfDist(f.at, i) - (f.kind === 'hunter' ? 1 : 0)));
      const held = op && surfOwner(i) !== op.host && surfStanding(surfOwner(i)) < SURF.ally;
      return SURF_INK.threat[d <= 1 ? 3 : d <= 2 ? 2 : d <= 3 || held ? 1 : 0];
    };
  } },
};

function surfLegend() {
  const key = (color, text) => `<span><i style="background:${color}"></i>${text}</span>`;
  const powers = surfWorld().factions.map(f => key(surfColor(f), surfShort(f))).join('');
  if (surfView.layer === 'supply') return key(SURF_INK.supply[0], 'Supply today') + key(SURF_INK.supply[1], '1 day') + key(SURF_INK.supply[3], '3+ days');
  if (surfView.layer === 'threat') return key(SURF_INK.threat[3], 'Contact') + key(SURF_INK.threat[2], 'Near') + key(SURF_INK.threat[1], 'Contested');
  if (!surfOp()) return key(PALETTE.key, 'Landing zone') + powers;
  return key(PALETTE.key, 'Lance') + key(PALETTE.signal, 'Contract') + key(PALETTE.alert, 'Enemy') + powers;
}

// ---- Drawing ------------------------------------------------------------------------
const surfLiftOf = i => SURF_TERRAIN[surfMap().cells[i].t].lift * SURF_LIFT;
function surfPoint(i, raised = true) {
  const [x, y] = surfXY(i), w = SURF_R * Math.sqrt(3);
  return [x * w, y * w * SURF_SQUASH - (raised ? surfLiftOf(i) : 0)];
}
const SURF_CORNERS = Array.from({ length: 6 }, (_, k) => { const a = (-90 + 60 * k) * Math.PI / 180; return [Math.cos(a) * SURF_R, Math.sin(a) * SURF_R * SURF_SQUASH]; });
const SURF_SPAN = { w: (SURF.cols + 0.5) * SURF_R * Math.sqrt(3), h: SURF.rows * SURF_R * 1.5 * SURF_SQUASH };

const SURF_MID = [SURF_SPAN.w / 2 - 28, SURF_SPAN.h / 2 - 22];

function surfPoly(g, pts, fill, stroke, width = 1) {
  g.beginPath();
  pts.forEach(([x, y], k) => k ? g.lineTo(x, y) : g.moveTo(x, y));
  g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(); }
}
const surfHexPts = (x, y, k = 1) => SURF_CORNERS.map(([a, b]) => [x + a * k, y + b * k]);

function surfGroundColor(m, i) {
  const c = m.cells[i];
  let col = SURF_GROUND[c.t];
  if (c.t === 'plains' || c.t === 'road' || c.t === 'hills') col = mixHex(col, SURF_TINT[m.biome] ?? SURF_TINT.dust, 0.45);
  return c.v < 0.5 ? mixHex(col, '#000000', (0.5 - c.v) * 0.16) : mixHex(col, '#ffffff', (c.v - 0.5) * 0.12);
}

const SURF_PROPS = {
  forest: (g, x, y, v, col) => {
    for (const [dx, dy, s] of [[-11, 2, 0.9], [10, 3, 0.85], [0, -4, 1.15]]) {
      const h = (15 + v * 5) * s, w = 7 * s, bx = x + dx, by = y + dy + 3;
      surfPoly(g, [[bx - w, by], [bx, by - h], [bx, by]], mixHex(col, '#c8d0a0', 0.28));
      surfPoly(g, [[bx, by], [bx, by - h], [bx + w, by]], mixHex(col, '#000000', 0.3));
    }
  },
  mountain: (g, x, y, v, col) => {
    const h = 20 + v * 10, lean = (v - 0.5) * 8;
    surfPoly(g, [[x - 20, y + 7], [x + lean, y - h], [x + 3, y + 9]], mixHex(col, '#ffffff', 0.22));
    surfPoly(g, [[x + 3, y + 9], [x + lean, y - h], [x + 20, y + 6]], mixHex(col, '#000000', 0.32));
    surfPoly(g, [[x + lean - 5, y - h + 8], [x + lean, y - h], [x + lean + 5, y - h + 8], [x + lean, y - h + 6]], 'rgba(230,235,245,.55)');
  },
  hills: (g, x, y, v, col) => {
    for (const [dx, s] of [[-7, 1], [9, 0.7]]) {
      surfPoly(g, [[x + dx - 11 * s, y + 5], [x + dx - 3 * s, y - 6 * s], [x + dx + 4 * s, y - 5 * s], [x + dx + 11 * s, y + 5]], mixHex(col, '#ffffff', 0.14));
      surfPoly(g, [[x + dx + 1, y + 5], [x + dx + 4 * s, y - 5 * s], [x + dx + 11 * s, y + 5]], mixHex(col, '#000000', 0.2));
    }
  },
  marsh: (g, x, y, v) => {
    g.fillStyle = 'rgba(70,95,150,.55)';
    g.beginPath(); g.ellipse(x - 6, y + 3, 9, 3.5, 0, 0, 7); g.fill();
    g.beginPath(); g.ellipse(x + 10, y - 3, 6, 2.5, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(170,175,120,.6)'; g.lineWidth = 1.3; g.beginPath();
    for (const dx of [-12, -9, 3, 6, 14]) { g.moveTo(x + dx, y + 1); g.lineTo(x + dx + 1, y - 6 - (dx & 3)); }
    g.stroke();
  },
  water: (g, x, y, v) => {
    if (v < 0.35) return;
    g.strokeStyle = 'rgba(150,175,230,.28)'; g.lineWidth = 1.2; g.beginPath();
    g.moveTo(x - 10 + v * 6, y - 2); g.lineTo(x + 2 + v * 6, y - 2);
    g.moveTo(x - 2, y + 5); g.lineTo(x + 8, y + 5); g.stroke();
  },
  ford: (g, x, y) => {
    g.fillStyle = 'rgba(200,200,215,.55)';
    for (const [dx, dy] of [[-12, 1], [-4, -2], [5, 1], [13, -1]]) { g.beginPath(); g.ellipse(x + dx, y + dy, 3.4, 2, 0, 0, 7); g.fill(); }
  },
  slag: (g, x, y, v) => {
    if (v < 0.55) return;
    g.strokeStyle = 'rgba(255,129,33,.35)'; g.lineWidth = 1.4; g.beginPath();
    g.moveTo(x - 10, y + 2); g.lineTo(x - 3, y - 1); g.lineTo(x + 2, y + 3); g.lineTo(x + 9, y); g.stroke();
  },
  plains: (g, x, y, v) => {
    if (v < 0.6) return;
    g.fillStyle = 'rgba(0,0,0,.16)';
    g.fillRect(x - 8, y - 2, 6, 2); g.fillRect(x + 4, y + 4, 8, 2);
  },
};

function surfCanvas() { return dialog.querySelector('canvas.surf-map'); }

function surfFit(w, h) { return Math.min(w / (SURF_SPAN.w + 30), (h - 90) / (SURF_SPAN.h + 50)); }
function surfClampView(w, h) {
  const v = surfView, fit = surfFit(w, h);
  v.zoom = clamp(v.zoom, Math.min(fit, 1) * 0.9, 2.2);
  const cx = SURF_MID[0], cy = SURF_MID[1];
  const slackX = Math.max(0, (SURF_SPAN.w * v.zoom - w) / 2 + 60), slackY = Math.max(0, (SURF_SPAN.h * v.zoom - h) / 2 + 80);
  v.x = clamp(v.x, cx - slackX / v.zoom, cx + slackX / v.zoom);
  v.y = clamp(v.y, cy - slackY / v.zoom, cy + slackY / v.zoom);
}
function surfLook(i) { [surfView.x, surfView.y] = surfPoint(i); }
// Where hex i sits inside the canvas, in CSS pixels.
function surfScreen(i) {
  const cv = surfCanvas(), [x, y] = surfPoint(i);
  return [(x - surfView.x) * surfView.zoom + cv.clientWidth / 2, (y - surfView.y) * surfView.zoom + cv.clientHeight / 2];
}
function surfHit(px, py) {
  const cv = surfCanvas(), x = (px - cv.clientWidth / 2) / surfView.zoom + surfView.x, y = (py - cv.clientHeight / 2) / surfView.zoom + surfView.y;
  for (const mk of surfMarks()) { // icons stand above their tile
    const [mx, my] = surfPoint(mk.at);
    if (Math.abs(mx - x) < 13 && y < my + 4 && y > my - 28) return mk.at;
  }
  for (let i = SURF.cols * SURF.rows - 1; i >= 0; i--) {
    const [cx, cy] = surfPoint(i), dx = Math.abs(x - cx), dy = Math.abs(y - cy) / SURF_SQUASH;
    if (dx <= SURF_R * 0.866 && dy <= SURF_R - dx * 0.577) return i;
  }
  return -1;
}

const surfSiteShown = s => !surfOp() ? s.kind === 'town' : (SURF_SITES[s.kind].known || surfSeen(s.at));

function surfMarks() {
  const m = surfMap(), op = surfOp(), out = [];
  for (const s of m.sites) if (surfSiteShown(s)) out.push({ at: s.at, kind: 'site', s });
  if (!op) { m.landings.forEach((at, k) => out.push({ at, kind: 'land', k })); return out; }
  out.push({ at: op.drop, kind: 'drop' });
  for (const c of op.jobs) out.push({ at: c.at, kind: 'job', c });
  for (const f of op.forces) if (surfKnown(f)) out.push({ at: f.at, kind: 'foe', f });
  out.push({ at: op.at, kind: 'lance' });
  return out;
}

function surfLabel(g, text, x, y, color = PALETTE.bone, size = 12) {
  g.font = `600 ${size}px "Saira Semi Condensed", "Arial Narrow", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.strokeStyle = 'rgba(8,9,18,.92)'; g.lineWidth = 3.5; g.strokeText(text, x, y);
  g.fillStyle = color; g.fillText(text, x, y);
}

function surfDrawMark(g, mk) {
  const [x, y] = surfPoint(mk.at), op = surfOp(), dark = SURF_INK.dark;
  const box = (ch, edge, fill = dark, ink = PALETTE.bone) => {
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(x, y + 2, 11, 5, 0, 0, 7); g.fill();
    surfPoly(g, [[x - 10, y - 20], [x + 10, y - 20], [x + 10, y], [x - 10, y]], fill, edge, 2);
    g.font = '700 13px "Saira Semi Condensed", "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = ink; g.fillText(ch, x, y - 9.5);
  };
  const under = op && op.at === mk.at && mk.kind !== 'lance';
  if (mk.kind === 'site') {
    const spec = SURF_SITES[mk.s.kind], done = surfCleared(mk.s);
    if (done && mk.s.kind !== 'depot') return;
    if (!under) box(spec.mark, done ? PALETTE.key : mk.s.kind === 'depot' ? surfColor(surfWorld().factions[mk.s.slot]) : PALETTE.bone);
    surfLabel(g, done ? 'Depot (held)' : mk.s.kind === 'town' ? mk.s.name : spec.name, x, y + 11, done ? PALETTE.key : PALETTE.bone);
  } else if (mk.kind === 'land') {
    const on = surfView.sel === mk.at;
    surfPoly(g, surfHexPts(x, y, 0.8), on ? 'rgba(255,214,46,.35)' : 'rgba(255,214,46,.14)', PALETTE.key, 2.5);
    box(String(mk.k + 1), PALETTE.key, on ? PALETTE.key : dark, on ? dark : PALETTE.key);
    surfLabel(g, `Zone ${mk.k + 1}`, x, y + 22, PALETTE.key);
  } else if (mk.kind === 'drop') {
    if (!under) box('D', PALETTE.key, dark, PALETTE.key);
    surfLabel(g, 'Dropship', x, y + 11, PALETTE.key);
  } else if (mk.kind === 'job') {
    surfPoly(g, surfHexPts(x, y, 0.86), 'rgba(255,129,33,.16)', PALETTE.signal, 2.5);
    const lift = under ? 26 : 0;
    surfPoly(g, [[x, y - 26 - lift], [x + 11, y - 13 - lift], [x, y - lift], [x - 11, y - 13 - lift]], PALETTE.signal, dark, 2);
    surfLabel(g, surfCap(mk.c.template), x, y + 14);
  } else if (mk.kind === 'foe') {
    const hostile = surfHostile(mk.f), col = hostile ? PALETTE.alert : PALETTE.bone;
    surfPoly(g, surfHexPts(x, y, 0.86), hostile ? 'rgba(255,47,85,.2)' : null, col, 2);
    box(String(surfFoeSize(mk.f)), dark, col, dark);
    surfLabel(g, SURF_FORCES[mk.f.kind].name, x, y + 12, hostile ? '#ff9aae' : PALETTE.bone);
  } else if (mk.kind === 'lance') {
    g.strokeStyle = PALETTE.key; g.lineWidth = 3;
    g.beginPath(); g.ellipse(x, y, 19, 10.5, 0, 0, 7); g.fillStyle = 'rgba(44,63,121,.85)'; g.fill(); g.stroke();
    // A small mech: legs, hull, head.
    g.fillStyle = dark; g.fillRect(x - 8, y - 24, 16, 26);
    g.fillStyle = PALETTE.key;
    g.fillRect(x - 6, y - 9, 4, 10); g.fillRect(x + 2, y - 9, 4, 10);
    g.fillRect(x - 10, y - 20, 20, 10); g.fillRect(x - 4, y - 25, 8, 5);
    g.fillStyle = dark; g.fillRect(x - 5, y - 17, 10, 3);
    surfLabel(g, 'Lance', x, y - 35, PALETTE.key, 13);
  }
}

// Battles are generated once per situation, for the numbers on the cards.
function surfPreview(t) {
  const op = surfOp(), key = [campaign.seed, op.world, surfWorld().ops, t.kind, t.id, t.at, op.at, op.prev, op.alert, lanceSize(), op.forces.map(f => f.at).join()].join('|');
  if (Object.keys(surfView.battles).length > 40) surfView.battles = {};
  return surfView.battles[key] ??= surfBattle(t).mission;
}
function surfFoeSize(f) {
  const key = ['n', campaign.seed, campaign.world, surfWorld().ops, f.id, lanceSize()].join('|');
  return surfView.sizes[key] ??= surfFoeCount(surfMission(surfSkirmish(f)));
}

function surfFoeText(mission) {
  const n = {};
  for (const [t] of mission.spawns) {
    if (!threatOf(t) && t !== 'bunker') continue;
    const k = t === 'tank' ? 'tank' : UNIT_TYPES[t].kind === 'mech' ? 'mech' : UNIT_TYPES[t].kind === 'structure' ? 'emplacement' : 'launcher';
    n[k] = (n[k] || 0) + 1;
  }
  return Object.entries(n).map(([k, v]) => surfPlural(v, k)).join(', ') || 'Unknown';
}
function surfLanceText() {
  const ids = lanceIds();
  const avg = ids.reduce((s, id) => s + (campaign.damage?.[id]?.parts?.torso?.share ?? 1), 0) / Math.max(1, ids.length);
  return `${surfPlural(ids.length, 'mech')}, ${Math.round(avg * 100)}% average`;
}

function surfGoal() {
  const op = surfOp();
  if (!op) return -1;
  return surfView.sel >= 0 && surfView.sel !== op.at ? surfView.sel : op.goal ?? -1;
}

function surfDraw() {
  const cv = surfCanvas();
  if (!cv || !cv.clientWidth) return;
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  surfClampView(w, h);
  const g = cv.getContext('2d'), m = surfMap(), op = surfOp(), world = surfWorld();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = SURF_INK.back; g.fillRect(0, 0, w, h);
  const z = surfView.zoom;
  g.setTransform(dpr * z, 0, 0, dpr * z, dpr * (w / 2 - surfView.x * z), dpr * (h / 2 - surfView.y * z));

  const layer = SURF_LAYERS[surfView.layer].prep?.();
  const reach = op && surfFree() ? surfReach() : new Set();
  const sight = op ? surfSight() : 0, scope = op ? surfScoutRange() : 0;
  const lit = i => !op || surfDist(i, op.at) <= sight || surfDist(i, op.drop) <= 1 || (op.scout >= 0 && surfDist(i, op.scout) <= scope);
  const known = i => !op || op.seen[i] === '1';
  const own = i => world.own[m.cells[i].d];

  for (let i = 0; i < m.cells.length; i++) {
    const c = m.cells[i], [x, y] = surfPoint(i), seen = known(i), water = c.t === 'water';
    let col = seen ? surfGroundColor(m, i) : mixHex(SURF_INK.fog, surfGroundColor(m, i), 0.12);
    if (layer && !water) col = seen || surfView.layer === 'control' ? mixHex(layer(i), col, 0.18) : mixHex(col, layer(i), 0.35);
    else if (seen && !water) col = mixHex(col, surfColor(own(i)), 0.07);
    if (seen && !lit(i)) col = mixHex(col, SURF_INK.fog, 0.38);
    if (reach.has(i) && i !== op.at) col = mixHex(col, '#c9a94a', layer ? 0.1 : 0.26);
    const depth = surfLiftOf(i) + 8, p = surfHexPts(x, y);
    surfPoly(g, [p[4], p[3], [p[3][0], p[3][1] + depth], [p[4][0], p[4][1] + depth]], mixHex(col, '#000000', 0.42));
    surfPoly(g, [p[3], p[2], [p[2][0], p[2][1] + depth], [p[3][0], p[3][1] + depth]], mixHex(col, '#000000', 0.58));
    surfPoly(g, p, col, SURF_INK.edge, 1.5);
    if (!seen) {
      if (c.v > 0.72 && !layer) { g.font = '600 13px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = SURF_INK.fogMark; g.fillText('?', x, y); }
      continue;
    }
    if (c.t === 'road') {
      g.strokeStyle = layer ? 'rgba(230,220,200,.3)' : 'rgba(214,200,176,.6)'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath();
      SURF_RING[i].forEach((o, k) => {
        if (o < 0 || !['road', 'ford'].includes(m.cells[o].t)) return;
        const a = SURF_CORNERS[(k + 1) % 6], b = SURF_CORNERS[(k + 2) % 6];
        g.moveTo(x, y); g.lineTo(x + (a[0] + b[0]) / 2, y + (a[1] + b[1]) / 2);
      });
      g.stroke(); g.lineCap = 'butt';
    } else if (SURF_PROPS[c.t] && !m.siteAt[i]) {
      g.globalAlpha = layer ? 0.45 : lit(i) ? 1 : 0.6;
      SURF_PROPS[c.t](g, x, y, c.v, col);
      g.globalAlpha = 1;
    }
  }

  // Borders over every tile, so raised ground never hides them.
  g.lineCap = 'round';
  for (let i = 0; i < m.cells.length; i++) {
    if (m.cells[i].t === 'water') continue;
    const [x, y] = surfPoint(i), p = surfHexPts(x, y, 0.9);
    SURF_RING[i].forEach((o, k) => {
      if (o < 0 || m.cells[o].t === 'water' || m.cells[o].d === m.cells[i].d) return;
      const a = p[(k + 1) % 6], b = p[(k + 2) % 6], front = own(o) !== own(i);
      if (!front && surfView.layer !== 'control') return;
      g.strokeStyle = front ? surfColor(own(i)) : 'rgba(230,235,245,.35)';
      g.globalAlpha = front && !known(i) ? 0.45 : 1;
      g.lineWidth = front ? 2.6 : 1.2;
      g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
      g.globalAlpha = 1;
    });
  }
  g.lineCap = 'butt';

  // Each power's name over the middle of its land.
  const marks = surfMarks().sort((a, b) => a.at - b.at || (a.kind === 'lance') - (b.kind === 'lance'));
  const busy = marks.map(mk => surfPoint(mk.at));
  for (const f of world.factions) {
    const mine = m.cells.map((_, i) => i).filter(i => own(i) === f && m.cells[i].t !== 'water');
    if (!mine.length) continue;
    const pts = mine.map(i => surfPoint(i, false));
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    // The spot nearest the middle that no marker covers.
    const crowd = ([x, y]) => Math.hypot(x - cx, y - cy) + busy.reduce((s, [bx, by]) => s + (Math.abs(bx - x) < 70 && Math.abs(by - y) < 34 ? 400 : 0), 0);
    const [lx, ly] = pts.reduce((best, p) => crowd(p) < crowd(best) ? p : best);
    g.globalAlpha = 0.9;
    surfLabel(g, surfShort(f).toUpperCase(), lx, ly, surfColor(f), 15);
    g.globalAlpha = 1;
  }

  if (op?.scout >= 0) for (let i = 0; i < m.cells.length; i++) if (surfDist(i, op.scout) === scope) surfPoly(g, surfHexPts(...surfPoint(i), 0.7), null, 'rgba(230,235,245,.25)', 1);

  const goal = surfGoal();
  if (goal >= 0 && surfFree()) {
    const { path } = surfRoute(op.at, goal);
    let left = op.moves, today = true, prev = surfPoint(op.at);
    g.lineCap = 'round';
    for (const i of path) {
      left -= surfCost(i);
      if (left < 0) today = false;
      const next = surfPoint(i);
      g.setLineDash(today ? [] : [7, 8]);
      for (const [col, wd] of [['rgba(8,9,18,.7)', 7], [PALETTE.key, 3.5]]) {
        g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(...prev); g.lineTo(...next); g.stroke();
      }
      prev = next;
    }
    g.setLineDash([]); g.lineCap = 'butt';
  }
  if (surfView.hover >= 0 && surfView.hover !== surfView.sel) surfPoly(g, surfHexPts(...surfPoint(surfView.hover), 0.92), 'rgba(230,235,245,.12)', 'rgba(230,235,245,.6)', 1.5);
  const sel = surfView.sel >= 0 ? surfView.sel : goal;
  if (sel >= 0) surfPoly(g, surfHexPts(...surfPoint(sel), 0.98), 'rgba(255,255,255,.14)', '#ffffff', 3);

  for (const mk of marks) surfDrawMark(g, mk);
}

// ---- Input --------------------------------------------------------------------------
function surfBind(cv) {
  const v = surfView;
  const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const zoomAt = (k, px, py) => {
    const w = cv.clientWidth, h = cv.clientHeight, before = v.zoom;
    const wx = (px - w / 2) / before + v.x, wy = (py - h / 2) / before + v.y;
    v.zoom = before * k; surfClampView(w, h);
    v.x = wx - (px - w / 2) / v.zoom; v.y = wy - (py - h / 2) / v.zoom;
    surfDraw();
  };
  v.zoomBy = k => zoomAt(k, cv.clientWidth / 2, cv.clientHeight / 2);
  v.touches.clear(); v.drag = null; v.pinch = null;
  cv.addEventListener('pointerdown', e => {
    if (e.isTrusted) cv.setPointerCapture?.(e.pointerId);
    const [x, y] = local(e);
    v.touches.set(e.pointerId, [x, y]);
    if (v.touches.size === 2) { const [a, b] = [...v.touches.values()]; v.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); v.drag = null; }
    else v.drag = { x, y, vx: v.x, vy: v.y, moved: false, slop: e.pointerType === 'mouse' ? 5 : 12 };
  });
  cv.addEventListener('pointermove', e => {
    const [x, y] = local(e);
    if (v.touches.has(e.pointerId)) v.touches.set(e.pointerId, [x, y]);
    if (v.pinch && v.touches.size === 2) {
      const [a, b] = [...v.touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (d > 0) { zoomAt(d / v.pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); v.pinch = d; }
      return;
    }
    if (v.drag) {
      const dx = x - v.drag.x, dy = y - v.drag.y;
      if (!v.drag.moved && Math.hypot(dx, dy) > v.drag.slop) v.drag.moved = true;
      if (v.drag.moved) { v.x = v.drag.vx - dx / v.zoom; v.y = v.drag.vy - dy / v.zoom; v.hover = -1; surfDraw(); }
    } else if (e.pointerType === 'mouse') {
      const hit = surfHit(x, y);
      if (hit !== v.hover) { v.hover = hit; surfDraw(); }
    }
  });
  const up = e => {
    v.touches.delete(e.pointerId);
    if (v.touches.size < 2) v.pinch = null;
    const d = v.drag; v.drag = null;
    if (d && !d.moved && e.type === 'pointerup') surfSelect(surfHit(...local(e)));
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (v.hover >= 0) { v.hover = -1; surfDraw(); } });
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-clamp(e.deltaY, -60, 60) * 0.004), ...local(e)); }, { passive: false });
}
addEventListener('resize', () => { if (surfCanvas()) surfDraw(); });

function surfSelect(i) {
  const op = surfOp();
  if (!op && !surfMap().landings.includes(i)) return;
  if (op && !surfFree()) return;
  // A second tap on the chosen hex marches there.
  if (op && i >= 0 && i === surfView.sel && i !== op.at && surfView.armed) { surfGo(i); return; }
  surfView.sel = i; surfView.armed = true;
  surfRefresh();
}
function surfGo(i) {
  const op = surfOp();
  if (!surfMarch(i) && op.goal === i) surfSay('No moves left today. End the day to march on.');
  surfView.sel = -1; surfView.armed = false;
  surfFollow();
  surfRefresh();
}
function surfFollow() {
  const cv = surfCanvas(), op = surfOp();
  if (!cv?.clientWidth || !op) return;
  const [x, y] = surfScreen(op.at);
  if (x < 60 || y < 90 || x > cv.clientWidth - 60 || y > cv.clientHeight - 60) surfLook(op.at);
}

// ---- Panels -------------------------------------------------------------------------
function surfScoutBtn(i) {
  const op = surfOp();
  return surfBtn('surf-scout', op.scout >= 0 ? 'Drone used today' : 'Scout with drone', { off: op.scout >= 0, choice: i });
}
function surfMarchBtn(i) {
  const op = surfOp(), route = surfRoute(op.at, i);
  if (!route.path.length) return '';
  const stuck = surfCost(route.path[0]) > op.moves;
  return surfBtn('surf-march', stuck ? 'No moves left' : 'March here', { main: true, off: stuck, choice: i });
}
const surfArriveText = i => { const r = surfRoute(surfOp().at, i); return r.path.length ? surfWhen(surfWalkDays(r.path)) : 'No route'; };

function surfFieldRows(t) {
  const f = surfField(t), back = surfBackup(t), rows = [];
  if (f.wear) rows.push(surfRow('They are cut off from supply', 'Foes start at 80%'));
  if (f.intel) rows.push(surfRow('You hold the high ground', 'Start with map intel'));
  if (back) rows.push(surfRow(`Second force ${surfHexes(surfDist(back.at, t.at))} away`, 'Reserve at ' + formatTime(RESERVE_AT.field), 'warn'));
  return rows.join('');
}

function surfJobPanel(c) {
  const op = surfOp(), here = c.at === op.at, m = surfMap(), ground = SURF_TERRAIN[m.cells[c.at].t];
  const late = !here && op.day + surfDaysTo(c.at) > c.until;
  const cut = surfCutOff(c.enemy, c.at);
  return surfHead(`${surfName(c.employer)} · ${surfCap(c.template)}`, c.name, `${CONTRACT_RISKS[c.risk].name} · ${surfLeft(c)}`, c.risk === 'high' ? 'warn' : '')
    + surfFacts(surfFact('Pay', formatCredits(c.pay)), surfFact('Arrive', here ? 'In position' : surfArriveText(c.at), late ? 'bad' : ''),
      surfFact('Ground', ground.name), surfFact('Garrison', surfPlural(c.foes, 'foe'), 'bad'))
    + (here ? surfFieldRows(c) : '')
    + surfActs(here ? surfBtn('surf-fight', 'Start contract', { main: true, contract: c.id, off: !hireable(c.employer) }) : surfMarchBtn(c.at) + surfScoutBtn(c.at))
    + surfNote(`Win: ${m.names[m.cells[c.at].d]} passes from ${surfName(c.enemy)} to ${surfName(c.employer)}.${cut && !here ? ' The garrison is cut off from supply.' : ''}`);
}

const SURF_SITE_TEXT = {
  town: 'Repairs, trade and recruits. Refills supply.',
  wreck: 'Strip it for scrap or pull one module.',
  ruins: 'Rare tech inside. Fight the guard, or dig and risk a charge.',
  depot: 'Take it to refill supply here and cut off its owner for ' + SURF.seize + ' days.',
};
function surfSitePanel(s) {
  const op = surfOp(), here = s.at === op.at, spec = SURF_SITES[s.kind], owner = surfOwner(s.at), done = surfCleared(s);
  const title = `${s.name} ${spec.name.toLowerCase()}`;
  const act = (id, label, main) => surfBtn('surf-act', label, { choice: id, main, off: !surfCan(id, s) });
  let sub = '', tone = '', body = '', acts = '';
  if (s.kind === 'town') {
    const ok = surfFriendly(owner);
    sub = ok ? 'Friendly · refills supply' : 'Hostile · gates shut'; tone = ok ? '' : 'bad';
    if (here && ok) {
      const o = surfOffers(s), fix = surfRepairOffer();
      acts = act('repair', fix.cost ? `${fix.full ? 'Repair' : 'Patch'} lance · ${repairLabel(fix.cost)}` : 'Lance intact', fix.cost > 0)
        + (o.item ? act('buy', `${ITEMS[o.item].name} · ${formatCredits(o.price)}`) : '')
        + (o.crew ? act('hire', `Hire ${o.crew.name}, ${o.crew.role} · ${formatCredits(o.crew.hire)}`) : '');
    }
  } else if (done) sub = s.kind === 'depot' ? 'Held · refills supply' : 'Cleared';
  else if (here) {
    if (s.kind === 'wreck') acts = act('salvage', 'Pull a module', true) + act('scrap', 'Strip for scrap');
    else {
      body = surfFieldRows(s);
      acts = act('guard', s.kind === 'depot' ? 'Seize the depot' : 'Fight the guard', true) + (s.kind === 'ruins' ? act('dig', 'Dig · 50% chance') : '');
    }
  }
  const holder = s.kind === 'depot' ? surfWorld().factions[s.slot] : owner;
  return surfHead(`${surfName(holder)} · ${spec.name}`, title, sub, tone)
    + (here ? '' : surfFacts(surfFact('Arrive', surfArriveText(s.at)), surfFact('Ground', SURF_TERRAIN[surfMap().cells[s.at].t].name)))
    + body + surfActs(here ? acts : surfMarchBtn(s.at) + surfScoutBtn(s.at))
    + (done || (here && s.kind === 'town' && acts) ? '' : surfNote(SURF_SITE_TEXT[s.kind]));
}

function surfFoePanel(f) {
  const spec = SURF_FORCES[f.kind], hostile = surfHostile(f);
  return surfHead(`${surfName(f.f)} · ${spec.name}`, `${surfShort(f.f)} ${spec.name.toLowerCase()}`, hostile ? (spec.hunts ? 'Hunting you' : 'Hostile') : 'Will let you pass', hostile ? 'bad' : '')
    + surfFacts(surfFact('Their force', surfPlural(surfFoeSize(f), 'foe'), 'bad'), surfFact('Doctrine', DOCTRINES[f.doc]?.name ?? 'Unknown'),
      surfFact('Supply', surfCutOff(f.f, f.at) ? 'Cut off' : 'Supplied'), surfFact('Arrive', surfArriveText(f.at)))
    + surfActs(surfMarchBtn(f.at));
}

function surfJobList() {
  const op = surfOp();
  if (!op.jobs.length) return surfNote(op.battles >= SURF.battles ? 'Employers have no more work this landing. Head home.' : 'No contracts posted. New work comes with the days.');
  return `<div class="surf-list">${[...op.jobs].sort((a, b) => surfDaysTo(a.at) - surfDaysTo(b.at)).map(c =>
    `<button class="surf-item" data-action="surf-pick" data-choice="${c.at}"><i></i><span><b>${c.name}</b><small>${surfCap(c.template)} · ${CONTRACT_RISKS[c.risk].name} · ${surfArriveText(c.at)}</small></span><em>${formatCredits(c.pay)}</em></button>`).join('')}</div>`;
}

function surfHerePanel() {
  const op = surfOp(), m = surfMap(), job = op.jobs.find(c => c.at === op.at), s = surfSiteAt(op.at);
  const log = op.log[0] ? `<div class="surf-log" role="status">${op.log[0]}</div>` : '';
  const resume = op.goal != null && op.goal !== op.at ? surfActs(surfBtn('surf-march', `Resume march · ${surfArriveText(op.goal)}`, { main: true, choice: op.goal, off: !surfRoute(op.at, op.goal).path.length || surfCost(surfRoute(op.at, op.goal).path[0]) > op.moves })) : '';
  const warn = op.day + surfDaysTo(op.drop) >= SURF.days - 1 && op.at !== op.drop ? surfRow('Time is short', `Dropship: ${surfArriveText(op.drop)}`, 'warn') : '';
  let top;
  if (job) top = surfJobPanel(job);
  else if (s && (s.kind === 'town' || !surfCleared(s))) top = surfSitePanel(s);
  else if (op.at === op.drop) top = surfHead(`${m.names[m.cells[op.at].d]} · Dropship`, 'Choose where to march');
  else top = surfHead(`${surfName(surfOwner(op.at))} · ${m.names[m.cells[op.at].d]}`, SURF_TERRAIN[m.cells[op.at].t].name)
    + surfActs(surfBtn('surf-pick', `Dropship · ${surfArriveText(op.drop)}`, { choice: op.drop }) + surfScoutBtn(op.at));
  const lift = op.at === op.drop ? surfActs(surfBtn('surf-lift', 'Lift off and end operation', { main: op.battles >= SURF.battles })) : '';
  const work = `<h2>Contracts</h2>${surfJobList()}`;
  return log + warn + resume + top + (op.battles >= SURF.battles ? lift + work : work + lift);
}

function surfLandPanel() {
  const m = surfMap(), w = surfWorld(), i = surfView.sel, last = surfState().last;
  const k = m.landings.indexOf(i), owner = surfOwner(i);
  const town = m.sites.filter(s => s.kind === 'town').sort((a, b) => surfDist(a.at, i) - surfDist(b.at, i))[0];
  const report = last?.world === campaign.world ? surfNote(`${last.forced ? `Forced extraction cost ${formatCredits(last.fine)} and hull.` : 'Lifted off.'} ${surfPlural(last.days, 'day')}, ${last.won} of ${surfPlural(last.battles, 'battle')} won, ${formatCredits(last.earned)} earned.`) : '';
  return report + surfHead(`${BIOMES[m.biome]?.name ?? 'Surface'} · held by ${surfShort(w.holder)}`, 'Choose a landing zone')
    + `<div class="surf-picks">${m.landings.map((at, j) => `<button class="secondary${at === i ? ' on' : ''}" data-action="surf-pick" data-choice="${at}" aria-pressed="${at === i}">Zone ${j + 1}</button>`).join('')}</div>`
    + surfFacts(surfFact('District', m.names[m.cells[i].d]), surfFact('Host', surfShort(owner)),
      surfFact('Nearest town', surfHexes(surfDist(town.at, i))), surfFact('Operation', `${SURF.days} days`))
    + surfActs(surfBtn('surf-land', `Land at zone ${k + 1}`, { main: true, choice: i }))
    + `<h2>Powers</h2>${w.factions.map(f => surfRow(`<i class="surf-dot" style="background:${surfColor(f)}"></i>${surfName(f)}`, `${w.own.filter(o => o === f).length} of ${w.own.length}`)).join('')}`
    + surfNote(`${surfName(owner)} hosts this landing. Other powers' patrols will stop you.`);
}

function surfPanel() {
  const op = surfOp();
  if (!op) return surfLandPanel();
  const i = surfView.sel;
  if (i < 0 || i === op.at) return surfHerePanel();
  const m = surfMap(), close = `<button class="surf-close" data-action="surf-pick" data-choice="-1" aria-label="Close">×</button>`;
  const job = op.jobs.find(c => c.at === i), foe = op.forces.find(f => f.at === i && surfKnown(f)), s = surfSiteAt(i);
  let body;
  if (foe) body = surfFoePanel(foe);
  else if (job) body = surfJobPanel(job);
  else if (s && surfSiteShown(s)) body = surfSitePanel(s);
  else if (i === op.drop) body = surfHead('Your ship', 'Dropship', 'Refills supply · lift off here') + surfFacts(surfFact('Arrive', surfArriveText(i)), surfFact('Days left', SURF.days - op.day + 1)) + surfActs(surfMarchBtn(i));
  else {
    const t = SURF_TERRAIN[m.cells[i].t], seen = surfSeen(i);
    body = surfHead(`${surfName(surfOwner(i))} · ${m.names[m.cells[i].d]}`, seen ? t.name : 'Unscouted ground', seen && t.high ? 'High ground · intel for nearby fights' : '')
      + surfFacts(surfFact('Arrive', surfArriveText(i)), surfFact('Move cost', seen ? (t.cost ?? 'Impassable') : '?'))
      + surfActs(surfMarchBtn(i) + surfScoutBtn(i));
  }
  const past = op.log.length ? `<div class="surf-past"><h2>Field log</h2>${op.log.map(l => `<div>${l}</div>`).join('')}</div>` : '';
  return close + body + past;
}

function surfContact() {
  const op = surfOp(), f = surfFoe();
  if (!f) return '';
  const m = surfMap(), spec = SURF_FORCES[f.kind], mission = surfPreview(f), field = surfField(f), toll = surfTollCost(f);
  const many = f.kind === 'hunter' ? '' : 's';
  const verb = f.ambush ? `intercept${many} your lance` : `block${many} the ${m.cells[f.at].t === 'ford' ? 'ford' : 'way'}`;
  const owe = op.moves < SURF.withdraw ? ' next day' : '';
  return `<div class="surf-modal"><section class="surf-card" role="dialog" aria-label="Contact">
    ${surfHead(`Day ${op.day} · ${m.names[m.cells[f.at].d]}`, `${surfName(f.f)} ${spec.name.toLowerCase()} ${verb}`)}
    ${surfFacts(surfFact('Their force', surfFoeText(mission), 'bad'), surfFact('Doctrine', DOCTRINES[mission.doctrine]?.name ?? 'Unknown'),
      surfFact('Battlefield', LAYOUTS[mission.layout]?.name ?? SURF_TERRAIN[m.cells[f.at].t].name), surfFact('Your approach', `From the ${surfCompass(field.approach)}`))}
    <div class="surf-rows">${surfFieldRows(f)}${surfRow('Salvage rights', formatCredits(mission.reward))}${surfRow('Your lance', surfLanceText())}</div>
    <div class="surf-three">${surfBtn('surf-fight', 'Fight', { main: true, contract: f.id })}${surfBtn('surf-withdraw', `Withdraw · ${SURF.withdraw} moves${owe}`)}${surfBtn('surf-toll', `Pay toll · ${formatCredits(toll)}`, { off: campaign.credits < toll })}</div>
  </section></div>`;
}

function surfBar() {
  const op = surfOp(), w = worldById(campaign.world);
  const stat = (label, value, tone = '', cls = '') => `<div class="surf-stat ${tone} ${cls}"><small>${label}</small><b>${value}</b></div>`;
  const title = `<h1>${w.name}</h1>`;
  if (!op) return `${title}<div class="surf-stats">${stat('Holder', surfShort(worldHolder(w.id)))}${stat('Won', campaign.contractsWon)}${stat('Credits', formatCredits(campaign.credits))}</div>`;
  const pips = Array.from({ length: SURF.alertMax }, (_, k) => `<i${k < op.alert ? ' class="on"' : ''}></i>`).join('');
  const max = Math.max(surfDayMoves(), op.moves), idle = op.moves < 1;
  return `${title}<div class="surf-stats">
    ${stat('Day', `${op.day}<span>/${SURF.days}</span>`, op.day > SURF.days - 3 ? 'warn' : '')}
    ${stat('Moves', `${op.moves}<span>/${max}</span>`)}
    ${stat('Supply', `${op.supply}<span> d</span>`, op.supply === 0 ? 'bad' : op.supply <= 2 ? 'warn' : '')}
    ${stat('Alert', `<span class="surf-pips" role="img" aria-label="${op.alert} of ${SURF.alertMax}">${pips}</span>`)}
    ${stat('Credits', formatCredits(campaign.credits), '', 'wide')}</div>
    <div class="surf-turn"><button class="secondary" data-action="surf-camp" title="Spend ${SURF.camp} moves: patch the lance, lower alert"${surfCanCamp() ? '' : ' disabled'}>Camp</button>
    <button class="${idle ? 'start-button' : 'secondary surf-end'}" data-action="surf-end"${surfFree() ? '' : ' disabled'}>End day</button></div>`;
}
const surfLayerBar = () => Object.entries(SURF_LAYERS).filter(([, l]) => l.orbit || surfOp()).map(([id, l]) =>
  `<button data-action="surf-layer" data-choice="${id}" aria-pressed="${surfView.layer === id}">${l.name}</button>`).join('');

function surfEventScreen() {
  const op = surfOp(), e = SURF_EVENTS[op.event], f = surfOwner(op.at);
  const face = e.who === 'crew'
    ? `<img class="talk-portrait" src="${crewPortraitSrc({ name: e.title, origin: f, role: op.event })}" alt="${e.title}" width="280" height="380">`
    : talkPortraitHtml({ factionId: f, kind: 'event' });
  showScreen(`
    <p class="kicker"><span>Day ${op.day} · ${surfMap().names[surfMap().cells[op.at].d]}</span><em>Encounter</em></p>
    <h1>${e.title}</h1>
    ${talkSceneHtml({ factionId: f })}
    <div class="talk-plate surf-talk">${face}
      <div class="talk-copy">
        <article class="info-card fr">${e.line}</article>
        ${cardGrid(statCard('Credits', formatCredits(campaign.credits)) + statCard('Supply', surfPlural(op.supply, 'day')) + statCard('Moves', op.moves) + statCard(surfShort(f), surfStanding(f)))}
        <div class="talk-choices">${e.choices.map((ch, i) => surfBtn('surf-choose', ch.label, { main: i === 0, choice: i, off: !surfAfford(ch) })).join('')}</div>
      </div>
    </div>`, true);
}

function showSurface() {
  if (mode !== 'run') return;
  phase = 'brief';
  fromBriefing = false;
  const op = surfOp(), m = surfMap();
  if (campaign.contract?.surface) { campaign.contract = null; saveRun(); } // backed out of a briefing
  const key = `${campaign.seed}:${campaign.world}:${op ? surfWorld().ops : 'orbit'}`;
  if (surfView.key !== key) Object.assign(surfView, { key, sel: op ? -1 : m.landings[0], fresh: true, hover: -1, armed: false });
  if (!op && !SURF_LAYERS[surfView.layer].orbit) surfView.layer = 'terrain';
  if (op?.event) return surfEventScreen();
  showScreen(`${runNav('surface')}
    <div class="surf">
      <header class="surf-bar">${surfBar()}</header>
      <div class="surf-body">
        <div class="surf-stage">
          <canvas class="surf-map" aria-label="Surface map of ${worldById(campaign.world).name}"></canvas>
          <div class="surf-layers" role="group" aria-label="Map layer">${surfLayerBar()}</div>
          <div class="surf-zoom"><button data-action="surf-zoom" data-choice="in" aria-label="Zoom in">+</button><button data-action="surf-zoom" data-choice="out" aria-label="Zoom out">−</button></div>
          <div class="surf-legend">${surfLegend()}</div>
        </div>
        <aside class="surf-side">${surfPanel()}</aside>
      </div>
      <div class="surf-over">${surfContact()}</div>
    </div>`, true);
  const cv = surfCanvas();
  if (!cv) return;
  surfBind(cv);
  if (surfView.fresh) {
    const fit = surfFit(cv.clientWidth, cv.clientHeight);
    surfView.zoom = Math.max(fit, cv.clientWidth < 600 ? (op ? 0.85 : 0.62) : 0.6);
    if (op && surfView.zoom > fit) surfLook(surfView.sel >= 0 ? surfView.sel : op.at);
    else { [surfView.x, surfView.y] = SURF_MID; if (!op && surfView.zoom > fit) surfLook(surfView.sel); }
    surfView.fresh = false;
  }
  surfDraw();
}

// Redraws in place, keeping the canvas and the camera.
function surfRefresh() {
  const op = surfOp(), root = dialog.querySelector('.surf');
  const key = `${campaign.seed}:${campaign.world}:${op ? surfWorld().ops : 'orbit'}`;
  if (!root || op?.event || key !== surfView.key) return showSurface();
  const put = (sel, html) => { root.querySelector(sel).innerHTML = html; };
  put('.surf-bar', surfBar()); put('.surf-layers', surfLayerBar()); put('.surf-legend', surfLegend());
  put('.surf-side', surfPanel()); put('.surf-over', surfContact());
  surfDraw();
}

// The List sub-tab while an operation runs: the posted work, each leading to its hex.
function showSurfList() {
  const op = surfOp(), m = surfMap(), w = worldById(campaign.world);
  const cards = op.jobs.map(c => `
    <article class="contract fr" data-kind="${FACTIONS[c.employer].kind}" data-template="${c.template}">
      <p class="kicker"><span>${surfName(c.employer)}</span><em>${c.template}</em></p>
      <h3>${c.name}</h3>
      <p>vs ${surfName(c.enemy)}${contractTags({ mission: c, chain: c.chain })}</p>
      <p class="summary">${m.names[m.cells[c.at].d]} · ${c.at === op.at ? 'in position' : surfArriveText(c.at).toLowerCase()} · ${surfLeft(c)}</p>
      <p class="pay">Pay <b>${formatCredits(c.pay)}</b></p>
      <button class="start-button" data-action="surf-show" data-contract="${c.id}">Show on map</button>
    </article>`).join('');
  showScreen(`
    <p class="kicker"><span>Contract Run</span><em>${campaign.contractsWon} won</em></p>
    ${runNav('starmap')}
    <header class="run-head"><div><h1>${w.name}</h1>
      <p class="conditions">${surfName(worldHolder(w.id))} · Day ${op.day} of ${SURF.days}</p></div>
      <button class="run-logo" data-action="logo" aria-label="Logo" title="Logo">${logoShieldHtml()}</button></header>
    <div class="run-status">${statCard('Credits', formatCredits(campaign.credits))}${shipStripHtml()}</div>
    <h2>Contracts on the ground</h2>
    ${cards ? `<div class="board">${cards}</div>` : '<article class="info-card fr">No contracts posted right now.</article>'}`, true);
}

const surfJumpNote = () => surfOp() ? `<div class="surf-jump"><article class="info-card fr">Your lance is on the ground. Lift off from the dropship to jump.</article>
  <button class="secondary" data-action="surface">Back to surface</button></div>` : '';

const surfThen = fn => b => { fn(b.dataset); surfFollow(); surfRefresh(); };
const SURFACE_ACTIONS = {
  // People come in through the map; startRun() and showStarMap() still open the list.
  'new-run': () => { if (loadRun()) showModeSelect('new-run'); else { startRun(); showSurface(); } },
  'new-run-now': () => { startRun(); showSurface(); },
  'continue-run': () => { continueRun(); showSurface(); },
  travel: b => { if (travelTo(b.dataset.world)) showSurface(); else showJump(); },
  surface: () => showSurface(),
  'surf-land': b => { surfLand(+b.dataset.choice); showSurface(); },
  'surf-pick': b => {
    const i = +b.dataset.choice;
    surfView.sel = i; surfView.armed = false;
    const cv = surfCanvas(), op = surfOp();
    if (i >= 0 && cv?.clientWidth) {
      surfLook(i);
      if (op) { // frame both ends of the route when they fit
        const [ax, ay] = surfPoint(op.at), [bx, by] = surfPoint(i);
        if (Math.abs(ax - bx) * surfView.zoom < cv.clientWidth - 100 && Math.abs(ay - by) * surfView.zoom < cv.clientHeight - 160) { surfView.x = (ax + bx) / 2; surfView.y = (ay + by) / 2; }
      }
    }
    surfRefresh();
  },
  'surf-show': b => {
    const c = surfOp()?.jobs.find(j => j.id === b.dataset.contract);
    showSurface();
    if (c && surfFree()) SURFACE_ACTIONS['surf-pick']({ dataset: { choice: c.at } });
  },
  'surf-march': b => surfGo(+b.dataset.choice),
  'surf-scout': surfThen(d => surfScout(+d.choice)),
  'surf-layer': b => { if (SURF_LAYERS[b.dataset.choice]) surfView.layer = b.dataset.choice; surfRefresh(); },
  'surf-zoom': b => surfView.zoomBy?.(b.dataset.choice === 'in' ? 1.25 : 0.8),
  'surf-end': surfThen(() => { surfView.sel = -1; surfEndDay(); }),
  'surf-camp': surfThen(() => { surfView.sel = -1; surfCamp(); }),
  'surf-lift': surfThen(() => surfLift()),
  'surf-withdraw': surfThen(() => surfWithdraw()),
  'surf-toll': surfThen(() => surfToll()),
  'surf-choose': b => { surfChoose(+b.dataset.choice); showSurface(); },
  'surf-fight': b => { if (surfEngage(b.dataset.contract ?? surfOp()?.contact)) { surfView.sel = -1; showBriefing(); } },
  'surf-act': b => {
    if (surfAct(b.dataset.choice) && b.dataset.choice === 'guard') { surfView.sel = -1; showBriefing(); }
    else surfRefresh();
  },
};
