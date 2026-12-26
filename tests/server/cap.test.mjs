// S17: the site stops by itself before the host's free units of the day are gone. No booking, no call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { start, issue, call, aiSays, Response, KEY } from "./harness.mjs";

const words = { fixes: [{ item: 1, op: "setAttr", name: "aria-label", value: "Open the cart", why: "The button has no name.", confidence: "high" }], needsHuman: [] };
// Prices in these tests: 10,000 units per million tokens read, 30,000 per million written.
const answer = (read, written) => Response.json({ response: JSON.stringify(words), usage: { prompt_tokens: read, completion_tokens: written } });
const asker = (app) => async (options = {}, body = call([issue()])) => (await app.fix(body, { ip: app.ip(), country: "DE", ...options })).json();
const booked = async (app) => (await (await app.counter()).rows("totals")).find((row) => row.kind === "units")?.n ?? 0;
const TEST_KEY = { headers: { "x-kr-key": KEY } };

test("S17 each call is booked at its ceiling and settled at its real cost", async () => {
  const app = await start(), ask = asker(app);
  try {
    let during;
    app.world.ai = async () => { during = await booked(app); return answer(1000, 200); };
    assert.equal((await ask()).mode, "ai");
    // 90 for the 3,000 tokens it may write, and a byte count for what it reads.
    assert.ok(during > 90 && during < 200, String(during));
    assert.equal(await booked(app), 16);
    // Without a token count, and after a fault, the whole booking stays.
    app.world.ai = () => aiSays(words); await ask();
    assert.ok(await booked(app) > 16 + 90);
    const before = await booked(app);
    app.world.ai = () => new Response("3040: capacity", { status: 429 }); await ask();
    assert.ok(await booked(app) > before + 90);
  } finally { await app.stop(); }
});

test("S17 at the cap no call is made, and the visitor is told", async () => {
  const app = await start(), ask = asker(app);
  try {
    const counter = await app.counter();
    app.world.ai = () => answer(1000, 200);
    await counter.units(8990); app.world.calls.length = 0;
    const data = await ask();
    assert.deepEqual([data.mode, data.notice, app.modelCalls().length], ["rules", "units", 0]);
    assert.equal(await booked(app), 8990);
    // Our own tests stop earlier, so visitors keep the rest.
    await counter.units(6990);
    assert.equal((await ask(TEST_KEY)).notice, "units"); assert.equal(app.modelCalls().length, 0);
    assert.equal((await ask()).mode, "ai"); assert.equal(app.modelCalls().length, 1);
    // A new day at midnight UTC, on the clock of the host.
    await counter.units(9000); assert.equal((await ask()).notice, "units");
    await counter.set({ shift: 86_400_000 }); assert.equal((await ask()).mode, "ai");
  } finally { await app.stop(); }
});

test("S17 many calls at one moment never pass the cap", async () => {
  const app = await start(), ask = asker(app);
  try {
    await (await app.counter()).units(8500);
    let most = 0;
    app.world.ai = async () => { most = Math.max(most, await booked(app)); return aiSays(words); };
    const all = await Promise.all(Array.from({ length: 12 }, () => ask()));
    const made = app.modelCalls().length;
    assert.ok(made >= 2 && made < 6, String(made));
    assert.equal(all.filter((data) => data.mode === "ai").length, made);
    assert.ok(most <= 9000 && await booked(app) <= 9000);
  } finally { await app.stop(); }
});

test("S17 an unreadable counter, a missing price or the switch means no call", async () => {
  const none = async (options, prepare, headers = {}) => {
    const app = await start(options);
    try {
      app.world.ai = () => answer(1000, 200);
      if (prepare) await (await app.counter()).set(prepare);
      const data = await asker(app)(headers);
      assert.equal(data.mode, "rules"); assert.equal(app.modelCalls().length, 0, JSON.stringify(options));
      return data;
    } finally { await app.stop(); }
  };
  await Promise.all([
    none({}, { mode: "book-throw" }), none({}, { mode: "book-slow" }), none({}, { mode: "throw" }), none({ counter: false }),
    none({}, { mode: "book-throw" }, TEST_KEY),
    none({ prices: ["", "30000"] }), none({ prices: ["10000", "free"] }), none({ prices: ["0", "0"] }),
    none({ calls: "off" }).then((data) => assert.equal(data.notice, "off")),
    none({ calls: "" }).then((data) => assert.equal(data.notice, "off")),
    none({ calls: "off" }, null, TEST_KEY),
  ]);
});

test("S17 an older copy of the site, which books nothing, gets no place", async () => {
  const app = await start();
  try {
    const counter = await app.counter();
    assert.deepEqual({ ...await counter.take({ kind: "run", ip: "203.0.113.9", run: "old", skipVisitor: true }) }, { ok: false, reason: "off" });
    assert.equal((await counter.take({ kind: "page", ip: "203.0.113.9" })).ok, true);
    for (const units of [0, -5, 1.5, NaN, "9", undefined]) await assert.rejects(async () => counter.book({ units }));
  } finally { await app.stop(); }
});
