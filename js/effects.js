// Particle effects: muzzle flashes, smoke, sparks, explosions, dust. Each also plays its sound.
//
// A particle lives in world space: x, y on the ground, z height, velocities in px/s.
//   life / maxLife  seconds left / at birth (sets fade)
//   gravity         pulls vz down; particles bounce once they hit the ground
//   grow            radius change per second (smoke grows, flames shrink)
//   smoke           drifts slowly and is drawn half transparent
//   additive        drawn with additive blending, so it glows
//   flash           'forward' (cone along `angle`) or 'up' (mortar launch)

let particles = [];

function addParticle(p) {
  particles.push({ z: 0, vx: 0, vy: 0, vz: 0, gravity: 0, grow: 0, ...p, maxLife: p.maxLife ?? p.life });
}

function muzzleEffects(u, stats, [x, y, z]) {
  const cos = Math.cos(u.torso), sin = Math.sin(u.torso), weapon = stats.weapon;
  const heavy = weapon === 'cannon' || weapon === 'mortar';
  if (isVisibleToPlayer(u)) SOUNDS[weapon](u); // hidden shooters stay silent; their hits don't
  const flashColor = weapon === 'laser' ? (u.team === PLAYER ? '#c8fbff' : '#ff8a7a') : '#fff1b8';
  addParticle({
    x, y, z, life: 0.08, color: flashColor, additive: true,
    radius: heavy ? 9 : weapon === 'laser' ? 7 : 5,
    flash: weapon === 'mortar' ? 'up' : 'forward', angle: u.torso,
  });
  if (heavy) { // muzzle smoke
    for (let i = 0; i < (weapon === 'mortar' ? 5 : 2); i++) {
      addParticle({
        x: x + cos * 4, y: y + sin * 4, z,
        vx: cos * 20 + jitter(15), vy: sin * 20 + jitter(15),
        vz: weapon === 'mortar' ? 40 + random() * 40 : 10 + random() * 10,
        life: 0.9 + random() * 0.5, maxLife: 1.4, color: '#8d8a84', radius: 2.5 + random() * 2, grow: 9, smoke: true,
      });
    }
  } else if (weapon === 'mg') { // spent casing, ejected sideways
    addParticle({
      x: x - cos * 6, y: y - sin * 6, z,
      vx: -sin * 50 + jitter(20), vy: cos * 50 + jitter(20), vz: 70 + random() * 40, gravity: 500,
      life: 0.5, color: '#e8c35a', radius: 1.1,
    });
  }
}

function explosion(x, y, size, z = size * 0.8) {
  SOUNDS.explosion({ x, y }, size);
  addParticle({ x, y, z, life: 0.18, color: '#fff4d0', radius: size * 2.2, additive: true }); // flash
  for (let i = 0; i < 10 + size; i++) { // fireball
    const a = random() * 7, v = 20 + random() * size * 5, life = 0.25 + random() * 0.45;
    addParticle({
      x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 20 + random() * 60, life,
      color: ['#ffe08a', '#ff9a3d', '#ff5a1f'][i % 3], radius: 2 + random() * size * 0.3, grow: -size * 0.3, additive: true,
    });
  }
  for (let i = 0; i < 4 + size / 3; i++) { // smoke
    const a = random() * 7, v = 10 + random() * size * 2;
    addParticle({
      x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 15 + random() * 25,
      life: 1.4 + random(), maxLife: 2.4, color: '#3d3935', radius: 3 + random() * size * 0.3, grow: size * 0.6, smoke: true,
    });
  }
  for (let i = 0; i < size / 2; i++) { // debris
    const a = random() * 7, v = 40 + random() * size * 6;
    addParticle({
      x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 80 + random() * 160, gravity: 420,
      life: 1.2, color: '#2a2725', radius: 1.5 + random() * 1.5,
    });
  }
}

function sparks(x, y, z = 10, count = 5, color = '#ffd27a') {
  SOUNDS.impact({ x, y });
  for (let i = 0; i < count; i++) {
    const a = random() * 7;
    addParticle({ x, y, z, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, vz: random() * 90, gravity: 300, life: 0.25, color, radius: 1.5, additive: true });
  }
}

// A puff under the foot that just planted.
function footDust(u, stats) {
  SOUNDS.footstep(u, stats.size);
  const side = Math.floor(u.gaitPhase / PI) % 2 ? 1 : -1;
  const x = u.x - Math.sin(u.heading) * side * stats.size * 0.5;
  const y = u.y + Math.cos(u.heading) * side * stats.size * 0.5;
  for (let i = 0; i < 3 + stats.size / 5; i++)
    addParticle({ x, y, z: 1, vz: 8, vx: jitter(30), vy: jitter(30), life: 0.5, color: '#cdb48c', radius: 1.5 + random() * stats.size * 0.15 });
}

function healBurst(x, y) {
  SOUNDS.crate({ x, y });
  for (let i = 0; i < 8; i++)
    addParticle({ x, y, z: 6, vz: 60 + random() * 60, vx: jitter(40), vy: jitter(40), life: 0.6, color: '#9dffb0', radius: 2 });
}

function updateParticles(dt) {
  for (const p of particles) {
    p.vz -= p.gravity * dt;
    p.z += p.vz * dt;
    if (p.z < 0) { p.z = 0; p.vz *= -0.3; p.vx *= 0.6; p.vy *= 0.6; } // bounce
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    // ponytail: per-frame drag, not frame-rate independent; fine at 60 fps
    const drag = p.smoke ? 0.97 : 0.92;
    p.vx *= drag;
    p.vy *= drag;
    if (p.smoke) p.vz *= 0.97;
    p.radius += p.grow * dt;
    p.life -= dt;
  }
  particles = particles.filter(p => p.life > 0);
}
