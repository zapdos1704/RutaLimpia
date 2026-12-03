-- Paso previo al cambio municipal. Una consulta de lectura, sin datos personales.
-- Ejecutar en el editor SQL del proyecto que se va a actualizar.
with requisitos(nombre) as (values
  ('users'),('vehicles'),('routes'),('routes_geojson'),('vehicle_crew'),
  ('device_telemetry'),('gps_logs'),('collections'),('collection_intents'),
  ('vehicle_load_cycles'),('vehicle_route_state'),('route_events'),
  ('pickup_schedules'),('daily_service_stats'),('reports'),('campaigns'),
  ('shifts'),('dump_sites'),('ai_blocked_streets'),('waste_stats')
), cambios(nombre) as (values
  ('public.municipalities'),('public.municipal_members'),('public.ai_model_candidates'),
  ('public.user_places'),('public.device_route_intervals'),('municipal_private.panel_admins')
), rutas as (
  select count(*) total,
    count(*) filter (where is_active and zone_geometry is null
      and geometry is not null and not extensions.st_isempty(geometry)
      and extensions.st_srid(geometry)=4326 and extensions.st_length(geometry)>0) estimables,
    count(*) filter (where is_active and zone_geometry is null
      and (geometry is null or extensions.st_isempty(geometry)
        or extensions.st_srid(geometry)<>4326 or extensions.st_length(geometry)<=0)) sin_trazo,
    count(*) filter (where zone_geometry is not null and
      (extensions.st_isempty(zone_geometry) or not extensions.st_isvalid(zone_geometry)
       or extensions.st_srid(zone_geometry)<>4326)) zonas_a_revisar,
    count(*) filter (where route_type is null or route_type not in ('commercial','market','residential')) servicio_a_revisar
  from public.routes
)
select jsonb_build_object(
  'requisitos_ausentes', coalesce((select jsonb_agg(nombre order by nombre) from requisitos
    where to_regclass('public.'||nombre) is null),'[]'::jsonb),
  'cambios_ya_presentes', coalesce((select jsonb_agg(nombre order by nombre) from cambios
    where to_regclass(nombre) is not null),'[]'::jsonb),
  'rutas', (select to_jsonb(rutas) from rutas),
  'camiones_existentes', (select count(*) from public.vehicles),
  'personal_existente', (select count(*) from public.users where role in ('admin','driver','collector')),
  'admins_anteriores', (select count(*) from public.users where role='admin'),
  'estadisticas_sin_ruta_vigente', (select count(*) from public.daily_service_stats s
    where s.route_id is not null and not exists(select 1 from public.routes r where r.id=s.route_id)),
  'columna_geocerca_estimada', exists(select 1 from information_schema.columns
    where table_schema='public' and table_name='routes' and column_name='zone_estimated'),
  'columna_etiqueta_domicilio', exists(select 1 from information_schema.columns
    where table_schema='public' and table_name='users' and column_name='home_label')
) as revision_previa;
