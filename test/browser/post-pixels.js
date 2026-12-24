// Browser-only gate for post-processing: the two unsharp masks on a synthetic step edge, the
// per-mission grade on a grey card, the 2D fallback, and what a frame costs.
(async () => {
  const checks = [], seen = {};
  const check = (what, ok) => checks.push([what, !!ok]);
  if (!post.ready) return 'POST_PIXELS_FAIL no WebGL';
  showBriefing();
  const { gl } = post, debug = gl.getExtension('WEBGL_debug_renderer_info');
  seen.renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'unknown';

  const { width, height } = canvas, mid = width >> 1, row = height >> 1;
  const neutral = { exposure: 0, contrast: 1, saturation: 1, temperature: 0, tint: 0, shadows: '#808080', shadowAmount: 0,
    highlights: '#808080', highlightAmount: 0, haze: 0, hazeColor: '#000000', vignette: 0 };
  // Red of the middle row, dark half left of `mid` and light half right, after post.
  const edgeProfile = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgb(80,80,80)'; ctx.fillRect(0, 0, mid, height);
    ctx.fillStyle = 'rgb(150,150,150)'; ctx.fillRect(mid, 0, width - mid, height);
    applyPost(neutral);
    const data = ctx.getImageData(mid - 60, row, 120, 1).data;
    return d => data[(60 + d) * 4]; // d pixels right of the edge
  };
  const masks = (sharp, edge) => { setTune('post.sharp.amount', sharp); setTune('post.edge.amount', edge); setTune('post.edge.shade', edge); return edgeProfile(); };

  let p = masks(0, 0);
  check('neutral pass changes nothing', Math.abs(p(-30) - 80) <= 2 && Math.abs(p(30) - 150) <= 2 && Math.abs(p(0) - 150) <= 2 && Math.abs(p(-1) - 80) <= 2);
  p = masks(1.5, 0);
  seen.sharp = [p(-1) - 80, p(0) - 150, p(-10) - 80, p(10) - 150];
  check('detail mask overshoots right at the edge', p(0) - 150 > 8 && 80 - p(-1) > 8);
  check('detail mask stays within a few pixels', Math.abs(p(10) - 150) <= 2 && Math.abs(p(-10) - 80) <= 2);
  p = masks(0, 1.5);
  seen.edge = [p(-10) - 80, p(10) - 150, p(-50) - 80, p(50) - 150];
  check('edge mask lights the bright side well past the detail radius', p(10) - 150 > 5);
  check('edge mask shades the dark side', 80 - p(-10) > 3);
  check('edge mask fades out', Math.abs(p(50) - 150) <= 3 && Math.abs(p(-50) - 80) <= 3);
  setTune('post.edge.radius', 3);
  seen.narrow = masks(0, 1.5)(10) - 150;
  check('the radius parameter narrows the halo', seen.narrow < seen.edge[1] / 2);
  resetTune('post.');

  // Grey card under each mission's grade: centre pixel colour.
  const card = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgb(120,120,120)'; ctx.fillRect(0, 0, width, height);
    applyPost();
    return [...ctx.getImageData(mid, row, 1, 1).data.slice(0, 3)];
  };
  const kept = campaign.mission;
  seen.cards = MISSIONS.map((_, i) => { campaign.mission = i; return card(); });
  const gap = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0);
  check('each mission tints the same grey its own way', gap(seen.cards[0], seen.cards[1]) > 8 && gap(seen.cards[1], seen.cards[2]) > 8 && gap(seen.cards[0], seen.cards[2]) > 8);
  campaign.mission = kept;

  // The real scene, with and without.
  phase = 'play'; overlay.hidden = true;
  centerCameraOn([...selected]);
  const sample = () => { render(); return ctx.getImageData(mid - 300, row - 200, 600, 400).data; };
  const meanGap = (a, b) => { let sum = 0; for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return sum / (a.length / 4); };
  const processed = sample();
  setTune('post.enabled', false);
  const plain = sample();
  resetTune('post.');
  seen.sceneGap = +meanGap(processed, plain).toFixed(1);
  check('the battle is visibly processed', seen.sceneGap > 5);
  let lit = 0;
  for (let i = 0; i < processed.length; i += 4) if (processed[i] + processed[i + 1] + processed[i + 2] > 60) lit++;
  check('and not blacked out', lit > processed.length / 16);

  post.ready = false;
  const flat = sample();
  post.ready = true;
  seen.flatGap = +meanGap(flat, plain).toFixed(1);
  check('without WebGL the grade still shows', seen.flatGap > 2);

  // Cost of a whole frame, forced to finish by reading a pixel back.
  const cost = () => { const t = performance.now(); for (let i = 0; i < 40; i++) { render(); ctx.getImageData(0, 0, 1, 1); } return +((performance.now() - t) / 40).toFixed(2); };
  seen.msWith = cost();
  setTune('post.enabled', false);
  seen.msWithout = cost();
  resetTune('post.');
  check(`post adds under 6 ms a frame on a GPU (${seen.msWithout} → ${seen.msWith})`, /swiftshader|llvmpipe/i.test(seen.renderer) || seen.msWith - seen.msWithout < 6);

  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return failed.length ? `POST_PIXELS_FAIL ${failed.join('; ')} ${JSON.stringify(seen)}` : `POST_PIXELS_OK ${checks.length} checks ${JSON.stringify(seen)}`;
})();
