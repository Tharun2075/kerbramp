// The questions for a person, answered on the screen, with the shipped engine and no AI.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { kit, ended, phone, tabTo, toEnd, wide } from "./kit.mjs";
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
let k; before(async () => { k = await kit(undefined, { real: true }); }); after(() => k.close());

const PAGE = await readFile(new URL("../fixtures/answer-page.html", import.meta.url), "utf8");
async function paste(view, html = PAGE) {
  const p = await k.open({ view });
  await p.click("#swap"); await p.fill("#html", html); await p.click("#gohtml"); await ended(p, 120000);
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

const PICTURES = '<!doctype html><html lang="en"><head><title>T</title></head><body><h1>Shop</h1><p>Words to read here.</p>' + [1, 2, 3, 4].map(i => `<p><img src="/pic${i}.png" width="200" height="100"></p>`).join("") + "</body></html>";
test("a double tap answers one question only, whatever the gap, and the next real tap counts", async () => {
  for (const [view, gaps] of [[phone, [0, 60, 120, 200, 300]], [wide, [120, 300]]]) for (const gap of gaps) {
    const p = await paste(view, PICTURES), b = p.getByRole("button", { name: "It is decoration" }).first();
    await b.evaluate(e => e.scrollIntoView({ block: "center" })); const r = await b.boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    await p.mouse.click(x, y); await p.waitForTimeout(gap); await p.mouse.click(x, y); await p.waitForTimeout(1000);
    assert.equal(await open(p), 3, `gap ${gap} at ${view.width}`);
    assert.deepEqual((await p.locator("#people .bad").allTextContents()).filter(Boolean), [], `gap ${gap}`);
    assert.equal(await p.locator("#given .item").count(), 1);
    await b.click(); await p.waitForFunction(() => document.querySelectorAll("#people [data-q]").length === 2);
    await p.context().close();
  }
});
test("a key held down answers one question only, also when the next box is filled", async () => {
  const p = await paste(wide, PICTURES), boxes = p.locator("#people [data-q] input[type=text]");
  for (const [i, words] of ["A red door", "A blue door", "A green door"].entries()) await boxes.nth(i).fill(words);
  await boxes.nth(0).focus(); for (let i = 0; i < 40; i++) { await p.keyboard.down("Enter"); await p.waitForTimeout(40); } await p.keyboard.up("Enter");
  assert.equal(await open(p), 3); assert.equal(await boxes.nth(0).inputValue(), "A blue door");
});
// The engine answers when the test says so: hold() before, let go with free().
const hold = p => p.evaluate(async () => {
  const { createEngine } = await import("/engine/loop.js"), E = createEngine({}).constructor.prototype;
  for (const name of ["answer", "editFix"]) { const real = E[name]; E[name] = async function (...a) { await new Promise(ok => { window.free = ok; }); return real.apply(this, a); }; }
});
test("typing in another box is never disturbed: not by a kept answer, a refused one or an edit", async () => {
  const p = await paste(wide); await hold(p);
  const boxes = p.locator("#people [data-q] input[type=text]:not(.code)"), other = p.locator(`#${await boxes.nth(3).getAttribute("id")}`), first = p.locator(`#${await boxes.nth(0).getAttribute("id")}`);
  const typeAround = async (a, b, done) => { await other.focus(); await p.keyboard.type(a); await p.evaluate(() => window.free()); await done(); await p.waitForTimeout(150); await p.keyboard.type(b); };
  await first.fill("image"); await first.press("Enter");
  await typeAround("Our so", "cial ", () => p.waitForFunction(() => [...document.querySelectorAll("#people .bad")].some(x => x.textContent.startsWith("Not used:"))));
  assert.equal(await other.inputValue(), "Our social ");
  const n = await open(p); await first.fill("Home"); await first.press("Enter");
  await typeAround("page ", "on ", () => p.waitForFunction(n => document.querySelectorAll("#people [data-q]").length < n, n));
  assert.equal(await other.inputValue(), "Our social page on ");
  await p.waitForTimeout(800);
  await p.locator("#given .item button").click(); const edit = p.locator("#given input[type=text]"); await edit.fill("Home page"); await edit.press("Enter");
  await typeAround("the ", "web", () => p.waitForSelector("#given .item.closed"));
  assert.equal(await other.inputValue(), "Our social page on the web");
  assert.deepEqual((await p.locator("#people input").evaluateAll(l => l.map(x => x.value).filter(Boolean))), ["Our social page on the web"]);
});
test("a very long word stays inside a 390 px screen", async () => {
  const p = await paste(phone);
  for (const word of ["Donaudampfschifffahrtsgesellschaftskapitaen", "W".repeat(500)]) {
    const n = await open(p); await p.locator("#people [data-q] input[type=text]:not(.code)").first().fill(word); await p.keyboard.press("Enter");
    await p.waitForFunction(n => document.querySelectorAll("#people [data-q]").length < n, n); assert.ok(await narrow(p) <= 0, `${word.length} letters`);
    await p.waitForTimeout(800);
  }
  const code = p.locator("#people input.code"); await code.fill("W".repeat(35)); await code.press("Enter");
  await p.waitForFunction(() => /not a known language code/.test(document.querySelector("#people").textContent)); assert.ok(await narrow(p) <= 0);
});

test("Show it on the page lights the place of that question, and Back returns to it", async () => {
  for (const view of [wide, phone]) {
    const p = await paste(view), q = p.locator("#people [data-q]").filter({ has: p.getByText("select", { exact: true }) }), show = q.getByRole("button", { name: "Show it on the page" });
    await show.click(); const lit = p.locator("#marksa .mark.lit"); assert.equal(await lit.count(), 1);
    await p.waitForTimeout(1200);
    const at = await lit.boundingBox(), r = await p.frameLocator("#afterframe iframe").locator("select").evaluate(e => { const b = e.getBoundingClientRect(); return [b.left, b.top]; }); // unscaled, inside the copy
    const real = await p.locator("#afterframe iframe").evaluate((f, [x, y]) => { const b = f.getBoundingClientRect(), s = b.width / f.offsetWidth; return { x: b.left + x * s, y: b.top + y * s }; }, r);
    assert.ok(Math.abs(at.x - real.x) < 4 && Math.abs(at.y - real.y) < 4, JSON.stringify([at, real]));
    assert.ok(at.y >= 0 && at.y + at.height <= view.height, "the place is on the screen");
    await clean(p); await p.click("#back"); assert.ok(await show.evaluate(e => e === document.activeElement));
    assert.equal(await p.locator("#people [data-q]").filter({ hasText: "Language code" }).getByRole("button", { name: "Show it" }).count(), 0, "the whole page has no place");
    if (view === phone) assert.ok(await narrow(p) <= 0);
    await p.context().close();
  }
});

test("a page with hundreds of questions stays usable: only the place asked about is drawn", async () => {
  const many = '<!doctype html><html lang="en"><head><title>T</title><style>p{background:linear-gradient(#fff,#ccc);color:#777}</style></head><body><h1>Shop</h1>' + Array.from({ length: 300 }, (_, i) => `<p>Offer number ${i}</p>`).join("") + "</body></html>";
  const p = await k.open({ view: wide });
  await p.evaluate(() => { window.longest = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) window.longest = Math.max(window.longest, e.duration); }).observe({ entryTypes: ["longtask"] }); });
  await p.click("#swap"); await p.fill("#html", many); await p.click("#gohtml"); await ended(p, 120000); await p.waitForTimeout(500);
  assert.ok(await p.evaluate(() => document.querySelectorAll("#people .item, #people li").length) > 0, "there are questions");
  assert.equal(await p.locator(".mark.ask").count(), 0);
  const longest = await p.evaluate(() => window.longest); assert.ok(longest < 1000, `longest freeze ${longest} ms`);
});

test("an approved answer that cannot be a line in the patch is named, not dropped in silence", async () => {
  const p = await paste(phone, '<h1>Shop</h1><p>Hello there.</p><img src="/a.png" width="200" height="100">');
  for (const [box, words] of [["#people input.code", "en"], ["#people input:not(.code)", "A red door"]]) {
    const n = await open(p); await p.locator(box).first().fill(words); await p.keyboard.press("Enter");
    await p.waitForFunction(m => document.querySelectorAll("#people [data-q]").length < m, n); await p.waitForTimeout(700);
  }
  await toEnd(p); const [d] = await Promise.all([p.waitForEvent("download"), p.click("#patch")]), text = await readFile(await d.path(), "utf8");
  assert.ok(text.includes("A red door") && !text.includes('lang="en"'));
  await hears(p, /1 approved repair is not in the patch and must be placed by hand/);
  assert.match(await p.innerText("#byhand"), /1 approved repair is not in the patch[\s\S]*Place: html[\s\S]*Now: <html>[\s\S]*Change to: <html lang="en">/); await clean(p); assert.ok(await narrow(p) <= 0);
  await p.screenshot({ path: process.env.SHOT || "/dev/null", type: "png", fullPage: true }).catch(() => {});
});
