import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildDemo } from '../tools/build-demo.mjs';

const temp = await mkdtemp(join(tmpdir(),'rutalimpia-demo-'));
test.after(()=>rm(temp,{recursive:true,force:true}));
const root=pathToFileURL(temp+'/');
await buildDemo(root);
const file=name=>new URL('demo/'+name,root);
const {createDemoClient}=await import(file('panel-client.js'));
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}};

test('Las seis páginas y el catálogo usan la copia de prueba sin Supabase',async()=>{
  for (const page of ['catalogo',...[1,4,5,6,8,9].map(n=>'page-'+n)]) {
    const html=await readFile(file(page+'.html'),'utf8');
    assert.match(html,/Content-Security-Policy/);
    assert.match(html,/demo-nav.js\?v=/);
    assert.doesNotMatch(html,/supabase\.co|@supabase\//);
  }
  assert.doesNotMatch(await readFile(file('panel-client.js'),'utf8'),/createClient\(|fetch\(|supabase\.co/);
});

test('Las pantallas comparten cambios y las pestañas independientes conservan su propia copia',async()=>{
  const storage=store(), a=createDemoClient(storage);
  await a.from('campaigns').insert({name:'Prueba'});
  const b=createDemoClient(storage);
  assert.equal((await b.from('campaigns').eq('name','Prueba')).count,1);
  assert.equal((await createDemoClient(store()).from('campaigns').eq('name','Prueba')).count,0);
  await b.from('campaigns').delete().eq('name','Prueba');
  assert.equal((await a.from('campaigns').eq('name','Prueba')).count,0);
});

test('La geocerca se refleja en el mapa y el historial permite restaurar',async()=>{
  const db=createDemoClient(store()), zone={type:'Polygon',coordinates:[[[0,0],[1,0],[0,1],[0,0]]]};
  await db.from('routes').update({zone_geometry:zone}).eq('id','r0');
  assert.deepEqual((await db.from('routes_geojson').eq('id','r0').single()).data.zone_geojson,zone);
  assert.equal((await db.rpc('delete_municipal_route',{p_id:'r0'})).data,'archivada');
  await db.from('routes').update({is_active:true}).eq('id','r0');
  assert.equal((await db.from('municipal_route_plans').eq('id','r0').single()).data.is_active,true);
  assert.equal((await db.rpc('delete_municipal_route',{p_id:'r1'})).data,'eliminada');
  assert.equal((await db.from('routes').eq('id','r1')).count,0);
});

test('Una operación externa no disponible devuelve un error explícito',async()=>{
  assert.ok((await createDemoClient(store()).rpc('review_ai_candidate',{})).error);
});

test('Cada página de la demo carga la navegación local sin el cliente de Supabase', async () => {
  const pages = (await readdir(new URL('demo/', root))).filter(name => /^page-\d+\.html$/.test(name));
  assert.ok(pages.length > 0);
  for (const page of pages) {
    const html = await readFile(file(page), 'utf8');
    assert.match(html, /<script\b[^>]*\bsrc=["']demo-nav\.js(?:\?v=[a-f0-9]+)?["'][^>]*>/i, page);
    assert.doesNotMatch(html, /(?:src|href)=["'][^"']*(?:@supabase\/|supabase-js|supabase\.co)/i, page);
  }
});

test('El menú de la demo usa la hoja de demostración', async () => {
  const nav = await readFile(new URL('../tools/demo-nav.js', import.meta.url), 'utf8');
  assert.doesNotMatch(nav, /Demo · Menú/);
  assert.match(nav, /id="sheet-demo"/);
});

test('La demo incluye la página de rutas y horarios', async () => {
  assert.ok((await stat(file('page-10.html'))).isFile());
});
