import assert from 'node:assert/strict';
import test from 'node:test';
import { BOOKS, BOOKS_PROMO_ENABLED, BOOK_PROMO_LINE, promoBooks } from '../js/books.js';
import { ADMOB_TEST_ADS, ADMOB_LIVE, admobIds } from '../js/admob-config.js';
import { chooseSave, isNative } from '../js/native.js';
import { existsSync } from 'node:fs';
import { bannerSlots, ETSY_SHOP, ETSY_PRODUCTS } from '../js/ads.js';
import { Payments } from '../js/payments.js';
import { purchasesVisible, storePrice } from '../js/store.js';

test('books list is the only promo source', () => {
  assert.equal(BOOKS_PROMO_ENABLED, true);
  assert.equal(BOOKS.length, 1);
  assert.deepEqual(BOOKS[0], { title: 'Love Bug Critters', url: 'https://a.co/d/040I747u' });
  assert.equal(promoBooks()[0].title, 'Love Bug Critters');
  assert.match(BOOK_PROMO_LINE, /Schwarze Spiele/);
  assert.doesNotMatch(BOOK_PROMO_LINE, /bonus|unlock|code/i);
});

test('web banner rotates each book and the Etsy shop, with no AdMob', () => {
  globalThis.__PETALSPIRE_NATIVE__ = false;
  const slots = bannerSlots();
  assert.deepEqual(slots.map((s) => s.kind), ['book', 'etsy']);
  assert.equal(slots[0].title, 'Love Bug Critters');
  assert.equal(slots[0].url, BOOKS[0].url);
  assert.equal(slots[0].line, BOOK_PROMO_LINE);
  assert.equal(slots[0].cta, 'Get the book');
  assert.equal(slots[1].id, 'etsy');
  assert.equal(slots[1].url, ETSY_SHOP.url);
  assert.equal(slots[1].url, 'https://www.etsy.com/shop/SchwarzeSpieleGames');
  assert.equal(slots[1].cta, 'Visit our Etsy shop');
  assert.equal(slots[1].title, 'Etsy shop');
  assert.equal(slots[1].line, 'T-shirts and games');
  assert.doesNotMatch(slots[1].line, /3d\s*print/i);
  assert.equal(slots.some((s) => s.kind === 'admob'), false);
  assert.equal(slots.some((s) => s.kind === 'house' || s.id === 'market_plot'), false);
});

test('Etsy shop banner fans out the t-shirt mockups, not the old product renders', () => {
  assert.equal(ETSY_PRODUCTS.length, 3);
  for (const src of ETSY_PRODUCTS) {
    assert.match(src, /^assets\/promo\/etsy-tee-[a-z0-9-]+\.webp$/);
    assert.ok(existsSync(new URL('../' + src, import.meta.url)), src + ' exists');
  }
});

test('native banner leads with AdMob then the same house ads', () => {
  globalThis.__PETALSPIRE_NATIVE__ = true;
  const slots = bannerSlots();
  assert.deepEqual(slots.map((s) => s.kind), ['admob', 'book', 'etsy']);
  globalThis.__PETALSPIRE_NATIVE__ = false;
});

test('release builds request the live Petalspire units', () => {
  assert.equal(ADMOB_TEST_ADS, false);
  const ids = admobIds();
  assert.equal(ids.rewarded, 'ca-app-pub-7278113923202511/3300151917');
  assert.equal(ids.interstitial, 'ca-app-pub-7278113923202511/2098750887');
  assert.equal(ids.banner, 'ca-app-pub-7278113923202511/6967934189');
  assert.equal(ADMOB_LIVE.appId, 'ca-app-pub-7278113923202511~9974526421');
});

test('chooseSave prefers a newer or only-surviving mirror', () => {
  const older = JSON.stringify({ v: 3, savedAt: 10, coins: 1 });
  const newer = JSON.stringify({ v: 3, savedAt: 20, coins: 2 });
  assert.equal(chooseSave(null, newer), 'mirror');
  assert.equal(chooseSave('{', newer), 'mirror');
  assert.equal(chooseSave(newer, older), 'local');
  assert.equal(chooseSave(older, newer), 'mirror');
  assert.equal(chooseSave(newer, null), 'local');
  assert.equal(chooseSave(newer, newer), 'local');
});

test('real-money buttons stay hidden until the iOS store has loaded', async () => {
  globalThis.__PETALSPIRE_NATIVE__ = false;
  assert.equal(purchasesVisible(), false);
  assert.equal(storePrice('com.petalspire.jewels.1', '$0.99'), '$0.99');
  const web = await Payments.purchase({ id: 'jewels_1', n: 1, productId: 'com.petalspire.jewels.1' });
  assert.equal(web.ok, false);
  globalThis.__PETALSPIRE_NATIVE__ = true;
  assert.equal(purchasesVisible(), false);
  const native = await Payments.purchase({ id: 'jewels_1', n: 1, productId: 'com.petalspire.jewels.1' });
  assert.equal(native.ok, false);
  globalThis.__PETALSPIRE_NATIVE__ = false;
});

test('ATT and consent start on the first launch, but only once Sprig\'s guide is done', async () => {
  const { considerNativeAds, nativeAds } = await import('../js/admob.js');
  const calls = [];
  const AdMob = new Proxy({}, { get: (_, name) => (...args) => { calls.push(String(name)); return Promise.resolve(name === 'requestConsentInfo' ? { status: 'NOT_REQUIRED', isConsentFormAvailable: false } : name === 'trackingAuthorizationStatus' ? { status: 'authorized' } : {}); } });
  globalThis.__PETALSPIRE_NATIVE__ = true;
  globalThis.Capacitor = { registerPlugin: () => AdMob };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };   // a brand-new install: zero previous launches
  considerNativeAds(() => false);
  assert.deepEqual(calls, [], 'nothing starts while the first-steps guide is still running');
  considerNativeAds(() => true);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(calls.includes('requestConsentInfo'), 'consent starts on the first launch once the guide is done');
  assert.ok(calls.includes('initialize'), 'AdMob initialises on the first launch');
  assert.equal(nativeAds.bannerAllowed, true);
  globalThis.__PETALSPIRE_NATIVE__ = false;
  delete globalThis.Capacitor;
});
