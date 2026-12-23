/* Avisos flotantes e indicador de carga. Los usan los manejadores en línea de las páginas,
   por eso se publican en window. */
import { icon } from './icons.js';
import { escapeHtml } from './html-text.js';

const TOAST_ICON = {
  success: { name: 'check_circle', cls: 'ic-green' },
  error:   { name: 'error',        cls: 'ic-red' },
  warn:    { name: 'warning',      cls: 'ic-yellow' },
  info:    { name: 'info',         cls: 'ic-blue' },
};

let toastTimer;
/**
 * @param {string} msg   texto (se escapa siempre)
 * @param {'success'|'error'|'warn'|'info'|null} [type]
 */
export function showToast(msg, type = 'info') {
  let t = document.getElementById('rl-toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'rl-toast';
    t.className = 'toast';
    t.setAttribute('role', 'status');
    document.body.append(t);
  }
  const cfg = TOAST_ICON[type];
  t.innerHTML = `${cfg ? icon(cfg.name, { cls: cfg.cls }) : ''}<span>${escapeHtml(String(msg ?? ''))}</span>`;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

/* La carga ya no tapa la pantalla: es una línea bajo la barra y siluetas donde irán los datos
   (body.is-loading en v2-components.css). Pasados 12 s se quita aunque algo haya fallado. */
const loaded = () => document.body.classList.remove('is-loading');
setTimeout(loaded, 12000);

Object.assign(window, {
  showToast,
  hidePageLoader: loaded,
  initShared() {},
  /* Cierra la sesión de verdad en cualquier página: si solo se cambia de página, acceso.html la encuentra abierta y regresa. */
  async doLogout() {
    const { signOut } = await import('./db.js');
    await signOut();
    window.location.href = 'acceso.html';
  },
});
