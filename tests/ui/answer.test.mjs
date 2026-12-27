// The questions for a person, answered on the screen, with the shipped engine and no AI.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { kit, ended, tabTo, toEnd, wide } from "./kit.mjs";
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
let k; before(async () => { k = await kit(undefined, { real: true }); }); after(() => k.close());

async function paste(view) {
  const p = await k.open({ view });
  await p.click("#swap"); await p.fill("#html", await readFile(new URL("../fixtures/answer-page.html", import.meta.url), "utf8")); await p.click("#gohtml"); await ended(p, 120000);
  return p;
}
const open = p => p.locator("#people [data-q]").count();
const said = p => p.innerText("#say");
const hears = (p, re) => p.waitForFunction(s => new RegExp(s).test(document.querySelector("#say").textContent), re.source, { timeout: 15000 });
const NOW = /(\d+) automatic checks? fails? now/;
const failing = async p => { await hears(p, NOW); return Number(NOW.exec(await said(p))[1]); };
const clean = async p => {
  if (!await p.evaluate(() => !!window.axe)) await p.addScriptTag({ path: axe });
  assert.deepEqual(await p.evaluate(async () => (await window.axe.run({ exclude: [["#before"], ["#afterframe"]] }, { iframes: false })).violations.map(v => v.id)), []);
};
const narrow = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test("by keyboard: an empty and a useless answer show why, a good one lowers the count and is said", async () => {
  const p = await paste(wide), before = await open(p); assert.ok(before >= 5);
  await clean(p); // with every box open
  await p.focus("#reviewtitle"); await tabTo(p, "#people [data-q] input[type=text]");
  const id = await p.evaluate(() => document.activeElement.id), box = p.locator(`#${id}`), err = p.locator(`#${id}e`);
  await p.keyboard.press("Enter");
  assert.ok((await err.innerText()).length > 5); await hears(p, /Type an answer|Write a|Choose/); assert.equal(await box.getAttribute("aria-invalid"), "true");
  assert.ok((await box.getAttribute("aria-describedby")).includes(`${id}e`)); assert.equal(await open(p), before);
  await p.keyboard.type("image"); await p.keyboard.press("Enter"); await p.waitForFunction(i => document.getElementById(`${i}e`).textContent.startsWith("Not used:"), id);
  await hears(p, /^Not used:/); assert.equal(await open(p), before);
  await clean(p);
  const lang = p.locator("#people input.code");
  await lang.focus(); await p.keyboard.type("en"); await p.keyboard.press("Enter");
  await p.waitForFunction(() => /Answer used and approved/.test(document.querySelector("#say").textContent));
  assert.ok(await open(p) < before); assert.ok(await failing(p) >= 0);
  assert.notEqual(await p.evaluate(() => document.activeElement.tagName), "BODY", "focus stays on the page");
  assert.match(await p.innerText("#given"), /words you gave/i);
  await clean(p);
  assert.deepEqual(p.problems.filter(x => !/status of 404/.test(x)), []);
});
test("at 360 px: answer everything, only what no words can fix is left, and the patch has the answers", async () => {
  const p = await paste({ width: 360, height: 780 });
  assert.ok(await narrow(p) <= 0, "no sideways scroll with the boxes open"); await clean(p);
  const counts = [];
  for (let n = await open(p), i = 0; n && i < 20; n = await open(p), i++) {
    await p.evaluate(() => { document.querySelector("#say").textContent = ""; });
    const q = p.locator("#people [data-q]").first(), decor = q.getByRole("button", { name: "It is decoration" });
    if (await decor.count()) await decor.click();
    else {
      const input = q.locator("input, select"), label = await q.locator("label").innerText(), where = await q.locator(".where").innerText();
      if (/Heading level/.test(label)) await input.selectOption("h2");
      else await input.fill(/Language/.test(label) ? "en" : /frame/.test(label) ? "Map of the clinic" : /tel|mobile/.test(where) ? "Mobile number" : /select|dept/.test(where) ? "Department"
        : /button|icon/.test(where) ? "Search the site" : /social/.test(where) ? "Our social page" : /href="\/"/.test(where) ? "Home" : "Patient name");
      await q.locator("button.main").click();
    }
    await p.waitForFunction(m => document.querySelectorAll("#people [data-q]").length < m, n, { timeout: 30000 }).catch(async () => assert.fail(await q.innerText()));
    counts.push(await failing(p));
  }
  assert.equal(await open(p), 0);
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a), "the count only falls"); assert.ok(counts.at(-1) <= 3, `left: ${counts}`);
  assert.ok(await narrow(p) <= 0); await clean(p);
  await toEnd(p); const [d] = await Promise.all([p.waitForEvent("download"), p.click("#patch")]), text = await readFile(await d.path(), "utf8");
  for (const words of ["Department", "Mobile number", 'lang="en"']) assert.ok(text.includes(words), words);
  assert.deepEqual(p.problems.filter(x => !/status of 404/.test(x)), []);
});
