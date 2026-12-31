// Game constants and unit definitions. Everything tunable lives here.

const GAME_NAME = 'Iron Hunger'; // saves keep their old `ironfall-` names
const PI = Math.PI;

// The map is a grid of TILE-pixel tiles. World coordinates are pixels, top-down.
const TILE = 32;
const MAP_W = 64;
const MAP_H = 48;
const WORLD_W = MAP_W * TILE;
const WORLD_H = MAP_H * TILE;

const TERRAIN = { GROUND: 0, ROCK: 1, WATER: 2, SCRUB: 3, ROAD: 4 };
const WALKABLE = [TERRAIN.GROUND, TERRAIN.SCRUB, TERRAIN.ROAD];
const SCRUB_SLOWDOWN = 0.6; // speed multiplier in scrub
const SCRUB_PATH_COST = 1.6; // pathfinding prefers to go around scrub

// Marks on the battlefield and the damage diagrams: the key yellow is ours, over deep blue;
// signal means caution or the ordered target, alert means enemy or critical. style.css carries
// the same four; palette.js changes them together.
const PALETTE = { bone: '#e6ebf5', key: '#ffd62e', deep: '#2c3f79', signal: '#ff8121', alert: '#ff2f55' };

// Unit stats.
//   kind:   mech (walks), vehicle (tracks) or structure (never moves)
//   weapon: mg, cannon, laser or mortar; sets the projectile and the firing effects
//   range, sight and aggro are in pixels; reload in seconds; speed in pixels per second
//   armor:    { front, side, rear, top } of anything but mechs (theirs is per part, bodies.js)
//   depth:    penetration a round spends passing through it
//   sensors:  SENSORS kinds (weapons.js); mechs lose all but optics with their sensor module
//   bounty:   salvage credits for destroying it; explodes: {radius, damage} when destroyed
const UNIT_TYPES = {
  hare:    { name: 'Hare',    role: 'Scout',     kind: 'mech', maxHp: 130, speed: 95, range: 170, damage: 7,  reload: 0.35, size: 11, sight: 330, weapon: 'mg',     projectileSpeed: 650, sensors: ['optics', 'ir', 'esm'] },
  bulwark: { name: 'Bulwark', role: 'Assault',   kind: 'mech', maxHp: 340, speed: 48, range: 140, damage: 16, reload: 0.8,  size: 16, sight: 240, weapon: 'cannon', projectileSpeed: 480, sensors: ['optics', 'radar'] },
  lancer:  { name: 'Lancer',  role: 'Sniper',    kind: 'mech', maxHp: 150, speed: 60, range: 330, damage: 34, reload: 2.2,  size: 13, sight: 260, weapon: 'laser', sensors: ['optics', 'ir'] },
  mortar:  { name: 'Mortar',  role: 'Artillery', kind: 'mech', maxHp: 160, speed: 55, range: 400, damage: 26, reload: 3.2,  size: 14, sight: 220, weapon: 'mortar', projectileSpeed: 260, splash: 55, sensors: ['optics', 'radar'] },

  raider:  { name: 'Raider',  role: 'Scout',     kind: 'mech', maxHp: 90,  speed: 80, range: 160, damage: 6,  reload: 0.55, size: 11, aggro: 280, weapon: 'mg',     projectileSpeed: 600, bounty: 60, sensors: ['optics'] },
  brute:   { name: 'Brute',   role: 'Assault',   kind: 'mech', maxHp: 320, speed: 42, range: 150, damage: 15, reload: 0.9,  size: 16, aggro: 260, weapon: 'cannon', projectileSpeed: 460, bounty: 200, sensors: ['optics', 'radar'] },
  tank:    { kind: 'vehicle',   maxHp: 180, speed: 45, range: 180, damage: 14, reload: 1.3,  size: 14, aggro: 260, weapon: 'cannon', projectileSpeed: 460, bounty: 100, salvage: ['tankCannon'], armor: { front: 50, side: 30, rear: 20, top: 15 }, depth: 40, sensors: ['optics', 'ir'] },
  turret:  { kind: 'structure', maxHp: 200, speed: 0,  range: 340, damage: 12, reload: 1,    size: 14, weapon: 'mg',     projectileSpeed: 520, bounty: 80, salvage: ['turretMg'], armor: { front: 30, side: 30, rear: 30, top: 20 }, depth: 30, sensors: ['optics', 'radar'] },
  // Missile-era enemies. `gear` is a vehicle's or building's fixed missile kit (missiles.js kit()).
  viper:   { name: 'Heat launcher',  kind: 'vehicle',   maxHp: 140, speed: 40, range: 320, damage: 3,  reload: 0.8,  size: 13, aggro: 280, sight: 380, weapon: 'mg',     projectileSpeed: 600, bounty: 140, armor: { front: 30, side: 20, rear: 15, top: 10 }, depth: 40, sensors: ['optics', 'ir'],    gear: { launcher: { munition: 'irMissile', ammo: 8, salvo: 2, reload: 8 } } },
  hawk:    { name: 'Radar launcher', kind: 'vehicle',   maxHp: 130, speed: 40, range: 320, damage: 3,  reload: 0.8,  size: 13, aggro: 280, sight: 380, weapon: 'mg',     projectileSpeed: 600, bounty: 140, salvage: ['strikeBay', 'spotterBay'], armor: { front: 30, side: 20, rear: 15, top: 10 }, depth: 40, sensors: ['optics', 'radar'], gear: { launcher: { munition: 'radarMissile', ammo: 6, salvo: 2, reload: 9 } } },
  jammer:  { name: 'Jammer truck',   kind: 'vehicle',   maxHp: 150, speed: 45, range: 260, damage: 3,  reload: 0.8,  size: 14, aggro: 260, weapon: 'mg',     projectileSpeed: 600, bounty: 150, salvage: ['relayBay'], armor: { front: 25, side: 20, rear: 15, top: 10 }, depth: 40, sensors: ['optics', 'esm'],   gear: { jammer: {}, launcher: { munition: 'empRocket', ammo: 6, salvo: 3, reload: 10 } } },
  nest:    { name: 'Drone nest',     kind: 'structure', maxHp: 240, speed: 0,  size: 18, aggro: 300, bounty: 200, salvage: ['loiterBay'], armor: { front: 25, side: 25, rear: 25, top: 15 }, depth: 50, sensors: ['optics', 'radar', 'esm'], gear: { droneBay: { kind: 'loiter', ammo: 4 } } },

  bunker:  { kind: 'structure', maxHp: 1000, speed: 0, range: 350, damage: 20, reload: 1.5,  size: 30, weapon: 'cannon', projectileSpeed: 420, bounty: 300, salvage: ['bunkerCannon'], armor: { front: 45, side: 45, rear: 45, top: 40 }, depth: 80, sensors: ['optics', 'radar', 'ir', 'esm'] },
  relay:   { kind: 'structure', maxHp: 220, size: 14, bounty: 100, armor: { front: 0, side: 0, rear: 0, top: 0 }, depth: 70, sensors: ['radar'] },
  depot:   { kind: 'structure', maxHp: 260, size: 22, bounty: 0, explodes: { radius: 110, damage: 60 }, armor: { front: 0, side: 0, rear: 0, top: 0 }, depth: 80, sensors: [] },

  // Neutral map objects: never auto-targeted; order an attack on them, or catch them in a blast.
  barrel:  { kind: 'structure', maxHp: 30, size: 8, explodes: { radius: 95, damage: 80 }, armor: { front: 0, side: 0, rear: 0, top: 0 }, depth: 60, sensors: [] },
};

// The player's lance, in card order (keys 1–4).
const ROSTER = ['hare', 'bulwark', 'lancer', 'mortar'];
const RUN_HULL = { hare: 1.25 }; // health multiplier in Contract Run, where a lost mech is gone

// One ultimate per lance mech (powers.js). Seconds into the battle until the first use, and between uses.
const ULTIMATE = { first: 30, recharge: 100 };
//   aim: the player picks a spot; range: px it can be from the mech; needsGun: only with a working gun
const ULTIMATES = {
  hare:    { name: 'Overwatch',  effect: 'A drone sees over rock at a spot and marks targets for laser rockets', aim: true, range: 600 },
  bulwark: { name: 'Bastion',    effect: 'Stands fast: it and mechs near it take half damage', aim: false, time: 8, radius: 100, takes: 0.5 },
  lancer:  { name: 'Overcharge', effect: 'One beam through everything in line, then a hot rifle', aim: true, needsGun: true, damage: 8, reach: 1.5, pen: 140, height: 8, heat: 1.15 },
  mortar:  { name: 'Barrage',    effect: 'Shells rain on a spot, friend or foe', aim: true, needsGun: true, range: 500, radius: 90, shells: 12, time: 4, flight: 1.5, splash: 55 },
};

const PLAYER = 0;
const ENEMY = 1;
const NEUTRAL = 2;

// Model colours per team.
const TEAM_COLORS = [
  { armor: '#2a57cb', panel: '#dfe3ee', frame: '#343a52', gun: '#262b3a', glass: '#fff1a8', stripe: '#ffd62e' },
  { armor: '#b9452f', panel: '#5a5753', frame: '#2f2e2d', gun: '#27272a', glass: '#ff9a5c', stripe: '#efe7d6' },
  { armor: '#c2402e', panel: '#d8cfb8', frame: '#3a3634', gun: '#2b2a29', glass: '#ff9a5c', stripe: '#efe7d6' },
];

// Model proportions, all in multiples of the unit's size.
//   legs:        hipHeight, stance (half the distance between feet), thigh, shin,
//                reverseKnee (bird legs), limbWidth
//   torsoHeight: height of the torso pivot, where muzzles are measured from
//   topHeight:   highest point, used for health bars and as a target height
//   muzzles:     barrel tips in the torso's frame (x forward, y left, z up); guns fire in turn
const RIGS = {
  hare:    { hipHeight: 1.25, stance: 0.34, thigh: 0.72, shin: 0.78, reverseKnee: true,  limbWidth: 0.11, torsoHeight: 1.25, topHeight: 2.05, gait: 'bound',  muzzles: [[0.78, 0.5, 0.3], [0.78, -0.5, 0.3]] },
  bulwark: { hipHeight: 1.2,  stance: 0.44, thigh: 0.68, shin: 0.68, reverseKnee: false, limbWidth: 0.19, torsoHeight: 1.2,  topHeight: 2.25, gait: 'plod',   muzzles: [[1.18, 0.76, 0.2], [1.18, -0.76, 0.2]] },
  lancer:  { hipHeight: 1.32, stance: 0.34, thigh: 0.74, shin: 0.76, reverseKnee: false, limbWidth: 0.12, torsoHeight: 1.32, topHeight: 2.3,  gait: 'stalk',  muzzles: [[1.75, 0.5, 0.55], [0.85, -0.5, 0.3]] },
  mortar:  { hipHeight: 1.08, stance: 0.46, thigh: 0.62, shin: 0.66, reverseKnee: true,  limbWidth: 0.15, torsoHeight: 1.08, topHeight: 2.15, gait: 'waddle', muzzles: [[-0.05, 0.56, 1.05], [-0.05, -0.56, 1.05]] },
  brute:   { hipHeight: 1.2,  stance: 0.44, thigh: 0.68, shin: 0.68, reverseKnee: false, limbWidth: 0.19, torsoHeight: 1.2,  topHeight: 2.25, gait: 'plod',   muzzles: [[1.18, 0.76, 0.2], [1.18, -0.76, 0.2]] },
  raider:  { hipHeight: 1.2,  stance: 0.32, thigh: 0.7,  shin: 0.76, reverseKnee: true,  limbWidth: 0.11, torsoHeight: 1.2,  topHeight: 1.95, gait: 'bound',  muzzles: [[0.92, 0, 0.12]] },
  tank:    { torsoHeight: 0.62, topHeight: 1.15, muzzles: [[1.35, 0, 0.2]] },
  viper:   { torsoHeight: 0.62, topHeight: 1.3,  muzzles: [[0.9, -0.3, 0.1]] },
  hawk:    { torsoHeight: 0.62, topHeight: 1.6,  muzzles: [[0.9, -0.3, 0.1]] },
  jammer:  { torsoHeight: 0.7,  topHeight: 2.4,  muzzles: [[0.8, 0, 0.1]] },
  nest:    { torsoHeight: 0, topHeight: 1.2, muzzles: [[0, 0, 0]] },
  turret:  { torsoHeight: 0.6,  topHeight: 1.15, muzzles: [[1.2, 0.2, 0.25], [1.2, -0.2, 0.25]] },
  bunker:  { torsoHeight: 1,    topHeight: 1.6,  muzzles: [[1, 0, 0.12]] },
  relay:   { torsoHeight: 0, topHeight: 3.4, muzzles: [[0, 0, 0]] },
  depot:   { torsoHeight: 0, topHeight: 1.4, muzzles: [[0, 0, 0]] },
  barrel:  { torsoHeight: 0, topHeight: 1.6, muzzles: [[0, 0, 0]] },
};

// Difficulty, chosen in Options: multiplies the damage each side's units take.
const DIFFICULTY = {
  easy:   { label: 'Easy',   playerTakes: 0.25, enemyTakes: 1.5 },
  normal: { label: 'Normal', playerTakes: 1,    enemyTakes: 1 },
  hard:   { label: 'Hard',   playerTakes: 1.4,  enemyTakes: 1 },
};

// What the Graphics option trades for speed. maxRatio caps canvas pixels per CSS pixel; without
// `shader` the colour grade is approximated and nothing is sharpened; density scales particles.
const GRAPHICS = {
  high:   { label: 'High',   maxRatio: 1.5,      shader: true,  density: 1 },
  medium: { label: 'Medium', maxRatio: 1.25,     shader: true,  density: 1 },
  low:    { label: 'Low',    maxRatio: 1,        shader: false, density: 0.5 },
};

const ALERT_RADIUS = 260;   // an enemy that spots you calls in friends this close
const LEASH = 2.2;          // enemies give up a chase beyond aggro × LEASH

// How enemies choose between targets. Each value makes a mech look that many pixels closer.
const TARGET_BIAS = {
  current: 40,   // stick with the current target, so they don't flicker between two mechs
  attacker: 90,  // go for whoever shot them since the last check
  wounded: 60,   // finish off weak mechs (scaled by missing health)
};
const CRATE_CHANCE = 0.4;   // chance a destroyed enemy unit drops a repair crate
const CRATE_HEAL = 0.4;     // share of max health a crate restores

// ---- Campaign economy ----------------------------------------------------------

const STARTING_CREDITS = 600;
const RUN_START_CREDITS = 320;

// Each upgrade level costs credits and draws power; a mech's installed levels
// can't exceed its power supply. Selling a level refunds it in full.
const MAX_UPGRADE_LEVEL = 3;
const UPGRADES = {
  armor:     { name: 'Armor plating', effect: '+20% health',              perLevel: 0.2,  cost: [300, 500, 800],  power: 2 },
  weapons:   { name: 'Weapon tuning', effect: '+15% damage',              perLevel: 0.15, cost: [400, 650, 1000], power: 3 },
  targeting: { name: 'Targeting',     effect: '+10% range and sight',     perLevel: 0.1,  cost: [350, 550, 850],  power: 2 },
  actuators: { name: 'Actuators',     effect: '+12% speed, faster twist', perLevel: 0.12, cost: [250, 400, 650],  power: 2 },
  cooling:   { name: 'Cooling',       effect: '+25% heat loss',           perLevel: 0.25, cost: [350, 550, 850],  power: 2 },
};
const POWER_SUPPLY = { hare: 8, bulwark: 12, lancer: 10, mortar: 10, raider: 8, brute: 12 };
