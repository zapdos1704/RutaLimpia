<script setup>
/* Quejas del municipio en un solo panel: filtros arriba, lista a un lado y mapa al otro.
   Vue escapa todo lo que se interpola: lo que escribe un vecino nunca se ejecuta como HTML. */
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { getCollections, getReports, getRoutes, resolveReport } from '../db.js';
import { setNavCount } from '../v2-shell.js';
import Icono from '../Icono.vue';
import { CATEGORIES, categoryKey, filterReports, folio, nearestRoute } from './zonas.js';
import { createComplaintMap } from './mapa.js';

const props = defineProps({ city: { type: String, default: '' } });

const reports = ref([]), routes = ref([]), incidents = ref([]);
const loading = ref(true), failed = ref(false), saving = ref(''), photo = ref('');
const selected = ref(''), showMap = ref(false);
const filter = reactive({ status: 'pending', category: 'all', route: 'all', query: '' });
const mapEl = ref(null), listEl = ref(null);
let map = null;

const visible = computed(() => filterReports(reports.value, filter));
const except = key => filterReports(reports.value, { ...filter, [key]: 'all' });
const statuses = computed(() => {
  const list = except('status'), resolved = list.filter(r => r.status === 'resolved').length;
  return [['pending', 'Pendientes', list.length - resolved], ['resolved', 'Resueltas', resolved], ['all', 'Todas', list.length]];
});
const categories = computed(() => {
  const list = except('category');
  return Object.entries(CATEGORIES).map(([id, c]) => ({ id, ...c, n: list.filter(r => categoryKey(r) === id).length }))
    .filter(c => c.n || c.id === filter.category).sort((a, b) => b.n - a.n);
});
const routeOptions = computed(() => {
  const list = except('route');
  const rows = routes.value.map(r => ({ id: r.id, name: r.name, n: list.filter(x => x._route?.id === r.id).length })).sort((a, b) => b.n - a.n);
  return [...rows, { id: 'none', name: 'Fuera de ruta', n: list.filter(x => !x._route).length }].filter(r => r.n || r.id === filter.route);
});
const filtered = computed(() => filter.category !== 'all' || filter.route !== 'all' || filter.query.trim());

const when = value => (value ? new Date(value).toLocaleString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const stateOf = r => (r.status === 'resolved' ? ['good', 'Resuelta'] : r.status === 'in_progress' ? ['info', 'En atención'] : ['warn', 'Pendiente']);
const photoOf = r => (/^https?:\/\//i.test(r.photo_url || '') ? r.photo_url : '');
const clear = () => Object.assign(filter, { category: 'all', route: 'all', query: '' });

async function load() {
  try {
    const [list, routeList, collections] = await Promise.all([getReports({ strict: true }), getRoutes(), getCollections('mensual')]);
    routes.value = routeList;
    incidents.value = collections.filter(c => c.status === 'incomplete' || c.status === 'cancelled');
    reports.value = list.map(r => { const { route, distance } = nearestRoute(r, routeList); return { ...r, _route: route, _distance: distance }; });
    setNavCount('quejas', reports.value.filter(r => r.status !== 'resolved').length);
    failed.value = false;
  } catch (err) { console.error('[quejas]', err); failed.value = true; }
  finally { loading.value = false; window.hidePageLoader?.(); }
}

async function select(id, { scroll = false, fly = true } = {}) {
  selected.value = selected.value === id && !scroll ? '' : id;
  const report = reports.value.find(r => String(r.id) === selected.value);
  if (report && fly) map?.focus(report);
  if (!scroll) return;
  showMap.value = false;
  await nextTick();
  listEl.value?.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function seeOnMap(report) { showMap.value = true; nextTick(() => map?.focus(report)); }

async function resolve(report) {
  saving.value = report.id;
  try { await resolveReport(report.id); window.showToast('Queja marcada como resuelta', 'success'); await load(); }
  catch (err) { console.error('[resolveReport]', err); window.showToast(err.message || 'No se pudo guardar', 'error'); }
  finally { saving.value = ''; }
}

/* ?queja=ID (lo usa el buscador general): abre esa queja. */
function openFromUrl() {
  const id = new URLSearchParams(location.search).get('queja');
  if (!id) return;
  const report = reports.value.find(r => String(r.id) === id);
  if (!report) { window.showToast('Esa queja ya no está en la lista', 'warn'); return; }
  filter.status = report.status === 'resolved' ? 'resolved' : 'pending';
  select(id, { scroll: true });
}

const paint = () => map?.update({ reports: visible.value, routes: routes.value, incidents: incidents.value, selected: selected.value });
watch([visible, routes, selected], paint);
onMounted(async () => {
  map = createComplaintMap(mapEl.value, {
    onReport: id => select(id, { scroll: true, fly: false }),
    onRoute: id => { filter.route = filter.route === id ? 'all' : id; },
  });
  await load();
  openFromUrl();
  setInterval(load, 30_000);
});
</script>

<template>
  <section class="card qj" :class="{ 'on-map': showMap }" aria-label="Quejas ciudadanas">
    <header class="qj-top">
      <div class="seg" role="group" aria-label="Estado">
        <button v-for="[id, label, n] in statuses" :key="id" type="button" data-keep :class="{ on: filter.status === id }" :aria-pressed="filter.status === id" @click="filter.status = id">{{ label }} <b>{{ n }}</b></button>
      </div>
      <label class="search"><Icono name="search" /><input v-model="filter.query" type="search" placeholder="Folio, calle o motivo" aria-label="Buscar queja"></label>
      <select v-model="filter.route" class="select" aria-label="Ruta">
        <option value="all">Todas las rutas</option>
        <option v-for="r in routeOptions" :key="r.id" :value="r.id">{{ r.name }} ({{ r.n }})</option>
      </select>
      <span v-if="props.city" class="chip info qj-city" title="Solo ves las quejas de tu municipio"><Icono name="map-pin" />{{ props.city }}</span>
      <div class="qj-cats" role="group" aria-label="Motivo">
        <button v-for="c in categories" :key="c.id" type="button" class="fchip" :class="{ on: filter.category === c.id }" :aria-pressed="filter.category === c.id" @click="filter.category = filter.category === c.id ? 'all' : c.id"><i class="dot" :style="{ background: c.color }"></i>{{ c.label }} <b>{{ c.n }}</b></button>
        <button v-if="filtered" type="button" class="link-btn" @click="clear">Quitar filtros</button>
      </div>
    </header>

    <div class="qj-body">
      <div ref="listEl" class="qj-list" aria-live="polite">
        <template v-if="loading"><div v-for="n in 5" :key="n" class="qj-ghost"></div></template>
        <div v-else-if="failed && !reports.length" class="empty"><Icono name="wifi-off" />No se pudieron cargar las quejas.<button class="btn sm" type="button" @click="load">Reintentar</button></div>
        <div v-else-if="!visible.length" class="empty"><Icono name="circle-check" />{{ filtered ? 'Ninguna queja coincide con estos filtros.' : filter.status === 'pending' ? 'No hay quejas pendientes.' : 'Todavía no hay quejas.' }}<button v-if="filtered" class="btn sm" type="button" @click="clear">Quitar filtros</button></div>
        <TransitionGroup v-else name="qj" tag="ul">
          <li v-for="r in visible" :key="r.id" :data-id="r.id" :class="{ on: selected === String(r.id) }">
            <button type="button" class="qj-row" :aria-expanded="selected === String(r.id)" @click="select(String(r.id))">
              <span class="qj-ico" :style="{ '--c': CATEGORIES[categoryKey(r)].color }"><Icono :name="CATEGORIES[categoryKey(r)].icon" /></span>
              <span class="qj-txt"><b>{{ CATEGORIES[categoryKey(r)].label }}</b><span>{{ r.description || 'Sin descripción' }}</span><small>{{ r._route?.name || 'Fuera de ruta' }} · {{ when(r.created_at) }}</small></span>
              <span class="chip" :class="stateOf(r)[0]">{{ stateOf(r)[1] }}</span>
            </button>
            <div v-if="selected === String(r.id)" class="qj-more">
              <button v-if="photoOf(r)" type="button" class="qj-photo" @click="photo = photoOf(r)"><img :src="photoOf(r)" alt="Foto que envió el vecino" loading="lazy"></button>
              <p class="muted">Folio {{ folio(r) }}<template v-if="r._route"> · a {{ Math.round(r._distance) }} m de la ruta</template><template v-if="r.resolved_at"> · Resuelta el {{ when(r.resolved_at) }}</template></p>
              <div class="qj-acts">
                <button v-if="r.status !== 'resolved'" class="btn primary" type="button" :disabled="saving === r.id" @click="resolve(r)"><Icono name="check" />{{ saving === r.id ? 'Guardando…' : 'Marcar resuelta' }}</button>
                <button v-if="r.lat != null" class="btn qj-see" type="button" @click="seeOnMap(r)"><Icono name="map-pin" />Ver en el mapa</button>
              </div>
            </div>
          </li>
        </TransitionGroup>
      </div>
      <div class="qj-map"><div ref="mapEl" class="qj-canvas" aria-label="Mapa de quejas"></div><p class="qj-hint">Toca una zona para ver solo esa ruta</p></div>
    </div>
    <button class="btn primary qj-swap" type="button" @click="showMap = !showMap"><Icono :name="showMap ? 'list' : 'map'" />{{ showMap ? 'Lista' : 'Mapa' }}</button>

    <div v-if="photo" class="qj-full" role="dialog" aria-label="Foto" @click="photo = ''"><img :src="photo" alt="Foto que envió el vecino"><button class="icon-btn" type="button" aria-label="Cerrar foto"><Icono name="x" /></button></div>
  </section>
</template>
