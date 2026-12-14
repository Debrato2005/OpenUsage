import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// Screenshots at 1538x938. Run: node shoot.mjs [name ...]. Readings are paused so frames repeat.
import { chromium } from 'playwright';
const D = dirname(fileURLToPath(import.meta.url)), BASE = pathToFileURL(join(D, 'index.html')).href, W = 1538, H = 938;
const wait = (p, ms) => p.waitForTimeout(ms);
const goto = async (p, page) => { await p.goto(`${BASE}?paused`); await wait(p, 1500); if (page) { await p.click(`nav [data-page="${page}"]`); await wait(p, 1500); } };
const pic = async (p, k, ms = 2200) => { await goto(p); await p.click(`.scenes button[data-k="${{ total: 'total', parts: 'total', map: 'total', days: 'time', year: 'time', ring: 'time', clock: 'rhythm', week: 'rhythm', sessions: 'rhythm', left: 'left' }[k]}"]`); await wait(p, 600); if (k !== 'left') await p.click(`.pips [data-pic="${k}"]`); await wait(p, ms); await p.mouse.move(W - 60, H - 70); };
const SHOTS = {
  'total': async p => { await goto(p); await wait(p, 1500); },
  'parts': p => pic(p, 'parts'), 'map': p => pic(p, 'map'), 'days': p => pic(p, 'days'), 'year': p => pic(p, 'year'), 'ring': p => pic(p, 'ring'),
  'clock': p => pic(p, 'clock'), 'week': p => pic(p, 'week'), 'sessions': p => pic(p, 'sessions'),
  'left': p => pic(p, 'left', 2800),
  'accounts-plan': async p => { await goto(p, 'accounts'); await p.click('.arow[data-acc="work"]'); await wait(p, 600); await p.click('#amode [data-v="plan"]'); await wait(p, 500); const b = await (await p.$('.plan svg')).boundingBox(); await p.mouse.move(b.x + 90, b.y + 40); await p.mouse.down(); await p.mouse.move(b.x + 250, b.y + 40, { steps: 10 }); await p.mouse.up(); await p.mouse.move(700, 800); await wait(p, 500); },
  'accounts-coverage': async p => { await goto(p, 'accounts'); await p.click('.arow[data-acc="work"]'); await wait(p, 600); await p.click('#amode [data-v="plan"]'); await p.fill('input[data-res="0"]', '40'); await p.fill('input[data-res="1"]', '20'); await p.click('#amode [data-v="cov"]'); await p.mouse.move(700, 800); await wait(p, 700); },
  'accounts-review': async p => { await goto(p, 'accounts'); await p.click('.arow[data-acc="work"]'); await wait(p, 600); await p.click('#amode [data-v="plan"]'); await p.fill('input[data-res="0"]', '40'); await p.fill('input[data-res="1"]', '20'); await p.click('#amode [data-v="time"]'); await p.click('.facts .fc >> nth=1'); await p.mouse.move(700, 800); await wait(p, 700); },
  'rank': async p => { await goto(p, 'rank'); },
  'rank-friends': async p => { await goto(p, 'rank'); await p.click('#raud [data-v="friends"]'); await wait(p, 1300); await p.mouse.move(700, 800); },
  'strip-prediction': async p => { await pic(p, 'left', 2400); const f = await (await p.$('.fut')).boundingBox(); await p.mouse.move(f.x + f.width * .55, f.y + f.height * .6); await wait(p, 700); },
  'race': async p => { await goto(p); const t = await (await p.$('.time')).boundingBox(); await p.click('.scenes button[data-k="time"]'); await wait(p, 500); await p.click('.pips [data-pic="days"]'); await wait(p, 1200); const y = t.y + t.height / 2, x0 = t.x + t.width * .5; await p.mouse.move(x0, y); await p.mouse.down(); await p.mouse.move(x0 + 190, y, { steps: 12 }); await p.mouse.up(); await wait(p, 600); await p.click('.time .rp'); await wait(p, 5200); await p.mouse.move(W - 60, H - 70); },
  'share-dialog': async p => { await pic(p, 'left', 2400); await p.click('.shr'); await wait(p, 800); },
  'share-dialog-2': async p => { await pic(p, 'ring', 2400); await p.click('.shr'); await wait(p, 900); },
  'print-poster': async p => { await pic(p, 'left', 2400); await p.click('.shr'); await wait(p, 600); await p.click('#skind [data-k="predicted"]'); await wait(p, 400); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-share="save"]')]); await dl.saveAs(`${join(D, 'shots')}/print-poster.png`); },
  'share-accounts': async p => { await goto(p, 'accounts'); await p.click('.arow[data-acc="work"]'); await wait(p, 600); await p.click('#amode [data-v="plan"]'); await p.fill('input[data-res="0"]', '40'); await p.fill('input[data-res="1"]', '20'); await p.click('.ains .shr'); await wait(p, 900); },
  'share-rank': async p => { await goto(p, 'rank'); await p.click('#raud [data-v="friends"]'); await wait(p, 900); await p.click('#rank .you .shr'); await wait(p, 900); },
  'left-detail': async p => { await pic(p, 'left', 2400); await p.focus('.labels .gh'); await p.keyboard.press('Enter'); await wait(p, 1000); await p.mouse.move(1000, 800); },
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS);
const b = await chromium.launch(); let bad = 0;
for (const n of names) { const p = await b.newPage({ viewport: { width: W, height: H }, acceptDownloads: true }); p.on('pageerror', e => { bad++; console.log('ERR', n, e.message); }); p.on('console', m => { if (m.type() === 'error') { bad++; console.log('CONSOLE', n, m.text()); } });
  await SHOTS[n](p); const over = await p.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]); if (over[0] > 0 || over[1] > 0) console.log('SCROLL', n, over);
  await n === 'print-poster' || await p.screenshot({ path: `${join(D, 'shots')}/${n}.png` }); await p.close(); }
await b.close(); console.log(bad ? `${bad} errors` : 'no console errors');
