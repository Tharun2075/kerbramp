// Asks the counter for one slot. Any doubt (no binding, an error, over 2 s) means no slot.
const TIME_LIMIT = 2000;

export async function takeSlot(env, slot) {
  let timer;
  try {
    const counter = env.COUNTER.get(env.COUNTER.idFromName("global"));
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("late")), TIME_LIMIT); });
    const answer = await Promise.race([counter.take(slot), late]);
    if (answer?.ok === true) return "ok";
    return answer?.ok === false ? "limit" : "broken";
  } catch {
    return "broken";
  } finally { clearTimeout(timer); }
}

export const visitorIp = (request) => request.headers.get("cf-connecting-ip") || "unknown";

// The key is compared through its digest, so the time taken says nothing about it.
export async function hasBypass(request, env) {
  const given = request.headers.get("x-kr-key");
  if (!given || !env.BYPASS_KEY) return false;
  const [a, b] = await Promise.all([given, env.BYPASS_KEY].map(async (text) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))));
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a[i] ^ b[i];
  return different === 0;
}
