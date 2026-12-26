// The gate every suggestion passes. A patch is data: one attribute, text, colour or heading tag.
import { provenText, readElement, takesLabel, tidy, visibleText } from "./markup.js";
import { contrast, findPair, parseColour } from "./colour.js";

const ATTRIBUTES = ["alt", "aria-label", "lang", "title", "for", "id"];
const COLOURS = ["color", "background-color"];
const NAMES = ["aria-label", "title"];

// Which changes answer which rule. A rule not listed here may use any allowed change.
const BY_RULE = {
  "image-alt": ["alt"], "input-image-alt": ["alt"], "area-alt": ["alt"],
  "role-img-alt": NAMES, "svg-img-alt": NAMES, "frame-title": ["title"],
  "button-name": [...NAMES, "setText"], "link-name": [...NAMES, "setText"], "input-button-name": NAMES,
  "aria-command-name": [...NAMES, "setText"], "aria-input-field-name": NAMES, "aria-toggle-field-name": NAMES,
  label: NAMES, "select-name": NAMES,
  "html-has-lang": ["lang"], "html-lang-valid": ["lang"], "valid-lang": ["lang"],
  "label-content-name-mismatch": ["aria-label"], "color-contrast": COLOURS, "heading-order": ["setTag"], "empty-heading": ["setText"],
};
const PICTURES = new Set(["image-alt", "input-image-alt", "area-alt", "role-img-alt", "svg-img-alt"]);
export const isPicture = (rule) => PICTURES.has(rule);

const UNSAFE = /[<>\p{Cc}\u2028\u2029]|javascript:|vbscript:|data:|\bon[a-z]{3,}\s*=|\[(email|phone)\]/iu;
const LAZY = /^(an? |the )?(image|picture|photo|graphic|icon|img|button|link|text|label|input|field|logo|untitled|unknown|undefined|null|n\/a|none|placeholder)( of)?[.!]?$/i;
const FILE = /^[^\s]+\.(jpe?g|png|gif|webp|svg|avif|bmp|ico|tiff?)$/i;

export const LANG = /^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?$/i;

// Answers a clean patch, "person" when only a person can say it, or null when it must be dropped.
export function checkPatch(issue, patch) {
  if (!patch || typeof patch.value !== "string") return null;
  const { op } = patch;
  const name = patch.name ?? "";
  if (typeof name !== "string") return null;
  const raw = patch.value;
  if (UNSAFE.test(raw)) return null;
  const value = raw.replace(/\s+/g, " ").trim();
  const wanted = BY_RULE[issue.rule];
  const joins = name === "id" && ["label", "select-name"].includes(issue.rule) && /unattached label/.test(issue.context);
  if (wanted && !joins && !wanted.includes(op === "setText" || op === "setTag" ? op : name)) return null;
  const element = readElement(issue.html);

  if (op === "setAttr") {
    if (!ATTRIBUTES.includes(name)) return null;
    if (name === "lang") return LANG.test(value) ? { op, name, value } : null;
    if (name === "for" || name === "id") {
      if (!/^[a-z][\w-]{0,99}$/i.test(value) || (name === "id" && element.attrs.id)) return null;
      return { op, name, value };
    }
    if (name === "aria-label") {
      if (!takesLabel(element)) return null;
      // Hidden words must not be read out, so what the page cannot prove goes to a person.
      if (issue.rule === "label-content-name-mismatch" && !provenText(element, issue.context)) return "person";
      const shown = visibleText(element.inner);
      if (shown && !value.toLowerCase().includes(shown.toLowerCase())) return null;
    }
    return words(issue, element, value) ?? { op, name, value };
  }
  if (op === "setText") {
    if (/<[a-z!]/i.test(element.inner)) return null;
    return words(issue, element, value) ?? { op, name: "", value };
  }
  if (op === "setStyle") {
    const colour = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) && parseColour(value);
    if (!COLOURS.includes(name) || !colour) return null;
    const pair = findPair(issue.html, issue.context);
    const goal = Number(/needs (\d+(?:\.\d+)?)/.exec(issue.context)?.[1]) === 3 ? 3 : 4.5;
    if (pair && contrast(colour, name === "color" ? pair.back : pair.text) < goal) return null;
    return { op, name, value: value.toLowerCase() };
  }
  if (op === "setTag") {
    const tag = value.toLowerCase();
    return /^h[1-6]$/.test(element.tag) && /^h[1-6]$/.test(tag) && tag !== element.tag ? { op, name: "", value: tag } : null;
  }
  return null;
}

// A name that says nothing is a question for a person, not a repair.
function words(issue, element, value) {
  if (value.length > 250) return "person";
  const src = tidy(element.attrs.src ?? "").split(/[?#]/)[0].split("/").pop().toLowerCase();
  const low = value.toLowerCase();
  if (!/[\p{L}\p{N}]/u.test(value) || LAZY.test(value) || FILE.test(value)) return "person";
  if (src && (low === src || low === src.replace(/\.\w+$/, ""))) return "person";
  // Same words as the text right next to a picture would be read out twice.
  const near = /text near it: "([^"]*)/.exec(issue.context ?? "")?.[1] ?? "";
  if (isPicture(issue.rule) && value.length > 3 && tidy(near).toLowerCase() === low) return "person";
  return null;
}

// A sentence from a model, made safe to show as plain text.
export function sentence(value, fallback) {
  if (typeof value !== "string") return fallback;
  const clean = value.replace(/[<>\p{Cc}]/gu, " ").replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, 300) : fallback;
}
