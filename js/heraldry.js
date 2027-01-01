// Persistent cosmetic purse. Campaign and Contract Run may wear owned skins and holos.
// The sim never reads this file.

const HERALDRY_KEY = 'ironfall-heraldry';
const MARKS_PER_WIN = 8;

const HERALDRY_SKINS = {
  stock:   { name: 'Stock livery', price: 0,  stripe: null,      armor: null },
  dusk:    { name: 'Dusk stripe',  price: 12, stripe: '#c4a46a', armor: '#2a3148' },
  foundry: { name: 'Foundry rust', price: 16, stripe: '#d4783a', armor: '#3a2c28' },
  ash:     { name: 'Ash field',    price: 14, stripe: '#c8c0a8', armor: '#34342e' },
  gilt:    { name: 'House gilt',   price: 20, stripe: '#e0c56a', armor: '#2c3550' },
};

const HERALDRY_HOLOS = {
  none:    { name: 'No holo',     price: 0,  panel: null,      mark: null },
  chevron: { name: 'Chevron holo', price: 10, panel: '#c5d0ea', mark: 'chevron' },
  halo:    { name: 'Halo holo',    price: 14, panel: '#fff1a8', mark: 'halo' },
  bar:     { name: 'Bar holo',     price: 12, panel: '#9eb0d8', mark: 'bar' },
};

const blankHeraldry = () => ({ marks: 0, skins: ['stock'], holos: ['none'], worn: {} });

function loadHeraldry() {
  try {
    const saved = JSON.parse(localStorage.getItem(HERALDRY_KEY));
    if (saved && Array.isArray(saved.skins)) {
      return {
        marks: Math.max(0, saved.marks | 0),
        skins: saved.skins.includes('stock') ? saved.skins : ['stock', ...saved.skins],
        holos: saved.holos?.includes('none') ? saved.holos : ['none', ...(saved.holos || [])],
        worn: saved.worn && typeof saved.worn === 'object' ? saved.worn : {},
      };
    }
  } catch {}
  return blankHeraldry();
}

let heraldry = loadHeraldry();

function saveHeraldry() {
  try { localStorage.setItem(HERALDRY_KEY, JSON.stringify(heraldry)); } catch {}
}

function grantHeraldryMarks(n) {
  heraldry.marks = Math.max(0, (heraldry.marks || 0) + n);
  saveHeraldry();
}

function buyHeraldry(kind, id) {
  const table = kind === 'holo' ? HERALDRY_HOLOS : HERALDRY_SKINS;
  const row = table[id];
  if (!row) return false;
  const owned = kind === 'holo' ? heraldry.holos : heraldry.skins;
  if (owned.includes(id)) return true;
  if (heraldry.marks < row.price) return false;
  heraldry.marks -= row.price;
  owned.push(id);
  saveHeraldry();
  return true;
}

function wearKey(unitOrKey) {
  if (typeof unitOrKey === 'string') return unitOrKey;
  if (mode === 'run') return unitOrKey.lanceId || unitOrKey.type;
  return unitOrKey.type;
}

function equipHeraldry(key, kind, id) {
  const owned = kind === 'holo' ? heraldry.holos : heraldry.skins;
  if (!owned.includes(id)) return false;
  heraldry.worn[key] = { ...(heraldry.worn[key] || {}), [kind]: id };
  saveHeraldry();
  return true;
}

function heraldryLookOf(skinId = 'stock', holoId = 'none') {
  const base = TEAM_COLORS[PLAYER];
  const skin = HERALDRY_SKINS[skinId] || HERALDRY_SKINS.stock;
  const holo = HERALDRY_HOLOS[holoId] || HERALDRY_HOLOS.none;
  return {
    armor: skin.armor || base.armor,
    stripe: skin.stripe || base.stripe,
    panel: holo.panel || base.panel,
    mark: holo.mark || '',
  };
}

function heraldryColors(u) {
  const base = TEAM_COLORS[u.team] || TEAM_COLORS[0];
  if (u.team !== PLAYER) return base;
  const worn = heraldry.worn[wearKey(u)] || {};
  const look = heraldryLookOf(worn.skin, worn.holo);
  return { ...base, stripe: look.stripe, armor: look.armor, panel: look.panel };
}

function liverySvg(skinId = 'stock', holoId = 'none') {
  const c = heraldryLookOf(skinId, holoId);
  const mark = c.mark === 'chevron' ? `<path d="M22 46l10 8 10-8" fill="none" stroke="${c.stripe}" stroke-width="3"/>`
    : c.mark === 'halo' ? `<circle cx="32" cy="48" r="7" fill="none" stroke="${c.stripe}" stroke-width="3"/>`
    : c.mark === 'bar' ? `<rect x="22" y="46" width="20" height="4" fill="${c.stripe}"/>`
    : '';
  return `<svg class="livery" viewBox="0 0 64 80" data-skin="${skinId}" data-holo="${holoId}" data-armor="${c.armor}" data-stripe="${c.stripe}" data-panel="${c.panel}" aria-hidden="true">
    <rect x="24" y="14" width="16" height="12" fill="${c.armor}"/>
    <rect x="18" y="26" width="28" height="24" fill="${c.armor}"/>
    <rect x="18" y="32" width="28" height="5" fill="${c.stripe}"/>
    <rect x="26" y="38" width="12" height="8" fill="${c.panel}"/>
    ${mark}
    <rect x="14" y="50" width="10" height="20" fill="${c.armor}"/>
    <rect x="40" y="50" width="10" height="20" fill="${c.armor}"/>
    <rect x="12" y="28" width="6" height="14" fill="${c.panel}"/>
    <rect x="46" y="28" width="6" height="14" fill="${c.panel}"/>
  </svg>`;
}

function showHeraldry() {
  phase = 'brief';
  const keys = mode === 'run' && campaign?.hangar ? lanceIds() : ROSTER;
  const wearRows = keys.map(key => {
    const type = typeof mechType === 'function' ? mechType(key) : key;
    const worn = heraldry.worn[key] || {};
    const skinId = worn.skin || 'stock', holoId = worn.holo || 'none';
    const skins = heraldry.skins.map(id =>
      `<button class="secondary livery-pick${skinId === id ? ' on' : ''}" data-action="wear-skin" data-mech="${key}" data-item="${id}" title="${HERALDRY_SKINS[id].name}" aria-label="${HERALDRY_SKINS[id].name}${skinId === id ? ', on' : ''}" aria-pressed="${skinId === id}">${liverySvg(id, holoId)}</button>`).join('');
    const holos = heraldry.holos.map(id =>
      `<button class="secondary livery-pick${holoId === id ? ' on' : ''}" data-action="wear-holo" data-mech="${key}" data-item="${id}" title="${HERALDRY_HOLOS[id].name}" aria-label="${HERALDRY_HOLOS[id].name}${holoId === id ? ', on' : ''}" aria-pressed="${holoId === id}">${liverySvg(skinId, id)}</button>`).join('');
    return `<article class="stat-card heraldry-wear fr" data-mech="${key}"><small>${UNIT_TYPES[type].name}</small>${liverySvg(skinId, holoId)}<b>${HERALDRY_SKINS[skinId].name}</b><div class="livery-row">${skins}</div><div class="livery-row">${holos}</div></article>`;
  }).join('');
  const shop = [
    ...Object.entries(HERALDRY_SKINS).filter(([, s]) => s.price).map(([id, s]) =>
      `<article class="stat-card heraldry-shop fr"><small>Skin</small><b>${s.name}</b>${liverySvg(id, 'none')}
        <button class="secondary" data-action="buy-skin" data-item="${id}" ${heraldry.skins.includes(id) || heraldry.marks < s.price ? 'disabled' : ''}>
          ${heraldry.skins.includes(id) ? 'Owned' : s.price + ' marks'}
        </button></article>`),
    ...Object.entries(HERALDRY_HOLOS).filter(([, s]) => s.price).map(([id, s]) =>
      `<article class="stat-card heraldry-shop fr"><small>Holo</small><b>${s.name}</b>${liverySvg('stock', id)}
        <button class="secondary" data-action="buy-holo" data-item="${id}" ${heraldry.holos.includes(id) || heraldry.marks < s.price ? 'disabled' : ''}>
          ${heraldry.holos.includes(id) ? 'Owned' : s.price + ' marks'}
        </button></article>`),
  ].join('');
  const back = mode === 'run' && campaign?.contract ? 'brief'
    : mode === 'run' && campaign?.seed ? 'starmap'
    : mode === 'campaign' ? 'brief' : 'modes';
  showScreen(`
    <p class="kicker"><span>Heraldry</span><em>Marks ${heraldry.marks}</em></p>
    <h1>Heraldry</h1>
    ${screenNav(`<button class="start-button" data-action="${back}" data-focus>Back</button>`)}
    ${cardGrid(statCard('Marks', heraldry.marks) + callsignCard() + statCard('Purse', 'Persists across runs'))}
    <h2>Wear</h2>
    <div class="card-grid">${wearRows}</div>
    <h2>Store</h2>
    <div class="card-grid">${shop}</div>`, true);
}
