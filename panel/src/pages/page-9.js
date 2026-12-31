import '../boot.js';
import '../css/page-9.css';
import {
  getVehicles, getVehicleCrew, getAllUsers, getRoutesByVehicle, getRoutes,
  insertVehicle, updateVehicle, assignCrewMember, removeCrewMember, assignRouteToVehicle, updateVehicleStatus,
  getVehicleUsage, deleteVehicle, updateVehicleColor, updateVehicleStopsPerLoad, MissingColumnError,
  getSession, getCurrentUserProfile, getNotifications, signOut,
} from '../db.js';
import * as db from '../db.js';
import { mountMunicipalCatalog } from '../municipal-catalog.js';
import { icon } from '../icons.js';
import { describeStopsPerLoad, parseStopsPerLoad } from '../vehicle-load.js';
import { COLOR_PALETTE, chosenColorFor, mapColorFor, setLocalColor, isValidHex } from '../vehicle-colors.js';

window.doLogout = async function() { await signOut(); window.location.href = 'acceso.html'; };

const $ = id => document.getElementById(id);
const STATUS_LABEL = { active: 'Activo', maintenance: 'Mantenimiento', inactive: 'Inactivo' };
const TYPE_LABEL   = { compactor: 'Compactador', simple: 'Simple' };
/* vehicle_crew.crew_role solo acepta 'driver' o 'employee' */
const CREW_LABEL   = { driver: 'Conductor', employee: 'Ayudante', collector: 'Ayudante' };

let _vehicles = [], _crew = [], _users = [], _vehicleRoutes = {}, _allRoutes = [];
let _crewVehicleId = null, _routeVehicleId = null;

const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

function crewOf(vehicleId) {
  return _crew.filter(c => c.vehicle_id === vehicleId)
              .sort((a, b) => (a.crew_role === 'driver' ? -1 : 1));
}

function renderStats() {
  const by = st => _vehicles.filter(v => v.status === st).length;
  const noDriver = _vehicles.filter(v => v.status !== 'inactive' && !crewOf(v.id).some(c => c.crew_role === 'driver')).length;
  $('stat-total').textContent = _vehicles.length;
  $('stat-total-sub').textContent = by('maintenance') ? `${by('maintenance')} en taller` : 'Ninguno en taller';
  $('stat-active').textContent = by('active');
  $('stat-active-sub').textContent = by('inactive') ? `${by('inactive')} fuera de servicio` : 'Toda la flota disponible';
  $('stat-capacity').innerHTML = _vehicles.reduce((s, v) => s + Number(v.capacity_tons || 0), 0).toFixed(1) + ' <small>t</small>';
  $('stat-crew').textContent = _crew.length;
  $('stat-crew-sub').textContent = noDriver ? `${noDriver} ${noDriver === 1 ? 'camión' : 'camiones'} sin chofer` : 'Todos tienen chofer';
}

/* ── Color del camión en el mapa ──
   Se guarda en vehicles.color si esa columna existe; si no, queda en este
   navegador. La interfaz dice cuál de los dos ocurrió, para que nadie crea que
   el color se compartió cuando en realidad es local. */
let _colorIsLocalOnly = false;

function colorBlock(vehicle) {
  const chosen = chosenColorFor(vehicle);
  const porEstado = vehicle.status !== 'active';
  const swatches = COLOR_PALETTE.map(c => `
    <button class="tc-swatch ${c.hex === chosen ? 'active' : ''}"
            style="background:${c.hex}" title="${c.name}"
            aria-label="Color ${c.name}"
            onclick="setVehicleColor('${vehicle.id}', '${c.hex}', this)"></button>`).join('');

  return `<div>
    <div class="tc-color ${porEstado ? 'overridden' : ''}">
      <span class="tc-color-label">Color en el mapa</span>
      <div class="tc-swatches" role="group" aria-label="Color en el mapa">${swatches}</div>
    </div>
    ${porEstado ? `<div class="tc-color-note">Ahora se ve ${vehicle.status === 'maintenance' ? 'rojo por avería' : 'gris por estar inactivo'}; el color elegido vuelve al reactivarlo.</div>` : ''}
  </div>`;
}

window.setVehicleColor = async function(vehicleId, hex, btn) {
  if (!isValidHex(hex)) return;
  const vehicle = _vehicles.find(v => v.id === vehicleId);
  if (!vehicle) return;

  /* Se pinta al instante: el color es una preferencia visual, no debe hacer
     esperar a la red para responder. */
  btn.closest('.tc-swatches').querySelectorAll('.tc-swatch').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  vehicle.color = hex;

  try {
    await updateVehicleColor(vehicleId, hex);
    _colorIsLocalOnly = false;
    showToast(`${vehicle.economic_number} en ${COLOR_PALETTE.find(c => c.hex === hex)?.name || hex}`, 'info');
  } catch (err) {
    if (err instanceof MissingColumnError) {
      setLocalColor(vehicleId, hex);
      if (!_colorIsLocalOnly) {
        _colorIsLocalOnly = true;
        showToast('Color guardado solo en este navegador (falta la columna vehicles.color)', 'info');
      } else {
        showToast(`${vehicle.economic_number} en ${COLOR_PALETTE.find(c => c.hex === hex)?.name || hex}`, 'info');
      }
    } else {
      console.error('[updateVehicleColor]', err);
      setLocalColor(vehicleId, hex);
      showToast('No se pudo guardar en la base; queda en este navegador', 'warn');
    }
  }
  renderTrucks();
};

/* ── Tarjeta de cada camión (diseño nuevo) ── */
const VEHICLE_CHIP = {
  active:      { label: 'Activo',            icon: 'circle-check', cls: 'good' },
  maintenance: { label: 'En taller',         icon: 'wrench',       cls: 'crit' },
  inactive:    { label: 'Fuera de servicio', icon: 'circle-slash', cls: 'muted' },
};
const chipFor = st => { const c = VEHICLE_CHIP[st] || { label: st || '—', icon: 'circle', cls: 'muted' }; return `<span class="chip ${c.cls}"><i data-lucide="${c.icon}"></i>${escapeHtml(c.label)}</span>`; };
const initials = n => String(n || '?').replace(/\./g, '').trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('') || '?';
const icons = () => window.lucide?.createIcons({ attrs: { 'aria-hidden': 'true' } });

function routeFact(vehicleId) {
  const route = _vehicleRoutes[vehicleId];
  const km = route?.distance_km ? ` · ${Number(route.distance_km).toFixed(1)} km` : '';
  return `<div><dt>Ruta</dt><dd>${route ? escapeHtml(route.name) + km : '<span class="muted">Sin ruta asignada</span>'}
    <button class="link-btn" data-manage onclick="openRouteModal('${vehicleId}')">${route ? 'Cambiar' : 'Asignar'}</button></dd></div>`;
}
function loadFact(vehicle) {
  const d = describeStopsPerLoad(vehicle);
  return `<div><dt>Por carga</dt><dd>${escapeHtml(d.valueText)} <span class="muted" style="font-weight:400">· ${escapeHtml(d.detail)}</span>
    <button class="link-btn" data-manage onclick="openLoadModal('${vehicle.id}')">${escapeHtml(d.action)}</button></dd></div>`;
}
function crewBlock(vehicle) {
  const crew = crewOf(vehicle.id);
  const people = crew.map(c => `<span class="person"><span class="ini">${escapeHtml(initials(c.user?.name))}</span>${escapeHtml(c.user?.name || 'Sin nombre')}<em>${c.crew_role === 'driver' ? 'chofer' : 'ayudante'}</em>
      <button data-manage onclick="unassign('${c.id}')" aria-label="Quitar a ${escapeHtml(c.user?.name || 'esta persona')}" title="Quitar de la cuadrilla"><i data-lucide="x"></i></button></span>`).join('');
  const noDriver = !crew.some(c => c.crew_role === 'driver');
  return `<div class="field"><span style="font-size:12px;color:var(--ink-3);font-weight:500">Cuadrilla</span><div class="crew">
    ${noDriver ? '<span class="chip warn"><i data-lucide="user-x"></i>Sin chofer</span>' : ''}${people}
    <button class="link-btn" data-manage onclick="openCrewModal('${vehicle.id}')"><i data-lucide="user-plus" style="width:14px;height:14px"></i>Asignar</button>
  </div></div>`;
}

/* Búsqueda y filtros de la lista */
let _truckFilter = 'all', _truckQuery = '';
const fold = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const TRUCK_FILTERS = [
  ['all', 'Todos', () => true],
  ['active', 'Activos', v => v.status === 'active'],
  ['maintenance', 'En taller', v => v.status === 'maintenance'],
  ['inactive', 'Fuera de servicio', v => v.status === 'inactive'],
  ['noroute', 'Sin ruta', v => !_vehicleRoutes[v.id]],
];
function renderFilters() {
  $('truck-filters').innerHTML = TRUCK_FILTERS.map(([k, l, fn]) => `<button class="fchip${_truckFilter === k ? ' on' : ''}" data-f="${k}" aria-pressed="${_truckFilter === k}">${l} <b>${_vehicles.filter(fn).length}</b></button>`).join('');
}
$('truck-filters').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { _truckFilter = b.dataset.f; renderTrucks(); } });
$('truck-q').addEventListener('input', e => { _truckQuery = fold(e.target.value.trim()); renderTrucks(); });

function renderTrucks() {
  renderFilters();
  const el = $('truck-grid');
  if (!_vehicles.length) {
    el.innerHTML = '<div class="empty-state card"><i data-lucide="truck"></i>No hay camiones registrados. Usa «Agregar camión» para dar de alta el primero.</div>';
    icons();
    return;
  }
  const test = TRUCK_FILTERS.find(f => f[0] === _truckFilter)?.[2] || (() => true);
  const list = _vehicles.filter(v => test(v) && (!_truckQuery || fold([v.economic_number, v.plates, v.brand, v.model, ...crewOf(v.id).map(c => c.user?.name)].join(' ')).includes(_truckQuery)));
  el.innerHTML = list.map(v => {
    const broken = v.status === 'maintenance';
    const off = v.status === 'inactive';
    const meta = [v.plates || 'sin placas', [v.brand, v.model].filter(Boolean).join(' '), v.year].filter(Boolean).join(' · ');
    return `
    <article class="card icard ${v.status}" id="truck-${v.id}">
      <div class="ic-head">
        <span class="ic-color" style="background:${mapColorFor(v)}" title="Color en el mapa"><i data-lucide="truck"></i></span>
        <div><h3>${escapeHtml(v.economic_number)}</h3><small>${escapeHtml(meta)}</small></div>
        ${chipFor(v.status)}
      </div>
      ${broken ? `<div class="notice crit"><i data-lucide="wrench"></i><div><b>Camión con avería</b><div>${escapeHtml(v.notes || 'Fuera de servicio por mantenimiento.')}</div></div></div>` : ''}
      <dl class="facts">
        ${routeFact(v.id)}
        <div><dt>Capacidad</dt><dd>${v.capacity_tons ?? '—'} t · ${escapeHtml(TYPE_LABEL[v.type] || v.type || '—')}</dd></div>
        ${loadFact(v)}
      </dl>
      ${crewBlock(v)}
      <div class="ic-foot" data-manage>
        <button class="btn sm" onclick="openTruckModal('${v.id}')"><i data-lucide="pencil"></i>Editar</button>
        ${off ? `<button class="btn sm" onclick="cycleStatus('${v.id}', 'active')"><i data-lucide="rotate-ccw"></i>Volver a activar</button>`
              : `<button class="btn sm" onclick="cycleStatus('${v.id}', '${broken ? 'active' : 'maintenance'}')"><i data-lucide="${broken ? 'check' : 'wrench'}"></i>${broken ? 'Marcar reparado' : 'Reportar avería'}</button>`}
        <div class="menu-wrap"><button class="icon-btn sm ghost" data-menu aria-label="Más acciones de ${escapeHtml(v.economic_number)}" aria-expanded="false"><i data-lucide="more-horizontal"></i></button>
          <div class="menu" hidden>
            <a href="page-1.html?vehiculo=${encodeURIComponent(v.id)}"><i data-lucide="map"></i>Ver en el mapa</a>
            <button onclick="openRouteModal('${v.id}')"><i data-lucide="route"></i>Asignar ruta</button>
            <button onclick="openCrewModal('${v.id}')"><i data-lucide="users"></i>Cambiar cuadrilla</button>
            <hr><button class="danger" onclick="openDeleteModal('${v.id}')"><i data-lucide="archive"></i>Dar de baja o eliminar</button>
          </div></div>
      </div>
    </article>`;
  }).join('') || '<div class="empty-state card"><i data-lucide="search-x"></i>Ningún camión coincide con la búsqueda.</div>';
  icons();
}

/* ── Modal: nuevo camión ── */
let _editingTruckId = null;
window.openTruckModal = function(id = null) {
  const v = id ? _vehicles.find(x => x.id === id) : null;
  _editingTruckId = v?.id || null;
  $('truck-form-title').textContent = v ? `Editar ${v.economic_number}` : 'Nuevo camión';
  $('v-economic').value = v?.economic_number || '';
  $('v-plates').value   = v?.plates || '';
  $('v-capacity').value = v?.capacity_tons ?? '';
  $('v-year').value     = v?.year ?? '';
  $('v-brand').value    = v?.brand || '';
  $('v-model').value    = v?.model || '';
  $('v-notes').value    = v?.notes || '';
  $('v-type').value = v?.type || 'compactor';
  $('v-status').value = v?.status || 'active';
  $('v-color-block').innerHTML = v ? colorBlock(v) : '';
  $('truck-modal').classList.add('open');
  $('v-economic').focus();
};
window.closeTruckModal = () => $('truck-modal').classList.remove('open');

window.submitTruck = async function(btn) {
  const economic = $('v-economic').value.trim();
  const plates   = $('v-plates').value.trim();
  const capacity = $('v-capacity').value;

  if (!economic) { showToast('El número económico es obligatorio', 'warn');; $('v-economic').focus(); return; }
  if (!plates)   { showToast('Las placas son obligatorias', 'warn');; $('v-plates').focus(); return; }
  if (!capacity) { showToast('La capacidad es obligatoria', 'warn');; $('v-capacity').focus(); return; }

  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Guardando…';
  try {
    const save = _editingTruckId ? form => updateVehicle(_editingTruckId, form) : insertVehicle;
    await save({
      economic_number: economic,
      plates,
      type:          $('v-type').value,
      status:        $('v-status').value,
      capacity_tons: Number(capacity),
      year:          $('v-year').value ? Number($('v-year').value) : null,
      brand:         $('v-brand').value.trim() || null,
      model:         $('v-model').value.trim() || null,
      notes:         $('v-notes').value.trim() || null,
    });
    window.closeTruckModal();
    showToast(_editingTruckId ? 'Camión actualizado' : 'Camión registrado', 'success');
    _editingTruckId = null;
    await loadData();
  } catch (err) {
    console.error('[insertVehicle]', err);
    const msg = /duplicate|unique/i.test(err.message || '')
      ? 'Ya existe un camión con ese número económico o placas'
      : (err.message || 'No se pudo guardar');
    showToast(msg, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
};

/* ── Modal: asignar ruta ── */
const ROUTE_TYPE_LABEL = { residential: 'Residencial', commercial: 'Comercial', market: 'Mercado', rural: 'Rural' };

function routePreview() {
  const route = _allRoutes.find(r => r.id === $('r-route').value);
  if (!route) { $('r-preview').innerHTML = ''; return; }
  const flags = [
    route.has_steep_terrain ? `${icon('terrain')} Pendiente pronunciada` : null,
    route.has_narrow_alleys ? `${icon('road')} Calles angostas` : null,
  ].filter(Boolean);
  $('r-preview').innerHTML = `
    <div class="rp-head">${escapeHtml(route.name)}
      <span class="rp-km">${route.distance_km ? Number(route.distance_km).toFixed(2) + ' km' : ''}</span></div>
    <div class="rp-type">${ROUTE_TYPE_LABEL[route.route_type] || route.route_type}</div>
    ${route.description ? `<div class="rp-desc">${escapeHtml(route.description)}</div>` : ''}
    ${flags.length ? `<div class="rp-flags">${flags.map(f => `<span class="rp-flag">${f}</span>`).join('')}</div>` : ''}
    ${route.collection_notes ? `<div class="rp-notes">${escapeHtml(route.collection_notes)}</div>` : ''}`;
}

window.openRouteModal = function(vehicleId) {
  _routeVehicleId = vehicleId;
  const vehicle = _vehicles.find(v => v.id === vehicleId);
  $('r-vehicle-name').value = `${vehicle.economic_number} — ${vehicle.plates || 'sin placas'}`;

  const current = _vehicleRoutes[vehicleId];
  $('r-route').innerHTML = _allRoutes.length
    ? _allRoutes.map(r => `<option value="${r.id}" ${current?.id === r.id ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('')
    : '<option value="">— no hay rutas registradas —</option>';
  routePreview();
  $('route-modal').classList.add('open');
};
window.closeRouteModal = () => $('route-modal').classList.remove('open');
$('r-route').addEventListener('change', routePreview);

window.submitRoute = async function(btn) {
  const routeId = $('r-route').value;
  if (!routeId) { showToast('No hay rutas para asignar', 'warn');; return; }

  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Asignando…';
  try {
    await assignRouteToVehicle(_routeVehicleId, routeId);
    window.closeRouteModal();
    showToast('Ruta asignada', 'success');
    await loadData();
  } catch (err) {
    console.error('[assignRoute]', err);
    showToast(err.message || 'No se pudo asignar la ruta', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
};

/* ── Modal: domicilios por carga ── */
let _loadVehicleId = null;

window.openLoadModal = function(vehicleId) {
  const vehicle = _vehicles.find(v => v.id === vehicleId);
  if (!vehicle) return;
  _loadVehicleId = vehicleId;
  $('l-vehicle-name').value = `${vehicle.economic_number} — ${vehicle.plates || 'sin placas'}`;
  const d = describeStopsPerLoad(vehicle);
  $('l-value').value = d.hasValue ? d.valueText : '';
  $('l-error').style.display = 'none';
  $('load-modal').classList.add('open');
  $('l-value').focus();
};
window.closeLoadModal = () => $('load-modal').classList.remove('open');
$('l-value').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); document.querySelector('#load-modal .btn-new').click(); } });

window.submitLoad = async function(btn) {
  const parsed = parseStopsPerLoad($('l-value').value);
  const errEl = $('l-error');
  if (!parsed.ok) {
    errEl.textContent = parsed.error;
    errEl.style.display = 'block';
    $('l-value').focus();
    return;
  }
  errEl.style.display = 'none';

  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Guardando…';
  try {
    await updateVehicleStopsPerLoad(_loadVehicleId, parsed.value);
    window.closeLoadModal();
    showToast('Domicilios por carga guardado', 'success');
    await loadData();
  } catch (err) {
    console.error('[updateVehicleStopsPerLoad]', err);
    errEl.textContent = err instanceof MissingColumnError
      ? 'Falta la columna vehicles.stops_per_load: corre primero el SQL 007 en Supabase.'
      : (err.message || 'No se pudo guardar');
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
};

/* ── Cambiar estado (avería / servicio) ── */
window.cycleStatus = async function(vehicleId, next) {
  try {
    await updateVehicleStatus(vehicleId, next);
    showToast(next === 'maintenance' ? 'Camión marcado con avería' : 'Camión de vuelta en servicio', 'success');
    await loadData();
  } catch (err) {
    console.error('[updateVehicleStatus]', err);
    showToast(err.message || 'No se pudo actualizar', 'error');
  }
};

/* ── Modal: asignar personal ── */
window.openCrewModal = function(vehicleId) {
  _crewVehicleId = vehicleId;
  const vehicle = _vehicles.find(v => v.id === vehicleId);
  $('c-vehicle-name').value = `${vehicle.economic_number} — ${vehicle.plates || 'sin placas'}`;

  const assigned = new Set(crewOf(vehicleId).map(c => c.user_id));
  const available = _users.filter(u => !assigned.has(u.id));
  $('c-user').innerHTML = available.length
    ? available.map(u => `<option value="${u.id}">${escapeHtml(u.name)} (${u.role})</option>`).join('')
    : '<option value="">— sin personas disponibles —</option>';
  $('c-role').value = 'driver';
  $('crew-modal').classList.add('open');
};
window.closeCrewModal = () => $('crew-modal').classList.remove('open');

window.submitCrew = async function(btn) {
  const userId = $('c-user').value;
  if (!userId) { showToast('Selecciona una persona', 'warn');; return; }

  btn.disabled = true;
  try {
    await assignCrewMember(_crewVehicleId, userId, $('c-role').value);
    window.closeCrewModal();
    showToast('Personal asignado', 'success');
    await loadData();
  } catch (err) {
    console.error('[assignCrew]', err);
    showToast(err.message || 'No se pudo asignar', 'error');
  } finally {
    btn.disabled = false;
  }
};

/* ── Modal: eliminar camión ──
   Borrar un camión es irreversible y además puede arrastrar su historial, así
   que se pide confirmación escribiendo el número económico y se ofrece siempre
   la alternativa no destructiva (darlo de baja). */
let _deleteVehicleId = null;
let _lastUsage = null;

window.openDeleteModal = function(vehicleId) {
  const v = _vehicles.find(x => x.id === vehicleId);
  if (!v) return;
  _deleteVehicleId = vehicleId;

  $('d-economic').textContent  = v.economic_number;
  $('d-sub').textContent       = [v.plates || 'sin placas', TYPE_LABEL[v.type] || v.type,
                                  v.capacity_tons ? v.capacity_tons + ' t' : null]
                                  .filter(Boolean).join(' · ');
  $('d-avatar').className      = 'tc-avatar ' + v.status;
  $('d-confirm-hint').textContent = v.economic_number;
  $('d-confirm').value         = '';
  $('d-confirm').placeholder   = v.economic_number;
  $('d-confirm-btn').disabled  = true;
  $('d-deactivate').disabled   = v.status === 'inactive';
  $('d-deactivate').innerHTML = icon('pause') + (v.status === 'inactive' ? ' Ya está de baja' : ' Dar de baja');
  $('d-usage').innerHTML       = '<div class="del-usage-row">Revisando qué información tiene ligada…</div>';
  _lastUsage    = null;
  _forceConfirmed = false;
  hideDeleteError();

  $('delete-modal').classList.add('open');
  $('d-confirm').focus();

  loadDeleteUsage(vehicleId);
};

async function loadDeleteUsage(vehicleId) {
  const usage = await getVehicleUsage(vehicleId);
  if (_deleteVehicleId !== vehicleId) return;   // el usuario ya cerró o cambió de camión
  _lastUsage = usage;

  const rows = [];
  rows.push(usage.crew > 0
    ? `<div class="del-usage-row">${icon('engineering')} <span class="du-n">${usage.crew}</span> ${usage.crew === 1 ? 'asignación' : 'asignaciones'} de cuadrilla — <span style="color:#fca5a5">se ${usage.crew === 1 ? 'eliminará' : 'eliminarán'}</span></div>`
    : `<div class="del-usage-row">${icon('engineering')} Sin personal asignado</div>`);

  rows.push(usage.collections > 0
    ? `<div class="del-usage-row">${icon('assignment')} <span class="du-n">${usage.collections}</span> ${usage.collections === 1 ? 'recolección' : 'recolecciones'} en su historial</div>`
    : `<div class="del-usage-row">${icon('assignment')} Sin recolecciones registradas</div>`);

  if (usage.hasGpsHistory) rows.push(`<div class="del-usage-row">${icon('satellite')} Tiene historial GPS guardado</div>`);
  if (usage.hasTelemetry)  rows.push(`<div class="del-usage-row">${icon('sensors')} Tiene un dispositivo con telemetría activa</div>`);

  if (usage.collections > 0 || usage.hasGpsHistory || usage.hasTelemetry) {
    rows.push(`<div class="del-usage-row" style="color:var(--yellow);margin-top:4px">${icon('warning', { cls: 'ic-yellow' })} Si la base protege ese historial, el borrado se rechazará y te lo diremos.</div>`);
  }
  if (usage.unknown.length) {
    rows.push('<div class="del-usage-row" style="color:var(--text-2);margin-top:4px">No se pudo revisar: ' + usage.unknown.join(', ') + '</div>');
  }

  $('d-usage').innerHTML = rows.join('');
}

window.closeDeleteModal = function() {
  _deleteVehicleId = null;
  $('delete-modal').classList.remove('open');
};

/* El botón destructivo solo se habilita cuando el texto coincide exactamente. */
$('d-confirm').addEventListener('input', function() {
  const v = _vehicles.find(x => x.id === _deleteVehicleId);
  $('d-confirm-btn').disabled = !v || this.value.trim() !== v.economic_number;
});
$('d-confirm').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !$('d-confirm-btn').disabled) confirmDelete($('d-confirm-btn'));
});

function hideDeleteError() {
  $('d-error').hidden = true;
  $('d-force-btn').hidden = true;
}

/* Muestra el motivo REAL del rechazo. Según el motivo cambia la salida:
   - fk         → el historial estorba: se ofrece borrarlo también (2ª confirmación)
   - permission → es RLS: ningún botón lo arregla, hay que tocar la política */
function showDeleteError(err, vehicle) {
  const box = $('d-error');
  box.hidden = false;
  $('d-error-raw').textContent = err.raw || err.message || '—';

  if (err.reason === 'fk') {
    $('d-error-title').innerHTML = icon('error', { cls: 'ic-red' }) + ' La base de datos bloqueó el borrado';
    $('d-error-msg').innerHTML = `${escapeHtml(err.message)}
      <div class="de-fix">Puedes:
        <br/>· <strong>Dar de baja</strong> — lo saca de operación y conserva el historial (recomendado).
        <br/>· <strong>Eliminar con todo su historial</strong> — borra también sus recolecciones,
        registros GPS y telemetría. Es irreversible.
        <br/>· O bien, en Supabase, declarar las llaves foráneas como
        <code>ON DELETE CASCADE</code> para que la base lo haga sola.
      </div>`;
    $('d-force-btn').hidden = false;
    $('d-force-btn').disabled = false;
    $('d-force-btn').innerHTML = icon('fire') + ' Eliminar con todo su historial';
    _forceConfirmed = false;
    return;
  }

  if (err.reason === 'permission') {
    $('d-error-title').innerHTML = icon('lock') + ' Supabase no permite borrar';
    $('d-error-msg').innerHTML = `${escapeHtml(err.message)}
      <div class="de-fix">Esto no se arregla desde la página: es una política de seguridad de la base.
        En Supabase → <em>Authentication → Policies</em>, la tabla <code>vehicles</code> necesita una
        política de <code>DELETE</code> para el rol autenticado.
        Mientras tanto, <strong>Dar de baja</strong> sí funciona.
      </div>`;
    return;
  }

  $('d-error-title').innerHTML = icon('error', { cls: 'ic-red' }) + ' No se pudo eliminar';
  $('d-error-msg').textContent = err.message || 'Error desconocido.';
}

/* El borrado con historial exige un segundo clic: el primero solo advierte. */
let _forceConfirmed = false;

window.confirmDelete = async function(btn, force = false) {
  const v = _vehicles.find(x => x.id === _deleteVehicleId);
  if (!v || $('d-confirm').value.trim() !== v.economic_number) return;

  if (force && !_forceConfirmed) {
    _forceConfirmed = true;
    const u = _lastUsage || {};
    const partes = [
      u.collections ? `${u.collections} ${u.collections === 1 ? 'recolección' : 'recolecciones'}` : null,
      u.hasGpsHistory ? 'todo su historial GPS' : null,
      u.hasTelemetry ? 'su telemetría' : null,
      u.crew ? `${u.crew} ${u.crew === 1 ? 'asignación' : 'asignaciones'} de cuadrilla` : null,
    ].filter(Boolean);
    $('d-error-title').innerHTML = icon('fire') + ' Confirma: se destruirá el historial';
    $('d-error-msg').innerHTML = `Se eliminará <strong>${escapeHtml(v.economic_number)}</strong> junto con
      ${partes.length ? escapeHtml(partes.join(', ')) : 'todos sus registros dependientes'}.
      <div class="de-fix">Esto no se puede deshacer y esos datos no se recuperan.
        Vuelve a pulsar el botón para confirmar, o cierra el modal para cancelar.</div>`;
    btn.innerHTML = icon('fire') + ' Sí, borrar todo definitivamente';
    return;
  }

  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = force ? 'Borrando historial…' : 'Eliminando…';
  hideDeleteError();
  try {
    await deleteVehicle(v.id, { force });
    window.closeDeleteModal();
    showToast(force ? `${v.economic_number} y su historial eliminados` : ` ${v.economic_number} eliminado`);
    await loadData();
  } catch (err) {
    console.error('[deleteVehicle]', err);
    showDeleteError(err, v);
    showToast(err.reason === 'permission'? ' Supabase no permite borrar' : ' No se pudo eliminar');
  } finally {
    btn.textContent = original;
    btn.disabled = false;
    if (!force) btn.disabled = !_deleteVehicleId || $('d-confirm').value.trim() !== (v?.economic_number ?? '');
  }
};

window.deactivateFromModal = async function(btn) {
  const v = _vehicles.find(x => x.id === _deleteVehicleId);
  if (!v) return;

  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Dando de baja…';
  try {
    await updateVehicleStatus(v.id, 'inactive');
    window.closeDeleteModal();
    showToast(`${v.economic_number} dado de baja`, 'info');
    await loadData();
  } catch (err) {
    console.error('[deactivateVehicle]', err);
    showToast(err.message || 'No se pudo dar de baja', 'error');
    btn.disabled = false;
  } finally {
    btn.textContent = original;
  }
};

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('delete-modal').classList.contains('open')) window.closeDeleteModal();
});

window.unassign = async function(crewId) {
  try {
    await removeCrewMember(crewId);
    showToast('Persona retirada de la cuadrilla', 'success');
    await loadData();
  } catch (err) {
    console.error('[removeCrew]', err);
    showToast(err.message || 'No se pudo quitar', 'error');
  }
};

/* ── Carga ── */
async function loadData() {
  try {
    const [vehicles, crew, users, vehicleRoutes, allRoutes] = await Promise.all([
      getVehicles(), getVehicleCrew(), getAllUsers(), getRoutesByVehicle(), getRoutes(),
    ]);
    _vehicles = vehicles; _crew = crew; _users = users;
    _vehicleRoutes = vehicleRoutes; _allRoutes = allRoutes;
    renderStats();
    renderTrucks();
  } catch (err) {
    console.error('[camiones]', err);
    showToast('No se pudo cargar la flota', 'error');
  } finally {
    window.hidePageLoader?.();
  }
}

async function refreshNotifications() {
  try { window.renderNotifications?.(await getNotifications()); }
  catch (err) { console.error('[notifications]', err); }
}

/* Rastreadores y modelos: el mismo catálogo de antes, dibujado dentro de la página. */
function mountEquipment(p) {
  if (!p?.canManage || !p?.city) return;
  $('equipo').hidden = false;
  mountMunicipalCatalog({
    container: $('equipo-host'), tabs: ['devices', 'models'], data: db, profile: p,
    vehicles: () => _vehicles, reload: () => loadData(),
  }).open();
  if (location.hash === '#equipo') setTimeout(() => $('equipo').scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
}

async function main() {
  const session = await getSession();
  if (!session) { window.location.href = 'acceso.html'; return; }

  initShared('Camiones');
  getCurrentUserProfile().then(p => {
    window.renderProfile?.(p);
    document.body.classList.toggle('rl-readonly', !p?.canManage);
    $('truck-new').hidden = !p?.canManage;
    mountEquipment(p);
  });

  await loadData();
  refreshNotifications();
  setInterval(loadData, 60_000);
  setInterval(refreshNotifications, 30_000);
}

main();
