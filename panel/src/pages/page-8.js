import '../boot.js';
import '../css/v2-quejas.css';
import { createApp } from 'vue';
import { getCurrentUserProfile, getNotifications, getSession, signOut } from '../db.js';
import Quejas from '../quejas/Quejas.vue';

window.doLogout = async () => { await signOut(); window.location.href = 'acceso.html'; };

const refreshNotifications = () => getNotifications().then(list => window.renderNotifications?.(list)).catch(err => console.error('[notifications]', err));

const session = await getSession();
if (!session) window.location.href = 'acceso.html';
else {
  createApp(Quejas, { city: session.panel.city_name || '' }).mount('#quejas');
  getCurrentUserProfile().then(p => window.renderProfile?.(p));
  refreshNotifications();
  setInterval(refreshNotifications, 30_000);
}
