/* Piezas de Vite para el panel (ver vite.panel.config.mjs). */
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as lucide from 'lucide';
import { shellBottom, shellTop } from '../panel/src/shell-markup.js';

const PANEL = fileURLToPath(new URL('../panel/', import.meta.url));
const pascal = name => name.split('-').map(p => p[0].toUpperCase() + p.slice(1)).join('');

/** Nombres de íconos que aparecen entre comillas en el código del panel. Así el paquete lleva esos y no los 1,700. */
export function usedIcons(dir = PANEL) {
  const found = new Set();
  const visit = folder => {
    for (const e of readdirSync(folder, { withFileTypes: true })) {
      if (e.isDirectory()) { if (e.name !== 'public') visit(folder + e.name + '/'); continue; }
      if (!/\.(html|js|vue)$/.test(e.name)) continue;
      for (const [, name] of readFileSync(folder + e.name, 'utf8').matchAll(/['"`]([a-z][a-z0-9]*(?:-[a-z0-9]+)*)['"`]/g)) {
        if (Array.isArray(lucide[pascal(name)])) found.add(name);
      }
    }
  };
  visit(dir);
  return [...found].sort();
}

/** `virtual:panel-icons`: solo los íconos que usa el panel. */
export function lucideIcons() {
  const id = 'virtual:panel-icons';
  return {
    name: 'panel-icons',
    resolveId: source => (source === id ? '\0' + id : null),
    load(source) {
      if (source !== '\0' + id) return null;
      const names = [...new Set(usedIcons().map(pascal))];
      return `import { ${names.join(', ')} } from 'lucide';\nexport const icons = { ${names.join(', ')} };`;
    },
  };
}

const attrs = o => Object.entries(o).map(([k, v]) => ` ${k}="${v}"`).join('');
function svg(name) {
  const node = lucide[pascal(name)];
  if (!node) return null;
  const [tag, base, children] = node;
  return `<${tag}${attrs({ ...base, 'data-lucide': name, 'aria-hidden': 'true', class: `lucide lucide-${name}` })}>${children.map(([t, a]) => `<${t}${attrs(a)}/>`).join('')}</${tag}>`;
}

/* Al acercar el cursor o el dedo a una sección, el navegador ya va pidiendo esa página. */
const PREFETCH = `<script type="speculationrules">{"prefetch":[{"where":{"selector_matches":".topbar a, .bottom-nav a, .more-grid a"},"eagerness":"moderate"}]}</script>`;

/** La barra superior, el menú del celular y los íconos van escritos en el HTML: se ven desde el primer
    cuadro, sin esperar al JavaScript, y no parpadean al cambiar de sección. */
export function staticShell() {
  return {
    name: 'panel-shell',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const page = html.match(/<body[^>]*\bdata-page="([\w-]+)"/)?.[1];
        if (page) html = html.replace('<div class="app">', `<div class="app">\n${shellTop(page)}`).replace('</body>', `${shellBottom(page)}\n${PREFETCH}\n</body>`);
        return html.replace(/<i data-lucide="([\w-]+)"><\/i>/g, (tag, name) => svg(name) || tag);
      },
    },
  };
}

const CSP = "connect-src 'self' https://*.maptiler.com https://*.openstreetmap.org blob: data:; form-action 'none'; object-src 'none'; base-uri 'none'";

/** Convierte las pantallas del panel en la demostración: cliente ficticio y preferencias solo de la pestaña. */
export function demoCopy() {
  const prefs = code => code.replace(/\b(localStorage|sessionStorage)\.(getItem|setItem|removeItem)\(/g, 'window.demoPreferences.$2(');
  return {
    name: 'panel-demo',
    enforce: 'pre',
    resolveId(source, importer) {
      return /(^|\/)panel-client\.js$/.test(source) && importer ? PANEL.replaceAll('\\', '/') + 'demo/client.js' : null;
    },
    transform(code, id) {
      return id.replaceAll('\\', '/').includes('/panel/src/') && /\.(js|vue)(\?|$)/.test(id) ? { code: prefs(code).replaceAll("'acceso.html'", "'../acceso.html'"), map: null } : null;
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { server } = {}) {
        const policy = server ? CSP.replace("'self'", "'self' ws:") : CSP;
        return prefs(html)
          .replace('<title>', '<title>Demo · ')
          .replaceAll('acceso.html', '../acceso.html')
          .replace(/<head>/, `<head>
  <meta http-equiv="Content-Security-Policy" content="${policy}">
  <meta name="robots" content="noindex">
  <script>${readFileSync(PANEL + 'demo/preferences.js', 'utf8').trim()}</script>`);
      },
    },
  };
}

/** Al desarrollar, entrega la llave pública (anon) del Supabase local; nunca se escribe en el repositorio. */
export function localKey() {
  const run = promisify(execFile);
  return {
    name: 'panel-local-key',
    configureServer(server) {
      server.middlewares.use('/panel-local.json', async (request, response) => {
        response.setHeader('Content-Type', 'application/json');
        response.setHeader('Cache-Control', 'no-store');
        try {
          const anonKey = process.env.LOCAL_SUPABASE_ANON_KEY || (await run('docker',
            ['exec', 'supabase_studio_rutalimpia', 'printenv', 'SUPABASE_ANON_KEY'], { timeout: 5000, windowsHide: true })).stdout.trim();
          response.end(JSON.stringify({ anonKey }));
        } catch {
          response.statusCode = 503;
          response.end(JSON.stringify({ error: 'Inicia Supabase local para abrir el panel.' }));
        }
      });
    },
  };
}
