// The iOS bundle (www/) must get past the title screen on a real-shaped native bridge, for a fresh install and for
// existing saves — including one whose Other World plants finished blooming while the app was closed (build 21 threw a
// TDZ ReferenceError at start-up for that save and the title's Begin/Continue button did nothing).
// Runs with navigator.webdriver hidden so the device-only paths (studio splash, offers, tracker skip) match the iPhone.
//   node scripts/bundle-www.mjs && node tests/native-boot.mjs        (WEBKIT=1 also runs Playwright WebKit if installed)
import { chromium, webkit } from 'playwright';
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
const webBase = `http://127.0.0.1:${webServer.address().port}/`;
const nativeBase = `http://127.0.0.1:${nativeServer.address().port}/`;

const fails = [];
const ok = (name, pass, detail) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail != null ? ' — ' + JSON.stringify(detail) : ''}`); if (!pass) fails.push(name); };
const blockNet = (page) => page.route(/appwrite\.io|googleapis|gstatic|googlesyndication|doubleclick/, (r) => r.abort());

const now = Date.now();
const baseSave = { v: 3, coins: 4000, wood: 400, jewels: 27, introDone: true, tut: { done: true }, guideDone: true, lots: { home: true }, standBuilt: true, marketBuilt: true, marketAvail: true, barrel: true,
  beds: ['home-0'], tiles: Array(9).fill(null), barrels: { home: { x: -1.15, z: 4.25, w: 20, at: now, lv: 2 } }, marketWelcome: { done: true },
  // fields left behind by the removed redeem-code system must still load
  codes: { LOVEBUG: 1, EARLYBLOOM: 1 }, codeJewels: { EARLYBLOOM: 1 }, decorInv: { d8_lovebug: 1 }, inv: { seed_moonflower: 9, seed_crystalrose: 9, seed_sunpetal: 9 } };

// A save made by the game itself: 9 Other World plants that finished growing while the app was closed (bloomed never set).
async function makeAwaySave(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage(); await blockNet(page);
  await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(baseSave));
  await page.goto(webBase, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 300000 });
  const raw = await page.evaluate(() => {
    const ps = window.__ps, S = ps.state, sps = ['moonflower', 'crystalrose', 'sunpetal'];
    for (let i = 0; i < 9; i++) { try { ps.plantTile(i, sps[i % 3]); } catch (_) {} if (!S.tiles[i]) S.tiles[i] = { sp: sps[i % 3] }; ps.ripeTile(i); }
    ps.skipBloom(); for (const t of S.tiles) if (t) delete t.bloomed;
    const raw = JSON.stringify(S); localStorage.setItem('petalspire.v03', raw); return raw;
  });
  await ctx.close();
  return raw;
}

async function boot(browser, engine, label, { local = null, mirror = null, hang = [], breakMain = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage(); await blockNet(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  if (breakMain) await page.route(/\/js\/main\.js$/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new ReferenceError("simulated start-up failure");' }));
  await page.addInitScript(({ local, mirror, hang }) => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });   // device paths, not test shortcuts
    if (local) localStorage.setItem('petalspire.v03', local);
    // Shape of Capacitor iOS native-bridge.js: webkit bridge, PluginHeaders, nativePromise (no registerPlugin).
    window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
    window.__calls = [];
    const M = (name, methods) => ({ name, methods: methods.map((m) => ({ name: m, rtype: 'promise' })) });
    const headers = [
      M('Preferences', ['get', 'set', 'remove', 'keys', 'clear']),
      M('StatusBar', ['setOverlaysWebView', 'hide', 'show', 'setStyle', 'setBackgroundColor']),
      M('Browser', ['open', 'close']),
      M('AdMob', ['initialize', 'requestConsentInfo', 'showConsentForm', 'trackingAuthorizationStatus', 'requestTrackingAuthorization', 'prepareRewardVideoAd', 'showRewardVideoAd', 'prepareInterstitial', 'showInterstitial', 'showBanner', 'hideBanner', 'resumeBanner', 'removeBanner', 'addListener', 'removeListener']),
      M('PetalspireStore', ['loadProducts', 'purchase', 'finish', 'restore', 'addListener', 'removeListener']),
    ];
    const answer = (p, m, o) => {
      if (p === 'Preferences' && m === 'get') return { value: o?.key === 'petalspire.native.mirror' ? mirror : null };
      if (m === 'addListener') return 'cb' + Math.random();
      if (p === 'AdMob' && m === 'requestConsentInfo') return { status: 'NOT_REQUIRED', isConsentFormAvailable: false };
      if (p === 'AdMob' && m === 'trackingAuthorizationStatus') return { status: 'notDetermined' };
      if (p === 'AdMob' && m === 'requestTrackingAuthorization') return { status: 'authorized' };
      if (p === 'PetalspireStore' && m === 'loadProducts') return { products: [], requested: 6 };
      return {};
    };
    window.Capacitor = { PluginHeaders: headers, Plugins: {},
      nativePromise: (p, m, o) => { window.__calls.push(p + '.' + m); if (hang.includes(p + '.' + m) || hang.includes(p + '.*')) return new Promise(() => {}); return new Promise((r) => setTimeout(() => r(answer(p, m, o)), 5)); },
      nativeCallback: (p, m) => { window.__calls.push(p + '.' + m); return 'cb1'; } };
  }, { local, mirror, hang });
  await page.goto(nativeBase, { waitUntil: 'domcontentloaded' });
  const t0 = Date.now();
  // poll: the game module is ready (data-garden-ready) or the boot safety net has reported a failure
  let ready = null;
  while (Date.now() - t0 < 45000) { ready = await page.evaluate(() => ({ ps: document.documentElement.dataset.gardenReady === '1', bootError: window.__psBootError || '', platform: window.Capacitor?.getPlatform?.() })).catch(() => null); if (ready && (ready.ps || ready.bootError)) break; await page.waitForTimeout(250); }
  // the studio splash (device only) lifts after 1.7 s
  await page.waitForFunction(() => !document.getElementById('studio-splash'), null, { timeout: 300000 }).catch(() => {});
  let tapError = '';
  await page.tap('#btn-start', { timeout: 180000 }).catch((e) => { tapError = e.message.split('\n')[0]; });
  let after = null;
  const t1 = Date.now();
  while (Date.now() - t1 < 4000) { after = await page.evaluate(() => ({ onTitle: document.body.classList.contains('on-title'), titleHidden: !!document.getElementById('title')?.classList.contains('hidden'), btn: document.getElementById('btn-start')?.textContent || '' })).catch(() => null); if (after && !after.onTitle && after.titleHidden) break; await page.waitForTimeout(200); }
  await page.waitForTimeout(3000);   // let a catch-up bloom finish
  const late = await page.evaluate(() => {
    // the bundled app has no test hooks: read the saved garden, and treat a visible "Bloom tap to skip" as a bloom still playing
    let tiles = []; try { tiles = JSON.parse(localStorage.getItem('petalspire.v03') || '{}').tiles || []; } catch (_) {}
    const bs = document.getElementById('bloom-skip');
    return { bloomPlaying: !!bs && !bs.classList.contains('hidden'), unbloomed: tiles.filter((p) => p && !p.bloomed && ['moonflower', 'crystalrose', 'sunpetal'].includes(p.sp)).length, calls: [...new Set(window.__calls)] };
  }).catch(() => ({}));
  await ctx.close();
  return { engine, label, ready, after, late, errors, tapError };
}

const engines = [['chromium', () => chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })]];
if (process.env.WEBKIT === '1') engines.push(['webkit', () => webkit.launch()]);

for (const [engine, launch] of engines) {
  let browser;
  try { browser = await launch(); } catch (e) { ok(`${engine}: browser launches`, engine !== 'chromium', e.message.split('\n')[0]); continue; }
  const awaySave = await makeAwaySave(browser);
  ok(`${engine}: the away save really has 9 ripe Other World plants without the bloomed flag`, JSON.parse(awaySave).tiles.filter((p) => p && !p.bloomed && ['moonflower', 'crystalrose', 'sunpetal'].includes(p.sp)).length === 9);
  const scenarios = [
    ['fresh install', {}],
    ['existing save (redeem-code leftovers)', { local: JSON.stringify(baseSave) }],
    ['existing save restored only from the Preferences mirror', { mirror: JSON.stringify({ 'petalspire.v03': JSON.stringify(baseSave) }) }],
    ['existing save with Other World blooms that finished while closed', { local: awaySave }],
    ['away save + AdMob/ATT never answers', { local: awaySave, hang: ['AdMob.*'] }],
    ['away save + StoreKit never answers', { local: awaySave, hang: ['PetalspireStore.*'] }],
    ['existing save + status bar never answers', { local: JSON.stringify(baseSave), hang: ['StatusBar.*'] }],
  ];
  for (const [label, opts] of scenarios) {
    const r = await boot(browser, engine, label, opts);
    ok(`${engine}: ${label} — game module starts on the iOS bridge`, r.ready?.ps && r.ready.platform === 'ios' && !r.ready.bootError, r.ready);
    ok(`${engine}: ${label} — Begin/Continue dismisses the title`, r.after && !r.after.onTitle && r.after.titleHidden, r.tapError ? { ...r.after, tapError: r.tapError } : r.after);
    ok(`${engine}: ${label} — no page errors`, r.errors.length === 0, r.errors.slice(0, 4));
    if (label.includes('Other World')) ok(`${engine}: ${label} — one catch-up bloom, then none left pending or playing`, r.late.unbloomed === 0 && !r.late.bloomPlaying, r.late);
  }
  const broken = await boot(browser, engine, 'game module throws at start-up', { local: JSON.stringify(baseSave), breakMain: true });
  ok(`${engine}: a start-up failure is reported instead of a dead Begin button`, !!broken.ready?.bootError && /Try again/.test(broken.after?.btn || ''), { bootError: (broken.ready?.bootError || '').slice(0, 80), btn: broken.after?.btn });
  await browser.close();
}

webServer.close(); nativeServer.close();
if (fails.length) { console.error(`\n${fails.length} failed: ${fails.join(', ')}`); process.exit(1); }
console.log('\nAll native boot tests passed.');
