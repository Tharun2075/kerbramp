// Repairs without a model. Plain word lists and arithmetic; anything else goes to a person.
import { decode, readElement, tidy, visibleText } from "./markup.js";
import { scrubText } from "./scrub.js";
import { contrast, findPair, parseColour, readable, toHex } from "./colour.js";
import { LANG, checkPatch, isPicture } from "./patches.js";

// Hints an author leaves in a name, id or class, and what they mean to a visitor.
const BUTTON_WORDS = {
  search: "Search", close: "Close", dismiss: "Close", menu: "Menu", hamburger: "Menu", nav: "Menu", submit: "Submit",
  send: "Send", next: "Next", prev: "Previous", previous: "Previous", play: "Play", pause: "Pause", cart: "Cart",
  basket: "Basket", login: "Log in", signin: "Sign in", logout: "Log out", share: "Share", delete: "Delete",
  remove: "Remove", add: "Add", edit: "Edit", save: "Save", download: "Download", print: "Print", filter: "Filter",
  settings: "Settings", help: "Help", back: "Back", like: "Like", theme: "Change theme", language: "Change language",
};
const FIELD_WORDS = {
  email: "Email address", mail: "Email address", phone: "Phone number", tel: "Phone number", mobile: "Mobile number",
  firstname: "First name", lastname: "Last name", surname: "Last name", fullname: "Full name", name: "Name",
  username: "User name", password: "Password", search: "Search", query: "Search", q: "Search", message: "Message",
  comment: "Comment", comments: "Comments", address: "Address", street: "Street", city: "City", zip: "Postal code",
  postcode: "Postal code", postal: "Postal code", country: "Country", state: "State", date: "Date", time: "Time",
  birthday: "Date of birth", dob: "Date of birth", age: "Age", company: "Company", subject: "Subject", url: "Web address",
  website: "Website", phonenumber: "Phone number", companyname: "Company name", amount: "Amount", quantity: "Quantity", qty: "Quantity", number: "Number", doctor: "Doctor",
  service: "Service", department: "Department",
};
const FIELD_TYPES = {
  email: "Email address", tel: "Phone number", password: "Password", search: "Search", date: "Date", time: "Time",
  "datetime-local": "Date and time", month: "Month", week: "Week", number: "Number", url: "Web address",
  file: "Choose a file", color: "Colour",
};
const SITES = {
  facebook: "Facebook", instagram: "Instagram", twitter: "Twitter", x: "X", linkedin: "LinkedIn", youtube: "YouTube",
  github: "GitHub", whatsapp: "WhatsApp", tiktok: "TikTok", pinterest: "Pinterest", bluesky: "Bluesky",
};

const pieces = (text) => decode(text ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function lookUp(words, hints) {
  for (const hint of hints) {
    const parts = pieces(hint);
    const whole = parts.join("");
    if (Object.hasOwn(words, whole)) return words[whole];
    for (let i = 0; i + 1 < parts.length; i++) if (Object.hasOwn(words, parts[i] + parts[i + 1])) return words[parts[i] + parts[i + 1]];
    for (const part of parts) if (Object.hasOwn(words, part)) return words[part];
  }
  return "";
}

// Words that say what kind of thing it is, never what it does.
const PLAIN = new Set(["btn", "button", "icon", "ico", "fa", "fas", "far", "js", "open", "toggle", "input", "field", "primary", "secondary", "bi", "modal"]);
// Beside a direction these say nothing more; "nav-arrow" is not a menu.
const ARROW = new Set(["arrow", "slick"]), WAYS = new Set(["Next", "Previous", "Back"]);

// Sure only when all clues together hold one known word and that word is the whole of a clue: "no-print" is not "Print".
function sure(words, hints, known) {
  const found = new Set();
  let whole = false;
  for (const hint of hints) {
    const parts = pieces(hint);
    let here = 0, rest = 0;
    for (let i = 0; i < parts.length; i++) {
      const pair = parts[i] + (parts[i + 1] ?? "");
      if (Object.hasOwn(words, pair)) { found.add(words[pair]); here++; if (pair !== parts[i]) i++; }
      else if (Object.hasOwn(words, parts[i])) { found.add(words[parts[i]]); here++; }
      else if (!PLAIN.has(parts[i]) && !(ARROW.has(parts[i]) && WAYS.has(known))) rest++;
    }
    if (here && !rest) whole = true;
  }
  return whole && found.size === 1 && found.has(known);
}

// Words for people, not a code such as "btn-01", "nav-link" or "0". A hyphen is one of theirs only after a capital, or in a script without them.
const wording = (text) => /\s/.test(text) ? /[\p{L}\p{M}]{2}/u.test(text) : text === "24/7" || /^(?:\p{L}-)?[\p{L}\p{M}'\u2019]+[.\u2026!?:*]*$/u.test(text)
  || (/^[\p{Lu}\p{Lo}][\p{L}\p{M}'\u2019]*(?:-[\p{L}\p{M}'\u2019]+)+[.\u2026!?:*]*$/u.test(text) && !pieces(text).some((part) => PLAIN.has(part)));

// Text an author wrote for people. Anything with personal data in it is not used.
function said(value) {
  const text = tidy(value ?? "");
  return text && text.length <= 80 && !/\[(email|phone)\]/.test(scrubText(text)) && !/[<>]/.test(text) ? text : "";
}

const attr = (name, value) => ({ op: "setAttr", name, value });
// "high" when the page itself proves the words, "low" when they are a guess from a clue.
const fix = (patch, why, confidence = "low") => ({ patch, why, confidence });
const person = (why) => ({ person: why });

function button(issue, element) {
  const { attrs } = element;
  const title = said(attrs.title), reused = "This button has no name. A fixed rule reused its title.";
  if (wording(title)) return fix(attr("aria-label", title), reused, "high");
  const own = [attrs.name, attrs.id, attrs.class], inside = issue.html.slice(0, 600).replace(/^<[^>]*>/, "");
  const known = lookUp(BUTTON_WORDS, [...own, inside]);
  if (!known && title) return fix(attr("aria-label", title), reused);
  const classes = Array.from(inside.matchAll(/\sclass=["']?([^"'>]*)/gi), (m) => m[1]);
  return known
    ? fix(attr("aria-label", known), "This button has no name. A fixed rule took one from the page's own code; check that it fits.", sure(BUTTON_WORDS, [...own, ...classes], known) ? "high" : "low")
    : person("This button has no name and the code gives no hint. Someone must say what it does.");
}

function field(issue, element) {
  const { attrs } = element;
  const beside = tidy(/unattached label right before it: "([^"]*)"/.exec(issue.context)?.[1] ?? "");
  if (beside && !attrs.id && issue.srcIndex !== undefined) {
    const slug = beside.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
    return fix(attr("id", `field-${slug ? `${slug}-` : ""}${issue.srcIndex}`), "The label beside this field is not joined to it. A fixed rule gave the field an id so the two can be joined.", "high");
  }
  const hints = [attrs.name, attrs.id, attrs.autocomplete], typed = said(attrs.placeholder);
  const written = said(beside) || (wording(typed) ? typed : ""), word = lookUp(FIELD_WORDS, hints);
  const type = Object.hasOwn(FIELD_TYPES, attrs.type?.toLowerCase() ?? "") ? FIELD_TYPES[attrs.type.toLowerCase()] : "";
  const known = written || word || type || typed;
  const proven = written || (word ? sure(FIELD_WORDS, hints, word) || word === type : type && type !== FIELD_TYPES.color);
  return known
    ? fix(attr("aria-label", known), "This field has no label. A fixed rule took one from the page's own code; check that it fits.", proven ? "high" : "low")
    : person("This field has no label and the code gives no hint. Someone must say what belongs here.");
}

function link(issue, element) {
  const { attrs } = element;
  const why = "This link has no name. A fixed rule took one from where it leads; check that it fits.";
  if (said(attrs.title)) return fix(attr("aria-label", said(attrs.title)), "This link has no name. A fixed rule reused its title.", wording(said(attrs.title)) ? "high" : "low");
  const href = tidy(attrs.href ?? "");
  if (/^mailto:/i.test(href)) return fix(attr("aria-label", "Send an email"), why, "high");
  if (/^tel:/i.test(href)) return fix(attr("aria-label", "Call us"), why, "high");
  let url;
  try { url = new URL(href, "https://page.invalid/"); } catch { url = null; }
  if (url && /^https?:$/.test(url.protocol) && href && !href.startsWith("#")) {
    const host = url.hostname.replace(/^www\./, "");
    const site = host.split(".").slice(-2)[0];
    if (host !== "page.invalid" && Object.hasOwn(SITES, site)) {
      // The site itself, its phone version or a language of it. Any other name in front belongs to someone else.
      return fix(attr("aria-label", SITES[site]), why, new RegExp(`^((m|mobile|web|[a-z]{2}(-[a-z]{2})?)\\.)?${site}\\.com$`).test(host) ? "high" : "low");
    }
    if (url.pathname === "/" && host === "page.invalid") return fix(attr("aria-label", "Home"), why, "high");
    let last = url.pathname.split("/").filter(Boolean).pop() ?? "";
    try { last = decodeURIComponent(last); } catch { /* keep it as written */ }
    const words = pieces(last.replace(/\[(phone|email)\]/g, "").replace(/\.(html?|php|aspx?)$/i, "").replace(/^(index|default)$/i, "")).join(" ");
    if (words.length > 2 && words.length <= 60 && !/\d{3}/.test(words) && said(words)) {
      return fix(attr("aria-label", words[0].toUpperCase() + words.slice(1)), why);
    }
    if (host !== "page.invalid" && said(host)) return fix(attr("aria-label", `Visit ${host}`), why, "high");
  }
  return person("This link has no name and its address does not say where it leads.");
}

function colour(issue) {
  const pair = findPair(issue.html, issue.context);
  if (!pair) return person("The text is hard to read, but its colours could not be read from the code.");
  // The page's own checker may name the nearest colour that passes; it is used only if it does.
  const goal = Number(/needs (\d+(?:\.\d+)?)/.exec(issue.context)?.[1]) || 4.5;
  const near = parseColour(/nearest passing text colour (#[0-9a-f]{6}|rgb\([^)]*\))/i.exec(issue.context)?.[1] ?? "");
  const value = near && contrast(near, pair.back) >= Math.max(3, goal) ? toHex(near) : readable(pair);
  return value
    ? fix({ op: "setStyle", name: "color", value }, "The text is too close in colour to its background. A fixed rule moved it until it stands out.", "high")
    : person("The text is hard to read, and no text colour stands out on this background.");
}

function headingOrder(issue, element) {
  const now = Number(/^h([1-6])$/.exec(element.tag)?.[1]);
  const before = Number(/previous heading level: ([1-6])/.exec(issue.context)?.[1]);
  if (!now || !before || before + 1 >= now) return person("This heading skips a level. Someone who knows the page must say where it belongs.");
  return fix({ op: "setTag", name: "", value: `h${before + 1}` }, `The heading jumps from level ${before} to level ${now}. A fixed rule closed the gap.`);
}

function language(page) {
  return LANG.test(page.lang)
    ? fix(attr("lang", page.lang), "The page does not say its language. A fixed rule used the one found on the page.")
    : person("The page does not say its language, and no language could be read from it.");
}

// The name read out must hold the words shown, or someone who says what they see cannot press it.
function spoken(issue, element) {
  // Text the author hid from screen readers is not part of what must be spoken.
  const shown = visibleText(element.inner.replace(/<(\w+)\b[^>]*\baria-hidden=["']?true[^>]*>[^<]*<\/\1\s*>/gi, " "));
  const now = tidy(element.attrs["aria-label"] ?? "");
  if (shown && now.toLowerCase().includes(shown.toLowerCase())) return person("The name read out already holds the words shown. Someone should check whether this needs a change.");
  if (!shown || !now || element.attrs["aria-labelledby"]) return person("The name read out does not hold the words shown. Someone must choose it.");
  // What is hidden or drawn cannot be told from words shown here, and a lone symbol is not a word.
  if (/<svg\b|<[^>]*\b(?:hidden|style)\b/i.test(element.inner) || !/[\p{L}\p{M}]{2}|\p{N}/u.test(shown)) return person("The name read out does not hold the words shown, and the code does not prove which words are seen. Someone must choose it.");
  const known = new Set(pieces(shown));
  return fix(attr("aria-label", pieces(now).every((word) => known.has(word)) ? shown : `${shown}, ${now}`),
    "The name read out left out words that are shown. A fixed rule put the shown words first and kept the old name.", "high");
}

const BY_RULE = {
  "label-content-name-mismatch": spoken,
  "button-name": button, "input-button-name": button, "aria-command-name": button,
  label: field, "select-name": field, "aria-input-field-name": field, "aria-toggle-field-name": field,
  "link-name": link, "color-contrast": colour, "heading-order": headingOrder,
};
const LANGUAGE = new Set(["html-has-lang", "html-lang-valid"]);

// Arithmetic and copying need no model: these are answered here first, and only what is left over is asked.
const SETTLED = new Set(["label-content-name-mismatch", "color-contrast", "heading-order"]);
export const settled = (issue, page) => SETTLED.has(issue.rule) && Boolean(byRule(issue, page).patch);

// One answer per issue: {patch, why, confidence} or {person}.
export function byRule(issue, page) {
  const element = readElement(issue.html);
  if (isPicture(issue.rule)) return person("A person, or a model that sees the picture, must say what it shows.");
  if (LANGUAGE.has(issue.rule)) return language(page);
  if (issue.rule === "frame-title") {
    return person("This embedded page has no title. Someone who knows it must say what it holds.");
  }
  const rule = BY_RULE[issue.rule];
  if (!rule) return person("This one needs someone who knows the page.");
  const answer = rule(issue, element);
  if (!answer.patch) return answer;
  let patch = checkPatch(issue, answer.patch);
  // The name must hold the words already shown; when it cannot, a person decides.
  if (patch === "person") patch = null;
  return patch ? { ...answer, patch } : person(visibleText(element.inner)
    ? "The name must hold the words already shown. Someone must choose it." : "No safe repair could be worked out from the code.");
}
