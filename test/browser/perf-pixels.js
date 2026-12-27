// Frame cost of a live fight. getImageData forces the canvas to finish, so the
// time is the real paint. Warm up first so rock bakes do not count as the fight.
(() => {
  showBriefing();
  overlay.hidden = true;
  phase = 'play';
  explored.fill(1);
  visible.fill(1);
  for (const u of playerUnits()) {
    u.order = 'attack';
    u.targetId = units.find(e => e.team === ENEMY && e.hp > 0)?.id;
  }
  for (let i = 0; i < 180; i++) update(1 / 30);
  for (let i = 0; i < 8; i++) { render(); ctx.getImageData(0, 0, 1, 1); }

  const times = [];
  for (let i = 0; i < 24; i++) {
    const t = performance.now();
    render();
    ctx.getImageData(0, 0, 1, 1);
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const median = +times[12].toFixed(2);
  const p95 = +times[22].toFixed(2);
  // 1280×800 retina High used to sit near 30 ms; a 1080p fight near 45 ms.
  const budget = canvas.width >= 2800 ? 33 : 24;
  const facts = {
    median, p95, budget, particles: particles.length,
    units: units.filter(u => canSee(PLAYER, u)).length,
    canvas: [canvas.width, canvas.height], pixelRatio,
  };
  const checks = [
    [`a fight frame stays under ${budget} ms`, median < budget],
  ];
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return `${failed.length ? 'PERF_PIXELS_FAIL ' + failed.join('; ') : `PERF_PIXELS_OK ${checks.length}`} ${JSON.stringify(facts)}`;
})()
