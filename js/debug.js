// The debug menu: every entry of TUNABLES, built from the registry so a new parameter cannot
// be missed, plus this mission's colour grade and a frame meter. Opened with the backquote
// key, ?debug, or the button in Options. It changes what is drawn, never the battle.

const debugPanel = document.getElementById('debug');
let debugMeter = null; // the frame meter's rAF callback while the menu is open

const escapeHtml = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function control(key, label, value, [min, max, step] = []) {
  const name = escapeHtml(label), at = `data-key="${escapeHtml(key)}"`;
  if (typeof value === 'boolean') return `<label><span>${name}</span><input type="checkbox" ${at} ${value ? 'checked' : ''}></label>`;
  if (typeof value === 'string') return `<label><span>${name}</span><input type="color" ${at} value="${value}"></label>`;
  return `<label><span>${name}</span><input type="range" ${at} min="${min}" max="${max}" step="${step}" value="${value}"><output>${value}</output></label>`;
}

// `reset` is the data attribute its button carries: a key prefix, or the group's own name.
const section = (title, [reset, what], rows) =>
  `<details open><summary>${escapeHtml(title)}</summary>${rows}<button class="small" data-${reset}="${escapeHtml(what)}">Reset ${escapeHtml(title.toLowerCase())}</button></details>`;

function missionSection() {
  const m = currentMission(), prefix = `grade.${m.name}.`, grade = gradeFor(m);
  const menu = (key, label, table) => `<label><span>${label}</span><select data-key="${escapeHtml(prefix + key)}">${Object.entries(table).map(([value, t]) =>
    `<option value="${value}" ${tune(prefix + key, m.conditions[key]) === value ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>`;
  return section(`${m.name} grade`, ['reset', prefix], menu('hour', 'Hour', HOURS) + menu('air', 'Air', AIRS)
    + Object.entries(GRADE_PARAMS).map(([key, [label, ...range]]) => control(prefix + key, label, grade[key], range)).join(''));
}

function debugHtml() {
  const groups = new Map(); // group name -> its controls
  for (const [key, spec] of Object.entries(TUNABLES))
    groups.set(spec.group, (groups.get(spec.group) ?? '') + control(key, spec.label, tune(key), [spec.min, spec.max, spec.step]));
  return `<header><h2>Tuning</h2><output id="debug-fps"></output><button class="small" data-close>Close</button></header>
    ${missionSection()}
    ${[...groups].map(([name, rows]) => section(name, ['reset-group', name], rows)).join('')}
    <div class="debug-actions"><button class="small" data-reset="">Reset everything</button><button class="small" data-copy>Copy as JSON</button></div>
    <textarea id="debug-json" readonly rows="4" hidden></textarea>`;
}

function meterFrames() {
  let last = 0, shown = 0, times = [];
  const read = now => {
    if (debugMeter !== read) return; // shut, or reopened: this loop is over
    if (last) times.push(now - last);
    last = now;
    if (now - shown > 500 && times.length) {
      const mean = times.reduce((a, b) => a + b, 0) / times.length, el = document.getElementById('debug-fps');
      el.textContent = `${Math.round(1000 / mean)} fps · worst ${Math.max(...times).toFixed(0)} ms · ${particles.length} particles`;
      shown = now;
      times = [];
    }
    requestAnimationFrame(read);
  };
  debugMeter = read;
  requestAnimationFrame(read);
}

function toggleDebug(open = debugPanel.hidden) {
  debugPanel.hidden = !open;
  if (!open) { debugMeter = null; document.activeElement?.blur?.(); return; }
  debugPanel.innerHTML = debugHtml();
  meterFrames();
}

debugPanel.addEventListener('input', e => {
  const { key } = e.target.dataset;
  if (!key) return;
  const { type } = e.target;
  setTune(key, type === 'checkbox' ? e.target.checked : type === 'range' ? Number(e.target.value) : e.target.value);
  if (type === 'range' && e.target.nextElementSibling) e.target.nextElementSibling.textContent = e.target.value;
  if (/^grade\..*\.(hour|air)$/.test(key)) debugPanel.innerHTML = debugHtml(); // the derived values moved
});

debugPanel.addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  const { reset, resetGroup, close, copy } = button.dataset;
  if (close !== undefined) toggleDebug(false);
  if (reset !== undefined) resetTune(reset);
  if (resetGroup !== undefined)
    for (const key of Object.keys(tuned)) if (TUNABLES[key]?.group === resetGroup) resetTune(key);
  if (reset !== undefined || resetGroup !== undefined) debugPanel.innerHTML = debugHtml();
  if (copy !== undefined) {
    const box = document.getElementById('debug-json');
    box.value = JSON.stringify(tuned, null, 2);
    box.hidden = false;
    box.select?.();
    globalThis.navigator?.clipboard?.writeText(box.value).catch(() => {}); // the box is there if it is refused
  }
});

addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (key === '`' && !e.repeat) toggleDebug();
  else if (key === 'escape' && !debugPanel.hidden && e.target.closest?.('#debug')) toggleDebug(false);
});

// The mech lab and the briefing are built once; redraw what an edit changes on them.
on('tune', ({ key }) => {
  if (phase === 'lab' && (!key || key === 'icons.show')) { // sizes are CSS variables
    const held = document.activeElement;
    showLab();
    held?.focus?.();
  }
  const line = phase === 'brief' && document.getElementById('dialog').querySelector('.conditions');
  if (line) line.textContent = conditionsLabel(currentMission());
});

on('missionStart', () => { if (!debugPanel.hidden) debugPanel.innerHTML = debugHtml(); }); // another mission's grade

document.getElementById('debug-open').addEventListener('click', () => { optionsPanel.hidePopover?.(); toggleDebug(true); });
debugPanel.hidden = true;
if (globalThis.location?.search.includes('debug')) toggleDebug(true);
