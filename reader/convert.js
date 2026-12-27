// PDF -> reflowable text. Everything runs in the browser; nothing is uploaded.
//   extract(pdf)            -> { title, author, blocks, toc }
//   toEpub(doc) / toMarkdown(doc)
import { Util } from './vendor/pdf.min.mjs';
import { zipSync, strToU8 } from './vendor/fflate.js';

const ROMAN = /^[ivxlc]+$/i;
const CAPTION = /^(figure|fig\.|table)\s*[a-z]?\d+/i;
const ENDS = /[.?!:;”"’')\]]\s*\d{0,3}$/;
const median = a => a.length ? [...a].sort((p, q) => p - q)[a.length >> 1] : 0;
const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
const mode = (pairs) => {                    // [[value, weight]] -> heaviest value
  const m = new Map(); let best, top = -1;
  for (const [v, w] of pairs) { const n = (m.get(v) || 0) + w; m.set(v, n); if (n > top) { top = n; best = v; } }
  return best;
};

/* ---------- 1. read positioned text ---------- */

async function readPage(page, fonts) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const names = new Set(tc.items.map(i => i.fontName).filter(Boolean));
  if ([...names].some(n => !fonts.has(n))) {
    try { await page.getOperatorList(); } catch { /* styling is optional */ }
    for (const n of names) if (!fonts.has(n)) {
      let f = ''; try { f = page.commonObjs.get(n).name || ''; } catch { /* unknown font */ }
      fonts.set(n, { b: /bold|black|heavy|semibd|demi|medi\b/i.test(f), i: /ital|obli|slant/i.test(f) });
    }
  }
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const t = Util.transform(vp.transform, it.transform);
    if (Math.abs(t[1]) > 0.1 * Math.abs(t[0])) continue;         // sideways text (watermarks)
    const size = Math.hypot(t[2], t[3]);
    if (size < 2 || t[4] < -5 || t[4] + it.width > vp.width + 5 || t[5] < 0 || t[5] > vp.height + 5) continue;
    items.push({ s: it.str, x0: t[4], x1: t[4] + it.width, y: t[5], size, ...fonts.get(it.fontName) });
  }
  return { w: vp.width, h: vp.height, segs: toSegments(items) };
}

// Pieces on a shared baseline, broken wherever the gap is too wide to be a space.
function toSegments(items) {
  items.sort((a, b) => a.y - b.y);
  const rows = [];
  for (const it of items) {
    const r = rows[rows.length - 1];
    if (r && it.y - r.y < 0.42 * Math.min(12, Math.max(it.size, r.size))) { r.items.push(it); r.size = Math.max(r.size, it.size); }
    else rows.push({ y: it.y, size: it.size, items: [it] });
  }
  const segs = [];
  rows.forEach((r, row) => {
    r.items.sort((a, b) => a.x0 - b.x0);
    let cur;
    for (const it of r.items) {
      if (cur && it.x0 - cur.x1 < Math.max(it.size, cur.items[cur.items.length - 1].size)) {
        cur.items.push(it); cur.x1 = Math.max(cur.x1, it.x1);
      } else segs.push(cur = { row, x0: it.x0, x1: it.x1, items: [it] });
    }
  });
  segs.forEach(finish);
  return segs;
}

function finish(s) {
  s.size = mode(s.items.map(i => [Math.round(i.size * 2) / 2, i.s.length]));
  s.y = mode(s.items.map(i => [i.y, i.s.length]));
  s.top = s.y - 0.8 * s.size; s.bot = s.y + 0.25 * s.size;
  s.runs = [];
  let prev;
  for (const it of s.items) {
    const sup = it.size < 0.85 * s.size && s.y - it.y > 0.15 * s.size;
    const gap = prev ? it.x0 - prev.x1 : 0;
    const space = prev && !/\s$/.test(prev.s) && !/^\s/.test(it.s) && gap > 0.13 * Math.min(it.size, prev.size);
    addRun(s.runs, (space ? ' ' : '') + it.s, it.b, it.i, sup);
    prev = it;
  }
  s.text = s.runs.map(r => r.t).join('').trim();
  const n = s.text.length || 1;
  s.bold = sum(s.items, i => i.b ? i.s.length : 0) / n;
  return s;
}

function addRun(runs, t, b, i, sup) {
  const l = runs[runs.length - 1];
  if (l && !l.pg && !!l.b === !!b && !!l.i === !!i && !!l.sup === !!sup) l.t += t;
  else runs.push({ t, b: !!b, i: !!i, sup: !!sup });
}

/* ---------- 2. drop running headers, footers, page numbers ---------- */

const roman = s => { const v = { i: 1, v: 5, x: 10, l: 50, c: 100 }; let n = 0; s = s.toLowerCase();
  for (let k = 0; k < s.length; k++) n += v[s[k]] < (v[s[k + 1]] || 0) ? -v[s[k]] : v[s[k]]; return n; };

function stripFurniture(pages) {
  const seen = new Map(), offs = new Map(), edges = [];
  pages.forEach((p, n) => {
    const rows = [...new Set(p.segs.map(s => s.row))];
    const pick = [...new Set([...rows.slice(0, 2), ...rows.slice(-2)])];
    for (const r of pick) {
      const segs = p.segs.filter(s => s.row === r), text = segs.map(s => s.text).join(' ');
      const words = text.split(/\s+/), nums = [];
      for (const w of new Set([words[0], words[words.length - 1]])) {
        if (/^\d{1,4}$/.test(w)) nums.push(['a' + (w - n), w]);
        else if (ROMAN.test(w)) nums.push(['r' + (roman(w) - n), w]);
      }
      const key = text.replace(/\d+/g, '#').replace(/^[ivxlc]+ | [ivxlc]+$/g, '').replace(/#/g, '').trim().toLowerCase()
        + '@' + Math.round(segs[0].y / 12);
      const e = { p, segs, text, nums, key, alpha: /[a-z]{3}/i.test(text) };
      edges.push(e);
      seen.set(key, (seen.get(key) || 0) + 1);
      nums.forEach(([k]) => offs.set(k, (offs.get(k) || 0) + 1));
    }
  });
  for (const e of edges) {
    const num = e.nums.find(([k]) => offs.get(k) >= (k[0] === 'r' ? 2 : 3));
    const short = e.text.length < 130;
    if (num) e.p.label = num[1];
    if (short && (num || (e.alpha && seen.get(e.key) >= 3))) {
      e.p.segs = e.p.segs.filter(s => !e.segs.includes(s));
      if (e.segs[0].y < e.p.h / 2) e.p.headBot = Math.max(e.p.headBot || 0, e.segs[0].bot);
      else e.p.footTop = Math.min(e.p.footTop || 1e9, e.segs[0].top);
    }
  }
}

/* ---------- 3. reading order: find gutters, read column by column ---------- */

function columns(segs, body, depth = 0) {
  const rx0 = Math.min(...segs.map(s => s.x0)), rx1 = Math.max(...segs.map(s => s.x1)), W = rx1 - rx0;
  const leaf = l => ({ rx0, rx1, segs: l });
  if (segs.length < 8 || depth > 2) return [leaf(segs)];
  segs = [...segs].sort((a, b) => a.y - b.y);
  const bandsAt = x => {
    const h = 0.3 * body, out = []; let band;
    for (const s of segs) {
      const side = s.x1 <= x - h ? 'L' : s.x0 >= x + h ? 'R' : 'X';
      if (side === 'X') { out.push({ X: [s] }); band = null; }
      else { if (!band) out.push(band = { L: [], R: [], all: [] }); band[side].push(s); band.all.push(s); }
    }
    return out;
  };
  const wide = l => l.filter(s => s.x1 - s.x0 > 0.18 * W).length >= 3;   // not just page numbers or labels
  const real = b => !b.X && b.L.length >= 3 && b.R.length >= 3 && wide(b.L) && wide(b.R);
  let best = 0, xs = [], run = [], last;                         // middle of the widest best-scoring gap
  for (let x = rx0 + 0.15 * W; x < rx0 + 0.85 * W; x += 2) {
    const bands = bandsAt(x), hit = sum(bands, b => real(b) ? Math.min(b.L.length, b.R.length) : 0);
    const score = hit < 4 ? 0 : hit - 0.5 * bands.filter(b => b.X).length + 1000;
    run = score && score === last ? [...run, x] : [x]; last = score;
    if (score > best || (score === best && run.length > xs.length)) { best = score; xs = run; }
  }
  if (!best) return [leaf(segs)];
  const out = []; let full = [];
  const flush = () => { if (full.length) out.push(leaf(full)); full = []; };
  for (const b of bandsAt(xs[xs.length >> 1])) {
    if (b.X) full.push(...b.X);
    else if (!real(b) && !(b.L.length > 2 && b.R.length > 1) && !(b.R.length > 2 && b.L.length > 1)) full.push(...b.all);
    else { flush(); out.push(...columns(b.L, body, depth + 1), ...columns(b.R, body, depth + 1)); }
  }
  flush();
  return out;
}

function toLines(leaf) {
  const lines = [];
  for (const s of [...leaf.segs].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const l = lines[lines.length - 1];
    if (l && l.row === s.row) l.parts.push(s); else lines.push({ row: s.row, parts: [s] });
  }
  return lines.map(l => {
    if (l.parts.length === 1) return l.parts[0];
    l.parts.sort((a, b) => a.x0 - b.x0);
    return finish({ row: l.row, x0: l.parts[0].x0, x1: Math.max(...l.parts.map(p => p.x1)), items: l.parts.flatMap(p => p.items) });
  });
}

/* ---------- 4. figures and tables: keep as pictures ---------- */

function findFigures(page, body) {
  const figs = [], found = [];
  for (const leaf of columns(page.segs, body)) {
    const lines = toLines(leaf), W = leaf.rx1 - leaf.rx0;
    lines.forEach((l, k) => {
      const m = l.text.match(CAPTION); if (!m) return;
      const prev = lines[k - 1];
      const punct = /^\s*[.:|]/.test(l.text.slice(m[0].length)), apart = !prev || l.y - prev.y > 1.7 * l.size;
      if (!apart && !(punct && ENDS.test(prev.text))) return;
      if (!punct && l.text.length > m[0].length + 2 && Math.abs(l.size - body) < 0.4 && l.bold < 0.1) return;
      let end = k; while (lines[end + 1] && lines[end + 1].y - lines[end].y < 1.45 * l.size && Math.abs(lines[end + 1].size - l.size) < 0.6) end++;
      const top = l.top, bot = lines[end].bot;
      const near = page.segs.filter(s => s.x1 > leaf.rx0 && s.x0 < leaf.rx1).sort((a, b) => a.y - b.y);
      const prose = s => s.x1 - s.x0 > 0.55 * Math.min(W, 260) && s.size > body - 0.6 && s.text.length > 25 || CAPTION.test(s.text) && s !== l;
      const above = () => {
        let b = page.headBot || 0.03 * page.h;
        for (const s of near) if (s.bot <= top && (prose(s) || (s.y - b < 1.6 * body && s.size > body - 0.6 && b > 0.1 * page.h))) b = Math.max(b, s.bot);
        return [b + 1, top - 1];
      };
      const below = () => {
        const n = near.find(s => s.top > bot && prose(s));
        return [bot + 1, (n ? n.top : page.footTop || 0.96 * page.h) - 1];
      };
      const order = /^t/i.test(m[0]) ? [below, above] : [above, below];
      found.push({ tries: order.map(f => f()), x0: leaf.rx0 - 4, x1: leaf.rx1 + 4, cap: l.text.slice(0, 60) });
    });
  }
  // everyone gets their usual side first; the other side only if no one has claimed it
  for (const side of [0, 1]) for (const f of found) {
    const [y0, y1] = f.tries[side];
    if (f.done || y1 - y0 <= 45 || figs.some(g => g.y0 < y1 && g.y1 > y0 && g.x0 < f.x1 - 8 && g.x1 > f.x0 + 8)) continue;
    f.done = true; figs.push({ y0, y1, x0: f.x0, x1: f.x1, cap: f.cap });
  }
  return figs;
}

async function crop(canvas, f, scale) {
  const x = Math.max(0, f.x0 * scale | 0), y = Math.max(0, f.y0 * scale | 0);
  const w = Math.min(canvas.width - x, (f.x1 - f.x0) * scale | 0), h = Math.min(canvas.height - y, (f.y1 - f.y0) * scale | 0);
  if (w < 20 || h < 20) return null;
  const d = canvas.getContext('2d').getImageData(x, y, w, h).data;
  let a = w, b = h, c = -1, e = -1;                              // trim the white margin
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = 4 * (j * w + i);
    if (d[k] + d[k + 1] + d[k + 2] < 690) { if (i < a) a = i; if (i > c) c = i; if (j < b) b = j; if (j > e) e = j; }
  }
  if (c - a < 40 || e - b < 40) return null;
  const o = document.createElement('canvas'); o.width = c - a + 9; o.height = e - b + 9;
  const g = o.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height);
  g.drawImage(canvas, x + a, y + b, c - a + 1, e - b + 1, 4, 4, c - a + 1, e - b + 1);
  const blob = await new Promise(r => o.toBlob(r, 'image/jpeg', 0.85));
  o.width = 0;
  return blob && new Uint8Array(await blob.arrayBuffer());
}

/* ---------- 5. lines -> paragraphs ---------- */

function paragraphs(leaf, body, vocab) {
  const lines = toLines(leaf), out = [];
  const lead = median(lines.slice(1).map((l, i) => l.y - lines[i].y).filter(d => d > 0)) || 1.2 * body;
  const right = median(lines.map(l => l.x1).sort((a, b) => b - a).slice(0, Math.ceil(lines.length / 2)));
  let cur;
  lines.forEach((l, k) => {
    const p = lines[k - 1], em = l.size;
    // margin of the surrounding lines; mostly-indented runs are hanging (reference lists)
    const win = lines.slice(Math.max(0, k - 8), k + 9).filter(o => Math.abs(o.size - l.size) < 0.6);
    const min = Math.min(...win.map(o => o.x0));
    const ind = win.filter(o => o.x0 - min > 0.6 * em && o.x0 - min < 4 * em);
    const hanging = win.length > 3 && ind.length >= 0.42 * win.length;
    const inset = l.x0 - min > 0.6 * em;
    const list = /^([•●▪–—]|\(?\d{1,2}[.)]|\(?[a-z]\))\s/.test(l.text);
    let brk = !p;
    if (p) {
      const short = p.x1 < right - 0.12 * (right - min), gap = l.y - p.y;
      brk = gap > 1.45 * Math.max(lead, 1.05 * em) || gap < 0
        || Math.abs(l.size - p.size) > 0.09 * body
        || (l.bold > 0.9) !== (p.bold > 0.9) && (l.bold < 0.1 || p.bold < 0.1)
        || (short && ENDS.test(p.text))
        || (list && (short || ENDS.test(p.text)))
        || (hanging ? !inset && lines[k + 1] && lines[k + 1].x0 - min > 0.6 * em && ENDS.test(p.text)
                    : inset && p.x0 - min < 0.6 * em && !(p.bold > 0.9 && l.bold > 0.9) && p.size < 1.3 * body);
    }
    if (brk) out.push(cur = { runs: l.runs.map(r => ({ ...r })), size: l.size, bold: l.bold, n: 1, inset: inset && !hanging, x0: l.x0 });
    else { joinRuns(cur.runs, l.runs, vocab); cur.n++; cur.bold = Math.min(cur.bold, l.bold); }
  });
  return out;
}

const textOf = b => b.runs.map(r => r.t || '').join('').replace(/\s+/g, ' ').trim();

// Append a line, undoing end-of-line hyphenation. Words hyphenated elsewhere mid-line keep it.
function joinRuns(a, b, vocab) {
  let k = a.length - 1; while (k > 0 && !a[k].t) k--;
  const last = a[k], first = b.find(r => r.t && r.t.trim());
  if (!last || !last.t || !first) { a.push(...b.map(r => ({ ...r }))); return; }
  last.t = last.t.trimEnd();
  const l = last.t.match(/([\p{L}\d-]*)[-\u00ad\u2010]$/u), n = first.t.trimStart().match(/^\p{Ll}[\p{L}]*/u);
  let sep = ' ';
  if (l && l[1] && n) {
    const w = l[1].toLowerCase(), half = w.split('-').pop();
    const kept = !vocab.has(w + n[0]) && !/\u00ad$/.test(last.t)
      && (vocab.has(w + '-' + n[0]) || half.length > 3 && n[0].length > 3 && vocab.has(half) && vocab.has(n[0]));
    if (!kept) last.t = last.t.slice(0, -1);
    sep = '';
  } else if (l && l[1] || /[—–/]$/.test(last.t) && !/\s[—–]$/.test(last.t)) sep = '';
  let start = true;
  for (const r of b) {
    if (r.pg) { a.push(r); continue; }
    addRun(a, start ? sep + r.t.trimStart() : r.t, r.b, r.i, r.sup);
    if (r.t.trim()) start = false;
  }
}

/* ---------- 6. the whole document ---------- */

export async function extract(pdf, fileName, progress = () => {}) {
  const pages = [], fonts = new Map(), N = pdf.numPages;
  for (let n = 1; n <= N; n++) {
    const page = await pdf.getPage(n);
    pages.push(await readPage(page, fonts));
    page.cleanup(); progress(0.7 * n / N);
  }
  const chars = sum(pages, p => sum(p.segs, s => s.text.length));
  if (chars < 40 * N && chars < 2000) throw new Error('scan');
  const firstSegs = [...pages[0].segs];
  stripFurniture(pages);
  const body = mode(pages.flatMap(p => p.segs.map(s => [s.size, s.text.length]))) || 10;

  const vocab = new Set();
  for (const p of pages) for (const s of p.segs) {
    const w = s.text.toLowerCase().match(/[\p{L}\d]+(-[\p{L}\d]+)*/gu) || [];
    w.slice(0, -1).forEach(x => vocab.add(x));
  }

  const blocks = [];
  let empty = 0;
  for (let n = 0; n < N; n++) {
    const p = pages[n]; p.label = p.label || String(n + 1);
    if (!p.segs.length) { empty++; continue; }
    const figs = [];
    const want = findFigures(p, body);
    if (want.length) {
      const page = await pdf.getPage(n + 1), scale = Math.min(2.5, 1800 / p.w), vp = page.getViewport({ scale });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d', { willReadFrequently: true }), viewport: vp }).promise;
      for (const f of want) {
        const data = await crop(c, f, scale); if (!data) continue;
        p.segs = p.segs.filter(s => !((s.y > f.y0 && s.y < f.y1) && s.x0 >= f.x0 - 2 && s.x1 <= f.x1 + 2));
        figs.push({ kind: 'img', data, cap: f.cap });
      }
      c.width = 0; page.cleanup();
    }
    let fresh = true;
    if (p.segs.length) for (const leaf of columns(p.segs, body)) {
      paragraphs(leaf, body, vocab).forEach((b, k) => {
        const text = textOf(b); if (!text) return;
        if (fresh) { b.runs.unshift({ pg: n + 1, label: p.label }); fresh = false; }
        b.page = n + 1;
        b.kind = CAPTION.test(text) && (b.size < body - 0.4 || b.bold > 0.9 || figs.some(f => text.startsWith(f.cap.slice(0, 20)))) ? 'cap'
          : b.n <= 3 && text.length < 160 && /\p{L}{2}/u.test(text) && !/[,;]$/.test(text)
            && (b.size > 1.12 * body || b.bold > 0.9 && b.size > 0.95 * body) ? 'h'
          : b.size < 0.93 * body ? 'small' : 'p';
        // carry a sentence across a column or page break, past any notes or captions between
        if (k === 0 && b.kind !== 'h' && b.kind !== 'cap') {
          let j = blocks.length - 1;
          while (j >= 0 && blocks[j].kind !== b.kind && ['small', 'cap', 'img'].includes(blocks[j].kind) && blocks.length - j < 12) j--;
          const q = blocks[j];
          if (q && q.kind === b.kind && !b.inset && (/^\p{Ll}/u.test(text) || !ENDS.test(textOf(q)))) { joinRuns(q.runs, b.runs, vocab); return; }
        }
        const f = b.kind === 'cap' && figs.findIndex(g => text.startsWith(g.cap.slice(0, 20)));
        if (f !== false && f >= 0) blocks.push(...figs.splice(f, 1));
        blocks.push(b);
      });
    }
    blocks.push(...figs);
    progress(0.7 + 0.3 * (n + 1) / N);
    if (n % 10 === 9) await new Promise(r => setTimeout(r));
  }

  const meta = (await pdf.getMetadata().catch(() => ({}))).info || {};
  const title = pickTitle(meta.Title, firstSegs, body, fileName);
  headings(blocks, body);
  return { title, author: (meta.Author || '').trim(), lang: 'en', blocks, toc: await contents(pdf, blocks), pages: N, empty };
}

function pickTitle(t, segs, body, fileName) {
  t = (t || '').trim();
  if (t.length > 3 && !/^(microsoft word|untitled)|\.(indd|docx?|pdf|tex|dvi|qxd|qxp)\b|^[\w-]*\d{4,}[\w-]*$/i.test(t)) return t;
  const big = Math.max(0, ...segs.filter(s => /\p{L}{3}/u.test(s.text)).map(s => s.size));
  const guess = segs.filter(s => Math.abs(s.size - big) < 0.6).map(s => s.text).join(' ');
  if (big > 1.25 * body && guess.length < 200) return guess;
  return fileName.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ');
}

function headings(blocks, body) {
  // author names and affiliations above an abstract are not chapters
  const abs = blocks.findIndex(b => b.page <= 2 && b.runs && /^abstract\b/i.test(textOf(b)));
  const top = Math.max(...blocks.slice(0, Math.max(abs, 0)).filter(b => b.kind === 'h').map(b => b.size), 0);
  blocks.slice(0, Math.max(abs, 0)).forEach(b => { if (b.kind === 'h' && b.size < top - 0.6) b.kind = 'p'; });
  const sizes = [...new Set(blocks.filter(b => b.kind === 'h' && b.size > 1.12 * body).map(b => Math.round(b.size)))].sort((a, b) => b - a);
  for (const b of blocks) if (b.kind === 'h') {
    const num = textOf(b).match(/^(\d{1,2}(?:\.\d{1,2})*)\.?\s+\p{L}/u);
    const rank = sizes.indexOf(Math.round(b.size));
    b.level = num ? Math.min(4, 1 + num[1].split('.').length) : rank < 0 ? 3 : Math.min(3, rank + 1);
  }
}

async function contents(pdf, blocks) {
  const norm = s => s.toLowerCase().replace(/[^\p{L}\d]/gu, '');
  const heads = blocks.filter(b => b.kind === 'h');
  heads.forEach((b, i) => { b.id = 'h' + i; });
  const outline = await pdf.getOutline().catch(() => null), out = [];
  const walk = async (items, level) => {
    for (const o of items) {
      try {
        const d = typeof o.dest === 'string' ? await pdf.getDestination(o.dest) : o.dest;
        const page = d && (typeof d[0] === 'object' ? await pdf.getPageIndex(d[0]) : d[0]) + 1;
        const t = norm(o.title);
        const h = page && t && heads.find(b => b.page === page && (norm(textOf(b)).includes(t) || t.includes(norm(textOf(b)))));
        if (page && o.title.trim()) out.push({ text: o.title.trim(), level, id: h ? h.id : 'pg' + page });
      } catch { /* broken bookmark */ }
      if (o.items && level < 3) await walk(o.items, level + 1);
    }
  };
  if (outline) await walk(outline, 1);
  if (out.length > 2) return out;
  const lv = heads.length > 80 ? 2 : 4;
  return heads.filter(b => b.level <= lv).map(b => ({ text: textOf(b), level: b.level, id: b.id }));
}

/* ---------- 7. output ---------- */

const esc = s => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/\p{Cs}/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(runs, plain) {
  return runs.map(r => {
    if (r.pg) return `<span epub:type="pagebreak" role="doc-pagebreak" id="pg${r.pg}" aria-label="${esc(r.label)}"></span>`;
    let t = esc(r.t.replace(/\s+/g, ' '));
    if (!t.trim()) return t;
    if (r.sup) t = `<sup>${t}</sup>`;
    if (r.i) t = `<i>${t}</i>`;
    if (r.b && !plain) t = `<b>${t}</b>`;
    return t;
  }).join('').trim();
}

export function toHtml(b, src) {
  if (b.kind === 'img') return `<figure><img src="${src(b)}" alt="${esc(b.cap)}"/></figure>`;
  if (b.kind === 'h') return `<h${b.level} id="${b.id}">${inline(b.runs, true)}</h${b.level}>`;
  return `<p${b.kind === 'p' ? '' : ` class="${b.kind}"`}>${inline(b.runs)}</p>`;
}

export function toEpub(doc) {
  const parts = [[]]; let size = 0;
  for (const b of doc.blocks) {
    if ((b.kind === 'h' && size > 15000) || size > 60000) { parts.push([]); size = 0; }
    parts[parts.length - 1].push(b); size += b.runs ? textOf(b).length : 0;
  }
  const files = {}, where = {}, imgs = [], labels = [];
  const page = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${doc.lang}" xml:lang="${doc.lang}"><head><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="s.css"/></head><body>${body}</body></html>`;
  const name = i => `t${i + 1}.xhtml`;
  const title = doc.title.trim() || 'Untitled';
  parts.forEach((bs, i) => {
    const html = bs.map(b => {
      if (b.id) where[b.id] = name(i);
      for (const r of b.runs || []) if (r.pg) { where['pg' + r.pg] = name(i); labels.push(r); }
      return toHtml(b, x => { imgs.push(x.data); return `i${imgs.length}.jpg`; });
    }).join('\n');
    files[`OEBPS/${name(i)}`] = strToU8(page(title, html || '<p></p>'));
  });
  const li = (text, id) => `<li><a href="${where[id]}#${id}">${esc(text)}</a></li>`;
  let toc = doc.toc.filter(t => where[t.id]).map(t => li((t.level > 2 ? '\u2003' : '') + t.text, t.id)).join('');
  if (!toc) toc = `<li><a href="t1.xhtml">${esc(title)}</a></li>`;
  files['OEBPS/nav.xhtml'] = strToU8(page('Contents', `<nav epub:type="toc"><h1>Contents</h1><ol>${toc}</ol></nav>`
    + (labels.length ? `<nav epub:type="page-list" hidden="hidden"><ol>${labels.map(r => li(r.label, 'pg' + r.pg)).join('')}</ol></nav>` : '')));
  files['OEBPS/s.css'] = strToU8('p{margin:0 0 .8em;line-height:1.5}h1,h2,h3,h4{line-height:1.25;margin:1.4em 0 .6em;text-align:left}.small,.cap{font-size:.85em}figure{margin:1em 0;text-align:center}img{max-width:100%}sup{font-size:.7em;line-height:0}');
  imgs.forEach((d, i) => { files[`OEBPS/i${i + 1}.jpg`] = [d, { level: 0 }]; });
  const uid = crypto.randomUUID ? crypto.randomUUID() : '00000000-0000-4000-8000-' + Date.now().toString(16).padStart(12, '0');
  files['OEBPS/content.opf'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:${uid}</dc:identifier><dc:title>${esc(title)}</dc:title><dc:language>${doc.lang}</dc:language>${doc.author.trim() ? `<dc:creator>${esc(doc.author.trim())}</dc:creator>` : ''}<meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="s.css" media-type="text/css"/>${parts.map((_, i) => `<item id="t${i + 1}" href="${name(i)}" media-type="application/xhtml+xml"/>`).join('')}${imgs.map((_, i) => `<item id="i${i + 1}" href="i${i + 1}.jpg" media-type="image/jpeg"/>`).join('')}</manifest>
<spine>${parts.map((_, i) => `<itemref idref="t${i + 1}"/>`).join('')}</spine></package>`);
  return zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],   // must be first and uncompressed
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    ...files,
  });
}

export function toMarkdown(doc) {
  const e = s => s.replace(/\s+/g, ' ').replace(/([\\`*_[\]<>])/g, '\\$1');
  const md = (runs, plain) => runs.filter(r => r.t).map(r => {
    const [, a, t, z] = e(r.t).match(/^(\s*)(.*?)(\s*)$/);
    if (!t) return a + z;
    const m = (r.b && !plain ? '**' : '') + (r.i ? '*' : '');
    return a + m + (r.sup ? `<sup>${t}</sup>` : t) + [...m].reverse().join('') + z;
  }).join('').trim();
  const flat = s => s.toLowerCase().replace(/[^\p{L}\d]/gu, ''), dup = doc.blocks.find(b => b.kind === 'h');
  const out = [`# ${doc.title}`]; if (doc.author.trim()) out.push(doc.author.trim());
  for (const b of doc.blocks) {
    if (b === dup && b.page === 1 && flat(textOf(b)) === flat(doc.title)) continue;
    if (b.kind === 'img') out.push('*[picture: see the PDF or EPUB]*');
    else if (b.kind === 'h') out.push('#'.repeat(Math.min(6, b.level + 1)) + ' ' + md(b.runs, true));
    else out.push(md(b.runs).replace(/^(\d+)\. /, '$1\\. ').replace(/^([#+-])/, '\\$1'));
  }
  return out.join('\n\n') + '\n';
}
