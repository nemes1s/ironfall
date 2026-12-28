// Cosmetic mech gaits. Style comes from the rig; overlays from what the mech is doing.
// Sim still owns gaitPhase, speed and footsteps. Nothing here feeds back into a battle.

const GAITS = {
  bound:  { stride: 0.64, lift: 0.64, crouch: 0.05, bob: 0.12, sway: 0.025, hop: 0.09 },
  plod:   { stride: 0.34, lift: 0.24, crouch: 0.14, bob: 0.035, sway: 0.11, hop: 0 },
  stalk:  { stride: 0.56, lift: 0.32, crouch: 0.025, bob: 0.02, sway: 0.012, hop: 0 },
  waddle: { stride: 0.36, lift: 0.26, crouch: 0.13, bob: 0.045, sway: 0.14, hop: 0 },
  trot:   { stride: 0.46, lift: 0.40, crouch: 0.07, bob: 0.05, sway: 0.03, hop: 0 },
  tripod: { stride: 0.38, lift: 0.24, crouch: 0.12, bob: 0.03, sway: 0.02, hop: 0 },
};

const ROLE_GAIT = { Scout: 'bound', Assault: 'plod', Sniper: 'stalk', Artillery: 'waddle' };

function gaitStyle(u, rig = RIGS[u.type]) {
  if (rig?.gait && GAITS[rig.gait]) return rig.gait;
  const morph = BODIES[u.type]?.morph;
  if (morph === 'quad') return 'trot';
  if (morph === 'hex') return 'tripod';
  return ROLE_GAIT[UNIT_TYPES[u.type]?.role] || 'stalk';
}

function gaitContexts(u) {
  const contexts = [];
  if (u.jump || (u.z || 0) > 1) contexts.push('jump');
  if (u.silent) contexts.push('sneak');
  if (u.body && typeof mobility === 'function') {
    const m = mobility(u);
    if (m > 0 && m < 1) contexts.push('limp');
  }
  if ((u.targetId ?? -1) >= 0 || (u.aimId ?? -1) >= 0) contexts.push('combat');
  if (typeof terrain !== 'undefined' && terrain && Number.isFinite(u.x) && Number.isFinite(u.y)
      && terrain[tileIndexOf(u)] === TERRAIN.SCRUB) contexts.push('scrub');
  if ((u.moveBlend ?? 0) < 0.15 && !contexts.includes('jump')) contexts.push('idle');
  else if (!contexts.includes('combat') && !contexts.includes('sneak') && !contexts.includes('jump')) contexts.push('march');
  return contexts;
}

function gaitOf(u, rig = RIGS[u.type]) {
  const style = gaitStyle(u, rig), base = GAITS[style], contexts = gaitContexts(u);
  let { stride, lift, crouch, bob, sway, hop } = base;
  if (contexts.includes('combat')) { stride *= 0.7; lift *= 0.82; crouch += 0.06; bob *= 0.7; }
  if (contexts.includes('sneak')) { stride *= 0.68; lift *= 0.65; crouch += 0.12; bob *= 0.45; sway *= 0.6; hop = 0; }
  if (contexts.includes('limp')) { stride *= 0.62; lift *= 0.7; crouch += 0.05; bob *= 1.45; sway *= 1.4; hop *= 0.3; }
  if (contexts.includes('scrub')) lift *= 1.4;
  const tuck = contexts.includes('jump') ? 1 : 0;
  if (tuck) { stride *= 0.25; crouch += 0.08; bob = 0; sway = 0; hop = 0; lift = 0.55; }
  return { style, contexts, stride, lift, crouch, bob, sway, hop, tuck };
}

// A dead actuator or a wrecked leg shortens that side's swing and keeps the foot low.
function gaitDrag(u, legId) {
  if (!u.body?.parts[legId] || u.body.parts[legId].state !== 'ok') return 0.35;
  if (typeof modulesWith !== 'function') return 1;
  const act = modulesWith(u, 'actuator').find(id => moduleOf(u, id).part === legId);
  return !act || isWorking(u, act) ? 1 : 0.4;
}
