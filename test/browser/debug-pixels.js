// Browser-only gate for the debug menu: it fits the window (also run at --size 390x800), every
// control sits inside it, the frame meter ticks, and editing through it changes the picture.
(async () => {
  const checks = [], seen = {};
  const check = (what, ok) => checks.push([what, !!ok]);
  const wait = ms => new Promise(done => setTimeout(done, ms));
  showBriefing();
  phase = 'play'; overlay.hidden = true;
  centerCameraOn([...selected]);
  toggleDebug(true);
  const panel = document.getElementById('debug');
  const box = panel.getBoundingClientRect();
  seen.panel = [box.left, box.top, box.width, box.height].map(Math.round);
  check('the panel is inside the window', box.left >= 0 && box.right <= innerWidth + 1 && box.top >= 0 && box.bottom <= innerHeight + 1 && box.width > 200);
  check('it is drawn over the battle', panel.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)));
  check('it never scrolls sideways', panel.scrollWidth <= panel.clientWidth + 1);

  const controls = [...panel.querySelectorAll('input, select')];
  seen.controls = controls.length;
  const stray = controls.filter(c => { const r = c.getBoundingClientRect(); return r.width < 10 || r.left < box.left || r.right > box.right; });
  seen.stray = stray.map(c => c.dataset.key).slice(0, 5);
  check('every control sits inside the panel', controls.length > 40 && !stray.length);
  const clipped = [...panel.querySelectorAll('label span')].filter(s => s.scrollWidth > s.clientWidth + 1 || s.getBoundingClientRect().width < 60);
  seen.clipped = clipped.map(s => s.textContent).slice(0, 5);
  check('every label is readable', !clipped.length);
  panel.scrollTop = panel.scrollHeight;
  const last = panel.querySelector('[data-copy]').getBoundingClientRect(), head = panel.querySelector('header').getBoundingClientRect();
  check('the last button can be scrolled to and Close stays in view', last.bottom <= innerHeight && last.height > 10 && head.top >= 0 && head.top < 5);
  panel.scrollTop = 0;

  await wait(800);
  const meter = () => document.getElementById('debug-fps').textContent;
  const first = meter();
  for (let i = 0; i < 60; i++) addSmoke(playerUnits()[0].x, playerUnits()[0].y, 20, { radius: 4, life: 8 });
  await wait(800);
  seen.meter = [first, meter()];
  check('the frame meter reads and follows the scene', /\d+ fps/.test(first) && meter().includes('particles') && parseInt(meter().split('·')[2]) > parseInt(first.split('·')[2]));

  // Edits through the real controls.
  phase = 'paused'; overlay.hidden = true;
  const edit = (key, value) => {
    const input = panel.querySelector(`[data-key="${key}"]`);
    if (input.type === 'checkbox') input.checked = value; else input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const light = () => {
    render();
    const data = ctx.getImageData(canvas.width / 2 - 200, canvas.height / 2 - 150, 400, 300).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
    return sum / (data.length / 4) / 3;
  };
  const exposure = `grade.${currentMission().name}.exposure`;
  const before = light();
  edit(exposure, 0.8);
  const brighter = light();
  seen.light = [+before.toFixed(1), +brighter.toFixed(1)];
  check('the exposure slider brightens the battle', brighter > before * 1.2);

  const css = () => getComputedStyle(document.documentElement).getPropertyValue('--key').trim();
  edit('color.key', '#ff00ff');
  check('the key colour control repaints the interface', css().toLowerCase() === '#ff00ff');

  edit('post.sharp.amount', 1.2);
  edit('post.edge.amount', 1.2);
  [...panel.querySelectorAll('button')].find(b => b.textContent.startsWith('Reset edge')).click();
  check('a group reset button resets only its group', tune('post.edge.amount') === TUNABLES['post.edge.amount'].value && tune('post.sharp.amount') === 1.2);
  panel.querySelector('[data-reset=""]').click();
  check('reset everything restores the picture', css().toLowerCase() === TUNABLES['color.key'].value && Math.abs(light() - before) < 6);
  panel.querySelector('[data-close]').click();
  check('close shuts it', panel.hidden && !panel.getBoundingClientRect().width);

  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return failed.length ? `DEBUG_PIXELS_FAIL ${failed.join('; ')} ${JSON.stringify(seen)}` : `DEBUG_PIXELS_OK ${checks.length} checks ${JSON.stringify(seen)}`;
})();
