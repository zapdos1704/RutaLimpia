(() => {
  const prefix='rutalimpia.demo.';
  window.demoPreferences={
    getItem:k=>sessionStorage.getItem(prefix+'pref.'+k),
    setItem:(k,v)=>sessionStorage.setItem(prefix+'pref.'+k,v),
    removeItem:k=>sessionStorage.removeItem(prefix+'pref.'+k)
  };
  document.addEventListener('DOMContentLoaded',()=>{
    const menu=document.createElement('details');
    menu.style.cssText='position:fixed;bottom:70px;right:12px;z-index:400;background:#143e34;color:white;padding:8px 12px;border-radius:8px;font:14px/1.6 system-ui;max-width:min(290px,86vw);box-shadow:0 2px 10px #0005';
    menu.innerHTML=`<summary style="cursor:pointer">Demo · Menú</summary>
      <p>Datos ficticios de Jiquilpan. Se conservan en esta pestaña. Usa solo datos de prueba. El GPS y la IA en vivo están desactivados.</p>
      <nav aria-label="Demostración"></nav><button type="button">Reiniciar ejemplos</button>`;
    for (const [label,url] of Object.entries({'Resumen':'page-4.html','Rutas y turnos':'catalogo.html','Mapa y geocercas':'page-1.html','Camiones':'page-9.html','Campañas':'page-5.html','Incidencias':'page-6.html','Quejas':'page-8.html','Salir al acceso municipal':'../acceso.html'})) {
      const a=document.createElement('a');
      a.href=url; a.textContent=label; a.style.cssText='display:block;color:white;text-decoration:underline;padding:3px';
      menu.querySelector('nav').append(a);
    }
    menu.style.maxHeight='75vh'; menu.style.overflowY='auto';
    menu.querySelector('button').onclick=()=>{
      if (!confirm('¿Restaurar los ejemplos y descartar los cambios de esta demostración?')) return;
      Object.keys(sessionStorage).filter(k=>k.startsWith(prefix)).forEach(k=>sessionStorage.removeItem(k));
      location.reload();
    };
    document.body.append(menu);
    for (const key of ['ai-generate-btn','pl-suggest-btn']) {
      const button=document.getElementById(key);
      if (!button) continue;
      button.disabled=true;
      button.textContent='Solo en el panel real. En la demo marca inicio y fin.';
    }
  });
})();
