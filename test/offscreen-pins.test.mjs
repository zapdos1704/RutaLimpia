import test from 'node:test';
import assert from 'node:assert/strict';
import { freeArea, pinPosition } from '../panel/src/offscreen-pins.js';

const HW = 45, HH = 12;
const list = { left: 16, top: 16, width: 316, height: 700 };
const detail = { left: 904, top: 76, width: 360, height: 520 };

test('la etiqueta no queda debajo de la lista ni del detalle del camión', () => {
  const area = freeArea(1280, 740, [list, detail]);
  assert.deepEqual(area, { left: 332, top: 0, right: 904, bottom: 740 });
  for (const point of [{ x: 5000, y: 5000 }, { x: -5000, y: -5000 }, { x: 5000, y: 300 }]) {
    const { x, y } = pinPosition(point, area, HW, HH);
    assert.ok(x - HW >= 332 && x + HW <= 904, `x=${x}`);
    assert.ok(y - HH >= 0 && y + HH <= 740, `y=${y}`);
  }
});

test('sin paneles se conserva la separación de siempre', () => {
  assert.deepEqual(pinPosition({ x: 9999, y: 300 }, freeArea(1280, 740, []), HW, HH), { x: 1280 - HW - 54, y: 300 });
});

test('en el celular el panel es una hoja inferior y la etiqueta queda arriba', () => {
  const area = freeArea(375, 600, [{ left: 0, top: 180, width: 375, height: 420 }]);
  const { y } = pinPosition({ x: 100, y: 5000 }, area, HW, HH);
  assert.ok(y + HH <= 180, `y=${y}`);
});

test('con poco hueco entre paneles la etiqueta sigue entera', () => {
  const area = freeArea(768, 900, [{ left: 16, top: 16, width: 288, height: 800 }, { left: 422, top: 76, width: 330, height: 500 }]);
  const { x } = pinPosition({ x: 5000, y: 100 }, area, HW, HH);
  assert.ok(x - HW >= area.left && x + HW <= area.right, `x=${x}`);
});
