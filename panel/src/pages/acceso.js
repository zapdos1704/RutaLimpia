import '../boot.js';
import '../map-engine.js';
import '../css/v2-acceso.css';
import { sb, signIn, resetPassword, getSession } from '../db.js';
import { mapStyleFor } from '../v2-map-style.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const icons = () => window.lucide?.createIcons({ attrs: { 'aria-hidden': 'true' } });
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const panelHome = local ? 'page-10.html' : 'page-4.html';
if (local) $('#login-sub').textContent = 'Panel de pruebas local. Usa tu cuenta de administrador municipal.';

/* ── Tema ── */
const theme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('rl_theme', t); } catch { /* modo privado */ }
  const b = $('[data-theme-toggle]');
  b.innerHTML = `<i data-lucide="${t === 'dark' ? 'sun' : 'moon'}"></i>`;
  b.setAttribute('aria-label', t === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro');
  icons();
  document.dispatchEvent(new CustomEvent('rl-theme', { detail: t }));
}
$('[data-theme-toggle]').onclick = () => setTheme(theme() === 'dark' ? 'light' : 'dark');

/* ── Aviso corto ── */
let toastTimer;
function toast(msg) {
  const t = $('#rl-toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}

/* ── Pantallas: login, recover, sent, nueva ── */
function go(name) {
  $$('[data-screen]').forEach(s => { s.hidden = s.dataset.screen !== name; });
  $$('.notice').forEach(n => { n.hidden = true; });
  $$('.err').forEach(e => { e.hidden = true; });
  $$('.input.invalid').forEach(i => i.classList.remove('invalid'));
  $(`[data-screen="${name}"] input`)?.focus({ preventScroll: true });
}
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]');
  if (g) { e.preventDefault(); go(g.dataset.go); }
  const eye = e.target.closest('[data-eye]');
  if (eye) {
    const i = document.getElementById(eye.dataset.eye), show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    eye.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}"></i>`;
    eye.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
    icons();
  }
});

/* ── Validación por campo ── */
const fieldErr = (input, msg) => {
  const e = input.closest('.field').querySelector('.err');
  input.classList.toggle('invalid', !!msg);
  input.setAttribute('aria-invalid', String(!!msg));
  if (e) { e.textContent = msg || ''; e.hidden = !msg; }
  return !msg;
};
const isMail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
function alertIn(id, text) { $(`#${id}-t`).textContent = text; $(`#${id}`).hidden = false; icons(); }
$$('.input').forEach(i => i.addEventListener('input', () => fieldErr(i, '')));
const busy = (btn, on, label) => { btn.disabled = on; if (label) btn.textContent = label; };

/* Supabase responde en inglés; aquí se traduce lo más común. */
function friendly(err, fallback) {
  const m = String(err?.message || '');
  if (/invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos. Revisa que estén bien escritos.';
  if (/email not confirmed/i.test(m)) return 'Esta cuenta todavía no confirma su correo.';
  if (/rate limit|too many/i.test(m)) return 'Demasiados intentos seguidos. Espera unos minutos y vuelve a intentar.';
  if (/failed to fetch|network|timeout|tiempo/i.test(m)) return 'No hay conexión con el servidor. Revisa tu internet y vuelve a intentar.';
  return m || fallback;
}

/* ── Sesión y enlace de recuperación ── */
let recovering = recoveryLinkOpened;
function showNewPassword(session) {
  go('nueva');
  if (session?.user?.email) {
    const p = $('#new-for'), b = document.createElement('b');
    b.textContent = session.user.email;
    p.replaceChildren('Para ', b);
  }
}
sb.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') { recovering = true; showNewPassword(session); }
});
getSession().then(session => {
  if (recovering && session) showNewPassword(session);
  else if (session) location.replace(panelHome);
}).catch(() => { /* sin sesión: se queda en el formulario */ });

/* ── Entrar ── */
$('#f-login').onsubmit = async e => {
  e.preventDefault();
  $('#login-alert').hidden = true;
  const m = $('#login-email'), p = $('#login-pw');
  const email = m.value.trim();
  const ok1 = fieldErr(m, !email ? 'Escribe tu correo' : !isMail(email) ? 'Ese correo no parece válido' : '');
  const ok2 = fieldErr(p, !p.value ? 'Escribe tu contraseña' : '');
  if (!ok1 || !ok2) return (ok1 ? p : m).focus();
  const b = $('#btn-login');
  busy(b, true, 'Entrando…');
  try {
    await signIn(email, p.value);
    location.href = panelHome;
  } catch (err) {
    alertIn('login-alert', friendly(err, 'No se pudo iniciar sesión.'));
    busy(b, false, 'Entrar');
  }
};

/* ── Recuperar contraseña ── */
async function sendLink(email, btn, label) {
  busy(btn, true, 'Enviando…');
  try {
    await resetPassword(email);
    $('#sent-to').textContent = email;
    go('sent');
    return true;
  } catch (err) {
    alertIn('recover-alert', friendly(err, 'No se pudo enviar el enlace.'));
    return false;
  } finally { busy(btn, false, label); }
}
$('#f-recover').onsubmit = e => {
  e.preventDefault();
  const m = $('#forgot-email'), email = m.value.trim();
  if (!fieldErr(m, !email ? 'Escribe el correo de tu cuenta' : !isMail(email) ? 'Ese correo no parece válido' : '')) return m.focus();
  sendLink(email, $('#btn-forgot'), 'Enviar enlace');
};
$('#btn-resend').onclick = async () => {
  const email = $('#sent-to').textContent;
  if (!isMail(email)) return go('recover');
  const b = $('#btn-resend');
  busy(b, true, 'Enviando…');
  try { await resetPassword(email); toast('Enlace enviado otra vez'); }
  catch (err) { toast(friendly(err, 'No se pudo enviar el enlace.')); }
  finally { busy(b, false, '¿No llegó? Enviar de nuevo'); }
};

/* ── Contraseña nueva ── */
$('#new-password').oninput = e => {
  const v = e.target.value, len = v.length >= 12, mix = /[a-z]/i.test(v) && /\d/.test(v);
  $('#n-rules [data-r=len]').classList.toggle('ok', len);
  $('#n-rules [data-r=mix]').classList.toggle('ok', mix);
  $$('#n-rules li').forEach(li => { li.querySelector('svg, i')?.remove(); li.insertAdjacentHTML('afterbegin', `<i data-lucide="${li.classList.contains('ok') ? 'check-circle-2' : 'circle'}"></i>`); });
  $('.strength').dataset.l = !v ? 0 : len && mix ? 3 : len || mix ? 2 : 1;
  icons();
};
$('#f-new').onsubmit = async e => {
  e.preventDefault();
  const a = $('#new-password'), b = $('#new-password2');
  if (a.value.length < 12) { a.classList.add('invalid'); a.focus(); return; }
  if (!fieldErr(b, a.value !== b.value ? 'Las contraseñas no coinciden' : '')) return b.focus();
  const btn = $('#btn-new');
  busy(btn, true, 'Guardando…');
  try {
    if (!(await getSession())) throw new Error('El enlace ya venció. Solicita otro desde «¿Olvidaste tu contraseña?».');
    const { error } = await sb.auth.updateUser({ password: a.value });
    if (error) throw error;
    a.value = b.value = '';
    location.replace(panelHome);
  } catch (err) {
    toast(friendly(err, 'No se pudo guardar la contraseña.'));
    busy(btn, false, 'Guardar y entrar');
  }
};

/* ── Mapa de fondo (solo pantallas anchas; sin datos, es decorativo) ── */
function startMap() {
  if (getComputedStyle($('.auth-side')).display === 'none' || !window.maplibregl) return;
  const map = new maplibregl.Map({ container: 'auth-map', style: mapStyleFor(theme()), center: [-102.722, 20.058], zoom: 14.3, interactive: false, attributionControl: { compact: true } });
  document.addEventListener('rl-theme', () => map.setStyle(mapStyleFor(theme())));
}
const ml = document.createElement('script');
ml.src = 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js';
ml.onload = startMap;
document.head.append(ml);

go(recovering ? 'nueva' : 'login');
setTheme(theme());
window.addEventListener('load', icons);
