import '../boot.js';
import '../map-engine.js';
import '../css/page-10.css';
import { icons, open as openModal, closeAll } from '../v2-shell.js';
import * as db from '../db.js';
import { mountMunicipalCatalog } from '../municipal-catalog.js';
import { mountDumpSites } from '../admin-tools.js';
import { createBusinessLayer } from '../business-places.js';
import { loadBlockedStreets, addBlockedStreet, removeBlockedStreet } from '../blocked-streets.js';
import { DAY_LABEL, DAY_SHORT, WASTE_LABEL, GENERAL, buildSchedulePayload, sortSchedules } from '../schedules.js';
import { pointInRing, distanceToSegmentM } from '../geo.js';
import { mapStyleFor, followTheme } from '../v2-map-style.js';
import { escapeHtml } from '../html-text.js';
import { friendlyDbError } from '../db-errors.js';

/* ══════════════════════════════════════════════════════
   Rutas y horarios: reúne lo que antes eran ventanas encima del mapa
   (rutas, horarios, plan de turnos, tiraderos, calles cerradas, IA y negocios).
   Lo que necesita dibujar sobre el mapa (trazo, geocerca, ruta nueva) se hace en
   page-1.html, que recibe ?redisenar=, ?geocerca= o #nueva-ruta.
   ══════════════════════════════════════════════════════ */
const $ = id => document.getElementById(id);
const esc = v => escapeHtml(String(v ?? ''));
const toast = (msg, type = 'info') => window.showToast?.(msg, type);
const SERVICE = { public: 'Público general', commercial: 'Comercial' };
const AREA = { urban: 'Zona urbana', rural: 'Zona rural' };
const METHOD = { learn: ['graduation-cap', 'Con aprendizaje'], ai: ['sparkles', 'Automática con IA'], osrm: ['zap', 'Rápida'], manual: ['pencil', 'Dibujada a mano'] };
const DAYS = [1, 2, 3, 4, 5, 6, 7];
const WASTE_ICON = { organica: 'leaf', inorganica: 'recycle', general: 'trash-2' };

const S = {
  profile: null, admin: false, municipal: false, vehicles: [], routes: [], checks: [], schedules: [], schedErr: '',
  streets: { list: [], shared: true, note: null },
  view: 'rutas', sel: null, arch: 'activa', q: '', tab: 'horario', deleting: false, busy: false,
};

/* ── Ayudas ── */
const R = id => S.routes.find(r => r.id === id);
const truckOf = r => S.vehicles.find(v => v.id === r?.vehicle_id);
const lineOf = r => {
  const g = r?.route_geojson || r?.geometry;
  if (g?.type === 'LineString') return g.coordinates;
  if (g?.type === 'MultiLineString') return g.coordinates.flat();
  return null;
};
const ringOf = r => r?.zone_geojson?.coordinates?.[0] || null;
const colorOf = r => r?.color || '#4F8CFF';
const km = v => (v == null || !Number.isFinite(Number(v)) ? '—' : `${Number(v).toLocaleString('es-MX', { maximumFractionDigits: 1 })} km`);
const schedOf = key => sortSchedules(S.schedules.filter(s => (key === GENERAL ? !s.route_id : s.route_id === key)));
const isOn = s => (s.active ?? s.is_active) !== false;
const hhmm = t => String(t || '').slice(0, 5);
const geofence = r => (!ringOf(r) ? 'none' : r.zone_estimated ? 'est' : 'own');
const GEO_TXT = { own: 'propia', est: 'estimada', none: 'sin geocerca' };
const checkOf = r => S.checks.find(c => c.route_id === r.id);
const statusOf = r => (r.is_active === false ? 'archivada' : 'activa');

function daysText(days) {
  const d = [...new Set(days)].sort((a, b) => a - b);
  if (!d.length) return 'Sin días';
  if (d.length === 7) return 'Todos los días';
  if (d.length >= 3 && d.every((v, i) => !i || v === d[i - 1] + 1)) return `${DAY_SHORT[d[0]]} a ${DAY_SHORT[d.at(-1)].toLowerCase()}`;
  const n = d.map((x, i) => (i ? DAY_SHORT[x].toLowerCase() : DAY_SHORT[x]));
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n.at(-1)}` : n[0];
}
/* Calles cerradas que tocan la ruta: dentro de su geocerca o a menos de 40 m del trazo. */
function streetsOf(r) {
  const line = lineOf(r), ring = ringOf(r);
  return S.streets.list.filter(b => {
    const p = [b.lng, b.lat];
    if (ring && pointInRing(p, ring)) return true;
    if (line) for (let i = 1; i < line.length; i++) if (distanceToSegmentM(p, line[i - 1], line[i]) < 40) return true;
    return false;
  });
}
const go = url => { location.href = url; };

/* ══ Carga ══ */
async function loadAll({ keepSel = true } = {}) {
  const [vehicles, routes, checks, schedules, streets] = await Promise.all([
    db.getVehicles().catch(() => []),
    S.municipal ? db.getMunicipalRoutes() : db.getRoutes(),
    S.municipal ? db.getRouteDeviceChecks().catch(() => []) : [],
    db.getPickupSchedules().then(rows => { S.schedErr = ''; return rows; }).catch(err => { S.schedErr = friendlyDbError(err, 'No se pudieron cargar los horarios.'); return []; }),
    loadBlockedStreets(),
  ]);
  Object.assign(S, { vehicles, routes: routes || [], checks: checks || [], schedules: schedules || [], streets });
  if (!keepSel || !R(S.sel)) S.sel = (S.routes.find(r => statusOf(r) === S.arch) || S.routes[0])?.id || null;
  /* Al archivar o restaurar, la lista sigue a la ruta elegida (así queda a la mano «Restaurar»). */
  if (R(S.sel)) S.arch = statusOf(R(S.sel));
  setSub();
  renderList();
  renderWork();
  renderWeek();
  renderStreets();
  window.hidePageLoader?.();
}
function setSub() {
  const act = S.routes.filter(r => statusOf(r) === 'activa');
  const noTrace = act.filter(r => !lineOf(r)).length, est = act.filter(r => geofence(r) === 'est').length;
  const sub = $('page-sub');
  if (sub) { sub.hidden = false; sub.textContent = `${act.length} ruta${act.length === 1 ? '' : 's'} activa${act.length === 1 ? '' : 's'}${noTrace ? ` · ${noTrace} sin trazo` : ''}${est ? ` · ${est} con geocerca estimada` : ''}`; }
}

/* ══ Vista Rutas · lista ══ */
function routeCard(r) {
  const ss = schedOf(r.id).filter(isOn), first = ss.map(s => hhmm(s.time)).sort()[0], t = truckOf(r);
  const active = statusOf(r) === 'activa';
  const warn = !active ? null : !lineOf(r) ? ['Sin trazo', 'spline'] : geofence(r) === 'est' ? ['Geocerca estimada', 'hexagon'] : geofence(r) === 'none' ? ['Sin geocerca', 'hexagon'] : null;
  const check = active ? checkOf(r) : null;
  const closed = active ? streetsOf(r).length : 0;
  return `<button class="rcard${r.id === S.sel ? ' sel' : ''}" data-r="${esc(r.id)}" aria-pressed="${r.id === S.sel}" style="--c:${esc(colorOf(r))}">
    <span class="rc-bar"></span>
    <span class="rc-main">
      <span class="rc-top"><b>${esc(r.name)}</b>${active ? '' : '<span class="chip muted"><i data-lucide="archive"></i>Archivada</span>'}</span>
      <span class="rc-line"><i data-lucide="calendar-clock"></i>${ss.length ? `${esc(daysText(ss.map(s => s.day_of_week)))} · ${esc(first)}` : '<em>Sin horario</em>'}</span>
      <span class="rc-line"><i data-lucide="truck"></i>${t ? esc(t.economic_number) : '<em>Sin camión</em>'}<span class="rc-km">${km(r.distance_km)}</span></span>
      ${warn || closed || (check && check.estado !== 'ok') ? `<span class="rc-flags">${warn ? `<span class="chip warn"><i data-lucide="${warn[1]}"></i>${warn[0]}</span>` : ''}${check && check.estado !== 'ok' && check.estado !== 'sin_camion' ? '<span class="chip warn"><i data-lucide="radio"></i>Rastreador</span>' : ''}${closed ? `<span class="chip crit"><i data-lucide="construction"></i>${closed} calle${closed === 1 ? '' : 's'} cerrada${closed === 1 ? '' : 's'}</span>` : ''}</span>` : ''}
    </span></button>`;
}
function renderList() {
  const q = S.q;
  const list = S.routes.filter(r => statusOf(r) === S.arch && (!q || `${r.name} ${r.description || ''} ${truckOf(r)?.economic_number || ''}`.toLowerCase().includes(q)));
  $('r-list').innerHTML = list.map(routeCard).join('')
    || `<div class="empty"><i data-lucide="${S.arch === 'archivada' ? 'archive' : 'search-x'}"></i>${S.arch === 'archivada' ? 'No hay rutas archivadas' : q ? 'Ninguna ruta coincide' : 'Todavía no hay rutas'}</div>`;
  $('n-act').textContent = S.routes.filter(r => statusOf(r) === 'activa').length;
  $('n-arch').textContent = S.routes.filter(r => statusOf(r) === 'archivada').length;
  document.querySelectorAll('#r-arch button').forEach(b => b.classList.toggle('on', b.dataset.a === S.arch));
  icons();
}
$('r-list').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) selectRoute(b.dataset.r); });
$('r-q').addEventListener('input', e => { S.q = e.target.value.trim().toLowerCase(); renderList(); });
$('r-arch').addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || b.dataset.a === S.arch) return;
  S.arch = b.dataset.a; renderList();
  const first = S.routes.find(r => statusOf(r) === S.arch);
  if (first && statusOf(R(S.sel) || {}) !== S.arch) selectRoute(first.id);
});
function selectRoute(id, { url = true } = {}) {
  if (!R(id)) return;
  S.sel = id; S.deleting = false;
  if (statusOf(R(id)) !== S.arch) S.arch = statusOf(R(id));
  renderList(); renderWork();
  if (url) history.replaceState(null, '', `${location.pathname}?ruta=${encodeURIComponent(id)}`);
  if (window.innerWidth <= 980 && S.view === 'rutas') $('r-work').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ══ Vista Rutas · la ruta elegida ══ */
function renderWork() {
  const r = R(S.sel);
  $('r-work').hidden = !r;
  if (!r) return;
  renderHead(r); renderAlert(r); renderMapChrome(r); renderFacts(r); renderTabs(r);
  renderHorario(r); renderTrazo(r); renderCalles(r);
  paintRoute(r);
  icons();
}
function renderHead(r) {
  const t = truckOf(r), active = statusOf(r) === 'activa', admin = S.admin;
  $('rw-head').innerHTML = `
    <span class="rw-ico" style="background:${esc(colorOf(r))}"><i data-lucide="route"></i></span>
    <div class="rw-title"><h2>${esc(r.name)}</h2><small>${[SERVICE[r.service_kind], AREA[r.area_kind], r.description].filter(Boolean).map(esc).join(' · ') || 'Sin clasificar'}</small></div>
    <div class="rw-acts">
      ${active
        ? `${lineOf(r) ? `<a class="btn sm" href="page-1.html?ruta=${encodeURIComponent(r.id)}"><i data-lucide="radio"></i>Ver en el mapa</a>` : ''}${admin ? '<button class="btn sm" data-a="edit"><i data-lucide="pencil"></i>Editar datos</button>' : ''}`
        : admin ? '<button class="btn sm primary" data-a="restore"><i data-lucide="archive-restore"></i>Restaurar</button>' : ''}
      ${admin || t ? `<div class="menu-wrap"><button class="icon-btn sm" data-menu aria-label="Más acciones de ${esc(r.name)}" aria-expanded="false"><i data-lucide="more-horizontal"></i></button>
        <div class="menu" hidden>
          ${t ? `<a href="page-9.html"><i data-lucide="truck"></i>Ver camión ${esc(t.economic_number)}</a>` : ''}
          ${admin ? `${t ? '<hr>' : ''}${active ? '<button class="danger" data-a="archive"><i data-lucide="archive"></i>Archivar ruta</button>' : S.municipal ? '<button class="danger" data-a="delete"><i data-lucide="trash-2"></i>Eliminar para siempre</button>' : ''}` : ''}
        </div></div>` : ''}
    </div>`;
}
function renderAlert(r) {
  let h = '';
  if (S.deleting) h = `<div class="danger-zone"><div><b>¿Eliminar «${esc(r.name)}» para siempre?</b><small>Se borran su trazo, su geocerca y sus horarios. Si ya tiene recorridos guardados se conserva archivada para no perder el historial. No se puede deshacer.</small></div><button class="btn sm" data-a="del-no">Cancelar</button><button class="btn sm danger" data-a="del-yes">Eliminar</button></div>`;
  else if (statusOf(r) === 'archivada') h = `<div class="notice warn"><i data-lucide="archive"></i><div><b>Ruta archivada.</b> No aparece en el mapa ni en la app de los vecinos.${S.admin && S.municipal ? ' Para borrarla usa <b>⋯ › Eliminar para siempre</b>.' : ''}</div></div>`;
  else if (!lineOf(r)) h = `<div class="notice info"><i data-lucide="spline"></i><div><b>Esta ruta todavía no tiene trazo.</b> Los vecinos ven su horario, pero el panel no puede avisar si el camión se sale de ella.</div>${S.admin ? '<button class="btn sm primary" data-a="trace">Trazar ahora</button>' : ''}</div>`;
  else if (geofence(r) === 'est') h = `<div class="notice warn"><i data-lucide="hexagon"></i><div><b>La geocerca es estimada:</b> se calculó del trazo. Márcala para que el aviso «fuera de ruta» sea exacto.</div>${S.admin ? '<button class="btn sm" data-a="geo">Marcar geocerca</button>' : ''}</div>`;
  else {
    const c = checkOf(r);
    if (c && c.estado !== 'ok' && c.mensaje) h = `<div class="notice warn"><i data-lucide="radio"></i><div>${esc(c.mensaje)}</div></div>`;
  }
  $('rw-alert').innerHTML = h;
}
function renderMapChrome(r) {
  const line = lineOf(r), active = statusOf(r) === 'activa', g = geofence(r), closed = streetsOf(r).length;
  $('rw-tools').innerHTML = line && active && S.admin ? '<button class="btn sm" data-a="trace"><i data-lucide="spline"></i>Rediseñar trazo</button><button class="btn sm" data-a="geo"><i data-lucide="hexagon"></i>Editar geocerca</button>' : '';
  const loop = line && distanceToSegmentM(line[0], line.at(-1), line.at(-1)) < 80;
  $('rw-legend').innerHTML = line ? `<span><i class="lg-start"></i>${loop ? 'Inicio y fin' : 'Inicio'}</span>${loop ? '' : '<span><i class="lg-end"></i>Fin del recorrido</span>'}${g !== 'none' ? `<span><i class="lg-zone${g === 'est' ? ' dash' : ''}" style="--c:${esc(colorOf(r))}"></i>Geocerca ${GEO_TXT[g]}</span>` : ''}${closed ? '<span><i class="lg-closed-dot"></i>Calle cerrada</span>' : ''}` : '';
  $('rw-legend').hidden = !line;
  const empty = $('rw-empty');
  empty.hidden = !!line;
  empty.innerHTML = line ? '' : `<div><span class="si info"><i data-lucide="spline"></i></span><b>Sin trazo todavía</b><small>${active ? 'Marca la zona y deja que la IA proponga el recorrido.' : 'Esta ruta se archivó sin trazo guardado.'}</small>${active && S.admin ? '<button class="btn sm primary" data-a="trace"><i data-lucide="sparkles"></i>Trazar en el mapa</button>' : ''}</div>`;
}
function renderFacts(r) {
  const t = truckOf(r), ss = schedOf(r.id).filter(isOn);
  const first = ss.map(s => hhmm(s.time)).sort()[0];
  $('rw-facts').innerHTML = `
    <div><dt>Largo</dt><dd>${km(r.distance_km)}</dd></div>
    <div><dt>Horarios</dt><dd>${ss.length ? `${ss.length} <small>${esc(daysText(ss.map(s => s.day_of_week)))}</small>` : '—'}</dd></div>
    <div><dt>Primera salida</dt><dd>${first || '—'}</dd></div>
    <div><dt>Camión</dt><dd>${t ? `<a href="page-9.html">${esc(t.economic_number)}</a> <small>${esc(t.plates || '')}</small>` : 'Sin camión'}</dd></div>
    <div><dt>Geocerca</dt><dd class="wrap">${{ own: 'Propia', est: 'Estimada', none: 'Sin geocerca' }[geofence(r)]}</dd></div>`;
}
function renderTabs(r) {
  const nc = streetsOf(r).length;
  $('rw-tablist').innerHTML = `<button data-tab="horario" role="tab">Horario <span class="pill">${schedOf(r.id).length}</span></button><button data-tab="trazo" role="tab">Trazo y geocerca</button><button data-tab="calles" role="tab">Calles cerradas${nc ? ` <span class="pill crit">${nc}</span>` : ''}</button>`;
  document.querySelectorAll('#rw-tablist button').forEach(b => { const on = b.dataset.tab === S.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  document.querySelectorAll('#r-work [data-pane]').forEach(p => { p.hidden = p.dataset.pane !== S.tab; });
}
$('rw-tablist').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (!b) return; S.tab = b.dataset.tab; renderTabs(R(S.sel)); });

function renderHorario(r) {
  const rows = schedOf(r.id), active = statusOf(r) === 'activa';
  const general = schedOf(GENERAL).filter(isOn);
  $('p-horario').innerHTML = `
    ${S.schedErr ? `<div class="notice crit"><i data-lucide="triangle-alert"></i><div>${esc(S.schedErr)}</div></div>` : ''}
    ${rows.length ? rows.map(s => `
      <div class="srow${isOn(s) ? '' : ' off'}">
        <span class="s-day"><b>${esc(DAY_LABEL[s.day_of_week] || '—')}</b></span>
        <span class="s-time">${esc(hhmm(s.time))}</span>
        <span class="chip muted">${esc(WASTE_LABEL[s.waste_type] || s.waste_type)}</span>
        ${s.zone_label ? `<span class="s-zone">${esc(s.zone_label)}</span>` : ''}
        <span class="s-on">${isOn(s) ? '<span class="chip good">Activo</span>' : '<span class="chip muted">En pausa</span>'}</span>
        ${S.admin ? `<button class="icon-btn sm ghost" data-a="sedit" data-id="${esc(s.id)}" title="Cambiar" aria-label="Cambiar este horario"><i data-lucide="pencil"></i></button>` : ''}
      </div>`).join('') : `<div class="empty"><i data-lucide="calendar-plus"></i>Esta ruta todavía no tiene horario propio: los vecinos no saben cuándo pasa.</div>`}
    <div class="s-foot">${active && S.admin ? '<button class="btn sm" data-a="sadd"><i data-lucide="plus"></i>Agregar horario</button>' : ''}<span class="muted">Los vecinos de esta ruta ven estos horarios${general.length ? ` y ${general.length} general${general.length === 1 ? '' : 'es'} de «Todas las rutas»` : ''}.</span></div>`;
}
function renderTrazo(r) {
  const line = lineOf(r), active = statusOf(r) === 'activa', g = geofence(r);
  const m = METHOD[r.planning_mode] || (line ? ['spline', 'Trazo guardado'] : null);
  const geoTxt = { own: 'Marcada a mano. La usa el aviso «fuera de ruta».', est: 'Calculada del trazo: puede marcar como «fuera de ruta» calles vecinas.', none: 'Sin geocerca el panel no avisa si el camión se sale.' }[g];
  $('p-trazo').innerHTML = `
    ${line ? `<div class="trace-now"><span class="si info"><i data-lucide="${m[0]}"></i></span><div><b>${m[1]}</b><small>${km(r.distance_km)}${r.updated_at ? ` · actualizado ${esc(new Date(r.updated_at).toLocaleDateString('es-MX', { dateStyle: 'medium' }))}` : ''}</small></div>${active && S.admin ? '<button class="btn sm" data-a="trace"><i data-lucide="spline"></i>Rediseñar</button>' : ''}</div>`
      : `<div class="trace-now none"><span class="si muted"><i data-lucide="spline"></i></span><div><b>Sin trazo</b><small>Marca la zona en el mapa y elige cómo trazarla: con aprendizaje, con IA o rápida.</small></div>${active && S.admin ? '<button class="btn sm primary" data-a="trace"><i data-lucide="sparkles"></i>Trazar</button>' : ''}</div>`}
    <div>
      <div class="setting"><div class="txt"><b>Aprendizaje ${r.learning_enabled ? 'activo' : 'apagado'}</b><small>${r.learning_enabled ? 'El trazo se ajusta con los recorridos reales de cada día.' : 'El trazo queda fijo. Se enciende al rediseñar la ruta.'}</small></div><span class="chip ${r.learning_enabled ? 'good' : 'muted'}">${r.learning_enabled ? 'Sí' : 'No'}</span></div>
      <div class="setting"><div class="txt"><b>Geocerca · ${GEO_TXT[g]}</b><small>${geoTxt}</small></div>${active && S.admin ? `<button class="btn sm" data-a="geo"><i data-lucide="hexagon"></i>${g === 'own' ? 'Editar' : 'Marcar'}</button>` : ''}</div>
    </div>`;
}
function renderCalles(r) {
  const cs = streetsOf(r);
  $('p-calles').innerHTML = `
    ${cs.map(c => `<div class="closed-row"><span class="si crit"><i data-lucide="construction"></i></span><div class="t"><b>${esc(c.name || 'Calle sin nombre')}</b><small>${esc(c.note || 'La IA la evita al trazar')}</small></div><button class="btn sm" data-a="cshow" data-id="${esc(c.id)}"><i data-lucide="eye"></i>Ver en el mapa</button>${S.admin ? `<button class="btn sm" data-a="cdel" data-id="${esc(c.id)}">Reabrir</button>` : ''}</div>`).join('')
      || '<div class="empty"><i data-lucide="check-circle-2"></i>Ninguna calle cerrada en esta ruta</div>'}
    <div class="s-foot">${S.admin ? '<button class="btn sm" data-a="cadd"><i data-lucide="plus"></i>Marcar calle cerrada</button>' : ''}<span class="muted">La IA evita estas calles al trazar. Al reabrirla vuelve a usarla.</span></div>`;
}

/* Acciones de la ruta elegida */
$('r-work').addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const r = R(S.sel); if (!r) return;
  const id = b.dataset.id;
  switch (b.dataset.a) {
    case 'edit': openRouteForm(r); break;
    case 'trace': go(`page-1.html?redisenar=${encodeURIComponent(r.id)}`); break;
    case 'geo': go(`page-1.html?geocerca=${encodeURIComponent(r.id)}`); break;
    case 'archive':
      await run(() => db.updateRouteInfo(r.id, { is_active: false }, r.updated_at), 'Ruta archivada. Puedes restaurarla desde «Archivadas».');
      break;
    case 'restore': await run(() => db.restoreRoute(r.id), 'Ruta restaurada'); break;
    case 'delete': S.deleting = true; renderAlert(r); icons(); break;
    case 'del-no': S.deleting = false; renderAlert(r); icons(); break;
    case 'del-yes':
      S.deleting = false;
      await run(async () => ((await db.deleteMunicipalRoute(r.id)) === 'archivada'
        ? 'Tiene recorridos guardados: se conserva archivada para no perder el historial'
        : 'Ruta eliminada'), '', { keepSel: false });
      break;
    case 'sadd': openSlot({ routeId: r.id }); break;
    case 'sedit': openSlot({ row: S.schedules.find(s => s.id === id) }); break;
    case 'cshow': {
      const c = S.streets.list.find(x => x.id === id);
      if (c && rmap) { rmap.flyTo({ center: [c.lng, c.lat], zoom: Math.max(rmap.getZoom(), 17) }); $('rmap').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      break;
    }
    case 'cdel': await reopenStreet(id); break;
    case 'cadd': setView('lugares'); startPlacing(); break;
  }
});
async function run(work, okMsg, opts = {}) {
  if (S.busy) return;
  S.busy = true;
  try {
    const msg = await work();
    toast(typeof msg === 'string' && msg ? msg : okMsg, 'success');
    await loadAll(opts);
  } catch (err) {
    toast(friendlyDbError(err, err?.message || 'No se pudo guardar'), 'error');
  } finally { S.busy = false; }
}

/* ── Mapa de la ruta ── */
let rmap = null, rMarkers = [];
const EMPTY = { type: 'FeatureCollection', features: [] };
function makeMap(container) {
  const map = new maplibregl.Map({ container, style: mapStyleFor(document.documentElement.dataset.theme), center: [-102.71, 20.06], zoom: 13, attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
  followTheme(map);
  return map;
}
function marker(map, cls, iconName, lngLat, title = '') {
  const el = document.createElement('div');
  el.className = cls;
  el.title = title;
  el.innerHTML = `<i data-lucide="${iconName}"></i>`;
  return new maplibregl.Marker({ element: el }).setLngLat(lngLat).addTo(map);
}
function initRmap() {
  rmap = makeMap('rmap');
  rmap.on('load', () => {
    rmap.addSource('r-zone', { type: 'geojson', data: EMPTY });
    rmap.addSource('r-line', { type: 'geojson', data: EMPTY });
    rmap.addLayer({ id: 'r-zone-fill', type: 'fill', source: 'r-zone', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 } });
    rmap.addLayer({ id: 'r-zone-line', type: 'line', source: 'r-zone', filter: ['!', ['get', 'est']], paint: { 'line-color': ['get', 'color'], 'line-width': 2 } });
    rmap.addLayer({ id: 'r-zone-est', type: 'line', source: 'r-zone', filter: ['get', 'est'], paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [2, 2] } });
    rmap.addLayer({ id: 'r-line-casing', type: 'line', source: 'r-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.9 } });
    rmap.addLayer({ id: 'r-line', type: 'line', source: 'r-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4 } });
    paintRoute(R(S.sel));
  });
}
function paintRoute(r) {
  if (!r) return;
  if (!rmap) { initRmap(); return; }
  if (!rmap.getSource('r-line')) return;
  const line = lineOf(r), ring = ringOf(r), color = colorOf(r);
  rmap.getSource('r-line').setData(line ? { type: 'Feature', properties: { color }, geometry: { type: 'LineString', coordinates: line } } : EMPTY);
  rmap.getSource('r-zone').setData(ring ? { type: 'Feature', properties: { color, est: !!r.zone_estimated }, geometry: { type: 'Polygon', coordinates: [ring] } } : EMPTY);
  rMarkers.forEach(m => m.remove());
  rMarkers = [];
  if (line) {
    rMarkers.push(marker(rmap, 'emk start', 'play', line[0], 'Inicio'));
    if (distanceToSegmentM(line[0], line.at(-1), line.at(-1)) >= 80) rMarkers.push(marker(rmap, 'emk end', 'flag', line.at(-1), 'Fin'));
  }
  streetsOf(r).forEach(c => rMarkers.push(marker(rmap, 'cmk', 'construction', [c.lng, c.lat], c.name || 'Calle cerrada')));
  icons();
  const pts = [...(line || []), ...(ring || [])];
  if (pts.length) {
    const lngs = pts.map(p => p[0]), lats = pts.map(p => p[1]);
    rmap.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 50, maxZoom: 16, duration: 400 });
  }
}

/* ── Editar datos de la ruta ── */
let editing = null;
function openRouteForm(r) {
  editing = r;
  $('mr-name').value = r.name || '';
  $('mr-desc').value = r.description || '';
  $('mr-service').value = r.service_kind || 'public';
  $('mr-area').value = r.area_kind || 'urban';
  $('mr-kinds').hidden = !S.municipal;
  $('mr-vehicle').innerHTML = '<option value="">Sin camión</option>' + S.vehicles.map(v => `<option value="${esc(v.id)}" ${v.id === r.vehicle_id ? 'selected' : ''}>${esc(v.economic_number)}${v.status !== 'active' ? ' (fuera de servicio)' : ''}</option>`).join('');
  $('mr-error').hidden = true;
  openModal('modal-route');
  setTimeout(() => $('mr-name').focus(), 50);
}
$('mr-save').addEventListener('click', async () => {
  const name = $('mr-name').value.trim();
  if (!name) { $('mr-error').textContent = 'Escribe un nombre para la ruta.'; $('mr-error').hidden = false; return; }
  const fields = { name, description: $('mr-desc').value.trim() || null, vehicle_id: $('mr-vehicle').value || null };
  if (S.municipal) Object.assign(fields, { service_kind: $('mr-service').value, area_kind: $('mr-area').value });
  const btn = $('mr-save'); btn.disabled = true;
  try {
    await db.updateRouteInfo(editing.id, fields, editing.updated_at);
    closeAll();
    toast('Ruta actualizada', 'success');
    await loadAll();
  } catch (err) {
    $('mr-error').textContent = friendlyDbError(err, err?.message || 'No se pudo guardar');
    $('mr-error').hidden = false;
  } finally { btn.disabled = false; }
});
$('mr-form').addEventListener('submit', e => { e.preventDefault(); $('mr-save').click(); });

/* ── Agregar o cambiar un horario ── */
let slot = null;
$('ms-day').innerHTML = DAYS.map(d => `<option value="${d}">${DAY_LABEL[d]}</option>`).join('');
$('ms-waste').innerHTML = Object.entries(WASTE_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
function openSlot({ row = null, routeId = null, day = null } = {}) {
  if (!S.admin) return;
  slot = row;
  const key = row ? (row.route_id || GENERAL) : (routeId || GENERAL);
  const active = S.routes.filter(r => statusOf(r) === 'activa');
  $('ms-route').innerHTML = `<option value="${GENERAL}">Todas las rutas (generales)</option>` + active.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
  $('ms-route').value = key;
  $('ms-day').value = String(row?.day_of_week || day || (((new Date().getDay() + 6) % 7) + 1));
  $('ms-time').value = row ? hhmm(row.time) : '07:00';
  $('ms-waste').value = row?.waste_type || 'general';
  $('ms-zone').value = row?.zone_label || '';
  $('ms-active').checked = row ? isOn(row) : true;
  $('ms-t').textContent = row ? 'Cambiar horario' : 'Agregar horario';
  $('ms-sub').textContent = key === GENERAL ? 'Lo ven los vecinos de todas las rutas.' : 'Lo ven los vecinos de esta ruta en su app.';
  $('ms-del').hidden = !row;
  $('ms-error').hidden = true;
  openModal('modal-slot');
}
$('ms-route').addEventListener('change', e => { $('ms-sub').textContent = e.target.value === GENERAL ? 'Lo ven los vecinos de todas las rutas.' : 'Lo ven los vecinos de esta ruta en su app.'; });
$('ms-save').addEventListener('click', async () => {
  const built = buildSchedulePayload({
    id: slot?.id, day: $('ms-day').value, time: $('ms-time').value, waste: $('ms-waste').value,
    routeId: $('ms-route').value, zone: $('ms-zone').value, active: $('ms-active').checked,
  });
  if (!built.ok) { $('ms-error').textContent = built.error; $('ms-error').hidden = false; return; }
  const btn = $('ms-save'); btn.disabled = true;
  try {
    await db.savePickupSchedule(built.args);
    closeAll();
    toast(slot ? 'Horario actualizado' : 'Horario agregado', 'success');
    await loadAll();
  } catch (err) {
    $('ms-error').textContent = friendlyDbError(err);
    $('ms-error').hidden = false;
  } finally { btn.disabled = false; }
});
$('ms-del').addEventListener('click', async () => {
  if (!slot || !confirm('¿Quitar este horario? Los vecinos dejan de verlo.')) return;
  try {
    await db.deletePickupSchedule(slot.id);
    closeAll();
    toast('Horario quitado', 'success');
    await loadAll();
  } catch (err) { $('ms-error').textContent = friendlyDbError(err, 'No se pudo quitar'); $('ms-error').hidden = false; }
});
$('ms-form').addEventListener('submit', e => { e.preventDefault(); $('ms-save').click(); });

/* ══ Vista Semana ══ */
function renderWeek() {
  const today = ((new Date().getDay() + 6) % 7) + 1;
  const active = S.routes.filter(r => statusOf(r) === 'activa');
  const rows = [{ id: GENERAL, name: 'Todas las rutas', sub: 'Horarios generales', color: '#64748b' },
    ...active.map(r => ({ id: r.id, name: r.name, sub: truckOf(r)?.economic_number || 'Sin camión', color: colorOf(r) }))];
  $('week-error').innerHTML = S.schedErr ? `<div class="notice crit" style="margin:0 18px 12px"><i data-lucide="triangle-alert"></i><div>${esc(S.schedErr)}</div></div>` : '';
  $('week-sub').textContent = S.admin ? 'Cuándo pasa cada ruta. Toca un horario para cambiarlo o un espacio vacío para agregar uno.' : 'Cuándo pasa cada ruta.';
  const perDay = Object.fromEntries(DAYS.map(d => [d, 0]));
  const body = rows.map(row => {
    const list = schedOf(row.id);
    const cells = DAYS.map(d => {
      const ss = list.filter(s => s.day_of_week === d);
      ss.forEach(s => { if (isOn(s)) perDay[d]++; });
      /* Como en el diseño: el «+» solo aparece en los días vacíos; un segundo horario el mismo día se agrega desde la ventana. */
      return `<td>${ss.map(s => `<button class="slot${isOn(s) ? '' : ' off'}" data-s="${esc(s.id)}" style="--c:${esc(row.color)}" ${S.admin ? '' : 'disabled'} aria-label="${esc(row.name)}, ${DAY_LABEL[d]}, ${esc(hhmm(s.time))}, ${esc(WASTE_LABEL[s.waste_type] || s.waste_type)}${isOn(s) ? '' : ', en pausa'}"><b>${esc(hhmm(s.time))}</b><small><i data-lucide="${WASTE_ICON[s.waste_type] || 'trash-2'}"></i>${esc(WASTE_LABEL[s.waste_type] || s.waste_type)}</small>${s.zone_label ? `<small class="s-z">${esc(s.zone_label)}</small>` : ''}</button>`).join('')
        || (S.admin ? `<button class="slot add" data-add="${esc(row.id)}" data-d="${d}" aria-label="Agregar horario a ${esc(row.name)} el ${DAY_LABEL[d]}" title="Agregar horario"><i data-lucide="plus"></i></button>` : '')}</td>`;
    }).join('');
    return `<tr><th class="wk-route">${row.id === GENERAL ? `<span class="link-row static"><span class="swatch" style="background:${row.color}"></span><span><b>${esc(row.name)}</b><small>${esc(row.sub)}</small></span></span>` : `<button class="link-row" data-r="${esc(row.id)}"><span class="swatch" style="background:${esc(row.color)}"></span><span><b>${esc(row.name)}</b><small>${esc(row.sub)}</small></span></button>`}</th>${cells}</tr>`;
  }).join('');
  $('week').innerHTML = `<thead><tr><th class="wk-route">Ruta</th>${DAYS.map(d => `<th class="${d === today ? 'next' : ''}">${DAY_SHORT[d]}${d === today ? '<small>Hoy</small>' : ''}</th>`).join('')}</tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr><th class="wk-route">Salidas activas<small>por día</small></th>${DAYS.map(d => `<td>${perDay[d]}</td>`).join('')}</tr></tfoot>`;
  icons();
}
$('week').addEventListener('click', e => {
  const link = e.target.closest('[data-r]');
  if (link) { setView('rutas'); selectRoute(link.dataset.r); return; }
  const s = e.target.closest('[data-s]');
  if (s) { openSlot({ row: S.schedules.find(x => x.id === s.dataset.s) }); return; }
  const add = e.target.closest('[data-add]');
  if (add) openSlot({ routeId: add.dataset.add, day: Number(add.dataset.d) });
});

/* ══ Vista Tiraderos y calles cerradas ══ */
let lmap = null, lMarkers = [], placing = null, dumps = null, pendingMk = null;
function initLmap() {
  lmap = makeMap('lmap');
  lmap.on('load', () => {
    lmap.addSource('l-zones', { type: 'geojson', data: EMPTY });
    lmap.addLayer({ id: 'l-zones-fill', type: 'fill', source: 'l-zones', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.08 } });
    lmap.addLayer({ id: 'l-zones-line', type: 'line', source: 'l-zones', paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': 0.6 } });
    paintPlaces(true);
    if (S.admin) {
      dumps = mountDumpSites({ map: lmap, stage: $('dump-host'), actions: $('dump-actions') });
      /* open() exige el estilo listo con todas sus fuentes; justo tras añadir las zonas aún no lo está. */
      lmap.once('idle', () => { $('dump-host').querySelector('.empty')?.remove(); dumps.open(); });
    } else {
      $('dump-host').innerHTML = '<div class="empty">Solo el administrador ve y cambia los tiraderos.</div>';
    }
  });
  lmap.on('click', e => {
    if (!placing) return;
    placing = { lng: e.lngLat.lng, lat: e.lngLat.lat };
    pendingMk?.remove();
    pendingMk = marker(lmap, 'cmk pending', 'construction', [placing.lng, placing.lat], 'Calle por guardar');
    icons();
    renderClosedForm();
  });
}
function paintPlaces(fit = false) {
  if (!lmap?.getSource('l-zones')) return;
  const zones = S.routes.filter(r => statusOf(r) === 'activa' && ringOf(r))
    .map(r => ({ type: 'Feature', properties: { color: colorOf(r) }, geometry: { type: 'Polygon', coordinates: [ringOf(r)] } }));
  lmap.getSource('l-zones').setData({ type: 'FeatureCollection', features: zones });
  lMarkers.forEach(m => m.remove());
  lMarkers = S.streets.list.map(c => marker(lmap, 'cmk', 'construction', [c.lng, c.lat], c.name || 'Calle cerrada'));
  icons();
  const pts = [...zones.flatMap(z => z.geometry.coordinates[0]), ...S.streets.list.map(c => [c.lng, c.lat])];
  if (fit && pts.length) {
    const lngs = pts.map(p => p[0]), lats = pts.map(p => p[1]);
    lmap.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 40, maxZoom: 15, duration: 0 });
  }
}
function renderStreets() {
  const { list, shared, note } = S.streets;
  $('closed-add').hidden = !S.admin;
  $('closed-note').innerHTML = shared ? '' : `<div class="notice warn" style="margin:0 18px 10px"><i data-lucide="hard-drive"></i><div>Se guardan solo en este navegador (${esc(note || 'sin conexión con la base')}).</div></div>`;
  $('closed-list').innerHTML = list.map(c => `<li><button class="place" data-c="${esc(c.id)}"><span class="cmk static"><i data-lucide="construction"></i></span><span class="t"><b>${esc(c.name || 'Calle sin nombre')}</b><small>${esc(c.note || `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`)}</small></span></button>${S.admin ? `<button class="btn sm" data-reopen="${esc(c.id)}">Reabrir</button>` : ''}</li>`).join('')
    || '<li class="empty"><i data-lucide="check-circle-2"></i>No hay calles cerradas</li>';
  paintPlaces();
  icons();
}
function startPlacing() {
  if (!S.admin) return;
  placing = 'pick';
  renderClosedForm();
  /* En pantallas angostas el mapa queda arriba de la lista: se lleva a la vista para tocarlo. */
  if (window.innerWidth <= 1180) setTimeout(() => $('lmap').scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
}
function renderClosedForm() {
  const host = $('closed-form');
  if (!placing) { host.innerHTML = ''; pendingMk?.remove(); pendingMk = null; return; }
  if (placing === 'pick') {
    host.innerHTML = '<div class="notice info" style="margin:0 18px 12px"><i data-lucide="mouse-pointer-click"></i><div><b>Toca la calle en el mapa.</b> Pon el punto justo sobre el tramo cerrado.</div><button class="btn sm" data-cancel-place>Cancelar</button></div>';
  } else {
    host.innerHTML = `<form class="inline-form" style="margin:0 18px 12px" data-closed-form>
      <label class="field"><span>Nombre de la calle <span class="hint">· opcional</span></span><input class="input" name="name" maxlength="80" placeholder="Ej. Calle Hidalgo entre Juárez y Morelos"></label>
      <label class="field"><span>Motivo <span class="hint">· opcional</span></span><input class="input" name="note" maxlength="120" placeholder="Ej. Obra, muy angosta, sin salida"></label>
      <div class="acts"><button class="btn" type="button" data-cancel-place>Cancelar</button><button class="btn primary" type="submit"><i data-lucide="construction"></i>Guardar calle</button></div></form>`;
    host.querySelector('input').focus({ preventScroll: true });
    host.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  icons();
}
$('closed-add').addEventListener('click', startPlacing);
$('closed-form').addEventListener('click', e => { if (e.target.closest('[data-cancel-place]')) { placing = null; renderClosedForm(); } });
$('closed-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (!placing || placing === 'pick') return;
  const f = new FormData(e.target);
  try {
    await addBlockedStreet({ lng: placing.lng, lat: placing.lat, name: String(f.get('name') || '').trim() || null, note: String(f.get('note') || '').trim() || null }, S.streets.shared);
    placing = null; renderClosedForm();
    toast('Calle cerrada guardada: la IA ya no la usa', 'success');
    S.streets = await loadBlockedStreets();
    renderStreets(); renderList(); renderWork();
  } catch (err) { toast(friendlyDbError(err, err?.message || 'No se pudo guardar'), 'error'); }
});
$('closed-list').addEventListener('click', async e => {
  const show = e.target.closest('[data-c]');
  if (show) { const c = S.streets.list.find(x => x.id === show.dataset.c); if (c && lmap) lmap.flyTo({ center: [c.lng, c.lat], zoom: 17 }); return; }
  const re = e.target.closest('[data-reopen]');
  if (re) await reopenStreet(re.dataset.reopen);
});
async function reopenStreet(id) {
  const c = S.streets.list.find(x => x.id === id);
  if (!c || !confirm(`¿Reabrir «${c.name || 'esta calle'}»? La IA volverá a usarla al trazar.`)) return;
  try {
    await removeBlockedStreet(id, S.streets.shared);
    toast('Calle reabierta', 'success');
    S.streets = await loadBlockedStreets();
    renderStreets(); renderList(); renderWork();
  } catch (err) { toast(friendlyDbError(err, err?.message || 'No se pudo reabrir'), 'error'); }
}

/* ══ Vista Negocios (misma lista, descarga e impresión que antes en la ventana del mapa) ══ */
let bmap = null, bizCatalog = null;
function initNegocios() {
  bmap = makeMap('bmap');
  const layer = createBusinessLayer(bmap, maplibregl);
  /* «Ver en mapa» de la lista: en pantallas angostas el mapa queda arriba, así que se lleva a la vista. */
  const showOnMap = layer.show.bind(layer);
  layer.show = (list, focusId) => { showOnMap(list, focusId); if (window.innerWidth <= 1180) $('bmap').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  bizCatalog = mountMunicipalCatalog({
    container: $('biz-host'), tabs: ['businesses'], data: db, profile: S.profile, vehicles: () => S.vehicles,
    businessMap: layer, reload: () => loadAll(),
  });
  bizCatalog.open();
  bmap.on('load', async () => {
    try {
      const list = await db.getBusinesses();
      layer.show(list.map(b => ({ ...b, route_name: R(b.route_id)?.name || '' })));
    } catch { /* la lista ya muestra el error */ }
  });
}

/* ══ Plan de turnos e IA ══ */
let planCatalog = null, aiCatalog = null;
function catalogFor(host, tab) {
  return mountMunicipalCatalog({
    container: host, tabs: [tab], data: db, profile: S.profile, vehicles: () => S.vehicles, reload: () => loadAll(),
  });
}
$('btn-plan').addEventListener('click', () => {
  if (!planCatalog) planCatalog = catalogFor($('plan-host'), 'schedule');
  planCatalog.open();
  openModal('modal-plan');
});
$('ai-pill').addEventListener('click', () => {
  if (!aiCatalog) aiCatalog = catalogFor($('ai-host'), 'ai');
  aiCatalog.open();
  openModal('modal-ai');
});
async function loadAiPill() {
  if (!S.admin || !S.municipal) return;
  try {
    const ai = await db.getAiCandidates();
    const pending = (ai?.recent || []).filter(c => c.status === 'pending').length;
    $('ai-pill-t').innerHTML = pending ? `La IA propone una versión nueva <small>${pending} por revisar</small>` : 'IA de rutas <small>Sin versiones por revisar</small>';
    $('ai-pill').hidden = false;
  } catch { /* la base aún no tiene la IA de rutas: no se muestra */ }
}

/* ══ Vistas ══ */
const VIEWS = ['rutas', 'semana', 'lugares', 'negocios'];
function setView(v, { url = true } = {}) {
  if (!VIEWS.includes(v) || (v === 'negocios' && $('views').querySelector('[data-v="negocios"]').hidden)) v = 'rutas';
  S.view = v;
  document.querySelectorAll('#views button').forEach(b => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  VIEWS.forEach(x => { $('v-' + x).hidden = x !== v; });
  if (v === 'lugares') { if (!lmap) initLmap(); else lmap.resize(); }
  if (v === 'negocios') { if (!bmap) initNegocios(); else bmap.resize(); }
  if (v === 'rutas') rmap?.resize();
  if (url) history.replaceState(null, '', v === 'rutas' ? `${location.pathname}${S.sel ? `?ruta=${encodeURIComponent(S.sel)}` : ''}` : `${location.pathname}#${v}`);
}
$('views').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); });

async function refreshNotifications() {
  try { window.renderNotifications?.(await db.getNotifications()); } catch (err) { console.error('[notifications]', err); }
}

/* ══ Inicio (requiere sesión) ══ */
async function main() {
  const session = await db.getSession();
  if (!session) { window.location.href = 'acceso.html'; return; }
  initShared('Rutas y horarios');
  const p = await db.getCurrentUserProfile().catch(() => null);
  window.renderProfile?.(p);
  S.profile = p || {};
  S.admin = !!p?.canManage;
  S.municipal = !!p?.city;
  $('btn-new-route').hidden = !S.admin;
  $('btn-plan').hidden = !S.admin || !S.municipal;
  $('views').querySelector('[data-v="negocios"]').hidden = !(S.admin && S.municipal && typeof db.getBusinesses === 'function');
  try { await loadAll({ keepSel: false }); }
  catch (err) {
    $('r-list').innerHTML = `<div class="empty"><i data-lucide="triangle-alert"></i>No se pudieron cargar las rutas: ${esc(err.message || err)}</div>`;
    icons();
    window.hidePageLoader?.();
  }
  const params = new URLSearchParams(location.search);
  if (params.get('ruta') && R(params.get('ruta'))) selectRoute(params.get('ruta'), { url: false });
  setView(location.hash.slice(1) || 'rutas', { url: false });
  loadAiPill();
  refreshNotifications();
  setInterval(refreshNotifications, 30_000);
}
main();
