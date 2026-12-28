// Pixel gate for quadruped and hexapod damage diagrams. Draws the real paperdoll
// onto a canvas and checks each leg is a filled pad, front above back, left left of right.
(() => {
  if (typeof drawPaperdoll !== 'function' || typeof partFrame !== 'function') return 'QUAD_DOLL_PIXELS_FAIL no paperdoll';
  const paint = type => {
    const stats = UNIT_TYPES[type];
    const u = { id: 1, type, team: 0, stats, body: buildBody(type, stats, stockFit(type)) };
    const canvas = document.createElement('canvas');
    canvas.width = DOLL.w * 4; canvas.height = DOLL.h * 4;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(4, 0, 0, 4, 0, 0);
    drawPaperdoll(ctx, u);
    return { canvas, img: ctx.getImageData(0, 0, canvas.width, canvas.height) };
  };
  const lit = (img, x, y) => {
    const k = 4, px = Math.floor(x * k), py = Math.floor(y * k);
    if (px < 0 || py < 0 || px >= img.width || py >= img.height) return false;
    const i = (py * img.width + px) * 4;
    return img.data[i + 3] > 80 && img.data[i] + img.data[i + 1] + img.data[i + 2] > 80;
  };
  const pad = (type, img, id) => {
    const [x, y, w, h] = partFrame(type, id);
    let n = 0, sx = 0, sy = 0;
    for (let py = y; py <= y + h; py += 0.25)
      for (let px = x; px <= x + w; px += 0.25)
        if (lit(img, px, py)) { n++; sx += px; sy += py; }
    return n ? { n, x: sx / n, y: sy / n } : { n: 0, x: x + w / 2, y: y + h / 2 };
  };
  const checks = [];
  const quad = paint('kit048'), hex = paint('kit088');
  const q = Object.fromEntries(['legFL', 'legFR', 'legBL', 'legBR', 'torso'].map(id => [id, pad('kit048', quad.img, id)]));
  const h = Object.fromEntries(['legFL', 'legFR', 'legML', 'legMR', 'legBL', 'legBR', 'torso'].map(id => [id, pad('kit088', hex.img, id)]));
  for (const [id, p] of Object.entries(q)) checks.push([`quad ${id} pad`, p.n >= 8]);
  for (const [id, p] of Object.entries(h)) checks.push([`hex ${id} pad`, p.n >= 8]);
  checks.push(['quad front above back', q.legFL.y + 8 < q.legBL.y && q.legFR.y + 8 < q.legBR.y]);
  checks.push(['quad left of right', q.legFL.x + 6 < q.legFR.x && q.legBL.x + 6 < q.legBR.x]);
  checks.push(['quad torso between', q.torso.y > q.legFL.y && q.torso.y < q.legBL.y]);
  checks.push(['hex three rows', h.legFL.y + 8 < h.legML.y && h.legML.y + 8 < h.legBL.y]);
  checks.push(['hex left of right', h.legFL.x + 6 < h.legFR.x && h.legML.x + 6 < h.legMR.x && h.legBL.x + 6 < h.legBR.x]);
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return failed.length ? 'QUAD_DOLL_PIXELS_FAIL ' + failed.join('; ') : `QUAD_DOLL_PIXELS_OK ${checks.length} checks`;
})();
