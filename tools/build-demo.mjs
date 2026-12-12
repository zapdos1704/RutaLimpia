import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const read = name => readFile(new URL(name,root),'utf8');
const policy = "connect-src https://*.maptiler.com https://*.openstreetmap.org blob: data:; form-action 'none'; object-src 'none'; base-uri 'none'";
const head = `<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="robots" content="noindex">
<script src="demo-nav.js"></script>`;

// La copia usa las mismas pantallas, pero nunca incluye el cliente de Supabase.
export async function buildDemo(site=root) {
  const dest=new URL('demo/',site);
  await mkdir(dest,{recursive:true});
  const files=new Map();
  for (const name of await readdir(root)) {
    if (!/^(page-\d+\.html|[\w-]+\.(css|js))$/.test(name) || name==='panel-client.js') continue;
    let source=await read(name);
    source=source.replace(/\b(localStorage|sessionStorage)\.(getItem|setItem|removeItem)\(/g,
      "window.demoPreferences.$2(");
    if (name==='shared.js') source=source.replace('RUTA<span>LIMPIA</span>', 'DEMO · RUTA<span>LIMPIA</span>');
    if (name.endsWith('.html')) source=source
      .replace(/<link[^>]+(?:supabase|@supabase)[^>]*>/gi,'')
      .replace('<title>','<title>Demo · ')
      .replaceAll('acceso.html','../acceso.html')
      .replaceAll('127.0.0.1:3000/page-', '127.0.0.1:3000/demo/page-');
    files.set(name,source);
  }
  files.set('panel-client.js',await read('tools/demo-client.js'));
  files.set('demo-nav.js',await read('tools/demo-nav.js'));
  files.set('catalogo.html',await read('tools/catalogo.html'));
  files.set('catalogo.js',await read('tools/demo.js'));
  files.set('index.html','<!doctype html><html lang="es"><head><meta http-equiv="refresh" content="0;url=page-4.html"><title>Demo municipal</title></head><body><a href="page-4.html">Abrir panel</a></body></html>');
  const version=createHash('sha256').update([...files.values()].join('\n')).digest('hex').slice(0,12);
  /* El armazón nuevo muestra el logo; sin copiarlo la demo enseñaba una imagen rota. */
  await writeFile(new URL('rutalimpia-logo.png',dest),await readFile(new URL('rutalimpia-logo.png',root)));
  for (let [name,source] of files) {
    if (name.endsWith('.html')) source=source.replace(/<head[^>]*>/i,tag=>tag+head);
    source=source.replace(/(["'](?:\.\/)?[\w-]+\.(?:js|css))(?:\?v=[a-f0-9]+)?(["'])/g,'$1?v='+version+'$2');
    await writeFile(new URL(name,dest),source);
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) await buildDemo();
