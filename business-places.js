/* ══════════════════════════════════════════════════════
   business-places.js — negocios que los ciudadanos registran en la app
   (migración 20261202000000_lugares_y_negocios.sql, tabla user_places).

   · La base solo deja leerlos al administrador, y con municipios solo los de su
     ciudad. Nunca entrega los domicilios particulares ni quién registró el negocio.
   · Aquí van las funciones puras (grupos, GeoJSON, encuadre, ventana del mapa) y la
     capa del mapa. La pestaña «Negocios» vive en municipal-catalog.js.
══════════════════════════════════════════════════════ */
import { escapeHtml } from './html-text.js?v=295c2845';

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

/* ── Lista numerada para descargar (Excel) o imprimir ── */
const routeLabel = b => (b.route_id ? b.route_name || 'Asignada' : 'Sin ruta');
const dateOnly = v => (v ? new Date(v).toLocaleDateString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit' }) : '');

/** Todos los negocios por nombre, numerados desde 1. */
export function businessRows(list) {
  return [...(list || [])].sort(byName).map((b, i) => ({
    n: i + 1, name: b.name || '', type: b.business_type || '', legal: b.legal_name || '', address: b.business_address || '',
    route: routeLabel(b), lat: hasPoint(b) ? b.business_lat.toFixed(6) : '', lng: hasPoint(b) ? b.business_lng.toFixed(6) : '',
    registered: dateOnly(b.created_at),
  }));
}

/* Lo escriben los ciudadanos: si empieza con = + - @ (o tabulador/retorno) Excel lo tomaría como fórmula.
   Un número simple (como la longitud -102.72) no es fórmula y se deja tal cual. */
export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}
const CSV_HEAD = ['No.', 'Nombre', 'Giro', 'Razón social', 'Dirección', 'Ruta', 'Latitud', 'Longitud', 'Fecha de registro'];
/** CSV con BOM para que Excel respete los acentos. */
export function businessCsv(list) {
  const lines = [CSV_HEAD.map(csvCell).join(',')];
  for (const r of businessRows(list)) {
    lines.push([r.n, r.name, r.type, r.legal, r.address, r.route, r.lat, r.lng, r.registered].map(csvCell).join(','));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export const fileSlug = v => String(v || 'municipio').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'municipio';

/** Página completa (lista para imprimir o guardar como PDF) con la tabla numerada. */
export function businessListHtml(list, { city = '', generatedAt = new Date() } = {}) {
  const rows = businessRows(list);
  const when = generatedAt.toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' });
  const title = `Negocios registrados${city ? ' · ' + city : ''}`;
  const body = rows.map(r => `<tr><td class="n">${r.n}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.type)}</td><td>${esc(r.legal)}</td>
    <td>${esc(r.address)}</td><td>${esc(r.route)}</td><td class="nowrap">${esc(r.registered)}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #111827; margin: 28px; }
  h1 { font-size: 20px; margin: 0 0 4px; } .meta { font-size: 12px; color: #4b5563; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; } tr:nth-child(even) td { background: #fafafa; }
  .n { text-align: right; width: 32px; } .nowrap { white-space: nowrap; }
  .bar { margin-bottom: 14px; } button { font: inherit; padding: 8px 14px; border-radius: 6px; border: 1px solid #9ca3af; background: #fff; cursor: pointer; }
  @media print { .bar { display: none; } body { margin: 12mm; } }
</style></head><body>
<div class="bar"><button type="button" onclick="window.print()">Imprimir o guardar como PDF</button></div>
<h1>${esc(title)}</h1>
<div class="meta">${rows.length} negocio${rows.length === 1 ? '' : 's'} · generado el ${esc(when)} · RutaLimpia</div>
<table><thead><tr><th class="n">No.</th><th>Nombre</th><th>Giro</th><th>Razón social</th><th>Dirección</th><th>Ruta</th><th>Registro</th></tr></thead>
<tbody>${body || '<tr><td colspan="7">Sin negocios registrados.</td></tr>'}</tbody></table>
</body></html>`;
}

/** Descarga un texto como archivo (sin servidor). */
export function downloadText(filename, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Abre la lista en otra pestaña; false si el navegador bloqueó la ventana. */
export function openPrintable(html) {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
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
