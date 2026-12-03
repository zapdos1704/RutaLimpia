import { mountMunicipalCatalog } from './municipal-catalog.js';
import * as db from './db.js';

const data={
  ...db,
  async updateRouteInfo(id,fields,expected) {
    if (id) return db.updateRouteInfo(id,fields,expected);
    const {error}=await db.sb.from('routes').insert({...fields,is_active:true});
    if (error) throw error;
  }
};
const trucks=await db.getVehicles();
const catalog=mountMunicipalCatalog({
  actions:document.querySelector('#actions'), profile:await db.getCurrentUserProfile(),
  vehicles:()=>trucks, data, preview:true
});
document.querySelector('#mc-modal .modal-header').after(document.querySelector('#notice').content);
window.showToast=message=>{document.querySelector('[role=status]').textContent=message};
catalog.open();
