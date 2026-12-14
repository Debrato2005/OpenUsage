import { chromium } from 'playwright';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const D = dirname(fileURLToPath(import.meta.url));
const urlBase = pathToFileURL(join(D, 'index.html')).href;
const scenes = process.argv.slice(2).length ? process.argv.slice(2) : ['total','days','flow','rhythm','left','replay','plan','coverage','print','records','league','weather'];
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 860 } });
p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
for (const s of scenes) { await p.goto(`${urlBase}?scene=${s}`); await p.waitForTimeout(s === 'total' ? 3200 : 2300); await p.screenshot({ path: join(D, 'shots', `${s}.png`) }); }
await b.close();
