/* E15: the development switch reaches an OpenAI-style address on this machine, and no other. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { local } from './openai.mjs';
import { issue, call } from '../server/harness.mjs';
test('E15 a local OpenAI-style address answers through our own server code', async () => {
  const seen = [];
  const s = createServer(async (q, a) => {
    let t = ''; for await (const c of q) t += c;
    seen.push([q.url, JSON.parse(t)]);
    a.setHeader('content-type', 'application/json');
    a.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ fixes: [{ item: 1, op: 'setAttr', name: 'aria-label', value: 'Open the cart', why: 'The button has no name.', confidence: 'high' }], needsHuman: [] }) } }], usage: { prompt_tokens: 900, completion_tokens: 60 } }));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const own = await local(`http://127.0.0.1:${s.address().port}/v1/`, 'any-model');
  try {
    const d = await own.fix(call([issue()]));
    assert.deepEqual([d.mode, d.model, d.fixes[0].patch.value], ['ai', 'development any-model', 'Open the cart']);
    assert.equal(seen[0][0], '/v1/chat/completions'); assert.equal(seen[0][1].model, 'any-model'); assert.ok(seen[0][1].messages.length === 2);
  } finally { await own.stop(); s.close(); }
  /* A redirect could lead off this machine, so none is followed. */
  const asked = [], target = createServer((q, a) => { asked.push(q.url); a.end('{}'); });
  await new Promise((r) => target.listen(0, '127.0.0.1', r));
  const sender = createServer((q, a) => { q.resume(); a.writeHead(307, { location: `http://127.0.0.1:${target.address().port}/taken` }).end(); });
  await new Promise((r) => sender.listen(0, '127.0.0.1', r));
  const sent = await local(`http://127.0.0.1:${sender.address().port}/v1`, 'any-model');
  try {
    assert.equal((await sent.fix(call([issue()]))).mode, 'rules'); assert.deepEqual(asked, []);
  } finally { await sent.stop(); sender.close(); target.close(); }
  await assert.rejects(local('https://api.example.com/v1', 'm'), /on this machine/);
  await assert.rejects(local('http://localhost:1/v1'), /MODEL is missing/);
});
