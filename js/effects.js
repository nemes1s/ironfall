// Effects: muzzle flashes, fire, smoke, sparks, shock rings, dust. Each also plays its sound.
// Cosmetic: they use their own random numbers, so no setting here can change a battle.
//
// Fast and portable: every soft shape is painted once into a small canvas and stamped with
// drawImage; no filters, shadows or per-particle gradients; the count is capped.
//
// A particle lives in world space: x, y on the ground, z height, velocities in px/s.
//   kind            flash, light, ring, fire, smoke, spark, chunk, mote, heat, soot, emitter, scorch or print
//   age, life       seconds lived and seconds it lasts; delay holds it back before birth
//   radius, swell   radiusOf(): starts at radius and eases out to radius + swell
//   drag, buoy      per-second velocity decay and upward pull; gravity pulls down and bounces
//   wind            how much of the mission's wind carries it, 0..1

tunables('fx', 'Effects', {
  density: ['Particle density', 1, 0, 2, 0.05],
  glow: ['Fire and flash glow', 1, 0, 2, 0.05],
  smoke: ['Smoke opacity', 1, 0, 1.6, 0.05],
  smokeLife: ['Smoke lifetime', 1, 0.3, 2.5, 0.05],
  wind: ['Wind on smoke', 1, 0, 3, 0.05],
  sparks: ['Sparks', 1, 0, 3, 0.05],
  shockwave: ['Shock rings', true],
  groundLight: ['Light on the ground', true],
  wreckSmoke: ['Wrecks keep smoking (s)', 10, 0, 20, 0.5],
  scorch: ['Scorch marks (s)', 30, 0, 120, 5],
  hitFlash: ['Unit flash when hit', 0.35, 0, 1, 0.05],
  max: ['Particle cap', 900, 100, 2000, 50],
});

let particles = [];
let fxRandom = Math.random; // never the battle's random()
const fxBetween = (lo, hi) => lo + fxRandom() * (hi - lo);
const fxJitter = amount => (fxRandom() - 0.5) * amount;
const fxCount = n => Math.round(n * tune('fx.density') * graphics().density);

// Marks and fires that stay: a full house sheds the short-lived before these.
const LASTING = new Set(['scorch', 'soot', 'emitter']);

function addParticle(p) {
  particles.push({ kind: 'mote', z: 0, vx: 0, vy: 0, vz: 0, gravity: 0, drag: 0, buoy: 0, wind: 0, radius: 2, swell: 0, age: 0, life: 1, delay: 0, ...p });
  while (particles.length > tune('fx.max')) // oldest first
    particles.splice(Math.max(0, particles.findIndex(q => !LASTING.has(q.kind))), 1);
}

// Fire by age (0..1): the two ramp colours to mix and how far into the second.
const FIRE_RAMP = [[0, '#fff9e8'], [0.14, '#ffe08a'], [0.34, '#ff9a2e'], [0.58, '#b03c16'], [0.76, '#4c2418'], [1, '#241d1b']];
function fireRamp(t) {
  let i = 0;
  while (i < FIRE_RAMP.length - 2 && t > FIRE_RAMP[i + 1][0]) i++;
  const [from, a] = FIRE_RAMP[i], [to, b] = FIRE_RAMP[i + 1];
  return [a, b, clamp((t - from) / (to - from), 0, 1)];
}

const radiusOf = p => p.radius + p.swell * (1 - Math.exp(-3 * p.age / p.life));

// ---- Building blocks -----------------------------------------------------------

const addSmoke = (x, y, z, { radius = 4, swell = 10, life = 2, color = '#4a4441', vx = 0, vy = 0, vz = 14, buoy = 12, delay = 0, alpha = 0.62, drag = 1.7, flat = 1, fadeIn = 0.12, fade = 1.2, soft = false, low = false } = {}) =>
  addParticle({ kind: 'smoke', x, y, z, vx, vy, vz, radius, swell, color, delay, alpha, buoy, life: life * tune('fx.smokeLife'),
    drag, flat, fadeIn, fade, low, wind: 1, shape: soft ? 'glow' : Math.floor(fxRandom() * PUFF_SHAPES) });

// `from` skips the hottest part of the ramp, for flames that were never white; `stretch`
// makes a flame taller than it is wide.
const addFire = (x, y, z, { radius = 5, swell = 4, life = 0.6, vx = 0, vy = 0, vz = 30, delay = 0, from = 0, stretch = 1, buoy = 70, halo = 1 } = {}) =>
  addParticle({ kind: 'fire', x, y, z, vx, vy, vz, radius, swell, life, delay, from, stretch, halo, drag: 4.5, buoy, wind: 0.3,
    phase: fxRandom() * 7, shape: Math.floor(fxRandom() * PUFF_SHAPES) });

const addSpark = (x, y, z, { vx = 0, vy = 0, vz = 60, life = 0.5, color = '#ffd27a', width = 1.3, delay = 0 } = {}) =>
  addParticle({ kind: 'spark', x, y, z, vx, vy, vz, life, color, delay, radius: width, gravity: 420, drag: 1.1 });

const addFlash = (x, y, z, { radius, life = 0.07, color = '#fff6dc', angle = null, alpha = 1, delay = 0 }) =>
  addParticle({ kind: 'flash', x, y, z, radius, life, color, angle, alpha, delay });

// A soft glow lying on the ground, under whatever throws the light.
const addLight = (x, y, { radius, life, color = '#ff9c42', alpha = 0.5, delay = 0 }) => {
  if (tune('fx.groundLight')) addParticle({ kind: 'light', x, y, radius, life, color, alpha, delay });
};

// Metal or rock struck hard glows, then cools.
const addHotSpot = (x, y, z, radius, life = 0.9) => addParticle({ kind: 'heat', x, y, z, radius, life });

// A blackened patch on whatever stands there; only for things that never walk off.
const addSoot = (x, y, z, radius, life = 9) => addParticle({ kind: 'soot', x, y, z, radius, life, shape: Math.floor(fxRandom() * PUFF_SHAPES) });

// Rounds stop on a unit's hit volume, a cylinder wider than its model: effects are drawn
// further in, on the thing itself.
function surfaceOf(unit, [x, y, z]) {
  if (!unit || statsOf(unit).kind === 'mech') return [x, y, z];
  return [x + (unit.x - x) * 0.45, y + (unit.y - y) * 0.45, Math.min(z, unitTop(unit) * 0.8)];
}

// Burnt or broken ground. `rim` rings it with thrown earth.
function addScorch(x, y, radius, { life = 1, alpha = 0.6, rim = false, delay = 0 } = {}) {
  if (tune('fx.scorch') > 0) addParticle({ kind: 'scorch', x, y, radius, alpha, rim, delay, life: tune('fx.scorch') * life });
}

// Sprays `n` sparks in all directions.
function spray(x, y, z, n, speed, lift, color, life = 0.45, delay = 0) {
  for (let i = 0; i < n; i++) {
    const a = fxBetween(0, 2 * PI), v = speed * fxBetween(0.2, 1);
    addSpark(x, y, z, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: lift * fxBetween(0.05, 1), life: life * fxBetween(0.4, 1.6), color, delay,
      width: fxBetween(0.8, 1.6) });
  }
}

// Thrown lumps of dirt or metal.
function throwChunks(x, y, z, n, speed, lift, color, [small, big] = [0.6, 1.8], delay = 0) {
  for (let i = 0; i < n; i++) {
    const a = fxBetween(0, 2 * PI), v = fxBetween(speed * 0.25, speed);
    addParticle({ kind: 'chunk', x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: lift * fxBetween(0.3, 1), gravity: 430, drag: 0.4,
      life: fxBetween(0.7, 1.4), color, delay, radius: fxBetween(small, big) });
  }
}

// Dust running out low along the ground.
function skirt(x, y, size, n, life, color = airNow().dust) {
  for (let i = 0; i < n; i++) {
    const a = fxBetween(0, 2 * PI), v = size * fxBetween(5, 13);
    addSmoke(x + Math.cos(a) * size * 0.4, y + Math.sin(a) * size * 0.4, 1, { radius: size * 0.2, swell: size * fxBetween(0.6, 1),
      life: life * fxBetween(0.6, 1.2), color, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: fxBetween(1, 8), buoy: 0,
      alpha: 0.5, drag: 3.5, flat: 0.55 });
  }
}

// ---- What happens in the battle ------------------------------------------------

function muzzleEffects(u, stats, [x, y, z]) {
  const cos = Math.cos(u.torso), sin = Math.sin(u.torso), weapon = stats.weapon;
  const heavy = weapon === 'cannon' || weapon === 'mortar', laser = weapon === 'laser', up = weapon === 'mortar';
  if (canSee(PLAYER, u)) SOUNDS[weapon](u); // hidden shooters stay silent; their hits don't
  const color = laser ? (u.team === PLAYER ? '#9fbcff' : '#ff8a7a') : '#fff1b8';
  const flash = { radius: heavy ? 8 : laser ? 3 : 4, life: heavy ? 0.09 : 0.05, color, angle: up ? 'up' : laser ? null : u.torso };
  addFlash(x, y, z, flash);
  addLight(x, y, { radius: heavy ? 46 : 22, life: heavy ? 0.14 : 0.08, color: laser ? color : '#ffae55', alpha: heavy ? 0.5 : 0.28 });
  if (heavy) { // a jet of smoke out of the barrel that stalls, spreads and drifts off
    for (let i = 0; i < fxCount(12); i++) {
      const push = up ? fxBetween(0, 20) : fxBetween(10, 170);
      addSmoke(x + cos * 4, y + sin * 4, z, { radius: fxBetween(2.5, 4.5), swell: fxBetween(8, 16), life: fxBetween(1, 2.6),
        color: i % 3 ? '#bdb6a8' : '#8f897e', vx: cos * push + fxJitter(24), vy: sin * push + fxJitter(24),
        vz: up ? fxBetween(30, 130) : fxBetween(2, 18), buoy: 7, alpha: 0.55, drag: 2.8 });
    }
    for (let i = 0; i < fxCount(7); i++) // the blast wave lifts dust under the barrel
      addSmoke(x + cos * 12 + fxJitter(16), y + sin * 12 + fxJitter(16), 1, { radius: 2, swell: fxBetween(6, 11), life: fxBetween(0.8, 1.4),
        color: airNow().dust, vx: cos * 30 + fxJitter(70), vy: sin * 30 + fxJitter(70), vz: 4, buoy: 0, alpha: 0.45, drag: 3, flat: 0.5 });
    spray(x, y, z, fxCount(5 * tune('fx.sparks')), 50, up ? 160 : 60, '#ffc860', 0.25);
  } else if (weapon === 'mg') {
    for (let k = 1; k < 4; k++) addFlash(x, y, z, { ...flash, radius: fxBetween(3, 4.5), delay: k * 0.055 }); // the burst
    for (let k = 0; k < 4; k++) {
      if (fxRandom() < 0.6 * tune('fx.density')) addSmoke(x, y, z, { radius: 1.5, swell: 5, life: 0.9, color: '#aaa59c',
        vx: cos * 25 + fxJitter(14), vy: sin * 25 + fxJitter(14), alpha: 0.35, delay: k * 0.055 });
      addParticle({ kind: 'chunk', x: x - cos * 6, y: y - sin * 6, z, vx: -sin * 50 + fxJitter(20), vy: cos * 50 + fxJitter(20), // spent casings
        vz: fxBetween(60, 100), gravity: 500, life: 0.55, delay: k * 0.055, color: '#e8c35a', radius: 0.9 });
    }
  }
}

// Where a direct-fire round or beam strikes: `unit`, or plate (z up) or soil (z near 0).
function impactEffects(at, weapon, color = '#ffd27a', unit = null) {
  const [x, y, z] = surfaceOf(unit, at), soil = !unit && z < 6, built = unit && statsOf(unit).kind === 'structure';
  sparks(x, y, z, weapon === 'laser' ? 7 : 5, color);
  if (weapon === 'laser') {
    addHotSpot(x, y, soil ? 1 : z, 3.5, 1.1);
    addSmoke(x, y, z + 1, { radius: 1.2, swell: 7, life: 1.8, color: '#c9c4ba', vz: 16, buoy: 14, alpha: 0.5 });
    if (soil) addScorch(x, y, 4, { life: 0.5 });
    if (built) addSoot(x, y, z, 4);
  } else if (weapon === 'cannon') {
    addFlash(x, y, z, { radius: 14, life: 0.11, color: '#ffe2a8' });
    addLight(x, y, { radius: 40, life: 0.2, alpha: 0.5 });
    for (let i = 0; i < fxCount(13); i++) addSmoke(x, y, z, { radius: fxBetween(3, 6), swell: fxBetween(10, 20), life: fxBetween(1.2, 2.6),
      color: soil ? airNow().dust : ['#b9b2a6', '#8d867c', '#6c665e'][i % 3], vx: fxJitter(120), vy: fxJitter(120), vz: fxBetween(0, 55),
      buoy: soil ? -18 : 5, alpha: 0.72, drag: 3.2 });
    throwChunks(x, y, z, fxCount(12), 150, 190, soil ? '#3a3026' : '#6a645b');
    spray(x, y, z, fxCount(9 * tune('fx.sparks')), 170, 160, '#ffd9a0', 0.45);
    addHotSpot(x, y, soil ? 1 : z, 4, 0.9);
    if (soil) addScorch(x, y, 9);
    if (built) addSoot(x, y, z, 9);
  } else {
    for (let k = 1; k < 4; k++) { // the rest of the burst walks around the first hit
      const dx = fxJitter(14), dy = fxJitter(14), delay = k * 0.055;
      addFlash(x + dx, y + dy, z, { radius: 2.5, life: 0.05, color: '#ffe2a8', delay });
      spray(x + dx, y + dy, z, fxCount(2 * tune('fx.sparks')), 100, 90, color, 0.22, delay);
      addSmoke(x + dx, y + dy, z, { radius: 1.2, swell: fxBetween(3, 6), life: 0.6, color: soil ? airNow().dust : '#a7a196',
        vx: fxJitter(20), vy: fxJitter(20), vz: fxBetween(8, 26), buoy: soil ? -30 : 6, alpha: 0.6, delay });
    }
    if (soil) addScorch(x, y, 3, { life: 0.3, alpha: 0.45 });
    if (built) addSoot(x, y, z, 2.5, 5);
  }
}

// kind: 'wreck' (a vehicle or building dies), 'shell' (a mortar round on soil), 'fuel' (a depot
// burns), 'burst' (a missile warhead) or 'air' (a missile shot down).
const BLASTS = {
  wreck(x, y, size, z) {
    if (z <= size) addScorch(x, y, size * 1.7);
    addLight(x, y, { radius: size * 6, life: 0.4, alpha: 0.55 });
    addRing(x, y, size);
    skirt(x, y, size, fxCount(6 + size / 2), 1.4);
    addFlash(x, y, z, { radius: size * 1.2, life: 0.07, alpha: 0.9 });
    for (let i = 0; i < fxCount(3); i++) // the core, which holds the middle full while the lobes leave it
      addFire(x + fxJitter(size * 0.4), y + fxJitter(size * 0.4), z + fxJitter(size * 0.3),
        { radius: size * 0.55, swell: size * 0.5, life: fxBetween(0.45, 0.65), vz: fxBetween(10, 30), delay: i * 0.03 });
    for (let i = 0; i < fxCount(6 + size / 2); i++) {
      const a = fxBetween(0, 2 * PI), v = fxBetween(10, size * 6);
      addFire(x + Math.cos(a) * size * 0.3, y + Math.sin(a) * size * 0.3, z + fxJitter(size * 0.8), {
        radius: fxBetween(0.18, 0.5) * size, swell: fxBetween(0.3, 0.8) * size, life: fxBetween(0.3, 0.85),
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: fxBetween(5, 80), delay: fxBetween(0, 0.12) });
    }
    for (let i = 0; i < fxCount(10 + size / 2); i++) { // soot rolls out of the fire and climbs
      const a = fxBetween(0, 2 * PI), v = fxBetween(4, size * 2);
      addSmoke(x + fxJitter(size * 0.8), y + fxJitter(size * 0.8), z, {
        radius: fxBetween(0.3, 0.55) * size, swell: fxBetween(0.8, 1.6) * size, life: fxBetween(2.5, 5.5), color: ['#2e201a', '#43342d', '#5d4f47'][i % 3],
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: fxBetween(10, 90), buoy: 22, delay: fxBetween(0.2, 0.8), alpha: 0.75 });
    }
    spray(x, y, z, fxCount((8 + size) * tune('fx.sparks')), 90 + size * 8, 250, '#ffbe5c', 0.55);
    spray(x, y, z, fxCount(size / 2 * tune('fx.sparks')), 30 + size * 5, 210, '#ff7a24', 1.1); // burning debris
    throwChunks(x, y, z, fxCount(size / 2), 40 + size * 6, 230, '#2b2521');
    throwChunks(x, y, z, fxCount(size / 6), 30 + size * 3, 200, '#1c1816', [2.2, 3.4]);
    if (size >= 11 && tune('fx.wreckSmoke') > 0) // what is left keeps burning
      addEmitter(x, y, size, tune('fx.wreckSmoke'), 0.14);
  },
  shell(x, y, size) { // mostly earth: a fountain that falls back, a hanging cloud and a ragged crater
    const dirt = mixHex(airNow().dust, '#241a0f', 0.72), haze = mixHex(airNow().dust, '#3a2c1c', 0.45);
    addScorch(x, y, size * 1.2, { rim: true, delay: 0.06 });
    addFlash(x, y, 8, { radius: size * 1.3, life: 0.06 });
    addLight(x, y, { radius: size * 5, life: 0.18, alpha: 0.45 });
    for (let i = 0; i < 3; i++) addFire(x + fxJitter(size * 0.5), y + fxJitter(size * 0.5), 5, { radius: size * 0.4, swell: size * 0.3, life: fxBetween(0.1, 0.2), vz: 60 });
    for (let i = 0; i < fxCount(42); i++) {
      const up = fxBetween(0, 1); // the fast lumps are thin, the slow ones a broad foot
      addSmoke(x + fxJitter(size * (1.5 - up)), y + fxJitter(size * (1.5 - up)), 3, { radius: size * (0.55 - up * 0.3), swell: size * fxBetween(0.3, 0.7),
        life: fxBetween(0.8, 1.4), color: dirt, vx: fxJitter(90 - up * 50), vy: fxJitter(90 - up * 50), vz: 60 + up * 240, buoy: -400, drag: 1.2,
        alpha: 0.95, flat: 1.2, delay: 0.035, fadeIn: 0.02, fade: 0.6 });
    }
    throwChunks(x, y, 3, fxCount(20), 150, 270, '#3b2e1f', [0.8, 2.4], 0.035); // once the flash is past
    skirt(x, y, size * 1.2, fxCount(18), 2.6, haze);
    for (let i = 0; i < fxCount(12); i++) // what hangs in the air afterwards
      addSmoke(x + fxJitter(size * 2), y + fxJitter(size * 2), fxBetween(4, 18), { radius: size * 0.55, swell: size * fxBetween(1.1, 1.8),
        life: fxBetween(2.4, 3.8), color: haze, vx: fxJitter(44), vy: fxJitter(44), vz: fxBetween(4, 18), buoy: 2, delay: fxBetween(0.1, 0.45), alpha: 0.42, flat: 0.65 });
    spray(x, y, 4, fxCount(8 * tune('fx.sparks')), 100, 200, '#ffb050', 0.35);
  },
  fuel(x, y, size, z) { // slower, bigger and dirtier than high explosive
    addScorch(x, y, size * 2.4);
    addLight(x, y, { radius: size * 9, life: 1.4, alpha: 0.55 });
    addFlash(x, y, z, { radius: size * 1.2, life: 0.1, color: '#ffc266', alpha: 0.85 });
    skirt(x, y, size, fxCount(10), 1.6);
    for (let i = 0; i < fxCount(30); i++) { // one rolling ball of flame that rises
      const a = fxBetween(0, 2 * PI), v = fxBetween(0, size * 4.5);
      addFire(x + Math.cos(a) * size * 0.4, y + Math.sin(a) * size * 0.4, fxBetween(4, size), {
        radius: fxBetween(0.3, 0.55) * size, swell: fxBetween(0.5, 0.9) * size, life: fxBetween(0.8, 2), from: fxBetween(0.18, 0.34), buoy: 95,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: fxBetween(14, 60), delay: fxBetween(0, 0.25), halo: 0.3 });
    }
    for (const [delay, dx, dy] of [[0.35, 0.9, -0.3], [0.65, -0.7, 0.6]]) { // drums going up one after another
      addFlash(x + dx * size, y + dy * size, 8, { radius: size * 0.6, life: 0.08, color: '#ffd28a', delay });
      spray(x + dx * size, y + dy * size, 8, fxCount(9 * tune('fx.sparks')), 140, 220, '#ffa040', 0.7, delay);
      for (let i = 0; i < 4; i++) addFire(x + dx * size + fxJitter(10), y + dy * size + fxJitter(10), 8,
        { radius: size * 0.3, swell: size * 0.5, life: fxBetween(0.4, 0.8), vz: fxBetween(30, 90), delay, from: 0.1 });
    }
    for (let i = 0; i < fxCount(30); i++) // thick black smoke follows the fire up
      addSmoke(x + fxJitter(size * 1.4), y + fxJitter(size * 1.4), fxBetween(8, size * 2), { radius: size * fxBetween(0.3, 0.55),
        swell: size * fxBetween(0.8, 1.4), life: fxBetween(5, 9), color: i % 3 ? '#1b1716' : '#2e2724', vx: fxJitter(30), vy: fxJitter(30),
        vz: fxBetween(30, 110), buoy: 28, delay: fxBetween(0.25, 2.2), alpha: 0.8 });
    throwChunks(x, y, z, fxCount(10), 180, 260, '#1c1816', [1.2, 3]);
    spray(x, y, z, fxCount(24 * tune('fx.sparks')), 190, 260, '#ffb050', 0.9);
    addEmitter(x, y, size * 1.3, 12, 0.08); // a pool of burning fuel
  },
  burst(x, y, blast, z) { // a missile warhead: sharp, grey, dirty
    const size = blast * 1.6;
    if (z < 10) { addScorch(x, y, size * 1.5, { rim: true }); skirt(x, y, size, fxCount(5), 1.6); }
    addFlash(x, y, z, { radius: size * 1.4, life: 0.08 });
    addLight(x, y, { radius: size * 5, life: 0.22, alpha: 0.5 });
    for (let i = 0; i < fxCount(6); i++) addFire(x + fxJitter(size), y + fxJitter(size), z + fxJitter(size), {
      radius: size * fxBetween(0.4, 0.8), swell: size * 0.6, life: fxBetween(0.2, 0.45), vx: fxJitter(70), vy: fxJitter(70), vz: fxBetween(0, 40) });
    for (let i = 0; i < fxCount(10); i++) addSmoke(x, y, z, { radius: size * fxBetween(0.4, 0.7), swell: size * fxBetween(1, 1.8),
      life: fxBetween(1.6, 3.2), color: ['#2e2a28', '#4a4441', '#736b63'][i % 3], vx: fxJitter(90), vy: fxJitter(90), vz: fxBetween(5, 45),
      buoy: 10, delay: fxBetween(0.03, 0.14), drag: 2.6, alpha: 0.75 });
    spray(x, y, z, fxCount(14 * tune('fx.sparks')), 150, 160, '#ffd27a', 0.45);
    throwChunks(x, y, z, fxCount(8), 120, 170, '#3a342e');
  },
  air(x, y, size, z) {
    addFlash(x, y, z, { radius: size * 2, life: 0.07 });
    for (let i = 0; i < fxCount(5); i++) addSmoke(x, y, z, { radius: size * 0.5, swell: size * 2, life: fxBetween(1, 2),
      color: '#6d665f', vx: fxJitter(70), vy: fxJitter(70), vz: fxJitter(30), buoy: 4, alpha: 0.55 });
    spray(x, y, z, fxCount(10 * tune('fx.sparks')), 130, 90, '#ffd27a', 0.35);
  },
};

// A faint pressure ring; most of what a shockwave shows is the dust it lifts.
function addRing(x, y, size) {
  if (tune('fx.shockwave')) addParticle({ kind: 'ring', x, y, radius: size, swell: size * 4, life: 0.14, color: '#d9ccb2' });
}

const addEmitter = (x, y, radius, life, every) => addParticle({ kind: 'emitter', x, y, z: 4, radius, life, delay: 0.6, every, next: 0 });

function explosion(x, y, size, z = size * 0.8, kind = 'wreck') {
  SOUNDS.explosion({ x, y }, size);
  BLASTS[kind](x, y, size, z);
}

function sparks(x, y, z = 10, count = 5, color = '#ffd27a') {
  SOUNDS.impact({ x, y });
  addFlash(x, y, z, { radius: 4, life: 0.06, color, alpha: 0.9 });
  spray(x, y, z, fxCount(count * tune('fx.sparks')), 120, 110, color, 0.3);
  const dirt = z < 6; // a round into the dirt throws up a spurt of it; on plate it leaves a puff
  for (let i = 0; i < fxCount(dirt ? 5 : 3); i++) addSmoke(x, y, dirt ? 1 : z, { radius: 2, swell: fxBetween(5, 9), life: fxBetween(0.6, 1.1),
    color: dirt ? airNow().dust : '#5a524c', vx: fxJitter(36), vy: fxJitter(36), vz: fxBetween(16, 45), buoy: dirt ? -30 : 10, alpha: 0.62 });
}

// Dust squeezed out sideways under the foot that just planted, and the print it leaves.
function footDust(u, stats) {
  SOUNDS.footstep(u, stats.size);
  const side = Math.floor(u.gaitPhase / PI) % 2 ? 1 : -1;
  const x = u.x - Math.sin(u.heading) * side * stats.size * 0.5;
  const y = u.y + Math.cos(u.heading) * side * stats.size * 0.5;
  if (tune('fx.scorch') > 0)
    addParticle({ kind: 'print', x, y, radius: stats.size * 0.34, angle: u.heading, life: tune('fx.scorch') * 0.3 });
  const dust = mixHex(airNow().dust, '#5f5344', 0.14), n = fxCount(9 + stats.size / 3);
  for (let i = 0; i < n; i++) {
    const a = (i + fxRandom()) / n * 2 * PI, v = fxBetween(40, 80); // all round, so it reads as one ring
    addSmoke(x + Math.cos(a) * 4, y + Math.sin(a) * 4, 0.5, { radius: 3, swell: fxBetween(0.55, 1) * stats.size, life: fxBetween(1.1, 2),
      color: dust, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: fxBetween(1, 6), buoy: 0, alpha: 0.72, drag: 3.4, flat: 0.5, fade: 0.9, soft: i % 3 === 0, low: true });
  }
}

// Exhaust left behind a rocket or missile.
// Soft, wide enough to overlap from one tick to the next, and uneven: a trail, not beads.
const exhaust = (x, y, z) => addSmoke(x + fxJitter(1.5), y + fxJitter(1.5), z, { radius: fxBetween(3, 4.4), swell: fxBetween(3, 7), life: fxBetween(1.8, 2.8),
  color: '#d6d0c4', vx: fxJitter(5), vy: fxJitter(5), vz: fxJitter(5), buoy: 4, alpha: fxBetween(0.34, 0.52), fadeIn: 0.015, soft: fxRandom() < 0.65 });

// The kick as each further round of a salvo leaves its tube.
function launchPuff([x, y, z]) {
  addFlash(x, y, z, { radius: 4.5, life: 0.07, color: '#ffd28a' });
  for (let i = 0; i < fxCount(3); i++) addSmoke(x, y, z, { radius: 2, swell: fxBetween(6, 10), life: fxBetween(0.8, 1.6), color: '#bfb9ad',
    vx: fxJitter(60), vy: fxJitter(60), vz: fxBetween(-10, 20), buoy: 4, alpha: 0.5, drag: 3 });
}

// What a launch throws out behind the pod. `dir` points where the salvo goes.
function backblast([x, y, z], [dx, dy]) {
  addFlash(x, y, z, { radius: 6, life: 0.09, color: '#ffd28a' });
  addLight(x, y, { radius: 36, life: 0.2, alpha: 0.45 });
  for (let i = 0; i < fxCount(10); i++) {
    const push = fxBetween(30, 160);
    addSmoke(x - dx * 6, y - dy * 6, z * fxBetween(0.4, 1), { radius: 2.5, swell: fxBetween(8, 14), life: fxBetween(0.9, 2), color: i % 2 ? '#d5cfc3' : '#a9a398',
      vx: -dx * push + fxJitter(50), vy: -dy * push + fxJitter(50), vz: fxBetween(-20, 20), buoy: 4, alpha: 0.55, drag: 2.8 });
  }
}

// A flare is lofted and falls while it burns. How high it shows, which its sim height ignores.
const flareHeight = c => Math.max(2, c.z + 46 * c.age - 24 * c.age * c.age);

// It sheds sparks, and leaves a thread of white smoke where it has been.
function flareTrail(c) {
  const z = flareHeight(c);
  if (fxRandom() < 0.5) addSpark(c.x, c.y, z, { vx: fxJitter(60), vy: fxJitter(60), vz: fxBetween(-20, 40), life: 0.4, color: '#ffd9a0', width: 1 });
  if (fxRandom() < 0.55 * tune('fx.density')) addSmoke(c.x, c.y, z, { radius: 2, swell: 8, life: fxBetween(2, 3), color: '#e2ddd2',
    vx: fxJitter(8), vy: fxJitter(8), vz: 5, buoy: 5, alpha: 0.42 });
}

function healBurst(x, y) {
  SOUNDS.crate({ x, y });
  addLight(x, y, { radius: 40, life: 0.5, color: '#7dff9c', alpha: 0.45 });
  for (let i = 0; i < 10; i++)
    addParticle({ kind: 'mote', x: x + fxJitter(16), y: y + fxJitter(16), z: 4, vz: fxBetween(40, 110), vx: fxJitter(16), vy: fxJitter(16),
      drag: 1.6, life: fxBetween(0.5, 0.9), color: '#9dffb0', radius: 1.8 });
}

// Exact for any step length, so the same second looks the same at any frame rate.
function moveParticle(p, dt, wind) {
  const k = p.drag, keep = k ? Math.exp(-k * dt) : 1;
  const step = (v, target) => (k ? [target * dt + (v - target) * (1 - keep) / k, target + (v - target) * keep] : [v * dt, v]);
  const [dx, vx] = step(p.vx, wind[0] * p.wind), [dy, vy] = step(p.vy, wind[1] * p.wind);
  const lift = p.buoy - p.gravity, [dz, vz] = k ? step(p.vz, lift / k) : [p.vz * dt + lift * dt * dt / 2, p.vz + lift * dt];
  p.x += dx; p.y += dy; p.z += dz;
  p.vx = vx; p.vy = vy; p.vz = vz;
  if (p.z < 0) { p.z = 0; p.vz *= -0.3; p.vx *= 0.55; p.vy *= 0.55; } // bounce
}

function updateParticles(dt) {
  if (!particles.length) return;
  const wind = airNow().wind.map(v => v * tune('fx.wind'));
  const emitters = [];
  for (const p of particles) {
    let step = dt;
    if (p.delay > 0) {
      p.delay -= dt;
      if (p.delay > 0) continue;
      step = -p.delay;
    }
    p.age += step;
    moveParticle(p, step, wind);
    if (p.kind === 'emitter') emitters.push(p);
  }
  for (const p of emitters) // thinning out as the fire burns down
    for (; p.next < Math.min(p.age, p.life); p.next += p.every) {
      const fade = 1 - p.next / p.life, spread = () => fxJitter(p.radius * 1.3);
      if (fxRandom() < 0.5) addLight(p.x, p.y, { radius: p.radius * 3.2, life: 0.35, alpha: 0.2 * fade });
      if (fxRandom() < 0.7) addSmoke(p.x + spread() / 2, p.y + spread() / 2, p.z + 6, { radius: 2 + p.radius * 0.2, swell: p.radius * (0.6 + 0.8 * fade),
        life: 2.2 + fade * 1.8, color: '#2b2624', vz: 28, buoy: 20, alpha: 0.2 + 0.5 * fade });
      for (let i = 0; i < 4; i++) if (fxRandom() < fade + 0.1) addFire(p.x + spread(), p.y + spread() / 2, 2,
        { radius: p.radius * fxBetween(0.12, 0.28) * (0.5 + fade / 2), swell: 0, life: fxBetween(0.2, 0.6), vz: fxBetween(12, 40), from: 0.16,
          stretch: fxBetween(1.5, 2.8), halo: 0.5 });
    }
  particles = particles.filter(p => p.age < p.life);
}

// ---- Drawing -------------------------------------------------------------------

const PUFF_SHAPES = 6, SPRITE = 64;
const spriteCache = new Map();
let fxPaint = ctx; // air particles may stamp onto a CSS-size layer; scorch stays on the view
let fxLayer = null, fxLayerW = 0, fxLayerH = 0;

const rgba = (hex, a) => `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`;

// A radial fade painted at (x, y): `stops` are [offset, colour, alpha].
function blob(g, x, y, r, stops) {
  const fill = g.createRadialGradient(x, y, 0, x, y, r);
  for (const [at, color, a] of stops) fill.addColorStop(at, rgba(color, a));
  g.fillStyle = fill;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}

// One small picture per shape and colour, painted the first time it is asked for.
//   'glow'    a soft light        'flame'  a tongue, wide below and pointed above
//   0..PUFF_SHAPES-1   lumpy puffs, lit from the upper left
function sprite(shape, color) {
  const key = shape + color;
  let image = spriteCache.get(key);
  if (image) return image;
  image = canvasOf(SPRITE, SPRITE);
  const g = image.getContext('2d'), c = SPRITE / 2;
  if (shape === 'glow') blob(g, c, c, c, [[0, color, 1], [0.25, color, 0.75], [0.55, color, 0.28], [1, color, 0]]);
  else if (String(shape).startsWith('flame')) {
    for (let i = 0; i < 7; i++) { // circles shrinking and leaning as they go up
      const k = i / 6, w = c * 0.62 * (1 - k * 0.82);
      blob(g, c + Math.sin(k * 5 + +shape.slice(5) * 2.1) * c * (0.08 + k * 0.16), c + c * 0.38 - k * c * 1.2, w, [[0, color, 0.95], [0.6, color, 0.7], [1, color, 0]]);
    }
  } else {
    const noise = seededRandom(shape + 1), light = mixHex(color, '#ffffff', 0.28), dark = mixHex(color, '#000000', 0.34);
    const lobe = (hex, dx, dy, r, a) => blob(g, c + dx, c + dy, r, [[0, hex, a], [0.55, hex, a * 0.8], [1, hex, 0]]);
    lobe(color, 0, 0, c * 0.6, 0.85);
    for (let i = 0; i < 11; i++) { // lobes break the outline; their height picks their shade
      const a = noise() * 2 * PI, d = noise() * c * 0.46, dx = Math.cos(a) * d, dy = Math.sin(a) * d;
      lobe(dy + dx * 0.6 < -4 ? light : dy + dx * 0.6 > 6 ? dark : color, dx, dy, c * (0.22 + noise() * 0.24), 0.62);
    }
  }
  spriteCache.set(key, image);
  return image;
}

function stamp(image, x, y, rx, ry = rx) {
  if (rx > 0.2 && ry > 0.2) fxPaint.drawImage(image, x - rx, y - ry, 2 * rx, 2 * ry);
}

// A tongue of light along a barrel, in screen space.
function drawTongue(x, y, angle, length, color) {
  let dx = 0, dy = -1;
  if (angle !== 'up') {
    dx = (Math.cos(angle) - Math.sin(angle)) * ISO;
    dy = (Math.cos(angle) + Math.sin(angle)) * ISO / 2;
    const n = Math.hypot(dx, dy) || 1;
    dx /= n;
    dy /= n;
  }
  const w = length * 0.2;
  fxPaint.fillStyle = color;
  fxPaint.beginPath();
  fxPaint.moveTo(x - dy * w, y + dx * w);
  fxPaint.lineTo(x + dx * length, y + dy * length);
  fxPaint.lineTo(x + dy * w, y - dx * w);
  fxPaint.lineTo(x + (dx * 0.25 + dy) * w * 2.2, y + (dy * 0.25 - dx) * w * 2.2); // side spurs
  fxPaint.lineTo(x, y);
  fxPaint.lineTo(x + (dx * 0.25 - dy) * w * 2.2, y + (dy * 0.25 + dx) * w * 2.2);
  fxPaint.closePath();
  fxPaint.fill();
}

const DRAW_PARTICLE = {
  light(p, x, y, t) {
    const r = p.radius * (0.7 + 0.3 * t);
    fxPaint.globalAlpha = p.alpha * (1 - t) ** 2 * Math.min(1, tune('fx.glow'));
    stamp(sprite('glow', p.color), x, y, r, r / 2);
  },
  ring(p, x, y, t) {
    const r = p.radius + p.swell * (1 - (1 - t) ** 3);
    fxPaint.strokeStyle = p.color;
    for (const [width, alpha] of [[4 + 10 * t, 0.05], [2 + 4 * t, 0.07]]) { // soft-edged: never an outline
      fxPaint.globalAlpha = (1 - t) * alpha;
      fxPaint.lineWidth = width;
      fxPaint.beginPath(); fxPaint.ellipse(x, y, r, r / 2, 0, 0, 2 * PI); fxPaint.stroke();
    }
  },
  flash(p, x, y, t) {
    const glow = tune('fx.glow'), fade = 1 - t * t;
    fxPaint.globalAlpha = Math.min(1, p.alpha * fade * glow);
    stamp(sprite('glow', p.color), x, y, p.radius * 2.1);
    if (p.angle !== null) drawTongue(x, y, p.angle, p.radius * 3.4 * (1 - 0.4 * t), p.color);
    fxPaint.globalAlpha = Math.min(1, fade);
    stamp(sprite('glow', '#ffffff'), x, y, p.radius * 0.8);
  },
  fire(p, x, y, t) {
    const [a, b, k] = fireRamp(p.from + t * (1 - p.from)), fade = t < 0.7 ? 1 : (1 - t) / 0.3;
    const r = radiusOf(p) * 1.25 * (1 + 0.16 * Math.sin(p.age * 38 + p.phase)), tall = r * p.stretch;
    const cy = y - (tall - r) * 0.7, shape = p.stretch > 1 ? 'flame' + Math.floor(p.phase % 3) : p.shape;
    const wide = p.stretch > 1 ? r * (0.7 + (p.phase % 1) * 0.7) : r;
    fxPaint.globalCompositeOperation = 'source-over'; // the body occludes; the halo adds light
    fxPaint.globalAlpha = fade * (1 - k);
    stamp(sprite(shape, a), x, cy, wide, tall);
    fxPaint.globalAlpha = fade * k;
    stamp(sprite(shape, b), x, cy, wide, tall);
    fxPaint.globalCompositeOperation = 'lighter';
    fxPaint.globalAlpha = Math.min(1, fade * (1 - t) * 0.4 * p.halo * tune('fx.glow'));
    stamp(sprite('glow', a), x, cy, r * 1.4, tall * 1.3);
  },
  smoke(p, x, y, t) {
    const r = radiusOf(p) * 1.25;
    fxPaint.globalAlpha = Math.min(1, p.alpha * Math.min(1, p.age / p.fadeIn) * (1 - t) ** p.fade * tune('fx.smoke'));
    stamp(sprite(p.shape, p.color), x, y, r, r * p.flat);
  },
  soot(p, x, y, t) {
    fxPaint.globalAlpha = 0.6 * Math.min(1, p.age / 0.1) * (t < 0.7 ? 1 : (1 - t) / 0.3);
    stamp(sprite(p.shape, '#14100d'), x, y, p.radius * 1.4, p.radius);
  },
  heat(p, x, y, t) {
    const [a, b, k] = fireRamp(0.1 + t * 0.7), r = p.radius * (1 - 0.35 * t);
    fxPaint.globalAlpha = (1 - t) * Math.min(1, tune('fx.glow'));
    stamp(sprite('glow', k < 0.5 ? a : b), x, y, r * 2);
    fxPaint.globalAlpha = (1 - t) ** 2;
    stamp(sprite('glow', '#ffffff'), x, y, r * 0.7);
  },
  spark(p, x, y, t) { // a streak along the last instant of flight
    const [tx, ty] = toScreen(p.x - p.vx * 0.022, p.y - p.vy * 0.022, Math.max(0, p.z - p.vz * 0.022));
    fxPaint.globalAlpha = 1 - t * t;
    fxPaint.strokeStyle = t > 0.65 ? '#ff6a24' : p.color;
    fxPaint.lineWidth = p.radius * (1 - 0.5 * t);
    fxPaint.beginPath(); fxPaint.moveTo(tx, ty); fxPaint.lineTo(x, y); fxPaint.stroke();
  },
  chunk(p, x, y, t) {
    const a = p.age * 14, r = p.radius * 0.85;
    fxPaint.globalAlpha = t < 0.75 ? 0.9 : (1 - t) * 3.6;
    fxPaint.fillStyle = p.color;
    fxPaint.beginPath();
    fxPaint.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    for (const [turn, reach] of [[1.4, 0.7], [2.9, 1.1], [4.6, 0.75]]) fxPaint.lineTo(x + Math.cos(a + turn) * r * reach, y + Math.sin(a + turn) * r * reach);
    fxPaint.fill();
  },
  mote(p, x, y, t) {
    fxPaint.globalAlpha = 1 - t;
    stamp(sprite('glow', p.color), x, y, p.radius * 2.4);
  },
};
const ADDITIVE = { light: true, ring: true, flash: true, spark: true, mote: true, heat: true };

// A ragged patch on the ground: `radius` px wide, squashed into the floor, edge uneven.
function patch(x, y, radius, noise, color, alpha) {
  fxPaint.globalAlpha = alpha;
  fxPaint.fillStyle = color;
  fxPaint.beginPath();
  for (let i = 0; i < 23; i++) {
    const a = i / 23 * 2 * PI, r = radius * (0.7 + noise() * 0.55);
    fxPaint.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r / 2);
  }
  fxPaint.closePath();
  fxPaint.fill();
}

function drawCrater(p, x, y, fade) {
  const noise = seededRandom(Math.abs(Math.round(p.x * 31 + p.y)) + 1), r = p.radius;
  const earth = mixHex(airNow().dust, '#3a2c1c', 0.6);
  fxPaint.fillStyle = earth;
  for (let i = 0; i < 11; i++) { // streaks of what was thrown out
    const a = i * 0.57 + noise() * 0.5, out = r * (1.9 + noise() * noise() * 3), w = 0.07 + noise() * 0.13;
    fxPaint.globalAlpha = (0.35 + noise() * 0.3) * fade;
    fxPaint.beginPath();
    fxPaint.moveTo(x + Math.cos(a - w) * r, y + Math.sin(a - w) * r / 2);
    fxPaint.lineTo(x + Math.cos(a) * out, y + Math.sin(a) * out / 2);
    fxPaint.lineTo(x + Math.cos(a + w) * r, y + Math.sin(a + w) * r / 2);
    fxPaint.fill();
  }
  patch(x, y, r * 1.35, noise, mixHex(airNow().dust, '#ffffff', 0.08), 0.35 * fade); // the lip
  patch(x + 1, y + 1, r, noise, earth, 0.7 * fade);
  fxPaint.globalAlpha = 0.9 * fade;
  stamp(sprite('glow', '#24190e'), x, y + 0.5, r * 0.95, r * 0.48); // the bowl, soft-sided
  for (let i = 0; i < 16; i++) { // clods lying about
    const a = noise() * 2 * PI, d = r * (1.3 + noise() * 1.8), size = 0.6 + noise() * 1.5;
    fxPaint.globalAlpha = 0.6 * fade;
    fxPaint.fillStyle = '#2f2317';
    fxPaint.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d / 2, size * 1.5, size);
  }
}

// Everything that lies on the ground or hugs it, painted before anything stands there.
function drawScorch() {
  fxPaint = ctx;
  for (const p of particles) {
    if (p.delay > 0) continue;
    const t = clamp(p.age / p.life, 0, 1);
    if (p.low) { const [x, y] = toScreen(p.x, p.y, p.z); DRAW_PARTICLE.smoke(p, x, y, t); continue; }
    if (p.kind !== 'scorch' && p.kind !== 'print') continue;
    const fade = clamp((p.life - p.age) / (p.life * 0.3), 0, 1);
    if (p.kind === 'print') { // a sole, broad at the toe, pointing the way it walked
      const cos = Math.cos(p.angle), sin = Math.sin(p.angle);
      const at = (ahead, side) => toScreen(p.x + (cos * ahead - sin * side) * p.radius, p.y + (sin * ahead + cos * side) * p.radius, 0);
      fxPaint.globalAlpha = 0.32 * fade;
      fxPaint.fillStyle = '#1a130c';
      fxPaint.beginPath();
      for (const [ahead, side] of [[-1, -0.45], [0.2, -0.5], [0.5, -0.85], [1.15, -0.75], [0.9, 0], [1.15, 0.75], [0.5, 0.85], [0.2, 0.5], [-1, 0.45]])
        fxPaint.lineTo(...at(ahead, side));
      fxPaint.closePath();
      fxPaint.fill();
      continue;
    }
    const [x, y] = toScreen(p.x, p.y, 0), shape = Math.abs(Math.round(p.x + p.y)) % PUFF_SHAPES;
    if (p.rim) { drawCrater(p, x, y, fade); continue; }
    fxPaint.globalAlpha = p.alpha * fade;
    stamp(sprite(shape, '#14100d'), x, y, p.radius * 1.3, p.radius * 0.72);
  }
  fxPaint.globalAlpha = 1;
}

// Ground light and rings first, then everything standing in the air, oldest first.
function paintAirParticles(keep = () => true) {
  fxPaint.lineCap = 'round';
  const [w, h] = viewSpan();
  for (const floor of [true, false]) {
    for (const p of particles) {
      if ((p.kind === 'light' || p.kind === 'ring' || p.kind === 'soot') !== floor || p.delay > 0 || p.low || p.kind === 'emitter' || p.kind === 'scorch' || p.kind === 'print') continue;
      if (!keep(p.kind)) continue;
      const [x, y] = toScreen(p.x, p.y, p.z);
      if (x < camera.x - 160 || x > camera.x + w + 160 || y < camera.y - 160 || y > camera.y + h + 160) continue;
      fxPaint.globalCompositeOperation = ADDITIVE[p.kind] ? 'lighter' : 'source-over';
      DRAW_PARTICLE[p.kind](p, x, y, clamp(p.age / p.life, 0, 1));
    }
  }
  fxPaint.globalCompositeOperation = 'source-over';
  fxPaint.globalAlpha = 1;
}

function drawParticles() {
  if (pixelRatio > 1 && viewW > 0 && viewH > 0) {
    if (fxLayerW !== viewW || fxLayerH !== viewH) {
      fxLayer = canvasOf(viewW, viewH);
      fxLayerW = viewW;
      fxLayerH = viewH;
    }
    fxPaint = fxLayer.getContext('2d');
    fxPaint.setTransform(1, 0, 0, 1, 0, 0);
    fxPaint.clearRect(0, 0, viewW, viewH);
    fxPaint.setTransform(camera.zoom, 0, 0, camera.zoom, -camera.x * camera.zoom, -camera.y * camera.zoom);
    paintAirParticles(kind => kind !== 'flash' && kind !== 'light' && kind !== 'heat' && kind !== 'mote' && kind !== 'ring');
    fxPaint = ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fxLayer, 0, 0, canvas.width, canvas.height);
    ctx.restore();
    paintAirParticles(kind => kind === 'flash' || kind === 'light' || kind === 'heat' || kind === 'mote' || kind === 'ring');
    return;
  }
  fxPaint = ctx;
  paintAirParticles();
}
