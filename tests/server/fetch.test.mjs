// S1 and S2: what the page and image routes refuse, cut and pass on.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, refused, Response, uuid, issue, call, KEY } from "./harness.mjs";

let app;
before(async () => { app = await start(); });
after(() => app.stop());

const BLOCKED = [
  "http://localhost/", "http://a.localhost/", "http://127.0.0.1/", "http://10.0.0.1/", "http://[::1]/", "http://169.254.169.254/latest/",
  "http://2130706433/", "http://0x7f000001/", "http://0177.0.0.1/", "http://127.1/", "http://[::ffff:127.0.0.1]/",
  "http://8.8.8.8/", "http://printer.local/", "http://db.internal/", "http://intranet/", "http://public.test:8080/",
  "https://kerbramp.pages.dev/", "https://KERBRAMP.pages.dev./", "https://abc123.kerbramp.pages.dev/", "https://app.test/",
];
const BAD = ["file:///etc/passwd", "ftp://public.test/", "javascript:alert(1)", "data:text/html,x", "", "not an address", "http://", "http://user:pw@public.test/"];
const redirect = (to) => new Response(null, { status: 302, headers: { location: to } });
const html = (body, type = "text/html; charset=utf-8") => new Response(body, { headers: { "content-type": type } });

test("S1 blocked and bad addresses never lead to a fetch", async () => {
  app.world.calls.length = 0;
  for (const kind of ["page", "image"]) {
    const ip = app.ip();
    for (const target of BLOCKED) await refused(await app.get(kind, target, { ip }), 403, "blocked_host");
    for (const target of BAD) await refused(await app.get(kind, target, { ip }), 400, "bad_url");
  }
  assert.equal(app.world.calls.length, 0);
});

test("S1 a redirect to each of them is refused after one fetch", async () => {
  const ip = app.ip();
  for (const target of BLOCKED) {
    app.world.calls.length = 0;
    app.world.site = () => redirect(target);
    await refused(await app.get("page", "https://public.test/go", { ip }), 403, "blocked_host");
    assert.equal(app.world.calls.length, 1);
  }
  app.world.site = () => redirect("file:///etc/passwd");
  await refused(await app.get("page", "https://public.test/go", { ip }), 400, "bad_url");
});

test("S1 other callers get 403, no fetch and no slot is used", async () => {
  app.world.calls.length = 0;
  const before = (await (await app.counter()).rows("hits")).length;
  for (const headers of [{}, { "sec-fetch-site": "cross-site", "sec-fetch-dest": "empty" }, { "sec-fetch-site": "same-origin", "sec-fetch-dest": "document" }, { "sec-fetch-site": "same-origin", "sec-fetch-dest": "iframe" }]) {
    for (const kind of ["page", "image"]) await refused(await app.get(kind, "https://public.test/", { headers }), 403, "blocked_caller");
  }
  assert.equal(app.world.calls.length, 0);
  assert.equal((await (await app.counter()).rows("hits")).length, before);
});

test("S1 the 121st page and the 601st picture in an hour are refused, apart from each other and not for our own test key", async () => {
  const ip = app.ip();
  app.world.site = () => html("<p>hi</p>");
  for (let i = 0; i < 120; i++) assert.equal((await app.get("page", "https://public.test/", { ip })).status, 200);
  const fetches = app.world.calls.length;
  await refused(await app.get("page", "https://public.test/", { ip }), 429, "rate_limited");
  assert.equal(app.world.calls.length, fetches);
  const page = { "sec-fetch-site": "same-origin", "sec-fetch-dest": "empty" }, headers = { ...page, "x-kr-key": KEY };
  assert.equal((await app.get("page", "https://public.test/", { ip, headers })).status, 200);
  await refused(await app.get("page", "https://public.test/", { ip, headers: { ...page, "x-kr-key": "wrong" } }), 429, "rate_limited");
  app.world.site = () => html("GIF89a", "image/gif");
  for (let i = 0; i < 600; i++) assert.equal((await app.get("image", "https://public.test/a.gif", { ip })).status, 200);
  await refused(await app.get("image", "https://public.test/a.gif", { ip }), 429, "rate_limited");
});

test("S2 a normal page arrives as it is, with its final address", async () => {
  app.world.site = ({ url }) => (url.endsWith("/a") ? redirect("/b?x=1") : html("<title>Caf\u00e9</title>"));
  const response = await app.get("page", "http://public.test/a", { ip: app.ip() });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/html/);
  assert.equal(response.headers.get("x-final-url"), "http://public.test/b?x=1");
  assert.equal(response.headers.get("x-truncated"), "0");
  assert.equal(await response.text(), "<title>Caf\u00e9</title>");
});

test("S2 five redirects pass, six do not", async () => {
  const ip = app.ip();
  app.world.site = ({ url }) => {
    const left = Number(new URL(url).pathname.slice(1));
    return left ? redirect(`/${left - 1}`) : html("done");
  };
  assert.equal(await (await app.get("page", "https://public.test/5", { ip })).text(), "done");
  await refused(await app.get("page", "https://public.test/6", { ip }), 502, "upstream_error");
});

test("S2 a 5 MB page is cut at 3 MB", async () => {
  app.world.site = () => html("a".repeat(5_000_000));
  const response = await app.get("page", "https://public.test/", { ip: app.ip() });
  assert.equal(response.headers.get("x-truncated"), "1");
  const size = (await response.arrayBuffer()).byteLength;
  assert.ok(size === 3_000_000 || size === 3 * 1024 * 1024, String(size));
});

test("S2 wrong kinds and sizes", async () => {
  const ip = app.ip();
  const as = (type, size = 10) => { app.world.site = () => html("x".repeat(size), type); };
  as("application/pdf"); await refused(await app.get("page", "https://public.test/a.pdf", { ip }), 415, "not_html");
  for (const type of ["text/html", "application/octet-stream", "text/xml"]) {
    as(type);
    const response = await app.get("image", "https://public.test/a", { ip });
    assert.equal(response.status, 415, type);
    assert.equal((await response.json()).error, "not_html");
  }
  as("image/png", 3_000_000); await refused(await app.get("image", "https://public.test/a.png", { ip }), 413, "too_big");
  as("image/png");
  const picture = await app.get("image", "https://public.test/a.png", { ip });
  assert.equal(picture.headers.get("content-type"), "image/png");
  assert.equal(await picture.text(), "xxxxxxxxxx");
  /* a drawing comes back as a drawing, and opened by hand it is a download that can run nothing */
  as("image/svg+xml; charset=utf-8");
  const drawing = await app.get("image", "https://public.test/a.svg", { ip });
  assert.equal(drawing.headers.get("content-type"), "image/svg+xml");
  assert.equal(drawing.headers.get("content-disposition"), "attachment");
  assert.equal(drawing.headers.get("content-security-policy"), "default-src 'none'; sandbox");
  assert.equal(drawing.headers.get("x-content-type-options"), "nosniff");
  app.world.site = () => new Response("gone", { status: 404, headers: { "content-type": "text/html" } });
  const gone = await app.get("page", "https://public.test/", { ip });
  await refused(gone, 502, "upstream_error");
});

test("S2 ten seconds of silence end in a timeout", { timeout: 20_000 }, async () => {
  app.world.site = () => new Promise((done) => setTimeout(() => done(html("late")), 12_000));
  const began = Date.now();
  await refused(await app.get("page", "https://public.test/", { ip: app.ip() }), 504, "upstream_timeout");
  assert.ok(Date.now() - began < 11_500);
});

test("S2 broken bodies for fix are refused and cost no slot", async () => {
  const ip = app.ip();
  const slots = (await (await app.counter()).rows("runs")).length;
  const picture = { mime: "image/jpeg", b64: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString("base64") };
  const many = (n, over) => Array.from({ length: n }, (_, i) => issue({ id: `i${i}`, ...over }));
  const bodies = {
    empty: "", broken: "{", list: "[]", nothing: {}, "html not text": { html: 5 },
    "html over 10 KB": { html: "a".repeat(10_241) }, "run not a uuid": call([issue()], { run: "1" }),
    "13 issues": call(many(13)), "5 pictures": call(many(5, { rule: "image-alt", html: "<img src=a.png>", image: picture })),
    "html over 2 KB": call([issue({ html: `<p>${"a".repeat(2050)}` })]), "context over 500": call([issue({ context: "a".repeat(501) })]),
    "selector over 300": call([issue({ selector: "a".repeat(301) })]), "title over 200": call([issue()], { page: { title: "a".repeat(201), lang: "", url: "" } }),
    "body over 400 KB": call([issue()], { more: "a".repeat(410_000) }), "body of 5 MB": "{".repeat(5_000_000),
    "picture over 60 KB": call([issue({ rule: "image-alt", html: "<img src=a.png>", image: { mime: "image/jpeg", b64: "/9j/" + "A".repeat(84_000) } })]),
  };
  for (const [name, body] of Object.entries(bodies)) {
    // A huge body is refused before it has all arrived, so the sending side can lose its line first (EPIPE). Only that is asked again.
    for (let left = 5; ; left--) try {
      const response = await app.fix(body, { ip });
      assert.equal(response.status, 400, name);
      await refused(response, 400, "bad_input");
      break;
    } catch (e) { if (name !== "body of 5 MB" || !left || !(e instanceof TypeError)) throw e; }
  }
  assert.equal((await (await app.counter()).rows("runs")).length, slots);
  const none = await app.fix(call([]), { ip });
  assert.deepEqual(await none.json(), { title: "Shop", model: "rules", mode: "rules", fixes: [], needsHuman: [] });
});

test("S2 wrong methods get a plain error", async () => {
  const response = await app.mf.dispatchFetch("https://app.test/api/fix");
  assert.ok(response.status >= 400 && response.status < 500);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});
