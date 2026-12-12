/* ══════════════════════════════════════════════════════
   business-places.js — negocios que los ciudadanos registran en la app
   (migración 20261202000000_lugares_y_negocios.sql, tabla user_places).

   · La base solo deja leerlos al administrador, y con municipios solo los de su
     ciudad. Nunca entrega los domicilios particulares ni quién registró el negocio.
   · Aquí van las funciones puras (grupos, GeoJSON, encuadre, ventana del mapa) y la
     capa del mapa. La pestaña «Negocios» vive en municipal-catalog.js.
══════════════════════════════════════════════════════ */
import { escapeHtml } from './html-text.js?v=4ce1dc46';

const esc = v => escapeHtml(String(v ?? ''));
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es', { sensitivity: 'base' });
const hasPoint = b => Number.isFinite(b?.business_lat) && Number.isFinite(b?.business_lng);

export const registeredOn = v => (v ? new Date(v).toLocaleDateString('es-MX', { dateStyle: 'medium' }) : '—');

/** Los que ya atiende una ruta y los que ninguna ruta atiende todavía (no reciben avisos). */
export function businessGroups(list) {
  const rows = [...(list || [])].sort(byName);
  return { onRoute: rows.filter(b => b.route_id), noRoute: rows.filter(b => !b.route_id) };
}

/** Coincidencia sin acentos ni mayúsculas en nombre, giro, razón social, dirección o ruta. */
const fold = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function filterBusinesses(list, text) {
  const q = fold(text).trim();
  if (!q) return list || [];
  return (list || []).filter(b => [b.name, b.business_type, b.legal_name, b.business_address, b.route_name].some(v => fold(v).includes(q)));
}

export function businessFeatures(list) {
  return {
    type: 'FeatureCollection',
    features: (list || []).filter(hasPoint).map(b => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [b.business_lng, b.business_lat] },
      properties: { id: b.id, served: !!b.route_id },
    })),
  };
}

/** [[oeste, sur], [este, norte]] de los negocios con ubicación; null si no hay ninguno. */
export function businessBounds(list) {
  const pts = (list || []).filter(hasPoint);
  if (!pts.length) return null;
  const lng = pts.map(b => b.business_lng), lat = pts.map(b => b.business_lat);
  return [[Math.min(...lng), Math.min(...lat)], [Math.max(...lng), Math.max(...lat)]];
}

export function businessPopupHtml(b) {
  return `<div style="font-weight:700;font-size:13px;margin-bottom:4px">${esc(b.name)}</div>
    <div style="font-size:12px;opacity:.85">${esc(b.business_type)}${b.legal_name ? ` · ${esc(b.legal_name)}` : ''}</div>
    ${b.business_address ? `<div style="font-size:12px;margin-top:6px">${esc(b.business_address)}</div>` : ''}
    <div style="font-size:11px;opacity:.75;margin-top:6px">${b.route_id ? `Ruta: ${esc(b.route_name || 'asignada')}` : 'Ninguna ruta lo atiende todavía'} · Registrado ${esc(registeredOn(b.created_at))}</div>`;
}

/* ── Capa del mapa (puntos ámbar; con borde gris los que ninguna ruta atiende) ── */
const SOURCE = 'rl-businesses';
const LAYER = 'rl-businesses-dot';
export function createBusinessLayer(map, maplibregl) {
  let rows = [];
  let shown = false;
  let popup = null;
  const empty = { type: 'FeatureCollection', features: [] };

  function ensure() {
    if (map.getSource(SOURCE)) return;
    map.addSource(SOURCE, { type: 'geojson', data: empty });
    map.addLayer({ id: LAYER, type: 'circle', source: SOURCE, paint: {
      'circle-radius': 7, 'circle-color': '#F59E0B', 'circle-stroke-width': 2.5,
      'circle-stroke-color': ['case', ['get', 'served'], '#ffffff', '#94A3B8'],
    } });
    map.on('click', LAYER, e => {
      const b = rows.find(x => x.id === e.features?.[0]?.properties?.id);
      if (b) openPopup(b);
    });
    map.on('mouseenter', LAYER, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', LAYER, () => { map.getCanvas().style.cursor = ''; });
  }
  function openPopup(b) {
    popup?.remove();
    popup = new maplibregl.Popup({ className: 'rl-popup', maxWidth: '300px', offset: 10 })
      .setLngLat([b.business_lng, b.business_lat]).setHTML(businessPopupHtml(b)).addTo(map);
  }

  return {
    get shown() { return shown; },
    /** Pinta todos; con focusId se acerca a ese negocio y abre su ventana. */
    show(list, focusId) {
      rows = (list || []).filter(hasPoint);
      try { ensure(); } catch {
        map.once('idle', () => this.show(list, focusId));   // el estilo del mapa aún no termina de cargar
        return;
      }
      map.getSource(SOURCE).setData(businessFeatures(rows));
      shown = true;
      const focus = focusId && rows.find(b => b.id === focusId);
      if (focus) {
        map.flyTo({ center: [focus.business_lng, focus.business_lat], zoom: Math.max(map.getZoom(), 16) });
        openPopup(focus);
        return;
      }
      const box = businessBounds(rows);
      // Arriba más margen: la barra de botones y las incidencias van encima del mapa.
      if (box) map.fitBounds(box, { padding: { top: 150, bottom: 60, left: 60, right: 60 }, maxZoom: 16, duration: 600 });
    },
    hide() {
      popup?.remove();
      popup = null;
      if (map.getSource(SOURCE)) map.getSource(SOURCE).setData(empty);
      shown = false;
    },
  };
}
