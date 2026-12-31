// Gate for salvage picks on the debrief and the refit hangar's Inventory, Shop and Build tabs.
//   node test/browser/run.js scrap                 layout and clicks, in the page
//   node test/browser/scrap-pixels.js [shot dir]   desktop and phone, plus pixels of real captures
(() => {
  function scrapGate() {
    const checks = [], check = (what, ok) => checks.push([what, !!ok]);
    const all = sel => [...dialog.querySelectorAll(sel)];
    const box = el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
    const inside = (el, outer) => { const a = el.getBoundingClientRect(), b = outer.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1; };
    const fits = (name, root) => {
      check(name + ' inside the plate', inside(root, dialog));
      check(name + ' has no sideways overflow', overlay.scrollWidth <= overlay.clientWidth + 1);
      for (const b of root.querySelectorAll('button')) {
        const r = b.getBoundingClientRect(), label = name + ' button ' + b.textContent.trim().replace(/\s+/g, ' ');
        check(label + ' 40px+', r.height >= 40 && r.width >= 40);
        check(label + ' inside its card', inside(b, b.parentElement));
        check(label + ' text not clipped', b.scrollWidth <= b.clientWidth + 1);
      }
    };
    const show = el => { overlay.scrollTop += el.getBoundingClientRect().top - 130; };

    function debrief() {
      mode = 'campaign'; campaign = newCampaign(); campaign.mission = 1;
      showBriefing(); phase = 'play'; overlay.hidden = true;
      const wreck = (type, fit, wear = {}) => {
        const u = spawnUnit(type, ENEMY, [500, 500], fit ? { fit: { ...stockFit(type), ...fit } } : {});
        for (const [id, c] of Object.entries(wear)) u.body.modules[id].hp = u.body.modules[id].max * c;
        u.hp = 0; emit('destroy', { unit: u });
      };
      wreck('brute', { reactor: 'reactorHeavy' }, { cannonL: 0.7, cannonR: 0, pd: 0.55 });
      wreck('raider', null, { gun: 0.8 }); wreck('jammer'); wreck('bunker'); wreck('tank');
      endMission(true);
      const picks = () => all('[data-action="scrap-pick"]'), kept = () => all('.scrap-pick.on');
      check('debrief offers more than four picks', picks().length > 4);
      check('debrief keeps four', kept().length === 4 && campaign.stores.length === 4);
      check('rare pick leads', picks()[0].querySelector('.scrap-rare'));
      check('picks share a row', Math.abs(box(picks()[0]).y - box(picks()[1]).y) < 1);
      const scrap = campaign.scrap;
      picks()[0].click();
      check('dropping a pick frees it', kept().length === 3 && campaign.stores.length === 3 && campaign.scrap > scrap);
      picks()[0].click();
      check('keeping it again restores scrap', kept().length === 4 && campaign.scrap === scrap);
      const last = picks().length - 1;
      picks()[last].click();
      check('swapping in keeps the limit', picks()[last].classList.contains('on') && kept().length === 4 && campaign.stores.length === 4);
      check('debrief survives the swap', all('.scrap-report').length === 1 && dialog.querySelector('[data-action="brief"]'));
      const root = dialog.querySelector('.scrap-report');
      show(root); fits('debrief', root);
      return { on: box(kept()[0]), off: box(dialog.querySelector('.scrap-pick:not(.on)')), scrap: box(root.querySelector('.scrap-stat b')) };
    }

    function stores() {
      campaign.credits = 1200; campaign.scrap = 64;
      for (const [id, c] of [['lightLaser', 0.9], ['lightLaser', 0.6], ['lightLaser', 0.5], ['turretMg', 0.5], ['flare', 1], ['flare', 0.8], ['sinkDeep', 1]]) addStore(id, c);
      showRefit('hare');
      const cards = all('.scrap-mod');
      check('stores stack copies', cards.length === new Set(campaign.stores.map(s => s.item)).size && cards.length < campaign.stores.length);
      check('stack count shown', /×3/.test(dialog.querySelector('.scrap-mods').textContent));
      const place = cards.map(c => ['fit', 'pick-mount'].findIndex(act => c.querySelector(`[data-action="${act}"]`))).map(i => i < 0 ? 2 : i);
      check('parts for this mount lead, then other mounts, then other mechs', new Set(place).size === 3 && place.every((p, i) => !i || p >= place[i - 1]));
      check('repair shows scrap', /scrap/.test(dialog.querySelector('[data-action="fix-store"]').textContent));
      check('one scrap button per stack', all('[data-action="scrap-store"]').length === cards.length);
      const racks = dialog.querySelector('.racks');
      show(racks); fits('stores', racks);
      return { count: box(dialog.querySelector('.scrap-n')), bar: box(dialog.querySelector('.scrap-count b')), fix: box(dialog.querySelector('[data-action="fix-store"]')) };
    }

    const openTab = id => dialog.querySelector(`[data-action="rack"][data-item="${id}"]`).click();

    // A card the player cannot pay for: greyed, but its specs must still open under a real mouse.
    function shop() {
      campaign.credits = 260; openTab('shop');
      const racks = dialog.querySelector('.racks');
      show(racks); fits('shop', racks);
      const card = racks.querySelector('.part:has(.mod:disabled)');
      check('a part too dear says how much is missing', /Need .* more/.test(card.textContent));
      const inline = innerWidth <= 700;
      check('specs are printed on a phone, hidden until hover on a desktop', (getComputedStyle(card.querySelector('.spec')).visibility === 'visible') === inline);
      return { card: box(card) };
    }

    function hovered() {
      const open = all('.spec').filter(s => getComputedStyle(s).visibility === 'visible' && getComputedStyle(s).position === 'absolute');
      const nav = dialog.querySelector('.screen-nav.run-tabs')?.getBoundingClientRect().top ?? innerHeight;
      for (const s of open) {
        const r = s.getBoundingClientRect(), c = s.parentElement.querySelector('.fr').getBoundingClientRect();
        check('specs on screen', r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= nav);
        check('specs beside their card', r.right <= c.left || r.left >= c.right);
        check('specs weigh it against the fitted part', /fitted/.test(s.textContent) && s.querySelector('.better, .worse'));
      }
      return { open: open.length, spec: open.length ? box(open[0]) : null };
    }

    function builds() {
      campaign.credits = 1200; openTab('build');
      check('build list', all('[data-action="scrap-build"]').length === Object.keys(SCRAP_BUILDS).length);
      const root = dialog.querySelector('.scrap-builds');
      show(root.previousElementSibling);
      const open = root.querySelector('button:not(:disabled)');
      check('an affordable build is offered', open);
      return { build: box(open) };
    }

    function finish() {
      const before = campaign.stores.length;
      dialog.querySelector('[data-action="scrap-build"]:not(:disabled)').click();
      check('building adds a module', campaign.stores.length === before + 1);
      openTab('inventory');
      const mid = campaign.stores.length;
      dialog.querySelector('[data-action="scrap-sell-surplus"]').click();
      check('selling surplus clears copies', campaign.stores.length < mid && campaign.stores.some(s => s.item === 'sinkDeep'));
      addShipStore('holdWide', 0.7); campaign.scrap = 5; showShipYard();
      fits('yard', dialog.querySelector('.yard .racks'));
      dialog.querySelector('[data-action="scrap-ship-sell"]').click();
      check('yard sells a spare', !campaign.shipStores.length);
    }

    const verdict = () => {
      const failed = checks.filter(([, ok]) => !ok).map(([w]) => w);
      return failed.length ? 'SCRAP_PIXELS_FAIL ' + failed.join('; ') : `SCRAP_PIXELS_OK ${checks.length} checks`;
    };
    return { debrief, stores, shop, hovered, builds, finish, verdict, check };
  }

  if (typeof window !== 'undefined') {
    const gate = scrapGate();
    if (window.scrapDriven) { window.scrapGate = gate; return 'ready'; }
    gate.debrief(); gate.stores(); gate.shop(); gate.builds(); gate.finish();
    return gate.verdict();
  }

  const fs = require('fs'), os = require('os'), path = require('path');
  const { openBrowser, sleep } = require('./run');
  const { decodePng } = require('../png');
  const dir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'scrap-'));
  const yellow = (r, g, b) => r > 200 && g > 160 && b < 110;
  const orange = (r, g, b) => r > 200 && g > 90 && g < 165 && b < 90;
  const blue = (r, g, b) => b > 60 && b > r + 25;
  const count = (img, r, test) => {
    let n = 0;
    for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(img.h, r.y + r.h); y++)
      for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(img.w, r.x + r.w); x++) {
        const i = (y * img.w + x) * img.bpp;
        if (test(img.px[i], img.px[i + 1], img.px[i + 2])) n++;
      }
    return n;
  };

  (async () => {
    let failed = 0;
    for (const [name, width, height] of [['desktop', 1280, 800], ['phone', 390, 844]]) {
      const browser = await openBrowser({ width, height, scale: 1 });
      try {
        await browser.load();
        await browser.evaluate('window.scrapDriven = true');
        await browser.evaluate(fs.readFileSync(__filename, 'utf8'));
        const bad = [], check = (what, ok) => { if (!ok) bad.push(what); };
        const stage = async s => {
          const boxes = await browser.evaluate(`scrapGate.${s}()`);
          await sleep(150);
          const file = path.join(dir, `${name}-${s}.png`);
          await browser.shot(file);
          return [boxes, decodePng(file)];
        };
        const [d, di] = await stage('debrief');
        const area = d.on.w * d.on.h;
        check('kept pick filled blue', count(di, d.on, blue) > area * 0.5);
        check('unkept pick dark', count(di, d.off, blue) < area * 0.2);
        check('kept pick has a yellow frame', count(di, d.on, yellow) > d.on.w);
        check('scrap total drawn orange', count(di, d.scrap, orange) > 15);
        check('unkept scrap value drawn orange', count(di, d.off, orange) > 10);
        const [s, si] = await stage('stores');
        check('stack count drawn yellow', count(si, s.count, yellow) > 10);
        check('scrap count drawn orange', count(si, s.bar, orange) > 15);
        check('repair button drawn yellow', count(si, s.fix, yellow) > s.fix.w);
        const [{ card }] = await stage('shop');
        await browser.mouse(card.x + card.w / 2, card.y + card.h / 2);
        await sleep(300);
        const [{ open, spec }, hi] = await stage('hovered');
        check('one spec opens under the mouse on a desktop, none on a phone', open === (width > 700 ? 1 : 0));
        if (spec) check('specs framed in yellow', count(hi, spec, yellow) > spec.w);
        const [b, bi] = await stage('builds');
        check('build cost drawn orange', count(bi, b.build, orange) > 20);
        await browser.evaluate('scrapGate.finish()');
        const verdict = await browser.evaluate('scrapGate.verdict()');
        const ok = verdict.startsWith('SCRAP_PIXELS_OK') && !bad.length && !browser.errors.length;
        if (!ok) failed++;
        console.log(`${name}: ${ok ? verdict : 'SCRAP_PIXELS_FAIL ' + [verdict, ...bad, ...browser.errors].join('; ')}`);
      } finally { await browser.close(); }
    }
    console.log(failed ? 'SCRAP_PIXELS_FAIL' : `SCRAP_PIXELS_OK shots in ${dir}`);
    process.exit(failed ? 1 : 0);
  })().catch(e => { console.error(e); process.exit(1); });
})();
