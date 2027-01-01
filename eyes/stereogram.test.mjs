// node --test eyes/stereogram.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { distance, enclosed, heights, render, wallGap } from './stereogram.js';

const W = 900, H = 120, N = 8, P = Math.round(W / N), depth = 0.2;
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const tile = { w: P, h: H, data: Uint8ClampedArray.from({ length: P * H * 4 }, () => rand() * 256) };

// Do what two eyes do: at each point, find the spacing at which left and right agree best.
function see(img, x, y, r = 11) {
  let best = Infinity, gap = 0;
  for (let g = Math.floor(P * (1 - depth)) - 6; g <= P + 6; g++) {
    let sum = 0;
    const a = x - (g >> 1), b = a + g;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -r; dx <= r; dx++) for (let c = 0; c < 3; c++)
      sum += Math.abs(img[((y + dy) * W + a + dx) * 4 + c] - img[((y + dy) * W + b + dx) * 4 + c]);
    if (sum < best) { best = sum; gap = g; }
  }
  return gap;
}

const box = { w: W / 2, h: H / 2, data: new Float32Array(W * H / 4) };
for (let y = 0; y < box.h; y++) for (let x = 150; x < 300; x++) box.data[y * box.w + x] = 1;      // 300..600 on the page

for (const cross of [false, true]) test(`a raised square is there to be seen, ${cross ? 'crossed' : 'parallel'}`, () => {
  const img = render({ width: W, rows: H, map: box, tile, depth, cross });
  const wall = wallGap(P, depth, cross), near = cross ? P : P * (1 - depth);
  for (const y of [20, 60, 100]) {
    for (const x of [100, 180, 250, 650, 720, 800]) assert.ok(Math.abs(see(img, x, y) - wall) <= 1, `wall at ${x}: ${see(img, x, y)}`);
    for (const x of [330, 400, 450, 500, 570]) assert.ok(Math.abs(see(img, x, y) - near) <= 1, `square at ${x}: ${see(img, x, y)}`);
  }
  assert.ok(near < wall !== cross);
});

test('a slope comes out as a slope', () => {
  const ramp = { ...box, data: box.data.map((_, i) => (i % box.w) / box.w) };
  const img = render({ width: W, rows: H, map: ramp, tile, depth });
  for (const x of [150, 300, 450, 600, 750]) assert.ok(Math.abs(see(img, x, 60, 7) - P * (1 - depth * x / W)) <= 1.5);
});

test('distance, and filling a loop with a small gap in it', () => {
  const w = 60, h = 60, m = new Uint8Array(w * h);
  for (let i = 10; i < 50; i++) m[10 * w + i] = m[49 * w + i] = m[i * w + 10] = m[i * w + 49] = 1;
  for (let i = 27; i < 32; i++) m[10 * w + i] = 0;
  assert.equal(distance(w, h, i => !m[i])[30 * w + 30], 19);
  const inside = enclosed(w, h, m);
  assert.equal(inside[30 * w + 30], 1);
  assert.equal(inside[5 * w + 30], 0);
  assert.equal(inside[30 * w + 5], 0);
  const flat = heights(w, h, m, { fill: true }), round = heights(w, h, m, { fill: true, round: true });
  assert.deepEqual([flat[30 * w + 10], flat[30 * w + 30], flat[0]], [1, 0.5, 0]);
  assert.ok(round[30 * w + 30] > round[30 * w + 14] && round[0] === 0);
});
