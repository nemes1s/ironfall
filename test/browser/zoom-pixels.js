// Browser-only pixel gate for camera zoom. Evaluate in a page with a battle in play (paste into
// the console, or CDP Runtime.evaluate). Draws one frame at zoom 1 and one at zoom 2 about the
// view centre, then checks the zoom-2 pixels match the zoom-1 pixels magnified 2× about that
// centre, far better than they match unmagnified (what a renderer ignoring zoom would draw).
(() => {
  const saved = { ...camera }, cx = viewW / 2, cy = viewH / 2, z = 2;
  const grab = () => { render(); return ctx.getImageData(0, 0, canvas.width, canvas.height); };
  const pixel = (img, x, y) => { const i = (Math.round(y * pixelRatio) * img.width + Math.round(x * pixelRatio)) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
  const diff = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  camera.zoom = 1;
  const one = grab();
  const [px, py] = fromClient(cx, cy);
  camera.zoom = z; camera.x = px - cx / z; camera.y = py - cy / z;
  const two = grab();
  Object.assign(camera, saved);
  render();
  let mapped = 0, same = 0, n = 0;
  for (let y = viewH * 0.3; y < viewH * 0.7; y += 7) for (let x = viewW * 0.3; x < viewW * 0.7; x += 7) {
    const b = pixel(two, x, y);
    mapped += diff(b, pixel(one, cx + (x - cx) / z, cy + (y - cy) / z));
    same += diff(b, pixel(one, x, y));
    n++;
  }
  mapped /= n; same /= n;
  const ok = mapped < 0.5 * same;
  return `${ok ? 'ZOOM_PIXELS_OK' : 'ZOOM_PIXELS_FAIL'} mapped=${mapped.toFixed(1)} unmapped=${same.toFixed(1)} samples=${n}`;
})();
