// Landform: whole-map terrain for generated contracts. A template shapes the ground first,
// the ground is read for passes, fords, clearings and dead ends, and only then are the drop,
// the targets, a few roads and built places put on it. The result is packed into
// mission.map.landform; fieldcraft.js unpacks it for the battle.
// Everything lives in one closure: hot loops over 3000 tiles must not look up globals.

const LANDFORM = (() => {
  const { floor, ceil, round, abs, min, max, sqrt, sin, cos, atan2, PI } = Math;
  const W = MAP_W, H = MAP_H, N = W * H;
  const G = 0, R = 1, A = 2, S = 3, D = 4; // TERRAIN: ground, rock, water, scrub, road
  const shut = v => v === R || v === A;
  const lim = (v, a, b) => v < a ? a : v > b ? b : v;
  const dist = (ax, ay, bx, by) => sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
  const gap = (a, b) => dist(a[0], a[1], b[0], b[1]);
  const X = i => i % W, Y = i => (i / W) | 0, at = i => [i % W, (i / W) | 0];
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const DIRS = Array.from({ length: 16 }, (_, k) => [cos(k * PI / 8), sin(k * PI / 8)]);

  // ---- Packing: one letter per tile kind, then a run length. -------------------------
  // 0-4 terrain, 5 ground in the biome's zone, 6 built wall (rock).
  const CODE = 'grwsdpb';
  function pack(t, zone, wall) {
    let out = '', prev = -1, run = 0;
    const flush = () => { if (run) out += CODE[prev] + (run > 1 ? run : ''); };
    for (let i = 0; i < N; i++) {
      const c = t[i] === G && zone[i] ? 5 : t[i] === R && wall[i] ? 6 : t[i];
      if (c === prev) run++; else { flush(); prev = c; run = 1; }
    }
    flush();
    return out;
  }
  function unpack(s) {
    const t = new Uint8Array(N), zone = new Uint8Array(N), wall = new Uint8Array(N);
    let i = 0, k = 0;
    while (k < s.length && i < N) {
      const c = max(0, CODE.indexOf(s[k++]));
      let n = 0;
      while (k < s.length && s.charCodeAt(k) >= 48 && s.charCodeAt(k) <= 57) n = n * 10 + s.charCodeAt(k++) - 48;
      for (n = n || 1; n > 0 && i < N; n--, i++) {
        t[i] = c === 5 ? G : c === 6 ? R : c;
        if (c === 5) zone[i] = 1;
        if (c === 6) wall[i] = 1;
      }
    }
    return { t, zone, wall };
  }

  // ---- Grid helpers ------------------------------------------------------------------
  function noise(cell, rand) {
    const gw = ceil(W / cell) + 3, gh = ceil(H / cell) + 3, g = new Float32Array(gw * gh);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    return (x, y) => {
      const gx = lim(x, 0, W) / cell, gy = lim(y, 0, H) / cell, ix = gx | 0, iy = gy | 0;
      let u = gx - ix, v = gy - iy;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const k = iy * gw + ix, a = g[k], b = g[k + 1], c = g[k + gw], d = g[k + gw + 1];
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
  }
  const field = f => { const o = new Float32Array(N); for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) o[i] = f(x, y); return o; };

  // Chamfer distance from every tile to the nearest tile where `src(i)`.
  function away(src, edge) {
    const d = new Float32Array(N);
    for (let i = 0; i < N; i++) d[i] = src(i) ? 0 : 99;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      let v = d[i];
      if (edge && (x === 0 || y === 0 || x === W - 1)) v = min(v, 1);
      if (x > 0 && d[i - 1] + 1 < v) v = d[i - 1] + 1;
      if (y > 0) {
        if (d[i - W] + 1 < v) v = d[i - W] + 1;
        if (x > 0 && d[i - W - 1] + 1.41 < v) v = d[i - W - 1] + 1.41;
        if (x < W - 1 && d[i - W + 1] + 1.41 < v) v = d[i - W + 1] + 1.41;
      }
      d[i] = v;
    }
    for (let y = H - 1, i = N - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--, i--) {
      let v = d[i];
      if (edge && y === H - 1) v = min(v, 1);
      if (x < W - 1 && d[i + 1] + 1 < v) v = d[i + 1] + 1;
      if (y < H - 1) {
        if (d[i + W] + 1 < v) v = d[i + W] + 1;
        if (x < W - 1 && d[i + W + 1] + 1.41 < v) v = d[i + W + 1] + 1.41;
        if (x > 0 && d[i + W - 1] + 1.41 < v) v = d[i + W - 1] + 1.41;
      }
      d[i] = v;
    }
    return d;
  }

  // Walking distance (octile) from tile `from`; 1e9 where unreachable.
  function walks(t, from) {
    const d = new Float32Array(N).fill(1e9);
    d[from] = 0;
    // Dial's buckets in fifths of a tile: 5 straight, 7 diagonal.
    const ring = Array.from({ length: 8 }, () => []);
    ring[0].push(from);
    for (let c = 0, left = 1; left > 0; c++) {
      const b = ring[c & 7];
      while (b.length) {
        const i = b.pop(); left--;
        if (d[i] < c) continue;
        const x = i % W, y = (i / W) | 0;
        for (let k = 0; k < 8; k++) {
          const dx = N8[k][0], dy = N8[k][1], nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (shut(t[j])) continue;
          if (k > 3 && (shut(t[i + dx]) || shut(t[i + dy * W]))) continue;
          const n = c + (k > 3 ? 7 : 5);
          if (n < d[j]) { d[j] = n; ring[n & 7].push(j); left++; }
        }
      }
    }
    for (let i = 0; i < N; i++) if (d[i] < 1e9) d[i] /= 5;
    return d;
  }

  // Cheapest 4-way route from `from` to the first tile `goal(i)` accepts. cost(i) >= 1, or 0 = never.
  const heapK = new Float32Array(N * 4), heapV = new Int32Array(N * 4);
  function route(from, goal, cost, toward, diag) {
    const c = new Float32Array(N).fill(1e9), prev = new Int32Array(N).fill(-1);
    let n = 0;
    const push = (k, v) => {
      let i = n++;
      while (i > 0) { const p = (i - 1) >> 1; if (heapK[p] <= k) break; heapK[i] = heapK[p]; heapV[i] = heapV[p]; i = p; }
      heapK[i] = k; heapV[i] = v;
    };
    const pop = () => {
      const top = heapV[0], k = heapK[--n], v = heapV[n];
      let i = 0;
      for (;;) {
        let a = 2 * i + 1;
        if (a >= n) break;
        if (a + 1 < n && heapK[a + 1] < heapK[a]) a++;
        if (heapK[a] >= k) break;
        heapK[i] = heapK[a]; heapV[i] = heapV[a]; i = a;
      }
      heapK[i] = k; heapV[i] = v;
      return top;
    };
    const tx = toward === undefined ? 0 : X(toward), ty = toward === undefined ? 0 : Y(toward);
    const h = toward === undefined ? () => 0 : diag ? i => { const a = abs(i % W - tx), b = abs(((i / W) | 0) - ty); return max(a, b) + 0.41 * min(a, b); } : i => abs(i % W - tx) + abs(((i / W) | 0) - ty);
    c[from] = 0; push(h(from), from);
    const done = new Uint8Array(N);
    while (n) {
      const i = pop();
      if (done[i]) continue;
      done[i] = 1;
      if (i !== from && goal(i)) {
        const path = [];
        for (let j = i; j >= 0; j = prev[j]) path.push(j);
        return path.reverse();
      }
      const x = i % W, y = (i / W) | 0;
      for (let k = 0; k < (diag ? 8 : 4); k++) {
        const nx = x + N8[k][0], ny = y + N8[k][1];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (done[j]) continue;
        const w = cost(j);
        if (!w) continue;
        if (k > 3 && (!cost(i + N8[k][0]) || !cost(i + N8[k][1] * W))) continue;
        const v = c[i] + (k > 3 ? w * 1.41 : w);
        if (v < c[j] && n < N * 4 - 1) { c[j] = v; prev[j] = i; push(v + h(j), j); }
      }
    }
    return [];
  }

  function regions(t) {
    const id = new Int32Array(N).fill(-1), list = [];
    for (let s = 0; s < N; s++) {
      if (id[s] >= 0 || shut(t[s])) continue;
      const r = list.length, cells = [s];
      id[s] = r;
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k], x = i % W;
        if (x < W - 1 && id[i + 1] < 0 && !shut(t[i + 1])) { id[i + 1] = r; cells.push(i + 1); }
        if (x > 0 && id[i - 1] < 0 && !shut(t[i - 1])) { id[i - 1] = r; cells.push(i - 1); }
        if (i + W < N && id[i + W] < 0 && !shut(t[i + W])) { id[i + W] = r; cells.push(i + W); }
        if (i >= W && id[i - W] < 0 && !shut(t[i - W])) { id[i - W] = r; cells.push(i - W); }
      }
      list.push(cells);
    }
    return { id, list };
  }

  // Opens a corridor `r` wide along a path.
  function cut(t, path, r = 1, wall) {
    for (const i of path) {
      const x = X(i), y = Y(i);
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (!inside(x + dx, y + dy)) continue;
        const j = i + dy * W + dx;
        if (shut(t[j])) { t[j] = G; if (wall) wall[j] = 0; }
      }
    }
  }
  const cutCost = (t, mask) => i => (t[i] === A ? 8 : t[i] === R ? 12 : 1) + (mask && mask[i] ? 30 : 0);

  // One connected field: big islands get a crossing, scraps are filled in.
  function join(t, mask, home, keep = 90, wall) {
    for (let pass = 0; pass < 12; pass++) {
      const { id, list } = regions(t);
      if (list.length <= 1) return;
      let main = home !== undefined && id[home] >= 0 ? id[home] : 0;
      if (home === undefined || id[home] < 0) list.forEach((c, k) => { if (c.length > list[main].length) main = k; });
      let big = -1;
      list.forEach((c, k) => { if (k !== main && c.length >= keep && (big < 0 || c.length > list[big].length)) big = k; });
      if (big < 0) {
        list.forEach((c, k) => {
          if (k === main) return;
          let wet = 0, dry = 0;
          for (const i of c) for (const j of [i - 1, i + 1, i - W, i + W]) { if (t[j] === A) wet++; else if (t[j] === R) dry++; }
          for (const i of c) t[i] = wet >= dry ? A : R;
        });
        return;
      }
      cut(t, route(list[big][0], i => id[i] === main, cutCost(t, mask)), 1, wall);
    }
  }

  // ---- Canvas for templates ----------------------------------------------------------
  // Templates draw in their own frame: u runs 0..L along the main axis, v 0..B across it.
  function canvas(rand, biome, turn) {
    const t = new Uint8Array(N), wall = new Uint8Array(N), mask = new Uint8Array(N);
    const { swap, fu, fv } = turn;
    const L = swap ? H : W, B = swap ? W : H;
    const n1 = noise(9, rand), n2 = noise(4, rand), n3 = noise(6, rand);
    const rough = field((x, y) => n1(x, y) * 0.65 + n2(x, y) * 0.35 - 0.5);
    const fine = field((x, y) => n2(W - x, y) - 0.5);
    const veg = field((x, y) => n3(x, y) * 0.75 + n2(x, H - y) * 0.25);
    const toX = (u, v) => { const a = fu ? L - 1 - u : u, b = fv ? B - 1 - v : v; return swap ? b : a; };
    const toY = (u, v) => { const a = fu ? L - 1 - u : u, b = fv ? B - 1 - v : v; return swap ? a : b; };
    const between = (a, b) => a + rand() * (b - a);
    const int = (a, b) => a + floor(rand() * (b - a + 1));
    const c = {
      t, wall, mask, L, B, rand, between, int, biome, rough, fine, veg, toX, toY,
      pt: (u, v) => [toX(u, v), toY(u, v)],
      pick: list => list[floor(rand() * list.length)],
      // f(u, v, rough, fine) → terrain or undefined
      each(f) {
        for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
          let u = swap ? y : x, v = swap ? x : y;
          if (fu) u = L - 1 - u;
          if (fv) v = B - 1 - v;
          const k = f(u, v, rough[i], fine[i], i);
          if (k !== undefined) t[i] = k;
        }
      },
      // Stroke in frame coordinates; `wob` roughens its edge.
      line(k, pts, r, wob = 0.5) {
        for (let s = 0; s < max(1, pts.length - 1); s++) {
          const [ax, ay] = c.pt(...pts[s]), [bx, by] = c.pt(...(pts[s + 1] || pts[s]));
          const rr = typeof r === 'function' ? r(s / max(1, pts.length - 1)) : r;
          stroke(t, k, ax, ay, bx, by, rr, wob ? rough : null, wob);
        }
      },
      blob(k, u, v, r, wob = 0.6) { c.line(k, [[u, v]], r, wob); },
      rect(k, u0, v0, u1, v1) {
        const [ax, ay] = c.pt(u0, v0), [bx, by] = c.pt(u1, v1);
        for (let y = max(0, round(min(ay, by))); y <= min(H - 1, round(max(ay, by))); y++)
          for (let x = max(0, round(min(ax, bx))); x <= min(W - 1, round(max(ax, bx))); x++) t[y * W + x] = k;
      },
      // A wandering line from a to b.
      wander(a, b, amp, steps = 8) {
        const dx = b[0] - a[0], dy = b[1] - a[1], len = sqrt(dx * dx + dy * dy) || 1, ph = rand() * 6, fr = between(0.7, 1.6);
        return Array.from({ length: steps + 1 }, (_, s) => {
          const q = s / steps, o = sin(q * PI) * amp * sin(q * PI * 2 * fr + ph) + (s && s < steps ? between(-0.8, 0.8) : 0);
          return [a[0] + dx * q - dy / len * o, a[1] + dy * q + dx / len * o];
        });
      },
      // A crossing over a line at share q of its length.
      ford(pts, q, r = 2, reach = 6, k = G) {
        const s = lim(round(q * (pts.length - 1)), 1, pts.length - 2), p = pts[s];
        const dx = pts[s + 1][0] - pts[s - 1][0], dy = pts[s + 1][1] - pts[s - 1][1], len = sqrt(dx * dx + dy * dy) || 1;
        c.line(k, [[p[0] - dy / len * reach, p[1] + dx / len * reach], [p[0] + dy / len * reach, p[1] - dx / len * reach]], r, 0.2);
      },
      scatter(k, n, r0, r1, pad = 4) { for (let i = 0; i < n; i++) c.blob(k, between(pad, L - pad), between(pad, B - pad), between(r0, r1)); },
    };
    return c;
  }

  function stroke(t, k, ax, ay, bx, by, r, rough, wob, wall) {
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1, pad = ceil(r * (1 + wob) + 1);
    const x0 = max(0, floor(min(ax, bx) - pad)), x1 = min(W - 1, ceil(max(ax, bx) + pad));
    const y0 = max(0, floor(min(ay, by) - pad)), y1 = min(H - 1, ceil(max(ay, by) + pad));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const q = lim(((x - ax) * dx + (y - ay) * dy) / len2, 0, 1), ex = x - ax - q * dx, ey = y - ay - q * dy, i = y * W + x;
      const rr = rough ? r * (1 + rough[i] * wob * 2) : r;
      if (ex * ex + ey * ey <= rr * rr) { t[i] = k; if (wall) wall[i] = k === R ? 1 : 0; }
    }
  }

  // ---- Templates ---------------------------------------------------------------------
  // wet: masked ground is water. cover: scrub share. wind: how much the planner likes detours.
  // frames: which field shapes suit it. built: what stands at targets.
  const TEMPLATES = {
    delta: { name: 'River delta', text: 'A river fans into channels; fords lie staggered', wet: true, cover: 0.16, wind: 1,
      frames: ['full', 'full', 'long', 'diagonal'], built: ['bridge', 'trenches', 'ruins'],
      build(c) {
        const { L, B, between, int } = c, arms = int(3, 4), fork = [L * between(0.12, 0.25), B * between(0.35, 0.65)];
        const sea = L * between(0.84, 0.92);
        c.each((u, v, n) => u + n * 10 > sea ? A : undefined);
        const trunk = c.wander([-3, fork[1] + between(-8, 8)], fork, 3, 5);
        c.line(A, [...trunk, [fork[0] + 4, fork[1]]], 1.8);
        const lines = [];
        for (let a = 0; a < arms; a++) {
          const end = [L + 2, -8 + (B + 16) * (a + between(0.35, 0.65)) / arms];
          const from = [fork[0] + (a % 2) * 4, fork[1]];
          const pts = c.wander(from, end, between(1.5, 3));
          lines.push(pts);
          c.line(A, pts, q => 1.2 + q * 1.1, 0.3);
        }
        c.scatter(A, int(1, 3), 1.5, 2.5, 10);
        c.scatter(R, int(1, 3), 1.5, 2.6, 6);
        c.ford(trunk, 0.5);
        lines.forEach((p, a) => {
          c.ford(p, a % 2 ? between(0.62, 0.75) : between(0.38, 0.5), 2, 4);
          if (c.rand() < 0.6) c.ford(p, a % 2 ? 0.4 : 0.72, 1.8, 4);
        });
      } },

    archipelago: { name: 'Archipelago', text: 'Islands strung together by narrow causeways', wet: true, cover: 0.14, wind: 1.2,
      frames: ['full', 'full', 'full', 'diagonal'], built: ['bridge', 'ruins', 'trenches'],
      build(c) {
        const { L, B, between, int } = c;
        c.t.fill(A);
        const cols = 3, rows = 2, isles = [];
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++)
          isles.push({ i, j, p: [L * (i + between(0.4, 0.6)) / cols, B * (j + between(0.42, 0.58)) / rows], r: between(7, 9.3) * min(1, L / cols / 21) });
        if (c.rand() < 0.4) isles.push({ i: 9, j: 9, p: [L / 2 + between(-4, 4), B / 2 + between(-3, 3)], r: between(6, 8) });
        for (const s of isles) {
          c.blob(G, s.p[0], s.p[1], s.r, 0.5);
          c.blob(G, s.p[0] + between(-3, 3), s.p[1] + between(-3, 3), s.r * 0.75, 0.5);
        }
        // Spanning tree over neighbours, sometimes one more link.
        const links = [];
        for (const a of isles) for (const b of isles) if (a.i < b.i || (a.i === b.i && a.j < b.j))
          if (abs(a.i - b.i) + abs(a.j - b.j) === 1 || (b.i === 9 && a.i === 1)) links.push([a, b, c.rand()]);
        links.sort((p, q) => p[2] - q[2]);
        const group = new Map(isles.map((s, k) => [s, k]));
        let extra = int(1, 2);
        for (const [a, b] of links) {
          const ga = group.get(a), gb = group.get(b);
          if (ga === gb && extra-- <= 0) continue;
          for (const [s, g] of group) if (g === gb) group.set(s, ga);
          c.line(G, c.wander(a.p, b.p, 2.5, 5), between(1.7, 2.2), 0.2);
        }
        for (const s of isles) if (c.rand() < 0.6) c.blob(R, s.p[0] + between(-4, 4), s.p[1] + between(-4, 4), between(1.4, 2.6));
      } },

    coastline: { name: 'Coastline', text: 'Deep inlets cut the shore into headlands', wet: true, cover: 0.13, wind: 1,
      frames: ['full', 'full', 'long', 'elbow'], built: ['compound', 'ruins', 'bridge'],
      build(c) {
        const { L, B, between, int } = c, base = B * between(0.2, 0.3), ph = c.rand() * 6, tilt = between(-6, 6);
        const shore = u => base + sin(u / L * 5 + ph) * 3 + tilt * (u / L - 0.5);
        c.each((u, v, n) => v + n * 8 < shore(u) ? A : undefined);
        const inlets = int(2, 3);
        for (let k = 0; k < inlets; k++) {
          const u = L * (k + between(0.6, 1.2)) / (inlets + 0.8), deep = B * between(0.55, 0.74);
          const pts = c.wander([u, 0], [u + between(-8, 8), deep], 3, 6);
          c.line(A, pts, q => 3.6 - q * 2.2, 0.4);
          if (c.rand() < 0.75) c.ford(pts, between(0.55, 0.7), 1.8);
        }
        for (let k = int(1, 2); k > 0; k--) c.blob(G, between(8, L - 8), between(4, 7), between(3.5, 5));
        // Cliffs along the inland edge, with spurs reaching seaward.
        c.each((u, v, n) => v + n * 12 > B - 3 - 2 * sin(u / 7 + ph) ? R : undefined);
        for (let k = int(2, 4); k > 0; k--) {
          const u = between(6, L - 6);
          c.line(R, [[u, B], [u + between(-5, 5), B - between(7, 13)]], between(1.5, 2.4));
        }
        c.scatter(R, int(1, 3), 1.5, 2.5, 14);
      } },

    crater: { name: 'Crater', text: 'A broken rim rings a sunken floor', cover: 0.08, wind: 1.1,
      frames: ['full', 'full', 'diagonal'], built: ['compound', 'trenches', 'ruins'],
      build(c) {
        const { L, B, between, int } = c, cu = L / 2 + between(-6, 6), cv = B / 2 + between(-3, 3);
        const rad = min(L, B) * between(0.27, 0.35), thick = between(1.8, 2.8), gaps = int(2, 4), g0 = c.rand() * 2 * PI;
        const open = Array.from({ length: gaps }, (_, k) => g0 + k * 2 * PI / gaps + between(-0.4, 0.4));
        const squash = between(0.85, 1.2);
        c.each((u, v, n) => {
          const du = (u - cu) / squash, dv = v - cv, d = sqrt(du * du + dv * dv) + n * 5;
          if (abs(d - rad) > thick) return undefined;
          const a = atan2(dv, du);
          return open.some(o => abs(atan2(sin(a - o), cos(a - o))) * rad < 2.8) ? undefined : R;
        });
        const heart = int(0, 2);
        if (heart === 0) c.blob(R, cu, cv, between(2.5, 4));
        if (heart === 1) c.blob(A, cu + between(-2, 2), cv, between(3.5, 5.5));
        if (heart === 2) c.each((u, v, n) => { const d = dist(u, v, cu, cv) + n * 3; return abs(d - rad * 0.5) < 1 && (u - cu) * (v - cv) > 6 ? R : undefined; });
        // Ejecta ridges and satellite pits outside the rim.
        for (let k = int(3, 5); k > 0; k--) {
          const a = c.rand() * 2 * PI;
          if (open.some(o => abs(atan2(sin(a - o), cos(a - o))) < 0.45)) continue;
          const r1 = rad + between(8, 18);
          c.line(R, c.wander([cu + cos(a) * rad * squash, cv + sin(a) * rad], [cu + cos(a) * r1 * squash, cv + sin(a) * r1], 1.5, 4), q => 2.4 - q, 0.4);
        }
        for (let k = int(1, 3); k > 0; k--) {
          const a = c.rand() * 2 * PI, r = rad + between(9, 14);
          c.blob(c.biome.wet > 0.5 ? A : R, cu + cos(a) * r, cv + sin(a) * r, between(2, 3.5));
        }
      } },

    spine: { name: 'Mountain spine', text: 'A ridge splits the field; few passes cross it', cover: 0.12, wind: 1.3,
      frames: ['full', 'full', 'long', 'diagonal', 'elbow'], built: ['compound', 'trenches', 'ruins'],
      build(c) {
        const { L, B, between, int } = c, mid = L * between(0.42, 0.58), lean = between(-14, 14);
        const ridge = c.wander([mid - lean, -4], [mid + lean, B + 4], between(3, 6), 10);
        c.line(R, ridge, q => 3 + 1.2 * sin(q * 9 + mid), 0.5);
        for (let k = int(3, 5); k > 0; k--) {
          const p = ridge[int(1, 9)], s = k % 2 ? 1 : -1;
          c.line(R, c.wander(p, [p[0] + s * between(7, 14), p[1] + between(-7, 7)], 1.5, 4), q => 2.6 - q * 1.4, 0.4);
        }
        const first = c.rand() < 0.5 ? between(0.2, 0.35) : between(0.65, 0.8);
        c.ford(ridge, first, between(2.2, 2.8), 9);
        if (c.rand() < 0.85) c.ford(ridge, 1 - first, 2.4, 9);
        if (c.rand() < 0.2) c.ford(ridge, 0.5, 2.2, 9);
        c.scatter(R, int(2, 4), 1.5, 3, 5);
        if (c.rand() < 0.3 + c.biome.wet) {
          const u = mid + (c.rand() < 0.5 ? -1 : 1) * L * 0.27, river = c.wander([u, -3], [u + between(-6, 6), B + 3], 3);
          c.line(A, river, 1.5, 0.4); c.ford(river, between(0.2, 0.45)); c.ford(river, between(0.6, 0.85));
        }
      } },

    badlands: { name: 'Badlands maze', text: 'Gullies twist between flat-topped mesas', cover: 0.06, wind: 1.2,
      frames: ['full', 'full', 'elbow', 'diagonal'], built: ['trenches', 'ruins', 'compound'],
      build(c) {
        const { L, B, between, int } = c, cell = between(11, 14), cols = round(L / cell), rows = round(B / cell);
        const cw = L / cols, ch = B / rows, seeds = [];
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++)
          seeds.push([(i + between(0.25, 0.75)) * cw, (j + between(0.25, 0.75)) * ch, c.rand() < 0.18 ? 99 : between(2.6, 3.6)]);
        const skew = between(-0.25, 0.25);
        c.each((u, v, n, f) => {
          let d1 = 1e9, d2 = 1e9, s1 = null;
          const uu = u + (v - B / 2) * skew + n * 6;
          for (const s of seeds) { const d = dist(uu, v, s[0], s[1]); if (d < d1) { d2 = d1; d1 = d; s1 = s; } else if (d < d2) d2 = d; }
          return (d2 - d1) / 2 + f * 1.5 > s1[2] ? R : undefined;
        });
        // Plug some gullies so the maze has dead ends and long ways round.
        for (let k = int(2, 4); k > 0; k--) {
          const a = c.pick(seeds), b = seeds.filter(s => s !== a).sort((p, q) => gap(p, a) - gap(q, a))[int(0, 2)];
          if (a[2] < 9 && b[2] < 9) c.line(R, [[a[0] - (a[1] - B / 2) * skew, a[1]], [b[0] - (b[1] - B / 2) * skew, b[1]]], 1.8, 0.3);
        }
        if (c.rand() < 0.4 + c.biome.wet * 0.5) c.blob(A, between(10, L - 10), between(10, B - 10), between(2.5, 4));
      } },

    glades: { name: 'Forest glades', text: 'Clearings in thick forest, joined by trails', cover: 0, wind: 0.8,
      frames: ['full', 'full', 'elbow', 'long'], built: ['ruins', 'trenches', 'compound'],
      build(c) {
        const { L, B, between, int } = c;
        c.each((u, v, n, f, i) => c.veg[i] > 0.25 ? S : G);
        // Rock outcrops and a stream give the forest its walls.
        const su = L * between(0.35, 0.65), stream = c.wander([su + between(-10, 10), -3], [su + between(-10, 10), c.rand() < 0.5 ? B + 3 : B * 0.7], 5);
        for (let k = int(3, 6); k > 0; k--) {
          const u = between(4, L - 4), v = between(4, B - 4), a = c.rand() * PI, l = between(2, 5);
          c.line(R, [[u - cos(a) * l, v - sin(a) * l], [u + cos(a) * l, v + sin(a) * l]], between(1.6, 2.6), 0.6);
        }
        const spots = [];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) spots.push([L * (i + between(0.3, 0.7)) / 3, B * (j + between(0.35, 0.65)) / 2]);
        for (let k = int(1, 3); k > 0; k--) spots.push([between(8, L - 8), between(8, B - 8)]);
        spots.forEach((p, k) => {
          const near = spots.filter(q => q !== p).sort((a, b) => gap(a, p) - gap(b, p));
          c.line(G, c.wander(p, near[0], 3, 6), 1.6, 0.4);
          if (k % 2 === 0) c.line(G, c.wander(p, near[1], 3, 6), 1.6, 0.4);
        });
        for (const p of spots) c.blob(G, p[0], p[1], between(4.5, 6.5), 0.6);
        c.line(A, stream, between(1.4, 2), 0.4);
        const q = between(0.15, 0.4);
        c.ford(stream, q); c.ford(stream, q + 0.42);
      } },

    grid: { name: 'Industrial grid', text: 'Streets between works blocks; a canal with few bridges', cover: 0.03, wind: 1, square: true,
      frames: ['full', 'full', 'long', 'elbow'], built: ['compound', 'ruins', 'bridge'],
      build(c) {
        const { L, B, between, int } = c, bw = int(6, 10), bh = int(5, 8), st = int(4, 5);
        const canal = round(L * between(0.35, 0.65)), fill = between(0.6, 0.8);
        for (let u = int(-2, 3); u < L; u += bw + st) for (let v = int(-2, 3); v < B; v += bh + st) {
          if (c.rand() > fill) { if (c.rand() < 0.3) c.rect(A, u + 1, v + 1, u + bw - 2, v + bh - 2); continue; }
          const kind = c.rand();
          if (kind < 0.45) c.rect(R, u, v, u + bw - 1, v + bh - 1);
          else if (kind < 0.75) { c.rect(R, u, v, u + bw - 1, v + 1); c.rect(R, u, v, u + 1, v + bh - 1); }
          else { c.rect(R, u, v, u + 2, v + bh - 1); c.rect(R, u + bw - 3, v, u + bw - 1, v + bh - 1); }
          if (c.rand() < 0.18) c.rect(R, u + bw, v + 1, u + bw + st, v + 2); // blocked street
        }
        c.rect(G, canal - 4, 0, canal + 6, B);
        c.rect(A, canal, 0, canal + 2, B);
        const n = int(2, 3), off = between(0.1, 0.4);
        for (let k = 0; k < n; k++) { const v = round(B * ((off + k / n) % 0.85 + 0.05)); c.rect(G, canal, v, canal + 2, v + 3); }
        for (let i = 0; i < N; i++) if (c.t[i] === R) c.wall[i] = 1;
      } },

    canyonlands: { name: 'Canyonlands', text: 'A winding gorge with side canyons and alcoves', floor: 1150, cover: 0.07, wind: 1.3,
      frames: ['full', 'full', 'long', 'diagonal'], built: ['trenches', 'compound', 'ruins'],
      build(c) {
        const { L, B, between, int } = c;
        c.t.fill(R);
        const bends = int(3, 4), main = [], w = between(3, 3.6);
        let side = c.rand() < 0.5 ? 0 : 1;
        for (let k = 0; k <= bends; k++, side ^= 1)
          main.push([7 + (L - 14) * k / bends + between(-1.5, 1.5), B * (side ? between(0.7, 0.8) : between(0.2, 0.3))]);
        const path = [];
        for (let k = 0; k < bends; k++) path.push(...c.wander(main[k], main[k + 1], 1.5, 5).slice(k ? 1 : 0));
        c.line(G, path, w, 0.3);
        main.forEach((p, k) => c.blob(G, p[0], p[1], k === 0 || k === bends ? between(6, 7) : between(5, 6.2), 0.35));
        // Alcoves off the bends, and sometimes a narrow second way between two bends.
        for (let k = 1; k < bends; k++) {
          const p = main[k], out = p[1] < B / 2 ? -1 : 1, q = [lim(p[0] + (k % 2 ? 9 : -9), 6, L - 7), lim(p[1] + out * 3, 6, B - 7)];
          if (c.rand() < 0.7) { c.line(G, [p, q], 2.3, 0.2); c.blob(G, q[0], q[1], between(3.6, 4.5), 0.3); }
        }
        if (c.rand() < 0.75) { const k = int(0, bends - 2); c.line(G, c.wander(main[k], main[k + 2], 3, 6), 2.3, 0.25); }
        const hall = path[floor(path.length * between(0.3, 0.7))];
        c.blob(G, hall[0], hall[1], between(6, 7.5), 0.35);
        if (c.rand() < 0.3 + c.biome.wet * 0.6) { const p = main[int(1, bends)]; c.blob(A, p[0] + 3, p[1] + 2, 2); }
      } },

    steppe: { name: 'Open steppe', text: 'Long sight lines over grass and lone outcrops', cover: 0.1, wind: 0,
      frames: ['full', 'full', 'full', 'long', 'diagonal', 'elbow'], built: ['ruins', 'trenches', 'compound'],
      build(c) {
        const { L, B, between, int } = c;
        for (let k = int(3, 6); k > 0; k--) {
          const u = between(6, L - 6), v = between(6, B - 6);
          c.blob(R, u, v, between(1.5, 3.2));
          if (c.rand() < 0.5) c.blob(R, u + between(-3, 3), v + between(-3, 3), 1.5);
        }
        for (let k = int(0, 2) + (c.biome.wet > 0.5 ? 1 : 0); k > 0; k--) c.blob(A, between(10, L - 10), between(8, B - 8), between(2.5, 4.5), 0.7);
        if (c.rand() < 0.5) { // a dry escarpment
          const u = between(L * 0.3, L * 0.7), v = between(8, B - 20);
          c.line(R, c.wander([u, v], [u + between(-8, 8), v + between(10, 16)], 2, 5), 1.5, 0.5);
        }
      } },
  };

  // ---- Field shapes: parts of the grid left out of play --------------------------------
  const FRAMES = {
    full: () => () => false,
    long: c => { const a = c.between(4, 8), b = c.between(3, 6); return (u, v, n) => v + n * 6 < a || v + n * 6 > c.B - b; },
    elbow: c => { const cu = c.L * c.between(0.5, 0.6), cv = c.B * c.between(0.42, 0.52); return (u, v, n) => u + n * 6 > cu && v + n * 6 > cv; },
    diagonal: c => { const k = c.between(0.5, 0.62); return (u, v, n) => { const s = u / c.L + v / c.B + n * 0.15; return s < k || s > 2 - k; }; },
  };

  // Per biome: how wet and how overgrown. Favoured layouts are in BIOMES.
  const CLIMATE = {
    dust: { wet: 0.1, cover: 0.6 }, crags: { wet: 0.1, cover: 0.8 }, marsh: { wet: 1, cover: 1.3 },
    woods: { wet: 0.4, cover: 1.9 }, foundry: { wet: 0.3, cover: 0.4 }, coast: { wet: 0.9, cover: 0.9 },
  };

  const count = (t, k) => { let n = 0; for (let i = 0; i < N; i++) if (t[i] === k) n++; return n; };
  const openCount = t => N - count(t, R) - count(t, A);

  function grow(c, spec, frame) {
    const { t, wall, mask } = c;
    spec.build(c);
    const out = FRAMES[frame](c);
    c.each((u, v, n, f, i) => { if (out(u, v, n)) mask[i] = 1; });
    if (frame !== 'full') {
      const depth = away(i => !mask[i]);
      const rim = spec.wet ? 0 : c.between(5, 7);
      for (let i = 0; i < N; i++) if (mask[i]) { t[i] = depth[i] + c.rough[i] * 8 < rim ? R : A; wall[i] = 0; }
    }
    // Wet worlds add pools to dry templates.
    if (!spec.wet && c.biome.wet > 0.8) for (let k = 0, made = 0; k < 30 && made < 3; k++) {
      const [x, y] = [c.between(6, W - 6), c.between(6, H - 6)];
      if (!shut(t[round(y) * W + round(x)])) { made++; stroke(t, A, x, y, x + c.between(-3, 3), y + c.between(-3, 3), c.between(1.8, 2.8), c.rough, 0.6); }
    }
    // Too little floor: shave the walls back.
    for (let pass = 0; pass < 6 && openCount(t) < (spec.floor || 1350); pass++) {
      const prev = t.slice();
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (shut(prev[i]) && !mask[i] && (!shut(prev[i - 1]) || !shut(prev[i + 1]) || !shut(prev[i - W]) || !shut(prev[i + W]))) { t[i] = G; wall[i] = 0; }
      }
    }
    tidy(t, wall);
    join(t, mask);
    capRock(c, 950);
  }

  // Fills one-tile notches and drops lone specks.
  function tidy(t, wall) {
    const prev = t.slice();
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      let n = 0, k = 0;
      for (let d = 0; d < 4; d++) { const v = prev[i + N4[d][1] * W + N4[d][0]]; if (shut(v)) { n++; k = v; } }
      if (!shut(prev[i]) && n >= 3) { t[i] = k; if (k === R) wall[i] = wall[i - 1] | wall[i + 1] | wall[i - W] | wall[i + W]; }
      else if (shut(prev[i]) && n === 0) { t[i] = G; wall[i] = 0; }
    }
  }

  // Rock sprites cost memory: past the cap the deepest rock becomes highland water.
  function capRock(c, cap) {
    const { t, wall } = c;
    const extra = count(t, R) - cap;
    if (extra <= 0) return;
    const depth = away(i => t[i] !== R);
    const order = [];
    for (let i = 0; i < N; i++) if (t[i] === R) order.push(i);
    order.sort((a, b) => (depth[b] + c.rough[b] * 3) - (depth[a] + c.rough[a] * 3));
    for (let k = 0; k < extra; k++) { t[order[k]] = A; wall[order[k]] = 0; }
  }

  // Score under which `q` of the open ground lies.
  function quantile(t, score, q) {
    const bins = new Int32Array(256);
    let n = 0;
    for (let i = 0; i < N; i++) if (t[i] === G) { bins[lim((score[i] * 200) | 0, 0, 255)]++; n++; }
    for (let b = 0, s = 0; b < 256; b++) if ((s += bins[b]) > n * q) return b / 200;
    return 9;
  }

  function plant(c, spec) {
    const { t, veg } = c, share = min(0.4, spec.cover * c.biome.cover);
    if (!share) {
      if (c.biome.cover < 1) for (let i = 0; i < N; i++) if (t[i] === S && veg[i] < 0.36) t[i] = G;
      return;
    }
    const shore = away(i => t[i] === A), bonus = 0.08 * c.biome.wet + 0.03;
    const score = new Float32Array(N);
    for (let i = 0; i < N; i++) score[i] = veg[i] + (shore[i] < 3 ? bonus : 0);
    const bar = quantile(t, score, 1 - share);
    for (let i = 0; i < N; i++) if (t[i] === G && score[i] > bar) t[i] = S;
  }

  // ---- Reading the ground --------------------------------------------------------------
  // How far one can walk from (x, y) along a direction before a wall, and what stopped it.
  function ray(t, x, y, k, most) {
    const dx = DIRS[k & 15][0], dy = DIRS[k & 15][1];
    for (let s = 1; s <= most; s++) {
      const px = round(x + dx * s), py = round(y + dy * s);
      if (!inside(px, py)) return s + 100; // the map edge
      if (shut(t[py * W + px])) return s;
    }
    return most + 1;
  }
  const len = r => r > 100 ? r - 100 : r;

  function analyse(t) {
    const room = away(i => shut(t[i]), true);
    const found = { choke: [], ford: [], clearing: [], deadend: [] };
    const offer = (kind, x, y, score) => found[kind].push({ kind, x, y, score });
    for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) {
      const i = y * W + x, r = room[i];
      if (r < 1.9) continue;
      if (r >= 4) { // clearing: the roomiest tile around
        let top = true;
        for (let k = 0; k < 8 && top; k++) { const o = room[i + N8[k][1] * W + N8[k][0]]; if (o > r || (o === r && (k === 0 || k === 2))) top = false; }
        if (top) offer('clearing', x, y, min(r, 9));
      }
      if ((x + y) & 1 && r > 4) continue;
      if (r <= 4.5) {
        let best = 99, axis = -1;
        for (let k = 0; k < 8; k++) {
          const a = ray(t, x, y, k, 6), b = ray(t, x, y, k + 8, 6);
          if (a > 6 || b > 6) continue;
          if (a + b < best && abs(a - b) <= 2) { best = a + b; axis = k; }
        }
        if (axis >= 0 && best <= 9) {
          const along = axis + 4, f = len(ray(t, x, y, along, 9)), b = len(ray(t, x, y, along + 8, 9));
          if (f >= 7 && b >= 7) {
            const dx = DIRS[along & 15][0] * 6, dy = DIRS[along & 15][1] * 6;
            const r1 = room[round(y + dy) * W + round(x + dx)], r2 = room[round(y - dy) * W + round(x - dx)];
            if (r1 > r + 0.5 && r2 > r + 0.5) {
              const s = ray(t, x, y, axis, 6), hit = t[round(y + DIRS[axis][1] * s) * W + round(x + DIRS[axis][0] * s)];
              offer(hit === A ? 'ford' : 'choke', x, y, 12 - best + min(r1, r2) - r);
            }
          }
        }
      }
      if (r >= 2 && r <= 6 && x > 3 && y > 3 && x < W - 4 && y < H - 4) {
        let exits = 0, walls = 0;
        const free = [];
        for (let k = 0; k < 16; k += 2) { const q = ray(t, x, y, k, 9); free.push(q === 10); if (q === 10) exits++; else if (q < 100) walls++; }
        if (exits >= 1 && exits <= 3 && walls >= 4) {
          let arcs = 0;
          for (let k = 0; k < 8; k++) if (free[k] && !free[(k + 7) & 7]) arcs++;
          if (arcs === 1) offer('deadend', x, y, walls - exits + r * 0.5);
        }
      }
    }
    const sites = [];
    for (const kind in found) {
      const kept = [];
      for (const s of found[kind].sort((a, b) => b.score - a.score)) {
        if (kept.length >= 14) break;
        if (kept.every(o => dist(o.x, o.y, s.x, s.y) > 7)) kept.push(s);
      }
      sites.push(...kept);
    }
    return { room, sites };
  }

  // ---- Mission shapes ------------------------------------------------------------------
  // far: band of straight distance drop → target. safe: no armed enemy nearer the drop.
  const SHAPES = {
    push:   { name: 'Advance', text: 'Land at the edge and push inland', far: f => [max(24, f), f + 14], safe: 14 },
    centre: { name: 'Surrounded', text: 'You land in the middle, hostiles all around', far: () => [18, 30], safe: 15 },
    long:   { name: 'Long march', text: 'The target lies across the whole field', far: () => [40, 80], safe: 16 },
    loop:   { name: 'Circuit', text: 'A round trip through the field and back', far: f => [max(24, f), f + 12], safe: 14 },
    ambush: { name: 'Close drop', text: 'Short approach; contact comes early', far: () => [18, 23], safe: 14 },
  };

  // ---- Built places --------------------------------------------------------------------
  // Each writes into the grid around (x, y); (ux, uy) points from the drop toward it.
  function put(c, x, y, k) {
    x = round(x); y = round(y);
    if (!inside(x, y)) return;
    const i = y * W + x;
    if (shut(c.t[i]) && !c.wall[i]) return;
    c.t[i] = k; c.wall[i] = k === R ? 1 : 0;
  }
  const BUILT = {
    compound: { name: 'Walled compound', need: 6, build(c, x, y, ux, uy) {
      const r = c.int(6, 7), face = abs(ux) > abs(uy) ? (ux > 0 ? 0 : 1) : (uy > 0 ? 2 : 3);
      const gates = new Set([face, face ^ 1, (face + 2) & 3]);
      if (c.rand() < 0.5) gates.add((face + 2 & 3) ^ 1);
      for (let s = -r; s <= r; s++) [[-r, s], [r, s], [s, -r], [s, r]].forEach(([dx, dy], side) => {
        if (gates.has(side) && abs(s) <= 2) return;
        if (gates.has(side) && abs(s) === 3 && side === face) return;
        put(c, x + dx, y + dy, R);
      });
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(c, x + dx * (r - 1), y + dy * (r - 1), R);
    } },
    ruins: { name: 'Ruined blocks', need: 4, build(c, x, y) {
      const n = c.int(3, 5), a0 = c.rand() * 6;
      for (let k = 0; k < n; k++) {
        const a = a0 + k * 2 * PI / n, d = c.between(6, 8), bx = round(x + cos(a) * d), by = round(y + sin(a) * d);
        const sx = c.rand() < 0.5 ? 1 : -1, sy = c.rand() < 0.5 ? 1 : -1, l = c.int(2, 3);
        if (c.rand() < 0.4) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) put(c, bx + dx, by + dy, R);
        else for (let s = 0; s <= l; s++) { put(c, bx + sx * s, by, R); put(c, bx, by + sy * s, R); }
      }
    } },
    trenches: { name: 'Trench lines', need: 4, build(c, x, y, ux, uy) {
      // Snapped to an axis or diagonal so the berms read as dug lines.
      const a = round(atan2(uy, ux) / (PI / 4)) * PI / 4, fx = cos(a), fy = sin(a);
      for (let row = 0; row < 2; row++) {
        const d = 6 + row * 5, shift = row ? 6 : 2;
        for (let s = -8; s <= 8; s++) {
          const m = ((s + shift) % 9 + 9) % 9;
          if (m > 3) continue;
          const zig = m === 2 ? 1 : 0;
          put(c, x - fx * (d + zig) - fy * s, y - fy * (d + zig) + fx * s, R);
        }
      }
    } },
    bridge: { name: 'Bridge', need: 0, build() {} },
  };

  // A straight deck over the nearest narrow water to (x, y).
  function bridgeNear(c, x, y, reach = 16) {
    const { t } = c;
    let best = null;
    for (let j = max(3, y - reach); j < min(H - 3, y + reach); j++) for (let i = max(3, x - reach); i < min(W - 3, x + reach); i++) {
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        if (shut(t[j * W + i]) || t[(j + dy) * W + i + dx] !== A) continue;
        let n = 1;
        while (n < 10 && inside(i + dx * n, j + dy * n) && t[(j + dy * n) * W + i + dx * n] === A) n++;
        const ex = i + dx * (n + 1), ey = j + dy * (n + 1);
        if (n < 3 || n > 9 || !inside(ex, ey) || ex < 2 || ey < 2 || ex > W - 3 || ey > H - 3) continue;
        if (shut(t[(j + dy * n) * W + i + dx * n]) || shut(t[ey * W + ex])) continue;
        // Water on both flanks of the deck.
        const mx = i + dx * (n >> 1), my = j + dy * (n >> 1);
        if (t[(my + dx * 3) * W + mx + dy * 3] !== A || t[(my - dx * 3) * W + mx - dy * 3] !== A) continue;
        const score = dist(mx, my, x, y) + n;
        if (!best || score < best.score) best = { i, j, dx, dy, n, score, mx, my };
      }
    }
    if (!best) return null;
    const { i, j, dx, dy, n } = best;
    for (let s = -1; s <= n + 1; s++) for (let o = -1; o <= 1; o++) {
      const px = i + dx * s + dy * o, py = j + dy * s + dx * o;
      if (inside(px, py) && t[py * W + px] !== R) t[py * W + px] = D;
    }
    return [best.mx, best.my];
  }

  // ---- Choosing a template -------------------------------------------------------------
  const known = (table, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(table, k);
  function chooseLayout(job, biome, opts, rand) {
    const list = v => Array.isArray(v) ? v.filter(k => known(TEMPLATES, k)) : [];
    const avoid = list(opts.avoid), fresh = l => l.filter(k => !avoid.includes(k));
    const pick = l => l[floor(rand() * l.length)];
    const asked = list(opts.layouts);
    if (asked.length) return pick(fresh(asked).length ? fresh(asked) : asked);
    // The biome leads; layouts that also suit the job count three times.
    const bag = biome.flatMap(k => job.includes(k) ? [k, k, k] : [k]);
    const roll = rand();
    const pool = fresh(bag).length ? fresh(bag) : fresh(job).length ? fresh(job) : fresh(Object.keys(TEMPLATES));
    const from = pool.length ? pool : bag;
    return from[floor(roll * from.length)];
  }

  // ---- The plan for one contract ---------------------------------------------------------
  function plan({ rand, later, layout, biome, spec: jobSpec, opts }) {
    const spec = TEMPLATES[layout], climate = CLIMATE[biome] || CLIMATE.dust;
    const pick = l => l[floor(rand() * l.length)];
    const shape = known(SHAPES, opts.shape) ? opts.shape : pick(jobSpec.shapes || Object.keys(SHAPES));
    const form = SHAPES[shape];
    const aimed = Number.isFinite(opts.approach);
    const ax = aimed ? cos(opts.approach) : 0, ay = aimed ? sin(opts.approach) : 0;

    // Orientation. An aimed approach turns the template so its main axis runs inland.
    let swap = rand() < 0.3, fu = rand() < 0.5, fv = rand() < 0.5;
    if (aimed) {
      const alongX = abs(ax) >= abs(ay);
      if (layout === 'coastline') { swap = alongX; fv = alongX ? ax < 0 : ay < 0; } // come ashore from the sea side
      else if (layout !== 'archipelago') { swap = !alongX; fu = alongX ? ax > 0 : ay > 0; }
    }
    const c = canvas(rand, climate, { swap, fu, fv });
    const { t, wall } = c;
    let frame = pick(spec.frames);
    if (shape === 'centre' && frame !== 'full') frame = 'full';
    if (shape === 'long' && frame === 'elbow') frame = 'diagonal';
    grow(c, spec, frame);
    plant(c, spec);
    let { room, sites } = analyse(t);

    // Candidate tiles on a loose lattice.
    const lattice = [];
    for (let need = 3; need >= 1 && lattice.length < 40; need--) {
      lattice.length = 0;
      for (let y = 4; y < H - 4; y += 2) for (let x = 4 + (y >> 1 & 1); x < W - 4; x += 2) if (room[y * W + x] >= need) lattice.push([x, y]);
    }
    const idx = p => p[1] * W + p[0];
    const roomAt = p => room[idx(p)];
    const best = (list, score) => { let top = null, hi = -1e9; for (const p of list) { const s = score(p); if (s > hi) { hi = s; top = p; } } return top; };

    // Centre of the playable floor.
    let cx = 0, cy = 0;
    for (const p of lattice) { cx += p[0]; cy += p[1]; }
    const mid = [cx / lattice.length, cy / lattice.length];
    const edgeward = p => { const dx = (p[0] - mid[0]) / 32, dy = (p[1] - mid[1]) / 24; return sqrt(dx * dx + dy * dy); };
    const facing = p => { const dx = p[0] - 32, dy = p[1] - 24, d = sqrt(dx * dx + dy * dy) || 1; return (dx * ax + dy * ay) / d; };

    // Drop.
    let drop;
    const jitterOf = new Map(lattice.map(p => [p, rand()]));
    const jit = p => jitterOf.get(p) ?? 0.5;
    const roomy = lattice.filter(p => roomAt(p) >= 3.5 && p[0] > 4 && p[1] > 4 && p[0] < W - 5 && p[1] < H - 5);
    const drops = roomy.length > 20 ? roomy : lattice;
    if (shape === 'centre') drop = best(drops, p => -gap(p, aimed ? [mid[0] + ax * 5, mid[1] + ay * 5] : mid) + min(roomAt(p), 6) + jit(p) * 3);
    else if (aimed) drop = best(drops, p => ((p[0] - 32) * ax + (p[1] - 24) * ay) / 24 * 10 + facing(p) * 10 + jit(p) * 2);
    else if (shape === 'ambush') drop = best(drops, p => -abs(edgeward(p) - 0.45) * 10 + jit(p) * 6);
    else drop = best(drops, p => min(edgeward(p), shape === 'long' ? 1.2 : 0.75) * 10 + jit(p) * (shape === 'long' ? 3 : 6));
    drop = [...drop];
    let fromDrop = walks(t, idx(drop));

    const used = [];
    const spacing = p => { let d = 99; for (const s of used) d = min(d, gap(s, p)); return d; };
    const kindBonus = (s, likes) => { const k = likes ? likes.indexOf(s.kind) : -1; return k < 0 ? 0 : 6 - k * 2; };
    const band = (d, lo, hi) => d < lo ? (d - lo) * 3 : d > hi ? (hi - d) * 1.5 : 0;
    const pool = [...sites.map(s => Object.assign([s.x, s.y], { kind: s.kind })), ...lattice];

    // Target.
    const likes = jobSpec.ground || ['clearing'];
    let [lo, hi] = form.far(jobSpec.far);
    let reachMax = 0;
    for (const p of lattice) reachMax = max(reachMax, gap(p, drop));
    if (lo > reachMax - 4) lo = reachMax - 6;
    const wind = shape === 'ambush' || shape === 'centre' || rand() < 0.25 ? -0.5 : spec.wind * (shape === 'long' ? 1.3 : 1);
    const main = [...best(pool, p => {
      const d = gap(p, drop), w = fromDrop[idx(p)];
      if (w > 1e8) return -1e9;
      const ratio = w / max(d, 1);
      let s = band(d, lo, hi) + kindBonus(p, likes) + min(roomAt(p), p.kind === 'deadend' ? 3 : 5) * 0.8 + rand() * 4;
      s += wind * min(max(ratio - 1.05, 0), 0.5) * 12;
      if (w > 75) s -= (w - 75) * 0.5;
      if (ratio > 1.8) s -= 10 + (ratio - 1.8) * 40;
      if (shape === 'long') s += w * 0.25;
      if (p[0] < 5 || p[1] < 5 || p[0] > W - 6 || p[1] > H - 6) s -= 4;
      return s;
    })];
    used.push(main);

    const clearings = [], roads = [], built = [];
    // Irregular clearing: opens scrub and bites a little into walls.
    const clear = (p, r, hard = 2.5) => {
      const [x, y] = p, R2 = ceil(r * 1.4), a = rand() * PI, st = 0.75 + rand() * 0.5, ca = cos(a), sa = sin(a);
      for (let j = max(0, y - R2); j <= min(H - 1, y + R2); j++) for (let i = max(0, x - R2); i <= min(W - 1, x + R2); i++) {
        const k = j * W + i, dx = i - x, dy = j - y, u = (dx * ca + dy * sa) * st, v = (dy * ca - dx * sa) / st;
        const d = sqrt(u * u + v * v), edge = r * (1 + c.fine[k] * 0.9 + c.rough[k] * 0.5);
        if (t[k] === S && d <= edge) t[k] = G;
        else if (shut(t[k]) && !wall[k] && dx * dx + dy * dy <= hard * hard * (1 + c.fine[k])) t[k] = G;
      }
      clearings.push([x, y, r]);
    };
    clear(drop, 4.5, 3.6);
    const mainKind = sites.find(s => s.x === main[0] && s.y === main[1])?.kind;
    clear(main, 6, mainKind === 'deadend' ? 3 : 4.2);

    const span = gap(drop, main) || 1, ux = (main[0] - drop[0]) / span, uy = (main[1] - drop[1]) / span;

    // Built place at the target, before anything stands there.
    const raise = (p, kinds) => {
      // Face the way the route actually arrives.
      let from = drop;
      for (let i = idx(p), n = 0; fromDrop[i] > 0 && fromDrop[i] < 1e8 && n < 14; n++) {
        let nx = i;
        for (const [dx, dy] of N8) { const x = X(i) + dx, y = Y(i) + dy; if (inside(x, y) && fromDrop[y * W + x] < fromDrop[nx]) nx = y * W + x; }
        if (nx === i) break;
        from = at(i = nx);
      }
      if (gap(from, p) < 4) from = drop;
      const d = gap(from, p) || 1;
      for (const kind of kinds) {
        if (kind === 'bridge') {
          const b = bridgeNear(c, p[0], p[1]);
          if (b && gap(b, drop) > 6) { built.push(['bridge', ...b]); return; }
          continue;
        }
        if (roomAt(p) < BUILT[kind].need && kind !== kinds[kinds.length - 1]) continue;
        const before = t.slice(), walls = wall.slice();
        BUILT[kind].build(c, p[0], p[1], (p[0] - from[0]) / d, (p[1] - from[1]) / d);
        let n = 0;
        for (let i = 0; i < N; i++) {
          if (t[i] === before[i]) continue;
          if (dist(X(i), Y(i), drop[0], drop[1]) < 8 || used.some(s => s !== p && dist(X(i), Y(i), s[0], s[1]) < 4)) { t[i] = before[i]; wall[i] = walls[i]; }
          else n++;
        }
        if (n >= 6) { built.push([kind, p[0], p[1]]); return; }
        t.set(before); wall.set(walls);
      }
    };
    const order = k => { const l = spec.built.slice(), s = floor(rand() * l.length); return [...l.slice(s), ...l.slice(0, s)].filter(b => !(k === 'deadend' && b === 'compound')); };
    const kinds = jobSpec.built ? [...jobSpec.built.filter(b => spec.built.includes(b)), ...order(mainKind)] : order(mainKind);
    raise(main, mainKind === 'deadend' ? kinds.filter(b => b !== 'compound') : kinds);
    join(t, c.mask, idx(drop), 60, wall);
    room = away(i => shut(t[i]), true);
    fromDrop = walks(t, idx(drop));
    const live = pool.filter(p => fromDrop[idx(p)] < 1e8 && (p.kind || roomAt(p) >= 2.4));
    const cands = live.length > 20 ? live : lattice.filter(p => fromDrop[idx(p)] < 1e8);

    // The walking route to the target, for "part of the way there".
    const trail = [idx(main)];
    for (let i = idx(main), n = 0; fromDrop[i] > 0 && n < 400; n++) {
      let nx = i;
      for (const [dx, dy] of N8) { const x = X(i) + dx, y = Y(i) + dy; if (inside(x, y) && fromDrop[y * W + x] < fromDrop[nx]) nx = y * W + x; }
      if (nx === i) break;
      trail.push(i = nx);
    }
    trail.reverse();

    const safe = form.safe;
    const nearest = (p, ok = () => true) => {
      const x0 = lim(round(p[0]), 2, W - 3), y0 = lim(round(p[1]), 2, H - 3);
      for (let r = 0; r < 64; r++) {
        let top = null, hi = 1e9;
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (max(abs(dx), abs(dy)) !== r) continue;
          const x = x0 + dx, y = y0 + dy;
          if (x < 2 || y < 2 || x > W - 3 || y > H - 3 || fromDrop[y * W + x] > 1e8) continue;
          const q = [x, y];
          if (!ok(q)) continue;
          const d = dx * dx + dy * dy;
          if (d < hi) { hi = d; top = q; }
        }
        if (top) return top;
      }
      return null;
    };

    // A tile `q` of the way along the route and `side` tiles off it.
    const f = (q, side) => {
      const total = fromDrop[idx(main)], want = max(total * q, min(total, safe + 2));
      let k = trail.findIndex(i => fromDrop[i] >= want);
      if (k < 0) k = trail.length - 1;
      const p = at(trail[k]), a = at(trail[max(0, k - 4)]), b = at(trail[min(trail.length - 1, k + 4)]);
      const l = gap(a, b) || 1;
      return [p[0] - (b[1] - a[1]) / l * side, p[1] + (b[0] - a[0]) / l * side];
    };

    const ensure = p => { // cut through only if something closed the way
      if (fromDrop[idx(p)] < 1e8) return;
      cut(t, route(idx(p), i => fromDrop[i] < 1e8, cutCost(t, c.mask)), 1, wall);
      fromDrop = walks(t, idx(drop));
    };
    const site = (p, r = 4) => {
      const floorD = min(safe, span * 0.7);
      const q = nearest(p, s => gap(s, drop) >= floorD && roomAt(s) >= 1.9) || nearest(p) || [...main];
      if (r >= 3 && !clearings.some(o => gap(o, q) < 5)) clear(q, min(r, 3.5), 1.5);
      ensure(q);
      return q;
    };
    // A post on the way in: the pass or ford nearest that share of the route.
    const post = q => {
      const total = fromDrop[idx(main)];
      const p = best(cands.filter(s => s.kind === 'choke' || s.kind === 'ford'), s => {
        const w = fromDrop[idx(s)] / total, off = min(...trail.filter((_, k) => k % 3 === 0).map(i => gap(at(i), s)));
        if (gap(s, drop) < min(safe + 1, span * 0.7) || gap(s, main) < 7 || w > 0.9) return -1e9;
        return -abs(w - q) * 20 - off * 0.8;
      });
      if (p && gap(p, drop) >= min(safe + 1, span * 0.7) && gap(p, main) >= 7 && fromDrop[idx(p)] / total <= 0.9) { used.push([...p]); return [...p]; }
      const s = site(f(q, 0), 4); used.push(s); return s;
    };

    // Loop: stops around a ring through drop and target.
    const ringC = [(drop[0] + main[0]) / 2, (drop[1] + main[1]) / 2], turnBy = rand() < 0.5 ? 1 : -1;
    const a0 = atan2(drop[1] - ringC[1], drop[0] - ringC[0]);
    const onRing = (share, r = max(12, span / 2)) => [ringC[0] + cos(a0 + turnBy * share * 2 * PI) * r, ringC[1] + sin(a0 + turnBy * share * 2 * PI) * r];

    const choose = (score, likes2) => {
      const p = best(cands, s => score(s) + kindBonus(s, likes2) + min(roomAt(s), 5) * 0.5 + later() * 3 - (s[0] < 4 || s[1] < 4 || s[0] > W - 5 || s[1] > H - 5 ? 5 : 0));
      const q = [...p];
      used.push(q);
      return q;
    };
    const fit = (d, need) => d >= need ? 0 : (d - need) * 4;

    const majors = [main];
    const spread = (n, safeD) => {
      const out = [main], far = max(min(safeD, 16), safe + 1);
      const b0 = atan2(main[1] - drop[1], main[0] - drop[0]);
      for (let k = 1; k < n; k++) {
        let aim = null;
        if (shape === 'centre') { const a = b0 + k * 2 * PI / n; aim = [drop[0] + cos(a) * 21, drop[1] + sin(a) * 21]; }
        if (shape === 'loop') aim = onRing(k % 2 ? 0.25 + (k > 2 ? 0.08 : 0) : 0.75 - (k > 2 ? 0.08 : 0), max(14, span / 2));
        const p = choose(s => {
          const d = gap(s, drop);
          let v = fit(d, far) + fit(spacing(s), 12) + min(spacing(s), 20) * 0.3;
          if (aim) v -= gap(s, aim) * 0.8;
          else if (shape === 'ambush') v += band(d, far, 30);
          else if (shape === 'long') v += d * 0.2;
          else v += band(d, far + 2, 48) + fit(gap(s, main), 14);
          if (fromDrop[idx(s)] > 85) v -= 8;
          return v;
        }, jobSpec.ground || ['clearing']);
        clear(p, 4.5, 3);
        if (k === 1 && rand() < 0.5) { raise(p, order().filter(b => b !== 'compound')); join(t, c.mask, idx(drop), 40, wall); room = away(i => shut(t[i]), true); fromDrop = walks(t, idx(drop)); for (const s of used) ensure(s); }
        out.push(p); majors.push(p);
      }
      return out;
    };

    // `away` keeps the old meaning; `role` bends it to the mission shape.
    const awayFrom = (from, need, safeD, role) => {
      const floorD = role === 'wave' ? max(safeD, safe) : max(min(safeD, 16), role === 'lift' ? 8 : safe);
      return choose(s => {
        const d = gap(s, drop), e = gap(s, from);
        let v = fit(e, need) + fit(d, floorD) + fit(spacing(s), 9);
        if (role === 'lift' && shape === 'loop') v = fit(e, need) + band(d, 8, 14) * 1.5 + fit(spacing(s), 8);
        else if (role === 'lift' || role === 'other') { v += band(e, need, need + 12); if (shape === 'centre') v -= gap(s, [2 * drop[0] - main[0], 2 * drop[1] - main[1]]) * 0.5; }
        else if (role === 'wave') v += band(e, need, need + 10);
        else v += band(e, need, need + 14);
        return v;
      }, role === 'lift' ? ['clearing'] : role === 'other' ? ['clearing', 'deadend'] : null);
    };
    const major = (p, r) => { clear(p, r, 3); ensure(p); majors.push(p); return p; };
    const sideSite = likes2 => {
      const p = choose(s => {
        const d = gap(s, drop);
        return fit(d, 15) + fit(spacing(s), 10) + band(d, 15, shape === 'ambush' ? 30 : 42) + (fromDrop[idx(s)] > 80 ? -8 : 0);
      }, likes2 || ['deadend', 'clearing']);
      clear(p, 3, 2);
      return p;
    };

    // Start tiles: a loose knot inside the drop clearing.
    const start = [];
    for (const [dx, dy] of [[-1, -1], [1, 1], [-1, 2], [2, -1], [0, 0], [-2, 0], [0, -2], [2, 2], [-2, 2], [2, -2], [0, 3], [3, 0]]) {
      const p = [drop[0] + dx, drop[1] + dy];
      if (start.length < 4 && inside(...p) && fromDrop[idx(p)] < 6 && start.every(s => gap(s, p) >= 2)) start.push(p);
    }
    while (start.length < 4) start.push(nearest(drop, p => start.every(s => gap(s, p) >= 1)));

    // Free tile near `p` for one unit.
    const taken = start.map(s => [s[0], s[1], 1.5]);
    let held = !!jobSpec.hold; // main stays free until its building is down
    const place = (p, size, armed, fixed) => {
      // The first building asked for on a main site stands on it.
      if (fixed && !armed && size >= 2 && majors.some(s => s[0] === p[0] && s[1] === p[1]) && !taken.some(o => o[0] === p[0] && o[1] === p[1])) {
        taken.push([p[0], p[1], size]);
        if (p[0] === main[0] && p[1] === main[1]) held = false;
        return [p[0], p[1]];
      }
      const keep = armed ? safe - 1 : 6;
      const x0 = lim(round(p[0]), 1, W - 2), y0 = lim(round(p[1]), 1, H - 2), spin = floor(later() * 16);
      for (let pass = 0; pass < 3; pass++) for (let r = 0; r < (pass ? 40 : 12); r++) {
        const steps = r ? min(24, 6 + r * 3) : 1;
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * 2 * PI + spin + r, x = round(x0 + cos(a) * r), y = round(y0 + sin(a) * r);
          if (x < 2 || y < 2 || x > W - 3 || y > H - 3) continue;
          const i = y * W + x;
          if (fromDrop[i] > 1e8) continue;
          if (pass === 0 && room[i] < (fixed ? min(2.5, size) : 1.4)) continue;
          if (pass === 0 && held && dist(x, y, main[0], main[1]) < 4) continue;
          if (pass < 2 && dist(x, y, drop[0], drop[1]) < keep) continue;
          let free = true;
          for (const o of taken) if (abs(o[0] - x) < 4 && abs(o[1] - y) < 4 && dist(o[0], o[1], x, y) < max(size, o[2]) * (pass === 2 ? 0.5 : 1)) { free = false; break; }
          if (!free) continue;
          // Not through a wall from where it was asked for.
          if (pass === 0 && r > 2 && !clearLine(x0, y0, x, y)) continue;
          taken.push([x, y, size]);
          if (fixed) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (t[i + dy * W + dx] === S) t[i + dy * W + dx] = G;
          return [x, y];
        }
      }
      return [...main];
    };
    const clearLine = (x0, y0, x1, y1) => {
      const n = ceil(dist(x0, y0, x1, y1) * 1.5);
      for (let s = 1; s < n; s++) if (shut(t[round(y0 + (y1 - y0) * s / n) * W + round(x0 + (x1 - x0) * s / n)])) return false;
      return true;
    };

    // Roads: cheapest ground between the main sites.
    const layRoads = () => {
      const net = new Uint8Array(N);
      const costs = new Float32Array(N);
      const roadCost = i => {
        const v = t[i];
        if (v === R) return 0;
        if (v === A) return 60;
        if (v === D) return 1;
        return (v === S ? 4 : 2) + (room[i] < 2 ? 3 : room[i] < 3 ? 1 : 0) + (spec.square ? 0 : (c.rough[i] + 0.5) * 3);
      };
      const price = i => costs[i];
      const lay = (a, b, join2) => {
        for (let i = 0; i < N; i++) costs[i] = roadCost(i);
        const path = route(idx(a), i => i === idx(b) || (join2 && net[i] === 1), price, idx(b), !spec.square);
        if (path.length < 6) return;
        for (const i of path) net[i] = 1;
        // Smoothed, so the road bends instead of stepping.
        const pts = path.map(at).map((p, k, l) => {
          let sx = 0, sy = 0, n = 0;
          const r = spec.square ? 0 : min(3, k, l.length - 1 - k);
          for (let o = -r; o <= r; o++) { sx += l[k + o][0]; sy += l[k + o][1]; n++; }
          return [sx / n, sy / n];
        });
        const paint = (x, y, r) => {
          for (let j = floor(y - r); j <= ceil(y + r); j++) for (let i = floor(x - r); i <= ceil(x + r); i++) {
            if (!inside(i, j) || dist(i, j, x, y) > r || t[j * W + i] === R || dist(i, j, drop[0], drop[1]) < 2.5) continue;
            t[j * W + i] = D;
          }
        };
        path.forEach((i, k) => { paint(pts[k][0], pts[k][1], 1.05); if (t[i] === A) paint(X(i), Y(i), 1.5); });
        roads.push([...a, ...at(path[path.length - 1])]);
      };
      if (shape === 'loop') {
        const stops = majors.slice();
        if (stops.length < 3) {
          const p = choose(s => -gap(s, onRing(0.25, max(13, span / 2))) + fit(gap(s, drop), 10) + fit(gap(s, main), 10), ['clearing']);
          stops.push(p);
          if (stops.length < 3) stops.push(choose(s => -gap(s, onRing(0.75, max(13, span / 2))) + fit(gap(s, drop), 10) + fit(gap(s, main), 10), ['clearing']));
        }
        const ang = p => ((atan2(p[1] - ringC[1], p[0] - ringC[0]) - a0) * turnBy % (2 * PI) + 2 * PI) % (2 * PI);
        stops.sort((p, q) => ang(p) - ang(q));
        const ringStops = [drop, ...stops.slice(0, 4), drop];
        for (let k = 0; k + 1 < ringStops.length; k++) lay(ringStops[k], ringStops[k + 1], false);
        return;
      }
      lay(drop, main, false);
      for (const p of majors.slice(1, 3)) lay(p, main, shape !== 'centre');
      if (majors.length === 1 && rand() < (biome === 'dust' ? 0.9 : 0.45)) {
        // A branch off toward the far side of the field.
        const p = best(cands, s => min(gap(s, drop), gap(s, main)) + (s.kind === 'clearing' ? 4 : 0) + rand() * 5);
        if (p) lay([...p], main, true);
      }
    };

    const finish = spots => {
      layRoads();
      if (count(t, R) > 1050) capRock(c, 1050);
      // Last word on reachability.
      const home = idx(start[0]);
      let seen = walks(t, home);
      for (const p of spots) if (seen[idx(p)] > 1e8) {
        if (shut(t[idx(p)])) { t[idx(p)] = G; wall[idx(p)] = 0; }
        cut(t, route(idx(p), i => seen[i] < 1e8, cutCost(t, c.mask)), 1, wall);
        seen = walks(t, home);
      }
      join(t, c.mask, home, 1e9, wall);
      const zone = zoneFor(biome, c, drop, spots);
      const kept = sites.filter(s => !shut(t[s.y * W + s.x]) && (used.some(u => gap(u, [s.x, s.y]) < 3) || s.kind !== 'clearing')).slice(0, 24);
      return { roads, clearings, landform: { tiles: pack(t, zone, wall), biome, frame,
        sites: kept.map(s => [s.kind, s.x, s.y]), built } };
    };

    return { shape, drop, start, main, f, site, post, spread, away: awayFrom, major, sideSite, place, finish,
      keepClear: p => taken.push([p[0], p[1], 2.5]), flip: turnBy };
  }

  // Ground the biome's rule acts on, where that is not a terrain kind of its own.
  function zoneFor(biome, c, drop, spots) {
    const { t } = c, zone = new Uint8Array(N);
    const n = noise(5, c.rand);
    if (biome === 'marsh') {
      const wet = away(i => t[i] === A);
      for (let i = 0; i < N; i++) if (t[i] === G) {
        const v = n(X(i), Y(i));
        if (wet[i] <= 1 + v * 3.5 || v > 0.8) zone[i] = 1;
      }
    } else if (biome === 'foundry') {
      const score = field((x, y) => n(x, y) + c.fine[y * W + x] * 0.3), bar = quantile(t, score, 0.84);
      for (let i = 0; i < N; i++) if (t[i] === G && score[i] > bar) zone[i] = 1;
      for (const p of [drop, ...spots]) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++)
        if (inside(p[0] + dx, p[1] + dy) && dx * dx + dy * dy <= (p === drop ? 9 : 5)) zone[p[1] * W + p[0] + dx] = 0;
    } else if (biome === 'coast') {
      const wet = away(i => t[i] === A);
      for (let i = 0; i < N; i++) if (t[i] === G && wet[i] <= 2.5 + n(X(i), Y(i)) * 3) zone[i] = 1;
    }
    return zone;
  }

  return { TEMPLATES, SHAPES, BUILT, chooseLayout, plan, unpack, known };
})();

// Closes a plan once every unit and objective is placed: wear, roads, last reachability pass.
function landformFinish(land, c, opts) {
  const rows = [...c.spawns, ...c.events.flatMap(e => e.spawns || [])];
  if (opts.wear > 0 && Number.isFinite(opts.wear) && opts.wear !== 1)
    for (const r of rows) if (UNIT_TYPES[r[0]].kind !== 'structure') c.order(r, { hull: (r[5]?.hull || 1) * opts.wear });
  const spots = [...land.start, land.main, ...rows.flatMap(r => [[r[1], r[2]], ...(r[5]?.route || [])]),
    ...c.objectives.flatMap(o => [...(o.at ? [o.at] : []), ...(o.points || []), ...(o.intel || [])]),
    ...c.events.flatMap(e => [...(e.march ? [e.march] : []), ...(e.crates || [])])];
  const map = land.finish(spots);
  if (opts.intel) map.landform.charted = true;
  return map;
}

function landformIntel(land, shape) {
  const form = LANDFORM.SHAPES[shape], rule = FIELDCRAFT[land.biome]?.rule;
  const works = [...new Set(land.built.map(([k]) => LANDFORM.BUILT[k].name.toLowerCase()))];
  return [
    [form.name, form.text + (works.length ? `. Works: ${works.join(', ')}` : '')],
    ...(rule ? [[rule.name, rule.text]] : []),
    ...(land.charted ? [['Charted', 'The whole field is mapped before you land']] : []),
  ];
}
