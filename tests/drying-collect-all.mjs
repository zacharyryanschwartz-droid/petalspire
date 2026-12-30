// Drying Rack "Collect all": unlocks at 6 drying spots, collects only finished items, and matches collecting one by one.
//   node tests/drying-collect-all.mjs        (SHOT=<path> also saves an iPhone-size screenshot)
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };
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
const base = 'http://127.0.0.1:' + server.address().port + '/';
const fails = [];
const ok = (name, pass, detail) => {
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + (!pass && detail !== undefined ? ' — ' + JSON.stringify(detail) : ''));
  if (!pass) fails.push(name);
};
const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch { return false; } };
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const save = {
    v: 3, coins: 50000, wood: 60, jewels: 4, standBuilt: true, rackAvail: true, rackBuilt: true, introDone: true, barrel: true,
    tut: { done: true }, guideDone: true, lots: { home: true },
  };
  await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(save));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state && window.__ps.W, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  await page.evaluate(() => window.__ps.setClock(Date.now()));

  const SEL = '#panel-body [data-act="rack-collect-all"]';
  const settle = () => page.waitForTimeout(550);
  // Mixed rack: finished lavender (duplicate and legacy), unfinished mint and rosemary, and an empty spot.
  async function setup(lv = 4, mode = 'mixed') {
    await settle();
    await page.evaluate(({ lv, mode, T }) => {
      const ps = window.__ps, S = ps.state;
      ps.closePanel(); ps.dismissTip();
      document.querySelectorAll('.toast, #daily').forEach((n) => n.remove());
      const n = ps.BUILDING_LV.rack.slots[lv - 1];
      S.rackBuilt = true; S.rackLv = lv; if (S.upg) delete S.upg.rack;
      const done = (sp) => ({ start: T - 100000, ms: 40000, ...(sp ? { sp } : {}) });
      const wait = (sp) => ({ start: T - 1000, ms: 600000, sp });
      S.rack = Array(n).fill(null);
      if (mode === 'mixed') {
        const items = [done('lavender'), wait('peppermint'), done(null), done('tulsi'), wait('rosemary'), null];
        for (let i = 0; i < n; i++) S.rack[i] = items[i % items.length];
      } else if (mode === 'waiting') S.rack[0] = wait('lavender');
      else if (mode === 'all') S.rack = Array.from({ length: n }, (_, i) => done(['lavender', 'peppermint', 'yarrow'][i % 3]));
      S.bags.home.flower_lavender = 20;
      S.bags.home.dried_lavender = 2;
      S.bags.home.dried_tulsi = 0;
      S.bags.orchard.dried_lavender = 7;
      ps.openPanel('rack');
    }, { lv, mode, T });
  }
  const T = await page.evaluate(() => { const t = Date.now(); window.__ps.setClock(t); return t; });

  const state = () => page.evaluate((SEL) => {
    const ps = window.__ps, S = ps.state, b = document.querySelector(SEL);
    ps.writeSave();
    return {
      rack: JSON.parse(JSON.stringify(S.rack)),
      home: { lavender: S.bags.home.dried_lavender || 0, tulsi: S.bags.home.dried_tulsi || 0, peppermint: S.bags.home.dried_peppermint || 0,
        rosemary: S.bags.home.dried_rosemary || 0, yarrow: S.bags.home.dried_yarrow || 0 },
      fresh: S.bags.home.flower_lavender,
      orchard: S.bags.orchard.dried_lavender,
      button: b ? { text: b.textContent.trim(), cls: b.className, visible: !!b.getClientRects().length } : null,
      saved: JSON.parse(localStorage.getItem('petalspire.v03')).rack,
    };
  }, SEL);

  for (const lv of [1, 2, 3]) {
    await setup(lv);
    const before = await state();
    ok('hidden at ' + before.rack.length + ' drying spots', !before.button, before);
    const forced = await page.evaluate((SEL) => {
      const b = document.createElement('button'); b.dataset.act = 'rack-collect-all';
      document.querySelector('#panel-body').appendChild(b); b.click(); b.remove();
      return window.__ps.state.rack.filter(Boolean).length;
    }, SEL);
    ok('collect all does nothing below 6 spots (' + before.rack.length + ')', forced === before.rack.filter(Boolean).length);
  }
  await setup(3);
  await page.evaluate(() => document.querySelector('#panel-body [data-slot="0"]').click());
  ok('single collection still works below 6 spots', (await state()).home.lavender === 3);

  await setup(3);
  await page.evaluate(() => {
    const ps = window.__ps, S = ps.state;
    document.querySelector('#panel-body [data-act="upgrade-building"][data-kind="rack"]').click();
    if (S.upg?.rack) S.upg.rack.start -= S.upg.rack.ms;
  });
  await page.waitForFunction(() => window.__ps.state.rackLv === 4, null, { timeout: 10000 });
  const upgraded = await state();
  ok('shown after upgrading to 6 drying spots', upgraded.rack.length === 6 && upgraded.button?.visible, upgraded);
  ok('uses the Farm gold Collect all button style', upgraded.button?.text === 'Collect all' && upgraded.button?.cls === 'btn btn-gold', upgraded.button);

  for (const mode of ['waiting', 'empty']) {
    await setup(4, mode);
    const s = await state();
    ok('hidden at 6 spots when nothing is ready (' + mode + '), like the Farm', !s.button, s);
  }

  await setup(4, 'waiting');
  await page.evaluate((T) => { window.__ps.state.rack[0].start = T - 600000; }, T);
  await page.waitForSelector(SEL, { timeout: 10000 }).catch(() => {});
  ok('appears automatically when an item finishes drying', !!(await state()).button);

  // Parity: compare every state change from collecting singly and with Collect all.
  async function run(mode, all) {
    await setup(4, mode);
    return page.evaluate(({ SEL, all, T }) => {
      const ps = window.__ps, S = ps.state;
      const snapshot = () => {
        const out = {};
        const walk = (v, p) => {
          if (v && typeof v === 'object' && Object.keys(v).length) {
            for (const k of Object.keys(v)) walk(v[k], p ? p + '.' + k : k);
          } else out[p] = v;
        };
        walk(JSON.parse(JSON.stringify(S)), '');
        return out;
      };
      const initial = snapshot();
      if (all) document.querySelector(SEL).click();
      else S.rack.forEach((r, k) => { if (r && T - r.start >= r.ms) document.querySelector('#panel-body [data-slot="' + k + '"]').click(); });
      const final = snapshot();
      const changes = {};
      for (const k of new Set([...Object.keys(initial), ...Object.keys(final)])) {
        const a = initial[k], b = final[k];
        if (JSON.stringify(a) === JSON.stringify(b)) continue;
        if (typeof a === 'number' && typeof b === 'number') changes[k] = { delta: b - a };
        else changes[k] = { before: a ?? null, after: b ?? null };
      }
      ps.v8Tick();
      const progress = JSON.parse(JSON.stringify({ stats: S.stats, quests: S.quests ?? null, goals: S.goals ?? null, lvl: S.lvl ?? null, xp: S.xp ?? null }));
      const toasts = [...document.querySelectorAll('.toast')].map((n) => n.textContent);
      document.querySelectorAll('.toast').forEach((n) => n.remove());
      return { changes, progress, toasts };
    }, { SEL, all, T });
  }
  for (const mode of ['mixed', 'all']) {
    const single = await run(mode, false), all = await run(mode, true);
    ok('same state changes as single collection (' + mode + ')', Object.keys(all.changes).length > 0 && same(single.changes, all.changes), { single: single.changes, all: all.changes });
    ok('same progress as single collection (' + mode + ')', same(single.progress, all.progress), { single: single.progress, all: all.progress });
    ok('same collection messages as single collection (' + mode + ')', same(single.toasts, all.toasts) && all.toasts.length > 0, { single: single.toasts, all: all.toasts });
  }

  await setup(4);
  let before = await state();
  if (process.env.SHOT) {
    fs.mkdirSync(path.dirname(process.env.SHOT), { recursive: true });
    await page.locator(SEL).scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await page.screenshot({ path: process.env.SHOT });
  }
  await page.locator(SEL).scrollIntoViewIfNeeded();
  const box = await page.locator(SEL).boundingBox();
  ok('button fits on an iPhone-size screen', !!box && box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844, box);
  const x = box.x + box.width - 40, y = box.y + box.height / 2;
  await page.evaluate((SEL) => { window.__oldRackButton = document.querySelector(SEL); }, SEL);
  await page.touchscreen.tap(x, y);
  const after = await state();
  ok('one tap collects every finished item, including an old Lavender without a plant name',
    after.home.lavender === before.home.lavender + 2 && after.home.tulsi === before.home.tulsi + 1, { before, after });
  ok('collected spots are empty and the change is saved',
    after.rack[0] === null && after.rack[2] === null && after.rack[3] === null && same(after.saved, after.rack), after);
  ok('unfinished items keep drying untouched', same(after.rack[1], before.rack[1]) && same(after.rack[4], before.rack[4]) &&
    after.home.peppermint === before.home.peppermint && after.home.rosemary === before.home.rosemary, { before, after });
  ok('items go to the Home bag', after.orchard === before.orchard, after);
  ok('button disappears when nothing ready remains', !after.button, after);

  await page.evaluate(() => window.__oldRackButton.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  const twice = await state();
  ok('clicking the old button collects nothing twice', same(twice, after), { after, twice });

  // Two fast clicks at the same position: the second must not activate a control that moved underneath.
  // Dispatch both inside the page so a slow test machine cannot turn them into separate, later taps.
  await setup(4);
  before = await state();
  await page.locator(SEL).scrollIntoViewIfNeeded();
  const second = await page.evaluate((SEL) => {
    const b = document.querySelector(SEL), r = b.getBoundingClientRect();
    const clientX = r.right - 40, clientY = r.top + r.height / 2;
    const firstTarget = document.elementFromPoint(clientX, clientY);
    firstTarget.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX, clientY, detail: 1 }));
    const secondTarget = document.elementFromPoint(clientX, clientY);
    const action = secondTarget?.closest('button')?.dataset.act || null;
    secondTarget?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX, clientY, detail: 2 }));
    return { first: firstTarget?.closest('button')?.dataset.act || null, action };
  }, SEL);
  const doubled = await state();
  ok('a fast double tap collects each item once and hangs nothing by accident',
    second.first === 'rack-collect-all' && second.action === 'fill-rack' &&
    doubled.home.lavender === before.home.lavender + 2 && doubled.home.tulsi === before.home.tulsi + 1 &&
    doubled.fresh === before.fresh && same(doubled.rack[1], before.rack[1]) && same(doubled.rack[4], before.rack[4]),
    { second, before, doubled });

  await setup(4);
  before = await state();
  await page.evaluate((SEL) => { const b = document.querySelector(SEL); b.click(); b.click(); }, SEL);
  const synthetic = await state();
  ok('repeated immediate clicks collect each item once', synthetic.home.lavender === before.home.lavender + 2 && synthetic.home.tulsi === before.home.tulsi + 1 && synthetic.fresh === before.fresh, { before, synthetic });

  // A stale second click on the detached button must not collect an item that finished in between.
  await setup(4);
  const stale = await page.evaluate(({ SEL, T }) => {
    const S = window.__ps.state, b = document.querySelector(SEL);
    b.click();
    S.rack[1].start = T - S.rack[1].ms;
    b.click();
    return !!S.rack[1];
  }, { SEL, T });
  ok('a stale click does not collect a newly finished item', stale);
  await page.waitForSelector(SEL, { timeout: 10000 });
  await settle();
  before = await state();
  await page.locator(SEL).tap();
  const later = await state();
  ok('remaining item can be collected later', later.rack[1] === null && later.home.peppermint === before.home.peppermint + 1 && !same(later.rack[4], null), { before, later });

  await settle();
  await page.locator('#panel-body [data-act="fill-rack"][data-sp="lavender"]').tap();
  const hung = await state();
  ok('other drying rack controls work normally afterwards', hung.rack.every(Boolean) && hung.fresh < later.fresh, { later, hung });

  await setup(6, 'all');
  before = await state();
  ok('shown at higher levels with more than 6 spots', before.rack.length === 8 && !!before.button, before);
  await page.evaluate((SEL) => document.querySelector(SEL).click(), SEL);
  const higher = await state();
  ok('collects all spots on a higher-level rack', higher.rack.every((r) => r === null) &&
    ['lavender', 'tulsi', 'peppermint', 'rosemary', 'yarrow'].reduce((n, k) => n + higher.home[k] - before.home[k], 0) === 8, { before, higher });

  ok('no page errors', errors.length === 0, errors);
} catch (e) {
  console.error(e); fails.push(String(e));
  try {
    const p = browser?.contexts()[0]?.pages()[0];
    if (p) console.error('Page state:', JSON.stringify(await p.evaluate(() => ({
      panel: document.querySelector('#panel')?.dataset.name,
      panelClass: document.querySelector('#panel')?.className,
      rack: window.__ps?.state?.rack,
      text: document.querySelector('#panel-body')?.innerText.slice(0, 600),
      modals: [...document.querySelectorAll('.cozy-modal')].map((n) => n.id || n.className),
    }))));
  } catch {}
} finally {
  if (browser) await browser.close();
  server.close();
}
if (fails.length) { console.error('FAILED', fails); process.exit(1); }
console.log('all passed');
