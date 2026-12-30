// Vegetable Garden and Farm while the player is away:
//  · irrigation pours during the closed time are dated when the water was there (as Home irrigation does), so crops grow while away
//  · a hired Gardener / Market Manager keeps working while away until the shift ends (as Home / Orchard workers do)
//  · a reload right after coming back does not pay the closed time twice
//  · the Gardener's Pocket Watch makes field hires last longer, as its card says
//   node tests/field-time-away.mjs
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(buf); });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const fails = [];
const ok = (name, pass, detail) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500) : ''}`); if (!pass) fails.push(name); };
const HOME_LOTS = { home: true, west: true, east: true, north: true, northwest: true, northeast: true };
const AWAY = 20 * 60000;
function farmSave({ gardener = false, irrig = [0, 1], away = AWAY, watch = false } = {}) {
  const now = Date.now(), t0 = now - away;
  const spots = {}; for (let u = 0; u < 2; u++) for (let k = 0; k < 8; k++) spots[u + ':' + k] = { sp: 'wheat', at: t0 - 60000, w: 0, g: 66000 };
  const s = { v: 3, build: '0.8.8', barrels: { home: { w: 12, at: Date.now(), lv: 1 } }, irrigBeds: [], retiredBackwoods: { done: true }, coins: 50000, wood: 500, jewels: 0, introDone: true, tut: { done: true }, guideDone: true, mapOpen: true, savedAt: t0,
    standBuilt: true, marketBuilt: true, marketAvail: true, oshedBuilt: true, barrel: true, marketWelcome: { done: true },
    beds: ['home-0'], tiles: Array(9).fill(null), inv: { seed_lavender: 6 },
    loc: 'farm', lots: { ...HOME_LOTS, orchard: true, veg: true, farm: true }, unlocked: { wheat: true, corn: true, oats: true },
    bags: { farm: { fseed_wheat: 200, crop_wheat: 0 } },
    fields: { farm: { units: [{ x: 894.9, z: 0.1, id: 'u1' }, { x: 905.1, z: 0.1, id: 'u2' }], unitSeq: 2, spots, slots: {}, objs: {}, harvests: 0,
      gardener: gardener ? now + 60 * 60000 : 0, manager: 0, made: 0, irrig, water: { w: 12, lv: 1, at: t0 }, barrelGiven: true } } };
  if (watch) { s.owned = { pocketwatch: true }; s.gf = [{ key: 'gf-pw', id: 'pocketwatch', x: 0, z: -4, r: 0, lot: 'home' }]; s.cards = { pocketwatch: { n: 1, lv: 1 } }; }
  return s;
}
async function load(save) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((raw) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('petalspire.v03', raw); sessionStorage.setItem('seeded', '1'); } try { window.__seedSavedAt = JSON.parse(localStorage.getItem('petalspire.v03')).savedAt; } catch {} }, JSON.stringify(save));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 60000 });
  const awayMin = await page.evaluate(() => +((Date.now() - window.__seedSavedAt) / 60000).toFixed(1));
  await page.evaluate(() => { document.body.classList.remove('on-title'); document.getElementById('title')?.classList.add('hidden'); });
  await page.waitForTimeout(1500);
  return { context, page, errors, awayMin };
}
const read = (page) => page.evaluate(() => { const ps = window.__ps, api = ps.fields().api, f = api.F('farm'), S = ps.state; const st = { dry: 0, growing: 0, ripe: 0 }; const ages = [];
  for (const p of Object.values(f.spots)) { const s = api.stage(p); if (s === 0) st.dry++; else if (s === 3) st.ripe++; else st.growing++; if (p.w) ages.push(Math.round((Date.now() - p.w) / 1000)); }
  return { spots: Object.keys(f.spots).length, ...st, minWaterAgeS: ages.length ? Math.min(...ages) : null, water: f.water?.w, wheat: S.bags?.farm?.crop_wheat || 0, seeds: S.bags?.farm?.fseed_wheat || 0, harvests: f.harvests || 0 }; });
async function reload(page) {
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 60000 });
  await page.evaluate(() => { document.body.classList.remove('on-title'); document.getElementById('title')?.classList.add('hidden'); });
  await page.waitForTimeout(1500);
}

// A: irrigation only, 20 minutes away
{
  const { context, page, errors, awayMin } = await load(farmSave({ irrig: [0, 1] }));
  const a = await read(page);
  ok('the game saw about 20 minutes away', awayMin > 19 && awayMin < 21, { awayMin });
  ok('irrigation: crops watered during the absence have grown (ripe or well along), not just started', a.ripe + 0 >= 12 && a.minWaterAgeS > 600, a);
  await reload(page);
  const b = await read(page);
  ok('irrigation: reload right after return does not change the crops or bag', b.wheat === a.wheat && b.spots === a.spots, { before: a, after: b });
  ok('no page errors (irrigation)', errors.length === 0, errors);
  await context.close();
}
// B: Gardener hired, no irrigation, dry wheat, 20 minutes away
{
  const { context, page, errors, awayMin } = await load(farmSave({ gardener: true, irrig: [] }));
  const a = await read(page);
  ok('the game saw about 20 minutes away (Gardener)', awayMin > 19 && awayMin < 21, { awayMin });
  ok('Gardener: worked while away (watered, harvested and replanted), so wheat is in the Farm Bag', a.wheat > 0 && a.harvests > 0, a);
  await reload(page);
  const b = await read(page);
  ok('Gardener: reload right after return does not harvest again', b.wheat === a.wheat && b.harvests === a.harvests, { before: a, after: b });
  ok('no page errors (Gardener)', errors.length === 0, errors);
  await context.close();
}
// C: Pocket Watch placed, hire a Gardener at the Farm
{
  const { context, page, errors } = await load(farmSave({ away: 0, watch: true }));
  const h = await page.evaluate(() => { const ps = window.__ps; ps.fields().api.hire('farm', 'gardener'); return (ps.state.fields.farm.gardener - Date.now()) / 3600e3; });
  ok("Pocket Watch Lv1: a Farm Gardener hire lasts 6 h 10 min", Math.abs(h - (6 + 10 / 60)) < 0.02, { hours: +h.toFixed(3) });
  ok('no page errors (Pocket Watch)', errors.length === 0, errors);
  await context.close();
}
// D: old save without field water data still loads
{
  const s = farmSave({ away: 0 }); delete s.fields.farm.water; delete s.fields.farm.irrig; delete s.savedAt;
  const { context, page, errors } = await load(s);
  const a = await read(page);
  ok('old save without savedAt / barrel data loads', a.spots === 16, a);
  ok('no page errors (old save)', errors.length === 0, errors);
  await context.close();
}
await browser.close(); server.close();
console.log(fails.length ? `FAILED ${fails.length}: ${fails.join(' | ')}` : 'ALL PASS');
process.exit(fails.length ? 1 : 0);
