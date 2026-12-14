import { chromium } from 'playwright';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const D = dirname(fileURLToPath(import.meta.url));
const urlBase = pathToFileURL(join(D, 'index.html')).href;
const shots = process.argv.slice(2).length ? process.argv.slice(2) : ['left','total','days','rhythm','print','cover','weather','league'];
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 860 } });
p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
for (const s of shots) { const [ch, q] = s.split('@'); await p.goto(`${urlBase}?still&ch=${ch}${q ? '&' + q : ''}`); await p.waitForTimeout(1600); await p.screenshot({ path: join(D, 'shots', `${s.replace(/[@=&]/g, '-')}.png`) }); }
await b.close();
