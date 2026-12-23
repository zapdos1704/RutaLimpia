import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const src = new URL('../panel/src/', import.meta.url);
const js = folder => readdirSync(new URL(folder, src)).filter(n => n.endsWith('.js')).map(n => folder + n);
const code = file => readFileSync(new URL(file, src), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1');

/* «Nueva campaña» usaba mapStyleFor sin importarlo: su mapa no abría y nada lo avisaba. */
test('ninguna página llama a una función de otro módulo sin importarla', () => {
  const exported = new Set(js('').flatMap(f => [...code(f).matchAll(/export (?:async )?(?:function\*?|const|class) (\w+)/g)].map(m => m[1])));
  assert.ok(exported.has('mapStyleFor') && exported.size > 50);
  const globals = new Set(js('').concat(js('pages/')).flatMap(f => [...code(f).matchAll(/window\.(\w+)\s*=/g)].map(m => m[1])).concat('showToast', 'hidePageLoader', 'initShared'));
  for (const file of js('pages/')) {
    const text = code(file);
    const imported = [...text.matchAll(/import\s*\{([\s\S]*?)\}\s*from/g)].map(m => m[1]).join(',');
    for (const name of exported) {
      if (globals.has(name) || !new RegExp(`(?<![\\w.$'])${name}\\(`).test(text)) continue;
      const known = new RegExp(`\\b${name}\\b`).test(imported) || new RegExp(`(?:function\\*?|const|let|class)\\s+${name}\\b|\\{[^{}]*\\b${name}\\b[^{}]*\\}\\s*=`).test(text);
      assert.ok(known, `${file} usa ${name} sin importarlo`);
    }
  }
});
