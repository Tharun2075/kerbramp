// One test for each weakness an outside reading of the server code found.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, issue, call, aiSays } from "./harness.mjs";
import { byRule } from "../../functions/_lib/rules.js";
import { scrubMarkup, scrubText } from "../../functions/_lib/scrub.js";

let app;
before(async () => { app = await start(); });
after(() => app.stop());

const rule = (name, html, context = "") => byRule(issue({ rule: name, html, context }), { lang: "en" });
const button = (attrs, inner = "") => rule("button-name", `<button ${attrs}>${inner}</button>`);

test("S16 a fixed rule is sure only when one known word is the whole clue", () => {
  for (const attrs of ['class="next-gen-delete-panel"', 'class="menu-item-delete"', 'class="no-print"', 'class="play-store"', 'class="nav-link logout"', 'title="btn-01"', 'id="delete" class="next"']) {
    assert.notEqual(button(attrs).confidence, "high", attrs);
  }
  assert.notEqual(rule("label", '<input placeholder="0">').confidence, "high");
  assert.notEqual(rule("label", '<input name="user-name-email">').confidence, "high");
  for (const href of ["//cdn.x.com/a", "https://foo.github.io/"]) assert.notEqual(rule("link-name", `<a href="${href}"></a>`).confidence, "high", href);

  for (const [attrs, name] of [['class="cart-open"', "Cart"], ['class="btn btn-search"', "Search"], ['id="log-out"', "Log out"], ['title="Close window"', "Close window"], ['title="btn-01" class="search"', "Search"]]) {
    const { patch, confidence } = button(attrs);
    assert.deepEqual([patch.value, confidence], [name, "high"], attrs);
  }
  assert.equal(button('class="btn"', '<i class="fa fa-search"></i>').confidence, "high");
  for (const [html, name] of [['<input name="first_name">', "First name"], ['<input placeholder="E-mail">', "E-mail"], ['<input placeholder="0" name="amount">', "Amount"], ['<input placeholder="आपका नाम">', "आपका नाम"], ['<input type="email">', "Email address"]]) {
    const { patch, confidence } = rule("label", html);
    assert.deepEqual([patch.value, confidence], [name, "high"], html);
  }
  for (const href of ["https://www.facebook.com/shop", "https://m.facebook.com/shop", "https://in.linkedin.com/company/x"]) assert.equal(rule("link-name", `<a href="${href}"></a>`).confidence, "high", href);
});

test("S21 plain good names are sure again, and the wrong ones stay unsure", () => {
  for (const [attrs, name] of [['title="Sign-in"', "Sign-in"], ['title="Wi-Fi"', "Wi-Fi"], ['title="24/7"', "24/7"], ['class="btn btn-primary btn-search"', "Search"], ['class="slick-next slick-arrow"', "Next"], ['class="modal-close"', "Close"]]) {
    const { patch, confidence } = button(attrs);
    assert.deepEqual([patch.value, confidence], [name, "high"], attrs);
  }
  assert.equal(button('class="btn"', '<i class="bi bi-search"></i>').confidence, "high");
  for (const [name, says] of [["phone-number", "Phone number"], ["company-name", "Company name"]]) {
    const { patch, confidence } = rule("label", `<input name="${name}">`);
    assert.deepEqual([patch.value, confidence], [says, "high"], name);
  }
  for (const attrs of ['title="nav-link"', 'title="icon-search"', 'title="Btn-Close"', 'title="Btn-01"', 'title="1/2"', 'class="nav-arrow"', 'class="slick-nav"', 'class="add-to-cart"', 'class="back-to-top"', 'class="menu-primary-delete"']) {
    assert.notEqual(button(attrs).confidence, "high", attrs);
  }
  for (const name of ["phone-number-type", "company-phone-number", "billing_city", "customer[email]"]) assert.notEqual(rule("label", `<input name="${name}">`).confidence, "high", name);
});

test("S17 only a real date is kept; a number group in the shape of one is a phone number", () => {
  for (const text of ["12-34-5678", "1234-56-78", "99.99.9999", "2026-13-01", "32/01/2026"]) assert.equal(scrubText(text), "[phone]", text);
  for (const text of ["2026-12-26", "26.12.2026", "12/26/2026", "12-05-1980"]) assert.equal(scrubText(text), text);
});

test("S18 a sure fixed rule is used before an unsure model answer", async () => {
  const says = (value, confidence) => () => aiSays({ fixes: [{ item: 1, op: "setAttr", name: "aria-label", value, why: "Maybe.", confidence }], needsHuman: [] });
  const ask = async (over) => (await app.fix(call([issue(over)]), { ip: app.ip(), country: "DE" })).json();
  const close = { html: '<button title="Close window"></button>' };
  app.world.ai = says("Maybe shut", "low");
  assert.equal((await ask(close)).fixes[0]?.patch.value, "Close window");
  app.world.ai = says("Photos", "low");
  assert.equal((await ask({ rule: "link-name", html: '<a href="https://www.instagram.com/shop"></a>' })).fixes[0]?.patch.value, "Instagram");
  app.world.ai = says("Shut this window", "high");
  assert.equal((await ask(close)).fixes[0]?.patch.value, "Shut this window");
  app.world.ai = says("Maybe shut", "low");
  const weak = await ask({ html: '<button class="play-store"></button>' });
  assert.equal(weak.fixes.length, 0);
  assert.match(weak.needsHuman[0].why, /draft.*"Maybe shut"/);
});

test("S19 the spoken name never gains words nobody sees, nor a bare symbol", () => {
  const spoken = (inner, name = "Go", shown = inner.replace(/<[^>]*>/g, "")) => rule("label-content-name-mismatch", `<a href="/" aria-label="${name}">${inner}</a>`, `words shown: "${shown}"`);
  for (const [inner, name] of [
    ['Home page<span style="display:none">secret menu</span>'], ["Home page<span hidden>secret menu</span>"], ['Home page<span class="hidden">secret menu</span>'],
    ['<svg aria-hidden="true"><title>glyph</title></svg>Home page'], ["<svg><title>glyph</title></svg>Home page"], ['<b aria-hidden="true"><i>x</i> y</b>Home page'],
    ["→", "Next"], ["X", "Close"], ["×", "Close"],
  ]) assert.ok(spoken(inner, name).person, inner);
  assert.equal(spoken("Home <b>page</b>").patch.value, "Home page, Go");
  assert.ok(spoken('Home page<span class="d-none">secret menu</span>', "Go", "Home page").person, "words the browser does not show");
  assert.ok(rule("label-content-name-mismatch", '<a href="/" aria-label="Go">Home page</a>').person, "the page did not say what it shows");
  assert.equal(spoken("<template>ghost words</template>Home page", "Go", "Home page").patch.value, "Home page, Go");
});

test("S20 a phone number inside something shaped like a drawing is masked", () => {
  for (const html of [`<p title=' d="M9876543210" '>x</p>`, '<g points="9876543210"/>', '<path d="M98765 43210">', '<svg viewBox="+919876543210">']) assert.doesNotMatch(scrubMarkup(html), /98765|43210/, html);
  const icon = '<svg viewBox="0 0 1024 1024"><path d="M10 20 30 40 50 60 70L5.123456789 5"/></svg>';
  assert.equal(scrubMarkup(icon), icon);
});
