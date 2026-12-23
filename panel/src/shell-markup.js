/* HTML fijo del armazón del panel. Solo texto, sin tocar el documento: lo usan Vite
   (tools/vite-panel.mjs lo escribe dentro de cada página) y v2-shell.js. */
export const NAV = [
  { id: 'resumen', label: 'Resumen', icon: 'layout-dashboard', href: 'page-4.html' },
  { id: 'mapa', label: 'Mapa en vivo', short: 'Mapa', icon: 'map', href: 'page-1.html' },
  { id: 'camiones', label: 'Camiones', icon: 'truck', href: 'page-9.html' },
  { id: 'rutas', label: 'Rutas y horarios', short: 'Rutas', icon: 'route', href: 'page-10.html' },
  { id: 'quejas', label: 'Quejas', icon: 'message-square-warning', href: 'page-8.html' },
  { id: 'incidencias', label: 'Incidencias', icon: 'triangle-alert', href: 'page-6.html' },
  { id: 'campanas', label: 'Campañas', icon: 'megaphone', href: 'page-5.html' },
];
const PHONE = ['resumen', 'mapa', 'rutas', 'quejas'];
const i = name => `<i data-lucide="${name}"></i>`;
const current = on => (on ? ' class="active" aria-current="page"' : '');
const close = `<button class="icon-btn sm" data-close type="button" aria-label="Cerrar">${i('x')}</button>`;

export function shellTop(active) {
  const page = NAV.find(n => n.id === active) || NAV[0];
  return `<header class="topbar">
  <a class="brand" href="page-4.html" aria-label="RutaLimpia, ir al resumen"><img src="rutalimpia-logo.png" alt="" width="36" height="34"><span class="wm">ruta<span>limpia</span><i></i></span></a>
  <h1 class="tb-title">${page.label}</h1>
  <nav class="tb-nav" aria-label="Secciones">${NAV.map(n => `<a href="${n.href}" data-nav="${n.id}"${current(n.id === page.id)} title="${n.label}">${i(n.icon)}<span class="lbl">${n.short ? `<span class="long">${n.label}</span><span class="short">${n.short}</span>` : n.label}</span><span class="count" hidden></span></a>`).join('')}</nav>
  <div class="tb-end">
    <button class="tb-btn tb-search" data-open="sheet-search" type="button" aria-label="Buscar en todo el panel (Ctrl K)">${i('search')}<span class="lbl">Buscar</span><kbd>Ctrl K</kbd></button>
    <button class="tb-btn" data-open="sheet-notif" type="button" aria-label="Notificaciones">${i('bell')}<span class="badge" id="notif-badge" hidden>0</span></button>
    <button class="tb-user" data-open="sheet-profile" type="button" aria-label="Mi cuenta"><span class="avatar">RL</span><span class="who"><b id="muni-name">Municipio</b><small id="muni-user">Mi cuenta</small></span>${i('chevron-down')}</button>
  </div>
  <span class="tb-progress" aria-hidden="true"></span>
</header>`;
}

export function shellBottom(active) {
  const more = NAV.filter(n => !PHONE.includes(n.id));
  const tab = (href, label, icon, on, extra = '') => `<a href="${href}"${current(on)}${extra}><span class="bn-ico">${i(icon)}<span class="count" hidden></span></span>${label}</a>`;
  return `<nav class="bottom-nav" aria-label="Secciones">${NAV.filter(n => PHONE.includes(n.id)).map(n => tab(n.href, n.short || n.label, n.icon, n.id === active, ` data-nav="${n.id}"`)).join('')}${tab('#', 'Más', 'menu', more.some(n => n.id === active), ' data-open="sheet-more" role="button"')}</nav>
<aside class="sheet pop" id="sheet-notif" aria-label="Notificaciones">
  <div class="m-head"><div><h2>Notificaciones</h2><p id="notif-sub">Cargando…</p></div>${close}</div>
  <div class="m-body flush"><ul class="feed" id="notif-list"></ul></div>
  <div class="m-foot"><button class="btn ghost" id="notif-clear" type="button">Descartar todas</button></div>
</aside>
<aside class="sheet pop" id="sheet-profile" aria-label="Mi cuenta">
  <div class="m-head acct"><span class="avatar" id="profile-avatar">RL</span><div><h2 id="profile-name">Administrador</h2><p id="profile-email"></p><span class="chip info" id="profile-city" hidden></span></div>${close}</div>
  <div class="m-body tight">
    <div class="setting"><span class="si info">${i('moon')}</span><div class="txt"><b>Tema oscuro</b><small>También cambia el mapa</small></div><label class="switch"><input type="checkbox" id="set-dark" aria-label="Tema oscuro"><span></span></label></div>
    <div class="setting"><span class="si info">${i('key-round')}</span><div class="txt"><b>Contraseña</b><small>Mínimo 12 caracteres</small></div><button class="btn sm" data-open="modal-password" type="button">Cambiar</button></div>
    <div class="setting"><span class="si info">${i('monitor-smartphone')}</span><div class="txt"><b>Otros equipos</b><small>Cierra tu sesión en los demás</small></div><button class="btn sm" id="close-others" type="button">Cerrar</button></div>
  </div>
  <div class="m-foot"><button class="btn danger-soft block" id="btn-logout" type="button">${i('log-out')}Cerrar sesión</button></div>
</aside>
<aside class="sheet pop" id="sheet-more" aria-label="Más secciones">
  <div class="m-head"><h2>Más secciones</h2>${close}</div>
  <div class="m-body tight"><nav class="more-grid">${more.map(n => `<a href="${n.href}"${current(n.id === active)}><span class="si info">${i(n.icon)}</span>${n.label}</a>`).join('')}<a href="#" data-open="sheet-profile" role="button"><span class="si info">${i('user-round')}</span>Mi cuenta</a></nav></div>
</aside>
<div class="modal palette" id="sheet-search" style="--w:600px" role="dialog" aria-label="Buscar en todo el panel">
  <label class="pal-in">${i('search')}<input id="global-search" type="search" placeholder="Camión, ruta, folio de queja o campaña" aria-label="Buscar en todo el panel" autocomplete="off" enterkeyhint="go"><button class="icon-btn sm ghost" data-close type="button" aria-label="Cerrar">${i('x')}</button></label>
  <div class="search-results" id="search-results"><div class="none">Escribe un número de camión, el nombre de una ruta o un folio.</div></div>
</div>
<div class="modal" id="modal-password" style="--w:440px" role="dialog" aria-labelledby="mp-t">
  <form id="form-password">
    <div class="m-head"><div><h2 id="mp-t">Cambiar contraseña</h2><p>Se cerrará la sesión en los demás equipos</p></div>${close}</div>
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
