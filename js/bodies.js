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
//   doll:      [x, y, w, h] frame of the part on the 32×44 wireframe, seen from behind (left on
//              the left); doll.js shapes it and widens it by the mech's build
// Modules: { part, role (MODULE_ROLES), hp, resist? }; weapons name their RIGS muzzle.
// Left (L) is the mech's +y side, as in models.js.
const plates = (front, side, rear, top) => ({ front, side, rear, top });
function biped({ resist, armor: [front, side, rear, top], parts = {}, modules = {} }) {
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
    modules: {
      reactor: { part: 'torso', role: 'reactor', hp: 0.2 },
      sensor:  { part: 'torso', role: 'sensor', hp: 0.12 },
      sink:    { part: 'torso', role: 'sink', hp: 0.12 },
      actL:    { part: 'legL', role: 'actuator', hp: 0.12 },
      actR:    { part: 'legR', role: 'actuator', hp: 0.12 },
      ...modules,
    },
  };
}
// A destroyed severable part tears off with chance base + overkill × (excess damage / its max hp).
const SEVER = { base: 0.25, overkill: 1.5 };

// Torn-off parts fly as debris, bounce off ground and rock, and settle for good after `grace`
// seconds. They don't block or take hits. Oldest settled pieces go beyond `max`.
//   launch, lift: px/s ranges outward and up; bounce: speed kept per bounce; spin: rad/s
const DEBRIS = { grace: 1.6, gravity: 700, bounce: 0.35, launch: [50, 130], lift: [140, 240], spin: 8, max: 80 };

// `heat`: units each shot adds to the module.
const weapon = (part, muzzle, heat) => ({ part, role: 'weapon', muzzle, heat, hp: 0.12 });
// A rocket pod; `cookoff` as in WEAPONS, while it still holds rockets.
const countermeasure = (part, kind, ammo) => ({ part, role: 'cm', kind, ammo, hp: 0.06, capacity: 0.2 }); // a light dispenser holds little heat
const droneBay = (part, kind, ammo) => ({ part, role: 'droneBay', kind, ammo, hp: 0.08, capacity: 0.2 });
const pointDefense = (part, ammo) => ({ part, role: 'pd', ammo, hp: 0.08, capacity: 0.4 });
const launcher = (part, munition, ammo, salvo) => ({ part, role: 'launcher', munition, ammo, salvo, reload: 9, heat: 30, cookoff: 2, hp: 0.12 });

const BODIES = {
  hare: biped({ armor: [20, 12, 8, 8], resist: { kinetic: 0, thermal: 0.1, em: 0.2 }, modules: { gunL: weapon('armL', 0, 24), gunR: weapon('armR', 1, 24), designator: { part: 'torso', role: 'designator', hp: 0.08 }, flares: countermeasure('torso', 'flare', 6), bay: droneBay('torso', 'recon', 2) } }),
  bulwark: biped({
    armor: [55, 35, 25, 25],
    resist: { kinetic: 0.3, thermal: 0.1, em: 0 },
    parts: {
      torso: { at: [0, 0, 1.62], box: [0.45, 0.5, 0.38] },
      armL: { hp: 0.3, at: [0, 0.72, 1.62], box: [0.35, 0.18, 0.28] }, armR: { hp: 0.3, at: [0, -0.72, 1.62], box: [0.35, 0.18, 0.28] },
    },
    modules: { cannonL: weapon('armL', 0, 46), cannonR: weapon('armR', 1, 46), smoke: countermeasure('torso', 'smoke', 2), pd: pointDefense('torso', 30) },
  }),
  lancer: biped({
    armor: [28, 18, 12, 10],
    resist: { kinetic: 0.1, thermal: 0.3, em: 0.3 },
    parts: { armL: { at: [0.3, 0.5, 1.85], box: [0.55, 0.1, 0.18] }, armR: { at: [0.1, -0.5, 1.62], box: [0.18, 0.12, 0.22] } },
    modules: { rifle: weapon('armL', 0, 55), chaff: countermeasure('torso', 'chaff', 4) },
  }),
  mortar: biped({
    armor: [28, 20, 15, 10],
    resist: { kinetic: 0.2, thermal: 0.2, em: 0 },
    parts: { armL: { at: [0, 0.6, 1.9], box: [0.32, 0.22, 0.22] }, armR: { at: [0, -0.6, 1.9], box: [0.32, 0.22, 0.22] } },
    modules: { tubesL: weapon('armL', 0, 65), tubesR: weapon('armR', 1, 65), pod: launcher('torso', 'laserRocket', 12, 4) },
  }),
  raider: biped({ armor: [18, 12, 8, 8], resist: { kinetic: 0.1, thermal: 0, em: 0.1 }, parts: { armL: null, armR: null }, modules: { gun: weapon('torso', 0, 22) } }),
};
BODIES.brute = BODIES.bulwark;
