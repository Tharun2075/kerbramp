/* One test for each weakness an outside reading of the engine found. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './stub.mjs';
const doc = (body) => `<!doctype html><html lang="en"><head><title>Test page</title></head><body><h1>Village news</h1><p>The bridge opens again on Monday after two weeks of work.</p>${body}</body></html>`;
const SVG = 'http://www.w3.org/2000/svg', data = (s) => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64');
const circle = `<svg xmlns="${SVG}" width="80" height="80"><circle cx="40" cy="40" r="30" fill="red"/></svg>`;
const sent = (g) => g.on.bodies.flatMap((b) => b.issues);
async function use(options, fn) { const g = await rig(options); try { await fn(g); } finally { await g.close(); } }

test('E20 icon links to one address are named each by its own icon', () => use({}, async (g) => {
  g.on.words = { 'link-name': (i) => ({ op: 'setAttr', name: 'aria-label', value: `${/fa-(\w+)/.exec(i.html)[1]} page` }) };
  const r = await g.run({ html: doc(['facebook', 'twitter', 'trash'].map((n) => `<a href="#"><i class="fa fa-${n}"></i></a>`).join(' ')) });
  assert.deepEqual(r.fixes.filter((f) => f.state === 'applied').map((f) => f.nameAfter).sort(), ['facebook page', 'trash page', 'twitter page']);
  assert.equal(r.done.after, 0);
  g.on.bodies.length = 0;
  g.on.words = null;
  await g.run({ html: doc('<a href="/x"></a><p>One</p><a href="/x"></a>') });
  assert.equal(sent(g).length, 1, 'links with nothing inside still share a question');
}));

test('E26 links share an answer only when all their code is the same', () => use({}, async (g) => {
  const names = async (body) => { g.on.bodies.length = 0; const r = await g.run({ html: doc(body) }); assert.equal(r.done.after, 0, body); return r.fixes.filter((f) => f.state === 'applied').map((f) => f.nameAfter).sort(); };
  g.on.words = { 'link-name': (i) => ({ op: 'setAttr', name: 'aria-label', value: `${/facebook|twitter/.exec(i.html + i.context)?.[0]} page` }) };
  for (const one of [
    (n) => `<li><a href="#"><${n}-icon></${n}-icon></a></li>`, (n) => `<li><a href="#"><span><icon-${n}></icon-${n}></span></a></li>`, (n) => `<li><a href="#"><!-- ${n} --></a></li>`,
    (n) => `<li class="${n}"><a href="#"></a></li>`, (n) => `<li class="${n}"><span class="wrap"><a href="#"></a></span></li>`,
  ]) {
    assert.deepEqual(await names(`<ul>${one('facebook')}${one('twitter')}</ul>`), ['facebook page', 'twitter page'], one('facebook'));
    assert.equal(sent(g).length, 2);
  }
  assert.deepEqual(await names('<ul><li class="facebook"><a href="#">\t<b></b></a></li>\n<li class="facebook"><a  href="#">\n <b></b></a></li></ul>'), ['facebook page', 'facebook page']);
  assert.equal(sent(g).length, 1, 'links that are truly alike share a question');
  g.on.bodies.length = 0;
  await g.run({ html: doc('<div><a href="#"></div><div><facebook-icon></facebook-icon></div><p><a href="#"></a></p>') });
  assert.deepEqual(sent(g).map((i) => /facebook/.test(i.html)), [true, false], 'an empty copy of an unclosed link shares, another empty link does not');
}));

test('E27 only words the browser really shows are told as shown', () => use({}, async (g) => {
  const css = '<style>.a{display:none}.b{visibility:hidden}.c{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}.d{opacity:0}.e{position:absolute;left:-9999px}.f{font-size:0}</style>';
  const inner = [...'abcdef'].map((c) => `Home page<span class="${c}">secret menu</span>`).concat('<template>secret menu</template>Home page', 'Home <b>page</b><i aria-hidden="true">secret</i>');
  await g.run({ html: doc(css + inner.map((x, i) => `<p><a href="/${i}" aria-label="Go">${x}</a></p>`).join('')) });
  const told = sent(g).filter((i) => i.rule === 'label-content-name-mismatch').map((i) => /words shown: "([^"]*)"/.exec(i.context)?.[1]).slice(0, inner.length);
  assert.deepEqual(told, inner.map(() => 'Home page'));
}));

test('E21 an attribute named like a built-in does not end the run', () => use({}, async (g) => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasownproperty']) {
    const r = await g.run({ html: doc(`<button ${name}="1"></button><img src="data:,a">`) });
    assert.equal(r.error, null, name);
    assert.equal(r.done.fixes >= 1 && r.fixes.some((f) => f.rule === 'image-alt' && f.state === 'applied'), true, name);
  }
}));

test('E22 only a real date is kept in what is sent', () => use({}, async (g) => {
  await g.run({ html: doc(['12-34-5678', '1234-56-78', '99.99.9999', '2026-12-26', '12-05-1980'].map((d, i) => `<button class="k${i}" data-note="${d}"></button>`).join('')) });
  const html = sent(g).map((i) => i.html).join('');
  assert.doesNotMatch(html, /12-34-5678|1234-56-78|99\.99\.9999/);
  assert.match(html, /2026-12-26/); assert.match(html, /12-05-1980/);
}));

test('E23 a drawing inside a button is sent whole, a phone number beside it is not', () => use({}, async (g) => {
  const icon = '<svg viewBox="0 0 24 24"><path d="M10 20 30 40 50 60 70L5 5"></path></svg>';
  await g.run({ html: doc(`<button>${icon}<i class="98480 12345 67"></i></button><button><svg viewBox="9876543210"><path d="M9876543210"></path></svg></button><button><i class=' d="M9876543210" '></i></button>`) });
  const html = sent(g).map((i) => i.html);
  assert.ok(html.some((h) => h.includes(icon)), html.join('\n'));
  assert.doesNotMatch(html.join(''), /98480|98765/);
}));

test('E24 the picture on the page is used when the late address gives nothing', () => use({ pages: { 'https://site.test/': doc(`<img src="${data(circle)}" data-original="https://site.test/big.jpg">`) } }, async (g) => {
  await g.run({ html: doc(`<img src="${data(circle)}" data-original="https://site.test/big.jpg">`) });
  assert.equal(sent(g)[0].image?.mime, 'image/jpeg');
  g.on.bodies.length = 0;
  await g.run({ url: 'https://site.test/' });
  assert.equal(g.on.images.length > 0, true, 'the late address is still asked first');
  assert.equal(sent(g)[0].image?.mime, 'image/jpeg');
}));

/* Every level draws the one below it ten times: 5 KB of text, a thousand million shapes. */
const levels = (n, tag = 'use', space = '') => `<svg xmlns="${SVG}" xmlns:x="${SVG}" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="100"><defs><g id="l0"><circle r="9" fill="red"/></g>${Array.from({ length: n }, (_, i) => `<g id="l${i + 1}">${`<${space}${tag} xlink:href="#l${i}" x="1"/>`.repeat(10)}</g>`).join('')}</defs><${space}use href="#l${n}"/></svg>`;
const few = `<svg xmlns="${SVG}" width="100" height="100"><defs><g id="a"><circle cx="9" cy="9" r="9" fill="red"/></g><g id="b"><use href="#a"/><use href="#a" x="20"/></g></defs><use href="#b"/></svg>`;
const heavy = `<svg xmlns="${SVG}" width="100" height="100"><g id="a">${'<path d="M1.234 5.678L90.12 34.56L7.89 1.23Z" fill="red" opacity=".5"/>'.repeat(24000)}</g>${'<use href="#a" x="1"/>'.repeat(20)}</svg>`;
const plain = `<svg xmlns="${SVG}" width="100" height="100"><defs><circle id="a" cx="9" cy="9" r="9" fill="red"/></defs><use href="#a"/><use href="#a" x="30"/></svg>`;
const patterns = `<svg xmlns="${SVG}" width="100" height="100"><defs><pattern id="p0" width="1" height="1" patternUnits="userSpaceOnUse"><circle r="1" fill="red"/></pattern>${Array.from({ length: 9 }, (_, i) => `<pattern id="p${i + 1}" width="90" height="90" patternUnits="userSpaceOnUse">${`<rect width="90" height="90" fill="url(#p${i})"/>`.repeat(10)}</pattern>`).join('')}</defs><rect width="100" height="100" fill="url(#p9)"/></svg>`;
const striped = `<svg xmlns="${SVG}" width="100" height="100"><pattern id="p" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="4" height="9" fill="red"/></pattern><rect width="100" height="100" fill="url(#p)"/></svg>`;
const draw = (inside, more = '') => `<svg xmlns="${SVG}" width="100" height="100"${more}>${inside}</svg>`, nest = (n, one) => Array.from({ length: n }, (_, i) => one(i + 1, i)).join('');
const clips = draw(`<clipPath id="p0"><rect width="90" height="90"/></clipPath>${nest(9, (i, b) => `<clipPath id="p${i}">${`<rect width="90" height="90" clip-path="url(#p${b})"/>`.repeat(10)}</clipPath>`)}<rect width="100" height="100" fill="red" clip-path="url(#p9)"/>`);
const coded = patterns.replace(/url\(#p/g, 'url(#%70');
const codedUses = draw(`<g id="l0">${'<path d="M1.234 5.678L90.12 34.56L7.89 1.23Z" fill="red" opacity=".5"/>'.repeat(2100)}</g>${nest(6, (i, b) => `<g id="l${i}">${`<use href="#%6c${b}"/>`.repeat(3)}</g>`)}<use href="#%6c6"/>`);
const filters = draw(`<g id="g0"><circle r="9" fill="red"/></g>${nest(9, (i, b) => `<filter id="f${i}"><feImage href="#g${b}"/></filter><g id="g${i}">${`<rect width="90" height="90" filter="url(#f${i})"/>`.repeat(10)}</g>`)}`);
const styled = draw(`<style>${nest(9, (i, b) => `.c${i}{fill:url(#p${b})}`)}</style><pattern id="p0" width="1" height="1" patternUnits="userSpaceOnUse"><circle r="1" fill="red"/></pattern>${nest(9, (i) => `<pattern id="p${i}" width="90" height="90" patternUnits="userSpaceOnUse">${`<rect class="c${i}" width="90" height="90"/>`.repeat(10)}</pattern>`)}<rect width="100" height="100" fill="url(#p9)"/>`);
const taken = draw(`<pattern id="p0" width="1" height="1" patternUnits="userSpaceOnUse"><circle r="1" fill="red"/></pattern>${nest(9, (i, b) => `<g fill="url(#p${b})"><pattern id="p${i}" width="90" height="90" patternUnits="userSpaceOnUse">${'<rect width="90" height="90"/>'.repeat(10)}</pattern></g>`)}<rect width="100" height="100" fill="url(#p9)"/>`);
const escaped = patterns.replace(/url\(#p/g, 'url(\\23 p');
const quoted = patterns.replace(/id="p/g, 'id="p&apos;').replace(/url\(#p(\d)\)/g, "url(&quot;#p'$1&quot;)");
const moved = patterns.replace(/<rect width="90" height="90" fill="(url\(#p\d\))"\/>/g, '<rect width="90" height="90"><set attributeName="fill" to="$1"/></rect>');
const doubled = patterns.replace(/id="p/g, 'id="%70').replace(/url\(#p/g, 'url(#%2570');
const scoped = styled.replace(/<style>(.*?)<\/style>/, '<style>@scope (svg) {$1}</style>');
const marks = draw(`<marker id="m">${'<circle r="1" fill="red"/>'.repeat(9000)}</marker><path d="M0 0${'L9 9L1 5'.repeat(9000)}" marker-mid="url(#m)"/>`);
const through = draw(`<pattern id="p" width="9" height="9">${'<circle r="1" fill="red"/>'.repeat(9000)}</pattern><g id="a">${'<rect width="90" height="90"/>'.repeat(9000)}</g><use href="#a" fill="url(#p)"/>`);
const hiddenDrawing = draw(`<image width="100" height="100" href="da&#10;ta:image/svg+xml;base64,${Buffer.from(levels(9)).toString('base64')}"/>`);
const logo = draw('<defs><linearGradient id="a"><stop stop-color="red"/><stop offset="1" stop-color="#00f"/></linearGradient><linearGradient id="b" xlink:href="#a" x1="5" x2="90" gradientUnits="userSpaceOnUse"/></defs><path d="M5 5h90v90z" fill="url(#b)"/>', ' xmlns:xlink="http://www.w3.org/1999/xlink"');
const clipped = draw('<g clip-path="url(#c)"><path d="M5 5h90v90z" fill="red"/></g><defs><clipPath id="c"><path d="M0 0h80v80H0z"/></clipPath></defs>');
const otherText = `<?xml version="1.0" encoding="utf-8"?>\n${clipped}`;
const sprite = draw('<symbol id="s"><path d="M5 5h90v90z" fill="red"/></symbol><use href="#s"/>');
const classes = draw('<defs><style>.a{fill:url(#g)}.b{clip-path:url(#c)}@media print{.a{fill:#000}}</style><linearGradient id="g"><stop stop-color="red"/><stop offset="1" stop-color="#00f"/></linearGradient><clipPath id="c"><path d="M0 0h80v80H0z"/></clipPath></defs><g class="b"><path class="a" d="M5 5h90v90z"/></g>');
for (const [name, svg, seen] of [['clips in clips', clips, false], ['patterns with coded names', coded, false], ['repeats with coded names', codedUses, false], ['filters in filters', filters, false], ['patterns by a style', styled, false], ['patterns by the colour around them', taken, false], ['patterns with an escaped sign', escaped, false], ['patterns with a quote in the name', quoted, false], ['patterns given by a movement', moved, false], ['a drawing behind a broken word', hiddenDrawing, false],
  ['patterns named in code twice', doubled, false], ['patterns by a style with a scope', scoped, false], ['a big mark on every point', marks, false], ['a big pattern on every repeated shape', through, false], ['a file that names its encoding', otherText, true], ['a gradient that names another', logo, true], ['one clip', clipped, true], ['a sprite used once', sprite, true], ['a logo with a style', classes, true], ['nine levels', levels(9), false], ['nine levels with a prefix', levels(9, 'use', 'x:'), false], ['a drawing within a drawing', `<svg xmlns="${SVG}" width="100" height="100"><image width="100" height="100" href="${data(levels(9))}"/></svg>`, false], ['two levels', few, false], ['one big part twenty times', heavy, true], ['patterns in patterns', patterns, false], ['one pattern', striped, true], ['a plain sprite', plain, true]]) {
  test(`E25 a slow drawing is not drawn and the run ends: ${name}`, { timeout: 40000 }, () => use({ pages: { 'https://site.test/': doc('<img src="https://site.test/a.svg">') }, image: (r) => r.fulfill({ contentType: 'image/svg+xml', body: svg }) }, async (g) => {
    const r = await Promise.race([g.run({ url: 'https://site.test/' }), new Promise((_, no) => setTimeout(no, 11000, new Error('the run did not end within 11 s')))]);
    console.log(`E25 ${name}: ${r.wall} ms`);
    assert.equal(r.error, null);
    assert.ok(r.wall < (seen ? 10000 : 5000), `${r.wall} ms`);
    assert.equal(g.on.images.length, 1);
    assert.equal(Boolean(sent(g)[0].image), seen);
  }));
}
