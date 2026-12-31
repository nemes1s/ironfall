// Gate for the refit bay (js/refit.js).
//   node test/browser/run.js refit                 layout, clicks and canvas pixels, in the page
//   node test/browser/refit-pixels.js [shot dir]   desktop and phone, plus pixels of real captures
(() => {
  function refitGate() {
    const checks = [], check = (what, ok) => checks.push([what, !!ok]);
    const $ = s => dialog.querySelector(s), all = s => [...dialog.querySelectorAll(s)];
    const box = el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
    const phone = innerWidth <= 700;
    const click = s => { const el = $(s); check('can click ' + s, el); el?.click(); };
    const ink = (c, test = (r, g, b, a) => a > 40) => {
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (test(data[i], data[i + 1], data[i + 2], data[i + 3])) n++;
      return n;
    };
    const fits = name => {
      check(name + ' has no sideways overflow', overlay.scrollWidth <= overlay.clientWidth + 1);
      for (const b of all('.refit button')) {
        const r = b.getBoundingClientRect();
        if (!r.width) continue;
        const label = `${name} "${b.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)}"`;
        check(label + ' 40px+', r.height >= 39.5 && r.width >= 39.5);
        check(label + ' on screen sideways', r.left >= -1 && r.right <= innerWidth + 1);
        check(label + ' text fits', b.scrollWidth <= b.clientWidth + 1);
      }
      const o = document.getElementById('options-button').getBoundingClientRect();
      for (const el of all('.rf-head > *, .screen-nav button, .run-subtabs button')) {
        const r = el.getBoundingClientRect();
        check(name + ' header clear of Options', !(r.right > o.left && r.left < o.right && r.bottom > o.top && r.top < o.bottom));
      }
      const nav = $('.screen-nav:not(.run-tabs), .run-subtabs')?.getBoundingClientRect(), purse = $('.rf-purse').getBoundingClientRect();
      check(name + ' purse clear of nav', !nav || !(nav.right > purse.left && nav.left < purse.right && nav.bottom > purse.top && nav.top < purse.bottom));
    };
    const sheet = id => { if (phone) click(`[data-action="refit-sheet"][data-choice="${id}"]`); };

    function bay() {
      mode = 'campaign'; campaign = newCampaign(); campaign.credits = 2400; campaign.scrap = 70;
      campaign.upgrades.bulwark = { armor: 1, weapons: 1 };
      for (const [id, c] of [['bunkerCannon', 0.7], ['turretMg', 1], ['sinkDeep', 1]]) addStore(id, c);
      fitStore('bulwark', 'cannonR', addStore('tankCannon', 0.55).uid);
      openRefit('bulwark');
      fits('bay');
      const l = box($('[data-mount="cannonL"]')), r = box($('[data-mount="cannonR"]')), f = box($('.rf-figure')), core = box($('[data-mount="reactor"]'));
      check('left arm left of the diagram', l.x + l.w <= f.x + 1);
      check('right arm right of the diagram', r.x >= f.x + f.w - 1);
      check('core gear below the diagram', core.y >= f.y + f.h - 1);
      check('diagram is large', f.h >= (phone ? 130 : 220));
      check('diagram drawn', ink($('canvas[data-bay]')) > 5000);
      check('empty mount dashed', getComputedStyle($('[data-mount="jetL"]')).borderTopStyle === 'dashed');
      if (phone) {
        const s = box($('.rf-sheet'));
        check('sheet sits at the bottom', Math.abs(s.y + s.h - innerHeight) < 2 && s.w >= innerWidth - 1);
        check('sheet has room', s.h >= 240);
        const before = box($('.rf-figure')).y;
        $('.rf-list').scrollTop = 200;
        check('diagram stays put while the list scrolls', box($('.rf-figure')).y === before);
        $('.rf-list').scrollTop = 0;
      } else {
        const a = box($('[data-choice="shop:lancerLaser"] .rf-art')), b = box($('[data-choice="shop:lightLaser"] .rf-art'));
        check('medium gun drawn larger', a.w > b.w);
      }
      return { doll: f };
    }

    function preview() {
      click('[data-choice="shop:lancerLaser"]');
      check('first click only previews', campaign.loadouts.bulwark.cannonL === 'bulwarkCannon');
      const go = box($('[data-action="refit-buy"]'));
      check('confirm button in view', go.y >= 0 && go.y + go.h <= innerHeight);
      fits('preview');
      sheet('stats');
      fits('stats');
      check('gain and loss shown', $('.rf-gain') && $('.rf-loss'));
      check('preview chart drawn', $('.rf-chart-next').getTotalLength() > 50);
      return { gain: box($('.rf-gain')), loss: box($('.rf-loss')), chart: box($('.rf-chart')) };
    }

    function heat() {
      click('[data-action="refit-look"][data-choice="heat"]');
      check('heat tints the diagram', ink($('canvas[data-bay]'), (r, g, b, a) => a > 200 && r > 150 && b < 110 && g < 170) > 500);
      return {};
    }

    function model() {
      click('[data-action="refit-look"][data-choice="model"]');
      const c = () => $('canvas.rf-model');
      check('model drawn', ink(c()) > 8000);
      check('model in livery blue', ink(c(), (r, g, b, a) => a > 200 && b > r + 60) > 500);
      const before = c().toDataURL();
      click('[data-action="refit-turn"][data-choice="1"]');
      check('model turns', c().toDataURL() !== before);
      const mid = c().toDataURL(), r = c().getBoundingClientRect();
      const ev = (type, x) => c().dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: r.top + 20, pointerId: 1 }));
      ev('pointerdown', r.left + 20); ev('pointermove', r.left + 60); ev('pointerup', r.left + 60);
      check('dragging turns the model', c().toDataURL() !== mid);
      fits('model');
      return {};
    }

    function fit() {
      click('[data-action="refit-look"][data-choice="diagram"]');
      sheet('list');
      click('[data-action="refit-buy"]');
      check('buy and fit works', campaign.loadouts.bulwark.cannonL === 'lancerLaser' && campaign.credits === 1900);
      const c = $('canvas[data-bay]'), r = c.getBoundingClientRect(), k = Math.min(r.width / DOLL.w, r.height / DOLL.h);
      const [x, y, w, h] = partFrame('bulwark', 'armR');
      c.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + (r.width - DOLL.w * k) / 2 + (x + w / 2) * k, clientY: r.top + (r.height - DOLL.h * k) / 2 + (y + h / 2) * k }));
      check('tapping the diagram picks the arm', refitMount === 'cannonR');
      click('[data-mount="sink"]');
      check('rare module framed', $('.rf-offer.rare'));
      return {};
    }

    function lance() {
      click('[data-action="refit-view"][data-choice="lance"]');
      fits('lance');
      check('bands drawn', all('.rf-band').every(b => box(b).w > 10));
      return { band: box($('.rf-band[data-family="energy"]')) };
    }

    function storage() {
      click('[data-action="refit-view"][data-choice="storage"]');
      fits('storage');
      const was = refitMount;
      click('.rf-mounts [data-mount="sink"]');
      check('storage picks a mount', refitMount === 'sink' && refit.view === 'storage');
      click(`.rf-mounts [data-mount="${was}"]`);
      return {};
    }

    function range() {
      click('[data-action="refit-view"][data-choice="fit"]');
      click('[data-action="refit-range"]');
      check('range starts', phase === 'play' && overlay.hidden && !tourPanel.hidden);
      for (let i = 0; i < 60 * 6; i++) update(1 / 60);
      renderTestRange(); updateHud();
      check('range shows damage', /^[1-9]\d* damage/.test(tourPanel.querySelector('.do').textContent));
      return {};
    }

    function hub() {
      tourPanel.querySelector('[data-range="leave"]').click();
      check('range returns to refit', !overlay.hidden && $('h1').textContent === 'Refit Bulwark');
      startRun(5); showStarMap(); showLab();
      click('[data-action="refit"]');
      fits('hub');
      if (phone) {
        const s = box($('.rf-sheet')), t = box($('.run-tabs'));
        check('sheet sits on the tab bar', Math.abs(s.y + s.h - t.y) < 3);
        check('hub sheet has room', s.h >= 200);
      }
      return {};
    }

    const verdict = () => {
      const failed = checks.filter(([, ok]) => !ok).map(([w]) => w);
      return failed.length ? 'REFIT_PIXELS_FAIL ' + [...new Set(failed)].join('; ') : `REFIT_PIXELS_OK ${checks.length} checks`;
    };
    return { bay, preview, heat, model, fit, lance, storage, range, hub, verdict };
  }
  const STAGES = ['bay', 'preview', 'heat', 'model', 'fit', 'lance', 'storage', 'range', 'hub'];

  if (typeof window !== 'undefined') {
    const gate = refitGate();
    if (window.refitDriven) { window.refitGate = gate; return 'ready'; }
    for (const s of STAGES) gate[s]();
    return gate.verdict();
  }

  const fs = require('fs'), os = require('os'), path = require('path');
  const { openBrowser, sleep } = require('./run');
  const { decodePng } = require('../png');
  const dir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'refit-'));
  const count = (img, r, test) => {
    let n = 0;
    for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(img.h, r.y + r.h); y++)
      for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(img.w, r.x + r.w); x++) {
        const i = (y * img.w + x) * img.bpp;
        if (test(img.px[i], img.px[i + 1], img.px[i + 2])) n++;
      }
    return n;
  };
  const yellow = (r, g, b) => r > 200 && g > 160 && b < 110;
  const green = (r, g, b) => g > 180 && r < 150 && b < 160;
  const red = (r, g, b) => r > 200 && g < 90 && b < 120;
  const blue = (r, g, b) => b > 200 && r < 170;

  (async () => {
    let failed = 0;
    for (const [name, width, height] of [['desktop', 1280, 800], ['phone', 390, 844]]) {
      const browser = await openBrowser({ width, height, scale: 1 });
      try {
        await browser.load();
        await browser.evaluate('window.refitDriven = true');
        await browser.evaluate(fs.readFileSync(__filename, 'utf8'));
        const bad = [], check = (what, ok) => { if (!ok) bad.push(what); };
        const got = {};
        for (const s of STAGES) {
          const boxes = await browser.evaluate(`refitGate.${s}()`);
          await sleep(s === 'range' ? 600 : 120);
          const file = path.join(dir, `${name}-${s}.png`);
          await browser.shot(file);
          got[s] = [boxes, decodePng(file)];
        }
        const [b, bi] = got.bay, [p, pi] = got.preview, [l, li] = got.lance;
        check('chosen part lit yellow', count(bi, b.doll, yellow) > 20);
        check('gain drawn green', count(pi, p.gain, green) > 10);
        check('loss drawn red', count(pi, p.loss, red) > 10);
        check('preview line drawn yellow', count(pi, p.chart, yellow) > 40);
        check('energy band drawn blue', count(li, l.band, blue) > l.band.w * 5);
        const verdict = await browser.evaluate('refitGate.verdict()');
        const ok = verdict.startsWith('REFIT_PIXELS_OK') && !bad.length && !browser.errors.length;
        if (!ok) failed++;
        console.log(`${name}: ${ok ? verdict : 'REFIT_PIXELS_FAIL ' + [verdict, ...bad, ...browser.errors].join('; ')}`);
      } finally { await browser.close(); }
    }
    console.log(failed ? 'REFIT_PIXELS_FAIL' : `REFIT_PIXELS_OK shots in ${dir}`);
    process.exit(failed ? 1 : 0);
  })().catch(e => { console.error(e); process.exit(1); });
})();
