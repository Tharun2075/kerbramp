// Decides which addresses may be fetched. Used for the first address and again for every redirect.
import { Refusal } from "./http.js";

const OWN_HOST = "kerbramp.pages.dev";
const PRIVATE_ENDINGS = ["localhost", "local", "internal", "localdomain", "home.arpa", "lan"];

export function checkAddress(raw, servedFrom, base) {
  let url;
  if (typeof raw !== "string" || raw.length > 2048) throw badUrl();
  try { url = new URL(raw.trim(), base); } catch { throw badUrl(); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw badUrl();
  if (url.username || url.password) throw badUrl();
  // URL has already turned decimal, hex and octal numbers into a plain dotted address.
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host) throw badUrl();
  const numeric = host.startsWith("[") || /^[\d.]+$/.test(host);
  const isPrivate = !host.includes(".") || PRIVATE_ENDINGS.some((end) => host === end || host.endsWith("." + end));
  const isOwn = host === OWN_HOST || host.endsWith("." + OWN_HOST) || host === servedFrom;
  if (numeric || isPrivate || isOwn) {
    throw new Refusal("blocked_host", "That address is private, numeric or our own. Use a public website address.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new Refusal("blocked_host", "Only the normal web ports 80 and 443 are allowed.");
  }
  url.hash = "";
  return url;
}

function badUrl() {
  return new Refusal("bad_url", "Enter a full web address that starts with http:// or https://.");
}
