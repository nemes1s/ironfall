// Campaign missions. All positions are tile coordinates (the map is 64 × 48).
//
//   map.seed       fixes the terrain noise, so a mission always looks the same
//   conditions     { hour, air } (grade.js): colour grade, wind and dust; no effect on the battle
//   map.roads      [x1, y1, x2, y2] walkable roads; they guarantee key places connect
//   map.clearings  [x, y, radius] flat open ground
//   start          the four landing tiles, in roster order
//   spawns         [type, x, y, tag?]. Barrels are neutral, everything else is enemy.
//                  Tags tie units to objectives.
//   objectives     primary ones win the mission; the rest pay `reward` credits on a win.
//     destroy     every unit with `tag` destroyed
//     destroyAll  every enemy of `unitType` destroyed
//     reach       a mech gets to tile `at`
//     noLosses    no mech destroyed
//     time        won within `limit` seconds

const MISSIONS = [
  {
    name: 'Landfall',
    conditions: { hour: 'dawn', air: 'mist' },
    briefing: 'Your lance has dropped into the south-west badlands. Raiders patrol the canyons, and the enemy command bunker sits in the north-east behind a turret line. Fuel barrels near the turrets will go up with one good hit.',
    reward: 1500,
    map: {
      seed: 90210,
      roads: [[6, 42, 30, 26], [30, 26, 56, 7], [6, 42, 50, 38], [50, 38, 56, 7]],
      clearings: [[6, 42, 5], [56, 7, 6]],
    },
    start: [[5, 42], [7, 43], [4, 40], [8, 41]],
    spawns: [
      ['bunker', 57, 6, 'bunker'],
      ['turret', 51, 6], ['turret', 57, 12], ['turret', 51, 12], ['turret', 31, 25], ['turret', 47, 32], ['hawk', 55, 9], ['nest', 49, 10],
      ['raider', 22, 30], ['raider', 23, 31],
      ['raider', 38, 18], ['viper', 39, 19], ['raider', 40, 18],
      ['tank', 46, 38], ['raider', 47, 39],
      ['raider', 52, 16], ['tank', 53, 17], ['raider', 54, 16],
      ['raider', 16, 14], ['raider', 17, 15],
      ['depot', 44, 9, 'depot'],
      ['barrel', 50, 9], ['barrel', 51, 10], ['barrel', 30, 27], ['barrel', 46, 34], ['barrel', 45, 11],
    ],
    objectives: [
      { primary: true, type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker' },
      { type: 'destroy', tag: 'depot', reward: 600, text: 'Destroy the fuel depot' },
      { type: 'noLosses', reward: 500, text: 'Lose no mechs' },
    ],
  },
  {
    name: 'Dry Crossing',
    conditions: { hour: 'noon', air: 'dust' },
    briefing: 'Three relay towers coordinate the enemy patrols across this dry riverbed. Knock all three out. A supply cache was dropped in the middle of the valley, and the convoy tanks are worth a bounty if none get away.',
    reward: 2200,
    map: {
      seed: 31337,
      roads: [[6, 6, 40, 12], [40, 12, 56, 32], [6, 6, 24, 40], [24, 40, 56, 32], [24, 40, 40, 12]],
      clearings: [[6, 6, 5], [40, 12, 4], [56, 32, 4], [24, 40, 4], [32, 26, 2]],
    },
    start: [[5, 5], [7, 6], [5, 8], [8, 4]],
    spawns: [
      ['relay', 40, 12, 'relay'], ['relay', 56, 32, 'relay'], ['relay', 24, 40, 'relay'],
      ['turret', 42, 10], ['raider', 37, 14], ['raider', 38, 15],
      ['turret', 54, 30], ['tank', 52, 33], ['brute', 57, 29, null, { reactor: 'reactorHeavy', sensor: 'sensorSuite' }],
      ['turret', 27, 40], ['tank', 22, 37], ['raider', 25, 43],
      ['tank', 46, 22], ['raider', 16, 24], ['raider', 17, 25],
      ['jammer', 40, 14], ['hawk', 55, 30], ['nest', 25, 42], ['brute', 33, 27, null, { sink: 'sinkDeep', actL: 'actuatorFast', actR: 'actuatorFast' }], ['viper', 39, 16],
      ['barrel', 55, 34], ['barrel', 56, 35], ['barrel', 38, 10], ['barrel', 26, 38],
    ],
    objectives: [
      { primary: true, type: 'destroy', tag: 'relay', text: 'Destroy the relay towers' },
      { type: 'reach', at: [32, 26], reward: 700, text: 'Recover the supply cache' },
      { type: 'destroyAll', unitType: 'tank', reward: 600, text: 'Destroy every tank' },
    ],
  },
  {
    name: 'Iron Gate',
    conditions: { hour: 'dusk', air: 'smoke' },
    briefing: 'The enemy has pulled back to a fortress at the head of the valley. Two heavy brutes guard the gate, and turrets cover both approaches. Break through and destroy the command bunker. Speed pays: command wants this done fast.',
    reward: 3000,
    map: {
      seed: 2718,
      roads: [[32, 44, 18, 24], [18, 24, 32, 7], [32, 44, 46, 24], [46, 24, 32, 7]],
      clearings: [[32, 44, 5], [32, 6, 7]],
    },
    start: [[31, 44], [33, 44], [30, 42], [34, 42]],
    spawns: [
      ['bunker', 32, 5, 'bunker'],
      ['turret', 27, 9], ['turret', 37, 9], ['turret', 28, 13], ['turret', 36, 13], ['turret', 18, 24], ['turret', 46, 24],
      ['brute', 30, 11], ['brute', 34, 11],
      ['viper', 20, 20], ['hawk', 44, 20], ['jammer', 32, 14], ['nest', 36, 6],
      ['raider', 25, 30], ['raider', 26, 31], ['raider', 39, 30], ['raider', 40, 31], ['raider', 32, 18], ['raider', 33, 19],
      ['depot', 40, 6, 'depot'],
      ['barrel', 29, 9], ['barrel', 35, 9], ['barrel', 31, 14], ['barrel', 33, 14], ['barrel', 19, 26], ['barrel', 45, 26],
    ],
    objectives: [
      { primary: true, type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker' },
      { type: 'destroy', tag: 'depot', reward: 800, text: 'Destroy the fuel depot' },
      { type: 'time', limit: 600, reward: 1000, text: 'Win within 10:00' },
    ],
  },
];
