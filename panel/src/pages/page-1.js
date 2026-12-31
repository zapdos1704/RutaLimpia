import '../boot.js';
import '../map-engine.js';
import '../css/page-1.css';
import {
  getVehicles, getTelemetry, getGpsLogs, fetchTrailWindow, subscribeVehicleGps, subscribeFleetPositions,
  TRAIL_WINDOWS, DEFAULT_TRAIL_WINDOW, todayIso, capacityPct, capacityLabel,
  getRoutesByVehicle, getVehicleCrew, getFleetEvents, getVehicleEvents,
  getSession, getCurrentUserProfile, getNotifications, signOut, updateRouteInfo,
} from '../db.js';
import * as municipalData from '../db.js';
import { freeArea, pinPosition } from '../offscreen-pins.js';
import { mapStyleFor, followTheme } from '../v2-map-style.js';
import { icon } from '../icons.js';
import { bridgeAuthHeaders } from '../bridge-auth.js';
import { mapColorFor } from '../vehicle-colors.js';
import {
  cleanTrail, segmentsToLines, createTrailSnapper, buildPlayback, positionAt,
  traveledLine, formatDuration, distanceMeters,
  getOsrmEndpoint, setOsrmEndpoint, DEFAULT_OSRM,
} from '../trail.js';
import { mountNewTruckModal, escapeHtml } from '../fleet-ui.js';
import { eventMeta, derivePauseState, groupByVehicle, timeAgo, shortTime, EVENT_META } from '../events.js';
import {
  pointInRing, ringAreaKm2, ringSelfIntersects, insideRatio, closeRing,
  fetchOSRMRoute, fetchOSRMRoutes, fetchRouteAiPlan, suggestRouteForZone, fetchRoutePlans, saveRoutePlan, evaluateProximity,
  applyRouteChange, logRouteEvent, setLearningEnabled,
} from '../route-planning.js';
import { fmtClock, fitRouteToPoints, clipRouteToRing, retimeTimeline } from '../route-learning.js';
import { createRouteWatcher } from '../route-watch.js';
import { learnFromGps, generateAiRoute } from '../route-wizard.js';
import { mountDumpSites } from '../admin-tools.js';
import { openRoutePlayer, closeRoutePlayer, printRoutePlan } from '../route-player.js';
import { normalizePlan, packAiPlan, unpackAiPlan } from '../route-playback.js';

/* ── SESIÓN / LOGOUT ── */
window.doLogout = async function() {
  await signOut();
  window.location.href = 'acceso.html';
};

/* ── ESTADO ── */
const EMPTY_FC = { type: 'FeatureCollection', features: [] };
const TRAIL_RADIUS_KM = 25;   // debe coincidir con GPS_MAX_RADIUS_KM de db.js
let vehicles = [];   // datos DB + telemetry combinados
let selectedId = null;
const markers  = {};

/* Eventos del dispositivo (gps_logs) y estado derivado por camión */
let fleetEvents      = [];   // lista plana, más reciente primero
let eventsByVehicle  = {};   // { vehicle_id: [eventos] }
let incidentFilter   = 'all';

/* ── HELPERS ── */
const fuelColor = p => p < 20 ? '#ef4444' : p < 50 ? '#f59e0b' : '#22c55e';
const statusLabelMap = { active:'Activo', maintenance:'Avería/Mant.', inactive:'Inactivo' };

/* El color lo resuelve vehicle-colors.js: usa el elegido en la pestaña de
   Camiones y respeta la prioridad del estado (avería en rojo, inactivo en gris). */
const colorForVehicle = mapColorFor;

/* ── MAPA — centrado en Sahuayo de Morelos ──
   Mismo estilo MapTiler (MapLibre GL) que se usa en la página de Reportes. */
const MAPTILER_STYLE = mapStyleFor(document.documentElement.dataset.theme);

const map = new maplibregl.Map({
  container: 'map',
  style: MAPTILER_STYLE,
  center: [-102.7224, 20.0572], // MapLibre usa [lng, lat]
  zoom: 15,
});
followTheme(map);   // al cambiar de tema se cambia el estilo sin perder capas
map.addControl(new maplibregl.NavigationControl(), 'top-right');

let mapLoaded = false;
let hasFittedBounds = false;

/* ── RECORRIDOS REALES (histórico GPS de cada dispositivo) ──
   Se dibuja el trayecto que registró cada camión en gps_logs, con el mismo
   color que su marcador, más un punto de inicio en el primer registro. */
function setupTrailLayers() {
  setupPlanLayers();   // por debajo de los recorridos y marcadores
  // Ruta asignada al camión seleccionado (línea punteada por debajo del recorrido)
  map.addSource('vehicle-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'vehicle-route-line',
    type: 'line',
    source: 'vehicle-route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#facc15',
      'line-width': 5,
      'line-opacity': 0.85,
      'line-dasharray': [1.6, 1.2],
    },
  });

  map.addSource('trails', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'trails-line',
    type: 'line',
    source: 'trails',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.9 },
  });
  map.addSource('trail-starts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'trail-starts-dot',
    type: 'circle',
    source: 'trail-starts',
    paint: {
      'circle-radius': 5,
      'circle-color': ['get', 'color'],
      'circle-stroke-width': 2,
      'circle-stroke-color': '#ffffff',
    },
  });

  /* Área delimitada + trazo sugerido para la ruta automática */
  map.addSource('ai-area', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'ai-area-fill', type: 'fill', source: 'ai-area',
    paint: { 'fill-color': '#8b5cf6', 'fill-opacity': 0.10 },
  });
  map.addLayer({
    id: 'ai-area-line', type: 'line', source: 'ai-area',
    paint: { 'line-color': '#a78bfa', 'line-width': 2, 'line-dasharray': [2, 2] },
  });
  map.addSource('ai-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'ai-route-line', type: 'line', source: 'ai-route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#c4b5fd', 'line-width': 4, 'line-opacity': 0.95 },
  });

  /* ── Recorrido del camión seleccionado ──
     Va en tres capas superpuestas: un halo ancho para que se despegue del mapa,
     la línea en el color del camión, y los puntos de inicio/fin. */
  map.addSource('live-trail', { type: 'geojson', data: EMPTY_FC });
  map.addLayer({
    id: 'live-trail-halo', type: 'line', source: 'live-trail',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#000000', 'line-width': 8, 'line-opacity': 0.35, 'line-blur': 2 },
  });
  map.addLayer({
    id: 'live-trail-line', type: 'line', source: 'live-trail',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 4.5, 19, 7],
      'line-opacity': 0.95,
    },
  });

  map.addSource('trail-ends', { type: 'geojson', data: EMPTY_FC });
  map.addLayer({
    id: 'trail-ends-dot', type: 'circle', source: 'trail-ends',
    paint: {
      'circle-radius': ['case', ['==', ['get', 'kind'], 'start'], 6, 5],
      'circle-color': ['case', ['==', ['get', 'kind'], 'start'], '#ffffff', ['get', 'color']],
      'circle-stroke-width': 2.5,
      'circle-stroke-color': ['case', ['==', ['get', 'kind'], 'start'], ['get', 'color'], '#ffffff'],
    },
  });

  /* ── Reproducción ── */
  map.addSource('pb-traveled', { type: 'geojson', data: EMPTY_FC });
  map.addLayer({
    id: 'pb-traveled-line', type: 'line', source: 'pb-traveled',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#facc15', 'line-width': 5, 'line-opacity': 0.95 },
  });
  map.addSource('pb-head', { type: 'geojson', data: EMPTY_FC });
  map.addLayer({
    id: 'pb-head-halo', type: 'circle', source: 'pb-head',
    paint: { 'circle-radius': 13, 'circle-color': '#facc15', 'circle-opacity': 0.22 },
  });
  /* Antes aquí iba un punto ámbar (pb-head-dot). Ahora la cabeza es un
     marcador con el icono del camión; el halo de arriba queda debajo de él. */
}

function trailFeatures(trails) {
  const lines = [], starts = [];
  trails.forEach(({ vehicle, points }) => {
    if (points.length < 2) return;
    const color = colorForVehicle(vehicle);
    lines.push({
      type: 'Feature',
      properties: { color, label: vehicle.economic_number },
      geometry: { type: 'LineString', coordinates: points.map(p => [p.lng, p.lat]) },
    });
    starts.push({
      type: 'Feature',
      properties: { color },
      geometry: { type: 'Point', coordinates: [points[0].lng, points[0].lat] },
    });
  });
  return { lines, starts };
}

let trailsVisible = false;
window.toggleRoutes = async function(btn) {
  if (!mapLoaded) return;
  trailsVisible = !trailsVisible;
  btn.classList.toggle('active', trailsVisible);

  if (!trailsVisible) {
    map.getSource('trails').setData({ type: 'FeatureCollection', features: [] });
    map.getSource('trail-starts').setData({ type: 'FeatureCollection', features: [] });
    showToast('Recorridos ocultados', 'info');
    return;
  }

  // Si hay un camión seleccionado se muestra solo el suyo; si no, todos.
  const targets = selectedId ? vehicles.filter(v => v.id === selectedId) : vehicles;
  btn.disabled = true;
  showToast('Cargando recorridos…', 'info');
  try {
    const trails = await Promise.all(
      targets.map(async vehicle => ({ vehicle, points: await getGpsLogs(vehicle.id) }))
    );
    const { lines, starts } = trailFeatures(trails);
    map.getSource('trails').setData({ type: 'FeatureCollection', features: lines });
    map.getSource('trail-starts').setData({ type: 'FeatureCollection', features: starts });

    if (!lines.length) {
      showToast('Sin historial GPS registrado para estos camiones', 'info');
      return;
    }
    const allPoints = lines.flatMap(f => f.geometry.coordinates);
    const lngs = allPoints.map(c => c[0]), lats = allPoints.map(c => c[1]);
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 60 });
    showToast(`${lines.length} recorrido${lines.length > 1 ? 's' : ''} en pantalla`, 'info');
  } catch (err) {
    console.error('[trails]', err);
    showToast('No se pudo cargar el historial GPS', 'error');
  } finally {
    btn.disabled = false;
  }
};

/* ══════════════════════════════════════
   INCIDENCIAS
   El dispositivo no manda "estado actual", solo eventos sueltos. El estado de
   pausa / bloqueo se deriva recorriendo los eventos de cada camión (events.js).
══════════════════════════════════════ */

/* Un camión "tiene" una incidencia de este tipo si aparece en su histórico
   reciente; las de pausa y bloqueo, además, se marcan como vigentes. */
const INCIDENT_FILTERS = [
  { id: 'all',      icon: 'assignment', label: 'Todas',              color: '#94a3b8', match: () => true },
  { id: 'paused',   icon: 'pause', label: 'En pausa ahora',     color: '#f59e0b', match: v => !!v._state?.paused },
  { id: 'blocked',  icon: 'construction', label: 'Bloqueo de ruta',    color: '#ef4444', match: v => !!v._state?.blocked },
  { id: 'resumed',  icon: 'refresh', label: 'Reinicio de movim.', color: '#3b82f6', match: v => hasEvent(v, 'reinicio_movimiento') },
  { id: 'pause_end',icon: 'play', label: 'Fin de pausa',       color: '#4ade80', match: v => hasEvent(v, 'fin_pausa') || hasEvent(v, 'fin_pausa_auto_movimiento') },
  { id: 'battery',  icon: 'battery_alert', label: 'Batería baja',       color: '#f97316', match: v => v._bat > 0 && v._bat < 25 },
  { id: 'gsm',      icon: 'signal_cellular', label: 'Señal GPS débil',    color: '#06b6d4', match: v => v._gsm != null && v._gsm < -100 },
  { id: 'averia',   icon: 'build', label: 'Avería / mant.',     color: '#ec4899', match: v => v.status === 'maintenance' },
];

const hasEvent = (v, name) => (eventsByVehicle[v.id] || []).some(e => e.event === name);

/** Recalcula el estado derivado (pausa / bloqueo) de cada camión. */
function applyIncidentState() {
  vehicles.forEach(v => { v._state = derivePauseState(eventsByVehicle[v.id] || []); });
}

const matchesFilter = v => (INCIDENT_FILTERS.find(f => f.id === incidentFilter) || INCIDENT_FILTERS[0]).match(v);

/** Camiones visibles según el filtro de incidencia + el filtro de estado del sidebar. */
function visibleVehicles() {
  return vehicles.filter(v => matchesFilter(v) && statusFilterMatch(v));
}

function renderIncidentFilters() {
  const el = document.getElementById('map-filters');
  if (!el) return;
  const counts = {};
  INCIDENT_FILTERS.forEach(f => { counts[f.id] = vehicles.filter(f.match).length; });

  el.innerHTML = `<span class="mf-label">Incidencias</span>` + INCIDENT_FILTERS.map(f => {
    const n = counts[f.id];
    const active = incidentFilter === f.id;
    return `<button class="inc-chip ${active ? 'active' : ''} ${n === 0 && f.id !== 'all' ? 'empty' : ''}"
      style="${active ? `color:${f.color};background:${f.color}22;` : ''}"
      title="${f.label}" onclick="setIncidentFilter('${f.id}')">
      <span>${icon(f.icon)}</span><span>${f.label}</span><span class="chip-count">${n}</span></button>`;
  }).join('');
}

window.setIncidentFilter = function(id) {
  incidentFilter = id;
  renderIncidentFilters();
  refreshVehicleList();
  placeMarkers();
  const f = INCIDENT_FILTERS.find(x => x.id === id);
  if (f && id !== 'all') {
    const n = vehicles.filter(f.match).length;
    showToast(n ? `${n} ${n > 1 ? 'camiones' : 'camión'}: ${f.label}` : `Sin camiones con: ${f.label}`, n ? 'info' : 'info');
  }
};

/** Franja superior con los camiones que están pausados o con bloqueo vigente. */
function renderAlertStrip() {
  const strip = document.getElementById('alert-strip');
  if (!strip) return;

  /* La franja es para lo que pasa AHORA. Un bloqueo caduca a los 15 min y una
     pausa deja de considerarse urgente al cabo de una hora: el estado sigue
     visible en la tarjeta y en el marcador, pero deja de ocupar la alerta. */
  const blocked = vehicles.filter(v => v._state?.blocked);
  const paused  = vehicles.filter(v => v._state?.pauseIsFresh && !v._state?.blocked);
  const badge = document.getElementById('alerts-n');
  if (badge) { badge.hidden = !(blocked.length + paused.length); badge.textContent = blocked.length + paused.length; }

  if (!blocked.length && !paused.length) { strip.hidden = true; strip.innerHTML = ''; return; }

  strip.hidden = false;
  strip.classList.toggle('danger', blocked.length > 0);

  const pill = (v, icon, since) => `<button class="as-pill" onclick="openVehicleById('${v.id}')">
      <span>${icon}</span><span>${escapeHtml(v.economic_number)}</span>
      <span class="as-when">${timeAgo(since)}</span></button>`;

  const title = blocked.length
    ? `${icon('construction')} ${blocked.length} con bloqueo de ruta${paused.length ? ` · ${icon('pause')} ${paused.length} en pausa` : ''}`
    : `${icon('pause')} ${paused.length} ${paused.length > 1 ? 'camiones' : 'camión'} en pausa`;

  strip.innerHTML = `<span class="as-title">${title}</span>` +
    blocked.map(v => pill(v, icon('construction'), v._state.blockedSince)).join('') +
    paused.map(v  => pill(v, icon('pause'), v._state.pausedSince)).join('');
}

/* ── MARCADORES ── */
/* El estilo NUNCA se aplica al elemento que recibe maplibregl.Marker.
   MapLibre coloca el marcador escribiendo `position` y `transform` en ese mismo
   elemento; sobrescribir su cssText los borraba y todos los camiones se
   amontonaban en la esquina superior izquierda hasta el siguiente redibujado.
   Por eso el marcador es un envoltorio vacío (de MapLibre) con un hijo interno
   que es el que pintamos nosotros. */
function paintMarker(inner, v, selected) {
  const color = colorForVehicle(v);
  const ring = selected
    ? `0 0 0 3px ${color}, 0 0 0 5px rgba(0,0,0,.3)`
    : '0 0 8px rgba(0,0,0,.5)';
  inner.style.background = color;
  inner.style.boxShadow  = ring;
  inner.className = ['veh-marker', markerAlertClass(v), selected ? 'selected' : ''].filter(Boolean).join(' ');
  const html = markerInner(v);
  if (inner.innerHTML !== html) inner.innerHTML = html;
  inner.title = v._state?.blocked ? `${v.economic_number} — bloqueo de ruta ${timeAgo(v._state.blockedSince)}`
              : v._state?.paused  ? `${v.economic_number} — en pausa ${timeAgo(v._state.pausedSince)}`
              : v.economic_number;
}

/* La alerta va como clase (anillo que late + insignia), no como estilo en línea,
   para no pelearse con el box-shadow del marcador seleccionado. */
function markerAlertClass(v) {
  if (v._state?.blocked) return 'alert-blocked';
  if (v._state?.paused)  return 'alert-pause';
  return '';
}

/* El mismo dibujo de camión sirve para el marcador en vivo y para la cabeza de
   la reproducción; se define una sola vez para que no se separen. */
const TRUCK_SVG = '<svg viewBox="0 0 24 24" fill="white"><path d="M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-3-4z"/></svg>';

function markerInner(v) {
  const alert = markerAlertClass(v);
  const badge = alert === 'alert-blocked' ? '<div class="mk-badge">!</div>'
              : alert === 'alert-pause'   ? `<div class="mk-badge">${icon('pause')}</div>` : '';
  return `${TRUCK_SVG}${badge}`;
}

function buildMarkerElement(v, selected = false) {
  const root  = document.createElement('div');   // lo posiciona MapLibre
  const inner = document.createElement('div');   // lo pintamos nosotros
  root.appendChild(inner);
  paintMarker(inner, v, selected);
  return { root, inner };
}

function updateMarkerAppearance(id, selected) {
  const m = markers[id];
  const v = vehicles.find(x => x.id === id);
  if (!m || !v) return;
  paintMarker(m.el, v, selected);
}

/* Los marcadores se ACTUALIZAN, no se recrean.
   Borrarlos y volverlos a crear cada 30 s hacía que parpadearan, se perdiera el
   resaltado del seleccionado y se cortara cualquier animación en curso. */
function placeMarkers() {
  if (!mapLoaded) return; // se reintenta cuando el mapa termine de cargar su estilo

  /* Coordenadas válidas de verdad: un 0 o un NaN colocaba el marcador en la
     esquina del contenedor en lugar de dejarlo fuera. */
  const withGps = vehicles.filter(v => hasPosition(v) && matchesFilter(v));
  const shouldExist = new Set(withGps.map(v => v.id));

  Object.keys(markers).forEach(id => {
    if (shouldExist.has(id)) return;
    markers[id].marker.remove();
    delete markers[id];
  });

  withGps.forEach(v => {
    const existing = markers[v.id];
    if (existing) {
      existing.marker.setLngLat([v._lng, v._lat]);
      updateMarkerAppearance(v.id, v.id === selectedId);
      return;
    }
    const { root, inner } = buildMarkerElement(v, v.id === selectedId);
    root.addEventListener('click', () => openVehicleById(v.id));
    const marker = new maplibregl.Marker({ element: root }).setLngLat([v._lng, v._lat]).addTo(map);
    markers[v.id] = { marker, el: inner, root };
  });

  updateOffscreenPins();

  // Solo se encuadra la primera vez: los refrescos cada 30s no deben mover la cámara.
  if (withGps.length > 0 && !hasFittedBounds) {
    const lats = withGps.map(v => v._lat), lngs = withGps.map(v => v._lng);
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 60, duration: 0 });
    hasFittedBounds = true;
  }
}

/* ══════════════════════════════════════
   CAMIONES FUERA DE CUADRO

   Al alejar o desplazar el mapa, los camiones que quedan fuera desaparecían sin
   dejar rastro. Ahora se marca su dirección con una chincheta pegada al borde
   por el que se salieron: si el camión está debajo del mapa, aparece abajo.
   Al pulsarla, la cámara vuela hasta él.
══════════════════════════════════════ */
const hasPosition = v =>
  Number.isFinite(v?._lat) && Number.isFinite(v?._lng) && !(v._lat === 0 && v._lng === 0);

/* Paneles que tapan parte del mapa: las etiquetas se colocan en lo que dejan libre. */
const openMapPanels = () => [...document.querySelectorAll('.mapview .units:not(.collapsed), #vehicle-panel.open, #events-panel.open')];
let _pinFrame = null;
let _pinEls = {};

function offscreenLayer() {
  let layer = document.getElementById('offscreen-pins');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'offscreen-pins';
    layer.className = 'offscreen-pins';
    document.getElementById('map-stage')?.appendChild(layer);
    /* Al abrir o cerrar un panel cambia el hueco libre, aunque el mapa no se mueva. */
    const watcher = new MutationObserver(updateOffscreenPins);
    document.querySelectorAll('.mapview .units, #vehicle-panel, #events-panel')
      .forEach(el => watcher.observe(el, { attributes: true, attributeFilter: ['class'] }));
  }
  return layer;
}

function updateOffscreenPins() {
  if (!mapLoaded) return;
  /* Se agrupa en un cuadro de animación: el mapa dispara "move" decenas de
     veces por segundo y recalcular en cada uno se nota. */
  if (_pinFrame) return;
  _pinFrame = requestAnimationFrame(() => { _pinFrame = null; renderOffscreenPins(); });
}

const offPinHtml = (v, angle) =>
  `<span class="off-pin-arrow" style="transform:rotate(${angle}deg)">${icon('navigation')}</span>` +
  `<span class="off-pin-id">${escapeHtml(v.economic_number)}</span>`;

function renderOffscreenPins() {
  const layer = offscreenLayer();
  const canvas = map.getCanvas();
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W || !H) return;

  /* offsetLeft y compañía no cuentan la animación de entrada del panel. */
  const area = freeArea(W, H, openMapPanels().map(el =>
    ({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight })));
  const candidatos = vehicles.filter(v => hasPosition(v) && matchesFilter(v));
  const vivos = new Set();

  candidatos.forEach(v => {
    const p = map.project([v._lng, v._lat]);
    const dentro = p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H;
    if (dentro) return;

    vivos.add(v.id);
    let el = _pinEls[v.id];
    if (!el) {
      el = document.createElement('button');
      el.className = 'off-pin';
      el.type = 'button';
      el.addEventListener('click', () => {
        map.flyTo({ center: [v._lng, v._lat], zoom: Math.max(map.getZoom(), 15) });
        openVehicleById(v.id);
      });
      el.innerHTML = offPinHtml(v, 0);   // con su texto, para medirla bien desde la primera vez
      layer.appendChild(el);
      _pinEls[v.id] = el;
    }

    /* Se acerca al borde más cercano dejando aire, y la flecha apunta al camión.
       Cuenta el tamaño real de la etiqueta, que va centrada con translate(-50%). */
    const { x, y } = pinPosition(p, area, (el.offsetWidth || 90) / 2, (el.offsetHeight || 24) / 2);
    const ang = Math.atan2(p.y - y, p.x - x) * 180 / Math.PI;

    const color = colorForVehicle(v);
    const alerta = v._state?.blocked ? 'blocked' : v._state?.paused ? 'paused' : '';
    el.className = ('off-pin ' + alerta).trim();
    el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
    el.style.setProperty('--pin-color', color);
    el.title = `${v.economic_number} — fuera de la vista. Pulsa para ir.`;
    el.innerHTML = offPinHtml(v, ang);
  });

  Object.keys(_pinEls).forEach(id => {
    if (vivos.has(id)) return;
    _pinEls[id].remove();
    delete _pinEls[id];
  });
}

function clearOffscreenPins() {
  Object.values(_pinEls).forEach(el => el.remove());
  _pinEls = {};
}

/* ══════════════════════════════════════
   PANEL DE EVENTOS DE LA FLOTA
══════════════════════════════════════ */
let evTypeFilter = 'all';

function renderEventTypeOptions() {
  const sel = document.getElementById('ev-type-filter');
  if (!sel) return;
  const present = [...new Set(fleetEvents.map(e => e.event))];
  const opts = ['<option value="all">Todos los tipos de evento</option>']
    .concat(present.map(name => {
      const m = eventMeta(name);
      const n = fleetEvents.filter(e => e.event === name).length;
      /* Un <option> solo admite texto, nada de SVG: aquí va la etiqueta sola. */
      return `<option value="${escapeHtml(name)}">${escapeHtml(m.label)} (${n})</option>`;
    }));
  sel.innerHTML = opts.join('');
  sel.value = present.includes(evTypeFilter) ? evTypeFilter : 'all';
}

function renderEventsList() {
  const el = document.getElementById('events-list');
  if (!el) return;

  const list = fleetEvents.filter(e => evTypeFilter === 'all' || e.event === evTypeFilter);
  if (!list.length) {
    el.innerHTML = `<div class="ev-empty">Sin eventos registrados.<br/>
      Aquí aparece todo lo que reporta el dispositivo de cada camión:
      pausas, bloqueos de ruta y reinicios de movimiento.</div>`;
    return;
  }

  el.innerHTML = list.map(e => {
    const m = eventMeta(e.event);
    const v = vehicles.find(x => x.id === e.vehicle_id);
    const meta = [
      e.battery_pct != null ? `${icon('battery_alert')} ${Math.round(e.battery_pct)}%` : null,
      e.truck_capacity ? `${icon('inventory')} ${capacityLabel(e.truck_capacity)}` : null,
      e.lat != null ? `${icon('place')} ubicación registrada` : null,
    ].filter(Boolean).join(' · ');
    return `<div class="ev-item" style="--ev-color:${m.color}" onclick="focusEvent('${e.vehicle_id}', ${e.lng ?? 'null'}, ${e.lat ?? 'null'})">
      <span class="ev-icon">${icon(m.icon)}</span>
      <div class="ev-main">
        <div class="ev-top">
          <span class="ev-veh">${escapeHtml(v?.economic_number || 'Camión')}</span>
          <span class="ev-when">${shortTime(e.timestamp)}</span>
        </div>
        <div class="ev-label">${escapeHtml(m.label)}</div>
        ${meta ? `<div class="ev-meta">${meta}</div>` : ''}
      </div>
    </div>`;
  }).join('');
}

window.focusEvent = function(vehicleId, lng, lat) {
  if (lng != null && lat != null && mapLoaded) map.flyTo({ center: [lng, lat], zoom: 17 });
  if (vehicles.some(v => v.id === vehicleId)) openVehicleById(vehicleId);
};

window.toggleEventsPanel = function() {
  const p = document.getElementById('events-panel');
  const opening = !p.classList.contains('open');
  if (opening) {
    document.getElementById('vehicle-panel').classList.remove('open');
    renderEventTypeOptions();
    renderEventsList();
  }
  p.classList.toggle('open', opening);
  document.getElementById('btn-events').classList.toggle('active', opening);
};
window.closeEventsPanel = function() {
  document.getElementById('events-panel').classList.remove('open');
  document.getElementById('btn-events').classList.remove('active');
};

map.on('load', () => {
  mapLoaded = true;
  setupTrailLayers();
  /* Los datos suelen llegar antes que el estilo del mapa (la red de Supabase es
     más rápida que descargar las teselas). Todo lo que se calculó mientras el
     mapa no estaba listo se vuelca aquí; si no, quedaba calculado pero invisible
     y nada lo volvía a intentar. */
  placeMarkers();
  drawTrail();
  renderPlans();
  if (pb.playback) renderPlaybackFrame();

  /* Las chinchetas de "fuera de cuadro" se recalculan al mover o hacer zoom. */
  map.on('move', updateOffscreenPins);
  map.on('resize', updateOffscreenPins);
  updateOffscreenPins();
});

/* ── RUTA DEL CAMIÓN SELECCIONADO ── */
let routeVisible = false;

function routeLineCoords(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'LineString') return geometry.coordinates;
  if (geometry.type === 'MultiLineString') return geometry.coordinates.flat();
  return null;
}

function clearVehicleRoute() {
  routeVisible = false;
  if (mapLoaded) map.getSource('vehicle-route').setData({ type: 'FeatureCollection', features: [] });
  const btn = document.getElementById('vp-route-btn');
  if (btn) btn.textContent = 'Mostrar ruta en el mapa';
}

window.toggleVehicleRoute = function() {
  const route = selectedId ? _routesByVehicle[selectedId] : null;
  if (!route) { showToast('Este camión no tiene ruta asignada hoy', 'info'); return; }

  if (routeVisible) { clearVehicleRoute(); showToast('Ruta ocultada', 'info');; return; }

  const coords = routeLineCoords(route.geometry);
  if (!coords || coords.length < 2) { showToast('La ruta no tiene trazo guardado', 'warn');; return; }

  map.getSource('vehicle-route').setData({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { name: route.name }, geometry: { type: 'LineString', coordinates: coords } }],
  });
  const lngs = coords.map(c => c[0]), lats = coords.map(c => c[1]);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 70 });

  routeVisible = true;
  document.getElementById('vp-route-btn').textContent = 'Ocultar ruta';
  showToast('' + route.name);
};

/* ── PANEL VEHÍCULO ── */
/** Aviso de pausa/bloqueo dentro del panel de detalle. */
function renderVehicleAlert(v) {
  const slot = document.getElementById('vp-alert-slot');
  if (!slot) return;
  const st = v._state || {};
  if (st.blocked) {
    slot.innerHTML = `<div class="vp-alert blocked">${icon('construction')} Bloqueo de ruta reportado · ${timeAgo(st.blockedSince)}</div>`;
  } else if (st.paused) {
    slot.innerHTML = `<div class="vp-alert">${icon('pause')} Dispositivo en pausa · ${timeAgo(st.pausedSince)}</div>`;
  } else {
    slot.innerHTML = '';
  }
}

/** Historial de eventos del camión. Se pide en vivo para no depender del
    recorte de la consulta de flota (que trae los últimos N de todos). */
async function renderVehicleEvents(vehicleId) {
  const el = document.getElementById('vp-events');
  if (!el) return;
  el.innerHTML = '<div style="font-size:10px;color:color-mix(in srgb, var(--ink-1) 45%, transparent);padding:6px 2px">Cargando…</div>';

  let list = await getVehicleEvents(vehicleId, 40);
  if (selectedId !== vehicleId) return; // el usuario ya cambió de camión

  /* Se completa con lo que ya se tenía en memoria por si la consulta falla. */
  if (!list.length) list = (eventsByVehicle[vehicleId] || []);

  if (!list.length) {
    el.innerHTML = '<div style="font-size:10px;color:color-mix(in srgb, var(--ink-1) 45%, transparent);padding:6px 2px">Este camión no ha reportado eventos.</div>';
    return;
  }
  el.innerHTML = list.map(e => {
    const m = eventMeta(e.event);
    return `<div class="vp-ev" style="--ev-color:${m.color}">
      <span>${icon(m.icon)}</span><span>${escapeHtml(m.label)}</span>
      <span class="vp-ev-when">${shortTime(e.timestamp)}</span></div>`;
  }).join('');

  const badge = document.getElementById('vp-tab-ev-badge');
  if (badge) { badge.textContent = list.length; badge.hidden = list.length === 0; }

  /* El estado del camión se recalcula con el historial completo. */
  const v = vehicles.find(x => x.id === vehicleId);
  if (v) {
    eventsByVehicle[vehicleId] = list;
    v._state = derivePauseState(list);
    renderVehicleAlert(v);
    updateMarkerAppearance(vehicleId, true);
    renderAlertStrip();
  }
}

window.openVehicleById = function(id) {
  const v = vehicles.find(x => x.id === id);
  if (!v) return;
  closeEventsPanel();
  if (selectedId && selectedId !== id) updateMarkerAppearance(selectedId, false);
  if (markers[v.id]) {
    updateMarkerAppearance(v.id, true);
    map.flyTo({ center: [v._lng || -102.7224, v._lat || 20.0572], zoom: 16 });
  }
  selectedId = v.id;

  showVehicleTab('estado');
  renderVehicleAlert(v);
  renderVehicleEvents(v.id);

  document.getElementById('vp-id').textContent   = v.economic_number;
  document.getElementById('vp-ruta').textContent  = v._routeName || '—';
  document.getElementById('vp-placa').textContent = v.plates || '—';
  document.getElementById('vp-cap').textContent   = v.capacity_tons ? v.capacity_tons + ' ton' : '—';

  const crew    = _crewByVehicle[v.id] || [];
  const driver  = crew.find(c => c.crew_role === 'driver');
  const helpers = crew.filter(c => c.crew_role !== 'driver');
  document.getElementById('vp-enc').textContent  = driver?.user?.name || '—';
  document.getElementById('vp-trab').textContent = helpers.length
    ? helpers.map(h => h.user?.name).filter(Boolean).join(', ')
    : '—';

  // Ruta asignada hoy
  clearVehicleRoute();
  const route = _routesByVehicle[v.id];
  document.getElementById('vp-route-name').textContent = route ? route.name : 'Sin ruta hoy';
  document.getElementById('vp-route-km').textContent   = route?.distance_km ? Number(route.distance_km).toFixed(2) + ' km' : '';
  document.getElementById('vp-route-btn').disabled     = !route;
  document.getElementById('vp-route-btn').style.opacity = route ? '1' : '.45';
  const st = document.getElementById('vp-status');
  st.innerHTML = '<i class="dot"></i>' + escapeHtml(statusLabelMap[v.status] || v.status);
  st.className   = 'vp-status ' + (v.status==='active'?'green':v.status==='maintenance'?'red':'gray');

  renderGauges(v);
  renderSignals(v);
  startVehicleTrail(v);

  document.querySelectorAll('.vcard').forEach(c=>c.classList.remove('selected'));
  const card = document.querySelector(`[data-id="${v.id}"]`);
  if (card) card.classList.add('selected');
  applyPlanFocus();

  /* Si el usuario dejó el panel minimizado, se respeta: cambiar de camión
     actualiza el recorrido y la pastilla, sin volver a taparle el mapa. */
  if (panelMinimizado) {
    renderMiniPill();
    document.getElementById('vp-mini').hidden = false;
  } else {
    document.getElementById('vehicle-panel').classList.add('open');
  }
};

/* ══════════════════════════════════════
   RECORRIDO DEL CAMIÓN SELECCIONADO

   Antes el recorrido solo aparecía al pulsar "Mostrar recorridos" y se quedaba
   congelado. Ahora, al abrir un camión, su trazo se dibuja de inmediato con el
   histórico del día y se va extendiendo solo conforme llegan posiciones nuevas.
══════════════════════════════════════ */
let trailState = {
  vehicleId: null,
  window: DEFAULT_TRAIL_WINDOW,
  day: todayIso(),          // qué jornada se está mirando
  raw: [],          // puntos crudos tal como vienen de la base
  clean: null,      // resultado de cleanTrail (segmentos, descartados, km)
  visible: true,
  snap: false,
  unsubscribe: null,
  snapToken: 0,     // invalida ajustes en curso si cambia el camión
  snapper: null,    // ajustador incremental (trail.js)
  snapTimer: null,
  snapping: false,  // hay una petición en marcha
  snapPending: false,
};

/* El ajuste a calles va ACTIVO por omisión: es como el recorrido se entiende.
   La preferencia se recuerda por si alguien lo apaga a propósito. */
const LS_SNAP = 'rl_snap_to_roads';
function snapPreference() {
  try { return localStorage.getItem(LS_SNAP) !== 'off'; } catch { return true; }
}
function saveSnapPreference(on) {
  try { localStorage.setItem(LS_SNAP, on ? 'on' : 'off'); } catch { /* modo privado */ }
}
trailState.snap = snapPreference();

const setSource = (id, data) => { if (mapLoaded && map.getSource(id)) map.getSource(id).setData(data); };
const clearTrailLayers = () => { setSource('live-trail', EMPTY_FC); setSource('trail-ends', EMPTY_FC); };

function lineFeature(coords, color) {
  return { type: 'Feature', properties: { color }, geometry: { type: 'LineString', coordinates: coords } };
}

async function drawTrail() {
  const v = vehicles.find(x => x.id === trailState.vehicleId);
  if (!v || !trailState.clean || !trailState.visible) { clearTrailLayers(); return; }

  const color = colorForVehicle(v);
  const { segments } = trailState.clean;
  const note = document.getElementById('vp-snap-note');

  /* Sin ajuste: se pinta el trazo crudo y se acabó. */
  if (!trailState.snap || !segments.length) {
    if (note) { note.className = 'vp-snap-note'; note.textContent = ''; }
    paintTrail(segmentsToLines(segments), color);
    return;
  }

  /* La demostración no se conecta al servidor de calles: se dice, en vez de mostrar un error. */
  if (municipalData.sb.isDemo) {
    if (note) { note.className = 'vp-snap-note'; note.textContent = 'En la demostración el trazo no se ajusta a las calles.'; }
    paintTrail(segmentsToLines(segments), color);
    return;
  }

  /* Con ajuste: se pinta ya lo que haya (el último ajuste, o el crudo la
     primera vez) para que el mapa nunca se quede en blanco esperando. */
  paintTrail(trailState.snapLines || segmentsToLines(segments), color);
  if (note && !trailState.snapLines) {
    note.className = 'vp-snap-note';
    note.textContent = 'Ajustando el trazo a las calles…';
  }

  /* Si ya hay una petición en marcha NO se cancela: se apunta que hay trabajo
     pendiente y se relanza al terminar. Cancelarla en cada posición nueva era
     lo que impedía que ninguna llegase a completarse. */
  if (trailState.snapping) { trailState.snapPending = true; return; }

  clearTimeout(trailState.snapTimer);
  const token = trailState.snapToken;
  trailState.snapTimer = setTimeout(async () => {
    trailState.snapping = true;
    try {
      trailState.snapper = trailState.snapper || createTrailSnapper();
      const result = await trailState.snapper.update(segments);
      if (token !== trailState.snapToken) return;      // se cambió de camión

      trailState.snapLines = result.lines;
      paintTrail(result.lines, color);
      if (note) {
        note.className = 'vp-snap-note' + (result.error ? ' warn' : '');
        note.innerHTML = result.error
          ? `${icon('warning', { cls: 'ic-yellow' })} ${escapeHtml(result.error)}`
          : `${icon('check_circle', { cls: 'ic-green' })} Ajustado a calles · se actualiza solo`;
      }
    } catch (err) {
      if (token !== trailState.snapToken) return;
      console.error('[snap]', err);
      if (note) {
        note.className = 'vp-snap-note warn';
        note.innerHTML = `${icon('warning', { cls: 'ic-yellow' })} ${escapeHtml(err.message)} Se muestra el trazo sin ajustar.`;
      }
    } finally {
      trailState.snapping = false;
      /* Llegaron posiciones mientras se ajustaba: se vuelve a dibujar con ellas. */
      if (trailState.snapPending) { trailState.snapPending = false; drawTrail(); }
    }
  }, 700);
}

/** Vuelca las líneas al mapa y coloca los puntos de inicio y fin. */
function paintTrail(lines, color) {
  setSource('live-trail', {
    type: 'FeatureCollection',
    features: lines.map(c => lineFeature(c, color)),
  });

  const first = lines[0]?.[0];
  const lastLine = lines[lines.length - 1];
  const last = lastLine?.[lastLine.length - 1];
  setSource('trail-ends', {
    type: 'FeatureCollection',
    features: [
      first && { type: 'Feature', properties: { kind: 'start', color }, geometry: { type: 'Point', coordinates: first } },
      last  && { type: 'Feature', properties: { kind: 'end',   color }, geometry: { type: 'Point', coordinates: last  } },
    ].filter(Boolean),
  });
}

function renderTrailStats() {
  /* La pastilla muestra el resumen del recorrido, así que se refresca aquí. */
  if (panelMinimizado && selectedId) renderMiniPill();

  const el = document.getElementById('vp-trail-stats');
  if (!el) return;

  /* Un fallo de consulta manda sobre todo lo demás: es la única explicación
     accionable, y antes quedaba tapada por unas estadísticas en cero. */
  if (trailState.loadError) {
    const err = trailState.loadError;
    const esTimeout = /tiempo de espera|timeout/i.test(err.message || '');
    el.innerHTML =
      `<div class="vp-trail-empty" style="color:var(--crit-ink)">No se pudo cargar el recorrido.<br/>` +
      `<span style="color:color-mix(in srgb, var(--ink-1) 55%, transparent)">${escapeHtml(err.message || 'error desconocido')}</span>` +
      (esTimeout ? '<br/>Prueba con un periodo más corto: la consulta tarda demasiado.' : '') +
      '</div>';
    return;
  }

  const c = trailState.clean;
  if (!c || !c.points.length) {
    el.innerHTML = '<div class="vp-trail-empty">Este camión no tiene recorrido registrado hoy.</div>';
    return;
  }
  const first = c.points[0], last = c.points[c.points.length - 1];
  const dur = new Date(last.timestamp) - new Date(first.timestamp);
  const stat = (k, v) => `<div class="vp-trail-stat"><div class="vp-trail-k">${k}</div><div class="vp-trail-v">${v}</div></div>`;
  const m = trailState.meta || {};
  const avisos = [];

  if (c.removed) {
    avisos.push(`Se ${c.removed > 1 ? 'descartaron' : 'descartó'} ${c.removed} lectura${c.removed > 1 ? 's' : ''} (saltos imposibles o ruido estando parado).`);
  }
  if (c.gaps) {
    avisos.push(`El trazo se partió en ${c.gaps + 1} tramos por pausas largas.`);
  }
  /* Estos dos son la explicación de "me falta parte del recorrido": mejor
     decirlo que dejar al usuario mirando un trazo incompleto. */
  if (m.droppedFar) {
    avisos.push(`⚠ ${m.droppedFar} ${m.droppedFar > 1 ? 'posiciones quedaron' : 'posición quedó'} a más de ${TRAIL_RADIUS_KM} km de la última y se ${m.droppedFar > 1 ? 'descartaron' : 'descartó'} por parecer ${m.droppedFar > 1 ? 'lecturas erróneas' : 'una lectura errónea'}.`);
  }
  if (m.reachedLimit) {
    avisos.push('⚠ Se alcanzó el máximo de posiciones por consulta: el recorrido puede estar recortado. Usa un periodo más corto.');
  }

  el.innerHTML =
    stat('Distancia', c.distanceKm.toFixed(1) + ' km') +
    stat('Duración', formatDuration(dur)) +
    stat('Puntos', c.points.length) +
    avisos.map(a => `<div class="vp-trail-empty">${a}</div>`).join('');
}

function applyTrailPoints(points, { fit = false } = {}) {
  trailState.raw = points;
  trailState.clean = cleanTrail(points);
  renderTrailStats();
  drawTrail();

  /* device_telemetry no siempre guarda gps_quality ni accuracy, pero el último
     ping de gps_logs sí: se usa para que los indicadores no queden vacíos. */
  const last = points[points.length - 1];
  const v = vehicles.find(x => x.id === trailState.vehicleId);
  if (last && v) {
    if (last.gps_quality != null)    v._gpsQuality = last.gps_quality;
    if (last.accuracy != null)       v._accuracy   = last.accuracy;
    if (last.gsm_signal_dbm != null) v._gsm        = last.gsm_signal_dbm;
    if (last.battery_pct != null)    v._bat        = Math.round(last.battery_pct);
    if (last.truck_capacity) {
      v._capRaw   = last.truck_capacity;
      v._capPct   = capacityPct(last.truck_capacity);
      v._capLabel = capacityLabel(last.truck_capacity);
    }
    if (selectedId === v.id) { renderSignals(v); renderGauges(v); }
  }
  if (fit && trailState.clean.points.length > 1) fitToTrail();
}

function fitToTrail() {
  const pts = trailState.clean?.points || [];
  if (!mapLoaded || pts.length < 2) return;
  const lats = pts.map(p => p.lat), lngs = pts.map(p => p.lng);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 70 });
}

/* ── Pestañas del panel ── */
window.showVehicleTab = function(name) {
  document.querySelectorAll('.vp-tab').forEach(b => b.classList.toggle('active', b.dataset.vtab === name));
  document.querySelectorAll('.vp-pane').forEach(p => p.classList.toggle('active', p.id === 'vpane-' + name));
};

/* ── Periodo del recorrido ──
   Por omisión, la última hora y media: es lo que interesa en el mapa en vivo.
   Los periodos largos se piden a propósito desde este selector. */
function fillTrailWindowSelect() {
  const sel = document.getElementById('vp-window');
  if (sel && !sel.options.length) {
    sel.innerHTML = TRAIL_WINDOWS.map(w =>
      `<option value="${w.id}">${w.label}</option>`).join('');
  }
  syncDayControls();
}

/* El día solo tiene sentido con "Día completo"; con los periodos relativos
   (últimas N horas) se apaga para no sugerir algo que no hace nada. */
function syncDayControls() {
  const esDia = trailState.window === 'day';
  const fecha = document.getElementById('vp-date');
  if (!fecha) return;

  fecha.value = trailState.day;
  fecha.max   = todayIso();          // no se puede pedir el futuro
  fecha.disabled = !esDia;
  document.getElementById('vp-day-prev').disabled = !esDia;
  /* Sin días futuros: si ya estás en hoy, la flecha de avanzar se apaga. */
  document.getElementById('vp-day-next').disabled = !esDia || trailState.day >= todayIso();

  const irHoy = document.getElementById('vp-day-today');
  irHoy.hidden = !esDia || trailState.day === todayIso();
  document.getElementById('vp-window').value = trailState.window;
}

function recargarRecorrido() {
  const v = vehicles.find(x => x.id === trailState.vehicleId);
  if (!v) return;
  syncDayControls();
  /* Se rehace el seguimiento: cambiar de día lo apaga, volver a hoy lo enciende. */
  startVehicleTrail(v);
}

window.onTrailWindowChange = function() {
  trailState.window = document.getElementById('vp-window').value;
  recargarRecorrido();
};

window.onTrailDayChange = function() {
  const valor = document.getElementById('vp-date').value;
  if (!valor) return;
  trailState.day = valor > todayIso() ? todayIso() : valor;
  recargarRecorrido();
};

/** Mueve la jornada un día atrás o adelante. */
window.shiftTrailDay = function(dias) {
  const [y, m, d] = trailState.day.split('-').map(Number);
  const fecha = new Date(y, m - 1, d + dias);
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  const nuevo = `${fecha.getFullYear()}-${mes}-${dia}`;
  if (nuevo > todayIso()) return;          // no hay recorridos del futuro
  trailState.day = nuevo;
  recargarRecorrido();
};

window.goToday = function() {
  trailState.day = todayIso();
  recargarRecorrido();
};

async function loadTrailForWindow(v, { fit = false } = {}) {
  const stats = document.getElementById('vp-trail-stats');
  trailState.loadError = null;
  stats.innerHTML = '<div class="vp-trail-empty">Cargando recorrido…</div>';

  let points = [], meta = null;
  try {
    ({ points, meta } = await fetchTrailWindow(v.id, trailState.window, { day: trailState.day }));
  } catch (err) {
    if (trailState.vehicleId !== v.id) return;
    console.error('[trail]', err);
    /* Antes un fallo devolvía una lista vacía y la pantalla decía "sin
       posiciones", que es justo lo contrario de lo que pasaba. Ahora se dice
       qué falló, que es lo único accionable. */
    /* El motivo se guarda en el estado, no se escribe directamente: el
       seguimiento en vivo repinta las estadísticas cada pocos segundos y se
       llevaba por delante el aviso. */
    trailState.loadError = err;
    applyTrailPoints([], { fit: false });
    return;
  }

  if (trailState.vehicleId !== v.id) return;   // ya cambió de camión

  trailState.meta = meta;
  applyTrailPoints(points, { fit });

  if (!points.length) {
    stats.innerHTML = meta?.fetched
      ? `<div class="vp-trail-empty">Se recibieron ${meta.fetched} posiciones pero ninguna con coordenadas válidas.</div>`
      : `<div class="vp-trail-empty">Este camión no reportó ninguna posición en este periodo.<br/>Prueba con un rango más amplio.</div>`;
  }
}

async function startVehicleTrail(v) {
  stopVehicleTrail();
  trailState.vehicleId = v.id;
  trailState.visible = true;
  trailState.window = trailState.window || DEFAULT_TRAIL_WINDOW;
  trailState.day    = trailState.day || todayIso();
  fillTrailWindowSelect();
  document.getElementById('vp-snap').checked = trailState.snap;
  document.getElementById('vp-trail-btn').innerHTML = icon('visibility_off') + ' Ocultar';

  await loadTrailForWindow(v);
  if (trailState.vehicleId !== v.id) return;

  /* Una jornada pasada ya no recibe posiciones nuevas: seguirla en vivo solo
     serviría para meter en el trazo puntos de hoy que no son de ese día. */
  if (!viendoHoy()) return;

  /* A partir de aquí la línea se extiende sola. */
  const last = trailState.raw[trailState.raw.length - 1];
  trailState.unsubscribe = subscribeVehicleGps(v.id, fresh => {
    if (trailState.vehicleId !== v.id || !viendoHoy()) return;
    applyTrailPoints([...trailState.raw, ...fresh]);
    /* El marcador también avanza sin esperar al refresco de 30 s. */
    const p = fresh[fresh.length - 1];
    const veh = vehicles.find(x => x.id === v.id);
    if (veh) { veh._lat = p.lat; veh._lng = p.lng; }
    if (markers[v.id]) markers[v.id].marker.setLngLat([p.lng, p.lat]);
  }, { since: last?.timestamp });
}

/* ¿El recorrido que se está mirando es el de hoy? Solo entonces tiene sentido
   seguirlo en vivo. */
const viendoHoy = () =>
  trailState.window !== 'day' || trailState.day === todayIso();

function stopVehicleTrail() {
  trailState.loadError = null;
  trailState.snapper = null;
  trailState.snapLines = null;
  trailState.snapPending = false;
  clearTimeout(trailState.snapTimer);
  trailState.snapToken++;          // invalida cualquier ajuste en vuelo
  trailState.unsubscribe?.();
  trailState.unsubscribe = null;
  trailState.vehicleId = null;
  trailState.raw = [];
  trailState.clean = null;
  trailState.snapToken++;
  clearTrailLayers();
}

window.toggleVehicleTrail = function() {
  trailState.visible = !trailState.visible;
  document.getElementById('vp-trail-btn').innerHTML = trailState.visible
    ? icon('visibility_off') + ' Ocultar'
    : icon('satellite') + ' Ver recorrido';
  if (trailState.visible) { drawTrail(); fitToTrail(); } else clearTrailLayers();
};

window.onSnapToggle = function() {
  trailState.snap = document.getElementById('vp-snap').checked;
  saveSnapPreference(trailState.snap);
  trailState.snapper = null;      // se recalcula desde cero al reactivarlo
  trailState.snapLines = null;
  drawTrail();
};

/* ══════════════════════════════════════
   SERVIDOR DE AJUSTE A CALLES (OSRM)

   Configurable desde la interfaz para que el municipio pueda apuntar a su
   propio OSRM sin tocar código. La prueba de conexión mide de verdad: hace un
   map matching pequeño y reporta el tope de posiciones que acepta, que es el
   dato que decide si el ajuste va fluido o a trompicones.
══════════════════════════════════════ */
window.openOsrmModal = function() {
  const actual = getOsrmEndpoint();
  document.getElementById('osrm-url').value = actual === DEFAULT_OSRM ? '' : actual;
  setOsrmResult('wait', 'Sin probar todavía.');
  document.getElementById('osrm-modal').classList.add('open');
};
const closeOsrmModal = () => document.getElementById('osrm-modal').classList.remove('open');

window.setOsrmPreset = function(url) {
  document.getElementById('osrm-url').value = url;
  setOsrmResult('wait', 'Sin probar todavía.');
};

function setOsrmResult(tipo, html) {
  const el = document.getElementById('osrm-result');
  el.className = 'osrm-result ' + tipo;
  el.innerHTML = html;
}

/** Descubre cuántas posiciones acepta por petición: 10 = demo público. */
async function probeMatchLimit(base) {
  const punto = (i) => `${(-102.7245 + i * 0.0006).toFixed(6)},${(20.0538 + i * 0.0004).toFixed(6)}`;
  const intentar = async (n) => {
    const coords = Array.from({ length: n }, (_, i) => punto(i)).join(';');
    const headers = await bridgeAuthHeaders(base);
    const r = await fetch(`${base.replace(/\/$/, '')}/match/v1/driving/${coords}?geometries=geojson&overview=full`, { headers });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, code: j.code, message: j.message };
  };
  for (const n of [100, 50, 25, 10, 5]) {
    const res = await intentar(n);
    if (res.ok || res.code === 'NoMatch' || res.code === 'NoSegment') return { limite: n, res };
    if (res.code !== 'TooBig') return { limite: null, res };   // otro fallo distinto
  }
  return { limite: null, res: { message: 'No acepta ni 5 posiciones.' } };
}

window.testOsrm = async function(btn) {
  const base = (document.getElementById('osrm-url').value || '').trim() || DEFAULT_OSRM;
  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Probando…';
  setOsrmResult('wait', 'Contactando el servidor…');

  const t0 = performance.now();
  try {
    const { limite, res } = await probeMatchLimit(base);
    const ms = Math.round(performance.now() - t0);

    if (!limite) {
      setOsrmResult('bad',
        `${icon('error', { cls: 'ic-red' })} No respondió al map matching.<br/>` +
        `<b>${escapeHtml(res.message || res.code || 'sin detalle')}</b>`);
      return;
    }
    const propio = limite > 10;
    setOsrmResult('ok',
      `${icon('check_circle', { cls: 'ic-green' })} Responde en <b>${ms} ms</b>.<br/>` +
      `Acepta <b>${limite}</b> posiciones por petición. ` +
      (propio
        ? 'Es un servidor propio: el ajuste irá en pocas peticiones.'
        : 'Es el límite del demo público: en recorridos largos hará muchas peticiones y puede rechazarlas.'));
  } catch (err) {
    setOsrmResult('bad',
      `${icon('error', { cls: 'ic-red' })} No se pudo contactar.<br/><b>${escapeHtml(err.message)}</b><br/>` +
      'Revisa la dirección y que el servidor permita peticiones desde el navegador (CORS).');
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
};

window.saveOsrm = function() {
  const url = (document.getElementById('osrm-url').value || '').trim();
  setOsrmEndpoint(url);
  /* El recorrido se vuelve a ajustar con el servidor nuevo. */
  trailState.snapper = null;
  trailState.snapLines = null;
  closeOsrmModal();
  showToast(url ? 'Servidor de ajuste guardado' : 'Se usará el servidor de RutaLimpia', 'success');
  drawTrail();
};

/* ══════════════════════════════════════
   REPRODUCCIÓN ANIMADA DEL RECORRIDO

   La animación avanza con requestAnimationFrame sobre el tiempo REAL del
   recorrido, no punto por punto: entre dos pings se interpola la posición, así
   que el movimiento es continuo aunque el dispositivo reporte cada 45 s.
══════════════════════════════════════ */
/* Multiplicadores sobre el tiempo real del recorrido. El 1× es la velocidad
   sin alterar: un minuto de reproducción = un minuto de aquel día. Los demás
   siguen ahí porque un turno completo a 1× dura lo que duró el turno. */
const VELOCIDAD_REAL = 1;
const PLAY_SPEEDS = [VELOCIDAD_REAL, 30, 60, 120, 300, 600];
let pb = { playback: null, elapsed: 0, speed: VELOCIDAD_REAL, playing: false, raf: null, lastFrame: 0, following: true };

/* ── Camión de la reproducción ──
   Va como marcador del DOM y no como capa de símbolos, para reusar tal cual el
   icono del mapa (una capa symbol exigiría cargar el SVG como imagen del
   estilo). Se crea al reproducir y se destruye al cerrar. */
let pbMarker = null;

function ensurePlaybackMarker(lng, lat) {
  if (!pbMarker) {
    const root  = document.createElement('div');   // lo posiciona MapLibre
    const inner = document.createElement('div');   // lo pintamos nosotros
    inner.className = 'pb-truck';
    inner.innerHTML = TRUCK_SVG;
    root.appendChild(inner);
    pbMarker = {
      marker: new maplibregl.Marker({ element: root }).setLngLat([lng, lat]).addTo(map),
      el: inner,
    };
  }
  return pbMarker;
}

function removePlaybackMarker() {
  pbMarker?.marker.remove();
  pbMarker = null;
}

window.openPlayback = function() {
  const v = vehicles.find(x => x.id === trailState.vehicleId);
  const points = trailState.clean?.points || [];
  if (!v || points.length < 2) { showToast('Este camión no tiene recorrido para reproducir', 'info'); return; }

  pb.playback = buildPlayback(points);
  if (!pb.playback) { showToast('Recorrido demasiado corto para reproducir', 'info'); return; }

  pb.elapsed = 0;
  /* Se vuelve a tiempo real en CADA apertura: si alguien aceleró a 600× para
     revisar un turno largo, esa prisa no debe heredarse al siguiente recorrido
     que quiera verse tal cual ocurrió. */
  pb.speed = VELOCIDAD_REAL;
  pb.following = true;
  document.getElementById('playbar').hidden = false;
  document.getElementById('pb-veh').textContent = v.economic_number;
  document.getElementById('pb-start').textContent = shortTime(pb.playback.startedAt);
  document.getElementById('pb-end').textContent   = shortTime(pb.playback.endedAt);
  renderSpeedButtons();
  applyPlaybarCollapsed();
  fitToTrail();
  renderPlaybackFrame();
  startPlay();
};

/* ── Plegar el reproductor ──
   Igual que el panel del camión: ocultar los controles no detiene nada, solo
   los quita de en medio. La preferencia se recuerda. */
const LS_PB_COLLAPSED = 'rl_playbar_plegado';
let playbarPlegado = (() => {
  try { return localStorage.getItem(LS_PB_COLLAPSED) === '1'; } catch { return false; }
})();

function applyPlaybarCollapsed() {
  const barra = document.getElementById('playbar');
  barra.classList.toggle('collapsed', playbarPlegado);
  const btn = document.getElementById('pb-collapse');
  btn.title = playbarPlegado
    ? 'Mostrar los controles del recorrido'
    : 'Ocultar los controles y dejar solo la flecha';
  btn.setAttribute('aria-label', btn.title);
  btn.setAttribute('aria-expanded', String(!playbarPlegado));
}

/* Plegado no se ve ningún control, así que el borde indica si sigue corriendo. */
function markPlaybarPlaying(on) {
  document.getElementById('playbar')?.classList.toggle('playing', on);
}

window.togglePlaybarCollapsed = function() {
  playbarPlegado = !playbarPlegado;
  try { localStorage.setItem(LS_PB_COLLAPSED, playbarPlegado ? '1' : '0'); } catch {}
  applyPlaybarCollapsed();
};

window.closePlayback = function() {
  pausePlay();
  pb.playback = null;
  document.getElementById('playbar').hidden = true;
  setSource('pb-traveled', EMPTY_FC);
  setSource('pb-head', EMPTY_FC);
  removePlaybackMarker();
};

function renderSpeedButtons() {
  document.getElementById('pb-speeds').innerHTML = PLAY_SPEEDS.map(s => {
    const real = s === VELOCIDAD_REAL;
    const titulo = real ? 'Tiempo real: sin acelerar' : `${s} veces más rápido que el tiempo real`;
    return `<button class="pb-speed ${s === pb.speed ? 'active' : ''} ${real ? 'pb-real' : ''}"
                    title="${titulo}" onclick="setPlaySpeed(${s})">${s}×</button>`;
  }).join('');
}
window.setPlaySpeed = function(s) { pb.speed = s; renderSpeedButtons(); };

function renderPlaybackFrame() {
  if (!pb.playback) return;
  const pos = positionAt(pb.playback, pb.elapsed);

  setSource('pb-head', {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [pos.lng, pos.lat] } }],
  });
  /* El camión avanza sobre el recorrido. positionAt ya interpola entre pings,
     así que el movimiento es continuo aunque el dispositivo reporte cada 45 s. */
  const camion = ensurePlaybackMarker(pos.lng, pos.lat);
  camion.marker.setLngLat([pos.lng, pos.lat]);
  /* Rumbo 180-360 = va hacia el oeste: se espeja el icono en lugar de girarlo. */
  camion.el.classList.toggle('facing-left', pos.bearing > 180);

  const traveled = traveledLine(pb.playback, pb.elapsed);
  setSource('pb-traveled', traveled
    ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: traveled } }] }
    : EMPTY_FC);

  const f = pos.frame;
  document.getElementById('pb-clock').textContent = new Date(f.timestamp).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  document.getElementById('pb-scrub').value = Math.round((pb.elapsed / pb.playback.duration) * 1000);

  /* Estos trozos llevan SVG dentro, así que van por innerHTML. Con textContent
     se pintaba el marcado del icono como texto literal en la barra. El texto
     que viene de datos se escapa igualmente. */
  const partes = [
    `<span class="pb-pct">${Math.round((pb.elapsed / pb.playback.duration) * 100)}%</span>`,
    f.battery_pct != null ? `${icon('battery_alert')} ${Math.round(f.battery_pct)}%` : null,
    f.truck_capacity ? `${icon('inventory')} ${escapeHtml(capacityLabel(f.truck_capacity))}` : null,
    f.event ? `${icon(eventMeta(f.event).icon)} ${escapeHtml(eventMeta(f.event).short)}` : null,
  ].filter(Boolean);
  document.getElementById('pb-stat').innerHTML = partes.join('<span class="pb-sep">·</span>');

  /* La cámara sigue al camión solo si no se está mirando otra zona a mano. */
  if (pb.following && pb.playing && !map.getBounds().contains([pos.lng, pos.lat])) {
    map.easeTo({ center: [pos.lng, pos.lat], duration: 600 });
  }
}

function tick(now) {
  if (!pb.playing || !pb.playback) return;
  const dt = pb.lastFrame ? now - pb.lastFrame : 16;
  pb.lastFrame = now;
  pb.elapsed += dt * pb.speed;

  if (pb.elapsed >= pb.playback.duration) {
    pb.elapsed = pb.playback.duration;
    renderPlaybackFrame();
    pausePlay();
    showToast('Fin del recorrido', 'info');
    return;
  }
  renderPlaybackFrame();
  pb.raf = requestAnimationFrame(tick);
}

function startPlay() {
  if (!pb.playback) return;
  if (pb.elapsed >= pb.playback.duration) pb.elapsed = 0;
  pb.playing = true;
  pb.lastFrame = 0;
  document.getElementById('pb-play').innerHTML = icon('pause');
  markPlaybarPlaying(true);
  pb.raf = requestAnimationFrame(tick);
}
function pausePlay() {
  pb.playing = false;
  if (pb.raf) cancelAnimationFrame(pb.raf);
  pb.raf = null;
  const btn = document.getElementById('pb-play');
  if (btn) btn.innerHTML = icon('play');
  markPlaybarPlaying(false);
}
window.togglePlay = function() { pb.playing ? pausePlay() : startPlay(); };

window.closeVehiclePanel = function() {
  document.getElementById('vehicle-panel').classList.remove('open');
  document.getElementById('vp-mini').hidden = true;
  panelMinimizado = false;
  closePlayback();
  stopVehicleTrail();
  clearVehicleRoute();
  updateOffscreenPins();
  if (selectedId) updateMarkerAppearance(selectedId, false);
  selectedId = null;
  document.querySelectorAll('.vcard').forEach(c=>c.classList.remove('selected'));
  applyPlanFocus();
};

/* ══════════════════════════════════════
   MINIMIZAR EL PANEL

   Minimizar NO es cerrar: el camión sigue seleccionado, el recorrido sigue
   dibujándose y el seguimiento en vivo sigue corriendo. Solo se quita el panel
   de en medio para poder mirar el trazo sobre el mapa completo.

   La preferencia se recuerda: si alguien trabaja siempre así, no tiene que
   minimizar cada vez que abre un camión.
══════════════════════════════════════ */
const LS_PANEL_MINI = 'rl_panel_minimizado';
let panelMinimizado = (() => {
  try { return localStorage.getItem(LS_PANEL_MINI) === '1'; } catch { return false; }
})();

function guardarMinimizado(on) {
  try { localStorage.setItem(LS_PANEL_MINI, on ? '1' : '0'); } catch { /* modo privado */ }
}

/** Dibuja la pastilla con el camión que sigue seleccionado. */
function renderMiniPill() {
  const mini = document.getElementById('vp-mini');
  const v = vehicles.find(x => x.id === selectedId);
  if (!v) { mini.hidden = true; return; }

  const km = trailState.clean?.distanceKm;
  const detalle = km != null && trailState.clean?.points?.length
    ? `${km.toFixed(1)} km · ${trailState.clean.points.length} puntos`
    : 'recorrido en pantalla';

  mini.style.setProperty('--mini-color', colorForVehicle(v));
  mini.innerHTML =
    `<span class="vp-mini-dot">${icon('truck')}</span>` +
    `<span class="vp-mini-txt"><span>${escapeHtml(v.economic_number)}</span>` +
    `<span class="vp-mini-sub">${escapeHtml(detalle)}</span></span>` +
    `<span class="vp-mini-open">${icon('chevron_left')}</span>`;
}

window.minimizeVehiclePanel = function() {
  if (!selectedId) return;
  panelMinimizado = true;
  guardarMinimizado(true);
  document.getElementById('vehicle-panel').classList.remove('open');
  renderMiniPill();
  document.getElementById('vp-mini').hidden = false;
};

window.restoreVehiclePanel = function() {
  panelMinimizado = false;
  guardarMinimizado(false);
  document.getElementById('vp-mini').hidden = true;
  if (selectedId) document.getElementById('vehicle-panel').classList.add('open');
};

/* ══════════════════════════════════════
   INDICADORES DEL PANEL

   El anillo anterior usaba 138 como circunferencia, pero un radio de 22 da
   138.23. Al 100 % faltaba esa fracción y, con las puntas redondeadas, el
   círculo quedaba con una muesca visible: "lleno" no se veía lleno. Ahora la
   circunferencia se calcula y al llegar al 100 % se dibuja un aro completo sin
   discontinuidad.
══════════════════════════════════════ */
const GAUGE_R = 22;
const GAUGE_C = 2 * Math.PI * GAUGE_R;

function gaugeSvg(pct, color, centerText) {
  const value = Math.max(0, Math.min(100, Number(pct) || 0));
  const full  = value >= 99.5;
  const arc   = full
    ? `<circle cx="30" cy="30" r="${GAUGE_R}" fill="none" stroke="${color}" stroke-width="7"/>`
    : `<circle cx="30" cy="30" r="${GAUGE_R}" fill="none" stroke="${color}" stroke-width="7"
         stroke-dasharray="${((value/100)*GAUGE_C).toFixed(2)} ${GAUGE_C.toFixed(2)}"
         stroke-linecap="round" transform="rotate(-90 30 30)"/>`;
  return `<svg viewBox="0 0 60 60" role="img">
    <circle cx="30" cy="30" r="${GAUGE_R}" fill="none" stroke="#1a2540" stroke-width="7"/>
    ${full ? `<circle cx="30" cy="30" r="${GAUGE_R}" fill="${color}" opacity=".16"/>` : ''}
    ${arc}
    <text x="30" y="34" text-anchor="middle" font-size="${centerText.length > 4 ? 9 : 11}"
          font-weight="800" fill="#f1f5f9" font-family="Montserrat">${centerText}</text>
  </svg>`;
}

const CAP_COLOR = { vacio: '#64748b', algo_lleno: '#22c55e', medio: '#f59e0b', lleno: '#ef4444' };

function renderGauges(v) {
  const el = document.getElementById('vp-gauges');
  if (!el) return;
  const bat = Math.round(v._bat || 0);
  const cap = v._capPct ?? 0;
  const capColor = CAP_COLOR[v._capRaw] || '#f59e0b';
  el.innerHTML = `
    <div class="vp-gauge">${gaugeSvg(bat, fuelColor(bat), bat + '%')}
      <div class="vp-gauge-label">Batería</div></div>
    <div class="vp-gauge">${gaugeSvg(cap, capColor, cap + '%')}
      <div class="vp-gauge-label">${v._capLabel && v._capLabel !== '—' ? escapeHtml(v._capLabel) : 'Capacidad'}</div></div>
    <div class="vp-gauge">${gaugeSvg(v._routePct || 0, '#3b82f6', (v._routePct || 0) + '%')}
      <div class="vp-gauge-label">% Ruta</div></div>`;
}

/* ── Señal GSM y calidad de GPS ──
   GSM llega en dBm (−110 pésimo … −50 excelente). GPS llega como texto desde el
   firmware (no_fix / poor / fair / good / excellent); si falta, se estima con la
   precisión reportada en metros. */
const GPS_QUALITY = {
  excellent: { bars: 4, label: 'Excelente', color: '#22c55e' },
  good:      { bars: 3, label: 'Buena',     color: '#4ade80' },
  fair:      { bars: 2, label: 'Regular',   color: '#f59e0b' },
  poor:      { bars: 1, label: 'Pobre',     color: '#f97316' },
  no_fix:    { bars: 0, label: 'Sin señal', color: '#ef4444' },
};

function gsmLevel(dbm) {
  if (dbm == null) return { bars: 0, label: 'Sin dato', color: '#64748b', detail: '—' };
  const d = Number(dbm);
  const level = d >= -70 ? { bars: 4, label: 'Excelente', color: '#22c55e' }
              : d >= -85 ? { bars: 3, label: 'Buena',     color: '#4ade80' }
              : d >= -95 ? { bars: 2, label: 'Regular',   color: '#f59e0b' }
              : d >= -105 ? { bars: 1, label: 'Pobre',    color: '#f97316' }
              : { bars: 0, label: 'Muy pobre', color: '#ef4444' };
  return {
    ...level,
    detail: `${Math.round(d)} dBm`,
    hint: `Potencia de la señal celular: ${Math.round(d)} dBm (${level.label.toLowerCase()}). ` +
          'Por debajo de −100 dBm los envíos pueden retrasarse.',
  };
}

/* Dos cosas distintas que antes se mezclaban y sonaban contradictorias
   ("Excelente / sin precisión"):
     · CALIDAD  — qué tan bien fija posición el equipo (lo dice el firmware)
     · MARGEN   — cuántos metros de error reporta en esa lectura
   Un equipo puede tener fix excelente y no informar margen: son campos
   independientes, así que ahora se nombran como lo que son. */
function gpsLevel(quality, accuracy) {
  const margen = accuracy != null ? `±${Math.round(accuracy)} m` : 'margen no reportado';

  if (quality && GPS_QUALITY[quality]) {
    return {
      ...GPS_QUALITY[quality],
      detail: margen,
      hint: `Calidad de fijación reportada por el equipo: ${GPS_QUALITY[quality].label}. ` +
            (accuracy != null
              ? `Margen de error de la última lectura: ±${Math.round(accuracy)} m.`
              : 'El equipo no envió el margen de error de esta lectura.'),
    };
  }

  /* Sin calidad explícita se deduce del margen, y se dice que es deducida. */
  if (accuracy != null) {
    const a = Number(accuracy);
    const level = a <= 5  ? GPS_QUALITY.excellent
                : a <= 10 ? GPS_QUALITY.good
                : a <= 25 ? GPS_QUALITY.fair
                : a <= 60 ? GPS_QUALITY.poor
                : GPS_QUALITY.no_fix;
    return { ...level, detail: margen, hint: `Estimada a partir del margen de error (±${Math.round(a)} m); el equipo no reporta calidad.` };
  }

  return { bars: 0, label: 'Sin dato', color: '#64748b', detail: 'el equipo no reporta', hint: 'El dispositivo no ha enviado información de GPS.' };
}

const barsHtml = level =>
  `<div class="vp-bars" title="${level.label}">${[1,2,3,4]
    .map(i => `<div class="vp-bar" style="${i <= level.bars ? `background:${level.color}` : ''}"></div>`)
    .join('')}</div>`;

function renderSignals(v) {
  const el = document.getElementById('vp-signals');
  if (!el) return;
  const gsm = gsmLevel(v._gsm);
  const gps = gpsLevel(v._gpsQuality, v._accuracy);
  const row = (svg, name, level) => `
    <div class="vp-signal" title="${escapeHtml(level.hint || level.label)}">
      <span class="vp-signal-ico">${svg}</span>
      <span class="vp-signal-name">${name}</span>
      ${barsHtml(level)}
      <span class="vp-signal-val" style="color:${level.color}">${escapeHtml(level.label)}<br/>
        <span class="vp-signal-detail">${escapeHtml(level.detail)}</span></span>
    </div>`;
  el.innerHTML = row(icon('signal_cellular'), 'GSM', gsm) + row(icon('satellite'), 'GPS', gps);
}

/* ── SIDEBAR VEHÍCULOS ── */
function renderVehicles(list) {
  const n = document.getElementById('units-n'); if (n) n.textContent = list.length;
  const on = document.getElementById('units-open-n'); if (on) on.textContent = list.length;
  if (!document.getElementById('vehicles-list')) return;
  document.getElementById('vehicles-list').innerHTML = list.map(v => {
    const st = v._state || {};
    const chip = st.blocked ? `<span class="chip crit">${icon('construction')} Bloqueo</span>`
      : st.paused ? `<span class="chip warn">${icon('pause')} Pausa</span>`
      : v.status === 'maintenance' ? '<span class="chip serious">Taller</span>'
      : v.status === 'active' ? '<span class="chip good">Activo</span>' : '<span class="chip muted">Baja</span>';
    const since = st.blocked ? `Bloqueo de ruta · ${timeAgo(st.blockedSince)}` : st.paused ? `Pausado · ${timeAgo(st.pausedSince)}` : '';
    return `
    <div class="vcard ucard ${selectedId===v.id?'selected sel':''}" data-id="${v.id}" role="button" tabindex="0" onclick="openVehicleById('${v.id}')" onkeydown="if(event.key==='Enter')openVehicleById('${v.id}')">
      <div class="top"><span class="swatch" style="background:${escapeHtml(mapColorFor(v))}"></span><b>${escapeHtml(v.economic_number)}</b>${chip}</div>
      <div class="meta"><span>${escapeHtml(v.plates||'Sin placas')}</span><span title="Batería del rastreador"><span class="bar-track"><span class="bar-fill" style="width:${v._bat}%;background:${fuelColor(v._bat)}"></span></span>${v._bat}%</span>${since ? `<span class="warn-ink">${escapeHtml(since)}</span>` : ''}</div>
    </div>`;
  }).join('') || '<div class="empty">Ningún camión coincide con el filtro</div>';
}

/* Los tres filtros (estado, incidencia y búsqueda) se combinan en lugar de
   pisarse: antes cada uno reemplazaba la lista completa. */
let statusFilter = 'all';
let searchQuery  = '';

function statusFilterMatch(v) {
  if (statusFilter === 'active') return v.status === 'active';
  if (statusFilter === 'averia') return v.status === 'maintenance' || v.status === 'inactive';
  return true;
}
function searchMatch(v) {
  if (!searchQuery) return true;
  const q = searchQuery;
  return v.economic_number.toLowerCase().includes(q) || (v.plates && v.plates.toLowerCase().includes(q));
}
function refreshVehicleList() {
  renderVehicles(visibleVehicles().filter(searchMatch));
}

window.filterVehicles = function(type, btn) {
  document.querySelectorAll('.ftab').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  statusFilter = type;
  refreshVehicleList();
};

document.getElementById('search-input')?.addEventListener('input', function() {
  searchQuery = this.value.trim().toLowerCase();
  refreshVehicleList();
});

/* ── CARGA DESDE SUPABASE ── */
let _routesByVehicle = {};
let _crewByVehicle   = {};

/* Combina vehículo + telemetría conservando lo que el recorrido en vivo ya
   haya actualizado (batería, capacidad, señales del último ping). */
function mergeVehicle(v, t, previous) {
  const prev = previous || {};
  return {
    ...v,
    _bat:        t ? (t.battery_pct ?? 0) : (prev._bat ?? 0),
    _gsm:        t ? (t.gsm_signal_dbm ?? null) : (prev._gsm ?? null),
    _ts:         t ? (t.timestamp ?? prev._ts ?? null) : (prev._ts ?? null),
    _lat:        t ? t.lat : (prev._lat ?? null),
    _lng:        t ? t.lng : (prev._lng ?? null),
    _capPct:     t ? capacityPct(t.truck_capacity) : (prev._capPct ?? 0),
    _capRaw:     t ? t.truck_capacity : (prev._capRaw ?? null),
    _capLabel:   t ? capacityLabel(t.truck_capacity) : (prev._capLabel ?? '—'),
    _gpsQuality: t ? (t.gps_quality ?? prev._gpsQuality ?? null) : (prev._gpsQuality ?? null),
    _accuracy:   t ? (t.accuracy ?? prev._accuracy ?? null) : (prev._accuracy ?? null),
    _routePct:   prev._routePct ?? 0,
    _state:      prev._state,
    _driverName: null,
    _routeName:  null,
  };
}

/* ══════════════════════════════════════
   CARGA PROGRESIVA

   Antes se esperaba a que terminaran las CINCO consultas antes de pintar nada,
   así que la más lenta (los eventos, que recorren gps_logs) marcaba el tiempo
   de arranque de toda la página. Ahora la lista y los marcadores salen en
   cuanto llegan vehículos y telemetría, y el resto se va rellenando solo.
══════════════════════════════════════ */
let _loadSeq = 0;

async function loadMapData({ initial = false } = {}) {
  const seq = ++_loadSeq;
  const outdated = () => seq !== _loadSeq;   // una recarga más nueva manda

  /* ── Primer bloque: lo imprescindible para ver el mapa ── */
  try {
    const [vehs, telem] = await Promise.all([getVehicles(), getTelemetry()]);
    if (outdated()) return;

    const before = new Map(vehicles.map(v => [v.id, v]));
    vehicles = vehs.map(v => mergeVehicle(v, telem.find(r => r.vehicle_id === v.id), before.get(v.id)));
    applyIncidentState();

    renderIncidentFilters();
    renderAlertStrip();
    refreshVehicleList();
    fillAiVehicleSelect();
    placeMarkers();
    checkProximity();
  } catch (err) {
    console.error('[map]', err);
    showToast('No se pudieron cargar los vehículos', 'error');
  } finally {
    /* El velo de carga se quita aquí, no al final: el resto llega después y no
       tiene por qué mantener la pantalla en blanco. */
    window.hidePageLoader?.();
  }

  /* ── Segundo bloque: enriquecimiento, cada uno por su cuenta ── */
  const tasks = [
    getRoutesByVehicle().then(r => { if (!outdated()) _routesByVehicle = r; }),
    fetchRoutePlans()
      .then(p => { if (outdated()) return; plans = p; renderPlans(); checkProximity(); })
      .catch(err => console.warn('[zonas]', err.message || err)),
    getVehicleCrew().then(crew => {
      if (outdated()) return;
      _crewByVehicle = crew.reduce((acc, c) => { (acc[c.vehicle_id] = acc[c.vehicle_id] || []).push(c); return acc; }, {});
    }),
    getFleetEvents().then(events => {
      if (outdated()) return;
      fleetEvents = events;
      eventsByVehicle = groupByVehicle(events);
      applyIncidentState();
      renderIncidentFilters();
      renderAlertStrip();
      refreshVehicleList();
      renderEventTypeOptions();
      renderEventsList();
      refreshMarkerAlerts();
    }),
  ];
  const results = await Promise.allSettled(tasks);
  const failed = results.filter(r => r.status === 'rejected');
  if (failed.length && initial) {
    console.error('[map] datos secundarios', failed.map(f => f.reason));
    showToast('Algunos datos no se pudieron actualizar', 'warn');
  }
}

/* Refresca solo el aspecto de los marcadores (alertas), sin recrearlos. */
function refreshMarkerAlerts() {
  Object.keys(markers).forEach(id => updateMarkerAppearance(id, id === selectedId));
}

/* ══════════════════════════════════════
   MOVIMIENTO EN VIVO DE LOS MARCADORES

   El refresco general va cada 30 s porque arrastra recolecciones, cuadrillas y
   eventos. Mover un camión no necesita nada de eso, así que la posición se
   sigue por su cuenta y mucho más seguido.

   El salto no es instantáneo: se interpola en medio segundo para que el ojo
   siga al camión en lugar de verlo teletransportarse.
══════════════════════════════════════ */
const MOVE_ANIM_MS = 600;
const _moveAnims = {};

function animateMarkerTo(vehicleId, lng, lat) {
  const m = markers[vehicleId];
  if (!m) return;

  if (_moveAnims[vehicleId]) cancelAnimationFrame(_moveAnims[vehicleId].raf);
  const desde = m.marker.getLngLat();
  const t0 = performance.now();

  /* Un salto enorme casi siempre es una lectura corrupta o el primer fix del
     día: ahí conviene colocar el marcador de golpe, no pasearlo por el mapa. */
  if (Math.abs(desde.lng - lng) > 0.05 || Math.abs(desde.lat - lat) > 0.05) {
    m.marker.setLngLat([lng, lat]);
    return;
  }

  const paso = (ahora) => {
    const k = Math.min(1, (ahora - t0) / MOVE_ANIM_MS);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;   // easeInOutQuad
    m.marker.setLngLat([desde.lng + (lng - desde.lng) * e, desde.lat + (lat - desde.lat) * e]);
    if (k < 1) _moveAnims[vehicleId] = { raf: requestAnimationFrame(paso) };
    else delete _moveAnims[vehicleId];
  };
  _moveAnims[vehicleId] = { raf: requestAnimationFrame(paso) };
}

function applyFleetMovement(cambios) {
  let algunoNuevo = false;

  cambios.forEach(({ vehicle_id, lat, lng, row }) => {
    const v = vehicles.find(x => x.id === vehicle_id);
    if (!v) return;

    v._lat = lat; v._lng = lng;
    if (row.timestamp) v._ts = row.timestamp;
    if (row.battery_pct != null)    v._bat = Math.round(row.battery_pct);
    if (row.gsm_signal_dbm != null) v._gsm = row.gsm_signal_dbm;
    if (row.gps_quality != null)    v._gpsQuality = row.gps_quality;
    if (row.truck_capacity) {
      v._capRaw = row.truck_capacity;
      v._capPct = capacityPct(row.truck_capacity);
      v._capLabel = capacityLabel(row.truck_capacity);
    }

    if (markers[vehicle_id]) animateMarkerTo(vehicle_id, lng, lat);
    else algunoNuevo = true;      // aún sin marcador: hay que crearlo

    if (selectedId === vehicle_id) { renderGauges(v); renderSignals(v); }
  });

  checkProximity();

  /* Solo se rehace la capa si apareció un camión que antes no tenía posición. */
  if (algunoNuevo) placeMarkers();
  else updateOffscreenPins();
}

async function refreshNotifications() {
  try {
    window.renderNotifications?.(await getNotifications());
  } catch (err) { console.error('[notifications]', err); }
}

/* ══════════════════════════════════════
   NUEVA RUTA  (manual + trazo automático)

   El botón "Nueva ruta" solo mostraba un toast. Ahora abre un formulario real
   que escribe en la tabla `routes`, y que además puede generar el trazo a
   partir de las calles reales del área.

   El modelo de IA todavía no existe: mientras no se capture la URL del
   servicio, el trazo lo produce una heurística local y la interfaz lo dice
   con todas sus letras. Ver ai-routing.js y AI_RUTAS.md.
══════════════════════════════════════ */

const $id = id => document.getElementById(id);

/* ══════════════════════════════════════
   NUEVA RUTA — UNA SOLA PESTAÑA
   Zona → «con aprendizaje» o «automática con IA» → inicio y fin → guardar.
   La IA y OSRM usan la sesión iniciada: no hay claves que teclear.
══════════════════════════════════════ */
let routeMode = null;   // 'learning' | 'ai' | null

let routeToRedesign = null;
function redesignRoute(route) {
  resetRouteModal();
  openRouteModal();
  routeToRedesign = route;
  $id('route-editor-title').textContent = 'Rediseñar ' + route.name;
  $id('nr-name').value = route.name;
  $id('nr-desc').value = route.description || '';
  $id('pl-vehicle').value = route.vehicle_id || '';
  $id('nr-service').value = route.service_kind || 'public';
  $id('nr-area').value = route.area_kind || 'urban';
  $id('nr-steep').checked = route.has_steep_terrain;
  $id('nr-narrow').checked = route.has_narrow_alleys;
  $id('ln-enabled').checked = route.learning_enabled;
  const col = $id('pl-color');
  if (route.color && col) { col.value = route.color; col.dispatchEvent(new Event('input')); }
  const ring = route.zone_geojson?.coordinates?.[0];
  if (ring) { plan.zone = ring; plan.ring = ring.slice(0,-1); }
  plan.start = route.start_geojson?.coordinates || null;
  plan.end = route.end_geojson?.coordinates || null;
  renderPlanDraft(); updatePlanInfo();
}
function openRouteModal() {
  fillPlanVehicleSelect();
  $id('route-modal').classList.add('open');
}
function closeRouteModal() {
  $id('route-modal').classList.remove('open');
  cancelAreaDraw({ silent: true });
  resetRouteModal();   // no deja la zona ni el trazo pintados sobre el mapa
}
window.openRouteModalForVehicle = function() {
  fillPlanVehicleSelect();
  if (selectedId) $id('pl-vehicle').value = selectedId;
  openRouteModal();
};

function fillAiVehicleSelect() { fillPlanVehicleSelect(); }

window.cancelAreaDraw = function() {
  if (planPick) cancelPlanPick();
};

function setRouteMode(mode) {
  routeMode = mode;
  document.querySelectorAll('input[name="pl-mode"]').forEach(r => { r.checked = r.value === mode; });
  $id('pl-mode-learning').hidden = mode !== 'learning';
  $id('pl-mode-ai').hidden = mode !== 'ai';
  $id('pl-learn-row').hidden = !mode;
}

const routeSourceLabel = () => (
  plan.source === 'learning' ? 'aprendido del GPS' :
  plan.source === 'ai'       ? 'generado por la IA' :
  municipalData.sb.isDemo ? 'Demostración en línea recta a 15 km/h. Sin ajuste a calles.' :
  plan.source === 'osrm'     ? 'sugerido con OSRM' : 'inicio y fin manuales');

function vehicleLabel(id) {
  const v = vehicles.find(x => x.id === id);
  return v ? v.economic_number : 'sin camión';
}

function fitToRing(ring) {
  if (!mapLoaded || !ring?.length) return;
  const lngs = ring.map(p => p[0]), lats = ring.map(p => p[1]);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 80 });
}

/* ── Con aprendizaje: ruta, zona propia y línea del tiempo desde el GPS ── */
async function learnFromTruck(btn) {
  const info = $id('ln-info');
  const vehicleId = $id('pl-vehicle').value;
  if (!vehicleId) {
    info.textContent = 'Elige primero el camión asignado.';
    showToast('Elige el camión asignado', 'warn');
    return;
  }
  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Aprendiendo del GPS…';
  info.textContent = 'Descargando el recorrido del camión…';
  try {
    const r = await learnFromGps({ vehicleId, zone: plan.zone, start: plan.start, end: plan.end });
    const km2 = r.areaKm2 ?? ringAreaKm2(r.ring);
    if (km2 > MAX_ZONE_KM2 || km2 < MIN_ZONE_KM2) {
      throw new Error(`La zona aprendida mide ${fmtArea(km2)}; debe estar entre ${fmtArea(MIN_ZONE_KM2)} y ${MAX_ZONE_KM2} km². El recorrido del camión es demasiado ${km2 > MAX_ZONE_KM2 ? 'extenso' : 'corto'}.`);
    }
    Object.assign(plan, {
      ring: r.ring.slice(0, -1), zone: r.ring,
      start: r.route[0], end: r.route[r.route.length - 1],
      route: { type: 'LineString', coordinates: r.route },
      baseCoords: r.route, timeline: r.timeline, timelineFull: r.timeline, source: 'learning', mode: 'manual', aiPlan: null,
      baseMetrics: { distanceMeters: r.distanceM, durationSeconds: r.durationS },
      metrics: { distanceMeters: r.distanceM, durationSeconds: r.durationS, insideRatio: 1 },
    });
    if (!$id('nr-name').value.trim()) {
      $id('nr-name').value = `Ruta ${vehicleLabel(vehicleId)} · aprendida ${new Date(r.day + 'T12:00:00').toLocaleDateString('es-MX')}`;
    }
    renderPlanDraft(); updatePlanInfo(); fitToRing(plan.zone);
    info.innerHTML = `${icon('check_circle', { cls: 'ic-green' })} Aprendido del <strong>${escapeHtml(r.day)}</strong> · ` +
      `${r.readings} lecturas · <strong>${(r.distanceM / 1000).toFixed(2)} km</strong>` +
      `${r.daysUsed > 1 ? ` · horario con la mediana de ${r.daysUsed} días` : ' · horario de un solo día (mejora con más días)'}` +
      `<br/>${r.zoneKind === 'dibujada' ? `Entre tu inicio y tu fin, dentro de la zona que dibujaste (${Math.round(r.insideRatio * 100)} % dentro).` : `Zona propia: ${fmtArea(r.areaKm2)} (${r.zoneKind === 'contorno' ? 'sigue las calles del recorrido' : 'envuelve el recorrido'}). Puedes redibujarla o mover el inicio y el fin: la ruta se ajusta.`}` +
      `${Math.max(r.startOffM, r.endOffM) > 60 ? `<br/>${icon('warning', { cls: 'ic-yellow' })} Tu ${r.startOffM >= r.endOffM ? 'inicio' : 'fin'} queda a ${Math.max(r.startOffM, r.endOffM)} m del recorrido aprendido; se une con una línea recta. Acércalo a una calle por donde pasa el camión.` : ''}` +
      `<br/>${r.snapped ? 'Ajustada a las calles con el OSRM local.' : `${icon('warning', { cls: 'ic-yellow' })} No se pudo ajustar a las calles${r.snapNote ? ' (' + escapeHtml(r.snapNote) + ')' : ''}: es el trazo GPS.`}` +
      `${r.truncated ? `<br/>${icon('warning', { cls: 'ic-yellow' })} Había más lecturas de las que se pudieron descargar; se usó lo más reciente.` : ''}`;
    showToast('Ruta aprendida del recorrido del camión', 'success');
  } catch (err) {
    console.error('[learn]', err);
    info.innerHTML = `${icon('error', { cls: 'ic-red' })} ${escapeHtml(err.message)}`;
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}

/* ── Automática con IA: calles de la zona → recorrido ── */
async function generateAiForZone(btn) {
  const info = $id('ai-info');
  if (!plan.zone) {
    info.textContent = 'Primero dibuja la zona (paso 1).';
    showToast('Primero dibuja la zona', 'warn');
    return;
  }
  if (!plan.start || !plan.end) {
    info.textContent = 'Marca el inicio y el fin (paso 2): la ruta se calcula entre esos dos puntos.';
    showToast('Marca el inicio y el fin antes de generar la ruta', 'warn');
    return;
  }
  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Consultando la IA…';
  /* Mientras la IA calcula (5 a 20 s) se ve cuánto lleva; si se reconecta, lo dice. */
  const t0 = Date.now();
  let fase = 'Tomando las calles del OSRM local y calculando el recorrido';
  const pintarEspera = () => { info.textContent = `${fase}… ${Math.round((Date.now() - t0) / 1000)} s`; };
  pintarEspera();
  const reloj = setInterval(pintarEspera, 1000);
  try {
    const v = vehicles.find(x => x.id === $id('pl-vehicle').value) || null;
    const r = await generateAiRoute({
      ring: plan.zone, start: plan.start, end: plan.end, vehicle: v,
      routeType: legacyRouteType(),
      avoidNarrow: $id('nr-narrow').checked,
      avoidSteep: $id('nr-steep').checked,
      coverage: Number($id('ai-cov').value) / 100,
      onStatus: msg => { fase = msg; pintarEspera(); },
    });
    clearInterval(reloj);
    const mt = r.metrics;
    const seconds = mt ? mt.minutos_camion * 60 : r.distanceM / 4;
    Object.assign(plan, {
      route: { type: 'LineString', coordinates: r.route },
      baseCoords: r.route, timeline: null, timelineFull: null, source: 'ai', mode: 'manual',
      aiStats: { coverage: mt?.cobertura_pct ?? r.coverage, outsideMaxM: r.outsideMaxM, withinTolerance: r.withinTolerance },
      aiPlan: normalizePlan({ coordinates: r.route, steps: r.steps, metrics: mt, skipped: r.skipped, notes: r.notes }),
      baseMetrics: { distanceMeters: r.distanceM, durationSeconds: seconds },
      metrics: { distanceMeters: r.distanceM, durationSeconds: seconds, insideRatio: r.insideRatio },
    });
    if (!$id('nr-name').value.trim()) $id('nr-name').value = `Ruta IA ${vehicleLabel($id('pl-vehicle').value)} · ${new Date().toLocaleDateString('es-MX')}`;
    renderPlanDraft(); updatePlanInfo();
    const badge = r.source === 'ia'
      ? `<span class="ai-badge ia">${icon('robot')} Generado por IA</span>`
      : `<span class="ai-badge heur">${icon('settings')} Heurística local (sin IA)</span>`;
    const warn = r.withinTolerance === false ? `<br/>${icon('warning', { cls: 'ic-yellow' })} Se sale hasta ${r.outsideMaxM} m de la zona (tolerancia 100 m): es lo más corto que permiten las calles y sus sentidos.` : '';
    info.innerHTML = `${badge}<div style="margin-top:8px"><span class="ai-k">Distancia:</span> <strong>${(r.distanceM / 1000).toFixed(2)} km</strong>` +
      `${mt ? ` · <span class="ai-k">Tiempo:</span> <strong>~${mt.minutos_camion} min</strong> · <span class="ai-k">Giros:</span> <strong>${mt.giros}</strong> · <span class="ai-k">Vueltas en U:</span> <strong>${mt.vueltas_u_prohibidas}</strong>${mt.ascenso_m != null ? ` · <span class="ai-k">Sube:</span> <strong>${mt.ascenso_m} m</strong>` : ''}` : ''}` +
      `${!mt && r.coverage != null ? ` · <span class="ai-k">Cobertura:</span> <strong>${r.coverage} %</strong> de las calles` : ''}` +
      `${r.outsideMaxM != null ? ` · <span class="ai-k">Fuera de la zona:</span> máx. ${r.outsideMaxM} m` : ''}` +
      `${r.fromOsrm ? '<br/>Calles, sentidos y enlaces del OSRM local (sin líneas rectas).' : ''}${warn}` +
      `${r.notes ? `<br/><span class="ai-k">Notas:</span> ${escapeHtml(r.notes)}` : ''}</div>`;
    showToast(r.source === 'ia' ? 'Ruta generada por la IA' : 'Trazo generado localmente', 'success');
  } catch (err) {
    clearInterval(reloj);
    console.error('[ai-route]', err);
    info.innerHTML = `${icon('error', { cls: 'ic-red' })} ${escapeHtml(err.message)}`;
  } finally {
    clearInterval(reloj);
    btn.disabled = false;
    btn.textContent = original;
  }
}

/* Tipo de ruta anterior (route_type) a partir de servicio y zona: lo siguen usando la IA y el tonelaje. */
function legacyRouteType() {
  if ($id('nr-service').value === 'commercial') return 'commercial';
  return $id('nr-area').value === 'rural' ? 'rural' : 'residential';
}

/* ── Guardar ── */
async function saveRoute(btn) {
  const name = $id('nr-name').value.trim();
  if (!name) { showToast('El nombre de la ruta es obligatorio', 'warn'); $id('nr-name').focus(); return; }
  if (!plan.zone) { showToast('Dibuja la zona o aprende del recorrido del camión primero', 'warn'); return; }
  if (!plan.route || !plan.start || !plan.end) { showToast('Falta el inicio, el fin o el recorrido de la zona', 'warn'); return; }

  btn.disabled = true;
  const originalLabel = btn.textContent;
  btn.textContent = 'Guardando…';
  try {
    await saveRoutePlan({
      id: routeToRedesign?.id, expected: routeToRedesign?.updated_at, name,
      vehicleId: $id('pl-vehicle').value,
      ring: plan.zone,
      color: plan.color,
      start: plan.start,
      end: plan.end,
      routeGeometry: plan.route,
      mode: plan.source === 'osrm' ? 'osrm' : 'manual',
      description: $id('nr-desc').value.trim(),
      routeType: legacyRouteType(),
      service: $id('nr-service').value, area: $id('nr-area').value,
      extras: {
        mode: plan.source === 'learning' ? 'learning' : plan.source === 'ai' ? 'ai' : 'predefined',
        learning: $id('ln-enabled').checked, timeline: plan.timeline,
        ai_plan: plan.source === 'ai' && plan.aiPlan ? packAiPlan(plan.aiPlan) : null,
        steep: $id('nr-steep').checked, narrow: $id('nr-narrow').checked,
      },
    });
    closeRouteModal();
    showToast('Ruta y geocerca guardadas', 'success');
    loadMapData();
  } catch (err) {
    console.error('[saveRoutePlan]', err);
    showToast(planSaveError(err), 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = originalLabel;
  }
}

function resetRouteModal() {
  routeToRedesign = null;
  $id('route-editor-title').textContent = 'Nueva ruta';
  ['nr-name', 'nr-desc'].forEach(id => { $id(id).value = ''; });
  $id('nr-steep').checked = false;
  $id('nr-narrow').checked = false;
  $id('nr-service').value = 'public';
  $id('nr-area').value = 'urban';
  $id('ln-enabled').checked = true;
  $id('ln-info').textContent = 'Elige un camión y pulsa el botón.';
  $id('ai-info').textContent = 'Dibuja la zona y pulsa el botón.';
  setRouteMode(null);
  resetPlan();
}

/* ── Cableado del modal ── */
/* Barra de desplazamiento del reproductor: arrastrar pausa y recoloca. */
function initPlaybackControls() {
  const scrub = document.getElementById('pb-scrub');
  scrub.addEventListener('input', () => {
    if (!pb.playback) return;
    pausePlay();
    pb.elapsed = (Number(scrub.value) / 1000) * pb.playback.duration;
    renderPlaybackFrame();
  });
  /* Si el usuario mueve el mapa a mano, la cámara deja de perseguir al camión. */
  map.on('dragstart', () => { pb.following = false; });
  document.addEventListener('keydown', e => {
    if (document.getElementById('playbar').hidden) return;
    if (e.target.matches('input, textarea, select')) return;
    if (e.code === 'Space') { e.preventDefault(); window.togglePlay(); }
    if (e.key === 'Escape') window.closePlayback();
  });
}

function initRouteModal() {
  $id('btn-new-route').addEventListener('click', openRouteModal);
  $id('route-modal').addEventListener('click', e => {
    if (e.target.id === 'route-modal' || e.target.dataset.closeRoute) closeRouteModal();
  });
  $id('osrm-modal').addEventListener('click', e => {
    if (e.target.id === 'osrm-modal' || e.target.dataset.closeOsrm) closeOsrmModal();
  });
  document.querySelectorAll('input[name="pl-mode"]').forEach(r => r.addEventListener('change', () => setRouteMode(r.value)));
  $id('ln-learn-btn').addEventListener('click', e => learnFromTruck(e.currentTarget));
  $id('ai-generate-btn').addEventListener('click', e => generateAiForZone(e.currentTarget));
  $id('nr-save-btn').addEventListener('click', e => saveRoute(e.currentTarget));
  initPlanUI();
  $id('ev-type-filter').addEventListener('change', e => { evTypeFilter = e.target.value; renderEventsList(); });

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (planPick) { window.cancelAreaDraw(); return; }
    if ($id('osrm-modal').classList.contains('open')) { closeOsrmModal(); return; }
    if ($id('route-modal').classList.contains('open')) { closeRouteModal(); return; }
    /* Con el panel abierto, Escape lo minimiza en vez de cerrarlo: es lo que
       se suele querer, y cerrar del todo sigue a un clic. */
    if ($id('vehicle-panel').classList.contains('open')) window.minimizeVehiclePanel();
  });
}

/* ══════════════════════════════════════
   PLANEACIÓN POR ZONA
   Zona (polígono) + color + camión + inicio/fin + recorrido por calles (OSRM).
   Se guarda con la función save_route_plan de Supabase (requiere sesión).
   Las rutas guardadas se pintan en el mapa, se atenúan al seleccionar otro
   camión y avisan cuando su camión se acerca (≤ 100 m) o entra a la zona.
══════════════════════════════════════ */
const PLAN_COLORS = ['#4F8CFF', '#22C55E', '#F59E0B', '#EF4444', '#A855F7', '#06B6D4', '#EC4899', '#84CC16'];
const LS_PLANS_VISIBLE = 'rl_plans_visible';
const MAX_ZONE_KM2 = 50;
const MIN_ZONE_KM2 = 0.0005;

let plans = [];
let plansVisible = (() => { try { return localStorage.getItem(LS_PLANS_VISIBLE) !== '0'; } catch { return true; } })();
const plan = {
  ring: [], zone: null, start: null, end: null, route: null, metrics: null, mode: 'manual', color: PLAN_COLORS[0],
  source: null,        // 'learning' | 'ai' | 'osrm' | null
  baseCoords: null,    // ruta aprendida o de IA a la que se ajustan inicio, fin y zona
  baseMetrics: null, timeline: null, timelineFull: null, prevZone: null, aiStats: null,
  aiPlan: null,        // recorrido de la IA listo para animar / imprimir (normalizePlan)
};
let planPick = null;   // 'zone' | 'start' | 'end' | null

const routeWatcher = createRouteWatcher({
  persist: applyRouteChange,
  logEvent: logRouteEvent,
  fetchRoutes: (points, opts) => fetchOSRMRoutes(points, opts),
  notify: (msg, kind) => showToast(msg, kind),
  reload: () => loadMapData(),
});

function checkProximity() {
  try {
    evaluateProximity({
      vehicles, plans,
      notify: (title, msg, kind) => showToast(`${title}. ${msg}`, kind),
    });
  } catch (err) { console.warn('[proximidad]', err); }
  try { routeWatcher.tick(vehicles, plans); } catch (err) { console.warn('[rutas]', err); }
}

const planColorExpr = () => ['coalesce', ['get', 'color'], '#4F8CFF'];

function setupPlanLayers() {
  ['plans-zones', 'plans-routes', 'plan-draft', 'plan-route', 'plan-points']
    .forEach(id => map.addSource(id, { type: 'geojson', data: EMPTY_FC }));

  map.addLayer({ id: 'plans-zones-fill', type: 'fill', source: 'plans-zones',
    paint: { 'fill-color': planColorExpr(), 'fill-opacity': 0.14 } });
  map.addLayer({ id: 'plans-zones-line', type: 'line', source: 'plans-zones',
    paint: { 'line-color': planColorExpr(), 'line-width': 2.2 } });
  map.addLayer({ id: 'plans-routes-line', type: 'line', source: 'plans-routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': planColorExpr(), 'line-width': 4, 'line-opacity': 0.9 } });

  map.addLayer({ id: 'plan-draft-fill', type: 'fill', source: 'plan-draft',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': planColorExpr(), 'fill-opacity': 0.18 } });
  map.addLayer({ id: 'plan-draft-line', type: 'line', source: 'plan-draft',
    filter: ['!=', ['geometry-type'], 'Point'],
    paint: { 'line-color': planColorExpr(), 'line-width': 2.5, 'line-dasharray': [2, 1.5] } });
  map.addLayer({ id: 'plan-draft-vertex', type: 'circle', source: 'plan-draft',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-width': 2, 'circle-stroke-color': planColorExpr() } });
  map.addLayer({ id: 'plan-route-line', type: 'line', source: 'plan-route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': planColorExpr(), 'line-width': 5, 'line-opacity': 0.95 } });
  map.addLayer({ id: 'plan-points-dot', type: 'circle', source: 'plan-points',
    paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' } });

  map.on('click', 'plans-zones-fill', e => {
    if (planPick) return;
    const f = e.features?.[0];
    const p = f && plans.find(x => x.id === f.properties.id);
    if (!p) return;
    const v = vehicles.find(x => x.id === p.vehicle_id);
    new maplibregl.Popup({ className: 'rl-popup', maxWidth: '300px', offset: 8 })
      .setLngLat(e.lngLat)
      .setHTML(planPopupHtml(p, v))
      .addTo(map);
  });
}

const planModeLabel = p => (
  p.route_mode === 'learning' ? 'con aprendizaje' :
  p.route_mode === 'ai' ? 'generada por IA' :
  p.planning_mode === 'osrm' ? 'sugerida con OSRM' : 'inicio y fin manuales');

/* Tarjeta del texto flotante: datos de la ruta, horario aprendido e interruptor de
   aprendizaje (este último sólo si la migración 006 ya está aplicada). */
function planPopupHtml(p, v) {
  const hasTimeline = !!p.timeline?.points?.length;
  const on = p.learning_enabled === true;
  const minutes = hasTimeline ? Math.max(1, Math.round((p.timeline.endS - p.timeline.startS) / 60)) : null;
  const cell = (k, val) => `<div><div class="rl-pop-k">${k}</div><div class="rl-pop-v">${val}</div></div>`;
  return `<div class="rl-pop-title">${escapeHtml(p.name)}</div>` +
    `<div class="rl-pop-sub">${escapeHtml(v?.economic_number || 'Sin camión')}<span class="rl-chip">${planModeLabel(p)}</span></div>` +
    `<div class="rl-pop-grid">` +
      cell('Distancia', p.distance_km != null ? `${Number(p.distance_km).toFixed(2)} km` : '—') +
      cell('Duración', minutes ? `${minutes} min` : '—') +
      cell('Sale', hasTimeline ? fmtClock(p.timeline.startS) : '—') +
      cell('Termina', hasTimeline ? fmtClock(p.timeline.endS) : '—') +
    `</div>` +
    (hasTimeline ? `<div class="rl-pop-note">Horario aprendido de ${p.timeline.days} día${p.timeline.days === 1 ? '' : 's'} de datos.</div>` : '') +
    (p.route_mode ? `<div class="rl-pop-foot"><span>Aprendizaje <span class="rl-chip ${on ? 'on' : 'off'}">${on ? 'Activo' : 'Apagado'}</span></span>` +
      `<button type="button" class="rl-pop-btn" onclick="toggleLearning('${p.id}')">${on ? 'Apagar' : 'Activar'}</button></div>` : '') +
    (p.last_change_at ? `<div class="rl-pop-note">Último cambio: ${new Date(p.last_change_at).toLocaleString('es-MX')}</div>` : '') +
    (p.route_geojson?.coordinates?.length > 1 ? `<div class="rl-pop-foot"><span>Recorrido</span><button type="button" class="rl-pop-btn" onclick="viewSavedRoute('${p.id}')">Ver recorrido</button></div>` : '');
}

/* «Ver recorrido» de una ruta ya guardada: con sus indicaciones si se guardaron (SQL 009) y, si no, con los giros del trazo. */
window.viewSavedRoute = async function(id) {
  const p = plans.find(x => x.id === id);
  const coords = p?.route_geojson?.coordinates;
  if (!coords || coords.length < 2) { showToast('Esta ruta no tiene un trazo que recorrer', 'warn'); return; }
  document.querySelectorAll('.maplibregl-popup').forEach(el => el.remove());
  const stored = await fetchRouteAiPlan(id);
  const v = vehicles.find(x => x.id === p.vehicle_id);
  try {
    openRoutePlayer({ map, plan: unpackAiPlan(stored, coords), title: p.name, subtitle: v ? `Camión ${v.economic_number}` : 'Sin camión',
      color: p.color || '#4F8CFF', zone: p.zone_geojson?.coordinates?.[0] || null });
  } catch (err) { showToast(err.message, 'error'); }
};

window.toggleLearning = async function(id) {
  const p = plans.find(x => x.id === id);
  if (!p) return;
  const next = !p.learning_enabled;
  try {
    await setLearningEnabled(id, next);
    document.querySelectorAll('.maplibregl-popup').forEach(el => el.remove());
    showToast(next ? 'Aprendizaje activado: la ruta puede ajustarse sola' : 'Aprendizaje apagado: se conserva la ruta predeterminada', 'success');
    loadMapData();
  } catch (err) { showToast(err.message || 'No se pudo cambiar el aprendizaje', 'error'); }
};

function plansFeatures() {
  const zones = [], routes = [];
  plans.forEach(p => {
    const props = { id: p.id, name: p.name, color: p.color || '#4F8CFF', vehicle_id: p.vehicle_id || '' };
    if (p.zone_geojson) zones.push({ type: 'Feature', properties: props, geometry: p.zone_geojson });
    if (p.route_geojson) routes.push({ type: 'Feature', properties: props, geometry: p.route_geojson });
  });
  return { zones, routes };
}

/* Con un camión seleccionado, sus zonas resaltan y las demás se atenúan. */
function applyPlanFocus() {
  if (!mapLoaded || !map.getLayer('plans-zones-fill')) return;
  const sel = selectedId || null;
  const dim = (hi, lo) => sel ? ['case', ['==', ['get', 'vehicle_id'], sel], hi, lo] : hi;
  map.setPaintProperty('plans-zones-fill', 'fill-opacity', dim(0.2, 0.05));
  map.setPaintProperty('plans-zones-line', 'line-opacity', dim(1, 0.25));
  map.setPaintProperty('plans-routes-line', 'line-opacity', dim(0.95, 0.2));
}

function renderPlans() {
  if (!mapLoaded) return;
  const { zones, routes } = plansFeatures();
  setSource('plans-zones', plansVisible ? { type: 'FeatureCollection', features: zones } : EMPTY_FC);
  setSource('plans-routes', plansVisible ? { type: 'FeatureCollection', features: routes } : EMPTY_FC);
  applyPlanFocus();
  /* Sin camiones con GPS (p. ej. un municipio que apenas empieza), la primera vista encuadra
     las zonas de sus rutas en lugar de quedarse en el centro fijo de Sahuayo. */
  if (!hasFittedBounds && zones.length && !vehicles.some(hasPosition)) {
    const pts = zones.flatMap(f => f.geometry?.type === 'Polygon' ? f.geometry.coordinates[0] : []);
    if (pts.length) {
      const lngs = pts.map(c => c[0]), lats = pts.map(c => c[1]);
      map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 60, duration: 0 });
      hasFittedBounds = true;
    }
  }
  $id('btn-plans')?.classList.toggle('active', plansVisible);
}

window.togglePlans = function() {
  plansVisible = !plansVisible;
  try { localStorage.setItem(LS_PLANS_VISIBLE, plansVisible ? '1' : '0'); } catch { /* modo privado */ }
  renderPlans();
  showToast(plansVisible ? `${plans.length} zona${plans.length === 1 ? '' : 's'} en pantalla` : 'Zonas ocultas', 'info');
};

/* ── Borrador (lo que se está dibujando) ── */
function renderPlanDraft() {
  if (!mapLoaded) return;
  const color = plan.color;
  const feats = [];
  const pts = plan.ring;
  if (plan.zone) feats.push({ type: 'Feature', properties: { color }, geometry: { type: 'Polygon', coordinates: [plan.zone] } });
  else if (pts.length >= 3) feats.push({ type: 'Feature', properties: { color }, geometry: { type: 'Polygon', coordinates: [closeRing(pts)] } });
  else if (pts.length === 2) feats.push({ type: 'Feature', properties: { color }, geometry: { type: 'LineString', coordinates: pts } });
  if (!plan.zone) pts.forEach(p => feats.push({ type: 'Feature', properties: { color }, geometry: { type: 'Point', coordinates: p } }));
  setSource('plan-draft', { type: 'FeatureCollection', features: feats });

  setSource('plan-route', plan.route
    ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { color }, geometry: plan.route }] }
    : EMPTY_FC);

  const points = [];
  if (plan.start) points.push({ type: 'Feature', properties: { color: '#22c55e' }, geometry: { type: 'Point', coordinates: plan.start } });
  if (plan.end)   points.push({ type: 'Feature', properties: { color: '#ef4444' }, geometry: { type: 'Point', coordinates: plan.end } });
  setSource('plan-points', { type: 'FeatureCollection', features: points });
}

const fmtArea = km2 => km2 < 0.1 ? `${Math.round(km2 * 1e6).toLocaleString('es-MX')} m²` : `${km2.toFixed(2)} km²`;

function updatePlanInfo() {
  const zoneInfo = $id('pl-zone-info');
  if (!zoneInfo) return;

  zoneInfo.innerHTML = plan.zone
    ? `${icon('check_circle', { cls: 'ic-green' })} Zona lista: <strong>${plan.ring.length} vértices</strong> · ${fmtArea(ringAreaKm2(plan.zone))}`
    : 'Haz clic en cada esquina de la zona y termina con «Terminar zona» o doble clic.';
  $id('pl-step-1').classList.toggle('done', !!plan.zone);

  $id('pl-points-info').innerHTML = !plan.zone
    ? 'Primero dibuja la zona.'
    : `Inicio: <strong>${plan.start ? 'elegido (verde)' : 'pendiente'}</strong> · Fin: <strong>${plan.end ? 'elegido (rojo)' : 'pendiente'}</strong>`;
  $id('pl-step-2').classList.toggle('done', !!(plan.start && plan.end));

  const routeInfo = $id('pl-route-info');
  if (plan.metrics) {
    const m = plan.metrics;
    const pct = Math.round(m.insideRatio * 100);
    const warn = m.insideRatio < 0.75
      ? `<br/>${icon('warning', { cls: 'ic-yellow' })} Solo el ${pct} % del recorrido queda dentro de la zona: las calles obligan a salir de ella.`
      : '';
    const ai = plan.source === 'ai' ? plan.aiStats : null;
    const stat = (value, label, tone = '') => `<div class="rl-stat ${tone}"><b>${value}</b><span>${label}</span></div>`;
    routeInfo.innerHTML = `<div class="rl-stats">` +
      stat(`${(m.distanceMeters / 1000).toFixed(2)} km`, 'Distancia') +
      stat(`${Math.max(1, Math.round(m.durationSeconds / 60))} min`, 'Tiempo estimado') +
      stat(`${pct} %`, 'Dentro de la zona', pct < 75 ? 'warn' : 'ok') +
      (ai && ai.coverage != null ? stat(`${ai.coverage} %`, plan.aiPlan?.metrics ? 'Calles recorridas (el resto, a pie)' : 'Calles cubiertas', plan.aiPlan?.metrics ? '' : (ai.coverage >= 95 ? 'ok' : 'warn')) : '') +
      (plan.aiPlan?.metrics ? stat(`${plan.aiPlan.metrics.giros}`, 'Giros') + stat(`${plan.aiPlan.metrics.vueltas_u_prohibidas}`, 'Vueltas en U', plan.aiPlan.metrics.vueltas_u_prohibidas ? 'warn' : 'ok') : '') +
      (ai && ai.outsideMaxM != null ? stat(`${ai.outsideMaxM} m`, 'Máx. fuera de la zona', ai.withinTolerance === false ? 'warn' : 'ok') : '') +
      `<div class="rl-stats-note">${routeSourceLabel()}${warn}</div>` +
      `<div class="pl-btn-row" style="grid-column:1/-1;margin-top:4px"><button class="btn-cancel" type="button" onclick="viewPlanRoute()">Ver recorrido</button>` +
      `<button class="btn-cancel" type="button" onclick="printPlanRoute()">Imprimir / PDF</button></div></div>`;
    $id('pl-step-3').classList.add('done');
  } else {
    routeInfo.textContent = 'Se calcula solo cuando hay inicio y fin.';
    $id('pl-step-3').classList.remove('done');
  }

  /* El aviso «dibuja la zona» ya no aplica una vez que hay zona. */
  const aiInfo = $id('ai-info');
  if (plan.zone && /^(Primero dibuja|Dibuja la zona)/.test(aiInfo.textContent)) aiInfo.textContent = 'Zona lista: pulsa «Generar ruta con IA».';

  const tl = $id('pl-timeline-info');
  if (plan.timeline?.points?.length) {
    tl.hidden = false;
    tl.innerHTML = `<strong>Línea del tiempo:</strong> sale a las ${fmtClock(plan.timeline.startS)} y termina a las ${fmtClock(plan.timeline.endS)} · ` +
      `${plan.timeline.points.length} puntos de paso · ${plan.timeline.days} día${plan.timeline.days === 1 ? '' : 's'} de datos`;
  } else {
    tl.hidden = true;
  }
}

/* ── Selección en el mapa (zona / inicio / fin) ── */
let editingFence = null;
function beginPlanPick(kind) {
  if (planPick) return;
  if (kind !== 'zone' && !plan.zone) { showToast('Primero dibuja la zona', 'warn'); return; }

  planPick = kind;
  if (kind === 'zone') {
    plan.prevZone = plan.zone;
    Object.assign(plan, { ring: [], zone: null });
    /* Con una ruta aprendida o de IA se conserva: al terminar la zona se recorta a ella. */
    if (!plan.baseCoords) Object.assign(plan, { start: null, end: null, route: null, metrics: null });
    renderPlanDraft(); updatePlanInfo();
  }
  $id('route-modal').classList.remove('open');     // se oculta para poder ver el mapa
  $id('map-stage').classList.add('drawing');
  $id('draw-hint').classList.add('show');
  $id('draw-undo').hidden = kind !== 'zone';
  $id('draw-finish').hidden = kind !== 'zone';
  $id('draw-hint-text').textContent =
    kind === 'zone'  ? 'Haz clic en cada esquina de la zona' :
    kind === 'start' ? 'Haz clic en el punto de INICIO (dentro de la zona)' :
                       'Haz clic en el punto de FIN (dentro de la zona)';
  map.doubleClickZoom.disable();
  map.on('click', onPlanClick);
  map.on('dblclick', onPlanDblClick);
}

function endPlanPick() {
  if (!planPick) return;
  planPick = null;
  map.off('click', onPlanClick);
  map.off('dblclick', onPlanDblClick);
  map.doubleClickZoom.enable();
  $id('map-stage').classList.remove('drawing');
  $id('draw-hint').classList.remove('show');
  $id('draw-undo').hidden = true;
  $id('draw-finish').hidden = true;
  if (!editingFence) $id('route-modal').classList.add('open');
  renderPlanDraft(); updatePlanInfo();
}

function cancelPlanPick() {
  if (planPick === 'zone' && !plan.zone) {
    plan.ring = plan.prevZone ? plan.prevZone.slice(0, -1) : [];
    plan.zone = plan.prevZone || null;
  }
  endPlanPick();
  if (editingFence) { editingFence = null; resetRouteModal(); }
  showToast('Selección cancelada', 'info');
}

function onPlanClick(e) {
  const pt = [e.lngLat.lng, e.lngLat.lat];

  if (planPick === 'zone') {
    /* Un doble clic dispara dos clics casi idénticos: el segundo se ignora. */
    const last = plan.ring[plan.ring.length - 1];
    if (last) {
      const a = map.project(last);
      if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 5) return;
    }
    plan.ring.push(pt);
    renderPlanDraft();
    $id('draw-hint-text').textContent = plan.ring.length < 3
      ? `Vértice ${plan.ring.length}: faltan ${3 - plan.ring.length} como mínimo`
      : `${plan.ring.length} vértices · «Terminar zona» o doble clic`;
    return;
  }

  if (!pointInRing(pt, plan.zone)) { showToast('El punto debe quedar dentro de la zona', 'warn'); return; }
  if (planPick === 'start') plan.start = pt; else plan.end = pt;
  plan.mode = 'manual';
  plan.route = null; plan.metrics = null;
  if (plan.source === 'ai') {
    /* La ruta con IA depende del inicio y el fin: hay que volver a generarla. */
    plan.baseCoords = null; plan.source = null; plan.aiPlan = null;
    $id('ai-info').textContent = 'Cambiaste el inicio o el fin: vuelve a pulsar «Generar ruta con IA».';
  }
  endPlanPick();
  recomputePlanRoute();
}

function onPlanDblClick(e) {
  if (planPick !== 'zone') return;
  e.preventDefault();
  window.finishPlanDraw();
}

window.undoPlanPoint = function() {
  if (planPick !== 'zone') return;
  plan.ring.pop();
  renderPlanDraft();
  $id('draw-hint-text').textContent = plan.ring.length < 3
    ? `Haz clic en cada esquina de la zona (${plan.ring.length} de 3 como mínimo)`
    : `${plan.ring.length} vértices · «Terminar zona» o doble clic`;
};

window.finishPlanDraw = async function() {
  if (planPick !== 'zone') return;
  if (plan.ring.length < 3) { showToast('La zona necesita al menos 3 puntos', 'warn'); return; }
  if (ringSelfIntersects(plan.ring)) { showToast('Los lados de la zona se cruzan: usa «Deshacer» y corrígelos', 'warn'); return; }
  const km2 = ringAreaKm2(plan.ring);
  if (km2 > MAX_ZONE_KM2) { showToast(`La zona mide ${km2.toFixed(1)} km²; el máximo es ${MAX_ZONE_KM2} km². Dibújala más pequeña`, 'warn'); return; }
  if (km2 < MIN_ZONE_KM2) { showToast(`La zona mide ${Math.round(km2 * 1e6)} m²; el mínimo es ${Math.round(MIN_ZONE_KM2 * 1e6)} m². Aleja el mapa y dibújala más grande`, 'warn'); return; }

  plan.zone = closeRing(plan.ring);
  if (editingFence) {
    const route = editingFence;
    const zone = { type: 'Polygon', coordinates: [plan.zone] };
    endPlanPick();
    editingFence = null;
    resetRouteModal();
    try {
      await updateRouteInfo(route.id, { zone_geometry: zone, zone_estimated: false }, route.updated_at);
      await loadMapData();
      showToast('Geocerca actualizada', 'success');
    } catch (err) { showToast(err.message, 'error'); }
    return;
  }
  refitToZone();
  endPlanPick();
  const lngs = plan.zone.map(p => p[0]), lats = plan.zone.map(p => p[1]);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 80 });
};

/* ── Ver recorrido / imprimir ── */
function currentAiPlan() {
  if (plan.aiPlan) return plan.aiPlan;
  return plan.route?.coordinates?.length > 1 ? normalizePlan({ coordinates: plan.route.coordinates, source: plan.source }) : null;
}
const planTitle = () => $id('nr-name').value.trim() || 'Ruta sugerida';
const planSubtitle = () => `Camión ${vehicleLabel($id('pl-vehicle').value)}`;

window.viewPlanRoute = function() {
  const pl = currentAiPlan();
  if (!pl) { showToast('Todavía no hay una ruta que recorrer', 'warn'); return; }
  const modal = $id('route-modal');
  modal.classList.remove('open');                       // se oculta para ver el mapa, como al dibujar la zona
  try {
    openRoutePlayer({ map, plan: pl, title: planTitle(), subtitle: planSubtitle(), color: plan.color, zone: plan.zone,
      onClose: () => modal.classList.add('open') });
  } catch (err) {
    modal.classList.add('open');
    showToast(err.message, 'error');
  }
};

window.printPlanRoute = function() {
  const pl = currentAiPlan();
  if (!pl) { showToast('Todavía no hay una ruta que imprimir', 'warn'); return; }
  printRoutePlan(pl, { title: planTitle(), subtitle: planSubtitle(), zone: plan.zone, color: plan.color });
};

/* ── Deslizador cobertura ↔ tiempo ── */
const WALK_MAX_M = 150;   // igual que AI_CAMINATA_MAX_M del servicio de IA
function updateCoverageInfo() {
  const v = Number($id('ai-cov').value);
  const walk = Math.round(WALK_MAX_M * (1 - v / 100));
  $id('ai-cov-info').innerHTML = v >= 100
    ? `<strong>${v} %</strong>: el camión pasa por todas las calles (nadie camina).`
    : `<strong>${v} %</strong>: el camión recorre las calles importantes y las justas; los recolectores caminan hasta ~<strong>${walk} m</strong>.`;
}
$id('ai-cov').addEventListener('input', updateCoverageInfo);
updateCoverageInfo();

window.startPlanZone = () => beginPlanPick('zone');
window.startPlanPoint = kind => beginPlanPick(kind);

/* ── Recorrido (OSRM) ── */
/* Ajusta la ruta aprendida o de IA al inicio y fin elegidos; la línea del tiempo la sigue. */
function applyBaseFit() {
  const fit = fitRouteToPoints(plan.baseCoords, plan.start, plan.end, plan.zone);
  const base = plan.baseMetrics;
  const ratio = base?.distanceMeters ? fit.lengthM / base.distanceMeters : 1;
  plan.route = { type: 'LineString', coordinates: fit.coords };
  plan.metrics = {
    distanceMeters: fit.lengthM,
    durationSeconds: base ? base.durationSeconds * ratio : fit.lengthM / 4,
    insideRatio: fit.insideRatio ?? 1,
  };
  if (plan.timelineFull) plan.timeline = retimeTimeline(plan.timelineFull, fit.coords);
}

/* Con una zona nueva, la ruta aprendida se recorta a su tramo interior. */
function refitToZone() {
  if (!plan.baseCoords) return;
  const clipped = clipRouteToRing(plan.baseCoords, plan.zone);
  if (!clipped) {
    Object.assign(plan, { start: null, end: null, route: null, metrics: null, timeline: null });
    showToast('La ruta apenas toca la nueva zona: dibújala sobre el recorrido o elige inicio y fin', 'warn');
    return;
  }
  plan.start = clipped[0];
  plan.end = clipped[clipped.length - 1];
  applyBaseFit();
}

async function recomputePlanRoute() {
  if (!plan.zone || !plan.start || !plan.end) { renderPlanDraft(); updatePlanInfo(); return; }
  if (plan.baseCoords) { applyBaseFit(); renderPlanDraft(); updatePlanInfo(); return; }
  $id('pl-route-info').textContent = 'Calculando el recorrido con OSRM…';
  try {
    const r = await fetchOSRMRoute(plan.start, plan.end);
    plan.route = r.geometry;
    plan.metrics = {
      distanceMeters: r.distanceMeters,
      durationSeconds: r.durationSeconds,
      insideRatio: insideRatio(r.geometry.coordinates, plan.zone),
    };
  } catch (err) {
    plan.route = null; plan.metrics = null;
    console.error('[plan-route]', err);
    $id('pl-route-info').innerHTML = `${icon('error', { cls: 'ic-red' })} ${escapeHtml(err.message)}`;
    renderPlanDraft();
    return;
  }
  renderPlanDraft(); updatePlanInfo();
}

window.suggestPlanRoute = async function(btn) {
  if (!plan.zone) { showToast('Primero dibuja la zona', 'warn'); return; }
  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Buscando…';
  $id('pl-route-info').textContent = 'Buscando el mejor recorrido dentro de la zona con OSRM…';
  try {
    const s = await suggestRouteForZone(plan.zone);
    plan.start = s.start; plan.end = s.end;
    plan.route = s.geometry;
    plan.mode = 'osrm';
    Object.assign(plan, { source: 'osrm', baseCoords: null, baseMetrics: null, timeline: null, timelineFull: null, aiPlan: null });
    plan.metrics = { distanceMeters: s.distanceMeters, durationSeconds: s.durationSeconds, insideRatio: s.insideRatio };
    renderPlanDraft(); updatePlanInfo();
  } catch (err) {
    console.error('[plan-suggest]', err);
    $id('pl-route-info').innerHTML = `${icon('error', { cls: 'ic-red' })} ${escapeHtml(err.message)}`;
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
};

function resetPlan() {
  Object.assign(plan, { ring: [], zone: null, start: null, end: null, route: null, metrics: null, mode: 'manual',
    source: null, baseCoords: null, baseMetrics: null, timeline: null, timelineFull: null, prevZone: null, aiStats: null, aiPlan: null });
  renderPlanDraft(); updatePlanInfo();
}

function fillPlanVehicleSelect() {
  const sel = $id('pl-vehicle');
  if (!sel) return;
  const previous = sel.value;
  sel.innerHTML = '<option value="">Sin camión asignado</option>' + vehicles
    .map(v => `<option value="${v.id}">${escapeHtml(v.economic_number)}${v.plates ? ' — ' + escapeHtml(v.plates) : ''}</option>`)
    .join('');
  if (previous && vehicles.some(v => v.id === previous)) sel.value = previous;
}

function planSaveError(err) {
  const msg = err?.message || '';
  if (/duplicate|unique/i.test(msg)) return 'Ya existe una ruta con ese nombre';
  if (/iniciar sesi/i.test(msg) || /permission|row-level|JWT/i.test(msg)) return 'Necesitas iniciar sesión para guardar rutas';
  return msg || 'No se pudo guardar la ruta';
}

function initPlanUI() {
  const box = $id('pl-colors');
  if (!box) return;
  box.innerHTML = PLAN_COLORS.map(c => `<button type="button" class="pl-swatch" data-color="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('') +
    `<input type="color" class="pl-color-input" id="pl-color" value="${plan.color.toLowerCase()}" aria-label="Otro color"/>`;
  const setColor = c => {
    plan.color = c.toUpperCase();
    $id('pl-color').value = plan.color.toLowerCase();
    box.querySelectorAll('.pl-swatch').forEach(b => b.classList.toggle('active', b.dataset.color.toUpperCase() === plan.color));
    renderPlanDraft();
  };
  box.addEventListener('click', e => { const b = e.target.closest('.pl-swatch'); if (b) setColor(b.dataset.color); });
  $id('pl-color').addEventListener('input', e => setColor(e.target.value));
  setColor(plan.color);
  updatePlanInfo();
}

/* ══════════════════════════════════════
   BARRAS PLEGABLES
   La lista de camiones y la barra de incidencias se pueden ocultar; la
   preferencia se recuerda en este navegador.
══════════════════════════════════════ */
const LS_SIDEBAR_COLLAPSED = 'rl_sidebar_colapsado';
const LS_INCIDENTS_COLLAPSED = 'rl_incidencias_colapsadas';

function initCollapsibles() {
  const readFlag = k => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
  const saveFlag = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* modo privado */ } };

  const sidebar = document.querySelector('.sidebar');
  const sbBtn = $id('sb-toggle');
  const applySidebar = collapsed => {
    sidebar.classList.toggle('collapsed', collapsed);
    sidebar.closest('.mapview')?.classList.toggle('units-min', collapsed);
    $id('units-open').hidden = !collapsed;
    sbBtn.setAttribute('aria-expanded', String(!collapsed));
    /* MapLibre solo escucha la ventana: al cambiar el contenedor hay que avisarle. */
    setTimeout(() => map.resize(), 260);
  };
  sbBtn.addEventListener('click', () => {
    const next = !sidebar.classList.contains('collapsed');
    saveFlag(LS_SIDEBAR_COLLAPSED, next);
    applySidebar(next);
  });
  $id('units-open').addEventListener('click', () => { saveFlag(LS_SIDEBAR_COLLAPSED, false); applySidebar(false); });
  /* En el celular la lista taparía medio mapa: empieza cerrada y se abre con su botón. */
  applySidebar(matchMedia('(max-width: 760px)').matches || readFlag(LS_SIDEBAR_COLLAPSED));

  const wrap = $id('mf-wrap');
  const mfBtn = $id('mf-toggle');
  const applyIncidents = collapsed => {
    wrap.classList.toggle('collapsed', collapsed);
    mfBtn.setAttribute('aria-expanded', String(!collapsed));
    mfBtn.querySelector('.mf-chev').textContent = collapsed ? '▸' : '▾';
    mfBtn.title = collapsed ? 'Mostrar las incidencias' : 'Ocultar las incidencias';
    setTimeout(() => map.resize(), 60);
  };
  mfBtn.addEventListener('click', () => {
    const next = !wrap.classList.contains('collapsed');
    saveFlag(LS_INCIDENTS_COLLAPSED, next);
    applyIncidents(next);
  });
  applyIncidents(readFlag(LS_INCIDENTS_COLLAPSED));
}

/* ══ INICIO (requiere sesión activa) ══ */
async function main() {
  const session = await getSession();
  if (!session) { window.location.href = 'acceso.html'; return; }

  initShared('Mapa en vivo');
  getCurrentUserProfile().then(p => {
    window.renderProfile?.(p);
    /* Crear rutas y camiones y dibujar tiraderos: solo quien administra (con municipios, el
       administrador municipal). La base de datos lo vuelve a comprobar al guardar. */
    const manage = !!p?.canManage;
    $id('btn-new-route').hidden = !manage;
    $id('btn-new-truck').hidden = !manage;
    if (manage) mountDumpSites({ map, stage: $id('map-stage'), actions: $id('map-layers') });
    actionFromUrl(manage);
  });

  /* El botón "+ Nuevo camión" de la barra lateral no hacía nada real. */
  const openTruckModal = mountNewTruckModal({ onCreated: loadMapData });
  document.getElementById('btn-new-truck').addEventListener('click', openTruckModal);

  initCollapsibles();
  initRouteModal();
  initPlaybackControls();
  subscribeFleetPositions(applyFleetMovement);

  await loadMapData({ initial: true });
  focusFromUrl();
  refreshNotifications();

  setInterval(loadMapData, 30_000);
  setInterval(refreshNotifications, 30_000);
}

/* Rutas y horarios (page-10.html) manda aquí lo que necesita el mapa para dibujar:
   #nueva-ruta abre el asistente; ?redisenar=ID y ?geocerca=ID abren esa ruta. */
async function actionFromUrl(manage) {
  if (location.hash === '#rutas') { location.replace('page-10.html'); return; }
  const params = new URLSearchParams(location.search);
  const redesignId = params.get('redisenar'), zoneId = params.get('geocerca');
  if (!manage) return;
  if (location.hash === '#nueva-ruta') { history.replaceState(null, '', location.pathname); openRouteModal(); return; }
  if (!redesignId && !zoneId) return;
  let route;
  try { route = (await municipalData.getMunicipalRoutes()).find(r => r.id === (redesignId || zoneId)); }
  catch (err) { showToast(err.message || 'No se pudo abrir la ruta', 'error'); return; }
  if (!route) { showToast('No se encontró la ruta', 'error'); return; }
  history.replaceState(null, '', location.pathname);
  const go = () => {
    if (!mapLoaded) { setTimeout(go, 250); return; }
    if (redesignId) { redesignRoute(route); return; }
    resetRouteModal();
    editingFence = route;
    window.viewSavedRoute?.(route.id);
    beginPlanPick('zone');
    $id('draw-hint-text').textContent = 'Dibuja la geocerca de ' + route.name;
  };
  go();
}

/* Al llegar desde Incidencias (?vehiculo=…&ruta=…) se abre ese camión
   y se dibuja su ruta automáticamente. */
function focusFromUrl() {
  const params = new URLSearchParams(location.search);
  const vehicleId = params.get('vehiculo');
  const routeId   = params.get('ruta');
  if (!vehicleId && !routeId) return;

  const openWhenReady = () => {
    if (!mapLoaded) { setTimeout(openWhenReady, 250); return; }

    if (vehicleId && vehicles.some(v => v.id === vehicleId)) {
      openVehicleById(vehicleId);
      if (_routesByVehicle[vehicleId]) window.toggleVehicleRoute();
      showToast('Camión de la incidencia', 'info');
      return;
    }
    if (routeId && !vehicleId && window.viewSavedRoute) { window.viewSavedRoute(routeId); return; }
    // Sin vehículo ubicable: al menos se resalta la ruta de la incidencia
    const route = Object.values(_routesByVehicle).find(r => r.id === routeId);
    if (route) {
      const coords = routeLineCoords(route.geometry);
      if (coords?.length > 1) {
        map.getSource('vehicle-route').setData({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }],
        });
        const lngs = coords.map(c => c[0]), lats = coords.map(c => c[1]);
        map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 70 });
        routeVisible = true;
        showToast('' + route.name);
        return;
      }
    }
    showToast('La incidencia no tiene ubicación en el mapa', 'info');
  };
  openWhenReady();
}

main();

