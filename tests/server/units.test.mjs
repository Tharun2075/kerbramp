// S15: when the free units of the day are gone the visitor is told so. S16: a sample with saved answers asks nobody.
import { test } from "node:test";
import assert from "node:assert/strict";
import { start, Response, issue, call, aiSays, KEY, SECOND } from "./harness.mjs";

const GONE = "3036: You have used up your daily free allocation of 10,000 neurons. Please upgrade to Cloudflare's Workers Paid plan if you would like to continue usage.";
const label = (value) => aiSays({ fixes: [{ item: 1, op: "setAttr", name: "aria-label", value, why: "The button has no name.", confidence: "high" }], needsHuman: [] });
const asker = (app) => async (body, options = {}) => (await app.fix(body, { ip: app.ip(), country: "DE", ...options })).json();

test("S15 used-up units are named, any other fault is not called that", async () => {
  const app = await start(), ask = asker(app);
  try {
    for (const text of [GONE, GONE.replace("3036", "4006")]) {
      app.world.ai = () => new Response(text, { status: 429 });
      const data = await ask(call([issue()]));
      assert.equal(data.mode, "rules"); assert.equal(data.notice, "units");
      assert.ok(!JSON.stringify(data).includes("neurons"));
    }
    for (const text of ["3040: Capacity temporarily exceeded, please try again.", "3007: Request timeout", "status 14006"]) {
      app.world.ai = () => new Response(text, { status: 429 });
      const data = await ask(call([issue()]));
      assert.equal(data.mode, "rules"); assert.equal("notice" in data, false, text);
    }
    app.world.ai = () => label("Open the cart");
    const data = await ask(call([issue()]));
    assert.equal(data.mode, "ai"); assert.equal("notice" in data, false);
    // Nothing for a model to do: no call, so nobody can say the units are gone.
    app.world.ai = () => new Response(GONE, { status: 429 }); app.world.calls.length = 0;
    assert.equal("notice" in await ask(call([issue({ rule: "image-alt", html: '<img src="a.png">' })])), false);
    assert.equal(app.modelCalls().length, 0);
  } finally { await app.stop(); }
});

test("S16 a sample with saved answers asks no model and takes no place", async () => {
  const at = "2026-12-27T01:00:00Z", good = { patch: { op: "setAttr", name: "aria-label", value: "Open the cart" }, why: "The button has no name.", confidence: "high" };
  const saved = { 1: { at, model: SECOND, answers: {
    "4:button-name:0123456789abcdef": good,
    "5:button-name:0123456789abcdef": { ...good, patch: { op: "setAttr", name: "onclick", value: "x" } },
    "6:button-name:0123456789abcdef": { person: "Ask the owner what it does." },
  } } };
  const app = await start({ saved }), ask = asker(app);
  try {
    app.world.ai = () => label("Asked now");
    const data = await ask(call([issue()], { sample: "1" }));
    assert.deepEqual([data.mode, data.model, data.saved, data.fixes[0].patch.value], ["ai", SECOND, at, "Open the cart"]);
    assert.deepEqual((await ask(call([issue({ srcIndex: 6 })], { sample: "1" }))).needsHuman.map((n) => n.why), ["Ask the owner what it does."]);
    // A saved answer the gate refuses, and an element nobody asked about, go to the fixed rules.
    for (const other of [{ srcIndex: 5 }, { hash: "f".repeat(16) }, { srcIndex: 9 }]) {
      const got = await ask(call([issue(other)], { sample: "1" }));
      assert.equal(got.mode, "rules"); assert.equal("saved" in got, false); assert.ok(!JSON.stringify(got).includes("onclick"));
    }
    const ip = app.ip();
    for (let i = 0; i < 25; i++) assert.equal((await ask(call([issue()], { sample: "1" }), { ip })).mode, "ai");
    assert.equal(app.modelCalls().length, 0);
    assert.equal((await (await app.counter()).rows("runs")).length, 0);
    // A visitor's page, a sample without saved answers and the test key ask the model.
    for (const [body, options] of [[{}, {}], [{ sample: "2" }, {}], [{ sample: "1" }, { headers: { "x-kr-key": KEY } }]]) {
      const got = await ask(call([issue()], body), options);
      assert.equal(got.fixes[0].patch.value, "Asked now"); assert.equal("saved" in got, false);
    }
    assert.equal(app.modelCalls().length, 3);
    for (const sample of ["__proto__", "constructor", "0", "12", 1, null])
      assert.equal((await app.fix(call([issue()], { sample }), { ip: app.ip() })).status, 400, String(sample));
  } finally { await app.stop(); }
});

test("S16 the page can ask which samples have saved answers, at any limit and without being counted", async () => {
  const at = "2026-12-27T01:00:00Z", answers = { "4:button-name:0123456789abcdef": { person: "Ask the owner." } };
  const list = async (options, mode) => {
    const app = await start(options);
    try {
      const counter = options.counter === false ? null : await app.counter();
      await counter?.set({ mode });
      const response = await app.get("saved", ""); assert.equal(response.status, 200);
      if (counter) for (const table of ["runs", "hits", "totals", "bookings"]) assert.equal((await counter.rows(table)).length, 0, table);
      assert.equal(app.world.calls.length, 0);
      return await response.json();
    } finally { await app.stop(); }
  };
  assert.deepEqual(await list({ saved: { 1: { at, model: SECOND, answers }, 2: { at, model: SECOND, answers: {} } } }, "throw"), { 1: at });
  assert.deepEqual(await list({ saved: { 1: { at, model: SECOND, answers } }, counter: false }), { 1: at });
  assert.deepEqual(await list({ saved: {} }), {});
});
