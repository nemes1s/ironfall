// Generative Contract Run writing. Tables in, seeded lines out.
// Own RNG: never reads battle random(), never shifts a mission layout.

const PROSE = {
  hour: {
    dawn: ['before the dawn haze lifts', 'while dawn still sits on the ridge', 'in the first thin light'],
    noon: ['under a hard noon glare', 'while the noon heat sits on the plate', 'in open noon light'],
    dusk: ['as dusk takes the flats', 'before dusk closes the lanes', 'in the last dusk light'],
  },
  air: {
    mist: ['mist cuts sight past a ridge', 'wet mist hangs in the cuts', 'mist blinds the long shot'],
    dust: ['dust is already moving', 'a dust sheet walks the roads', 'dust will hide a column'],
    smoke: ['smoke sits in the cuts', 'foundry smoke stains the air', 'smoke makes the turrets late'],
  },
  standing: {
    cold: ['They do not trust this lance yet.', 'This is a cold hire, watched.', 'Standing is thin; the pay is the leash.'],
    wary: ['They have heard the name, not the work.', 'A first contract, still on trial.', 'They will pay, and they will count the wrecks.'],
    known: ['They know this lance can finish a drop.', 'The last jobs bought a hearing.', 'They speak as if the work is expected.'],
    trusted: ['They talk like a House that wants us back.', 'Standing is high enough to ask for terms.', 'This is a trusted lance, and they say so.'],
  },
  depth: {
    early: ['The board is still cheap work.', 'Early contracts, short leashes.', 'Nobody here has our measure yet.'],
    mid: ['The lanes have started to notice.', 'Later boards pay for harder dirt.', 'Escorts will not be thin.'],
    late: ['The Archipelago has our scent.', 'Late work: they send what they have left.', 'This is no longer opening-board work.'],
  },
  close: {
    cold: {
      early: ['They do not trust this lance yet, and the board is still cheap work.'],
      mid: ['They do not trust this lance yet, though the lanes have started to notice.'],
      late: ['They do not trust this lance yet, and the Archipelago already has our scent.'],
    },
    wary: {
      early: ['They have heard the name, not the work; nobody here has our measure yet.'],
      mid: ['A first hearing, and the later boards already pay for harder dirt.'],
      late: ['They still count the wrecks, and this is no longer opening-board work.'],
    },
    known: {
      early: ['They know this lance can finish a drop, even on a cheap board.'],
      mid: ['The last jobs bought a hearing, and escorts will not be thin.'],
      late: ['They speak as if the work is expected, and they will send what they have left.'],
    },
    trusted: {
      early: ['They talk like a House that wants us back, even on cheap work.'],
      mid: ['Standing is high enough to ask for terms, and the lanes have noticed.'],
      late: ['This is a trusted lance, and the Archipelago has our scent.'],
    },
  },
  place: {
    nightwell: ['the dusk wells', 'the dark fords'],
    anvilreach: ['the foundry cuts', 'the plate yards'],
    tidemark: ['the river stairs', 'the ford towers'],
    duskcut: ['the cut roads', 'the jammed hollows'],
    chartgate: ['the chart masts', 'the relay shelf'],
    ironvale: ['the iron cuts', 'the brute roads'],
    magazine: ['the dump roads', 'the magazine yards'],
    ledgerbay: ['the ledger quays', 'the counting houses'],
    wallhaven: ['the wall line', 'the garrison shelf'],
    pearlroad: ['the broker road', 'the pearl cuts'],
    ashcrown: ['the ash crown', 'the spark flats'],
    splitkeep: ['the split keep', 'the claimant yards'],
    ashfall: ['the ash flats', 'the free-lance yards'],
    redwake: ['the reef cuts', 'the syndicate quays'],
    hallow: ['the holdfast ridge', 'the fringe guns'],
    range: ['the range masts', 'the survey cuts'],
    lattice: ['the march roads', 'the clerk garrisons'],
    ritefall: ['the rim rites', 'the nest hollows'],
  },
  job: {
    assault: {
      name: ['yard cut', 'bunker break', 'flat assault', 'lance hire', 'command drop', 'quiet assault', 'hard drop', 'colour break', 'post burn', 'ridge walk', 'yard silence', 'bunker hire'],
      verb: ['break the command bunker', 'cut the yard and drop the bunker', 'walk the flats and kill the command post'],
      summary: [
        '{employer} wants {enemy} broken on {place}, {hour}.',
        'Assault on {place}: drop {enemy} and take the bunker while {air}.',
        '{world} assault against {enemy}; {verb}.',
        '{colour} {place} still holds {foeA} bunker.',
        '{hire} Walk {place} and {verb}.',
      ],
      briefing: [
        '{hire} {enemy} holds a command bunker on {place} at {world}. Break it {hour}, while {air}.',
        'The drop is an assault across {place}. {epithetCap} sit the bunker; {employer} wants that post gone {hour}.',
      ],
      talk: [
        '{hire} We need {enemy} off {place}. Break their command bunker {hour}. {standing}',
        '{colour} Take the assault on {world}: {enemy} still sits {place}. {standing}',
      ],
    },
    relays: {
      name: ['mast cut', 'relay drop', 'net kill', 'tower job', 'quiet masts', 'signal break', 'chart cut', 'dark net', 'mast silence', 'tower hire', 'net drop', 'channel cut'],
      verb: ['cut the relay net', 'drop the masts', 'kill the towers'],
      summary: [
        '{employer} wants the relay net of {enemy} on {place} cut {hour}.',
        'Cut three masts on {place}; {enemy} still hold them while {air}.',
        '{world} relays: {verb} for {employer}.',
        '{colour} Masts held by {enemy} still speak over {place}.',
        '{hire} Silence {place} {hour}.',
      ],
      briefing: [
        '{hire} Three relay towers held by {enemy} still coordinate {place} on {world}. Cut the net {hour}; {air}.',
        '{epithetCap} keep a relay net over {place}. {employer} wants those masts down {hour}.',
      ],
      talk: [
        '{hire} Cut the relay net of {enemy} on {place}. Leave the channels dark. {standing}',
        '{colour} Three masts on {world} still speak for {enemy}. Drop them. {standing}',
      ],
    },
    cache: {
      name: ['cache run', 'basin lift', 'supply drop', 'quiet lift', 'crate job', 'road cache', 'hold lift', 'lost crate', 'crate walk', 'drop lift', 'supply hire', 'cache cut'],
      verb: ['lift the cache', 'recover the crates', 'reach the drop'],
      summary: [
        '{employer} dropped a cache on {place}; {enemy} already sit on it {hour}.',
        'Recover the {world} cache before {enemy} lifts it while {air}.',
        'Cache on {place}: {verb} for {employer}.',
        '{colour} Crates sit on {place}; {enemy} got there first.',
        '{hire} Reach the drop on {place} {hour}.',
      ],
      briefing: [
        '{hire} A supply cache sits on {place} at {world}. {enemy} already walk it {hour}, and {air}.',
        '{employer} wants the cache on {place} recovered. {epithetCap} reached it first. {air}.',
      ],
      talk: [
        '{hire} The cache is on {place}. {enemy} got there first. Lift it {hour}. {standing}',
        '{colour} Reach the drop on {world} before {enemy} empties it. {standing}',
      ],
    },
    gate: {
      name: ['gate break', 'keep cut', 'hard gate', 'bunker gate', 'wall job', 'timed gate', 'claim gate', 'road gate', 'keep hire', 'gate drop', 'wall cut', 'bunker road'],
      verb: ['break the gate', 'drop the command bunker', 'open the keep'],
      summary: [
        '{enemy} holds the gate on {place}; {employer} wants it broken {hour}.',
        'Gate job on {world}: {verb} while {air}.',
        '{employer} pays to open {place} against {enemy}.',
        '{colour} The keep on {place} is still {enemy} ground.',
        '{hire} Crack the gate on {place} {hour}.',
      ],
      briefing: [
        '{hire} {enemy} holds the gate on {place} at {world}. Break through {hour}; {air}. Speed pays.',
        'The gate on {place} is a bunker and a gun line. {epithetCap} sit it; {employer} wants it broken {hour}.',
      ],
      talk: [
        '{hire} {enemy} holds the gate on {place}. Break it {hour}. {standing}',
        '{colour} Open the gate on {world}. {enemy} will not walk away from it. {standing}',
      ],
    },
  },
  civil: {
    name: ['claimant break', 'own-colour cut', 'split hire', 'succession job'],
    summary: [
      'House Riven is hiring against its own colours on {place}.',
      'Civil contract: one Riven claimant wants the other broken on {world}.',
    ],
    briefing: [
      'Split succession on {world}. One Riven claimant wants the other broken on {place} {hour}. Do not ask which banner is lawful.',
      'House Riven writes a civil contract against its own colours. The gate on {place} belongs to the other claimant; {air}.',
    ],
    talk: [
      'Splitkeep is hiring against its own colours. Break the other claimant on {place}. {standing}',
      'This is a civil job. Same House, other claimant, {place}. {standing}',
    ],
  },
  petition: [
    '{petition} Coin on {world} buys a hearing, not a friend. {standing}',
    '{colour} A petition here is a paid introduction on {place}. {standing}',
    '{hire} Put the fee down and we will stamp the lance for work on {world}.',
  ],
  broker: [
    '{a} and {b} will both remember a paid introduction on {place}. {air}.',
    'A quiet broker can sit {a} across from {b} on {world}. Coin first.',
    'Two local powers, one fee. {a} and {b} do not have to like the lance, only the introduction.',
  ],
  crew: {
    wounded: [
      '{name} is laid up from {origin} work and will not sit a cockpit.',
      '{name} took a bad hit. Until the wound closes they stay off the stick.',
    ],
    talker: [
      '{name} still knows who on {origin} takes a call from {world}.',
      '{name} can open a {origin} door that coin alone will not.',
      '{name} talks {origin} business; that is why they are aboard.',
    ],
    pilot: [
      '{name} can take a mech. {origin} taught them to keep a lance alive on {world}.',
      '{name} wants a seat. They flew {origin} dirt before this hull.',
      '{name} is a pilot first. Give them a machine and they will earn the berth.',
    ],
    tech: [
      '{name} keeps the hold in order and knows which {origin} parts actually fit.',
      '{name} is a tech. The bay stays honest while they are aboard.',
      '{name} can nurse a wounded hull; they will not thank you for a cockpit.',
    ],
    hurt: [
      '{name} is walking wounded. They can still work, slower.',
    ],
  },
  voice: {
    empire: {
      hire: ['Coreward clerks still stamp this march.', 'The Inner Empire hires for quiet roads.', 'Lattice paper still treats the Archipelago as a ledger line.'],
      epithet: ['Imperial columns', 'clerk-garrisons', 'march tanks'],
      petition: ['The march office takes a stamped fee.', 'Clerks hear a lance that pays the desk.', 'Empire standing is a form, not a favour.'],
      colour: ['Coreward and dry.', 'Stamp first, shoot later.', 'The march remembers unpaid paper.'],
    },
    covenant: {
      hire: ['The rim is listening.', 'Ritefall wants the channels converted.', 'Covenant work is a raid with a hymn under it.'],
      epithet: ['rim raiders', 'jammed nests', 'conversion columns'],
      petition: ['The rite asks for a tithe before a hearing.', 'Pay the rim desk and they may speak.', 'Covenant standing is conversion by coin.'],
      colour: ['Rim faith, live jamming.', 'Nests first, sermons after.', 'They hire unbelievers when the hymn needs guns.'],
    },
    vesper: {
      hire: ['House Vesper pays for dusk work.', 'No banner left behind.', 'Nightwell wants a silent drop.'],
      epithet: ['dusk raiders', 'silent knives', 'night columns'],
      petition: ['Vesper hears a lance after dusk coin.', 'Pay the night desk.', 'A petition at Nightwell is a quiet fee.'],
      colour: ['Dusk raids and silent work.', 'They like jobs that leave no colour.', 'Nightwell does not cheer.'],
    },
    kade: {
      hire: ['Anvilreach measures a lance by the tanks it can stop.', 'Foundry House wants the column broken.', 'Kade paper smells of plate and oil.'],
      epithet: ['foundry columns', 'Kade tanks', 'plate guns'],
      petition: ['Put coin on the foundry desk.', 'Kade stamps a hire like plate.', 'Anvilreach petitions are paid in full.'],
      colour: ['Foundry House.', 'Their gates are guns.', 'Columns first, talk later.'],
    },
    orun: {
      hire: ['House Orun wants the fords watched.', 'River paper, sensor work.', 'Tidemark pays for towers that stay standing.'],
      epithet: ['river guns', 'ford pickets', 'Orun sensors'],
      petition: ['The river desk takes a fee at the ford.', 'Orun hears a lance that can keep a tower.', 'Tidemark petitions buy a hearing on the water.'],
      colour: ['River House.', 'Sensors, fords, towers.', 'They notice a dark mast.'],
    },
    sablewake: {
      hire: ['House Sablewake wants a quiet kill.', 'Duskcut pays for jammed channels.', 'No heat left on the road.'],
      epithet: ['heat-seekers', 'jammed knives', 'Sablewake cuts'],
      petition: ['Pay the quiet desk.', 'Sablewake petitions do not echo.', 'Duskcut hears coin, not speeches.'],
      colour: ['Quiet kills.', 'Heat-seekers and jammed channels.', 'They dislike a loud lance.'],
    },
    meridian: {
      hire: ['House Meridian wants the chart kept.', 'Chartgate pays for masts.', 'Relays first, then the guns that keep them.'],
      epithet: ['chart pickets', 'Meridian masts', 'relay guns'],
      petition: ['The chart desk stamps a fee.', 'Meridian hears a lance that can hold a mast.', 'Chartgate petitions are map work.'],
      colour: ['Chart House.', 'Relays first.', 'They pay to keep a net alive.'],
    },
    brannoc: {
      hire: ['House Brannoc sends paper last.', 'Ironvale wants weight on the road.', 'Heavy assault, short speech.'],
      epithet: ['Brannoc brutes', 'heavy columns', 'ironvale guns'],
      petition: ['Pay Ironvale in coin a brute would respect.', 'Brannoc petitions are blunt.', 'The heavy desk hears a full fee.'],
      colour: ['Heavy assault.', 'Brutes walk where others send paper.', 'Ironvale does not hire light.'],
    },
    ilex: {
      hire: ['House Ilex wants the dumps kept.', 'Magazine paper, fuel and guns.', 'They pay to keep a spark in the right yard.'],
      epithet: ['magazine guns', 'Ilex dumps', 'fuel pickets'],
      petition: ['The magazine desk takes a fee by the drum.', 'Ilex hears coin beside the fuel.', 'Magazine petitions smell of dumps.'],
      colour: ['Magazine House.', 'Fuel, dumps, sitting guns.', 'They notice a missing drum.'],
    },
    quill: {
      hire: ['House Quill writes the contract twice.', 'Ledgerbay pays high and counts everything.', 'High pay, mixed escorts, no loose clause.'],
      epithet: ['ledger escorts', 'Quill columns', 'twice-written guns'],
      petition: ['Pay the ledger desk; they will write it twice.', 'Quill petitions are expensive on purpose.', 'Ledgerbay hears a fee that balances.'],
      colour: ['Ledger House.', 'Contracts written twice.', 'High pay, exact counts.'],
    },
    hale: {
      hire: ['House Hale wants the wall held.', 'Garrison paper, slow advance.', 'Wallhaven pays for bunkers that stay shut.'],
      epithet: ['garrison guns', 'Hale walls', 'bunker lines'],
      petition: ['The garrison desk takes a wall fee.', 'Hale hears a lance that can stand a watch.', 'Wallhaven petitions are slow and paid.'],
      colour: ['Garrison House.', 'Walls, bunkers, a slow advance.', 'They dislike a rushed drop.'],
    },
    nacre: {
      hire: ['House Nacre brokers the fight.', 'Pearlroad pays for mixed columns.', 'A cheaper hearing if the fee is right.'],
      epithet: ['broker columns', 'Nacre mixed guns', 'pearlroad escorts'],
      petition: ['Nacre petitions run cheaper on their road.', 'The broker desk takes a smaller fee.', 'Pearlroad hears coin and a useful name.'],
      colour: ['Broker House.', 'Mixed columns.', 'They sell introductions as often as fights.'],
    },
    cinder: {
      hire: ['House Cinder wants the ash kept.', 'Ashcrown pays for brutes and fuel.', 'A spark in the wrong yard is the job.'],
      epithet: ['ash brutes', 'Cinder fuel guns', 'spark columns'],
      petition: ['Pay the ash desk.', 'Cinder hears coin through the smoke.', 'Ashcrown petitions are short and hot.'],
      colour: ['Ash worlds.', 'Brutes and fuel that wants a spark.', 'They hire for yards that burn.'],
    },
    riven: {
      hire: ['House Riven is split and still hiring.', 'Splitkeep paper names a claimant.', 'Civil contracts, sometimes against their own colours.'],
      epithet: ['claimant guns', 'Riven splits', 'succession columns'],
      petition: ['Pay whichever claimant holds the desk today.', 'Riven petitions change with the succession.', 'Splitkeep hears coin from either colour.'],
      colour: ['Split succession.', 'Civil contracts.', 'They hire against their own colours.'],
    },
    glasswater: {
      hire: ['Glasswater syndics hire anyone who can keep a quay open.', 'Harbour paper, short guns.', 'The free ports pay to keep a lane wet.'],
      epithet: ['harbour guns', 'quay pickets', 'Glasswater raiders'],
      petition: ['The syndic desk takes a harbour fee.', 'Glasswater hears coin on the quay.', 'Free-port petitions are practical.'],
      colour: ['Harbour syndics.', 'Keep a quay open.', 'They hire lances, not Houses.'],
    },
    ash: {
      hire: ['Ash Compact pays thin and wants it short.', 'Ash-flat towns, short jobs.', 'No spare coin, no spare time.'],
      epithet: ['ash-flat guns', 'Compact raiders', 'thin-purse pickets'],
      petition: ['The Compact desk takes what coin they have.', 'Ash petitions are small and watched.', 'Ash-flat towns hear a modest fee.'],
      colour: ['Ash-flat towns.', 'Thin purses, short jobs.', 'They hire when the flats go bad.'],
    },
    redwake: {
      hire: ['Redwake syndicates want a fast hit.', 'Reef paper, raiders and heat.', 'They pay for boats of a kind, on legs.'],
      epithet: ['reef raiders', 'Redwake heat-seekers', 'syndicate knives'],
      petition: ['The syndicate desk takes a reef fee.', 'Redwake hears coin and a fast lance.', 'Reef petitions do not wait on noon.'],
      colour: ['Reef syndicates.', 'Fast boats of a kind.', 'Raiders and heat-seekers.'],
    },
    survey: {
      hire: ['Survey Communes pay to keep a mast standing.', 'Chart work, thin guns.', 'The Range wants the net alive.'],
      epithet: ['survey pickets', 'commune masts', 'range relays'],
      petition: ['The commune desk takes a chart fee.', 'Survey hears a lance that can hold a mast.', 'Range petitions are map work.'],
      colour: ['Chart communes.', 'Keep a mast standing.', 'They hire when the net goes dark.'],
    },
    pilgrim: {
      hire: ['Pilgrim Holds keep guns pointed both ways.', 'Holdfast paper on the Covenant fringe.', 'They hire because the rim does not stay quiet.'],
      epithet: ['holdfast guns', 'fringe pickets', 'pilgrim walls'],
      petition: ['The hold desk takes a fringe fee.', 'Pilgrim Holds hear coin and a watch.', 'Hallow petitions sit between two faiths.'],
      colour: ['Holdfasts on the Covenant fringe.', 'Guns pointed both ways.', 'They hire to stay unconverted.'],
    },
    reef: {
      hire: ['Reef Clans hire borrowed weight.', 'Clan boats and a brute if they can get one.', 'They pay in whatever the quay still holds.'],
      epithet: ['clan boats', 'borrowed brutes', 'reef knives'],
      petition: ['The clan desk takes what the boats can spare.', 'Reef Clans hear coin and kinship, in that order.', 'Clan petitions are loud and short.'],
      colour: ['Clan boats.', 'Borrowed brutes.', 'They hire when the reef goes hot.'],
    },
    debt: {
      hire: ['Debt Colonies hire muscle when the ledger fails.', 'Company-town paper, thin loyalty.', 'They pay because the books already broke.'],
      epithet: ['company guns', 'debt-town tanks', 'ledger pickets'],
      petition: ['The company desk takes a ledger fee.', 'Debt Colonies hear coin before promises.', 'Company-town petitions are desperate and exact.'],
      colour: ['Company towns.', 'They hire muscle when the ledger fails.', 'The books come first.'],
    },
    unsworn: {
      hire: ['No House stamp on this paper.', 'The Unsworn pay in coin, not colours.', 'Free-lance work: no banner required.'],
      epithet: ['unsworn raiders', 'free-lance guns', 'no-banner pickets'],
      petition: ['Ashfall hears coin without a House stamp.', 'The Unsworn take a fee and a name.', 'Free-lance petitions buy a place on the board.'],
      colour: ['No House banner.', 'Free lances start here.', 'Coin, not colours.'],
    },
  },
};

const prosePick = (rand, list) => list[Math.floor(rand() * list.length) % list.length];
const proseFill = (text, slots) => text.replace(/\{(\w+)\}/g, (_, key) => slots[key] ?? '');
const proseCap = text => text ? text[0].toUpperCase() + text.slice(1) : text;
const proseArticle = name => /^The\b/.test(name) ? name : (/^[AEIOU]/.test(name) ? 'an ' : 'a ') + name;
const proseClean = text => text.replace(/\s+/g, ' ').replace(/\s+([.,;:])/g, '$1').trim()
  .replace(/(^|[.!?]\s+)([a-z])/g, (_, lead, ch) => lead + ch.toUpperCase());
const standingBand = n => n <= -20 ? 'cold' : n >= 24 ? 'trusted' : n >= 8 ? 'known' : 'wary';
const depthBand = n => n >= 6 ? 'late' : n >= 2 ? 'mid' : 'early';

function proseSlots({ world, employer, enemy, standing = 0, depth = 0, rand }) {
  const w = worldById(world) || worldById(START_WORLD);
  const job = FACTIONS[employer] || FACTIONS.unsworn;
  const foe = FACTIONS[enemy] || FACTIONS.kade;
  const voice = PROSE.voice[job.id] || PROSE.voice.unsworn;
  const foeVoice = PROSE.voice[foe.id] || PROSE.voice.kade;
  const hour = w.conditions?.hour || 'dawn';
  const air = w.conditions?.air || 'dust';
  const epithet = prosePick(rand, foeVoice.epithet);
  return {
    employer: job.name,
    enemy: foe.name,
    foeA: proseArticle(foe.name),
    world: w.name,
    place: prosePick(rand, PROSE.place[w.id] || PROSE.place.ashfall),
    hour: prosePick(rand, PROSE.hour[hour] || PROSE.hour.dawn),
    air: prosePick(rand, PROSE.air[air] || PROSE.air.dust),
    hire: prosePick(rand, voice.hire),
    colour: prosePick(rand, voice.colour),
    petition: prosePick(rand, voice.petition),
    epithet,
    epithetCap: proseCap(epithet),
    standing: prosePick(rand, PROSE.standing[standingBand(standing)]),
    depth: prosePick(rand, PROSE.depth[depthBand(depth)]),
    close: prosePick(rand, PROSE.close[standingBand(standing)][depthBand(depth)]),
    holder: FACTIONS[w.holder]?.name ?? job.name,
  };
}

function contractProse({ seed, world, employer, enemy, template, standing = 0, depth = 0 }) {
  const rand = seededRandom(hashSeed(seed, world, employer, enemy, template, standing, depth, 'prose'));
  const slots = proseSlots({ world, employer, enemy, standing, depth, rand });
  const civil = employer === 'riven' && enemy === 'riven';
  const job = PROSE.job[template] || PROSE.job.assault;
  slots.verb = prosePick(rand, job.verb);
  const nameBit = civil ? prosePick(rand, PROSE.civil.name) : prosePick(rand, job.name);
  const summary = civil ? prosePick(rand, PROSE.civil.summary) : prosePick(rand, job.summary);
  const briefing = civil ? prosePick(rand, PROSE.civil.briefing) : prosePick(rand, job.briefing);
  const extra = `${slots.colour} ${slots.close}`;
  return {
    name: proseClean(`${slots.world} ${nameBit}`),
    summary: proseClean(proseFill(summary, slots)),
    briefing: proseClean(`${proseFill(briefing, slots)} ${extra}`),
    talk: proseClean(proseFill(civil ? prosePick(rand, PROSE.civil.talk) : prosePick(rand, job.talk), slots)),
  };
}

function petitionProse(factionId, { seed = 1, world = START_WORLD, standing = 0 } = {}) {
  const rand = seededRandom(hashSeed(seed, factionId, world, standing, 'petition'));
  const slots = proseSlots({ world, employer: factionId, enemy: factionId, standing, depth: 0, rand });
  return proseClean(proseFill(prosePick(rand, PROSE.petition), slots));
}

function brokerProse({ seed = 1, world = START_WORLD, a, b } = {}) {
  const rand = seededRandom(hashSeed(seed, world, a, b, 'broker'));
  const slots = proseSlots({ world, employer: a, enemy: b, standing: 0, depth: 0, rand });
  slots.a = FACTIONS[a]?.name ?? a;
  slots.b = FACTIONS[b]?.name ?? b;
  return proseClean(proseFill(prosePick(rand, PROSE.broker), slots));
}

function takeTalkProse(job, standing = 0, depth = 0) {
  if (!job) return '';
  return contractProse({
    seed: job.seed, world: job.world, employer: job.employer, enemy: job.enemy,
    template: job.template, standing, depth,
  }).talk;
}

function crewProse(hand) {
  if (!hand) return '';
  const origin = FACTIONS[hand.origin]?.name ?? 'this world';
  const world = worldById(typeof campaign !== 'undefined' && campaign?.world ? campaign.world : START_WORLD)?.name ?? 'Ashfall';
  const rand = seededRandom(hashSeed(hand.name, hand.origin, hand.role, hand.wound || 0, world, 'crew'));
  const slots = { name: hand.name, origin, world };
  if ((hand.wound || 0) >= 2) return proseClean(proseFill(prosePick(rand, PROSE.crew.wounded), slots));
  const role = hand.role === 'talker' ? 'talker' : hand.canPilot ? 'pilot' : 'tech';
  let line = proseFill(prosePick(rand, PROSE.crew[role]), slots);
  if (hand.wound) line += ' ' + proseFill(prosePick(rand, PROSE.crew.hurt), slots);
  return proseClean(line);
}
