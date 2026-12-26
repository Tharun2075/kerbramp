// GET /api/image?u=<address> : one picture, so the engine can shrink it in the browser.
import { Refusal, endpoint, reply } from "../_lib/http.js";
import { proxied } from "../_lib/proxy.js";

const PICTURE = /^\s*(image\/(?!svg)[a-z0-9][a-z0-9.+-]*)\s*(;|$)/i;

export const onRequest = endpoint("GET", async (context) => {
  const image = await proxied(context, "image", {
    accept: "image/webp,image/png,image/jpeg,image/gif,image/*;q=0.8",
    cap: 2 * 1024 * 1024,
    cut: false,
    checkType(type) {
      if (!PICTURE.test(type)) throw new Refusal("not_html", "That address is not a picture we can read.");
    },
  });
  return reply(image.bytes, { "content-type": PICTURE.exec(image.type)[1].toLowerCase() });
});
