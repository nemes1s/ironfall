// Browser-only pixel gate for the missile-era enemies. Evaluate in a page with a battle in
// play (paste into the console, or CDP Runtime.evaluate). Stands each new enemy type alone on
// open ground beside the mortar and checks it paints a body of its own with team red on it,
// and that no two types look alike.
(() => {
  const mortar = playerUnits().find(o => o.type === 'mortar');
  if (!mortar) return 'ENEMY_PIXELS_FAIL no mortar';
  const kept = units, at = [mortar.x + 130, mortar.y + 40];
  centerCameraOn([mortar.id]);
  const k = camera.zoom * pixelRatio, [sx, sy] = toScreen(at[0], at[1]);
  const grab = () => ctx.getImageData(Math.round((sx - 30 - camera.x) * k), Math.round((sy - 55 - camera.y) * k), Math.round(60 * k), Math.round(70 * k)).data;
  const stand = type => {
    units = [...kept];
    if (type) {
      const u = spawnUnit(type, ENEMY, at);
      u.heading = u.torso = PI / 4;
      units = [...kept, u];
      updateSenses(PLAYER, true);
      updateFog();
    }
    render();
    return grab();
  };
  const changed = (a, b) => { const out = []; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30) out.push(i); return out; };
  const TYPES = ['viper', 'hawk', 'jammer', 'nest'], bare = stand(null), drawn = {}, checks = [];
  for (const type of TYPES) {
    drawn[type] = stand(type);
    const mine = changed(drawn[type], bare);
    const red = mine.filter(i => drawn[type][i] > 120 && drawn[type][i + 1] < 100 && drawn[type][i + 2] < 90).length;
    checks.push([type + ' paints a body', mine.length > 600], [type + ' shows team red', red > 40]);
  }
  for (let i = 0; i < TYPES.length; i++) for (let j = i + 1; j < TYPES.length; j++)
    checks.push([TYPES[i] + ' differs from ' + TYPES[j], changed(drawn[TYPES[i]], drawn[TYPES[j]]).length > 250]);
  // Leave them side by side on screen, for a capture.
  units = [...kept, ...TYPES.map((type, i) => { const u = spawnUnit(type, ENEMY, [mortar.x + 60 + i * 55, mortar.y + 110 - i * 55]); u.heading = u.torso = PI / 4; return u; })];
  updateSenses(PLAYER, true); updateFog(); render();
  const png = canvas.toDataURL();
  units = kept; updateSenses(PLAYER, true); updateFog(); render();
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return JSON.stringify({ verdict: failed.length ? `ENEMY_PIXELS_FAIL ${failed.join('; ')}` : `ENEMY_PIXELS_OK ${checks.length} checks`, png });
})();
