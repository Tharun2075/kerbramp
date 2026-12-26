// S14: the same question asked twice reaches the model once, and the store never weakens the gate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { start, Response, issue, call, geminiSays, KEY } from "./harness.mjs";

const label = (value) => geminiSays({
  fixes: [{ item: 1, op: "setAttr", name: "aria-label", value, why: "The button has no name.", confidence: "high" }], needsHuman: [],
});

test("S14 a repeated question is answered from the store, a new one is not", async () => {
  const app = await start({ cache: true });
  const ask = async (issues, options = {}, over = {}) => {
    const response = await app.fix(call(issues, over), { ip: app.ip(), ...options });
    assert.equal(response.status, 200);
    return response.json();
  };
  try {
    app.world.gemini = () => label("Open the cart");
    const first = await ask([issue()]);
    assert.equal(app.modelCalls().length, 1);
    app.world.gemini = () => label("Open the basket");
    assert.deepEqual(await ask([issue()]), first);
    assert.equal(app.modelCalls().length, 1);

    // Other markup, another page title, a picture or another model is another question.
    const picture = { mime: "image/png", b64: "aGVsbG8=" };
    assert.equal((await ask([issue({ html: '<button class="y"></button>' })])).fixes[0].patch.value, "Open the basket");
    assert.equal((await ask([issue()], {}, { page: { title: "Other", lang: "en", url: "https://shop.example/" } })).fixes[0].patch.value, "Open the basket");
    assert.equal((await ask([issue({ image: picture })])).fixes[0].patch.value, "Open the basket");
    assert.equal(app.modelCalls().length, 4);

    // The test key always asks again, so a measured run is a real one.
    assert.equal((await ask([issue()], { headers: { "x-kr-key": KEY } })).fixes[0].patch.value, "Open the basket");
    assert.equal(app.modelCalls().length, 5);
  } finally { await app.stop(); }
});

test("S14 an answer nobody could use is not kept", async () => {
  const app = await start({ cache: true });
  const ask = async () => (await app.fix(call([issue()]), { ip: app.ip() })).json();
  try {
    app.world.gemini = () => geminiSays("not JSON");
    assert.equal((await ask()).mode, "rules");
    app.world.gemini = () => new Response("quota", { status: 429 });
    assert.equal((await ask()).mode, "rules");
    app.world.gemini = () => label("Open the cart");
    const data = await ask();
    assert.equal(data.mode, "ai");
    assert.equal(data.fixes[0].patch.value, "Open the cart");
  } finally { await app.stop(); }
});
