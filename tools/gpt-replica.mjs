#!/usr/bin/env node
/* ══════════════════════════════════════════════════════
   tools/gpt-replica.mjs
   Pasa un encargo de diseño a ChatGPT (Codex CLI con la sesión de ChatGPT de esta
   computadora) para que lo replique en una copia aparte del proyecto.

   Claude escribe el encargo (qué pantalla, qué tokens, qué componentes, qué archivo) y
   Codex solo hace el trabajo de maquetar. Nada toca la rama original: Codex trabaja en un
   worktree nuevo (rama gpt/<nombre>) y al final se muestra qué cambió para revisarlo.

   Uso:
     node tools/gpt-replica.mjs --encargo ruta/al/encargo.md --nombre quejas-tabla [--base rediseno-panel] [--modelo X] [--prueba]

   --prueba   muestra el worktree, el comando y el encargo completo sin llamar a ChatGPT.
   Requisitos: la app Codex de OpenAI instalada y con sesión (codex login status → «Logged in using ChatGPT»).
   Ojo: el encargo y los archivos que Codex lea se envían a OpenAI.
   ══════════════════════════════════════════════════════ */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const flag = name => args.includes(`--${name}`);
const fail = msg => { console.error(`✖ ${msg}`); process.exit(1); };

const encargoPath = opt('encargo');
const nombre = (opt('nombre') || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
if (!encargoPath || !nombre) fail('Falta --encargo <archivo.md> o --nombre <tarea>.');
if (!existsSync(encargoPath)) fail(`No existe el encargo: ${encargoPath}`);

const repo = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const git = (...a) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
const base = opt('base') || git('rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
const branch = `gpt/${nombre}`;
const worktree = resolve(repo, '..', `RutaLimpia-gpt-${nombre}`);

/* codex.exe viene con la app de Codex; su carpeta cambia con cada actualización. */
function findCodex() {
  if (process.env.CODEX_BIN && existsSync(process.env.CODEX_BIN)) return process.env.CODEX_BIN;
  const root = join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin');
  if (existsSync(root)) {
    const found = readdirSync(root).map(d => join(root, d, 'codex.exe')).filter(existsSync)
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    if (found.length) return found[0];
  }
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['codex'], { encoding: 'utf8' });
  return which.status === 0 ? which.stdout.split(/\r?\n/)[0].trim() : null;
}
const codex = findCodex();
if (!codex) fail('No encontré codex.exe. Instala o abre la app Codex de OpenAI e inicia sesión con ChatGPT.');

const REGLAS = `Eres quien maqueta en el panel web de RutaLimpia (HTML + CSS + JS sin framework, módulos ES).
Tu único trabajo es replicar el diseño que se describe abajo, con los parámetros exactos que trae.

Reglas fijas:
- Cambia solo los archivos que el encargo nombra. No cambies lógica de datos, llamadas a db.js, nombres de funciones ni textos que el encargo no pida.
- Usa los tokens y componentes del diseño nuevo: v2-tokens.css (colores, radios, sombras) y v2-components.css (.card, .btn, .chip, .seg, .tabs, .modal, .field…). No inventes colores ni tipografías.
- Claro y oscuro: todo color sale de una variable (var(--surface), var(--ink-1)…), nunca un hex suelto salvo que el encargo lo dé.
- Responsivo: debe verse bien a 1440, 1280, 1024 y 375 px de ancho.
- No instales paquetes (nada de npm install), no hagas commit ni push, no abras ni edites .env, credenciales ni llaves.
- Al terminar ejecuta: npm test  y luego  node tools/preload-modules.mjs && node tools/stamp-version.mjs
- Responde en español con: 1) archivos cambiados, 2) qué hiciste, 3) qué no pudiste hacer o dudas.`;

const prompt = `${REGLAS}\n\n══ ENCARGO ══\n${readFileSync(encargoPath, 'utf8').trim()}\n`;
const outDir = join(tmpdir(), 'rutalimpia-gpt', nombre);
const respuesta = join(outDir, 'respuesta.md');
const eventos = join(outDir, 'eventos.jsonl');
const cmd = [codex, 'exec', '--ephemeral', '-s', 'workspace-write', '-C', worktree, '-o', respuesta, '--json'];
if (opt('modelo')) cmd.push('-m', opt('modelo'));

console.log(`Rama base: ${base}\nRama nueva: ${branch}\nWorktree:   ${worktree}\nCodex:      ${codex}\nSalida:     ${outDir}`);
if (flag('prueba')) { console.log(`\nComando: ${cmd.map(c => (/\s/.test(c) ? `"${c}"` : c)).join(' ')} <encargo por stdin>\n\n${prompt}`); process.exit(0); }

if (existsSync(worktree)) fail(`Ya existe ${worktree}. Usa otro --nombre o borra ese worktree.`);
const add = git('worktree', 'add', '-b', branch, worktree, base);
if (add.status !== 0) fail(`No se pudo crear el worktree:\n${add.stderr}`);
mkdirSync(outDir, { recursive: true });

console.log('\nEnviando el encargo a ChatGPT (Codex)… puede tardar varios minutos.');
const run = spawnSync(cmd[0], cmd.slice(1), { input: prompt, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
writeFileSync(eventos, run.stdout || '');
if (run.status !== 0) { console.error(run.stderr?.slice(-2000)); fail(`Codex terminó con código ${run.status}. Eventos en ${eventos}`); }

const w = (...a) => spawnSync('git', ['-C', worktree, ...a], { encoding: 'utf8' }).stdout.trim();
console.log(`\n══ Respuesta de ChatGPT ══\n${existsSync(respuesta) ? readFileSync(respuesta, 'utf8').trim() : '(sin respuesta)'}`);
console.log(`\n══ Cambios en ${branch} (sin commit) ══\n${w('status', '--short') || '(ninguno)'}\n\n${w('diff', '--stat')}`);
console.log(`\nRevisa con: git -C "${worktree}" diff`);
