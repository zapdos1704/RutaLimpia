/* Preferencias de la demostración: viven en esta pestaña y no tocan las del panel real. */
window.demoPreferences = (() => {
  const key = k => 'rutalimpia.demo.pref.' + k;
  return { getItem: k => sessionStorage.getItem(key(k)), setItem: (k, v) => sessionStorage.setItem(key(k), v), removeItem: k => sessionStorage.removeItem(key(k)) };
})();
