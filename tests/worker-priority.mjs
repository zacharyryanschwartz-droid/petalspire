// Worker Priorities: each hired worker has an ordered, switchable priority list (drag handle + up / down + switch) that decides
// which task it does next; defaults (everything off) keep the old random behaviour; saved per worker and migrated for old saves.
//   node scripts/bundle-www.mjs && node tests/worker-priority.mjs        (web build and the bundled iOS copy www/ on a fake Capacitor bridge)
//   SHOTS=/some/dir node tests/worker-priority.mjs                         (also saves a 390x844 screenshot of the Priorities panel)
import * as WP from '../js/worker-priority.js';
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
  fs.readFile(f, (e, b) => {
    if (e) { res.writeHead(404); res.end(); return; }
    // The shipped app has no test hooks. This local test server adds read/drive access only to the response it sends.
    if (dir === www && f === path.join(www, 'js/main.js')) {
      let code = b.toString();
      if (/window\.__ps\b/.test(code)) { res.writeHead(500); res.end('bundled app contains test hooks'); return; }
      const marker = "document.documentElement.dataset.gardenReady = '1';";
      if (code.split(marker).length !== 2) { res.writeHead(500); res.end('startup marker not found'); return; }
      code = code.replace(marker, "window.__ps = { get state() { return S; }, ITEMS, bagOf, openPanel, plantTile: plant, ripeTile, get standCap() { return standCap(); }, wkRec, workerPass };\n" + marker);
      b = code;
    }
    res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(b);
  });
});
const webServer = serve(root), nativeServer = serve(www);
await new Promise((r) => webServer.listen(0, '127.0.0.1', r));
await new Promise((r) => nativeServer.listen(0, '127.0.0.1', r));
const bases = { web: `http://127.0.0.1:${webServer.address().port}/`, native: `http://127.0.0.1:${nativeServer.address().port}/` };

const fails = [];
const ok = (name, pass, detail) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail != null ? ' — ' + JSON.stringify(detail) : ''}`); if (!pass) fails.push(name); };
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
  await el.waitFor({ state: 'visible', timeout: 15000 });
  const box = await el.boundingBox();
  if (!box) throw new Error('no box for ' + sel);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

async function boot(mode, save) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.route(/appwrite\.io|googleapis|gstatic|googlesyndication|doubleclick/, (r) => r.abort());
  await page.addInitScript(({ save, mode }) => {
    if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', save);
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
  return { page, ctx, errors };
}


const SHOTS = process.env.SHOTS || '';

// ---------- 1. the rules, on their own (no browser) ----------
{
  const items = [{ id: 'a', have: 30, price: 10, on: 0 }, { id: 'b', have: 30, price: 50, on: 0 }, { id: 'c', have: 30, price: 25, on: 0 }];
  const tot = (p) => p.reduce((n, x) => n + x.q, 0), q = (p, id) => p.find((x) => x.id === id)?.q || 0;
  const none = WP.stockPlan(items, 18, [], ['c', 'a', 'b']);
  ok('no priority on: old behaviour, in the shuffled order, as many as fit', JSON.stringify(none) === JSON.stringify([{ id: 'c', q: 18 }]), none);
  const rich = WP.stockPlan(items, 18, ['priciest'], ['c', 'a', 'b']);
  ok('Most expensive first: the priciest item takes the stand', JSON.stringify(rich) === JSON.stringify([{ id: 'b', q: 18 }]), rich);
  const rich2 = WP.stockPlan([{ ...items[1], have: 5 }, items[2], items[0]], 18, ['priciest'], ['a', 'b', 'c']);
  ok('Most expensive first: then the next priciest', rich2.map((x) => x.id + x.q).join() === 'b5,c13', rich2);
  const vari = WP.stockPlan(items, 18, ['variety'], ['c', 'a', 'b']);
  ok('Most variety: every product gets a share (6 / 6 / 6)', vari.length === 3 && vari.every((x) => x.q === 6), vari);
  const vari2 = WP.stockPlan([{ ...items[0], on: 5 }, items[1]], 6, ['variety'], ['a', 'b']);
  ok('Most variety: a product already on the stand gets fewer', q(vari2, 'b') === 5 && q(vari2, 'a') === 1, vari2);
  const low = WP.stockPlan([{ id: 'a', have: 10, price: 10, on: 2 }, { id: 'b', have: 10, price: 50, on: 0 }, { id: 'c', have: 10, price: 25, on: 20 }], 4, ['low'], ['b', 'c', 'a']);
  ok('Restock low items: the item running low is topped up first', q(low, 'a') === 2 && tot(low) === 4, low);
  const both = WP.stockPlan(items, 18, ['priciest', 'variety'], ['c', 'a', 'b']);
  ok('list order matters: priciest above variety = priciest wins', JSON.stringify(both) === JSON.stringify([{ id: 'b', q: 18 }]), both);
  const both2 = WP.stockPlan(items, 18, ['variety', 'priciest'], ['c', 'a', 'b']);
  ok('list order matters: variety above priciest = spread out', both2.length === 3 && both2.every((x) => x.q === 6), both2);
  const tasks = [{ kind: 'stand', c: 'rack' }, { kind: 'stock' }, { kind: 'orders' }, { kind: 'stand', c: 'still' }];
  const kinds = (a) => WP.mgrTaskOrder(tasks, a).map((t) => t.kind + (t.c ? ':' + t.c : '')).join();
  ok('no priority: task order is left as shuffled', kinds([]) === 'stand:rack,stock,orders,stand:still', kinds([]));
  ok('Fill orders first: the order run goes first', kinds(['orders']).startsWith('orders'), kinds(['orders']));
  ok('Make products first: stands before the stock trip', kinds(['make']) === 'stand:rack,stand:still,stock,orders', kinds(['make']));
  ok('Restock low items: the stock trip goes first', kinds(['low']).startsWith('stock'), kinds(['low']));
  ok('reordered list changes the task order (orders above make / below make)', kinds(['orders', 'make']).split(',')[0] === 'orders' && kinds(['make', 'orders']).split(',').slice(0, 2).join() === 'stand:rack,stand:still', [kinds(['orders', 'make']), kinds(['make', 'orders'])]);
  const units = [{ n: 1 }, { n: 2, ripe: true }, { n: 3, thirsty: true }, { n: 4, empty: true }];
  const gOrd = (a) => WP.gardenerOrder(units, a).map((u) => u.n).join('');
  ok('Gardener: no priority keeps the order', gOrd([]) === '1234', gOrd([]));
  ok('Gardener: Harvest ripe first', gOrd(['harvest']) === '2134', gOrd(['harvest']));
  ok('Gardener: Water thirsty first, then Replant empty', gOrd(['water', 'replant']) === '3412', gOrd(['water', 'replant']));
  ok('Gardener: the list order decides', gOrd(['replant', 'harvest', 'water']) === '4231', gOrd(['replant', 'harvest', 'water']));
  const n1 = WP.prioNorm('m', [{ id: 'low', on: true }, { id: 'nope', on: true }, { id: 'low', on: false }, { id: 'orders', on: 1 }]);
  ok('saved lists are repaired: unknown / duplicate ids dropped, missing options added (off) at the end', n1.map((x) => x.id + (x.on ? '+' : '-')).join() === 'low+,orders+,variety-,priciest-,make-', n1);
  ok('defaults: every option is off, in the listed order', WP.prioDefault('m').map((x) => x.id + x.on).join() === 'ordersfalse,varietyfalse,priciestfalse,makefalse,lowfalse' && WP.prioDefault('g').map((x) => x.id).join() === 'harvest,water,replant' && WP.prioDefault('g').every((x) => !x.on));
  ok('move helper keeps every item and moves one', WP.prioMove(WP.prioDefault('m'), 3, 0).map((x) => x.id).join() === 'make,orders,variety,priciest,low');
}

// ---------- 2. in the game ----------
const NOW = Date.now();
const mkSave = (extra = {}) => JSON.stringify({ v: 3, coins: 9000, wood: 400, jewels: 3, introDone: true, tut: { done: true }, guideDone: true, lots: { home: true }, standBuilt: true, marketBuilt: true, marketAvail: true, rackBuilt: true, rackAvail: true, mapOpen: true,
  beds: ['home-0', 'home-1'], tiles: Array(18).fill(null), marketWelcome: { done: true }, barrel: true, barrels: { home: { x: -1.15, z: 4.25, w: 20, at: NOW, lv: 2 } },
  // workers hired by an older build: no "prio" on them
  workers: { home: { x: 0, z: 0, hired: NOW, end: NOW + 3600e3, last: NOW, done: {}, made: [] } }, managers: { home: { x: 1, z: 0, hired: NOW, end: NOW + 3600e3, last: NOW, done: {}, made: [] } }, ...extra });

async function reboot(page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById('studio-splash'), null, { timeout: 10000 }).catch(() => {});
  await page.tap('#btn-start', { timeout: 15000 });
  await page.waitForFunction(() => !document.body.classList.contains('on-title'), null, { timeout: 10000 });
  await page.waitForTimeout(1200);
  await dismissCards(page);
}
const ids = (l) => l.map((x) => x.id).join();
const onIds = (l) => l.filter((x) => x.on).map((x) => x.id).join();

// One Market Manager pass with a time budget for ONE task, from a known Bag / stand / orders / rack. Everything runs inside one evaluate, so the live game loop can't step in.
const mgrPass = (page, o) => page.evaluate((o) => {
  const ps = window.__ps, S = ps.state, w = ps.wkRec('home~m'), bag = ps.bagOf('home');
  for (const id of Object.keys(bag)) if (/^(dried_|flower_|tinc_|oil_)/.test(id)) delete bag[id];
  Object.assign(bag, o.inv); S.stand = { ...(o.stand || {}) }; S.rack = S.rack.map(() => null);
  S.orders.home.slots = o.order ? [{ id: 't1', items: o.order, at: Date.now(), exp: Date.now() + 1e9 }, { wait: Date.now() + 1e9 }] : [{ wait: Date.now() + 1e9 }, { wait: Date.now() + 1e9 }];
  w.prio = o.prio.map(([id, on]) => ({ id, on })); w.made = o.made || []; w.last = Date.now(); w.debt = 4900; const coins = S.coins;
  const n = ps.workerPass('home~m');
  return { n, stand: { ...S.stand }, bag: { ...bag }, rack: S.rack.filter(Boolean).length, orderOpen: !!S.orders.home.slots[0].items, coins: S.coins - coins, standTotal: Object.values(S.stand).reduce((a, b) => a + b, 0), cap: typeof ps.standCap === 'function' ? ps.standCap() : ps.standCap };
}, o);

async function suite(mode) {
  const { page, ctx, errors } = await boot(mode, mkSave());
  const P = (n) => `${mode}: ${n}`;
  const run = (o) => mgrPass(page, o);
  const ord = (...on) => [...on, ...['orders', 'variety', 'priciest', 'make', 'low'].filter((x) => !on.includes(x))].map((id) => [id, on.includes(id)]);   // the list, the named ones first and switched on
  // three dried herbs, cheapest / middle / priciest
  const herbs = await page.evaluate(() => { const I = window.__ps.ITEMS; const l = Object.keys(I).filter((id) => id.startsWith('dried_')).sort((a, b) => I[a].sell - I[b].sell); return [l[0], l[Math.floor(l.length / 2)], l[l.length - 1]]; });
  const [cheap, mid, rich] = herbs;
  ok(P('three herbs with different prices to test with'), herbs.every(Boolean) && new Set(herbs).size === 3, herbs);

  // defaults + migration
  const mig = await page.evaluate(() => { const ps = window.__ps; return { m: ps.state.managers.home.prio, g: ps.state.workers.home.prio, flag: ps.state.wkPrio089 }; });
  ok(P('old save: both workers gain a Priorities list, everything off'), ids(mig.m) === 'orders,variety,priciest,make,low' && ids(mig.g) === 'harvest,water,replant' && onIds(mig.m) === '' && onIds(mig.g) === '' && mig.flag === true, mig);

  // defaults behave like before: nothing on = the stand fills with what was made, as many as fit
  const stock = { [cheap]: 30, [mid]: 30, [rich]: 30 };
  const d0 = await run({ prio: ord(), inv: stock, made: herbs });
  ok(P('defaults (all off): the stand is filled to its limit with what was made'), d0.standTotal === d0.cap && Object.keys(d0.stand).every((id) => herbs.includes(id)), d0);
  const d1 = await run({ prio: ord(), inv: { [cheap]: 4, [mid]: 3 }, made: herbs });
  ok(P('defaults: everything made goes on the stand when it fits'), d1.stand[cheap] === 4 && d1.stand[mid] === 3 && !d1.bag[cheap] && !d1.bag[mid], d1);

  // Most expensive first / Most variety / Restock low items
  const px = await run({ prio: ord('priciest'), inv: stock, made: herbs });
  ok(P('Most expensive first: the priciest herb takes the stand'), px.stand[rich] === px.cap && Object.keys(px.stand).length === 1, px);
  const vr = await run({ prio: ord('variety'), inv: stock, made: herbs });
  const vq = herbs.map((h) => vr.stand[h] || 0);
  ok(P('Most variety: all three herbs share the stand'), vq.every((x) => x > 0) && Math.max(...vq) - Math.min(...vq) <= 1 && vr.standTotal === vr.cap, vr.stand);
  const vp = await run({ prio: ord('variety', 'priciest'), inv: stock, made: herbs }), pv = await run({ prio: ord('priciest', 'variety'), inv: stock, made: herbs });
  ok(P('reordering Most variety / Most expensive changes what is stocked'), Object.keys(vp.stand).length === 3 && Object.keys(pv.stand).length === 1, [vp.stand, pv.stand]);
  const lo = await run({ prio: ord('low'), inv: { [cheap]: 10, [rich]: 10 }, stand: { [cheap]: 1 }, made: herbs });
  ok(P('Restock low items: the item running low on the stand is topped up'), (lo.stand[cheap] || 0) >= 4, lo.stand);

  // Make products first (the Drying Rack makes dried herbs) vs Restock low items (stock trip first): the budget fits one task
  const rackIn = { flower_lavender: 3, [rich]: 5 };
  const mk = await run({ prio: ord('make', 'low'), inv: rackIn, made: [rich] }), lm = await run({ prio: ord('low', 'make'), inv: rackIn, made: [rich] });
  ok(P('Make products first (above Restock low): the stand is run, the stock trip waits'), mk.rack > 0 && mk.standTotal === 0, mk);
  ok(P('Restock low first (above Make products): the stock trip goes, the stand waits'), lm.rack === 0 && lm.standTotal > 0, lm);

  // Fill orders first: an order the Bag can fill, with one task of time
  const order = [{ id: cheap, n: 2 }], oIn = { [cheap]: 5, [rich]: 5 };
  const of = await run({ prio: ord('orders', 'low'), inv: oIn, order, made: [rich, cheap] }), lf = await run({ prio: ord('low', 'orders'), inv: oIn, order, made: [rich, cheap] });
  ok(P('Fill orders first (above Restock low): the order is filled and pays, the stand waits'), !of.orderOpen && of.coins > 0 && of.standTotal === 0, of);
  ok(P('Restock low first (above Fill orders): the stand is stocked, the order waits'), lf.orderOpen && lf.coins === 0 && lf.standTotal > 0, lf);
  ok(P('Fill orders first keeps back what an open order needs when stocking'), (lf.bag[cheap] || 0) >= 2, lf.bag);
  const off = await run({ prio: ord('low'), inv: oIn, order, made: [rich, cheap] });
  ok(P('orders off: the manager does not fill it (the Orders board keeps its own switch)'), off.orderOpen && off.coins === 0, off);

  // Gardener, one bed's worth of time. Bed 1 has a ripe plant, Bed 2 is empty (and there are seeds).
  const gard = (prio) => page.evaluate((prio) => {
    const ps = window.__ps, S = ps.state, w = ps.wkRec('home'), bag = ps.bagOf('home');
    bag.seed_lavender = 40; S.tiles = Array(18).fill(null); for (let i = 0; i < 9; i++) ps.plantTile(i, 'lavender'); ps.ripeTile(0); S.tiles[0].mark = 1; const wet = S.tiles[0].wateredAt;
    w.prio = prio.map(([id, on]) => ({ id, on })); w.last = Date.now(); w.debt = 4900; ps.workerPass('home');
    return { bed0Harvested: !S.tiles[0] || !S.tiles[0].mark, bed0Untouched: !!S.tiles[0] && S.tiles[0].mark === 1 && S.tiles[0].wateredAt === wet, bed1Planted: S.tiles.slice(9).filter(Boolean).length };
  }, prio);
  const g1 = await gard([['harvest', true], ['water', false], ['replant', true]]), g2 = await gard([['replant', true], ['harvest', true], ['water', false]]);
  ok(P('Gardener: Harvest ripe first (above Replant): the ripe bed is done, the empty bed waits'), g1.bed0Harvested && g1.bed1Planted === 0, g1);
  ok(P('Gardener: Replant empty first (above Harvest): the empty bed is planted, the ripe one waits'), g2.bed0Untouched && g2.bed1Planted > 0, g2);

  // The panel: rows, arrows, switch, drag, keyboard, info, saved after reload
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#panel-body [data-wp-row]')].map((r) => ({ id: r.dataset.id, on: r.classList.contains('on'), label: r.querySelector('.wp-name b').textContent, sw: r.querySelector('.wp-sw').getAttribute('aria-checked'), up: r.querySelector('[data-dir="-1"]').disabled, down: r.querySelector('[data-dir="1"]').disabled })));
  await page.evaluate(() => { const S = window.__ps.state; for (const w of [S.workers.home, S.managers.home]) { w.end = Date.now() + 3600e3; delete w.prio; } window.__ps.openPanel('worker', 'home~m'); });
  await page.waitForSelector('#panel-body [data-wp-row]', { timeout: 8000 });
  let r = await rows();
  ok(P('Market Manager panel: Priorities in the listed order with plain labels'), r.map((x) => x.label).join('|') === 'Fill orders first|Most variety|Most expensive first|Make products first|Restock low items', r.map((x) => x.label));
  ok(P('first Up and last Down are disabled; every row has a drag handle, up, down and a switch'), r[0].up && r[4].down && !r[1].up && await page.evaluate(() => [...document.querySelectorAll('#panel-body [data-wp-row]')].every((e) => e.querySelector('[data-wp-grip]') && e.querySelectorAll('[data-act="wp-move"]').length === 2 && e.querySelector('[role="switch"]'))), r);
  ok(P('the Tea Stand rule is shown as always on'), await page.evaluate(() => /Dried herbs fill the Tea Stand first/.test(document.querySelector('#panel-body .wp-fixed')?.textContent || '')));
  await page.tap('#panel-body [data-act="wp-move"][data-id="priciest"][data-dir="-1"]');
  r = await rows(); ok(P('Up arrow moves Most expensive first up one'), r.map((x) => x.id).join() === 'orders,priciest,variety,make,low', r.map((x) => x.id));
  ok(P('the moved arrow keeps keyboard focus'), await page.evaluate(() => document.activeElement?.dataset?.id === 'priciest' && document.activeElement?.dataset?.dir === '-1'));
  await page.tap('#panel-body [data-act="wp-move"][data-id="priciest"][data-dir="1"]');
  r = await rows(); ok(P('Down arrow moves it back'), r.map((x) => x.id).join() === 'orders,variety,priciest,make,low');
  await page.tap('#panel-body [data-act="wp-toggle"][data-id="make"]');
  await page.tap('#panel-body [data-act="wp-toggle"][data-id="orders"]');
  r = await rows(); ok(P('switches turn items on (and the row shows it)'), r.filter((x) => x.on).map((x) => x.id).join() === 'orders,make' && r.every((x) => (x.sw === 'true') === x.on), r);
  const gripBox = (id) => page.evaluate((id) => { const b = document.querySelector('#panel-body [data-wp-row][data-id="' + id + '"] [data-wp-grip]'); b.scrollIntoView({ block: 'center' }); const q = b.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }, id);
  const rowTop = () => page.evaluate(() => document.querySelector('#panel-body [data-wp-row]').getBoundingClientRect().top);
  let a = await gripBox('low'), top = await rowTop();
  await page.mouse.move(a.x, a.y); await page.mouse.down(); for (let i = 1; i <= 12; i++) await page.mouse.move(a.x, a.y - ((a.y - top + 6) * i) / 12); await page.mouse.up();
  await page.waitForTimeout(150);
  r = await rows(); ok(P('dragging the handle moves a row (Restock low items to the top)'), r.map((x) => x.id).join() === 'low,orders,variety,priciest,make', r.map((x) => x.id));
  a = await gripBox('low'); const rh = await page.evaluate(() => document.querySelector('#panel-body [data-wp-row]').getBoundingClientRect().height);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); for (let i = 1; i <= 10; i++) await page.mouse.move(a.x, a.y + ((rh + 6) * 2.2 * i) / 10); await page.mouse.up();
  await page.waitForTimeout(150);
  r = await rows(); ok(P('dragging a row down works too'), r.map((x) => x.id).join() === 'orders,variety,low,priciest,make', r.map((x) => x.id));
  ok(P('dragging does not change the switches'), r.filter((x) => x.on).map((x) => x.id).sort().join() === 'make,orders', r);
  await page.focus('#panel-body [data-wp-row][data-id="low"] [data-wp-grip]'); await page.keyboard.press('ArrowUp');
  r = await rows(); ok(P('ArrowUp on a handle moves the row up'), r.map((x) => x.id).join() === 'orders,low,variety,priciest,make', r.map((x) => x.id));
  await page.tap('#panel-body [data-wp-row][data-id="make"] [data-act="wp-info"]');
  const note = await page.evaluate(() => { const n = document.querySelector('#panel-body [data-wp-row][data-id="make"] .wp-note'); return { shown: !n.hidden, text: n.textContent }; });
  ok(P('the tiny i opens the explanation'), note.shown && /raw/i.test(note.text), note);
  const before = await page.evaluate(() => ({ m: window.__ps.state.managers.home.prio, g: window.__ps.state.workers.home.prio }));
  await page.evaluate(() => { window.__ps.openPanel('worker', 'home'); });
  await page.waitForSelector('#panel-body [data-wp-row][data-id="harvest"]');
  const gl = await rows(); ok(P('Gardener panel: Harvest ripe first / Water thirsty first / Replant empty beds'), gl.map((x) => x.label).join('|') === 'Harvest ripe first|Water thirsty first|Replant empty beds', gl.map((x) => x.label));
  await page.tap('#panel-body [data-act="wp-move"][data-id="replant"][data-dir="-1"]'); await page.tap('#panel-body [data-act="wp-toggle"][data-id="water"]');
  const mid1 = await page.evaluate(() => ({ m: window.__ps.state.managers.home.prio, g: window.__ps.state.workers.home.prio }));
  ok(P('each worker has its own list'), ids(mid1.g) === 'harvest,replant,water' && onIds(mid1.g) === 'water' && JSON.stringify(mid1.m) === JSON.stringify(before.m), mid1);
  await reboot(page);
  const after = await page.evaluate(() => ({ m: window.__ps.state.managers.home.prio, g: window.__ps.state.workers.home.prio }));
  ok(P('priorities are still there after a reload'), JSON.stringify(after) === JSON.stringify(mid1) && ids(after.m) === 'orders,low,variety,priciest,make', after);
  // layout at 390x844: nothing covered, nothing off-screen
  await page.evaluate(() => window.__ps.openPanel('worker', 'home~m')); await page.waitForSelector('#panel-body [data-wp-row]');
  await page.evaluate(() => document.querySelector('#panel-body .wp-title').scrollIntoView({ block: 'start' })); await page.waitForTimeout(250);
  const lay = await page.evaluate(() => {
    const vw = innerWidth, vh = innerHeight, rows = [...document.querySelectorAll('#panel-body [data-wp-row]')], bad = [];
    for (const r of rows) for (const sel of ['[data-wp-grip]', '[data-dir="-1"]', '[data-dir="1"]', '[role="switch"]', '.wp-i']) { const e = r.querySelector(sel), q = e.getBoundingClientRect(); if (q.left < 0 || q.right > vw + 0.5) bad.push(['x', r.dataset.id, sel]);
      if (q.bottom <= vh - 80 && q.top >= 0) { const c = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2); if (!(c === e || e.contains(c))) bad.push(['covered', r.dataset.id, sel, c?.className]); } }
    const tb = document.getElementById('tabbar')?.getBoundingClientRect(), list = document.querySelector('#panel-body .wp-list').getBoundingClientRect();
    return { bad, vw, listLeft: Math.round(list.left), listRight: Math.round(list.right), listTop: Math.round(list.top), listBottom: Math.round(list.bottom), tabTop: tb ? Math.round(tb.top) : null, scrollW: document.documentElement.scrollWidth, minTarget: Math.min(...rows.flatMap((r) => ['[data-wp-grip]', '[data-dir="1"]', '[role="switch"]'].map((s) => r.querySelector(s).getBoundingClientRect().height))) };
  });
  ok(P('Priorities fit 390 px wide, nothing is covered, no sideways scroll'), lay.bad.length === 0 && lay.listRight <= lay.vw && lay.listLeft >= 0 && lay.scrollW <= lay.vw, lay);
  ok(P('Priorities sit above the tab bar'), lay.tabTop == null || lay.listBottom <= lay.tabTop, lay);
  ok(P('touch targets are at least 26 px tall'), lay.minTarget >= 26, lay.minTarget);
  if (SHOTS && mode === 'web') { const f = SHOTS.replace(/\/$/, '') + '/priorities.png'; await page.screenshot({ path: f }); console.log('screenshot: ' + f); }
  ok(P('no page errors'), errors.length === 0, errors);
  await ctx.close();
}
for (const mode of ['web', 'native']) await suite(mode);

await browser.close();
webServer.close(); nativeServer.close();
if (fails.length) { console.error('FAILED', fails); process.exit(1); }
console.log('all passed');
