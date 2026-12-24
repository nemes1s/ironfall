// Every presentation parameter: declared next to the code that reads it, read with tune(key),
// edited live in the debug menu (debug.js), saved in this browser. Nothing here reaches the
// simulation: these change what is drawn, never how a battle goes.

const TUNABLES = {}; // key -> { group, label, value (default), min, max, step }
const TUNING_KEY = 'ironfall-tuning';
let tuned = {};
try {
  const saved = JSON.parse(localStorage.getItem(TUNING_KEY));
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) tuned = saved;
} catch {}

// Declares a group. Rows are key: [label, default, min, max, step]; a boolean or a '#rrggbb'
// default needs no range.
function tunables(prefix, group, rows) {
  for (const [key, [label, value, min, max, step]] of Object.entries(rows))
    TUNABLES[`${prefix}.${key}`] = { group, label, value, min, max, step };
}

// A saved value that fits what `fallback` and the declared range allow, else undefined.
function fitting(value, fallback, spec) {
  if (typeof value !== typeof fallback) return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? clamp(value, spec?.min ?? -Infinity, spec?.max ?? Infinity) : undefined;
  if (typeof fallback === 'string' && fallback.startsWith('#')) return /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
  return value;
}

// `fallback` serves keys whose default depends on something else (a mission's colour grade).
function tune(key, fallback = TUNABLES[key]?.value) {
  if (!(key in tuned)) return fallback;
  return fitting(tuned[key], fallback, TUNABLES[key]) ?? fallback;
}

function saveTuning() {
  try { localStorage.setItem(TUNING_KEY, JSON.stringify(tuned)); } catch {}
}
function setTune(key, value) {
  tuned[key] = value;
  saveTuning();
  emit('tune', { key, value });
}
function resetTune(prefix = '') {
  for (const key of Object.keys(tuned)) if (key.startsWith(prefix)) delete tuned[key];
  saveTuning();
  emit('tune', { key: prefix });
}
