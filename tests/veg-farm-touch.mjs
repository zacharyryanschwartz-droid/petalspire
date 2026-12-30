// Playtest fixes for the Vegetable Garden and the Farm (iPhone size, touch):
//  · a touch tap on the Veg Garden Rain Barrel opens the barrel panel; the click from that same tap must not press the panel's Move button
//    that happens to sit under the finger. A later, separate tap on Move still starts moving the barrel.
//  · the Market's Helpers heading says how long a hire lasts (WORKER.shiftH = 6 hours), matching "Working · 6h 00m left".
//   node tests/veg-farm-touch.mjs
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
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(buf); });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const fails = [];
const ok = (name, pass, detail) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); if (!pass) fails.push(name); };
const HOME_LOTS = { home: true, west: true, east: true, north: true, northwest: true, northeast: true };
const vegSave = { v: 3, coins: 60000, wood: 400, jewels: 0, introDone: true, tut: { done: true }, guideDone: true, mapOpen: true,
  lots: { ...HOME_LOTS, orchard: true, veg: true }, standBuilt: true, marketBuilt: true, marketAvail: true, oshedBuilt: true, barrel: true, marketWelcome: { done: true },
  beds: ['home-0'], tiles: Array(9).fill(null), inv: { seed_lavender: 6 }, loc: 'veg', unlocked: { lettuce: true, carrots: true, potatoes: true }, bags: { veg: { fseed_lettuce: 9 } } };

async function open() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' });
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // player path, like a real iPhone
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true }); });
  await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(vegSave));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  if (await page.locator('#btn-start').isVisible()) { const bb = await page.locator('#btn-start').boundingBox(); await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.waitForTimeout(1800); }
  await page.waitForTimeout(2500);
  for (let i = 0; i < 4; i++) { const c = page.locator('[data-dl="close"]').first(); if (await c.count() && await c.isVisible()) { const bb = await c.boundingBox(); await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.waitForTimeout(600); } else break; }
  return { context, page, errors };
}
const ui = (page) => page.evaluate(() => ({ panel: document.getElementById('panel').classList.contains('hidden') ? null : document.getElementById('panel-title').textContent,
  move: document.getElementById('fmove')?.innerText.replace(/\s+/g, ' ') || null }));
const rectTap = async (page, sel) => { const r = await page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, sel); if (!r) throw new Error('missing ' + sel); await page.touchscreen.tap(r.x, r.y); };

{
  const { context, page, errors } = await open();
  const b = await page.evaluate(() => window.__ps.state.fields.veg.objs.barrel);
  const p = await page.evaluate(([x, z]) => { const ps = window.__ps; const q = ps.W.project(new ps.THREE.Vector3(x, 0.6, z)); return { x: q.x, y: q.y }; }, [b.x, b.z]);
  await page.evaluate(() => { window.__ev = []; for (const t of ['pointerdown', 'pointerup', 'click']) document.addEventListener(t, (e) => { window.__ev.push(t + ' ' + e.target.tagName + ' ' + JSON.stringify(e.target.dataset || {})); }, true); });
  await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(900);
  const after = await ui(page); const ev = await page.evaluate(() => window.__ev);
  ok('touch tap on the Veg Garden Rain Barrel opens the Rain Barrel panel', after.panel === 'Rain Barrel' && !after.move, { after, tap: [Math.round(p.x), Math.round(p.y)], ev });
  if (after.move) { await rectTap(page, '[data-fmove-x]'); await page.waitForTimeout(400); }
  if ((await ui(page)).panel !== 'Rain Barrel') {
    // open it with a mouse click instead, so the Move check can still run
    await page.mouse.click(p.x, p.y); await page.waitForTimeout(700);
  }
  const before = JSON.stringify(await page.evaluate(() => window.__ps.state.fields.veg.objs.barrel));
  await rectTap(page, '[data-fmove-obj="barrel"]'); await page.waitForTimeout(600);
  const mv = await ui(page);
  ok('a separate tap on Move still starts moving the barrel', !!mv.move && /Rain Barrel/.test(mv.move), mv);
  await page.touchscreen.tap(195, 300); await page.waitForTimeout(700);
  const moved = JSON.stringify(await page.evaluate(() => window.__ps.state.fields.veg.objs.barrel));
  ok('tapping the ground places the moved barrel', moved !== before && !(await ui(page)).move, { before, moved });

  // helpers heading
  if ((await ui(page)).panel) { const c = await page.locator('#panel-close').boundingBox(); if (c) await page.touchscreen.tap(c.x + c.width / 2, c.y + c.height / 2); await page.waitForTimeout(400); }
  const mk = await page.locator('#tab-market').boundingBox(); await page.touchscreen.tap(mk.x + mk.width / 2, mk.y + mk.height / 2); await page.waitForTimeout(800);
  const txt = await page.evaluate(() => document.getElementById('panel-body').innerText.replace(/\s+/g, ' '));
  const head = (txt.match(/Helpers · [^·]*?each/) || [''])[0];
  await rectTap(page, '[data-fhire="gardener"]'); await page.waitForTimeout(600);
  const hrs = await page.evaluate(() => (window.__ps.state.fields.veg.gardener - Date.now()) / 3600e3);
  ok('Helpers heading matches the 6-hour hire', /Helpers · 6 hours each/.test(head) && Math.abs(hrs - 6) < 0.05, { head, hrs: hrs.toFixed(2) });
  ok('no page errors', errors.length === 0, errors);
  await context.close();
}
await browser.close(); server.close();
console.log(fails.length ? `${fails.length} FAILED` : 'ALL PASS');
process.exit(fails.length ? 1 : 0);
