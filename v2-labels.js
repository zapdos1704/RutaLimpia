/* Textos y estados que comparten las páginas del diseño nuevo.
   Cada estado lleva ícono y texto: nunca se distingue solo por color. */
import { escapeHtml } from './html-text.js?v=c3da7408';

/* Estado de un camión ahora mismo (ver fleetState). */
export const FLEET_STATUS = {
  ruta:     { label: 'En ruta',           icon: 'navigation',   cls: 'good',  color: 'var(--good)' },
  pausa:    { label: 'En pausa',          icon: 'pause',        cls: 'warn',  color: 'var(--warn)' },
  libre:    { label: 'Disponible',        icon: 'circle-check', cls: 'info',  color: 'var(--brand)' },
  sinsenal: { label: 'Sin señal',         icon: 'wifi-off',     cls: 'muted', color: 'var(--offline)' },
  taller:   { label: 'En taller',         icon: 'wrench',       cls: 'crit',  color: 'var(--crit)' },
  baja:     { label: 'Fuera de servicio', icon: 'circle-slash', cls: 'muted', color: 'var(--line-2)' },
};
export const FLEET_ORDER = ['ruta', 'pausa', 'libre', 'sinsenal', 'taller', 'baja'];

/* Una señal de más de 15 minutos ya no dice dónde está el camión. */
export const SIGNAL_FRESH_MS = 15 * 60 * 1000;

const COLLECTION_RANK = { in_progress: 0, pending: 1, incomplete: 2, completed: 3, cancelled: 4 };
/** Recolección de hoy que describe mejor al camión: la que está en curso, luego la pendiente… */
export function todaysCollection(vehicleId, collectionsToday = []) {
  return collectionsToday
    .filter(c => c.vehicle_id === vehicleId)
    .sort((a, b) => (COLLECTION_RANK[a.status] ?? 9) - (COLLECTION_RANK[b.status] ?? 9))[0] || null;
}

/** Estado actual de un camión a partir de su ficha, su última señal y sus recolecciones de hoy. */
export function fleetState(vehicle, telemetry, collectionsToday = [], now = Date.now()) {
  if (!vehicle) return 'sinsenal';
  if (vehicle.status === 'maintenance') return 'taller';
  if (vehicle.status === 'inactive') return 'baja';
  const ts = telemetry?.timestamp || telemetry?.created_at;
  const age = ts ? now - new Date(ts).getTime() : Infinity;
  if (!(age <= SIGNAL_FRESH_MS)) return 'sinsenal';
  if (telemetry.current_event === 'inicio_pausa') return 'pausa';
  if (todaysCollection(vehicle.id, collectionsToday)?.status === 'in_progress') return 'ruta';
  return 'libre';
}

export const COLLECTION_STATUS = {
  completed:   { label: 'Terminada',   icon: 'check',         cls: 'good' },
  in_progress: { label: 'En curso',    icon: 'navigation',    cls: 'info' },
  pending:     { label: 'Sin salir',   icon: 'clock',         cls: 'muted' },
  incomplete:  { label: 'Incompleta',  icon: 'triangle-alert', cls: 'crit' },
  cancelled:   { label: 'Cancelada',   icon: 'x',             cls: 'muted' },
};

export const REPORT_CATEGORY = {
  camion_no_paso:   'Camión no pasó',
  basura_acumulada: 'Basura acumulada',
  queja_servicio:   'Queja de servicio',
  otra:             'Otra',
};
export const reportCategory = cat => REPORT_CATEGORY[cat] || (cat ? String(cat).replace(/_/g, ' ') : 'Sin categoría');
export const REPORT_STATUS = {
  pending:     { label: 'Sin atender', icon: 'circle-dot',   cls: 'warn' },
  in_progress: { label: 'En atención', icon: 'loader',       cls: 'info' },
  resolved:    { label: 'Resuelta',    icon: 'check',        cls: 'good' },
};
/** Folio corto y estable de una queja (las primeras 6 letras de su id). */
export const folio = id => String(id ?? '').replace(/-/g, '').slice(0, 6).toUpperCase();

export const ROUTE_TYPE = {
  residential: { label: 'Residencial', icon: 'house' },
  commercial:  { label: 'Comercial',   icon: 'store' },
  market:      { label: 'Mercado',     icon: 'shopping-basket' },
  rural:       { label: 'Rural',       icon: 'trees' },
  other:       { label: 'Otro',        icon: 'route' },
};

/** Chip con ícono y texto. `map` es una de las tablas de arriba. */
export const chip = (key, map) => {
  const s = map[key] || { label: key ? String(key).replace(/_/g, ' ') : '—', icon: 'circle', cls: 'muted' };
  return `<span class="chip ${s.cls}"><i data-lucide="${s.icon}"></i>${escapeHtml(s.label)}</span>`;
};
