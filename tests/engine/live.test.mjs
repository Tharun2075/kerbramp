/* E14: pages nobody prepared, read live. KERB_PAGES="url url", KERB_MODEL=real uses the real /api/fix (it spends the free daily model allowance), KERB_KEY is the test key that skips the limit per visitor, KERB_FETCH=here reads the pages from this machine, not through /api/page. Skipped without KERB_PAGES. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './stub.mjs';
const urls = (process.env.KERB_PAGES || '').split(/\s+/).filter(Boolean);
test('E14 live pages give their own results', { skip: !urls.length && 'no KERB_PAGES given' }, async () => {
  const pages = {};
  if (process.env.KERB_FETCH === 'here') for (const u of urls) pages[u] = await (await fetch(u, { headers: { accept: 'text/html' } })).text();
  const g = await rig({ pages }), seen = new Set();
  try {
    if (process.env.KERB_FETCH !== 'here') await g.page.unroute('**/api/page?*'); await g.page.unroute('**/api/image?*');
    if (process.env.KERB_MODEL === 'real') await g.page.unroute('**/api/fix');
    if (process.env.KERB_KEY) await g.page.route('**/api/fix', (r) => r.continue({ headers: { ...r.request().headers(), 'x-kr-key': process.env.KERB_KEY } }));
    for (const url of urls) {
      const r = await g.run(/^\d$/.test(url) ? { sample: url } : { url });
      if (r.error) { console.log(url, JSON.stringify(r.error)); continue; }
      const state = (s) => r.fixes.filter((f) => f.state === s).length;
      const at = Date.now();
      await g.approve('all');
      const p = await g.patch().catch((x) => ({ check: String(x) }));
      console.log(`${url} | ${r.done.before} -> ${r.done.after} | kept ${state('applied')} undone ${state('rolled-back')} refused ${state('refused')} person ${r.persons.length} | ${r.done.ms} ms | ${r.meta.mode} ${r.meta.model} ${r.meta.notes} | export ${JSON.stringify(p.check)} by hand ${p.json?.byHand.length} in ${Date.now() - at} ms`);
      if (process.env.SHOW) { const w = {}; for (const f of r.fixes) if (f.state !== 'applied') { const k = `${f.state} ${f.rule}: ${f.why}`; w[k] = (w[k] || 0) + 1; } console.log(Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 8)); for (const s of r.steps) console.log('   ', s.name, s.ms, s.detail); }
      assert.ok(r.done.ms <= 58000);
      /* A tag that is never closed can make fewer copies once it is repaired. */
      assert.ok(p.check.after >= r.done.after && p.check.after <= r.done.after + p.json.byHand.length, `${p.check.after}`);
      seen.add(JSON.stringify([r.done.before, r.fixes.map((f) => f.selector), r.meta.title]));
    }
    assert.equal(seen.size, urls.length);
  } finally { await g.close(); }
});
