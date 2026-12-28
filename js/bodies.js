// Damage types and mech bodies: what a hit does depends on where it lands and what it is.

// Each damage source splits its damage between types; resistances apply per type.
const DAMAGE_TYPES = ['kinetic', 'thermal', 'em'];
const WEAPON_DAMAGE = {
  mg:     { kinetic: 1 },
  cannon: { kinetic: 1 },
  mortar: { kinetic: 0.6, thermal: 0.4 },
  laser:  { thermal: 0.6, em: 0.4 },
  blast:  { kinetic: 0.5, thermal: 0.5 }, // exploding barrels and depots
  heat:   { thermal: 1 },                 // a part or module burning from its own overheating
};

// A hit picks a side from the attacker's bearing to the torso (front within 45°), then one
// part by its weight on that side. Sometimes it reaches a module inside that part instead.
const SIDES = ['front', 'left', 'rear', 'right'];
const MODULE_HIT = 0.15;   // chance a hit lands on a module; EM share raises it up to double
const MODULE_RESIST = { kinetic: 0.1, thermal: 0, em: -0.5 }; // electronics: weak to EM

// What modules do. Only working ones count: alive, on an intact part, not overheated.
const MODULE_ROLES = {
  reactor:  { heat: 2 },       // lost: the mech dies; not working: no moving, no firing. Makes `heat` units/s
  weapon:   {},                // fires its RIGS muzzle, adding its `heat` units; reload × guns fitted / working
  launcher: {},                // fires `salvo` of its `ammo` MUNITIONS every `reload` s, adding `heat` units
  designator: { range: 340 },  // lases targets for laser rockets, unless its mech runs silent
  cm: {},                      // throws its `ammo` charges of one `kind` of COUNTERMEASURES
  droneBay: {},                // launches its `ammo` DRONES of one `kind`
  jammer: { radius: 220, heat: 6 }, // px covered, heat units/s; off when running silent
  pd: { range: 90, cooldown: 0.45, heat: 6, hit: 0.75 }, // point defense against missiles and drones
  actuator: { limp: 0.45 },    // speed: every actuator working 1, some `limp`, none 0. Heats as it walks
  sensor:   { without: 0.6 },  // sight × `without` when none works
  sink:     { leak: 0.8 },     // working, it sheds this share of its heat per second
  jet:      {},                // jump packs: `thrust` and `fuel`; range from kind, count and mech weight
};

// Heat (heat.js). Every part and module has `heat`, in degrees; heat units = degrees × capacity.
// Units flow across links (module–its part, part–parent), and every node leaks a share per
// second (× the mech's `dissipation`, the cooling upgrade). Severed parts drop out.
const HEAT = {
  limit: 100,           // a module this hot is overheated and stops working...
  restart: 70,          // ...until it cools below this
  hold: 0.85,           // weapons hold fire if a shot would take them past hold × limit
  burn: 0.5,            // over the limit, thermal damage/s = node max hp × burn × (heat / limit − 1)
  capacity: { part: 3, module: 1 },
  conduct: 0.8,         // units per second per degree of difference, across each link
  leak: { part: 0.06, module: 0.03 },
  fromThermal: 3,       // units per point of thermal damage that got through
  walk: 0.02,           // units per pixel walked, per working actuator
};

// Mech bodies. Parts carry modules; losing a part loses its modules.
//   hp:        share of the unit's maxHp (so armor upgrades scale every part and module)
//   resist:    per damage type, 0..1 of it blocked; negative is a weakness
//   faces:     hit weight from each side; 0 = can't be hit from there
//   parent:    where damage goes once this part is destroyed; the torso has none and is lethal
//   severable: may be torn off when destroyed (see SEVER)
//   at:        part centre, × size, in the torso frame (z from the ground), or the legs'
//              frame if `onHull`; debris starts there
//   box:       half-extents × size around `at`; rounds are traced through these
//   armor:     { front, side, rear, top } in penetration points (WEAPONS `pen`)
//   depth:     how much penetration a round spends passing through the part
//   doll:      [x, y, w, h] unused leftover frame; doll.js now places each part from the
//              mech's model boxes, seen from behind (left on the left)
// Modules: { part, role (MODULE_ROLES), hp, resist? }; weapons name their RIGS muzzle.
// Left (L) is the mech's +y side, as in models.js.
const plates = (front, side, rear, top) => ({ front, side, rear, top });
function biped({ resist, armor: [front, side, rear, top], parts = {}, mounts = {} }) {
  const torsoArmor = plates(front, side, rear, top), limbArmor = plates(...[front, side, rear, top].map(a => Math.round(a * 0.7)));
  const limb = (hp, side, at, box, doll, faces) => ({ hp, resist, armor: limbArmor, depth: 20, parent: 'torso', severable: true, at: [at[0], side * at[1], at[2]], box, doll, faces });
  const arm = side => limb(0.25, side, [0, 0.62, 1.55], [0.3, 0.14, 0.22], [side > 0 ? 4 : 22, 7, 6, 19],
    side > 0 ? { front: 2, left: 3, rear: 1.5, right: 0 } : { front: 2, left: 0, rear: 1.5, right: 3 });
  const leg = side => ({ ...limb(0.3, side, [0, 0.38, 0.6], [0.2, 0.13, 0.6], [side > 0 ? 9 : 17, 23, 6, 20],
    side > 0 ? { front: 1.5, left: 2, rear: 1.5, right: 0 } : { front: 1.5, left: 0, rear: 1.5, right: 2 }), onHull: true });
  const all = {
    torso: { hp: 0.7, resist, armor: torsoArmor, depth: 40, faces: { front: 6, left: 3, rear: 6, right: 3 }, at: [0, 0, 1.5], box: [0.45, 0.4, 0.35], doll: [10, 2, 12, 20] },
    armL: arm(1), armR: arm(-1), legL: leg(1), legR: leg(-1),
  };
  for (const [id, change] of Object.entries(parts)) {
    if (change === null) delete all[id];
    else all[id] = { ...all[id], ...change };
  }
  return {
    parts: all,
    mounts: {
      reactor: { part: 'torso', accepts: 'reactor', size: 'core', stock: 'reactor' },
      sensor:  { part: 'torso', accepts: 'sensor', size: 'core', stock: 'sensor' },
      sink:    { part: 'torso', accepts: 'sink', size: 'core', stock: 'sink' },
      actL:    { part: 'legL', accepts: 'actuator', size: 'core', stock: 'actuator' },
      actR:    { part: 'legR', accepts: 'actuator', size: 'core', stock: 'actuator' },
      jetL:    { part: 'torso', accepts: 'jet', size: 'M' },
      jetR:    { part: 'torso', accepts: 'jet', size: 'M' },
      ...mounts,
    },
    morph: 'biped',
  };
}

function walker({ morph, resist, armor: [front, side, rear, top], legs, arms = true, parts = {}, mounts = {} }) {
  const torsoArmor = plates(front, side, rear, top), limbArmor = plates(...[front, side, rear, top].map(a => Math.round(a * 0.7)));
  const all = {
    torso: { hp: 0.7, resist, armor: torsoArmor, depth: 40, faces: { front: 6, left: 3, rear: 6, right: 3 }, at: [0, 0, 1.5], box: [0.45, 0.4, 0.35], doll: [10, 2, 12, 20] },
  };
  if (arms) {
    all.armL = { hp: 0.22, resist, armor: limbArmor, depth: 20, parent: 'torso', severable: true, at: [0, 0.55, 1.5], box: [0.28, 0.12, 0.2], doll: [4, 7, 6, 16], faces: { front: 2, left: 3, rear: 1.5, right: 0 } };
    all.armR = { hp: 0.22, resist, armor: limbArmor, depth: 20, parent: 'torso', severable: true, at: [0, -0.55, 1.5], box: [0.28, 0.12, 0.2], doll: [22, 7, 6, 16], faces: { front: 2, left: 0, rear: 1.5, right: 3 } };
  }
  const n = legs.length;
  legs.forEach((leg, i) => {
    const left = leg.y >= 0;
    all[leg.id] = {
      hp: 0.55 / n, resist, armor: limbArmor, depth: 20, parent: 'torso', severable: true, onHull: true,
      at: [leg.x, leg.y, 0.55], box: [0.16, 0.12, 0.5], doll: [left ? 8 : 18, 23, 6, 18],
      faces: left ? { front: 1.4, left: 2, rear: 1.4, right: 0.2 } : { front: 1.4, left: 0.2, rear: 1.4, right: 2 },
    };
  });
  for (const [id, change] of Object.entries(parts)) {
    if (change === null) delete all[id];
    else all[id] = { ...all[id], ...change };
  }
  const actMounts = Object.fromEntries(legs.map(leg => ['act' + leg.id.slice(3), { part: leg.id, accepts: 'actuator', size: 'core', stock: 'actuator' }]));
  return {
    morph,
    parts: all,
    mounts: {
      reactor: { part: 'torso', accepts: 'reactor', size: 'core', stock: 'reactor' },
      sensor:  { part: 'torso', accepts: 'sensor', size: 'core', stock: 'sensor' },
      sink:    { part: 'torso', accepts: 'sink', size: 'core', stock: 'sink' },
      ...actMounts,
      jetL:    { part: 'torso', accepts: 'jet', size: 'M' },
      jetR:    { part: 'torso', accepts: 'jet', size: 'M' },
      ...mounts,
    },
  };
}
const QUAD_LEGS = [
  { id: 'legFL', x: 0.52, y: 0.5 }, { id: 'legFR', x: 0.52, y: -0.5 },
  { id: 'legBL', x: -0.52, y: 0.5 }, { id: 'legBR', x: -0.52, y: -0.5 },
];
const HEX_LEGS = [
  { id: 'legFL', x: 1.02, y: 0.48 }, { id: 'legFR', x: 1.02, y: -0.48 },
  { id: 'legML', x: 0, y: 0.56 }, { id: 'legMR', x: 0, y: -0.56 },
  { id: 'legBL', x: -1.02, y: 0.48 }, { id: 'legBR', x: -1.02, y: -0.48 },
];
const quad = opts => walker({ ...opts, morph: 'quad', legs: QUAD_LEGS });
const hex = opts => walker({ ...opts, morph: 'hex', legs: HEX_LEGS, arms: false });
// A destroyed severable part tears off with chance base + overkill × (excess damage / its max hp).
const SEVER = { base: 0.25, overkill: 1.5 };

// Torn-off parts fly as debris, bounce off ground and rock, and settle for good after `grace`
// seconds. They don't block or take hits. Oldest settled pieces go beyond `max`.
//   launch, lift: px/s ranges outward and up; bounce: speed kept per bounce; spin: rad/s
const DEBRIS = { grace: 1.6, gravity: 700, bounce: 0.35, launch: [50, 130], lift: [140, 240], spin: 8, max: 80 };

const gunMount = (part, muzzle, size, stock) => ({ part, accepts: 'weapon', size, muzzle, stock });
const gearMount = (part, accepts, stock) => ({ part, accepts, size: 'M', stock });
const bayMount = (kinds, stock) => ({ part: 'torso', accepts: 'droneBay', size: 'M', kinds, ...(stock && { stock }) });

const BODIES = {
  hare: biped({ armor: [20, 12, 8, 8], resist: { kinetic: 0, thermal: 0.1, em: 0.2 }, mounts: {
    gunL: gunMount('armL', 0, 'S', 'hareMg'), gunR: gunMount('armR', 1, 'S', 'hareMg'),
    designator: gearMount('torso', 'designator', 'designator'), flares: gearMount('torso', 'cm', 'flare'), bay: bayMount(['recon', 'decoy', 'relay'], 'reconBay'),
  } }),
  bulwark: biped({
    armor: [55, 35, 25, 25],
    resist: { kinetic: 0.3, thermal: 0.1, em: 0 },
    parts: {
      torso: { at: [0, 0, 1.62], box: [0.45, 0.5, 0.38] },
      armL: { hp: 0.3, at: [0, 0.72, 1.62], box: [0.35, 0.18, 0.28] }, armR: { hp: 0.3, at: [0, -0.72, 1.62], box: [0.35, 0.18, 0.28] },
    },
    mounts: { cannonL: gunMount('armL', 0, 'M', 'bulwarkCannon'), cannonR: gunMount('armR', 1, 'M', 'bulwarkCannon'), smoke: gearMount('torso', 'cm', 'smoke'), pd: gearMount('torso', 'pd', 'pd') },
  }),
  lancer: biped({
    armor: [28, 18, 12, 10],
    resist: { kinetic: 0.1, thermal: 0.3, em: 0.3 },
    parts: { armL: { at: [0.3, 0.5, 1.85], box: [0.55, 0.1, 0.18] }, armR: { at: [0.1, -0.5, 1.62], box: [0.18, 0.12, 0.22] } },
    mounts: { rifle: gunMount('armL', 0, 'M', 'lancerLaser'), gunR: gunMount('armR', 1, 'M'), chaff: gearMount('torso', 'cm', 'chaff'), bay: bayMount(['spotter']) },
  }),
  mortar: biped({
    armor: [28, 20, 15, 10],
    resist: { kinetic: 0.2, thermal: 0.2, em: 0 },
    parts: { armL: { at: [0, 0.6, 1.9], box: [0.32, 0.22, 0.22] }, armR: { at: [0, -0.6, 1.9], box: [0.32, 0.22, 0.22] } },
    mounts: { tubesL: gunMount('armL', 0, 'M', 'mortarTube'), tubesR: gunMount('armR', 1, 'M', 'mortarTube'), pod: gearMount('torso', 'launcher', 'laserPod'), bay: bayMount(['spotter', 'loiter', 'strike']) },
  }),
  raider: biped({ armor: [18, 12, 8, 8], resist: { kinetic: 0.1, thermal: 0, em: 0.1 }, parts: { armL: null, armR: null }, mounts: { gun: gunMount('torso', 0, 'S', 'raiderMg'), bay: bayMount(['picket']) } }),
};
BODIES.brute = {
  morph: 'biped',
  parts: BODIES.bulwark.parts,
  mounts: { ...BODIES.bulwark.mounts, cannonL: gunMount('armL', 0, 'M', 'bruteCannon'), cannonR: gunMount('armR', 1, 'M', 'bruteCannon') },
};
