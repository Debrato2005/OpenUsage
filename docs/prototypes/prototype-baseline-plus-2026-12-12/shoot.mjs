import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// Screenshots at 1538x938. Run: node shoot.mjs [name ...]. Readings are paused so frames repeat.
import { chromium } from 'playwright';
const D = dirname(fileURLToPath(import.meta.url)), BASE = pathToFileURL(join(D, 'index.html')).href, W = 1538, H = 938;
const wait = (p, ms) => p.waitForTimeout(ms);
const goto = async (p, page) => { await p.goto(`${BASE}?paused`); await wait(p, 1500); if (page) { await p.click(`nav [data-page="${page}"]`); await wait(p, 1500); } };
const SHOTS = {
  'overview-total': async p => { await goto(p); await wait(p, 1500); },
  'accounts': async p => { await goto(p, 'accounts'); },
  'rank': async p => { await goto(p, 'rank'); },
  'overview-left': async p => { await goto(p); await p.click('.scenes button[data-k="left"]'); await wait(p, 2600); },
  'overview-left-detail': async p => { await goto(p); await p.click('.scenes button[data-k="left"]'); await wait(p, 2200); await p.focus('.labels .gh'); await p.keyboard.press('Enter'); await wait(p, 1000); await p.mouse.move(1400, 700); },
  'overview-days-ring': async p => { await goto(p); await p.click('.scenes button[data-k="days"]'); await wait(p, 900); await p.click('#dsub button[data-k="ring"]'); await wait(p, 2600); await p.mouse.move(1000, 600); },
  'overview-replay': async p => { await goto(p); await p.click('.scenes button[data-k="days"]'); await wait(p, 1500); await p.click('.time .rp'); await wait(p, 2600); await p.mouse.move(700, 120); },
  'overview-records': async p => { await goto(p); await p.click('#period button[data-k="365"]'); await wait(p, 2200); const t = p.locator('.rk').nth(2); await t.hover(); await wait(p, 400); },
  'accounts-plan': async p => { await goto(p, 'accounts'); await p.click('.arow[data-acc="work"]'); await wait(p, 600); await p.click('#amode [data-v="plan"]'); await wait(p, 500); const b = await (await p.$('.plan svg')).boundingBox(); await p.mouse.move(b.x + 90, b.y + 40); await p.mouse.down(); await p.mouse.move(b.x + 250, b.y + 40, { steps: 10 }); await p.mouse.up(); await p.mouse.move(700, 800); await wait(p, 500); },
  'accounts-coverage': async p => { await goto(p, 'accounts'); await p.click('.arow[data-acc="work"]'); await wait(p, 600); await p.click('#amode [data-v="plan"]'); await p.fill('input[data-res="0"]', '40'); await p.fill('input[data-res="1"]', '20'); await p.click('#amode [data-v="cov"]'); await p.mouse.move(700, 800); await wait(p, 500); },
  'accounts-coverage-hidden': async p => { await goto(p, 'accounts'); await p.click('.arow[data-acc="work"]'); await wait(p, 600); await p.click('#amode [data-v="plan"]'); await p.fill('input[data-res="0"]', '40'); await p.fill('input[data-res="1"]', '20'); await p.click('#amode [data-v="cov"]'); await p.click('.cov svg .nm >> nth=0'); await p.mouse.move(700, 800); await wait(p, 500); },
  'accounts-review': async p => { await goto(p, 'accounts'); await p.click('.arow[data-acc="work"]'); await wait(p, 600); await p.click('#amode [data-v="plan"]'); await p.fill('input[data-res="0"]', '40'); await p.fill('input[data-res="1"]', '20'); await p.click('#amode [data-v="time"]'); await p.click('.facts .fc >> nth=1'); await p.mouse.move(700, 800); await wait(p, 500); },
  'rank-friends': async p => { await goto(p, 'rank'); await p.click('#raud [data-v="friends"]'); await wait(p, 1300); await p.mouse.move(700, 800); },
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS);
const b = await chromium.launch(); let bad = 0;
for (const n of names) { const p = await b.newPage({ viewport: { width: W, height: H } }); p.on('pageerror', e => { bad++; console.log('ERR', n, e.message); }); p.on('console', m => { if (m.type() === 'error') { bad++; console.log('CONSOLE', n, m.text()); } });
  await SHOTS[n](p); const over = await p.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]); if (over[0] > 0 || over[1] > 0) console.log('SCROLL', n, over);
  await p.screenshot({ path: `${join(D, 'shots')}/${n}.png` }); await p.close(); }
await b.close(); console.log(bad ? `${bad} errors` : 'no console errors');
