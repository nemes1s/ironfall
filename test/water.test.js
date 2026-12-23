// Water is generated in code. It marks tiles units cannot enter, so it must never reach
// onto the others; inside its own tiles the shore wobbles.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const onMission = code => JSON.parse(loadGame().run(`{ showBriefing(); ${code} }`));

test('water stays on water tiles and fills their middles', () => {
  const got = onMission(`
    let spill = 0, middles = 0, dry = 0;
    for (let y = 1; y < WORLD_H; y += WATER_TEXEL) for (let x = 1; x < WORLD_W; x += WATER_TEXEL) {
      const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
      if (wetness(x, y) > 0 && !isWater(tx, ty)) spill++;
    }
    for (let ty = 1; ty < MAP_H - 1; ty++) for (let tx = 1; tx < MAP_W - 1; tx++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (isWater(tx + dx, ty + dy)) n++;
      if (n === 9) { middles++; if (!(wetness((tx + 0.5) * TILE, (ty + 0.5) * TILE) > 0)) dry++; }
    }
    JSON.stringify({ spill, middles, dry });`);
  assert.equal(got.spill, 0, 'wet texels on tiles units can walk');
  assert.ok(got.middles > 5);
  assert.equal(got.dry, 0, 'dry holes in open water');
});

test('the shore leaves a bank of uneven width instead of following the tile edge', () => {
  const got = onMission(`
    const widths = [];
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W - 1; tx++) {
      if (!isWater(tx, ty) || !isWalkable(tx + 1, ty)) continue;
      for (let s = 1; s < TILE; s += WATER_TEXEL) {
        let w = 1;
        while (w < TILE && !(wetness((tx + 1) * TILE - w, ty * TILE + s) > 0)) w += WATER_TEXEL;
        widths.push(w);
      }
    }
    JSON.stringify(widths);`);
  assert.ok(got.length > 50, `${got.length} samples`);
  assert.ok(got.filter(w => w > 1).length / got.length > 0.8, 'water still touches the tile edge');
  assert.ok(new Set(got).size >= 5, 'bank widths: ' + [...new Set(got)]);
});

test('glints sit on water, drift with mission time and repeat for the same time', () => {
  const got = onMission(`
    const at = t => waterGlints(t);
    const a = at(3), wet = a.every(g => wetness(g.x, g.y) > 0 && wetness(g.x + g.len, g.y - g.len) > 0);
    JSON.stringify({ n: a.length, wet, same: JSON.stringify(a) === JSON.stringify(at(3)),
      moved: JSON.stringify(a) !== JSON.stringify(at(3.5)), alpha: a.every(g => g.alpha >= 0 && g.alpha <= 1) });`);
  assert.ok(got.n > 50, `${got.n} glints`);
  assert.ok(got.wet, 'a glint lies on dry ground');
  assert.ok(got.same && got.moved && got.alpha, JSON.stringify(got));
});

// The ground under the HUD is grey (muteTone) and water.js is painted over it afterwards,
// so a warm bank shows as a brown outline with tan stitches.
test('the bank above the waterline is as neutral as the muted ground', () => {
  const got = onMission(`
    let banks = 0, warm = 0, chroma = 0;
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      if (!isWater(tx, ty)) continue;
      for (let y = ty * TILE + 1; y < (ty + 1) * TILE; y += WATER_TEXEL)
        for (let x = tx * TILE + 1; x < (tx + 1) * TILE; x += WATER_TEXEL) {
          const t = wetness(x, y) < -0.02 && waterTexel(x, y);
          if (!t) continue;
          banks++;
          const c = Math.max(t[0], t[1], t[2]) - Math.min(t[0], t[1], t[2]);
          chroma = Math.max(chroma, c);
          if (c > 20) warm++;
        }
    }
    JSON.stringify({ banks, warm, chroma });`);
  assert.ok(got.banks > 100, `${got.banks} bank texels`);
  assert.equal(got.warm, 0, JSON.stringify(got));
});
