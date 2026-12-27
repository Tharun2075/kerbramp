// Shared by the screen tests: headless Chrome with a throwaway profile, and a page wired to the stand-in engine.
import { chromium } from "playwright-core";
import { serve } from "./serve.mjs";
export const wide = { width: 1440, height: 900 }, phone = { width: 390, height: 844 };
// Without results of its own a test gets an empty file, never the shipped numbers, which change with every count.
const EMPTY = { axe: "4.14.1", ruleSet: "", updated: null, lastRealRun: null, pages: [] };
export async function kit(results = EMPTY, more = {}) {
  const site = await serve(0, { results, ...more }), browser = await chromium.launch({ channel: "chrome", headless: true });
  return {
    url: site.url,
    async open({ fake = {}, view = wide, dark = false, still = false, init } = {}) {
      const ctx = await browser.newContext({ viewport: view, colorScheme: dark ? "dark" : "light", reducedMotion: still ? "reduce" : "no-preference", acceptDownloads: true });
      const page = await ctx.newPage(); page.problems = [];
      page.on("pageerror", e => page.problems.push(String(e))); page.on("console", m => m.type() === "error" && !m.text().startsWith("Blocked script execution in 'about:srcdoc'") && page.problems.push(m.text()));
      await page.addInitScript(f => {
        if (window !== window.top) return; // the shipped engine opens frames, which have nothing to say
        window.fake = f; window.said = [];
        addEventListener("DOMContentLoaded", () => new MutationObserver(() => window.said.push(document.querySelector("#say").textContent)).observe(document.querySelector("#say"), { childList: true, characterData: true, subtree: true }));
      }, { speed: 0.03, ...fake });
      if (init) await page.addInitScript(init);
      await page.goto(site.url); await page.evaluate(() => document.fonts.ready);
      return page;
    },
    async close() { await browser.close(); await site.close(); },
  };
}
export const run = async (page, n = 1) => { await page.click(`[data-sample="${n}"]`); await ended(page); };
export const ended = (page, timeout = 60000) => page.waitForSelector("body[data-state=done]", { timeout });
export const toEnd = async page => { await page.locator("#end").scrollIntoViewIfNeeded(); await page.waitForFunction(() => !document.querySelector("#report").hasAttribute("aria-disabled")); };
// Tab until the focused element matches; every stop must be visible and show its focus.
export async function tabTo(page, sel, max = 90) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const s = await page.evaluate(q => {
      const e = document.activeElement, r = e.getBoundingClientRect(), c = getComputedStyle(e), h = e.id === "slide" ? getComputedStyle(document.querySelector("#handle")) : c;
      const ring = x => (x.outlineStyle !== "none" && parseFloat(x.outlineWidth) >= 2) || x.boxShadow !== "none";
      const y = Math.min(r.bottom - 2, Math.max(r.top + 2, 1)), over = document.elementFromPoint(Math.min(innerWidth - 2, r.left + r.width / 2), Math.min(innerHeight - 2, r.top + r.height / 2));
      return { body: e === document.body, hit: e.matches(q), ring: ring(c) || ring(h), seen: r.bottom > 0 && y < innerHeight && r.width > 0, covered: !!over?.closest("#export") && !e.closest("#export"), who: e.id || e.textContent.trim().slice(0, 40) || e.tagName };
    }, sel);
    if (s.body) continue;
    if (!s.ring) throw new Error(`no visible focus on "${s.who}"`);
    if (!s.seen) throw new Error(`focus is off the screen on "${s.who}"`);
    if (s.covered) throw new Error(`focus is hidden under the download bar on "${s.who}"`);
    if (s.hit) return i + 1;
  }
  throw new Error(`Tab never reached ${sel}`);
}
