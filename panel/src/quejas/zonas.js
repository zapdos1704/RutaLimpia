/* Quejas · cuentas puras (sin mapa ni pantalla): a qué ruta pertenece cada queja y la zona de cada ruta. */
import { distanceToSegmentM } from '../geo.js';

const MATCH_RADIUS_M = 600;

export const CATEGORIES = {
  camion_no_paso:   { color: '#f59e0b', label: 'Camión no pasó', icon: 'truck' },
  basura_acumulada: { color: '#ef4444', label: 'Basura acumulada', icon: 'trash-2' },
  queja_servicio:   { color: '#3b82f6', label: 'Queja de servicio', icon: 'clipboard-list' },
  otra:             { color: '#a855f7', label: 'Otra', icon: 'circle-help' },
};
export const categoryKey = report => (CATEGORIES[report?.category] ? report.category : 'otra');

export function lineCoords(geometry) {
  if (geometry?.type === 'LineString') return geometry.coordinates;
  if (geometry?.type === 'MultiLineString') return geometry.coordinates.flat();
  return null;
}

/** Ruta más cercana a la queja, si pasa a 600 m o menos. */
export function nearestRoute(report, routes) {
  if (report.lat == null || report.lng == null) return { route: null, distance: Infinity };
  const point = [report.lng, report.lat];
  let best = { route: null, distance: Infinity };
  for (const route of routes) {
    const line = lineCoords(route.geometry);
    for (let i = 0; i < (line?.length || 0) - 1; i++) {
      const distance = distanceToSegmentM(point, line[i], line[i + 1]);
      if (distance < best.distance) best = { route, distance };
    }
  }
  return best.distance <= MATCH_RADIUS_M ? best : { route: null, distance: best.distance };
}

function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = list => {
    const stack = [];
    for (const p of list) {
      while (stack.length >= 2 && cross(stack.at(-2), stack.at(-1), p) <= 0) stack.pop();
      stack.push(p);
    }
    stack.pop();
    return stack;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/** Zona que atiende una ruta: la envolvente de su trazo con un poco de margen. */
export function zonePolygon(route) {
  const hull = convexHull(lineCoords(route.geometry) || []);
  if (hull.length < 3) return null;
  const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length, cy = hull.reduce((s, p) => s + p[1], 0) / hull.length;
  const ring = hull.map(([x, y]) => {
    const dx = x - cx, dy = y - cy, len = Math.hypot(dx, dy) || 1;
    return [cx + dx * 1.22 + (dx / len) * .0012, cy + dy * 1.22 + (dy / len) * .0012];
  });
  return [...ring, ring[0]];
}

const fold = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtros del panel. `reports` ya trae `_route`. route: 'all' | 'none' | id. */
export function filterReports(reports, { status = 'all', category = 'all', route = 'all', query = '' } = {}) {
  const q = fold(query).trim();
  return reports.filter(r =>
    (status === 'all' || (r.status === 'resolved') === (status === 'resolved')) &&
    (category === 'all' || categoryKey(r) === category) &&
    (route === 'all' || (r._route?.id ?? 'none') === route) &&
    (!q || fold(`${folio(r)} ${r.id} ${r.description || ''} ${CATEGORIES[categoryKey(r)].label} ${r._route?.name || ''}`).includes(q)));
}

export const folio = report => String(report.id).slice(0, 6).toUpperCase();
