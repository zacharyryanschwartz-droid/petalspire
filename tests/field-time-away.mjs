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

// ---------- Vegetable Garden and longer absences ----------
const D = await import('../js/data.js');
const HOUR = 3600e3;
const BED_AT = [[-2.6, -0.6], [2.6, -0.6], [-6.4, -0.6], [6.4, -0.6], [-2.6, -4.6], [2.6, -4.6], [-6.4, -4.6], [6.4, -4.6]];
function vegSave(away, { beds = 2, irrig = false } = {}) {
  const s = farmSave({ away, irrig: [] });
  delete s.fields.farm;
  s.lots.farm = false; s.loc = 'veg'; s.unlocked.lettuce = true;
  s.bags = { veg: { fseed_lettuce: 200, crop_lettuce: 0, prod_lettuce: 0 } };
  const units = BED_AT.slice(0, beds).map(([x, z]) => ({ x: 600 + x, z }));
  const spots = {};
  for (let u = 0; u < beds; u++) for (let k = 0; k < 9; k++) spots[u + ':' + k] = { sp: 'lettuce', at: s.savedAt - 60000, w: 0, g: 60000 };
  s.fields.veg = { units, spots, slots: { kitchen: [null, null, null] }, objs: {}, harvests: 0, gardener: 0, manager: 0, made: 0,
    irrig: irrig ? units.map((_, i) => i) : [], water: { w: 0, lv: 1, at: s.savedAt }, barrelGiven: true };
  return s;
}
const fieldState = (page) => page.evaluate(() => {
  const S = window.__ps.state;
  const out = { watered: S.stats.watered || 0, planted: S.stats.fieldPlanted || 0, fields: {} };
  for (const [loc, f] of Object.entries(S.fields)) {
    const b = S.bags[loc] || {};
    const plants = Object.values(f.spots);
    out.fields[loc] = {
      spots: plants.length, dry: plants.filter((p) => !p.w).length, watered: plants.filter((p) => p.w).length,
      water: f.water.w, harvests: f.harvests, made: f.made,
      seed: Object.entries(b).filter(([k]) => k.startsWith('fseed_')).reduce((n, [, v]) => n + v, 0),
      crop: Object.entries(b).filter(([k]) => k.startsWith('crop_')).reduce((n, [, v]) => n + v, 0),
      prod: Object.entries(b).filter(([k]) => k.startsWith('prod_')).reduce((n, [, v]) => n + v, 0),
      waterTimes: plants.filter((p) => p.w).map((p) => p.w),
      plantTimes: plants.map((p) => p.at),
      slots: JSON.parse(JSON.stringify(f.slots)),
      gardener: f.gardener, manager: f.manager,
    };
  }
  return out;
});
const goods = (s) => Object.fromEntries(Object.entries(s.fields).map(([l, f]) => [l, { spots: f.spots, dry: f.dry, harvests: f.harvests, made: f.made, seed: f.seed, crop: f.crop, prod: f.prod, slots: f.slots }]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const brief = (s) => Object.fromEntries(Object.entries(s.fields).map(([l, f]) => [l, { spots: f.spots, dry: f.dry, water: f.water, harvests: f.harvests, made: f.made, seed: f.seed, crop: f.crop, prod: f.prod }]));

// E: Vegetable Garden, irrigation only, empty barrel and not enough water for every plant
{
  const s = vegSave(3 * 60000, { irrig: true });
  const { context, page, errors } = await load(s);
  const a = await fieldState(page), f = a.fields.veg;
  const elapsed = Date.now() - s.savedAt;
  const available = Math.floor(elapsed / (D.WATER_REGEN_S * 1000));
  ok('Vegetable Garden: an empty barrel refills and irrigates while away', f.watered >= 5 && f.waterTimes.every((w) => w > s.savedAt && w <= Date.now()), brief(a));
  ok('Vegetable Garden: irrigation uses only the water the barrel made', f.water >= 0 && f.water <= 12 && f.watered + f.water <= available &&
    f.watered + f.water >= 5 && f.dry > 0 && a.watered === f.watered, { ...brief(a), available, watered: a.watered });
  await reload(page);
  const b = await fieldState(page), g = b.fields.veg;
  const elapsed2 = Date.now() - s.savedAt;
  ok('Vegetable Garden: reloading does not create or overspend barrel water', g.water >= 0 && g.water <= 12 &&
    g.watered + g.water <= Math.floor(elapsed2 / (D.WATER_REGEN_S * 1000)) && g.watered + g.water >= f.watered + f.water &&
    b.watered === g.watered, { ...brief(b), elapsed2, watered: b.watered });
  ok('no page errors (Vegetable Garden irrigation)', errors.length === 0, errors);
  await context.close();
}

// F: Vegetable Garden with both helpers and irrigation
{
  const s = vegSave(AWAY, { beds: 2, irrig: true });
  // Shifts are already over when the player returns, so live ticks cannot add more work.
  s.fields.veg.gardener = Date.now() - 30000;
  s.fields.veg.manager = Date.now() - 30000;
  const { context, page, errors } = await load(s);
  const a = await fieldState(page), f = a.fields.veg;
  const pending = (f.slots.kitchen || []).filter(Boolean).length;
  ok('Vegetable Garden: hired helpers harvested, replanted and cooked while away', f.harvests >= 18 && f.made > 0 && f.prod === f.made &&
    (await page.evaluate(() => window.__ps.state.stats.fieldPlanted || 0)) > 0, brief(a));
  ok('Vegetable Garden: harvested lettuce matches the bag and the Kitchen', f.crop + 3 * (f.made + pending) >= 2 * f.harvests &&
    f.crop + 3 * (f.made + pending) <= 3 * f.harvests, { ...brief(a), pending });
  ok('Vegetable Garden: shared barrel water stays within what was generated', f.water >= 0 && f.water <= 12, brief(a));
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('petalspire.v03')));
  ok('Vegetable Garden: the returned save records the harvests and the new time', persisted.fields.veg.harvests === f.harvests &&
    persisted.savedAt >= s.savedAt + AWAY, { harvests: persisted.fields.veg.harvests, savedAt: persisted.savedAt });
  await reload(page);
  const b = await fieldState(page);
  ok('Vegetable Garden: reload does not harvest, plant or cook anything again', same(goods(a), goods(b)), { before: brief(a), after: brief(b) });
  ok('no page errors (Vegetable Garden helpers)', errors.length === 0, errors);
  await context.close();
}

// G: both 6-hour hires expire during a 12-hour absence.
// The Farm Manager ends an hour later, to cover helpers whose shifts do not match.
{
  const away = 12 * HOUR;
  const s = vegSave(away, { beds: 2 });
  const t0 = s.savedAt, end = t0 + D.WORKER.shiftH * HOUR;
  const f = s.fields.veg;
  f.gardener = end; f.manager = 0;
  const crop = (ripeAt) => ({ sp: 'lettuce', at: t0 - 60000, w: t0 - 1, g: ripeAt - (t0 - 1) });
  f.spots = {
    '0:0': crop(t0 + 30 * 60000),       // ripe early in the shift
    '0:1': crop(end - 30000),           // ripe in the last partial step of the shift
    '0:2': crop(end + 60000),           // ripe shortly after the Gardener leaves
    '0:3': crop(end + 3 * HOUR),        // ripe long after
    '0:4': { sp: 'carrots', at: t0, w: 0, g: 64000 },
  };
  s.unlocked.carrots = true;
  s.bags.veg.fseed_lettuce = 0;
  f.spots['1:0'] = { sp: 'carrots', at: t0, w: 0, g: 64000 };   // repeated harvests throughout the shift
  s.bags.veg.fseed_carrots = 1000;

  // Farm: the Manager works until one hour after the Vegetable Garden Gardener leaves.
  const farm = farmSave({ away, irrig: [0, 1] });
  s.lots.farm = true;
  s.fields.farm = farm.fields.farm;
  s.bags.farm = { fseed_wheat: 0, crop_wheat: 0 };
  // Align timestamps with the Vegetable Garden save.
  const shift = t0 - farm.savedAt;
  for (const p of Object.values(s.fields.farm.spots)) p.at += shift;
  s.fields.farm.water.at = t0;
  s.fields.farm.gardener = 0;
  const managerEnd = end + HOUR;
  s.fields.farm.manager = managerEnd;
  const ms = D.CROPS.wheat.make.st;
  s.fields.farm.slots = { [ms]: [
    { sp: 'wheat', at: t0, ms: 20 * 60000 },
    { sp: 'wheat', at: t0, ms: managerEnd - t0 - 30000 },
    { sp: 'wheat', at: t0, ms: 9 * HOUR },
  ] };

  const { context, page, errors } = await load(s);
  const a = await fieldState(page), v = a.fields.veg, fm = a.fields.farm;
  const spots = await page.evaluate(() => JSON.parse(JSON.stringify(window.__ps.state.fields.veg.spots)));
  ok('12 h away: Vegetable Garden Gardener harvests during its 6 h shift, including its last moments', spots['0:0']?.sp === 'lettuce' && spots['0:1']?.sp === 'lettuce' &&
    spots['0:0'].at >= t0 + 30 * 60000 && spots['0:1'].at === end - 1, { spots, end });
  ok('12 h away: crops that ripened after the Gardener left remain unharvested', ['0:2', '0:3'].every((k) => spots[k] && spots[k].at === t0 - 60000 && Date.now() >= spots[k].w + spots[k].g), spots);
  const mill = fm.slots[ms] || [];
  ok('12 h away: Farm Manager collects until its own later shift ends and no longer', fm.made === 2 && !mill[0] && !mill[1] &&
    fm.prod === 2 && mill[2]?.ms === 9 * HOUR && fm.harvests === 0, brief(a));
  ok('12 h away: Vegetable Garden Gardener stops repeated work at the end of its shift', v.harvests > 4 && v.harvests <= 2 + 4 * 91 &&
    v.plantTimes.every((t) => t < end) && v.waterTimes.filter((t) => t >= end).length === 0, brief(a));
  ok('12 h away: both barrels stay within capacity', [v, fm].every((x) => x.water >= 0 && x.water <= 12), brief(a));
  await reload(page);
  const b = await fieldState(page);
  ok('12 h away: reload does not pay expired helpers or collect anything again', same(goods(a), goods(b)), { before: brief(a), after: brief(b) });
  const h = await page.evaluate(() => {
    const ps = window.__ps, before = ps.state.coins;
    const hired = ps.fields().api.hire('veg', 'gardener');
    const again = ps.fields().api.hire('veg', 'gardener');
    return { hired, again, paid: before - ps.state.coins, hours: (ps.state.fields.veg.gardener - Date.now()) / 3600e3 };
  });
  ok('an expired Vegetable Garden hire can be replaced once, paying only for the new hire', h.hired && !h.again && h.paid === D.WORKER.hire && Math.abs(h.hours - D.WORKER.shiftH) < 0.02, h);
  ok('no page errors (expired hires)', errors.length === 0, errors);
  await context.close();
}

// H: a year away, with full Vegetable Garden and Farm
{
  const away = 365 * 24 * HOUR;
  const s = vegSave(away, { beds: 8, irrig: true });
  const t0 = s.savedAt;
  s.fields.veg.gardener = t0 + 6 * HOUR;
  s.fields.veg.manager = t0 + 6 * HOUR;
  s.bags.veg.fseed_lettuce = 5000;
  const farm = farmSave({ away, irrig: [] });
  s.lots.farm = true;
  const ff = farm.fields.farm;
  ff.units = Array.from({ length: 18 }, (_, i) => ({ x: 900 + (i % 2 ? 1 : -1) * 5.1, z: 0.1 - Math.floor(i / 2) * 1.3, id: 'u' + (i + 1) }));
  ff.unitSeq = 18;
  ff.spots = {};
  for (let u = 0; u < 18; u++) for (let k = 0; k < 8; k++) ff.spots[u + ':' + k] = { sp: 'wheat', at: t0 - 60000, w: 0, g: D.CROPS.wheat.growS * 1000 };
  ff.irrig = ff.units.map((_, i) => i);
  ff.water = { w: 12, lv: 1, at: t0 };
  ff.gardener = t0 + 6 * HOUR; ff.manager = t0 + 6 * HOUR;
  s.fields.farm = ff;
  s.bags.farm = { fseed_wheat: 5000, crop_wheat: 0 };

  const started = Date.now();
  const { context, page, errors } = await load(s);
  const loadMs = Date.now() - started;
  const a = await fieldState(page);
  ok('a year away: the game loads without a long freeze', loadMs < 60000, { loadMs });
  ok('a year away: both fields worked only during their shifts', Object.entries(a.fields).every(([l, f]) =>
    f.harvests > 0 && f.plantTimes.every((t) => t < t0 + 6 * HOUR) &&
    f.harvests <= (l === 'veg' ? 72 : 144) * 181), brief(a));
  ok('a year away: barrels and bags never go negative and barrels do not overflow', Object.values(a.fields).every((f) =>
    f.water >= 0 && f.water <= 12 && f.seed >= 0 && f.crop >= 0 && f.prod >= 0), brief(a));
  await reload(page);
  const b = await fieldState(page);
  ok('a year away: reload does not repeat the work', same(goods(a), goods(b)), { before: brief(a), after: brief(b) });

  // Replay another full year directly to measure the catch-up itself, with hires still running at its start.
  const direct = await page.evaluate((away) => {
    const ps = window.__ps, S = ps.state, to = Date.now(), from = to - away;
    for (const f of Object.values(S.fields)) {
      f.gardener = from + away;   // still hired for the whole absence: the worst case for the step limit
      f.manager = from + away;
      f.water = { w: 0, lv: 1, at: from };
    }
    const t = performance.now();
    const steps = ps.fields().catchUp(from, to);
    return { steps, ms: Math.round(performance.now() - t) };
  }, away);
  ok('a year away with helpers always hired: catch-up stops at its step limit', direct.steps <= 2001 && direct.steps > 0, direct);
  ok('a year away with helpers always hired: catch-up finishes in under 10 seconds', direct.ms < 10000, direct);
  ok('no page errors (a year away)', errors.length === 0, errors);
  await context.close();
}
await browser.close(); server.close();
console.log(fails.length ? `FAILED ${fails.length}: ${fails.join(' | ')}` : 'ALL PASS');
process.exit(fails.length ? 1 : 0);
