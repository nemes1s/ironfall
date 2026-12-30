#!/usr/bin/env node
// A surface operation in real Chrome, desktop and phone: land, tap a hex, drag the map,
// march, end a day, meet a force and fight, with layout and pixel checks on the way.
//   node test/browser/surface.js [dir]   → SURFACE_OK; with a dir, keeps the captures there
const fs = require('fs'), os = require('os'), path = require('path');
const { openBrowser, sleep } = require('./run');
const { decodePng } = require('../png');

const SIZES = [[1280, 800, 'desktop'], [390, 844, 'phone']];

// Installed in the page.
function helpers() {
  const q = s => document.querySelector(s);
  const box = el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const hit = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
  window.S = {
    press: s => { const el = q(s); if (!el || el.disabled) return false; el.click(); return true; },
    act: a => S.press(`[data-action="${a}"]`),
    ptr: (type, x, y) => {
      const cv = q('.surf-map'), r = cv.getBoundingClientRect();
      cv.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', clientX: r.left + x, clientY: r.top + y, bubbles: true, isPrimary: true }));
    },
    tap: i => { surfLook(i); surfDraw(); const [x, y] = surfScreen(i); S.ptr('pointerdown', x, y); S.ptr('pointerup', x, y); return surfView.sel; },
    box: s => box(q(s)),
    layout: () => {
      const bad = [];
      for (const b of dialog.querySelectorAll('.surf button, .run-subtabs button')) {
        const r = box(b);
        if (!r.w) continue;
        if (r.h < 39.5 || r.w < 39.5) bad.push(`${b.textContent.trim()} is ${Math.round(r.w)}x${Math.round(r.h)}`);
        if (r.x < -1 || r.x + r.w > innerWidth + 1) bad.push(`${b.textContent.trim()} off screen`);
        if (b.scrollWidth > b.clientWidth + 2) bad.push(`${b.textContent.trim()} overflows`);
      }
      const parts = ['.surf-bar h1', '.surf-stats', '.surf-turn', '.run-subtabs', '#options-button'].filter(q);
      parts.forEach((a, i) => parts.slice(i + 1).forEach(b => { if (hit(box(q(a)), box(q(b)))) bad.push(`${a} over ${b}`); }));
      const stats = q('.surf-stats');
      if (stats.scrollWidth > stats.clientWidth + 2) bad.push('stats overflow');
      const side = box(q('.surf-side')), nav = box(q('.run-tabs')), map = box(q('.surf-map'));
      if (side.y + side.h > nav.y + 1) bad.push('panel under the tabs');
      if (map.h < 240) bad.push(`map only ${Math.round(map.h)}px tall`);
      if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll');
      return bad;
    },
  };
}

function census({ w, bpp, px }, r) {
  const out = { yellow: 0, orange: 0, red: 0, teal: 0, lit: 0, all: 0, colors: new Set() };
  for (let y = Math.ceil(r.y); y < r.y + r.h - 1; y += 2) for (let x = Math.ceil(r.x); x < r.x + r.w - 1; x += 2) {
    const i = (y * w + x) * bpp, R = px[i], G = px[i + 1], B = px[i + 2];
    out.all++;
    out.colors.add((R >> 4) << 8 | (G >> 4) << 4 | B >> 4);
    if (R + G + B > 150) out.lit++;
    if (R > 230 && G > 190 && B < 90) out.yellow++;
    if (R > 230 && G > 110 && G < 150 && B < 70) out.orange++;
    if (R > 230 && G < 70 && B > 60 && B < 110) out.red++;
    const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
    if (d > 30 && max === G || d > 30 && max === B && G > R) {
      const h = 60 * (max === G ? (B - R) / d + 2 : (R - G) / d + 4), s = d / 255 / (1 - Math.abs((max + min) / 255 - 1));
      if (s > 0.25 && h > 140 && h < 200) out.teal++;
    }
  }
  return out;
}
const differ = (a, b) => { let n = 0; for (let i = 0; i < a.px.length; i += a.bpp * 7) if (Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 2] - b.px[i + 2]) > 24) n++; return n; };

async function play([width, height, name], dir, check) {
  const b = await openBrowser({ width, height, scale: 1, gpu: false });
  const ev = code => b.evaluate(code);
  const shot = async label => { await sleep(80); const f = path.join(dir, `${name}-${label}.png`); await b.shot(f); return decodePng(f); };
  const fits = async label => { const bad = await ev('S.layout()'); check(`${label}: ${bad.join(', ')}`, !bad.length); };
  try {
    await b.load();
    await ev(`(${helpers})(); startRun(5); campaign.credits = 2340; saveRun(); showModeSelect(); 1`);
    check('continue opens the map', await ev(`S.act('continue-run') && !!document.querySelector('.surf-map')`));
    await fits('landing');
    const map = await ev(`S.box('.surf-map')`), side = await ev(`S.box('.surf-side')`);
    check('panel placement', name === 'desktop' ? side.x >= map.x + map.w - 1 : side.y >= map.y + map.h - 1);
    let c = census(await shot('1-landing'), map);
    check(`landing map drawn (${c.colors.size} colours, ${c.lit} lit)`, c.colors.size > 40 && c.lit > c.all * 0.2);
    check('landing zones marked', c.yellow > 20);
    check(`teal pixels ${c.teal}`, c.teal < 10);

    check('tap picks a landing zone', await ev(`S.tap(surfMap().landings[1]) === surfMap().landings[1]`));
    check('land', await ev(`S.act('surf-land') && surfOp()?.at === surfMap().landings[1]`));
    await fits('landed');
    await shot('2-landed');

    // Drag pans and does not select.
    check('drag pans', await ev(`(() => { surfView.zoom = 1.8; surfLook(100); surfDraw(); const x = surfView.x;
      S.ptr('pointerdown', 150, 150); S.ptr('pointermove', 110, 150); S.ptr('pointerup', 110, 150);
      const moved = surfView.x > x && surfView.sel === -1; surfView.zoom = ${name === 'desktop' ? 1.05 : 0.85}; return moved; })()`));

    await ev(`window.keep = surfOp().forces; surfOp().forces = []; surfOp().calm = true; 1`);
    const target = await ev(`(() => { const op = surfOp(); const t = [...surfReach()].filter(i => !surfSiteAt(i)).sort((a, b) => surfDist(b, op.at) - surfDist(a, op.at))[0]; return S.tap(t) === t ? t : -1; })()`);
    check('tap selects a hex', target >= 0);
    await fits('selected');
    c = census(await shot('3-route'), await ev(`S.box('.surf-map')`));
    check(`route drawn (${c.yellow})`, c.yellow > 60);
    check('march', await ev(`S.act('surf-march') && surfOp().at === ${target} && surfOp().moves < SURF.moves`));
    check('end day', await ev(`S.act('surf-end') && surfOp().day === 2 && /2\\s*\\/14/.test(document.querySelector('.surf-stats').textContent)`));

    // A mid-operation scene for the eye and the overlays.
    await ev(`(() => { const op = surfOp(); op.forces = keep; op.alert = 2; op.supply = 5; surfReveal(op.at, 7);
      const job = op.jobs[0]; surfReveal(job.at, 2);
      const spot = surfMap().cells.map((_, i) => i).find(i => surfDist(i, job.at) === 2 && surfDist(i, op.at) > 2 && surfCost(i) < 3 && !surfSiteAt(i));
      op.forces[0].at = spot; surfLook(op.at); surfRefresh(); })(); 1`);
    await ev(`S.press('.surf-item')`);
    await fits('contract');
    const terrain = await shot('4-contract');
    c = census(terrain, await ev(`S.box('.surf-map')`));
    check(`contract marked (${c.orange})`, c.orange > 15);
    check(`enemy marked (${c.red})`, c.red > 10);
    for (const l of ['control', 'supply', 'threat']) {
      await ev(`S.press('[data-choice="${l}"]')`);
      const img = await shot(`5-${l}`);
      check(`${l} layer repaints`, differ(terrain, img) > 500);
    }
    await ev(`S.press('[data-choice="terrain"]')`);

    await ev(`(() => { const t = surfMap().sites.find(s => s.kind === 'town'); const op = surfOp(); op.forces = []; op.prev = op.at; op.at = t.at; surfView.sel = -1; surfLook(t.at); surfRefresh(); })(); 1`);
    check('town offers repair', await ev(`!!document.querySelector('[data-choice="repair"]')`));
    await fits('town');
    await shot('6-town');

    await ev(`surfOp().event = 'convoy'; showSurface(); 1`);
    await sleep(400);
    check('event portrait', await ev(`document.querySelector('.talk-portrait')?.naturalWidth > 0`));
    await shot('7-event');
    check('event resolves', await ev(`S.act('surf-choose') && !surfOp().event`));

    await ev(`S.press('.run-subtabs [data-action="starmap"]')`);
    await shot('8-list');
    check('list leads back', await ev(`S.act('surf-show') && !!document.querySelector('.surf-map')`));

    // Engage: march at a force two hexes off.
    check('contact', await ev(`(() => { const op = surfOp(); op.moves = 6;
      const at = surfMap().cells.map((_, i) => i).find(i => surfDist(i, op.at) === 3 && surfRoute(op.at, i).cost <= 6 && !surfSiteAt(i));
      const f = surfSpawn('column', surfWorld().factions.find(x => x !== op.host), at);
      surfSpawn('patrol', f.f, surfNear(at).find(i => surfCost(i) < 9 && surfDist(i, op.at) > 3) ?? at);
      surfRefresh(); S.tap(at); S.act('surf-march'); return !!op.contact && !!document.querySelector('.surf-card'); })()`));
    await fits('contact');
    const card = await ev(`S.box('.surf-card')`);
    check('contact card on screen', card.y >= 0 && card.y + card.h <= height);
    await shot('9-contact');
    check('fight opens briefing', await ev(`S.act('surf-fight') && !!document.querySelector('[data-action="deploy"]')`));
    check('deploy', await ev(`S.act('deploy') && phase === 'play'`));
    await sleep(300);
    await ev(`for (const o of objectives) if (o.primary) o.status = 'done'; endMission(true); 1`);
    check('debrief returns to the map', await ev(`S.act('surface') && !!document.querySelector('.surf-map') && surfOp().battles === 1`));

    if (name === 'desktop') for (const w of ['nightwell', 'tidemark', 'anvilreach', 'ironvale']) {
      await ev(`campaign.surface = surfBlank(); campaign.world = '${w}'; refreshBoard(); showSurface(); 1`);
      await shot(`w-${w}`);
    }
    check(`page errors ${b.errors.join('; ')}`, !b.errors.length);
  } catch (e) { check(`threw ${e.message}`, false); }
  finally { await b.close(); }
}

(async () => {
  const keep = process.argv[2], dir = keep || fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-surface-'));
  fs.mkdirSync(dir, { recursive: true });
  const failures = []; let count = 0;
  for (const size of SIZES) await play(size, dir, (what, ok) => { count++; if (!ok) failures.push(`${size[2]} ${what}`); });
  if (!keep) fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures.length ? `SURFACE_FAIL ${failures.length}/${count}: ${failures.join(' | ')}` : `SURFACE_OK ${count} checks`);
  process.exit(failures.length ? 1 : 0);
})();
