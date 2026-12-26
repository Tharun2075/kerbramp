// One test for each weakness an outside reading of the server code found.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, issue, call, aiSays } from "./harness.mjs";
import { byRule } from "../../functions/_lib/rules.js";
import { scrubMarkup, scrubText } from "../../functions/_lib/scrub.js";

let app;
before(async () => { app = await start(); });
after(() => app.stop());

const rule = (name, html) => byRule(issue({ rule: name, html, context: "" }), { lang: "en" });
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

test("S17 only a real date is kept; a number group in the shape of one is a phone number", () => {
  for (const text of ["12-34-5678", "1234-56-78", "99.99.9999", "2026-13-01", "32/01/2026"]) assert.equal(scrubText(text), "[phone]", text);
  for (const text of ["2026-12-26", "26.12.2026", "12/26/2026", "12-05-1980"]) assert.equal(scrubText(text), text);
});
