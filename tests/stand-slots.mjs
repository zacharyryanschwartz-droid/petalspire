// Processing stand upgrades: old saves, every tier, refused purchases, full stands, collecting, workers and offline progress.
//   node scripts/bundle-www.mjs && node tests/stand-slots.mjs
//   SHOT=/some/file.png node tests/stand-slots.mjs      (also saves a 390x844 screenshot)
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import assert from 'assert/strict';
import * as D from '../js/data.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const www = path.join(root, 'www');
const U = D.PROCESS_UPGRADES, IDS = Object.keys(U);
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
let passed = 0;
const ok = (name, pass, detail) => { if (pass) passed++; else fails.push(name); console.log((pass ? 'PASS  ' : 'FAIL  ') + name + (!pass && detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); };
const eq = (a, b) => { try { assert.deepEqual(a, b); return true; } catch { return false; } };
const isCraft = (k) => k === 'press' || k === 'opress' || k === 'fruitstand' || k === 'ferment';

const ACT = {
  tincture:   { start: 'craftTincture', collect: 'collectTincture', arg: 'lavender', click: '[data-craft="lavender"]', done: 'data-tcollect', out: ['tinc_g_lavender', 'tinc_v_lavender'], pos: 'tincPos', x: -2.5, z: -3 },
  still:      { start: 'distill', collect: 'collectOil', arg: 'lavender', click: '[data-distill="lavender"]', done: 'data-scollect', out: ['oil_lavender'], pos: 'stillPos', x: 0, z: -3 },
  teastand:   { start: 'brewTea', collect: 'collectTea', arg: ['lavender', 'lavender', 'lavender'], click: '[data-act="brew-tea"]', done: 'data-teacollect', out: ['tea_lavender-lavender-lavender'], pos: 'teaPos', x: 2.5, z: -3 },
  press:      { arg: 'sunoil', click: '[data-make="press:sunoil"]', done: 'data-makecollect', out: ['press_sunoil'], pos: 'pressPos', x: -2.5, z: -5 },
  fruitstand: { arg: 'applesauce', click: '[data-make="fruitstand:applesauce"]', done: 'data-makecollect', out: ['jar_applesauce'], pos: 'fruitstandPos', x: 296, z: -6 },
  ferment:    { arg: 'applehard', click: '[data-make="ferment:applehard"]', done: 'data-makecollect', out: ['hard_applehard', 'hard_crystalhard'], pos: 'fermentPos', x: 302, z: -10 },
  opress:     { arg: 'olive', click: '[data-make="opress:olive"]', done: 'data-makecollect', out: ['press_olive'], pos: 'opressPos', x: 300, z: -6 },
};

function oldSave() {
  const t = Date.now();
  const s = { v: 3, build: '0.8.8', coins: 0, wood: 400, jewels: 10, introDone: true, tut: { done: true }, guideDone: true,
    lots: { home: true, orchard: true }, standBuilt: true, oshedBuilt: true, marketBuilt: true, marketAvail: true, rackBuilt: true, rackAvail: true, mapOpen: true,
    beds: ['home-0'], tiles: Array(9).fill(null), marketWelcome: { done: true }, barrels: { home: { x: -1.15, z: 4.25, w: 20, at: t, lv: 1 } },
    savedAt: t, standLv: 2, rackLv: 2, rack: [null, null, null, null], cons: {}, upg: {}, workers: {}, managers: {} };
  s.owned = { ferment: true, tincture: true, still: true, teastand: true, press: true, opress: true, fruitstand: true };
  for (const k of IDS) {
    const a = ACT[k], d = U[k];
    s[d.built] = true; s[a.pos] = { x: a.x, z: a.z, lot: d.loc };
    const job = (age) => {
      const o = { start: t - age, ms: 3600e3 };
      if (k === 'tincture') return { ...o, sp: 'lavender', base: 'glycerin' };
      if (k === 'still') return { ...o, sp: 'lavender' };
      if (k === 'teastand') return { ...o, id: 'tea_lavender-lavender-lavender', sps: ['lavender', 'lavender', 'lavender'], color: '#9C86C9' };
      return { ...o, rid: a.arg, item: a.out[0] };
    };
    s[d.slotKey] = [job(10000), job(20000)];
  }
  s.rack[0] = { start: t - 5000, ms: 3600e3, sp: 'lavender' };
  return s;
}

let browser;
const errors = [];

async function enter(page, mode) {
  if (mode === 'web') await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 120000 });
  else await page.waitForFunction(() => document.documentElement.dataset.gardenReady === '1' || window.__psBootError, null, { timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('studio-splash'), null, { timeout: 15000 }).catch(() => {});
  await page.tap('#btn-start', { timeout: 30000 });
  await page.waitForFunction(() => !document.body.classList.contains('on-title'), null, { timeout: 15000 });
  await page.waitForTimeout(700);
}

async function boot(mode, save) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push(mode + ': ' + (e.message || e)); console.log('pageerror', mode, e.message || e); });
  await page.route('**/*', (r) => (r.request().url().startsWith('http://127.0.0.1') ? r.continue() : r.abort()));
  await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(save));
  if (mode === 'native') {
    // Reuse the fake Capacitor bridge from the native boot test.
    const src = fs.readFileSync(path.join(root, 'tests/native-boot.mjs'), 'utf8');
    const a = src.indexOf('await page.addInitScript(({ local, mirror, hang }');
    const b = src.indexOf('}, { local, mirror, hang });', a);
    const fn = src.slice(src.indexOf('({ local, mirror, hang }) =>', a), b + 1);
    await page.addInitScript({ content: '(' + fn + ')({ local: null, mirror: null, hang: [] });' });
  }
  await page.goto(bases[mode], { waitUntil: 'domcontentloaded' });
  await enter(page, mode);
  return page;
}

// Level-up rewards pay coins, which would disturb the exact-coin checks. Keep XP below the next level in this test only.
async function holdXP(page) {
  await page.evaluate(() => {
    Object.defineProperty(window.__ps.state, 'xp', { configurable: true, enumerable: true, get: () => 0, set: () => {} });
  });
}

async function reload(page, change = null) {
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }), page.evaluate((change) => {
    const ps = window.__ps; ps.writeSave();
    const s = JSON.parse(localStorage.getItem('petalspire.v03'));
    if (change) new Function('s', change)(s);
    ps.loadSave(JSON.stringify(s));
  }, change)]);
  await enter(page, 'web');
  await holdXP(page);
}

const snap = (page) => page.evaluate((U) => {
  const S = window.__ps.state;
  return { coins: S.coins, rack: S.rack, rackLv: S.rackLv, standLv: S.standLv, lv: S.procLv || {}, upg: S.upg || {},
    slots: Object.fromEntries(Object.entries(U).map(([k, d]) => [k, JSON.parse(JSON.stringify(S[d.slotKey]))])) };
}, U);

async function open(page, k) {
  const loc = U[k].loc;
  const changed = await page.evaluate((loc) => {
    const ps = window.__ps; if ((ps.state.loc === 'orchard' ? 'orchard' : 'home') !== loc) { ps.travel(loc); return true; } return false;
  }, loc);
  if (changed) await page.waitForTimeout(900);
  await page.evaluate((k) => {
    for (const m of document.querySelectorAll('.cozy-modal')) if (m.getBoundingClientRect().width > 0) {
      const x = [...m.querySelectorAll('button')].find((e) => /^\s*[×x]\s*$/.test(e.textContent)); x?.click();
    }
    window.__ps.closePanel(); window.__ps.openPanel(k);
  }, k);
  await page.waitForTimeout(100);
}

const stock = (page) => page.evaluate(() => {
  const ps = window.__ps;
  for (const loc of ['home', 'orchard']) Object.assign(ps.bagOf(loc), { flower_lavender: 200, glycerin: 200, vinegar: 0, seed_lavender: 3000,
    dried_lavender: 200, seed_sunflower: 3000, fruit_apple: 200, fruit_olive: 200, cider_applecider: 200 });
});

const startDirect = (page, k) => page.evaluate(({ k, a, craft }) => {
  const ps = window.__ps;
  return craft ? ps.craftMake(k, a.arg) : ps[a.start](a.arg);
}, { k, a: ACT[k], craft: isCraft(k) });

async function fillUI(page, k, n) {
  await stock(page); await open(page, k);
  return page.evaluate(({ k, a, d, n }) => {
    const S = window.__ps.state, before = S[d.slotKey].filter(Boolean).length;
    for (let i = 0; i < n; i++) {
      if (k === 'teastand') for (let h = 0; h < 3; h++) document.querySelector('#panel-body [data-teaadd="lavender"]')?.click();
      const b = document.querySelector('#panel-body ' + a.click);
      if (b && !b.disabled) b.click();
    }
    return S[d.slotKey].filter(Boolean).length - before;
  }, { k, a: ACT[k], d: U[k], n });
}

async function finishAndCollect(page, k) {
  await open(page, k);
  return page.evaluate(({ k, a, d }) => {
    const ps = window.__ps, S = ps.state, bag = ps.bagOf(d.loc);
    const sum = () => a.out.reduce((n, id) => n + (bag[id] || 0), 0);
    const before = sum(), busy = S[d.slotKey].filter(Boolean).length;
    for (const t of S[d.slotKey]) if (t) t.start = Date.now() - t.ms - 1000;
    ps.openPanel(k);
    let clicked = 0;
    S[d.slotKey].forEach((t, i) => {
      if (!t) return;
      const attr = a.done;
      const v = attr === 'data-makecollect' ? k + ':' + i : String(i);
      const b = document.querySelector('#panel-body [' + attr + '="' + v + '"]');
      if (b) { b.click(); clicked++; }
    });
    return { busy, clicked, gained: sum() - before, left: S[d.slotKey].filter(Boolean).length };
  }, { k, a: ACT[k], d: U[k] });
}

const buyBtn = (k) => '#panel-body [data-act="upgrade-building"][data-kind="' + k + '"]';

async function layout(page, k) {
  return page.evaluate((k) => {
    const body = document.querySelector('#panel-body');
    const card = [...body.querySelectorAll('[data-upg], [data-upgt]')].find((e) => e.dataset.upg === k || e.dataset.upgt === k);
    if (!card) return null;
    const r = card.getBoundingClientRect();
    const inView = (q) => q.left >= -1 && q.right <= innerWidth + 1;
    const slots = [...body.querySelectorAll('.tslots .tslot')];
    return { count: slots.length,
      cardInside: inView(r) && [...card.children].every((e) => { const q = e.getBoundingClientRect(); return q.left >= r.left - 1 && q.right <= r.right + 1; }),
      slotsInside: slots.every((e) => inView(e.getBoundingClientRect()) && e.scrollWidth <= e.clientWidth + 2),
      noScroll: body.scrollWidth <= body.clientWidth + 1,
      afterSlots: body.querySelectorAll('.upg-card').length === 1 && card.previousElementSibling === body.querySelector('.tslots') &&
        (!body.querySelector('.move-demo') || !!(card.compareDocumentPosition(body.querySelector('.move-demo')) & Node.DOCUMENT_POSITION_FOLLOWING)) };

  }, k);
}

try {
  browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const old = oldSave();
  const page = await boot('web', old);

  ok('Fermentation Stand upgrade costs are the proposed 1,500 / 3,900 / 8,400', eq(U.ferment?.cost, [1500, 3900, 8400]) && U.ferment.base === 2 && U.ferment.slotKey === 'fermentSlots', U.ferment);

  // ---------- old save, mid-job ----------
  {
    const s = await snap(page);
    for (const k of IDS) ok(k + ': old save keeps both jobs in progress and starts with 2 spots',
      eq(s.slots[k], old[U[k].slotKey]) && (s.lv[k] || 1) === 1, s.slots[k]);
    ok('old save keeps the Drying Rack and its job', s.rackLv === 2 && s.rack.length === 4 && eq(s.rack[0], old.rack[0]), s.rack);
    await stock(page);
    const early = await page.evaluate((ACT) => Object.entries(ACT).map(([k, a]) => {
      const ps = window.__ps;
      return a.collect ? ps[a.collect](0) : ps.craftCollect(k, 0);
    }), ACT);
    ok('old jobs cannot be collected before they finish', early.every((x) => x === false), early);
    for (const k of IDS) {
      const c = await finishAndCollect(page, k);
      ok(k + ': old jobs can be collected', c.busy === 2 && c.gained === 2 && c.left === 0, c);
    }
  }

  // ---------- every tier ----------
  await holdXP(page);
  // record unexpected upgrade or coin changes, to explain a failure
  await page.evaluate(() => {
    const S = window.__ps.state;
    window.__changes = [];
    let coins = S.coins;
    Object.defineProperty(S, 'coins', { configurable: true, enumerable: true, get: () => coins, set: (v) => {
      if (v !== coins) window.__changes.push({ coins: [coins, v], at: new Error().stack.split('\n').slice(1, 7).join(' | ') });
      coins = v;
      if (window.__changes.length > 30) window.__changes.shift();
    } });
  });
  for (const k of IDS) {
    const d = U[k];
    for (let i = 0; i < d.cost.length; i++) {
      const cost = d.cost[i], want = d.base + D.PROCESS_ADDED_SLOTS[i + 1];
      const label = k + ' Lv' + (i + 2);
      await page.evaluate((cost) => { window.__ps.state.coins = cost - 1; }, cost);
      await open(page, k);
      const refused = await page.evaluate(({ k, sel }) => {
        const ps = window.__ps, S = ps.state, b = document.querySelector(sel);
        const disabled = !!b?.disabled; b?.click();
        const direct = ps.upgradeBuilding(k);
        const card = [...document.querySelectorAll('#panel-body [data-upg]')].find((e) => e.dataset.upg === k);
        return { disabled, direct, coins: S.coins, card: card?.innerText || '' };
      }, { k, sel: buyBtn(k) });
      let s = await snap(page);
      if (refused.coins !== cost - 1 || s.slots[k].length !== want - 1) console.log('unexpected changes', JSON.stringify(await page.evaluate(() => ({ lv: window.__ps.state.procLv, changes: window.__changes })), null, 1));
      ok(label + ': refused with ' + (cost - 1) + ' coins', refused.disabled && refused.direct === false && refused.coins === cost - 1 &&
        s.slots[k].length === want - 1 && /Need 1 more coin/.test(refused.card), { refused, n: s.slots[k].length });

      // upgrade while one spot is working: that job stays as it is
      await stock(page); await startDirect(page, k);
      await page.evaluate((cost) => { window.__ps.state.coins = cost; }, cost);
      const before = await snap(page);
      await open(page, k);
      await page.evaluate((sel) => document.querySelector(sel).click(), buyBtn(k));
      s = await snap(page);
      ok(label + ': bought for exactly ' + cost + ' coins → ' + want + ' spots, job kept',
        s.coins === 0 && s.slots[k].length === want && s.lv[k] === i + 2 && !!before.slots[k][0] && eq(s.slots[k][0], before.slots[k][0]) &&
        IDS.filter((x) => x !== k).every((x) => s.slots[x].length === before.slots[x].length), { coins: s.coins, slots: s.slots[k], before: before.slots[k] });
      await finishAndCollect(page, k);
    }

    const max = d.base + D.PROCESS_ADDED_SLOTS[D.PROCESS_ADDED_SLOTS.length - 1];
    await page.evaluate(() => { window.__ps.state.coins = 99999; });
    await open(page, k);
    const top = await page.evaluate((k) => ({ max: [...document.querySelectorAll('#panel-body [data-upg-max]')].some((e) => e.dataset.upg === k),
      bought: window.__ps.upgradeBuilding(k), coins: window.__ps.state.coins }), k);
    ok(k + ': stops at max level without charging', top.max && !top.bought && top.coins === 99999, top);

    const filled = await fillUI(page, k, max);
    const extra = await startDirect(page, k);
    ok(k + ': all ' + max + ' spots run at once and one more is refused', filled === max && extra === false, { filled, extra });
    await open(page, k);
    const L = await layout(page, k);
    ok(k + ': ' + max + ' working spots fit an iPhone screen', L && L.count === max && L.cardInside && L.slotsInside && L.noScroll, L);
    ok(k + ': upgrade card sits right after the working spots', L && L.afterSlots, L);
    const c = await finishAndCollect(page, k);
    ok(k + ': collect all ' + max + ' finished goods', c.busy === max && c.clicked === max && c.gained === max && c.left === 0, c);
  }

  // ---------- unchanged Drying Rack and selling stands; persistence ----------
  {
    const s = await snap(page);
    ok('Drying Rack and Farm Stand are unchanged', s.rackLv === 2 && s.rack.length === 4 && eq(s.rack[0], old.rack[0]) && s.standLv === 2, { rack: s.rack, rackLv: s.rackLv, standLv: s.standLv });
    const others = await page.evaluate(() => {
      const ps = window.__ps, out = {};
      for (const p of ['rack', 'stand', 'ostand']) { ps.openPanel(p); out[p] = [...document.querySelectorAll('#panel-body [data-upg]')].map((e) => e.dataset.upg); }
      ps.closePanel(); return out;
    });
    ok('Drying Rack and selling stands show only their own upgrades', eq(others.rack, ['rack']) && eq(others.stand, ['stand']) && others.ostand.every((x) => !IDS.includes(x)), others);
  }

  for (const k of IDS) await fillUI(page, k, 5);
  const running = await snap(page);
  await reload(page);
  {
    const s = await snap(page);
    ok('upgraded save reloads with every spot and job', IDS.every((k) => s.lv[k] === 4 && eq(s.slots[k], running.slots[k])), s.slots);
  }

  // ---------- workers, live ----------
  await stock(page);
  const live = await page.evaluate((U) => {
    const ps = window.__ps, S = ps.state, t = Date.now();
    S.rack = [null, null, null, null];
    for (const d of Object.values(U)) S[d.slotKey] = S[d.slotKey].map((x) => x && { ...x, start: t - x.ms - 1000 });
    const stats = () => (S.stats.tinctures || 0) + (S.stats.oils || 0) + (S.stats.teas || 0) + (S.stats.crafts || 0);
    const before = stats();
    for (const loc of ['home', 'orchard']) S.managers[loc] = { x: loc === 'home' ? 0 : 300, z: 0, hired: t, end: t + 6 * 3600e3, last: t - 120000, done: {}, made: [], prio: [{ id: 'make', on: true }] };
    for (let i = 0; i < 6; i++) for (const loc of ['home', 'orchard']) {
      const w = S.managers[loc]; w.last = Date.now() - 120000; w.debt = 0; ps.workerPass(ps.wkKey(loc, 'm'));
    }
    const out = { collected: stats() - before, counts: Object.fromEntries(Object.entries(U).map(([k, d]) => [k, S[d.slotKey].filter(Boolean).length])) };
    S.managers = {};
    return out;
  }, U);
  const finished = IDS.reduce((n, k) => n + U[k].base + D.PROCESS_ADDED_SLOTS[D.PROCESS_ADDED_SLOTS.length - 1], 0);
  ok('Market Managers collect all ' + finished + ' finished goods', live.collected === finished, live);
  ok('Market Managers refill all 5 spots of every stand', IDS.every((k) => live.counts[k] === 5), live);

  // ---------- screenshot ----------
  if (process.env.SHOT) {
    const k = process.env.SHOT_STAND || 'fruitstand';
    await page.evaluate(({ k, d }) => {
      const S = window.__ps.state;
      S.procLv[k] = 3;
      S.__shotSaved = { k, slots: S[d.slotKey] };
      S[d.slotKey] = S[d.slotKey].slice(0, 4);
      S[d.slotKey][3] = null;
      S.coins = 10000;
    }, { k, d: U[k] });
    await open(page, k);
    const shots = [];
    for (const which of ['slots', 'upgrade']) {
      await page.evaluate((which) => {
        document.querySelectorAll('.toast').forEach((e) => e.remove());
        const body = document.querySelector('#panel-body');
        if (which === 'slots') {
          const slots = body.querySelector('.tslots');
          body.scrollTop += slots.getBoundingClientRect().top - body.getBoundingClientRect().top - 36;
        } else body.querySelector('.upg-card').scrollIntoView({ block: 'center' });
      }, which);
      await page.waitForTimeout(1200);
      shots.push(await page.screenshot());
    }
    // one image: the same iPhone panel scrolled to its working spots (left) and to its Upgrade card (right)
    const { default: sharp } = await import('sharp');
    const meta = await sharp(shots[0]).metadata();
    fs.mkdirSync(path.dirname(process.env.SHOT), { recursive: true });
    await sharp({ create: { width: meta.width * 2 + 12, height: meta.height, channels: 3, background: '#ffffff' } })
      .composite([{ input: shots[0], left: 0, top: 0 }, { input: shots[1], left: meta.width + 12, top: 0 }]).png().toFile(process.env.SHOT);
    await page.evaluate((d) => {
      const S = window.__ps.state, q = S.__shotSaved;
      S.procLv[q.k] = 4; S[d.slotKey] = q.slots; delete S.__shotSaved;
    }, U[k]);
  }

  // ---------- offline worker catch-up ----------
  await stock(page);
  const count = () => page.evaluate(() => {
    const S = window.__ps.state;
    return { tinctures: S.stats.tinctures || 0, oils: S.stats.oils || 0, teas: S.stats.teas || 0, crafts: S.stats.crafts || 0 };
  });
  await page.evaluate((U) => {
    const ps = window.__ps, S = ps.state, t = Date.now();
    S.procLv = {}; S.upg = {};
    // enough ingredients for the whole 30 minutes offline
    for (const loc of ['home', 'orchard']) {
      const b = ps.bagOf(loc);
      for (const id of ['flower_lavender', 'glycerin', 'seed_lavender', 'dried_lavender', 'seed_sunflower', 'fruit_apple', 'fruit_olive', 'cider_applecider']) b[id] = 50000;
    }
    // every stand is Lv1 with an upgrade that finishes 2 minutes after saving
    for (const k of Object.keys(U)) { S[U[k].slotKey] = Array(U[k].base).fill(null); S.upg[k] = { start: t - 180e3, ms: 300e3, to: 2 }; }
    for (const loc of ['home', 'orchard']) S.managers[loc] = { x: loc === 'home' ? 0 : 300, z: 0, hired: t, end: t + 6 * 3600e3, last: t, done: {}, made: [] };
    ps.writeSave();
  }, U);
  const beforeOffline = await count();
  await reload(page, 'const ms = 30 * 60 * 1000; s.savedAt -= ms; for (const u of Object.values(s.upg)) u.start -= ms; ' +
    'for (const w of Object.values(s.managers)) { w.hired -= ms; w.last -= ms; w.end -= ms; }');
  await page.waitForTimeout(1000);
  {
    const s = await snap(page);
    ok('offline: pending upgrades finish on every stand', IDS.every((k) => s.lv[k] === 2 && s.slots[k].length === 3 && !s.upg[k]), { lv: s.lv, upg: s.upg, slots: s.slots });
    ok('offline: Market Managers fill the added spots', IDS.every((k) => s.slots[k].filter(Boolean).length === 3), s.slots);
    ok('offline: the added spots started working before the game was reopened', IDS.every((k) => s.slots[k][2] && Date.now() - s.slots[k][2].start > 5000), s.slots);
    const after = await count();
    ok('offline: Market Managers collect from every kind of stand', Object.keys(beforeOffline).every((k) => after[k] > beforeOffline[k]), { beforeOffline, after });
    await page.evaluate(() => { const ps = window.__ps; ps.state.managers = {}; ps.writeSave(); });
  }

  // ---------- timed upgrades (device behaviour) ----------
  {
    const device = () => page.evaluate(() => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true }); });
    await device();
    await page.evaluate(() => { window.__ps.state.coins = 100000; window.__ps.state.jewels = 10; });
    for (let i = 1; i < 3; i++) {
      for (const k of IDS) {
        await open(page, k);
        const before = await snap(page);
        const r = await page.evaluate(({ k, sel }) => {
          const ps = window.__ps; document.querySelector(sel)?.click();
          const timer = [...document.querySelectorAll('#panel-body [data-upgt]')].some((e) => e.dataset.upgt === k);
          return { timer, again: ps.upgradeBuilding(k) };
        }, { k, sel: buyBtn(k) });
        const s = await snap(page);
        ok(k + ' Lv' + (i + 2) + ' timed: pays, waits and keeps working at the old size',
          r.timer && !r.again && before.coins - s.coins === U[k].cost[i] && s.upg[k]?.ms === D.PROCESS_UPGRADE_S[i] * 1000 &&
          s.lv[k] === i + 1 && eq(s.slots[k], before.slots[k]), { r, lv: s.lv[k], upg: s.upg[k], diff: before.coins - s.coins });
      }
      if (i === 1) {
        await reload(page);
        const s = await snap(page);
        ok('pending upgrades survive a reload', IDS.every((k) => s.upg[k] && s.lv[k] === 2), { upg: s.upg, lv: s.lv });
        await device();
      }
      for (const k of IDS) {
        await open(page, k);
        const L = await layout(page, k);
        ok(k + ' Lv' + (i + 2) + ': upgrade timer fits an iPhone screen right after the working spots', L && L.cardInside && L.noScroll && L.afterSlots, L);
        const jewels = await page.evaluate(({ k, i }) => {
          const ps = window.__ps, S = ps.state, j = S.jewels;
          if (i === 1) [...document.querySelectorAll('#panel-body [data-upgt]')].find((e) => e.dataset.upgt === k)?.querySelector('[data-act="upg-finish"]')?.click();
          else { S.upg[k].start = Date.now() - S.upg[k].ms - 1000; }
          return j - S.jewels;
        }, { k, i });
        if (i === 2) await page.waitForFunction((k) => !window.__ps.state.upg?.[k], k, { timeout: 10000 }).catch(() => {});
        const s = await snap(page);
        ok(k + ' Lv' + (i + 2) + ' timed: ' + (i === 1 ? 'Finish now with 1 Jewel' : 'timer ends') + ' adds the spot',
          s.lv[k] === i + 2 && s.slots[k].length === U[k].base + i + 1 && !s.upg[k] && jewels === (i === 1 ? 1 : 0),
          { lv: s.lv[k], n: s.slots[k].length, jewels, upg: s.upg[k] });
      }
    }
  }

  // ---------- demolishing loses the upgrade, as on the Drying Rack ----------
  {
    const r = await page.evaluate(() => {
      const ps = window.__ps, S = ps.state;
      ps.closePanel(); ps.doDemolish('teastand');
      return { built: S.teaBuilt, n: S.teas.length, lv: S.procLv.teastand || 1, other: S.procLv.tincture };
    });
    ok('demolishing a stand resets its upgrade only', !r.built && r.n === 2 && r.lv === 1 && r.other === 4, r);
  }
  await page.context().close();

  // ---------- bundled app ----------
  {
    const t = Date.now(), s = oldSave();
    s.procLv = Object.fromEntries(IDS.map((k) => [k, 3]));
    for (const k of IDS) s[U[k].slotKey].push(null, null);
    s.procLv.tincture = 2; s.tinc = s.tinc.slice(0, 3);
    s.upg = { tincture: { start: t - 1300e3, ms: 1200e3, to: 3 } };
    const np = await boot('native', s);
    await np.waitForTimeout(1500);
    const r = await np.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      return { ps: typeof window.__ps, ready: document.documentElement.dataset.gardenReady, boot: window.__psBootError || '',
        s: JSON.parse(localStorage.getItem('petalspire.v03')) };
    });
    ok('bundled app: upgraded and timed stands load without test access', r.ps === 'undefined' && r.ready === '1' && !r.boot &&
      IDS.every((k) => r.s[U[k].slotKey]?.length === 4 && eq(r.s[U[k].slotKey].slice(0, 2), s[U[k].slotKey].slice(0, 2))),
      { ps: r.ps, ready: r.ready, boot: r.boot, lv: r.s.procLv, slots: IDS.map((k) => r.s[U[k].slotKey]) });
    await np.context().close();
  }
  ok('no page errors', errors.length === 0, errors);
} catch (e) {
  console.error(e); fails.push('exception: ' + (e.message || e));
} finally {
  if (browser) await browser.close();
  webServer.close(); nativeServer.close();
}
console.log('\n' + passed + ' passed, ' + fails.length + ' failed');
if (fails.length) { console.error(fails.join('\n')); process.exit(1); }
