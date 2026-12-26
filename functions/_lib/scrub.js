// Takes personal data out of an element before a model sees it.
import { decode } from "./markup.js";

const EMAIL = /[\p{L}\p{N}._%+'-]+\s?@\s?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const PHONE = /[+(\uff0b]?\p{Nd}(?:[\s().\-\/\u2010-\u2015\u00a0]{0,3}\p{Nd}){6,}/gu;

export function scrubText(text) {
  return decode(text)
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, "")
    .replace(/%40/gi, "@")
    .replace(EMAIL, "[email]")
    .replace(PHONE, "[phone]");
}

// The hint names where a link leads. What follows ? or # there can hold a private code.
export const scrubHint = (hint) => scrubText(hint
  .replace(/(link goes to: [^\s?#]*)[?#]\S*?(?=;?(?:\s|$))/gi, "$1")
  .replace(/\b(mailto|tel|sms|callto):[^\s;]*/gi, "$1:"));

const QUOTED = `("[^"]*(?:"|$)|'[^']*(?:'|$)|[^\\s>]+)`;
const DROPPED = new RegExp(`(?<=["'\\s/])(?:value|srcdoc|srcset|nonce|integrity|data-[\\w:.-]+|on[a-z]+)\\s*=\\s*${QUOTED}`, "gi");
const TEXTAREA = /(<textarea\b(?:"[^"]*"|'[^']*'|[^"'>])*>)[\s\S]*?(<\/textarea|$)/gi;

export function scrubMarkup(html) {
  return scrubText(html
    .replace(TEXTAREA, "$1$2")
    .replace(DROPPED, "")
    .replace(/\b(mailto|tel|sms|callto):[^\s"'<>]*/gi, "$1:")
    .replace(/\bdata:[^\s"'<>)]*/gi, "data:")
    .replace(/((?:https?:)?\/[^\s"'<>?#]*|=\s*["']?[^\s"'<>?#]*)[?#][^\s"'<>]*/gi, "$1"));
}
