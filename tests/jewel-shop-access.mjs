// The Jewel Shop must be obviously reachable (Apple 5.6: nothing may look hidden):
//   1. one tap on the HUD jewel pill / its "+" opens the Jewel Shop;
//   2. Market shows a top-level "Jewel Shop" tab that opens the Jewel Shop.
// Checked at 390x844 in the web build and in the bundled iOS copy (www/) on a simulated Capacitor iOS bridge.
//   node scripts/bundle-www.mjs && node tests/jewel-shop-access.mjs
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
const bases = { web: `http://127.0.0.1:${webServer.address().port}/`, native: `http://127.0.0.1:${nativeServer.address().port}/` };

const fails = [];
const ok = (name, pass, detail) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail != null ? ' — ' + JSON.stringify(detail) : ''}`); if (!pass) fails.push(name); };
const save = JSON.stringify({ v: 3, coins: 4000, wood: 400, jewels: 3, introDone: true, tut: { done: true }, guideDone: true, lots: { home: true }, standBuilt: true, marketBuilt: true, marketAvail: true,
  beds: ['home-0'], tiles: Array(9).fill(null), marketWelcome: { done: true } });
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

// Start-up cards (Daily Garden Gift, Starter Pack, bundles) can appear a few seconds after Continue on a loaded machine,
// so keep closing them until none has shown up for a quiet stretch.
async function dismissCards(page) {
  let quietSince = Date.now(); const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    const closed = await page.evaluate(() => {
      const els = [...document.querySelectorAll('.cozy-modal button, button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && /^\s*[×x]\s*$/.test(e.textContent) && !e.closest('.hidden') && !e.closest('#panel') && getComputedStyle(e).visibility !== 'hidden'; });
      if (!els.length) return false; els[els.length - 1].click(); return true;
    });
    if (closed) quietSince = Date.now();
    const modalUp = await page.evaluate(() => [...document.querySelectorAll('.cozy-modal')].some((m) => { const r = m.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !m.classList.contains('hidden'); }));
    if (!modalUp && Date.now() - quietSince > 3500) return;
    await page.waitForTimeout(300);
  }
}
// One real tap at the element's centre (touchscreen on the touch context): never retried, so a slow
// machine can't turn it into a second tap that toggles the shop closed again.
async function tapOnce(page, sel) {
  await dismissCards(page);
  const el = page.locator(sel).first();
  await el.waitFor({ state: 'visible', timeout: 120000 });
  const box = await el.boundingBox();
  if (!box) throw new Error('no box for ' + sel);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

async function boot(mode) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.route(/appwrite\.io|googleapis|gstatic|googlesyndication|doubleclick/, (r) => r.abort());
  await page.addInitScript(({ save, mode }) => {
    localStorage.setItem('petalspire.v03', save);
    if (mode !== 'native') return;
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    // Shape of Capacitor iOS native-bridge.js (see tests/native-boot.mjs); the App Store returns all 6 products.
    window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
    const M = (name, methods) => ({ name, methods: methods.map((m) => ({ name: m, rtype: 'promise' })) });
    window.Capacitor = { PluginHeaders: [
      M('Preferences', ['get', 'set', 'remove', 'keys', 'clear']),
      M('StatusBar', ['setOverlaysWebView', 'hide', 'show', 'setStyle', 'setBackgroundColor']),
      M('Browser', ['open', 'close']),
      M('AdMob', ['initialize', 'requestConsentInfo', 'showConsentForm', 'trackingAuthorizationStatus', 'requestTrackingAuthorization', 'prepareRewardVideoAd', 'showRewardVideoAd', 'prepareInterstitial', 'showInterstitial', 'showBanner', 'hideBanner', 'resumeBanner', 'removeBanner', 'addListener', 'removeListener']),
      M('PetalspireStore', ['loadProducts', 'purchase', 'finish', 'restore', 'addListener', 'removeListener']),
    ], Plugins: {},
    nativePromise: (p, m, o) => new Promise((r) => setTimeout(() => {
      if (p === 'PetalspireStore' && m === 'loadProducts') return r({ products: o.productIds.map((x) => ({ productId: x, displayPrice: '$1.99' })), requested: o.productIds.length, storefront: 'USA', canPay: true });
      if (p === 'AdMob' && m === 'requestConsentInfo') return r({ status: 'NOT_REQUIRED', isConsentFormAvailable: false });
      if (p === 'AdMob' && m === 'trackingAuthorizationStatus') return r({ status: 'authorized' });
      r({});
    }, 5)),
    nativeCallback: () => 'cb1' };
  }, { save, mode });
  await page.goto(bases[mode], { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.gardenReady === '1', null, { timeout: 300000 });
  await page.waitForFunction(() => !document.getElementById('studio-splash'), null, { timeout: 10000 }).catch(() => {});
  await page.tap('#btn-start', { timeout: 600000 });
  await page.waitForFunction(() => !document.body.classList.contains('on-title'), null, { timeout: 180000 });
  await page.waitForTimeout(1500);
  await dismissCards(page);
  return { page, ctx, errors };
}

const shop = (page) => page.evaluate(() => {
  const panel = document.getElementById('panel'), body = document.getElementById('panel-body');
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.5; };
  const cards = [...body.querySelectorAll('.jewel-card')];
  return {
    open: !panel.classList.contains('hidden') && vis(panel),
    title: document.getElementById('panel-title').textContent.trim(),
    hero: vis(body.querySelector('.jewel-hero')),
    cards: cards.length, cardsVisible: cards.filter(vis).length,
    prices: cards.map((c) => c.querySelector('em')?.textContent.trim()),
    offers: body.querySelectorAll('[data-offer-card], .shop-offers > *').length,
    noads: body.querySelectorAll('.noads-card').length,
    down: body.querySelector('[data-store-down]')?.innerText.replace(/\s+/g, ' ') || '',
    nativeClass: document.documentElement.classList.contains('native-app'),
  };
});
const inShop = (s, mode) => s.open && s.title === 'Jewel Shop' && s.hero && (mode === 'native' ? s.cardsVisible === 3 && !s.down : s.cards === 0);

for (const mode of ['web', 'native']) {
  // 1a. one tap on the pink "+" of the jewel pill
  {
    const { page, ctx, errors } = await boot(mode);
    if (mode === 'native') ok(`${mode}: running as the native app (html.native-app)`, await page.evaluate(() => document.documentElement.classList.contains('native-app')));
    const pill = await page.evaluate(() => { const e = document.querySelector('#pill-jewels em'); const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { shown: r.width > 0, hit: !!t && !!t.closest('#pill-jewels') }; });
    ok(`${mode}: the HUD jewel pill and "+" are visible and not covered`, pill.shown && pill.hit, pill);
    await tapOnce(page, '#pill-jewels em').catch((e) => ok(`${mode}: tap on "+"`, false, e.message.split('\n')[0]));
    await page.waitForFunction(() => { const p = document.getElementById('panel'); return !p.classList.contains('hidden') && +getComputedStyle(p).opacity > 0.5; }, null, { timeout: 8000 }).catch(() => {});
    const s = await shop(page);
    ok(`${mode}: one tap on the HUD "+" opens the Jewel Shop${mode === 'native' ? ' with the 3 jewel IAPs visible' : ''}`, inShop(s, mode), s);
    await ctx.close();
    ok(`${mode}: no page errors (HUD +)`, errors.length === 0, errors);
  }
  // 1b. one tap on the jewel pill itself (the gem / count)
  {
    const { page, ctx, errors } = await boot(mode);
    await tapOnce(page, '#jewel-count').catch((e) => ok(`${mode}: tap on pill`, false, e.message.split('\n')[0]));
    await page.waitForFunction(() => { const p = document.getElementById('panel'); return !p.classList.contains('hidden') && +getComputedStyle(p).opacity > 0.5; }, null, { timeout: 8000 }).catch(() => {});
    const s = await shop(page);
    ok(`${mode}: one tap on the HUD jewel pill opens the Jewel Shop${mode === 'native' ? ' with the 3 jewel IAPs visible' : ''}`, inShop(s, mode), s);
    await ctx.close();
    ok(`${mode}: no page errors (HUD pill)`, errors.length === 0, errors);
  }
  // 2. Market -> Jewel Shop tab
  {
    const { page, ctx, errors } = await boot(mode);
    await tapOnce(page, '#tab-market').catch((e) => ok(`${mode}: tap Market`, false, e.message.split('\n')[0]));
    await page.waitForTimeout(700);
    const tabs = await page.evaluate(() => {
      const seg = document.querySelector('#panel-body .seg.market-seg');
      const t = seg?.querySelector('[data-jewel-tab]');
      const r = t?.getBoundingClientRect();
      const hit = r ? document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) : null;
      return { title: document.getElementById('panel-title').textContent.trim(), labels: seg ? [...seg.querySelectorAll('button')].map((b) => b.textContent.trim()) : [],
        icon: !!t?.querySelector('i svg, i img, svg'), shown: !!r && r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight, hit: !!hit && !!hit.closest('[data-jewel-tab]'), rect: r ? [r.x | 0, r.y | 0, r.width | 0, r.height | 0] : null };
    });
    ok(`${mode}: Market shows a top-level "Jewel Shop" tab with the gem icon, visible without scrolling`, /Supply Market/.test(tabs.title) && tabs.labels.includes('Jewel Shop') && tabs.icon && tabs.shown && tabs.hit, tabs);
    await tapOnce(page, '#panel-body [data-jewel-tab]').catch((e) => ok(`${mode}: tap Jewel Shop tab`, false, e.message.split('\n')[0]));
    await page.waitForFunction(() => { const p = document.getElementById('panel'); return !p.classList.contains('hidden') && +getComputedStyle(p).opacity > 0.5; }, null, { timeout: 8000 }).catch(() => {});
    const s = await shop(page);
    ok(`${mode}: Market → Jewel Shop tab opens the Jewel Shop${mode === 'native' ? ' with the 3 jewel IAPs visible' : ''}`, inShop(s, mode), s);
    // Supplies / Card Packs still switch inside the Market
    await tapOnce(page, '#panel-close').catch(() => {});
    await page.waitForTimeout(400);
    await tapOnce(page, '#tab-market').catch(() => {});
    await page.waitForTimeout(500);
    await page.tap('#panel-body [data-tab="packs"]').catch(() => {});
    await page.waitForTimeout(500);
    const packs = await page.evaluate(() => ({ title: document.getElementById('panel-title').textContent.trim(), on: document.querySelector('#panel-body [data-tab="packs"]')?.classList.contains('on') }));
    ok(`${mode}: the Card Packs tab still works`, /Supply Market/.test(packs.title) && packs.on, packs);
    await ctx.close();
    ok(`${mode}: no page errors (Market tab)`, errors.length === 0, errors);
  }
}

await browser.close();
webServer.close(); nativeServer.close();
if (fails.length) { console.error('FAILED', fails); process.exit(1); }
console.log('all passed');
