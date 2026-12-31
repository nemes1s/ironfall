#!/usr/bin/env node
// The Contract Run tab bar in real Chrome, on phones and a desktop: one short row pinned to
// the bottom, labels that fit, contracts near the top, and the current tab lit in the pixels.
//   node test/browser/tabs.js [dir]   → TABS_OK; with a dir, keeps the captures there
const fs = require('fs'), os = require('os'), path = require('path');
const { openBrowser, sleep } = require('./run');
const { decodePng } = require('../png');

const SIZES = [[320, 640], [360, 740], [390, 844], [844, 390], [1280, 800]];
const ROUTE = [ // [selector to press, expected current tab, expected title]
  ['.run-tabs [data-action="hangar"]', 'hangar', 'Hangar'],
  ['.run-subtabs [data-action="lab"]', 'hangar', 'Mech lab'],
  ['[data-action="refit"]', 'hangar', /^Refit/],
  ['.run-tabs [data-action="yard"]', 'yard', null],
  ['.run-subtabs [data-action="crew"]', 'yard', 'Crew'],
  ['.run-tabs [data-action="jump"]', 'jump', 'Jump'],
  ['.run-tabs [data-action="diplomacy"]', 'diplomacy', 'Diplomacy'],
  ['.run-tabs [data-action="surface"]', 'surface', 'Ashfall'],
  ['.run-subtabs [data-action="starmap"]', 'surface', 'Ashfall'],
];

// Runs in the page: everything measurable about the pinned nav of the open screen.
function measure() {
  const bad = [], nav = dialog.querySelector('.screen-nav');
  if (!nav) return { bad: ['no nav'] };
  const box = el => el.getBoundingClientRect();
  const r = box(nav), tabs = [...nav.querySelectorAll('button')];
  if (r.height > 72) bad.push(`nav ${Math.round(r.height)}px tall`);
  if (Math.abs(r.bottom - innerHeight) > 1) bad.push(`nav not at the bottom (${Math.round(r.bottom)})`);
  if (new Set(tabs.map(t => Math.round(box(t).top))).size !== 1) bad.push('nav wraps');
  const widths = tabs.map(t => box(t).width);
  if (Math.max(...widths) - Math.min(...widths) > 1.5) bad.push('tabs uneven');
  for (const t of [...tabs, ...dialog.querySelectorAll('.run-subtabs button')]) {
    const b = box(t), name = t.textContent.trim();
    if (b.height < 40 || b.width < 40) bad.push(`${name} under 40px`);
    const range = document.createRange();
    range.selectNodeContents(t.querySelector('span') ?? t);
    const rects = [...range.getClientRects()], ink = range.getBoundingClientRect();
    if (rects.length !== 1) bad.push(`${name} wraps`);
    if (ink.left < b.left - 0.5 || ink.right > b.right + 0.5) bad.push(`${name} overflows`);
  }
  for (const t of tabs) {
    const b = box(t);
    if (!t.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))) bad.push(`${t.textContent.trim()} covered`);
  }
  if (overlay.scrollWidth > overlay.clientWidth + 1) bad.push('sideways scroll');
  const o = box(document.getElementById('options-button'));
  for (const el of dialog.querySelectorAll('h1, .run-logo')) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = el.tagName === 'H1' ? [...range.getClientRects()] : [box(el)];
    if (rects.some(q => q.right > o.left && q.left < o.right && q.bottom > o.top && q.top < o.bottom)) bad.push('title under Options');
  }
  overlay.scrollTop = overlay.scrollHeight;
  const after = box(nav);
  if (Math.abs(after.top - r.top) > 1) bad.push('nav moves on scroll');
  const last = Math.max(...[...dialog.children].filter(c => c !== nav).map(c => box(c).bottom));
  if (last > after.top + 0.5) bad.push('nav hides the end of the page');
  overlay.scrollTop = 0;
  const on = nav.querySelector('[aria-current="page"]');
  const plain = b => ({ x: b.left, y: b.top, w: b.width, h: b.height });
  return { bad, current: on?.dataset.action, title: dialog.querySelector('h1')?.textContent,
    tabs: tabs.map(t => ({ ...plain(box(t)), on: t === on })) };
}

// Share of yellow pixels in the top strip of a tab.
function yellowShare({ w, bpp, px }, t) {
  let n = 0, all = 0;
  for (let y = Math.ceil(t.y); y < t.y + 4; y++) for (let x = Math.ceil(t.x + 4); x < t.x + t.w - 4; x++) {
    const i = (y * w + x) * bpp;
    all++;
    if (px[i] > 200 && px[i + 1] > 160 && px[i + 2] < 120) n++;
  }
  return all ? n / all : 0;
}

async function main() {
  const keep = process.argv[2], dir = keep || fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-tabs-'));
  const failures = [];
  let count = 0;
  for (const [width, height] of SIZES) {
    const b = await openBrowser({ width, height, scale: 1, gpu: false });
    const check = (what, ok) => { count++; if (!ok) failures.push(`${width}x${height} ${what}`); };
    const press = sel => b.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el?.click(); return !!el; })()`);
    const look = async (name, tab) => {
      await sleep(60);
      const m = await b.evaluate(`(${measure})()`);
      check(`${name}: ${m.bad.join(', ')}`, !m.bad.length);
      check(`${name} current tab ${m.current}`, m.current === tab);
      const file = path.join(dir, `${width}x${height}-${name}.png`);
      await b.shot(file);
      const img = decodePng(file);
      for (const t of m.tabs ?? []) {
        const share = yellowShare(img, t);
        check(`${name} ${t.on ? 'current tab unlit' : 'idle tab lit'} (${share.toFixed(2)})`, t.on ? share > 0.4 : share < 0.1);
      }
      return m;
    };
    try {
      await b.load();
      await b.evaluate(`startRun(4); campaign.credits = 12480; refreshHirePool(); showStarMap(); document.fonts.ready.then(() => 1)`);
      await look('board', 'surface');
      const board = await b.evaluate(`(() => {
        const s = dialog.querySelector('.ship-strip').getBoundingClientRect(), h = dialog.querySelector('.ship-strip .ship-hull').getBoundingClientRect();
        const t = dialog.querySelector('.ship-strip b').getBoundingClientRect();
        return { top: dialog.querySelector('.contract').getBoundingClientRect().top, strip: s.height, beside: t.left >= h.right - 1 };
      })()`);
      check(`first contract at ${Math.round(board.top)}px`, board.top <= 360);
      check(`ship strip ${Math.round(board.strip)}px`, board.beside && board.strip <= 110);
      for (const [sel, tab, title] of ROUTE) {
        const name = sel.match(/"([^"]+)"/)[1];
        if (!await press(sel)) { check(`missing ${sel}`, false); break; }
        const m = await look(name, tab);
        if (title) check(`${name} opened ${m.title}`, title instanceof RegExp ? title.test(m.title) : m.title === title);
      }
      // The longest world name still fits beside the shield.
      await b.evaluate(`campaign.world = WORLDS.reduce((a, w) => w.name.length > a.name.length ? w : a).id; refreshBoard(); showStarMap()`);
      check('longest title fits', await b.evaluate(`(() => { const h = dialog.querySelector('h1'), l = dialog.querySelector('.run-logo');
        return !!l && h.scrollWidth <= h.clientWidth + 1 && h.getBoundingClientRect().right <= l.getBoundingClientRect().left + 1; })()`));
      if (await press('.run-logo')) {
        check('shield opens Logo', await b.evaluate(`dialog.querySelector('h1').textContent === 'Logo'`));
        await press('.screen-nav [data-action="starmap"]');
      } else check('missing shield', false);
      await press('#options-button');
      await sleep(100);
      check('Options offers Modes', await b.evaluate(`(document.querySelector('#options-run button')?.getBoundingClientRect().height ?? 0) >= 40`));
      if (keep) await b.shot(path.join(dir, `${width}x${height}-options.png`));
      await press('#options-run button');
      check('Modes leaves the run', await b.evaluate(`dialog.querySelector('h1').textContent === 'Iron Hunger' && !optionsPanel.matches(':popover-open')`));
      check(`page errors ${b.errors.join('; ')}`, !b.errors.length);
    } finally { await b.close(); }
  }
  if (!keep) fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures.length ? `TABS_FAIL ${failures.length}/${count}: ${failures.slice(0, 12).join(' | ')}` : `TABS_OK ${count} checks`);
  process.exit(failures.length ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
