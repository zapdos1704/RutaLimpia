/* Dónde se coloca la etiqueta de un camión que quedó fuera del mapa visible. */

const MARGIN = 54;   // aire entre la etiqueta y el borde libre
const GAP = 8;       // lo mínimo cuando los paneles dejan poco hueco

/** Parte del mapa que dejan libre los paneles abiertos. Las cajas van en px del mapa. */
export function freeArea(W, H, boxes) {
  const area = { left: 0, top: 0, right: W, bottom: H };
  for (const b of boxes) {
    const right = b.left + b.width;
    if (b.width >= W * 0.6) area.bottom = Math.min(area.bottom, b.top);      // hoja de abajo, en el celular
    else if (b.left + b.width / 2 < W / 2) area.left = Math.max(area.left, right);
    else area.right = Math.min(area.right, b.left);
  }
  return area;
}

const clamp = (value, from, to, half) => {
  const size = to - from;
  const margin = Math.min(size / 2, Math.max(half + GAP, Math.min(size / 3, half + MARGIN)));
  return Math.max(from + margin, Math.min(to - margin, value));
};

/** Centro de la etiqueta: lo más cerca posible del camión sin salirse del área libre. */
export function pinPosition(point, area, halfWidth, halfHeight) {
  return {
    x: clamp(point.x, area.left, area.right, halfWidth),
    y: clamp(point.y, area.top, area.bottom, halfHeight),
  };
}
