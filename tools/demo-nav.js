/* Solo en la demostración (build-demo.mjs lo inserta en cada página de demo/).
   Guarda las preferencias en esta pestaña y agrega al panel una sección «Demostración»:
   un apartado del menú lateral (y de «Más» en el celular), una etiqueta «Demo» en el
   encabezado y una hoja con el aviso, «Reiniciar ejemplos» y la salida al acceso real.
   Antes era un recuadro flotante que tapaba el contenido. */
(() => {
  const prefix='rutalimpia.demo.';
  window.demoPreferences={
    getItem:k=>sessionStorage.getItem(prefix+'pref.'+k),
    setItem:(k,v)=>sessionStorage.setItem(prefix+'pref.'+k,v),
    removeItem:k=>sessionStorage.removeItem(prefix+'pref.'+k)
  };

  const reset=()=>{
    if (!confirm('¿Restaurar los ejemplos y descartar los cambios de esta demostración?')) return;
    Object.keys(sessionStorage).filter(k=>k.startsWith(prefix)).forEach(k=>sessionStorage.removeItem(k));
    location.reload();
  };
  const row=(tone,icon,title,text)=>`<div class="setting"><span class="si ${tone}"><i data-lucide="${icon}"></i></span><div class="txt"><b>${title}</b><small>${text}</small></div></div>`;
  const sheet=`<aside class="sheet" id="sheet-demo" aria-label="Demostración">
      <div class="m-head"><div><h2>Demostración</h2><p>Datos de ejemplo de Jiquilpan</p></div><button class="icon-btn sm" data-close aria-label="Cerrar"><i data-lucide="x"></i></button></div>
      <div class="m-body">
        ${row('info','database','Datos ficticios','Lo que cambies se guarda solo en esta pestaña del navegador. Al cerrarla, se pierde.')}
        ${row('warn','shield-alert','Usa solo datos de prueba','No escribas nombres, teléfonos ni direcciones reales.')}
        ${row('muted','satellite-dish','GPS e IA en vivo apagados','Los camiones y la IA de rutas funcionan solo en el panel real.')}
      </div>
      <div class="m-foot"><button class="btn block" type="button" id="demo-reset"><i data-lucide="rotate-ccw"></i>Reiniciar ejemplos</button><a class="btn primary block" href="../acceso.html"><i data-lucide="log-in"></i>Ir al acceso municipal</a></div>
    </aside>`;

  /* El armazón nuevo (v2-shell.js) se monta después de revisar la sesión; se espera a que exista. */
  function mount() {
    const foot=document.querySelector('.rail-foot'), more=document.querySelector('#sheet-more .feed');
    if (!foot || !more || document.getElementById('sheet-demo')) return !!document.getElementById('sheet-demo');
    foot.insertAdjacentHTML('afterbegin','<a href="#" data-open="sheet-demo" title="Demostración"><i data-lucide="flask-conical"></i><span class="lbl">Demostración</span></a>');
    more.insertAdjacentHTML('afterbegin','<a href="#" data-open="sheet-demo" class="more-link"><span class="si warn"><i data-lucide="flask-conical"></i></span>Demostración</a>');
    document.querySelector('.header .spacer')?.insertAdjacentHTML('afterend','<button class="chip warn demo-chip" type="button" data-open="sheet-demo" title="Estás en la demostración: ver detalles"><i data-lucide="flask-conical"></i><span>Demo</span></button>');
    document.body.insertAdjacentHTML('beforeend',sheet);
    document.getElementById('demo-reset').onclick=reset;
    window.lucide?.createIcons({ attrs: { 'aria-hidden': 'true' } });
    return true;
  }

  /* Páginas sin el armazón nuevo (catalogo.html): una franja fija arriba, no flotante. */
  function banner() {
    const bar=document.createElement('div');
    bar.className='demo-strip';
    bar.innerHTML='<b>Demostración</b> · datos de ejemplo, se guardan solo en esta pestaña. <a href="page-10.html">Ir al panel de demostración</a> <button type="button">Reiniciar ejemplos</button>';
    bar.querySelector('button').onclick=reset;
    document.body.prepend(bar);
  }

  document.addEventListener('DOMContentLoaded',()=>{
    const style=document.createElement('style');
    style.textContent=`.demo-chip{border:0;cursor:pointer;font:inherit;font-size:12px;font-weight:600}
      .demo-chip:hover{filter:brightness(.96)}
      @media (max-width:768px){.demo-chip{padding:0 7px}.demo-chip span{display:none}}
      .demo-strip{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;padding:8px 16px;background:#FEF3C7;color:#78350F;font:13px/1.5 system-ui,sans-serif;border-bottom:1px solid #FCD34D}
      .demo-strip a{color:inherit;font-weight:600}
      .demo-strip button{font:inherit;padding:2px 10px;border:1px solid #D97706;border-radius:6px;background:#fff;color:inherit;cursor:pointer}`;
    document.head.append(style);
    if (document.body.dataset.shell==='v2') {
      if (!mount()) {
        const watch=new MutationObserver(()=>{ if (mount()) watch.disconnect(); });
        watch.observe(document.body,{ childList:true, subtree:true });
      }
    } else banner();
    for (const key of ['ai-generate-btn','pl-suggest-btn']) {
      const button=document.getElementById(key);
      if (!button) continue;
      button.disabled=true;
      button.textContent='Solo en el panel real. En la demo marca inicio y fin.';
    }
  });
})();
