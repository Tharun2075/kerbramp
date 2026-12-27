/* A person answers the questions no tool can answer. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, answer } from './stub.mjs';

const BODY = `<h1>Clinic</h1><p>We are open on weekdays.</p>
<button id="go"><svg width="20" height="20"><circle cx="9" cy="9" r="8"></circle></svg></button>
<select id="day"><option>Monday</option></select>
<label>Your phone</label> <input type="tel" id="tel">
<p><img id="pic" src="/a.png" width="40" height="40"></p>
<p><img id="deco" src="/b.png" width="40" height="40"></p>
<p><a href="/map"><img id="map" src="/m.png" width="40" height="40"></a></p>
<p><a id="more" href="/more" aria-label="Info"><span>Opening hours</span></a></p>`;
const PAGE = `<!doctype html><html><head><title>Clinic</title></head><body>${BODY}</body></html>`;
/* A model that proves nothing: every issue goes to a person. */
const none = (b) => ({ ...answer(b), fixes: [], needsHuman: b.issues.map((i) => ({ id: i.id, why: 'The page does not prove it.' })) });

const ask = (g, sel, rule) => g.page.evaluate(([sel, rule]) => {
  const p = ev.filter((x) => x.t === 'person' && (!rule || x.rule === rule)).find((x) => x.selector.includes(sel));
  return p && p.id;
}, [sel, rule]);
const give = (g, id, v) => g.page.evaluate(async ([id, v]) => {
  try { return await e.answer(id, v); } catch (x) { return { code: x.code, hint: x.hint }; }
}, [id, v]);
const copy = (g) => g.page.frameLocator('#a iframe').locator('html').evaluate((el) => el.outerHTML);
const counts = (g) => g.page.evaluate(() => ev.filter((x) => x.t === 'count').at(-1));

test('answers clear their barriers, lie in the patch and the report, and can be edited or rejected', async () => {
  const g = await rig({ fix: none });
  try {
    const r = await g.run({ html: PAGE });
    const kinds = Object.fromEntries(r.persons.map((p) => [p.selector + ' ' + p.rule, p.answer]));
    console.log(JSON.stringify(kinds), JSON.stringify(r.counts.at(-1)));
    const start = r.counts.at(-1);

    /* refused: the copy stays as it was and the question stays open */
    const before = await copy(g);
    for (const [sel, v] of [['#go', 'button'], ['#go', ''], ['#go', '   '], ['#pic', 'photo.jpg'], ['#more', 'Call us']]) {
      const out = await give(g, await ask(g, sel), v);
      assert.equal(out.state, 'refused', `${sel} ${v} ${JSON.stringify(out)}`);
      assert.ok(out.why.length > 8 && !/suggested/.test(out.why), out.why);
    }
    assert.equal(await copy(g), before);
    assert.equal((await counts(g)).barriers, start.barriers);
    assert.equal((await give(g, 'p999', 'x')).code, 'bad_input');

    const go = await ask(g, '#go');
    const script = '<img src=x onerror=alert(1)> Send';
    const first = await give(g, go, script);
    assert.equal(first.state, 'applied');
    assert.equal(first.human, true);
    assert.equal(first.draft, false);
    assert.match(first.why, /A person gave the words/);
    assert.equal(await g.page.frameLocator('#a iframe').locator('img[onerror]').count(), 0);
    assert.equal((await give(g, go, 'Send again')).code, 'bad_input', 'answered twice');

    const done = [first];
    for (const [sel, v, rule] of [['#day', 'Day of visit'], ['#tel', 'Your phone'], ['#pic', 'The front door of the clinic'], ['#deco', ''], ['#map', 'Map to the clinic'], ['#more', 'Opening hours'], ['html', 'en', 'html-has-lang']]) {
      const id = await ask(g, sel, rule);
      if (!id) { assert.ok(sel === '#map', `no question for ${sel}`); continue; }
      const open = (await g.page.evaluate(() => ev.filter((x) => x.t === 'count').at(-1).needsPerson));
      const out = await give(g, id, v);
      if (out.code) { assert.ok(sel === '#map', `${sel}: ${out.hint}`); continue; }
      assert.equal(out.state, 'applied', `${sel}: ${out.why}`);
      assert.ok(out.closed.includes(id));
      assert.equal((await counts(g)).needsPerson, open - out.closed.length);
      done.push(out);
    }
    const end = await counts(g);
    console.log('end', JSON.stringify(end), done.map((d) => d.rule + ':' + d.closed.length).join(' '));
    assert.equal(end.needsPerson, 0);
    assert.equal(end.barriers, 0);

    /* busy */
    const busy = await g.page.evaluate(async () => {
      const run = e.run({ sample: 1 }).catch(() => {});
      try { await e.answer('p1', 'x'); return 'ran'; } catch (x) { return x.code; } finally { await run; }
    });
    assert.equal(busy, 'bad_input');
  } finally { await g.close(); }
});

test('an answer can be edited, rejected and approved; patch and report agree', async () => {
  const g = await rig({ fix: none });
  try {
    await g.run({ html: PAGE });
    const made = [];
    for (const [sel, v] of [['#go', 'Send the form'], ['#day', 'Day of visit'], ['#tel', 'Your phone'], ['#pic', 'The front door'], ['#deco', ''], ['#map', 'Map'], ['#more', 'Opening hours']]) made.push(await give(g, await ask(g, sel), v));
    made.push(await give(g, await ask(g, 'html', 'html-has-lang'), 'en'));
    assert.deepEqual(made.map((m) => m.state), made.map(() => 'applied'), JSON.stringify(made.map((m) => m.why)));
    assert.equal((await g.patch()).json.fixes.length, 0, 'nothing is approved by the engine itself');

    const edited = await g.page.evaluate((id) => e.editFix(id, 'Send my request'), made[0].id);
    assert.equal(edited.state, 'applied');
    await g.page.evaluate((ids) => ids.forEach((id) => e.setApproved(id, true)), made.map((m) => m.id));
    await g.page.evaluate((id) => e.setApproved(id, false), made[1].id);
    const patch = (await g.patch()).json;
    const text = JSON.stringify(patch);
    assert.equal(patch.fixes.length, made.length - 1);
    assert.ok(text.includes('Send my request') && !text.includes('Day of visit'), text.slice(0, 600));
    const report = JSON.stringify(await g.page.evaluate(() => e.exportReport()));
    assert.ok(report.includes('Send my request') && report.includes('A person gave the words'));
    console.log('patch check', JSON.stringify(patch.check));
    assert.equal(patch.check.after, 1, 'only the rejected select name is left');
  } finally { await g.close(); }
});

test('a heading level is chosen, a contrast question takes no answer', async () => {
  const g = await rig({ fix: none });
  try {
    const r = await g.run({ html: '<!doctype html><html lang="en"><head><title>T</title></head><body><h1>News</h1><h4>Bridge</h4><p>Open again.</p><p style="color:#bbb;background:#fff">Pale words here</p></body></html>' });
    const pale = r.persons.find((p) => p.rule === 'color-contrast'), head = r.persons.find((p) => p.rule === 'heading-order');
    assert.equal(pale.answer, 'none');
    assert.equal(head.answer, 'level');
    assert.equal((await give(g, pale.id, 'black')).code, 'bad_input');
    assert.equal((await give(g, head.id, 'h9')).state, 'refused');
    const out = await give(g, head.id, 'H2');
    assert.equal(out.state, 'applied', out.why);
    assert.equal((await counts(g)).barriers, 1);
  } finally { await g.close(); }
});

test('an answer nobody can read is refused, and so is an edit; real words of any script are taken', async () => {
  const g = await rig({ fix: none });
  try {
    await g.run({ html: PAGE });
    const before = await copy(g), pic = await ask(g, '#pic'), go = await ask(g, '#go');
    for (const v of ['\u200b', '\u200b\u200d\u2060', '\ufeff', '\u00ad', '\u202e\u202c', '\u3164', '\u2800', ' \u200b ', '  ', '...', '\u200bbutton\u200b']) for (const id of [go, pic]) {
      const out = await give(g, id, v);
      assert.equal(out.state, 'refused', `${id} ${escape(v)} ${JSON.stringify(out)}`);
      assert.ok(out.why.length > 8 && !/suggested/.test(out.why), out.why);
    }
    assert.equal(await copy(g), before);
    const made = await give(g, go, '\u0916\u094b\u091c\u0947\u0902'); /* "search" in Hindi */
    assert.equal(made.state, 'applied', made.why);
    for (const v of ['\u200b', '\u3164', '...']) {
      const out = await g.page.evaluate(([id, v]) => e.editFix(id, v), [made.id, v]);
      assert.equal(out.state, 'refused', escape(v)); assert.match(out.why, /^Your text/);
    }
    assert.equal((await give(g, pic, '\u2764')).state, 'applied', 'a symbol is read out');
    const picture = await g.page.evaluate(() => ev.length && e.fixes.at(-1).pub.id);
    assert.equal((await g.page.evaluate(([id, v]) => e.editFix(id, v), [picture, '\u200b'])).state, 'refused');
    assert.equal((await g.page.evaluate(([id, v]) => e.editFix(id, v), [picture, ''])).state, 'applied', 'decoration still works');
  } finally { await g.close(); }
});

test('invisible words from the model go to a person', async () => {
  const g = await rig({ words: { 'button-name': { op: 'setAttr', name: 'aria-label', value: '\u200b\u200b' } } });
  try {
    const r = await g.run({ html: '<!doctype html><html lang="en"><head><title>T</title></head><body><h1>Clinic</h1><p>Some words.</p><button id="go"><svg width="20" height="20"><circle cx="9" cy="9" r="8"></circle></svg></button></body></html>' });
    assert.equal(r.done.after, 1); assert.equal(r.persons.length, 1); assert.equal(r.persons[0].answer, 'name');
  } finally { await g.close(); }
});

test('a wrong language code is named as unknown, and an edited answer is called your text', async () => {
  const g = await rig({ fix: none });
  try {
    await g.run({ html: PAGE });
    const id = await ask(g, 'html', 'html-has-lang'), before = await copy(g);
    for (const v of ['qq', 'xx-IN', 'english', 'e']) {
      const out = await give(g, id, v);
      assert.equal(out.state, 'refused'); assert.match(out.why, new RegExp(`"${v}" is not a known language code.*\\ben\\b.*\\bhi\\b`));
    }
    assert.equal(await copy(g), before);
    const lang = await give(g, id, 'hi'); assert.equal(lang.state, 'applied', lang.why);
    assert.match((await g.page.evaluate((id) => e.editFix(id, 'qq'), lang.id)).why, /"qq" is not a known language code/);
    const made = await give(g, await ask(g, '#go'), 'Send');
    assert.match((await g.page.evaluate((id) => e.editFix(id, 'button'), made.id)).why, /^Your text "button"/);
  } finally { await g.close(); }
});

test('a question says where it lies on the page; what has no size says nothing', async () => {
  const g = await rig({ fix: none });
  try {
    const r = await g.run({ html: PAGE.replace('</body>', '<h5 style="height:0;margin:0;overflow:hidden"><span style="position:absolute;left:-9999px">Far</span></h5></body>') });
    const real = await g.page.frameLocator('#a iframe').locator('#deco').evaluate((el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left + scrollX), y: Math.round(b.top + scrollY), w: Math.round(b.width), h: Math.round(b.height) }; });
    assert.deepEqual(r.persons.find((p) => p.selector.includes('deco')).box, real);
    for (const p of r.persons) assert.ok(!('box' in p) || (p.box.w > 0 && p.box.h > 0), JSON.stringify(p));
    assert.ok(r.persons.some((p) => p.rule === 'heading-order' && !('box' in p)), JSON.stringify(r.persons));
  } finally { await g.close(); }
});
