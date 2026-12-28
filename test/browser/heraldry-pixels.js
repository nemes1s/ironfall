// Heraldry store and wear cards must show the livery colours, not only names.
(async () => {
  await document.fonts.ready;
  const checks = [];
  const check = (what, ok) => checks.push([what, !!ok]);
  const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  showHeraldry();
  await frame();
  check('heraldry screen is open', dialog.querySelector('h1')?.textContent === 'Heraldry');
  const plates = [...dialog.querySelectorAll('svg.livery')];
  check('store and wear draw livery plates', plates.length >= 8);
  const dusk = dialog.querySelector('.heraldry-shop svg.livery[data-skin="dusk"]');
  const foundry = dialog.querySelector('.heraldry-shop svg.livery[data-skin="foundry"]');
  const halo = dialog.querySelector('.heraldry-shop svg.livery[data-holo="halo"]');
  check('Dusk stripe plate uses dusk armour', dusk?.dataset.armor === '#2a3148' && dusk?.dataset.stripe === '#c4a46a');
  check('Foundry rust plate uses foundry armour', foundry?.dataset.armor === '#3a2c28' && foundry?.dataset.stripe === '#d4783a');
  check('Halo holo plate uses halo panel', halo?.dataset.panel === '#fff1a8');
  const box = el => el?.getBoundingClientRect();
  check('Dusk plate is large enough to read', (box(dusk)?.width || 0) >= 56 && (box(dusk)?.height || 0) >= 70);
  const fills = svg => [...(svg?.querySelectorAll('[fill]') || [])].map(n => n.getAttribute('fill'));
  check('Dusk plate paints dusk armour', fills(dusk).includes('#2a3148') && fills(dusk).includes('#c4a46a'));
  check('Foundry plate paints foundry rust', fills(foundry).includes('#3a2c28') && fills(foundry).includes('#d4783a'));
  check('Halo plate paints halo panel', fills(halo).includes('#fff1a8'));
  check('Dusk and Foundry plates are different liveries', dusk?.dataset.armor !== foundry?.dataset.armor);
  const wear = dialog.querySelector('.heraldry-wear svg.livery');
  check('wear card shows a livery plate', !!wear && (box(wear)?.width || 0) >= 56);
  const pick = dialog.querySelector('.livery-pick');
  check('wear picks are visual plates', !!pick && pick.querySelector('svg.livery') && box(pick).height >= 40);
  for (const b of dialog.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width && r.height) check('heraldry button 40px+: ' + (b.getAttribute('aria-label') || b.dataset.action || b.textContent.trim()), r.height >= 40);
  }
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return failed.length ? 'HERALDRY_PIXELS_FAIL ' + failed.join('; ') : `HERALDRY_PIXELS_OK ${checks.length} checks`;
})()
