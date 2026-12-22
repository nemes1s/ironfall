// Game constants and unit definitions. Everything tunable lives here.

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

// Unit stats.
//   kind:   mech (walks), vehicle (tracks) or structure (never moves)
//   weapon: mg, cannon, laser or mortar; sets the projectile and the firing effects
//   range, sight and aggro are in pixels; reload in seconds; speed in pixels per second
//   bounty:   salvage credits for destroying it; explodes: {radius, damage} when destroyed
const UNIT_TYPES = {
  hare:    { name: 'Hare',    role: 'Scout',     kind: 'mech', maxHp: 130, speed: 95, range: 170, damage: 7,  reload: 0.35, size: 11, sight: 330, weapon: 'mg',     projectileSpeed: 650 },
  bulwark: { name: 'Bulwark', role: 'Assault',   kind: 'mech', maxHp: 340, speed: 48, range: 140, damage: 16, reload: 0.8,  size: 16, sight: 240, weapon: 'cannon', projectileSpeed: 480 },
  lancer:  { name: 'Lancer',  role: 'Sniper',    kind: 'mech', maxHp: 150, speed: 60, range: 330, damage: 34, reload: 2.2,  size: 13, sight: 260, weapon: 'laser' },
  mortar:  { name: 'Mortar',  role: 'Artillery', kind: 'mech', maxHp: 160, speed: 55, range: 400, damage: 26, reload: 3.2,  size: 14, sight: 220, weapon: 'mortar', projectileSpeed: 260, splash: 55 },

  raider:  { kind: 'mech',      maxHp: 90,  speed: 80, range: 160, damage: 6,  reload: 0.55, size: 11, aggro: 280, weapon: 'mg',     projectileSpeed: 600, bounty: 60 },
  brute:   { kind: 'mech',      maxHp: 320, speed: 42, range: 150, damage: 15, reload: 0.9,  size: 16, aggro: 260, weapon: 'cannon', projectileSpeed: 460, bounty: 200 },
  tank:    { kind: 'vehicle',   maxHp: 180, speed: 45, range: 180, damage: 14, reload: 1.3,  size: 14, aggro: 260, weapon: 'cannon', projectileSpeed: 460, bounty: 100 },
  turret:  { kind: 'structure', maxHp: 200, speed: 0,  range: 260, damage: 12, reload: 1,    size: 14, weapon: 'mg',     projectileSpeed: 520, bounty: 80 },
  bunker:  { kind: 'structure', maxHp: 1000, speed: 0, range: 350, damage: 20, reload: 1.5,  size: 30, weapon: 'cannon', projectileSpeed: 420, bounty: 300 },
  relay:   { kind: 'structure', maxHp: 220, size: 14, bounty: 100 },
  depot:   { kind: 'structure', maxHp: 260, size: 22, bounty: 0, explodes: { radius: 110, damage: 60 } },

  // Neutral map objects: never auto-targeted; order an attack on them, or catch them in a blast.
  barrel:  { kind: 'structure', maxHp: 30, size: 8, explodes: { radius: 95, damage: 80 } },
};

// The player's lance, in card order (keys 1–4).
const ROSTER = ['hare', 'bulwark', 'lancer', 'mortar'];

const PLAYER = 0;
const ENEMY = 1;
const NEUTRAL = 2;

// Model colours per team.
const TEAM_COLORS = [
  { armor: '#3aa7b8', panel: '#e4dfd0', frame: '#3b4145', gun: '#2b2f33', glass: '#b4faff', stripe: '#ff7a2f' },
  { armor: '#b9452f', panel: '#5a5753', frame: '#2f2e2d', gun: '#27272a', glass: '#ffd36b', stripe: '#f2d64a' },
  { armor: '#c2402e', panel: '#d8cfb8', frame: '#3a3634', gun: '#2b2a29', glass: '#ffe08a', stripe: '#f2c230' },
];

// Model proportions, all in multiples of the unit's size.
//   legs:        hipHeight, stance (half the distance between feet), thigh, shin,
//                reverseKnee (bird legs), limbWidth
//   torsoHeight: height of the torso pivot, where muzzles are measured from
//   topHeight:   highest point, used for health bars and as a target height
//   muzzles:     barrel tips in the torso's frame (x forward, y left, z up); guns fire in turn
const RIGS = {
  hare:    { hipHeight: 1.25, stance: 0.34, thigh: 0.72, shin: 0.78, reverseKnee: true,  limbWidth: 0.11, torsoHeight: 1.25, topHeight: 2.05, muzzles: [[0.78, 0.5, 0.3], [0.78, -0.5, 0.3]] },
  bulwark: { hipHeight: 1.2,  stance: 0.44, thigh: 0.68, shin: 0.68, reverseKnee: false, limbWidth: 0.19, torsoHeight: 1.2,  topHeight: 2.25, muzzles: [[1.18, 0.76, 0.2], [1.18, -0.76, 0.2]] },
  lancer:  { hipHeight: 1.32, stance: 0.34, thigh: 0.74, shin: 0.76, reverseKnee: false, limbWidth: 0.12, torsoHeight: 1.32, topHeight: 2.3,  muzzles: [[1.75, 0.5, 0.55]] },
  mortar:  { hipHeight: 1.08, stance: 0.46, thigh: 0.62, shin: 0.66, reverseKnee: true,  limbWidth: 0.15, torsoHeight: 1.08, topHeight: 2.15, muzzles: [[-0.05, 0.56, 1.05], [-0.05, -0.56, 1.05]] },
  brute:   { hipHeight: 1.2,  stance: 0.44, thigh: 0.68, shin: 0.68, reverseKnee: false, limbWidth: 0.19, torsoHeight: 1.2,  topHeight: 2.25, muzzles: [[1.18, 0.76, 0.2], [1.18, -0.76, 0.2]] },
  raider:  { hipHeight: 1.2,  stance: 0.32, thigh: 0.7,  shin: 0.76, reverseKnee: true,  limbWidth: 0.11, torsoHeight: 1.2,  topHeight: 1.95, muzzles: [[0.92, 0, 0.12]] },
  tank:    { torsoHeight: 0.62, topHeight: 1.15, muzzles: [[1.35, 0, 0.2]] },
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

// Each upgrade level costs credits and draws power; a mech's installed levels
// can't exceed its power supply. Selling a level refunds it in full.
const MAX_UPGRADE_LEVEL = 3;
const UPGRADES = {
  armor:     { name: 'Armor plating', effect: '+20% health',              perLevel: 0.2,  cost: [300, 500, 800],  power: 2 },
  weapons:   { name: 'Weapon tuning', effect: '+15% damage',              perLevel: 0.15, cost: [400, 650, 1000], power: 3 },
  targeting: { name: 'Targeting',     effect: '+10% range and sight',     perLevel: 0.1,  cost: [350, 550, 850],  power: 2 },
  actuators: { name: 'Actuators',     effect: '+12% speed, faster twist', perLevel: 0.12, cost: [250, 400, 650],  power: 2 },
  cooling:   { name: 'Cooling',       effect: '−12% reload time',         perLevel: 0.12, cost: [350, 550, 850],  power: 2 },
};
const POWER_SUPPLY = { hare: 8, bulwark: 12, lancer: 10, mortar: 10 };
