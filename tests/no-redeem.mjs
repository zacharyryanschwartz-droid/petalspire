// Apple 5.6 cleanup: there is no redeem-code system, no dormant jewel switches and no debug text in the release UI,
// and saves that still hold keepsake decorations (from earlier builds) load and render without errors.
//   node tests/no-redeem.mjs

import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.webp': 'image/webp' };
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
const fails = [];
const ok = (name, pass, detail) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); if (!pass) fails.push(name); };

// ---- source scan: nothing redeem-related or dormant is left in the game code ----
const jsFiles = fs.readdirSync(path.join(root, 'js')).filter((f) => f.endsWith('.js'));
const src = jsFiles.map((f) => [f, fs.readFileSync(path.join(root, 'js', f), 'utf8')]);
const banned = [/redeem/i, /EARLYBLOOM/, /CODE_JEWELS_ON/, /BOOK_CODE_JEWELS/, /REDEEM_CODES/, /redeem-in/i, /redeemCode/, /jewelCodesOn/, /re-enable later/i, /launchCount/, /storeWhy|store-why/,
  /petalspire\.[A-Za-z]+Test/, /treeMin/, /splash=hold/, /[?&]splash/, /__v8NoLevel/, /Book codes/];
for (const re of banned) {
  const hit = src.filter(([, s]) => re.test(s)).map(([f]) => f);
  ok(`no ${re} in js/`, hit.length === 0, hit);
}
ok('no "bonus content" promise in the book ads', !src.some(([f, s]) => /ads\.js|books\.js/.test(f) && /bonus (petalspire )?content/i.test(s)));
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
ok('no redeem or store-why styles left', !/redeem|store-why/.test(css));

// ---- browser checks ----
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
async function boot(saveObj, { native = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(({ raw, native }) => {
    if (native) window.__PETALSPIRE_NATIVE__ = false;   // keep web path; native bridge is covered by tests/native-*.mjs
    if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw);
  }, { raw: JSON.stringify(saveObj), native });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 300000 });
  await page.evaluate(() => { document.body.classList.remove('on-title'); document.getElementById('title')?.classList.add('hidden'); });
  return { page, errors, context };
}
const base0 = {
  v: 3, coins: 40, wood: 40, jewels: 2, introDone: true, tut: { done: true }, guideDone: true,
  lots: { home: true }, standBuilt: true, marketBuilt: true, marketAvail: true,
  beds: ['home-0'], tiles: Array(9).fill(null),
  barrels: { home: { x: -1.15, z: 4.25, w: 9, at: Date.now(), lv: 1 } },
};

{ const { page, errors, context } = await boot(base0);
  await page.evaluate(() => window.__ps.openPanel('settings'));
  await page.waitForTimeout(300);
  const s = await page.evaluate(() => {
    const b = document.getElementById('panel-body');
    return { redeemInput: !!document.getElementById('redeem-in'), redeemRow: !!b.querySelector('.redeem-row, [data-act="redeem"]'), text: b.innerText, help: /Help/.test(b.innerText), replay: !!b.querySelector('[data-act="tut-replay"]'), tips: !!b.querySelector('[data-act="tips-again"]'), hook: typeof window.__ps.redeemCode };
  });
  ok('Settings › Help has no redeem-code box or button', !s.redeemInput && !s.redeemRow && !/redeem/i.test(s.text), { redeemInput: s.redeemInput, redeemRow: s.redeemRow });
  ok('Settings › Help still shows Show tips again and Replay first steps', s.help && s.tips && s.replay);
  ok('the redeemCode debug hook is gone', s.hook === 'undefined', s.hook);
  ok('the Settings panel intro line no longer mentions codes', !/redeem|code/i.test(await page.evaluate(() => window.__ps.MENU_TIPS?.settings || '')));
  ok('no page errors (settings)', errors.length === 0, errors); await context.close(); }

{ // an older save: keepsakes in the bag (some duplicated), one already placed, leftover codes/codeJewels fields, and 25 tester jewels already granted
  const old = { ...base0, jewels: 27, codes: { LOVEBUG: 1, SNOWFINCH: 1, EARLYBLOOM: 1, MIDWAY: 1 }, codeJewels: { EARLYBLOOM: 1 },
    decorInv: { d8_lovebug: 2, d8_snowfinch: 1, d8_fairticket: 1, d8_carousel: 1 },
    decor: [{ type: 'd8_snowfinch', loc: 'home', x: 2, z: 3, r: 0 }] };
  const { page, errors, context } = await boot(old);
  await page.evaluate(() => window.__ps.openPanel('bag'));
  await page.locator('[data-bag="finds"]').click({ timeout: 180000 });
  await page.waitForTimeout(400);
  const s = await page.evaluate(() => {
    const st = window.__ps.state, b = document.getElementById('panel-body');
    return { inv: { lovebug: st.decorInv.d8_lovebug || 0, snow: st.decorInv.d8_snowfinch || 0, ticket: st.decorInv.d8_fairticket || 0, carousel: st.decorInv.d8_carousel || 0 }, placed: st.decor.filter((d) => d.type === 'd8_snowfinch').length, jewels: st.jewels,
      rows: [...b.querySelectorAll('[data-d8-bag]')].map((r) => r.dataset.d8Bag), text: b.innerText };
  });
  ok('keepsakes from an old save stay in the bag as single copies', s.inv.lovebug === 1 && s.inv.ticket === 1 && s.inv.carousel === 1, s.inv);
  ok('a keepsake that already stands in the garden is not duplicated in the bag', s.inv.snow === 0 && s.placed === 1, { snow: s.inv.snow, placed: s.placed });
  ok('the Bag lists the keepsakes it still holds', ['d8_lovebug', 'd8_fairticket', 'd8_carousel'].every((id) => s.rows.includes(id)), s.rows);
  ok('jewels already in the save are untouched', s.jewels === 27, s.jewels);
  ok('no page errors (old keepsake save)', errors.length === 0, errors);
  await page.evaluate(() => window.__ps.openPanel('settings')); await page.waitForTimeout(200);
  ok('Settings opens fine with legacy code fields in the save', errors.length === 0 && await page.locator('#panel-body').isVisible(), errors);
  await context.close(); }

{ const { page, errors, context } = await boot(base0);
  const line = await page.evaluate(async () => { const m = await import('./js/ads.js'); const b = await import('./js/books.js'); return { a: m.BOOK_BANNER_LINE, b: b.BOOK_PROMO_LINE }; });
  ok('book banner copy is plain promotion', !/bonus|unlock|code/i.test(line.a + ' ' + line.b), line);
  ok('no page errors (ads copy)', errors.length === 0, errors); await context.close(); }

await browser.close(); server.close();
// The bundled iOS/Android copy (www/) must ship no debug hooks or test switches (run node scripts/bundle-www.mjs first).
{
  const wwwDir = path.join(root, 'www');
  if (!fs.existsSync(path.join(wwwDir, 'js/main.js'))) ok('www/ exists (run node scripts/bundle-www.mjs first)', false);
  else {
    const files = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'vendor') walk(f); } else if (/\.(js|html|css)$/.test(e.name)) files.push(f); } };
    walk(wwwDir);
    const texts = files.map((f) => [path.relative(wwwDir, f), fs.readFileSync(f, 'utf8')]);
    for (const re of [/window\.__ps\b/, /Debug hooks/, /\.__ps\s*=/, /petalspire\.[A-Za-z]+Test/, /treeMin/, /splash=hold/, /__v8NoLevel/, /@@native-strip/, /test hook/i, /\b(charmRoll|testHold|forcedLoot|swapForced|heroHoldMs|forcedDeco|forcedWheel)\b/, /__refMock/, /\bcheats?\b/i, /\bdebug(ger)?\b/i]) {
      const hits = texts.filter(([, t]) => re.test(t)).map(([f]) => f);
      ok('bundled www has no ' + re + ' (' + files.length + ' files)', hits.length === 0, hits);
    }
    ok('bundled www/js/main.js is the stripped copy', fs.readFileSync(path.join(wwwDir, 'js/main.js'), 'utf8').length < fs.readFileSync(path.join(root, 'js/main.js'), 'utf8').length);
  }
}
if (fails.length) { console.log('FAILED:', fails.join('; ')); process.exit(1); }
console.log('PASS no redeem codes');
