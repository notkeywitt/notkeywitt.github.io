// Links -> lines in an Obsidian reading list, sent through Obsidian's own obsidian:// address.
// Nothing is fetched: other sites do not let this page read them, so titles are guessed from the address.

const BARE = /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i;

export function findLinks(text) {
  const out = new Map();
  // split before each http(s):// that follows a space, bracket or quote, so markdown and prose both work
  for (let w of text.split(/[\s<>"]+|[\[(](?=https?:\/\/)/i)) {
    const web = /^https?:\/\//i.test(w);
    if (!web && !BARE.test(w)) continue;
    w = w.replace(/[.,;:!?'’”\]]+$/, '');
    while (w.endsWith(')') && w.split(')').length > w.split('(').length) w = w.slice(0, -1).replace(/[.,;:!?]+$/, '');
    try { const u = new URL(web ? w : 'https://' + w); out.set(u.href, { url: u.href, title: guessTitle(u) }); } catch { /* not a link */ }
  }
  return [...out.values()];
}

export const site = url => new URL(url).hostname.replace(/^www\./, '');

function guessTitle(u) {
  const parts = u.pathname.split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch { return p; } });
  for (const p of parts.reverse()) {
    const t = p.replace(/\.(html?|php|aspx?|pdf)$/i, '').replace(/[-_+\s]+/g, ' ').trim();
    if (/\p{L}{3}/u.test(t) && !/^(index|default|amp)$/i.test(t)) return t[0].toUpperCase() + t.slice(1);
  }
  return site(u.href);
}

export function toLine({ url, title }, day) {
  const t = (title.replace(/\s+/g, ' ').trim() || site(url)).replace(/([\\`*_[\]<>])/g, '\\$1');
  return `- [ ] [${t}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')}) · ${site(url)} · ${day}`;
}

export function obsidianUrl(links, { note, vault, day }) {
  const q = { file: note.trim() || 'Reading List', append: 'true', content: '\n' + links.map(l => toLine(l, day)).join('\n') };
  if (vault.trim()) q.vault = vault.trim();
  // encodeURIComponent, not URLSearchParams: Obsidian would show its "+" in place of spaces
  return 'obsidian://new?' + Object.entries(q).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
}
