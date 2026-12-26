import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { rig } from './stub.mjs';
const fixture = JSON.parse(await readFile(new URL('../fixtures/events.json', import.meta.url)));
const shape = (o) => Object.keys(o).filter((k) => !['t', 'at', 'type', 'event'].includes(k)).sort().join();

test('whole run on sample 1 with a stubbed model, under 60 s, events in contract shape', async () => {
  const g = await rig();
  try {
    const r = await g.run({ sample: 1 });
    if (process.env.SHOW) console.log(JSON.stringify(r, null, 1).slice(0, 9000));
    assert.equal(r.error, null);
    assert.ok(r.wall < 60000);
    assert.ok(r.done.after < r.done.before);
    assert.equal(r.counts.at(-1).barriers, r.done.after);
    assert.equal(r.order.at(-1), 'done');
    for (const [t, list] of [['step', r.steps], ['count', r.counts], ['fix', r.fixes], ['meta', [r.meta]], ['done', [r.done]]]) {
      const want = { step: 'detail,ms,n,name', count: 'barriers,needsPerson,round', meta: 'mode,model,notes,title,url', done: 'after,before,fixes,ms',
        fix: 'after,before,box,draft,id,nameAfter,nameBefore,role,rule,selector,state,why' }[t];
      for (const x of list) assert.equal(shape(x), want, t);
    }
    await g.approve('all');
    const p = await g.patch();
    if (process.env.SHOW) console.log(p.unifiedText.slice(0, 5000).replace(/data:image[^"]{40,}/g, 'data'), p.check, p.json.byHand);
    assert.equal(p.check.after, r.done.after);
    console.log(`sample 1: ${r.done.before} -> ${r.done.after}, ${r.wall} ms, export ${JSON.stringify(p.check)}`);
    assert.deepEqual(g.page.problems, []);
  } finally { await g.close(); }
});
