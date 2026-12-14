import { chromium } from 'playwright';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const D = dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 860 } });
p.on('pageerror', e => console.log('ERR', e.message));
await p.goto(pathToFileURL(join(D, 'index.html')).href);
for (const t of [300, 1500]) { await p.waitForTimeout(t); await p.screenshot({ path: join(D, 'shots', `fly-${t}.png`) }); }
await p.keyboard.press('ArrowRight'); await p.waitForTimeout(350); await p.screenshot({ path: join(D, 'shots', 'morph.png') });
await b.close();
