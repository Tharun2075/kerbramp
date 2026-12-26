// Asks the counter. Any doubt (no binding, an error, over 2 s) means no.
const TIME_LIMIT = 2000;

async function ask(env, question) {
  let timer;
  try {
    const counter = env.COUNTER.get(env.COUNTER.idFromName("global"));
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("late")), TIME_LIMIT); });
    return await Promise.race([question(counter), late]);
  } catch {
    return null;
  } finally { clearTimeout(timer); }
}

export async function takeSlot(env, slot) {
  const answer = await ask(env, (counter) => counter.take({ ...slot, books: true }));
  if (answer?.ok === true) return "ok";
  if (answer?.ok !== false) return "broken";
  return answer.reason === "off" ? "off" : "limit";
}

// Books the most a call to the host's model can cost. Without a booking the call must not be made.
// Gives {ok:true, settle(used)} or {ok:false, reason}.
export async function bookUnits(env, units, tester, ip) {
  const answer = await ask(env, (counter) => counter.book({ units, tester, ip }));
  if (answer?.ok !== true) return { ok: false, reason: answer?.reason ?? "broken" };
  // The counter goes by the id. An older one gives no id and needs the day and the units.
  return { ok: true, settle: (used) => ask(env, (counter) => counter.settle({ id: answer.id, day: answer.day, units, used })) };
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
