/* E12, E13 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, answer } from './stub.mjs';
const doc = (b) => `<!doctype html><html lang="en"><head><title>Test page</title></head><body><h1>Village news</h1><p>The bridge opens again on Monday after two weeks of work.</p>${b}</body></html>`;

test('E12 two pictures with one file name get their own words; each goes out as a small JPEG', async () => {
  const g = await rig({ pages: { 'https://n.test/': doc('<img src="/a/photo.png"><img src="/b/photo.png">') } });
  try {
    /* two real, noisy pictures of 1600 x 900 made in the browser: one mostly red, one mostly blue */
    const [red, blue] = await g.page.evaluate(() => ['r', 'b'].map((k) => {
      const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 900 }), x = c.getContext('2d'), d = x.createImageData(1600, 900);
      for (let i = 0; i < d.data.length; i += 4) { d.data[i] = k === 'r' ? 200 + Math.random() * 55 : Math.random() * 90; d.data[i + 1] = Math.random() * 90; d.data[i + 2] = k === 'b' ? 200 + Math.random() * 55 : Math.random() * 90; d.data[i + 3] = 255; }
      x.putImageData(d, 0, 0); return c.toDataURL('image/png').split(',')[1];
    }));
    const body = (u) => Buffer.from(/\/a\//.test(decodeURIComponent(u)) ? red : blue, 'base64');
    await g.context.route('https://n.test/**', (r) => r.fulfill({ contentType: 'image/png', body: body(r.request().url()) }));
    await g.page.route('**/api/image?*', (r) => { g.on.images.push(r.request().url()); return r.fulfill({ contentType: 'image/png', body: body(r.request().url()) }); });
    const seen = [];
    g.on.fix = async (b) => { /* a stand-in that looks at the picture it was sent */
      const a = answer(b);
      for (const [k, i] of b.issues.entries()) {
        const p = await g.page.evaluate(async ({ mime, b64 }) => { const m = new Image(); m.src = `data:${mime};base64,${b64}`; await m.decode(); const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), x = c.getContext('2d'); x.drawImage(m, 0, 0, 1, 1); const [r, , bl] = x.getImageData(0, 0, 1, 1).data; return { w: m.naturalWidth, h: m.naturalHeight, red: r > bl }; }, i.image);
        const raw = Buffer.from(i.image.b64, 'base64');
        seen.push({ mime: i.image.mime, jpeg: raw[0] === 0xff && raw[1] === 0xd8, kb: raw.length / 1024, ...p });
        a.fixes[k].patch.value = p.red ? 'A wall painted red' : 'A wall painted blue';
      }
      return a;
    };
    const r = await g.run({ url: 'https://n.test/' });
    console.log('E12', JSON.stringify(seen));
    assert.deepEqual(r.fixes.map((f) => f.nameAfter), ['A wall painted red', 'A wall painted blue']);
    assert.equal(g.on.images.length, 2);
    for (const s of seen) { assert.equal(s.mime, 'image/jpeg'); assert.ok(s.jpeg && s.kb <= 60 && Math.max(s.w, s.h) === 512); }
  } finally { await g.close(); }
});

test('E12b a flat placeholder is never sent as a picture', async () => {
  const flat = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22600%22 height=%22400%22%3E%3Crect width=%22600%22 height=%22400%22 fill=%22%23eee%22/%3E%3C/svg%3E';
  const drawn = flat.replace('%3C/svg%3E', '%3Ccircle cx=%22300%22 cy=%22200%22 r=%2290%22 fill=%22%23a11%22/%3E%3C/svg%3E');
  const g = await rig({ pages: { 'https://n.test/': doc(`<p>One</p><img width="600" src="${flat}"><p>Two</p><img width="600" src="${drawn}">`) } });
  try {
    await g.run({ url: 'https://n.test/' });
    const asked = g.on.bodies.flatMap((b) => b.issues).filter((i) => i.rule === 'image-alt');
    assert.equal(asked.length, 2);
    assert.deepEqual(asked.sort((a, b) => a.srcIndex - b.srcIndex).map((i) => Boolean(i.image)), [false, true]);
  } finally { await g.close(); }
});

test('E12c drawings and pictures that wait for a script are seen too', async () => {
  const svg = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="${fill}"/></svg>`;
  const g = await rig({ pages: { 'https://n.test/': doc('<img src="/red.svg"><p>One</p><img src="/white.svg"><p>Two</p><img src="/blank.gif" data-src="/late.svg"><p>Three</p><img src="/blank.gif" data-src="/{size}.svg">') } });
  const send = (r) => { const u = decodeURIComponent(r.request().url()); return /blank/.test(u)
    ? r.fulfill({ contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') })
    : r.fulfill({ contentType: 'image/svg+xml', body: svg(/white/.test(u) ? '#fff' : '#a11') }); };
  try {
    await g.context.route('https://n.test/**', send);
    const asked = [];
    await g.page.route('**/api/image?*', (r) => { asked.push(new URL(r.request().url()).searchParams.get('u')); return send(r); });
    await g.run({ url: 'https://n.test/' });
    const got = g.on.bodies.flatMap((b) => b.issues).filter((i) => i.rule === 'image-alt').sort((a, b) => a.srcIndex - b.srcIndex);
    assert.deepEqual(got.map((i) => i.image?.mime ?? null), ['image/jpeg', 'image/jpeg', 'image/jpeg', null]);
    assert.ok(asked.includes('https://n.test/late.svg'));
  } finally { await g.close(); }
});

test('E13 the person edits, approves and exports', async (t) => {
  const g = await rig();
  const edit = (id, v) => g.page.evaluate(([id, v]) => e.editFix(id, v).then((f) => f, (x) => ({ code: x.code })), [id, v]);
  try {
    const html = doc('<img src="data:,a"><button></button><p style="color:#bbbbbb">Tickets at the door.</p><h4>Buses</h4><label>Town</label><input><h2></h2>').replace(' lang="en"', '');
    const r = await g.run({ html }), by = (rule) => r.fixes.find((f) => f.rule === rule);
    await t.test('draft marks words and languages; nothing arrives approved', async () => {
      assert.deepEqual(Object.fromEntries(r.fixes.map((f) => [f.rule, f.draft])), { 'html-has-lang': true, 'image-alt': true, 'button-name': true, 'color-contrast': false, 'heading-order': false, label: false, 'empty-heading': true });
      const p = await g.patch();
      assert.equal(p.unifiedText, ''); assert.equal(p.json.fixes.length, 0); assert.equal(p.check.after, p.check.before);
      await g.approve([by('image-alt').id]);
      const q = await g.patch();
      assert.deepEqual(q.json.fixes.map((f) => f.id), [by('image-alt').id]);
    });
    await t.test('an edited description is checked again and exported', async () => {
      const f = await edit(by('image-alt').id, 'Two swans on the river');
      assert.equal(f.state, 'applied'); assert.equal(f.nameAfter, 'Two swans on the river'); assert.match(f.after, /alt="Two swans on the river"/);
      assert.match((await g.patch()).unifiedText, /alt="Two swans on the river"/);
    });
    await t.test('an empty one marks the picture as decoration', async () => {
      const f = await edit(by('image-alt').id, '');
      assert.equal(f.state, 'applied');
      const p = await g.patch();
      assert.match(p.unifiedText, /\+.*alt=""/); assert.equal(p.check.after, p.check.before - 1);
    });
    await t.test('words that say nothing are refused and the last good ones stay', async () => {
      await edit(by('image-alt').id, 'Two swans');
      for (const v of ['image', 'photo']) { const f = await edit(by('image-alt').id, v); assert.equal(f.state, 'refused'); assert.ok(f.why); }
      assert.match((await g.patch()).unifiedText, /alt="Two swans"/);
      const b = await edit(by('button-name').id, ''); assert.equal(b.state, 'refused'); assert.ok(b.why);
      const c = await edit(by('color-contrast').id, '#cccccc'); assert.equal(c.state, 'refused'); assert.match(c.why, /too pale/);
      assert.equal((await edit('999', 'x')).code, 'bad_input');
    });
    await t.test('other kinds can be edited too, and the count stays right', async () => {
      assert.equal((await edit(by('button-name').id, 'Close the notice')).nameAfter, 'Close the notice');
      assert.equal((await edit(by('empty-heading').id, 'Next events')).nameAfter, 'Next events');
      assert.equal((await edit(by('html-has-lang').id, 'en-GB')).state, 'applied');
      assert.equal((await edit(by('html-has-lang').id, 'English please')).state, 'refused');
      assert.equal((await edit(by('heading-order').id, 'h3')).state, 'refused');
      await g.approve('all');
      const p = await g.patch();
      assert.equal(p.check.after, r.done.after);
      for (const w of ['Close the notice', 'Next events', 'lang="en-GB"']) assert.ok(p.unifiedText.includes(w), w);
      const rep = await g.page.evaluate(() => e.exportReport().html);
      assert.ok(rep.includes('Close the notice') && !/<script|<img|src=/.test(rep.replace(/&lt;[\s\S]*?&gt;/g, '')));
    });
  } finally { await g.close(); }
});

/* Written by hand from the sources of the sample pages: rule, role, name before, name after (@ = the words of the repair). */
const NAMES = {
  1: [['html-has-lang', '', '', ''], ['image-alt', 'img', '', '@'], ['heading-order', 'heading', 'Book a visit', 'Book a visit'], ['label', 'textbox', '', 'Your name'], ['button-name', 'button', '', '@']],
  2: [['link-name', 'link', '', '@'], ['select-name', 'combobox', '', '@'], ['image-alt', 'img', '', '@'], ['heading-order', 'heading', 'Serving bowl', 'Serving bowl'], ['label', 'textbox', '', '@']],
  3: [['label', 'textbox', '', 'Title or author'], ['button-name', 'button', '', '@'], ['image-alt', 'img', '', '@']],
  4: [['empty-heading', 'heading', '', '@'], ['input-image-alt', 'button', 'Submit', '@']],
  5: [['svg-img-alt', 'img', '', '@'], ['aria-toggle-field-name', 'switch', '', '@'], ['aria-command-name', 'button', '', '@'], ['label', 'textbox', '', '@'], ['heading-order', 'heading', 'Spanish for travel', 'Spanish for travel']],
};
test('E13 role and names equal the values written by hand on the five samples', async () => {
  const g = await rig();
  try {
    for (const [n, rows] of Object.entries(NAMES)) {
      const r = await g.run({ sample: +n });
      for (const [rule, role, before, after] of rows) {
        const all = r.fixes.filter((x) => x.rule === rule && x.state === 'applied');
        assert.ok(all.length, `${n} ${rule}`);
        for (const f of all) {
          assert.deepEqual([f.role, f.nameBefore], [role, before], `${n} ${rule}`);
          if (after === '@') assert.match(f.nameAfter, /^Stub \w+( \w+)? \d+$/); else assert.equal(f.nameAfter, after);
        }
      }
    }
  } finally { await g.close(); }
});
