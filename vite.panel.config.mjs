/* Panel municipal. Dos compilaciones con las mismas pantallas:
     vite --config vite.panel.config.mjs                 → panel real (.panel-build)
     vite --config vite.panel.config.mjs --mode demo     → demostración con datos ficticios (.demo-build)
   En la demostración panel-client.js se cambia por panel/demo/client.js: Supabase nunca entra en el paquete. */
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { demoCopy, localKey, lucideIcons, staticShell } from './tools/vite-panel.mjs';

const at = path => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  const pages = readdirSync(at('panel')).filter(n => /^page-\d+\.html$/.test(n) || (!demo && n === 'acceso.html'));
  return {
    root: at('panel'),
    base: './',
    cacheDir: at(demo ? 'node_modules/.vite-demo' : 'node_modules/.vite-panel'),
    define: { __DEMO__: JSON.stringify(demo) },
    plugins: [staticShell(), lucideIcons(), vue(), ...(demo ? [demoCopy()] : [localKey()])],
    server: { host: '127.0.0.1', port: Number(process.env.PORT) || (demo ? 4181 : 3000), strictPort: true },
    build: {
      outDir: at(demo ? '.demo-build' : '.panel-build'),
      emptyOutDir: true,
      assetsDir: 'panel-assets',
      target: 'es2022',
      /* El CSP de la demostración no deja usar fetch() hacia el propio sitio, que es lo que hace este relleno. */
      modulePreload: { polyfill: false },
      chunkSizeWarningLimit: 900,
      rolldownOptions: { input: pages.map(n => at('panel/' + n)) },
    },
  };
});
