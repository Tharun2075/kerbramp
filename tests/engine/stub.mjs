/* A stand-in for the model: it answers from the facts in issue.context, never from the page. */
import { open, lab } from './util.mjs';
const PALE = /nearest passing text colour (#[0-9a-f]{6})/, LEVEL = /suggested level: (h[1-6])/;
export function propose(issue, words = {}) {
  const set = (name, value) => ({ op: 'setAttr', name, value });
  if (words[issue.rule]) { const w = words[issue.rule]; return typeof w === 'function' ? w(issue) : w; }
  switch (issue.rule) {
    case 'color-contrast': return { op: 'setStyle', name: 'color', value: (issue.context.match(PALE) || [])[1] || '#000000' };
    case 'heading-order': return { op: 'setTag', name: '', value: (issue.context.match(LEVEL) || [])[1] || 'h2' };
    case 'html-has-lang': case 'html-lang-valid': case 'valid-lang': return set('lang', 'en');
    case 'image-alt': case 'input-image-alt': return set('alt', `Stub description number ${issue.srcIndex}`);
    case 'label': case 'select-name': return /unattached label/.test(issue.context) ? set('id', `kr-${issue.srcIndex}`) : set('aria-label', `Stub field number ${issue.srcIndex}`);
    case 'empty-heading': return { op: 'setText', name: '', value: `Stub heading ${issue.srcIndex}` };
    default: return set('aria-label', `Stub name number ${issue.srcIndex}`);
  }
}
export const answer = (body, words) => ({
  title: body.page.title, model: 'stub-model', mode: 'ai', needsHuman: [],
  fixes: body.issues.map((i) => ({ id: i.id, srcIndex: i.srcIndex, selector: i.selector, hash: i.hash, patch: propose(i, words), why: 'Stub reason.', confidence: 'high' })),
});
/* One tab with the engine in it. on.fix(body) -> answer object, a string (sent raw) or 'hang'. */
export async function rig({ fix = (b) => answer(b), pages = {}, image, words, args, over = process.env.KERB_OVER } = {}) {
  const { browser, context } = await open(args);
  const page = await lab(context);
  /* over: the engine files of this folder, on a page of the hosted copy. */
  if (over) await page.route('**/engine/**', (r) => r.fulfill({ path: over + new URL(r.request().url()).pathname }));
  const on = { fix, words, bodies: [], images: [], asked: [] };
  await page.route('**/api/fix', async (r) => {
    const body = r.request().postDataJSON();
    on.bodies.push(body); on.asked.push(Date.now());
    const a = on.words ? answer(body, on.words) : await on.fix(body);
    if (a === 'hang') return;
    await r.fulfill({ contentType: 'application/json', body: typeof a === 'string' ? a : JSON.stringify(a) }).catch(() => {});
  });
  await page.route('**/api/page?*', (r) => {
    const u = new URL(r.request().url()).searchParams.get('u'), html = pages[u];
    return html === undefined ? r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"upstream_error","hint":"no page"}' })
      : r.fulfill({ contentType: 'text/html', headers: { 'x-final-url': u, 'x-truncated': '0' }, body: html });
  });
  await page.route('**/api/image?*', (r) => { on.images.push(r.request().url()); return image ? image(r) : r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"upstream_error","hint":""}' }); });
  await page.evaluate(async () => {
    const { createEngine } = await import('/engine/loop.js');
    window.e = createEngine({ beforeEl: document.querySelector('#b'), afterEl: document.querySelector('#a') });
    window.ev = [];
    for (const t of ['step', 'count', 'fix', 'meta', 'person', 'done', 'error']) e.addEventListener(t, (x) => ev.push({ t, at: Math.round(performance.now() - (window.t0 || 0)), ...x.detail }));
  });
  const run = (input) => page.evaluate(async (input) => {
    ev.length = 0; window.t0 = performance.now();
    let done = null, error = null;
    try { done = await e.run(input); } catch (x) { error = { code: x.code, hint: x.hint }; }
    const of = (t) => ev.filter((x) => x.t === t);
    return { done, error, wall: Math.round(performance.now() - t0), steps: of('step'), counts: of('count'), fixes: of('fix'), persons: of('person'), meta: of('meta').at(-1), order: ev.map((x) => x.t) };
  }, input);
  const approve = (ids) => page.evaluate((ids) => { for (const f of ev.filter((x) => x.t === 'fix')) e.setApproved(f.id, ids === 'all' || ids.includes(f.id)); }, ids);
  const patch = () => page.evaluate(() => e.exportPatch());
  return { browser, context, page, on, run, approve, patch, close: () => browser.close() };
}
