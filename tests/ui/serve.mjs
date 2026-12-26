// Static server for the screen tests. serve(port, {results, saved, real, api}) -> {url, close}.
// saved: the answer of /api/saved. real: the shipped engine in place of the stand-in. api(request) answers every /api/ address.
// Run it directly for a look at the page.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../..", import.meta.url));
const TYPE = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const SWAP = { "/engine/loop.js": "tests/ui/fake-loop.mjs", "/tests/clinic.mjs": "tests/ui/clinic.mjs", "/tests/events.json": "tests/fixtures/events.json" };
export async function serve(port = 0, opt = {}) {
  const server = createServer(async (q, r) => {
    let path = normalize(decodeURIComponent(new URL(q.url, "http://x").pathname));
    if (path === "/") path = "/index.html";
    if (path.startsWith("/api/") && opt.api) { await opt.api(q, r); return; }
    if (path === "/api/saved") { r.writeHead(opt.saved === "broken" ? 500 : 200, { "content-type": "application/json" }).end(JSON.stringify(opt.saved ?? {})); return; }
    if (opt.real && /^\/(samples\/\d|frame|frame-paste)$/.test(path)) path += ".html"; // the host leaves .html out too
    try {
      const body = path === "/results.json" && opt.results ? JSON.stringify(opt.results) : await readFile(join(root, (!opt.real && SWAP[path]) || "public" + path));
      r.writeHead(200, { "content-type": TYPE[extname(path)] || "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch { r.writeHead(404).end("not found"); }
  });
  await new Promise(ok => server.listen(port, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise(ok => { server.closeAllConnections(); server.close(ok); }) };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await serve(8808)).url);
