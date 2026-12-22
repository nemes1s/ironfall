// Player options: the Options panel and its saved settings.
// To add one: add a line here, then read it with option('key').

const OPTIONS = {
  sound: { label: 'Sound effects', default: true },
  showRange: { label: 'Show weapon range of selected mechs', default: true },
};

const OPTIONS_KEY = 'ironfall-options';
let savedOptions = {};
try { savedOptions = JSON.parse(localStorage.getItem(OPTIONS_KEY)) || {}; } catch {}

const option = key => savedOptions[key] ?? OPTIONS[key].default;
function setOption(key, value) {
  savedOptions[key] = value;
  try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(savedOptions)); } catch {}
}

const optionsPanel = document.getElementById('options');
document.getElementById('options-list').innerHTML = Object.entries(OPTIONS).map(([key, o]) => `
  <label><input type="checkbox" id="option-${key}" data-option="${key}" ${option(key) ? 'checked' : ''}> ${o.label}</label>`).join('');
optionsPanel.addEventListener('change', e => setOption(e.target.dataset.option, e.target.checked));
// Hand the keyboard back to the game, or Space would reopen the panel.
optionsPanel.addEventListener('toggle', e => { if (e.newState === 'closed') document.getElementById('options-button').blur(); });
