/* ══════════════════════════════════════════════════════
   v2-shell.js — comportamiento del armazón del panel
   Barra superior con las secciones, buscador general (Ctrl K), notificaciones,
   mi cuenta (tema, contraseña, sesiones) y menú inferior en celular.
   El HTML está en shell-markup.js y Vite lo escribe dentro de cada página.
══════════════════════════════════════════════════════ */
import { sb, getVehicles, getRoutes, getReports, getCampaigns } from './db.js';
import { escapeHtml } from './html-text.js';

const esc = v => escapeHtml(String(v ?? ''));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const icons = () => window.lucide?.createIcons({ attrs: { 'aria-hidden': 'true' } });

/* ── Tema: claro por defecto; se recuerda en este navegador ── */
export const theme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
export function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('rl_theme', t); } catch { /* modo privado */ }
  const sw = $('#set-dark');
  if (sw) sw.checked = t === 'dark';
  icons();
  document.dispatchEvent(new CustomEvent('rl-theme', { detail: t }));
}

/* ── Ventanas (.modal) y paneles laterales (.sheet) ── */
function scrim() {
  let s = $('#rl-scrim');
  if (!s) { s = document.createElement('div'); s.id = 'rl-scrim'; s.className = 'scrim'; s.onclick = closeAll; document.body.append(s); }
  return s;
}
export function open(id) {
  const el = document.getElementById(id);
  const again = el?.classList.contains('on') && el.classList.contains('pop');
  closeAll();
  if (!el || again) return;   // tocar otra vez el botón de un panel lo cierra
  el.classList.add('on');
  scrim().classList.toggle('light', el.classList.contains('pop'));
  $('#rl-scrim').classList.add('on');
  el.querySelector('input:not([type=checkbox]),select,textarea')?.focus({ preventScroll: true });
}
export function closeAll() {
  $$('.modal.on, .sheet.on').forEach(m => m.classList.remove('on'));
  $('#rl-scrim')?.classList.remove('on');
}
window.rlOpen = open;
window.rlCloseAll = closeAll;

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });
document.addEventListener('click', e => {
  const o = e.target.closest('[data-open]');
  if (o) { e.preventDefault(); open(o.dataset.open); }
  if (e.target.closest('[data-close]')) closeAll();
  const mb = e.target.closest('[data-menu]');
  $$('.menu').forEach(m => { if (!mb || m !== mb.nextElementSibling) m.hidden = true; });
  if (mb) { const m = mb.nextElementSibling; m.hidden = !m.hidden; mb.setAttribute('aria-expanded', String(!m.hidden)); }
  const tg = e.target.closest('[data-toggle]');
  if (tg) { const el = document.getElementById(tg.dataset.toggle); if (el) el.hidden = !el.hidden; }
  const seg = e.target.closest('.seg button, .tabs button[data-tab]');
  if (seg && !seg.hasAttribute('data-keep')) {
    seg.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === seg));
    if (seg.dataset.tab) seg.closest('[data-tabs]')?.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== seg.dataset.tab; });
  }
});

const initials = text => String(text || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('') || 'RL';

/* ── Notificaciones (mismas reglas que shared.js: descartadas por sesión del navegador) ── */
const DISMISSED = 'rl_dismissed_notifs';
let dismissed = new Set();
try { dismissed = new Set(JSON.parse(sessionStorage.getItem(DISMISSED) || '[]')); } catch { dismissed = new Set(); }
const saveDismissed = () => { try { sessionStorage.setItem(DISMISSED, JSON.stringify([...dismissed])); } catch { /* sin almacenamiento */ } };
const TONE = { red: ['crit', 'triangle-alert'], yellow: ['warn', 'circle-alert'], blue: ['info', 'info'] };
let lastNotifs = [];

function paintNotifications() {
  const list = $('#notif-list');
  if (!list) return;
  const visible = lastNotifs.filter(n => !dismissed.has(n.id));
  list.innerHTML = visible.length ? visible.map(n => {
    const [tone, ic] = TONE[n.type] || TONE.blue;
    // Los enlaces de acción vienen de db.js (páginas del panel), nunca del usuario.
    const href = /^[\w./?=&#-]+$/.test(n.action?.href || '') ? n.action.href : '';
    return `<li><span class="si ${tone}"><i data-lucide="${ic}"></i></span>
      <div style="flex:1"><p><b>${esc(n.title)}</b></p><p class="muted" style="font-size:13px">${esc(n.desc)}</p>
      <small>${esc(n.meta || 'Actualizado ahora')}</small>
      <div style="display:flex;gap:6px;margin-top:8px">${href ? `<a class="btn sm primary" href="${esc(href)}">${esc(n.action.label)}</a>` : ''}
        <button class="btn sm" data-dismiss="${esc(n.id)}">Descartar</button></div></div></li>`;
  }).join('') : '<li class="empty-li"><span class="si good"><i data-lucide="check-circle-2"></i></span><div><b>Sin notificaciones pendientes</b></div></li>';
  const sub = $('#notif-sub');
  if (sub) sub.textContent = visible.length ? `${visible.length} pendiente${visible.length === 1 ? '' : 's'} · se actualizan solas` : 'Todo al día';
  const badge = $('#notif-badge');
  if (badge) { badge.textContent = visible.length; badge.hidden = !visible.length; }
  $('[data-open="sheet-notif"]')?.setAttribute('aria-label', `Notificaciones, ${visible.length} nuevas`);
  icons();
}
window.renderNotifications = list => { lastNotifs = Array.isArray(list) ? list : []; paintNotifications(); };
window.dismissNotif = id => { dismissed.add(id); saveDismissed(); paintNotifications(); };

/* ── Perfil y municipio ── */
const PROFILE = 'rl_profile';
window.renderProfile = user => {
  if (!user) return;
  const name = user.name || 'Administrador';
  const city = user.cityName || '';
  const set = (sel, v) => { const el = $(sel); if (el) el.textContent = v; };
  set('#profile-name', name); set('#profile-email', user.email || ''); set('#profile-city', city);
  set('#profile-avatar', initials(name)); set('.tb-user .avatar', initials(name));
  set('#muni-name', city || 'RutaLimpia'); set('#muni-user', name);
  const chip = $('#profile-city'); if (chip) chip.hidden = !city;
  /* Solo nombre y municipio, para que la barra no parpadee al cambiar de sección. */
  try { sessionStorage.setItem(PROFILE, JSON.stringify({ name, cityName: city, email: user.email || '' })); } catch { /* sin almacenamiento */ }
};

/** Número junto a una sección del menú (por ejemplo, quejas pendientes). */
const COUNTS = 'rl_counts';
const savedCounts = () => { try { return JSON.parse(sessionStorage.getItem(COUNTS) || '{}'); } catch { return {}; } };
export function setNavCount(id, n, alert = false) {
  try { sessionStorage.setItem(COUNTS, JSON.stringify({ ...savedCounts(), [id]: n })); } catch { /* sin almacenamiento */ }
  $$(`[data-nav="${id}"] .count`).forEach(el => {
    el.textContent = n > 99 ? '99+' : n;
    el.hidden = !n;
    el.classList.toggle('alert', alert);
  });
}

/* ── Buscador general: camiones, rutas, quejas y campañas ── */
let searchData = null;
let searchRows = [];
const fold = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
async function loadSearchData() {
  if (searchData) return searchData;
  const [vehicles, routes, reports, campaigns] = await Promise.all([
    getVehicles().catch(() => []), getRoutes().catch(() => []), getReports().catch(() => []), getCampaigns().catch(() => []),
  ]);
  searchData = [
    ...vehicles.map(v => ({ grp: 'Camiones', icon: 'truck', title: v.economic_number, sub: [v.plates, v.brand, v.model].filter(Boolean).join(' · '), href: `page-1.html?vehiculo=${encodeURIComponent(v.id)}` })),
    ...routes.filter(r => r.is_active !== false).map(r => ({ grp: 'Rutas', icon: 'route', title: r.name, sub: r.description || '', href: `page-10.html?ruta=${encodeURIComponent(r.id)}` })),
    ...reports.map(r => ({ grp: 'Quejas', icon: 'message-square-warning', title: `Folio ${String(r.id).slice(0, 6).toUpperCase()}`, sub: [r.category, r.description].filter(Boolean).join(' · ').slice(0, 90), key: String(r.id), href: `page-8.html?queja=${encodeURIComponent(r.id)}` })),
    ...campaigns.map(c => ({ grp: 'Campañas', icon: 'megaphone', title: c.name, sub: c.start_date || '', href: `page-5.html?campana=${encodeURIComponent(c.id)}` })),
  ].map(x => ({ ...x, text: fold(`${x.title} ${x.sub} ${x.key || ''}`) }));
  return searchData;
}
async function runSearch(q) {
  const box = $('#search-results');
  if (!box) return;
  const query = fold(q).trim();
  if (!query) { searchRows = []; box.innerHTML = '<div class="none">Escribe un número de camión, el nombre de una ruta o un folio.</div>'; return; }
  if (!searchData) box.innerHTML = '<div class="none">Buscando…</div>';
  const data = await loadSearchData();
  if (fold($('#global-search')?.value).trim() !== query) return;   // ya escribieron otra cosa
  searchRows = data.filter(x => x.text.includes(query)).slice(0, 12);
  let grp = '';
  box.innerHTML = searchRows.length ? searchRows.map((x, i) => {
    const head = x.grp !== grp ? `<div class="grp">${(grp = x.grp)}</div>` : '';
    return `${head}<a href="${esc(x.href)}" class="${i === 0 ? 'on' : ''}"><span class="si info"><i data-lucide="${x.icon}"></i></span><div><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</div></a>`;
  }).join('') : '<div class="none">Sin resultados para esa búsqueda.</div>';
  icons();
}

/* ── Montaje: el HTML ya viene escrito en la página (shell-markup.js); aquí cobra vida ── */
let mounted = false;
export function mountShell() {
  if (mounted || !$('.topbar')) return;
  mounted = true;
  try { window.renderProfile(JSON.parse(sessionStorage.getItem(PROFILE) || 'null')); } catch { /* sin almacenamiento */ }
  Object.entries(savedCounts()).forEach(([id, n]) => setNavCount(id, n));

  $('#set-dark').onchange = e => setTheme(e.target.checked ? 'dark' : 'light');
  $('#notif-list').addEventListener('click', e => { const b = e.target.closest('[data-dismiss]'); if (b) window.dismissNotif(b.dataset.dismiss); });
  $('#notif-clear').onclick = () => { lastNotifs.forEach(n => dismissed.add(n.id)); saveDismissed(); paintNotifications(); };
  $('#btn-logout').onclick = () => { try { sessionStorage.removeItem(PROFILE); sessionStorage.removeItem(COUNTS); } catch { /* sin almacenamiento */ } window.doLogout?.(); };
  $('#close-others').onclick = async () => {
    const { error } = await sb.auth.signOut({ scope: 'others' });
    window.showToast?.(error ? 'No se pudieron cerrar las otras sesiones' : 'Se cerraron las sesiones de los demás equipos', error ? 'error' : 'success');
  };
  $('#form-password').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, msg = $('#pw-msg');
    const { current, next, again } = Object.fromEntries(new FormData(f));
    if (next.length < 12) { msg.textContent = 'La nueva contraseña debe tener al menos 12 caracteres.'; return; }
    if (next !== again) { msg.textContent = 'Las dos contraseñas nuevas no coinciden.'; return; }
    msg.textContent = 'Guardando…';
    const { data: { user } } = await sb.auth.getUser();
    const check = await sb.auth.signInWithPassword({ email: user?.email || '', password: current });
    if (check.error) { msg.textContent = 'La contraseña actual no es correcta.'; return; }
    const { error } = await sb.auth.updateUser({ password: next });
    if (error) { msg.textContent = 'No se pudo cambiar: ' + error.message; return; }
    await sb.auth.signOut({ scope: 'others' });
    f.reset(); msg.textContent = ''; closeAll();
    window.showToast?.('Contraseña actualizada', 'success');
  };
  const input = $('#global-search');
  input.addEventListener('input', () => runSearch(input.value));
  input.addEventListener('focus', () => { loadSearchData(); if (input.value) runSearch(input.value); });
  input.addEventListener('keydown', e => {
    const links = $$('#search-results a');
    const cur = links.findIndex(a => a.classList.contains('on'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = links.length ? (cur + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length : -1;
      links.forEach((a, i) => a.classList.toggle('on', i === n));
      links[n]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && links[cur]) { e.preventDefault(); location.href = links[cur].href; }
  });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open('sheet-search'); input.select(); }
  });
  paintNotifications();
  setTheme(theme());
}

/* Estado de un camión como chip con ícono y texto (nunca solo color). */
export const STATUS = {
  ruta: { label: 'En ruta', icon: 'navigation', cls: 'good' },
  detenido: { label: 'Detenido', icon: 'pause', cls: 'warn' },
  taller: { label: 'En taller', icon: 'wrench', cls: 'crit' },
  sinsenal: { label: 'Sin señal', icon: 'wifi-off', cls: 'muted' },
  base: { label: 'En base', icon: 'warehouse', cls: 'info' },
};
export const chip = (st, map = STATUS) => { const s = map[st] || map.sinsenal; return `<span class="chip ${s.cls}"><i data-lucide="${s.icon}"></i>${s.label}</span>`; };
