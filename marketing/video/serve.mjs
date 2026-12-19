// Small static server for the promo video: serves the repository so the video page can embed the real
// app UI (ES modules do not load from file://). When ui/index.html is asked for with ?video, it gets the
// fake backend (and with &vt the frame clock) injected before the app's own scripts.
//
// node marketing/video/serve.mjs            -> http://127.0.0.1:5178/marketing/video/index.html
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };

export function serve(port = 0) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const path = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!path.startsWith(root)) { res.writeHead(403).end(); return; }
    try {
      let body = await readFile(path);
      if (url.pathname === "/ui/index.html" && url.searchParams.has("video")) {
        const inject = (url.searchParams.has("vt") ? '<script src="/marketing/video/vclock.js"></script>' : "") + '<script src="/marketing/video/fake-tauri.js"></script>';
        body = Buffer.from(body.toString("utf8").replace("<head>", "<head>" + inject));
      }
      res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "cache-control": "no-store" });
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r({ server, port: server.address().port })));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { port } = await serve(Number(process.env.PORT || 5178));
  console.log(`http://127.0.0.1:${port}/marketing/video/index.html`);
}
