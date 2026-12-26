/* Text in a see-through element, colours the page insists on, and icons beside their own words. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './stub.mjs';

const svg = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3C/svg%3E";
const pageOf = (body, css = '') => `<!doctype html><html lang="en"><head><title>Test</title><style>body{background:#fff;color:#111}${css}</style></head><body><main><h1>Test page</h1>${body}</main></body></html>`;

test('faded text, stubborn colours and icons', async (t) => {
  const g = await rig();
  t.after(() => g.close());

  await t.test('see-through text is drawn solid and passes', async () => {
    const r = await g.run({ html: pageOf('<div style="background:#652b7c;padding:20px"><p class="f">Contact the office</p></div><div class="o"><p class="h">Posted in May</p></div>', '.f{color:#fff;opacity:.25}.o{opacity:.9}.h{color:#454e81;opacity:.5}') });
    assert.equal(r.done.before, 2); assert.equal(r.done.after, 0);
    for (const f of r.fixes) { assert.equal(f.state, 'applied', f.why); assert.match(f.after, /^color:#[0-9a-f]{6}; opacity:1$/); assert.match(f.before, /; opacity:0\.\d+$/); }
    await g.approve('all');
    const p = await g.patch();
    assert.match(p.patched ?? p.html ?? JSON.stringify(p), /opacity: 1/);
  });

  await t.test('text under a very faded box goes to nobody by force', async () => {
    const r = await g.run({ html: pageOf('<div style="opacity:.3"><p style="color:#000">Barely there</p></div>') });
    assert.equal(r.done.after, 1); assert.equal(r.fixes.filter((f) => f.state === 'applied').length, 0);
  });

  await t.test('a film the page hides until a script starts it shows its still picture, on both sides', async () => {
    const r = await g.run({ html: pageOf(`<video class="v" poster="${svg}" muted></video>`, '.v{opacity:0;width:200px;height:90px}') });
    assert.equal(r.error, null);
    const seen = [];
    for (const f of g.page.frames().slice(1)) seen.push(...await f.evaluate(() => [...document.querySelectorAll('video')].map((v) => getComputedStyle(v).opacity)));
    assert.deepEqual(seen, ['1', '1']);
  });

  await t.test('a colour marked important can still be repaired', async () => {
    const r = await g.run({ html: pageOf('<p class="i">Hard to read</p>', '.i{color:#bbb!important}') });
    assert.equal(r.done.after, 0); assert.equal(r.fixes[0].state, 'applied');
  });

  await t.test('an icon beside the words of its link is skipped, without asking a model', async () => {
    g.on.bodies.length = 0;
    const r = await g.run({ html: pageOf(`<a href="/s"><img src="${svg}"> Students</a> <button>Help <img src="${svg}"></button>`) });
    assert.equal(r.done.before, 2); assert.equal(r.done.after, 0); assert.equal(g.on.bodies.length, 0);
    for (const f of r.fixes) { assert.match(f.after, /alt=""/); assert.match(f.why, /already says "(Students|Help)"/); assert.equal(f.draft, false, 'no words were written'); }
  });

  await t.test('a big picture, a picture alone in a link and one outside a link still need words', async () => {
    g.on.bodies.length = 0;
    const r = await g.run({ html: pageOf(`<a href="/s"><img src="${svg}" width="300" height="200"> Students</a> <a href="/t"><img src="${svg}"></a> <p>Words <img src="${svg}"></p>`) });
    const asked = g.on.bodies.flatMap((b) => b.issues).filter((i) => i.rule === 'image-alt');
    assert.ok(asked.length >= 1);
    for (const f of r.fixes.filter((f) => f.rule === 'image-alt')) assert.doesNotMatch(f.after, /alt=""/);
  });

  await t.test('an empty description from the model is not taken elsewhere', async () => {
    g.on.words = { 'image-alt': { op: 'setAttr', name: 'alt', value: '' } };
    const r = await g.run({ html: pageOf(`<p>Words <img src="${svg}"></p>`) });
    g.on.words = null;
    assert.equal(r.fixes.filter((f) => f.state === 'applied').length, 0); assert.equal(r.done.after, 1);
  });
});
