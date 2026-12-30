#!/usr/bin/env node
// Contract Run balance on screen, in real Chrome: crew upkeep, repair price, late-run intel.
//   node test/browser/run-balance.js [dir]   → RUN_BALANCE_OK; with a dir, keeps the captures there
const fs = require('fs'), os = require('os'), path = require('path');
const { openBrowser, sleep } = require('./run');
const { decodePng } = require('../png');
const dir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'runbal-'));

const STAGES = {
  crew: `startRun(3); campaign.credits = 3000; campaign.contractsWon = 12; refreshHirePool();
    campaign.crew = [makeCrew({ seed: 3, i: 40 })]; showCrew();
    const el = [...dialog.querySelectorAll('.stat-card small')].find(e => /per win/.test(e.textContent));
    return [el, dialog.querySelector('[data-action="hire-crew"]')];`,
  lab: `showLab(); const b = dialog.querySelector('[data-action="repair"]'), key = b.dataset.mech;
    const cost = repairCost(key), fair = cost < mechPrice(mechType(key)) * 0.65;
    return [fair && b.textContent.includes(formatCredits(cost)) ? b : null, b];`,
  brief: `refreshBoard(); takeContract(campaign.board[1].id); showBriefing();
    const el = [...dialog.querySelectorAll('.help-card.intel')].find(e => /Seasoned foes/.test(e.textContent));
    return [el, null];`,
};

(async () => {
  const bad = [];
  for (const [name, width, height] of [['desktop', 1280, 800], ['phone', 390, 844]]) {
    const browser = await openBrowser({ width, height, scale: 1 });
    try {
      await browser.load();
      for (const [stage, code] of Object.entries(STAGES)) {
        const r = await browser.evaluate(`(() => {
          const [el, btn] = (() => { ${code} })();
          if (!el) return null;
          overlay.scrollTop += el.getBoundingClientRect().top - innerHeight / 3;
          const b = el.getBoundingClientRect();
          window.press = btn;
          return { x: b.left, y: b.top, w: b.width, h: b.height, fits: b.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1 };
        })()`);
        if (!r) { bad.push(`${name} ${stage}: missing`); continue; }
        if (!r.fits) bad.push(`${name} ${stage}: overflows`);
        await sleep(200);
        const file = path.join(dir, `${name}-${stage}.png`);
        await browser.shot(file);
        const img = decodePng(file);
        let ink = 0;
        for (let y = Math.max(0, r.y | 0); y < Math.min(img.h, r.y + r.h); y++)
          for (let x = Math.max(0, r.x | 0); x < Math.min(img.w, r.x + r.w); x++) {
            const i = (y * img.w + x) * img.bpp;
            if (img.px[i] + img.px[i + 1] + img.px[i + 2] > 330) ink++;
          }
        if (ink < 20) bad.push(`${name} ${stage}: not drawn (${ink})`);
        if (stage !== 'brief') {
          const spent = await browser.evaluate(`(() => { const c = campaign.credits; press.click(); return c - campaign.credits; })()`);
          if (!(spent >= 200)) bad.push(`${name} ${stage}: click spent ${spent}`);
        }
      }
      bad.push(...browser.errors);
    } finally { await browser.close(); }
  }
  console.log(bad.length ? 'RUN_BALANCE_FAIL ' + bad.join('; ') : `RUN_BALANCE_OK shots in ${dir}`);
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
