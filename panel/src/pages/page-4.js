import '../boot.js';
import {
  getVehicles, getTelemetry, getCollections, getCampaigns, getWasteStats, capacityPct, getServiceSurvey,
  getReports, getSession, getCurrentUserProfile, getNotifications, signOut,
} from '../db.js';
import { summarize } from '../service-stats.js';
import { escapeHtml } from '../html-text.js';
import { timeAgo } from '../events.js';
import { icons, setNavCount } from '../v2-shell.js';
import { lineChart, stackedRows, legend, heat } from '../v2-charts.js';
import {
  FLEET_STATUS, FLEET_ORDER, fleetState, todaysCollection, COLLECTION_STATUS, REPORT_STATUS,
  reportCategory, folio, ROUTE_TYPE, chip,
} from '../v2-labels.js';

const esc = v => escapeHtml(String(v ?? ''));
const $ = id => document.getElementById(id);
window.doLogout = async function() { await signOut(); window.location.href = 'acceso.html'; };

/* ── Fecha en el encabezado ── */
const DAYS_ES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const dateLine = d => `${DAYS_ES[d.getDay()]} ${d.getDate()} de ${MONTHS_ES[d.getMonth()]}`;
const PERIOD_TEXT = { diario: 'Hoy', semanal: 'Últimos 7 días', mensual: 'Últimos 30 días' };
const wkday = ds => (new Date(ds + 'T00:00:00').getDay() + 6) % 7;   // 0 = lunes
const localDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* ── Periodo ── */
let period = 'diario';
$('period').addEventListener('click', e => {
  const b = e.target.closest('[data-period]');
  if (!b || b.dataset.period === period) return;
  period = b.dataset.period;
  loadAll();
});

/* ══ Indicadores de arriba ══ */
const kpi = (icon, label, val, sub, tone = '', extra = '', href = '') => {
  const tag = href ? 'a' : 'article';
  return `<${tag} class="card kpi"${href ? ` href="${href}" style="text-decoration:none;color:inherit"` : ''}><div class="k-label"><span class="k-ico opt ${tone}"><i data-lucide="${icon}"></i></span>${label}</div><div class="k-val">${val}</div>${extra}<div class="k-sub">${sub}</div></${tag}>`;
};
function renderKPIs({ colls, fleet, waste, reports }) {
  const by = s => colls.filter(c => c.status === s).length;
  const done = by('completed'), inProg = by('in_progress'), pending = by('pending'), incomplete = by('incomplete');
  const total = colls.filter(c => c.status !== 'cancelled').length;
  const tons = waste.reduce((s, w) => s + (Number(w.tons_collected) || 0), 0);
  const onRoute = fleet.filter(f => f.state === 'ruta').length;
  const others = FLEET_ORDER.filter(k => k !== 'ruta').map(k => [k, fleet.filter(f => f.state === k).length]).filter(x => x[1]);
  const open = reports.filter(r => r.status !== 'resolved');
  const todayIso = localDay(new Date());
  const newToday = reports.filter(r => r.created_at && localDay(new Date(r.created_at)) === todayIso).length;
  $('kpis').innerHTML =
    kpi('flag', 'Rutas terminadas', `${done} <small>de ${total}</small>`, total ? `${inProg} en curso · ${pending} sin salir` : 'Sin rutas programadas', '',
      `<div class="bar" aria-hidden="true"><span style="width:${total ? done / total * 100 : 0}%"></span></div>`) +
    kpi('navigation', 'En ruta ahora', `${onRoute} <small>de ${fleet.length}</small>`, others.length ? others.map(([k, n]) => `${n} ${FLEET_STATUS[k].label.toLowerCase()}`).join(' · ') : 'Toda la flota en ruta') +
    kpi('weight', 'Recolectado', `${tons.toFixed(1)} <small>t</small>`, waste.length ? PERIOD_TEXT[period] : 'Sin registros de peso en el periodo') +
    kpi('triangle-alert', 'Rutas incompletas', incomplete, incomplete ? '<span class="alert-ink">Requieren atención</span>' : 'Ninguna en el periodo', incomplete ? 'crit' : '', '', 'page-6.html') +
    kpi('message-square-warning', 'Quejas sin atender', open.length, `${newToday} nueva${newToday === 1 ? '' : 's'} hoy · ${reports.length} en total`, open.length ? 'warn' : '', '', 'page-8.html');
  setNavCount('quejas', open.length);
}

/* ══ Flota ahora ══ */
function renderFleet(fleet) {
  $('fleet-rows').innerHTML = fleet.map((f, i) => {
    const c = f.today;
    const route = c ? `<div><b style="font-weight:500">${esc(c.route?.name || 'Ruta sin nombre')}</b><small class="cell-muted" style="display:block">${esc(COLLECTION_STATUS[c.status]?.label || c.status)}</small></div>` : '<span class="cell-muted">Sin ruta asignada hoy</span>';
    return `<tr tabindex="0" data-href="page-1.html?vehiculo=${encodeURIComponent(f.v.id)}">
      <td><div class="unit"><span class="swatch" style="background:var(--t${(i % 6) + 1})"></span><div><b>${esc(f.v.economic_number)}</b><small>${esc(f.v.plates || 'Sin placas')}</small></div></div></td>
      <td class="nowrap">${esc(c?.driver?.name || '—')}</td><td>${chip(f.state, FLEET_STATUS)}</td><td>${route}</td>
      <td class="cell-muted nowrap">${f.t ? esc(timeAgo(f.t.timestamp || f.t.created_at)) : 'Nunca'}</td></tr>`;
  }).join('') || '<tr><td colspan="5" class="cell-muted">No hay camiones registrados.</td></tr>';
  const counts = FLEET_ORDER.map(k => [k, fleet.filter(f => f.state === k).length]);
  $('fleet-count').textContent = `${fleet.length} ${fleet.length === 1 ? 'camión' : 'camiones'} registrado${fleet.length === 1 ? '' : 's'}`;
  $('fleet-stack').innerHTML = counts.filter(c => c[1]).map(([k, n]) => `<span style="flex:${n};background:${FLEET_STATUS[k].color}" title="${FLEET_STATUS[k].label}: ${n}"></span>`).join('');
  $('fleet-status').innerHTML = counts.filter(([k, n]) => n || ['ruta', 'sinsenal', 'taller'].includes(k))
    .map(([k, n]) => `<li><span class="si ${FLEET_STATUS[k].cls}"><i data-lucide="${FLEET_STATUS[k].icon}"></i></span>${FLEET_STATUS[k].label}<b>${n}</b></li>`).join('');
}
document.addEventListener('click', e => { const tr = e.target.closest('tr[data-href]'); if (tr) location.href = tr.dataset.href; });
document.addEventListener('keydown', e => { const tr = e.target.closest?.('tr[data-href]'); if (tr && e.key === 'Enter') location.href = tr.dataset.href; });

/* ══ Gráficas ══ */
function renderTons(weekly) {
  const today = new Date();
  const days = [...Array(7)].map((_, k) => { const d = new Date(today); d.setDate(today.getDate() - 6 + k); return d; });
  const sum = iso => weekly.filter(w => w.date === iso).reduce((s, w) => s + (Number(w.tons_collected) || 0), 0);
  lineChart($('tons'), days.map(d => [DAYS_SHORT[(d.getDay() + 6) % 7], Math.round(sum(localDay(d)) * 10) / 10]), { unit: ' t', empty: 'Sin registros de peso en los últimos 7 días' });
}
function renderTurns(colls) {
  const series = [{ label: 'Terminadas', color: 'var(--s1)' }, { label: 'En curso', color: 'var(--s2)' }, { label: 'Pendientes', pend: true }];
  const by = {};
  colls.filter(c => c.status !== 'cancelled').forEach(c => {
    const n = c.shift?.name || 'Sin turno';
    by[n] ||= [n, 0, 0, 0];
    by[n][c.status === 'completed' ? 1 : c.status === 'in_progress' ? 2 : 3]++;
  });
  $('turns-sub').textContent = `${PERIOD_TEXT[period]} · rutas programadas`;
  $('turns-legend').innerHTML = legend(series);
  stackedRows($('turns'), Object.values(by), series, { unit: ' rutas' });
}
function renderDrivers(colls) {
  const series = [{ label: 'Terminadas', color: 'var(--s1)' }, { label: 'Faltan', pend: true }];
  const by = {};
  colls.filter(c => c.driver?.name && c.status !== 'cancelled').forEach(c => {
    by[c.driver.name] ||= [c.driver.name, 0, 0];
    by[c.driver.name][c.status === 'completed' ? 1 : 2]++;
  });
  const rows = Object.values(by).sort((a, b) => b[1] / (b[1] + b[2]) - a[1] / (a[1] + a[2])).slice(0, 6);
  $('drivers-legend').innerHTML = legend(series);
  stackedRows($('drivers'), rows, series, { total: r => `${r[1]}/${r[1] + r[2]}`, empty: 'Sin recolecciones asignadas en el periodo' });
}

/* ══ Servicio a domicilio (sondeo). «Sin confirmar» NO cuenta como desatendido. ══ */
function renderSurvey(res) {
  $('svc-sub').textContent = `${PERIOD_TEXT[period]} · vecinos que avisaron que sacarían basura`;
  const el = $('survey');
  if (!res.ok) { el.innerHTML = '<p class="muted">No se pudo consultar el sondeo. Se reintentará solo.</p>'; return; }
  const s = summarize(res.rows);
  if (s.isEmpty) { el.innerHTML = '<p class="muted" style="font-size:13px">Sin respuestas del sondeo en este periodo. Aparecen cuando los vecinos con ruta responden «¿vas a sacar basura?».</p>'; return; }
  const t = s.total, conf = t.served + t.unserved;
  const tile = (l, v, tone, icon) => `<div class="card pad" style="box-shadow:none;background:var(--surface-2);padding:12px"><div class="k-sub" style="gap:6px"><span class="si ${tone}" style="width:22px;height:22px"><i data-lucide="${icon}" style="width:13px;height:13px"></i></span>${l}</div><div class="k-val" style="font-size:24px;margin-top:4px">${v}</div></div>`;
  const series = [{ label: 'Atendidos', color: 'var(--good)' }, { label: 'Sin atender', color: 'var(--crit)' }, { label: 'Sin confirmar', pend: true }];
  el.innerHTML = `<div class="svc-tiles" style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">${tile('Avisaron', t.willDispose, 'info', 'hand')}${tile('Atendidos', t.served, 'good', 'check')}${tile('Sin atender', t.unserved, 'crit', 'x')}${tile('Sin confirmar', t.unconfirmed, 'muted', 'help-circle')}</div>
    <p class="muted" style="font-size:13px">${conf
      ? `<b style="color:var(--ink-1)">${t.servedOfConfirmed} %</b> atendido entre quienes confirmaron (${conf} de ${t.willDispose}). «Sin confirmar» no cuenta como desatendido.`
      : '«Sin confirmar» = avisó que sacaría basura y todavía no contesta si se la recogieron.'}</p>
    ${legend(series).replace('class="legend"', 'class="legend" style="padding:0"')}<div class="hrows" id="svc-rows" style="padding:0"></div>
    ${period !== 'diario' && s.byDay.length > 1 ? '<div class="nav-label" style="color:var(--ink-3);padding:6px 0 0">Por día</div><div class="hrows" id="svc-days" style="padding:0"></div>' : ''}`;
  stackedRows($('svc-rows'), s.byRoute.map(r => [r.routeName, r.served, r.unserved, r.unconfirmed]), series);
  if ($('svc-days')) stackedRows($('svc-days'), s.byDay.slice(-7).map(d => [d.date.slice(8) + '/' + d.date.slice(5, 7), d.served, d.unserved, d.unconfirmed]), series);
}

/* ══ Quejas y campañas ══ */
function renderComplaints(reports) {
  $('complaints').innerHTML = reports.slice(0, 5).map(r => `<tr tabindex="0" data-href="page-8.html?queja=${encodeURIComponent(r.id)}">
    <td><b>${esc(folio(r.id))}</b></td><td class="nowrap">${esc(reportCategory(r.category))}</td>
    <td class="cell-muted" style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.description || '—')}</td>
    <td>${chip(r.status || 'pending', REPORT_STATUS)}</td><td class="cell-muted nowrap">${esc(timeAgo(r.created_at))}</td></tr>`).join('')
    || '<tr><td colspan="5" class="cell-muted">Todavía no hay quejas de vecinos.</td></tr>';
}
const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function renderCampaigns(camps) {
  const today = localDay(new Date());
  const next = camps.filter(c => c.start_date && (c.end_date || c.start_date) >= today && !['cancelled', 'completed'].includes(c.status))
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  $('camps-sub').textContent = next.length ? `${next.length} programada${next.length === 1 ? '' : 's'}` : 'Ninguna programada';
  $('camps').innerHTML = next.slice(0, 3).map(c => {
    const d = new Date(c.start_date + 'T00:00:00');
    const running = c.start_date <= today;
    return `<a href="page-5.html?campana=${encodeURIComponent(c.id)}" class="camp-row" style="display:flex;gap:12px;align-items:center;padding:10px;border-radius:10px;text-decoration:none;color:inherit">
      <span style="width:46px;height:50px;border-radius:10px;background:var(--brand-soft);color:var(--brand-ink);display:grid;place-items:center;align-content:center;flex-shrink:0"><b style="font:600 18px/1 var(--font-display)">${d.getDate()}</b><small style="font-size:11px;font-weight:600;text-transform:uppercase">${MONTH_SHORT[d.getMonth()]}</small></span>
      <div style="min-width:0"><p style="font-weight:600">${esc(c.name)}</p><small class="muted">${running ? 'En curso' : 'Empieza el ' + d.getDate() + ' de ' + MONTHS_ES[d.getMonth()]}${c.description ? ' · ' + esc(c.description.slice(0, 60)) : ''}</small></div></a>`;
  }).join('') || '<p class="muted" style="padding:0 10px 10px;font-size:13px">Cuando programes una campaña aparecerá aquí.</p>';
}

/* ══ Más indicadores ══ */
const avg = (arr, fn) => (arr.length ? arr.reduce((s, x) => s + (fn(x) || 0), 0) / arr.length : 0);
function renderTelemetry(telem, fleet) {
  const dbmPct = dbm => (dbm == null ? 0 : Math.max(0, Math.min(100, Math.round(((dbm + 110) / 60) * 100))));
  const fresh = fleet.filter(f => f.state !== 'sinsenal' && f.t).map(f => f.t);
  if (!fresh.length) { $('telemetry').innerHTML = '<p class="muted" style="font-size:13px">Ningún camión está mandando señal en este momento.</p>'; return; }
  const bat = Math.round(avg(fresh, r => r.battery_pct ?? 0));
  const gsm = Math.round(avg(fresh, r => dbmPct(r.gsm_signal_dbm)));
  const cap = Math.round(avg(fresh, r => capacityPct(r.truck_capacity)));
  const word = p => (p >= 70 ? 'Buena' : p >= 40 ? 'Regular' : 'Débil');
  const meter = (l, v, txt) => `<div><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px"><span class="muted">${l}</span><b class="num">${txt}</b></div><div class="bar"><span style="width:${v}%;background:var(--s1)"></span></div></div>`;
  const low = fleet.filter(f => f.t && f.t.battery_pct != null && f.t.battery_pct < 25).map(f => f.v.economic_number);
  const off = fleet.filter(f => f.state === 'sinsenal').map(f => f.v.economic_number);
  const notes = [low.length && `${low.length} con batería baja (${low.join(', ')})`, off.length && `${off.length} sin señal (${off.join(', ')})`].filter(Boolean);
  $('telemetry').innerHTML = meter('Batería', bat, `${bat} %`) + meter('Señal celular', gsm, word(gsm)) + meter('Capacidad usada', cap, `${cap} %`)
    + `<p class="muted" style="font-size:12.5px">${notes.length ? esc(notes.join(' · ')) : `Promedio de ${fresh.length} ${fresh.length === 1 ? 'camión' : 'camiones'} con señal.`}</p>`;
}
function renderRouteTypes(colls) {
  const counts = {};
  colls.forEach(c => { const t = c.route?.route_type || 'other'; counts[t] = (counts[t] || 0) + 1; });
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  $('route-types').innerHTML = list.map(([t, n]) => { const m = ROUTE_TYPE[t] || { label: t, icon: 'route' };
    return `<li><span class="si info"><i data-lucide="${m.icon}"></i></span>${esc(m.label)}<b>${n}</b></li>`; }).join('')
    || '<li class="cell-muted">Sin recolecciones en el periodo</li>';
}
function renderHeat(colls) {
  const counts = Array(7).fill(0);
  colls.filter(c => c.status === 'completed' && c.scheduled_date).forEach(c => counts[wkday(c.scheduled_date)]++);
  heat($('heat'), [counts], ['Terminadas']);
}

/* ══ Alertas (mismas notificaciones de la campana) ══ */
const TONE = { red: ['crit', 'triangle-alert'], yellow: ['warn', 'circle-alert'], blue: ['info', 'info'] };
function renderAlerts(list) {
  const items = (list || []).slice(0, 5);
  $('alerts').innerHTML = items.map(n => {
    const [tone, ic] = TONE[n.type] || TONE.blue;
    const href = /^[\w./?=&#-]+$/.test(n.action?.href || '') ? n.action.href : 'page-1.html';
    return `<li class="clickable" data-href="${esc(href)}"><span class="si ${tone}"><i data-lucide="${ic}"></i></span><div style="min-width:0"><p><b>${esc(n.title)}</b></p><small style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(n.desc)}</small></div></li>`;
  }).join('') || '<li><span class="si good"><i data-lucide="check-circle-2"></i></span><div><b>Sin alertas</b><small style="display:block">Todo en orden</small></div></li>';
  icons();
}
document.getElementById('alerts').addEventListener('click', e => { const li = e.target.closest('[data-href]'); if (li) location.href = li.dataset.href; });

/* ══ Carga ══ */
let loading = false;
async function loadAll() {
  if (loading) return;
  loading = true;
  try {
    const [vehs, telem, colls, today, camps, waste, weekly, survey, reports] = await Promise.all([
      getVehicles(), getTelemetry(), getCollections(period), period === 'diario' ? null : getCollections('diario'),
      getCampaigns(), getWasteStats(period), getWasteStats('semanal'), getServiceSurvey(period), getReports(),
    ]);
    const todays = today || colls;
    const now = Date.now();
    const fleet = vehs.map(v => {
      const t = telem.find(r => r.vehicle_id === v.id) || null;
      return { v, t, today: todaysCollection(v.id, todays), state: fleetState(v, t, todays, now) };
    });
    renderKPIs({ colls, fleet, waste, reports });
    renderFleet(fleet);
    renderTons(weekly);
    renderTurns(colls);
    renderDrivers(colls);
    renderSurvey(survey);
    renderComplaints(reports);
    renderCampaigns(camps);
    renderTelemetry(telem, fleet);
    renderRouteTypes(colls);
    renderHeat(colls);
    $('updated').innerHTML = `<i data-lucide="refresh-cw"></i>Actualizado ${new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })} · cada 30 s`;
    icons();
  } catch (err) {
    console.error('[resumen]', err);
    showToast('No se pudieron cargar los datos. Reintentando…', 'error');
  } finally {
    loading = false;
    window.hidePageLoader?.();
  }
}

async function refreshNotifications() {
  try {
    const list = await getNotifications();
    window.renderNotifications?.(list);
    renderAlerts(list);
  } catch (err) { console.error('[notifications]', err); }
}

/* ══ Inicio (requiere sesión) ══ */
async function main() {
  const session = await getSession();
  if (!session) { window.location.href = 'acceso.html'; return; }
  initShared('Dashboard');
  const sub = document.getElementById('page-sub');
  if (sub) { sub.hidden = false; sub.textContent = dateLine(new Date()); }
  getCurrentUserProfile().then(p => window.renderProfile?.(p));
  await loadAll();
  refreshNotifications();
  setInterval(loadAll, 30_000);
  setInterval(refreshNotifications, 30_000);
}
main();
