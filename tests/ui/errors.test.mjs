import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { kit, run, ended, tabTo, wide, phone } from "./kit.mjs";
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
  const n = await p.locator("#notes .notice").allInnerTexts(); assert.equal(n.length, 4); assert.equal(new Set(n).size, 4); assert.match(n[3], /fixed rules/);
  assert.doesNotMatch(await p.innerText("#review"), /the AI wrote/);
  const q = await k.open({ fake: { notes: ["truncated"], mode: "rules" } }); await run(q);
  const m = await q.locator("#notes .notice").allInnerTexts(); assert.equal(m.length, 2); assert.match(m[1], /not available.*fixed rules only/);
});
test("U3 a reached limit is said once, and the time is true for the hour and for the day", async () => {
  const p = await k.open({ fake: { notes: ["limit"], mode: "rules" } }); await run(p);
  const n = await p.locator("#notes .notice").allInnerTexts(); assert.equal(n.length, 1);
  assert.match(n[0], /limit on AI calls.*fixed rules.*in an hour.*midnight UTC, 5:30 am in India/); assert.doesNotMatch(n[0], /not available|units/);
});
test("U3 used-up AI units are said plainly, next to the last run that had the AI", async () => {
  const example = JSON.parse(await readFile(new URL("../fixtures/results.example.json", import.meta.url))), full = await kit(example), r = example.lastRealRun;
  try {
    const p = await full.open({ fake: { notes: ["units"], mode: "rules" } }); await run(p);
    const n = await p.locator("#notes .notice").allInnerTexts(); assert.equal(n.length, 2);
    assert.match(n[0], /free AI units are used up or nearly used up.*midnight UTC, 5:30 am in India.*fixed rules/);
    assert.ok([r.title, "1 January 2026, 00:00 UTC", `from ${r.before} to ${r.after}`].every(t => n[1].includes(t)), n[1]);
    assert.doesNotMatch(await p.innerText("#review"), /the AI wrote/); assert.deepEqual(p.problems, []);
  } finally { await full.close(); }
  // One run can meet both limits: the visitor's own and the day's. Only the day's is said, so there is one time.
  const both = await k.open({ fake: { notes: ["limit", "units"], mode: "rules" } }); await run(both);
  const said = await both.locator("#notes .notice").allInnerTexts(); assert.equal(said.length, 1, said.join(" | ")); assert.match(said[0], /units are used up/);
  const q = await k.open({ fake: { notes: ["units"], mode: "rules" } }); await run(q); assert.equal(await q.locator("#notes .notice").count(), 1);
});
test("U3 a switched-off AI is said once, plainly", async () => {
  const p = await k.open({ fake: { notes: ["off"], mode: "rules" } }); await run(p);
  const n = await p.locator("#notes .notice").allInnerTexts(); assert.equal(n.length, 1); assert.match(n[0], /switched off.*fixed rules only/);
});
test("U3 a sample with saved words says when the AI wrote them", async () => {
  const p = await k.open({ fake: { notes: ["saved"], saved: "2026-12-27T01:00:00Z" } }); await run(p, 1);
  const n = await p.locator("#notes .notice").allInnerTexts(); assert.equal(n.length, 1); assert.match(n[0], /wrote these repairs on 27 December 2026 and we saved them.*tested now/);
});
test("U3 without the AI, a saved AI run is offered, but only when there is one", async () => {
  const at = "2026-12-27T01:00:00Z", has = await kit(undefined, { saved: { 1: at } }), other = await kit(undefined, { saved: { 2: at } }), broken = await kit(undefined, { saved: "broken" });
  const asked = p => { p.asked = 0; p.on("request", r => { if (r.url().endsWith("/api/saved")) p.asked++; }); return p; };
  try {
    for (const note of ["units", "limit", "off"]) for (const view of [wide, phone]) {
      const p = asked(await has.open({ view, fake: { notes: [note], mode: "rules" } })); await run(p, 2);
      const b = p.getByRole("button", { name: "Open a saved AI run", exact: true }); await b.waitFor({ timeout: 5000 });
      assert.match(await p.innerText("#offer"), /clinic sample.*AI wrote on 27 December 2026/); assert.ok((await b.boundingBox()).height >= 44); assert.equal(p.asked, 1);
      assert.equal(await p.locator("#notes .notice").count(), 1); assert.ok(await p.isVisible("#review")); assert.deepEqual(p.problems, []);
      await p.focus("#runtitle"); await tabTo(p, "#offer button"); await p.evaluate(() => { window.fake = { ...window.fake, notes: ["saved"], mode: "ai", saved: "2026-12-27T01:00:00Z" }; });
      await p.keyboard.press("Enter"); await p.waitForFunction(() => window.fakeInput.sample === 1); await ended(p);
      assert.match(await p.innerText("#notes"), /wrote these repairs on 27 December 2026 and we saved them/); assert.equal(await p.locator("#offer button").count(), 0); assert.equal(p.asked, 1);
    }
    // Nothing saved for sample 1, or no answer to the question: no button. With the AI at work nobody asks.
    for (const site of [k, other, broken]) {
      const p = asked(await site.open({ fake: { notes: ["units"], mode: "rules" } })), answered = p.waitForResponse(r => r.url().endsWith("/api/saved")); await run(p, 2); await answered; await p.waitForTimeout(200);
      assert.equal(p.asked, 1); assert.equal(await p.locator("#offer button").count(), 0); assert.equal(await p.innerText("#offer"), "");
    }
    const p = asked(await has.open()); await run(p, 2); await p.waitForTimeout(200); assert.equal(p.asked, 0); assert.equal(await p.locator("#offer button").count(), 0);
  } finally { await Promise.all([has, other, broken].map(x => x.close())); }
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
