import { polylineLengthM } from '../src/geo.js';

const point = coordinates => ({ type:'Point', coordinates });
const stamp = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const context = { user_id:'demo', name:'Equipo de demostración', city:'jiquilpan', city_name:'Jiquilpan · Demo' };

export function examples() {
  const now = stamp();
  const today = new Date().toLocaleDateString('sv-SE');
  const routes = ['Centro','Mercado','Comunidades del sur'].map((name,i) => {
    const x = -102.72 + i * .007, y = 19.995 - i * .006;
    const line = [[x,y],[x+.005,y],[x+.005,y+.004],[x+.009,y+.004]];
    const geometry = { type:'LineString', coordinates:line };
    return { id:'r'+i, name, is_active:true, vehicle_id:i ? 'v2':'v1', updated_at:now,
      area_kind:i===2?'rural':'urban', service_kind:i===1?'commercial':'public',
      color:['#60a5fa','#fbbf24','#4ade80'][i], distance_km:polylineLengthM(line)/1000,
      geometry, route_geojson:geometry, start_geojson:point(line[0]), end_geojson:point(line.at(-1)),
      zone_geojson:{type:'Polygon',coordinates:[[[x-.001,y-.001],[x+.01,y-.001],[x+.01,y+.005],[x-.001,y+.005],[x-.001,y-.001]]]} };
  });
  const vehicles = [1,2].map(n => ({ id:'v'+n, economic_number:'DEMO-0'+n, plates:'PRUEBA-'+n,
    type:'compactor', status:'active', capacity_tons:7, year:2022, brand:'Ejemplo', model:'Municipal' }));
  const gps_logs = vehicles.flatMap((v,i) => routes[i].geometry.coordinates.map((xy,j) => ({
    vehicle_id:v.id, location:point(xy), timestamp:new Date(Date.now()-(3-j)*60000).toISOString(), speed_kmh:15
  })));
  return { routes, vehicles, gps_logs, route_events:[], ai_blocked_streets:[], pickup_schedules:[], dump_sites_geo:[],
    device_telemetry:gps_logs.filter((_,i)=>i%4===3).map(r=>({...r,battery_pct:90,updated_at:now,last_seen:now})),
    users:[{id:'driver',name:'Conductor de ejemplo',role:'driver'}],
    shifts:[{id:'s1',name:'Día',start_time:'06:00',end_time:'14:00'}],
    vehicle_crew:[{id:'crew',is_active:true,vehicle_id:'v1',user_id:'driver',crew_role:'driver'}],
    collections:[{id:'c1',vehicle_id:'v1',route_id:'r0',shift_id:'s1',driver_id:'driver',scheduled_date:today,
      status:'incomplete',incomplete_reason:'Calle cerrada por obras',created_at:now}],
    campaigns:[{id:'camp',name:'Limpieza del centro',campaign_type:'neighborhood_cleanup',status:'active',
      description:'Campaña de ejemplo',start_date:today,end_date:new Date(Date.now()+604800000).toISOString().slice(0,10),created_at:now}],
    reports:[
      ['4c1a90','basura_acumulada','Bolsas pendientes junto al mercado desde el lunes','pending',19.9893,-102.7095,2],
      ['7be233','camion_no_paso','El camión no pasó por la calle de la escuela','pending',19.9951,-102.7172,5],
      ['a90f12','queja_servicio','Dejaron basura regada en la esquina','pending',19.9968,-102.7148,26],
      ['c3d871','camion_no_paso','No pasó en su horario de la mañana','resolved',19.9835,-102.7035,50],
      ['e55b04','otra','Un contenedor está roto y bloquea la banqueta','resolved',19.9905,-102.7121,74],
      /* De otro municipio: el panel de Jiquilpan nunca debe mostrarla. */
      ['ffff01','basura_acumulada','Queja de otro municipio','pending',20.0575,-102.7226,1,'sahuayo'],
    ].map(([id,category,description,status,lat,lng,hours,city='jiquilpan'])=>({id,category,description,status,lat,lng,municipality_id:city,
      created_at:new Date(Date.now()-hours*3600000).toISOString(),resolved_at:status==='resolved'?now:null})),
    municipal_device_models:[{id:'m1',name:'GPS de ejemplo',connectivity:'4g',suited_area:'both'}],
    municipal_devices:[{device_key:'GPS-DEMO',vehicle_id:'v1',model_id:'m1',active:true}],
    ai_model_candidates:[], waste_stats:[], daily_service_stats:[], service_survey_live:[],
    /* Negocios ficticios para la pestaña «Negocios». */
    user_places:[
      {id:'b1',kind:'negocio',name:'Papelería de ejemplo',legal_name:null,business_type:'Papelería',
        business_address:'Calle de ejemplo 12, Centro',business_lat:19.9952,business_lng:-102.7172,route_id:'r0',created_at:now},
      {id:'b2',kind:'negocio',name:'Taller de ejemplo',legal_name:'Ejemplo SA de CV',business_type:'Refacciones',
        business_address:'Calle de ejemplo 40, Mercado',business_lat:19.9893,business_lng:-102.7105,route_id:'r1',created_at:now},
      {id:'b3',kind:'negocio',name:'Fonda de ejemplo',legal_name:null,business_type:'Restaurante',
        business_address:'Camino de ejemplo s/n',business_lat:20.004,business_lng:-102.705,route_id:null,created_at:now}] };
}

function rows(db, table) {
  const lookup = (name,key) => db[name].find(r=>r.id===key) || null;
  switch (table) {
    case 'municipal_route_plans': case 'routes_geojson': return db.routes;
    case 'municipal_device_monitor': return db.municipal_devices.map(d=>{
      const m=lookup('municipal_device_models',d.model_id);
      return {...d,model_name:m?.name,connectivity:m?.connectivity,suited_area:m?.suited_area};
    });
    case 'municipal_route_device_check': return db.routes.map(r=>{
      const device=db.municipal_devices.find(d=>d.active && d.vehicle_id===r.vehicle_id);
      const area=lookup('municipal_device_models',device?.model_id)?.suited_area;
      const ok=area==='both'||area===r.area_kind;
      return {route_id:r.id,estado:ok?'ok':device?'no_corresponde':'sin_dispositivo',
        mensaje:ok?'Modelo compatible con la zona':device?'Revisa la zona del modelo':'Sin dispositivo asignado'};
    });
    case 'collections': case 'vehicle_crew': case 'device_telemetry':
      return db[table].map(r=>({...r,vehicle:lookup('vehicles',r.vehicle_id),route:lookup('routes',r.route_id),
        driver:lookup('users',r.driver_id),user:lookup('users',r.user_id),shift:lookup('shifts',r.shift_id)}));
    default:
      if (!Array.isArray(db[table])) throw Error('Datos no disponibles en la demostración.');
      return db[table];
  }
}

function procedure(db,name,a) {
  const route=db.routes.find(r=>r.id===(a.p_route_id||a.p_id));
  switch(name) {
    case 'panel_admin_context': return context;
    case 'delete_municipal_route':
      if (!route) throw Error('Ruta inexistente.');
      if (db.collections.some(c=>c.route_id===route.id)||db.route_events.some(e=>e.route_id===route.id)) {
        route.is_active=false; route.updated_at=stamp(); return 'archivada';
      }
      db.routes=db.routes.filter(r=>r!==route);
      db.pickup_schedules=db.pickup_schedules.filter(s=>s.route_id!==route.id);
      return 'eliminada';
    case 'save_municipal_route': {
      const p=a.p_plan, extra=a.p_extras||{};
      const row=db.routes.find(r=>r.id===p.id);
      if (p.id && (!row || (p.expected && row.updated_at!==p.expected))) throw Error('Vuelve a abrir la ruta.');
      const saved={id:p.id||id(),name:p.name,description:p.description,vehicle_id:p.vehicle,color:p.color,
        service_kind:a.p_service,area_kind:a.p_area,is_active:true,updated_at:stamp(),route_type:p.legacy_type,
        geometry:p.line,route_geojson:p.line,zone_geojson:p.zone,start_geojson:point(p.start),end_geojson:point(p.end),
        distance_km:polylineLengthM(p.line.coordinates)/1000,planning_mode:p.mode,learning_enabled:extra.learning,
        timeline:extra.timeline,ai_plan:extra.ai_plan,has_steep_terrain:extra.steep,has_narrow_alleys:extra.narrow};
      if (row) Object.assign(row,saved); else db.routes.push(saved);
      return saved.id;
    }
    case 'save_dump_site': case 'save_pickup_schedule': {
      const dump=name==='save_dump_site', list=dump?db.dump_sites_geo:db.pickup_schedules;
      const row={id:a.p_id||id(),is_active:a.p_active,created_at:stamp(),...(dump?
        {name:a.p_name,center_lng:a.p_center_lng,center_lat:a.p_center_lat,radius_m:a.p_radius_m,area:a.p_polygon}:
        {day_of_week:a.p_day,time:a.p_time,waste_type:a.p_waste,route_id:a.p_route_id,zone_label:a.p_zone_label})};
      if (a.p_id) Object.assign(list.find(r=>r.id===a.p_id),row); else list.push(row);
      return row.id;
    }
    case 'delete_dump_site': case 'delete_pickup_schedule': {
      const key=name==='delete_dump_site'?'dump_sites_geo':'pickup_schedules';
      db[key]=db[key].filter(r=>r.id!==a.p_id); return true;
    }
    case 'set_route_learning_enabled': case 'set_route_learning':
      route.learning_enabled=a.p_enabled??a.p_learning; return true;
    default: throw Error('Esta operación requiere el servicio municipal y está desactivada en la demostración.');
  }
}

export function createDemoClient(storage) {
  const key='rutalimpia.demo.v2';
  const save=db=>storage.setItem(key,JSON.stringify(db));
  const read=()=>JSON.parse(storage.getItem(key));
  if (!read()) save(examples());
  function run(work,write) {
    try {
      const db=read(), result=work(db);
      if (write) save(db);
      return {error:null,...result};
    } catch(error) { return {data:null,error}; }
  }
  function from(table) {
    const filters=[], order=[];
    let op='read', values, start=0, end=Infinity, single=false;
    function execute(db) {
      const matches=r=>filters.every(f=>f(r));
      let list;
      if (op==='read') list=rows(db,table).filter(matches);
      else if (op==='insert') {
        list=[values].flat().map(row=>({id:id(),created_at:stamp(),updated_at:stamp(),...row}));
        if (table==='municipal_devices' && list.some(d=>db[table].some(x=>x.device_key===d.device_key)))
          throw Error('Ese dispositivo ya existe.');
        db[table].push(...list);
      } else {
        list=db[table].filter(matches);
        if (op==='update') for (const row of list) {
          Object.assign(row,values,{updated_at:stamp()});
          if (values.zone_geometry) row.zone_geojson=values.zone_geometry;
        }
        else {
          if (table==='municipal_device_models' && list.some(m=>db.municipal_devices.some(d=>d.model_id===m.id)))
            throw Error('El modelo tiene dispositivos asignados.');
          if (table==='vehicles') for (const row of list) {
            for (const t of ['collections','gps_logs','device_telemetry','vehicle_crew']) db[t]=db[t].filter(r=>r.vehicle_id!==row.id);
            for (const r of [...db.routes,...db.municipal_devices]) if (r.vehicle_id===row.id) r.vehicle_id=null;
          }
          db[table]=db[table].filter(r=>!matches(r));
        }
      }
      for (const [k,dir] of order.reverse()) list.sort((a,b)=>dir*String(a[k]).localeCompare(String(b[k])));
      const page=list.slice(start,end);
      return {data:single?page[0]??null:page,count:list.length};
    }
    return {
      select(){return this}, eq(k,v){filters.push(r=>r[k]===v);return this},
      gte(k,v){filters.push(r=>r[k]>=v);return this}, lte(k,v){filters.push(r=>r[k]<=v);return this},
      not(k,_,v){filters.push(r=>r[k]!=v);return this},
      order(k,o){order.push([k,o?.ascending===false?-1:1]);return this},
      range(a,b){start=a;end=b+1;return this},limit(n){end=n;return this},
      maybeSingle(){single=true;return this},single(){single=true;return this},
      insert(v){op='insert';values=v;return this},update(v){op='update';values=v;return this},delete(){op='delete';return this},
      then(ok,fail){return Promise.resolve(run(execute,op!=='read')).then(ok,fail)}
    };
  }
  return {isDemo:true, from, rpc:async(name,args={})=>run(db=>({data:procedure(db,name,args)}),name!=='panel_admin_context'),
    auth:{getSession:async()=>({data:{session:{user:{id:context.user_id,email:'demo@example.invalid'}}}}),signOut:async()=>({})},
    channel:()=>({on(){return this},subscribe(){return this},unsubscribe(){}}),removeChannel(){}};
}
export const sb = typeof window==='undefined' ? null : createDemoClient(window.sessionStorage);
