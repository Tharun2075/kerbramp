// S5: the longest wait a visitor can meet. In its own file so it runs beside the other tests.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, Response, PROBE } from "./harness.mjs";

let app;
before(async () => { app = await start(); });
after(() => app.stop());
const read = async (response) => { assert.equal(response.status, 200); return response.json(); };
const hosts = () => app.modelCalls().map((c) => (c.host === "ai.stub" ? "ai" : "gemini"));

test("S5 both models silent: 12 s each, then rules", { timeout: 40_000 }, async () => {
  const late = () => new Promise((done) => setTimeout(() => done(new Response("late")), 15_000));
  app.world.gemini = late;
  app.world.ai = late;
  const began = Date.now();
  const data = await read(await app.fix({ html: PROBE("Slow") }, { ip: app.ip() }));
  const took = Date.now() - began;
  assert.ok(took > 23_500 && took < 26_000, `${took} ms`);
  assert.deepEqual(hosts(), ["gemini", "ai"]);
  assert.equal(data.mode, "rules");
  assert.ok(data.fixes.length >= 2);
});
