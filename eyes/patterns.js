// Tiles for the surface of the picture. Each is w wide and wraps left to right and
// top to bottom. Busy on purpose: the eyes can only measure what has detail in it.

function random(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function sheet(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return c.getContext('2d', { willReadFrequently: true });
}
// draw once at x, y and again wherever it hangs over an edge
function wrap(g, w, h, x, y, reach, draw) {
  for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
    const X = x + dx, Y = y + dy;
    if (X < -reach || X > w + reach || Y < -reach || Y > h + reach) continue;
    g.save(); g.translate(X, Y); draw(g); g.restore();
  }
}
// n marks scattered over a ground colour
function scatter(ground, each, reach, mark) {
  return (w, h, seed) => {
    const g = sheet(w, h), r = random(seed);
    g.fillStyle = ground; g.fillRect(0, 0, w, h);
    for (let n = w * h / each, i = 0; i < n; i++) wrap(g, w, h, r() * w, r() * h, reach, mark(r, i / n));
    return g.getImageData(0, 0, w, h);
  };
}
const pick = (r, list) => list[r() * list.length | 0];

export const patterns = {
  leaves: scatter('#10241c', 42, 30, r => {
    const a = r() * 6.28, s = 9 + r() * 15, hue = 85 + r() * 75, l = 12 + r() * 46;
    return g => {
      g.rotate(a);
      g.beginPath(); g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * 0.75, s, 0); g.quadraticCurveTo(0, s * 0.75, -s, 0);
      g.fillStyle = `hsl(${hue} 38% ${l}%)`; g.fill();
      g.strokeStyle = `hsl(${hue} 45% ${l + 20}%)`; g.lineWidth = 1.3; g.beginPath(); g.moveTo(-s, 0); g.lineTo(s * 0.9, 0); g.stroke();
    };
  }),
  confetti: scatter('#f4efe6', 48, 16, r => {
    const a = r() * 6.28, s = 4 + r() * 8, c = pick(r, ['#e4572e', '#f3a712', '#2e86ab', '#1b3a4b', '#a8c686', '#d64577', '#fffdf7']), round = r() < 0.45;
    return g => { g.rotate(a); g.fillStyle = c; g.beginPath(); round ? g.arc(0, 0, s * 0.7, 0, 7) : g.rect(-s, -s * 0.4, s * 2, s * 0.8); g.fill(); };
  }),
  pebbles: scatter('#2b2725', 46, 20, (r, t) => {
    const a = r() * 6.28, s = 15 - t * 8 + r() * 3, k = 0.65 + r() * 0.35, h = pick(r, [22, 30, 38, 205, 215]), l = 32 + r() * 46;
    return g => {
      g.fillStyle = '#1b1817b0'; g.beginPath(); g.ellipse(1.5, 2.5, s, s * k, a, 0, 7); g.fill();
      const f = g.createRadialGradient(-s * 0.35, -s * 0.35, 1, 0, 0, s);
      f.addColorStop(0, `hsl(${h} 20% ${l + 16}%)`); f.addColorStop(1, `hsl(${h} 24% ${l - 16}%)`);
      g.fillStyle = f; g.beginPath(); g.ellipse(0, 0, s, s * k, a, 0, 7); g.fill();
    };
  }),
  threads: scatter('#1a1b41', 60, 44, r => {
    const a = (r() - 0.5) * 1.5, s = 14 + r() * 24, b = (r() - 0.5) * 34, c = pick(r, ['#ff6b6b', '#ffd6a5', '#6a8dff', '#2ec4b6', '#f8f4ff', '#8e4bc7', '#1a1b41']), lw = 2 + r() * 3.5;
    return g => { g.rotate(a); g.strokeStyle = c; g.lineWidth = lw; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -s); g.bezierCurveTo(b, -s / 3, -b, s / 3, 0, s); g.stroke(); };
  }),
  static: (w, h, seed) => {
    const g = sheet(w, h), r = random(seed), cols = Math.round(w / 4), rows = Math.round(h / 4);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const x0 = Math.round(x * w / cols), y0 = Math.round(y * h / rows), v = r() ** 0.8 * 255 | 0;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x0, y0, Math.round((x + 1) * w / cols) - x0, Math.round((y + 1) * h / rows) - y0);
    }
    return g.getImageData(0, 0, w, h);
  }
};

// Any picture as a tile: shrunk so that `zoom` tiles make its width, its edges
// dissolved into each other so the joins do not show.
export function pictureTile(pic, w, h, zoom, speckle, seed) {
  const pw = pic.naturalWidth || pic.width, ph = pic.naturalHeight || pic.height;
  let mx = Math.round(w * 0.2);
  const dw = (w + mx) * zoom, dh = dw * ph / pw, my = Math.round(Math.min(mx, dh * 0.2));
  const th = Math.max(8, Math.min(h, Math.floor(dh) - my)), g = sheet(w + mx, th + my);
  g.fillStyle = '#fff'; g.fillRect(0, 0, w + mx, th + my);                 // behind transparent pictures
  g.imageSmoothingQuality = 'high';
  g.drawImage(pic, (w + mx - dw) / 2, (th + my - dh) / 2, dw, dh);
  const s = g.getImageData(0, 0, w + mx, th + my).data, out = new ImageData(w, th), d = out.data, sw = w + mx;
  for (let y = 0; y < th; y++) for (let x = 0; x < w; x++) {
    const tx = x < mx ? x / mx : 1, ty = y < my ? y / my : 1, o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      const row = yy => { const p = (yy * sw + x) * 4 + c; return tx < 1 ? s[p] * tx + s[p + w * 4] * (1 - tx) : s[p]; };
      d[o + c] = ty < 1 ? row(y) * ty + row(y + th) * (1 - ty) : row(y);
    }
    d[o + 3] = 255;
  }
  return speckle ? grain(out, speckle, seed) : out;
}

// Speckle, laid on thickest where the picture is plain (skies, walls), since the
// eyes have nothing else to hold on to there.
function grain(img, amount, seed) {
  const { width: w, height: h, data: d } = img, r = random(seed), lum = new Float32Array(w * h), busy = new Float32Array(w * h);
  for (let i = 0; i < lum.length; i++) lum[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) busy[y * w + x] = Math.abs(lum[y * w + x] - lum[y * w + (x + 4) % w]);
  const blur = (from, n, step, lines, hop) => {                            // running mean, wrapping
    const to = new Float32Array(from.length), k = Math.min(7, n - 1 >> 1);
    for (let j = 0; j < lines; j++) {
      const at = i => from[j * hop + ((i % n + n) % n) * step];
      let sum = 0; for (let i = -k; i <= k; i++) sum += at(i);
      for (let i = 0; i < n; i++) { to[j * hop + i * step] = sum / (2 * k + 1); sum += at(i + k + 1) - at(i - k); }
    }
    return to;
  };
  const local = blur(blur(busy, w, 1, h, w), h, w, w, 1);
  const cols = Math.ceil(w / 3), dots = Float32Array.from({ length: cols * Math.ceil(h / 3) }, () => r() * 2 - 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, n = dots[(y / 3 | 0) * cols + (x / 3 | 0)] * amount * 150 * (0.25 + 0.75 * Math.max(0, 1 - local[i] / 26));
    for (let c = 0; c < 3; c++) d[i * 4 + c] += n;
  }
  return img;
}
