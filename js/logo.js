// Persistent heraldic Logo constructor. Cosmetic only; the sim never reads this file.
// Heraldry skins/holos stay on their own purse.

const LOGO_KEY = 'ironfall-logo';
const LOGO_SLOTS = ['field', 'charge', 'helm', 'motto'];

const LOGO_PARTS = {
  fieldBone:    { slot: 'field',  name: 'Bone field',     fill: '#e6ebf5' },
  fieldDeep:    { slot: 'field',  name: 'Deep field',     fill: '#2c3f79' },
  fieldDusk:    { slot: 'field',  name: 'Dusk field',     fill: '#3a2c28', unlock: { wins: 1 } },
  fieldAsh:     { slot: 'field',  name: 'Ash field',      fill: '#34342e', unlock: { wins: 3 } },
  chargePlain:  { slot: 'charge', name: 'Plain charge',   mark: 'bar' },
  chargeChevron:{ slot: 'charge', name: 'Chevron charge', mark: 'chevron' },
  chargeStar:   { slot: 'charge', name: 'Star charge',    mark: 'star', unlock: { wins: 1 } },
  chargeSun:    { slot: 'charge', name: 'Sun charge',     mark: 'sun', unlock: { standing: 20 } },
  helmNone:     { slot: 'helm',   name: 'No helm' },
  helmCap:      { slot: 'helm',   name: 'Cap helm', unlock: { campaign: 1 } },
  helmCrest:    { slot: 'helm',   name: 'Crest helm', unlock: { wins: 2 } },
  mottoNone:    { slot: 'motto',  name: 'No motto' },
  mottoHold:    { slot: 'motto',  name: 'Hold the line', unlock: { wins: 4 } },
  mottoFall:    { slot: 'motto',  name: 'Iron hunger', unlock: { campaign: 2 } },
};

const starterLogoParts = () => Object.keys(LOGO_PARTS).filter(id => !LOGO_PARTS[id].unlock);
const blankLogo = () => ({
  wins: 0, campaign: 0, standing: 0,
  unlocked: starterLogoParts(),
  worn: { field: 'fieldBone', charge: 'chargeChevron', helm: 'helmNone', motto: 'mottoNone' },
});

function loadLogo() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOGO_KEY));
    if (saved && saved.worn && Array.isArray(saved.unlocked)) {
      const base = blankLogo();
      return {
        wins: saved.wins | 0, campaign: saved.campaign | 0, standing: saved.standing | 0,
        unlocked: [...new Set([...base.unlocked, ...saved.unlocked.filter(id => LOGO_PARTS[id])])],
        worn: { ...base.worn, ...saved.worn },
      };
    }
  } catch {}
  return blankLogo();
}

let logo = loadLogo();

function saveLogo() {
  try { localStorage.setItem(LOGO_KEY, JSON.stringify(logo)); } catch {}
}

function logoUnlocked(id) {
  return logo.unlocked.includes(id);
}

function unlockLogoParts() {
  for (const [id, part] of Object.entries(LOGO_PARTS)) {
    const need = part.unlock;
    if (!need || logo.unlocked.includes(id)) continue;
    if (need.wins && logo.wins >= need.wins) logo.unlocked.push(id);
    else if (need.campaign && logo.campaign >= need.campaign) logo.unlocked.push(id);
    else if (need.standing && logo.standing >= need.standing) logo.unlocked.push(id);
  }
}

function wearLogo(slot, id) {
  const part = LOGO_PARTS[id];
  if (!part || part.slot !== slot || !logoUnlocked(id)) return false;
  logo.worn[slot] = id;
  saveLogo();
  return true;
}

function grantLogoWin() {
  logo.wins = (logo.wins || 0) + 1;
  if (mode === 'campaign') logo.campaign = (logo.campaign || 0) + 1;
  if (mode === 'run' && campaign?.standing) {
    logo.standing = Math.max(logo.standing || 0, ...Object.values(campaign.standing).map(n => n | 0), 0);
  }
  unlockLogoParts();
  saveLogo();
}

function logoChargePath(mark, fill) {
  if (mark === 'bar') return `<rect x="18" y="34" width="28" height="6" fill="${fill}"/>`;
  if (mark === 'star') return `<path d="M32 20l3.2 8.2H44l-6.8 5 2.6 8.3L32 36.6 24.2 41.5l2.6-8.3L20 28.2h8.8z" fill="${fill}"/>`;
  if (mark === 'sun') return `<circle cx="32" cy="36" r="8" fill="${fill}"/><path d="M32 22v5M32 45v5M18 36h5M41 36h5M22 26l3.5 3.5M38.5 42.5L42 46M42 26l-3.5 3.5M25.5 42.5L22 46" stroke="${fill}" stroke-width="2"/>`;
  if (mark === 'chevron') return `<path d="M20 40l12-12 12 12-4 0-8-8-8 8z" fill="${fill}"/>`;
  return `<path d="M32 22l10 18H22z" fill="${fill}"/>`;
}

function logoShieldHtml(worn = logo.worn) {
  const field = LOGO_PARTS[worn.field] || LOGO_PARTS.fieldBone;
  const charge = LOGO_PARTS[worn.charge] || LOGO_PARTS.chargeChevron;
  const helm = LOGO_PARTS[worn.helm] || LOGO_PARTS.helmNone;
  const ink = field.fill === '#e6ebf5' ? '#1a2238' : '#e6ebf5';
  const crest = helm === LOGO_PARTS.helmCrest ? `<path d="M22 8h20l-4 8H26z" fill="#ffd62e"/>`
    : helm === LOGO_PARTS.helmCap ? `<path d="M18 10h28v6H18z" fill="#ffd62e"/>` : '';
  return `<svg class="logo-shield" viewBox="0 0 64 76" aria-hidden="true">
    ${crest}
    <path d="M6 8h52v28c0 18-16 30-26 34C22 66 6 54 6 36z" fill="${field.fill}" stroke="#ffd62e" stroke-width="3"/>
    ${logoChargePath(charge.mark, charge.mark === 'star' || charge.mark === 'sun' ? '#ffd62e' : ink)}
  </svg>`;
}

function logoPartPreview(id) {
  const part = LOGO_PARTS[id];
  if (part.slot === 'field') return `<i class="logo-chip" style="background:${part.fill}"></i>`;
  if (part.slot === 'charge') return `<svg class="logo-chip" viewBox="0 0 64 76" aria-hidden="true">${logoChargePath(part.mark, '#e6ebf5')}</svg>`;
  if (part.slot === 'helm' && id !== 'helmNone') return `<i class="logo-chip" style="background:#ffd62e"></i>`;
  return '';
}

let logoReturn = 'modes';

function showLogo() {
  const title = dialog.querySelector('h1')?.textContent;
  if (title === GAME_NAME) logoReturn = 'modes';
  else if (mode === 'run' && campaign?.contract) logoReturn = 'brief';
  else if (mode === 'run' && campaign?.seed) logoReturn = 'starmap';
  else if (mode === 'campaign' && title && title !== 'Logo') logoReturn = 'brief';
  phase = 'brief';
  unlockLogoParts();
  const slots = LOGO_SLOTS.map(slot => {
    const worn = logo.worn[slot];
    const buttons = Object.entries(LOGO_PARTS).filter(([, p]) => p.slot === slot).map(([id, p]) => {
      const open = logoUnlocked(id);
      return `<button class="secondary" data-action="wear-logo" data-slot="${slot}" data-item="${id}" ${open ? '' : 'disabled'}>
        ${logoPartPreview(id)}${p.name}${worn === id ? ' · on' : open ? '' : ' · locked'}
      </button>`;
    }).join('');
    return `<article class="stat-card fr"><small>${slot}</small><b>${LOGO_PARTS[worn]?.name || '—'}</b>${buttons}</article>`;
  }).join('');
  showScreen(`
    <p class="kicker"><span>Logo</span><em>Wins ${logo.wins}</em></p>
    <h1>Logo</h1>
    ${screenNav(`<button class="start-button" data-action="${logoReturn}" data-focus>Back</button>`)}
    ${cardGrid(statCard('Wins', logo.wins) + statCard('Parts', logo.unlocked.length) + statCard('Purse', 'Persists across runs'))}
    <div class="logo-plate">${logoShieldHtml()}</div>
    <h2>Constructor</h2>
    <div class="card-grid">${slots}</div>`, true);
}
