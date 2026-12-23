import '../boot.js';
import '../css/page-6.css';
import {
  getCollections, getVehicles, getTelemetry, resolveCollection, insertIncident, updateIncident, cancelIncident,
  getRoutes, getDrivers, getAllUsers, getShifts, getFleetEvents,
  getSession, getCurrentUserProfile, getNotifications, signOut,
} from '../db.js';
import { icon } from '../icons.js';
import { deriveDeviceIncidents, timeAgo, shortTime } from '../events.js';

/* ── SESIÓN / LOGOUT ── */
window.doLogout = async function() {
  await signOut();
  window.location.href = 'acceso.html';
};

/* ── ESTADO ── */
let _incidents = [];
let _vehicles  = [];
let _deviceIncidents = [];   // derivadas del dispositivo (no viven en la base)
let _activeFilter = 'all';
const fuelColor = p => p < 25 ? '#ef4444' : p < 50 ? '#f59e0b' : '#22c55e';

/* ── MAPAS DE ESTADO ── */
const badgeMap = {
  high:       '<span class="badge badge-red">Alta prioridad</span>',
  incomplete: '<span class="badge badge-yellow">Incompleta</span>',
  cancelled:  '<span class="badge badge-gray">Cancelada</span>',
};

function formatDate(d) { if (!d) return '—'; const [y,m,day] = d.split('-'); return `${day}/${m}/${y}`; }

/* ── Qué entra en cada filtro (y cuántas hay, en el propio botón) ── */
const IN_FILTER = {
  all:         { row: () => true,                       device: () => true },
  alta:        { row: i => i.priority === 'high',       device: d => d.priority === 'alta' },
  atencion:    { row: i => i.status === 'incomplete',   device: d => d.priority === 'media' },
  resuelta:    { row: i => i.status === 'completed',    device: () => false },   // las del equipo desaparecen solas
  dispositivo: { row: () => false,                      device: () => true },
};
function renderCounts() {
  document.querySelectorAll('[data-count]').forEach(b => {
    const f = IN_FILTER[b.dataset.count];
    b.textContent = _incidents.filter(f.row).length + _deviceIncidents.filter(f.device).length;
  });
}

const escapeHtml = str => String(str ?? '').replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

/* Tarjeta de una incidencia reportada por el dispositivo del camión.
   Se distingue de las registradas a mano: no tiene "Marcar resuelta" porque no
   es una fila de la base, es una condición que desaparece sola cuando el equipo
   deja de reportarla. */
const PRIO_BADGE = {
  alta:  '<span class="badge badge-red">Alta prioridad</span>',
  media: '<span class="badge badge-yellow">Requiere atención</span>',
  baja:  '<span class="badge badge-gray">Informativa</span>',
};

function deviceCard(i) {
  const estado = i.priority === 'alta' ? 'alta' : i.priority === 'media' ? 'atencion' : 'resuelta';
  return `
  <div class="inc-card ${estado} device" style="--dev-color:${i.color}">
    <div class="inc-left">
      <div class="inc-top">
        <span class="inc-id">${icon('device')} Dispositivo</span>
        <span class="inc-name">${icon(i.icon)} ${escapeHtml(i.title.split('—').pop().trim())}</span>
      </div>
      <div class="inc-route">
        <svg viewBox="0 0 24 24"><path d="M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-3-4z"/></svg>
        ${escapeHtml(i.vehicle)}
      </div>
      <div class="inc-section-label">Detalle</div>
      <div class="inc-motivo">${escapeHtml(i.desc)}</div>
    </div>
    <div class="inc-right">
      <div class="inc-date">${timeAgo(i.at)}</div>
      ${PRIO_BADGE[i.priority] || ''}
      <div class="inc-actions">
        <button class="btn-inc outline" onclick="verEnMapa('${i.vehicleId}','')">Ver en mapa</button>
      </div>
    </div>
  </div>`;
}

/* ── RENDER INCIDENCIAS ── */
function renderIncidents(list, deviceList = []) {
  const el = document.getElementById('inc-list');
  if (!list.length && !deviceList.length) {
    el.innerHTML = `<div class="empty-state"><div class="empty-icon">${icon('check_circle', { cls: 'ic-green' })}</div>Sin incidencias en esta categoría.</div>`;
    return;
  }
  /* Lo del dispositivo va primero: está pasando ahora mismo. */
  el.innerHTML = deviceList.map(deviceCard).join('') + list.map(i => {
    const isInc  = i.status === 'incomplete';
    const isHigh = i.priority === 'high' && isInc; /* cancelada pesa más que la prioridad */
    const veh    = i.vehicle?.economic_number || '—';
    const route  = i.route?.name || '—';
    const reason = i.incomplete_reason || (i.status === 'cancelled' ? 'Colección cancelada' : i.status);
    const estado = isHigh ? 'alta' : isInc ? 'atencion' : 'resuelta';
    const badge  = isHigh ? badgeMap.high : isInc ? badgeMap.incomplete :
      i.status === 'completed' ? '<span class="badge badge-gray">Resuelta</span>' : badgeMap.cancelled;
    return `
    <div class="inc-card ${estado}">
      <div class="inc-left">
        <div class="inc-top">
          <span class="inc-id">${i.id?.toString().slice(0,8)||'—'}</span>
          <span class="inc-name">${isHigh ? 'Alta prioridad' : i.status === 'cancelled' ? 'Ruta cancelada' : isInc ? 'Ruta incompleta' : 'Ruta resuelta'}</span>
        </div>
        <div class="inc-route">
          <svg viewBox="0 0 24 24"><path d="M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-3-4z"/></svg>
          ${escapeHtml(route)} · ${escapeHtml(veh)}
        </div>
        <div class="inc-section-label">Motivo</div>
        <div class="inc-motivo">${escapeHtml(reason)}</div>
      </div>
      <div class="inc-right">
        <div class="inc-date">${formatDate(i.scheduled_date)}</div>
        ${badge || '<span class="badge badge-gray">Pendiente</span>'}
        <div class="inc-actions">
          <button class="btn-inc outline" onclick="verEnMapa('${i.vehicle_id || ''}','${i.route_id || ''}')">Ver en mapa</button>
          ${_canManage ? `<button class="btn-inc outline" onclick="openModal('${i.id}')">Editar</button>` : ''}
          ${_canManage && i.status === 'incomplete' ? `<button class="btn-inc outline" onclick="cancelInc('${i.id}',this)">Cancelar</button>` : ''}
          ${_canManage && i.status !== 'completed' ? `<button class="btn-inc primary" onclick="markResolved('${i.id}',this)">Marcar resuelta</button>` : ''}
        </div>
      </div>
    </div>`;
  }).join('');
}

/* Abre el mapa centrado en el vehículo de la incidencia y con su ruta visible */
window.verEnMapa = function(vehicleId, routeId) {
  if (!vehicleId && !routeId) { showToast('Esta incidencia no tiene vehículo ni ruta', 'warn');; return; }
  const params = new URLSearchParams();
  if (vehicleId) params.set('vehiculo', vehicleId);
  if (routeId)   params.set('ruta', routeId);
  window.location.href = 'page-1.html?' + params.toString();
};

window.markResolved = async function(id, btn) {
  btn.disabled = true;
  btn.textContent = 'Guardando…';
  try {
    await resolveCollection(id);
    showToast('Marcada como resuelta', 'success');
    await loadData();
  } catch(err) {
    showToast(err.message || 'No se pudo guardar', 'error');
    btn.disabled = false;
    btn.textContent = 'Marcar resuelta';
  }
};

/* ── FILTROS ── */
window.filterInc = function(type, btn) {
  document.querySelectorAll('.fbar-btn').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  _activeFilter = type;
  applySearch();
};

function applySearch() {
  const q = (document.getElementById('search-inc')?.value || '').toLowerCase();

  let list = _incidents.filter(IN_FILTER[_activeFilter].row);
  let devices = _deviceIncidents.filter(IN_FILTER[_activeFilter].device);

  if (q) {
    list = list.filter(i =>
      (i.vehicle?.economic_number||'').toLowerCase().includes(q) ||
      (i.route?.name||'').toLowerCase().includes(q) ||
      (i.incomplete_reason||'').toLowerCase().includes(q)
    );
    devices = devices.filter(d =>
      d.vehicle.toLowerCase().includes(q) ||
      d.title.toLowerCase().includes(q) ||
      d.desc.toLowerCase().includes(q)
    );
  }

  renderCounts();

  renderIncidents(list, devices);
}

document.getElementById('search-inc')?.addEventListener('input', applySearch);

/* ── MODAL NUEVA INCIDENCIA ── */
const $ = id => document.getElementById(id);
let _catalogs = { routes: [], drivers: [], shifts: [] };

function fillSelect(id, items, labelFor) {
  $(id).innerHTML = items.length
    ? items.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(labelFor(item))}</option>`).join('')
    : '<option value="">— sin registros —</option>';
}

async function loadCatalogs() {
  const [routes, driversByRole, shifts] = await Promise.all([getRoutes(), getDrivers(), getShifts()]);

  // collections.driver_id es obligatorio. Si todavía no hay usuarios con rol
  // "driver", se ofrece la lista completa para que el formulario siga siendo
  // usable en vez de quedar bloqueado.
  const drivers = driversByRole.length ? driversByRole : await getAllUsers();
  _catalogs = { routes, drivers, shifts };
  fillSelect('inc-vehicle', _vehicles, v => `${v.economic_number} — ${v.plates || 's/placa'}`);
  fillSelect('inc-route',   routes,    r => r.name);
  fillSelect('inc-driver',  drivers,   d => d.name);
  fillSelect('inc-shift',   shifts,    s => s.name);
}

/* Crear o editar. Al editar se separan de las notas la descripción y la ubicación. */
let _canManage = false;
let _editingIncId = null;
window.openModal = function(id = null) {
  const i = id ? _incidents.find(x => String(x.id) === String(id)) : null;
  _editingIncId = i?.id || null;
  $('inc-form-title').textContent = i ? 'Editar incidencia' : 'Nueva incidencia';
  const now = new Date();
  const started = i?.started_at ? new Date(i.started_at) : null;
  /* notes = «descripción · Ubicación: lugar» (cualquiera de las dos partes puede faltar). */
  const parts = (i?.notes || '').match(/^(?:([\s\S]*?) · )?Ubicación: ([\s\S]*)$/);
  const desc = parts ? parts[1] || '' : i?.notes || '';
  const location = parts ? parts[2] : '';
  $('inc-date').value = i?.scheduled_date || now.toISOString().slice(0, 10);
  $('inc-time').value = (started || (i ? null : now))?.toTimeString().slice(0, 5) || '';
  $('inc-desc').value = i ? (desc || '') : '';
  $('inc-location').value = i ? (location || '') : '';
  $('inc-priority').value = i?.priority || 'normal';
  fillSelect('inc-vehicle', _vehicles, v => `${v.economic_number} — ${v.plates || 's/placa'}`);
  if (i) {
    $('inc-vehicle').value = i.vehicle_id || '';
    $('inc-route').value = i.route_id || '';
    $('inc-driver').value = i.driver_id || '';
    $('inc-shift').value = i.shift_id || '';
    if (i.incomplete_reason) $('inc-type').value = i.incomplete_reason;
  }
  $('modal-overlay').classList.add('open');
};
/* Cancelar conserva el registro (estado «cancelada»); no se borra el historial. */
window.cancelInc = async function(id, btn) {
  if (!confirm('¿Cancelar esta incidencia? Queda en el historial como «Cancelada».')) return;
  btn.disabled = true;
  try {
    await cancelIncident(id);
    showToast('Incidencia cancelada', 'success');
    await loadData();
  } catch (err) {
    console.error('[cancelIncident]', err);
    showToast(err.message || 'No se pudo cancelar la incidencia', 'error');
    btn.disabled = false;
  }
};
window.closeModal = function() { $('modal-overlay').classList.remove('open'); };
window.handleOverlayClick = function(e) { if (e.target === $('modal-overlay')) window.closeModal(); };

window.submitIncident = async function(btn) {
  const vehicleId = $('inc-vehicle').value;
  const routeId   = $('inc-route').value;
  const driverId  = $('inc-driver').value;
  const shiftId   = $('inc-shift').value;

  if (!vehicleId || !routeId || !driverId || !shiftId) {
    showToast('Vehículo, ruta, conductor y turno son obligatorios', 'warn');
    return;
  }

  const date     = $('inc-date').value;
  const time     = $('inc-time').value;
  const location = $('inc-location').value.trim();
  const desc     = $('inc-desc').value.trim();
  const notes    = [desc, location && `Ubicación: ${location}`].filter(Boolean).join(' · ') || null;

  btn.disabled = true;
  try {
    const save = _editingIncId ? form => updateIncident(_editingIncId, form) : form => insertIncident(form);
    await save({
      vehicle_id:        vehicleId,
      route_id:          routeId,
      driver_id:         driverId,
      shift_id:          shiftId,
      ...(_editingIncId ? {} : { status: 'incomplete' }),
      priority:          $('inc-priority').value,
      scheduled_date:    date || new Date().toISOString().slice(0, 10),
      started_at:        date && time ? new Date(`${date}T${time}`).toISOString() : null,
      incomplete_reason: $('inc-type').value,
      notes,
    });
    window.closeModal();
    showToast(_editingIncId ? 'Incidencia actualizada' : 'Incidencia registrada', 'success');
    _editingIncId = null;
    await loadData();
  } catch (err) {
    console.error('[insertIncident]', err);
    showToast(err.message || 'No se pudo guardar la incidencia', 'error');
  } finally {
    btn.disabled = false;
  }
};

/* ── SIDEBAR VEHÍCULOS ── */
function renderVehicles(list) {
  if (!document.getElementById('vehicles-list')) return;
  document.getElementById('vehicles-list').innerHTML = list.map(v => `
    <div class="vcard">
      <div class="vcard-head">
        <div class="vavatar"><svg viewBox="0 0 24 24"><path d="M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-3-4z"/></svg></div>
        <div><div class="vid">${escapeHtml(v.economic_number)}</div><div class="vruta">${escapeHtml(v.plates||'—')}</div></div>
        <div class="vdot dot-${v.status==='active'?'green':v.status==='maintenance'?'red':'gray'}"></div>
      </div>
      <div class="bar-row">
        <span class="bar-label">Batería</span>
        <div class="bar-track"><div class="bar-fill" style="width:${v._bat}%;background:${fuelColor(v._bat)}"></div></div>
        <span class="bar-pct">${v._bat}%</span>
      </div>
    </div>`).join('') || '<div style="padding:12px;font-size:11px;color:var(--text-2)">Sin vehículos</div>';
}

window.filterVehicles = function(type, btn) {
  document.querySelectorAll('.ftab').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  const f = { all:_vehicles, active:_vehicles.filter(v=>v.status==='active'), averia:_vehicles.filter(v=>v.status==='maintenance'||v.status==='inactive') };
  renderVehicles(f[type]||_vehicles);
};

document.getElementById('search-vehicles')?.addEventListener('input', function() {
  const q = this.value.toLowerCase();
  renderVehicles(_vehicles.filter(v=>v.economic_number.toLowerCase().includes(q)||(v.plates&&v.plates.toLowerCase().includes(q))));
});

/* ── CARGA DESDE SUPABASE ── */
async function loadData() {
  try {
    const [colls, vehs, telem, events] = await Promise.all([
      getCollections('mensual'), getVehicles(), getTelemetry(), getFleetEvents()
    ]);
    // Incidencias registradas a mano = colecciones incompletas o canceladas
    _incidents = colls.filter(c => c.status === 'incomplete' || c.status === 'cancelled' || (c.status === 'completed' && c.incomplete_reason));
    _vehicles  = vehs.map(v => { const t = telem.find(r=>r.vehicle_id===v.id); return { ...v, _bat: t?(t.battery_pct??0):0 }; });

    /* Incidencias que reporta el equipo del camión: bloqueos de calle, pausas
       largas, batería, GPS y cobertura. Se derivan de datos reales, no se
       escriben en la base. */
    _deviceIncidents = deriveDeviceIncidents({ vehicles: vehs, events, telemetry: telem });

    applySearch();
    renderVehicles(_vehicles);
  } catch (err) {
    console.error('[incidents]', err);
    showToast('No se pudieron cargar las incidencias', 'error');
  } finally {
    window.hidePageLoader?.();
  }
}

async function refreshNotifications() {
  try {
    window.renderNotifications?.(await getNotifications());
  } catch (err) { console.error('[notifications]', err); }
}

/* ══ INICIO (requiere sesión activa) ══ */
async function main() {
  const session = await getSession();
  if (!session) { window.location.href = 'acceso.html'; return; }

  initShared('Incidencias');
  getCurrentUserProfile().then(p => {
    window.renderProfile?.(p);
    _canManage = !!p?.canManage;
    $('inc-new').hidden = !_canManage;
    applySearch();
  });

  await loadData();
  loadCatalogs();
  refreshNotifications();

  setInterval(loadData, 30_000);
  setInterval(refreshNotifications, 30_000);
}

main();
