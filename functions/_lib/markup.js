// Small readers for one element's source text. They look at strings of at most 2 KB, never at a page.
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", commat: "@", period: ".", plus: "+" };

export function decode(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));?/gi, (whole, dec, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

export const tidy = (text) => decode(text).replace(/[\s\u200b-\u200f\ufeff]+/g, " ").trim();

// First start tag of the text: {tag, attrs, inner}. inner is what follows it, end tag cut off.
export function readElement(html) {
  const open = /^\s*<([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>?/i.exec(html);
  if (!open) return { tag: "", attrs: {}, inner: "" };
  const attrs = {};
  for (const m of open[2].matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return { tag: open[1].toLowerCase(), attrs, inner: html.slice(open[0].length).replace(/<\/[a-z][\w:-]*\s*>\s*$/i, "") };
}

export const visibleText = (inner) =>
  tidy(inner.replace(/<!--[\s\S]*?(-->|$)/g, " ").replace(/<(script|style|template)\b[\s\S]*?(<\/\1\s*>|$)/gi, " ").replace(/<[^>]*(>|$)/g, " "));

// The words of an element, only when the page says that the browser shows the same ones. Text hidden from screen readers is not part of them.
export function provenText({ inner }, context) {
  const code = visibleText(inner.replace(/<(\w+)\b[^>]*\baria-hidden=["']?true[^>]*>[^<]*<\/\1\s*>/gi, " ")), bare = (text) => text.replace(/[\s"']+/g, "");
  const seen = /words shown: "([^"]*)"/.exec(context ?? "")?.[1];
  return seen !== undefined && bare(tidy(seen)) === bare(code) ? code : "";
}

const FOCUSABLE = new Set(["button", "input", "select", "textarea", "summary", "iframe"]);
export const takesLabel = ({ tag, attrs }) => FOCUSABLE.has(tag) || (tag === "a" && "href" in attrs) || Boolean(attrs.role);
