// Zero-dependency static server for the e2e suite: serves the repo
// root over HTTP so the demo page (demo/index.html) can fetch its
// deck and the built packages, the way GitHub Pages does. Run with
// `node e2e/serve.mjs` (port from E2E_PORT, default 4173); the
// Playwright config starts it for you, so you normally never run
// it by hand.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.E2E_PORT ?? 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    let path = normalize(join(ROOT, decodeURIComponent(url.pathname)));
    if (!path.startsWith(ROOT)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (path.endsWith('/')) path = join(path, 'index.html');
    const stream = createReadStream(path);
    stream.on('error', () => {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    });
    stream.on('open', () => {
      res.writeHead(200, {
        'content-type': MIME[extname(path)] ?? 'application/octet-stream',
        // No caching: a stale deck or dist from an earlier run must
        // never mask a fresh build.
        'cache-control': 'no-store',
      });
      stream.pipe(res);
    });
  } catch {
    res.writeHead(500);
    res.end();
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`e2e server: http://127.0.0.1:${PORT}/ (root ${ROOT})`);
});
