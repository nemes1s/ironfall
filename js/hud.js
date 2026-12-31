// The battle HUD: counters and objectives, a cell per mech with its damage diagram, and the
// command panel's data tab. Layout and look are in style.css; the order buttons are wired
// in input.js, the marks on the field are in marks.js.

const unitInSlot = slot => playerUnits().find(u => u.slot === slot);

const PART_NAMES = {
  torso: 'Torso', armL: 'L arm', armR: 'R arm', legL: 'L leg', legR: 'R leg',
  legFL: 'FL leg', legFR: 'FR leg', legML: 'ML leg', legMR: 'MR leg', legBL: 'BL leg', legBR: 'BR leg',
};
const moduleName = id => id === 'pd' ? 'PD' : id.replace(/(L|R)$/, ' $1').replace(/^./, c => c.toUpperCase());

// Class for a 0..1 share of health, at the diagram's thresholds.
const wear = share => (share < DOLL.criticalAt ? 'crit' : share < DOLL.wornAt ? 'warn' : '');

function drawDoll(canvas, u) {
  const dctx = canvas.getContext('2d');
  dctx.setTransform(canvas.width / DOLL.w, 0, 0, canvas.height / DOLL.h, 0, 0);
  if (u) drawPaperdoll(dctx, u);
  else dctx.clearRect(0, 0, DOLL.w, DOLL.h);
}
const dollCanvas = attributes => `<canvas class="doll" width="${DOLL.w * 4}" height="${DOLL.h * 4}" ${attributes}></canvas>`;

function buildCards() {
  cardBar.innerHTML = (testRange ? [testRange.key] : typeof lanceIds === 'function' ? lanceIds() : ROSTER).map((id, i) => {
    const type = typeof mechType === 'function' ? mechType(id) : id;
    return `
    <button class="card fr" data-slot="${i}">
      <span class="head"><b>${i + 1}</b>${UNIT_TYPES[type].name}<i class="who"></i></span>
      <span class="health"><i></i></span>
      ${dollCanvas('')}
      <span class="read"></span>
    </button>`;
  }).join('');
}

// Share of the heat limit reached by the mech's hottest part or module.
const heatShare = u => clamp(Math.max(0, ...[...Object.values(u.body.parts), ...Object.values(u.body.modules)].map(n => n.heat || 0)) / HEAT.limit, 0, 1);

// The figures beside a cell's diagram. "Core" is `u.hp`: the worse of torso and reactor.
function cardReadout(u) {
  if (!u) return '<strong>LOST</strong>';
  const wait = Math.ceil(ultWait(u));
  const flags = [ULTIMATES[u.type] && `<span${wait ? '' : ' class="ult"'}>PWR${wait ? ' ' + wait : ''}</span>`, u.heatOverride && '<span class="ovr">OVR</span>', u.silent && '<span class="sil">SIL</span>', threatened(u) && '<span class="lck">LOCK</span>',
    u.cmHold && modulesWith(u, 'cm').length && '<span class="ovr">HOLD</span>',
    ...chargesLeft(u).map(({ kind, ammo }) => `<span class="cm">${CM_FLAG[kind]} ${ammo}</span>`),
    launchersOf(u).length && `<span class="rkt">RKT ${roundsLeft(u)}</span>`].filter(Boolean).join('');
  return `<strong>${Math.max(1, Math.round(u.hp / statsOf(u).maxHp * 100))}</strong><em>Core %</em>`
    + `<span class="heat">Heat<i style="--h:${Math.round(heatShare(u) * 100)}%"></i></span><span class="flags">${flags}</span>`;
}

function moduleState(m) {
  if (m.hp <= 0) return ['OUT', 'crit'];
  if (m.jammed > 0) return ['JAM', 'crit'];
  if (m.hot) return ['HOT', 'warn'];
  return m.hp < m.max / 2 ? ['DMG', 'warn'] : ['RDY', ''];
}

// The data tab's table: health and armor by part, then each weapon.
function unitData(u) {
  const parts = Object.entries(u.body.parts).map(([id, p]) => {
    const gone = p.state !== 'ok', share = gone ? 0 : p.hp / p.max;
    return `<tr><th>${PART_NAMES[id] || id}</th><td class="${gone ? 'crit' : wear(share)}">${gone ? 'OUT' : Math.round(share * 100) + '%'}</td>`
      + `<td>${gone ? '–' : Math.round(p.armor.front)}</td><td>${gone ? '–' : Math.round(p.armor.rear)}</td></tr>`;
  }).join('');
  const guns = Object.entries(u.body.modules).filter(([id]) => ['weapon', 'launcher', 'cm', 'pd', 'droneBay'].includes(moduleOf(u, id).role)).map(([id, m]) => {
    const [label, style] = moduleState(m);
    const name = ITEMS[moduleOf(u, id).item]?.name || moduleName(id);
    return `<tr><th title="${name}">${name}</th><td class="${style}">${label}</td><td>${Math.round(m.heat || 0)}°</td><td>${m.ammo ?? ''}</td></tr>`;
  }).join('');
  // The name heads the table rather than taking a line of its own: a mech with a full kit has 11 rows.
  return `<table><tr class="who"><th>${u.slot + 1} ${UNIT_TYPES[u.type].name}</th><th>HP</th><th>Frt</th><th>Rear</th></tr>${parts}`
    + `<tr class="sep"><th colspan="4">Weapons</th></tr>${guns}</table>`;
}

function updateData() {
  const u = playerUnits().find(p => selected.has(p.id)) || playerUnits()[0];
  document.getElementById('data-text').innerHTML = u ? unitData(u) : '';
  drawDoll(document.getElementById('data-doll'), u);
}

// A strip under the top: what an armed power is waiting for, or co-op news.
const notePanel = document.getElementById('note');
function updateNote() {
  const u = phase === 'play' && liveUnit(aiming);
  const text = [u && `${ULTIMATES[u.type].name}: pick a spot`, coopNote(), directorNote()].filter(Boolean).join(' · ');
  if (notePanel.textContent !== text) notePanel.textContent = text;
  notePanel.hidden = !text || !overlay.hidden; // it would cover a screen's words
}

let objectivesHtml = '';
function updateHud() {
  statusPanel.innerHTML = [
    ['Time', formatTime(missionTime)],
    ['Kills', String(kills).padStart(2, '0')],
    ...(mode === 'duel' ? [] : [['Bounty', Math.round(bounty)]]),
    ['Lance', `${playerUnits().length}/${testRange ? 1 : typeof lanceSize === 'function' ? lanceSize() : ROSTER.length}`],
  ].map(([label, value]) => `<span><small>${icon(label.toLowerCase())}${label}</small>${value}</span>`).join('');

  const done = objectives.filter(o => o.status === 'done').length;
  const html = `<div class="title"><span>${currentMission().name}</span><em>${done} / ${objectives.length}</em></div><ul>${objectives.map(o => {
    const kind = OBJECTIVE_TYPES[o.type], locked = o.status === 'open' && objectiveLocked(o);
    let progress = locked ? '' : kind.label ? kind.label(o) : o.total > 1 ? ` (${o.total - countLeft(o)}/${o.total})` : '';
    if (o.deadline && o.status === 'open') progress += ` <small>${formatTime(Math.max(0, Math.ceil(o.deadline - missionTime)))}</small>`;
    return `<li class="${locked ? 'locked' : o.skipped ? 'skipped' : o.status}"><i></i><span>${o.group ? 'Either: ' : ''}${o.text}${progress}${o.reward ? ` <small>+${formatCredits(o.reward)}</small>` : ''}</span></li>`;
  }).join('')}</ul>`;
  if (html !== objectivesHtml) objectivePanel.innerHTML = objectivesHtml = html; // replacing it mid-tap would lose the tap

  const [w, h] = viewSpan(), at = screenToGround(camera.x + w / 2, camera.y + h / 2);
  document.getElementById('gridref').textContent = [at.x / TILE, MAP_H - at.y / TILE].map(v => String(Math.max(0, Math.floor(v))).padStart(3, '0')).join(' ');

  // Toggle buttons light up while every selected mech has the mode on.
  const picked = [...selected].map(liveUnit).filter(Boolean);
  document.querySelector?.('[data-cmd="power"]')?.classList.toggle('on', picked.some(canUlt));
  for (const button of document.getElementById('cmds').querySelectorAll('[data-cmd]')) {
    const flag = { override: 'heatOverride', silent: 'silent', cm: 'cmHold' }[button.dataset.cmd];
    if (flag) button.classList.toggle('on', picked.length > 0 && picked.every(u => u[flag]));
  }

  for (const card of cardBar.querySelectorAll('.card')) {
    const u = unitInSlot(+card.dataset.slot), share = u ? u.hp / statsOf(u).maxHp : 0;
    const owner = owners?.[+card.dataset.slot];
    card.classList.toggle('ally', !!owners && owner !== localPlayer);
    card.querySelector('.who').textContent = owners ? `P${owner + 1}` : '';
    if (owners) card.style.setProperty('--who', PLAYER_COLORS[owner]);
    card.classList.toggle('dead', !u);
    card.classList.toggle('selected', !!u && selected.has(u.id));
    card.classList.toggle('warn', !!u && wear(share) === 'warn');
    card.classList.toggle('crit', !!u && wear(share) === 'crit');
    card.querySelector('.health i').style.width = share * 100 + '%';
    card.querySelector('.read').innerHTML = cardReadout(u);
    drawDoll(card.querySelector('.doll'), u);
  }
  updateData();
}

// On small screens the objectives are folded to one line (style.css); tap to unfold.
objectivePanel.addEventListener('click', () => objectivePanel.classList.toggle('unfolded'));

// Map and data share one window of the command panel.
document.getElementById('tabs').addEventListener('click', e => {
  const tab = e.target.closest('[data-tab]');
  if (!tab) return;
  document.getElementById('mfd').classList.toggle('data', tab.dataset.tab === 'data');
  for (const b of document.getElementById('tabs').querySelectorAll('[data-tab]')) b.classList.toggle('on', b === tab);
  tab.blur();
});
