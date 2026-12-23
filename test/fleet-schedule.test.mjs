import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateFleet } from '../panel/src/fleet-schedule.js';

const base = {
  routes: [{ id: 'r', name: 'Centro', distance_km: 12, ai_minutes: 40 }],
  trucks: [{ id: 'a', name: 'A', kmPerL: 4 }, { id: 'b', name: 'B', kmPerL: 3 }],
  start: '2026-12-02', days: 2, shifts: ['dia','noche'], hours: 8, price: 25,
  speed: 12, extraKm: 2, extraMinutes: 10, daily: true,
};
test('rota vehículos y calcula traslados, tiempo y combustible por camión', () => {
  const { assignments, pending } = simulateFleet(base);
  assert.deepEqual(assignments.map(a => a.truck), ['A','B']);
  assert.deepEqual(pending, []);
  assert.equal(assignments[0].minutes,60);
  assert.equal(assignments[0].cost,87.5);
  assert.equal(assignments[1].liters,14/3);
});
test('reparte en dos jornadas nocturnas sin exceder la capacidad o repetir una tarea', () => {
  const routes = ['X','Y','Z'].map(id => ({ id,name:id,distance_km:36 }));
  const result = simulateFleet({ ...base, routes, trucks:base.trucks.slice(0,1), shifts:['noche'],
    hours:4, extraKm:0, extraMinutes:0, daily:false });
  assert.equal(result.assignments.length,2);
  assert.equal(result.assignments[0].end,1500);
  assert.equal(result.pending.length,1);
  assert.equal(result.assignments[1].date,'2026-12-03');
});
test('explica rutas inviables y rechaza un rendimiento desconocido', () => {
  const result = simulateFleet({ ...base, routes:[{ id:'r',name:'Sin trazo',distance_km:null }] });
  assert.equal(result.assignments.length,0);
  assert.match(result.pending[0].reason,/trazo/);
  assert.throws(() => simulateFleet({ ...base,trucks:[{ kmPerL:0 }] }),/rendimiento/);
});
test('conserva la duración de IA aunque falten el rendimiento y el precio', () => {
  const input = { ...base, price:null, speed:null, extraKm:0, trucks:[{id:'a',name:'A',kmPerL:null}] };
  const { assignments } = simulateFleet(input);
  assert.equal(assignments[0].minutes,50);
  assert.equal(assignments[0].cost,null);
  assert.equal(assignments[0].liters,null);
  assert.match(simulateFleet({ ...input,routes:[{id:'r',name:'Centro',distance_km:6}] }).pending[0].reason,/velocidad/);
});

test('rota tres camiones antes de repetir y distribuye rutas aunque quepan en un día', () => {
  const trucks = [...base.trucks,{id:'c',name:'C',kmPerL:2}];
  const rotation = simulateFleet({...base,trucks,days:3}).assignments;
  assert.deepEqual(rotation.map(a => a.truck),['A','B','C']);
  const routes = ['Uno','Dos'].map(id => ({id,name:id,distance_km:2}));
  const distributed = simulateFleet({...base,routes,daily:false}).assignments;
  assert.deepEqual(distributed.map(a=>a.date),['2026-12-02','2026-12-03']);
});
