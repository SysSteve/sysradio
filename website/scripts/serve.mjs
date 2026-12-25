// Local preview: the real worker in front of a small emulation of Cloudflare's static assets
// (html_handling "auto-trailing-slash", not_found_handling "404-page"). Port 4174.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.js';

const DEFAULT_PORT = 4174;
const TEST_VERSION = '1.3.0';
const LATEST_PATH = '/__test/latest.json';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
};

async function kind(path) {
  try {
    const info = await stat(path);
    return info.isDirectory() ? 'dir' : info.isFile() ? 'file' : null;
  } catch {
    return null;
  }
}

/** Redirect to a path of this server; leading slashes collapse so the target never leaves the host. */
const redirect = (location) =>
  new Response(null, {
    status: 307,
    headers: { Location: location.replace(/^\/+/, '/') },
  });

/** Static assets as Cloudflare serves them; anything unknown gets 404.html with status 404. */
export function createAssets(dir) {
  const root = resolve(dir);

  async function respond(path, status, request) {
    const body = await readFile(path);
    const headers = new Headers({
      'Content-Type': MIME[extname(path)] ?? 'application/octet-stream',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      ETag: `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`,
    });
    if (status === 200 && request.headers.get('If-None-Match') === headers.get('ETag')) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(body, { status, headers });
  }

  async function notFound(request) {
    const page = join(root, '404.html');
    if ((await kind(page)) === 'file') return respond(page, 404, request);
    return new Response('Not found', { status: 404 });
  }

  return {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      let decoded;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        return notFound(request);
      }
      const path = resolve(root, '.' + normalize(decoded));
      if (path !== root && !path.startsWith(root + sep)) return notFound(request);

      if (decoded.endsWith('/')) {
        const index = join(path, 'index.html');
        return (await kind(index)) === 'file' ? respond(index, 200, request) : notFound(request);
      }
      // `/x/index.html` lives at `/x/`.
      if (decoded.endsWith('/index.html')) {
        return redirect(pathname.slice(0, -'index.html'.length));
      }
      const found = await kind(path);
      if (found === 'file') return respond(path, 200, request);
      if (found === 'dir') {
        return redirect(`${pathname}/`);
      }
      // `/x` also serves `x.html`.
      if ((await kind(`${path}.html`)) === 'file') return respond(`${path}.html`, 200, request);
      return notFound(request);
    },
  };
}

export async function startServer({ dir, port = DEFAULT_PORT }) {
  const assets = createAssets(dir);
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://127.0.0.1:${server.address().port}`);
      let response;
      if (url.pathname === LATEST_PATH) {
        response = Response.json({ version: TEST_VERSION });
      } else {
        const env = {
          ASSETS: assets,
          LATEST_JSON_URL: `http://127.0.0.1:${server.address().port}${LATEST_PATH}`,
        };
        const request = new Request(url, { method: req.method, headers: req.headers });
        response = await worker.fetch(request, env);
      }
      const body = Buffer.from(await response.arrayBuffer());
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      console.error(error);
      res.writeHead(500).end('Internal error');
    }
  });
  await new Promise((done) => server.listen(port, '127.0.0.1', done));
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const flag = process.argv.indexOf('--port');
  const port = flag > 0 ? Number(process.argv[flag + 1]) : DEFAULT_PORT;
  const dir = fileURLToPath(new URL('../public/', import.meta.url));
  await startServer({ dir, port });
  console.log(`http://localhost:${port}/ (serving ${dir})`);
}
