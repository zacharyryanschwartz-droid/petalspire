// The Farm: crop rows across the whole field + the tractor that replaces the hand Plow and Sickle (Zac: "make beds across the whole area, the tractor
// with planter and plow can replace the hand plow and sickle").
//  · 18 rows in two columns round a centre lane (2 starters, the rest bought: rows 3–8 as before, rows 9–18 stay at the row-8 price), every row has a stable id
//  · the five stations and the tractor sit in the front yard, clear of the rows and reachable by tap; unbought plots show as staked-out plots
//  · old saves: the single column of 8 rows and the old station spots move to the new layout, crops and cooking intact; moved pieces stay where the player put them
//  · the tractor ploughs + plants a row (tap a row, pick a seed) or the whole field, and harvests a row or the whole field; no hand Plow / Sickle on the Farm (Home keeps them)
//  · the camera never re-centers, watering stays per plant, the house ad never covers the dock, the pill or the picker
//   node tests/farm-tractor.mjs      (screenshots: SHOTS=/workspace/petalspire-farm-tractor)
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '/tmp/petalspire-farm-tractor-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(buf); });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const fails = [];
const ok = (name, pass, detail) => { console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + (detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 420) : '')); if (!pass) fails.push(name); };
const HOME_LOTS = { home: true, west: true, east: true, north: true, northwest: true, northeast: true };
async function open(save, hideToasts = true) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(save));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 30000 });
  await page.evaluate((hide) => { document.body.classList.remove('on-title'); document.getElementById('title')?.classList.add('hidden');
    if (hide) { const st = document.createElement('style'); st.textContent = '#tip,.toast,.sprig-tip,.pop{display:none!important}'; document.head.appendChild(st); } }, hideToasts);
  await page.waitForTimeout(500);
  return { context, page, errors };
}
const goto = (page, loc) => page.evaluate(async (loc) => { const ps = window.__ps; for (let i = 0; i < 80 && ps.hereLoc() !== loc; i++) { if (i === 2) ps.travel(loc); await new Promise((r) => setTimeout(r, 100)); } await new Promise((r) => setTimeout(r, 400)); }, loc);
async function click(page, sel) { const el = await page.waitForSelector(sel, { state: 'visible', timeout: 5000 }); const bb = await el.boundingBox(); await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); }
const idle = (page, ms = 20000) => page.evaluate(async (ms) => { const t = window.__ps.fields().api.tractor, t0 = performance.now(); while (t.busy() && performance.now() - t0 < ms) await new Promise((r) => setTimeout(r, 100)); return { busy: t.busy(), ms: Math.round(performance.now() - t0) }; }, ms);
const tapSpot = (page, ui, k) => page.evaluate(async ([ui, k]) => { const ps = window.__ps, f = ps.fields(), [x, z] = f.api.spotXZ('farm', ui, k); const p = ps.W.project(new ps.THREE.Vector3(x, 0.3, z)); ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 250)); }, [ui, k]);
const settle = (page) => page.evaluate(async () => { for (let i = 0; i < 40 && document.getAnimations().some((a) => a.playState === 'running'); i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 350)); });
// the house-ad banner against the dock, the tractor pill, the picker and the panels
const adRead = (page) => page.evaluate(() => {
  const b = document.getElementById('ad-banner'), r = b.getBoundingClientRect(), cs = getComputedStyle(b);
  const shown = !b.classList.contains('hidden') && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  const covers = ['#panel:not(.hidden) .panel-card', '#seed-picker:not(.hidden) .seed-picker-card', '#ftool', '#fdock:not(.hidden)'];
  const open = [], hits = [];
  for (const sel of covers) for (const el of document.querySelectorAll(sel)) { const q = el.getBoundingClientRect(); if (q.width <= 0 || q.height <= 0 || getComputedStyle(el).display === 'none') continue; open.push(sel);
    if (q.left < r.right - 1 && q.right > r.left + 1 && q.top < r.bottom - 1 && q.bottom > r.top + 1) hits.push({ sel, el: [q.top | 0, q.bottom | 0], ad: [r.top | 0, r.bottom | 0] }); }
  return { shown, adsOn: document.body.classList.contains('ads-on'), open, hits };
});
const T0 = Date.now();
const saveA = { v: 3, coins: 900000, wood: 900, jewels: 0, introDone: true, tut: { done: true }, guideDone: true, mapOpen: true,
  lots: { ...HOME_LOTS, orchard: true }, standBuilt: true, marketBuilt: true, marketAvail: true, oshedBuilt: true, barrel: true, marketWelcome: { done: true },
  beds: ['home-0'], tiles: Array(9).fill(null), inv: { seed_lavender: 6 }, owned: { plow: true, sickle: true } };

// ---------------- A: layout, prices, stations ----------------
{
  const { context, page, errors } = await open(saveA);
  await page.evaluate(async () => { const ps = window.__ps; ps.buyField('veg'); for (let i = 0; i < 80 && ps.hereLoc() !== 'veg'; i++) await new Promise((r) => setTimeout(r, 100)); ps.buyField('farm'); for (let i = 0; i < 80 && ps.hereLoc() !== 'farm'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 400)); });
  const a = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), d = await import('./js/data.js'), F = f.api.F('farm'), S = ps.state;
    const start = { n: F.units.length, ids: F.units.map((u) => u.id), pos: F.units.map((u) => [+(u.x - 900).toFixed(2), +u.z.toFixed(2)]), objs: Object.fromEntries(Object.entries(F.objs).map(([k, o]) => [k, [+(o.x - 900).toFixed(2), +o.z.toFixed(2)]])) };
    const prices = []; for (let n = 2; n < 18; n++) prices.push(d.FIELDS.farm.unitPrice(n));
    S.coins = 2e6; S.wood = 2000; let bought = 0; while (f.api.buyUnit('farm')) bought++; const extra = f.api.buyUnit('farm');
    const U = F.units, ids = U.map((u) => u.id);
    let overlap = 0, outside = 0, lane = 0; U.forEach((u, i) => { const rx = u.x - 900; if (Math.abs(rx) - 3.8 < 0.8) lane++; if (Math.abs(rx) + 3.8 + 0.45 > 10.4 || u.z > 0.9 || u.z < -11.4) outside++; U.forEach((v, j) => { if (j > i && Math.abs(u.x - v.x) < 8.5 && Math.abs(u.z - v.z) < 1.2) overlap++; }); });
    return { start, max: d.FIELDS.farm.max, prices: prices.map((p) => p.coins + '/' + p.wood), n: U.length, bought, extra, uniq: new Set(ids).size, allIds: ids.every((i) => /^u\d+$/.test(i)), overlap, outside, lane, left: U.filter((u) => u.x < 900).length, right: U.filter((u) => u.x > 900).length, spots: f.api.allSpots('farm').length }; });
  ok('Farm: starts with 2 rows (front left + front right), each with a stable id', a.start.n === 2 && JSON.stringify(a.start.pos) === JSON.stringify([[-5.1, 0.1], [5.1, 0.1]]) && a.start.ids.every(Boolean) && new Set(a.start.ids).size === 2, a.start);
  ok('Farm: stations and the tractor sit in the front yard in front of the rows (z > 1.5)', Object.values(a.start.objs).every(([x, z]) => z > 1.5 && Math.abs(x) < 9), a.start.objs);
  ok('Farm: the field grows to 18 rows (9 each side of the lane) and no more', a.max === 18 && a.n === 18 && a.bought === 16 && a.extra === false && a.left === 9 && a.right === 9 && a.spots === 144, { max: a.max, n: a.n, bought: a.bought, extra: a.extra, l: a.left, r: a.right, spots: a.spots });
  ok('Farm: every row keeps a unique stable id', a.uniq === 18 && a.allIds, { uniq: a.uniq });
  ok('Farm: rows never overlap each other, stay inside the fence and off the centre lane', a.overlap === 0 && a.outside === 0 && a.lane === 0, { overlap: a.overlap, outside: a.outside, lane: a.lane });
  const want = []; for (let n = 2; n < 18; n++) want.push(5000 * Math.min(n, 8) + '/15');
  ok('Farm pricing: rows 3–8 cost 5,000 × rows owned as before; rows 9–18 stay at the row-8 price (40,000 coins + 15 Wood)', a.prices.join() === want.join() && a.prices[5] === '35000/15' && a.prices[6] === '40000/15' && a.prices[15] === '40000/15', a.prices);
  // every station + the tractor can be tapped (not under the dock or a row)
  const st = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), F = f.api.F('farm'), out = []; f.api.tractor.dock();
    for (const k of ['kettle', 'wheel', 'baler', 'mill', 'windmill', 'tractor']) { const o = F.objs[k]; const p = ps.W.project(new ps.THREE.Vector3(o.x, 0.6, o.z)); const el = document.elementFromPoint(p.x, p.y);
      ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 300)); const pn = document.querySelector('#panel:not(.hidden) .panel-card'); out.push({ k, onCanvas: !!el && (el.tagName === 'CANVAS'), panel: pn ? pn.textContent.trim().slice(0, 30) : null, inView: p.x > 0 && p.x < 390 && p.y > 0 && p.y < 844 }); ps.closePanel(); await new Promise((r) => setTimeout(r, 250)); }
    return out; });
  ok('Farm: every station and the tractor is on screen, tappable and opens its panel', st.every((s) => s.onCanvas && s.inView && s.panel), st);
  // hand tools: gone on the Farm, still at Home
  const hand = await page.evaluate(() => { const d = document.getElementById('tooldock'), rect = d.getBoundingClientRect(), ps = window.__ps; return { hidden: d.classList.contains('hidden') || getComputedStyle(d).display === 'none' || rect.width === 0, owned: !!(ps.state.owned.plow && ps.state.owned.sickle), plow: document.getElementById('tool-plow').getBoundingClientRect().width, sick: document.getElementById('tool-sickle').getBoundingClientRect().width, fdock: !!document.querySelector('#fdock:not(.hidden)') }; });
  ok('Farm: the hand Plow and Sickle are not there (even when owned); the tractor Plant / Harvest dock is', hand.hidden && hand.owned && hand.plow === 0 && hand.sick === 0 && hand.fdock, hand);
  await page.evaluate(async () => { window.__ps.travel('home'); for (let i = 0; i < 60 && window.__ps.hereLoc() !== 'home'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 500)); });
  const home = await page.evaluate(() => { const d = document.getElementById('tooldock'); return { visible: !d.classList.contains('hidden') && getComputedStyle(d).display !== 'none', fdock: !!document.querySelector('#fdock:not(.hidden)') && getComputedStyle(document.getElementById('fdock')).display !== 'none' }; });
  ok('Home keeps its Sickle and Plow and shows no tractor dock', home.visible && !home.fdock, home);
  ok('no page errors (layout)', errors.length === 0, errors);
  await context.close();
}

// ---------------- B: an old save (single column of 8 rows, old station spots) moves to the new field ----------------
{
  const T = Date.now(), fx = 900;
  const oldRow = (r) => ({ x: fx - 0.5, z: +(0.6 - r * 1.4).toFixed(2) });
  const saveB = { ...saveA, loc: 'farm', coins: 90000, lots: { ...HOME_LOTS, orchard: true, veg: true, farm: true },
    unlocked: { wheat: true, corn: true, oats: true }, discovered: { wheat: true, corn: true, oats: true },
    bags: { farm: { fseed_wheat: 7, crop_wheat: 4 } },
    fields: { farm: { units: [oldRow(0), oldRow(1), oldRow(2), oldRow(3), { x: fx + 9.2, z: -9 }],   // four at the old default spots, one moved by the player
      spots: { '0:3': { sp: 'wheat', at: T - 5000, w: T - 4000, g: 60000 }, '2:7': { sp: 'corn', at: T - 5000, w: 0, g: 400000 }, '4:0': { sp: 'oats', at: T - 9000, w: T - 8000, g: 90000 } },
      objs: { kettle: { x: fx - 6.6, z: 2.6 }, wheel: { x: fx - 6.9, z: -1.4 }, baler: { x: fx + 5.6, z: 2.6 }, mill: { x: fx + 3.3, z: 1.1 }, windmill: { x: fx + 7.2, z: -5.6 }, tractor: { x: fx + 1.8, z: 2.8 } },   // the mill was moved by the player
      slots: { kettle: [{ sp: 'corn', at: T - 1000, ms: 50000 }, null] }, harvests: 5, gardener: 0, manager: 0, made: 2 } } };
  const { context, page, errors } = await open(saveB);
  await goto(page, 'farm');
  const m = await page.evaluate(() => { const ps = window.__ps, S = ps.state, F = S.fields.farm; const rel = (o) => [+(o.x - 900).toFixed(2), +o.z.toFixed(2)];
    return { here: ps.hereLoc(), units: F.units.map(rel), ids: F.units.map((u) => u.id), objs: Object.fromEntries(Object.entries(F.objs).map(([k, o]) => [k, rel(o)])), spots: Object.keys(F.spots).sort(), crops: Object.entries(F.spots).map(([k, p]) => k + p.sp).sort(), slot: F.slots.kettle[0] && F.slots.kettle[0].sp, bag: { ...S.bags.farm }, harvests: F.harvests }; });
  ok('old save: rows still at the old default spots move to the new layout in order; a row the player moved stays', JSON.stringify(m.units) === JSON.stringify([[-5.1, 0.1], [5.1, 0.1], [-5.1, -1.2], [5.1, -1.2], [9.2, -9]]), m.units);
  ok('old save: planted crops are kept in the same rows (no lost crops)', m.spots.join() === '0:3,2:7,4:0' && m.crops.join() === '0:3wheat,2:7corn,4:0oats', m);
  ok('old save: every row has a unique id', m.ids.every((i) => /^u\d+$/.test(i)) && new Set(m.ids).size === 5, m.ids);
  ok('old save: stations at the old spots move into the yard; the mill the player moved stays; the cooking batch and the Bag are kept', JSON.stringify(m.objs.kettle) === JSON.stringify([-7, 2.6]) && JSON.stringify(m.objs.tractor) === JSON.stringify([-2.4, 2.7]) && JSON.stringify(m.objs.windmill) === JSON.stringify([7.5, 2.4]) && JSON.stringify(m.objs.mill) === JSON.stringify([3.3, 1.1]) && m.slot === 'corn' && m.bag.fseed_wheat === 7 && m.bag.crop_wheat === 4 && m.harvests === 5, m);
  const again = await page.evaluate(() => { const ps = window.__ps; ps.fields().install(); const F = ps.state.fields.farm; return { n: F.units.length, ids: F.units.map((u) => u.id).join(), x: F.units.map((u) => +(u.x - 900).toFixed(1)).join() }; });
  ok('old save: migrating twice changes nothing', again.n === 5 && again.ids === m.ids.join() && again.x === '-5.1,5.1,-5.1,5.1,9.2', again);
  const grow = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), F = f.api.F('farm'); ps.state.coins = 2e6; ps.state.wood = 900; let n = 0; while (f.api.buyUnit('farm')) n++;
    const ids = F.units.map((u) => u.id); const keep = Object.keys(F.spots).sort().join(); const at = F.units.slice(5).map((u) => +(u.x - 900).toFixed(1) + ',' + u.z.toFixed(1)); return { n, total: F.units.length, uniq: new Set(ids).size, keep, firstNew: at[0] }; });
  ok('old save: buying the remaining rows fills the free plots (first the next free one, 18 in all) without touching the crops', grow.total === 18 && grow.uniq === 18 && grow.keep === '0:3,2:7,4:0' && grow.firstNew === '-5.1,-2.5', grow);
  // harvest the old wheat with the tractor
  const old = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), F = f.api.F('farm'); F.spots['0:3'].w = Date.now() - F.spots['0:3'].g - 10; const before = ps.state.bags.farm.crop_wheat; const ok = f.api.tractor.harvest('farm', 0); return { ok, left: Object.keys(F.spots).sort().join(), got: ps.state.bags.farm.crop_wheat - before }; });
  ok('old save: the tractor harvests an old crop in its migrated row', old.ok && old.left === '2:7,4:0' && old.got > 0, old);
  ok('no page errors (old save)', errors.length === 0, errors);
  await context.close();
}

// ---------------- C: the tractor ----------------
{
  const { context, page, errors } = await open(saveA);
  await page.evaluate(async () => { const ps = window.__ps; ps.buyField('veg'); for (let i = 0; i < 80 && ps.hereLoc() !== 'veg'; i++) await new Promise((r) => setTimeout(r, 100)); ps.buyField('farm'); for (let i = 0; i < 80 && ps.hereLoc() !== 'farm'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 400));
    const S = ps.state, f = ps.fields(); S.coins = 2e6; S.wood = 2000; while (f.api.buyUnit('farm')); for (const c of ['wheat', 'corn', 'oats', 'soybeans', 'cotton', 'sunflower']) S.bags.farm['fseed_' + c] = 400; S.bags.farm.fseed_wheat = 12; f.sync('farm'); });
  // C1: tap an empty spot -> the tractor picker -> a real tap on Wheat sends the tractor down the row
  await tapSpot(page, 0, 3);
  const pk = await page.evaluate(() => { const pk = document.getElementById('seed-picker'), fl = document.querySelector('[data-ffill]'); return { shown: !pk.classList.contains('hidden'), title: pk.querySelector('.ts-head h3').textContent, fillOn: fl?.checked, fillTxt: fl?.closest('label')?.textContent.trim(), ids: [...pk.querySelectorAll('.seed-pick')].map((c) => c.dataset.fieldseed), docks: !!document.querySelector('#fdock:not(.hidden)') }; });
  ok('Farm: tapping an empty row opens the Plow & plant picker (card grid, whole-field box off by default)', pk.shown && /Plow & plant/.test(pk.title) && pk.fillOn === false && /whole field/i.test(pk.fillTxt || '') && pk.ids.includes('wheat') && !pk.docks, pk);
  const ad1 = await settle(page).then(() => adRead(page)); ok('Plow & plant picker open: the ad banner does not overlap it', ad1.shown && ad1.open.includes('#seed-picker:not(.hidden) .seed-picker-card') && ad1.hits.length === 0, ad1);
  await click(page, '[data-fieldseed="wheat"]');
  const run1 = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), F = f.api.F('farm'), t = f.api.tractor, home = { ...F.objs.tractor }, rowZ = F.units[0].z;
    let tr = null; ps.W.scene.traverse((o) => { if (o.userData && o.userData.obj === 'tractor') tr = o; });
    const dataNow = { spots: Object.keys(F.spots).length, row0: Object.keys(F.spots).filter((k) => k.startsWith('0:')).length, seeds: ps.state.bags.farm.fseed_wheat, busy: t.busy() };
    let minDz = 9, minX = 1e9, maxX = -1e9, lifted = true; const t0 = performance.now();
    while (t.busy() && performance.now() - t0 < 20000) { await new Promise((r) => setTimeout(r, 60)); minDz = Math.min(minDz, Math.abs(tr.position.z - rowZ)); minX = Math.min(minX, tr.position.x); maxX = Math.max(maxX, tr.position.x); }
    return { dataNow, secs: Math.round(performance.now() - t0), rowX: F.units[0].x, minDz: +minDz.toFixed(2), minX: +minX.toFixed(1), maxX: +maxX.toFixed(1), end: [+(tr.position.x - home.x).toFixed(2), +(tr.position.z - home.z).toFixed(2), +tr.rotation.y.toFixed(2)], spots: Object.keys(F.spots).length, seeds: ps.state.bags.farm.fseed_wheat }; });
  ok('Tractor: picking a seed plants the whole row at once in the data (save-safe) and the tractor starts driving', run1.dataNow.row0 === 8 && run1.dataNow.spots === 8 && run1.dataNow.seeds === 4 && run1.dataNow.busy, run1.dataNow);
  ok('Tractor: it drives along that row (rides on the row line, both ways) and parks back at its home spot', run1.minDz < 0.12 && run1.minX < run1.rowX - 2 && run1.maxX > run1.rowX + 2 && run1.end[0] === 0 && run1.end[1] === 0 && run1.end[2] === 0 && run1.secs < 9000, run1);
  // C2: the dock -> a seed (whole-field box off) -> the pill; tap a row; Done
  await page.evaluate(() => window.__ps.fields().api.tractor.dock());
  await click(page, '[data-fdock="plant"]'); await page.waitForTimeout(400);
  await page.evaluate(() => { const f = document.querySelector('[data-ffill]'); if (f && f.checked) f.click(); });
  await click(page, '[data-fieldseed="soybeans"]'); await page.waitForTimeout(400);
  const pill = await page.evaluate(() => { const el = document.getElementById('ftool'), q = el && el.getBoundingClientRect(); return { txt: el && el.textContent.replace(/\s+/g, ' '), btns: el ? [...el.querySelectorAll('[data-ft]')].map((b) => b.dataset.ft) : [], dock: !!document.querySelector('#fdock:not(.hidden)') && getComputedStyle(document.getElementById('fdock')).display !== 'none', picker: !document.getElementById('seed-picker').classList.contains('hidden'), h: q && Math.round(q.height), tool: window.__ps.fields().api.tractor.tool() }; });
  ok('Tractor: after picking a seed the Plant pill asks for a row (Whole field / Change / Done); the dock steps aside', /Soybeans/.test(pill.txt || '') && /tap a row/.test(pill.txt) && pill.btns.join() === 'field,change,done' && !pill.dock && !pill.picker && pill.tool?.kind === 'plant', pill);
  const ad2 = await adRead(page); ok('Tractor pill: the ad banner stays clear below it', ad2.shown && ad2.open.includes('#ftool') && ad2.hits.length === 0, ad2);
  await page.screenshot({ path: path.join(SHOTS, 'tractor-pill.png') });
  await tapSpot(page, 3, 2); const r3 = await idle(page);
  const row3 = await page.evaluate(() => { const F = window.__ps.fields().api.F('farm'); return { n: Object.keys(F.spots).filter((k) => k.startsWith('3:')).length, sp: F.spots['3:0']?.sp, total: Object.keys(F.spots).length, pill: !!document.getElementById('ftool') }; });
  ok('Tractor: tapping a row in Plant mode plants that row with the chosen seed and keeps the pill up for the next row', row3.n === 8 && row3.sp === 'soybeans' && row3.total === 16 && row3.pill, { ...row3, r3 });
  await click(page, '#ftool [data-ft="done"]'); await page.waitForTimeout(300);
  const done = await page.evaluate(() => ({ pill: !!document.getElementById('ftool'), dock: !!document.querySelector('#fdock:not(.hidden)') && getComputedStyle(document.getElementById('fdock')).display !== 'none' }));
  ok('Tractor: Done puts the pill away and brings the dock back', !done.pill && done.dock, done);
  // C3: whole field from the dock; one row already planted stays as it is
  await page.evaluate(() => { const F = window.__ps.fields().api.F('farm'); window.__ps.fields().api.plant('farm', '1:0', 'oats', true); });
  await click(page, '[data-fdock="plant"]'); await page.waitForTimeout(400);
  await page.evaluate(() => { const f = document.querySelector('[data-ffill]'); if (f && !f.checked) f.click(); });
  const camBefore = await page.evaluate(() => { const c = window.__ps.W.ctl; c.target.x += 1.5; c.moved = true; window.__ps.W.updateCamera(); return [c.target.x, c.target.z, c.zoom, c.az]; });
  await click(page, '[data-fieldseed="corn"]');
  const w1 = await page.evaluate(() => { const ps = window.__ps, F = ps.fields().api.F('farm'); return { total: Object.keys(F.spots).length, busy: ps.fields().api.tractor.busy(), corn: Object.values(F.spots).filter((p) => p.sp === 'corn').length, oats: Object.values(F.spots).filter((p) => p.sp === 'oats').length, soy: Object.values(F.spots).filter((p) => p.sp === 'soybeans').length, wheat: Object.values(F.spots).filter((p) => p.sp === 'wheat').length, seedsLeft: ps.state.bags.farm.fseed_corn }; });
  ok('Tractor: "Plant the whole field" fills every empty spot of every row at once (data first) and leaves planted rows alone', w1.total === 144 && w1.busy && w1.oats === 1 && w1.soy === 8 && w1.wheat === 8 && w1.corn === 144 - 17 && w1.seedsLeft === 400 - 127, w1);
  const r4 = await idle(page, 30000);
  ok('Tractor: the whole-field drive is short (about 12 s at most) and then the tractor is free again', !r4.busy && r4.ms < 14500, r4);
  const camAfter = await page.evaluate(() => { const c = window.__ps.W.ctl; return [c.target.x, c.target.z, c.zoom, c.az]; });
  ok('Tractor: the camera never re-centers while it works', JSON.stringify(camBefore) === JSON.stringify(camAfter), { camBefore, camAfter });
  await page.evaluate(() => { const c = window.__ps.W.ctl; c.target.x -= 1.5; window.__ps.W.updateCamera(); });   // back to the arrival view for the screenshots below
  const busyTap = await page.evaluate(() => { const f = window.__ps.fields().api; return f.tractor.plant('farm', 'wheat', 'field') === false; });
  ok('Tractor: nothing left to plant → no job, no seeds spent', busyTap, null);
  // C4: watering stays per plant; the Gardener still works the whole 18-row field
  const wat = await page.evaluate(async () => { const ps = window.__ps, f = ps.fields(), F = f.api.F('farm'); const dry = Object.values(F.spots).filter((p) => !p.w).length; await ps.fields().tapAt('farm', ...f.api.spotXZ('farm', 5, 2)); const after = Object.values(F.spots).filter((p) => !p.w).length;
    ps.state.coins = 1e6; f.api.hire('farm', 'gardener'); f.api.workStep('farm'); return { dry, afterTap: after, afterGardener: Object.values(F.spots).filter((p) => !p.w).length, total: Object.keys(F.spots).length }; });
  ok('Watering stays per plant (one tap = one plant); the Gardener waters all 144', wat.dry === 144 && wat.afterTap === 143 && wat.afterGardener === 0 && wat.total === 144, wat);
  // C5: harvest: dock -> pill with the ripe count -> tap a row -> Whole field
  await page.evaluate(() => { const F = window.__ps.fields().api.F('farm'); F.gardener = 0; for (const p of Object.values(F.spots)) { p.w = Date.now() - p.g - 50; } });   // the Gardener's shift is over, so only the tractor harvests
  await page.waitForTimeout(300); await page.evaluate(() => window.__ps.fields().api.tractor.dock());
  const bagBefore = await page.evaluate(() => ({ ...window.__ps.state.bags.farm }));
  await click(page, '[data-fdock="harvest"]'); await page.waitForTimeout(400);
  const hp = await page.evaluate(() => { const el = document.getElementById('ftool'); return { txt: el && el.textContent.replace(/\s+/g, ' '), btns: el ? [...el.querySelectorAll('[data-ft]')].map((b) => b.dataset.ft) : [], tool: window.__ps.fields().api.tractor.tool() }; });
  ok('Tractor: Harvest shows a pill with the ripe count and Whole field / Done', /Tractor harvesting/.test(hp.txt || '') && /144 ripe/.test(hp.txt) && hp.btns.join() === 'field,done' && hp.tool?.kind === 'harvest', hp);
  const ad3 = await adRead(page); ok('Harvest pill: the ad banner stays clear below it', ad3.shown && ad3.hits.length === 0 && ad3.open.includes('#ftool'), ad3);
  await page.screenshot({ path: path.join(SHOTS, 'tractor-harvest-pill.png') });
  await tapSpot(page, 2, 4); await idle(page);
  const h1 = await page.evaluate(() => { const ps = window.__ps, F = ps.fields().api.F('farm'); return { total: Object.keys(F.spots).length, row2: Object.keys(F.spots).filter((k) => k.startsWith('2:')).length, pill: /136 ripe/.test(document.getElementById('ftool')?.textContent || '') }; });
  ok('Tractor: tapping a row in Harvest mode cuts every ripe crop in that row only', h1.total === 136 && h1.row2 === 0 && h1.pill, h1);
  await click(page, '#ftool [data-ft="field"]'); const h2d = await page.evaluate(() => ({ spots: Object.keys(window.__ps.fields().api.F('farm').spots).length, busy: window.__ps.fields().api.tractor.busy() }));
  const h2 = await idle(page, 30000); await page.waitForTimeout(400);
  const h2e = await page.evaluate(() => { const ps = window.__ps, B = ps.state.bags.farm; return { spots: Object.keys(ps.fields().api.F('farm').spots).length, pill: !!document.getElementById('ftool'), dock: !!document.querySelector('#fdock:not(.hidden)') && getComputedStyle(document.getElementById('fdock')).display !== 'none', goods: ['crop_wheat', 'crop_corn', 'crop_oats', 'crop_soybeans', 'crop_cotton'].map((k) => B[k] || 0), harvests: ps.state.stats.fieldHarvests }; });
  ok('Tractor: Whole field harvests everything ripe at once; goods land in the Farm Bag; the pill closes itself and the dock returns', h2d.spots === 0 && h2d.busy && !h2.busy && h2.ms < 14500 && h2e.spots === 0 && !h2e.pill && h2e.dock && h2e.goods.some((n) => n > 0) && h2e.harvests >= 144, { h2d, h2, h2e });
  const h3 = await page.evaluate(() => window.__ps.fields().api.tractor.harvest('farm', 'field'));
  ok('Tractor: nothing ripe → no job', h3 === false, h3);
  ok('no page errors (tractor)', errors.length === 0, errors);
  await context.close();
}

// ---------------- D: screenshots (390×844) ----------------
{
  const { context, page, errors } = await open(saveA);
  await page.evaluate(async () => { const ps = window.__ps; ps.buyField('veg'); for (let i = 0; i < 80 && ps.hereLoc() !== 'veg'; i++) await new Promise((r) => setTimeout(r, 100)); ps.buyField('farm'); for (let i = 0; i < 80 && ps.hereLoc() !== 'farm'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 500)); });
  const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  await shot('farm-start');
  await page.evaluate(() => { const ps = window.__ps, S = ps.state, f = ps.fields(); S.coins = 2e6; S.wood = 2000; while (f.api.buyUnit('farm')); for (const c of ['wheat', 'corn', 'oats', 'soybeans', 'cotton', 'sunflower']) S.bags.farm['fseed_' + c] = 999; f.sync('farm'); });
  await shot('farm-full');
  await page.evaluate(() => window.__ps.fields().api.tractor.dock()); await click(page, '[data-fdock="plant"]'); await page.waitForTimeout(500); await settle(page); await shot('tractor-picker');
  await page.evaluate(() => { const f = document.querySelector('[data-ffill]'); if (f && !f.checked) f.click(); }); await click(page, '[data-fieldseed="wheat"]');
  await page.waitForTimeout(2600); await page.screenshot({ path: path.join(SHOTS, 'tractor-mid.png') });
  await idle(page, 30000);
  await page.evaluate(() => { const ps = window.__ps, F = ps.fields().api.F('farm'); const m = ['wheat', 'corn', 'sunflower', 'soybeans', 'cotton']; let i = 0; for (const [key, p] of Object.entries(F.spots)) { const ui = +key.split(':')[0]; p.sp = m[ui % m.length]; const q = ui % 4; p.w = Date.now() - (q === 0 ? p.g + 5 : q === 1 ? p.g * 0.55 : q === 2 ? p.g * 0.2 : p.g + 5); } ps.fields().sync('farm'); });
  await shot('farm-planted');
  ok('screenshots written', ['farm-start', 'farm-full', 'tractor-picker', 'tractor-mid', 'farm-planted', 'tractor-pill', 'tractor-harvest-pill'].every((n) => fs.existsSync(path.join(SHOTS, n + '.png'))), SHOTS);
  ok('no page errors (screenshots)', errors.length === 0, errors);
  await context.close();
}

console.log('(' + Math.round((Date.now() - T0) / 1000) + ' s)');
await browser.close(); server.close();
if (fails.length) { console.log('\nFAILED ' + fails.length + ': ' + fails.join(' | ')); process.exit(1); }
console.log('\nALL PASSED');
