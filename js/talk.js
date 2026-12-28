// Cinematic faction and crew talk. Presentation and metagame only; battle RNG is untouched.

let talkSession = null;

const TALK_ART = 'painted-20261226';
const portraitSrc = id => `assets/portraits/${id}.png?v=${TALK_ART}`;
const sceneSrc = id => `assets/scenes/${id}.png?v=${TALK_ART}`;

function livingTalker(factionId) {
  return (campaign.crew || []).find(c => c.role === 'talker' && c.origin === factionId && (c.wound || 0) < 2);
}

function talkChoices(factionId, kind, extra) {
  const choices = [];
  if (kind === 'petition') {
    const cost = petitionCost(factionId);
    choices.push({
      id: 'petition-pay',
      label: `Pay ${formatCredits(cost)}`,
      disabled: campaign.credits < cost,
    });
    const favour = livingTalker(factionId) || (campaign.standing[factionId] ?? 0) >= 20;
    if (favour) {
      const cheap = Math.round(cost * 0.5);
      choices.push({
        id: 'petition-favor',
        label: `Ask a favour · ${formatCredits(cheap)}`,
        disabled: campaign.credits < cheap,
      });
    }
  } else if (kind === 'broker') {
    choices.push({
      id: 'broker-pay',
      label: `Broker both sides · ${formatCredits(BROKER_COST)}`,
      disabled: campaign.credits < BROKER_COST,
    });
    if ((campaign.crew || []).some(c => c.role === 'talker' && (c.wound || 0) < 2)) {
      const cheap = Math.round(BROKER_COST * 0.7);
      choices.push({
        id: 'broker-favor',
        label: `Have a talker sit in · ${formatCredits(cheap)}`,
        disabled: campaign.credits < cheap,
      });
    }
  } else if (kind === 'take') {
    const job = campaign.board?.find(c => c.id === extra);
    const ok = job && hireable(job.employer);
    choices.push({
      id: 'take-hire',
      label: 'Take the contract',
      disabled: !ok,
    });
    if (job && (campaign.standing[job.employer] ?? 0) >= 24) {
      choices.push({ id: 'take-terms', label: 'Ask for better terms', disabled: !ok });
    }
  } else if (kind === 'crew') {
    choices.push({ id: 'crew-hear', label: 'Hear them out' });
  }
  choices.push({ id: 'talk-leave', label: 'Walk away' });
  return choices;
}

function crewPortraitSrc(hand) {
  const n = Math.abs(hashSeed(hand.name, hand.origin, hand.role)) % 12;
  return `assets/portraits/crew-${n}.png?v=${TALK_ART}`;
}

function talkPortraitHtml(session) {
  if (session.kind === 'crew') {
    const hand = crewById(session.crewId) || { name: 'Crew', origin: 'unsworn', role: 'tech' };
    return `<img class="talk-portrait" src="${crewPortraitSrc(hand)}" alt="${hand.name}" width="280" height="380">`;
  }
  const id = session.factionId;
  return `<img class="talk-portrait" src="${portraitSrc(id)}" alt="${FACTIONS[id]?.name ?? id}" width="280" height="380">`;
}

function talkSceneHtml(session) {
  const id = session.factionId || 'unsworn';
  return `<img class="talk-scene" src="${sceneSrc(id)}" alt="" width="640" height="360">`;
}

function talkSpeaker(session) {
  if (session.kind === 'crew') return crewById(session.crewId)?.name ?? 'Crew';
  if (session.kind === 'broker') return 'A quiet broker';
  return FACTIONS[session.factionId]?.name ?? session.factionId;
}

function talkLine(session) {
  if (session.kind === 'crew') return crewTalkLine(crewById(session.crewId));
  if (session.kind === 'broker') {
    const [a, b] = localRivals();
    return brokerProse({ seed: campaign.seed, world: campaign.world, a, b });
  }
  const f = FACTIONS[session.factionId];
  if (session.kind === 'petition') {
    return petitionProse(session.factionId, {
      seed: campaign.seed, world: campaign.world, standing: campaign.standing[session.factionId] ?? 0,
    });
  }
  if (session.kind === 'take') {
    const job = campaign.board?.find(c => c.id === session.extra);
    return job
      ? takeTalkProse(job, campaign.standing[job.employer] ?? 0, campaign.contractsWon || 0)
      : petitionProse(session.factionId, { seed: campaign.seed, world: campaign.world });
  }
  return f?.brief ?? '';
}

function showTalk() {
  const session = talkSession;
  if (!session) return showStarMap();
  phase = 'brief';
  const choices = talkChoices(session.factionId, session.kind, session.extra);
  const buttons = choices.map(c => `
    <button class="${c.id === 'talk-leave' ? 'secondary' : 'start-button'}" data-action="talk-choice" data-choice="${c.id}" ${c.disabled ? 'disabled' : ''} ${c.id !== 'talk-leave' ? 'data-focus' : ''}>
      ${c.label}
    </button>`).join('');
  showScreen(`
    <p class="kicker"><span>Talk</span><em>${session.kind}</em></p>
    <h1>${talkSpeaker(session)}</h1>
    ${screenNav(`<button class="secondary" data-action="talk-choice" data-choice="talk-leave">Walk away</button>`)}
    ${talkSceneHtml(session)}
    <div class="talk-plate">
      ${talkPortraitHtml(session)}
      <div class="talk-copy">
        <article class="info-card fr">${talkLine(session)}</article>
        ${cardGrid(
          statCard('Standing', session.factionId ? (campaign.standing[session.factionId] ?? 0) : '—')
          + statCard('Credits', formatCredits(campaign.credits)),
        )}
        <div class="talk-choices">${buttons}</div>
      </div>
    </div>`, true);
}

function openFactionTalk(factionId, kind, extra) {
  if (mode !== 'run') return false;
  if (kind !== 'broker' && !FACTIONS[factionId]) return false;
  talkSession = { factionId: factionId || localRivals()[0], kind, extra, crewId: null };
  showTalk();
  return true;
}

function openCrewTalk(crewId) {
  if (mode !== 'run' || !crewById(crewId)) return false;
  const hand = crewById(crewId);
  talkSession = { factionId: hand.origin, kind: 'crew', extra: null, crewId };
  showTalk();
  return true;
}

function petitionFavor(id) {
  if (mode !== 'run' || !FACTIONS[id]) return false;
  if (!livingTalker(id) && (campaign.standing[id] ?? 0) < 20) return false;
  const cost = Math.round(petitionCost(id) * 0.5);
  if (campaign.credits < cost) return false;
  campaign.credits -= cost;
  campaign.standing[id] = clampStanding((campaign.standing[id] ?? 0) + PETITION_GAIN);
  refreshBoard();
  if (typeof refreshHirePool === 'function') refreshHirePool({ petitionOrigin: id });
  saveCampaign();
  return true;
}

function brokerFavor() {
  if (mode !== 'run') return false;
  if (!(campaign.crew || []).some(c => c.role === 'talker' && (c.wound || 0) < 2)) return false;
  const cost = Math.round(BROKER_COST * 0.7);
  if (campaign.credits < cost) return false;
  const [a, b] = localRivals();
  campaign.credits -= cost;
  campaign.standing[a] = clampStanding((campaign.standing[a] ?? 0) + BROKER_GAIN);
  campaign.standing[b] = clampStanding((campaign.standing[b] ?? 0) + BROKER_GAIN);
  refreshBoard();
  saveCampaign();
  return true;
}

function leaveTalk(session) {
  if (session?.kind === 'crew') showCrew();
  else if (session?.kind === 'petition' || session?.kind === 'broker') showDiplomacy();
  else showStarMap();
}

function applyTalkChoice(choiceId) {
  const session = talkSession;
  if (!session) return false;
  if (choiceId === 'talk-leave' || choiceId === 'crew-hear') {
    talkSession = null;
    leaveTalk(session);
    return true;
  }
  let ok = false;
  if (choiceId === 'petition-pay') ok = petition(session.factionId);
  else if (choiceId === 'petition-favor') ok = petitionFavor(session.factionId);
  else if (choiceId === 'broker-pay') ok = broker();
  else if (choiceId === 'broker-favor') ok = brokerFavor();
  else if (choiceId === 'take-hire') ok = takeContract(session.extra);
  else if (choiceId === 'take-terms') {
    ok = takeContract(session.extra);
    if (ok && campaign.contract) campaign.contract.mission.reward = Math.round(campaign.contract.mission.reward * 1.08);
  }
  talkSession = null;
  if (!ok) {
    leaveTalk(session);
    return false;
  }
  if (choiceId === 'take-hire' || choiceId === 'take-terms') showBriefing();
  else leaveTalk(session);
  return true;
}
