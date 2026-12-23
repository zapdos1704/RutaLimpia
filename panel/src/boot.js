/* Lo primero que carga cada página del panel: tipografías, estilos comunes, íconos y armazón. */
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/space-grotesk/wght.css';
import './css/v2-tokens.css';
import './css/v2-components.css';
import './css/shell.css';
import { createIcons } from 'lucide';
import { icons } from 'virtual:panel-icons';
import './shared.js';
import { mountShell } from './v2-shell.js';

window.lucide = { createIcons: options => createIcons({ icons, ...options }) };
mountShell();
if (__DEMO__) import('../demo/nav.js');
