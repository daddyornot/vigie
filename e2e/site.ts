/** La version construite de Vigie, telle qu'en ligne, devant la démonstration. Le mode installé n'existe pas en développement. */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';

const site = join(import.meta.dirname, '../web/dist/web/browser');
const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};
const policy = /Content-Security-Policy: (.+)/.exec(readFileSync(join(site, '_headers'), 'utf8'))?.[1] ?? '';

createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    void fetch(`http://127.0.0.1:8788${url.pathname}${url.search}`, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }).then(
      async (r) => {
        response.writeHead(r.status, { 'Content-Type': 'application/json' }).end(await r.text());
      },
    );
    return;
  }
  const file = join(site, url.pathname);
  const page = url.pathname === '/' || !existsSync(file);
  let body: Buffer | string = readFileSync(page ? join(site, 'index.html') : file);
  // Un cookie simule une mise en ligne, pour un seul navigateur à la fois.
  const version = /version=(\w+)/.exec(request.headers.cookie ?? '')?.[1];
  if (url.pathname === '/sw.js' && version) body = body.toString().replace(/VERSION = '\w+'/, `VERSION = '${version}'`);
  if (page && version) body = body.toString().replace(/(main-\w+\.js)/, `$1?${version}`);
  response
    .writeHead(200, { 'Content-Type': TYPES[page ? '.html' : extname(file)] ?? 'text/plain', 'Content-Security-Policy': policy })
    .end(body);
}).listen(4300);
