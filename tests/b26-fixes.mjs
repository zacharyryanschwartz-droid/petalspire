// Build 26 bug fixes (Zac): clean empty beds, Card Packs + Jewel Shop reachable at the Veg Garden and Farm, pan by finger drag works in every direction.
//   node tests/b26-fixes.mjs      (screenshots: SHOTS=/workspace/petalspire-b26-fixes)
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '/tmp/petalspire-b26-shots';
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
const save = { v: 3, coins: 900000, wood: 900, jewels: 6, introDone: true, tut: { done: true }, guideDone: true, mapOpen: true, lots: { ...HOME_LOTS, orchard: true },
  standBuilt: true, marketBuilt: true, marketAvail: true, oshedBuilt: true, barrel: true, marketWelcome: { done: true }, beds: ['home-0'], tiles: Array(9).fill(null) };
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const page = await ctx.newPage(); const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.route(/appwrite\.io|googleapis|gstatic|googlesyndication|doubleclick/, (r) => r.abort());
await page.addInitScript((raw) => { localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(save));
await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 30000 });
await page.evaluate(() => { document.body.classList.remove('on-title'); document.getElementById('title')?.classList.add('hidden');
  const st = document.createElement('style'); st.textContent = '#tip,.toast,.sprig-tip,.pop{display:none!important}'; document.head.appendChild(st); });
await page.waitForTimeout(800);
const cdp = await ctx.newCDPSession(page);

// ---------- 1. camera pan by real touch drags (CDP touch events) ----------
const cam = () => page.evaluate(() => { const c = window.__ps.W.ctl; return { x: c.target.x, z: c.target.z, glide: !!c.glide, zoom: c.zoom }; });
async function drag(x0, y0, x1, y1, steps = 12) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
  for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / steps, y: y0 + (y1 - y0) * i / steps, id: 1 }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(120);
}
async function goTo(loc) {
  await page.evaluate(async (l) => { const ps = window.__ps, wait = async (x) => { for (let i = 0; i < 80 && ps.hereLoc() !== x; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 400)); };
    for (const f of ['veg', 'farm']) if (!ps.state.lots[f]) { ps.buyField(f); await wait(f); }
    if (ps.hereLoc() !== l) { ps.travel(l); await wait(l); } }, loc);
  await page.waitForTimeout(2200);
}
for (const loc of ['home', 'veg', 'farm']) {
  await goTo(loc);
  const start = await cam();
  // the same 150px swipe each way must move the camera by about the same distance (drag follows the finger 1:1, no one-way wall)
  const move = async (a, b, c, d) => { const s0 = await cam(); await drag(a, b, c, d); const s1 = await cam(); return Math.hypot(s1.x - s0.x, s1.z - s0.z); };
  const l = await move(250, 450, 100, 450), r = await move(100, 450, 250, 450);
  ok(loc + ': a swipe left and a swipe right pan the camera the same distance', l > 1 && r > 1 && Math.abs(l - r) / Math.max(l, r) < 0.15, { l: +l.toFixed(2), r: +r.toFixed(2) });
  const u = await move(195, 600, 195, 350), d = await move(195, 350, 195, 600);
  ok(loc + ': a swipe up and a swipe down both pan the camera', u > 1 && d > 1, { u: +u.toFixed(2), d: +d.toFixed(2) });
  // from the middle the camera can reach both sides of the land
  const s0 = await cam();
  for (let i = 0; i < 4; i++) await drag(330, 450, 60, 450, 8);
  const sR = await cam();
  for (let i = 0; i < 8; i++) await drag(60, 450, 330, 450, 8);
  const sL = await cam();
  const cx = loc === 'veg' ? 600 : loc === 'farm' ? 900 : 0;
  ok(loc + ': dragging reaches the right edge and the left edge of the place', sR.x - cx > 4 && cx - sL.x > 4, { right: +(sR.x - cx).toFixed(1), left: +(cx - sL.x).toFixed(1) });
  ok(loc + ': dragging stops at the edge (nobody gets lost in the void)', Math.abs(sL.x - cx) < 40, { x: +(sL.x - cx).toFixed(1) });
  // nothing re-centres the camera on its own
  await page.waitForTimeout(2000);
  const sA = await cam();
  ok(loc + ': the camera never re-centres on its own', Math.abs(sA.x - sL.x) < 0.01 && Math.abs(sA.z - sL.z) < 0.01, { before: sL.x.toFixed(2), after: sA.x.toFixed(2) });
  // a tap stays a tap (no pan), a small wobble under 9px is not a drag
  const t0 = await cam(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 300, id: 1 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 198, y: 302, id: 1 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(150);
  const t1 = await cam(); ok(loc + ': a tap with a tiny wobble does not move the camera', Math.hypot(t1.x - t0.x, t1.z - t0.z) < 0.01);
  if (loc === 'veg') { await page.evaluate(() => window.__ps.camera(null, null, null, 600, -1)); await page.waitForTimeout(300); }
  if (loc === 'farm') { await page.evaluate(() => window.__ps.camera(null, null, null, 900, -2.8)); await page.waitForTimeout(300); }
}

// ---------- 2. empty Veg beds are clean ----------
await goTo('veg'); await page.evaluate(() => window.__ps.camera(null, null, null, 600, -1.6)); await page.waitForTimeout(600);
const junk = await page.evaluate(async () => {
  const sc = await import('./js/field-scenery.js'), THREE = await import('./vendor/three.module.js').catch(() => null);
  const bed = sc.bedMesh(); let balls = 0, meshes = 0; bed.traverse((o) => { if (o.isMesh) { meshes++; if (/Sphere|Icosa|Dodeca|Octa/.test(o.geometry.type)) balls++; } });
  const g = sc.buildScenery('veg', 600, 5.0), free = g.userData.free;
  const BEDS = [[-2.6, -0.6], [2.6, -0.6], [-6.4, -0.6], [6.4, -0.6], [-2.6, -4.6], [2.6, -4.6], [-6.4, -4.6], [6.4, -4.6]];
  let inBed = 0, inst = 0; const v = { x: 0, z: 0 };
  g.traverse((o) => { if (!o.isInstancedMesh) return; const e = o.instanceMatrix.array; for (let i = 0; i < o.count; i++) { inst++; const x = e[i * 16 + 12], z = e[i * 16 + 14]; if (BEDS.some(([bx, bz]) => Math.abs(x - (600 + bx)) < 1.7 && Math.abs(z - bz) < 1.7)) inBed++; } });
  const farm = sc.buildScenery('farm', 900, 5.0); let farmBed = 0; farm.traverse((o) => { if (!o.isInstancedMesh || o.material.polygonOffset || o.geometry.type === 'DodecahedronGeometry') return; const e = o.instanceMatrix.array; for (let i = 0; i < o.count; i++) { const x = e[i * 16 + 12], z = e[i * 16 + 14]; if (Math.abs(x - 900) < 9.7 && z < 0.9 && z > -11.5) farmBed++; } });
  return { balls, meshes, inBed, inst, bedYardFree: free(600 - 2.6, -0.6), farmBed };
});
ok('a Veg bed has no loose stones or clods on its soil', junk.balls === 0, junk);
ok('no flowers, tufts or stones sit on any Veg bed spot', junk.inBed === 0 && !junk.bedYardFree, junk);
ok('no flowers, tufts or stones sit on the Farm rows', junk.farmBed === 0, junk);
await page.screenshot({ path: SHOTS + '/clean-veg-bed.png' });
await page.screenshot({ path: SHOTS + '/clean-veg-bed-zoom.png', clip: { x: 20, y: 370, width: 350, height: 130 } });

// ---------- 3. Card Packs and the Jewel Shop at the Veg Garden and the Farm ----------
const panelInfo = () => page.evaluate(() => ({ title: document.getElementById('panel-title')?.textContent.trim(), open: !document.getElementById('panel').classList.contains('hidden'), panel: window.__ps.panel,
  tabs: [...document.querySelectorAll('#panel-body .market-seg button')].map((b) => b.textContent.trim()), jewels: window.__ps.state.jewels, packs: window.__ps.state.packs,
  reveal: !document.getElementById('reveal').classList.contains('hidden') }));
const tap = async (sel) => { const el = await page.waitForSelector(sel, { state: 'visible', timeout: 6000 }); await el.scrollIntoViewIfNeeded(); await el.tap(); await page.waitForTimeout(700); };
for (const loc of ['veg', 'farm']) {
  await goTo(loc);
  await page.evaluate(() => { window.__ps.state.jewels = 6; window.__ps.closePanel(); document.getElementById('reveal').classList.add('hidden'); });
  await tap('#tab-market');
  let p = await panelInfo();
  ok(loc + ': the Market shows Supplies, Card Packs and Jewel Shop tabs', /Market/.test(p.title) && p.tabs.join('|') === 'Supplies|Card Packs|Jewel Shop', p);
  await tap('#panel-body [data-fjewels]');
  p = await panelInfo(); ok(loc + ': the Jewel Shop tab opens the Jewel Shop', p.open && p.title === 'Jewel Shop', p);
  if (loc === 'veg') await page.screenshot({ path: SHOTS + '/jewel-shop-veg.png' });
  await page.evaluate(() => window.__ps.closePanel());
  await tap('#tab-market'); await tap('#panel-body [data-fpacks]');
  p = await panelInfo(); ok(loc + ': the Card Packs tab opens the pack shop with a buy button', p.panel === 'market' && p.tabs.join('|') === 'Supplies|Card Packs|Jewel Shop' && !!(await page.$('#panel-body [data-act="buy-pack"]')), p);
  if (loc === 'veg') await page.screenshot({ path: SHOTS + '/packs-veg.png' });
  const before = await panelInfo();
  await tap('#panel-body [data-act="buy-pack"]'); await page.waitForTimeout(900);
  p = await panelInfo(); ok(loc + ': buying a Card Pack spends a Jewel and opens the 3 cards', p.jewels === before.jewels - 1 && p.packs === before.packs + 1 && p.reveal, { before: before.jewels, after: p.jewels, packs: p.packs, reveal: p.reveal });
  if (loc === 'veg') await page.screenshot({ path: SHOTS + '/pack-purchase-veg.png' });
  await page.evaluate(() => { document.getElementById('reveal').classList.add('hidden'); window.__ps.closePanel(); });
  // back to this place's Supplies from the pack shop
  await tap('#tab-market'); await tap('#panel-body [data-fpacks]'); await tap('#panel-body [data-tab="buy"]');
  p = await panelInfo(); ok(loc + ': Supplies on the pack shop goes back to this place\'s market', p.panel === 'fmarket' && /Market · /.test(p.title), p);
  await page.evaluate(() => window.__ps.closePanel());
  // the HUD jewel pill opens the Jewel Shop here too
  await tap('#pill-jewels'); p = await panelInfo(); ok(loc + ': the HUD jewel pill opens the Jewel Shop', p.open && p.title === 'Jewel Shop', p);
  await page.evaluate(() => window.__ps.closePanel());
}
ok('no page errors', errors.length === 0, errors.slice(0, 3));
await browser.close(); server.close();
if (fails.length) { console.error('FAILED', fails); process.exit(1); }
console.log('all passed');
