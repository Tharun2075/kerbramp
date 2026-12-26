/* E6, E9, E9b, E9c */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'parse5';
import { rig, answer } from './stub.mjs';
import { BASE } from './util.mjs';
/* The diff is applied by git, not by our own code. */
function gitApply(source, diff) {
  const dir = mkdtempSync(join(tmpdir(), 'kr-'));
  try {
    writeFileSync(join(dir, 'index.html'), source); writeFileSync(join(dir, 'p.diff'), diff);
    execFileSync('git', ['apply', '--unidiff-zero', 'p.diff'], { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    return readFileSync(join(dir, 'index.html'), 'utf8');
  } finally { rmSync(dir, { recursive: true }); }
}
const count = async (g, html) => (await g.page.evaluate(async (html) => {
  const [{ createFrame }, { scan }] = await Promise.all([import('/engine/frame.js'), import('/engine/scan.js')]);
  const box = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'width:1280px' }));
  const f = createFrame({ container: box, paste: true });
  const s = await scan(f, (await f.load(html, '')).elements, 10000);
  f.destroy(); box.remove();
  return s;
}, html)).violations.length;
const wrap = (b, head = '<title>Test page</title>') => `<!doctype html>\n<html lang="en">\n<head>${head}</head>\n<body>\n<h1>Village news</h1>\n<p>The bridge opens again on Monday after two weeks of work.</p>\n${b}\n</body>\n</html>\n`;

test('E6 the patch: approved only, applies with git, same count as the screen, by hand when unsure', async (t) => {
  const g = await rig();
  try {
    for (const n of [1, 2, 3, 4, 5]) await t.test(`sample ${n}`, async () => {
      const source = await (await fetch(`${BASE}/samples/${n}`)).text();
      const r = await g.run({ sample: n }), kept = r.fixes.filter((f) => f.state === 'applied');
      const none = await g.patch();
      assert.equal(none.unifiedText, ''); assert.equal(none.check.after, r.done.before); assert.equal(none.json.fixes.length, 0);
      await g.approve('all');
      const all = await g.patch();
      assert.equal(all.check.before, r.done.before); assert.equal(all.check.after, r.done.after);
      assert.equal(await count(g, gitApply(source, all.unifiedText)), r.done.after);
      await g.page.evaluate((id) => e.setApproved(id, false), kept[0].id);
      const less = await g.patch();
      assert.notEqual(less.unifiedText, all.unifiedText);
      assert.equal(less.json.fixes.length, kept.length - 1);
      assert.equal(less.check.after, all.check.after + 1);
      assert.equal(await count(g, gitApply(source, less.unifiedText)), less.check.after);
    });
    await t.test('line ends of Windows and a last line without an end survive', async () => {
      const html = wrap('<button></button>\n<img src="data:,a">').replace(/\n/g, '\r\n').trimEnd();
      const r = await g.run({ html }); await g.approve('all');
      const p = await g.patch(), out = gitApply(html, p.unifiedText);
      assert.equal(await count(g, out), r.done.after);
      assert.equal(out.split('\r\n').length, html.split('\r\n').length); assert.ok(!/[^\r]\n/.test(out));
    });
    await t.test('a place that does not match is by hand and not in the diff', async () => {
      const r = await g.page.evaluate(async () => {
        const { place } = await import('/engine/patch.js');
        const src = '<!doctype html><html><head></head><body><p>a</p><img src="x"><img src="x"></body></html>', tags = ['html', 'head', 'body', 'p', 'img', 'img'];
        const e = (o) => ({ idx: 5, tag: 'img', attrs: [['src', 'x']], newTag: 'img', set: [['alt', 'A cat']], text: null, ...o });
        const go = (ed, tg = tags) => { const o = place(src, { tags: tg, edits: [ed] }, [{ id: '1', idx: [ed.idx] }]); return [o.byHand.length, o.cuts.length, o.patched === src]; };
        return [go(e({})), go(e({ attrs: [['src', 'y']] })), go(e({ tag: 'p' })), go(e({ idx: 9 })), go(e({}), ['html', 'head', 'body', 'div', 'img', 'img']), go(e({ attrs: [] }))];
      });
      assert.deepEqual(r, [[0, 1, false], [1, 0, true], [1, 0, true], [1, 0, true], [1, 0, true], [1, 0, true]]);
    });
  } finally { await g.close(); }
});

/* Every element carries data-n; the diff may only touch the element the repair was made for. */
const HARD = {
  'unclosed p and li': wrap('<ul><li data-n="1">One<li data-n="2">Two <img data-n="3" src="data:,a"><li>Three</ul><p>First<p>Second <button data-n="4"></button><p>Third'),
  'table without tbody': wrap('<table><tr><td>Mon<td><img data-n="1" src="data:,a"><tr><td>Tue<td><button data-n="2"></button></table>'),
  'noscript before the fault': wrap('<noscript><p>No <b>script</b><img src="t.gif"></p></noscript><img data-n="1" src="data:,a"><noscript><img src="u.gif"></noscript><button data-n="2"></button>', '<title>Test page</title><noscript><link rel="stylesheet" href="n.css"></noscript>'),
  'script before the fault': wrap('<script>document.write("<img><p>")</script><!-- <img> --><img data-n="1" src="data:,a"><script type="text/template"><img></script><button data-n="2"></button>', '<title>Test page</title><script>var a="<p>"</script>'),
  'badly nested': wrap('<p>Some <b>bold <i>both</b> slanted</i> words</p><div><p>In<div>Out</p></div><img data-n="1" src="data:,a"></div></section><button data-n="2"></button>'),
  'template with an img first': wrap('<template><img src="data:,a"><button></button></template><img data-n="0" alt="A small boat" src="data:,a"><img data-n="1" src="data:,a">'),
  'malformed table': wrap('<table><div>Out <img data-n="1" src="data:,a"></div><tr><td>In</td><p>Out too</p></tr><button data-n="2"></button></table>'),
  'no html, head or body': '<title>Test page</title><h1>Village news</h1><p>The bridge opens again on Monday after two weeks of work.</p><img data-n="1" src="data:,a"><button data-n="2"></button>',
};
const elements = (html) => { const out = []; (function w(n) { for (const c of n.childNodes || []) if (c.tagName) { out.push([c.tagName, ...c.attrs.map((a) => `${a.name}=${a.value}`)]); w(c); } })(parse(html, { scriptingEnabled: false })); return out; };

test('E9 broken HTML: the right element or by hand, never a wrong one', async (t) => {
  const g = await rig();
  try {
    for (const [name, html] of Object.entries(HARD)) await t.test(name, async () => {
      const r = await g.run({ html });
      assert.equal(r.error, null);
      assert.ok(r.done.before > 0);
      await g.approve('all');
      const p = await g.patch(), out = p.unifiedText ? gitApply(html, p.unifiedText) : html;
      const a = elements(html), b = elements(out);
      assert.equal(a.length, b.length);
      const changed = a.flatMap((e, i) => (JSON.stringify(e) === JSON.stringify(b[i]) ? [] : [i]));
      assert.deepEqual(changed, [...new Set(p.json.fixes.map((f) => f.srcIndex))].sort((x, y) => x - y));
      for (const i of changed) {
        const f = p.json.fixes.find((x) => x.srcIndex === i), had = a[i].find((x) => /^data-n=/.test(x));
        assert.ok(a[i][0] === 'html' || f.before.includes(`data-n="${had?.slice(7)}"`), `${name}: ${a[i]}`);
        assert.deepEqual(b[i].filter((x) => !a[i].includes(x)), [`${f.patch.name}=${f.patch.value}`]);
      }
      assert.equal(await count(g, out), p.check.after);
      assert.equal(p.check.after, r.done.after + p.json.byHand.length);
      console.log(`  ${name}: in the diff ${p.json.fixes.length}, by hand ${p.json.byHand.length}`);
    });
  } finally { await g.close(); }
});

test('E9b only the faulty one of equal elements, both heading tags, special characters', async (t) => {
  const g = await rig();
  try {
    await t.test('equal empty buttons', async () => {
      const line = '<button class="k"></button>', html = wrap(`<template>${line}</template>\n<div hidden>${line}</div>\n<div style="display:none">${line}</div>\n${line}`);
      const r = await g.run({ html });
      assert.equal(r.done.before, 1);
      await g.approve('all');
      const out = gitApply(html, (await g.patch()).unifiedText).split('\n'), was = html.split('\n');
      const diff = was.flatMap((l, i) => (l === out[i] ? [] : [i]));
      assert.deepEqual(diff, [was.lastIndexOf(line)]);
    });
    await t.test('two equal pictures after a template that holds one', async () => {
      const line = '<img class="k" src="data:,a">', html = wrap(`<template>\n${line}\n</template>\n<div style="display:none">\n${line}\n</div>\n${line}`);
      const r = await g.run({ html });
      assert.equal(r.done.before, 1);
      await g.approve('all');
      const out = gitApply(html, (await g.patch()).unifiedText).split('\n'), was = html.split('\n');
      assert.deepEqual(was.flatMap((l, i) => (l === out[i] ? [] : [i])), [was.lastIndexOf(line)]);
    });
    await t.test('both tags of a heading', async () => {
      const html = wrap('<H4 class="a">Bus <em>times</em></H4>');
      await g.run({ html }); await g.approve('all');
      const p = await g.patch();
      assert.match(p.unifiedText, /\+<h2 [^>]*class="a">Bus <em>times<\/em><\/h2>/);
      assert.equal(p.check.after, 0);
    });
    await t.test('< & and quotes come back equal', async () => {
      const value = `Fish & "chips" <b>'now'</b> &amp; &lt; 5 > 3`;
      g.on.words = { 'image-alt': { op: 'setAttr', name: 'alt', value }, 'empty-heading': { op: 'setText', name: '', value: `More: ${value}` } };
      const html = wrap('<img src="data:,a">\n<h2></h2>');
      await g.run({ html }); await g.approve('all');
      const tree = parse(gitApply(html, (await g.patch()).unifiedText)), found = {};
      (function w(n) { for (const c of n.childNodes || []) { if (c.tagName === 'img') found.alt = c.attrs.find((a) => a.name === 'alt').value; if (c.tagName === 'h2') found.text = c.childNodes.map((x) => x.value || `<${x.tagName}>`).join(''); w(c); } })(tree);
      assert.deepEqual(found, { alt: value, text: `More: ${value}` });
      g.on.words = null;
    });
  } finally { await g.close(); }
});

test('E9c part of the repairs: count of the exported source, a label and its id stay together', async () => {
  const g = await rig();
  try {
    const source = await (await fetch(BASE + '/samples/1')).text();
    const r = await g.run({ sample: 1 }), kept = r.fixes.filter((f) => f.state === 'applied'), label = kept.find((f) => f.rule === 'label');
    for (let k = 0; k < kept.length; k += 2) {
      const yes = kept.filter((_, i) => (i + k) % 3 === 0).map((f) => f.id);
      await g.page.evaluate(([ids, yes]) => ids.forEach((id) => e.setApproved(id, yes.includes(id))), [kept.map((f) => f.id), yes]);
      const p = await g.patch(), out = gitApply(source, p.unifiedText);
      assert.equal(p.check.after, kept.length - yes.length);
      assert.equal(await count(g, out), p.check.after);
      const pair = [/ for="kr-/.test(out), / id="kr-/.test(out)];
      assert.deepEqual(pair, yes.includes(label.id) ? [true, true] : [false, false]);
    }
  } finally { await g.close(); }
});

test('E9d a link that is never closed becomes several links: one change in the file, or by hand', async (t) => {
  const open = '<a class="n" href="https://example.org/in">';
  const run = async (body) => {
    const g = await rig();
    try {
      const html = wrap(body), r = await g.run({ html });
      assert.equal(r.error, null);
      await g.approve('all');
      const p = await g.patch(), out = p.unifiedText ? gitApply(html, p.unifiedText) : html;
      assert.equal(await count(g, out), p.check.after);
      return { r, p, html, out };
    } finally { await g.close(); }
  };
  await t.test('every copy is empty', async () => {
    const { r, p, html, out } = await run(`<div>${open}</div>\n<div></div>\n<div></div>`);
    assert.ok(r.done.before > 1, 'the browser made copies');
    assert.equal(r.done.after, 0);
    assert.equal(p.json.byHand.length, 0);
    assert.equal(p.check.after, 0);
    assert.equal(out.length - html.length, ` aria-label="${p.json.fixes[0].patch.value}"`.length, 'written once');
  });
  await t.test('a copy that the parser gives no place holds words', async () => {
    const { p, html, out } = await run(`<div><section>${open}<span></span></section>\n<div><p>Our words</p><a href="https://example.org/two">Second</a>\n</div>\n</div>\n<div></div>`);
    assert.equal(out, html);
    assert.match(p.json.byHand[0].why, /never closed/);
  });
  await t.test('one copy is hidden and empty', async () => {
    const { p, html, out } = await run(`<div style="display:none">${open}</div>\n<div></div>\n<div></div>`);
    assert.equal(p.json.byHand.length, 0);
    assert.equal(p.check.after, 0);
    assert.equal(out.split('aria-label=').length - html.split('aria-label=').length, 1, 'written once');
  });
  await t.test('one copy is hidden and holds words', async () => {
    const { html, out } = await run(`<div>${open}</div>\n<div style="display:none">Our words</div>\n<div></div>`);
    assert.equal(out, html);
  });
  await t.test('one copy holds words of its own', async () => {
    const { p, html, out } = await run(`<div>${open}</div>\n<div>Our words</div>\n<div></div>`);
    assert.ok(p.json.byHand.length > 0);
    assert.equal(out, html, 'the words are never covered by a name meant for the empty ones');
  });
});
