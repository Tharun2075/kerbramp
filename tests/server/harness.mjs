// Runs the handlers in workerd through Miniflare. The outside world is a function the test owns.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { build } from "esbuild";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const bundle = async (name, saved) => (await build({
  ...(saved ? { plugins: [{ name: "saved", setup: (b) => b.onLoad({ filter: /saved-data\.js$/ }, () => ({ contents: `export default ${JSON.stringify(saved)}` })) }] } : {}),
  entryPoints: [here(name)], bundle: true, format: "esm", write: false, target: "es2022", external: ["cloudflare:*"],
})).outputFiles[0].text;

export const MODEL = "test-gemini-model";
export const SECOND = "@cf/test/second-model";
export const KEY = "test-bypass";
export const uuid = randomUUID;
export { Response };

export const geminiSays = (data) => Response.json({
  candidates: [{ content: { parts: [{ text: typeof data === "string" ? data : JSON.stringify(data) }] } }],
});
export const aiSays = (data) => Response.json({ response: typeof data === "string" ? data : JSON.stringify(data) });

export async function start({ counter = true, cache = false, saved = {}, prices = ["10000", "30000"], calls = "on", model = SECOND, refusedFree } = {}) {
  const world = {
    calls: [],
    site: () => new Response("nothing here", { status: 404 }),
    gemini: () => new Response("quota", { status: 429 }),
    ai: () => new Response("quota", { status: 429 }),
  };
  const common = { modules: true, compatibilityDate: "2026-12-01" };
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [
      {
        // Most tests ask the same question with a different world behind it, so they run without a store.
        ...common, name: "functions", cacheAPI: cache, script: await bundle("entry.js", saved),
        bindings: { GEMINI_MODEL: MODEL, CF_MODEL: model, CF_UNITS_IN: prices[0], CF_UNITS_OUT: prices[1], GEMINI_KEY: "test-key", BYPASS_KEY: KEY,
          ...(refusedFree === undefined ? {} : { REFUSED_UNITS_FREE: refusedFree }) },
        ...(counter ? { durableObjects: { COUNTER: { className: "Counter", scriptName: "counter" } } } : {}),
        async outboundService(request) {
          const url = new URL(request.url);
          const call = { url: url.href, host: url.hostname, method: request.method, headers: request.headers };
          world.calls.push(call);
          if (request.method === "POST") call.body = await request.json();
          if (url.hostname === "generativelanguage.googleapis.com") return world.gemini(call);
          if (url.hostname === "ai.stub") return world.ai(call);
          return world.site(call);
        },
      },
      {
        ...common, name: "counter", script: await bundle("counter-entry.js"), bindings: { AI_CALLS: calls },
        durableObjects: { COUNTER: { className: "Counter", useSQLite: true } },
      },
    ],
  }));
  await mf.ready;
  const send = async (path, init) => {
    const response = await mf.dispatchFetch(`https://app.test${path}`, init);
    // Holds for every answer in every test, errors included.
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(response.headers.get("content-disposition") ?? "", /^attachment/);
    assert.equal(response.headers.get("content-security-policy"), "default-src 'none'; sandbox");
    return response;
  };
  let visitor = 0;
  const OURS = { "sec-fetch-site": "same-origin", "sec-fetch-dest": "empty" };
  return {
    mf, world,
    ip: () => `203.0.113.${++visitor}`,
    async counter() {
      const space = await mf.getDurableObjectNamespace("COUNTER", "counter");
      return space.get(space.idFromName("global"));
    },
    get: (kind, target, { ip = "198.51.100.1", headers = OURS } = {}) =>
      send(`/api/${kind}?u=${encodeURIComponent(target)}`, { headers: { "cf-connecting-ip": ip, ...headers } }),
    fix: (body, { ip = "198.51.100.2", country = "IN", headers = {} } = {}) => send("/api/fix", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip, "x-test-country": country, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    modelCalls: () => world.calls.filter((c) => c.host === "ai.stub" || c.host.endsWith("googleapis.com")),
    stop: () => mf.dispose(),
  };
}

export async function refused(response, status, error) {
  const body = await response.text();
  assert.equal(response.status, status, body.slice(0, 200));
  const data = JSON.parse(body);
  assert.deepEqual(Object.keys(data).sort(), ["error", "hint"]);
  assert.equal(data.error, error);
  assert.ok(data.hint.length > 5);
}

export const PROBE = (title) =>
  `<html><head><title>${title}</title></head><body><img src="cat.png"><button class="cart-open"></button><input type="email"></body></html>`;

export const issue = (over = {}) => ({
  id: "b1", srcIndex: 4, rule: "button-name", selector: "main > button", hash: "0123456789abcdef",
  html: '<button class="x"></button>', context: 'text near it: "Our shop"', ...over,
});
export const call = (issues, over = {}) => ({
  run: uuid(), page: { title: "Shop", lang: "en", url: "https://shop.example/" }, issues, ...over,
});
