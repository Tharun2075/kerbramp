/* Development only: our own server code, with an OpenAI-style address in the place of the host's model. */
import { start, KEY, Response } from '../server/harness.mjs';
const HERE = new Set(['localhost', '127.0.0.1', '[::1]']);
export async function local(address, model) {
  const base = new URL(address);
  if (!HERE.has(base.hostname)) throw new Error(`KERB_OPENAI must be an address on this machine, not ${base.hostname}`);
  if (!model) throw new Error('KERB_OPENAI_MODEL is missing');
  /* Its own counter in memory; the prices only keep that counter from filling up. */
  const app = await start({ prices: ['1', '1'], model: `development ${model}` });
  app.world.ai = async ({ body }) => {
    const { messages, max_tokens, temperature } = body.input;
    const r = await fetch(`${base.href.replace(/\/$/, '')}/chat/completions`, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages, max_tokens, temperature }) });
    return new Response(await r.text(), { status: r.status });
  };
  return { fix: async (body) => (await app.fix(body, { country: 'DE', headers: { 'x-kr-key': KEY } })).json(), stop: () => app.stop() };
}
