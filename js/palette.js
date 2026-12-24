// The key colours, editable in the debug menu. One call pushes them to everything that holds a
// copy: the canvas palette, the damage diagram, minimap dots, our mechs' livery and style.css.

tunables('color', 'Key colours', {
  key: ['Key yellow', PALETTE.key],
  deep: ['Deep blue', PALETTE.deep],
  signal: ['Caution', PALETTE.signal],
  alert: ['Danger', PALETTE.alert],
});

function applyPalette() {
  for (const name of ['key', 'deep', 'signal', 'alert']) {
    PALETTE[name] = tune(`color.${name}`);
    document.documentElement?.style.setProperty(`--${name}`, PALETTE[name]);
  }
  Object.assign(DOLL, { ok: PALETTE.key, worn: PALETTE.signal, critical: PALETTE.alert, mark: PALETTE.alert, lock: PALETTE.alert });
  TEAM_DOT.splice(0, 3, PALETTE.key, PALETTE.alert, PALETTE.signal);
  // Deep blue alone is too dark under the model lighting; lift it toward a brighter blue.
  Object.assign(TEAM_COLORS[PLAYER], { armor: mixHex(PALETTE.deep, '#3f7bff', 0.4), stripe: PALETTE.key });
}
on('tune', ({ key }) => { if (key.startsWith('color.') || key === '') applyPalette(); });
applyPalette();
