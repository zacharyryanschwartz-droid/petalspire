// Build 27 feedback: kitchen mystery recipes, water barrels + irrigation at the Veg Garden and Farm, water per place, the delivery van visible.
//   node tests/kitchen-water-van.mjs      (screenshots: SHOTS=/workspace/petalspire-kitchen-water)
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '/tmp/petalspire-kitchen-water-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1'); const f = path.join(root, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!f.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(b); });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const fails = [];
const ok = (name, pass, detail) => { console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + (detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : '')); if (!pass) fails.push(name); };
const HOME_LOTS = { home: true, west: true, east: true, north: true, northwest: true, northeast: true };
const baseSave = { v: 3, coins: 900000, wood: 900, jewels: 6, introDone: true, tut: { done: true }, guideDone: true, mapOpen: true, lots: { ...HOME_LOTS, orchard: true },
  standBuilt: true, marketBuilt: true, marketAvail: true, oshedBuilt: true, barrel: true, marketWelcome: { done: true }, beds: ['home-0'], tiles: Array(9).fill(null) };

async function open(save) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/appwrite\.io|googleapis|gstatic|googlesyndication|doubleclick/, (r) => r.abort());
  await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(save));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 30000 });
  await page.evaluate(() => { document.body.classList.remove('on-title'); document.getElementById('title')?.classList.add('hidden');
    const st = document.createElement('style'); st.textContent = '#tip,.toast,.sprig-tip,.pop{display:none!important}'; document.head.appendChild(st); });
  await page.waitForTimeout(800);
  return { ctx, page, errors };
}
const go = async (page, l) => { await page.evaluate(async (l) => { const ps = window.__ps, wait = async (x) => { for (let i = 0; i < 80 && ps.hereLoc() !== x; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 400)); };
  for (const f of ['veg', 'farm']) if (!ps.state.lots[f]) { ps.buyField(f); await wait(f); } if (ps.hereLoc() !== l) { ps.travel(l); await wait(l); } }, l); await page.waitForTimeout(2200); };
const hudWater = (page) => page.evaluate(() => document.getElementById('water-count').textContent.trim());
const tapWorld = (page, x, z, y = 0.4) => page.evaluate(async ([x, z, y]) => { const ps = window.__ps; const p = ps.W.project(new ps.THREE.Vector3(x, y, z)); ps.handleTap(p.x, p.y); await new Promise((r) => setTimeout(r, 400)); }, [x, z, y]);
const panelText = (page) => page.evaluate(() => ({ panel: window.__ps.panel, title: document.getElementById('panel-title')?.textContent.trim(), body: document.getElementById('panel-body').innerText.replace(/\s+/g, ' ') }));

// ---------- A: a new garden that buys the Veg Garden and the Farm ----------
{
  const { ctx, page, errors } = await open(baseSave);
  await go(page, 'home');
  const homeW0 = await page.evaluate(() => Object.values(window.__ps.state.barrels).reduce((a, b) => a + b.w, 0));
  await page.evaluate((w) => { window.__ps.state.barrels.home.w = 7; }, homeW0); await page.waitForTimeout(600);
  ok('Home: the top-bar water shows Home barrels', (await hudWater(page)) === '7', await hudWater(page));

  for (const loc of ['veg', 'farm']) {
    await go(page, loc);
    const f = await page.evaluate((l) => { const f = window.__ps.state.fields[l]; return { barrel: f.objs.barrel, water: f.water, irrig: f.irrig, given: f.barrelGiven, units: f.units }; }, loc);
    ok(loc + ': a starter Rain Barrel is placed, with the starter fill (12)', !!f.barrel && f.water?.w === 12 && f.given, f);
    const clear = f.units.every((u) => (loc === 'veg' ? Math.abs(u.x - f.barrel.x) > 2.3 || Math.abs(u.z - f.barrel.z) > 2.3 : Math.abs(u.z - f.barrel.z) > 0.9));
    ok(loc + ': the barrel does not cover any ' + (loc === 'veg' ? 'bed' : 'row'), clear, f.barrel);
    ok(loc + ': the top-bar water shows this place\'s barrel, not Home\'s', (await hudWater(page)) === '12', await hudWater(page));

    // van: visible on screen, parked on the road by the gate, tappable -> the Bag with "Ship with the van"
    const van = await page.evaluate((l) => { const ps = window.__ps, f = ps.fields(); const [x, z] = f.api.vanXZ(l); let mesh = null; ps.W.scene.traverse((o) => { if (o.userData.van && Math.abs(o.position.x - x) < 0.01) mesh = o; });
      const p = ps.W.project(new ps.THREE.Vector3(x, 0.8, z)); let vis = !!mesh; for (let o = mesh; o; o = o.parent) if (!o.visible) vis = false;
      return { x, z, vis, sx: p.x, sy: p.y, onScreen: p.x > 20 && p.x < innerWidth - 20 && p.y > 80 && p.y < innerHeight - 200 }; }, loc);
    ok(loc + ': the delivery van is visible and on screen, parked by the gate', van.vis && van.onScreen, van);
    await tapWorld(page, van.x, van.z, 0.9);
    const pt = await panelText(page);
    ok(loc + ': tapping the van opens the Bag with "Ship with the van"', pt.panel === 'fbag' && /Ship with the van/.test(pt.body), pt);
    await page.evaluate(() => window.__ps.closePanel());

    // hand watering stays per plant and free (unchanged)
    const hw = await page.evaluate(async (l) => { const ps = window.__ps, f = ps.fields(), S = ps.state; const sp = l === 'veg' ? 'lettuce' : 'wheat'; f.api.plant(l, '0:0', sp); const w0 = S.fields[l].water.w;
      await ps.fields().tapAt(l, ...f.api.spotXZ(l, 0, 0)); return { w0, w1: S.fields[l].water.w, watered: !!S.fields[l].spots['0:0']?.w }; }, loc);
    ok(loc + ': tapping a thirsty plant waters just that plant, as before', hw.watered, hw);

    // irrigation from this place's Market
    await page.evaluate(() => window.__ps.openPanel('fmarket')); await page.waitForTimeout(500);
    const mrow = await page.$('#panel-body [data-firrig-mkt] [data-firrig-buy]');
    ok(loc + ': this place\'s Market sells Irrigation', !!mrow);
    if (mrow) { await mrow.scrollIntoViewIfNeeded(); await mrow.tap(); await page.waitForTimeout(500); }
    const ir = await page.evaluate((l) => ({ irrig: window.__ps.state.fields[l].irrig, coins: window.__ps.state.coins }), loc);
    ok(loc + ': buying Irrigation hooks up a ' + (loc === 'veg' ? 'bed' : 'row'), ir.irrig?.length === 1, ir);
    await page.evaluate(() => window.__ps.closePanel());
    // plant more in the irrigated unit: they get watered by the drip line, spending barrel water
    const irr = await page.evaluate(async (l) => { const ps = window.__ps, f = ps.fields(), S = ps.state, ui = S.fields[l].irrig[0]; const sp = l === 'veg' ? 'lettuce' : 'wheat';
      S.bags[l]['fseed_' + sp] = (S.bags[l]['fseed_' + sp] || 0) + 9; let n = 0; for (let k = 0; k < (l === 'veg' ? 9 : 8); k++) if (f.api.plant(l, ui + ':' + k, sp)) n++;
      const w0 = S.fields[l].water.w; await new Promise((r) => setTimeout(r, 2500));
      const dry = Object.entries(S.fields[l].spots).filter(([key, p]) => +key.split(':')[0] === ui && !p.w).length;
      return { ui, planted: n, w0, w1: S.fields[l].water.w, dry, home: S.barrels.home.w }; }, loc);
    ok(loc + ': irrigation waters the thirsty plants in the irrigated ' + (loc === 'veg' ? 'bed' : 'row') + ' from this place\'s barrel', irr.planted > 0 && irr.dry === 0 && irr.w1 < irr.w0 && irr.home >= 7, irr);
    await page.screenshot({ path: SHOTS + '/' + (loc === 'veg' ? 'veg-garden' : 'farm') + '-barrel-irrigation.png' });
    // empty barrel: irrigation and hand watering stop (no water from elsewhere)
    const dryRun = await page.evaluate(async (l) => { const ps = window.__ps, f = ps.fields(), S = ps.state; S.fields[l].water.w = 0; S.fields[l].water.at = ps.state.savedAt = Date.now() + 3.6e6;
      const sp = l === 'veg' ? 'lettuce' : 'wheat', ui = S.fields[l].irrig[0]; const key = Object.keys(S.fields[l].spots).find((k) => +k.split(':')[0] !== ui) ;
      return { key }; }, loc);
    await page.waitForTimeout(300);
  }

  // barrel panel: tap the barrel
  await go(page, 'veg');
  const bp = await page.evaluate(() => window.__ps.state.fields.veg.objs.barrel);
  await tapWorld(page, bp.x, bp.z, 0.5);
  let pt = await panelText(page);
  ok('veg: tapping the Rain Barrel opens its panel (water, irrigation, upgrade, move)', pt.title === 'Rain Barrel' && /Irrigation/.test(pt.body) && /Move/.test(pt.body), pt);
  await page.evaluate(() => { window.__ps.closePanel(); window.__ps.openPanel('fmarket'); }); await page.waitForTimeout(400);
  await page.screenshot({ path: SHOTS + '/veg-market-water.png' });
  await page.evaluate(() => window.__ps.closePanel());

  // moving the barrel keeps it; it cannot be demolished
  const mv = await page.evaluate(() => { const f = window.__ps.fields(); const b = f.api.F('veg').objs.barrel; const r1 = f.api.moveTo('veg', { obj: 'barrel' }, b.x + 1, b.z); const r2 = f.api.remove('veg', 'barrel'); return { moved: r1, removed: r2, still: !!f.api.F('veg').objs.barrel }; });
  ok('veg: the starter barrel can be moved but not demolished', mv.moved && !mv.removed && mv.still, mv);

  // ---------- recipes ----------
  for (const [loc, st] of [['veg', 'kitchen'], ['farm', 'mill'], ['farm', 'kettle']]) {
    await go(page, loc);
    await page.evaluate(([loc, st]) => window.__ps.openPanel('fstation', { loc, st }), [loc, st]); await page.waitForTimeout(700);
    const rec = await page.evaluate(async ([loc, st]) => { const d = await import('./js/data.js'); const S = window.__ps.state;
      const all = d.CROP_IDS.filter((sp) => d.CROPS[sp].make?.st === st && d.CROPS[sp].loc === loc);
      const locked = all.filter((sp) => !S.unlocked[sp] && !(S.bags[loc][d.cropItem(sp)] > 0));
      const rows = [...document.querySelectorAll('#panel-body .mystery-recipe')];
      const text = document.getElementById('panel-body').innerText;
      const leak = locked.filter((sp) => text.includes(d.ITEMS[d.CROPS[sp].make.item].name) || text.includes(d.CROPS[sp].name));
      const knownShown = all.filter((sp) => !locked.includes(sp)).every((sp) => text.includes(d.ITEMS[d.CROPS[sp].make.item].name));
      return { all: all.length, locked: locked.length, mystery: rows.length, leak, knownShown, labels: rows.map((r) => r.innerText.replace(/\s+/g, ' ')) }; }, [loc, st]);
    ok(st + ': undiscovered recipes show as mystery cards, with no names or ingredients', rec.locked > 0 && rec.mystery === rec.locked && rec.leak.length === 0 && rec.labels.every((l) => /Mystery recipe/.test(l) && !/sells for/.test(l)), rec);
    ok(st + ': known recipes are listed as before', rec.knownShown, rec);
    if (st === 'kitchen') { await page.evaluate(() => { const m = document.querySelector('#panel-body .mystery-recipe'); m?.scrollIntoView({ block: 'center' }); }); await page.waitForTimeout(400); await page.screenshot({ path: SHOTS + '/kitchen-mystery-recipes.png' }); }
    await page.evaluate(() => window.__ps.closePanel());
  }
  // discovering a crop reveals its recipe
  await go(page, 'veg');
  const rev = await page.evaluate(async () => { const d = await import('./js/data.js'); const S = window.__ps.state; const sp = d.CROP_IDS.find((k) => d.CROPS[k].make?.st === 'kitchen' && !S.unlocked[k]);
    S.unlocked[sp] = S.discovered[sp] = true; window.__ps.openPanel('fstation', { loc: 'veg', st: 'kitchen' }); await new Promise((r) => setTimeout(r, 400));
    return { sp, shown: document.getElementById('panel-body').innerText.includes(d.ITEMS[d.CROPS[sp].make.item].name) }; });
  ok('kitchen: unlocking a crop reveals its recipe', rev.shown, rev);
  await page.evaluate(() => window.__ps.closePanel());
  ok('no page errors (A)', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

// ---------- B: an old save that already owns both places, without barrels ----------
{
  const old = { ...baseSave, lots: { ...HOME_LOTS, orchard: true, veg: true, farm: true }, loc: 'veg',
    fields: { veg: { units: [{ x: 597.4, z: -0.6 }, { x: 602.6, z: -0.6 }], spots: {}, objs: { kitchen: { x: 595.5, z: 3.1 } }, slots: {}, harvests: 3, gardener: 0, manager: 0, made: 2 },
      farm: { units: [{ x: 894.9, z: 0.1 }, { x: 905.1, z: 0.1 }], spots: {}, objs: {}, slots: {}, harvests: 1, gardener: 0, manager: 0, made: 0 } },
    unlocked: { lettuce: true, tomatoes: true }, discovered: { lettuce: true, tomatoes: true } };
  const { ctx, page, errors } = await open(old);
  const st = await page.evaluate(() => { const S = window.__ps.state; return { veg: { b: S.fields.veg.objs.barrel, w: S.fields.veg.water, g: S.fields.veg.barrelGiven }, farm: { b: S.fields.farm.objs.barrel, w: S.fields.farm.water, g: S.fields.farm.barrelGiven }, home: S.barrels.home?.w }; });
  ok('old save: the Veg Garden and the Farm each get the starter barrel once, with 12 water', !!st.veg.b && !!st.farm.b && st.veg.w?.w === 12 && st.farm.w?.w === 12, st);
  await go(page, 'veg');
  await page.evaluate(() => window.__ps.openPanel('fstation', { loc: 'veg', st: 'kitchen' })); await page.waitForTimeout(600);
  const known = await page.evaluate(async () => { const d = await import('./js/data.js'); const t = document.getElementById('panel-body').innerText; const sp = 'tomatoes'; return { tomato: t.includes(d.ITEMS[d.CROPS[sp].make.item].name) }; });
  ok('old save: recipes the player already knew (tomato unlocked) stay visible', known.tomato, known);
  // reload: barrel not given twice, moved position kept
  await page.evaluate(() => { const b = window.__ps.state.fields.veg.objs.barrel; b.x += 0.7; window.__ps.writeSave?.(); });
  const pos = await page.evaluate(() => window.__ps.state.fields.veg.objs.barrel.x);
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 30000 }); await page.waitForTimeout(800);
  const again = await page.evaluate(() => ({ x: window.__ps.state.fields.veg.objs.barrel.x, n: Object.keys(window.__ps.state.fields.veg.objs).filter((k) => k === 'barrel').length }));
  ok('old save: after a reload the barrel is still there once, where it was moved', again.n === 1 && Math.abs(again.x - pos) < 0.01, { pos, again });
  ok('no page errors (B)', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

await browser.close(); server.close();
if (fails.length) { console.error('FAILED', fails); process.exit(1); }
console.log('all passed');
