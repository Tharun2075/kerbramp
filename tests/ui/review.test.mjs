import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { kit, run, tabTo, toEnd } from "./kit.mjs";
let k; before(async () => { k = await kit(); }); after(() => k.close());
const approved = p => p.evaluate(() => window.fakeApproved || []);

test("U4 locked until seen, a reject changes list, count and export, the rest shows its why", async () => {
  const p = await k.open(); await run(p);
  assert.equal(await p.getAttribute("#patch", "aria-disabled"), "true"); assert.equal(await p.getAttribute("#report", "aria-disabled"), "true");
  assert.deepEqual(await approved(p), [], "nothing is approved at the start"); assert.match(await p.innerText("#approved"), /^0 of 7/);
  await toEnd(p); await p.click("#all"); assert.match(await p.innerText("#approved"), /^3 of 7/); assert.match(await p.innerText("#patch"), /3 repairs/);
  await p.click("#plain .item[data-id='3'] input"); assert.match(await p.innerText("#approved"), /^2 of 7/); assert.match(await p.innerText("#patch"), /2 repairs/);
  await p.click("#words [data-id='2'] >> text=Reject"); assert.match(await p.innerText("#words [data-id='2']"), /Rejected/);
  const [d] = await Promise.all([p.waitForEvent("download"), p.click("#patch")]), text = await readFile(await d.path(), "utf8");
  assert.match(text, /fix 8/); assert.doesNotMatch(text, /fix 3:|fix 2:/);
  await p.waitForSelector("#exported pre"); assert.match(await p.innerText("#exported"), /10 automatic checks failed before, 8 after/); assert.match(await p.innerText("#exported"), /axe-core 4\.14\.1/);
  const not = await p.innerText("#not"); assert.match(not, /Undone/); assert.match(not, /Refused/); assert.match(not, /3\.9 to 1/);
  const ev = JSON.parse(await readFile(new URL("../fixtures/events.json", import.meta.url))), ask = await p.innerText("#people");
  for (const { type, detail } of ev) { if (type === "person") assert.ok(ask.includes(detail.question) && ask.includes(detail.why) && detail.question.endsWith("?")); if (type === "fix" && detail.state !== "applied") assert.ok(not.includes(detail.why)); }
  assert.equal(await p.locator("#people .item").count(), 2, "the same question is asked once"); await p.click("#people summary"); assert.match(await p.innerText("#people"), /1 more place with the same question[\s\S]*footer > \.second-place/);
  assert.equal(await p.locator("#trace .places").innerText(), "2 places on the page");
  const [r] = await Promise.all([p.waitForEvent("download"), p.click("#report")]); assert.match(r.suggestedFilename(), /\.html$/);
  await p.click("#plain .item[data-id='9'] input"); assert.equal(await p.innerText("#exported"), "", "an old result is cleared when the choice changes");
  assert.deepEqual(p.problems, []);
});
test("U4b and U9 approve, edit, reject and decorative by keyboard, focus moves on", async () => {
  const p = await k.open(); await run(p); const id = () => p.evaluate(() => document.activeElement.id);
  assert.match(await p.innerText("#all"), /Approve all 3 rule repairs/); assert.match(await p.innerText("#words"), /draft/i);
  await p.focus("#reviewtitle"); await tabTo(p, "#w1"); await p.keyboard.press("Enter"); await p.waitForFunction(() => document.activeElement.id === "w2"); assert.deepEqual(await approved(p), ["1"]);
  await p.keyboard.press("ControlOrMeta+A"); await p.keyboard.type("Nurse at the front desk"); await p.keyboard.press("Enter"); await p.waitForFunction(() => document.activeElement.id === "w4");
  assert.match(await p.innerText("#words [data-id='2']"), /Nurse at the front desk/);
  await tabTo(p, "#words [data-id='4'] button:text-is('Reject')".replace(":text-is('Reject')", "[type=button]")); await p.keyboard.press("Enter"); await p.waitForFunction(() => document.activeElement.id === "w7");
  await p.keyboard.press("Enter"); await p.waitForFunction(() => document.activeElement.id === "all"); await p.keyboard.press("Enter");
  assert.deepEqual((await approved(p)).sort(), ["1", "2", "3", "7", "8", "9"]); assert.equal(await id(), "all");
  await p.click("#words [data-id='2'] >> text=Change"); assert.equal(await id(), "w2"); assert.ok(!(await approved(p)).includes("2"));
  await p.fill("#w2", ""); await p.keyboard.press("Enter"); assert.match(await p.innerText("#w2e"), /mark the image as decorative/);
  await tabTo(p, "#words [data-id='2'] .acts button:last-child"); await p.keyboard.press("Enter"); await p.waitForSelector("#words [data-id='2'].closed");
  assert.match(await p.innerText("#words [data-id='2']"), /Decorative/); assert.deepEqual(p.problems, []);
});
test("U9 each repair says what a screen reader is told, before and after", async () => {
  const p = await k.open(); await run(p); const items = p.locator("#words .item, #plain .item"); assert.equal(await items.count(), 7);
  for (const t of await items.allInnerTexts()) assert.match(t, /A screen reader is told\s+Before\s+\S[\s\S]*After\s+\S/);
  assert.match(await p.innerText("#words [data-id='7']"), /button, no name[\s\S]*button: Book a visit/); assert.match(await p.innerText("#review"), /This does not replace testing with a real screen reader/);
  assert.match(await p.innerText("#bigtext"), /7 of 10 automatic checks cleared, a person still needs to test/); assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /\d+ ?\/ ?100|\bscore\b/i);
});
test("U8 read-aloud speaks before and after, stops, and hides where it is missing", async () => {
  const p = await k.open({ init: () => { window.spoken = []; window.stops = 0; SpeechSynthesis.prototype.speak = u => window.spoken.push(u.text); SpeechSynthesis.prototype.cancel = () => { window.stops++; }; } }); await run(p);
  await p.focus("#w7"); await tabTo(p, "[data-id='7'] .hear"); await p.keyboard.press("Enter");
  assert.deepEqual(await p.evaluate(() => window.spoken), ["Before. button, no name.", "After. button: Book a visit."]); assert.equal(await p.innerText("[data-id='7'] .hear"), "Stop reading");
  const n = await p.evaluate(() => window.stops); await p.keyboard.press("Enter"); assert.ok(await p.evaluate(() => window.stops) > n); assert.equal(await p.innerText("[data-id='7'] .hear"), "Hear before and after");
  const q = await k.open({ init: () => Object.defineProperty(window, "speechSynthesis", { value: undefined }) }); await run(q); assert.equal(await q.locator(".hear").count(), 0); assert.deepEqual(q.problems, []);
});
