import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { kit, run, ended } from "./kit.mjs";
let k; before(async () => { k = await kit(); }); after(() => k.close());
const codes = ["bad_url", "blocked_host", "blocked_caller", "not_html", "too_big", "rate_limited", "upstream_error", "upstream_timeout", "bad_input", "frame_failed", "frame_navigated", "js_only", "scan_timeout"];

test("U3 every error code has its own plain sentence and a next step", async () => {
  const seen = new Set();
  await Promise.all(codes.map(async error => {
    const p = await k.open({ fake: { error } }); await p.fill("#u", "example.org"); await p.keyboard.press("Enter"); await ended(p);
    const text = await p.innerText(".oops p"); assert.ok(text.length > 30 && !text.includes("_"), error); assert.ok(!text.startsWith("Something went wrong"), error); seen.add(text);
    assert.ok(await p.locator(".oops button").count() >= 1); assert.equal(await p.evaluate(() => document.activeElement.closest(".oops") !== null), true);
    await p.waitForFunction(t => window.said.includes(t), text, { timeout: 2000 }); assert.equal(await p.innerText("#big"), "");
    await p.click(".oops button"); assert.deepEqual(p.problems, []);
  }));
  assert.equal(seen.size, codes.length);
});
test("U3 every note is shown, and rules mode says so", async () => {
  const p = await k.open({ fake: { notes: ["css-blocked", "truncated", "js-only", "limit"], mode: "rules" } }); await run(p);
  const n = await p.locator("#notes .notice").allInnerTexts(); assert.equal(n.length, 5); assert.equal(new Set(n).size, 5); assert.match(n[4], /fixed rules only/);
  assert.doesNotMatch(await p.innerText("#review"), /the AI wrote/);
});
test("U3 a slow run still shows progress at 30 s", async () => {
  const p = await k.open({ fake: { hang: 32000, speed: 1 } }); await p.click("[data-sample='1']"); await p.waitForTimeout(5000);
  const a = await p.innerText("#busy"); await p.waitForTimeout(25500); const b = await p.innerText("#busy");
  assert.match(a, /\d s$/); assert.match(b, /Still working\..*3\d s/); assert.ok(await p.isVisible("#stop"));
  await p.click("#stop"); assert.equal(await p.getAttribute("body", "data-state"), "idle");
});
test("the address, pasted HTML and samples reach the engine as the contract says", async () => {
  const p = await k.open({ fake: { error: "bad_url" } }), input = () => p.evaluate(() => window.fakeInput);
  await p.fill("#u", "example.org/a"); await p.keyboard.press("Enter"); await ended(p); assert.deepEqual(await input(), { url: "https://example.org/a" });
  const q = await k.open(); await q.click("#swap"); await q.fill("#html", "<h1>Hi</h1>"); await q.click("#gohtml"); await ended(q); assert.deepEqual(await q.evaluate(() => window.fakeInput), { html: "<h1>Hi</h1>" });
  for (const n of [1, 2, 3]) { const s = await k.open(); await run(s, n); assert.deepEqual(await s.evaluate(() => window.fakeInput), { sample: n }); }
});
