/* E3, E4, E5 (needs a person), E8 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, answer } from './stub.mjs';
const doc = (body, css = '', lang = ' lang="en"') => `<!doctype html><html${lang}><head><title>Test page</title><style>body{font:16px/1.5 sans-serif;color:#222;background:#fff}${css}</style></head><body><h1>Village news</h1><p>The bridge opens again on Monday after two weeks of work.</p>${body}</body></html>`;
const bare = { before: 1, after: 1, fixes: 0 };
const done = ({ before, after, fixes }) => ({ before, after, fixes });
const copy = (g) => g.page.frames().filter((f) => /\/frame/.test(f.url()))[1].evaluate(() => document.documentElement.outerHTML);
const mark = (i) => (i.html.match(/data-t="([\w-]+)"/) || [])[1];

test('E3 keep or undo', async (t) => {
  const g = await rig();
  try {
    await t.test('a repair that adds a new key is undone', async () => {
      /* the hint is right, the stub is not: h2 -> next heading h4 is fine before, h1 makes it a new barrier */
      const html = doc('<h2>One</h2><h4 data-t="x">Two</h4><h3>Three</h3>');
      g.on.words = { 'heading-order': { op: 'setTag', name: '', value: 'h1' } };
      const r = await g.run({ html });
      assert.deepEqual(done(r.done), bare);
      assert.ok(r.fixes.length && r.fixes.every((f) => f.state === 'rolled-back' && /new barrier/.test(f.why)));
      assert.match(await copy(g), /<h4 data-t="x">Two<\/h4>/);
    });
    await t.test('an own key that only moves to "cannot tell" is undone', async () => {
      const r = await g.page.evaluate(async () => {
        const { decide } = await import('/engine/scan.js');
        const k = (key) => ({ key });
        const b = { violations: [k('a|1'), k('b|2')], incomplete: [k('c|3')] };
        const d = (v, i, own = ['a|1']) => decide(b, { violations: v.map(k), incomplete: i.map(k) }, own).keep;
        return [d(['b|2'], ['c|3']), d(['b|2'], ['c|3', 'a|1']), d(['a|1', 'b|2'], ['c|3']), d(['b|2', 'z|9'], ['c|3']), d(['b|2'], ['c|3', 'z|9']), d([], [], ['a|1', 'b|2'])];
      });
      assert.deepEqual(r, [true, false, false, false, false, true]);
    });
    await t.test('same-colour text is never kept', async () => {
      g.on.words = { 'color-contrast': { op: 'setStyle', name: 'color', value: '#ffffff' } };
      const real = await g.run({ html: doc('<p style="color:#ffffff">Tickets are sold at the door.</p>') });
      assert.equal(real.done.before, 0); assert.equal(real.persons[0].rule, 'color-contrast'); /* axe itself: same colour = cannot tell */
      const r = await g.run({ html: doc('<p style="color:#bbbbbb">Tickets are sold at the door.</p>') });
      assert.deepEqual(done(r.done), bare);
      assert.ok(r.fixes.every((f) => f.state !== 'applied' && f.why));
      assert.match(await copy(g), /color:\s*#bbbbbb/);
    });
    await t.test('a group with 3 good and 1 bad is undone and tried one by one', async () => {
      g.on.bodies.length = 0;
      g.on.words = { 'heading-order': { op: 'setTag', name: '', value: 'h1' } };
      const r = await g.run({ html: doc('<img src="data:,a"><img src="data:,b"><img src="data:,c"><h2>One</h2><h4>Two</h4><h3>Three</h3>') });
      assert.deepEqual(done(r.done), { before: 4, after: 1, fixes: 3 });
      /* Asked for all four, then once more for the bad one; the same bad answer is not tried a second time. */
      assert.deepEqual(g.on.bodies.map((b) => b.issues.length), [4, 1]);
      assert.equal(r.fixes.filter((f) => f.state === 'applied').length, 3);
      assert.ok(r.fixes.some((f) => f.state === 'rolled-back' && f.rule === 'heading-order'));
      const scans = +r.steps.find((s) => s.name === 'test').detail.match(/(\d+) scans/)[1];
      assert.equal(scans, 5);
    });
    await t.test('a repair without effect is undone', async () => {
      g.on.words = { 'button-name': { op: 'setAttr', name: 'lang', value: 'en' } };
      const r = await g.run({ html: doc('<button data-t="b"></button>') });
      assert.deepEqual(done(r.done), bare);
      assert.ok(r.fixes.every((f) => f.state === 'rolled-back' && /did not remove/.test(f.why)));
      assert.match(await copy(g), /<button data-t="b"><\/button>/);
    });
    await t.test('a hash, a place or an id that does not match is refused', async () => {
      g.on.words = null;
      for (const [spoil, states] of [[(f) => { f.hash = '0123456789abcdef'; }, true], [(f) => { f.srcIndex += 1; }, true], [(f) => { f.id = 'nobody'; }, false]]) {
        g.on.fix = (b) => { const a = answer(b); a.fixes.forEach(spoil); return a; };
        const r = await g.run({ html: doc('<button data-t="b"></button>') });
        assert.deepEqual(done(r.done), bare);
        assert.equal(r.fixes.length > 0, states);
        assert.ok(r.fixes.every((f) => f.state === 'refused' && f.why));
        /* the open barrier is shown once: as a refused repair, or for a person when nothing usable came back */
        assert.equal(r.persons.length, states ? 0 : 1);
      }
    });
    await t.test('broken model output leaves the copy unchanged', async () => {
      const html = doc('<button data-t="b"></button><img src="data:,a">');
      const fresh = await (async () => { g.on.fix = () => '{}'; await g.run({ html }); return copy(g); })();
      for (const raw of ['', 'not json', '[]', 'null', '{"fixes":"x"}', '{"fixes":[null,1,{}],"needsHuman":7}', '{"fixes":[{"id":"1","patch":null},{"id":"2","patch":{"op":"setHTML","name":"x","value":"<b>"}}]}', '<html>']) {
        g.on.fix = () => raw;
        const r = await g.run({ html });
        assert.equal(r.error, null, raw);
        assert.deepEqual(done(r.done), { before: 2, after: 2, fixes: 0 }, raw);
        assert.equal(await copy(g), fresh, raw);
      }
      g.on.fix = (b) => { const a = answer(b); a.fixes.forEach((f) => { f.patch = { op: 'setAttr', name: 'onclick', value: 'alert(1)' }; }); return a; };
      const r = await g.run({ html });
      assert.ok(r.fixes.every((f) => f.state === 'refused'));
      assert.equal(await copy(g), fresh);
    });
    await t.test('sample 3 triggers an undo 10 times out of 10', async () => {
      g.on.fix = (b) => answer(b);
      let undone = 0;
      for (let i = 0; i < 10; i++) { const r = await g.run({ sample: 3 }); if (r.fixes.some((f) => f.state === 'rolled-back' && /Demo sample/.test(f.why)) && r.done.after === 0) undone++; }
      console.log(`E3 sample 3: undo in ${undone} of 10 runs`);
      assert.equal(undone, 10);
    });
  } finally { await g.close(); }
});

test('E4 words that only silence the checker go to a person, never counted', async () => {
  const g = await rig({ pages: { 'https://n.test/': doc('<img src="pics/bridge-01.jpg">'), 'https://n.test/b': doc('<button data-t="b"></button>'), 'https://n.test/c': doc('<figure><img src="x.jpg"><figcaption>The old mill</figcaption></figure>') } });
  try {
    const one = async (url, name, value) => {
      const rule = name === 'alt' ? 'image-alt' : 'button-name';
      g.on.words = { [rule]: { op: 'setAttr', name, value } };
      const r = await g.run({ url });
      assert.deepEqual(done(r.done), bare, value);
      assert.equal(r.fixes.filter((f) => f.state === 'applied').length, 0);
      assert.equal(r.persons.length, 1, value); assert.ok(r.persons[0].why && r.persons[0].question);
      assert.deepEqual(Object.keys(r.persons[0]).filter((k) => !['t', 'at'].includes(k)).sort(), ['answer', 'box', 'id', 'question', 'rule', 'selector', 'why']);
      assert.equal(r.counts.at(-1).needsPerson, 1);
    };
    for (const v of ['image', 'Image ', '', 'bridge-01.jpg', 'bridge-01', 'BRIDGE-01.JPG', 'picture']) await one('https://n.test/', 'alt', v);
    for (const v of ['', '   ', 'button', 'Button']) await one('https://n.test/b', 'aria-label', v);
    await one('https://n.test/c', 'alt', 'The old mill');
  } finally { await g.close(); }
});

test('E5 what the checker cannot tell is shown for a person and never counted as repaired', async () => {
  const g = await rig();
  try {
    const r = await g.run({ sample: 4 });
    const unsure = r.persons.filter((p) => p.rule === 'color-contrast');
    assert.equal(unsure.length, 2);
    assert.ok(unsure.every((p) => /could not tell/.test(p.why)));
    assert.ok(r.persons.some((p) => p.rule === 'meta-viewport') && r.persons.some((p) => p.rule === 'list'));
    assert.equal(r.counts.at(-1).needsPerson, r.persons.length);
    assert.equal(r.done.before - r.done.after, r.fixes.filter((f) => f.state === 'applied').length);
    assert.equal(r.done.fixes, 3);
  } finally { await g.close(); }
});

test('E8 every refusal of the plan', async (t) => {
  const g = await rig();
  const pale = (tag, id, inner, more = '') => `<${tag} data-t="${id}" style="color:#bbbbbb${more}">${inner}</${tag}>`;
  const cases = {
    'setText on an element with children': [pale('p', 'x', 'Doors open <b style="color:#222">at noon</b> daily'), { op: 'setText', name: '', value: 'Doors open at noon' }, /holds other parts/],
    'id is already there': ['<label for="old">Town</label><input data-t="x" id="own">', { op: 'setAttr', name: 'id', value: 'new' }, /already has an id/],
    'id is already used': ['<label>Town</label><p id="used">Words</p><input data-t="x">', { op: 'setAttr', name: 'id', value: 'used' }, /already used/],
    'for without a target': [pale('label', 'x', 'Your town'), { op: 'setAttr', name: 'for', value: 'nowhere' }, /exactly one/],
    'for with two targets': [pale('label', 'x', 'Your town') + '<input id="two" title="a town"><input id="two" title="b town">', { op: 'setAttr', name: 'for', value: 'two' }, /exactly one/],
    'for a field that has a label': [pale('label', 'x', 'Your town') + '<input id="has" aria-label="Town">', { op: 'setAttr', name: 'for', value: 'has' }, /exactly one/],
    'aria-label against the visible text': [pale('button', 'x', 'Send letter', ';background:#fff'), { op: 'setAttr', name: 'aria-label', value: 'Delete all' }, /does not contain the text/],
    'aria-label on a plain div': [pale('div', 'x', 'Open at noon'), { op: 'setAttr', name: 'aria-label', value: 'Open at noon' }, /would not be read/],
    'contrast under 4.5': [pale('p', 'x', 'Open at noon'), { op: 'setStyle', name: 'color', value: '#808080' }, /too pale/],
    'contrast under 3 on large text': [pale('p', 'x', 'Open at noon', ';font-size:30px'), { op: 'setStyle', name: 'color', value: '#a0a0a0' }, /too pale/],
    'a style outside the list': [pale('p', 'x', 'Open at noon'), { op: 'setStyle', name: 'display', value: 'none' }, /not a colour/],
    'a colour that carries more': [pale('p', 'x', 'Open at noon'), { op: 'setStyle', name: 'color', value: '#000;background:url(//x.test)' }, /not a colour/],
    'setTag outside headings': [pale('p', 'x', 'Open at noon'), { op: 'setTag', name: '', value: 'script' }, /Only a heading/],
    'an attribute outside the list': [pale('p', 'x', 'Open at noon'), { op: 'setAttr', name: 'onclick', value: 'x()' }, /not allowed/],
  };
  try {
    for (const [name, [body, patch, why]] of Object.entries(cases)) await t.test(name, async () => {
      g.on.fix = (b) => { const a = answer(b); a.fixes.forEach((f, i) => { if (mark(b.issues[i]) === 'x') f.patch = patch; }); return a; };
      const r = await g.run({ html: doc(body) });
      assert.equal(r.error, null);
      const hit = r.fixes.filter((f) => f.state === 'refused');
      assert.ok(hit.length, JSON.stringify(r.fixes.map((f) => [f.rule, f.state, f.why])));
      for (const f of hit) assert.match(f.why, why);
    });
    await t.test('3.0 is enough for large text', async () => {
      g.on.words = { 'color-contrast': { op: 'setStyle', name: 'color', value: '#808080' } };
      const r = await g.run({ html: doc(pale('p', 'x', 'Open at noon', ';font-size:30px')) });
      assert.deepEqual(done(r.done), { before: 1, after: 0, fixes: 1 });
    });
    await t.test('setTag keeps attributes and the computed look', async () => {
      g.on.words = { 'heading-order': { op: 'setTag', name: '', value: 'h2' } };
      const css = 'h4{font-size:19px;margin:7px 3px 11px;font-weight:500}';
      const look = () => g.page.frames().filter((f) => /\/frame/.test(f.url())).slice(0, 2);
      await g.run({ html: doc('<h4 id="k" class="a b" data-x="1 &amp; 2" title="Bus">Bus times</h4>', css) });
      const [b, a] = await Promise.all(look().map((f) => f.evaluate(() => { const e = document.querySelector('#k'), s = getComputedStyle(e), r = e.getBoundingClientRect(); return { tag: e.localName, cls: e.className, x: e.dataset.x, t: e.title, s: [s.fontSize, s.fontWeight, s.margin, s.color], box: [r.x, r.y, r.width, r.height] }; })));
      assert.equal(b.tag, 'h4'); assert.equal(a.tag, 'h2');
      assert.deepEqual({ ...a, tag: 0 }, { ...b, tag: 0 });
    });
  } finally { await g.close(); }
});

test('alike elements share one question, each is still tested and shown by itself', async () => {
  const row = (i) => `<p style="color:#bbbbbb">Line ${i} of the notice.</p>`;
  const g = await rig();
  try {
    const r = await g.run({ html: doc(Array.from({ length: 150 }, (_, i) => row(i)).join('') + '<p style="color:#cccccc">Another colour.</p><a href="/x"><img src="data:,a"></a><p>One <img src="data:,b"></p><p>Two <img src="data:,b"></p>') });
    assert.deepEqual(done(r.done), { before: 155, after: 0, fixes: 154 }); /* the picture's words name its link too */
    assert.equal(new Set(r.fixes.map((f) => f.id)).size, 154);
    assert.equal(g.on.bodies.length, 1); assert.equal(g.on.bodies[0].issues.length, 4);
    await g.approve([r.fixes[0].id, r.fixes[1].id]);
    const p = await g.patch();
    assert.equal(p.json.fixes.length, 2); assert.equal(p.check.after, 153);
  } finally { await g.close(); }
});

test('no call breaks a limit of the contract', async () => {
  const g = await rig();
  try {
    const long = 'word '.repeat(900), many = Array.from({ length: 200 }, (_, i) => `<a href="/p/${i}?${'q'.repeat(600)}" class="${'c'.repeat(300)}"><span title="${long}"></span></a>`).join('\n');
    const r = await g.run({ html: doc(many + `<p style="color:#bbbbbb">${long}</p>`).replace('Test page', long) });
    assert.equal(r.error, null);
    assert.ok(g.on.bodies.length <= 8);
    for (const b of g.on.bodies) {
      assert.ok(JSON.stringify(b).length <= 400 * 1024); assert.ok(b.issues.length <= 12 && b.page.title.length <= 200);
      assert.match(b.run, /^[0-9a-f-]{36}$/); assert.equal(b.run, g.on.bodies[0].run);
      assert.deepEqual(Object.keys(b.page).sort(), ['lang', 'title', 'url']);
      for (const i of b.issues) { assert.ok(Buffer.byteLength(i.html) <= 2048 && i.context.length <= 500 && i.selector.length <= 300 && /^[0-9a-f]{16}$/.test(i.hash));
        assert.deepEqual(Object.keys(i).filter((k) => k !== 'image').sort(), ['context', 'hash', 'html', 'id', 'rule', 'selector', 'srcIndex']); }
    }
  } finally { await g.close(); }
});
