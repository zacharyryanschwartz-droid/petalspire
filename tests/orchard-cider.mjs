// Orchard cider + the Fermentation Stand: buy the stand in the Orchard Build menu, press cider at the Orchard Oil Press,
// ferment it into hard cider, collect, sell (Orchard Stand, orders, bulk box), and reload an old save and a cider save.
//   node tests/orchard-cider.mjs

import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;
const T0 = Date.now();
// An OLD save from before cider existed: no ferment fields, no cider items. The Orchard and its stands are built.
const oldSave = {
  v: 3, coins: 5000, wood: 80, jewels: 2, introDone: true, tut: { done: true }, guideDone: true, loc: 'orchard', orchGrid: 4,
  lots: { home: true, orchard: true }, standBuilt: true, rackAvail: true, rackBuilt: true, oshedBuilt: true,
  owned: { press: true, opress: true, fruitstand: true }, unlocked: { press: true, apple: true, crystalapple: true },
  opressBuilt: true, opressPos: { x: 296, z: -2, lot: 'orchard' }, fruitstandBuilt: true, fruitstandPos: { x: 309, z: -2, lot: 'orchard' },
  bags: { home: {}, orchard: { fruit_apple: 12, fruit_crystalapple: 4 } },
  orchard: { 0: { sp: 'apple', at: T0 - 1e7, growMs: 300000, cycleMs: 190000, next: T0 + 1e6 } },
};
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const fails = [];
const ok = (name, pass, detail) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); if (!pass) fails.push(name); };
const errors = [];
async function open(save) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  if (save) await page.addInitScript((raw) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('petalspire.v03', raw); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(save));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 20000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => !document.body.classList.contains('on-title'), null, { timeout: 10000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => { for (const id of ['starter', 'daily-gift', 'gift']) document.getElementById(id)?.classList.add('hidden'); });
  return { ctx, page };
}
const st = (page) => page.evaluate(() => { const S = window.__ps.state; return JSON.parse(JSON.stringify({ coins: S.coins, lvl: S.lvl, wood: S.wood, owned: !!S.owned.ferment, built: !!S.fermentBuilt, pos: S.fermentPos, vis: window.__ps.W.ferment.visible, slots: S.fermentSlots, opress: S.opressSlots, bag: S.bags.orchard, home: S.bags.home, ostand: S.ostand })); });
const saveNow = async (page) => { await page.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await page.waitForTimeout(400); };
const finishSlots = (page, key) => page.evaluate((k) => { for (const t of window.__ps.state[k] || []) if (t) t.start -= t.ms + 1000; }, key);

// ---------- old save loads, Build menu offers the stand ----------
let { ctx, page } = await open(oldSave);
let s = await st(page);
ok('an old save (no cider fields) loads with the Orchard intact', s.bag.fruit_apple === 12 && !s.built, { apples: s.bag.fruit_apple });
const consts = await page.evaluate(async () => { const F = await import('/js/fermentation.js'); return { cider: F.CIDER.recipes.map((r) => [r.id, r.n, r.s, r.sell]), hard: F.FERMENT.recipes.map((r) => [r.id, r.n, r.s, r.sell]), coins: F.FERMENT.coins, wood: F.FERMENT.wood, slots: F.FERMENT.slots }; });
ok('the Fermentation Stand has 2 spots', consts.slots === 2, consts.slots);
await page.evaluate(() => window.__ps.openPanel('build'));
const cardTxt = await page.evaluate(() => { const b = document.querySelector('#panel-body [data-buy="ferment"]'); return b ? b.closest('.build-card').textContent.replace(/\s+/g, ' ').trim() : null; });
ok('the Orchard Build menu offers the Fermentation Stand to buy', !!cardTxt && /Fermentation Stand/.test(cardTxt) && cardTxt.includes(String(consts.coins)), cardTxt);

// ---------- buy & place ----------
const before = await st(page);
// Garden Level rewards pay coins (50 × the new level) and can land while building, so add them back
const levelCoins = (a = 1, b = 1) => { let c = 0; for (let L = (a || 1) + 1; L <= (b || 1); L++) c += Math.round(50 * L * 2);   /* ad multiplier here: 1 + 1 for the Orchard */ return c; };
await page.click('#panel-body [data-buy="ferment"]');
await page.waitForTimeout(900);
const placingInfo = await page.evaluate(() => ({ bar: document.getElementById('buildbar').textContent.replace(/\s+/g, ' ').trim(), hidden: document.getElementById('buildbar').classList.contains('hidden') }));
ok('buying drops into placement on the Orchard', !placingInfo.hidden && /Fermentation Stand/.test(placingInfo.bar), placingInfo.bar);
const spot = await page.evaluate(() => {
  const ps = window.__ps; const spots = ps.tincSpots('ferment').filter((p) => p.ok);
  for (const p of spots) { const v = new ps.THREE.Vector3(p.x, 0.1, p.z); const q = ps.W.project(v); if (q.x > 30 && q.x < 360 && q.y > 120 && q.y < 640) return { ...p, sx: q.x, sy: q.y }; }
  return spots[0] ? { ...spots[0], offscreen: true } : null;
});
if (spot && !spot.offscreen) { await page.mouse.click(spot.sx, spot.sy); }
else if (spot) { await page.evaluate((p) => { const ps = window.__ps; const q = ps.W.project(new ps.THREE.Vector3(p.x, 0.1, p.z)); ps.handleTap(q.x, q.y); }, spot); }
await page.waitForTimeout(3500);
s = await st(page);
ok('placing it builds the stand, charges the coins and Wood, and shows it in the Orchard', s.built && s.owned && before.coins - s.coins + levelCoins(before.lvl, s.lvl) === consts.coins && s.wood === before.wood - consts.wood && (await page.evaluate(() => window.__ps.W.ferment.visible)), { spot, built: s.built, owned: s.owned, vis: s.vis, coins: [before.coins, s.coins], lvl: [before.lvl, s.lvl], wood: [before.wood, s.wood], pos: s.pos });
ok('a new stand starts with 2 empty barrels', Array.isArray(s.slots) && s.slots.length === 2 && s.slots.every((x) => !x), s.slots);
const titles = await page.evaluate(() => { const out = []; window.__ps.W.ferment.traverse((o) => { if (o.userData?.title) out.push(o.visible); }); return out; });
ok('the stand has no visible floating title', titles.length === 1 && titles[0] === false, titles);

// ---------- press cider at the Orchard Oil Press ----------
const pressList = await page.evaluate(() => { window.__ps.openPanel('opress'); return [...document.querySelectorAll('#panel-body .craft-recipe')].map((r) => r.dataset.recipe); });
ok('the Orchard Oil Press lists Apple Cider and Crystal Apple Cider', pressList.includes('applecider') && pressList.includes('crystalcider'), pressList);
const homeList = await page.evaluate(() => window.__ps.craftHTML('press'));
ok('the Home press does not list cider', !/applecider/.test(homeList));
await page.evaluate(() => window.__ps.openPanel('opress'));
await page.click('#panel-body [data-make="opress:applecider"]');
await page.waitForTimeout(200);
s = await st(page);
const appleCider = consts.cider.find((r) => r[0] === 'applecider');
ok('pressing Apple Cider uses the apples from the Orchard Bag', s.bag.fruit_apple === 12 - appleCider[1] && s.opress.some((t) => t && t.rid === 'applecider'), { apples: s.bag.fruit_apple, slots: s.opress });
await page.click('#panel-body [data-make="opress:crystalcider"]').catch(() => {});
await finishSlots(page, 'opressSlots');
await page.evaluate(() => window.__ps.openPanel('opress'));
await page.waitForTimeout(300);
for (let i = 0; i < 3; i++) { const hit = await page.evaluate(() => { const b = document.querySelector('#panel-body [data-makecollect^="opress:"]'); if (b) b.click(); return !!b; }); if (!hit) break; await page.waitForTimeout(150); }
s = await st(page);
ok('collecting gives Apple Cider and Crystal Apple Cider in the Orchard Bag', s.bag.cider_applecider === 1 && s.bag.cider_crystalcider === 1, { cider: s.bag.cider_applecider, crystal: s.bag.cider_crystalcider, crystalFruit: s.bag.fruit_crystalapple });

// ---------- ferment ----------
await page.evaluate(() => window.__ps.openPanel('ferment'));
const fPanel = await page.evaluate(() => ({ title: document.getElementById('panel-title').textContent, rows: [...document.querySelectorAll('#panel-body .craft-recipe')].map((r) => r.dataset.recipe), slots: document.querySelectorAll('#panel-body .tslot').length, text: document.getElementById('panel-body').textContent.replace(/\s+/g, ' ') }));
ok('tapping the stand opens the Fermentation Stand menu with 2 barrels and both recipes', fPanel.title === 'Fermentation Stand' && fPanel.slots === 2 && fPanel.rows.includes('applehard') && fPanel.rows.includes('crystalhard'), fPanel);
await page.click('#panel-body [data-make="ferment:applehard"]');
await page.waitForTimeout(200);
s = await st(page);
ok('fermenting takes 1 Apple Cider and starts a barrel', s.bag.cider_applecider === 0 && s.slots.some((t) => t && t.rid === 'applehard'), { cider: s.bag.cider_applecider, slots: s.slots });
const early = await page.evaluate(() => window.__ps.craftCollect('ferment', window.__ps.state.fermentSlots.findIndex(Boolean)));
ok('hard cider cannot be collected before it is done', early === false);
await saveNow(page);
// reload while fermenting: the barrel keeps its batch
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 20000 });
await page.click('#btn-start'); await page.waitForTimeout(800);
s = await st(page);
ok('reloading mid-ferment keeps the batch in the barrel', s.built && s.slots.some((t) => t && t.rid === 'applehard') && (await page.evaluate(() => window.__ps.W.ferment.visible)), s.slots);
await finishSlots(page, 'fermentSlots');
await page.evaluate(() => window.__ps.openPanel('ferment'));
await page.waitForTimeout(300);
await page.click('#panel-body [data-makecollect^="ferment:"]');
await page.waitForTimeout(200);
s = await st(page);
ok('collecting gives Hard Apple Cider in the Orchard Bag', s.bag.hard_applehard === 1 && s.slots.every((t) => !t), { hard: s.bag.hard_applehard, slots: s.slots });

// ---------- crystal hard cider via hooks, offline-style (finished while closed) ----------
await page.evaluate(() => { window.__ps.craftMake('ferment', 'crystalhard'); });
await finishSlots(page, 'fermentSlots');
await saveNow(page);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 20000 });
await page.click('#btn-start'); await page.waitForTimeout(800);
await page.evaluate(() => window.__ps.openPanel('ferment'));
const readyAfter = await page.$('#panel-body [data-makecollect^="ferment:"]');
ok('a batch that finished while the game was closed is ready after reload', !!readyAfter);
if (readyAfter) await readyAfter.click();
await page.waitForTimeout(200);
s = await st(page);
ok('Hard Crystal Apple Cider is collected', s.bag.hard_crystalhard === 1, s.bag.hard_crystalhard);

// ---------- selling: Orchard Stand, orders, bulk box, bag ----------
await page.evaluate(() => { window.__ps.state.bags.orchard.cider_applecider = 3; window.__ps.openPanel('ostand'); });
const standRows = await page.evaluate(() => [...document.querySelectorAll('#panel-body [data-stock]')].map((b) => b.dataset.stock));
ok('the Orchard Stand lists cider and hard cider to stock', ['cider_applecider', 'hard_applehard', 'hard_crystalhard'].every((id) => standRows.includes(id)), standRows);
await page.click('#panel-body [data-stock="hard_applehard"][data-n="1"]');
await page.waitForTimeout(200);
s = await st(page);
ok('hard cider can be stocked on the Orchard Stand', s.ostand.hard_applehard === 1, s.ostand);
const pool = await page.evaluate(() => window.__ps.orderPool('orchard'));
ok('Orchard orders can ask for cider and hard cider', pool.includes('cider_applecider') && pool.includes('hard_applehard'), pool);
const homePool = await page.evaluate(() => window.__ps.orderPool('home'));
ok('Home orders never ask for cider', !homePool.some((id) => /^(cider_|hard_)/.test(id)), homePool);
await page.evaluate(() => window.__ps.openPanel('bulk', 'orchard'));
const bulkRows = await page.evaluate(() => [...document.querySelectorAll('#panel-body [data-bulk-row]')].map((r) => r.dataset.bulkRow));
ok('the Orchard Bulk Sell Box lists cider', bulkRows.includes('cider_applecider'), bulkRows);
const c0 = (await st(page)).coins;
await page.click('#panel-body [data-bulk="cider_applecider"][data-n="1"]');
await page.waitForTimeout(200);
s = await st(page);
ok('selling cider in the bulk box pays coins and removes it from the Bag', s.coins > c0 && s.bag.cider_applecider === 2, { coins: [c0, s.coins], cider: s.bag.cider_applecider });
await page.evaluate(() => window.__ps.openPanel('bag'));
const bagTxt = await page.evaluate(() => document.getElementById('panel-body').textContent);
ok('the Orchard Bag shows cider and hard cider', /Apple Cider/.test(bagTxt) && /Hard Crystal Apple Cider/.test(bagTxt));

// ---------- reload keeps everything ----------
await saveNow(page);
const saved = await st(page);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 20000 });
await page.click('#btn-start'); await page.waitForTimeout(800);
s = await st(page);
ok('after reload the stand, cider and hard cider are still there', s.built && s.owned && s.bag.cider_applecider === saved.bag.cider_applecider && s.bag.hard_crystalhard === saved.bag.hard_crystalhard && s.ostand.hard_applehard === 1, { built: s.built, cider: s.bag.cider_applecider, hard: s.bag.hard_crystalhard });
await page.evaluate(() => window.__ps.openPanel('build'));
const goneCard = await page.evaluate(() => !!document.querySelector('#panel-body [data-buy="ferment"], #panel-body [data-act="build-ferment"]'));
ok('once built, the stand leaves the Build menu', !goneCard);

// ---------- Home Build menu does not offer it ----------
await page.evaluate(() => { window.__ps.closePanel(); window.__ps.travel('home'); });
await page.waitForTimeout(2500);
await page.evaluate(() => window.__ps.openPanel('build'));
const homeCard = await page.evaluate(() => /Fermentation Stand/.test(document.getElementById('panel-body').textContent) && !!document.querySelector('#panel-body [data-buy="ferment"], #panel-body [data-act="build-ferment"]'));
ok('the Home Build menu does not offer to build it', !homeCard);

ok('no page errors', errors.length === 0, errors);
await ctx.close();
await browser.close();
server.close();
if (fails.length) { console.error('FAILED', fails); process.exit(1); }
console.log('all orchard cider checks passed');
