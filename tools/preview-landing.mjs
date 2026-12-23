/* Sirve .site-build tal como se publica. Antes hay que ejecutar `npm run build`. */
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../.site-build/', import.meta.url));
const run = promisify(execFile);
let localAnonKey = process.env.LOCAL_SUPABASE_ANON_KEY;
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.json': 'application/json' };
http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/panel-local.json') {
      if (!localAnonKey) {
        try {
          const { stdout } = await run('docker', ['exec', 'supabase_studio_rutalimpia', 'printenv', 'SUPABASE_ANON_KEY'],
            { timeout: 5000, windowsHide: true });
          localAnonKey = stdout.trim();
        } catch {
          response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          response.end(JSON.stringify({ error: 'Inicia Supabase local para abrir el panel.' }));
          return;
        }
      }
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ anonKey: localAnonKey }));
      return;
    }
    const name = decodeURIComponent(url.pathname === '/' ? '/index.html' : ['/demo','/demo/'].includes(url.pathname) ? '/demo/index.html' : url.pathname);
    const file = path.resolve(root, '.' + name);
    if (!file.startsWith(root) || name.split('/').some(part => part.startsWith('.')) || !/\.(html|js|css|svg|png|jpe?g|webp|woff2?|mp4|webm|json)$/.test(file)) { response.writeHead(404).end(); return; }
    if (!(await stat(file)).isFile()) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    response.end(await readFile(file));
  } catch { response.writeHead(404).end('No encontrado'); }
}).listen(Number(process.argv.find(a => /^\d+$/.test(a)) || process.env.PORT) || (process.argv.includes('--panel') ? 3000 : 4173), '127.0.0.1', function () { console.log(`RutaLimpia: http://127.0.0.1:${this.address().port}`); });
