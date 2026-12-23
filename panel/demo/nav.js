/* Solo en la demostración: etiqueta «Demo» en la barra, acceso en «Más» y una hoja con el
   aviso, «Reiniciar ejemplos» y la salida al acceso real. */
const PREFIX = 'rutalimpia.demo.';
const row = (tone, icon, title, text) => `<div class="setting"><span class="si ${tone}"><i data-lucide="${icon}"></i></span><div class="txt"><b>${title}</b><small>${text}</small></div></div>`;

document.querySelector('.tb-end').insertAdjacentHTML('afterbegin', '<button class="chip warn demo-chip" type="button" data-open="sheet-demo" title="Estás en la demostración: ver detalles"><i data-lucide="flask-conical"></i><span>Demo</span></button>');
document.querySelector('.more-grid').insertAdjacentHTML('beforeend', '<a href="#" data-open="sheet-demo" role="button"><span class="si warn"><i data-lucide="flask-conical"></i></span>Demostración</a>');
document.body.insertAdjacentHTML('beforeend', `<aside class="sheet pop" id="sheet-demo" aria-label="Demostración">
  <div class="m-head"><div><h2>Demostración</h2><p>Datos de ejemplo de Jiquilpan</p></div><button class="icon-btn sm" data-close type="button" aria-label="Cerrar"><i data-lucide="x"></i></button></div>
  <div class="m-body tight">
    ${row('info', 'database', 'Datos ficticios', 'Lo que cambies se guarda solo en esta pestaña del navegador. Al cerrarla, se pierde.')}
    ${row('warn', 'shield-alert', 'Usa solo datos de prueba', 'No escribas nombres, teléfonos ni direcciones reales.')}
    ${row('muted', 'satellite-dish', 'GPS e IA en vivo apagados', 'Los camiones y la IA de rutas funcionan solo en el panel real.')}
  </div>
  <div class="m-foot"><button class="btn block" type="button" id="demo-reset"><i data-lucide="rotate-ccw"></i>Reiniciar ejemplos</button><a class="btn primary block" href="../acceso.html"><i data-lucide="log-in"></i>Ir al acceso municipal</a></div>
</aside>`);
document.getElementById('demo-reset').onclick = () => {
  if (!confirm('¿Restaurar los ejemplos y descartar los cambios de esta demostración?')) return;
  Object.keys(sessionStorage).filter(k => k.startsWith(PREFIX)).forEach(k => sessionStorage.removeItem(k));
  location.reload();
};
for (const id of ['ai-generate-btn', 'pl-suggest-btn']) {
  const button = document.getElementById(id);
  if (button) { button.disabled = true; button.textContent = 'Solo en el panel real. En la demo marca inicio y fin.'; }
}
window.lucide?.createIcons({ attrs: { 'aria-hidden': 'true' } });
