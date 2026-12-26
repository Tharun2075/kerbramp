// The whole way with the shipped engine and the real handlers: every limit is reached, and the saved AI run still opens.
// SHOTS=<folder> also keeps pictures of the screen before and after the button.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { start, Response } from "../server/harness.mjs";
import { kit, ended, tabTo, phone } from "./kit.mjs";
const AT = "2026-12-27T01:00:00Z", IP = "203.0.113.50", PAGE = "https://clinic.example/";

// Stand-in answers, made by the same script that will save the real ones. They never touch the shipped file.
async function standIn() {
  const site = await kit(undefined, { real: true }), dir = await mkdtemp(join(tmpdir(), "kerb-saved-")), out = join(dir, "saved.mjs");
  try {
    const { KERB_OVER, ...env } = process.env;
    await promisify(execFile)(process.execPath, [fileURLToPath(new URL("../engine/save-samples.mjs", import.meta.url)), out], { env: { ...env, KERB_FAKE: "1", KERB_BASE: site.url.slice(0, -1) } });
    const { default: saved } = await import(pathToFileURL(out));
    return { 1: { ...saved[1], at: AT } };
  } finally { await site.close(); await rm(dir, { recursive: true }); }
}

test("U3 the saved AI run opens when every limit is reached, and nothing is counted", async () => {
  const visitors = (await readFile(new URL("../../public/samples/1.html", import.meta.url), "utf8")).replaceAll("Millbrook", "Riverside");
  const saved = await standIn(), app = await start({ saved }), counter = await app.counter();
  app.world.site = () => new Response(visitors, { headers: { "content-type": "text/html; charset=utf-8" } });
  const api = async (q, r) => {
    const parts = []; for await (const part of q) parts.push(part);
    const headers = { "cf-connecting-ip": IP, "x-test-country": "IN" };
    for (const name of ["content-type", "sec-fetch-site", "sec-fetch-dest"]) if (q.headers[name]) headers[name] = q.headers[name];
    const a = await app.mf.dispatchFetch(`https://app.test${q.url}`, { method: q.method, headers, ...(parts.length ? { body: Buffer.concat(parts) } : {}) });
    r.writeHead(a.status, Object.fromEntries(a.headers)).end(Buffer.from(await a.arrayBuffer()));
  };
  const site = await kit(undefined, { real: true, api }), own = site.url.slice(0, -1);
  const book = async () => JSON.stringify(await Promise.all(["runs", "hits", "totals", "bookings"].map((t) => counter.rows(t))));
  try {
    for (const view of [{ width: 1280, height: 900 }, phone]) {
      const shot = async (name) => { if (process.env.SHOTS) { await p.waitForTimeout(1500); await p.screenshot({ path: join(process.env.SHOTS, `${name}-${view.width}.png`), fullPage: true }); } };
      // The units are gone: the visitor's own page is repaired by fixed rules.
      await counter.fill(IP, false);
      const p = await site.open({ view });
      await p.fill("#u", PAGE); await p.keyboard.press("Enter"); await ended(p);
      assert.match(await p.innerText("#notes"), /units are used up/); assert.match(await p.innerText("#caption"), /Riverside/);
      await p.locator("#offer button").waitFor({ timeout: 5000 }); await shot("before");
      // Now every limit is reached, and each one is shown to hold.
      await counter.fill(IP, true);
      const status = (path) => p.evaluate(async (path) => (await fetch(path)).status, path);
      for (const kind of ["page", "image"]) assert.equal(await status(`/api/${kind}?u=${encodeURIComponent(PAGE)}`), 429, kind);
      assert.equal((await counter.take({ kind: "run", ip: IP, run: "new", books: true })).ok, false);
      assert.equal((await counter.book({ units: 1, ip: IP })).reason, "units");
      const before = await book(), seen = [];
      app.world.calls.length = 0;
      p.on("request", (r) => { if (!r.url().startsWith("blob:") && !r.url().startsWith("data:")) seen.push(`${r.method()} ${r.url().replace(own, "")}`); });
      await p.focus("#runtitle"); await tabTo(p, "#offer button"); await p.keyboard.press("Enter");
      await p.waitForSelector("body[data-state=running]"); await ended(p);
      // Every request it made: our own files, and the one address that answers from the saved words.
      const FILE = /^GET \/(samples\/1|frame|engine\/[\w./-]+)$/;
      assert.deepEqual(seen.filter((x) => !FILE.test(x) && x !== "POST /api/fix"), []);
      assert.ok(seen.includes("GET /samples/1") && seen.includes("POST /api/fix"), seen.join(", "));
      assert.equal(await book(), before); assert.deepEqual(app.world.calls, [], "no model and no website was asked");
      // The result is the saved one, and says so with its day.
      const notes = await p.locator("#notes .notice").allInnerTexts(); assert.equal(notes.length, 1);
      assert.match(notes[0], /AI wrote these repairs on 27 December 2026 and we saved them/);
      assert.equal(await p.inputValue("#u"), ""); assert.match(await p.innerText("#caption"), /Millbrook/); assert.ok(await p.locator("#words .item").count() > 0); assert.match(await p.innerText("#words"), /Words the AI wrote/);
      assert.equal(await p.locator("#offer button").count(), 0);
      assert.deepEqual(p.problems.filter((x) => !x.includes("429")), []);
      await shot("after");
    }
  } finally { await site.close(); await app.stop(); }
});
