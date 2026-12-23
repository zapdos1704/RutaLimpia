import test from 'node:test';
import assert from 'node:assert/strict';

/* La IA y el OSRM se piden al servidor de RutaLimpia; el puente de Cloudflare ya no existe. */
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

const { readFile } = await import('node:fs/promises');
const src = async f => readFile(new URL(`../panel/src/${f}`, import.meta.url), 'utf8');

test('la IA y el OSRM apuntan al servidor de RutaLimpia', async () => {
  assert.match(await src('ai-routing.js'), /DEFAULT_AI_ENDPOINT = 'https:\/\/api\.rutalimpia\.online\/api\/v1\/ai\/route'/);
  assert.match(await src('trail.js'), /DEFAULT_OSRM = 'https:\/\/api\.rutalimpia\.online\/api\/v1\/ai\/osrm'/);
  for (const f of ['ai-routing.js', 'trail.js', 'pages/page-1.js', 'route-planning.js']) {
    assert.doesNotMatch((await src(f)).replace(/RETIRED_BRIDGE.*|isRetiredBridge.*/g, ''), /workers\.dev\/(ai|osrm)/, f);
  }
});

test('una dirección del puente guardada en el navegador se ignora', async () => {
  const code = await src('ai-routing.js');
  const re = new RegExp(code.match(/isRetiredBridge = v => \/(.+)\/i\.test/)[1], 'i');
  assert.ok(re.test('https://rutalimpia-ai-proxy.edgarcharmandercr04.workers.dev/ai/route'));
  assert.ok(!re.test('https://api.rutalimpia.online/api/v1/ai/route'));
});

test('la salud de la IA se pide en /api/v1/ai/health del servidor', async () => {
  const code = await src('ai-routing.js');
  const body = code.match(/export function aiHealthUrl\(endpoint\) \{([\s\S]*?)\n\}/)[1];
  const aiHealthUrl = new Function('endpoint', body);
  assert.equal(aiHealthUrl('https://api.rutalimpia.online/api/v1/ai/route'), 'https://api.rutalimpia.online/api/v1/ai/health');
  assert.equal(aiHealthUrl('https://ia.example.test/ai/route'), 'https://ia.example.test/health');
});
