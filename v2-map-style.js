/* Estilo del mapa según el tema del panel.
   Oscuro: el estilo propio de RutaLimpia en MapTiler (el de siempre).
   Claro: «dataviz-light» de MapTiler, con calles grises para que las rutas resalten.
   La llave es la pública del navegador que ya usaba el mapa en vivo. */
const KEY = 'Gunxj5fPn1CLzgDqQOZb';
export const MAP_STYLE = {
  dark: `https://api.maptiler.com/maps/019ce0a5-32b2-7581-b623-7e96b2b2898e/style.json?key=${KEY}`,
  light: `https://api.maptiler.com/maps/dataviz-light/style.json?key=${KEY}`,
};
export const mapStyleFor = theme => MAP_STYLE[theme === 'dark' ? 'dark' : 'light'];

/** Cambia el estilo del mapa cuando cambia el tema, sin perder lo que la página
    dibujó encima: las fuentes GeoJSON (rutas, quejas, camiones…) y sus capas se
    copian al estilo nuevo. Los marcadores HTML no dependen del estilo. */
export function followTheme(map) {
  /* Si el tema cambia antes del primer «load», el cambio espera: cambiar el estilo a medio cargar
     hacía que la página nunca recibiera «load» y el mapa se quedaba sin sus capas. */
  let ready = false, pending = null;
  map?.once?.('load', () => { ready = true; if (pending) { const t = pending; pending = null; setTimeout(() => apply(t), 0); /* después de los «load» de la página */ } });
  document.addEventListener('rl-theme', e => {
    if (!map?.getStyle) return;
    if (!ready) { pending = e.detail; return; }
    apply(e.detail);
  });
  function apply(theme) {
    map.setStyle(mapStyleFor(theme), {
      transformStyle: (prev, next) => {
        if (!prev) return next;
        const own = Object.fromEntries(Object.entries(prev.sources || {}).filter(([, src]) => src.type === 'geojson'));
        const layers = (prev.layers || []).filter(l => l.source && own[l.source]);
        return { ...next, sources: { ...next.sources, ...own }, layers: [...next.layers, ...layers] };
      },
    });
  }
  return map;
}
