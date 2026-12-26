// S17: the site stops by itself before the host's free units of the day are gone. No booking, no call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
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
    // Without a token count, and after a fault that is no refusal, the whole booking stays.
    app.world.ai = () => aiSays(words); await ask();
    assert.ok(await booked(app) > 16 + 90);
    const before = await booked(app);
    app.world.ai = () => new Response("3007: Request timeout after 3040 ms", { status: 408 }); await ask();
    assert.ok(await booked(app) > before + 90);
  } finally { await app.stop(); }
});

const REFUSALS = ["3040: Capacity temporarily exceeded, please try again.", "3036: You have used up your daily free allocation of 10,000 neurons.",
  "AiError: 4006: you have used up your daily free allocation of 10,000 neurons"];

test("S17 a refused call keeps its whole booking unless the setting is exactly yes", async () => {
  assert.match(await readFile(new URL("../../wrangler.toml", import.meta.url), "utf8"), /^REFUSED_UNITS_FREE = "(yes|no)"$/m);
  const keeps = async (refusedFree) => {
    const app = await start({ refusedFree }), ask = asker(app);
    try {
      let before = 0;
      for (const text of REFUSALS) {
        app.world.ai = () => new Response(text, { status: 429 });
        assert.equal((await ask()).mode, "rules");
        const now = await booked(app);
        assert.ok(now > before + 90, `${JSON.stringify(refusedFree)} ${text}: ${before} to ${now}`); before = now;
      }
    } finally { await app.stop(); }
  };
  for (const some of [["no", undefined, "", "YES"], ["Yes", " yes", "yes ", "true"], ["1", "on", true, 1]]) await Promise.all(some.map(keeps));
});

test("S17 with the setting at yes, a call the host refused counts as one unit", async () => {
  const app = await start({ refusedFree: "yes" }), ask = asker(app);
  try {
    let expected = 0;
    for (const text of REFUSALS) {
      app.world.ai = () => new Response(text, { status: 429 });
      assert.equal((await ask()).mode, "rules"); assert.equal(await booked(app), ++expected, text);
    }
    // A text that only starts with the same digits is no refusal.
    app.world.ai = () => new Response("3040 ms passed, connection lost", { status: 500 }); await ask();
    assert.ok(await booked(app) > expected + 90); expected = await booked(app);
    // A refusal that comes after we stopped waiting changes nothing: the whole booking stays.
    let refusedAt;
    app.world.ai = async () => { await sleep(12_800); refusedAt = Date.now(); return new Response("3040: Capacity temporarily exceeded", { status: 429 }); };
    assert.equal((await ask()).mode, "rules"); assert.equal(refusedAt, undefined);
    await sleep(2000);
    assert.ok(refusedAt); assert.ok(await booked(app) > expected + 90);
  } finally { await app.stop(); }
});

test("S17 a token count no model can hold is ignored", async () => {
  const app = await start(), ask = asker(app);
  try {
    let before = 0;
    for (const [read, written] of [[1e12, 200], [256_001, 200], [1000, 1e12]]) {
      app.world.ai = () => answer(read, written);
      assert.equal((await ask()).mode, "ai");
      const now = await booked(app);
      assert.ok(now > before + 90 && now < before + 200, `${read} ${written}: ${now}`); before = now;
    }
    app.world.ai = () => answer(256_000, 200); await ask();
    assert.equal(await booked(app), before + 2566);
  } finally { await app.stop(); }
});

test("S17 characters that grow in the question cost no more than a space", async () => {
  const app = await start(), ask = asker(app);
  try {
    app.world.ai = () => aiSays(words);
    const cost = async (c) => {
      const before = await booked(app); app.world.calls.length = 0;
      const items = Array.from({ length: 12 }, (_, i) => issue({ id: `b${i}`, rule: `button-name${c.repeat(20)}`, html: `<b title="${c.repeat(2000)}"></b>`, context: c.repeat(490) }));
      await ask({}, call(items, { page: { title: c.repeat(200), lang: c.repeat(100), url: "" } }));
      const [made] = app.modelCalls();
      assert.doesNotMatch(made.body.input.messages[1].content, /\\u[0-9a-f]{4}|\\[bfnrt]/);
      return await booked(app) - before;
    };
    const plain = await cost(" ");
    for (const c of ["\u0001", "\u0000", "\u001f", "\n", "\u007f", "\ud800"]) assert.equal(await cost(c), plain, JSON.stringify(c));
    // Written as an entity it is the same character.
    app.world.calls.length = 0; await ask({}, call([issue({ context: "text near it: a&#1;b\ud83d\ude00" })]));
    assert.match(app.modelCalls()[0].body.input.messages[1].content, /a b\ud83d\ude00/);
  } finally { await app.stop(); }
});

test("S17 one visitor cannot use up the day for the others", async () => {
  const app = await start(), ask = asker(app);
  try {
    const counter = await app.counter(), ip = "198.51.100.77";
    app.world.ai = () => aiSays(words);
    // Many calls at one moment: the visitor's own limit holds, and the notice is the one for limits.
    await counter.book({ units: 3000, ip });
    const all = await Promise.all(Array.from({ length: 12 }, () => ask({ ip })));
    const made = app.modelCalls().length;
    assert.ok(made >= 2 && made < 5, String(made)); assert.ok(await booked(app) <= 3400);
    assert.equal(all.filter((data) => data.mode === "ai").length, made);
    assert.equal(all.filter((data) => data.mode === "rules" && data.notice === "limit").length, 12 - made);
    // Others, and our own test from the same address, still get the AI. Our tests take nothing from that visitor.
    assert.equal((await ask()).mode, "ai"); assert.equal((await ask({ ip, ...TEST_KEY })).mode, "ai");
    // The address itself is never kept, only its digest.
    for (const table of ["totals", "bookings"]) assert.ok(!JSON.stringify(await counter.rows(table)).includes(ip));
    // A new day starts at midnight UTC, and yesterday's rows go.
    await counter.set({ shift: 86_400_000 }); assert.equal((await ask({ ip })).mode, "ai");
    const days = new Set([...await counter.rows("totals"), ...await counter.rows("bookings")].map((row) => row.day)); assert.equal(days.size, 1);
  } finally { await app.stop(); }
});

test("S17 the visitor's count follows the real cost, exactly to the limit", async () => {
  const app = await start();
  try {
    const counter = await app.counter(), ip = "2001:db8:1:2::1", same = "2001:db8:1:2::9";
    const first = await counter.book({ units: 3400, ip });
    assert.equal((await counter.book({ units: 1, ip: same })).reason, "visitor");
    await counter.settle({ id: first.id, used: 500 });
    assert.equal((await counter.book({ units: 2901, ip })).reason, "visitor");
    assert.equal((await counter.book({ units: 2900, ip: same })).ok, true);
    assert.equal((await counter.book({ units: 3600, ip, tester: true })).ok, true);
    assert.equal((await counter.book({ units: 1, ip, tester: true })).reason, "units");
    assert.equal(await booked(app), 7000);
  } finally { await app.stop(); }
});

test("S17 ten full runs from one address all get the AI, and a second address still has room", async () => {
  const app = await start();
  try {
    const counter = await app.counter();
    for (const ip of ["203.0.113.201", "203.0.113.202"]) for (let call = 1; call <= 80; call++) {
      const { ok, id } = await counter.book({ units: 112, ip });
      assert.equal(ok, true, `${ip} call ${call}`); await counter.settle({ id, used: 40 });
    }
    assert.equal(await booked(app), 6400);
  } finally { await app.stop(); }
});

test("S17 a booking is settled once, with its own numbers", async () => {
  const app = await start();
  try {
    const counter = await app.counter(), ip = "203.0.113.200";
    const { id } = await counter.book({ units: 200, ip });
    for (const used of [0, -5, 1.5, NaN, "9", undefined]) await assert.rejects(async () => counter.settle({ id, used }));
    await counter.settle({ id, units: 1_000_000, used: 10 }); assert.equal(await booked(app), 10);
    for (const again of [id, "made-up", undefined, null]) await counter.settle({ id: again, units: 1_000_000, used: 1 });
    assert.equal(await booked(app), 10); assert.equal((await counter.rows("bookings")).length, 0);
    // Settled after midnight, it corrects the day it was booked on.
    const late = await counter.book({ units: 200, ip });
    await counter.set({ shift: 86_400_000 }); await counter.book({ units: 50, ip }); await counter.settle({ id: late.id, used: 5 });
    assert.deepEqual((await counter.rows("totals")).filter((row) => row.kind === "units").map((row) => row.n).sort((a, b) => a - b), [15, 50]);
  } finally { await app.stop(); }
});

test("S17 old and new copies of site and counter never call without a booking", async () => {
  const app = await start(), ask = asker(app);
  try {
    const counter = await app.counter();
    // New site, old counter: booked and settled as before.
    await counter.set({ mode: "old" });
    let during; app.world.ai = async () => { during = await booked(app); return answer(1000, 200); };
    assert.equal((await ask()).mode, "ai"); assert.ok(during > 90); assert.equal(await booked(app), 16);
    await counter.units(8990); app.world.calls.length = 0;
    assert.equal((await ask()).notice, "units"); assert.equal(app.modelCalls().length, 0);
    // The counter changes between the booking and its end: the whole booking stays.
    await counter.units(100);
    app.world.ai = async () => { during = await booked(app); await counter.set({ mode: "" }); return answer(1000, 200); };
    assert.equal((await ask()).mode, "ai"); assert.equal(await booked(app), during);
    // Old site, new counter: it names no visitor, so it gets no booking and makes no call.
    for (const tester of [false, true]) assert.deepEqual({ ...await counter.book({ units: 100, tester }) }, { ok: false, reason: "off" });
    await counter.settle({ day: new Date().toISOString().slice(0, 10), units: 90, used: 1 });
    assert.equal(await booked(app), during);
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
