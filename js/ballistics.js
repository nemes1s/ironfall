// Shot flight: what a round meets along the segment it covers in one tick.

// Where along a → b (as 0..1) the segment enters a vertical cylinder at (cx, cy) of
// radius r reaching from the ground to `top`, or -1 if it misses. Points are [x, y, z].
function cylinderEntry(a, b, cx, cy, r, top) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const fx = a[0] - cx, fy = a[1] - cy;
  let lo = 0, hi = 1;
  const qa = dx * dx + dy * dy, qb = 2 * (fx * dx + fy * dy), qc = fx * fx + fy * fy - r * r;
  if (qa < 1e-9) { if (qc > 0) return -1; }
  else {
    const disc = qb * qb - 4 * qa * qc;
    if (disc < 0) return -1;
    const s = Math.sqrt(disc);
    lo = Math.max(lo, (-qb - s) / (2 * qa));
    hi = Math.min(hi, (-qb + s) / (2 * qa));
  }
  if (Math.abs(dz) < 1e-9) { if (a[2] < 0 || a[2] > top) return -1; }
  else {
    const t0 = (0 - a[2]) / dz, t1 = (top - a[2]) / dz;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  return lo <= hi ? lo : -1;
}

// The first of `candidates` the segment a → b enters: { unit, t } or null.
// `reach(u)` is the cylinder radius for each unit.
function sweepSegment(a, b, candidates, reach) {
  let best = null;
  for (const u of candidates) {
    if (u.hp <= 0) continue;
    const t = cylinderEntry(a, b, u.x, u.y, reach(u), unitTop(u));
    if (t >= 0 && (!best || t < best.t)) best = { unit: u, t };
  }
  return best;
}

const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Where along a → b a rock (or the map edge) stops a round below the rock tops, or -1.
// ponytail: samples every 8 px, fine for 32 px tiles; DDA if rounds get faster.
function rockEntry(a, b) {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8));
  for (let i = 1; i <= n; i++) {
    const p = lerp3(a, b, i / n);
    if (solidAt(p[0], p[1]) && p[2] < ROCK_HEIGHT) return i / n;
  }
  return -1;
}

// Where gunners aim: a mech's torso, the middle of anything else.
const chestHeight = u => BODIES[u.type] ? BODIES[u.type].parts.torso.at[2] * statsOf(u).size : unitTop(u) * 0.55;

// Where gun `i`'s rounds start: its muzzle, or the unit's centre line if the barrel pokes into rock.
function gunPoint(u, i) {
  const m = muzzlePosition(u, i);
  return solidAt(m[0], m[1]) ? [u.x, u.y, m[2]] : m;
}

// Whether `u`, turned to face `target`, has a working gun whose line clears the rocks.
// Lobbed shells always do; with no working gun there is nothing to walk into range for.
function hasShot(u, target) {
  if (statsOf(u).splash) return true;
  const aimed = { ...u, torso: Math.atan2(target.y - u.y, target.x - u.x) }, at = [target.x, target.y, chestHeight(target)];
  const muzzles = u.body
    ? modulesWith(u, 'weapon').filter(id => isWorking(u, id)).map(id => moduleOf(u, id).muzzle)
    : RIGS[u.type].muzzles.map((_, i) => i);
  return !muzzles.length || muzzles.some(i => rockEntry(gunPoint(aimed, i), at) < 0);
}

// What a round meets first on a → b: a unit other than the shooter, a rock, or nothing.
function sweepShot(a, b, shooterId, passed = []) {
  const hit = sweepSegment(a, b, units.filter(o => o.id !== shooterId && !passed.includes(o.id)), o => statsOf(o).size);
  const rock = rockEntry(a, b);
  if (rock >= 0 && (!hit || rock < hit.t)) return { unit: null, t: rock };
  return hit;
}

const tri = () => random() + random() - 1; // -1..1, mostly near 0

// Aim error in radians for `u` firing `module` (null on single-gun units) `offAxis` radians off target.
function spreadOf(u, module, offAxis = 0) {
  let k = (1 + (SPREAD.moving - 1) * u.moveBlend) * (1 + SPREAD.offAxis * offAxis);
  if (u.body) {
    if (sightScale(u) < 1) k *= SPREAD.blind;
    if (module) k *= 1 + SPREAD.hot * u.body.modules[module].heat / HEAT.limit;
  }
  const kind = module && mixedGuns(u) ? gunSpec(u, module).weapon : statsOf(u).weapon;
  return WEAPONS[kind].spread * k;
}

// Where to aim at `target` from `muzzle`: ahead of it by its travel during the flight.
function leadPoint(u, target, muzzle, z, module = null) {
  const spec = module && mixedGuns(u) ? gunSpec(u, module) : statsOf(u);
  const speed = spec.projectileSpeed, lead = WEAPONS[spec.weapon].lead;
  const t = speed ? Math.hypot(target.x - muzzle[0], target.y - muzzle[1]) / speed * lead : 0;
  return [target.x + (target.vx || 0) * t, target.y + (target.vy || 0) * t, z];
}

// Unit direction from `muzzle` toward `aim`, turned by a random error of up to `spread`
// sideways and SPREAD.pitch of that up or down.
function scatter(muzzle, aim, spread) {
  const dx = aim[0] - muzzle[0], dy = aim[1] - muzzle[1], dz = aim[2] - muzzle[2];
  const yaw = Math.atan2(dy, dx) + tri() * spread, pitch = Math.atan2(dz, Math.hypot(dx, dy)) + tri() * spread * SPREAD.pitch;
  return [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)];
}

// Where a round fired along `dir` stops on its own: `reach` px out on the map, or the ground.
function flightEnd(muzzle, dir, reach) {
  const flat = Math.hypot(dir[0], dir[1]) || 1e-9;
  let len = reach / flat;
  if (dir[2] < 0) len = Math.min(len, -muzzle[2] / dir[2]);
  return [muzzle[0] + dir[0] * len, muzzle[1] + dir[1] * len, muzzle[2] + dir[2] * len];
}

// A squadmate standing in `u`'s line of fire at `target` (or under a shell's landing), or null.
function clearShot(u, target, spread, splash = statsOf(u).splash) {
  const d = distance(u, target);
  const ux = (target.x - u.x) / (d || 1), uy = (target.y - u.y) / (d || 1);
  for (const o of units) {
    if (o.id === u.id || o.team !== u.team || o.hp <= 0) continue;
    const reach = statsOf(o).size + 4;
    if (splash) {
      if (distance(o, target) < splash + reach + spread * d) return o;
      continue;
    }
    const along = (o.x - u.x) * ux + (o.y - u.y) * uy;
    if (along <= 0 || along > d * MISS_REACH) continue;
    if (Math.abs((o.y - u.y) * ux - (o.x - u.x) * uy) < reach + spread * along) return o;
  }
  return null;
}

// The nearest spot to either side of the line to `target` that `u` can walk straight to and
// shoot from with no squadmate in the way, or null: then it holds where it is.
function sidestep(u, target, blocker, spread) {
  const a = Math.atan2(target.y - u.y, target.x - u.x);
  const away = Math.sign(Math.sin(Math.atan2(blocker.y - u.y, blocker.x - u.x) - a)) || 1;
  for (let k = 1; k <= SIDESTEP_TRIES; k++) for (const side of [away, -away]) {
    const x = u.x + Math.sin(a) * side * SIDESTEP * k, y = u.y - Math.cos(a) * side * SIDESTEP * k;
    if (!isWalkableAt(x, y) || !hasClearPath([u.x, u.y], [x, y])) continue;
    const there = { ...u, x, y };
    if (!clearShot(there, target, spread) && hasShot(there, target)) return [x, y];
  }
  return null;
}

// ---- Armor -----------------------------------------------------------------------------

// { outcome: 'bounce' | 'partial' | 'pen' | 'overpen', scale: share of the damage the part takes,
//   rest: penetration left once right through `depth` of it (overpen only) }
function resolvePen(pen, armor, cosine, depth = Infinity) {
  const effective = armor / Math.max(cosine, ARMOR.grazeCos);
  if (pen >= effective + depth) return { outcome: 'overpen', scale: ARMOR.overpenKeep, rest: pen - effective - depth };
  if (pen >= effective) return { outcome: 'pen', scale: 1 };
  if (pen < ARMOR.bounceBelow * effective) return { outcome: 'bounce', scale: 0 };
  return { outcome: 'partial', scale: pen / effective };
}

// Face and squareness of a round on a unit without parts, taken as a cylinder.
function hullHit(u, { origin, dir }) {
  const flat = Math.hypot(dir[0], dir[1]) || 1e-9, dx = dir[0] / flat, dy = dir[1] / flat;
  // How far the line passes from the centre, as a share of the radius.
  const off = Math.min(1, Math.abs((u.x - origin[0]) * dy - (u.y - origin[1]) * dx) / statsOf(u).size);
  return { face: sideOf(u, { x: u.x - dx * 100, y: u.y - dy * 100 }), cosine: Math.sqrt(1 - off * off) };
}

// ---- Hit location --------------------------------------------------------------------

// The parts of mech `u` the ray origin + t × dir passes through, nearest first:
// [{ part, face, cosine, t }]. `face` is the box face it enters (front left rear right top),
// `cosine` how square it strikes (1 = head on). Severed parts are gone. A round that clips
// no box grazes the part whose centre it passes closest.
function raycastBody(u, origin, dir) {
  const size = statsOf(u).size, found = [];
  let graze = null;
  for (const [id, part] of Object.entries(BODIES[u.type].parts)) {
    if (u.body.parts[id].state === 'severed') continue;
    // Into the part's frame, in units of size: x forward, y left, z up from the ground.
    const yaw = part.onHull ? u.heading : u.torso, cos = Math.cos(yaw), sin = Math.sin(yaw);
    const local = (x, y, z) => [x * cos + y * sin, y * cos - x * sin, z];
    const o = local((origin[0] - u.x) / size, (origin[1] - u.y) / size, origin[2] / size);
    const d = local(dir[0], dir[1], dir[2]);
    let lo = -Infinity, hi = Infinity, axis = 0;
    for (let k = 0; k < 3; k++) {
      const from = part.at[k] - part.box[k] - o[k], to = part.at[k] + part.box[k] - o[k];
      if (Math.abs(d[k]) < 1e-9) { if (from > 0 || to < 0) hi = -Infinity; continue; }
      const near = Math.min(from / d[k], to / d[k]);
      if (near > lo) { lo = near; axis = k; }
      hi = Math.min(hi, Math.max(from / d[k], to / d[k]));
    }
    const face = k => k === 2 ? (d[2] < 0 ? 'top' : 'front') : k === 0 ? (d[0] < 0 ? 'front' : 'rear') : (d[1] < 0 ? 'left' : 'right');
    // Core: through the middle of the face it enters, CRIT.core of its area.
    const middle = k => k === axis || Math.abs(o[k] + d[k] * lo - part.at[k]) <= part.box[k] * Math.sqrt(CRIT.core);
    if (lo <= hi && hi >= 0) found.push({ part: id, face: face(axis), cosine: Math.abs(d[axis]), t: Math.max(0, lo) * size, core: [0, 1, 2].every(middle) });
    else {
      const rel = vSub(part.at, o), along = vDot(rel, d), miss = Math.hypot(...vSub(rel, vScale(d, along))) + 0.05 * along; // ties: the nearer part
      if (!graze || miss < graze.miss) graze = { miss, part: id, face: face(Math.abs(d[0]) >= Math.abs(d[1]) ? 0 : 1), cosine: ARMOR.grazeCos, t: along * size, graze: true };
    }
  }
  if (found.length) return found.sort((a, b) => a.t - b.t);
  const { miss, ...nearest } = graze;
  return [nearest];
}
