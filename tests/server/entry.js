// Test entry: the real handlers, with env.AI replaced by a call the test can answer.
import { onRequest as page } from "../../functions/api/page.js";
import { onRequest as image } from "../../functions/api/image.js";
import { onRequest as fix } from "../../functions/api/fix.js";
import { onRequest as saved } from "../../functions/api/saved.js";

const routes = { "/api/page": page, "/api/image": image, "/api/fix": fix, "/api/saved": saved };

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const AI = {
      async run(model, input) {
        const response = await fetch("https://ai.stub/run", { method: "POST", body: JSON.stringify({ model, input }) });
        if (!response.ok) throw new Error(await response.text());
        return response.json();
      },
    };
    // The test may name the country, null included.
    const country = request.headers.get("x-test-country");
    const seen = country === null ? request : new Proxy(request, {
      get(target, key) {
        if (key === "cf") return country === "null" ? { country: null } : { country };
        const value = target[key];
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    return routes[pathname]({ request: seen, env: { ...env, AI }, waitUntil: (p) => ctx.waitUntil(p) });
  },
};
