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
