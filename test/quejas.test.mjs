import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryKey, filterReports, nearestRoute, zonePolygon } from '../panel/src/quejas/zonas.js';

const centro = { id: 'c', name: 'Centro', geometry: { type: 'LineString', coordinates: [[-102.72, 19.99], [-102.71, 19.99], [-102.71, 20]] } };
const lejos = { id: 'l', name: 'Lejos', geometry: { type: 'LineString', coordinates: [[-102.6, 20.1], [-102.59, 20.1]] } };

test('la queja va a la ruta más cercana, a 600 m o menos', () => {
  assert.equal(nearestRoute({ lng: -102.715, lat: 19.991 }, [lejos, centro]).route.id, 'c');
  assert.equal(nearestRoute({ lng: -102.65, lat: 20.05 }, [lejos, centro]).route, null);
  assert.equal(nearestRoute({ lng: null, lat: null }, [centro]).route, null);
});

test('la zona es un polígono cerrado; un trazo recto no tiene zona', () => {
  const ring = zonePolygon(centro);
  assert.deepEqual(ring[0], ring.at(-1));
  assert.equal(zonePolygon(lejos), null);
});

test('los filtros se combinan y la búsqueda ignora acentos', () => {
  const rows = [
    { id: 'aaaaaa-1', status: 'pending', category: 'camion_no_paso', description: 'No pasó', _route: centro },
    { id: 'bbbbbb-2', status: 'resolved', category: 'inventada', description: 'Ruido', _route: null },
  ];
  assert.equal(categoryKey(rows[1]), 'otra');
  assert.deepEqual(filterReports(rows, { status: 'pending' }).map(r => r.id), ['aaaaaa-1']);
  assert.deepEqual(filterReports(rows, { route: 'none' }).map(r => r.id), ['bbbbbb-2']);
  assert.deepEqual(filterReports(rows, { query: 'PASO' }).map(r => r.id), ['aaaaaa-1']);
  assert.equal(filterReports(rows, { status: 'resolved', route: 'c' }).length, 0);
});
