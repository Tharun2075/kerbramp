import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { kit, run, ended, toEnd, wide, phone } from "./kit.mjs";
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
let k; before(async () => { k = await kit(); }); after(() => k.close());
// Every axe rule, best practices included. The two copies of the visitor's page are left out: they are broken on purpose.
async function clean(p, where) {
  await p.waitForTimeout(700); await p.addScriptTag({ path: axe });
  const v = await p.evaluate(async () => (await window.axe.run({ exclude: [["#before"], ["#afterframe"]] }, { iframes: false })).violations.map(x => `${x.id}: ${x.nodes.map(n => n.target).join(" , ").slice(0, 200)}`));
  assert.deepEqual(v, [], where);
}
const wideBy = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
for (const [name, view] of [["1440", wide], ["390", phone], ["320", { width: 320, height: 640 }]]) for (const dark of [false, true])
  test(`U2 no violations and no sideways scroll at ${name}, ${dark ? "dark" : "light"}`, async () => {
    const o = { view, dark }, p = await k.open(o); assert.ok(await wideBy(p) <= 0, "idle overflow"); await clean(p, "idle");
    await p.click("#swap"); await clean(p, "paste"); await p.click("#swap");
    await run(p); await toEnd(p); await clean(p, "done"); assert.ok(await wideBy(p) <= 0, "done overflow");
    await p.click("#all"); await p.click("#words [data-id='1'] >> text=Approve"); for (const s of await p.locator("#review summary").all()) await s.click();
    await Promise.all([p.waitForEvent("download"), p.click("#patch")]); await p.waitForSelector("#exported pre"); await clean(p, "exported"); assert.ok(await wideBy(p) <= 0, "exported overflow");
    const e = await k.open({ ...o, fake: { error: "too_big" } }); await e.click("[data-sample='1']"); await ended(e); await clean(e, "error"); assert.ok(await wideBy(e) <= 0, "error overflow");
  });
test("U2 no violations where a saved AI run is offered", async () => {
  const site = await kit(undefined, { saved: { 1: "2026-12-27T01:00:00Z" } });
  try {
    for (const view of [{ width: 1280, height: 900 }, phone, { width: 320, height: 640 }]) for (const dark of [false, true]) {
      const p = await site.open({ view, dark, fake: { notes: ["units"], mode: "rules" } }); await run(p, 2); await p.locator("#offer button").waitFor({ timeout: 5000 });
      await clean(p, "offer"); assert.ok(await wideBy(p) <= 0, "offer overflow");
    }
  } finally { await site.close(); }
});
