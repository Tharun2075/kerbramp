// Fetches one public file with a byte cap, a time limit and a check on every redirect.
import { Refusal } from "./http.js";
import { checkAddress } from "./address.js";

const MAX_REDIRECTS = 5;
const TIME_LIMIT = 10_000;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

// checkType(contentType) throws when the type is not wanted.
// cut: true keeps the first `cap` bytes; false refuses a longer file.
export async function download(raw, { servedFrom, accept, cap, cut, checkType }) {
  let url = checkAddress(raw, servedFrom);
  const stop = new AbortController();
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Refusal("upstream_timeout", "That website did not answer within 10 seconds."));
      stop.abort();
    }, TIME_LIMIT);
  });
  const work = (async () => {
    for (let hop = 0; ; hop++) {
      const answer = await fetch(url.href, {
        redirect: "manual",
        signal: stop.signal,
        headers: { accept, "user-agent": "Mozilla/5.0 (compatible; Kerbramp)" },
      });
      if (REDIRECTS.has(answer.status) && answer.headers.get("location")) {
        discard(answer);
        if (hop === MAX_REDIRECTS) throw new Refusal("upstream_error", "That website redirects too many times.");
        url = checkAddress(answer.headers.get("location"), servedFrom, url);
        continue;
      }
      if (!answer.ok) {
        discard(answer);
        throw new Refusal("upstream_error", `That website could not be read (it answered ${answer.status}).`);
      }
      const type = answer.headers.get("content-type") || "";
      try {
        checkType(type);
        if (!cut && Number(answer.headers.get("content-length")) > cap) throw tooBig();
      } catch (error) { discard(answer); throw error; }
      const { bytes, truncated } = await readCapped(answer.body, cap);
      if (truncated && !cut) throw tooBig();
      return { bytes, truncated, type, finalUrl: url.href };
    }
  })();
  work.catch(() => {});
  try {
    return await Promise.race([work, late]);
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal("upstream_error", "That website could not be reached.");
  } finally { clearTimeout(timer); }
}

export const tooBig = () => new Refusal("too_big", "That file is too big.");

// Counts bytes while they arrive and stops at the cap. Never decodes, never parses.
export async function readCapped(stream, cap) {
  if (!stream) return { bytes: new Uint8Array(0), truncated: false };
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  let truncated = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > cap) {
      chunks.push(value.subarray(0, cap - size));
      size = cap;
      truncated = true;
      reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    size += value.byteLength;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  return { bytes, truncated };
}

function discard(answer) { answer.body?.cancel().catch(() => {}); }
