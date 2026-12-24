// Colour grade per mission, derived from its conditions: the hour sets light and split tone,
// the air sets haze, wind and the colour of kicked-up dust. Cosmetic only; post.js draws it,
// effects.js borrows the wind and dust. Every value can be overridden per mission.

// Grade values: [label, min, max, step], or [label] for a '#rrggbb' colour.
const GRADE_PARAMS = {
  exposure: ['Exposure (EV)', -1, 1, 0.01],
  contrast: ['Contrast', 0.6, 1.6, 0.01],
  saturation: ['Saturation', 0, 2, 0.01],
  temperature: ['Warmth', -1, 1, 0.01],
  tint: ['Green / magenta', -1, 1, 0.01],
  shadows: ['Shadow tone'],
  shadowAmount: ['Shadow toning', 0, 1, 0.01],
  highlights: ['Highlight tone'],
  highlightAmount: ['Highlight toning', 0, 1, 0.01],
  haze: ['Distance haze', 0, 0.6, 0.01],
  hazeColor: ['Haze colour'],
  vignette: ['Vignette', 0, 0.8, 0.01],
};

const HOURS = {
  dawn: { label: 'Dawn', exposure: 0.1, contrast: 1.04, saturation: 1.05, temperature: 0.3, tint: -0.05,
    shadows: '#3346a8', shadowAmount: 0.22, highlights: '#ffb37a', highlightAmount: 0.3, vignette: 0.3 },
  noon: { label: 'Noon', exposure: 0.16, contrast: 1.14, saturation: 0.96, temperature: 0.12, tint: 0,
    shadows: '#4a5478', shadowAmount: 0.1, highlights: '#fff0c4', highlightAmount: 0.18, vignette: 0.18 },
  dusk: { label: 'Dusk', exposure: -0.06, contrast: 1.1, saturation: 1.12, temperature: -0.22, tint: 0.02,
    shadows: '#1c2492', shadowAmount: 0.34, highlights: '#ff7a3c', highlightAmount: 0.36, vignette: 0.42 },
};

const AIRS = {
  mist: { label: 'ground mist', haze: 0.2, hazeColor: '#8ea2cc', saturation: 0.92, contrast: 0.97, temperature: -0.04, wind: [6, -3], dust: '#b9ac96' },
  dust: { label: 'blowing dust', haze: 0.18, hazeColor: '#c49a68', saturation: 1, contrast: 0.98, temperature: 0.16, wind: [24, 7], dust: '#d9b886' },
  smoke: { label: 'ash and smoke', haze: 0.16, hazeColor: '#54404e', saturation: 0.86, contrast: 1.05, temperature: 0, wind: [11, -9], dust: '#8d7d74' },
};

// The hour and air of a mission, as set in missions.js unless overridden.
function conditionsOf(mission) {
  const pick = (table, key) => table[tune(`grade.${mission.name}.${key}`, mission.conditions[key])] ?? table[mission.conditions[key]];
  return { hour: pick(HOURS, 'hour'), air: pick(AIRS, 'air') };
}
const conditionsLabel = mission => { const { hour, air } = conditionsOf(mission); return `${hour.label} · ${air.label}`; };

// What the conditions alone give, before overrides.
function derivedGrade(mission) {
  const { hour, air } = conditionsOf(mission), round = v => Math.round(v * 100) / 100;
  return { ...Object.fromEntries(Object.keys(GRADE_PARAMS).map(key => [key, hour[key] ?? air[key]])),
    saturation: round(hour.saturation * air.saturation), contrast: round(hour.contrast * air.contrast), temperature: round(hour.temperature + air.temperature) };
}

function gradeFor(mission) {
  return Object.fromEntries(Object.entries(derivedGrade(mission)).map(([key, value]) => {
    const set = tune(`grade.${mission.name}.${key}`, value), [, min, max] = GRADE_PARAMS[key];
    return [key, typeof set === 'number' ? clamp(set, min, max) : set];
  }));
}

const airNow = () => conditionsOf(currentMission()).air;
