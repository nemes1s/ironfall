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

  // Leave-screen buttons stay on screen: opening a tall lab/yard/refit/map must not
  // hide Briefing / Lab / Yard / Deploy below the fold, and scrolling content must
  // not take those buttons away.
  const leaveNavInView = async what => {
    const nav = dialog.querySelector('.screen-nav');
    check(what + ' has leave-screen nav', !!nav);
    if (!nav) return;
    const buttons = [...nav.querySelectorAll('button')];
    check(what + ' leave-screen nav has buttons', buttons.length > 0);
    const inView = el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height >= 40 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5
        && r.left >= -0.5 && r.right <= innerWidth + 0.5;
    };
    const clearOfOpt = el => {
      const o = $('#options-button').getBoundingClientRect(), r = el.getBoundingClientRect();
      return !(r.right > o.left && r.left < o.right && r.bottom > o.top && r.top < o.bottom);
    };
    overlay.scrollTop = 0;
    await frame();
    for (const b of buttons) {
      const name = b.textContent.trim();
      check(`${what} ${name} in view without scrolling`, inView(b));
      check(`${what} ${name} clear of Options`, clearOfOpt(b));
    }
    if (overlay.scrollHeight > innerHeight + 8) {
      overlay.scrollTop = overlay.scrollHeight;
      await frame();
      for (const b of buttons) {
        check(`${what} ${b.textContent.trim()} stays in view after scroll`, inView(b));
      }
      overlay.scrollTop = 0;
      await frame();
    }
  };

  showModeSelect();
  await frame();
  check('mode select offers campaign and a contract run', dialog.textContent.includes('Campaign') && dialog.textContent.includes('Contract Run'));
  check('mode select offers Logo beside Heraldry', !!dialog.querySelector('[data-action="logo"]') && !!dialog.querySelector('[data-action="heraldry"]'));
  {
    const campaignCard = [...dialog.querySelectorAll('.mode-card')].find(card => card.querySelector('h2')?.textContent === 'Campaign');
    check('mode select keeps Heraldry and Logo out of the Campaign card', !!campaignCard && !campaignCard.querySelector('[data-action="heraldry"]') && !campaignCard.querySelector('[data-action="logo"]'));
    check('mode select names Play and Company', [...dialog.querySelectorAll('h2')].some(h => h.textContent === 'Play') && [...dialog.querySelectorAll('h2')].some(h => h.textContent === 'Company'));
  }
  {
    const shield = dialog.querySelector('.logo-shield');
    const r = shield?.getBoundingClientRect();
    check('mode select draws the Logo shield', !!shield && r.width >= 64 && r.height >= 72);
    check('Logo shield uses the worn field fill', shield?.querySelector('path')?.getAttribute('fill') === '#e6ebf5');
  }
  for (const b of dialog.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width && r.height) check('mode button 40px+: ' + (b.dataset.action || b.textContent.trim()), r.height >= 40);
  }
  showLogo();
  await frame();
  check('Logo constructor is open', dialog.querySelector('h1')?.textContent === 'Logo');
  check('Logo constructor lists locked parts', [...dialog.querySelectorAll('button[disabled]')].some(b => /locked/.test(b.textContent)));
  await leaveNavInView('logo');
  showModeSelect();
  await frame();
  startRun(1);
  await frame();
  check('star map names the start world', dialog.textContent.includes('Ashfall'));
  check('star map shows the ship strip', !!dialog.querySelector('.ship-strip .ship-hull'));
  check('star map lists three contracts', dialog.querySelectorAll('[data-action="take"]').length === 3);
  check('star map nests diplomacy off the board', !dialog.querySelector('[data-action="petition"]') && !!dialog.querySelector('[data-action="diplomacy"]'));
  {
    const cards = [...dialog.querySelectorAll('.contract')];
    const summaries = cards.map(card => (card.querySelector('.summary')?.textContent ?? '').trim());
    const briefs = campaign.board.map(c => c.mission.summary);
    check('star map contract cards show mission summaries', summaries.length === 3 && summaries.every((s, i) => s === briefs[i] && s.length > 20));
  }
  // A long employer (Glasswater Free Ports) wraps on a minimum-width card and must
  // not shove that card's title, pay or button off the row the other two share.
  {
    const employers = ['orun', 'glasswater', 'sablewake'];
    campaign.board.forEach((c, i) => { c.employer = employers[i]; });
    showStarMap();
    await frame();
    const board = dialog.querySelector('.board');
    const prev = board.style.cssText;
    board.style.gridTemplateColumns = 'repeat(3, 220px)';
    await frame();
    const cards = [...board.querySelectorAll('.contract')];
    const tops = sel => cards.map(card => card.querySelector(sel).getBoundingClientRect().top);
    const spread = ys => Math.max(...ys) - Math.min(...ys);
    const row = (what, sel) => {
      const d = spread(tops(sel));
      check(`contract ${what} aligned (${d.toFixed(1)}px)`, cards.length === 3 && d <= 1);
    };
    const wrapped = cards[1].querySelector('.kicker span').getBoundingClientRect().height
      > cards[0].querySelector('.kicker span').getBoundingClientRect().height + 2;
    check('long employer name wraps on a 220px card', wrapped);
    row('employer labels', '.kicker em');
    row('titles', 'h3');
    row('summaries', '.summary');
    row('pay', '.pay');
    row('buttons', '[data-action="take"]');
    board.style.cssText = prev;
    showStarMap();
    await frame();
  }
  check(`star map plate covers its content ${dialog.offsetHeight}/${dialog.scrollHeight}`, dialog.offsetHeight >= dialog.scrollHeight - 1);
  check('star map plate fills the screen height', dialog.offsetHeight >= innerHeight - 1);
  await leaveNavInView('star map');
  for (const b of dialog.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width && r.height) check('star map button 40px+: ' + (b.dataset.action || b.textContent.trim()), r.height >= 40);
  }
  {
    dialog.querySelector('[data-action="take"]').click();
    await frame();
    check('take contract opens talk', !!dialog.querySelector('[data-choice="take-hire"]'));
    check('take contract talk names the employer', dialog.querySelector('h1')?.textContent === FACTIONS[campaign.board[0].employer].name);
    showStarMap();
    await frame();
  }
  {
    const id = localPowers()[0];
    openFactionTalk(id, 'petition');
    await frame();
    const img = dialog.querySelector('img.talk-portrait');
    const scene = dialog.querySelector('img.talk-scene');
    check('talk plate has a portrait image', !!img);
    check('talk plate has a faction scene', !!scene);
    const paintProbe = async (el, label) => {
      if (!el) return;
      if (!el.complete) await new Promise(done => { el.onload = done; el.onerror = done; });
      await frame();
      let unique = 0, range = 0;
      try {
        const probe = document.createElement('canvas');
        probe.width = el.naturalWidth; probe.height = el.naturalHeight;
        const ctx = probe.getContext('2d');
        ctx.drawImage(el, 0, 0);
        const data = ctx.getImageData(0, 0, probe.width, probe.height).data;
        const seen = new Set();
        let min = 255, max = 0;
        for (let i = 0; i < data.length; i += 4) {
          seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
          const v = data[i] + data[i + 1] + data[i + 2];
          if (v < min) min = v;
          if (v > max) max = v;
        }
        unique = seen.size;
        range = max - min;
      } catch {
        unique = 0;
        range = 0;
      }
      check(`${label} is not an empty box (range ${range})`, range > 40);
      check(`${label} is painted, not primitive fills (unique ${unique})`, unique >= 1500);
    };
    if (img) {
      const r = img.getBoundingClientRect();
      check(`talk portrait box ${Math.round(r.width)}x${Math.round(r.height)}`, r.width >= 120 && r.height >= 160);
      check('talk portrait file loaded', img.naturalWidth >= 400 && img.naturalHeight >= 400);
      await paintProbe(img, 'talk portrait');
    }
    if (scene) {
      const r = scene.getBoundingClientRect();
      check(`talk scene box ${Math.round(r.width)}x${Math.round(r.height)}`, r.width >= 240 && r.height >= 80);
      check('talk scene file loaded', scene.naturalWidth >= 480 && scene.naturalHeight >= 270);
      await paintProbe(scene, 'talk scene');
    }
    showStarMap();
    await frame();
  }
  enterCampaign();
  showBriefing();
  await frame(); await document.fonts.ready;
  check('briefing shows the ship strip', !!dialog.querySelector('.ship-strip .ship-hull'));
  check('briefing shows a lance chip per mech', dialog.querySelectorAll('.lance-strip .chip').length === ROSTER.length);
  check('briefing situation sits on an info card', !!dialog.querySelector('.info-card'));
  check('briefing objectives are cards', dialog.querySelectorAll('.obj-card').length === currentMission().objectives.length);
  {
    const cards = [...dialog.querySelectorAll('.obj-card, .pay-card, .stat-card, .info-card')];
    const box = dialog.getBoundingClientRect();
    for (const card of cards) {
      const r = card.getBoundingClientRect();
      check('briefing card fits the plate', r.left >= box.left - 1 && r.right <= box.right + 1 && r.width > 0);
    }
    if (innerWidth <= 700) {
      const objs = [...dialog.querySelectorAll('.obj-card')].map(el => el.getBoundingClientRect());
      check('phone briefing wraps objective cards', objs.length >= 2 && Math.abs(objs[0].top - objs[1].top) < 2 && objs[1].left > objs[0].left + 8);
    }
  }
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
  await leaveNavInView('briefing');
  phase = 'play'; overlay.hidden = true; togglePause();
  await frame();
  {
    const help = [...dialog.querySelectorAll('.help-card')].filter(shown);
    check('pause help is a card grid: ' + help.length, help.length >= 6);
    const box = dialog.getBoundingClientRect();
    for (const card of help) {
      const r = card.getBoundingClientRect();
      check('pause help card fits', r.height >= 64 && r.left >= box.left - 1 && r.right <= box.right + 1);
    }
    if (help.length >= 2) {
      const a = help[0].getBoundingClientRect(), b = help[1].getBoundingClientRect();
      check('pause help cards share a row', Math.abs(a.top - b.top) < 2 && b.left > a.left + 8);
    }
  }
  togglePause();
  showBriefing();
  await frame();
  for (const title of ['Mission complete', 'Campaign complete']) { showScreen(`<h1>${title}</h1>`); clearOfOptions('debrief'); }

  showLab(); // the tallest screen: its plate must reach as far as it scrolls
  check(`lab plate covers its content ${dialog.offsetHeight}/${dialog.scrollHeight}`, dialog.offsetHeight >= dialog.scrollHeight - 1);
  check('lab plate fills the screen height', dialog.offsetHeight >= innerHeight - 1);
  await leaveNavInView('lab');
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
  await leaveNavInView('refit');
  check('refit names the fitted gun', dialog.textContent.includes('Light machine gun'));
  check('refit hangar has a diagram', !!dialog.querySelector('canvas.doll[data-type="hare"]'));
  check('refit hangar has a slot per hare mount, legs as one', dialog.querySelectorAll('[data-action="pick-mount"]').length === Object.keys(BODIES.hare.mounts).length - 1);
  check('refit module cards sit in the hangar', dialog.querySelectorAll('.rf-offer').length > 0);
  const plate = dialog.getBoundingClientRect();
  for (const el of dialog.querySelectorAll('.hangar .rf-slot, .hangar .rf-offer, .hangar canvas.doll')) {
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
  showShipYard();
  await frame();
  check(`yard plate covers its content ${dialog.offsetHeight}/${dialog.scrollHeight}`, dialog.offsetHeight >= dialog.scrollHeight - 1);
  await leaveNavInView('yard');
  check('yard shows a hull diagram', !!dialog.querySelector('.ship-hull'));
  check('yard has a mount bay per ship mount', dialog.querySelectorAll('[data-action="ship-mount"]').length === Object.keys(SHIPS.skiff.mounts).length);
  check('yard offers hulls for sale', dialog.querySelectorAll('[data-action="buy-ship"]').length === Object.values(SHIPS).filter(s => s.price > 0).length);
  const hullIds = Object.keys(SHIPS);
  check('yard draws a diagram per hull', hullIds.every(id => dialog.querySelector(`.ship-hull[data-hull="${id}"]`)));
  const ink = {};
  for (const id of hullIds) {
    const svg = dialog.querySelector(`.ship-hull[data-hull="${id}"]`);
    if (!svg) continue;
    const css = getComputedStyle(document.documentElement);
    const paint = new XMLSerializer().serializeToString(svg)
      .replace(/var\(--key\)/g, css.getPropertyValue('--key').trim())
      .replace(/var\(--line\)/g, css.getPropertyValue('--line').trim())
      .replace(/var\(--signal\)/g, css.getPropertyValue('--signal').trim())
      .replace(/var\(--alert\)/g, css.getPropertyValue('--alert').trim())
      .replace(/currentColor/g, getComputedStyle(svg).color);
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(paint);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 160; c.height = 56;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 160, 56);
    const { data } = ctx.getImageData(0, 0, 160, 56);
    let bits = '';
    for (let i = 3; i < data.length; i += 16) bits += data[i] > 40 ? '1' : '0';
    ink[id] = bits;
    const drawn = bits.replace(/0/g, '').length;
    check(`yard hull ${id} drawn (${drawn} ink)`, drawn >= 28);
  }
  for (let i = 0; i < hullIds.length; i++) for (let j = i + 1; j < hullIds.length; j++) {
    const a = hullIds[i], b = hullIds[j];
    if (!ink[a] || !ink[b]) continue;
    let diff = 0;
    for (let k = 0; k < ink[a].length; k++) if (ink[a][k] !== ink[b][k]) diff++;
    check(`hull ${a} looks unlike ${b} (${diff})`, diff >= 12);
  }
  for (const b of dialog.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width && r.height) check('yard button 40px+: ' + (b.dataset.action || b.textContent.trim()), r.height >= 40);
  }
  clearOfOptions('yard');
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
  if (compact) { // a phone is mostly battlefield, not panels
    const open = 1 - boxes.reduce((sum, [, r]) => sum + r.width * r.height, 0) / (innerWidth * innerHeight);
    check(`panels leave ${Math.round(open * 100)}% of the screen to the battle`, open >= 0.6);
    check('stop and pause stay on a phone', shown($('[data-cmd="stop"]')) && shown($('[data-cmd="pause"]')));
  }
  for (const b of document.querySelectorAll('#cmds button')) {
    if (compact && !shown(b)) continue; // pinch and the cards do these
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
