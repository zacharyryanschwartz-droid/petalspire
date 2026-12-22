// Floating stand titles are gone (taps still open the panels), the rain barrel sign is just the water amount, and no second "For Sale" tag floats over a plot sign.
//   node tests/stand-titles.mjs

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
const save = {
  v: 3, coins: 500, wood: 60, jewels: 4, standBuilt: true, rackAvail: true, rackBuilt: true, introDone: true, barrel: true,
  tut: { done: true }, guideDone: true, lots: { home: true },
};
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const fails = [];
const ok = (name, pass, detail) => { console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + (detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); if (!pass) fails.push(name); };
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(save));
await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__ps && window.__ps.state && window.__ps.W, null, { timeout: 20000 });
await page.waitForTimeout(1500);

const scan = await page.evaluate(() => {
  const ps = window.__ps, W = ps.W; const sprites = [];
  const shown = (o) => { for (let p = o; p; p = p.parent) if (p.visible === false) return false; return true; };
  W.scene.traverse((o) => { if (o.isSprite && o.userData?.text) sprites.push({ text: o.userData.text, title: !!o.userData.title, shown: shown(o) }); });
  const titles = sprites.filter((s) => s.title);
  const bad = sprites.filter((s) => s.shown && /Stand|Rack|Market|Oil Press|For Sale/.test(s.text));
  const b = ps.barrelLabel('home');
  return { titles: titles.length, titlesShown: titles.filter((t) => t.shown).map((t) => t.text), bad, shownTexts: sprites.filter((s) => s.shown).map((s) => s.text), barrel: b };
});
ok('stand titles exist as hidden sprites only (none shown)', scan.titles >= 8 && scan.titlesShown.length === 0, scan.titlesShown.length ? scan.titlesShown : scan.titles + ' hidden');
ok('no floating Stand/Rack/Market/Oil Press/For Sale text is visible', scan.bad.length === 0, scan.bad);
ok('the water barrel sign shows only the water amount', !!scan.barrel && /^\d+\/\d+$/.test(scan.barrel.main) && !scan.barrel.sub, scan.barrel);

// taps still open the panels
async function tapOpens(name, getObj, panelRe) {
  await page.evaluate(() => { document.querySelector('.close-btn, #panel .close')?.click(); });
  const p = await page.evaluate((src) => { const ps = window.__ps; const o = new Function('ps', 'return ' + src)(ps); if (!o) return null; const v = new ps.THREE.Vector3(); o.getWorldPosition(v); v.y = 0.8; const s = ps.W.project(v); return { x: s.x, y: s.y }; }, getObj);
  if (!p) return ok(name, false, 'object missing');
  await page.evaluate(({ x, y }) => window.__ps.handleTap(x, y), p);
  await page.waitForTimeout(300);
  const txt = await page.evaluate(() => (document.querySelector('#panel-body')?.textContent || ''));
  ok(name, panelRe.test(txt), txt.slice(0, 60));
}
await tapOpens('tapping the Farm Stand still opens its panel', 'ps.W.stand', /Farm Stand|Roadside/i);
await tapOpens('tapping the Drying Rack still opens its panel', 'ps.W.rack', /Drying Rack/i);
await tapOpens('tapping a plot For Sale sign still opens the plot panel', '(() => { let f; ps.W.scene.traverse((o) => { if (!f && o.userData?.kind === "lot" && o.userData.id && o.parent?.visible !== false && o.type !== "Sprite") f = o; }); return f; })()', /plot|buy|coins/i);
const tags = await page.evaluate(() => { let n = 0; window.__ps.W.scene.traverse((o) => { if (o.isSprite && o.userData?.text === 'For Sale') n++; }); return n; });
ok('no floating For Sale tag exists over the plot signs', tags === 0, tags);
ok('no page errors', errors.length === 0, errors);
await browser.close(); server.close();
if (fails.length) { console.log('\n' + fails.length + ' FAILED'); process.exit(1); }
console.log('\nall passed');
