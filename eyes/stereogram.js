// The arithmetic behind the page: a shape becomes a height map, and the height
// map decides how far apart the pattern repeats. No DOM in here, so node can test it.

// Squared distance from every cell to the nearest cell where on(i) is false
// (Felzenszwalb & Huttenlocher), square-rooted on the way out.
export function distance(w, h, on) {
  const INF = 1e12, n = Math.max(w, h), g = new Float64Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = on(i) ? INF : 0;
  const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const pass = (start, step, len) => {
    for (let q = 0; q < len; q++) f[q] = g[start + q * step];
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s;
      do { const r = v[k]; s = (f[q] + q * q - f[r] - r * r) / (2 * q - 2 * r); } while (s <= z[k] && --k >= 0);
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      g[start + q * step] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) pass(x, w, h);
  for (let y = 0; y < h; y++) pass(y * w, 1, w);
  return Float32Array.from(g, Math.sqrt);
}

// Everything a closed line goes round, forgiving gaps of up to 2 * gap cells.
export function enclosed(w, h, mask, gap = 4) {
  const near = distance(w, h, i => !mask[i]);          // how far to the nearest line
  const out = new Uint8Array(w * h), todo = [];
  const visit = i => { if (!out[i] && near[i] > gap) { out[i] = 1; todo.push(i); } };
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  while (todo.length) {
    const i = todo.pop(), x = i % w;
    if (x) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
  }
  const back = distance(w, h, i => !out[i]);           // undo the swelling
  return Uint8Array.from(mask, (m, i) => !m && back[i] > gap + 1 ? 1 : 0);
}

// mask (0/1 per cell) to height (0 is the wall, 1 is nearest the viewer).
export function heights(w, h, mask, { round = false, fill = false } = {}) {
  const inside = fill ? enclosed(w, h, mask) : new Uint8Array(w * h);
  const filled = inside.includes(1);
  if (!round) return Float32Array.from(mask, (m, i) => m ? 1 : inside[i] * 0.5);
  const dome = on => {
    const d = distance(w, h, on);
    let top = 1;
    for (const v of d) if (v > top && v < 1e5) top = v;
    return d.map(v => v ? Math.sqrt(1 - (1 - Math.min(1, v / top)) ** 2) : 0);
  };
  const body = dome(i => mask[i] || inside[i]);
  if (!filled) return body.map(v => v ? 0.3 + 0.7 * v : 0);
  const line = dome(i => mask[i]);
  return body.map((v, i) => v ? 0.25 + 0.45 * v + 0.3 * line[i] : 0);
}

// How far apart the pattern repeats for the wall itself: what the two dots show.
export const wallGap = (period, depth, cross) => cross ? period * (1 - depth) : period;

// Draws the stereogram. Every point of the surface is seen by both eyes, so the
// two places on the page where their sight lines land must be the same colour.
// Each row links those pairs, dropping the ones a nearer surface hides, then
// spreads the pattern outwards from the middle along the links. `over` splits
// each pixel so slopes come out smooth. After Andrew Steer's algorithm.
//   map: {w, h, data 0..1}   tile: {w, h, data rgba}, repeating both ways
export function render({ width, rows, map, tile, depth, cross = false, over = 4 }) {
  const out = new Uint8ClampedArray(width * rows * 4);
  const W = width * over, P = tile.w * over;
  const left = new Int32Array(W), right = new Int32Array(W), at = new Int32Array(W);
  const strip = new Float32Array(P * 3);
  const start = (W - P) >> 1;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < W; x++) left[x] = right[x] = x;
    const my = Math.min(map.h - 1, Math.floor(y * map.h / rows)) * map.w;

    for (let x = 0; x < W; x++) {
      const fx = Math.min(map.w - 1.001, Math.max(0, (x + 0.5) * map.w / W - 0.5)), ix = fx | 0;
      let z = map.data[my + ix]; z += (map.data[my + ix + 1] - z) * (fx - ix);
      const gap = Math.round(P * (1 - depth * (cross ? 1 - z : z)));
      const l = x - (gap >> 1), r = l + gap;
      if (l < 0 || r >= W) continue;
      // Parallel viewing: a shorter gap is nearer and wins. Crossed: a longer one.
      const ol = left[r], or = right[l];
      const wins = (a, b) => cross ? a > b : a < b;
      if (ol !== r && !wins(gap, r - ol)) continue;
      if (or !== l && !wins(gap, or - l)) continue;
      if (ol !== r) right[ol] = ol;
      if (or !== l) left[or] = or;
      left[r] = l; right[l] = r;
    }

    let linked = -9;
    for (let x = start; x < W; x++) {
      if (left[x] === x || left[x] < start) at[x] = linked === x - 1 ? (at[x - 1] + 1) % P : (x - start) % P;
      else { at[x] = at[left[x]]; linked = x; }
    }
    linked = -9;
    for (let x = start - 1; x >= 0; x--) {
      if (right[x] === x) at[x] = linked === x + 1 ? (at[x + 1] + P - 1) % P : (x - start + P * 64) % P;
      else { at[x] = at[right[x]]; linked = x; }
    }

    const ty = (y % tile.h) * tile.w * 4;
    for (let i = 0; i < P; i++) {
      const f = (i + 0.5) / over - 0.5 + tile.w, a = Math.floor(f), t = f - a;
      const p = ty + (a % tile.w) * 4, q = ty + ((a + 1) % tile.w) * 4;
      for (let c = 0; c < 3; c++) strip[i * 3 + c] = tile.data[p + c] * (1 - t) + tile.data[q + c] * t;
    }
    for (let x = 0, o = y * width * 4; x < width; x++, o += 4) {
      let R = 0, G = 0, B = 0;
      for (let k = x * over; k < (x + 1) * over; k++) { const s = at[k] * 3; R += strip[s]; G += strip[s + 1]; B += strip[s + 2]; }
      out[o] = R / over; out[o + 1] = G / over; out[o + 2] = B / over; out[o + 3] = 255;
    }
  }
  return out;
}
