// Browser-only pixel gate for enemy callouts (js/tactics.js). Evaluate in a loaded page.
// Starts Iron Gate, lets a squad of three meet the lance so the AI calls FLANK by itself,
// and checks the word paints over that enemy, differs from FALL BACK, stays hidden with
// its enemy and is gone once it expires. Leaves callouts up for a capture.
(() => {
  mode = 'campaign'; campaign = newCampaign(); campaign.mission = 2;
  setOption('difficulty', 'normal');
  showBriefing(); phase = 'play'; overlay.hidden = true;
  if (tacticsTier() < 2) return 'TACTICS_PIXELS_FAIL Iron Gate has no squads';
  const lance = playerUnits(), mid = tacticsCentre(lance);
  const spot = (dx, dy) => { const p = tacticsGround({ x: mid.x + dx, y: mid.y + dy }); return [p.x, p.y]; };
  units = [...lance];
  const squad = [['raider', 60, -170], ['tank', 120, -150], ['brute', 150, -90]].map(([type, dx, dy]) => spawnUnit(type, ENEMY, spot(dx, dy)));
  tacticsEnlist();
  tacticsAssign(tacticsSquad(squad[0]), 'assault');
  updateSenses(PLAYER, true); updateSenses(ENEMY, true);
  for (let i = 0; i < 40 && !cmCalls.some(c => c.kind === 'tacFlank'); i++) update(0.05);
  const called = cmCalls.find(c => c.kind === 'tacFlank');
  if (!called) return 'TACTICS_PIXELS_FAIL the squad never called FLANK';
  const foe = liveUnit(called.id);
  particles = []; beams = []; shots = [];
  updateSenses(PLAYER, true); updateFog();
  centerCameraOn(squad.map(u => u.id)); updateHud();

  const k = camera.zoom * pixelRatio, px = 1 / camera.zoom, [sx, sy] = toScreen(foe.x, foe.y), top = sy - unitTop(foe);
  const grab = () => { render(); return ctx.getImageData(Math.round((sx - 20 * px - camera.x) * k), Math.round((top - 42 * px - camera.y) * k), Math.round(80 * px * k), Math.round(18 * px * k)).data; };
  const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++; return n; };
  const orange = d => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 90 && d[i + 1] < 170 && d[i + 2] < 90) n++; return n; };
  const least = 20 * pixelRatio * pixelRatio;

  const flank = grab();
  cmCalls = []; const none = grab();
  tacticsCall(foe, 'tacFallBack', true); const back = grab();
  cmCalls = [{ id: foe.id, kind: 'tacFlank', until: missionTime - 0.1 }]; const expired = grab();
  const kept = tracks[PLAYER]; tracks[PLAYER] = new Map();
  cmCalls = []; const dark = grab();
  tacticsCall(foe, 'tacFlank', true); const hidden = grab();
  tracks[PLAYER] = kept;

  const checks = [['FLANK paints over its enemy', diff(flank, none) > least], ['FLANK is in the signal colour', orange(flank) > orange(none) + least / 2],
    ['FALL BACK differs from FLANK', diff(back, flank) > least], ['expired callout is gone', diff(expired, none) < least / 4],
    ['no callout over an unseen enemy', diff(hidden, dark) < least / 4]];

  cmCalls = [];
  tacticsCall(foe, 'tacFlank', true);
  tacticsCall(squad.find(u => u !== foe), 'tacFallBack', true);
  render();
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return failed.length ? `TACTICS_PIXELS_FAIL ${failed.join('; ')} ${JSON.stringify({ flank: diff(flank, none), orange: orange(flank) - orange(none), back: diff(back, flank) })}` : `TACTICS_PIXELS_OK ${checks.length} checks`;
})();
