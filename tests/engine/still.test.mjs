/* A page that moves by itself must not make good repairs look bad. What leaves the browser stays clean. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './stub.mjs';
const doc = (body) => `<!doctype html><html lang="en"><head><title>Test page</title><style>body{font:16px/1.5 sans-serif;color:#222;background:#fff}</style></head><body><h1>Village news</h1>${body}</body></html>`;
const strips = '<marquee scrollamount="40" behavior="alternate" style="width:600px"><a href="#n" style="color:#aaa">Exam dates are out</a></marquee><marquee direction="up" height="60" scrollamount="20"><p style="color:#aaa">Hall tickets</p><p>Results on Friday</p></marquee>';

test('a scrolling strip stands still from the first scan and stays in the patch', async () => {
  const g = await rig();
  try {
    const html = doc(`${strips}<img src="data:,a"><button></button>`);
    const r = await g.run({ html });
    const at = () => g.page.frames().filter((f) => /\/frame/.test(f.url())).at(-1).evaluate(() => [...document.querySelectorAll('marquee > *')].map((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y]; }));
    const first = await at(); await g.page.waitForTimeout(400);
    assert.ok(first.length === 3); assert.deepEqual(await at(), first);
    assert.ok(r.done.before >= 4, JSON.stringify(r.done)); 
    /* what stays is the strips themselves: a person decides about those */
    assert.equal(r.done.after, 2); assert.ok(r.persons.some((q) => q.rule === 'marquee'), JSON.stringify(r.persons));
    assert.ok(r.fixes.every((f) => f.state === 'applied'));
    await g.approve('all');
    const p = await g.patch();
    assert.match(JSON.stringify(p), /scrollamount=\\?"40\\?" behavior=\\?"alternate/);
  } finally { await g.close(); }
});

test('the hint for the model carries no private part of a link', async () => {
  const g = await rig();
  try {
    await g.run({ html: doc('<a href="/reset?token=s3cr3t"></a><a href="/map#s3cr3t"></a>') });
    const said = g.on.bodies.flatMap((b) => b.issues.map((i) => i.context)).join('\n');
    assert.match(said, /link goes to: \/reset(;|$)/m); assert.match(said, /link goes to: \/map(;|$)/m);
    assert.ok(!said.includes('s3cr3t'), said);
  } finally { await g.close(); }
});
