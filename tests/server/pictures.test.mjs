// S15: the second model sees the pictures too, so a visitor the first model may not serve gets them described.
import { test } from "node:test";
import assert from "node:assert/strict";
import { start, issue, call, aiSays, SECOND } from "./harness.mjs";

const image = { mime: "image/jpeg", b64: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString("base64") };
const shoe = (over = {}) => issue({ id: "p1", rule: "image-alt", html: '<img src="/img/a.jpg">', image, ...over });
const says = (item, value) => aiSays({ fixes: [{ item, op: "setAttr", name: "alt", value, why: "The picture has no words.", confidence: "high" }], needsHuman: [] });

test("S15 an attached picture reaches the second model beside its item number", async () => {
  const app = await start();
  try {
    app.world.ai = () => says(2, "A red running shoe on a white floor");
    const data = await (await app.fix(call([issue(), shoe()]), { ip: app.ip(), country: "IT" })).json();
    assert.equal(app.modelCalls().length, 1);
    const body = JSON.stringify(app.modelCalls()[0].body);
    assert.match(body, /Picture for item 2:/);
    assert.ok(body.includes(`data:image/jpeg;base64,${image.b64}`));
    assert.equal(data.model, SECOND);
    const fix = data.fixes.find((f) => f.id === "p1");
    assert.equal(fix.patch.value, "A red running shoe on a white floor");
    assert.equal(fix.confidence, "low", "a person confirms what a picture means");
  } finally { await app.stop(); }
});

test("S15 a picture nobody attached is not sent and never guessed", async () => {
  const app = await start();
  try {
    app.world.ai = () => says(1, "A red running shoe");
    const data = await (await app.fix(call([shoe({ image: undefined })]), { ip: app.ip(), country: "IT" })).json();
    assert.equal(app.modelCalls().length, 0);
    assert.equal(data.fixes.length, 0);
    assert.equal(data.needsHuman[0].id, "p1");
  } finally { await app.stop(); }
});
