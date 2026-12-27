// Minimal PNG reader for 8-bit RGB/RGBA, no interlace. Tests only.
const fs = require('fs');
const zlib = require('zlib');

function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function decodePng(file) {
  const buf = fs.readFileSync(file);
  if (buf.toString('ascii', 1, 4) !== 'PNG') throw new Error(file + ': not a PNG');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  const bit = buf[24], ctype = buf[25], interlace = buf[28];
  if (bit !== 8 || (ctype !== 2 && ctype !== 6) || interlace !== 0)
    throw new Error(file + ': need 8-bit RGB/RGBA, no interlace');
  const bpp = ctype === 6 ? 4 : 3;
  const chunks = [];
  for (let o = 8; o + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8);
    if (type === 'IDAT') chunks.push(buf.subarray(o + 8, o + 8 + len));
    if (type === 'IEND') break;
    o += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(chunks));
  const stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  let src = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[src++];
    const row = y * stride, prev = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[src++];
      const a = x >= bpp ? px[row + x - bpp] : 0;
      const b = y ? px[prev + x] : 0;
      const c = y && x >= bpp ? px[prev + x - bpp] : 0;
      px[row + x] = (filter === 0 ? v
        : filter === 1 ? v + a
        : filter === 2 ? v + b
        : filter === 3 ? v + ((a + b) >> 1)
        : filter === 4 ? v + paeth(a, b, c)
        : (() => { throw new Error(file + ': bad filter ' + filter); })()) & 255;
    }
  }
  return { w, h, bpp, px, bytes: buf.length };
}

function paintStats(file) {
  const { w, h, bpp, px, bytes } = decodePng(file);
  const colors = new Set();
  const quant = new Map();
  let neigh = 0, n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * bpp;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      colors.add((r << 16) | (g << 8) | b);
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      quant.set(key, (quant.get(key) || 0) + 1);
      if (x + 1 < w) {
        const j = i + bpp;
        neigh += Math.abs(r - px[j]) + Math.abs(g - px[j + 1]) + Math.abs(b - px[j + 2]);
        n++;
      }
    }
  }
  const top8 = [...quant.values()].sort((a, b) => b - a).slice(0, 8).reduce((s, v) => s + v, 0) / (w * h);
  return { w, h, bytes, unique: colors.size, top8, neigh: n ? neigh / n : 0 };
}

module.exports = { decodePng, paintStats };
