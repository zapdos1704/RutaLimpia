/* ══════════════════════════════════════════════════════
   v2-shell.js — armazón del diseño nuevo (rediseño 2026-12)
   Menú lateral, encabezado con buscador general (Ctrl K), tema claro/oscuro,
   notificaciones, ajustes, mi cuenta y menú inferior en celular.

   Lo usan las páginas con <body data-shell="v2">: shared.js sigue dando
   showToast, la pantalla de carga e initShared(); en esas páginas initShared()
   llama a window.rlMountShell() en lugar de pintar la barra vieja.
   Datos reales: notificaciones de getNotifications(), perfil de la sesión,
   cambio de contraseña y cierre de otras sesiones con Supabase Auth.
══════════════════════════════════════════════════════ */
import { sb, getVehicles, getRoutes, getReports, getCampaigns } from './db.js?v=a627b92c';
import { escapeHtml } from './html-text.js?v=a627b92c';

const esc = v => escapeHtml(String(v ?? ''));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const icons = () => window.lucide?.createIcons({ attrs: { 'aria-hidden': 'true' } });

/* La página «Rutas y horarios» nueva se agrega en el paso del mapa; mientras tanto el enlace abre el catálogo. */
export const ROUTES_PAGE = 'page-10.html';
const NAV = [
  { group: 'Operación', items: [
    { id: 'resumen', label: 'Resumen', icon: 'layout-dashboard', href: 'page-4.html', old: 'Dashboard' },
    { id: 'mapa', label: 'Mapa en vivo', icon: 'map', href: 'page-1.html', old: 'Mapa en vivo' },
    { id: 'camiones', label: 'Camiones', icon: 'truck', href: 'page-9.html', old: 'Camiones' },
    { id: 'rutas', label: 'Rutas y horarios', icon: 'route', href: ROUTES_PAGE, old: 'Rutas y horarios' },
  ] },
  { group: 'Ciudadanía', items: [
    { id: 'quejas', label: 'Quejas', icon: 'message-square-warning', href: 'page-8.html', old: 'Quejas' },
    { id: 'campanas', label: 'Campañas', icon: 'megaphone', href: 'page-5.html', old: 'Campañas' },
  ] },
  { group: 'Seguimiento', items: [
    { id: 'incidencias', label: 'Incidencias', icon: 'triangle-alert', href: 'page-6.html', old: 'Incidencias' },
  ] },
];
const ALL = NAV.flatMap(g => g.items);
const pageOf = active => ALL.find(i => i.id === active || i.old === active) || ALL[0];

/* ── Tema: claro por defecto; se recuerda en este navegador ── */
export const theme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
export function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('rl_theme', t); } catch { /* modo privado */ }
  $$('[data-theme-toggle]').forEach(b => {
    b.innerHTML = `<i data-lucide="${t === 'dark' ? 'sun' : 'moon'}"></i>`;
    b.setAttribute('aria-label', t === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro');
  });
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
  closeAll();
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('on');
  scrim().classList.add('on');
  el.querySelector('input:not([type=checkbox]),select,textarea')?.focus({ preventScroll: true });
}
export function closeAll() {
  $$('.modal.on, .sheet.on').forEach(m => m.classList.remove('on'));
  $('#rl-scrim')?.classList.remove('on');
}
window.rlOpen = open;
window.rlCloseAll = closeAll;

document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeAll(); hideResults(); } });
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
  if (!e.target.closest('.search')) hideResults();
});

/* ── Piezas del armazón ── */
const initials = text => String(text || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('') || 'RL';

function rail(active) {
  const groups = NAV.map(g => `<div class="nav-label">${g.group}</div><nav class="nav">${g.items.map(i => `
      <a href="${i.href}" class="${i.id === active ? 'active' : ''}" ${i.id === active ? 'aria-current="page"' : ''} title="${i.label}" data-nav="${i.id}">
        <i data-lucide="${i.icon}"></i><span class="lbl">${i.label}</span><span class="count" hidden></span></a>`).join('')}</nav>`).join('');
  return `
    <a class="brand" href="page-4.html" aria-label="RutaLimpia, Resumen"><img src="rutalimpia-logo.png" alt=""><span class="wm">ruta<span>limpia</span><i></i></span></a>
    <div class="muni" title="Municipio de esta cuenta"><span class="seal" id="muni-seal">RL</span><div><b id="muni-name">Municipio</b><small id="muni-sub">Panel municipal</small></div></div>
    ${groups}
    <div class="rail-foot nav">
      <a href="#" data-open="sheet-settings"><i data-lucide="settings"></i><span class="lbl">Ajustes</span></a>
    </div>`;
}

function bottomNav(active) {
  const items = [['resumen', 'Resumen', 'layout-dashboard', 'page-4.html'], ['mapa', 'Mapa', 'map', 'page-1.html'],
    ['camiones', 'Camiones', 'truck', 'page-9.html'], ['quejas', 'Quejas', 'message-square-warning', 'page-8.html'], ['mas', 'Más', 'menu', '#']];
  return items.map(([id, l, ic, href]) => `<a href="${href}" class="${id === active ? 'active' : ''}" ${id === 'mas' ? 'data-open="sheet-more"' : ''}><i data-lucide="${ic}"></i>${l}</a>`).join('');
}

const closeBtn = '<button class="icon-btn sm" data-close aria-label="Cerrar"><i data-lucide="x"></i></button>';
function sheets() {
  const more = [['page-5.html', 'megaphone', 'Campañas'], ['page-6.html', 'triangle-alert', 'Incidencias'], [ROUTES_PAGE, 'route', 'Rutas y horarios'], ['#', 'settings', 'Ajustes', 'sheet-settings']]
    .map(([h, i, l, o]) => `<a href="${h}" ${o ? `data-open="${o}"` : ''} class="more-link"><span class="si info"><i data-lucide="${i}"></i></span>${l}</a>`).join('');
  return `
  <aside class="sheet" id="sheet-notif" aria-label="Notificaciones">
    <div class="m-head"><div><h2>Notificaciones</h2><p id="notif-sub">Cargando…</p></div>${closeBtn}</div>
    <div class="m-body" style="padding:8px"><ul class="feed" id="notif-list"></ul></div>
    <div class="m-foot"><button class="btn ghost" id="notif-clear">Descartar todas</button></div>
  </aside>
  <aside class="sheet" id="sheet-settings" aria-label="Ajustes">
    <div class="m-head"><div><h2>Ajustes</h2><p>Se guardan en este navegador</p></div>${closeBtn}</div>
    <div class="m-body">
      <div class="setting"><span class="si info"><i data-lucide="moon"></i></span><div class="txt"><b>Tema oscuro</b><small>El mapa cambia de estilo también</small></div><label class="switch"><input type="checkbox" id="set-dark"><span></span></label></div>
      <div class="setting"><span class="si muted"><i data-lucide="info"></i></span><div class="txt"><b>Versión del panel</b><small>2.0</small></div></div>
    </div>
  </aside>
  <aside class="sheet" id="sheet-profile" aria-label="Mi cuenta">
    <div class="m-head"><div><h2>Mi cuenta</h2><p>Administrador municipal</p></div>${closeBtn}</div>
    <div class="m-body">
      <div style="display:flex;gap:14px;align-items:center"><span class="avatar" id="profile-avatar" style="width:56px;height:56px;font-size:18px">RL</span>
        <div><b style="font-size:16px" id="profile-name">Administrador</b><div class="muted" id="profile-email"></div><span class="chip info" style="margin-top:6px" id="profile-city"></span></div></div>
      <div class="setting"><span class="si info"><i data-lucide="key-round"></i></span><div class="txt"><b>Cambiar contraseña</b><small>Mínimo 12 caracteres</small></div><button class="btn sm" data-open="modal-password">Cambiar</button></div>
      <div class="setting"><span class="si info"><i data-lucide="monitor-smartphone"></i></span><div class="txt"><b>Sesiones abiertas</b><small>Cierra la sesión en otros equipos</small></div><button class="btn sm" id="close-others">Cerrar otras</button></div>
    </div>
    <div class="m-foot"><button class="btn danger-soft block" id="btn-logout"><i data-lucide="log-out"></i>Cerrar sesión</button></div>
  </aside>
  <aside class="sheet" id="sheet-more" aria-label="Más secciones">
    <div class="m-head"><h2>Más</h2>${closeBtn}</div>
    <div class="m-body"><nav class="feed">${more}</nav></div>
  </aside>
  <div class="modal" id="modal-password" style="--w:440px" role="dialog" aria-labelledby="mp-t">
    <form id="form-password">
      <div class="m-head"><div><h2 id="mp-t">Cambiar contraseña</h2><p>Se cerrará la sesión en los demás equipos</p></div>${closeBtn}</div>
      <div class="m-body form">
        <label class="field"><span>Contraseña actual</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
        <label class="field"><span>Nueva contraseña <span class="hint">· mínimo 12 caracteres</span></span><input class="input" type="password" name="next" autocomplete="new-password" minlength="12" required></label>
        <label class="field"><span>Repite la nueva contraseña</span><input class="input" type="password" name="again" autocomplete="new-password" minlength="12" required></label>
        <p class="muted" id="pw-msg" role="alert"></p>
      </div>
      <div class="m-foot"><button class="btn" type="button" data-close>Cancelar</button><button class="btn primary" type="submit">Guardar</button></div>
    </form>
  </div>`;
}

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
window.renderProfile = user => {
  if (!user) return;
  const name = user.name || 'Administrador';
  const city = user.cityName || '';
  const set = (sel, v) => { const el = $(sel); if (el) el.textContent = v; };
  set('#profile-name', name); set('#profile-email', user.email || ''); set('#profile-city', city || 'RutaLimpia');
  set('#profile-avatar', initials(name)); set('.header .avatar', initials(name));
  set('#muni-name', city || 'RutaLimpia'); set('#muni-seal', initials(city || 'Ruta Limpia')); set('#muni-sub', 'Michoacán · panel municipal');
  const cityChip = $('#profile-city'); if (cityChip) cityChip.hidden = !city;
};

/** Número junto a una sección del menú (por ejemplo, quejas pendientes). */
export function setNavCount(id, n, alert = false) {
  const el = $(`.rail [data-nav="${id}"] .count`);
  if (!el) return;
  el.textContent = n;
  el.hidden = !n;
  el.classList.toggle('alert', alert);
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
  const routePage = id => (document.querySelector('.rail [data-nav="rutas"]')?.getAttribute('href') === ROUTES_PAGE ? `${ROUTES_PAGE}?ruta=${id}` : `page-1.html?ruta=${id}`);
  searchData = [
    ...vehicles.map(v => ({ grp: 'Camiones', icon: 'truck', title: v.economic_number, sub: [v.plates, v.brand, v.model].filter(Boolean).join(' · '), href: `page-1.html?vehiculo=${encodeURIComponent(v.id)}` })),
    ...routes.filter(r => r.is_active !== false).map(r => ({ grp: 'Rutas', icon: 'route', title: r.name, sub: r.description || '', href: routePage(encodeURIComponent(r.id)) })),
    ...reports.map(r => ({ grp: 'Quejas', icon: 'message-square-warning', title: `Folio ${String(r.id).slice(0, 6).toUpperCase()}`, sub: [r.category, r.description].filter(Boolean).join(' · ').slice(0, 90), key: String(r.id), href: `page-8.html?queja=${encodeURIComponent(r.id)}` })),
    ...campaigns.map(c => ({ grp: 'Campañas', icon: 'megaphone', title: c.name, sub: c.start_date || '', href: `page-5.html?campana=${encodeURIComponent(c.id)}` })),
  ].map(x => ({ ...x, text: fold(`${x.title} ${x.sub} ${x.key || ''}`) }));
  return searchData;
}
function hideResults() { const r = $('#search-results'); if (r) r.hidden = true; }
async function runSearch(q) {
  const box = $('#search-results');
  if (!box) return;
  const query = fold(q).trim();
  if (!query) { hideResults(); return; }
  box.hidden = false;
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

/* ── Montaje ── */
export function mountShell(activeLabel, { live = false } = {}) {
  if ($('.rail')) return;
  const page = pageOf(activeLabel);
  const app = $('.app');
  if (!app) return;
  app.insertAdjacentHTML('afterbegin', `<aside class="rail" aria-label="Navegación del panel">${rail(page.id)}</aside>`);
  const main = $('.main', app);
  const sub = main.dataset.sub || '';
  main.insertAdjacentHTML('afterbegin', `
    <header class="header">
      <div><h1>${esc(main.dataset.title || page.label)}</h1>${sub ? `<div class="sub" id="page-sub">${esc(sub)}</div>` : '<div class="sub" id="page-sub" hidden></div>'}</div>
      <span class="spacer"></span>
      <label class="search"><i data-lucide="search"></i><input id="global-search" placeholder="Buscar camión, ruta o folio" aria-label="Buscar en todo el panel" autocomplete="off"><kbd>Ctrl K</kbd>
        <div class="search-results" id="search-results" hidden></div></label>
      ${live || main.dataset.live === 'true' ? '<span class="live">En vivo</span>' : ''}
      <button class="icon-btn" data-theme-toggle type="button"></button>
      <button class="icon-btn" data-open="sheet-notif" type="button" aria-label="Notificaciones"><i data-lucide="bell"></i><span class="badge" id="notif-badge" hidden>0</span></button>
      <button class="avatar" data-open="sheet-profile" type="button" aria-label="Mi cuenta">RL</button>
    </header>`);
  document.body.insertAdjacentHTML('beforeend', `<nav class="bottom-nav" aria-label="Secciones">${bottomNav(page.id)}</nav>${sheets()}`);

  $('#set-dark').onchange = e => setTheme(e.target.checked ? 'dark' : 'light');
  $$('[data-theme-toggle]').forEach(b => { b.onclick = () => setTheme(theme() === 'dark' ? 'light' : 'dark'); });
  $('#notif-list').addEventListener('click', e => { const b = e.target.closest('[data-dismiss]'); if (b) window.dismissNotif(b.dataset.dismiss); });
  $('#notif-clear').onclick = () => { lastNotifs.forEach(n => dismissed.add(n.id)); saveDismissed(); paintNotifications(); };
  $('#btn-logout').onclick = () => window.doLogout?.();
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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.focus(); input.select(); }
  });
  paintNotifications();
  setTheme(theme());
}
window.rlMountShell = mountShell;

/* Estado de un camión como chip con ícono y texto (nunca solo color). */
export const STATUS = {
  ruta: { label: 'En ruta', icon: 'navigation', cls: 'good' },
  detenido: { label: 'Detenido', icon: 'pause', cls: 'warn' },
  taller: { label: 'En taller', icon: 'wrench', cls: 'crit' },
  sinsenal: { label: 'Sin señal', icon: 'wifi-off', cls: 'muted' },
  base: { label: 'En base', icon: 'warehouse', cls: 'info' },
};
export const chip = (st, map = STATUS) => { const s = map[st] || map.sinsenal; return `<span class="chip ${s.cls}"><i data-lucide="${s.icon}"></i>${s.label}</span>`; };
