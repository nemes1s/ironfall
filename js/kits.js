// Morphology kits: 128 extra mechs, mostly bipeds (chicken or humanoid), plus a few quads and hexes.
// Campaign ROSTER stays the authored four. Contract Run market and salvage may field these.

const KIT_COUNT = 128;
const KIT_GUNS = [
  { weapon: 'mg', damage: 7, reload: 0.38, range: 170, projectileSpeed: 640, gun: 'hareMg', size: 'S' },
  { weapon: 'cannon', damage: 15, reload: 0.85, range: 145, projectileSpeed: 470, gun: 'bulwarkCannon', size: 'M' },
  { weapon: 'laser', damage: 30, reload: 2.1, range: 310, projectileSpeed: 0, gun: 'lancerLaser', size: 'M' },
  { weapon: 'mortar', damage: 24, reload: 3.1, range: 380, projectileSpeed: 260, splash: 50, gun: 'mortarTube', size: 'M' },
];
const KIT_ROLES = ['Scout', 'Assault', 'Sniper', 'Artillery'];
const KIT_NAMES = [
  'Wisp', 'Jackal', 'Pike', 'Drum', 'Mantis', 'Gecko', 'Cricket', 'Widow', 'Stag', 'Ox',
  'Drake', 'Newt', 'Basilisk', 'Asp', 'Cobra', 'Mamba', 'Adder', 'Kite', 'Harrier', 'Osprey',
  'Lynx', 'Puma', 'Serval', 'Caracal', 'Ibex', 'Ram', 'Aurochs', 'Yak', 'Mule', 'Hart',
];

const kitId = i => 'kit' + String(i).padStart(3, '0');
// kit048 stays a quad and kit088 a hex so House kits and doll gates keep those ids.
const kitMorph = i => (i >= 48 && i < 68) ? 'quad' : (i >= 88 && i < 100) ? 'hex' : 'biped';
const kitConfig = i => {
  const morph = kitMorph(i);
  if (morph !== 'biped') return morph;
  return Math.floor(i / 4) % 2 === 0 ? 'chicken' : 'humanoid';
};
// Independent of gun (`i % 4`): a look quartet still fields mg, cannon, laser, mortar.
const kitLook = i => Math.floor(i / 8) % 4;
const KIT_STANCE = {
  chicken: [
    { hipHeight: 1.44, stance: 0.22, thigh: 0.9, shin: 0.94, limbWidth: 0.07, torsoHeight: 1.44, armY: 0.36 },
    { hipHeight: 0.92, stance: 0.44, thigh: 0.52, shin: 0.48, limbWidth: 0.16, torsoHeight: 0.92, armY: 0.6 },
    { hipHeight: 1.62, stance: 0.26, thigh: 1.02, shin: 1.08, limbWidth: 0.08, torsoHeight: 1.62, armY: 0.34 },
    { hipHeight: 1.16, stance: 0.38, thigh: 0.68, shin: 0.7, limbWidth: 0.13, torsoHeight: 1.16, armY: 0.64 },
  ],
  humanoid: [
    { hipHeight: 1.22, stance: 0.42, thigh: 0.68, shin: 0.7, limbWidth: 0.16, torsoHeight: 1.22, armY: 0.6 },
    { hipHeight: 1.0, stance: 0.54, thigh: 0.56, shin: 0.58, limbWidth: 0.22, torsoHeight: 1.0, armY: 0.78 },
    { hipHeight: 1.5, stance: 0.32, thigh: 0.84, shin: 0.88, limbWidth: 0.11, torsoHeight: 1.5, armY: 0.44 },
    { hipHeight: 1.1, stance: 0.48, thigh: 0.62, shin: 0.64, limbWidth: 0.18, torsoHeight: 1.1, armY: 0.7 },
  ],
};

function kitLegs(morph) {
  if (morph === 'quad') return [
    { id: 'legFL', x: 0.52, y: 0.5, phase: 0 }, { id: 'legFR', x: 0.52, y: -0.5, phase: PI },
    { id: 'legBL', x: -0.52, y: 0.5, phase: PI }, { id: 'legBR', x: -0.52, y: -0.5, phase: 0 },
  ];
  if (morph === 'hex') return [
    { id: 'legFL', x: 1.02, y: 0.48, phase: 0 }, { id: 'legFR', x: 1.02, y: -0.48, phase: PI },
    { id: 'legML', x: 0, y: 0.56, phase: PI }, { id: 'legMR', x: 0, y: -0.56, phase: 0 },
    { id: 'legBL', x: -1.02, y: 0.48, phase: 0 }, { id: 'legBR', x: -1.02, y: -0.48, phase: PI },
  ];
  return [
    { id: 'legL', x: 0, y: 0.34, phase: PI },
    { id: 'legR', x: 0, y: -0.34, phase: 0 },
  ];
}

// Rare drone kinds each role's bays also take.
const KIT_RARE_BAYS = { Scout: ['relay'], Sniper: ['strike'], Artillery: ['loiter', 'strike'] };
function kitBayKinds(i) {
  const base = kitBaseBays(i);
  return base && [...new Set([...base, ...KIT_RARE_BAYS[KIT_ROLES[i % 4]]])];
}
function kitBaseBays(i) {
  const role = KIT_ROLES[i % 4], morph = kitMorph(i), config = kitConfig(i), look = kitLook(i);
  if (role === 'Assault') return null;
  if (role === 'Scout') {
    if (morph === 'hex') return ['picket'];
    if (morph === 'quad') return ['recon', 'picket'];
    if (config === 'chicken') return look <= 1 ? ['recon'] : look === 2 ? ['recon', 'relay'] : ['recon', 'decoy'];
    return look === 0 ? ['recon'] : look === 1 ? ['picket'] : ['recon', 'picket'];
  }
  if (role === 'Sniper') {
    if (morph !== 'biped') return ['spotter'];
    return config === 'humanoid' && look >= 2 ? ['spotter'] : null;
  }
  if (morph === 'hex') return ['loiter', 'spotter'];
  if (morph === 'quad') return ['spotter'];
  return look % 2 === 0 ? ['spotter'] : null;
}

function kitBody(morph, gun, arms, kinds) {
  const armor = gun.weapon === 'cannon' ? [36, 24, 16, 14] : [22, 14, 10, 8];
  const resist = { kinetic: 0.1, thermal: 0.1, em: 0.1 };
  const gunMounts = {
    ...(arms
      ? { gunL: gunMount('armL', 0, gun.size, gun.gun), gunR: gunMount('armR', 1, gun.size, gun.gun) }
      : { gun: gunMount('torso', 0, gun.size, gun.gun) }),
    ...(kinds ? { bay: { part: 'torso', accepts: 'droneBay', size: 'M', kinds } } : {}),
  };
  if (morph === 'biped') {
    const body = biped({ armor, resist, parts: arms ? {} : { armL: null, armR: null }, mounts: gunMounts });
    body.morph = 'biped';
    return body;
  }
  if (morph === 'quad') return quad({ armor, resist, mounts: gunMounts });
  return hex({ armor, resist, mounts: gunMounts });
}

function kitModel(morph, arms, config, look) {
  const torso = (t, s, col) => {
    if (morph === 'hex') {
      if (look % 2 === 0) {
        part(t, s, [0.02, 0, 0.2], [0.7, 0.62, 0.12], col.armor);
        part(t, s, [0.58, 0, 0.24], [0.2, 0.34, 0.08], col.panel);
        part(t, s, [0.76, 0, 0.28], [0.04, 0.22, 0.03], col.glass);
        part(t, s, [-0.58, 0, 0.22], [0.22, 0.48, 0.1], col.frame);
        for (const side of [-1, 1]) part(t, s, [0.1, side * 0.62, 0.22], [0.28, 0.08, 0.06], col.panel);
      } else {
        part(t, s, [0, 0, 0.48], [0.34, 0.32, 0.38], col.armor);
        part(t, s, [0.18, 0, 0.9], [0.16, 0.14, 0.12], col.panel);
        part(t, s, [0.34, 0, 0.92], [0.03, 0.1, 0.04], col.glass);
        part(t, s, [-0.28, 0, 0.7], [0.22, 0.28, 0.22], col.frame);
        for (const side of [-1, 1]) part(t, s, [-0.08, side * 0.48, 0.42], [0.26, 0.05, 0.08], col.frame);
      }
      return;
    }
    if (morph === 'quad') {
      if (look % 2 === 0) {
        part(t, s, [0.1, 0, 0.3], [0.62, 0.3, 0.2], col.armor);
        part(t, s, [0.64, 0, 0.34], [0.22, 0.18, 0.1], col.panel);
        part(t, s, [0.82, 0, 0.38], [0.05, 0.12, 0.04], col.glass);
        part(t, s, [-0.58, 0, 0.36], [0.2, 0.22, 0.16], col.frame);
        part(t, s, [-0.72, 0, 0.52], [0.08, 0.04, 0.16], col.gun);
      } else {
        part(t, s, [0, 0, 0.42], [0.38, 0.56, 0.34], col.armor);
        part(t, s, [0.34, 0, 0.4], [0.1, 0.42, 0.18], col.panel);
        part(t, s, [0.46, 0, 0.54], [0.03, 0.26, 0.05], col.glass);
        for (const side of [-1, 1]) part(t, s, [0.42, side * 0.22, 0.62], [0.08, 0.06, 0.16], col.gun);
        for (const side of [-1, 1]) part(t, s, [-0.34, side * 0.32, 0.72], [0.12, 0.08, 0.2], col.frame);
      }
      return;
    }
    if (config === 'chicken') {
      if (look === 0) {
        part(t, s, [0.12, 0, 0.3], [0.56, 0.18, 0.16], col.armor);
        part(t, s, [0.64, 0, 0.34], [0.26, 0.12, 0.09], col.panel);
        part(t, s, [0.86, 0, 0.38], [0.08, 0.08, 0.04], col.glass);
        part(t, s, [-0.48, 0, 0.36], [0.14, 0.12, 0.14], col.frame);
        part(t, s, [-0.56, 0.1, 0.82], [0.02, 0.02, 0.32], col.gun);
      } else if (look === 1) {
        part(t, s, [0, 0, 0.26], [0.36, 0.42, 0.18], col.armor);
        part(t, s, [0.34, 0, 0.28], [0.12, 0.3, 0.08], col.panel);
        part(t, s, [0.46, 0, 0.32], [0.04, 0.2, 0.03], col.glass);
        part(t, s, [-0.4, 0, 0.4], [0.24, 0.38, 0.28], col.frame);
        part(t, s, [0.46, 0, 0.22], [0.16, 0.24, 0.07], col.panel);
      } else if (look === 2) {
        part(t, s, [0, 0, 0.5], [0.22, 0.18, 0.28], col.armor);
        part(t, s, [0.08, 0, 0.92], [0.1, 0.1, 0.12], col.panel);
        part(t, s, [0.2, 0, 0.96], [0.03, 0.08, 0.04], col.glass);
        part(t, s, [0.04, 0, 0.74], [0.06, 0.06, 0.16], col.frame);
        part(t, s, [-0.28, 0, 0.52], [0.1, 0.14, 0.18], col.frame);
      } else {
        part(t, s, [0, 0, 0.36], [0.36, 0.28, 0.26], col.armor);
        part(t, s, [0.4, 0, 0.36], [0.18, 0.18, 0.1], col.panel);
        part(t, s, [0.58, 0, 0.4], [0.06, 0.12, 0.04], col.glass);
        for (const side of [-1, 1]) part(t, s, [-0.12, side * 0.42, 0.48], [0.28, 0.06, 0.1], col.panel);
        for (const side of [-1, 1]) part(t, s, [-0.36, side * 0.18, 0.7], [0.1, 0.05, 0.22], col.frame);
      }
      return;
    }
    if (look === 0) {
      part(t, s, [0, 0, 0.4], [0.38, 0.4, 0.32], col.armor);
      part(t, s, [0.22, 0, 0.78], [0.14, 0.12, 0.1], col.panel);
      part(t, s, [0.36, 0, 0.8], [0.02, 0.1, 0.04], col.glass);
      part(t, s, [0.34, 0, 0.4], [0.08, 0.3, 0.2], col.panel);
      for (const side of [-1, 1]) part(t, s, [-0.06, side * 0.5, 0.64], [0.22, 0.14, 0.14], col.panel);
    } else if (look === 1) {
      part(t, s, [0, 0, 0.34], [0.34, 0.56, 0.28], col.armor);
      part(t, s, [0.3, 0, 0.36], [0.1, 0.44, 0.18], col.panel);
      part(t, s, [0.42, 0, 0.48], [0.02, 0.3, 0.04], col.glass);
      for (const side of [-1, 1]) part(t, s, [0, side * 0.62, 0.62], [0.28, 0.16, 0.16], col.panel);
      for (const side of [-1, 1]) part(t, s, [-0.36, side * 0.24, 0.7], [0.08, 0.08, 0.2], col.frame);
    } else if (look === 2) {
      part(t, s, [0, 0, 0.44], [0.26, 0.24, 0.32], col.armor);
      part(t, s, [0.16, 0, 0.9], [0.12, 0.1, 0.12], col.panel);
      part(t, s, [0.3, 0, 0.92], [0.02, 0.08, 0.04], col.glass);
      part(t, s, [-0.38, 0, 0.52], [0.16, 0.18, 0.28], col.frame);
      part(t, s, [-0.52, 0, 0.52], [0.02, 0.14, 0.06], col.glass);
    } else {
      part(t, s, [-0.08, 0, 0.3], [0.38, 0.36, 0.22], col.armor);
      part(t, s, [0.28, 0, 0.32], [0.1, 0.24, 0.12], col.panel);
      part(t, s, [0.4, 0, 0.38], [0.02, 0.16, 0.04], col.glass);
      part(t, s, [-0.46, 0, 0.46], [0.22, 0.4, 0.3], col.frame);
      for (const side of [-1, 1]) part(t, s, [-0.02, side * 0.52, 0.78], [0.2, 0.16, 0.14], col.frame);
      for (const side of [-1, 1]) part(t, s, [0.28, side * 0.52, 0.78], [0.16, 0.06, 0.06], col.gun);
    }
  };
  if (!arms) return { torso };
  const y = (KIT_STANCE[config] || KIT_STANCE.humanoid)[look % 4].armY;
  return {
    torso,
    ...pair((t, s, col, side) => {
      const thick = config === 'humanoid' && look === 1 ? 0.14 : look === 2 ? 0.08 : 0.1;
      part(t, s, [0.08, side * y, 0.32], [0.2, thick, thick], col.frame);
      if (config === 'humanoid' && look !== 2) part(t, s, [0, side * (y + 0.08), 0.58], [0.22, 0.12, 0.1], col.panel);
    }),
  };
}

function registerKits() {
  for (let i = 0; i < KIT_COUNT; i++) {
    const id = kitId(i), morph = kitMorph(i), config = kitConfig(i), look = kitLook(i), gun = KIT_GUNS[i % 4], arms = morph !== 'hex';
    const name = KIT_NAMES[i % KIT_NAMES.length] + (i >= KIT_NAMES.length ? ' ' + (Math.floor(i / KIT_NAMES.length) + 1) : '');
    const heavy = gun.weapon === 'cannon';
    UNIT_TYPES[id] = {
      name, role: KIT_ROLES[i % 4], kind: 'mech',
      maxHp: Math.round((heavy ? 280 : 140) + (morph === 'hex' ? 40 : morph === 'quad' ? 20 : 0) + (i % 7) * 4),
      speed: Math.round((heavy ? 46 : 78) - (morph === 'hex' ? 8 : 0) + (i % 5)),
      range: gun.range, damage: gun.damage, reload: gun.reload, size: heavy ? 15 : 12,
      sight: gun.weapon === 'laser' ? 270 : 240, weapon: gun.weapon, projectileSpeed: gun.projectileSpeed || undefined,
      splash: gun.splash, aggro: 270, bounty: heavy ? 180 : 80,
      sensors: gun.weapon === 'mg' ? ['optics', 'ir'] : ['optics', 'radar'],
    };
    if (!UNIT_TYPES[id].projectileSpeed) delete UNIT_TYPES[id].projectileSpeed;
    if (!UNIT_TYPES[id].splash) delete UNIT_TYPES[id].splash;
    POWER_SUPPLY[id] = heavy ? 12 : 9;
    const chicken = config === 'chicken', humanoid = config === 'humanoid';
    const stance = morph === 'biped' ? KIT_STANCE[config][look] : null;
    const armY = stance ? stance.armY : humanoid ? 0.58 : 0.5;
    RIGS[id] = {
      hipHeight: morph === 'hex' ? (look % 2 ? 1.05 : 0.82) : morph === 'quad' ? (look % 2 ? 1.28 : 1.12) : stance.hipHeight,
      stance: morph === 'biped' ? stance.stance : 0.42,
      thigh: stance ? stance.thigh : chicken ? 0.74 : 0.68, shin: stance ? stance.shin : chicken ? 0.78 : 0.7,
      reverseKnee: morph === 'quad' ? false : morph === 'hex' ? true : chicken,
      limbWidth: morph === 'hex' ? 0.1 : stance ? stance.limbWidth : 0.11,
      torsoHeight: morph === 'hex' ? (look % 2 ? 1.05 : 0.82) : morph === 'quad' ? (look % 2 ? 1.28 : 1.12) : stance.torsoHeight, topHeight: look === 2 && morph !== 'quad' ? 2.6 : 2.2,
      muzzles: arms ? [[0.8, armY, 0.3], [0.8, -armY, 0.3]] : [[0.9, 0, 0.12]],
      gait: morph === 'hex' ? 'tripod' : morph === 'quad' ? 'trot' : ROLE_GAIT[KIT_ROLES[i % 4]],
      legs: kitLegs(morph),
    };
    BODIES[id] = kitBody(morph, gun, arms, kitBayKinds(i));
    MECH_MODELS[id] = kitModel(morph, arms, config, look);
    MODELS[id] = MECH_MODELS[id];
    GUN_POSE[id] = arms ? { armL: [1, armY, 0.3], armR: [-1, -armY, 0.3] } : { torso: [1, 0, 0.12] };
  }
  refreshBodyModules();
}

registerKits();

if (typeof FACTIONS === 'object') {
  FACTIONS.vesper.kit = [...FACTIONS.vesper.kit, kitId(48)];
  FACTIONS.brannoc.kit = [...FACTIONS.brannoc.kit, kitId(88)];
  FACTIONS.covenant.kit = [...FACTIONS.covenant.kit, kitId(50)];
}
