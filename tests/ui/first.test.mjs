import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { kit, run, ended, tabTo, wide, phone } from "./kit.mjs";
let k, full; const example = JSON.parse(await readFile(new URL("../fixtures/results.example.json", import.meta.url)));
const none = { axe: "4.14.1", ruleSet: "WCAG 2.0 and 2.1 levels A and AA", updated: null, lastRealRun: null, pages: [] };
before(async () => { [k, full] = await Promise.all([kit(none), kit(example)]); });
after(() => Promise.all([k.close(), full.close()]));

test("U1 a sample run by keyboard, focus visible, counts announced", async () => {
  const p = await k.open();
  assert.ok(await tabTo(p, "[data-sample='1']") < 6, "the main button comes first"); assert.equal(await tabTo(p, "#u"), 1, "then the address box"); await p.focus("[data-sample='1']");
  await p.keyboard.press("Enter"); await ended(p);
  const said = (await p.evaluate(() => window.said)).join(" | ");
  assert.match(said, /10 automatic checks fail/); assert.match(said, /6 automatic checks fail, down from 10/); assert.match(said, /Finished\. 7 of 10 automatic checks cleared/);
  await tabTo(p, "#after .main"); await p.keyboard.press("Enter");
  assert.equal(await p.evaluate(() => document.activeElement.id), "reviewtitle");
  await tabTo(p, "#report"); assert.deepEqual(p.problems, []);
});
test("U1 the slider moves by keyboard and Try another page returns to the address box", async () => {
  for (const view of [wide, phone]) {
    const p = await k.open({ view, still: true }); await run(p);
    await p.focus("#slide"); const a = await p.inputValue("#slide"); await p.keyboard.press("ArrowRight"); assert.notEqual(await p.inputValue("#slide"), a);
    await p.click("text=Try another page"); assert.equal(await p.evaluate(() => document.activeElement.id), "u"); assert.ok(await p.isVisible("#u"));
  }
});
test("U5 the promises are on the page, the forbidden claims are not", async () => {
  const p = await k.open(), text = (await p.evaluate(() => document.body.textContent)).replace(/\s+/g, " ");
  for (const s of ["Your browser loads this page's own pictures and styles, as if you visited it", "AI system", "a person approves every change", "on average 57%", "Human oversight", "Consumer Protection Act", "DPDP", "never runs on a live site", "We keep no page, name or email. A scrambled form of your internet address is kept for up to 24 hours to limit use.", "not a guarantee", "NIST AI RMF TEVV"])
    assert.ok(text.includes(s), `missing: ${s}`);
  assert.match(text, /18/); assert.match(text, /public (web )?pages/i);
  assert.ok(await p.locator('a[href^="https://github.com/dequelabs/axe-core"]').count());
  assert.match(await p.textContent("[data-sample='3']"), /catch its own mistake/i); assert.match(await p.textContent("#planted"), /planted one wrong answer on purpose/);
  await run(p); assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /100%|certified|compliant|score|fixed for people/i);
});
test("the first screen: one main button, the student question, the planted mistake, in view on both sizes", async () => {
  for (const view of [wide, phone]) {
    const p = await k.open({ view }), main = p.locator(".lead button.main:visible"); assert.equal(await main.count(), 1); assert.equal(await main.innerText(), "Watch it repair a page");
    const b = await main.boundingBox(); assert.ok(b.y + b.height <= view.height && b.height >= 44);
    assert.match(await p.innerText("#title"), /^Watch an agent repair what locks out a blind reader$/); assert.match(await p.innerText(".line"), /blind classmate use your college's page\?/);
    await main.click(); await ended(p); assert.deepEqual(await p.evaluate(() => window.fakeInput), { sample: 1 }); assert.equal(await p.isVisible(".begin"), false); assert.equal(await p.isVisible("#hear"), false);
  }
});
test("Hear it: silent until pressed, one side at a time, stops, and hides where there is no voice", async () => {
  const init = () => { window.spoken = []; window.stops = 0; SpeechSynthesis.prototype.getVoices = () => window.none ? [] : [{ lang: "en" }]; SpeechSynthesis.prototype.speak = u => { window.spoken.push(u.text); window.last = u; }; SpeechSynthesis.prototype.cancel = () => { window.stops++; }; };
  const p = await k.open({ init }), spoken = () => p.evaluate(() => window.spoken), one = "[data-hear=before]", two = "[data-hear=after]";
  assert.deepEqual(await spoken(), []); assert.match(await p.innerText("#hear"), /text field, no name[\s\S]*text field: Phone number/);
  await tabTo(p, one); await p.keyboard.press("Enter"); assert.deepEqual(await spoken(), ["text field, no name."]); assert.equal(await p.innerText(one), "Stop reading");
  await tabTo(p, two); await p.keyboard.press("Enter"); assert.deepEqual(await spoken(), ["text field, no name.", "text field: Phone number."]); assert.equal(await p.innerText(one), "Hear it before"); assert.equal(await p.innerText(two), "Stop reading");
  await p.evaluate(() => window.last.onend()); assert.equal(await p.innerText(two), "Hear it after");
  await p.keyboard.press("Enter"); const n = await p.evaluate(() => window.stops); await run(p); assert.ok(await p.evaluate(() => window.stops) > n, "a run stops the voice"); assert.deepEqual(p.problems, []);
  const q = await k.open({ init: () => { SpeechSynthesis.prototype.getVoices = () => window.late ? [{ lang: "en" }] : []; } });
  assert.equal(await q.locator("[data-hear]:visible").count(), 0); assert.match(await q.innerText("#hear"), /text field, no name/);
  await q.evaluate(() => { window.late = true; speechSynthesis.dispatchEvent(new Event("voiceschanged")); }); assert.equal(await q.locator("[data-hear]:visible").count(), 2, "voices that load late");
  const none = await k.open({ init: () => Object.defineProperty(window, "speechSynthesis", { value: undefined }) }); assert.equal(await none.locator("[data-hear]:visible").count(), 0); assert.deepEqual(none.problems, []);
});
test("U6 reduced motion: the count and the slider jump, nothing animates", async () => {
  const p = await k.open({ still: true, init: () => { window.slid = new Set(); const f = () => { const s = document.querySelector("#slide"); if (s) window.slid.add(s.value); requestAnimationFrame(f); }; f(); } });
  await run(p); await p.waitForTimeout(300);
  const slid = await p.evaluate(() => [...window.slid]); assert.deepEqual(slid.filter((v) => !["30", "100", "35", "10"].includes(v)), [], `slider passed ${slid}`);
  assert.equal(await p.evaluate(() => document.getAnimations().filter(a => a.playState === "running").length), 0);
  const q = await k.open({ init: () => { window.slid = new Set(); const f = () => { const s = document.querySelector("#slide"); if (s) window.slid.add(s.value); requestAnimationFrame(f); }; f(); } });
  await run(q); await q.waitForTimeout(1200); assert.ok((await q.evaluate(() => window.slid.size)) > 8, "with motion allowed the slider glides");
});
test("U7 results come from results.json, an empty file says not measured yet", async () => {
  const e = await k.open(), f = await full.open();
  assert.match(await e.textContent("#measured"), /not measured yet/i); assert.doesNotMatch(await e.textContent("#results"), /\d+ of \d+/);
  const t = await f.textContent("#measured");
  for (const r of example.pages) for (const v of [r.name, r.before, r.after]) assert.ok(t.includes(String(v)), `missing ${v}`);
  assert.ok(t.includes(example.axe) && t.includes(example.ruleSet));
  const top = await f.textContent(".show"), last = example.lastRealRun; assert.ok(top.includes(String(last.after)) && top.includes(String(last.before)) && top.includes(last.title));
  assert.match(await f.evaluate(() => document.querySelector("#work").innerText), /axe-core/);
});
test("U10 a clean visitor: one press, a finished result under 60 s with the count falling", async () => {
  await Promise.all([wide, phone].map(async view => {
    const p = await k.open({ view, fake: { speed: 1 } }), t = Date.now(), seen = new Set();
    const b = await p.locator("[data-sample='1']").boundingBox(); assert.ok(b.y + b.height <= view.height, "the button is on the first screen");
    await p.click("[data-sample='1']");
    while (!(await p.$("body[data-state=done]"))) { seen.add(await p.innerText("#big")); await p.waitForTimeout(120); }
    await p.waitForTimeout(1500); seen.add(await p.innerText("#big"));
    assert.ok(Date.now() - t < 60000); const n = [...seen].filter(Boolean).map(Number); assert.equal(n[0], 10); assert.equal(n.at(-1), 3); assert.ok(n.includes(6));
    const big = await p.locator("#big").boundingBox(); assert.ok(big.y >= 0 && big.y < view.height, "the result is in view"); assert.deepEqual(p.problems, []);
  }));
});
test("page weight stays under 350 KB before a run", async () => {
  const p = await k.open(); const got = []; p.on("response", r => got.push(r.body().then(b => b.length, () => 0)));
  await p.reload({ waitUntil: "networkidle" }); const sum = (await Promise.all(got)).reduce((a, b) => a + b, 0); console.log(`page weight ${sum} bytes, uncompressed`); assert.ok(sum > 50000 && sum < 350 * 1024);
});
test("a phone with filled results: the page never scrolls sideways, the slope is wide enough to read", async () => {
  await Promise.all([phone, { width: 320, height: 700 }].map(async view => {
    const p = await full.open({ view, still: true }); await p.waitForSelector("#results table");
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), view.width);
    assert.equal(await p.isVisible("#ramp"), false, "the first screen leads with the picture"); await run(p);
    assert.ok((await p.locator("#ramp").boundingBox()).width > 120); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), view.width);
  }));
});
