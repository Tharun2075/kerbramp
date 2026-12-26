/* List items standing between a tab list or menu and its entries. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './stub.mjs';

const pageOf = (body) => `<!doctype html><html lang="en"><head><title>Test</title><style>body{background:#fff;color:#111}</style></head><body><main><h1>Test page</h1>${body}</main></body></html>`;
const tab = (n, more = '') => `<li class="nav-item"${more}><a role="tab" href="#p${n}">Tab ${n}</a></li>`;

test('tabs and menus', async (t) => {
  const g = await rig();
  t.after(() => g.close());

  await t.test('the item between a tab list and its tab gives way, without asking a model', async () => {
    g.on.bodies.length = 0;
    const r = await g.run({ html: pageOf(`<ul role="tablist">${tab(1)}${tab(2)}${tab(3)}</ul>`) });
    assert.ok(r.done.before >= 3); assert.equal(r.done.after, 0); assert.equal(g.on.bodies.length, 0);
    const kept = r.fixes.filter((f) => f.state === 'applied');
    assert.equal(kept.length, 3);
    for (const f of kept) { assert.match(f.after, /role="presentation"/); assert.match(f.before, /^<li class="nav-item">/); assert.equal(f.draft, false); assert.match(f.why, /set of tabs/); }
    await g.approve('all');
    const p = await g.patch();
    assert.equal(((p.patched ?? p.html ?? JSON.stringify(p)).match(/<li [^>]*role=\\?"presentation\\?"/g) || []).length >= 3, true);
  });

  await t.test('the same for a menu', async () => {
    const r = await g.run({ html: pageOf('<ul role="menubar"><li><a role="menuitem" href="#a">Home</a></li><li><a role="menuitem" href="#b">News</a></li></ul>') });
    assert.equal(r.done.after, 0); assert.ok(r.done.before >= 1);
  });

  await t.test('items that are not plain wrappers are left for a person', async () => {
    g.on.bodies.length = 0;
    const odd = ['<ul role="tablist"><li><div>One</div></li><li><div>Two</div></li></ul>', `<ul role="tablist">${tab(1, ' tabindex="0"')}</ul>`,
      '<ul role="tablist"><li>Words <a role="tab" href="#p">One</a></li></ul>', '<div><li>Alone</li></div>', '<ul role="tablist"><li><a role="tab" href="#p">One</a><a href="/x">Two</a></li></ul>'];
    for (const body of odd) {
      const r = await g.run({ html: pageOf(body) });
      assert.equal(r.error, null); assert.equal(r.fixes.filter((f) => f.rule === 'listitem').length, 0, body); assert.equal(r.done.after, r.done.before, body);
    }
    assert.equal(g.on.bodies.flatMap((b) => b.issues).filter((i) => i.rule === 'listitem').length, 0);
  });
});
