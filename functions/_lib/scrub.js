// Takes personal data out of an element before a model sees it.
import { decode } from "./markup.js";

const EMAIL = /[\p{L}\p{N}._%+'-]+\s?@\s?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const PHONE = /[+(\uff0b]?\p{Nd}(?:[\s().\-\/\u2010-\u2015\u00a0]{0,3}\p{Nd}){6,}/gu;

// A real date is no phone number; other groups of digits in that shape may be one.
const DATE = /^(?:(?:19|20)\d\d([-\/.])(?:0?[1-9]|1[0-2])\1(?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])([-\/.])(?:0?[1-9]|[12]\d|3[01])\2(?:19|20)\d\d)$/;
// Five digits in a row before any decimal point are no place in a drawing.
const LONG = /(?<![\d.])\d{5}/;
// Numbers that draw a shape. They hold no personal data, and a model can tell an arrow from a cross by them.
const DRAWN = /(\sd=|\s(?:points|viewBox)=|\stransform=)((?<=\sd=)(["'])m[\d\s.,+\-mlhvcsqtaze]*\3|(?<=[sx]=)(["'])[\d\s.,+\-e]*\4|(?<=\stransform=)(["'])(?:(?:matrix|translate|scale|rotate|skew[xy])\([\d\s.,+\-e]*\)[\s,]*)+\5)/gi;

export function scrubText(text) {
  return decode(text)
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, "")
    .replace(/%40/gi, "@")
    .replace(EMAIL, "[email]")
    .replace(PHONE, (number) => DATE.test(number.trim()) ? number : "[phone]");
}

// The hint names where a link leads. What follows ? or # there can hold a private code.
export const scrubHint = (hint) => scrubText(hint
  .replace(/(link goes to: [^\s?#]*)[?#]\S*?(?=;?(?:\s|$))/gi, "$1")
  .replace(/\b(mailto|tel|sms|callto):[^\s;]*/gi, "$1:"));

const QUOTED = `("[^"]*(?:"|$)|'[^']*(?:'|$)|[^\\s>]+)`;
const DROPPED = new RegExp(`(?<=["'\\s/])(?:value|srcdoc|srcset|nonce|integrity|data-[\\w:.-]+|on[a-z]+)\\s*=\\s*${QUOTED}`, "gi");
const TEXTAREA = /(<textarea\b(?:"[^"]*"|'[^']*'|[^"'>])*>)[\s\S]*?(<\/textarea|$)/gi;

export function scrubMarkup(html) {
  // Whole attributes go first, while their quotes are still in one piece.
  return html.replace(TEXTAREA, "$1$2").replace(DROPPED, "").split(DRAWN).filter((_, i) => i % 6 < 3).map((part, i) => i % 3 && !LONG.test(part) ? part : scrubRest(part)).join("");
}

function scrubRest(html) {
  return scrubText(html
    .replace(/\b(mailto|tel|sms|callto):[^\s"'<>]*/gi, "$1:")
    .replace(/\bdata:[^\s"'<>)]*/gi, "data:")
    .replace(/((?:https?:)?\/[^\s"'<>?#]*|=\s*["']?[^\s"'<>?#]*)[?#][^\s"'<>]*/gi, "$1"));
}
