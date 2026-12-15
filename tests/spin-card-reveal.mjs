// A card won on the Bonus Wheel opens with the same reveal as a Card Pack (tin, flip, rarity glow, card art + name, Collect):
//   1. a card prize (1 card / 2 cards / a decoration card) opens the pack reveal over the wheel, with the wheel's "i" for the odds;
//   2. tapping the tin deals the card face down, one tap flips it (card art, name, tier), Collect closes the reveal;
//   3. the card is granted exactly once (at spin time, as before) and tapping through changes nothing;
//   4. closing the wheel mid-spin still reveals the card; coins / wood prizes keep their popup and show no reveal.
// Checked at 390x844 in the web build and in the bundled iOS copy (www/) on a simulated Capacitor iOS bridge.
//   node scripts/bundle-www.mjs && node tests/spin-card-reveal.mjs
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const www = path.join(root, 'www');
const SHOTS = process.env.SHOTS || '/workspace/petalspire-spin-reveal';
fs.mkdirSync(SHOTS, { recursive: true });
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
const save = JSON.stringify({ v: 3, coins: 500, wood: 100, jewels: 3, spins: 12, introDone: true, tut: { done: true }, guideDone: true, lots: { home: true }, standBuilt: true, marketBuilt: true, marketAvail: true,
  beds: ['home-0'], tiles: Array(9).fill(null), marketWelcome: { done: true } });
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

// Start-up cards (Daily Garden Gift, Starter Pack, bundles) can appear a few seconds after Continue on a loaded machine,
// so keep closing them until none has shown up for a quiet stretch.
async function dismissCards(page) {
  let quietSince = Date.now(); const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    const closed = await page.evaluate(() => {
      const els = [...document.querySelectorAll('.cozy-modal button, button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && /^\s*[×x]\s*$/.test(e.textContent) && !e.closest('.hidden') && !e.closest('#panel') && !e.closest('#wheel-ov') && !e.closest('#reveal'); });
      if (!els.length) return false; els[els.length - 1].click(); return true;
    });
    if (closed) quietSince = Date.now();
    const modalUp = await page.evaluate(() => [...document.querySelectorAll('.cozy-modal')].some((m) => { const r = m.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !m.classList.contains('hidden'); }));
    if (!modalUp && Date.now() - quietSince > 3500) return;
    await page.waitForTimeout(300);
  }
}
// One real tap at the element's centre (touchscreen on the touch context).
async function tapOnce(page, sel) {
  const el = page.locator(sel).first();
  await el.waitFor({ state: 'visible', timeout: 15000 });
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
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById('studio-splash'), null, { timeout: 10000 }).catch(() => {});
  await page.tap('#btn-start', { timeout: 15000 });
  await page.waitForFunction(() => !document.body.classList.contains('on-title'), null, { timeout: 10000 });
  await page.waitForTimeout(1500);
  await dismissCards(page);
  await page.evaluate(() => { window.__ps.wheelFast = true; });   // the wheel itself is not under test: skip its 4.6 s spin
  return { page, ctx, errors };
}

const WOOD = 0, CARD = 4, CARD2 = 5;   // indexes into V8.wheel
const snap = (page) => page.evaluate(() => {
  const S = window.__ps.state, vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.3; };
  const R = document.getElementById('reveal');
  const cardsN = Object.values(S.cards || {}).reduce((a, c) => a + (c.n || 0), 0);
  const decoN = Object.values(S.decoCards || {}).reduce((a, n) => a + n, 0) + Object.values(S.decorInv || {}).reduce((a, n) => a + n, 0);
  const rr = R.getBoundingClientRect(), top = document.elementFromPoint(rr.left + rr.width / 2, rr.top + rr.height / 2);
  return { spins: S.spins, spinsDone: S.stats.spins || 0, coins: S.coins, wood: S.wood, cardsN, decoN,
    revealOpen: !R.classList.contains('hidden') && vis(R), stage: R.dataset.stage || '', title: R.querySelector('h2')?.textContent || '',
    onTop: !!top && R.contains(top), tin: vis(R.querySelector('#bigpack')), dealt: R.querySelectorAll('.deal .card.flip').length, flipped: R.querySelectorAll('.deal .card.flip.flipped').length,
    oddsI: !!R.querySelector('[data-odds-i="wheel"]'), swapBtns: R.querySelectorAll('.swap-btn').length, collect: vis(R.querySelector('[data-act="collect"]')),
    wheelUp: !!document.getElementById('wheel-ov'), pop: vis(document.querySelector('.wheel-pop.show')) };
});
const faces = (page) => page.evaluate(() => [...document.querySelectorAll('#reveal .deal .card.flip.flipped .front .card')].map((c) => ({
  id: c.dataset.card, rar: c.querySelector('.card-rar')?.textContent.trim(), name: c.querySelector('.card-name')?.textContent.trim(), art: !!c.querySelector('.card-art img, .card-art svg'),
  tag: c.querySelector('.new-tag, .dup-tag')?.textContent.trim() || '', visible: c.getBoundingClientRect().width > 40 })));
// the reveal fades in; wait for the tin to be visible and the overlay fully opaque
async function revealUp(page) {
  await page.waitForSelector('#reveal #bigpack', { state: 'visible', timeout: 10000 });
  await page.waitForFunction(() => +getComputedStyle(document.getElementById('reveal')).opacity > 0.95, null, { timeout: 5000 });
  await page.waitForTimeout(300);
}
async function spinTo(page, idx, { rand } = {}) {
  await page.evaluate(({ idx, rand }) => { const ps = window.__ps; ps.state.spins = Math.max(ps.state.spins, 2); if (rand != null) { window.__rand0 = Math.random; Math.random = () => rand; } ps.setForcedWheel(idx); }, { idx, rand: rand ?? null });
  await tapOnce(page, '#wheel-go');
  if (rand != null) await page.evaluate(() => { Math.random = window.__rand0; });
}
// Opens the tin, flips every card (taps the big hero card away if one shows), returns once Collect is up.
async function openAndFlip(page, count) {
  await page.waitForFunction(() => { const R = document.getElementById('reveal'); return R.querySelector('#bigpack') && !R.classList.contains('hidden'); }, null, { timeout: 15000 });
  await tapOnce(page, '#reveal #bigpack');
  await page.waitForFunction(() => document.getElementById('reveal').dataset.stage === 'deal', null, { timeout: 15000 });
  await page.waitForFunction((n) => document.querySelectorAll('#reveal .deal .card.flip').length === n, count, { timeout: 5000 });
  await page.waitForTimeout(900);   // the deal-in animation
  for (let k = 0; k < count; k++) {
    await page.evaluate(() => document.querySelector('#reveal .deal .card.flip:not(.flipped)')?.click());
    await page.waitForTimeout(500);
    for (let t = 0; t < 40; t++) { const st = await page.evaluate(() => document.getElementById('reveal').dataset.stage); if (st !== 'hero') break; await page.evaluate(() => document.querySelector('#reveal .hero-reveal')?.click()); await page.waitForTimeout(400); }
  }
  await page.waitForFunction(() => { const b = document.querySelector('#reveal [data-act="collect"]'); return b && b.getBoundingClientRect().width > 0; }, null, { timeout: 8000 });
  await page.waitForTimeout(500);
}

for (const mode of ['web', 'native']) {
  const { page, ctx, errors } = await boot(mode);
  if (mode === 'native') ok(mode + ': running as the native app (html.native-app)', await page.evaluate(() => document.documentElement.classList.contains('native-app')));
  await page.evaluate(() => window.__ps.openWheel());
  await page.waitForSelector('#wheel-ov', { state: 'attached', timeout: 15000 });

  // 1) a coin / wood prize keeps its popup and shows no reveal
  let before = await snap(page);
  await spinTo(page, WOOD);
  await page.waitForSelector('.wheel-pop.show', { timeout: 5000 });
  await page.waitForTimeout(1200);
  let s = await snap(page);
  ok(mode + ': wood prize → popup, no card reveal', s.pop && !s.revealOpen && s.wood > before.wood && s.cardsN === before.cardsN, { wood: [before.wood, s.wood], reveal: s.revealOpen });

  // 2) one card → the pack reveal
  before = await snap(page);
  await spinTo(page, CARD, { rand: 0.9 });   // 0.9: the plain card branch (not the decoration card)
  await revealUp(page);
  s = await snap(page);
  ok(mode + ': card prize → the pack reveal opens (tin)', s.revealOpen && s.stage === 'pack' && s.tin, s);
  ok(mode + ': the reveal is on top of the wheel, with the wheel "i" and no swap buttons', s.onTop && s.wheelUp && s.oddsI && s.swapBtns === 0, { onTop: s.onTop, odds: s.oddsI });
  ok(mode + ': the card is already granted once (spin used, +1 card copy)', s.spins === before.spins - 1 && s.spinsDone === before.spinsDone + 1 && s.cardsN === before.cardsN + 1, { cards: [before.cardsN, s.cardsN] });
  await openAndFlip(page, 1);
  s = await snap(page);
  const f = await faces(page);
  ok(mode + ': one card dealt and flipped, with art, name, tier', s.dealt === 1 && s.flipped === 1 && f.length === 1 && f[0].art && !!f[0].name && !!f[0].rar && f[0].visible, f);
  ok(mode + ': Collect is offered; still granted once', s.collect && s.cardsN === before.cardsN + 1, { cards: s.cardsN });
  if (mode === 'native') await page.screenshot({ path: path.join(SHOTS, 'spin-card-reveal.png') });
  await tapOnce(page, '#reveal [data-act="collect"]');
  await page.waitForTimeout(500);
  s = await snap(page);
  ok(mode + ': tapping Collect dismisses the reveal, back to the wheel, nothing granted again', !s.revealOpen && s.wheelUp && s.cardsN === before.cardsN + 1 && s.spins === before.spins - 1, s);

  // 3) a decoration card (the wheel's 1 Card prize is sometimes one)
  before = await snap(page);
  await spinTo(page, CARD, { rand: 0.1 });
  await revealUp(page);
  s = await snap(page);
  ok(mode + ': decoration card → granted once, pack reveal opens', s.revealOpen && s.decoN === before.decoN + 1 && s.cardsN === before.cardsN, { deco: [before.decoN, s.decoN] });
  await openAndFlip(page, 1);
  const fd = await faces(page);
  ok(mode + ': decoration card face shows art, name and tier', fd.length === 1 && fd[0].art && /^d8_/.test(fd[0].id) && !!fd[0].name && !!fd[0].rar, fd);
  await tapOnce(page, '#reveal [data-act="collect"]');
  await page.waitForTimeout(400);
  s = await snap(page);
  ok(mode + ': decoration reveal dismissed, granted once', !s.revealOpen && s.decoN === before.decoN + 1, s);

  // 4) two cards → two dealt cards in the same reveal
  before = await snap(page);
  await spinTo(page, CARD2);
  await revealUp(page);
  await openAndFlip(page, 2);
  s = await snap(page);
  const f2 = await faces(page);
  ok(mode + ': 2 Cards prize → two cards revealed, both granted once', s.dealt === 2 && s.flipped === 2 && f2.length === 2 && f2.every((c) => c.art && c.name && c.rar) && s.cardsN === before.cardsN + 2, { cards: [before.cardsN, s.cardsN], f2 });
  await tapOnce(page, '#reveal [data-act="collect"]');
  await page.waitForTimeout(400);
  s = await snap(page);
  ok(mode + ': dismissed, still granted once', !s.revealOpen && s.cardsN === before.cardsN + 2, { cards: s.cardsN });

  // 5) closing the wheel mid-spin still reveals the card
  before = await snap(page);
  await page.evaluate(() => { const ps = window.__ps; ps.state.spins = Math.max(ps.state.spins, 2); Math.random = (window.__rand0 = Math.random, () => 0.9); ps.setForcedWheel(4); document.getElementById('wheel-go').click(); Math.random = window.__rand0; document.querySelector('[data-v8="wheel-close"]').click(); });
  await revealUp(page);
  s = await snap(page);
  ok(mode + ': closing the wheel mid-spin still opens the card reveal, granted once', s.revealOpen && !s.wheelUp && s.cardsN === before.cardsN + 1, { reveal: s.revealOpen, wheel: s.wheelUp });
  await openAndFlip(page, 1);
  await tapOnce(page, '#reveal [data-act="collect"]');
  await page.waitForTimeout(400);
  s = await snap(page);
  ok(mode + ': ...and it dismisses', !s.revealOpen && s.cardsN === before.cardsN + 1, s);

  // 6) a normal Card Pack still works the same (reveal uses the swap + pack odds button)
  await page.evaluate(() => { window.__ps.state.jewels = 5; });
  const pk = await page.evaluate(() => { const ps = window.__ps; if (typeof ps.buyPack !== 'function') return null; ps.buyPack(); const R = document.getElementById('reveal'); return { open: !R.classList.contains('hidden'), packOdds: !!R.querySelector('[data-odds-i="pack"]'), over: R.classList.contains('over-wheel') }; });
  if (pk) ok(mode + ': a bought Card Pack still opens as before (pack odds "i", not over the wheel)', pk.open && pk.packOdds && !pk.over, pk);
  ok(mode + ': no page errors', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}
await browser.close(); webServer.close(); nativeServer.close();
console.log(fails.length ? `\n${fails.length} FAILED: ${fails.join('; ')}` : '\nALL PASS');
process.exit(fails.length ? 1 : 0);
