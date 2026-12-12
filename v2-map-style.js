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
