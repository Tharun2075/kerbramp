import test from 'node:test';
import assert from 'node:assert/strict';
import { open, lab, BASE } from './util.mjs';

test('frame proof: axe runs in the opaque-origin frame ' + BASE, async () => {
  const { browser, context } = await open();
  try {
    const page = await lab(context);
    const r = await page.evaluate(async () => {
      const { createFrame } = await import('/engine/frame.js');
      const f = createFrame({ container: document.querySelector('#a') });
      const html = await (await fetch('/samples/1')).text();
      const t = performance.now();
      const load = await f.load(html, location.origin + '/samples/1');
      const scan = await f.call('scan', { options: { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, rules: { 'heading-order': { enabled: true }, 'empty-heading': { enabled: true } }, preload: false, iframes: false, resultTypes: ['violations', 'incomplete'] } });
      let reach = 'blocked';
      try { reach = f.el.contentWindow.document ? 'open' : 'blocked'; } catch { /* opaque origin */ }
      return { load, reach, axe: await f.call('ping'), v: scan.violations.map((x) => x.key), inc: scan.incomplete.map((x) => x.key), ms: Math.round(performance.now() - t) };
    });
    console.log(JSON.stringify(r), JSON.stringify(page.problems));
    assert.equal(r.reach, 'blocked');
    assert.equal(r.axe, '4.14.1');
    assert.ok(r.v.length > 0);
    assert.ok(!page.problems.some((p) => /unsafe-eval/.test(p)));
  } finally { await browser.close(); }
});
