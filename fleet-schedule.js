// Simulación sobre los trazos municipales ya guardados. No modifica las jornadas.
export const SHIFTS = { dia: 6, tarde: 14, noche: 22 };

function positive(value) { return Number.isFinite(value) && value > 0; }

export function simulateFleet({ routes, trucks, start, days, shifts, hours, price, speed, extraKm, extraMinutes, daily }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !Number.isFinite(Date.parse(start + 'T00:00:00Z'))
    || new Date(start + 'T00:00:00Z').toISOString().slice(0,10) !== start) throw Error('Elige una fecha válida.');
  if (!Number.isInteger(days) || days < 1 || days > 31 || !positive(hours) || hours > 8)
    throw Error('Elige entre 1 y 31 días y hasta 8 horas por turno.');
  if ((speed != null && !positive(speed)) || (price != null && !positive(price)) || ![extraKm, extraMinutes].every(x => Number.isFinite(x) && x >= 0))
    throw Error('Revisa la velocidad, el precio y los adicionales de cada recorrido.');
  if (!routes.length || !trucks.length || !shifts.length || shifts.some(s => !Object.hasOwn(SHIFTS,s)))
    throw Error('Selecciona al menos una ruta, un camión y un turno.');
  if (trucks.some(t => t.kmPerL != null && !positive(t.kmPerL))) throw Error('Indica el rendimiento de cada camión seleccionado.');
  const tasks = routes.map(r => {
    const km = Number(r.distance_km);
    const ai = Number(r.ai_minutes);
    const travel = positive(ai) ? ai : positive(speed) ? km / speed * 60 : null;
    const transfer = !extraKm ? 0 : positive(speed) ? extraKm / speed * 60 : null;
    const minutes = travel == null || transfer == null ? null : Math.ceil(travel + transfer + extraMinutes);
    return { route: r, km: km + extraKm, minutes, source: positive(ai) ? 'IA' : 'Velocidad indicada', valid: positive(km) };
  }).sort((a,b) => b.minutes - a.minutes || a.route.name.localeCompare(b.route.name));
  const assignments = [], pending = [];
  const daysWorked = new Map(routes.map(r => [r.id, new Map()]));
  const calendar = Array.from({ length: days }, (_, index) => {
    const date = new Date(Date.parse(start + 'T00:00:00Z') + index * 86400000).toISOString().slice(0,10);
    return { index, date, minutes: 0, slots: shifts.flatMap(shift => trucks.map(truck => ({ truck, shift, used: 0 }))) };
  });

  function place(task, availableDays) {
    const { route, km, minutes, source } = task;
    const history = daysWorked.get(route.id);
    const options = [];
    for (const day of availableDays) {
      for (const slot of day.slots) {
        if (task.valid && minutes != null && slot.used + minutes <= hours * 60) {
          options.push({ day, slot, begin: SHIFTS[slot.shift] * 60 + slot.used,
            lastDay: history.get(slot.truck.id) ?? -1,
            liters: positive(slot.truck.kmPerL) ? km / slot.truck.kmPerL : null });
        }
      }
    }
    options.sort((a,b) => a.day.minutes - b.day.minutes || a.lastDay - b.lastDay || a.begin - b.begin
      || (a.liters ?? Infinity) - (b.liters ?? Infinity) || a.day.index - b.day.index);
    if (!options.length) {
      const reason = !task.valid ? 'Falta un trazo con distancia' : minutes == null ? 'Falta tiempo de IA o velocidad de operación'
        : minutes > hours * 60 ? 'Excede el turno' : 'Sin capacidad en los turnos';
      pending.push({ date: availableDays.at(-1).date, name: route.name, reason });
      return;
    }
    const { day, slot, begin, liters } = options[0];
    assignments.push({ date: day.date, shift: slot.shift, truck: slot.truck.name, route: route.name,
      begin, end: begin + minutes, km, minutes, liters, cost: liters != null && positive(price) ? liters * price : null, source });
    slot.used += minutes;
    day.minutes += minutes;
    history.set(slot.truck.id,day.index);
  }

  if (daily) {
    for (const day of calendar) for (const task of tasks) place(task,[day]);
  } else {
    for (const task of tasks) place(task,calendar);
  }
  assignments.sort((a,b) => a.date.localeCompare(b.date) || a.begin-b.begin || a.truck.localeCompare(b.truck));
  return { assignments, pending };
}
