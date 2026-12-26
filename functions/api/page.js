// GET /api/page?u=<address> : the raw source of a public page, never parsed here.
import { Refusal, endpoint, reply } from "../_lib/http.js";
import { proxied } from "../_lib/proxy.js";

export const onRequest = endpoint("GET", async (context) => {
  const page = await proxied(context, "page", {
    accept: "text/html,application/xhtml+xml",
    cap: 3 * 1024 * 1024,
    cut: true,
    checkType(type) {
      if (!/^\s*(text\/html|application\/xhtml\+xml)\s*(;|$)/i.test(type)) {
        throw new Refusal("not_html", "That address is not a web page.");
      }
    },
  });
  const charset = /charset\s*=\s*"?([\w.:-]{1,40})/i.exec(page.type)?.[1];
  return reply(page.bytes, {
    "content-type": charset ? `text/html; charset=${charset}` : "text/html",
    "x-final-url": page.finalUrl,
    "x-truncated": page.truncated ? "1" : "0",
  });
});
