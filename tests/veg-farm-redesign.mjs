// The Vegetable Garden and the Farm, redesigned (Zac: "I hate the whole look / the bottom seed picker / the ad covering things / the stand by the beds"):
//  · no selling stand at either place (the old "Kitchen Stand" is the plain Kitchen cottage, and old saves migrate cleanly)
//  · the bed / row seed picker is the same card grid as "Plant this pot", filtered to this place's crops, tappable, and plants
//  · the house-ad banner never overlaps an open picker, panel or sheet (390×844)
//  · old-save migration: beds, kitchen, scarecrow, greenhouse move to the new tidy layout, crops and cooking stay, stand stock goes to the Bag
//   node tests/veg-farm-redesign.mjs      (screenshots: SHOTS=/workspace/petalspire-veg-redesign)
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '/tmp/petalspire-veg-redesign-shots';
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
async function tapCard(page, sel) { const el = await page.waitForSelector(sel, { state: 'visible', timeout: 5000 }); const bb = await el.boundingBox(); await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); }
// the house-ad banner against everything that can be open on top of the scene
const adCheck = async (page) => { await page.evaluate(async () => { for (let i = 0; i < 40 && document.getAnimations().some((a) => a.playState === 'running'); i++) await new Promise((r) => setTimeout(r, 100)); }); await page.waitForTimeout(500); return adRead(page); };
const adRead = (page) => page.evaluate(() => {
  const b = document.getElementById('ad-banner'), r = b.getBoundingClientRect(), cs = getComputedStyle(b);
  const shown = !b.classList.contains('hidden') && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  const covers = ['#panel:not(.hidden) .panel-card', '#seed-picker:not(.hidden) .seed-picker-card', '#tile-sheet:not(.hidden)', '#buildbar:not(.hidden)', '.fmove'];
  const open = [], hits = [];
  for (const sel of covers) for (const el of document.querySelectorAll(sel)) { const q = el.getBoundingClientRect(); if (q.width <= 0 || q.height <= 0) continue; open.push(sel);
    if (q.left < r.right - 1 && q.right > r.left + 1 && q.top < r.bottom - 1 && q.bottom > r.top + 1) hits.push({ sel, panel: [q.top | 0, q.bottom | 0], ad: [r.top | 0, r.bottom | 0] }); }
  return { shown, adsOn: document.body.classList.contains('ads-on'), open, hits, yielded: document.body.classList.contains('ad-yield') };
});

// ---------------- A: a garden that owns Home, the Orchard, the Vegetable Garden and the Farm ----------------
const saveA = { v: 3, coins: 900000, wood: 900, jewels: 0, introDone: true, tut: { done: true }, guideDone: true, mapOpen: true,
  lots: { ...HOME_LOTS, orchard: true }, standBuilt: true, marketBuilt: true, marketAvail: true, oshedBuilt: true, barrel: true, marketWelcome: { done: true },
  beds: ['home-0'], tiles: Array(9).fill(null), inv: { seed_lavender: 6 } };
{
  const { context, page, errors } = await open(saveA);
  await page.evaluate(async () => { const ps = window.__ps; ps.buyField('veg'); for (let i = 0; i < 80 && ps.hereLoc() !== 'veg'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 300)); });

  // 1. no stand at the Vegetable Garden
  const vegScene = await page.evaluate(() => { const ps = window.__ps, F = ps.fields().api.F('veg'), d = window.__ps;
    document.getElementById('tab-make').click(); const mk = document.getElementById('panel-body').innerHTML; const title = document.getElementById('panel-title').textContent; ps.closePanel();
    return { objs: Object.keys(F.objs), stand: getComputedStyle(document.getElementById('tab-stand')).display, build: getComputedStyle(document.getElementById('tab-build')).display, title, standWord: /stand/i.test(mk) && !/no stand/i.test(mk), kitchen: mk.includes('Kitchen') }; });
  ok('Vegetable Garden: no stand piece in the garden and the Stand tab is hidden', !vegScene.objs.some((k) => /stand|bulk|shed|market/i.test(k)) && vegScene.stand === 'none' && vegScene.build === 'none', vegScene);
  ok('Vegetable Garden: the old "Kitchen Stand" is just the "Kitchen" (station list has no stand)', vegScene.kitchen && !vegScene.standWord, vegScene);
  const noAwning = await page.evaluate(async () => { const d = await import('./js/data.js'); return { name: d.STATIONS.kitchen.name }; });
  ok('the Kitchen station is named Kitchen', noAwning.name === 'Kitchen', noAwning);

  // 2. the picker: same card grid as Plant this pot, tappable, plants — at a bed
  await page.evaluate(() => { const ps = window.__ps, S = ps.state; S.bags.veg.fseed_carrots = 4; S.bags.veg.fseed_potatoes = 4; S.bags.veg.fseed_lettuce = 12; S.bags.veg.fseed_lavender = 3; S.bags.veg.fseed_wheat = 5; S.unlocked.carrots = S.unlocked.potatoes = true; });
  const openBed = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), [x, z] = f.api.spotXZ('veg', 0, 4); const p = ps.W.project(new ps.THREE.Vector3(x, 0.4, z));
    ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 200)); const pk = document.getElementById('seed-picker'), cards = [...pk.querySelectorAll('.seed-pick')];
    const d = await import('./js/data.js'); const valid = new Set(d.cropsAt('veg'));
    const old = !!document.getElementById('fpick'); const r = pk.querySelector('.seed-picker-card').getBoundingClientRect(), cb = cards.map((c) => c.getBoundingClientRect());
    return { shown: !pk.classList.contains('hidden'), title: pk.querySelector('.ts-head h3').textContent, ids: cards.map((c) => c.dataset.fieldseed), allValid: cards.every((c) => valid.has(c.dataset.fieldseed)), old, grid: getComputedStyle(pk.querySelector('#seed-picker-grid')).display,
      sameLook: cards.every((c) => c.classList.contains('seed-pick') && c.querySelector('.chip-ico svg') && c.querySelector('b') && c.querySelector('small')), tall: cb.every((b) => b.height >= 44 && b.width >= 80), inside: cb.every((b) => b.left >= r.left - 1 && b.right <= r.right + 1) }; });
  ok('Veg bed picker: a card sheet titled "Plant this bed" (no bottom chip strip)', openBed.shown && /Plant this bed/.test(openBed.title) && !openBed.old && openBed.grid === 'grid' && openBed.sameLook, openBed);
  ok('Veg bed picker: only Vegetable Garden crops with seeds (no lavender / wheat), cards big enough to tap', openBed.allValid && !openBed.ids.includes('lavender') && !openBed.ids.includes('wheat') && openBed.ids.includes('lettuce') && openBed.ids.includes('carrots') && openBed.tall && openBed.inside, openBed);
  const ad1 = await adCheck(page);
  ok('Veg bed picker open: the ad banner does not overlap it', ad1.shown && ad1.hits.length === 0, ad1);
  await page.screenshot({ path: path.join(SHOTS, 'test-veg-picker.png') });
  await page.evaluate(() => { const f = document.querySelector('[data-ffill]'); if (f && f.checked) f.click(); });
  await tapCard(page, '[data-fieldseed="carrots"]'); await page.waitForTimeout(200);
  const planted = await page.evaluate(() => { const ps = window.__ps, F = ps.fields().api.F('veg'); return { sp: F.spots['0:4']?.sp, n: Object.keys(F.spots).length, left: ps.state.bags.veg.fseed_carrots, closed: document.getElementById('seed-picker').classList.contains('hidden') }; });
  ok('tapping the Carrots card plants one carrot, uses a seed and closes the picker', planted.sp === 'carrots' && planted.n === 1 && planted.left === 3 && planted.closed, planted);
  // the whole-bed option
  await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), [x, z] = f.api.spotXZ('veg', 1, 0); const p = ps.W.project(new ps.THREE.Vector3(x, 0.4, z)); ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 150)); const fl = document.querySelector('[data-ffill]'); if (fl && !fl.checked) fl.click(); });
  await tapCard(page, '[data-fieldseed="lettuce"]'); await page.waitForTimeout(200);
  const whole = await page.evaluate(() => Object.keys(window.__ps.fields().api.F('veg').spots).filter((k) => k.startsWith('1:')).length);
  ok('"Plant the whole bed" plants all 9 spots from one card tap', whole === 9, whole);
  // close with the X and with an empty bag
  const closeX = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), [x, z] = f.api.spotXZ('veg', 0, 0); const p = ps.W.project(new ps.THREE.Vector3(x, 0.4, z)); ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 150));
    const was = !document.getElementById('seed-picker').classList.contains('hidden'); document.querySelector('#seed-picker [data-act="close-picker"]').click(); return { was, now: !document.getElementById('seed-picker').classList.contains('hidden') }; });
  ok('the X closes the bed picker without planting', closeX.was && !closeX.now, closeX);
  const empty = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), S = ps.state; const keep = { ...S.bags.veg }; for (const k of Object.keys(S.bags.veg)) if (k.startsWith('fseed_')) S.bags.veg[k] = 0;
    const [x, z] = f.api.spotXZ('veg', 0, 0); const p = ps.W.project(new ps.THREE.Vector3(x, 0.4, z)); ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 150));
    const pk = document.getElementById('seed-picker'); const r = { cards: pk.querySelectorAll('.seed-pick').length, market: !!pk.querySelector('[data-fieldseed-market]') }; Object.assign(S.bags.veg, keep); return r; });
  ok('no seeds: the picker says so and offers "Buy seeds in this Market"', empty.cards === 0 && empty.market, empty);
  await page.evaluate(() => document.querySelector('#seed-picker [data-act="close-picker"]').click());

  // 3. ad banner vs panels at the Vegetable Garden
  const panelsAd = [];
  for (const tab of ['tab-market', 'tab-bag', 'tab-make']) { await page.evaluate((t) => document.getElementById(t).click(), tab); await page.waitForTimeout(450); const a = await adCheck(page); panelsAd.push({ tab, ...a }); await page.evaluate(() => window.__ps.closePanel()); }
  ok('Vegetable Garden Market / Bag / Make panels: the ad banner stays visible and sits clear below them', panelsAd.every((a) => a.open.length > 0 && (a.shown && a.hits.length === 0)), panelsAd);
  const stPanel = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), o = f.api.F('veg').objs.kitchen; const p = ps.W.project(new ps.THREE.Vector3(o.x, 0.6, o.z)); ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 450));
    return { title: document.getElementById('panel-title').textContent, ad: null }; });
  const stAd = await adCheck(page);
  ok('tapping the Kitchen cottage opens its station panel; the ad does not overlap it', /Kitchen/.test(stPanel.title) && !/Stand/.test(stPanel.title) && (stAd.shown && stAd.hits.length === 0), { ...stPanel, ...stAd });
  await page.evaluate(() => window.__ps.closePanel());
  // the guard itself: anything open that does overlap the banner makes it step aside, and it comes back when that closes
  const guard = await page.evaluate(async () => { const b = document.getElementById('ad-banner'), r = b.getBoundingClientRect(); const el = document.createElement('div'); el.id = 'fmove'; el.className = 'fmove'; el.style.cssText = 'position:absolute;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;transform:none';
    document.getElementById('ui').appendChild(el); await new Promise((res) => setTimeout(res, 600)); const hid = getComputedStyle(b).visibility === 'hidden'; el.remove(); await new Promise((res) => setTimeout(res, 600)); return { hid, back: getComputedStyle(b).visibility !== 'hidden' }; });
  ok('safety net: if something open would cover the ad banner it steps aside, then returns', guard.hid && guard.back, guard);

  // 4. the Farm
  await page.evaluate(async () => { const ps = window.__ps; ps.buyField('farm'); for (let i = 0; i < 80 && ps.hereLoc() !== 'farm'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 300)); });
  const farm = await page.evaluate(() => { const F = window.__ps.fields().api.F('farm'); return { objs: Object.keys(F.objs), stand: getComputedStyle(document.getElementById('tab-stand')).display }; });
  ok('Farm: no stand piece and the Stand tab is hidden', !farm.objs.some((k) => /stand|bulk|shed|market/i.test(k)) && farm.stand === 'none', farm);
  await page.evaluate(() => { const S = window.__ps.state; S.bags.farm.fseed_wheat = 12; S.bags.farm.fseed_corn = 5; S.bags.farm.fseed_lavender = 2; S.bags.farm.fseed_lettuce = 2; });
  const farmPick = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), [x, z] = f.api.spotXZ('farm', 0, 3); const p = ps.W.project(new ps.THREE.Vector3(x, 0.3, z)); ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 200));
    const pk = document.getElementById('seed-picker'), cards = [...pk.querySelectorAll('.seed-pick')], d = await import('./js/data.js'), valid = new Set(d.cropsAt('farm'));
    const fl = document.querySelector('[data-ffill]'); return { title: pk.querySelector('.ts-head h3').textContent, ids: cards.map((c) => c.dataset.fieldseed), allValid: cards.every((c) => valid.has(c.dataset.fieldseed)), fill: !!fl, fillOn: fl?.checked }; });
  ok('Farm row picker: card grid titled "Plow & plant" (the tractor), only Farm crops', /Plow & plant/.test(farmPick.title) && !farmPick.fillOn && farmPick.allValid && !farmPick.ids.includes('lettuce') && !farmPick.ids.includes('lavender') && farmPick.ids.includes('wheat'), farmPick);
  const adF = await adCheck(page); ok('Farm picker open: the ad banner does not overlap it', adF.shown && adF.hits.length === 0, adF);
  await tapCard(page, '[data-fieldseed="wheat"]'); await page.waitForTimeout(250);
  const rowN = await page.evaluate(() => Object.keys(window.__ps.fields().api.F('farm').spots).filter((k) => k.startsWith('0:')).length);
  ok('Farm: tapping the Wheat card sends the tractor to plow and plant the whole row', rowN === 8, rowN);
  const farmPanels = [];
  for (const tab of ['tab-market', 'tab-bag', 'tab-make']) { await page.evaluate((t) => document.getElementById(t).click(), tab); await page.waitForTimeout(450); const a = await adCheck(page); farmPanels.push({ tab, ...a }); await page.evaluate(() => window.__ps.closePanel()); }
  ok('Farm Market / Bag / Make panels: the ad banner stays visible and sits clear below them', farmPanels.every((a) => a.open.length > 0 && (a.shown && a.hits.length === 0)), farmPanels);

  // 5. Home: panels, the bed seed picker and a tile sheet vs the ad
  await page.evaluate(async () => { window.__ps.travel('home'); for (let i = 0; i < 60 && window.__ps.hereLoc() !== 'home'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 400)); });
  const homeAd = [];
  for (const tab of ['tab-market', 'tab-bag', 'tab-build']) { await page.evaluate((t) => document.getElementById(t).click(), tab); await page.waitForTimeout(450); const a = await adCheck(page); homeAd.push({ tab, ...a }); await page.evaluate(() => window.__ps.closePanel()); }
  await page.evaluate(() => window.__ps.openSeedPicker(0)); await page.waitForTimeout(300); const hp = await adCheck(page); homeAd.push({ tab: 'bed picker', ...hp }); await page.evaluate(() => document.querySelector('#seed-picker [data-act="close-picker"]').click());
  await page.evaluate(() => window.__ps.selectTile(0)); await page.waitForTimeout(300); const hs = await adCheck(page); homeAd.push({ tab: 'tile sheet', ...hs }); 
  ok('Home: Market / Bag / Build panels, the bed picker and the tile sheet never overlap the ad banner', homeAd.every((a) => a.open.length > 0 && (a.shown && a.hits.length === 0)), homeAd.map((a) => ({ t: a.tab, n: a.open.length, shown: a.shown, hits: a.hits.length })));
  ok('no page errors (redesign)', errors.length === 0, errors);
  await context.close();
}

// ---------------- B: an old save (the first build of the places) migrates cleanly ----------------
{
  const T = Date.now(), vx = 600;
  const saveB = { v: 3, coins: 50000, wood: 300, jewels: 0, introDone: true, tut: { done: true }, guideDone: true, mapOpen: true, loc: 'veg',
    lots: { ...HOME_LOTS, orchard: true, veg: true }, standBuilt: true, marketBuilt: true, marketAvail: true, oshedBuilt: true, barrel: true, marketWelcome: { done: true }, beds: ['home-0'], tiles: Array(9).fill(null),
    unlocked: { lettuce: true, carrots: true, potatoes: true }, discovered: { lettuce: true, carrots: true, potatoes: true },
    bags: { veg: { fseed_lettuce: 5, crop_lettuce: 2 } },
    fields: { veg: { units: [{ x: vx - 1.8, z: -0.6 }, { x: vx + 1.8, z: -0.6 }, { x: vx + 9.5, z: -9 }],   // two at the old default spots, one moved by the player
      spots: { '0:4': { sp: 'lettuce', at: T - 5000, w: T - 4000, g: 60000 }, '1:2': { sp: 'carrots', at: T - 5000, w: 0, g: 400000 } },
      objs: { kitchen: { x: vx - 4.6, z: 2.5 }, scarecrow: { x: vx + 4.2, z: 2.4 }, greenhouse: { x: vx + 9.6, z: -2.4 }, stand: { x: vx + 2, z: 3, stock: { prod_lettuce: 3, crop_carrots: 4 } } },
      slots: { kitchen: [{ sp: 'lettuce', at: T - 1000, ms: 50000 }, null, null] }, harvests: 3, gardener: 0, manager: 0, made: 1 } } };
  const { context, page, errors } = await open(saveB);
  await page.evaluate(async () => { const ps = window.__ps; for (let i = 0; i < 80 && ps.hereLoc() !== 'veg'; i++) { if (i === 3) ps.travel('veg'); await new Promise((r) => setTimeout(r, 100)); } await new Promise((r) => setTimeout(r, 300)); });
  const m = await page.evaluate(() => { const ps = window.__ps, S = ps.state, F = S.fields.veg; return { here: ps.hereLoc(), units: F.units.map((u) => [+(u.x - 600).toFixed(2), u.z]), objs: Object.fromEntries(Object.entries(F.objs).map(([k, o]) => [k, [+(o.x - 600).toFixed(2), o.z]])),
    spots: Object.keys(F.spots).sort(), crops: Object.values(F.spots).map((p) => p.sp).sort(), slot: F.slots.kitchen[0] && F.slots.kitchen[0].sp, left: F.slots.kitchen[0] && F.slots.kitchen[0].ms, bag: { ...S.bags.veg }, moved: F.standMoved || 0, seeds: S.bags.veg.fseed_lettuce }; });
  ok('old save: the stand piece is gone and what was in it is now in the Vegetable Garden Bag', !('stand' in m.objs) && m.bag.prod_lettuce === 3 && m.bag.crop_carrots === 4 && m.moved === 7, m);
  ok('old save: the Kitchen is still there, still cooking its Lettuce batch', 'kitchen' in m.objs && m.slot === 'lettuce' && m.left === 50000, m);
  ok('old save: planted crops are kept (same bed, same spot)', m.spots.join() === '0:4,1:2' && m.crops.join() === 'carrots,lettuce', m);
  ok('old save: starter beds and pieces still at their old spots move to the new layout; a bed the player moved stays put', JSON.stringify(m.units) === JSON.stringify([[-2.6, -0.6], [2.6, -0.6], [9.5, -9]]) && JSON.stringify(m.objs.kitchen) === JSON.stringify([-4.5, 3.1]) && JSON.stringify(m.objs.scarecrow) === JSON.stringify([4.9, 3]) && JSON.stringify(m.objs.greenhouse) === JSON.stringify([7.8, -8.6]), m);
  const again = await page.evaluate(() => { const ps = window.__ps; ps.fields().install(); const F = ps.state.fields.veg; return { units: F.units.length, moved: F.standMoved, lettuce: ps.state.bags.veg.prod_lettuce }; });
  ok('old save: migrating twice changes nothing (no duplicated goods)', again.units === 3 && again.moved === 7 && again.lettuce === 3, again);
  const still = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), F = f.api.F('veg'); F.slots.kitchen[0].at -= 60000; const it = f.api.collect('veg', 'kitchen', 0); const [x, z] = f.api.spotXZ('veg', 0, 4); const p = ps.W.project(new ps.THREE.Vector3(x, 0.4, z)); const g = F.spots['0:4'].w ? 'watered' : 'dry';
    F.spots['0:4'].w = Date.now() - 70000; ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 100)); return { it, g, harvested: !F.spots['0:4'], lettuce: ps.state.bags.veg.crop_lettuce }; });
  ok('old save: the batch collects and the old Lettuce still harvests at its moved bed', still.it === 'prod_lettuce' && still.harvested && still.lettuce >= 3, still);
  ok('no page errors (old save)', errors.length === 0, errors);
  await context.close();
}
// ---------------- C: phone-size screenshots (390×844): the Vegetable Garden with beds planted, its seed picker, the Farm ----------------
{
  const { context, page, errors } = await open(saveA);
  const fill = (loc, crops) => page.evaluate(([loc, crops]) => { const ps = window.__ps, f = ps.fields(), S = ps.state; S.coins += 500000; S.wood += 500;
    if (loc === 'veg') { f.api.buyPiece('veg', 'greenhouse'); f.api.buyPiece('veg', 'scarecrow'); } for (let i = 0; i < 3; i++) f.api.buyUnit(loc);
    const F = f.api.F(loc); F.units.forEach((u, ui) => { const sp = crops[ui % crops.length]; S.bags[loc]['fseed_' + sp] = 99; for (let k = 0; k < (loc === 'veg' ? 9 : 8); k++) { if (ui === 2 && k % 2) continue; f.api.plant(loc, ui + ':' + k, sp, true); } });
    for (const [key, p] of Object.entries(F.spots)) { const ui = +key.split(':')[0]; p.w = ui === 0 ? Date.now() - p.g * 0.2 : ui === 1 ? Date.now() - p.g * 0.6 : ui === 3 ? Date.now() - p.g - 5 : ui === 4 ? 0 : Date.now() - p.g * 0.3; }
    f.sync(loc); }, [loc, crops]);
  await page.evaluate(async () => { const ps = window.__ps; ps.buyField('veg'); for (let i = 0; i < 80 && ps.hereLoc() !== 'veg'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 300)); });
  await fill('veg', ['lettuce', 'carrots', 'potatoes', 'tomatoes', 'strawberries', 'pumpkins', 'watermelon', 'basil', 'blueberries']); await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, 'veg-garden.png') });
  await page.evaluate(() => { const ps = window.__ps, f = ps.fields(), [x, z] = f.api.spotXZ('veg', 2, 1); const p = ps.W.project(new ps.THREE.Vector3(x, 0.4, z)); ps.handleTap(p.x, p.y); }); await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, 'veg-picker.png') });
  await page.evaluate(() => document.querySelector('#seed-picker [data-act="close-picker"]').click());
  await page.evaluate(async () => { const ps = window.__ps; ps.buyField('farm'); for (let i = 0; i < 80 && ps.hereLoc() !== 'farm'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 300)); });
  await fill('farm', ['wheat', 'corn', 'sunflower', 'soybeans', 'cotton']); await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, 'farm.png') });
  ok('screenshots saved: veg-garden.png, veg-picker.png, farm.png', ['veg-garden.png', 'veg-picker.png', 'farm.png'].every((f) => fs.existsSync(path.join(SHOTS, f))), SHOTS);
  ok('no page errors (screenshots)', errors.length === 0, errors);
  await context.close();
}
await browser.close(); server.close();
console.log(`\n${fails.length ? `FAILED ${fails.length}: ${fails.join(' | ')}` : 'ALL PASS'}`);
process.exit(fails.length ? 1 : 0);
