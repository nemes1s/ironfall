// Player options: the Options panel and its saved settings.
// To add one: add a line here, then read it with option('key').
// It is an on/off switch, or a menu if it has `choices` ({value: {label}}).

const OPTIONS = {
  difficulty: { label: 'Difficulty', default: 'normal', choices: DIFFICULTY },
  graphics: { label: 'Graphics', default: 'high', choices: GRAPHICS },
  sound: { label: 'Sound effects', default: true },
  showRange: { label: 'Show weapon range of selected mechs', default: true },
};

const OPTIONS_KEY = 'ironfall-options';
let savedOptions = {};
try { savedOptions = JSON.parse(localStorage.getItem(OPTIONS_KEY)) || {}; } catch {}

const option = key => savedOptions[key] ?? OPTIONS[key].default;
let battleDifficulty = null; // set in co-op, where everyone must play the same one
const difficulty = () => DIFFICULTY[battleDifficulty ?? option('difficulty')];
const graphics = () => GRAPHICS[option('graphics')] ?? GRAPHICS.high;
function setOption(key, value) {
  savedOptions[key] = value;
  try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(savedOptions)); } catch {}
  emit('option', { key, value });
}

const optionsPanel = document.getElementById('options');
document.getElementById('options-list').innerHTML = Object.entries(OPTIONS).map(([key, o]) => o.choices ? `
  <label>${o.label} <select id="option-${key}" data-option="${key}">${Object.entries(o.choices).map(([value, c]) => `
    <option value="${value}" ${option(key) === value ? 'selected' : ''}>${c.label}</option>`).join('')}</select></label>` : `
  <label><input type="checkbox" id="option-${key}" data-option="${key}" ${option(key) ? 'checked' : ''}> ${o.label}</label>`).join('');
optionsPanel.addEventListener('change', e => setOption(e.target.dataset.option, e.target.type === 'checkbox' ? e.target.checked : e.target.value));
// Hand the keyboard back to the game, or Space would reopen the panel.
optionsPanel.addEventListener('toggle', e => { if (e.newState === 'closed') document.getElementById('options-button').blur(); });
