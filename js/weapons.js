// Weapon ballistics: data only. Flight and hits are in ballistics.js.

// Per weapon:
//   spread  aim error in radians at ×1 (triangular, so most rounds land near the middle)
//   lead    share of a moving target's travel during the flight that the gunner aims ahead
//   pen     armor it defeats head on (BODIES part `armor`, UNIT_TYPES `armor`)
//   cookoff its ammunition exploding when the gun is destroyed, × the gun module's max hp
const WEAPONS = {
  mg:     { spread: 0.15,  lead: 1,   pen: 20, cookoff: 0.5 },
  cannon: { spread: 0.16,  lead: 1,   pen: 60, cookoff: 1.5 },
  laser:  { spread: 0.05,  lead: 0,   pen: 70 },
  mortar: { spread: 0.09,  lead: 0.8, pen: 40, cookoff: 2 }, // falls on the top armor
};

// A round against `armor` at angle θ from square meets armor / max(cos θ, grazeCos) of it.
// Under bounceBelow × that it bounces; under all of it, it gets through in proportion.
// Every hit wears the plate by `ablate` per point of damage. EM ignores armor, reaches
// electronics in full and does `emStructure` of its damage to structure.
const ARMOR = {
  grazeCos: Math.cos(70 * Math.PI / 180), bounceBelow: 0.5,
  ablate: { kinetic: 0.15, thermal: 0.3 }, emStructure: 0.3,
  overpenKeep: 0.45, // share a part keeps of a round that goes right through it; the rest flies on
  moduleOnPen: 2,  // × module chance when a round goes clean through
  blastPen: 30,    // exploding barrels and depots
};

// Spread multipliers: walking (× at full stride), torso off its target (+× per radian),
// sensor lost, a hot barrel (+× at the heat limit); pitch error is this share of yaw error.
const SPREAD = { moving: 1.5, offAxis: 2, blind: 1.6, hot: 0.5, pitch: 0.5 };
const MISS_REACH = 1.3;  // a round that misses flies on to range × this
const SIDESTEP = 24;     // px a mech steps aside when a squadmate blocks its shot
const SIDESTEP_TRIES = 4;  // offsets of 1..this × SIDESTEP tried on each side
const SIDESTEP_TIME = 2;   // s it keeps stepping (4 × SIDESTEP at the slowest mech's speed)

// Rockets (missiles.js), one row per warhead. speed px/s, fuel s of flight, arc px the lofted
// path climbs, range px a pod fires from and to, spread rad (aim error), damage with `types`
// shares, splash px (0: direct hit only), pen like WEAPONS. `sure` always reaches a module.
// `guidance` 'laser' follows a designated spot, 'wire' is flown by its shooter; guided ones
// turn `turn` rad/s and need a lock held `lockTime` s before launch. The rest of the guidance
// classes are seekers (SEEKERS): they lock like a wire, then home on their own.
const MUNITIONS = {
  rocket:     { speed: 280, fuel: 1.8, arc: 30, minRange: 80, range: 360, spread: 0.08, damage: 10, splash: 32, pen: 22, types: { kinetic: 0.6, thermal: 0.4 } }, // HE fragments
  laserRocket: { speed: 260, fuel: 2.4, arc: 30, minRange: 80, range: 360, spread: 0.08, damage: 16, splash: 24, pen: 40, types: { kinetic: 0.4, thermal: 0.6 }, guidance: 'laser', turn: 2.5, lockTime: 0.8 },
  wireMissile: { speed: 220, fuel: 2.6, arc: 20, minRange: 80, range: 360, spread: 0.05, damage: 34, splash: 0,  pen: 90, types: { kinetic: 0.3, thermal: 0.7 }, guidance: 'wire', turn: 1.8, lockTime: 1.2 },
  irMissile:   { speed: 240, fuel: 2.6, arc: 20, minRange: 80, range: 340, spread: 0.06, damage: 24, splash: 20, pen: 45, types: { kinetic: 0.5, thermal: 0.5 }, guidance: 'ir', turn: 2.2, lockTime: 0.6 },
  radarMissile: { speed: 260, fuel: 2.4, arc: 20, minRange: 80, range: 340, spread: 0.06, damage: 28, splash: 20, pen: 60, types: { kinetic: 0.6, thermal: 0.4 }, guidance: 'radar', turn: 2, lockTime: 0.8 },
  armMissile:  { speed: 250, fuel: 2.6, arc: 30, minRange: 80, range: 340, spread: 0.05, damage: 30, splash: 24, pen: 40, types: { kinetic: 0.5, thermal: 0.5 }, guidance: 'arm', turn: 1.8, lockTime: 0.8 },
  dualMissile: { speed: 250, fuel: 2.4, arc: 20, minRange: 80, range: 340, spread: 0.06, damage: 26, splash: 20, pen: 50, types: { kinetic: 0.5, thermal: 0.5 }, guidance: 'dual', turn: 2, lockTime: 1 },
  loiterCharge: { damage: 36, splash: 30, pen: 55, types: { kinetic: 0.5, thermal: 0.5 } }, // drone warheads
  strikeCharge: { damage: 34, splash: 20, pen: 80, types: { kinetic: 0.3, thermal: 0.7 } },
  heatRocket: { speed: 260, fuel: 1.8, arc: 30, minRange: 80, range: 360, spread: 0.06, damage: 30, splash: 0,  pen: 90, types: { kinetic: 0.3, thermal: 0.7 } }, // shaped charge
  empRocket:  { speed: 280, fuel: 1.8, arc: 30, minRange: 80, range: 360, spread: 0.08, damage: 26, splash: 32, pen: 0,  types: { em: 1 }, sure: true },        // electromagnetic pulse
};

// Seeker heads: the channels (signature, sense.js) each homes on; `dual` needs both. They take
// the strongest return within `fov` rad of the nose and `range` px (flat beyond `near`), keep
// what they have unless something is `stick`× brighter, and burst within `fuse` px of a decoy.
const SEEKERS = { ir: ['thermal'], radar: ['radar'], arm: ['emission'], dual: ['thermal', 'radar'] };
const SEEKER = { fov: 0.7, range: 280, near: 80, stick: 1.2, fuse: 10, pair: 30 };

// Countermeasures a `cm` module throws, `count` at a time at `speed` px/s across the threat,
// once every `cooldown` s; each lasts `life` s. Flares and chaff show `strength` on a seeker
// channel; `radius` px of smoke blocks light, of chaff cuts radar returns to CLUTTER.
const COUNTERMEASURES = {
  flare: { life: 3, cooldown: 1.5, channel: 'thermal', strength: 4, radius: 0,  count: 2, speed: 70 },
  chaff: { life: 4, cooldown: 3,   channel: 'radar',   strength: 4, radius: 35, count: 1, speed: 45 },
  smoke: { life: 8, cooldown: 9,   radius: 55, count: 1, speed: 0 },
};
const COUNTERS = { ir: ['flare'], radar: ['chaff'], dual: ['chaff', 'flare'], laser: ['smoke'], wire: ['smoke'] };
const CM_TRIGGER = 260; // px at which an incoming missile is noticed
const CLUTTER = 0.3;

// Drones a `droneBay` launches on its own (missiles.js); they fly DRONE_HEIGHT up, over rock.
// Orbiters: recon/picket/decoy circle the carrier; relay circles the lance; spotter holds a seen
// target and paints it. Munitions: loiter hunts a blip and dives; strike needs the carrier link.
const DRONES = {
  recon:   { sensors: ['optics', 'ir'], sight: 220, speed: 90,  life: 45, hp: 20, orbit: 150, cooldown: 5 },
  picket:  { sensors: ['optics'],       sight: 140, speed: 80,  life: 25, hp: 16, orbit: 80,  cooldown: 5 },
  spotter: { sensors: ['optics', 'ir'], sight: 200, speed: 85,  life: 30, hp: 16, orbit: 70,  cooldown: 6, range: 420, paint: 340 },
  relay:   { sensors: ['esm'],          sight: 0,   speed: 90,  life: 35, hp: 16, orbit: 100, cooldown: 6 },
  decoy:   { sensors: [],               sight: 0,   speed: 100, life: 12, hp: 12, orbit: 90,  cooldown: 7, thermal: 5, radar: 5 },
  loiter:  { sensors: ['optics', 'ir'], sight: 130, speed: 110, life: 18, hp: 15, orbit: 60,  cooldown: 8, range: 500, warhead: 'loiterCharge' },
  overwatch: { sensors: ['optics', 'ir'], sight: 220, speed: 220, life: 15, hp: 40, orbit: 60, cooldown: 0, lases: true }, // the Hare's ultimate (powers.js)
  strike:  { sensors: [],               sight: 0,   speed: 130, life: 20, hp: 20, orbit: 0,   cooldown: 8, range: 400, link: 500, warhead: 'strikeCharge' },
};
const ORBIT_DRONES = ['recon', 'picket', 'decoy', 'relay', 'spotter'];
const DRONE_HEIGHT = 80;
const JAMMED = 0.3; // radar signature of a unit inside its own side's jamming

// Criticals. A round that gets in through the central `core` share of the face it strikes
// finds a module without a roll. A reactor hit at HEAT.restart or above breaches: `damage` ×
// its max hp and `heat` share of its heat go into its part. A shot fired past the hold line
// jams the gun for `time` s with chance `rate` × the excess share of the heat limit.
const CRIT = {
  core: 0.15,
  breach: { damage: 1, heat: 0.5 },
  jam: { rate: 2, time: 3 },
};

// Detection (sense.js). A sensor reads signature × (range / distance)² over line of sight;
// `range` null is the unit's own sight. `emits` gives the carrier away to receivers;
// `contactOnly` never identifies.
const SENSORS = {
  optics: { channel: 'visual', range: null },
  ir:     { channel: 'thermal', range: 220 },
  radar:  { channel: 'radar', range: 240, emits: true },
  esm:    { channel: 'emission', range: 420, contactOnly: true }, // passive receiver
};
const SIGNATURE = {
  size: 12,                 // a standing unit this big has visual signature 1
  moving: 0.5, scrub: 0.6,  // moving adds this share; scrub cover scales by this
  flash: { time: 1.5, visual: 1, thermal: 1.5 }, // after firing
  idle: { mech: 0.4, vehicle: 0.8, structure: 0.4 }, thermalUnits: 400, // thermal = idle + heat units / thermalUnits
  radar: { mech: 1, vehicle: 1.4, structure: 1.2 },
  emitter: 1.5,
  silent: { visual: 0.7, speed: 0.7 }, // running silent: radar off, smaller and slower
};
// Readings build into a track: q closes `rise` of the gap up (`fall` down) each `step` s.
// Unread it fades, its blip growing from `err` px by `drift` px/s, and is dropped after `memory` s.
const DETECT = { step: 0.2, contact: 0.3, identified: 0.8, tracked: 2, rise: 0.6, fall: 0.3, err: 40, drift: 20, memory: 10 };
