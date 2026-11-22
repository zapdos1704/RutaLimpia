/* ══════════════════════════════════════════════════════
   municipal-catalog.js — «Rutas y dispositivos» del municipio
   (migración 20261122000000_municipios.sql).

   · Rutas agrupadas por zona (urbana / rural) con su servicio (público / comercial),
     su camión y el aviso de si el dispositivo del camión corresponde a la zona.
   · Dispositivos por camión y catálogo de modelos (conectividad y zona para la que sirven).
   · Todo el personal consulta (choferes y recolectores ven solo las rutas de su camión);
     solo el administrador municipal crea, edita y elimina. La base de datos aplica las reglas:
     esta pantalla solo oculta los botones que no se podrían usar.
══════════════════════════════════════════════════════ */
import { icon } from './icons.js?v=2b83d0cd';
import { escapeHtml } from './fleet-ui.js?v=2b83d0cd';
import {
  getMunicipalRoutes, getRouteDeviceChecks, updateRouteInfo, deleteMunicipalRoute, restoreRoute,
  getDeviceModels, saveDeviceModel, deleteDeviceModel, getDevices, saveDevice, deleteDevice,
  getAiCandidates, reviewAiCandidate,
} from './db.js?v=2b83d0cd';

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
  .mc-tab { min-height: 40px; font-size: 12px; }
}`;

export function mountMunicipalCatalog({ actions, profile, vehicles, showRoute, reload }) {
  if (!document.getElementById('mc-css')) {
    const style = document.createElement('style');
    style.id = 'mc-css';
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const admin = !!profile.canManage;

  const btn = document.createElement('button');
  btn.className = 'btn-secondary';
  btn.id = 'btn-catalog';
  btn.type = 'button';
  btn.innerHTML = `${icon('layers', { size: 13, color: 'currentColor' })} Rutas y dispositivos`;
  actions.appendChild(btn);

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'mc-modal';
  overlay.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="mc-title">
      <div class="modal-header">
        <span class="modal-title" id="mc-title">${icon('layers')} Rutas y dispositivos · ${esc(profile.cityName || '')}</span>
        <button class="modal-close" data-act="close" aria-label="Cerrar">${icon('close')}</button>
      </div>
      <div class="modal-body">
        <div class="mc-tabs" role="tablist">
          <button class="mc-tab active" data-tab="routes" role="tab">Rutas</button>
          <button class="mc-tab" data-tab="devices" role="tab">Dispositivos</button>
          <button class="mc-tab" data-tab="models" role="tab">Modelos</button>
          ${admin ? '<button class="mc-tab" data-tab="ai" role="tab">IA</button>' : ''}
        </div>
        <div id="mc-body"></div>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const body = overlay.querySelector('#mc-body');

  let tab = 'routes';
  let routes = [], checks = [], models = [], devices = [];
  let ai = null;          // { active, recent } o null si la base aún no tiene la migración de IA
  let form = null;        // { kind, row } mientras se edita
  let error = '';
  let busy = false;

  const truckName = id => vehicles().find(v => v.id === id)?.economic_number || 'Sin camión';
  const modelName = id => models.find(m => m.id === id)?.name || 'Modelo';

  async function load() {
    error = '';
    try {
      [routes, checks, models, devices, ai] = await Promise.all([getMunicipalRoutes(), getRouteDeviceChecks(), getDeviceModels(),
        getDevices(), admin ? getAiCandidates() : null]);
    } catch (err) { error = 'No se pudo cargar: ' + err.message; }
    render();
  }

  /* ── Pestaña Rutas ── */
  function routeItem(r) {
    const check = checks.find(c => c.route_id === r.id);
    const tone = check ? CHECK_TONE[check.estado] || 'muted' : null;
    const sub = [SERVICE[r.service_kind] || 'Servicio sin clasificar', AREA[r.area_kind] || 'Zona sin clasificar', truckName(r.vehicle_id)]
      .map(esc).join(' · ');
    const buttons = [
      r.is_active && r.route_geojson ? `<button class="mc-mini" data-act="view" data-id="${esc(r.id)}">Ver</button>` : '',
      admin && r.is_active ? `<button class="mc-mini" data-act="edit-route" data-id="${esc(r.id)}">Editar</button>` : '',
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
      ? 'Para crear una ruta usa «Nueva ruta» en el mapa. Al eliminar, si la ruta ya tiene historial se archiva para no perderlo.'
      : 'Solo ves las rutas del camión que tienes asignado. Los cambios los hace el administrador municipal.';
    return `<p class="mc-note">${intro}</p>
      ${groups || '<div class="mc-empty">No hay rutas activas que puedas ver.</div>'}
      ${admin && archived.length ? `<div class="mc-group">Archivadas (${archived.length})</div><div class="mc-list">${archived.map(routeItem).join('')}</div>` : ''}`;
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
      <p class="mc-note">Para cambiar el trazo o la zona, usa el aprendizaje o la IA desde «Nueva ruta».</p>
      ${formButtons()}
    </form>`;
  }

  /* ── Pestaña Dispositivos ── */
  function gpsState(d) {
    if (!d.seen_at || Date.now() - Date.parse(d.seen_at) > 180_000) return 'Sin señal reciente';
    const names = d.detected_routes || [];
    return names.length === 0 ? 'Fuera de ruta' : names.length === 1 ? `En ${names[0]}` : `Coinciden: ${names.join(', ')}`;
  }
  function devicesTab() {
    const list = devices.map(d => `<div class="mc-item ${d.active ? '' : 'off'}">
      <div class="mc-main">
        <div class="mc-name">${icon('device')} ${esc(d.device_key)}</div>
        <div class="mc-sub">${esc(d.model_name)} · ${esc(NET[d.connectivity] || d.connectivity)} · para zona ${esc((SUITED[d.suited_area] || '').toLowerCase())}</div>
        <div class="mc-sub">Camión: ${esc(truckName(d.vehicle_id))} · GPS: ${esc(gpsState(d))}${d.active ? '' : ' · Inactivo'}</div>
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
    body.innerHTML = tab === 'routes' ? routesTab() : tab === 'devices' ? devicesTab() : tab === 'ai' ? aiTab() : modelsTab();
  }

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
    const v = Object.fromEntries(new FormData(f));
    if (f.dataset.form === 'route') {
      const r = form.row;
      run(() => updateRouteInfo(r.id, {
        name: v.name.trim(), description: v.description.trim() || null,
        service_kind: v.service_kind, area_kind: v.area_kind, vehicle_id: v.vehicle_id || null,
      }, r.updated_at), 'Ruta actualizada');
    } else if (f.dataset.form === 'device') {
      run(() => saveDevice({ ...v, active: f.elements.active.checked }, f.dataset.new === 'true'), 'Dispositivo guardado');
    } else if (f.dataset.form === 'model') {
      run(() => saveDeviceModel({ ...v, id: form.row?.id }), 'Modelo guardado');
    }
  });

  overlay.addEventListener('click', async e => {
    const tabBtn = e.target.closest('.mc-tab');
    if (tabBtn) { tab = tabBtn.dataset.tab; form = null; render(); return; }
    if (e.target === overlay) { close(); return; }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    const r = routes.find(x => x.id === id);
    switch (b.dataset.act) {
      case 'close': close(); break;
      case 'back': form = null; render(); break;
      case 'view': close(); showRoute(id); break;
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
      case 'ai-reject': {
        const note = prompt('¿Por qué lo rechazas? (opcional)');
        if (note !== null) run(async () => { await reviewAiCandidate(id, false, note.trim().slice(0, 500)); }, 'Modelo rechazado');
        break;
      }
    }
  });

  function open() { form = null; error = ''; body.innerHTML = '<div class="mc-empty">Cargando…</div>'; overlay.classList.add('open'); load(); }
  function close() { overlay.classList.remove('open'); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && overlay.classList.contains('open')) close(); });
  btn.addEventListener('click', open);
  return { open };
}
