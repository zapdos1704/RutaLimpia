-- Ejecutar en el editor SQL de Supabase. Solo comprueba qué componentes existen.
-- No devuelve correos, claves, ubicaciones ni datos de usuarios.
with objetos(tipo, nombre) as (values
  ('tabla','municipal_private.panel_admins'),
  ('tabla','public.municipal_members'),
  ('tabla','public.municipalities'),
  ('tabla','public.municipal_devices'),
  ('tabla','public.municipal_device_models'),
  ('vista','public.municipal_device_monitor'),
  ('vista','public.municipal_route_device_check'),
  ('vista','public.municipal_route_plans'),
  ('vista','public.routes_geojson'),
  ('tabla','public.ai_model_candidates'),
  ('función','panel_admin_context'),
  ('función','save_municipal_route'),
  ('función','delete_municipal_route'),
  ('función','save_pickup_schedule'),
  ('función','save_dump_site'),
  ('función','review_ai_candidate'),
  ('columna de routes','municipality_id'),
  ('columna de routes','author_id'),
  ('columna de routes','zone_geometry'),
  ('columna de routes','service_kind'),
  ('columna de routes','area_kind')
)
select tipo, nombre,
  case tipo
    when 'función' then exists (
      select 1 from pg_catalog.pg_proc p
      where p.pronamespace='public'::regnamespace and p.proname=objetos.nombre and p.prokind='f')
    when 'columna de routes' then exists (
      select 1 from information_schema.columns c
      where c.table_schema='public' and c.table_name='routes' and c.column_name=objetos.nombre)
    else to_regclass(nombre) is not null
  end as existe
from objetos order by tipo,nombre;
