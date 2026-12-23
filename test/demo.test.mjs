import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createDemoClient } from '../panel/demo/client.js';
import { demoCopy, staticShell } from '../tools/vite-panel.mjs';

const panel = new URL('../panel/', import.meta.url);
const read = path => readFileSync(new URL(path, panel), 'utf8');
const demo = demoCopy(), shell = staticShell();
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}};

test('Cada página de la demo lleva su política de seguridad, el menú y ninguna referencia a Supabase', () => {
  const pages = readdirSync(panel).filter(n => /^page-\d+\.html$/.test(n));
  assert.equal(pages.length, 7);
  for (const page of pages) {
    const html = shell.transformIndexHtml.handler(demo.transformIndexHtml.handler(read(page)));
    assert.match(html, /Content-Security-Policy" content="connect-src 'self' https:\/\/\*\.maptiler/, page);
    assert.match(html, /<title>Demo · /, page);
    assert.match(html, /class="topbar/, page);
    assert.doesNotMatch(html, /supabase/i, page);
    /* El único que toca sessionStorage es el propio script de preferencias de la demo. */
    assert.doesNotMatch(html.replace(read('demo/preferences.js').trim(), ''), /(?:local|session)Storage\.(?:get|set|remove)Item\(/, page);
  }
});

test('La demo cambia el cliente de Supabase por el ficticio', () => {
  assert.match(demo.resolveId('./panel-client.js', 'db.js'), /panel\/demo\/client\.js$/);
  assert.equal(demo.resolveId('./db.js', 'x.js'), null);
  assert.doesNotMatch(read('demo/client.js'), /createClient\(|fetch\(|supabase\.co/);
});

test('El menú de la demo usa la hoja de demostración', () => {
  const nav = read('demo/nav.js');
  assert.doesNotMatch(nav, /Demo · Menú/);
  assert.match(nav, /id="sheet-demo"/);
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
