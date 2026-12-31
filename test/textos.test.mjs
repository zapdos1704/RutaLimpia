import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const src = new URL('../panel/src/', import.meta.url);
const files = readdirSync(src, { recursive: true }).map(f => String(f).replaceAll('\\', '/'));
const read = f => readFileSync(new URL(f, src), 'utf8');

/* «camión» + «es» daba «camiónes»: el plural pierde el acento, así que va la palabra completa. */
test('ningún plural se forma pegando «es» a una palabra terminada en «ón»', () => {
  for (const f of files.filter(f => /\.(js|vue)$/.test(f))) assert.doesNotMatch(read(f), /ón\$\{[^}]*'es'/, f);
});

/* Un fondo claro con letra blanca no se lee en el tema claro. */
test('los botones sin fondo propio del mapa usan el color de texto del tema', () => {
  const rules = read('css/v2-mapa.css').match(/[^{}]+\{[^{}]*\}/g);
  for (const r of rules.filter(r => /background: ?(transparent|color-mix\(in srgb, var\(--ink-1\))/.test(r))) assert.doesNotMatch(r, /[ ;{]color: ?#fff/, r.trim());
});
