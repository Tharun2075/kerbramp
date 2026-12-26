// Reads and checks the body of POST /api/fix. Anything over a limit is refused as bad_input.
import { Refusal } from "./http.js";
import { readCapped } from "./download.js";

const BODY_CAP = 400 * 1024;
const HTML_CAP = 10 * 1024; // scanning 100 KB takes about 50 ms of CPU; the free host allows 10
const PICTURE_CAP = 60 * 1024;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const bad = (hint) => new Refusal("bad_input", hint);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export async function readInput(request) {
  if (Number(request.headers.get("content-length")) > BODY_CAP) throw bad("The request is over 400 KB.");
  let body;
  try { body = await readCapped(request.body, BODY_CAP); } catch { throw bad("The request could not be read."); }
  if (body.truncated) throw bad("The request is over 400 KB.");
  let data;
  try { data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body.bytes)); } catch { throw bad("The request is not valid JSON."); }
  if (!isObject(data)) throw bad("The request must be a JSON object.");
  if (data.run !== undefined && !(typeof data.run === "string" && UUID.test(data.run))) throw bad("run must be a uuid.");
  const run = data.run?.toLowerCase() ?? crypto.randomUUID();
  if ((data.html === undefined) === (data.issues === undefined)) throw bad("Send either html or issues.");
  return data.html !== undefined ? { run, html: checkHtml(data.html) } : { run, ...checkIssues(data) };
}

function checkHtml(html) {
  if (typeof html !== "string" || !html.trim()) throw bad("html must be text.");
  if (html.length > HTML_CAP || new TextEncoder().encode(html).length > HTML_CAP) throw bad("html is over 10 KB.");
  return html;
}

function checkIssues({ page, issues, sample }) {
  if (sample !== undefined && !(typeof sample === "string" && /^[1-9]$/.test(sample))) throw bad("sample must be one digit.");
  if (!isObject(page)) throw bad("page is missing.");
  const cleanPage = {
    title: text(page.title, 200, "page.title"),
    lang: text(page.lang, 100, "page.lang"),
    url: text(page.url, 2048, "page.url"),
  };
  if (!Array.isArray(issues)) throw bad("issues must be a list.");
  if (issues.length > 12) throw bad("At most 12 issues per call.");
  const ids = new Set();
  let pictures = 0;
  const cleanIssues = issues.map((issue) => {
    if (!isObject(issue)) throw bad("Each issue must be an object.");
    const id = needed(issue.id, 100, "id");
    if (ids.has(id)) throw bad("Each issue needs its own id.");
    ids.add(id);
    if (!Number.isInteger(issue.srcIndex) || issue.srcIndex < 0) throw bad("srcIndex must be a whole number.");
    if (typeof issue.hash !== "string" || !/^[0-9a-f]{16}$/.test(issue.hash)) throw bad("hash must be 16 hex digits.");
    const clean = {
      id,
      srcIndex: issue.srcIndex,
      rule: needed(issue.rule, 100, "rule"),
      selector: needed(issue.selector, 300, "selector"),
      hash: issue.hash,
      html: needed(issue.html, 2048, "html"),
      context: text(issue.context, 500, "context"),
    };
    if (issue.image !== undefined && issue.image !== null) {
      if (++pictures > 4) throw bad("At most 4 images per call.");
      clean.image = checkPicture(issue.image);
    }
    return clean;
  });
  return { page: cleanPage, issues: cleanIssues, sample };
}

function checkPicture(image) {
  if (!isObject(image) || !/^image\/(jpeg|png|webp|gif)$/.test(image.mime)) throw bad("image.mime is not a picture type we take.");
  const b64 = image.b64;
  if (typeof b64 !== "string" || !b64 || b64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw bad("image.b64 is not base64.");
  if (b64.length * 0.75 - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0) > PICTURE_CAP) throw bad("An image is over 60 KB.");
  return { mime: image.mime, b64 };
}

function text(value, limit, name) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw bad(`${name} must be text.`);
  if (value.length > limit) throw bad(`${name} is over ${limit} characters.`);
  return value;
}

function needed(value, limit, name) {
  if (typeof value !== "string" || !value) throw bad(`${name} is missing.`);
  return text(value, limit, name);
}
