// v0.9: the Vegetable Garden and the Farm — buy both in order on the Map, travel there, plant / water / harvest a crop,
// make and ship a product (no selling stand at either place: the van takes goods to Home, where they sell), the van
// turning on with the Vegetable Garden, 3 crops per tier at each place, the Sunflower moving to the Farm (fresh save:
// absent from Home; old save: nothing lost), and phone-size screenshots of the Map and both scenes.
//   node scripts/bundle-www.mjs && node tests/locations-veg-farm.mjs
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '/workspace/petalspire-locations';
fs.mkdirSync(SHOTS, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(buf); });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const fails = [];
const ok = (name, pass, detail) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); if (!pass) fails.push(name); };
const HOME_LOTS = { home: true, west: true, east: true, north: true, northwest: true, northeast: true };
// a real tap on a card: pointerdown first (like a finger), then click, so the ghost-click guard of the picker is exercised
async function tapCard(page, sel) { const el = await page.waitForSelector(sel, { state: 'visible', timeout: 5000 }); const bb = await el.boundingBox(); await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); }
async function open(save) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(save));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 30000 });
  await page.evaluate(() => { document.body.classList.remove('on-title'); document.getElementById('title')?.classList.add('hidden');
    const st = document.createElement('style'); st.textContent = '#tip,.toast,.sprig-tip,.pop{display:none!important}'; document.head.appendChild(st); });
  await page.waitForTimeout(500);
  return { context, page, errors };
}

// ---------------- A: a garden that owns every Home plot and the Orchard ----------------
const saveA = { v: 3, coins: 400000, wood: 900, jewels: 0, introDone: true, tut: { done: true }, guideDone: true, mapOpen: true,
  lots: { ...HOME_LOTS, orchard: true }, standBuilt: true, marketBuilt: true, marketAvail: true, oshedBuilt: true, barrel: true, marketWelcome: { done: true },
  beds: ['home-0'], tiles: Array(9).fill(null), inv: { seed_lavender: 6 } };
{
  const { context, page, errors } = await open(saveA);
  const cat = await page.evaluate(() => { const ps = window.__ps, F = ps.fields(); return { van: ps.vanOn(), here: ps.hereLoc() }; });
  ok('the van is off before the Vegetable Garden is owned', cat.van === false, cat);
  const tiers = await page.evaluate(async () => { const d = await import('./js/data.js'); const t = {}; for (const k of d.CROP_IDS) { const c = d.CROPS[k]; t[c.loc] ||= {}; t[c.loc][c.tier] = (t[c.loc][c.tier] || 0) + 1; }
    return { t, lav: d.CROPS.lavender, sun: d.CROPS.sunflower?.loc, straw: d.CROPS.strawberries?.loc, soy: d.CROPS.soybeans?.loc, farmN: d.cropsAt('farm').length, vegN: d.cropsAt('veg').length }; });
  const three = (o) => o && Object.keys(o).length === 7 && Object.values(o).every((n) => n === 3);
  ok('exactly 3 crops in each of the 7 tiers at the Vegetable Garden (21)', three(tiers.t.veg) && tiers.vegN === 21, tiers.t.veg);
  ok('exactly 3 crops in each of the 7 tiers at the Farm (21)', three(tiers.t.farm) && tiers.farmN === 21, tiers.t.farm);
  ok('no lavender on the Farm; sunflowers are a Farm crop; strawberries grow in the Vegetable Garden; soybeans on the Farm', !tiers.lav && tiers.sun === 'farm' && tiers.straw === 'veg' && tiers.soy === 'farm', tiers);

  // fresh garden: sunflowers are gone from Home (Market seeds, packs)
  const sunHome = await page.evaluate(() => { const ps = window.__ps; ps.openPanel('market', 'buy'); const html = document.getElementById('panel-body').innerHTML; ps.closePanel();
    return { market: /Sunflower Seeds/.test(html), packW: ps.packW().sunflower || 0, lavender: /Lavender/.test(html) }; });
  ok('fresh save: no Sunflower seeds in the Home Market and no Sunflower card in packs before the Farm', !sunHome.market && sunHome.packW === 0 && sunHome.lavender, sunHome);

  // the Map: the Vegetable Garden is for sale after the Orchard; the Farm stays hidden until then
  const map1 = await page.evaluate(() => { document.getElementById('btn-map').click(); const v = document.querySelector('[data-place="veg"]'), f = document.querySelector('[data-place="farm"]');
    return { veg: v?.getAttribute('class'), farm: !!f, soon: !!document.querySelector('[data-place="soon"]') }; });
  ok('Map: the Vegetable Garden replaces "Coming soon" and is for sale; the Farm is not shown yet', /st-forsale/.test(map1.veg || '') && !map1.farm && !map1.soon, map1);
  const early = await page.evaluate(() => window.__ps.buyField('farm'));
  ok('the Farm cannot be bought before the Vegetable Garden', early === false);
  await page.evaluate(() => document.querySelector('[data-place="veg"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await page.waitForTimeout(150);
  const coins0 = await page.evaluate(() => window.__ps.state.coins);
  await page.evaluate(() => document.querySelector('[data-buy-field="veg"]').click());
  await page.waitForFunction(() => window.__ps.hereLoc() === 'veg', null, { timeout: 8000 }).catch(() => {});   // the travel fade runs on timers
  await page.waitForTimeout(200);
  const veg = await page.evaluate(() => { const ps = window.__ps, S = ps.state; return { owned: !!S.lots.veg, coins: S.coins, here: ps.hereLoc(), van: ps.vanOn(), lettuce: !!S.unlocked.lettuce, seeds: S.bags.veg.fseed_lettuce,
    stand: getComputedStyle(document.getElementById('tab-stand')).display, build: getComputedStyle(document.getElementById('tab-build')).display, make: !document.getElementById('tab-make').classList.contains('hidden') }; });
  ok('buying the Vegetable Garden on the Map (40,000 coins + 100 Wood) and travelling there', veg.owned && coins0 - veg.coins === 40000 && veg.here === 'veg', veg);
  ok('the delivery van turns on when the Vegetable Garden is bought', veg.van === true, veg);
  ok('Vegetable Garden: no selling stand (Stand and Build tabs hidden, Make tab shown)', veg.stand === 'none' && veg.build === 'none' && veg.make, veg);
  ok('basic crops come with the place, with starter seeds', veg.lettuce && veg.seeds >= 9, veg);
  const noStand = await page.evaluate(() => { const F = window.__ps.fields().api.F('veg'); return { objs: Object.keys(F.objs), bulk: window.__ps.W.bulkAt ? true : false }; });
  ok('no stand, customers or Bulk Sell Box pieces at the Vegetable Garden', !noStand.objs.some((k) => /stand$|bulk|shed/.test(k) && k !== 'kitchen'), noStand);

  // plant through a real tap: tap an empty bed spot, pick Lettuce in the picker (it closes), tap again to water
  const tp1 = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), [x, z] = f.api.spotXZ('veg', 0, 4); const p = ps.W.project(new ps.THREE.Vector3(x, 0.4, z));
    ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 100)); const picker = !!document.querySelector('#seed-picker:not(.hidden) [data-fieldseed]');
    const fill = document.querySelector('[data-ffill]'); if (fill && fill.checked) fill.click(); return { picker, p }; });
  await tapCard(page, '[data-fieldseed="lettuce"]'); await page.waitForTimeout(150);
  const tp2 = await page.evaluate(() => { const ps = window.__ps, f = ps.fields(), spot = f.api.F('veg').spots['0:4']; const [x, z] = f.api.spotXZ('veg', 0, 4); const p = ps.W.project(new ps.THREE.Vector3(x, 0.4, z));
    const closed = document.getElementById('seed-picker')?.classList.contains('hidden') ?? true; ps.handleTap(p.x, p.y); return { closed, sp: spot?.sp, watered: !!f.api.F('veg').spots['0:4']?.w }; });
  const tapPlant = { ...tp1, ...tp2 };
  ok('tapping an empty bed spot opens the seed picker; picking plants Lettuce and closes it', tapPlant.picker && tapPlant.closed && tapPlant.sp === 'lettuce', tapPlant);
  ok('tapping the planted Lettuce waters it (per plant)', tapPlant.watered, tapPlant);
  const harvestV = await page.evaluate(() => { const ps = window.__ps, f = ps.fields(), sp = f.api.F('veg').spots['0:4']; sp.w = Date.now() - sp.g - 1000; const [x, z] = f.api.spotXZ('veg', 0, 4);
    const p = ps.W.project(new ps.THREE.Vector3(x, 0.4, z)); const n0 = ps.state.bags.veg.crop_lettuce || 0; ps.handleTap(p.x, p.y); return { n0, n: ps.state.bags.veg.crop_lettuce || 0, gone: !f.api.F('veg').spots['0:4'] }; });
  ok('a ripe Lettuce harvests into the Vegetable Garden Bag', harvestV.n > harvestV.n0 && harvestV.gone, harvestV);
  const made = await page.evaluate(() => { const ps = window.__ps, f = ps.fields(), b = ps.state.bags.veg; b.crop_lettuce = Math.max(3, b.crop_lettuce || 0);
    const st = f.api.startMake('veg', 'kitchen', 'lettuce'); const sl = ps.state.fields.veg.slots.kitchen; const i = sl.findIndex(Boolean); sl[i].at -= sl[i].ms + 1; const it = f.api.collect('veg', 'kitchen', i);
    return { st, it, n: b.prod_lettuce || 0 }; });
  ok('the Kitchen cooks Lettuce into Spring Veggie Soup', made.st && made.it === 'prod_lettuce' && made.n >= 1, made);
  const panels = await page.evaluate(() => { const ps = window.__ps; document.getElementById('tab-market').click(); const m = document.getElementById('panel-body').innerHTML, mt = document.getElementById('panel-title').textContent;
    document.getElementById('tab-bag').click(); const b = document.getElementById('panel-body').innerHTML, bt = document.getElementById('panel-title').textContent; ps.closePanel();
    return { mt, bt, noStand: /There is no stand here/.test(m), seeds: /Lettuce seeds/.test(m), greenhouse: /Greenhouse/.test(m), scarecrow: /Scarecrow/.test(m), ship: /Ship with the van/.test(b), home: /To Home/.test(b), orch: /To the Orchard/.test(b) }; });
  ok('the Market tab opens the Vegetable Garden Market (seeds, Greenhouse, Scarecrow)', /Veg Garden/.test(panels.mt) && panels.noStand && panels.seeds && panels.greenhouse && panels.scarecrow, panels);
  ok('the Bag tab opens the Vegetable Garden Bag with "Ship with the van" to Home or the Orchard', /Veg Garden Bag/.test(panels.bt) && panels.ship && panels.home && panels.orch, panels);
  // ship the soup + lettuce home through the Bag buttons, then sell them at Home
  const ship = await page.evaluate(async () => { const ps = window.__ps; document.getElementById('tab-bag').click(); document.querySelector('[data-fship-to="home"]')?.click();
    const n0 = ps.state.bags.home.prod_lettuce || 0; document.querySelector('[data-fship-all]')?.click(); await new Promise((r) => setTimeout(r, 200)); ps.closePanel();
    return { home: ps.state.bags.home.prod_lettuce || 0, n0, homeL: ps.state.bags.home.crop_lettuce || 0, left: ps.state.bags.veg.prod_lettuce || 0, seedsStay: ps.state.bags.veg.fseed_lettuce || 0 }; });
  ok('shipped goods arrive in the Home Bag (seeds stay at the Vegetable Garden)', ship.home > ship.n0 && ship.left === 0 && ship.seedsStay > 0, ship);
  await page.evaluate(() => window.__ps.travel('home')); await page.waitForTimeout(700);
  const sold = await page.evaluate(() => { const ps = window.__ps, c0 = ps.state.coins, q = ps.bulkSell('prod_lettuce', 'all'), q2 = ps.bulkSell('crop_lettuce', 'all'); return { here: ps.hereLoc(), c0, coins: ps.state.coins, q, q2 }; });
  ok('the shipped soup and lettuce sell at Home', sold.here === 'home' && sold.coins > sold.c0 && sold.q > 0, sold);

  // ---- the Farm ----
  await page.evaluate(() => { window.__ps.openMap ? window.__ps.openMap() : document.getElementById('btn-map').click(); });
  await page.waitForTimeout(200);
  const map2 = await page.evaluate(() => ({ farm: document.querySelector('[data-place="farm"]')?.getAttribute('class'), veg: document.querySelector('[data-place="veg"]')?.getAttribute('class') }));
  ok('Map: the Farm shows (for sale) once the Vegetable Garden is owned', /st-forsale/.test(map2.farm || '') && /st-open/.test(map2.veg || ''), map2);
  const farm = await page.evaluate(async () => { const ps = window.__ps; const okB = ps.buyField('farm'); for (let i = 0; i < 80 && ps.hereLoc() !== 'farm'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 200)); const S = ps.state;
    return { okB, here: ps.hereLoc(), van: ps.vanOn(), wheat: !!S.unlocked.wheat, seeds: S.bags.farm.fseed_wheat, sunPack: ps.packW().sunflower || 0, objs: Object.keys(S.fields.farm.objs),
      stand: getComputedStyle(document.getElementById('tab-stand')).display }; });
  ok('buying the Farm and travelling there; the van stays on', farm.okB && farm.here === 'farm' && farm.van, farm);
  ok('the Farm has its stations (windmill, baler, press mill, popcorn kettle, spinning wheel) and a tractor, but no selling stand', ['windmill', 'baler', 'mill', 'kettle', 'wheel', 'tractor'].every((k) => farm.objs.includes(k)) && farm.stand === 'none', farm);
  ok('the Sunflower card joins the packs once the Farm is owned', farm.sunPack > 0, farm);
  await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), [x, z] = f.api.spotXZ('farm', 0, 3); const p = ps.W.project(new ps.THREE.Vector3(x, 0.2, z));
    ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 100)); const fill = document.querySelector('[data-ffill]'); if (fill && !fill.checked) fill.click(); return true; });
  await tapCard(page, '[data-fieldseed="wheat"]'); await page.waitForTimeout(150);
  const row = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields();
    const spots = Object.entries(f.api.F('farm').spots).filter(([k, v]) => k.startsWith('0:') && v.sp === 'wheat').length;
    for (const k of Object.keys(f.api.F('farm').spots)) f.api.water('farm', k); for (const v of Object.values(f.api.F('farm').spots)) v.w = Date.now() - v.g - 1000;
    let got = 0; for (const k of Object.keys(f.api.F('farm').spots)) { const r = f.api.harvest('farm', k); if (r) got += r.got; }
    const b = ps.state.bags.farm, st = f.api.startMake('farm', 'windmill', 'wheat'); const sl = ps.state.fields.farm.slots.windmill, i = sl.findIndex(Boolean); if (i >= 0) sl[i].at -= sl[i].ms + 1; const it = i >= 0 ? f.api.collect('farm', 'windmill', i) : null;
    return { spots, got, wheat: b.crop_wheat, st, it, flour: b.prod_wheat || 0 }; });
  ok('the tractor plants a whole Farm row of Wheat from the picker', row.spots === 8, row);
  ok('Farm wheat waters, ripens and harvests into the Farm Bag', row.got >= 16, row);
  ok('the Windmill mills Wheat into Wheat Flour', row.st && row.it === 'prod_wheat' && row.flour >= 1, row);
  const ship2 = await page.evaluate(() => { const ps = window.__ps, q = ps.shipGoods('farm', 'orchard', 'prod_wheat', 'all'); return { q, orch: ps.state.bags.orchard.prod_wheat || 0 }; });
  ok('Farm goods can be shipped to the Orchard too', ship2.q >= 1 && ship2.orch >= 1, ship2);

  // screenshots: Map with all four places, the Vegetable Garden scene, the Farm scene
  await page.evaluate(() => { const ps = window.__ps, f = ps.fields(), S = ps.state; S.coins += 50000; f.api.buyPiece('veg', 'greenhouse'); f.api.buyPiece('veg', 'scarecrow'); f.api.buyUnit('veg'); f.api.buyUnit('veg');
    const mix = ['lettuce', 'carrots', 'potatoes', 'tomatoes', 'strawberries', 'pumpkins', 'watermelon', 'basil', 'blueberries'];
    for (const sp of mix) S.unlocked[sp] = true; let u = 0;
    for (const [ui, sps] of [[0, ['lettuce', 'carrots', 'potatoes']], [1, ['tomatoes', 'strawberries', 'basil']], [2, ['pumpkins', 'watermelon', 'blueberries']], [3, ['lettuce', 'tomatoes', 'carrots']]]) for (let k = 0; k < 9; k++) { const sp = sps[Math.floor(k / 3)]; S.bags.veg['fseed_' + sp] = (S.bags.veg['fseed_' + sp] || 0) + 1; f.api.plant('veg', ui + ':' + k, sp, true); const p = S.fields.veg.spots[ui + ':' + k]; if (p && (k + ui) % 4) { p.w = Date.now() - p.g * ((k + ui) % 3 === 0 ? 0.6 : 1.1); } }
    f.api.buyUnit('farm'); f.api.buyUnit('farm');
    for (const sp of ['corn', 'sunflower', 'oats', 'cotton']) S.unlocked[sp] = true;
    [['wheat', 0], ['corn', 1], ['sunflower', 2], ['oats', 3]].forEach(([sp, ui]) => { for (let k = 0; k < 8; k++) { const id = sp === 'sunflower' ? 'seed_sunflower' : 'fseed_' + sp; S.bags.farm[id] = (S.bags.farm[id] || 0) + 1; f.api.plant('farm', ui + ':' + k, sp, true); const p = S.fields.farm.spots[ui + ':' + k]; if (p) p.w = Date.now() - p.g * (k % 3 === 0 ? 0.5 : 1.1); } });
    ps.closePanel?.(); });
  await page.evaluate(() => window.__ps.travel('veg')); await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(SHOTS, 'veg-garden.png') });
  await page.evaluate(() => window.__ps.travel('farm')); await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(SHOTS, 'farm.png') });
  await page.evaluate(() => document.getElementById('btn-map').click()); await page.waitForTimeout(600);
  const map3 = await page.evaluate(() => ['home', 'orchard', 'veg', 'farm'].map((id) => document.querySelector(`[data-place="${id}"]`)?.getAttribute('class') || 'missing'));
  ok('Map shows all four places, open, in order Home → Orchard → Vegetable Garden → Farm', map3.every((c) => /st-open/.test(c)), map3);
  await page.screenshot({ path: path.join(SHOTS, 'map-four-places.png') });
  await page.evaluate(() => document.getElementById('map-close')?.click());
  ok('no page errors (garden A)', errors.length === 0, errors);
  await context.close();
}

// ---------------- B: an old save with Sunflowers at Home ----------------
{
  const t = Date.now();
  const saveB = { v: 3, coins: 200000, wood: 500, jewels: 0, introDone: true, tut: { done: true }, guideDone: true, mapOpen: true,
    lots: { ...HOME_LOTS, orchard: true, veg: true }, standBuilt: true, marketBuilt: true, marketAvail: true, oshedBuilt: true, barrel: true, marketWelcome: { done: true },
    unlocked: { lavender: true, calendula: true, sunflower: true }, cards: { sunflower: { n: 1, lv: 1 } },
    beds: ['home-0'], tiles: [{ sp: 'sunflower', plantedAt: t - 9e6, wateredAt: t - 9e6, growMs: 1000, bud: true }, { sp: 'sunflower', plantedAt: t, wateredAt: null, growMs: 864000 }, ...Array(7).fill(null)],
    inv: { seed_sunflower: 120, press_sunoil: 2, seed_lavender: 3 }, seedBank: { home: { sunflower: 9 }, orchard: {} } };
  const { context, page, errors } = await open(saveB);
  const b0 = await page.evaluate(() => { const S = window.__ps.state; return { seeds: S.bags.home.seed_sunflower, bank: S.seedBank.home.sunflower || 0, t0: S.tiles[0]?.sp, t1: S.tiles[1]?.sp, oil: S.bags.home.press_sunoil, mig: S.sunMig09 }; });
  ok('old save: banked Home sunflower seeds return to the Home Bag (120 + 9), nothing lost', b0.seeds === 129 && b0.bank === 0 && b0.mig === 1, b0);
  ok('old save: sunflowers already planted at Home stay in the ground', b0.t0 === 'sunflower' && b0.t1 === 'sunflower', b0);
  const hv = await page.evaluate(() => { const ps = window.__ps, S = ps.state, s0 = S.bags.home.seed_sunflower; ps.harvest(0); return { s0, s1: S.bags.home.seed_sunflower, tile: S.tiles[0]?.sp || null }; });
  ok('old save: a ripe Home sunflower still harvests (its seeds go to the Home Bag)', hv.s1 > hv.s0, hv);
  const sell = await page.evaluate(() => { const ps = window.__ps, c0 = ps.state.coins; const q = ps.bulkSell('seed_sunflower', 'all'); return { q, c0, c1: ps.state.coins }; });
  ok('old save: Home sunflower seeds stay sellable at Home', sell.q > 0 && sell.c1 > sell.c0, sell);
  const replant = await page.evaluate(() => { const ps = window.__ps; ps.state.bags.home.seed_sunflower = 40; ps.openPanel('market', 'buy'); const html = document.getElementById('panel-body').innerHTML; ps.closePanel(); return { market: /Sunflower Seeds/.test(html) }; });
  ok('old save: no Sunflower seeds for sale in the Home Market any more', !replant.market, replant);
  const moved = await page.evaluate(async () => { const ps = window.__ps, S = ps.state, h0 = S.bags.home.seed_sunflower; const okB = ps.buyField('farm'); await new Promise((r) => setTimeout(r, 300));
    return { okB, h0, home: S.bags.home.seed_sunflower, farm: S.bags.farm.seed_sunflower, oil: S.bags.home.press_sunoil, market: (() => { ps.travel('farm'); return true; })() }; });
  ok('old save: buying the Farm moves Home sunflower seeds to the Farm Bag (same count); Sunflower Oil stays at Home', moved.okB && moved.home === 0 && moved.farm === moved.h0 && moved.oil === 2, moved);
  await page.waitForTimeout(900);
  const fm = await page.evaluate(() => { const ps = window.__ps; document.getElementById('tab-market').click(); const html = document.getElementById('panel-body').innerHTML; ps.closePanel(); return { sun: /Sunflower seeds/.test(html) }; });
  ok('the Farm Market sells Sunflower seeds to a player with the Sunflower card', fm.sun, fm);
  const sunPlant = await page.evaluate(() => { const ps = window.__ps, f = ps.fields(); const okP = f.api.plant('farm', '0:0', 'sunflower'); f.api.water('farm', '0:0'); const p = f.api.F('farm').spots['0:0']; p.w = Date.now() - p.g - 1; const r = f.api.harvest('farm', '0:0'); return { okP, got: r?.got || 0 }; });
  ok('Sunflowers grow on the Farm (50+ seeds a harvest)', sunPlant.okP && sunPlant.got >= 50, sunPlant);
  ok('no page errors (old save)', errors.length === 0, errors);
  await context.close();
}
await browser.close(); server.close();
console.log(`\n${fails.length ? `FAILED ${fails.length}: ${fails.join(' | ')}` : 'ALL PASS'}`);
process.exit(fails.length ? 1 : 0);
