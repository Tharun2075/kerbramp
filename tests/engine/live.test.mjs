/* E14: pages nobody prepared, read live. KERB_PAGES="url url", KERB_MODEL=real uses the real /api/fix (it spends the free daily model allowance), KERB_KEY is the test key that skips the limit per visitor, KERB_FETCH=here reads the pages from this machine, not through /api/page. KERB_OPENAI=http://localhost:9000/v1 with KERB_OPENAI_MODEL sends the questions to that OpenAI-style address on this machine, through our own server code; the live site is not touched and such runs are for finding faults, never for published counts. KERB_SAVE=folder keeps the exact repairs of each run. Skipped without KERB_PAGES. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { rig } from './stub.mjs';
import { local } from './openai.mjs';
const urls = (process.env.KERB_PAGES || '').split(/\s+/).filter(Boolean);
test('E14 live pages give their own results', { skip: !urls.length && 'no KERB_PAGES given' }, async () => {
  const pages = {};
  if (process.env.KERB_FETCH === 'here') for (const u of urls) pages[u] = await (await fetch(u, { headers: { accept: 'text/html' } })).text();
  const own = process.env.KERB_OPENAI ? await local(process.env.KERB_OPENAI, process.env.KERB_OPENAI_MODEL) : null;
  assert.ok(!(own && process.env.KERB_MODEL === 'real'), 'choose one: KERB_OPENAI or KERB_MODEL=real');
  const g = await rig({ pages, ...(own ? { fix: own.fix } : {}) }), seen = new Set();
  try {
    if (process.env.KERB_FETCH !== 'here') await g.page.unroute('**/api/page?*'); await g.page.unroute('**/api/image?*');
    if (process.env.KERB_MODEL === 'real') await g.page.unroute('**/api/fix');
    if (process.env.KERB_KEY) await g.page.route('**/api/fix', (r) => r.continue({ headers: { ...r.request().headers(), 'x-kr-key': process.env.KERB_KEY } }));
    /* Every question with its answer, so that the words can be judged later on the very run that was counted. */
    let asked = [];
    if (process.env.KERB_SAVE) g.page.on('response', (r) => {
      if (!r.url().endsWith('/api/fix')) return;
      const body = r.request().postDataJSON(), issues = body.issues?.map(({ image, ...issue }) => ({ ...issue, picture: Boolean(image) }));
      asked.push(r.json().then((answer) => ({ status: r.status(), page: body.page, issues, answer }), () => ({ status: r.status(), page: body.page, issues, answer: null })));
    });
    /* The page exactly as the hosted reader gave it, so that the same page can be measured again. */
    const read = {};
    if (process.env.KERB_SAVE) g.page.on('response', (r) => { const u = new URL(r.url()); if (u.pathname === '/api/page' && r.ok()) read[u.searchParams.get('u')] ??= r.text().catch(() => undefined); });
    for (const url of urls) {
      asked = [];
      const r = await g.run(/^\d$/.test(url) ? { sample: url } : { url });
      if (r.error) { console.log(url, JSON.stringify(r.error)); continue; }
      const state = (s) => r.fixes.filter((f) => f.state === s).length;
      const at = Date.now();
      await g.approve('all');
      const p = await g.patch().catch((x) => ({ check: String(x) }));
      console.log(`${url} | ${r.done.before} -> ${r.done.after} | kept ${state('applied')} undone ${state('rolled-back')} refused ${state('refused')} person ${r.persons.length} | ${r.done.ms} ms | ${r.meta.mode} ${r.meta.model} ${r.meta.notes} | export ${JSON.stringify(p.check)} by hand ${p.json?.byHand.length} in ${Date.now() - at} ms`);
      if (process.env.SHOW) { const w = {}; for (const f of r.fixes) if (f.state !== 'applied') { const k = `${f.state} ${f.rule}: ${f.why}`; w[k] = (w[k] || 0) + 1; } console.log(Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 8)); for (const s of r.steps) console.log('   ', s.name, s.ms, s.detail); }
      if (process.env.KERB_SAVE) {
        await mkdir(process.env.KERB_SAVE, { recursive: true });
        const html = pages[url] ?? await read[url], at = new Date().toISOString();
        await writeFile(`${process.env.KERB_SAVE}/${url.replace(/^https?:\/\//, '').replace(/\W+/g, '-').slice(0, 60)}-${at.replace(/\D/g, '').slice(0, 14)}.json`, JSON.stringify({
          url, at, source: own ? 'development model' : process.env.KERB_MODEL === 'real' ? 'live system' : 'stub', pageSha256: html && createHash('sha256').update(html).digest('hex'),
          done: r.done, meta: r.meta, steps: r.steps, fixes: r.fixes, persons: r.persons, asked: await Promise.all(asked), check: p.check, patch: p.json, diff: p.unifiedText, html,
        }));
      }
      assert.ok(r.done.ms <= 58000);
      /* A tag that is never closed can make fewer copies once it is repaired. */
      assert.ok(p.check.after >= r.done.after && p.check.after <= r.done.after + p.json.byHand.length, `${p.check.after}`);
      seen.add(JSON.stringify([r.done.before, r.fixes.map((f) => f.selector), r.meta.title]));
    }
    assert.equal(seen.size, urls.length);
  } finally { await g.close(); await own?.stop(); }
});
