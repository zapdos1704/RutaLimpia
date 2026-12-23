/* Quejas · mapa: zona de cada ruta (más azul = más quejas) y un punto por queja. */
import maplibregl from '../map-engine.js';
import { mapStyleFor, followTheme } from '../v2-map-style.js';
import { escapeHtml as esc } from '../html-text.js';
import { CATEGORIES, categoryKey, lineCoords, zonePolygon } from './zonas.js';

const SCALE = ['#93c5fd', '#60a5fa', '#3b82f6', '#1d4ed8', '#1e3a8a'];
const collection = features => ({ type: 'FeatureCollection', features });

export function createComplaintMap(container, { onReport, onRoute }) {
  const map = new maplibregl.Map({ container, style: mapStyleFor(document.documentElement.dataset.theme), center: [-102.72, 20.026], zoom: 11.5, attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  followTheme(map);
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'rl-popup zone-hover', offset: 14 });
  let ready = false, pending = null, framed = false, hovered = null;

  map.on('load', () => {
    for (const id of ['zones', 'routes', 'reports']) map.addSource(id, { type: 'geojson', data: collection([]) });
    const hover = (a, b) => ['case', ['boolean', ['feature-state', 'hover'], false], a, b];
    map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': hover(.45, .2), 'fill-opacity-transition': { duration: 200 } } });
    map.addLayer({ id: 'zones-outline', type: 'line', source: 'zones', layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': hover(3, 1.4), 'line-opacity': .7 } });
    map.addLayer({ id: 'routes-line', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#94a3b8', 'line-width': 2, 'line-opacity': .6, 'line-dasharray': [2, 2] } });
    map.addLayer({ id: 'reports-point', type: 'circle', source: 'reports', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['get', 'selected'], 9, 6], 17, ['case', ['get', 'selected'], 14, 10]],
      'circle-color': ['get', 'color'],
      'circle-stroke-width': ['case', ['get', 'selected'], 4, 2],
      'circle-stroke-color': ['case', ['get', 'resolved'], '#22c55e', '#ffffff'],
      'circle-opacity': ['case', ['get', 'resolved'], .55, 1],
    } });
    const out = () => {
      map.getCanvas().style.cursor = '';
      if (hovered !== null) map.setFeatureState({ source: 'zones', id: hovered }, { hover: false });
      hovered = null; popup.remove();
    };
    map.on('mousemove', 'zones-fill', e => {
      const f = e.features[0];
      if (hovered !== f.id) { out(); hovered = f.id; map.setFeatureState({ source: 'zones', id: hovered }, { hover: true }); }
      map.getCanvas().style.cursor = 'pointer';
      popup.setLngLat(e.lngLat).setHTML(`<div class="pop-title">${esc(f.properties.name)}</div><div class="pop-meta">${esc(String(f.properties.count))} quejas · ${esc(String(f.properties.incidents))} incidencias este mes</div>`).addTo(map);
    });
    map.on('mouseleave', 'zones-fill', out);
    map.on('click', e => {
      const [point] = map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: ['reports-point'] });
      if (point) { onReport(point.properties.id); return; }
      const [zone] = map.queryRenderedFeatures(e.point, { layers: ['zones-fill'] });
      if (zone) onRoute(zone.properties.route);
    });
    ready = true;
    if (pending) draw(pending);
  });

  function draw({ reports, routes, incidents, selected }) {
    if (!ready) { pending = { reports, routes, incidents, selected }; return; }
    const countOf = id => reports.filter(r => r._route?.id === id).length;
    const max = Math.max(1, ...routes.map(r => countOf(r.id)));
    map.getSource('zones').setData(collection(routes.flatMap((route, i) => {
      const ring = zonePolygon(route), count = countOf(route.id);
      if (!ring) return [];
      return [{ type: 'Feature', id: i + 1, geometry: { type: 'Polygon', coordinates: [ring] }, properties: {
        route: route.id, name: route.name, count, incidents: incidents.filter(c => (c.route?.id || c.route_id) === route.id).length,
        color: count ? SCALE[Math.round((count / max) * (SCALE.length - 1))] : '#94a3b8' } }];
    })));
    map.getSource('routes').setData(collection(routes.filter(r => lineCoords(r.geometry)).map(r => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: lineCoords(r.geometry) } }))));
    const located = reports.filter(r => Number.isFinite(r.lng) && Number.isFinite(r.lat));
    map.getSource('reports').setData(collection(located.map(r => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.lng, r.lat] }, properties: {
      id: String(r.id), color: CATEGORIES[categoryKey(r)].color, resolved: r.status === 'resolved', selected: String(r.id) === selected } }))));
    const points = [...located.map(r => [r.lng, r.lat]), ...routes.flatMap(r => lineCoords(r.geometry) || [])];
    if (!framed && points.length && container.clientWidth) {
      framed = true;
      map.fitBounds(points.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds()), { padding: 40, maxZoom: 15, duration: 0 });
    }
  }
  let last = null;
  new ResizeObserver(() => { map.resize(); if (!framed && last) draw(last); }).observe(container);
  return {
    update(state) { last = state; draw(state); },
    focus(report) { if (Number.isFinite(report?.lng) && Number.isFinite(report?.lat)) map.easeTo({ center: [report.lng, report.lat], zoom: Math.max(map.getZoom(), 15), duration: 500 }); },
  };
}
