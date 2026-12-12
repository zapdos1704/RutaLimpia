/* ══════════════════════════════════════════════════════
   v2-charts.js — gráficas del diseño nuevo
   SVG a escala 1:1 (se redibuja al cambiar el ancho), con lectura al pasar el
   mouse y sin librerías. Todo texto que viene de la base se escapa.
══════════════════════════════════════════════════════ */
import { escapeHtml } from './html-text.js?v=cfd3d4d9';

const esc = v => escapeHtml(String(v ?? ''));
const observed = new WeakMap();
const fmt = v => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** Línea con área; el último punto (hoy, en curso) va punteado. data = [[etiqueta, valor], …] */
export function lineChart(el, data, { unit = '', partialLast = true, height = 230, empty = 'Sin datos en este periodo' } = {}) {
  const draw = () => {
    const W = el.clientWidth - 20;
    if (W <= 0) return;
    el.querySelector('svg')?.remove();
    el.querySelector('.empty')?.remove();
    if (!data.length || data.every(d => !d[1])) {
      el.insertAdjacentHTML('afterbegin', `<div class="empty" style="height:${height}px;display:grid;place-items:center;color:var(--ink-3)">${esc(empty)}</div>`);
      return;
    }
    const H = height, m = { l: 44, r: 24, t: 20, b: 30 }, n = data.length;
    const peak = Math.max(...data.map(d => d[1]));
    const step = peak > 50 ? 20 : peak > 10 ? 10 : peak > 3 ? 2 : 1;
    const top = Math.max(step, Math.ceil(peak / step) * step);
    const x = i => m.l + (n === 1 ? (W - m.l - m.r) / 2 : i * (W - m.l - m.r) / (n - 1));
    const y = v => m.t + (1 - v / top) * (H - m.t - m.b);
    const pts = data.map((d, i) => [x(i), y(d[1])]);
    const partial = partialLast && n > 1;
    const solid = partial ? pts.slice(0, n - 1) : pts;
    const path = p => 'M' + p.map(q => q.join(',')).join('L');
    const label = data.map(d => `${d[0]} ${fmt(d[1])}${unit}`).join(', ');
    let s = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(label)}">`;
    for (let k = 0; k <= 3; k++) {
      const v = top * k / 3;
      s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${k ? 'var(--grid)' : 'var(--axis)'}"/><text x="${m.l - 10}" y="${y(v) + 4}" text-anchor="end">${fmt(Math.round(v * 10) / 10)}${esc(unit)}</text>`;
    }
    data.forEach((d, i) => { s += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle"${i === n - 1 ? ' class="lbl"' : ''}>${esc(d[0])}</text>`; });
    if (solid.length > 1) {
      s += `<path d="${path(solid)}L${solid.at(-1)[0]},${y(0)}L${solid[0][0]},${y(0)}Z" style="fill:var(--s1);fill-opacity:.09"/>`;
      s += `<path d="${path(solid)}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    if (partial) s += `<path d="${path(pts.slice(-2))}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-dasharray="4 4"/>`;
    pts.forEach((p, i) => {
      const last = partial && i === n - 1;
      s += `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${last ? 'var(--surface)' : 'var(--s1)'}" stroke="${last ? 'var(--s1)' : 'var(--surface)'}" stroke-width="2"/>`;
    });
    const hi = data.reduce((a, d, i) => (d[1] > data[a][1] ? i : a), 0);
    if (!(partial && hi === n - 1)) s += `<text class="lbl" x="${pts[hi][0]}" y="${pts[hi][1] - 12}" text-anchor="middle">${fmt(data[hi][1])}${esc(unit)}</text>`;
    if (partial) s += `<text class="lbl" x="${pts[n - 1][0] + 2}" y="${Math.min(H - 34, pts[n - 1][1] + 24)}" text-anchor="end">${fmt(data[n - 1][1])}${esc(unit)} · en curso</text>`;
    s += `<line class="xh" y1="${m.t}" y2="${y(0)}" stroke="var(--axis)" opacity="0"/><rect class="hit" x="${m.l - 20}" y="0" width="${W - m.l - m.r + 40}" height="${H}" fill="transparent"/></svg>`;
    el.insertAdjacentHTML('afterbegin', s);
    let tip = el.querySelector('.tip');
    if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; el.append(tip); }
    const hit = el.querySelector('.hit'), xh = el.querySelector('.xh');
    hit.onmousemove = e => {
      const r = el.querySelector('svg').getBoundingClientRect();
      const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left - m.l) / ((W - m.l - m.r) / (n - 1)))));
      xh.setAttribute('x1', pts[i][0]); xh.setAttribute('x2', pts[i][0]); xh.setAttribute('opacity', 1);
      tip.innerHTML = `<b>${esc(data[i][0])}${partial && i === n - 1 ? ' (en curso)' : ''}</b> · ${fmt(data[i][1])}${esc(unit)}`;
      tip.style.left = (pts[i][0] + 10) + 'px'; tip.style.top = pts[i][1] + 'px'; tip.classList.add('on');
    };
    hit.onmouseleave = () => { tip.classList.remove('on'); xh.setAttribute('opacity', 0); };
  };
  draw();
  if (!observed.has(el) && typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => observed.get(el)?.());
    ro.observe(el);
  }
  observed.set(el, draw);
}

/** Barras horizontales apiladas. rows = [[nombre, v1, v2, …]]; series = [{label, color} | {label, pend:true}] */
export function stackedRows(el, rows, series, { total = r => r.slice(1).reduce((a, b) => a + b, 0), unit = '', empty = 'Sin datos en este periodo' } = {}) {
  if (!rows.length) { el.innerHTML = `<p class="muted" style="font-size:13px">${esc(empty)}</p>`; return; }
  el.innerHTML = rows.map(r => `<div class="hrow"><span class="name" title="${esc(r[0])}">${esc(r[0])}</span><div class="hbar">${series.map((s, k) => (r[k + 1]
    ? `<span class="${s.pend ? 'pend' : ''}" style="flex:${r[k + 1]};${s.pend ? '' : 'background:' + s.color}" data-tip="${esc(r[0])}: ${r[k + 1]} ${esc(s.label.toLowerCase())}">${r[k + 1]}</span>`
    : '')).join('')}</div><span class="tot">${esc(total(r))}${esc(unit)}</span></div>`).join('') + '<div class="tip"></div>';
  const tip = el.querySelector('.tip');
  el.style.position = 'relative';
  el.querySelectorAll('[data-tip]').forEach(sp => {
    sp.onmouseenter = () => {
      const r = sp.getBoundingClientRect(), b = el.getBoundingClientRect();
      tip.textContent = sp.dataset.tip;
      tip.style.left = (r.left - b.left + r.width / 2) + 'px'; tip.style.top = (r.top - b.top) + 'px'; tip.classList.add('on');
    };
    sp.onmouseleave = () => tip.classList.remove('on');
  });
}

export const legend = series => `<div class="legend">${series.map(s => `<span><i style="background:${s.pend ? 'var(--track);outline:1px solid var(--line-2)' : s.color}"></i>${esc(s.label)}</span>`).join('')}</div>`;

/** Mapa de calor de 7 días (lunes a domingo) con un solo tono. */
export function heat(el, rows, labels) {
  const max = Math.max(1, ...rows.flat());
  el.innerHTML = `<div style="display:grid;grid-template-columns:90px repeat(7,1fr);gap:4px;align-items:center;font-size:12px;color:var(--ink-3)">
    <span></span>${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<span style="text-align:center">${d}</span>`).join('')}
    ${rows.map((r, i) => `<span>${esc(labels[i])}</span>${r.map(v => `<span title="${v} rutas" style="height:26px;border-radius:5px;background:color-mix(in srgb,var(--s1) ${Math.round(8 + 92 * v / max)}%,var(--surface))"></span>`).join('')}`).join('')}</div>`;
}
