// Browser-only gate for the HUD look and layout. Evaluate on a freshly loaded page (CDP
// Runtime.evaluate with awaitPromise, or paste into the console) at any window size. Checks
// computed styles, real boxes and canvas pixels: fonts, flat frames, screens that leave the
// lance in view, panels that fit without overlapping, ground that stays clickable around
// them, muted terrain, and key-yellow selection ring and range ring.
(async () => {
  await document.fonts.ready;
  const checks = [];
  const check = (what, ok) => checks.push([what, !!ok]);
  const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const loaded = family => [...document.fonts].some(f => f.family.includes(family) && f.status === 'loaded');
  const unflat = () => [...document.querySelectorAll('body *')].filter(el => {
    const s = getComputedStyle(el);
    return s.borderTopLeftRadius !== '0px' || s.borderBottomRightRadius !== '0px' || s.boxShadow !== 'none';
  }).map(el => el.id || el.className || el.tagName);
  const $ = selector => document.querySelector(selector);
  const HUD = ['#status', '#minimap', '#cmds', '#tasks', '#cards .card'];
  const absent = HUD.filter(s => !$(s));
  if (absent.length) return 'STYLE_PIXELS_FAIL no ' + absent.join(', ');
  const shown = el => el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden';
  const compact = matchMedia('(max-width: 700px), (max-height: 520px)').matches;

  showBriefing();
  await frame(); await document.fonts.ready;
  check('UI face loaded', loaded('Saira') && getComputedStyle(document.body).fontFamily.startsWith('"Saira'));
  check('briefing flat: ' + unflat().join(','), !unflat().length);
  for (const s of HUD) check(s + ' hidden behind screens', getComputedStyle($(s)).visibility === 'hidden');
  const panel = dialog.getBoundingClientRect();
  if (innerWidth > 700) {
    check('briefing column on the right', panel.left >= innerWidth * 0.3 && panel.right >= innerWidth - 20);
    for (const u of playerUnits()) {
      const [sx, sy] = toScreen(u.x, u.y), x = (sx - camera.x) * camera.zoom, y = (sy - camera.y) * camera.zoom;
      check(u.type + ' visible beside the briefing', x > 0 && x < panel.left && y > 0 && y < innerHeight);
    }
  } else check('briefing fills a phone', panel.width >= innerWidth - 20);

  // Screens open at their top, and no title runs under the Options button.
  const clearOfOptions = what => {
    const o = $('#options-button').getBoundingClientRect(), range = document.createRange();
    check(what + ' opens at its top', overlay.scrollTop === 0);
    for (const title of dialog.querySelectorAll('h1, .kicker > *')) {
      range.selectNodeContents(title);
      const under = [...range.getClientRects()].some(r => r.right > o.left && r.left < o.right && r.bottom > o.top && r.top < o.bottom);
      check(`${what} "${title.textContent}" clear of Options`, !under);
    }
  };
  clearOfOptions('briefing');
  for (const title of ['Mission complete', 'Campaign complete']) { showScreen(`<h1>${title}</h1>`); clearOfOptions('debrief'); }

  showLab(); // the tallest screen: its plate must reach as far as it scrolls
  check(`lab plate covers its content ${dialog.offsetHeight}/${dialog.scrollHeight}`, dialog.offsetHeight >= dialog.scrollHeight - 1);
  check('lab plate fills the screen height', dialog.offsetHeight >= innerHeight - 1);
  check('lab offers a refit button per mech', dialog.querySelectorAll('[data-action="refit"]').length === ROSTER.length);
  for (const c of dialog.querySelectorAll('canvas.doll')) {
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    let inked = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 40) inked++;
    check(`lab diagram of the ${c.dataset.type} drawn (${inked}px)`, inked > 500);
  }
  showRefit('hare');
  check(`refit plate covers its content ${dialog.offsetHeight}/${dialog.scrollHeight}`, dialog.offsetHeight >= dialog.scrollHeight - 1);
  for (const b of dialog.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width && r.height) check('refit button 40px+: ' + (b.dataset.action || b.textContent.trim()), r.height >= 40);
  }
  check('refit names the fitted gun', dialog.textContent.includes('Light machine gun'));
  check('refit hangar has a diagram', !!dialog.querySelector('canvas.doll[data-type="hare"]'));
  check('refit hangar has a mount bay per hare mount', dialog.querySelectorAll('[data-action="pick-mount"]').length === Object.keys(BODIES.hare.mounts).length);
  check('refit store and shop cards sit in the hangar', dialog.querySelectorAll('.mod').length > 0);
  const plate = dialog.getBoundingClientRect();
  for (const el of dialog.querySelectorAll('.hangar .mount, .hangar .mod, .hangar canvas.doll')) {
    const r = el.getBoundingClientRect();
    if (r.width) check('refit ' + (el.dataset.mount || el.dataset.action || el.className) + ' inside the plate',
      r.left >= plate.left - 0.5 && r.right <= plate.right + 0.5);
  }
  clearOfOptions('refit');
  for (const c of dialog.querySelectorAll('canvas.doll')) {
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    let inked = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 40) inked++;
    check(`refit diagram of the ${c.dataset.type || 'bay'} drawn (${inked}px)`, inked > 500);
  }
  for (const pip of dialog.querySelectorAll('.pips i')) {
    const r = pip.getBoundingClientRect();
    if (r.width <= r.height) { check('upgrade pips are bars, not boxes like a missing glyph', false); break; }
  }
  overlay.scrollTop = overlay.scrollHeight; // leaving a scrolled screen
  showBriefing();
  check('briefing after a scrolled lab opens at its top', overlay.scrollTop === 0);

  phase = 'play'; overlay.hidden = true;
  const u = playerUnits()[0];
  selected = new Set([u.id]);
  camera.zoom = 1;
  const centreOn = (x, y) => { const [sx, sy] = toScreen(x, y), [w, h] = viewSpan(); camera.x = sx - w / 2; camera.y = sy - h / 2; clampCamera(); };
  centreOn(u.x, u.y);
  updateHud();
  await frame();
  for (const s of HUD) check(s + ' back in battle', shown($(s)));
  check('battle flat: ' + unflat().join(','), !unflat().length);
  check('counters in four cells', document.querySelectorAll('#status span').length === 4);

  // UI blues: average the chrome tokens, and the selected card fill the player actually sees.
  const rgbOf = css => {
    css = css.trim();
    const hex = css.match(/^#([0-9a-f]{6})$/i);
    if (hex) return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16));
    const srgb = css.match(/^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
    if (srgb) return [1, 2, 3].map(i => Math.round(+srgb[i] * 255));
    const n = css.match(/[\d.]+/g);
    return n ? n.slice(0, 3).map(Number) : null;
  };
  const satOf = ([r, g, b]) => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    return d ? d / (1 - Math.abs(max + min - 1)) : 0;
  };
  const chromaOf = ([r, g, b]) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  const root = getComputedStyle(document.documentElement);
  const chrome = ['--black', '--glass', '--line', '--mute', '--deep'].map(name => rgbOf(root.getPropertyValue(name)));
  const meanS = chrome.reduce((a, rgb) => a + satOf(rgb), 0) / chrome.length;
  check(`UI blue mean saturation ${meanS.toFixed(3)}`, chrome.every(Boolean) && meanS <= 0.42);
  const fill = rgbOf(getComputedStyle($('#cards .card.selected') || $('#cards .card'), '::before').backgroundColor);
  check(`card fill chroma ${fill ? chromaOf(fill).toFixed(3) : 'none'}`, fill && chromaOf(fill) <= 0.22);

  // A cell under every warning its mech can raise at once: flags inside it, whole, and clear of the figure.
  for (const card of document.querySelectorAll('#cards .card')) {
    const flags = card.querySelector('.flags');
    const u = unitInSlot(+card.dataset.slot);
    flags.innerHTML = '<span class="ovr">OVR</span><span class="sil">SIL</span><span class="lck">LOCK</span>'
      + (modulesWith(u, 'cm').length ? '<span class="ovr">HOLD</span>' + chargesLeft(u).map(({ kind, ammo }) => `<span class="cm">${CM_FLAG[kind]} ${ammo}</span>`).join('') : '')
      + (launchersOf(u).length ? '<span class="rkt">RKT 12</span>' : '');
    const box = card.getBoundingClientRect();
    const figure = card.querySelector('strong').getBoundingClientRect(), gauge = card.querySelector('.heat').getBoundingClientRect();
    const hits = (r, q) => q.width && r.left < q.right - 0.5 && q.left < r.right - 0.5 && r.top < q.bottom - 0.5 && q.top < r.bottom - 0.5;
    const bad = [...flags.children].filter(flag => {
      const r = flag.getBoundingClientRect();
      return r.left < box.left || r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5 || r.height > 16 || hits(r, figure) || hits(r, gauge);
    }).map(flag => flag.textContent);
    check(`cell ${card.dataset.slot} fits every flag: ${bad.join(',')}`, !bad.length);
  }

  // Panels: inside the window, none on top of another, buttons big enough to tap.
  const boxes = ['#status', '#window', '#cmds', '#tasks', '#options-button', '#cards']
    .map(s => [s, $(s).getBoundingClientRect()]).filter(([, r]) => r.width);
  for (const [name, r] of boxes) check(name + ' inside the window', r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5);
  boxes.forEach(([a, r], i) => boxes.slice(i + 1).forEach(([b, q]) =>
    check(`${a} clear of ${b}`, r.right <= q.left + 0.5 || q.right <= r.left + 0.5 || r.bottom <= q.top + 0.5 || q.bottom <= r.top + 0.5)));
  for (const b of document.querySelectorAll('#cmds button')) {
    const r = b.getBoundingClientRect();
    check(b.dataset.cmd + ' button 40px+ and label fits', r.width >= 40 && r.height >= 40 && b.scrollWidth <= b.clientWidth);
    const range = document.createRange();
    for (const node of b.childNodes) if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
      range.selectNodeContents(node);
      check(b.dataset.cmd + ' label on one line', range.getClientRects().length === 1);
    }
  }
  check('objectives fit their box', $('#tasks').scrollHeight <= $('#tasks').clientHeight + 1);
  for (const s of document.querySelectorAll('#status span')) check('counter fits', s.scrollWidth <= s.clientWidth + 1);

  if (!compact) { // the data tab swaps the map for the selected mech
    const tab = $('[data-tab="data"]');
    tab.click(); updateHud();
    check('data tab shows the mech', shown($('#data')) && !shown($('#minimap')) && $('#data-text').textContent.includes('Torso'));
    for (const p of playerUnits()) { // each mech's kit makes its own number of rows
      selected = new Set([p.id]); updateHud();
      check(p.type + ' data table fits the window', $('#data-text').getBoundingClientRect().bottom <= $('#window').getBoundingClientRect().bottom);
    }
    selected = new Set([u.id]); updateHud();
    $('[data-tab="map"]').click();
  }

  // Every walkable tile can be brought out from under the panels and clicked.
  const covered = [];
  for (const zoom of [ZOOM_MIN, ZOOM_MAX]) {
    camera.zoom = zoom;
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      if (!isWalkable(tx, ty)) continue;
      const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
      centreOn(x, y);
      const [sx, sy] = toScreen(x, y), at = document.elementFromPoint((sx - camera.x) * zoom, (sy - camera.y) * zoom);
      if (at !== canvas) covered.push(`${tx},${ty}@${zoom} ${at?.closest('[id]')?.id}`);
    }
  }
  check(`ground clear of the panels: ${covered.length} covered ${covered.slice(0, 3).join(' ')}`, !covered.length);

  // Terrain is muted so marks stand out: little colour in the painted ground.
  const ground = groundCanvas.getContext('2d').getImageData(0, 0, groundCanvas.width, groundCanvas.height).data;
  let chroma = 0, n = 0;
  for (let i = 0; i < ground.length; i += 4 * 97, n++) chroma += Math.max(ground[i], ground[i + 1], ground[i + 2]) - Math.min(ground[i], ground[i + 1], ground[i + 2]);
  check(`ground muted, mean chroma ${(chroma / n).toFixed(1)}`, chroma / n < 18);

  camera.zoom = 1;
  centreOn(u.x, u.y);
  await frame();
  // Canvas pixels: is there key yellow within a pixel of this ground point? (null: off screen)
  const view = canvas.getContext('2d');
  const keyAt = (wx, wy) => {
    const [sx, sy] = toScreen(wx, wy), k = camera.zoom * pixelRatio;
    const x = Math.round((sx - camera.x) * k), y = Math.round((sy - camera.y) * k);
    if (x < 1 || y < 1 || x >= view.canvas.width - 1 || y >= view.canvas.height - 1) return null;
    const { data } = view.getImageData(x - 1, y - 1, 3, 3);
    return Array.from({ length: 9 }, (_, p) => data[p * 4] - data[p * 4 + 2] > 60 && data[p * 4 + 1] - data[p * 4 + 2] > 50).some(Boolean);
  };
  const around = radius => Array.from({ length: 360 }, (_, i) => keyAt(u.x + radius * Math.cos(i * PI / 180), u.y + radius * Math.sin(i * PI / 180))).filter(d => d !== null);
  const ring = around(statsOf(u).size * 1.3), lit = ring.filter(Boolean).length; // the sprite hides part of it
  check(`selection ring yellow ${lit}/${ring.length}`, ring.length > 300 && lit >= ring.length * 0.5);
  const range = around(statsOf(u).range), dashed = range.filter(Boolean).length; // dashes [12, 10]
  check(`range ring dashed yellow ${dashed}/${range.length}`, range.length > 100 && dashed >= range.length * 0.35 && dashed <= range.length * 0.9);

  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return failed.length ? 'STYLE_PIXELS_FAIL ' + failed.join('; ') : `STYLE_PIXELS_OK ${checks.length} checks`;
})();
