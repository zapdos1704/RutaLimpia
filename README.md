# RutaLimpia: panel municipal y sitio web

RutaLimpia avisa a los vecinos de Sahuayo, Michoacán, cuándo pasa el camión de la basura y le muestra al municipio su flota en vivo. Este repositorio contiene el panel que usa el municipio y el sitio público.

[Ver el sitio](https://www.rutalimpia.online) · [Probar el panel con datos de ejemplo](https://www.rutalimpia.online/demo/page-4.html)

## Cómo funciona el sistema

1. Un dispositivo con ESP32, GPS y red celular envía la ubicación del camión por MQTT.
2. El servidor (NestJS) la recibe y la guarda en Supabase.
3. El municipio la ve en este panel, y los vecinos reciben el aviso en la app.

El servidor y los programas del dispositivo están en [Shooukoo/rutalimpia](https://github.com/Shooukoo/rutalimpia).

## Qué incluye el panel

| Sección | Para qué sirve | Archivo |
| --- | --- | --- |
| Resumen | Indicadores y gráficas de la operación | `page-4.html` |
| Mapa en vivo | Ubicación, estado y recorridos de los camiones | `page-1.html` |
| Rutas y horarios | Rutas, días de recolección, tiraderos y negocios | `page-10.html` |
| Camiones | Flota, rastreadores y rutas asignadas | `page-9.html` |
| Campañas | Campañas especiales con horario, lugar y alcance | `page-5.html` |
| Incidencias | Pausas, bloqueos y averías reportadas por los camiones | `page-6.html` |
| Quejas | Reportes de los vecinos | `page-8.html` |

El panel está en `panel/`: cada página tiene su código en `panel/src/pages/` y sus estilos en `panel/src/css/`. El inicio de sesión es `panel/acceso.html` y el sitio público está en `landing/`.

## Tecnologías

- **Panel:** Vite y JavaScript, con Vue 3 en Quejas y MapLibre para los mapas
- **Sitio público:** Vue 3, TypeScript, Vite, Tailwind y GSAP
- **Datos e inicio de sesión:** Supabase (PostgreSQL y PostGIS)
- **Calles:** OpenStreetMap y OSRM
- **Publicación:** Vercel y Docker

## Ejecutarlo en tu computadora

Necesitas Node 22.

```sh
npm install
npm run build
npm run preview:panel
```

Abre `http://127.0.0.1:3000/demo/page-4.html` para ver el panel con datos ficticios.

Para trabajar con recarga automática:

- `npm run dev:demo`: panel con datos ficticios, en `http://127.0.0.1:4181/page-4.html`
- `npm run dev:panel`: panel real, en `http://127.0.0.1:3000/page-4.html` (necesita Supabase local)
- `npm run dev`: sitio público

## Pruebas

```sh
npm test
```

Son 129 pruebas. Cubren, entre otras cosas, las rutas, los horarios, la carga de los camiones y la privacidad de las fotos de los reportes.

## Más documentación

- [Demostración, acceso municipal y migraciones](PANEL-MUNICIPAL.md)
- [Contrato del servicio de IA de rutas](AI_RUTAS.md)
- [Detalles del sitio público](docs/LANDING.md)

## Equipo

Proyecto de cinco estudiantes de Sistemas, Administración y Arquitectura del Instituto Tecnológico de Jiquilpan (TecNM).

## Licencia

Proyecto de uso interno municipal. Todos los derechos reservados © 2026 RutaLimpia.
