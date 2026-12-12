import { simulateFleet } from './fleet-schedule.js?v=bf8b5069';
/* ══════════════════════════════════════════════════════
   municipal-catalog.js — «Rutas y dispositivos» del municipio
   (migración 20261122000000_municipios.sql).

   · Rutas agrupadas por zona (urbana / rural) con su servicio (público / comercial),
     su camión y el aviso de si el dispositivo del camión corresponde a la zona.
   · Dispositivos por camión y catálogo de modelos (conectividad y zona para la que sirven).
   · Todo el personal consulta (choferes y recolectores ven solo las rutas de su camión);
     solo el administrador municipal crea, edita y elimina. La base de datos aplica las reglas:
     esta pantalla solo oculta los botones que no se podrían usar.
   · Negocios (solo el administrador): los que la gente registra en la app, de su ciudad.
══════════════════════════════════════════════════════ */
import { icon } from './icons.js?v=bf8b5069';
import { escapeHtml } from './html-text.js?v=bf8b5069';
import {
  businessCsv, businessGroups, businessListHtml, downloadText, fileSlug, filterBusinesses, openPrintable, registeredOn,
} from './business-places.js?v=bf8b5069';
const SERVICE = { public: 'Público general', commercial: 'Comercial' };
const AREA = { urban: 'Urbana', rural: 'Rural' };
const SUITED = { urban: 'Urbana', rural: 'Rural', both: 'Urbana y rural' };
const NET = { '2g': '2G', '3g': '3G', '4g': '4G', lte_m: 'LTE-M', nb_iot: 'NB-IoT', lora: 'LoRa', satelital: 'Satelital', otro: 'Otro' };
const CHECK_TONE = { ok: 'ok', no_corresponde: 'warn', sin_dispositivo: 'warn', sin_clasificar: 'warn', sin_camion: 'muted' };
const AI_RECO = {
  mejora: ['ok', 'Recomendado: predice mejor las velocidades que el modelo activo'],
  no_mejora: ['warn', 'No mejora al modelo activo: mejor no aprobarlo'],
  datos_insuficientes: ['muted', 'Faltan jornadas reales para entrenar'],
};
const AI_STATUS = { approved: 'Aprobado: se activa en menos de 15 minutos', rejected: 'Rechazado', retired: 'Estuvo activo',
  superseded: 'Reemplazado por uno más nuevo', informativo: 'Solo informativo' };
const kmh = v => (typeof v === 'number' ? `${v.toFixed(1)} km/h` : '—');
const when = v => (v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

const esc = v => escapeHtml(String(v ?? ''));
const opt = (value, label, selected) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
const opts = (map, selected) => Object.entries(map).map(([k, v]) => opt(k, v, selected)).join('');
const toast = (msg, type) => (window.showToast ? window.showToast(msg, type) : alert(msg));

const CSS = `
#mc-modal .modal { width: min(720px, 94vw); }
.mc-tabs { display: flex; gap: 4px; background: var(--bg-raised); padding: 4px; border-radius: var(--radius-sm); }
.mc-tab { flex: 1; padding: 8px 10px; border: none; border-radius: 6px; cursor: pointer; background: transparent;
  color: var(--text-2); font: 700 11px/1.2 inherit; font-family: inherit; }
.mc-tab.active { background: var(--bg-surface); color: var(--text-1); }
.mc-group { font-size: 10px; font-weight: 700; color: var(--text-2); text-transform: uppercase; letter-spacing: .5px; margin: 6px 0 -4px; }
.mc-list { display: flex; flex-direction: column; gap: 8px; }
.mc-item { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: 10px;
  background: rgba(255,255,255,.05); border: 1px solid var(--border); }
.mc-item.off { opacity: .6; }
.mc-main { flex: 1; min-width: 0; }
.mc-name { font-size: 13px; font-weight: 700; overflow-wrap: anywhere; display: flex; align-items: center; gap: 7px; }
.mc-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
.mc-sub { font-size: 11px; color: var(--text-2); margin-top: 3px; line-height: 1.45; }
.mc-badge { display: inline-flex; align-items: center; gap: 5px; margin-top: 6px; font-size: 11px; font-weight: 600;
  padding: 4px 9px; border-radius: 12px; line-height: 1.35; }
.mc-badge.ok { background: rgba(34,197,94,.14); color: #86efac; }
.mc-badge.warn { background: rgba(245,158,11,.16); color: #fcd34d; }
.mc-badge.muted { background: rgba(148,163,184,.14); color: #cbd5e1; }
.mc-btns { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; flex-shrink: 0; }
.mc-mini { font: inherit; font-size: 11px; font-weight: 600; color: var(--text-1); background: rgba(255,255,255,.08);
  border: 1px solid var(--border); border-radius: 6px; padding: 5px 10px; cursor: pointer; }
.mc-mini:hover { background: rgba(255,255,255,.16); }
.mc-mini.danger:hover { background: rgba(239,68,68,.25); border-color: rgba(239,68,68,.5); }
.mc-empty { font-size: 12px; color: var(--text-2); padding: 8px 2px; }
.mc-error { font-size: 12px; color: #fca5a5; background: rgba(239,68,68,.12); border: 1px solid rgba(239,68,68,.35);
  border-radius: 8px; padding: 8px 10px; line-height: 1.4; }
.mc-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.mc-note { font-size: 11px; color: var(--text-2); line-height: 1.5; }
@media (max-width: 768px) {
  .mc-item { flex-direction: column; }
  .mc-btns { justify-content: flex-start; }
  .mc-mini { min-height: 36px; font-size: 12px; padding: 6px 12px; }
  /* Seis pestañas no caben en una fila del celular: pasan a dos filas de tres. */
  .mc-tabs { flex-wrap: wrap; }
  .mc-tab { min-height: 40px; font-size: 12px; flex: 1 1 30%; }
}`;

/* Con `container` el catálogo se dibuja dentro de la página (sin botón ni ventana) y solo con
   las pestañas de `tabs`: así lo usan Rutas y horarios (Negocios, Plan de turnos, IA) y
   Camiones (Rastreadores y modelos) en el diseño nuevo. */
export function mountMunicipalCatalog({ actions, profile, vehicles, showRoute, editZone, newRoute, redesignRoute, reload, data, businessMap, preview = false, container = null, tabs = null }) {
  const {
    getMunicipalRoutes, getRouteDeviceChecks, updateRouteInfo, deleteMunicipalRoute, restoreRoute,
    getDeviceModels, saveDeviceModel, deleteDeviceModel, getDevices, saveDevice, deleteDevice,
    getAiCandidates, reviewAiCandidate, getBusinesses,
  } = data;
  if (!document.getElementById('mc-css')) {
    const style = document.createElement('style');
    style.id = 'mc-css';
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const admin = !!profile.canManage;
  const seesBusinesses = admin && !preview && typeof getBusinesses === 'function';

  const inline = !!container;
  let btn = null;
  if (!inline) {
    btn = document.createElement('button');
    btn.className = 'btn-secondary';
    btn.id = 'btn-catalog';
    btn.type = 'button';
    btn.innerHTML = `${icon('layers', { size: 13, color: 'currentColor' })} Rutas y dispositivos`;
    actions.appendChild(btn);
  }

  const overlay = document.createElement('div');
  overlay.className = inline ? 'mc-inline' : 'modal-overlay';
  if (!inline) overlay.id = 'mc-modal';
  overlay.innerHTML = inline ? `<div class="mc-tabs" role="tablist"></div><div data-mc-body></div>` : `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="mc-title">
      <div class="modal-header">
        <span class="modal-title" id="mc-title">${icon('layers')} Rutas y dispositivos · ${esc(profile.cityName || '')}</span>
        <button class="modal-close" data-act="close" aria-label="Cerrar">${icon('close')}</button>
      </div>
      <div class="modal-body">
        <div class="mc-tabs" role="tablist">
          <button class="mc-tab active" data-tab="routes" role="tab">Rutas</button>
          <button class="mc-tab" data-tab="schedule" role="tab">Plan de turnos</button>
          <button class="mc-tab" data-tab="devices" role="tab">Dispositivos</button>
          <button class="mc-tab" data-tab="models" role="tab">Modelos</button>
          ${admin ? '<button class="mc-tab" data-tab="ai" role="tab">IA</button>' : ''}
          ${seesBusinesses ? '<button class="mc-tab" data-tab="businesses" role="tab">Negocios</button>' : ''}
        </div>
        <div id="mc-body" data-mc-body></div>
      </div>
    </div>`;
  if (preview) {
    overlay.querySelectorAll('[data-tab="devices"],[data-tab="models"],[data-tab="ai"]').forEach(el => el.remove());
  }
  if (inline) {
    const LABEL = { routes: 'Rutas', schedule: 'Plan de turnos', devices: 'Rastreadores', models: 'Modelos', ai: 'IA', businesses: 'Negocios' };
    const allowed = (tabs || ['routes']).filter(t => (t !== 'ai' || admin) && (t !== 'businesses' || seesBusinesses));
    const bar = overlay.querySelector('.mc-tabs');
    bar.innerHTML = allowed.map((t, i) => `<button class="mc-tab${i ? '' : ' active'}" data-tab="${t}" role="tab">${LABEL[t]}</button>`).join('');
    bar.hidden = allowed.length < 2;
    container.appendChild(overlay);
  } else {
    document.body.appendChild(overlay);
  }
  const body = overlay.querySelector('[data-mc-body]');

  let tab = inline ? ((tabs || ['routes']).find(t => overlay.querySelector(`.mc-tab[data-tab="${t}"]`)) || 'routes') : 'routes';
  let routes = [], checks = [], models = [], devices = [];
  let ai = null;          // { active, recent } o null si la base aún no tiene la migración de IA
  let businesses = null;  // negocios de la ciudad, o null si la base aún no tiene la migración de lugares
  let bizError = '';
  let bizQuery = '';
  let form = null;        // { kind, row } mientras se edita
  let error = '';
  let busy = false;

  const truckName = id => vehicles().find(v => v.id === id)?.economic_number || 'Sin camión';
  const modelName = id => models.find(m => m.id === id)?.name || 'Modelo';

  async function load() {
    error = '';
    bizError = '';
    /* Si fallan los negocios, las demás pestañas siguen funcionando. */
    const biz = seesBusinesses
      ? getBusinesses().catch(err => { bizError = 'No se pudieron cargar los negocios: ' + err.message; return null; })
      : null;
    try {
      [routes, checks, models, devices, ai, businesses] = await Promise.all([getMunicipalRoutes(), getRouteDeviceChecks(), getDeviceModels(),
        getDevices(), admin ? getAiCandidates() : null, biz]);
    } catch (err) { error = 'No se pudo cargar: ' + err.message; }
    render();
  }

  /* ── Pestaña Rutas ── */
  function routeItem(r) {
    const check = checks.find(c => c.route_id === r.id);
    const tone = check ? CHECK_TONE[check.estado] || 'muted' : null;
    const sub = [SERVICE[r.service_kind] || 'Servicio sin clasificar', AREA[r.area_kind] || 'Zona sin clasificar', truckName(r.vehicle_id), r.zone_estimated ? 'Geocerca estimada' : r.zone_geojson ? 'Geocerca dibujada' : 'Sin geocerca']
      .map(esc).join(' · ');
    const buttons = [
      showRoute && r.is_active && r.route_geojson ? `<button class="mc-mini" data-act="view" data-id="${esc(r.id)}">Ver</button>` : '',
      admin && r.is_active ? `<button class="mc-mini" data-act="edit-route" data-id="${esc(r.id)}">Editar</button>` : '',
      admin && !preview && r.is_active ? `<button class="mc-mini" data-act="redesign" data-id="${esc(r.id)}">Rediseñar trazo</button>` : '',
      admin && !preview && r.is_active ? `<button class="mc-mini" data-act="zone" data-id="${esc(r.id)}">Geocerca</button>` : '',
      admin && r.is_active ? `<button class="mc-mini danger" data-act="delete-route" data-id="${esc(r.id)}">Eliminar</button>` : '',
      admin && !r.is_active ? `<button class="mc-mini" data-act="restore-route" data-id="${esc(r.id)}">Restaurar</button>` : '',
    ].join('');
    return `<div class="mc-item ${r.is_active ? '' : 'off'}">
      <div class="mc-main">
        <div class="mc-name"><span class="mc-dot" style="background:${esc(r.color || '#4F8CFF')}"></span>${esc(r.name)}</div>
        <div class="mc-sub">${sub}${r.is_active ? '' : ' · Archivada'}</div>
        ${check && r.is_active ? `<div class="mc-badge ${tone}">${icon(tone === 'ok' ? 'check_circle' : 'warning')} ${esc(check.mensaje)}</div>` : ''}
      </div>
      ${buttons ? `<div class="mc-btns">${buttons}</div>` : ''}
    </div>`;
  }

  function routesTab() {
    const active = routes.filter(r => r.is_active);
    const groups = [['urban', 'Zona urbana'], ['rural', 'Zona rural'], [null, 'Zona sin clasificar']]
      .map(([key, title]) => {
        const list = active.filter(r => (r.area_kind || null) === key);
        return list.length ? `<div class="mc-group">${title} (${list.length})</div><div class="mc-list">${list.map(routeItem).join('')}</div>` : '';
      }).join('');
    const archived = routes.filter(r => !r.is_active);
    const intro = admin
      ? 'Las rutas con historial se archivan al eliminarlas.'
      : 'Solo ves las rutas del camión que tienes asignado. Los cambios los hace el administrador municipal.';
    return `${admin ? '<button class="mc-mini" data-act="create-route">Nueva ruta</button>' : ''}<p class="mc-note">${intro}</p>
      ${groups || '<div class="mc-empty">No hay rutas activas que puedas ver.</div>'}
      ${admin && archived.length ? `<div class="mc-group">Archivadas (${archived.length})</div><div class="mc-list">${archived.map(routeItem).join('')}</div>` : ''}`;
  }

  const num = (name, label, attrs) => `<label class="form-field">${label}<input class="form-input" type="number" name="${name}" ${attrs}></label>`;
  function scheduleForm() {
    const fleet = vehicles().filter(v => v.status === 'active');
    const date = new Date();
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return `<form class="mc-list" data-form="schedule">
      <label>Primer día <input type="date" name="start" required value="${date.toISOString().slice(0,10)}"></label>
      ${num('days','Días de servicio','min="1" max="31" value="2"')}
      <label>Frecuencia <select name="frequency"><option value="daily">Cada ruta todos los días</option><option value="once">Repartir las rutas entre los días</option></select></label>
      <fieldset><legend>Turnos disponibles</legend>${[['dia','Día · 06:00'],['tarde','Tarde · 14:00'],['noche','Noche · 22:00']].map(([v,l]) => `<label><input type="checkbox" name="shift" value="${v}" ${v === 'dia' ? 'checked' : ''}> ${l} </label>`).join('')}</fieldset>
      ${num('hours','Horas disponibles por turno','min="0.25" max="8" step="0.25" value="8"')}
      <fieldset><legend>Camiones disponibles y rendimiento en km/L</legend>${fleet.map(t => `<div><label><input type="checkbox" name="truck" value="${esc(t.id)}" checked> ${esc(t.economic_number)}</label>
        <input type="number" aria-label="km/L de ${esc(t.economic_number)}" name="km-${esc(t.id)}" min="0.01" step="any" placeholder="km/L"></div>`).join('') || 'Sin camiones activos.'}</fieldset>
      <fieldset><legend>Rutas que se atenderán</legend>${routes.filter(r => r.is_active).map(r => `<label><input name="route" type="checkbox" checked value="${esc(r.id)}"> ${esc(r.name)} </label>`).join('') || 'Sin rutas activas.'}</fieldset>
      ${num('price','Precio del combustible (MXN/L)','min="0.01" step="any"')}
      ${num('speed','Velocidad de operación en km/h para traslados y rutas sin tiempo de IA','min="0.1" step="any"')}
      ${num('extraKm','Km adicionales por ruta para traslados y regreso','min="0" step="any" value="0"')}
      ${num('extraMinutes','Minutos adicionales por ruta para descarga o esperas','min="0" step="1" value="0"')}
      <button type="button" class="mc-mini" data-act="example">Probar valores de ejemplo</button><span data-example-note></span>
      <button type="submit" class="btn-primary">Simular distribución</button><div id="mc-schedule-result" aria-live="polite"></div></form>`;
  }
  function renderSchedule(f) {
    const data = new FormData(f);
    const value = n => data.get(n) === '' ? null : Number(data.get(n));
    const selected = new Set(data.getAll('route'));
    const fleet = vehicles().filter(v => v.status === 'active' && data.getAll('truck').includes(v.id));
    const { assignments, pending } = simulateFleet({
      routes: routes.filter(r => r.is_active && selected.has(r.id)),
      trucks: fleet.map(v => ({ id: v.id, name: v.economic_number, kmPerL: value('km-'+v.id) })),
      start: data.get('start'), days: value('days'), shifts: data.getAll('shift'), hours: value('hours'),
      price: value('price'), speed: value('speed'), extraKm: value('extraKm'), extraMinutes: value('extraMinutes'),
      daily: data.get('frequency') === 'daily',
    });
    const clock = m => String(Math.floor(m / 60) % 24).padStart(2,'0') + ':' + String(m % 60).padStart(2,'0') + (m >= 1440 ? ' (+1 día)' : '');
    const total = key => assignments.reduce((sum, a) => sum + a[key], 0);
    const litersLabel = v => v == null ? 'litros pendientes' : v.toFixed(1) + ' L';
    const money = n => n == null ? 'costo pendiente' : n.toLocaleString('es-MX',{style:'currency',currency:'MXN'});
    const completeTotal = key => assignments.length && assignments.every(a => a[key] != null) ? total(key) : null;
    f.querySelector('#mc-schedule-result').innerHTML = `<p><b>Simulación con ${fleet.length} camiones</b> · ${total('km').toFixed(1)} km · ${total('minutes')} min de flota · ${litersLabel(completeTotal('liters'))} · ${money(completeTotal('cost'))} estimados</p>
      ${assignments.map(a => `<div class="mc-item"><div><b>${esc(a.date)} · ${esc(a.truck)} · ${esc(a.route)}</b><div>${clock(a.begin)}–${clock(a.end)} · ${a.minutes} min (${a.source}) · ${a.km.toFixed(1)} km · ${litersLabel(a.liters)} · ${money(a.cost)}</div></div></div>`).join('')}
      ${pending.map(a => `<p class="mc-error">Pendiente · ${esc(a.date)} · ${esc(a.name)} · ${a.reason}</p>`).join('')}`;
  }

  function routeForm(r) {
    const trucks = vehicles().map(v => opt(v.id, v.economic_number, r.vehicle_id)).join('');
    return `<form class="mc-list" data-form="route">
      <div class="form-field"><label class="form-label">Nombre</label>
        <input class="form-input" name="name" required maxlength="160" value="${esc(r.name)}"/></div>
      <div class="form-field"><label class="form-label">Descripción</label>
        <textarea class="form-textarea" name="description" maxlength="500">${esc(r.description || '')}</textarea></div>
      <div class="form-row">
        <div class="form-field"><label class="form-label">Servicio</label>
          <select class="form-select" name="service_kind" required>${opts(SERVICE, r.service_kind || 'public')}</select></div>
        <div class="form-field"><label class="form-label">Zona</label>
          <select class="form-select" name="area_kind" required>${opts(AREA, r.area_kind || 'urban')}</select></div>
      </div>
      <div class="form-field"><label class="form-label">Camión</label>
        <select class="form-select" name="vehicle_id">${opt('', 'Sin camión', r.vehicle_id || '')}${trucks}</select></div>
      ${preview ? num('distance_km','Distancia de ejemplo (km)', `required min="0.01" step="any" value="${esc(r.distance_km)}"`) : '<p class="mc-note">Para dibujar los límites usa «Geocerca» en el catálogo.</p>'}
      ${formButtons()}
    </form>`;
  }

  /* ── Pestaña Dispositivos ── */
  function gpsState(d) {
    if (!d.seen_at || Date.now() - Date.parse(d.seen_at) > 180_000) return 'Sin señal reciente';
    if (d.confirmed_route) return 'Atendiendo ' + d.confirmed_route;
    const names = d.detected_routes || [];
    return names.length === 0 ? 'Fuera de ruta' : names.length === 1 ? `Entrada por confirmar en ${names[0]}` : `Coinciden: ${names.join(', ')}`;
  }
  function devicesTab() {
    const list = devices.map(d => `<div class="mc-item ${d.active ? '' : 'off'}">
      <div class="mc-main">
        <div class="mc-name">${icon('device')} ${esc(d.device_key)}</div>
        <div class="mc-sub">${esc(d.model_name)} · ${esc(NET[d.connectivity] || d.connectivity)} · para zona ${esc((SUITED[d.suited_area] || '').toLowerCase())}</div>
        <div class="mc-sub">Camión asignado: ${esc(truckName(d.vehicle_id))} · Reportado: ${esc(truckName(d.reported_vehicle))} · GPS: ${esc(gpsState(d))}${d.active ? '' : ' · Inactivo'}</div>
      </div>
      ${admin ? `<div class="mc-btns">
        <button class="mc-mini" data-act="edit-device" data-id="${esc(d.device_key)}">Editar</button>
        <button class="mc-mini danger" data-act="delete-device" data-id="${esc(d.device_key)}">Quitar</button></div>` : ''}
    </div>`).join('');
    return `<div class="mc-head"><p class="mc-note">Cada camión lleva un dispositivo. El modelo dice para qué zona sirve.</p>
        ${admin ? '<button class="btn-new" data-act="new-device">+ Registrar dispositivo</button>' : ''}</div>
      <div class="mc-list">${list || '<div class="mc-empty">Sin dispositivos registrados.</div>'}</div>`;
  }
  function deviceForm(d) {
    const isNew = !d;
    const trucks = vehicles().map(v => opt(v.id, v.economic_number, d?.vehicle_id)).join('');
    const modelOpts = models.map(m => opt(m.id, `${m.name} · ${NET[m.connectivity] || m.connectivity} · ${SUITED[m.suited_area]}`, d?.model_id)).join('');
    if (!models.length) return `<div class="mc-error">Primero agrega un modelo en la pestaña «Modelos».</div>${formButtons(true)}`;
    return `<form class="mc-list" data-form="device" data-new="${isNew}">
      <div class="form-field"><label class="form-label">Identificador que reporta el equipo</label>
        <input class="form-input" name="device_key" required maxlength="100" value="${esc(d?.device_key || '')}" ${isNew ? '' : 'readonly'}/></div>
      <div class="form-field"><label class="form-label">Modelo</label>
        <select class="form-select" name="model_id" required>${modelOpts}</select></div>
      <div class="form-field"><label class="form-label">Camión</label>
        <select class="form-select" name="vehicle_id">${opt('', 'Sin asignar', d?.vehicle_id || '')}${trucks}</select></div>
      <div class="form-field"><label class="form-label">Notas</label>
        <input class="form-input" name="notes" maxlength="500" value="${esc(d?.notes || '')}"/></div>
      <label class="vp-check" style="font-size:12px"><input type="checkbox" name="active" ${d && !d.active ? '' : 'checked'}/> Activo</label>
      ${formButtons()}
    </form>`;
  }

  /* ── Pestaña Modelos ── */
  function modelsTab() {
    const used = id => devices.filter(d => d.model_id === id).length;
    const list = models.map(m => `<div class="mc-item">
      <div class="mc-main">
        <div class="mc-name">${esc(m.name)}</div>
        <div class="mc-sub">${esc(NET[m.connectivity] || m.connectivity)} · para zona ${esc((SUITED[m.suited_area] || '').toLowerCase())} · ${used(m.id)} en uso</div>
        ${m.notes ? `<div class="mc-sub">${esc(m.notes)}</div>` : ''}
      </div>
      ${admin ? `<div class="mc-btns">
        <button class="mc-mini" data-act="edit-model" data-id="${esc(m.id)}">Editar</button>
        ${used(m.id) ? '' : `<button class="mc-mini danger" data-act="delete-model" data-id="${esc(m.id)}">Eliminar</button>`}</div>` : ''}
    </div>`).join('');
    return `<div class="mc-head"><p class="mc-note">Por ejemplo: en ciudad un ESP32 con módem celular; en zona rural un equipo de mayor alcance.</p>
        ${admin ? '<button class="btn-new" data-act="new-model">+ Agregar modelo</button>' : ''}</div>
      <div class="mc-list">${list || '<div class="mc-empty">Sin modelos.</div>'}</div>`;
  }
  function modelForm(m) {
    return `<form class="mc-list" data-form="model">
      <div class="form-field"><label class="form-label">Nombre del modelo</label>
        <input class="form-input" name="name" required maxlength="100" value="${esc(m?.name || '')}"/></div>
      <div class="form-row">
        <div class="form-field"><label class="form-label">Conectividad</label>
          <select class="form-select" name="connectivity" required>${opts(NET, m?.connectivity || '4g')}</select></div>
        <div class="form-field"><label class="form-label">Sirve para zona</label>
          <select class="form-select" name="suited_area" required>${opts(SUITED, m?.suited_area || 'urban')}</select></div>
      </div>
      <div class="form-field"><label class="form-label">Notas</label>
        <input class="form-input" name="notes" maxlength="500" value="${esc(m?.notes || '')}"/></div>
      ${formButtons()}
    </form>`;
  }

  /* ── Pestaña IA (solo admin): candidatos que la IA entrena al cerrar cada jornada ── */
  function aiItem(c) {
    const [tone, text] = AI_RECO[c.recommendation] || ['muted', c.recommendation];
    const pending = c.status === 'pending';
    const buttons = [
      pending ? `<button class="mc-mini" data-act="ai-approve" data-id="${esc(c.id)}">Aprobar</button>` : '',
      pending ? `<button class="mc-mini danger" data-act="ai-reject" data-id="${esc(c.id)}">Rechazar</button>` : '',
      c.status === 'retired' ? `<button class="mc-mini" data-act="ai-approve" data-id="${esc(c.id)}">Volver a este</button>` : '',
    ].join('');
    const trained = c.recommendation === 'datos_insuficientes'
      ? `Jornadas reales disponibles: ${c.training_trips}`
      : `Aprendió de ${c.training_trips} recorridos · probado con ${c.holdout_trips} que no vio`;
    return `<div class="mc-item ${pending || c.status === 'approved' ? '' : 'off'}">
      <div class="mc-main">
        <div class="mc-name">${icon('auto_awesome')} Jornada del ${esc(when(c.shift_ended_at || c.created_at))}</div>
        <div class="mc-sub">${esc(trained)}</div>
        ${c.candidate_mae_kmh != null ? `<div class="mc-sub">Error de velocidad: activo ${esc(kmh(c.active_mae_kmh))} → este ${esc(kmh(c.candidate_mae_kmh))}</div>` : ''}
        ${pending ? `<div class="mc-badge ${tone}">${icon(tone === 'ok' ? 'check_circle' : 'warning')} ${esc(text)}</div>`
          : `<div class="mc-sub">${esc(AI_STATUS[c.status] || c.status)}${c.review_note ? ` · «${esc(c.review_note)}»` : ''}</div>`}
      </div>
      ${buttons ? `<div class="mc-btns">${buttons}</div>` : ''}
    </div>`;
  }
  function aiTab() {
    if (!ai) return '<div class="mc-empty">La revisión de modelos de IA todavía no está activada en la base de datos.</div>';
    const act = ai.active;
    const activeCard = act
      ? `<div class="mc-item"><div class="mc-main"><div class="mc-name">${icon('check_circle')} Modelo activo</div>
          <div class="mc-sub">Activo desde ${esc(when(act.activated_at))} · error de velocidad ${esc(kmh(act.candidate_mae_kmh))}</div></div></div>`
      : '<div class="mc-item"><div class="mc-main"><div class="mc-name">Modelo base</div><div class="mc-sub">Todavía no hay un modelo aprobado para este municipio; la IA usa sus valores de fábrica.</div></div></div>';
    const open = ai.recent.filter(c => c.status === 'pending' || c.status === 'approved');
    const history = ai.recent.filter(c => !['pending', 'approved', 'active'].includes(c.status)).slice(0, 8);
    return `<p class="mc-note">Al cerrar cada jornada la IA entrena un modelo nuevo con los recorridos reales y lo compara
        con el activo usando jornadas que no vio. <b>Nada se activa sin tu aprobación</b>; si algo sale mal puedes volver al anterior.</p>
      ${activeCard}
      <div class="mc-group">Por revisar (${open.length})</div>
      <div class="mc-list">${open.map(aiItem).join('') || '<div class="mc-empty">No hay modelos nuevos por revisar.</div>'}</div>
      ${history.length ? `<div class="mc-group">Historial</div><div class="mc-list">${history.map(aiItem).join('')}</div>` : ''}`;
  }

  /* ── Pestaña Negocios (solo admin): los que la gente registra en la app ── */
  const withRouteName = list => list.map(b => ({ ...b, route_name: routes.find(r => r.id === b.route_id)?.name || '' }));
  function businessItem(b) {
    const route = b.route_id ? `Ruta: ${esc(b.route_name || 'asignada')} · ` : '';
    return `<div class="mc-item">
      <div class="mc-main">
        <div class="mc-name">${icon('place')} ${esc(b.name)}</div>
        <div class="mc-sub">${esc(b.business_type)}${b.legal_name ? ` · ${esc(b.legal_name)}` : ''}</div>
        <div class="mc-sub">${esc(b.business_address || 'Sin dirección')}</div>
        <div class="mc-sub">${route}Registrado el ${esc(registeredOn(b.created_at))}</div>
        ${b.route_id ? '' : `<div class="mc-badge warn">${icon('warning')} Ninguna ruta lo atiende todavía: no le llegan avisos del camión</div>`}
      </div>
      ${businessMap ? `<div class="mc-btns"><button class="mc-mini" data-act="biz-view" data-id="${esc(b.id)}">Ver en mapa</button></div>` : ''}
    </div>`;
  }
  function businessList() {
    const { onRoute, noRoute } = businessGroups(filterBusinesses(withRouteName(businesses), bizQuery));
    if (!onRoute.length && !noRoute.length) {
      return `<div class="mc-empty">${bizQuery.trim() ? 'Ningún negocio coincide con la búsqueda.' : 'Todavía no hay negocios registrados en tu ciudad.'}</div>`;
    }
    return [[onRoute, 'Con ruta'], [noRoute, 'Sin ruta']]
      .map(([list, title]) => list.length ? `<div class="mc-group">${title} (${list.length})</div><div class="mc-list">${list.map(businessItem).join('')}</div>` : '')
      .join('');
  }
  function businessesTab() {
    if (bizError) return `<div class="mc-error">${esc(bizError)}</div>`;
    if (!businesses) return '<div class="mc-empty">Los negocios todavía no están activados en la base de datos.</div>';
    const mapBtn = businessMap && businesses.length
      ? `<button class="btn-new" data-act="${businessMap.shown ? 'biz-hide' : 'biz-map'}">${businessMap.shown ? 'Quitar del mapa' : 'Ver todos en el mapa'}</button>`
      : '';
    const search = businesses.length > 5
      ? `<input class="form-input" type="search" data-biz-search maxlength="80" placeholder="Buscar por nombre, giro, dirección o ruta" aria-label="Buscar negocio" value="${esc(bizQuery)}"/>`
      : '';
    const listBtns = businesses.length
      ? `<div class="mc-btns" style="justify-content:flex-start">
          <button class="mc-mini" data-act="biz-csv">${icon('assignment', { size: 12, color: 'currentColor' })} Descargar lista (Excel)</button>
          <button class="mc-mini" data-act="biz-print">Ver lista numerada para imprimir</button></div>`
      : '';
    return `<div class="mc-head"><p class="mc-note">Negocios que la gente registró en la app (${businesses.length}). Solo ves los de tu ciudad; los domicilios particulares nunca se muestran.</p>${mapBtn}</div>
      ${listBtns}${search}<div id="mc-biz-list" style="display:flex;flex-direction:column;gap:14px">${businessList()}</div>`;
  }

  const formButtons = (onlyBack = false) => `<div class="modal-footer" style="padding:0;border:0">
      <button type="button" class="btn-cancel" data-act="back">${onlyBack ? 'Volver' : 'Cancelar'}</button>
      ${onlyBack ? '' : '<button type="submit" class="btn-new">Guardar</button>'}</div>`;

  function render() {
    overlay.querySelectorAll('.mc-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
    if (error) { body.innerHTML = `<div class="mc-error">${esc(error)}</div>`; return; }
    if (form) {
      body.innerHTML = form.kind === 'route' ? routeForm(form.row) : form.kind === 'device' ? deviceForm(form.row) : modelForm(form.row);
      body.querySelector('input:not([readonly]), select')?.focus();
      return;
    }
    body.innerHTML = tab === 'schedule' ? scheduleForm() : tab === 'routes' ? routesTab() : tab === 'devices' ? devicesTab()
      : tab === 'ai' ? aiTab() : tab === 'businesses' ? businessesTab() : modelsTab();
  }

  /* Búsqueda de negocios: solo se redibuja la lista para no perder el foco del campo. */
  body.addEventListener('input', e => {
    if (!e.target.matches('[data-biz-search]')) return;
    bizQuery = e.target.value;
    const list = body.querySelector('#mc-biz-list');
    if (list) list.innerHTML = businessList();
  });

  async function run(work, okMsg) {
    if (busy) return;
    busy = true;
    try {
      const msg = await work();
      form = null;
      toast(msg || okMsg, 'success');
      await load();
      reload?.();
    } catch (err) {
      toast(err.message || 'No se pudo guardar', 'error');
    } finally { busy = false; }
  }

  body.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    if (f.dataset.form === 'schedule') {
      try { renderSchedule(f); } catch (err) { f.querySelector('#mc-schedule-result').textContent = err.message; }
      return;
    }
    const v = Object.fromEntries(new FormData(f));
    if (f.dataset.form === 'route') {
      const r = form.row;
      if (!v.name.trim()) return toast('Escribe un nombre para la ruta.', 'error');
      run(() => updateRouteInfo(r.id, {
        ...(preview ? { distance_km: Number(v.distance_km) } : {}),
        name: v.name.trim(), description: v.description.trim() || null,
        service_kind: v.service_kind, area_kind: v.area_kind, vehicle_id: v.vehicle_id || null,
      }, r.updated_at), r.id ? 'Ruta actualizada' : 'Ruta creada');
    } else if (f.dataset.form === 'device') {
      run(() => saveDevice({ ...v, active: f.elements.active.checked }, f.dataset.new === 'true'), 'Dispositivo guardado');
    } else if (f.dataset.form === 'model') {
      run(() => saveDeviceModel({ ...v, id: form.row?.id }), 'Modelo guardado');
    }
  });

  overlay.addEventListener('click', async e => {
    const tabBtn = e.target.closest('.mc-tab');
    if (tabBtn) { tab = tabBtn.dataset.tab; form = null; render(); return; }
    if (!inline && e.target === overlay) { close(); return; }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    const r = routes.find(x => x.id === id);
    switch (b.dataset.act) {
      case 'close': close(); break;
      case 'back': form = null; render(); break;
      case 'view': close(); showRoute(id); break;
      case 'example': {
        const f = b.form;
        f.elements.price.value = 25;
        f.elements.speed.value = 15;
        f.querySelectorAll('[name^="km-"]').forEach(i => { i.value = 3; });
        f.querySelector('[data-example-note]').textContent = 'Ejemplo ilustrativo con 25 MXN/L, 15 km/h y 3 km/L. Sustituye estos supuestos por mediciones.';
        f.requestSubmit();
        break;
      }
      case 'create-route':
        if (!admin) break;
        if (preview) { form = { kind: 'route', row: {} }; render(); }
        else { close(); newRoute(); }
        break;
      case 'redesign': if (admin && r) { close(); redesignRoute(r); } break;
      case 'zone': if (r && admin) { close(); editZone(r); } break;
      case 'edit-route': if (r) { form = { kind: 'route', row: r }; render(); } break;
      case 'delete-route':
        if (r && confirm(`¿Eliminar la ruta «${r.name}»?\nSi ya tiene historial se archiva para conservarlo.`)) {
          run(async () => (await deleteMunicipalRoute(r.id)) === 'archivada'
            ? 'La ruta tenía historial: quedó archivada' : 'Ruta eliminada');
        }
        break;
      case 'restore-route': if (r) run(() => restoreRoute(r.id), 'Ruta restaurada'); break;
      case 'new-device': form = { kind: 'device', row: null }; render(); break;
      case 'edit-device': form = { kind: 'device', row: devices.find(d => d.device_key === id) }; render(); break;
      case 'delete-device':
        if (confirm(`¿Quitar el dispositivo ${id}?`)) run(() => deleteDevice(id), 'Dispositivo quitado');
        break;
      case 'new-model': form = { kind: 'model', row: null }; render(); break;
      case 'edit-model': form = { kind: 'model', row: models.find(m => m.id === id) }; render(); break;
      case 'delete-model':
        if (confirm(`¿Eliminar el modelo «${modelName(id)}»?`)) run(() => deleteDeviceModel(id), 'Modelo eliminado');
        break;
      case 'ai-approve': {
        const c = ai?.recent.find(x => x.id === id);
        if (!c) break;
        const ask = c.status === 'retired'
          ? '¿Volver a este modelo? Reemplaza al activo en menos de 15 minutos.'
          : c.recommendation === 'no_mejora'
            ? 'Este modelo NO mejora al activo. ¿Aprobarlo de todos modos?'
            : '¿Aprobar este modelo? La IA lo empieza a usar en menos de 15 minutos.';
        if (confirm(ask)) run(async () => { await reviewAiCandidate(id, true); }, 'Modelo aprobado: se activa en menos de 15 minutos');
        break;
      }
      case 'biz-map':
        if (businessMap && businesses?.length) { close(); businessMap.show(withRouteName(businesses)); }
        break;
      case 'biz-view':
        if (businessMap && businesses) { close(); businessMap.show(withRouteName(businesses), id); }
        break;
      case 'biz-hide': businessMap?.hide(); render(); break;
      case 'biz-csv': {
        if (!businesses?.length) break;
        const day = new Date().toLocaleDateString('en-CA');   // AAAA-MM-DD
        downloadText(`negocios-${fileSlug(profile.cityName)}-${day}.csv`, businessCsv(withRouteName(businesses)));
        toast(`Lista descargada: ${businesses.length} negocio${businesses.length === 1 ? '' : 's'}`, 'success');
        break;
      }
      case 'biz-print':
        if (businesses?.length && !openPrintable(businessListHtml(withRouteName(businesses), { city: profile.cityName || '' }))) {
          toast('El navegador bloqueó la ventana. Permite ventanas emergentes para este sitio e inténtalo de nuevo.', 'error');
        }
        break;
      case 'ai-reject': {
        const note = prompt('¿Por qué lo rechazas? (opcional)');
        if (note !== null) run(async () => { await reviewAiCandidate(id, false, note.trim().slice(0, 500)); }, 'Modelo rechazado');
        break;
      }
    }
  });

  function open() { form = null; error = ''; body.innerHTML = '<div class="mc-empty">Cargando…</div>'; overlay.classList.add('open'); load(); }
  function close() { if (!inline) overlay.classList.remove('open'); }
  if (!inline) document.addEventListener('keydown', e => { if (e.key === 'Escape' && overlay.classList.contains('open')) close(); });
  btn?.addEventListener('click', open);
  /** Pestaña visible (modo en página). */
  function setTab(next) { if (overlay.querySelector(`.mc-tab[data-tab="${next}"]`) || !inline) { tab = next; form = null; render(); } }
  return { open, setTab, reload: load };
}
