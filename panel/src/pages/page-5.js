import '../boot.js';
import '../map-engine.js';
import '../css/page-5.css';
import { getCampaigns, getVehicles, getTelemetry, insertCampaign, updateCampaign, deleteCampaign, getSession, getCurrentUserProfile, getNotifications, signOut, getRoutes, uploadCampaignImage, removeCampaignImage, campaignImageUrl, CAMPAIGN_IMAGE_MAX } from '../db.js';
import { escapeHtml } from '../html-text.js';
import { mapStyleFor, followTheme } from '../v2-map-style.js';

/* ── SESIÓN / LOGOUT ── */
window.doLogout = async function() {
  await signOut();
  window.location.href = 'acceso.html';
};

/* ── MAPAS DE STATUS (se usa el campo "status" real de Supabase) ── */
const statusBadge = {
  active:    '<span class="badge badge-green">Activa</span>',
  planned:   '<span class="badge badge-yellow">Planificada</span>',
  completed: '<span class="badge badge-gray">Completada</span>',
  cancelled: '<span class="badge badge-red">Cancelada</span>',
};
const statusText = { active:'En curso', planned:'Planificada', completed:'Completada', cancelled:'Cancelada' };
const typeLabel = { neighborhood_cleanup:'Limpieza vecinal', large_waste:'Residuos grandes', electronic_waste:'Residuos electrónicos', other:'Otro' };

let _campaigns = [];
let _activeFilter = 'all';

function formatDate(d) {
  if (!d) return '—';
  const [y,m,day] = d.split('-');
  return `${day}/${m}/${y}`;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function renderCampaigns(list) {
  document.querySelectorAll('[data-count]').forEach(b => {
    b.textContent = _campaigns.filter(c => b.dataset.count === 'all' || c.status === b.dataset.count).length;
  });
  const el = document.getElementById('camp-grid');
  if (!list.length) { el.innerHTML = '<div class="empty">No hay campañas en esta categoría.</div>'; return; }
  el.innerHTML = list.map(c => {
    const [, month, day] = (c.start_date || '').split('-');
    return `
    <button type="button" class="camp-card" onclick="showCampaignDetail(${escapeHtml(JSON.stringify(String(c.id)))})">
      <span class="date-badge"><b>${escapeHtml(day || '—')}</b><small>${MONTHS[Number(month) - 1] || ''}</small></span>
      <span class="camp-txt">
        <b class="camp-name">${escapeHtml(c.name)}</b>
        <span class="camp-desc">${escapeHtml(c.description || 'Sin descripción')}</span>
        <small>${escapeHtml(typeLabel[c.campaign_type] || 'Campaña')} · ${formatDate(c.start_date)}${c.end_date ? ` al ${formatDate(c.end_date)}` : ''}${c.location_text ? ` · ${escapeHtml(c.location_text)}` : ''}</small>
      </span>
      ${statusBadge[c.status] || `<span class="badge badge-gray">${escapeHtml(c.status)}</span>`}
    </button>`;
  }).join('');
}

/* ── DETALLE DE CAMPAÑA ── */
const detailRow = (label, value) =>
  `<div class="vp-detail-row"><span class="vp-detail-label">${label}</span><span class="vp-detail-value">${value}</span></div>`;

window.showCampaignDetail = function(id) {
  const c = _campaigns.find(x => String(x.id) === String(id));
  if (!c) { showToast('No se encontró la campaña', 'warn');; return; }

  const days = c.end_date
    ? Math.ceil((new Date(c.end_date + 'T00:00:00') - new Date(c.start_date + 'T00:00:00')) / 86400000) + 1
    : null;
  const remaining = c.end_date
    ? Math.ceil((new Date(c.end_date + 'T00:00:00') - new Date()) / 86400000)
    : null;

  document.getElementById('d-title').textContent = c.name;
  document.getElementById('d-body').innerHTML = `
    <div class="detail-hero ${c.status}">
      ${statusBadge[c.status] || `<span class="badge badge-gray">${escapeHtml(c.status)}</span>`}
      <div class="detail-type">${escapeHtml(typeLabel[c.campaign_type] || c.campaign_type)}</div>
    </div>
    ${c.image_path ? `<img class="detail-img" src="${escapeHtml(campaignImageUrl(c.image_path))}" alt="Cartel de la campaña"/>` : ''}
    <p class="detail-desc">${escapeHtml(c.description || 'Esta campaña no tiene descripción registrada.')}</p>
    <div class="detail-grid">
      ${detailRow('Inicio', formatDate(c.start_date))}
      ${detailRow('Fin', formatDate(c.end_date))}
      ${detailRow('Duración', days ? `${days} día${days > 1 ? 's' : ''}` : '—')}
      ${detailRow('Estado', c.status === 'active' && remaining !== null
          ? (remaining >= 0 ? `Faltan ${remaining} día${remaining === 1 ? '' : 's'}` : 'Fecha de cierre vencida')
          : escapeHtml(statusText[c.status] || c.status))}
      ${detailRow('Horario', c.start_time ? escapeHtml(c.start_time.slice(0, 5) + (c.end_time ? ' – ' + c.end_time.slice(0, 5) : '')) : '—')}
      ${detailRow('Lugar', c.location_text ? escapeHtml(c.location_text) : (c.location_lat != null ? 'Punto en el mapa' : '—'))}
      ${detailRow('Se recibe', c.accepted_items ? escapeHtml(c.accepted_items) : '—')}
      ${detailRow('La ven', c.route_ids?.length ? escapeHtml(c.route_ids.map(id => _routes.find(r => r.id === id)?.name || 'Ruta').join(', ')) : 'Toda la población')}
      ${detailRow('Aviso a vecinos', c.notify_on_publish === false ? 'No' : (c.notified_at ? 'Enviado' : 'Pendiente'))}
      ${detailRow('Registrada', c.created_at ? formatDate(c.created_at.slice(0, 10)) : '—')}
    </div>
    ${c.notes ? `<div class="detail-notes"><b>Notas:</b> ${escapeHtml(c.notes)}</div>` : ''}`;

  _detailId = c.id;
  document.getElementById('detail-overlay').classList.add('open');
};
window.closeDetail = () => { _detailId = null; document.getElementById('detail-overlay').classList.remove('open'); };

/* Editar y eliminar: solo quien administra (la base de datos lo vuelve a comprobar). */
let _detailId = null;
let _editingId = null;
window.editCurrentCampaign = function() {
  const c = _campaigns.find(x => String(x.id) === String(_detailId));
  if (!c) return;
  window.closeDetail();
  window.openModal(c);
};
window.deleteCurrentCampaign = async function(btn) {
  const c = _campaigns.find(x => String(x.id) === String(_detailId));
  if (!c || !confirm(`¿Eliminar la campaña «${c.name}»? Esta acción no se puede deshacer.\nSi solo se suspendió, mejor edítala y márcala como «Cancelada».`)) return;
  btn.disabled = true;
  try {
    await deleteCampaign(c.id);
    await removeCampaignImage(c.image_path);
    window.closeDetail();
    showToast('Campaña eliminada', 'success');
    await loadData();
  } catch (err) {
    console.error('[deleteCampaign]', err);
    showToast(err.message || 'No se pudo eliminar la campaña', 'error');
  } finally { btn.disabled = false; }
};

window.filterCamp = function(type, btn) {
  document.querySelectorAll('.fbar-btn').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  _activeFilter = type;
  renderCampaigns(type === 'all' ? _campaigns : _campaigns.filter(c => c.status === type));
};

/* ── MODAL ── */
const $ = id => document.getElementById(id);

window.openModal = function(c = null) {
  _editingId = c?.id || null;
  $('camp-form-title').textContent = c ? 'Editar campaña' : 'Nueva campaña';
  $('camp-name').value  = c?.name || '';
  $('camp-desc').value  = c?.description || '';
  $('camp-end').value   = c?.end_date || '';
  $('camp-notes').value = c?.notes || '';
  $('camp-start').value = c?.start_date || new Date().toISOString().slice(0, 10);
  $('camp-type').value = c?.campaign_type || 'neighborhood_cleanup';
  $('camp-status').value = c?.status || 'planned';
  $('camp-start-time').value = (c?.start_time || '').slice(0, 5);
  $('camp-end-time').value = (c?.end_time || '').slice(0, 5);
  $('camp-place').value = c?.location_text || '';
  $('camp-items').value = c?.accepted_items || '';
  $('camp-notify').checked = c ? c.notify_on_publish !== false : true;
  const scoped = !!c?.route_ids?.length;
  document.querySelector(`input[name="camp-scope"][value="${scoped ? 'routes' : 'city'}"]`).checked = true;
  renderRouteChoices(c?.route_ids || []);
  window.toggleScope();
  setCampaignPoint(c?.location_lat != null ? { lat: c.location_lat, lng: c.location_lng } : null);
  _imgSaved = c?.image_path || null; _imgFile = null; _imgRemoved = false;
  $('camp-image').value = '';
  showCampaignImage(campaignImageUrl(_imgSaved));
  $('modal-overlay').classList.add('open');
  ensureCampaignMap();
  $('camp-name').focus();
};

/* ── Lugar en el mapa, alcance por rutas y cartel ── */
const MAP_STYLE = () => mapStyleFor(document.documentElement.dataset.theme);

const DEFAULT_CENTER = [-102.7239, 20.0573]; // Sahuayo
let _routes = [];
let _city = null;
let _campMap = null, _campMarker = null, _campPoint = null;
let _imgSaved = null, _imgFile = null, _imgRemoved = false;

function routeCenter() {
  for (const r of _routes) {
    const c = r.geometry?.coordinates;
    if (Array.isArray(c) && c.length && Array.isArray(c[0])) return c[Math.floor(c.length / 2)];
  }
  return DEFAULT_CENTER;
}
function ensureCampaignMap() {
  if (!window.maplibregl) return;
  if (_campMap) {
    setTimeout(() => { _campMap.resize(); if (_campPoint) _campMap.jumpTo({ center: [_campPoint.lng, _campPoint.lat], zoom: 15 }); }, 50);
    return;
  }
  _campMap = new maplibregl.Map({
    container: 'camp-map', style: MAP_STYLE(),
    center: _campPoint ? [_campPoint.lng, _campPoint.lat] : routeCenter(), zoom: _campPoint ? 15 : 13,
  });
  followTheme(_campMap);
  _campMap.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  _campMap.on('click', e => setCampaignPoint({ lat: +e.lngLat.lat.toFixed(6), lng: +e.lngLat.lng.toFixed(6) }));
  setTimeout(() => _campMap.resize(), 50);
  if (_campPoint) setCampaignPoint(_campPoint);
}
function setCampaignPoint(p) {
  _campPoint = p;
  $('camp-point-clear').hidden = !p;
  $('camp-point-hint').textContent = p
    ? `Punto marcado (${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}). Los vecinos verán «Cómo llegar».`
    : 'Toca el mapa para marcar el punto (opcional). Los vecinos verán «Cómo llegar».';
  if (!_campMap || !window.maplibregl) return;
  if (!p) { _campMarker?.remove(); _campMarker = null; return; }
  if (!_campMarker) _campMarker = new maplibregl.Marker({ color: '#22c55e' });
  _campMarker.setLngLat([p.lng, p.lat]).addTo(_campMap);
}
window.clearCampaignPoint = () => setCampaignPoint(null);

function renderRouteChoices(selected) {
  const active = _routes.filter(r => r.is_active !== false);
  $('camp-routes').innerHTML = active.length
    ? active.map(r => `<label class="check-line"><input type="checkbox" value="${escapeHtml(String(r.id))}" ${selected.includes(r.id) ? 'checked' : ''}/> ${escapeHtml(r.name || 'Ruta sin nombre')}</label>`).join('')
    : '<span class="form-hint">No hay rutas activas.</span>';
}
window.toggleScope = function() {
  $('camp-routes').hidden = document.querySelector('input[name="camp-scope"]:checked').value !== 'routes';
};

function showCampaignImage(url) {
  const img = $('camp-image-preview');
  if (img.dataset.blob) { URL.revokeObjectURL(img.dataset.blob); delete img.dataset.blob; }
  img.hidden = !url;
  if (url) img.src = url; else img.removeAttribute('src');
  $('camp-image-clear').hidden = !url;
}
window.pickCampaignImage = function(input) {
  const f = input.files?.[0];
  if (!f) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) { showToast('El cartel debe ser JPG, PNG o WebP', 'warn'); input.value = ''; return; }
  if (f.size > CAMPAIGN_IMAGE_MAX) { showToast('El cartel pesa más de 5 MB', 'warn'); input.value = ''; return; }
  _imgFile = f; _imgRemoved = false;
  const url = URL.createObjectURL(f);
  showCampaignImage(url);
  $('camp-image-preview').dataset.blob = url;
};
window.clearCampaignImage = function() {
  _imgFile = null; _imgRemoved = true;
  $('camp-image').value = '';
  showCampaignImage(null);
};
window.closeModal = function() { $('modal-overlay').classList.remove('open'); };
window.handleOverlayClick = function(e) { if (e.target === $('modal-overlay')) window.closeModal(); };

window.submitCampaign = async function(btn) {
  const name  = $('camp-name').value.trim();
  const start = $('camp-start').value;

  if (!name)  { showToast('El nombre es obligatorio', 'warn');; $('camp-name').focus(); return; }
  if (!start) { showToast('La fecha de inicio es obligatoria', 'warn');; $('camp-start').focus(); return; }

  btn.disabled = true;
  const originalText = btn.textContent;
  btn.textContent = 'Guardando…';
  const end = $('camp-end').value || null;
  const stop = (msg, el) => { showToast(msg, 'warn'); el?.focus(); btn.disabled = false; btn.textContent = originalText; };
  if (end && end < start) return stop('La fecha de fin no puede ser antes del inicio', $('camp-end'));
  const startTime = $('camp-start-time').value || null;
  const endTime = $('camp-end-time').value || null;
  if (startTime && endTime && endTime <= startTime && (!end || end === start)) return stop('La hora de fin debe ser después de la de inicio', $('camp-end-time'));
  const scopeRoutes = document.querySelector('input[name="camp-scope"]:checked').value === 'routes';
  const routeIds = [...document.querySelectorAll('#camp-routes input:checked')].map(i => i.value);
  if (scopeRoutes && !routeIds.length) return stop('Elige al menos una ruta o cambia a «Toda la población»');
  try {
    const form = {
      name,
      campaign_type: $('camp-type').value,
      description:   $('camp-desc').value.trim() || null,
      start_date:    start,
      end_date:      end,
      notes:         $('camp-notes').value.trim() || null,
      status:        $('camp-status').value,
      start_time:        startTime,
      end_time:          endTime,
      location_text:     $('camp-place').value.trim() || null,
      location_lat:      _campPoint?.lat ?? null,
      location_lng:      _campPoint?.lng ?? null,
      accepted_items:    $('camp-items').value.trim() || null,
      route_ids:         scopeRoutes ? routeIds : null,
      notify_on_publish: $('camp-notify').checked,
    };
    // Cartel: se sube antes de guardar; el anterior se borra solo si la campaña se guardó bien.
    let uploaded = null;
    if (_imgFile) {
      uploaded = await uploadCampaignImage(_city, _imgFile);
      form.image_path = uploaded;
    } else if (_imgRemoved) {
      form.image_path = null;
    }
    try {
      if (_editingId) await updateCampaign(_editingId, form);
      else await insertCampaign(form);
    } catch (e) {
      if (uploaded) await removeCampaignImage(uploaded);
      throw e;
    }
    if (_imgSaved && (uploaded || _imgRemoved)) await removeCampaignImage(_imgSaved);
    window.closeModal();
    showToast(_editingId ? 'Campaña actualizada' : 'Campaña creada correctamente', 'success');
    _editingId = null;
    await loadData();
  } catch(err) {
    console.error('[insertCampaign]', err);
    showToast(err.message || 'No se pudo guardar la campaña', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
};

/* ── SIDEBAR VEHÍCULOS ── */
let _vehicles = [];
const fuelColor = p => p < 25 ? '#ef4444' : p < 50 ? '#f59e0b' : '#22c55e';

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

document.getElementById('search-input')?.addEventListener('input', function() {
  const q = this.value.toLowerCase();
  renderVehicles(_vehicles.filter(v=>v.economic_number.toLowerCase().includes(q)||(v.plates&&v.plates.toLowerCase().includes(q))));
});

/* ── CARGA DE DATOS ── */
async function loadData() {
  try {
    const [camps, vehs, telem, routes] = await Promise.all([getCampaigns(), getVehicles(), getTelemetry(), getRoutes()]);
    _routes = routes;
    _campaigns = camps;
    _vehicles  = vehs.map(v => { const t = telem.find(r=>r.vehicle_id===v.id); return { ...v, _bat: t?(t.battery_pct??0):0 }; });
    renderCampaigns(_activeFilter === 'all' ? _campaigns : _campaigns.filter(c=>c.status===_activeFilter));
    renderVehicles(_vehicles);
  } catch (err) {
    console.error('[campaigns]', err);
    showToast('No se pudieron cargar las campañas', 'error');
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

  initShared('Campañas');
  getCurrentUserProfile().then(p => {
    window.renderProfile?.(p);
    _city = p?.city || null;
    const manage = !!p?.canManage;
    ['camp-new', 'camp-edit', 'camp-delete'].forEach(id => { $(id).hidden = !manage; });
  });

  await loadData();
  /* ?campana=ID (lo usa el buscador general): abre el detalle de esa campaña. */
  const campaignId = new URLSearchParams(location.search).get('campana');
  if (campaignId) window.showCampaignDetail(campaignId);
  refreshNotifications();

  setInterval(loadData, 30_000);
  setInterval(refreshNotifications, 30_000);
}

main();

