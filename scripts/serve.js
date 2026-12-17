// Tiny zero-dependency static server for the built app (dist/).
//   npm run preview         -> serve dist/ on http://localhost:5173
//   PORT=8080 npm run preview
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.csv': 'text/csv',
};

/** Read a Netlify-style `_headers` file: [{ path, headers }] (exact paths and "/*"). */
async function readHeaders(root) {
  const rules = [];
  try {
    for (const line of (await readFile(join(root, '_headers'), 'utf8')).split(/\r?\n/)) {
      if (/^\//.test(line)) rules.push({ path: line.trim(), headers: {} });
      else if (line.trim() && rules.length) {
        const i = line.indexOf(':');
        rules[rules.length - 1].headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
      }
    }
  } catch { /* no _headers file */ }
  return rules;
}

export function serve(root, port = Number(process.env.PORT) || 5173) {
  const server = http.createServer(async (req, res) => {
    const reqPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const extra = Object.assign({}, ...(await readHeaders(root))
      .filter((r) => r.path === '/*' || r.path === reqPath)
      .map((r) => r.headers));
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    try {
      if ((await stat(file)).isDirectory()) throw new Error('dir');
      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': (types[extname(file)] || 'application/octet-stream') + '; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        ...extra,
      });
      res.end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  return new Promise((resolve) => server.listen(port, () => {
    console.log(`MisiKu berjalan di http://localhost:${port}`);
    resolve(server);
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  serve(join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist'));
}
