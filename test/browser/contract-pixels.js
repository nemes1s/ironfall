// Pixel gate for contract presentation: risk tags on the board, intel cards in the briefing,
// the hold zone and its progress arc, intel diamonds, target marks, locked stages and event notes.
(() => {
  const checks = [], check = (what, ok) => checks.push([what, !!ok]);
  startRun(3);
  const cards = [...dialog.querySelectorAll('.contract')];
  check('three risk tags', cards.every(c => c.querySelector('.risk')?.getBoundingClientRect().height > 0));
  check('hazardous tag stands out', cards.length === 3 && getComputedStyle(cards[2].querySelector('.risk')).color !== getComputedStyle(cards[0].querySelector('.risk')).color);
  check('tags stay inside their card', cards.every(c => { const a = c.getBoundingClientRect(), b = c.querySelector('.tags').getBoundingClientRect(); return b.right <= a.right + 1 && b.left >= a.left - 1; }));

  const job = campaign.board[1];
  job.template = 'holdout';
  job.mission = generateMission({ seed: 21, world: job.world, employer: job.employer, enemy: 'vesper', template: 'holdout', depth: 2, risk: 'mid', mods: ['reserve'] });
  job.mission.objectives.splice(1, 0, { id: 'later', after: ['uplink'], type: 'reach', at: [32, 24], reward: 100, text: 'Later' });
  takeContract(job.id); showBriefing();
  check('intel cards', dialog.querySelectorAll('.help-card.intel').length >= 3);

  phase = 'play'; overlay.hidden = true;
  const o = objectives[0], spot = tileSpot(o.at), me = playerUnits()[0];
  const orange = d => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 90 && d[i + 1] < 170 && d[i + 2] < 90) n++; return n; };
  const red = d => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 90 && d[i + 2] > 50 && d[i + 2] < 130) n++; return n; };
  const frame = () => { render(); return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data; };
  const look = (x, y) => { const [sx, sy] = toScreen(x, y), [w, h] = viewSpan(); camera.x = sx - w / 2; camera.y = sy - h / 2; };

  const foes = units.filter(u => u.team !== PLAYER);
  units = units.filter(u => u.team === PLAYER);
  me.x = spot.x; me.y = spot.y; updateFog(); look(spot.x, spot.y);
  o.held = 0; const empty = orange(frame());
  o.held = o.seconds * 0.6; const part = orange(frame());
  o.contested = true; const fought = red(frame());
  o.contested = false; const calm = red(frame());
  o.status = 'done'; const none = orange(frame()); o.status = 'open';
  check(`zone drawn (${empty}/${none})`, empty > none + 100);
  check(`progress arc (${part}/${empty})`, part > empty + 150);
  check(`contested zone red (${fought}/${calm})`, fought > calm + 100);

  updateHud();
  check('locked stage listed', objectivePanel.querySelector('li.locked'));
  check('hold progress listed', /60%/.test(objectivePanel.textContent));

  const lead = intelSpots()[0];
  if (lead) {
    look(lead.x, lead.y);
    const lit = orange(frame()), mast = objectives.find(q => q.tag === 'mast');
    mast.status = 'failed'; const dark = orange(frame()); mast.status = 'open';
    check(`intel diamond (${lit}/${dark})`, lit > dark + 20);
  } else check('intel spot exists', false);

  const foe = foes.find(u => u.tag === 'mast');
  foe.x = spot.x + 60; foe.y = spot.y - 60; units.push(foe);
  o.status = 'done'; objectives[1].status = 'done';
  updateFog(); look(foe.x, foe.y);
  const named = orange(frame()); foe.mark = null; const plain = orange(frame()); foe.mark = 'Comms mast';
  check(`target mark (${named}/${plain})`, named > plain + 10);

  directorSay('Hostiles inbound'); updateNote();
  check('event note', !notePanel.hidden && notePanel.textContent.includes('Hostiles inbound'));

  const failed = checks.filter(([, ok]) => !ok).map(([w]) => w);
  return failed.length ? 'CONTRACT_PIXELS_FAIL ' + failed.join('; ') : `CONTRACT_PIXELS_OK ${checks.length} checks`;
})();
