// Unit models, built from lit boxes (see iso.js).
// Inside part() calls, positions and sizes are multiples of the unit's size:
// x forward, y to the left, z up. `kick` values are gun recoil, 1 right after a shot.

// Two-bone IK in a leg's vertical plane: where the knee goes for a given hip and ankle.
function solveKnee(hip, ankle, thigh, shin, reverseKnee) {
  const dx = ankle[0] - hip[0], dz = ankle[2] - hip[2];
  const reach = Math.min(Math.hypot(dx, dz), thigh + shin - 0.01);
  const bend = Math.acos(clamp((thigh * thigh + reach * reach - shin * shin) / (2 * thigh * reach), -1, 1));
  const angle = Math.atan2(dz, dx) + (reverseKnee ? -bend : bend);
  return [hip[0] + Math.cos(angle) * thigh, hip[1], hip[2] + Math.sin(angle) * thigh];
}

// Draws pelvis and the legs still attached, then returns the torso's frame (which turns on
// its own). `look(partId)` is the palette for that part, or null once it is severed.
const BIPED_LEGS = [
  { id: 'legL', x: 0, y: 1, phase: PI },
  { id: 'legR', x: 0, y: -1, phase: 0 },
];
function drawLegs(u, size, rig, look) {
  const blend = u.moveBlend, phase = u.gaitPhase;
  const g = typeof gaitOf === 'function' ? gaitOf(u, rig) : { stride: 0.5, lift: 0.42, crouch: 0.08, bob: 0.06, sway: 0, hop: 0, tuck: 0 };
  const sway = g.sway * Math.sin(phase) * blend * size;
  const hull = frame([u.x - Math.sin(u.heading) * sway, u.y + Math.cos(u.heading) * sway, u.z || 0], u.heading);
  // Crouch while walking and bob twice per stride; a bound adds a hop on the rise.
  const hop = g.hop * Math.max(0, Math.sin(phase * 2)) * blend;
  const hipZ = (rig.hipHeight - g.crouch * blend + Math.cos(phase * 2) * g.bob * blend + hop) * size;
  modelPart = 'torso';
  part(hull, size, [0, 0, hipZ / size], [0.22, rig.stance * 0.95, 0.13], look('torso').frame);

  const legs = rig.legs || BIPED_LEGS;
  for (const leg of legs) {
    modelPart = leg.id;
    const col = look(modelPart);
    if (!col) continue;
    // Legs are half a stride apart. While sin > 0 the foot swings forward in the air;
    // otherwise it is planted and slides back as the body moves over it.
    const yShare = (rig.legs ? 1 : rig.stance) * (leg.y ?? 0);
    const legPhase = phase + (leg.phase || 0);
    const drag = typeof gaitDrag === 'function' ? gaitDrag(u, leg.id) : 1;
    const footX = ((leg.x || 0) - Math.cos(legPhase) * g.stride * blend * drag) * size;
    const swing = Math.max(0, Math.sin(legPhase)) * g.lift * blend * drag;
    const lift = (g.tuck ? 0.55 : swing) * size;
    const y = yShare * size, w = rig.limbWidth * size;
    const hip = [(leg.x || 0) * size, y, hipZ], ankle = [footX, y, lift + size * 0.14];
    const knee = solveKnee(hip, ankle, rig.thigh * size, rig.shin * size, rig.reverseKnee);

    limb(hull, hip, knee, w, w * 1.1, col.armor);                              // thigh
    limb(hull, knee, ankle, w * 0.8, w * 0.9, col.frame);                      // shin
    part(hull, 1, knee, [w * 1.05, w * 1.15, w * 1.05], col.panel);            // knee cap
    part(hull, 1, [footX + size * 0.12, y, lift + size * 0.06], [size * 0.3, w * 1.6, size * 0.06], col.gun); // foot
    if (rig.reverseKnee) part(hull, 1, [footX - size * 0.2, y, lift + size * 0.05], [size * 0.08, w, size * 0.05], col.gun); // heel claw
  }

  // Big guns kick the torso back a little.
  const kick = Math.max(...u.recoil) * 0.05 * size;
  return frame([u.x - Math.cos(u.torso) * kick, u.y - Math.sin(u.torso) * kick, hipZ + (u.z || 0)], u.torso);
}

// Mechs are drawn part by part, keyed by BODIES part ids (legs come from drawLegs), so a
// severed part can vanish and a destroyed one show charred. Each part draws in the torso
// frame t: (t, size, palette, kick) with kick = [left gun, right gun] recoil.
// `pair` builds armL (+y, left gun) and armR (−y, right gun) from one function of the side.
const pair = draw => ({
  armL: (t, s, col, kick) => draw(t, s, col, 1, kick[0]),
  armR: (t, s, col, kick) => draw(t, s, col, -1, kick[1]),
});

const MECH_MODELS = {
  // Light scout: wedge body with a canopy, two side machine guns, an antenna.
  hare: {
    torso(t, s, col) {
      part(t, s, [0.02, 0, 0.34], [0.44, 0.36, 0.26], col.armor);
      part(t, s, [0.44, 0, 0.36], [0.18, 0.26, 0.17], col.panel, -0.25);   // nose
      part(t, s, [0.58, 0, 0.44], [0.08, 0.17, 0.06], col.glass, -0.25);   // canopy
      part(t, s, [-0.4, 0, 0.42], [0.14, 0.27, 0.2], col.frame);           // backpack
      part(t, s, [-0.46, 0.18, 0.86], [0.02, 0.02, 0.3], col.gun);         // antenna
      part(t, s, [0.05, 0, 0.61], [0.3, 0.07, 0.01], col.stripe);
    },
    ...pair((t, s, col, side) => {
      part(t, s, [0.2, side * 0.5, 0.3], [0.22, 0.1, 0.1], col.frame);              // gun pod
    }),
  },

  // Enemy light mech: boxy body, tail fins, one chin cannon.
  raider: {
    torso(t, s, col, kick) {
      part(t, s, [0, 0, 0.38], [0.4, 0.34, 0.28], col.armor);
      part(t, s, [0.32, 0, 0.5], [0.12, 0.27, 0.12], col.panel);
      part(t, s, [0.44, 0, 0.54], [0.02, 0.18, 0.05], col.glass);
      part(t, s, [-0.35, 0.22, 0.7], [0.18, 0.03, 0.14], col.frame);   // fins
      part(t, s, [-0.35, -0.22, 0.7], [0.18, 0.03, 0.14], col.frame);
      part(t, s, [0.2, 0, 0.12], [0.2, 0.12, 0.1], col.frame);
    },
  },

  // Assault: wide chest, shoulder armour, an autocannon on each arm.
  bulwark: {
    torso(t, s, col) {
      part(t, s, [0, 0, 0.44], [0.42, 0.5, 0.38], col.armor);
      part(t, s, [0.37, 0, 0.42], [0.08, 0.38, 0.28], col.panel);    // chest plate
      part(t, s, [0.46, 0, 0.6], [0.02, 0.26, 0.05], col.glass);     // visor slit
      for (const side of [-1, 1]) part(t, s, [-0.46, side * 0.24, 0.76], [0.08, 0.08, 0.18], col.frame); // exhaust stacks
    },
    ...pair((t, s, col, side, k) => {
      part(t, s, [0, side * 0.68, 0.68], [0.32, 0.2, 0.18], col.panel);       // shoulder
      part(t, s, [0, side * 0.68, 0.87], [0.32, 0.05, 0.01], col.stripe);
      part(t, s, [0.05, side * 0.74, 0.38], [0.14, 0.14, 0.22], col.frame);   // upper arm
    }),
  },

  // Sniper: slim body, a long rail rifle on the left shoulder with glowing coils.
  lancer: {
    torso(t, s, col) {
      part(t, s, [0, 0, 0.4], [0.36, 0.36, 0.32], col.armor);
      part(t, s, [0.22, 0, 0.8], [0.16, 0.14, 0.1], col.panel);      // head
      part(t, s, [0.39, 0, 0.8], [0.02, 0.12, 0.04], col.glass);     // visor
      part(t, s, [-0.38, 0, 0.5], [0.12, 0.26, 0.25], col.frame);    // capacitor pack
      part(t, s, [-0.51, 0, 0.5], [0.01, 0.18, 0.04], col.glass);
    },
    armL(t, s, col) {
      part(t, s, [0, 0.5, 0.55], [0.2, 0.12, 0.12], col.frame);      // rifle mount
    },
    armR(t, s, col) {
      part(t, s, [0.1, -0.48, 0.3], [0.15, 0.1, 0.2], col.panel);
    },
  },

  // Artillery: squat body, a four-tube launcher box on each shoulder.
  mortar: {
    torso(t, s, col) {
      part(t, s, [0, 0, 0.34], [0.45, 0.42, 0.27], col.armor);
      part(t, s, [0.42, 0, 0.4], [0.08, 0.26, 0.13], col.panel);
      part(t, s, [0.51, 0, 0.45], [0.02, 0.18, 0.05], col.glass);
    },
    ...pair((t, s, col, side) => {
      part(t, s, [-0.05, side * 0.56, 0.78], [0.18, 0.16, 0.12], col.frame); // shoulder mount
    }),
  },
};
MECH_MODELS.brute = MECH_MODELS.bulwark; // enemy heavy: same frame, enemy colours

// Wrecked parts lose their paint.
const CHARRED = { armor: '#2e2925', panel: '#3b3531', frame: '#1f1c1a', gun: '#1b1918', glass: '#3a2c26', stripe: '#463828' };

function drawGun(t, s, col, kind, side, y, z, k) {
  if (kind === 'laser') {
    const kick = k * 0.25;
    part(t, s, [0.4 - kick, y, z], [0.45, 0.09, 0.09], col.gun);
    part(t, s, [1.25 - kick, y, z], [0.45, 0.035, 0.035], col.gun);
    part(t, s, [0.3 - kick, y, z + 0.15], [0.16, 0.04, 0.04], col.frame);
    for (let i = 0; i < 3; i++) part(t, s, [0.95 + i * 0.25 - kick, y, z], [0.03, 0.065, 0.065], col.stripe);
  } else if (kind === 'cannon') {
    part(t, s, [0.35 - k * 0.18, y, z], [0.34, 0.13, 0.13], col.gun);
    part(t, s, [0.84 - k * 0.3, y, z], [0.24, 0.05, 0.05], col.gun);
    part(t, s, [1.1 - k * 0.3, y, z], [0.05, 0.08, 0.08], col.frame);
  } else if (kind === 'mortar') {
    const zz = z - k * 0.1;
    part(t, s, [-0.05, y, zz], [0.32, 0.22, 0.2], col.panel);
    part(t, s, [-0.05, y, zz - 0.21], [0.32, 0.22, 0.01], col.stripe);
    for (const dx of [-1, 1]) for (const dy of [-1, 1])
      part(t, s, [-0.05 + dx * 0.14, y + dy * 0.1, zz + 0.21], [0.05, 0.04, 0.015], '#111214');
  } else {
    part(t, s, [0.58 - k * 0.18, y, z], [0.2, 0.04, 0.04], col.gun);
  }
}

const GUN_POSE = {
  hare: { armL: [1, 0.5, 0.3], armR: [-1, -0.5, 0.3] },
  bulwark: { armL: [1, 0.76, 0.2], armR: [-1, -0.76, 0.2] },
  brute: { armL: [1, 0.76, 0.2], armR: [-1, -0.76, 0.2] },
  lancer: { armL: [1, 0.5, 0.55], armR: [-1, -0.48, 0.3] },
  mortar: { armL: [1, 0.56, 0.78], armR: [-1, -0.56, 0.78] },
  raider: { torso: [1, 0, 0.12] },
};

function drawFittedGuns(u, t, s, col) {
  const pose = GUN_POSE[u.type] || {};
  for (const [part, [side, y, z]] of Object.entries(pose)) {
    const state = u.body?.parts[part]?.state ?? 'ok';
    if (state === 'severed') continue;
    const kind = gunKindOf(u, part);
    if (!kind) continue;
    const k = u.recoil[side > 0 ? 0 : 1] || 0;
    modelPart = part;
    const gunCol = state === 'ok' ? col : CHARRED;
    drawGun(t, s, typeof wearPalette === 'function' ? wearPalette(u, part, gunCol) : gunCol, kind, side, y, z, k);
  }
}

function drawMech(u, s, rig, col) {
  const look = id => {
    const state = u.body?.parts[id]?.state ?? 'ok';
    if (state === 'severed') return null;
    const base = state === 'ok' ? col : CHARRED;
    return typeof wearPalette === 'function' ? wearPalette(u, id, base) : base;
  };
  const t = drawLegs(u, s, rig, look);
  for (const [id, draw] of Object.entries(MECH_MODELS[u.type])) {
    const palette = look(id);
    if (!palette) continue;
    modelPart = id;
    draw(t, s, palette, u.recoil);
  }
  drawFittedGuns(u, t, s, col);
}

// A torn-off part lying where it fell (or tumbling, until it settles). Arms and torsos reuse
// their model, shifted so the part's centre sits at the debris; a leg lies straight.
function drawDebris(d) {
  const s = UNIT_TYPES[d.type].size, rig = RIGS[d.type], def = BODIES[d.type].parts[d.part];
  const col = TEAM_COLORS[d.team], lift = d.z + s * 0.15;
  if (def.onHull) {
    const f = frame([d.x, d.y, lift], d.yaw), len = (rig.thigh + rig.shin) * s / 2, w = rig.limbWidth * s;
    limb(f, [-len, 0, 0], [0, 0, 0], w, w * 1.1, col.armor);
    limb(f, [0, 0, 0], [len, 0, 0], w * 0.8, w * 0.9, col.frame);
    part(f, 1, [len + s * 0.1, 0, 0], [s * 0.1, w * 1.6, s * 0.25], col.gun); // foot, on its side
  } else {
    const centre = vScale([def.at[0], def.at[1], def.at[2] - rig.torsoHeight], s);
    const f = frame([0, 0, 0], d.yaw), [cx, cy] = rotateInFrame(f, centre);
    const t = frame([d.x - cx, d.y - cy, lift - centre[2]], d.yaw);
    MECH_MODELS[d.type][d.part](t, s, col, [0, 0]);
    const pose = GUN_POSE[d.type]?.[d.part];
    if (pose) drawGun(t, s, col, UNIT_TYPES[d.type].weapon, pose[0], pose[1], pose[2], 0);
  }
  drawBoxes();
}

// The shared body of the missile launchers; returns the turret frame.
function launcherHull(u, s, rig, col, kick) {
  const hull = frame([u.x, u.y, 0], u.heading), t = frame([u.x, u.y, rig.torsoHeight * s], u.torso);
  for (const side of [-1, 1]) part(hull, s, [0, side * 0.72, 0.22], [0.95, 0.22, 0.22], '#2a2826');
  part(hull, s, [0, 0, 0.45], [0.8, 0.52, 0.16], col.armor);
  part(hull, s, [0.78, 0, 0.4], [0.1, 0.48, 0.1], col.panel);
  part(t, s, [0, 0, 0.08], [0.35, 0.35, 0.1], col.frame);
  for (const y of [-0.3, 0.3]) {
    part(t, s, [0.05, y, 0.36], [0.6, 0.22, 0.17], col.armor);
    part(t, s, [0.68, y, 0.36], [0.03, 0.18, 0.13], '#1b1a19'); // tube mouths
  }
  part(t, s, [0.75 - kick[0] * 0.2, -0.3, 0.1], [0.3, 0.04, 0.04], col.gun);
  return t;
}

// Mech entries are tables of parts (see MECH_MODELS); everything else is one function.
const MODELS = {
  ...MECH_MODELS,

  tank(u, s, rig, col, kick) {
    const hull = frame([u.x, u.y, 0], u.heading), t = frame([u.x, u.y, rig.torsoHeight * s], u.torso);
    for (const side of [-1, 1]) {
      part(hull, s, [0, side * 0.75, 0.22], [1, 0.25, 0.22], '#2a2826');                           // track
      for (let i = -3; i <= 3; i++) part(hull, s, [i * 0.28, side * 0.75, 0.45], [0.04, 0.26, 0.01], '#1b1a19'); // tread plates
    }
    part(hull, s, [-0.05, 0, 0.45], [0.82, 0.55, 0.18], col.armor);
    part(hull, s, [0.82, 0, 0.38], [0.12, 0.5, 0.12], col.panel);   // glacis
    part(hull, s, [-0.75, 0, 0.66], [0.08, 0.4, 0.04], col.frame);  // engine deck
    part(t, s, [-0.05, 0, 0.18], [0.45, 0.42, 0.2], col.armor);
    part(t, s, [0.15, 0, 0.4], [0.2, 0.2, 0.04], col.panel);        // hatch
    part(t, s, [-0.25, 0.25, 0.48], [0.02, 0.02, 0.2], col.gun);    // radio whip
    part(t, s, [0.85 - kick[0] * 0.25, 0, 0.2], [0.45, 0.07, 0.07], col.gun);
    part(t, s, [1.3 - kick[0] * 0.25, 0, 0.2], [0.06, 0.09, 0.09], col.frame);
  },

  // Missile launchers: a tracked hull under a tube rack; the radar one carries a dish.
  viper(u, s, rig, col, kick) { launcherHull(u, s, rig, col, kick); },
  hawk(u, s, rig, col, kick) {
    const t = launcherHull(u, s, rig, col, kick);
    part(t, s, [-0.45, 0, 0.55], [0.03, 0.03, 0.35], col.frame);
    part(t, s, [-0.4, 0, 0.92], [0.05, 0.38, 0.2], col.panel);
  },

  // Jammer truck: six wheels, a cab, and a mast hung with antenna panels.
  jammer(u, s, rig, col) {
    const hull = frame([u.x, u.y, 0], u.heading), mast = frame([u.x, u.y, rig.torsoHeight * s], missionTime * 2);
    for (const side of [-1, 1]) for (const x of [-0.7, 0, 0.7]) part(hull, s, [x, side * 0.62, 0.22], [0.24, 0.14, 0.22], '#211f1d');
    part(hull, s, [0, 0, 0.55], [1.05, 0.55, 0.14], col.armor);
    part(hull, s, [0.72, 0, 0.92], [0.3, 0.52, 0.25], col.armor);
    part(hull, s, [1.02, 0, 0.98], [0.02, 0.42, 0.12], col.glass);
    part(hull, s, [-0.35, 0, 0.85], [0.55, 0.5, 0.2], '#5b564c');
    part(hull, s, [-0.35, 0, 1.6], [0.05, 0.05, 0.6], col.frame);
    for (const z of [1.55, 2.05]) part(mast, s, [0, 0, z], [0.04, 0.55, 0.18], col.panel);
    part(mast, s, [0, 0, 2.35], [0.06, 0.06, 0.06], col.stripe);
  },

  // Drone nest: a pad with hangar boxes and a parked quadcopter.
  nest(u, s, rig, col) {
    const base = frame([u.x, u.y, 0], 0);
    part(base, s, [0, 0, 0.08], [1, 1, 0.08], '#4a453f');
    for (const y of [-0.55, 0.55]) {
      part(base, s, [-0.55, y, 0.45], [0.35, 0.35, 0.3], col.armor);
      part(base, s, [-0.19, y, 0.42], [0.02, 0.25, 0.2], '#22201e'); // hangar mouth
    }
    part(base, s, [-0.55, 0, 0.85], [0.04, 0.04, 0.35], col.frame);
    part(base, s, [0.45, 0, 0.17], [0.55, 0.55, 0.01], col.stripe);
    for (const yaw of [PI / 4, -PI / 4]) part(frame([u.x + 0.45 * s, u.y, 0], yaw), s, [0, 0, 0.26], [0.42, 0.05, 0.03], col.gun);
    part(base, s, [0.45, 0, 0.3], [0.13, 0.13, 0.08], col.panel);
  },

  turret(u, s, rig, col, kick) {
    const base = frame([u.x, u.y, 0], 0), base45 = frame([u.x, u.y, 0], PI / 4), t = frame([u.x, u.y, rig.torsoHeight * s], u.torso);
    part(base, s, [0, 0, 0.3], [0.82, 0.82, 0.3], '#5d584f');      // two squares make an octagon
    part(base45, s, [0, 0, 0.3], [0.82, 0.82, 0.3], '#5d584f');
    part(base, s, [0, 0, 0.61], [0.55, 0.55, 0.01], col.stripe);
    part(t, s, [-0.05, 0, 0.25], [0.45, 0.45, 0.25], col.armor);
    part(t, s, [0.2, 0, 0.52], [0.15, 0.25, 0.03], col.glass);     // sensor strip
    [0.2, -0.2].forEach((y, i) => part(t, s, [0.78 - kick[i] * 0.25, y, 0.25], [0.42, 0.05, 0.05], col.gun));
  },

  bunker(u, s, rig, col, kick) {
    const base = frame([u.x, u.y, 0], 0), t = frame([u.x, u.y, rig.torsoHeight * s], u.torso);
    part(base, s, [0, 0, 0.35], [1, 1, 0.35], '#5f584e');
    part(base, s, [0, 0, 0.84], [0.62, 0.62, 0.15], '#4a453f');
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])      // warning stripes on each wall
      part(base, s, [dx * 0.85, dy * 0.85, 0.72], [dx ? 0.06 : 0.7, dy ? 0.06 : 0.7, 0.02], col.stripe);
    part(base, s, [0.6, -0.6, 1.4], [0.03, 0.03, 0.6], '#9a9a96');  // radio mast
    part(t, s, [0, 0, 0.12], [0.3, 0.3, 0.12], col.gun);
    part(t, s, [0.62 - kick[0] * 0.2, 0, 0.12], [0.35, 0.08, 0.08], col.gun);
  },
};

Object.assign(MODELS, {
  // Lattice radio mast with a dish and a blinking tip (drawn in drawUnit).
  relay(u, s, rig, col) {
    const base = frame([u.x, u.y, 0], 0), turned = frame([u.x, u.y, 0], PI / 4);
    part(base, s, [0, 0, 0.15], [0.7, 0.7, 0.15], '#4a453f');
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
      part(base, s, [dx * 0.3, dy * 0.3, 1.5], [0.05, 0.05, 1.35], col.frame);  // legs
    for (const z of [0.8, 1.6, 2.4]) part(turned, s, [0, 0, z], [0.45, 0.04, 0.03], col.gun); // cross braces
    part(base, s, [0, 0, 2.9], [0.2, 0.2, 0.06], col.armor);
    part(frame([u.x, u.y, 0], missionTime * 0.6), s, [0.35, 0, 3.1], [0.06, 0.4, 0.3], col.panel, 0.3); // turning dish
  },

  // Fuel depot: a vertical tank beside stacked supply crates.
  depot(u, s, rig, col) {
    const base = frame([u.x, u.y, 0], 0), tankAt = [u.x - 0.35 * s, u.y, 0];
    part(base, s, [0, 0, 0.06], [1, 0.8, 0.06], '#4a453f');
    for (const yaw of [0, PI / 4]) part(frame(tankAt, yaw), s, [0, 0, 0.6], [0.38, 0.38, 0.55], '#b9452f');
    part(base, s, [-0.35, 0, 0.75], [0.4, 0.4, 0.06], col.stripe);             // hazard band
    part(base, s, [0.45, -0.35, 0.3], [0.25, 0.25, 0.24], '#7d6a4d');
    part(base, s, [0.45, 0.25, 0.3], [0.25, 0.25, 0.24], '#8a7656');
    part(base, s, [0.45, -0.05, 0.8], [0.25, 0.25, 0.24], '#7d6a4d');
  },

  // Fuel barrel: an octagonal drum with yellow bands.
  barrel(u, s, rig, col) {
    for (const f of [frame([u.x, u.y, 0], 0), frame([u.x, u.y, 0], PI / 4)]) {
      part(f, s, [0, 0, 0.75], [0.55, 0.55, 0.75], col.armor);
      part(f, s, [0, 0, 0.45], [0.57, 0.57, 0.08], col.stripe);
      part(f, s, [0, 0, 1.1], [0.57, 0.57, 0.08], col.stripe);
    }
  },
});

function drawUnit(u) {
  const size = UNIT_TYPES[u.type].size;
  drawOnGround(u.x, u.y, u.z || 0, () => {
    ctx.fillStyle = '#00000045';
    ctx.beginPath(); ctx.ellipse(5, 5, size * 1.15, size, 0, 0, 7); ctx.fill();
  });
  let look = u.team === PLAYER && typeof heraldryColors === 'function' ? heraldryColors(u) : TEAM_COLORS[u.team];
  if (typeof noteSkinUnit === 'function') noteSkinUnit(u);
  if (MECH_MODELS[u.type]) drawMech(u, size, RIGS[u.type], look);
  else {
    if (typeof wearPalette === 'function') look = wearPalette(u, 'hull', look);
    modelPart = 'hull';
    MODELS[u.type](u, size, RIGS[u.type], look, u.recoil);
  }
  drawBoxes(1 + u.hitFlash * 6 * tune('fx.hitFlash'));
  if (typeof noteSkinUnit === 'function') noteSkinUnit(null);

  // Blinking lamps on the bunker's and relay's masts.
  const lamp = u.type === 'bunker' ? [0.6, -0.6, 2] : u.type === 'relay' ? [0, 0, 3.05] : null;
  if (lamp) {
    const [x, y] = toScreen(u.x + lamp[0] * size, u.y + lamp[1] * size, lamp[2] * size);
    ctx.fillStyle = Math.sin(missionTime * 5 + u.id) > 0 ? '#ff4a3a' : '#5a1a14';
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill();
  }
}

// Height of a unit's top, and the world position of muzzle i.
const unitTop = u => RIGS[u.type].topHeight * UNIT_TYPES[u.type].size;
function muzzlePosition(u, i) {
  const size = UNIT_TYPES[u.type].size, rig = RIGS[u.type];
  const torso = frame([u.x, u.y, rig.torsoHeight * size], u.torso);
  return frameToWorld(torso, vScale(rig.muzzles[i % rig.muzzles.length], size));
}
