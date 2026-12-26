import { chromium } from 'playwright-core';
export const BASE = process.env.KERB_BASE || 'http://localhost:8788';
export async function open(args = []) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args });
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  return { browser, context };
}
/* An empty page on our own origin with two boxes; the engine is imported into it. */
export async function lab(context, { page404 = '/engine-lab' } = {}) {
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') page.problems.push(m.text()); });
  page.on('pageerror', (e) => page.problems.push(String(e)));
  await page.route('**' + page404, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><title>lab</title><div id="b" style="width:640px"></div><div id="a" style="width:640px"></div></html>' }));
  await page.goto(BASE + page404).catch(async (e) => { await context.browser().close(); throw e; });
  return page;
}
