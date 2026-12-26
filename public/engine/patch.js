/* Turns approved changes into a unified diff against the source exactly as it was read.
   parse5 gives the source offsets; anything that cannot be placed for certain is left to
   be placed by hand. MIT, Kerbramp. */
import { parse } from './vendor/parse5.js';

export const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function sourceElements(source) {
  const out = [];
  (function walk(n) { for (const c of n.childNodes || []) if (c.tagName) { out.push(c); walk(c); } })(parse(source, { sourceCodeLocationInfo: true, scriptingEnabled: false }));
  return out;
}
const textOf = (n) => (n.childNodes || []).map((c) => (c.nodeName === '#text' ? c.value : textOf(c))).join('');
const attrName = (a) => (a.prefix ? `${a.prefix}:${a.name}` : a.name);

/* tags: tag names in document order as the frame saw them; edits: see inframe.js edits();
   groups: [{id, idx:[...]}] one per approved fix. */
export function place(source, { tags, edits }, groups) {
  const nodes = sourceElements(source), starts = new Map(), byIdx = new Map(edits.map((e) => [e.idx, e]));
  let same = 0;
  while (same < tags.length && same < nodes.length && nodes[same].tagName === tags[same]) same++;
  /* Some copies of an unclosed tag come without a place. When one tag only in the file is equal, that is
     theirs; when several are, none of them is changed, as a copy may hold words. */
  const like = (n) => JSON.stringify([n.tagName, n.attrs.map((a) => [attrName(a), a.value])]);
  const lost = nodes.filter((n) => !n.sourceCodeLocation && n.attrs.length), owners = new Map(lost.map((n) => [like(n), undefined])), torn = new Set();
  if (lost.length) for (const n of nodes) {
    const l = n.sourceCodeLocation, k = l && n.attrs.length && like(n);
    if (k && owners.has(k)) { const was = owners.get(k); owners.set(k, was === undefined || (was && was.startOffset === l.startOffset) ? was || l : null); }
  }
  for (const n of lost) n.sourceCodeLocation = owners.get(like(n)) || undefined;
  nodes.forEach((n, i) => { const l = n.sourceCodeLocation; if (l) starts.set(l.startOffset, [...(starts.get(l.startOffset) || []), i]); });
  /* A tag that is never closed becomes several elements. One change in the file reaches them all, so it is
     made only when every one of them was given the same new attributes and nothing else, or holds no words
     and no picture, so that nothing is covered. */
  const picture = (n) => (n.childNodes || []).some((c) => /^(img|svg|input|object|video)$/.test(c.tagName) || picture(c));
  const hollow = (n) => !textOf(n).trim() && !picture(n);
  const shared = (e, all) => all.every((i) => {
    const o = byIdx.get(i);
    if (!o) return e.newTag === e.tag && hollow(nodes[i]);
    return o.newTag === o.tag && (o.text === null || o.text === textOf(nodes[i])) && JSON.stringify(o.set) === JSON.stringify(e.set);
  });

  const cutsFor = (e) => {
    const n = nodes[e.idx], loc = n && n.sourceCodeLocation;
    if (e.idx >= same || !loc || n.tagName !== e.tag) return null;
    const all = starts.get(loc.startOffset);
    if ((all.length > 1 && !shared(e, all)) || (lost.length && owners.get(like(n)) === null)) { torn.add(e.idx); return null; }
    if (n.attrs.length !== e.attrs.length || n.attrs.some((a, i) => attrName(a) !== e.attrs[i][0] || a.value !== e.attrs[i][1])) return null;
    const open = loc.startTag || loc, at = open.startOffset, name = source.slice(at + 1, at + 1 + e.tag.length);
    if (source[at] !== '<' || name.toLowerCase() !== e.tag.toLowerCase()) return null;
    const attrs = loc.attrs || open.attrs || {}, cuts = [], after = at + 1 + e.tag.length;
    if (e.newTag !== e.tag) {
      if (!loc.endTag) return null;
      cuts.push([at + 1, after, e.newTag], [loc.endTag.startOffset + 2, loc.endTag.startOffset + 2 + e.tag.length, e.newTag]);
    }
    for (const [k, v] of e.set) {
      const r = attrs[k];
      if (r) cuts.push([r.startOffset, r.endOffset, `${k}="${escapeHtml(v)}"`]);
      else cuts.push([after, after, ` ${k}="${escapeHtml(v)}"`]);
    }
    if (e.text !== null && !(n.childNodes || []).some((c) => c.tagName) && e.text !== textOf(n)) {
      if (!loc.endTag) return null;
      cuts.push([open.endOffset, loc.endTag.startOffset, escapeHtml(e.text)]);
    }
    return cuts;
  };

  const cuts = new Map(), bad = new Set(), hand = new Set();
  edits.forEach((e) => { const c = cutsFor(e); if (c) cuts.set(e.idx, c); else bad.add(e.idx); });
  for (let moved = true; moved;) {
    moved = false;
    for (const g of groups) if (!hand.has(g.id) && g.idx.some((i) => bad.has(i) || !byIdx.has(i))) { hand.add(g.id); g.idx.forEach((i) => bad.add(i)); moved = true; }
    for (const i of [...bad]) for (const j of starts.get(nodes[i]?.sourceCodeLocation?.startOffset) || []) if (byIdx.has(j) && !bad.has(j)) { bad.add(j); moved = true; }
  }
  /* Elements of one tag stand or fall together, and their change is written once. */
  const first = (i) => { const l = nodes[i].sourceCodeLocation; return starts.get(l.startOffset).find((j) => cuts.has(j)) === i; };
  const all = [...cuts].filter(([i]) => !bad.has(i) && first(i)).flatMap(([, c]) => c).map((c, i) => [...c, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[3] - b[3]);
  return { patched: splice(source, all, 0, source.length), cuts: all, byHand: [...hand], torn: groups.filter((g) => g.idx.some((i) => torn.has(i))).map((g) => g.id) };
}
function splice(source, cuts, from, to) {
  let out = '', p = from;
  for (const [s, e, t] of cuts) { out += source.slice(p, s) + t; p = e; }
  return out + source.slice(p, to);
}

const linesOf = (s) => s.match(/[^\n]*\n|[^\n]+$/g) || [];
export function unified(source, cuts, name = 'index.html', around = 3) {
  if (!cuts.length) return '';
  const lines = linesOf(source), at = [0];
  lines.forEach((l) => at.push(at[at.length - 1] + l.length));
  let row = 0;
  const lineAt = (o) => { while (row + 1 < lines.length && at[row + 1] <= o) row++; return row; };
  const blocks = [];
  for (const c of cuts) {
    const a = lineAt(c[0]), b = lineAt(Math.max(c[0], c[1] - 1)), last = blocks[blocks.length - 1];
    if (last && a <= last.b + 1) { last.b = Math.max(last.b, b); last.cuts.push(c); } else blocks.push({ a, b, cuts: [c] });
  }
  const put = (sign, l) => sign + (l.endsWith('\n') ? l : `${l}\n\\ No newline at end of file\n`);
  let out = `--- a/${name}\n+++ b/${name}\n`, shift = 0;
  for (let i = 0; i < blocks.length;) {
    let j = i;
    while (j + 1 < blocks.length && blocks[j + 1].a - blocks[j].b <= 2 * around + 1) j++;
    const from = Math.max(0, blocks[i].a - around), to = Math.min(lines.length, blocks[j].b + 1 + around);
    let body = '', p = from, plus = 0;
    for (const b of blocks.slice(i, j + 1)) {
      for (; p < b.a; p++, plus++) body += put(' ', lines[p]);
      for (; p <= b.b; p++) body += put('-', lines[p]);
      for (const l of linesOf(splice(source, b.cuts, at[b.a], at[b.b + 1]))) { body += put('+', l); plus++; }
    }
    for (; p < to; p++, plus++) body += put(' ', lines[p]);
    out += `@@ -${from + 1},${to - from} +${from + 1 + shift},${plus} @@\n${body}`;
    shift += plus - (to - from);
    i = j + 1;
  }
  return out;
}
