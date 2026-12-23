import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  businessBounds, businessCsv, businessFeatures, businessGroups, businessListHtml, businessPopupHtml, businessRows,
  createBusinessLayer, csvCell, fileSlug, filterBusinesses,
} from '../panel/src/business-places.js';

const TALLER = { id: 'a', name: 'Taller Ávila', business_type: 'Refacciones', legal_name: null,
  business_address: 'Av. Juárez 10, Sahuayo', business_lat: 20.06, business_lng: -102.72, route_id: 'r1', route_name: 'Centro', created_at: '2026-12-06T18:00:00Z' };
const ABARROTES = { id: 'b', name: 'abarrotes Lupita', business_type: 'Abarrotes', legal_name: 'Lupita SA de CV',
  business_address: 'Calle Hidalgo 4', business_lat: 20.05, business_lng: -102.74, route_id: null, created_at: '2026-12-07T10:00:00Z' };
const SIN_PUNTO = { id: 'c', name: 'Sin punto', business_type: 'Otro', business_lat: null, business_lng: null, route_id: 'r1' };

test('businessGroups: separa los que atiende una ruta de los que no, ordenados por nombre sin importar mayúsculas', () => {
  const { onRoute, noRoute } = businessGroups([TALLER, ABARROTES, SIN_PUNTO]);
  assert.deepEqual(onRoute.map(b => b.id), ['c', 'a']);
  assert.deepEqual(noRoute.map(b => b.id), ['b']);
  assert.deepEqual(businessGroups(null), { onRoute: [], noRoute: [] });
});

test('filterBusinesses: busca sin acentos en nombre, giro, razón social, dirección y ruta', () => {
  const list = [TALLER, ABARROTES];
  assert.deepEqual(filterBusinesses(list, 'avila').map(b => b.id), ['a']);
  assert.deepEqual(filterBusinesses(list, 'REFACC').map(b => b.id), ['a']);
  assert.deepEqual(filterBusinesses(list, 'sa de cv').map(b => b.id), ['b']);
  assert.deepEqual(filterBusinesses(list, 'hidalgo').map(b => b.id), ['b']);
  assert.deepEqual(filterBusinesses(list, 'centro').map(b => b.id), ['a']);
  assert.equal(filterBusinesses(list, '   ').length, 2);
  assert.equal(filterBusinesses(list, 'zapatería').length, 0);
});

test('businessFeatures y businessBounds: solo negocios con ubicación', () => {
  const fc = businessFeatures([TALLER, ABARROTES, SIN_PUNTO]);
  assert.equal(fc.features.length, 2);
  assert.deepEqual(fc.features[0].geometry.coordinates, [-102.72, 20.06]);
  assert.deepEqual(fc.features.map(f => f.properties), [{ id: 'a', served: true }, { id: 'b', served: false }]);
  assert.deepEqual(businessBounds([TALLER, ABARROTES, SIN_PUNTO]), [[-102.74, 20.05], [-102.72, 20.06]]);
  assert.equal(businessBounds([SIN_PUNTO]), null);
});

test('businessPopupHtml: escapa el texto que escribió el ciudadano', () => {
  const html = businessPopupHtml({ ...ABARROTES, name: '<img src=x onerror=alert(1)>', business_address: '"><script>x</script>' });
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('Ninguna ruta lo atiende'));
  assert.ok(businessPopupHtml(TALLER).includes('Ruta: Centro'));
});

/* Mapa falso: registra lo que la capa le pide. */
function fakeMap({ styleReady = true } = {}) {
  const calls = [];
  const sources = new Map();
  const handlers = {};
  return {
    calls, handlers,
    getSource: id => sources.get(id),
    addSource(id) {
      if (!styleReady) throw new Error('Style is not done loading');
      const src = { data: null, setData(d) { this.data = d; } };
      sources.set(id, src);
    },
    addLayer: layer => calls.push(['addLayer', layer.id]),
    on: (ev, layer, fn) => { handlers[`${ev}:${layer}`] = fn; },
    once: (ev, fn) => { calls.push(['once', ev]); handlers[`once:${ev}`] = fn; },
    getZoom: () => 13,
    flyTo: o => calls.push(['flyTo', o.center, o.zoom]),
    fitBounds: box => calls.push(['fitBounds', box]),
    getCanvas: () => ({ style: {} }),
    ready() { styleReady = true; },
  };
}
class FakePopup {
  static opened = [];
  setLngLat(p) { this.at = p; return this; }
  setHTML(h) { this.html = h; return this; }
  addTo() { FakePopup.opened.push(this); return this; }
  remove() { this.removed = true; }
}

test('createBusinessLayer: muestra todos y encuadra; con un id se acerca y abre su ventana; ocultar vacía la capa', () => {
  const map = fakeMap();
  const layer = createBusinessLayer(map, { Popup: FakePopup });
  assert.equal(layer.shown, false);
  layer.show([TALLER, ABARROTES, SIN_PUNTO]);
  assert.equal(layer.shown, true);
  assert.equal(map.getSource('rl-businesses').data.features.length, 2);
  assert.deepEqual(map.calls.find(c => c[0] === 'fitBounds')[1], [[-102.74, 20.05], [-102.72, 20.06]]);

  layer.show([TALLER, ABARROTES], 'b');
  assert.deepEqual(map.calls.find(c => c[0] === 'flyTo').slice(1), [[-102.74, 20.05], 16]);
  const popup = FakePopup.opened.at(-1);
  assert.deepEqual(popup.at, [-102.74, 20.05]);
  assert.ok(popup.html.includes('abarrotes Lupita'));
  assert.equal(map.calls.filter(c => c[0] === 'addLayer').length, 1, 'la capa se crea una sola vez');

  layer.hide();
  assert.equal(layer.shown, false);
  assert.ok(popup.removed);
  assert.equal(map.getSource('rl-businesses').data.features.length, 0);
});

test('createBusinessLayer: si el mapa no terminó de cargar, espera y vuelve a intentar', () => {
  const map = fakeMap({ styleReady: false });
  const layer = createBusinessLayer(map, { Popup: FakePopup });
  layer.show([TALLER]);
  assert.equal(layer.shown, false);
  assert.deepEqual(map.calls.at(-1), ['once', 'idle']);
  map.ready();
  map.handlers['once:idle']();
  assert.equal(layer.shown, true);
  assert.equal(map.getSource('rl-businesses').data.features.length, 1);
});

test('el panel pide solo las columnas que la base deja leer y nunca la dirección cifrada', () => {
  const db = readFileSync(new URL('../panel/src/db.js', import.meta.url), 'utf8');
  const cols = db.match(/const BUSINESS_COLUMNS = '([^']+)'/)[1].split(',').map(s => s.trim());
  const granted = ['id', 'kind', 'name', 'legal_name', 'business_type', 'business_address', 'business_lat', 'business_lng', 'route_id', 'created_at'];
  assert.ok(cols.every(c => granted.includes(c)), `columna no permitida en ${cols}`);
  assert.ok(!db.includes('address_encrypted'));
});

test('la pestaña Negocios es solo para el administrador y no aparece en la demostración', () => {
  const src = readFileSync(new URL('../panel/src/municipal-catalog.js', import.meta.url), 'utf8');
  assert.match(src, /const seesBusinesses = admin && !preview/);
  assert.match(src, /\$\{seesBusinesses \? '<button class="mc-tab" data-tab="businesses"/);
});

test('businessRows: todos por nombre, numerados desde 1, con ruta o «Sin ruta»', () => {
  const rows = businessRows([TALLER, ABARROTES]);
  assert.deepEqual(rows.map(r => [r.n, r.name, r.route]), [[1, 'abarrotes Lupita', 'Sin ruta'], [2, 'Taller Ávila', 'Centro']]);
  assert.equal(rows[1].lat, '20.060000');
  assert.equal(businessRows([{ ...TALLER, route_name: '' }])[0].route, 'Asignada');
  assert.deepEqual(businessRows(null), []);
});

test('csvCell: comillas escapadas y sin fórmulas de Excel en lo que escribe el ciudadano', () => {
  assert.equal(csvCell('Taller "El Güero"'), '"Taller ""El Güero"""');
  assert.equal(csvCell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(csvCell('+52 353'), '"\'+52 353"');
  assert.equal(csvCell('-1+1'), '"\'-1+1"');
  assert.equal(csvCell('-102.725000'), '"-102.725000"', 'una longitud negativa sigue siendo número');
  assert.equal(csvCell('@SUM(A1)'), '"\'@SUM(A1)"');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell(7), '"7"');
});

test('businessCsv: BOM, encabezado y una fila numerada por negocio', () => {
  const csv = businessCsv([TALLER, ABARROTES]);
  assert.ok(csv.startsWith('\uFEFF"No.","Nombre","Giro","Razón social","Dirección","Ruta"'));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[1].startsWith('"1","abarrotes Lupita","Abarrotes","Lupita SA de CV","Calle Hidalgo 4","Sin ruta"'));
  assert.ok(lines[2].startsWith('"2","Taller Ávila","Refacciones","","Av. Juárez 10, Sahuayo","Centro"'));
});

test('fileSlug: nombre de archivo sin acentos ni espacios', () => {
  assert.equal(fileSlug('San José de Gracia'), 'san-jose-de-gracia');
  assert.equal(fileSlug(''), 'municipio');
  assert.equal(fileSlug('***'), 'municipio');
});

test('businessListHtml: tabla numerada con el texto escapado', () => {
  const html = businessListHtml([TALLER, { ...ABARROTES, name: '<script>alert(1)</script>' }], { city: 'Sahuayo', generatedAt: new Date('2026-12-11T20:00:00Z') });
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('Negocios registrados · Sahuayo'));
  assert.ok(html.includes('2 negocios'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.match(html, /<td class="n">1<\/td><td><b>&lt;script&gt;/);
  assert.match(html, /<td class="n">2<\/td><td><b>Taller Ávila/);
  assert.ok(businessListHtml([], {}).includes('Sin negocios registrados'));
});
