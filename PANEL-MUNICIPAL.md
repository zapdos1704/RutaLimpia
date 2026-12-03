# Demostración y acceso municipal

La portada y la pantalla de acceso enlazan a `/demo/page-4.html`. El menú de demostración permite pasar a cualquier sección y reiniciar los ejemplos. Los datos ficticios se conservan al recargar en la misma pestaña. No introduzcas información real.

El catálogo rápido permite probar rutas y turnos sin dibujar. Desde el mapa se editan geocercas, dispositivos y modelos. En la demostración el recorrido manual une los extremos en línea recta a una velocidad ilustrativa de 15 km/h. No sirve para conducción. El mapa necesita internet. La demostración no transmite posiciones, entrena modelos ni modifica Supabase.

## Ejecución

Con Node 22 y las dependencias instaladas, usa `npm run preview:panel` y abre `http://127.0.0.1:3000/demo/page-4.html`. Ejecuta `node tools/build-demo.mjs` para regenerar la copia tras editar el panel. La carpeta demo se genera también con `npm run build`. Para publicar sirve el contenido de .site-build. El acceso real en una vista previa local necesita Supabase local.

## Antes de actualizar el panel real

1. Ejecuta sql/verificar_panel.sql en el editor SQL del proyecto de destino. Solo consulta el catálogo de la base. La existencia de objetos no confirma permisos ni versiones.
2. Compara las migraciones aplicadas con las del backend en supabase/migrations. Revisa especialmente 20261122000000_municipios.sql y 20261202010000_panel_admin_rutas.sql. No ejecutes la línea base sobre una base existente. Ensaya las migraciones pendientes sobre una copia y prepara un respaldo.
3. Antes del cambio de versión verifica que el administrador autorizado exista en Auth, public.users con rol admin, public.municipal_members y municipal_private.panel_admins, con el mismo municipio y sin revocación. No traslades cuentas ficticias a producción.
4. Prueba el acceso municipal, la separación entre ciudades y el rechazo de una cuenta ciudadana. Verifica la edición de una ruta de prueba y su geocerca. Si faltan los objetos de IA, revisa la instalación del servicio de entrenamiento antes de habilitar la aprobación de modelos.

El acceso real depende de panel_admin_context. Publicar antes de preparar la base puede impedir el inicio de sesión.

## Actualización de una base anterior al esquema municipal

Ejecuta primero [la revisión previa](sql/antes_de_migrar.sql) en el editor SQL. Devuelve un resumen sin nombres, correos ni coordenadas. Requiere las tablas históricas del proyecto y PostGIS en extensions. Si falla, conserva el mensaje de error y detén la actualización.

- Si faltan requisitos, compara la estructura con la versión de origen antes de continuar.
- Si aparecen cambios ya presentes, verifica sus versiones y evita repetirlos. En particular, user_places puede existir de forma independiente.
- Las rutas activas sin geocerca y con trazo utilizable reciben una zona provisional de 35 metros a cada lado. Revisa los trazos faltantes y las zonas inválidas. Una zona estimada requiere validación municipal.
- Revisa las rutas cuyo servicio no se puede deducir, y los vínculos históricos de las estadísticas. Conserva el historial.
- La migración inicial asigna a Sahuayo el histórico sin autor, los vehículos, el personal existente y otros registros operativos. Identifica excepciones antes de migrar. El administrador de Sahuayo gestiona las rutas sin autor. La pertenencia actual permite un municipio por cuenta.

### Orden para ensayar en una copia restaurada

Las migraciones se mantienen en el repositorio del backend, dentro de supabase/migrations. Aplica únicamente las pendientes y registra las versiones con el proceso de migraciones del proyecto.

1. 20261122000000_municipios.sql incorpora municipios, clasificación de rutas, dispositivos y reglas por ciudad.
2. 20261123000000_ia_modelos.sql incorpora candidatos y revisión de modelos. El entrenamiento requiere además el servicio de IA.
3. 20261202000000_lugares_y_negocios.sql incorpora user_places. El borrado de rutas consulta esta tabla para conservar el historial.
4. 20261202010000_panel_admin_rutas.sql incorpora administradores privados, geocercas estimadas, detección de recorridos y eliminación o archivo.

Coordina el cambio de la base, el backend y el sitio durante la misma ventana de mantenimiento. La tabla privada de administradores empieza vacía. Identifica y verifica las cuentas reales de ambos municipios antes del cambio. Habilita únicamente las autorizadas y comprueba el acceso antes de reabrir el servicio. Si el ensayo falla, corrige la causa y repítelo sobre una copia limpia. Para volver atrás en producción prepara de antemano la restauración del respaldo y las versiones compatibles del sitio y backend.
