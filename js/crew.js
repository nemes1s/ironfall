// Hireable Contract Run crew. Procgen from the run seed. Campaign has no crew.

const CREW_FIRST = ['Ash', 'Bren', 'Calder', 'Dara', 'Edda', 'Fenn', 'Hale', 'Iri', 'Joss', 'Kest', 'Lute', 'Mara', 'Noll', 'Oren', 'Pell', 'Quin', 'Rook', 'Sable', 'Tamsin', 'Vesper'];
const CREW_LAST = ['Vale', 'Keel', 'Rook', 'Moth', 'Dusk', 'Reed', 'Pike', 'Wren', 'Holt', 'Senn'];
const CREW_ROLES = ['pilot', 'tech', 'talker'];

const CREW_PAY = { hire: [250, 200], upkeep: [70, 40] }; // [least, spread]
let nextCrewId = 1;

const crewById = id => (campaign.crew || []).find(c => c.id === id) || (campaign.hirePool || []).find(c => c.id === id);

function crewCap() {
  const hull = SHIPS[campaign.ship?.hull] ?? SHIPS.skiff;
  const extra = shipItem('quarters')?.extra ?? 0;
  return (hull.berths ?? 2) + extra;
}

function makeCrew({ seed = 1, i = 0, origin = 'unsworn', salt = 'crew' } = {}) {
  const rand = seededRandom(hashSeed(seed, i, origin, salt, campaign?.world || START_WORLD));
  const role = CREW_ROLES[Math.floor(rand() * CREW_ROLES.length)];
  const name = CREW_FIRST[Math.floor(rand() * CREW_FIRST.length)] + ' ' + CREW_LAST[Math.floor(rand() * CREW_LAST.length)];
  return {
    id: 'c' + nextCrewId++,
    name, role, origin,
    canPilot: role === 'pilot' || rand() < 0.35,
    hire: CREW_PAY.hire[0] + Math.floor(rand() * CREW_PAY.hire[1]),
    upkeep: CREW_PAY.upkeep[0] + Math.floor(rand() * CREW_PAY.upkeep[1]),
    loyalty: 3,
    wound: 0,
    skill: 0.08 + rand() * 0.08,
  };
}

function refreshHirePool({ petitionOrigin } = {}) {
  if (mode !== 'run') return [];
  const locals = localPowers();
  const stand = Math.max(0, ...locals.map(id => campaign.standing[id] ?? 0));
  const n = Math.min(3, 1 + (campaign.contractsWon > 0 ? 1 : 0) + (stand >= 20 ? 1 : 0));
  const pool = [];
  for (let i = 0; i < n; i++) {
    const origin = locals[i % locals.length] || 'unsworn';
    pool.push(makeCrew({ seed: campaign.seed, i: campaign.contractsWon * 10 + i, origin, salt: 'pool' + campaign.hop }));
  }
  if (petitionOrigin) pool.push(makeCrew({ seed: campaign.seed, i: 90 + campaign.hop, origin: petitionOrigin, salt: 'petition' }));
  campaign.hirePool = pool;
  return pool;
}

function hireCrew(id) {
  if (mode !== 'run') return false;
  const i = (campaign.hirePool || []).findIndex(c => c.id === id);
  if (i < 0) return false;
  const hand = campaign.hirePool[i];
  if ((campaign.crew || []).length >= crewCap() || campaign.credits < hand.hire) return false;
  campaign.credits -= hand.hire;
  campaign.hirePool.splice(i, 1);
  campaign.crew.push(hand);
  saveCampaign();
  return true;
}

function dismissCrew(id) {
  const i = (campaign.crew || []).findIndex(c => c.id === id);
  if (i < 0) return false;
  campaign.crew.splice(i, 1);
  for (const m of campaign.hangar || []) if (m.pilotId === id) m.pilotId = null;
  saveCampaign();
  return true;
}

function assignPilot(mechId, crewId) {
  const mech = hangarMech(mechId), hand = crewById(crewId);
  if (!mech || !hand || !hand.canPilot || hand.wound >= 2) return false;
  for (const m of campaign.hangar) if (m.pilotId === crewId) m.pilotId = null;
  mech.pilotId = crewId;
  saveCampaign();
  return true;
}

function settleCrewUpkeep() {
  if (mode !== 'run' || !campaign.crew) return;
  const keep = [];
  for (const hand of campaign.crew) {
    if (campaign.credits >= hand.upkeep) {
      campaign.credits -= hand.upkeep;
      hand.loyalty = Math.min(3, (hand.loyalty ?? 3) + 0);
      keep.push(hand);
    } else {
      hand.loyalty = (hand.loyalty ?? 3) - 1;
      if (hand.loyalty >= 0) keep.push(hand);
      else for (const m of campaign.hangar || []) if (m.pilotId === hand.id) m.pilotId = null;
    }
  }
  campaign.crew = keep;
}

function pilotBonus(key) {
  if (mode !== 'run') return 0;
  const mech = hangarMech(key);
  const hand = mech?.pilotId && (campaign.crew || []).find(c => c.id === mech.pilotId);
  if (!hand || !hand.canPilot || hand.wound >= 2) return 0;
  const skill = hand.skill ?? 0.1;
  return hand.wound ? skill * 0.4 : skill;
}

function settleCrewBattle() {
  if (mode !== 'run') return;
  for (const m of lanceIds().map(hangarMech)) { // who was out there
    if (!m?.pilotId) continue;
    const hand = (campaign.crew || []).find(c => c.id === m.pilotId);
    if (!hand) { m.pilotId = null; continue; }
    const saved = campaign.damage?.[m.id];
    const wrecked = !saved ? false : saved.wrecked || (saved.parts?.torso && saved.parts.torso.share <= 0);
    if (wrecked) {
      if (random() < 0.4) {
        campaign.crew = campaign.crew.filter(c => c.id !== hand.id);
        m.pilotId = null;
      } else hand.wound = 2;
    } else if (saved?.parts?.torso && saved.parts.torso.share < 0.55) {
      hand.wound = Math.min(2, (hand.wound || 0) + 1);
    }
  }
}

function crewTalkLine(hand) {
  return crewProse(hand);
}
