/* E11: the clock. These runs take the full time on purpose. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, answer } from './stub.mjs';
const doc = (b) => `<!doctype html><html lang="en"><head><title>Test page</title></head><body><h1>Village news</h1><p>The bridge opens again on Monday after two weeks of work.</p>${b}</body></html>`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const buttons = (n) => Array.from({ length: n }, () => '<button></button>').join('\n');

test('E11 the clock', { concurrency: true }, async (t) => {
  await Promise.all([
    t.test('a model that never answers', async () => {
      const g = await rig({ fix: () => 'hang' });
      try {
        const start = Date.now(), r = await g.run({ html: doc(buttons(12)) });
        console.log(`E11 never answers: done at ${r.done.ms} ms, calls ${g.on.asked.length}, last at ${Math.max(...g.on.asked) - start} ms`);
        assert.equal(r.error, null); assert.ok(r.wall <= 58000);
        assert.ok(g.on.asked.every((a) => a - start <= 40500));
        assert.equal(r.persons.length, 12); assert.equal(r.order.at(-1), 'done');
      } finally { await g.close(); }
    }),
    t.test('a failed group of 12 on a page of 5,000 elements, answers at the last moment', async () => {
      const g = await rig();
      try {
        const html = doc(buttons(12) + Array.from({ length: 2500 }, (_, i) => `<p>Line <b>${i}</b></p>`).join('\n'));
        g.on.fix = async (b) => { await sleep(Math.max(0, 39000 - (Date.now() - start))); const a = answer(b); a.fixes.at(-1).patch = { op: 'setAttr', name: 'lang', value: 'en' }; return a; };
        const start = Date.now(), r = await g.run({ html });
        const late = r.fixes.filter((f) => /Not tested in time/.test(f.why));
        console.log(`E11 5,000 elements: done at ${r.done?.ms} ms, calls ${g.on.asked.length}, last at ${Math.max(...g.on.asked) - start} ms, kept ${r.done?.fixes}, not tested ${late.length}`);
        assert.equal(r.error, null); assert.ok(r.wall <= 58000);
        assert.ok(g.on.asked.every((a) => a - start <= 40500));
        assert.ok(late.every((f) => f.state === 'rolled-back'));
        const named = await g.page.frames().filter((f) => /\/frame/.test(f.url()))[1].evaluate(() => document.querySelectorAll('button[aria-label],button[lang]').length);
        assert.equal(named, r.done.fixes); assert.equal(r.done.before - r.done.after, r.done.fixes);
      } finally { await g.close(); }
    }),
    t.test('slow scans: what was not tested in time is undone and listed', async () => {
      const g = await rig();
      try {
        g.on.fix = async (b) => {
          await Promise.all(g.page.frames().filter((f) => /\/frame/.test(f.url())).map((f) => f.evaluate(() => { if (window.slowed) return; window.slowed = true; const run = axe.run; axe.run = (...a) => new Promise((ok) => { setTimeout(ok, 3500); }).then(() => run.apply(axe, a)); })));
          await sleep(Math.max(0, 38000 - (Date.now() - start)));
          const a = answer(b); a.fixes.at(-1).patch = { op: 'setAttr', name: 'lang', value: 'en' }; return a;
        };
        const start = Date.now(), r = await g.run({ html: doc(buttons(12)) });
        const late = r.fixes.filter((f) => /Not tested in time/.test(f.why));
        console.log(`E11 slow scans: done at ${r.done?.ms} ms, kept ${r.done?.fixes}, not tested ${late.length}`);
        assert.equal(r.error, null); assert.ok(r.wall <= 58000);
        assert.equal(r.done.fixes + r.fixes.filter((f) => f.state === 'rolled-back').length, 12); /* every proposal is accounted for */
        assert.equal(r.persons.length, 0);
        assert.ok(late.length > 0 && late.every((f) => f.state === 'rolled-back'));
        assert.equal(r.done.before - r.done.after, r.done.fixes);
        const named = await g.page.frames().filter((f) => /\/frame/.test(f.url()))[1].evaluate(() => document.querySelectorAll('button[aria-label],button[lang]').length);
        assert.equal(named, r.done.fixes);
      } finally { await g.close(); }
    }),
    t.test('a scan that never ends -> scan_timeout', async () => {
      const g = await rig();
      try {
        await g.context.route('**/engine/vendor/axe.min.js', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()) + ';axe.run=function(){return new Promise(function(){})};' }); });
        const r = await g.run({ html: doc(buttons(1)) });
        assert.equal(r.error?.code, 'scan_timeout'); assert.ok(r.wall < 58000); assert.ok(!r.order.includes('done'));
        assert.equal(r.order.at(-1), 'error');
      } finally { await g.close(); }
    }),
    t.test('cancel() stops a run', async () => {
      const g = await rig({ fix: () => 'hang' });
      try {
        const going = g.run({ html: doc(buttons(3)) });
        while (!g.on.asked.length) await sleep(30);
        const at = Date.now();
        await g.page.evaluate(() => e.cancel());
        const r = await going;
        assert.ok(Date.now() - at < 1500); assert.equal(r.error, null);
        const calls = g.on.asked.length; await sleep(1500); assert.equal(g.on.asked.length, calls);
        g.on.fix = (b) => answer(b);
        assert.equal((await g.run({ html: doc(buttons(3)) })).done.after, 0);
      } finally { await g.close(); }
    }),
  ]);
});
