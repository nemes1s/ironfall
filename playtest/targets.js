// Balance targets: how the game should feel, as bands the full playtest checks.
// Bands assert both sides (winnable AND still tense). Change one only with a CHANGELOG
// `Bal:` line saying why the design intent changed, never just to go green.
module.exports = {
  // Win rate per persona and difficulty, pooled over missions and seeds.
  winRate: {
    tactician: { easy: [0.9, 1], normal: [0.6, 0.95], hard: [0.3, 0.85] },
    rusher: { easy: [0.6, 1], normal: [0.1, 0.7], hard: [0, 0.5] },
  },
  // Whole campaign from a fresh save, damage and salvage carried. Harder than isolated missions.
  campaignWin: {
    tactician: { easy: [0.9, 1], normal: [0.5, 1], hard: [0, 0.85] },
  },
  skillGap: 0.2,           // on normal, tactician win rate − rusher win rate ≥ this
  difficultyStep: 0.05,    // tactician: easy ≥ normal + step ≥ hard + 2·step
  // Per mission, tactician on normal, won runs:
  winSeconds: [90, 600],   // median battle length
  losses: [0.3, 2.5],      // mean mechs lost: some risk, not a massacre
  // Tactician, all runs: each lance mech's share of the damage the lance dealt.
  damageShare: [0.08, 0.5],
  // Tactician, all runs: share of player rounds that hit the unit aimed at, aimed under half
  // range (near) or past three quarters (far). Spread must make range matter.
  hitRate: {
    mg:     { near: [0.7, 1], far: [0.45, 0.85] },
    cannon: { near: [0.7, 1], far: [0.45, 0.85] },
    laser:  { near: [0.8, 1], far: [0.6, 0.92] },  // the sniper's gun stays the precise one
  },
  // Enemy seeker missiles hitting the mech they were fired at, per seeker, when it carried an
  // answer with a charge left and when not: countermeasures must clearly help, and a mech
  // without one must be in real danger. Charges are few, so near-immunity while they last is fine.
  missileHit: { countered: [0, 0.1], bare: [0.15, 0.8] },
  friendlyFire: 0.05,      // most of the lance's damage it may do to itself
  // Tactician wins, any difficulty: each side objective done at least this often.
  sideObjectiveRate: 0.2,
  // Contract Run, tactician normal, two-mech damaged start. The run itself is endless; playtest samples 8 contracts.
  runWin: { tactician: { normal: [0.2, 1] } },
  runWins: [1.5, 8],
  runEarlyWipes: [0, 0.4],  // share of runs wiped before their fourth win
  runTimeBonus: [0.3, 0.9], // share of won contracts that earn the time bonus offered
  runHareLosses: [0, 0.6],  // Hare's share of mechs lost
};
