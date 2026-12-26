// The steps /api/page and /api/image share: caller, address, slot, download.
import { Refusal, checkCaller } from "./http.js";
import { checkAddress } from "./address.js";
import { download } from "./download.js";
import { hasBypass, takeSlot, visitorIp } from "./quota.js";

export async function proxied({ request, env }, kind, options) {
  checkCaller(request);
  const here = new URL(request.url);
  const wanted = here.searchParams.get("u");
  checkAddress(wanted, here.hostname); // a refused address costs no slot
  const slot = await takeSlot(env, { kind, ip: visitorIp(request), skipVisitor: await hasBypass(request, env) });
  if (slot === "limit") throw new Refusal("rate_limited", "The limit for reading pages is reached for now. Paste the HTML of the page instead, or try again later.");
  if (slot !== "ok") throw new Refusal("rate_limited", "Our usage counter is not answering, so nothing is fetched right now. Please try again soon.");
  return download(wanted, { ...options, servedFrom: here.hostname });
}
