/* E2, E5 (needs a person), E13 (role and names) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { open, lab } from './util.mjs';
import { rig } from './stub.mjs';
const expected = JSON.parse(await readFile(new URL('./expected.json', import.meta.url)));
const tally = (l) => l.reduce((o, h) => ({ ...o, [h.rule]: (o[h.rule] || 0) + 1 }), {});

test('E2 five samples: the scan equals the hand count, twice in a row', async () => {
  const { browser, context } = await open();
  try {
    const page = await lab(context);
    for (const n of ['1', '2', '3', '4', '5']) for (const turn of [1, 2]) {
      const r = await page.evaluate(async (n) => {
        const [{ createFrame }, { scan }] = await Promise.all([import('/engine/frame.js'), import('/engine/scan.js')]);
        const f = createFrame({ container: document.querySelector('#a') });
        const info = await f.load(await (await fetch('/samples/' + n)).text(), location.origin + '/samples/' + n);
        const s = await scan(f, info.elements, 10000);
        f.destroy();
        return s;
      }, n);
      assert.deepEqual(tally(r.violations), expected[n].faults, `sample ${n} turn ${turn}`);
      assert.equal(r.violations.length, expected[n].total);
      assert.deepEqual(tally(r.incomplete), expected[n].person, `sample ${n} person ${turn}`);
      assert.equal(Object.values(expected[n].faults).reduce((a, b) => a + b), expected[n].total);
    }
  } finally { await browser.close(); }
});

test('whole runs on samples 2 to 5, exported count equals the screen', async () => {
  const g = await rig();
  try {
    for (const n of [2, 3, 4, 5]) {
      const r = await g.run({ sample: n });
      assert.equal(r.error, null);
      assert.equal(r.done.before, expected[n].total);
      await g.approve('all');
      const p = await g.patch();
      console.log(`sample ${n}: ${r.done.before} -> ${r.done.after}, person ${r.persons.length}, undone ${r.fixes.filter((f) => f.state !== 'applied').length}, ${r.wall} ms, export ${JSON.stringify(p.check)}`);
      if (process.env.SHOW) for (const f of r.fixes) console.log('  ', f.state, f.rule, '|', f.role, '|', f.nameBefore, '->', f.nameAfter, '|', f.state === 'applied' ? '' : f.why);
      assert.equal(p.check.after, r.done.after);
      assert.equal(p.json.byHand.length, 0);
    }
  } finally { await g.close(); }
});
