/* Keeps one real answer for each sample page, so that pressing a sample spends nothing.
   KERB_BASE=<hosted address> KERB_KEY=<test key> node tests/engine/save-samples.mjs [output file]
   KERB_FAKE=1 uses the stand-in model, to test this script; give an output file then. */
import { writeFile } from 'node:fs/promises';
import { rig } from './stub.mjs';
import { keyOf } from '../../functions/_lib/saved.js';
const fake = process.env.KERB_FAKE === '1';
const out = process.argv[2] || (fake ? null : new URL('../../functions/_lib/saved-data.js', import.meta.url));
if (!out) throw new Error('Fix: give an output file, a stand-in answer must never be saved in the product');
const g = await rig(), saved = {};
try {
  if (!fake) {
    await g.page.unroute('**/api/fix'); await g.page.unroute('**/api/image?*');
    await g.page.route('**/api/fix', (r) => r.continue({ headers: { ...r.request().headers(), 'x-kr-key': process.env.KERB_KEY } }));
  }
  let answers, model, bad;
  g.page.on('response', (r) => {
    if (!r.url().endsWith('/api/fix')) return;
    bad.push(r.json().then((data) => {
      const asked = new Map(r.request().postDataJSON().issues.map((i) => [i.id, i]));
      if (data.mode === 'ai') model = data.model;
      /* The first answer for an element counts; a second one belongs to a page that is already changed. */
      for (const f of data.fixes) answers[keyOf(asked.get(f.id))] ??= { patch: f.patch, why: f.why, confidence: f.confidence };
      for (const p of data.needsHuman) answers[keyOf(asked.get(p.id))] ??= { person: p.why };
      return null;
    }).catch((x) => String(x)));
  });
  for (const sample of ['1', '2', '3', '4', '5']) {
    answers = {}; model = null; bad = [];
    const r = await g.run({ sample });
    const faults = (await Promise.all(bad)).filter(Boolean);
    if (r.error || faults.length || !model) throw new Error(`sample ${sample}: no real model answer, nothing saved. ${JSON.stringify(r.error)} ${faults} ${r.meta?.notes}`);
    saved[sample] = { at: new Date().toISOString(), model, answers };
    console.log(`sample ${sample}: ${r.done.before} -> ${r.done.after}, ${Object.keys(answers).length} answers, ${model}`);
  }
} finally { await g.close(); }
await writeFile(out, `// Written by tests/engine/save-samples.mjs from real answers. Do not edit by hand.\nexport default ${JSON.stringify(saved, null, 1)};\n`);
