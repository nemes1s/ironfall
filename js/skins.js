// Unit skins: one generated grain map, plus cosmetic wear (soot, dirt, heat, hit stamps).
// Reads the battle; never writes it. No image files. Paperdolls stay on hp colours.

tunables('skins', 'Unit skins', {
  grain: ['Armour grain', 0.9, 0, 1, 0.05],
  wear: ['Soot and dirt', 1, 0, 1, 0.05],
});

const SKIN_TILE = 64;
const SKIN_STAMPS = 8;
const SKIN_DIRT = {
  [TERRAIN.GROUND]: '#6a5840',
  [TERRAIN.SCRUB]: '#4a5330',
  [TERRAIN.ROAD]: '#8a7354',
  [TERRAIN.WATER]: '#2a3330',
  [TERRAIN.ROCK]: '#5a5348',
};
const SKIN_RATE = {
  [TERRAIN.GROUND]: 0.012,
  [TERRAIN.SCRUB]: 0.07,
  [TERRAIN.ROAD]: 0.045,
  [TERRAIN.WATER]: 0.1,
  [TERRAIN.ROCK]: 0.02,
};

const skinTiles = new Map();
let skinGrainCanvas = null;
const unitWear = new Map();
let skinUnit = null;

function skinTile(name = 'grain') {
  if (!skinTiles.has(name)) {
    const N = SKIN_TILE, data = new Uint8ClampedArray(N * N * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      let g = 186 + (wrapFbm(u, v, 8, 3, 71) - 0.5) * 90 + (hash3(x, y, 73) - 0.5) * 22;
      if (hash3(x, y, 79) > 0.955) g -= 52; // paint chips
      g = g < 110 ? 110 : g > 250 ? 250 : g;
      const i = (y * N + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = g;
      data[i + 3] = 255;
    }
    skinTiles.set(name, { size: N, data });
  }
  return skinTiles.get(name);
}

function skinCanvas() {
  if (skinGrainCanvas) return skinGrainCanvas;
  const { size, data } = skinTile('grain');
  const c = canvasOf(size, size), cx = c.getContext('2d');
  const img = cx.createImageData(size, size);
  img.data.set(data);
  cx.putImageData(img, 0, 0);
  skinGrainCanvas = c;
  return c;
}

const blankWear = () => ({ soot: {}, dirt: 0, wet: 0, stamps: [], t: missionTime || 0 });
function wearOf(u) {
  let w = unitWear.get(u.id);
  if (!w) unitWear.set(u.id, w = blankWear());
  return w;
}
function wearClear(u) { unitWear.set(u.id, blankWear()); }

function tickWear(u, dt) {
  if (!u || dt <= 0 || !terrain) return;
  const w = wearOf(u);
  const tx = clamp(Math.floor(u.x / TILE), 0, MAP_W - 1), ty = clamp(Math.floor(u.y / TILE), 0, MAP_H - 1);
  const tile = terrain[tileIndex(tx, ty)] ?? TERRAIN.GROUND;
  const pace = 0.15 + 0.85 * (u.moveBlend || 0);
  w.dirt = clamp(w.dirt + (SKIN_RATE[tile] ?? 0.012) * pace * dt, 0, 1);
  if (tile === TERRAIN.WATER) w.wet = clamp(w.wet + 0.25 * dt, 0, 1);
  else w.wet = Math.max(0, w.wet - 0.06 * dt);
}

function wearHex(hex, soot, dirt, wet, heat, dirtHex) {
  const k = tune('skins.wear');
  let c = hex;
  if (dirt * k > 0) c = mixHex(c, dirtHex, Math.min(0.55, dirt * k * 0.5));
  if (wet * k > 0) c = mixHex(c, '#1c2422', Math.min(0.35, wet * k * 0.3));
  if (soot * k > 0) c = mixHex(c, '#2a2420', Math.min(0.85, soot * k));
  if (heat > 0.4) c = mixHex(c, '#ff6a28', Math.min(0.4, (heat - 0.4) * 0.7));
  return c;
}

function wearPalette(u, part, col) {
  if (!u || !col || u.id == null) return col;
  const w = wearOf(u);
  const soot = w.soot[part] || (part === 'hull' ? w.soot.hull || 0 : 0);
  const legs = typeof part === 'string' && part.startsWith('leg') ? 1.35 : 1;
  const heat = u.body?.parts[part] ? u.body.parts[part].heat / HEAT.limit : 0;
  const tx = terrain ? clamp(Math.floor(u.x / TILE), 0, MAP_W - 1) : 0;
  const ty = terrain ? clamp(Math.floor(u.y / TILE), 0, MAP_H - 1) : 0;
  const tile = terrain ? terrain[tileIndex(tx, ty)] : TERRAIN.GROUND;
  const dirtHex = SKIN_DIRT[tile] || SKIN_DIRT[TERRAIN.GROUND];
  const dirt = Math.min(1, w.dirt * legs);
  const out = {};
  for (const [slot, hex] of Object.entries(col)) out[slot] = typeof hex === 'string' && hex[0] === '#' ? wearHex(hex, soot, dirt, w.wet, heat, dirtHex) : hex;
  return out;
}

function onDamageWear({ target, amount, types, part }) {
  if (!target) return;
  const w = wearOf(target);
  const id = part || 'hull';
  const max = target.stats?.maxHp || target.maxHp || 100;
  const therm = types?.thermal || 0;
  w.soot[id] = clamp((w.soot[id] || 0) + (therm * 1.8 + 0.12) * amount / max, 0, 1);
  const n = w.stamps.length;
  const h = Math.imul(target.id * 19 + n * 47 + Math.round(amount * 10), 1103515245) >>> 0;
  w.stamps.push({ part: id, kind: therm > 0.35 ? 'soot' : 'chip', u: (h & 1023) / 1023, v: ((h >>> 10) & 1023) / 1023 });
  if (w.stamps.length > SKIN_STAMPS) w.stamps.shift();
}

function skinGrainOn() {
  return option('graphics') !== 'low' && tune('skins.grain') > 0;
}

function noteSkinUnit(u) {
  skinUnit = u || null;
  if (!u) return;
  const w = wearOf(u);
  const dt = Math.max(0, (missionTime || 0) - w.t);
  w.t = missionTime || 0;
  if (dt > 0 && dt < 1) tickWear(u, dt);
}

// Paint grain and stamps onto a face already filled in screen space.
function skinPaintFace(face) {
  if (!face.uv) return;
  const span = Math.hypot(face.uv.u[0], face.uv.u[1]) + Math.hypot(face.uv.v[0], face.uv.v[1]);
  if (span < 10) return; // tiny faces cost a clip and show no grain
  const grainOn = skinGrainOn();
  const stamps = skinUnit ? wearOf(skinUnit).stamps.filter(s => s.part === face.part || (s.part === 'hull' && face.part === 'torso')) : [];
  if (!grainOn && !stamps.length) return;
  const canvas = grainOn ? skinCanvas() : null;
  const N = SKIN_TILE, grain = tune('skins.grain');
  ctx.save();
  ctx.beginPath();
  for (const [x, y] of face.points) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(face.uv.u[0] / N, face.uv.u[1] / N, face.uv.v[0] / N, face.uv.v[1] / N, face.uv.o[0], face.uv.o[1]);
  const shift = (face.part || '').length * 7;
  ctx.translate(shift, shift * 0.6);
  if (canvas) {
    // overlay under a clip stalls some browsers for tens of ms a face; source-over keeps the grain.
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = grain * 0.4;
    ctx.drawImage(canvas, 0, 0);
    ctx.drawImage(canvas, -N, 0);
    ctx.drawImage(canvas, 0, -N);
  }
  if (stamps.length) {
    ctx.globalCompositeOperation = 'source-over';
    for (const s of stamps) {
      ctx.globalAlpha = s.kind === 'soot' ? 0.55 : 0.4;
      ctx.fillStyle = s.kind === 'soot' ? '#1a120c' : '#0c0b0a';
      ctx.beginPath();
      ctx.ellipse(s.u * N, s.v * N, s.kind === 'soot' ? 8 : 4, s.kind === 'soot' ? 6 : 3, 0, 0, 7);
      ctx.fill();
    }
  }
  ctx.restore();
}

on('missionStart', () => { unitWear.clear(); skinUnit = null; });
on('damage', onDamageWear);
on('partLost', ({ unit, part }) => { wearOf(unit).soot[part] = 1; });
