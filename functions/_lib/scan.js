// Finds four plain barriers in pasted HTML while it streams through HTMLRewriter:
// a picture without alt, a button or link without a name, a field without a label.
import { decode, tidy } from "./markup.js";

const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const HEAD_ONLY = new Set("title meta link style script base noscript template".split(" "));
const NOT_FIELDS = new Set(["hidden", "submit", "button", "reset", "image"]);
// Opening the key closes an open element of the listed kinds, but never past a wall.
const CLOSES = {
  li: ["li"], dt: ["dt", "dd"], dd: ["dt", "dd"], option: ["option"], optgroup: ["option", "optgroup"],
  tr: ["tr", "td", "th"], td: ["td", "th"], th: ["td", "th"], tbody: ["tbody", "thead", "tr", "td", "th"],
  tfoot: ["tbody", "thead", "tr", "td", "th"],
};
for (const tag of "address article aside blockquote div dl fieldset footer form h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section table ul".split(" ")) CLOSES[tag] = ["p"];
const WALLS = new Set(["ul", "ol", "dl", "table", "select", "button", "td", "th", "body", "html", "div", "section", "article", "main"]);
const LOOKED_AT = new Set(["img", "button", "a", "input", "label"]);
const MOST = 100;

export async function scanHtml(html) {
  const stack = [];
  const found = [];
  const labelled = new Set();
  let title = "";
  let titleOpen = false;
  let titleDone = false;
  let foreign = 0;
  let hiddenHere = false;
  const hide = { element() { hiddenHere = true; } };
  const named = { text: heard };

  const top = () => stack[stack.length - 1];
  const push = (tag) => {
    const parent = top();
    const nth = parent ? (parent.counts[tag] = (parent.counts[tag] ?? 0) + 1) : 1;
    const node = { tag, nth, parent, counts: Object.create(null) };
    stack.push(node);
    return node;
  };
  const pop = (tag, walls) => {
    for (let i = stack.length - 1; i > 0; i--) {
      if (stack[i].tag === tag) { stack.length = i; return true; }
      if (walls && WALLS.has(stack[i].tag)) return false;
    }
    return false;
  };
  const inside = (tag) => stack.some((node) => node.tag === tag);
  // Browsers add html, head and body when the source leaves them out.
  const settle = (tag) => {
    if (!stack.length) push("html");
    if (tag === "head" || tag === "body" || tag === "frameset") { if (tag !== "head") pop("head"); return; }
    if (stack.length === 1) push(HEAD_ONLY.has(tag) && !stack[0].counts.body ? "head" : "body");
    else if (stack.length === 2 && stack[1].tag === "head" && !HEAD_ONLY.has(tag)) { stack.length = 1; push("body"); }
  };

  // Every call into the parser costs CPU time, so narrow selectors do what they can.
  const page = new HTMLRewriter()
    .on("[hidden]", hide)
    .on('[aria-hidden="true"]', hide)
    .on("*", {
      element(el) {
        const tag = el.tagName.toLowerCase();
        const hidden = hiddenHere;
        hiddenHere = false;
        if (tag === "html" && stack.length) return;
        if (tag === "body" && stack[0]?.counts.body) return;
        if (tag !== "html") settle(tag);
        for (const old of CLOSES[tag] ?? []) {
          for (let i = stack.length - 1; i > 0; i--) {
            if (stack[i].tag === old) { stack.length = i; break; }
            if (WALLS.has(stack[i].tag) && !(old === stack[i].tag)) break;
          }
        }
        if (tag === "tr" && top().tag === "table") push("tbody");
        const node = push(tag);
        node.hidden = hidden || node.parent?.hidden === true;
        if (LOOKED_AT.has(tag)) look(el, tag, node);
        if (VOID.has(tag) || (foreign && el.selfClosing)) { stack.pop(); return; }
        if (tag === "svg" || tag === "math") foreign++;
        if (tag === "title" && !foreign && !titleDone) titleOpen = true;
        try {
          el.onEndTag(() => {
            const at = stack.lastIndexOf(node);
            if (at > 0) stack.length = at;
            if (tag === "svg" || tag === "math") foreign--;
            if (tag === "title" && titleOpen) { titleOpen = false; titleDone = true; }
          });
        } catch { /* the source has no end tag here */ }
      },
    })
    .on("title", named)
    .on("button", named)
    .on("a", named);

  function heard(chunk) {
    const text = chunk.text;
    if (titleOpen) { title += text; return; }
    if (!text || !text.trim()) return;
    const at = top();
    if (!at || at.tag === "script" || at.tag === "style") return;
    for (const node of stack) if (node.issue) node.issue.text += text;
  }

  function look(el, tag, node) {
    const get = (name) => el.getAttribute(name);
    if (tag === "label" && get("for")) labelled.add(decode(get("for")));
    if (tag === "img" && tidy(get("alt") ?? "")) for (const up of stack) if (up.issue) up.issue.text += " " + get("alt");
    if (node.hidden) return;
    const named = ["aria-label", "aria-labelledby", "title"].some((name) => tidy(get(name) ?? ""));
    let rule = "";
    if (tag === "img") {
      if (get("alt") === null && !named && !/^(none|presentation)$/.test(get("role") ?? "")) rule = "image-alt";
    } else if (named) return;
    else if (tag === "button") rule = "button-name";
    else if (tag === "a" && get("href") !== null) rule = "link-name";
    else if (tag === "input" && !NOT_FIELDS.has((get("type") ?? "").toLowerCase()) && !inside("label")) rule = "label";
    if (!rule) return;
    const issue = { rule, node, id: get("id"), html: startTag(el, tag), text: "" };
    found.push(issue);
    if (rule === "button-name" || rule === "link-name") node.issue = issue;
  }

  await page.transform(new Response(html)).arrayBuffer();

  const issues = [];
  for (const issue of found) {
    if (issues.length >= MOST) break;
    if (tidy(issue.text)) continue;
    if (issue.rule === "label" && issue.id !== null && labelled.has(decode(issue.id))) continue;
    const selector = path(issue.node);
    if (selector.length > 1000) continue;
    issues.push({ id: String(issues.length + 1), rule: issue.rule, selector, hash: await hashOf(issue.html), html: issue.html, context: "" });
  }
  return { title: tidy(title).slice(0, 200), issues };
}

function startTag(el, tag) {
  let text = `<${tag}`;
  for (const [name, value] of el.attributes) text += value === "" ? ` ${name}` : ` ${name}="${value.replace(/"/g, "&quot;")}"`;
  return `${text}>`;
}

function path(node) {
  const parts = [];
  for (let at = node; at; at = at.parent) {
    const tag = at.tag.replace(/[^\w-]/g, (c) => `\\${c}`);
    parts.unshift(at.tag === "html" || at.tag === "head" || at.tag === "body" ? tag : `${tag}:nth-of-type(${at.nth})`);
  }
  return parts.join(" > ");
}

export async function hashOf(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest, 0, 8)].map((n) => n.toString(16).padStart(2, "0")).join("");
}
