/* One test for each weakness an outside reading of the engine found. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './stub.mjs';
const doc = (body) => `<!doctype html><html lang="en"><head><title>Test page</title></head><body><h1>Village news</h1><p>The bridge opens again on Monday after two weeks of work.</p>${body}</body></html>`;
const SVG = 'http://www.w3.org/2000/svg', data = (s) => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64');
const circle = `<svg xmlns="${SVG}" width="80" height="80"><circle cx="40" cy="40" r="30" fill="red"/></svg>`;
const sent = (g) => g.on.bodies.flatMap((b) => b.issues);
async function use(options, fn) { const g = await rig(options); try { await fn(g); } finally { await g.close(); } }

test('E20 icon links to one address are named each by its own icon', () => use({}, async (g) => {
  g.on.words = { 'link-name': (i) => ({ op: 'setAttr', name: 'aria-label', value: `${/fa-(\w+)/.exec(i.html)[1]} page` }) };
  const r = await g.run({ html: doc(['facebook', 'twitter', 'trash'].map((n) => `<a href="#"><i class="fa fa-${n}"></i></a>`).join(' ')) });
  assert.deepEqual(r.fixes.filter((f) => f.state === 'applied').map((f) => f.nameAfter).sort(), ['facebook page', 'trash page', 'twitter page']);
  assert.equal(r.done.after, 0);
  g.on.bodies.length = 0;
  g.on.words = null;
  await g.run({ html: doc('<a href="/x"></a><p>One</p><a href="/x"></a>') });
  assert.equal(sent(g).length, 1, 'links with nothing inside still share a question');
}));

test('E21 an attribute named like a built-in does not end the run', () => use({}, async (g) => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasownproperty']) {
    const r = await g.run({ html: doc(`<button ${name}="1"></button><img src="data:,a">`) });
    assert.equal(r.error, null, name);
    assert.equal(r.done.fixes >= 1 && r.fixes.some((f) => f.rule === 'image-alt' && f.state === 'applied'), true, name);
  }
}));

test('E22 only a real date is kept in what is sent', () => use({}, async (g) => {
  await g.run({ html: doc(['12-34-5678', '1234-56-78', '99.99.9999', '2026-12-26', '12-05-1980'].map((d, i) => `<button class="k${i}" data-note="${d}"></button>`).join('')) });
  const html = sent(g).map((i) => i.html).join('');
  assert.doesNotMatch(html, /12-34-5678|1234-56-78|99\.99\.9999/);
  assert.match(html, /2026-12-26/); assert.match(html, /12-05-1980/);
}));
