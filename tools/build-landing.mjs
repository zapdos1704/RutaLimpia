/* Junta las tres compilaciones de Vite en .site-build, que es lo que se publica:
     .landing-build       → la portada (index.html)
     .panel-build         → el panel (page-*.html, acceso.html, panel-assets/)
     .demo-build          → la demostración (demo/) */
import { copyFile, cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const at = path => new URL(path, root);
const site = at('.site-build/');

// Se limpia antes de copiar: si no, se acumulan los archivos con hash de compilaciones anteriores.
await rm(at('landing-assets/'), { recursive: true, force: true });
await cp(at('.landing-build/landing-assets/'), at('landing-assets/'), { recursive: true });
await copyFile(at('.landing-build/index.html'), at('index.html'));

await rm(site, { recursive: true, force: true });
await mkdir(site, { recursive: true });
for (const entry of await readdir(root, { withFileTypes: true })) {
  if (entry.isFile() && /\.(html|png|jpe?g|svg|webp|ico)$/.test(entry.name)) await copyFile(at(entry.name), new URL(entry.name, site));
}
await cp(at('landing-assets/'), new URL('landing-assets/', site), { recursive: true });
await cp(at('Proyect/'), new URL('Proyect/', site), { recursive: true });
await cp(at('.panel-build/'), site, { recursive: true });
await cp(at('.demo-build/'), new URL('demo/', site), { recursive: true });

/* Direcciones anteriores de la demostración: siguen abriendo. */
const forward = (path, to) => writeFile(new URL(path, site),
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${to}"><title>RutaLimpia · Demostración</title></head><body><a href="${to}">Abrir la demostración</a></body></html>\n`);
await mkdir(new URL('tools/', site), { recursive: true });
await forward('demo/index.html', 'page-4.html');
await forward('demo/catalogo.html', 'page-10.html');
await forward('tools/demo.html', '../demo/page-10.html');
console.log(`Sitio listo: ${fileURLToPath(site)}`);
