// Worker shifts are 6 real-time hours (was 1): a new Gardener / Market Manager hire gets a 6 h shift at the same price,
// the labels say so ("6 hours", "Hire 6 h", countdown "5h 59m"), a worker already on shift keeps its saved end time,
// and the shift still counts down correctly when the app is closed and reopened (still working / shift over).
// Checked in the web build and in the bundled iOS copy (www/) on a simulated Capacitor iOS bridge.
//   node scripts/bundle-www.mjs && node tests/worker-shift.mjs
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const www = path.join(root, 'www');
if (!fs.existsSync(path.join(www, 'vendor/capacitor-core.js'))) { console.error('run node scripts/bundle-www.mjs first'); process.exit(1); }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
const serve = (dir) => http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const f = path.join(dir, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!f.startsWith(dir)) { res.writeHead(403); res.end(); return; }
  fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(b); });
});
const webServer = serve(root), nativeServer = serve(www);
await new Promise((r) => webServer.listen(0, '127.0.0.1', r));
await new Promise((r) => nativeServer.listen(0, '127.0.0.1', r));
const bases = { web: 'http://127.0.0.1:' + webServer.address().port + '/', native: 'http://127.0.0.1:' + nativeServer.address().port + '/' };

const fails = [];
const ok = (name, pass, detail) => { console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + (detail != null ? ' — ' + JSON.stringify(detail) : '')); if (!pass) fails.push(name); };
const H = 3600e3, M = 60e3;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

// A save with the Map open (workers unlocked), plenty of coins, and a Home Gardener already on shift (37 min left).
function makeSave(t, { gardenerLeftMs = 37 * M, manager = null, closedMs = 0 } = {}) {
  const sh = (x) => (x == null ? x : x - closedMs);
  const save = { v: 3, coins: 20000, wood: 400, jewels: 3, introDone: true, tut: { done: true }, guideDone: true, lots: { home: true }, standBuilt: true, marketBuilt: true, marketAvail: true, barrel: true, mapOpen: true,
    beds: ['home-0'], tiles: Array(9).fill(null), barrels: { home: { x: -1.15, z: 4.25, w: 20, at: sh(t), lv: 2 } }, marketWelcome: { done: true },
    workerHour: true, wkSplit072: true, wkLoc072: true, savedAt: sh(t),
    workers: { home: { x: 3, z: 3, hired: sh(t) - 23 * M, last: sh(t), end: t + gardenerLeftMs - closedMs, pass: false, ended: false, done: {}, made: [] } }, managers: {} };
  if (manager) save.managers.home = { x: 3.9, z: 3, hired: sh(t) - manager.agoMs, last: sh(t), end: sh(t) - manager.agoMs + 6 * H, pass: false, ended: false, done: {}, made: [] };
  return save;
}

async function boot(mode, save, fresh = true) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.route(/appwrite\.io|googleapis|gstatic|googlesyndication|doubleclick/, (r) => r.abort());
  await page.addInitScript(({ raw, mode }) => {
    if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw);   // a reload keeps the game's own save
    if (mode !== 'native') return;
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
    const Mh = (name, methods) => ({ name, methods: methods.map((m) => ({ name: m, rtype: 'promise' })) });
    window.Capacitor = { PluginHeaders: [
      Mh('Preferences', ['get', 'set', 'remove', 'keys', 'clear']),
      Mh('StatusBar', ['setOverlaysWebView', 'hide', 'show', 'setStyle', 'setBackgroundColor']),
      Mh('Browser', ['open', 'close']),
      Mh('AdMob', ['initialize', 'requestConsentInfo', 'showConsentForm', 'trackingAuthorizationStatus', 'requestTrackingAuthorization', 'prepareRewardVideoAd', 'showRewardVideoAd', 'prepareInterstitial', 'showInterstitial', 'showBanner', 'hideBanner', 'resumeBanner', 'removeBanner', 'addListener', 'removeListener']),
      Mh('PetalspireStore', ['loadProducts', 'purchase', 'finish', 'restore', 'addListener', 'removeListener']),
    ], Plugins: {},
    nativePromise: (p, m) => new Promise((r) => setTimeout(() => {
      if (p === 'PetalspireStore' && m === 'loadProducts') return r({ products: [], requested: 6 });
      if (p === 'AdMob' && m === 'requestConsentInfo') return r({ status: 'NOT_REQUIRED', isConsentFormAvailable: false });
      if (p === 'AdMob' && m === 'trackingAuthorizationStatus') return r({ status: 'authorized' });
      if (m === 'addListener') return r('cb' + Math.random());
      if (p === 'Preferences' && m === 'get') return r({ value: null });
      r({});
    }, 5)),
    nativeCallback: () => 'cb1' };
  }, { raw: JSON.stringify(save), mode });
  await page.goto(bases[mode], { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById('studio-splash'), null, { timeout: 10000 }).catch(() => {});
  await page.tap('#btn-start', { timeout: 15000 });
  await page.waitForFunction(() => !document.body.classList.contains('on-title'), null, { timeout: 10000 });
  await page.waitForTimeout(2500);   // catch-up + the one-time worker migrations run on the first tick
  return { page, ctx, errors };
}
const workers = (page) => page.evaluate(() => {
  const ps = window.__ps, S = ps.state, out = {};
  for (const k of ps.wkAll()) { const w = ps.wkRec ? ps.wkRec(k) : (k.endsWith('~m') ? S.managers[k.replace(/~m$/, '')] : S.workers[k]); out[k] = { end: w.end, hired: w.hired, ended: !!w.ended, status: ps.workerStatus(k), timer: ps.wkTimerText(k) }; }
  return { now: Date.now(), coins: S.coins, shiftH: ps.WORKER.shiftH, hire: ps.WORKER.hire, txt: ps.shiftTxt(), workers: out };
});

for (const mode of ['web', 'native']) {
  const t = Date.now();
  // 1. a worker already on shift keeps its end time; a NEW hire gets 6 h; labels read 6 hours
  {
    const save = makeSave(t);
    const { page, ctx, errors } = await boot(mode, save);
    const a = await workers(page);
    ok(mode + ': WORKER.shiftH is 6 and the shift label reads "6 hours"', a.shiftH === 6 && a.txt === '6 hours', { shiftH: a.shiftH, txt: a.txt });
    ok(mode + ': the hire price is unchanged (2000)', a.hire === 2000, a.hire);
    ok(mode + ': a worker already on shift keeps its saved end time (not stretched, not reset)', a.workers.home && a.workers.home.end === save.workers.home.end, { saved: save.workers.home.end, now: a.workers.home && a.workers.home.end });
    // the Market > Supplies Workers section: Hire label for the Market Manager
    await page.evaluate(() => document.getElementById('tab-market').click());
    await page.waitForTimeout(800);
    const ui = await page.evaluate(() => {
      const row = document.querySelector('#panel-body .wk-hire[data-wk-role="m"]');
      return { section: document.querySelector('#panel-body .wk-hires')?.parentElement?.innerText.replace(/\s+/g, ' ').match(/Workers[^]*?for [^.]*\./)?.[0] || '', btn: row?.querySelector('button')?.textContent.trim() || '', line: document.querySelector('#panel-body .wk-hire[data-wk-role="g"] .worker-line')?.textContent.trim() || '' };
    });
    ok(mode + ': Workers section says "for 6 hours"', /for 6 hours\./.test(ui.section), ui.section.slice(0, 200));
    ok(mode + ': the Market Manager button reads "Hire 6 h · 2000"-style, not "1 h"', /^Hire 6 h/.test(ui.btn) && !/1 h/.test(ui.btn), ui.btn);
    ok(mode + ': the working Gardener row shows a 37 min countdown', /Working · 3\dm \d\ds left/.test(ui.line), ui.line);
    // hire the Market Manager now
    const r = await page.evaluate(() => { const ps = window.__ps; const c0 = ps.state.coins; const okh = ps.hireWorker('home', 'm'); return { okh, spent: c0 - ps.state.coins }; });
    const b = await workers(page), m = b.workers['home~m'];
    ok(mode + ': a new Market Manager hire succeeds and costs 2000', r.okh === true && r.spent === 2000, r);
    ok(mode + ': the new hire’s shift is exactly 6 hours', !!m && m.end - m.hired === 6 * H, m && { ms: m.end - m.hired });
    ok(mode + ': its timer label formats as 6h / 5h 59m', !!m && /^🧺 ⏱ (6h|5h \d{1,2}m)$/.test(m.timer.t), m && m.timer);
    ok(mode + ': its status line reads "Working · 6h 00m left"-style', !!m && /^Working · (6h 00m|5h \d\dm) left$/.test(m.status.txt), m && m.status);
    ok(mode + ': the Gardener on shift is untouched by the new hire', b.workers.home.end === save.workers.home.end);
    // the worker detail card says "A hire lasts 6 hours"
    await page.evaluate(() => { const ps = window.__ps; if (ps.openPanel) ps.openPanel('worker', 'home~m'); });
    await page.waitForTimeout(500);
    const det = await page.evaluate(() => document.getElementById('panel-body').innerText.replace(/\s+/g, ' '));
    if (/A hire lasts/.test(det)) ok(mode + ': the worker detail card says "A hire lasts 6 hours"', /A hire lasts 6 hours of real time/.test(det), det.match(/A hire lasts[^.]*\./)?.[0]);
    // 2. close + reopen: the saved end times survive a reload
    await page.evaluate(() => { const ps = window.__ps; localStorage.setItem('petalspire.v03', JSON.stringify(ps.state)); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 60000 });
    await page.waitForFunction(() => !document.getElementById('studio-splash'), null, { timeout: 10000 }).catch(() => {});
    await page.tap('#btn-start', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const c = await workers(page);
    ok(mode + ': after closing and reopening both end times are unchanged', c.workers['home~m'] && c.workers['home~m'].end === m.end && c.workers.home.end === save.workers.home.end, { m: c.workers['home~m'] && c.workers['home~m'].end - m.end });
    await ctx.close();
    ok(mode + ': no page errors (new hire + reopen)', errors.length === 0, errors);
  }
  // 3. app closed for 5 h with a 6 h shift: reopened it is still working with about 1 h left, and the Gardener (37 min left) is over
  {
    const closed = 5 * H;
    const save = makeSave(t, { manager: { agoMs: 0 }, closedMs: closed });
    const { page, ctx, errors } = await boot(mode, save);
    const a = await workers(page), m = a.workers['home~m'], g = a.workers.home;
    ok(mode + ': closed 5 h → the 6 h Manager is still working, about 1 h left', !!m && m.status.working && m.status.left > 55 * M && m.status.left <= 61 * M, m && m.status);
    ok(mode + ': … and its countdown reads 1h / 59m style', !!m && /^🧺 ⏱ (1h|59m|60m)$/.test(m.timer.t), m && m.timer);
    ok(mode + ': … and its end time is unchanged by the reopen', !!m && m.end === save.managers.home.end);
    ok(mode + ': the 37-min Gardener ended while closed: "Shift over", ended flag set', !!g && !g.status.working && g.ended === true, g && { s: g.status.txt, e: g.ended });
    await ctx.close();
    ok(mode + ': no page errors (closed 5 h)', errors.length === 0, errors);
  }
  // 4. closed for 7 h: the 6 h shift is over, hire again works for another 6 h
  {
    const closed = 7 * H;
    const save = makeSave(t, { manager: { agoMs: 0 }, closedMs: closed });
    const { page, ctx, errors } = await boot(mode, save);
    const a = await workers(page), m = a.workers['home~m'];
    ok(mode + ': closed 7 h → the Manager shows "Shift over · hire again"', !!m && !m.status.working && m.status.txt === 'Shift over · hire again' && m.ended === true, m && m.status);
    const p = await page.evaluate(() => { const ps = window.__ps; const c0 = ps.state.coins; const okp = ps.payWorker('home~m'); const w = ps.state.managers.home; return { okp, spent: c0 - ps.state.coins, len: w.end - w.hired }; });
    ok(mode + ': hiring again costs 2000 and starts another 6 h shift', p.okp === true && p.spent === 2000 && p.len === 6 * H, p);
    await ctx.close();
    ok(mode + ': no page errors (closed 7 h)', errors.length === 0, errors);
  }
}

await browser.close();
webServer.close(); nativeServer.close();
if (fails.length) { console.error('FAILED', fails); process.exit(1); }
console.log('all passed');
