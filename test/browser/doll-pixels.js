// Browser-only pixel gate for the damage diagrams. Evaluate in a page with a battle in play
// (paste into the console, or CDP Runtime.evaluate). Puts the Hare into known damage and heat
// states, refreshes the real HUD, then samples its cell's canvas where each state should show,
// and checks every cell holds its diagram, name and figures. Restores the Hare after.
(() => {
  const u = playerUnits().find(o => o.type === 'hare');
  if (!u) return 'DOLL_PIXELS_FAIL no hare in play';
  if (typeof partFrame !== 'function' || !document.querySelector('#cards canvas.doll')) return 'DOLL_PIXELS_FAIL no wireframe diagrams in the cells';
  const saved = JSON.stringify(u.body), savedOverride = u.heatOverride, savedSilent = u.silent;
  const b = u.body;
  b.parts.armL.hp = 0; b.parts.armL.state = 'destroyed';
  b.parts.armR.hp = 0; b.parts.armR.state = 'severed';
  b.parts.legL.hp = b.parts.legL.max * 0.4;
  b.modules.sensor.hp = 0;
  b.modules.actR.hot = true;
  b.modules.actL.jammed = 1;
  for (const part of Object.values(b.parts)) { part.critAt = -Infinity; part.heat = 0; }
  b.parts.torso.armor.front = 60; b.parts.legR.armor.front = 0;
  u.heatOverride = true; u.silent = true;
  updateHud();

  const card = [...document.querySelectorAll('#cards .card')].find(c => unitInSlot(+c.dataset.slot) === u);
  const canvas = card.querySelector('canvas.doll'), context = canvas.getContext('2d');
  let img = context.getImageData(0, 0, canvas.width, canvas.height);
  const k = canvas.width / DOLL.w;
  const at = (x, y) => { const i = (Math.floor(y * k) * img.width + Math.floor(x * k)) * 4; return [...img.data.slice(i, i + 4)]; };
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const near = (px, color, slack = 14) => px[3] > 200 && color.every((c, i) => Math.abs(c - px[i]) < slack);
  const fill = (color, strength) => rgb(color).map((c, i) => c * strength + rgb(DOLL.track)[i] * (1 - strength));
  const lum = px => 0.299 * px[0] + 0.587 * px[1] + 0.114 * px[2];
  const inside = (x, y, pts) => { let hit = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi) hit = !hit; } return hit; };
  const inPart = (part, x, y) => dollShapes('hare')[part].some(pts => inside(x, y, pts));
  // A point inside the part, near relative height fy, preferring the horizontal middle of the frame.
  const point = (part, fx, fy) => {
    const [x, y, w, h] = partFrame('hare', part), tx = x + w * fx, ty = y + h * fy;
    if (inPart(part, tx, ty)) return [tx, ty];
    for (let r = 0.15; r <= Math.max(w, h); r += 0.15)
      for (let a = 0; a < 16; a++) {
        const px = tx + Math.cos(a * Math.PI / 8) * r, py = ty + Math.sin(a * Math.PI / 8) * r;
        if (inPart(part, px, py)) return [px, py];
      }
    return [tx, ty];
  };
  const pip = (part, i) => {
    const [x, y, w, h] = partFrame('hare', part), step = DOLL.pipSize + 1, cols = Math.max(1, Math.floor((w - 1) / step));
    const count = Object.values(BODIES.hare.modules).filter(m => m.part === part).length;
    return [x + (w - Math.min(cols, count) * step + 1) / 2 + (i % cols) * step + DOLL.pipSize / 2, y + h * 0.36 + Math.floor(i / cols) * step + DOLL.pipSize / 2];
  };
  // Outline pixels of every box of a part.
  const outlined = (part, hex) => dollShapes('hare')[part].reduce((n, pts) => n + pts.reduce((m, [x0, y0], i) => {
    const [x1, y1] = pts[(i + 1) % pts.length];
    for (let t = 0; t <= 1; t += 0.05) if (near(at(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t), rgb(hex), 40)) m++;
    return m;
  }, 0), 0) > 6;
  // Just inside a torso box's left edge, against a point nearer that box's middle.
  const rimGain = (part, fx, fy) => { const [x, y] = point(part, fx, fy); return lum(at(x + 0.6, y)) - lum(at(x + 1.6, y)); };
  const scan = (part, pred, y0 = 0, y1 = 1) => {
    const [x, y, w, h] = partFrame('hare', part);
    for (let py = y + h * y0; py <= y + h * y1; py += 0.25)
      for (let px = x; px <= x + w; px += 0.25)
        if (inPart(part, px, py) && pred(at(px, py), px, py)) return true;
    return false;
  };

  const checks = [
    ['torso full', scan('torso', px => near(px, fill(DOLL.ok, DOLL.fill)), 0.7, 1)],
    ['torso outline ok', outlined('torso', DOLL.ok)],
    ['armL destroyed', scan('armL', px => near(px, rgb(DOLL.dead)))],
    ['armL outline alert', outlined('armL', DOLL.mark)],
    ['armR severed: hollow', scan('armR', px => px[3] === 0)],
    ['armR severed: outline', outlined('armR', DOLL.gone)],
    ['legL worn: low fill', scan('legL', px => near(px, fill(DOLL.worn, DOLL.wornFill)), 0.7, 1)],
    ['legL worn: empty top', scan('legL', px => near(px, rgb(DOLL.track)), 0, 0.35)],
    [`torso armor rim +${rimGain('torso', 0.085, 0.66).toFixed(0)}`, rimGain('torso', 0.085, 0.66) > 25], // a row below the pips
    ['reactor pip', near(at(...pip('torso', 0)), rgb(DOLL.pip))],
    ['sensor lost pip', near(at(...pip('torso', 1)), rgb(DOLL.lost))],
    ['actR hot pip', near(at(...pip('legR', 0)), rgb(DOLL.hot))],
    ['jammed pip', near(at(...pip('legL', 0)), rgb(DOLL.jammed))],
    ['no crit flash', !scan('torso', px => near(px, rgb(DOLL.crit), 12))],
    ['OVR, SIL and flare flags', [...card.querySelectorAll('.flags span')].map(s => s.textContent).join() === `PWR ${Math.ceil(ultWait(u))},OVR,SIL,FLR ${u.body.modules.flares.ammo}`],
  ];
  const within = (a, r) => a.left >= r.left - 0.5 && a.right <= r.right + 0.5 && a.top >= r.top - 0.5 && a.bottom <= r.bottom + 0.5;
  for (const c of document.querySelectorAll('#cards .card')) {
    const box = c.getBoundingClientRect(), doll = c.querySelector('canvas.doll').getBoundingClientRect(), head = c.querySelector('.head');
    checks.push(['cell ' + c.dataset.slot + ' diagram inside', doll.width >= 40 && within(doll, box)]);
    checks.push(['cell ' + c.dataset.slot + ' name not cut off', head.scrollWidth <= head.clientWidth]);
    checks.push(['cell ' + c.dataset.slot + ' figures inside', [...c.querySelectorAll('.read > *')].every(el => !el.getBoundingClientRect().width || within(el.getBoundingClientRect(), box))]);
  }

  b.parts.torso.critAt = missionTime;
  updateHud();
  img = context.getImageData(0, 0, canvas.width, canvas.height);
  checks.push(['crit flash', scan('torso', px => near(px, rgb(DOLL.crit), 60))]);

  u.body = JSON.parse(saved); u.heatOverride = savedOverride; u.silent = savedSilent;
  updateHud();
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return failed.length ? 'DOLL_PIXELS_FAIL ' + failed.join('; ') : `DOLL_PIXELS_OK ${checks.length} checks`;
})();
