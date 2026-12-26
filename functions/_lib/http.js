// Answers, error codes and the headers every answer carries.
const STATUS = {
  bad_url: 400, bad_input: 400, blocked_host: 403, blocked_caller: 403, not_html: 415,
  too_big: 413, rate_limited: 429, upstream_error: 502, upstream_timeout: 504,
};

const SAFE = {
  "content-disposition": "attachment",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; sandbox",
  "cache-control": "no-store",
};

export class Refusal extends Error {
  constructor(code, hint) { super(hint); this.code = code; this.hint = hint; }
}

export function reply(body, headers = {}, status = 200) {
  return new Response(body, { status, headers: { ...headers, ...SAFE } });
}

export function json(value, status = 200) {
  return reply(JSON.stringify(value), { "content-type": "application/json; charset=utf-8" }, status);
}

// Wraps a handler: one method only, and no error leaves without a code and the safe headers.
export function endpoint(method, handler) {
  return async (context) => {
    try {
      if (context.request.method !== method) throw new Refusal("bad_input", `Use ${method} for this address.`);
      return await handler(context);
    } catch (error) {
      const known = error instanceof Refusal;
      const code = known ? error.code : "upstream_error";
      const hint = known ? error.hint : "Something went wrong on our side. Please try again.";
      return json({ error: code, hint }, STATUS[code]);
    }
  };
}

// A browser names where a call comes from; other people's pages may not spend our model allowance.
// Callers outside a browser send no such header: they may ask, and the counter limits them.
export function checkPost(request) {
  const from = request.headers.get("sec-fetch-site");
  if (from !== null && from !== "same-origin") throw new Refusal("blocked_caller", "This address only answers the Kerbramp page itself.");
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") || "")) throw new Refusal("bad_input", "Send JSON with the content type application/json.");
}

// Our own page's fetch() sends exactly these two values; a frame, a link or an image tag does not.
export function checkCaller(request) {
  if (request.headers.get("sec-fetch-site") !== "same-origin" || request.headers.get("sec-fetch-dest") !== "empty") {
    throw new Refusal("blocked_caller", "This address only answers the Kerbramp page itself.");
  }
}
