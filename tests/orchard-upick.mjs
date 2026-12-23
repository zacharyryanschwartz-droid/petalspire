// U-Pick at The Orchard: a one-time coin unlock in the Build menu, a little sign at the gate, and visitors who pick ripe fruit and pay.
//   node tests/orchard-upick.mjs

import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { UPICK } from '../js/data.js';
import { SPOTS, ORCHARD_TREE_SPOTS } from '../js/layout.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '';   // set SHOTS=/some/dir to also save the two phone screenshots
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
const T0 = Date.now();
const ripeTree = (sp = 'apple') => ({ sp, at: T0 - 1e7, growMs: 300000, cycleMs: 190000, next: T0 - 5000 });
// An OLD save: no U-Pick fields anywhere (owned.upick and upickBuilt are missing). The Orchard is bought, its stand is built, 4 apple trees are ripe.
const oldSave = {
  v: 3, coins: 2000, wood: 40, jewels: 2, introDone: true, tut: { done: true }, guideDone: true, loc: 'orchard', orchGrid: 4,
  lots: { home: true, orchard: true }, standBuilt: true, rackAvail: true, rackBuilt: true, rackLv: 1, oshedBuilt: true,
  beds: ['home-0'], tiles: Array(9).fill(null), owned: { beehive: false },
  barrels: { home: { x: -2.2, z: 2.35, w: 9, at: T0, lv: 3 } },
  orchard: { 0: ripeTree(), 1: ripeTree(), 2: ripeTree(), 3: ripeTree() },
  stats: { standEarned: 16 },
};
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const fails = [];
const ok = (name, pass, detail) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); if (!pass) fails.push(name); };
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(oldSave));
await page.goto(base, { waitUntil: 'domcontentloaded' });
const begin = async () => { await page.click('#btn-start'); await page.waitForFunction(() => !document.body.classList.contains('on-title'), null, { timeout: 10000 }); await page.waitForTimeout(600); await page.evaluate(() => { for (const id of ['starter', 'daily-gift', 'gift']) document.getElementById(id)?.classList.add('hidden'); }); };
await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 20000 });
await begin();
// remember every coin popup text so we can check the one at the tree
await page.evaluate(() => { window.__pops = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('coinpop')) window.__pops.push(n.textContent); }).observe(document.getElementById('popups'), { childList: true, subtree: true }); });

// ---- constants ----
ok('the sign starts where UPICK.home says (layout and data agree)', SPOTS.upick[0] === UPICK.home[0] && SPOTS.upick[1] === UPICK.home[1], { spots: SPOTS.upick, home: UPICK.home });
ok('the price and payout fit the Orchard economy', UPICK.coins > 900 && UPICK.coins <= 3000 && UPICK.pay > 0.5 && UPICK.pay < 1 && UPICK.gapS[0] >= 30, { coins: UPICK.coins, pay: UPICK.pay, gapS: UPICK.gapS });

// ---- an old save loads fine ----
const old = await page.evaluate(() => { const S = window.__ps.state; return { built: S.upickBuilt, owned: S.owned.upick, loc: window.__ps.loc(), trees: Object.keys(S.orchard).length, on: window.__ps.upick.on, signVisible: window.__ps.W.upick.visible }; });
ok('an old save without U-Pick fields loads: not owned, sign hidden, game at the Orchard', !old.built && !old.owned && old.loc === 'orchard' && old.trees === 4 && !old.on && !old.signVisible, old);

// ---- the unlock is visible in the Orchard Build menu, with its price ----
await page.evaluate(() => { const S = window.__ps.state; S.coins = 100; window.__ps.hud(); window.__ps.openPanel('build'); });
const poor = await page.evaluate(() => { const b = document.querySelector('#panel-body [data-act="buy-upick"]'); const t = document.getElementById('panel-body').textContent; return { has: !!b, disabled: b?.disabled, name: /U-Pick/.test(t), price: t.includes('${1500}'.replace('${1500}', '1500')), blurb: /ripe/.test(t) && /pay/.test(t) }; });
ok('U-Pick shows in the Orchard Build menu with its name, blurb and price (disabled while you are short of coins)', poor.has && poor.disabled === true && poor.name && poor.price && poor.blurb, poor);
await page.evaluate(() => { const S = window.__ps.state; S.coins = 2000; window.__ps.hud(); window.__ps.closePanel(); window.__ps.openPanel('build'); });
const rich = await page.evaluate(() => { const b = document.querySelector('#panel-body [data-act="buy-upick"]'); return { enabled: !!b && !b.disabled, label: b?.textContent.trim() }; });
ok('the Buy U-Pick button is enabled once you have the coins', rich.enabled, rich);
if (SHOTS) { await page.evaluate(() => { const c = document.querySelector('#panel-body [data-act="buy-upick"]'); c?.closest('.build-card')?.scrollIntoView({ block: 'center' }); }); await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, 'upick-1-unlock-menu.png') }); }
await page.evaluate(() => window.__ps.closePanel());
await page.evaluate(() => { window.__ps.setLoc('home', true); window.__ps.openPanel('build'); });
const atHome = await page.evaluate(() => !!document.querySelector('#panel-body [data-act="buy-upick"]'));
ok('the buy button is an Orchard thing: not in the Home Build menu', !atHome);
await page.evaluate(() => { window.__ps.closePanel(); window.__ps.setLoc('orchard', true); });

// ---- buying it ----
await page.evaluate(() => { window.__ps.openPanel('build'); document.querySelector('#panel-body [data-act="buy-upick"]').click(); });
await page.waitForTimeout(300);
const bought = await page.evaluate(() => { const S = window.__ps.state, W = window.__ps.W; return { coins: S.coins, built: S.upickBuilt, owned: S.owned.upick, vis: W.upick.visible, on: window.__ps.upick.on, panelOpen: !document.getElementById('panel').classList.contains('hidden') }; });
ok('buying takes exactly the price and puts the sign up', bought.coins === 2000 - UPICK.coins && bought.built && bought.owned && bought.vis && bought.on && !bought.panelOpen, bought);
await page.evaluate(() => window.__ps.openPanel('build'));
const gone = await page.evaluate(() => !document.querySelector('#panel-body [data-act="buy-upick"]'));
ok('once bought it leaves the Build menu (the sign is on the map)', gone);
await page.evaluate(() => window.__ps.closePanel());

// the sign can be tapped on screen (it opens its own panel with Move and Demolish)
const tapped = await page.evaluate(() => {
  const W = window.__ps.W, THREE = window.__ps.THREE; W.ctl.moved = true; W.ctl.glide = null; W.ctl.zoom = 0.7; W.ctl.pol = 0.8; W.ctl.target.set(301, 0.3, 1.5); W.updateCamera();
  W.upick.updateMatrixWorld(true); const p = W.project(new THREE.Vector3(W.upick.position.x, 1.0, W.upick.position.z));
  const hit = W.pick(p.x, p.y); return { x: Math.round(p.x), y: Math.round(p.y), kind: hit?.kind, onScreen: p.x > 0 && p.x < innerWidth && p.y > 0 && p.y < innerHeight };
});
ok('the sign is on screen and a tap on it hits U-Pick', tapped.onScreen && tapped.kind === 'upick', tapped);
await page.evaluate(() => window.__ps.openPanel('upick'));
const panel = await page.evaluate(() => { const b = document.getElementById('panel-body'); return { text: /U-Pick/.test(document.getElementById('panel-title')?.textContent || b.textContent), move: !!b.querySelector('[data-move="upick"][data-act="move-thing"]'), demo: !!b.querySelector('[data-move="upick"][data-act="demo-thing"]') }; });
ok('the sign panel offers Move and Demolish', panel.text && panel.move && panel.demo, panel);
await page.evaluate(() => window.__ps.closePanel());

// ---- a customer picks ripe fruit and pays ----
const before = await page.evaluate(() => { const S = window.__ps.state, U = window.__ps.upick; U.UPICK.pickMs = 4500; return { coins: S.coins, apples: S.inv.fruit_apple || 0, orchApples: (S.bags?.orchard?.fruit_apple) || 0, ripe: U.ripeTrees(), picks: S.stats.fruitPicks || 0 }; });
ok('four trees are ripe before the visit', before.ripe.length === 4, before);
const spawned = await page.evaluate(() => { const U = window.__ps.upick; U.nextIn(0); U.tick(); return U.visitors.map((v) => ({ k: v.k, phase: v.phase })); });
ok('a visitor walks in and chooses a ripe tree', spawned.length === 1 && [0, 1, 2, 3].includes(spawned[0].k) && spawned[0].phase === 'in', spawned);
const k = spawned[0].k;
await page.waitForFunction(() => window.__ps.upick.visitors.some((v) => v.pose?.acting && v.pose.act === 'pick'), null, { timeout: 40000 });
const duringPick = await page.evaluate((k) => { const S = window.__ps.state, v = window.__ps.upick.visitors[0], sp = window.__ps.TREE_SPOTS?.[k]; return { coinsNow: S.coins, treeStillThere: !!S.orchard[k], pose: v.pose }; }, k);
ok('they walk up to the tree and reach in to pick (nothing paid until the pick)', duringPick.pose.acting && duringPick.coinsNow === before.coins, duringPick);
if (SHOTS) {
  await page.evaluate((k) => { const W = window.__ps.W, v = window.__ps.upick.visitors[0].pose; W.ctl.moved = true; W.ctl.glide = null; W.ctl.zoom = 0.8; W.ctl.pol = 0.95; W.ctl.target.set((v.x + 302.9) / 2, 0.4, (v.z + 3.3) / 2); W.updateCamera(); window.__ps.hud(); }, k);
  await page.waitForTimeout(250); await page.screenshot({ path: path.join(SHOTS, 'upick-2-picking.png') });
}
await page.waitForFunction(() => window.__ps.upick.visitors.some((v) => v.paid > 0), null, { timeout: 15000 });
const after = await page.evaluate((k) => { const S = window.__ps.state, U = window.__ps.upick, t = S.orchard[k]; return { coins: S.coins, apples: S.inv.fruit_apple || 0, orchApples: (S.bags?.orchard?.fruit_apple) || 0, dry: !!t.dry, ripe: U.ripeTrees(), paid: U.visitors[0].paid, crop: U.crop(t), price: U.price(t), picks: S.stats.fruitPicks, earned: S.stats.upickEarned, pops: window.__pops.slice() }; }, k);
ok('the customer pays crop × price and the coins land in your purse', after.paid === after.crop * after.price && after.coins === before.coins + after.paid && after.earned === after.paid, after);
ok('the tree is picked like a normal harvest: its fruit is gone, it is dry, and the fruit did not go to your bag', after.dry && !after.ripe.includes(k) && after.ripe.length === 3 && after.apples === before.apples && after.orchApples === before.orchApples && after.picks === before.picks + 1, after);
ok('a coin popup shows at the tree', after.pops.some((t) => t.includes('+' + after.paid)), after.pops);
await page.waitForFunction(() => window.__ps.upick.visitors.length === 0, null, { timeout: 40000 });
ok('the visitor walks out and is gone', true);

// ---- no picking when nothing is ripe ----
const none = await page.evaluate(() => {
  const S = window.__ps.state, U = window.__ps.upick; for (const t of Object.values(S.orchard)) { t.next = Date.now() + 1e9; t.dry = Date.now(); }
  const c0 = S.coins; U.nextIn(0); U.tick(); const spawned = U.visitors.length; const direct = U.spawn();
  return { ripe: U.ripeTrees().length, spawned, direct: direct === null, coins: S.coins === c0 };
});
ok('with no ripe fruit nobody comes to pick, and nothing is paid', none.ripe === 0 && none.spawned === 0 && none.direct && none.coins, none);
// a tree that is growing (not ripe yet) is never taken from
const grow = await page.evaluate(() => { const S = window.__ps.state, U = window.__ps.upick; S.orchard[0] = { sp: 'apple', at: Date.now() - 1000, growMs: 300000, cycleMs: 190000, next: Date.now() + 299000 }; return { ripe: U.ripeTrees().length, direct: U.spawn() === null }; });
ok('a tree that is still growing is not picked', grow.ripe === 0 && grow.direct, grow);

// ---- the fruit is taken by someone else first: the visitor leaves with nothing ----
const race = await page.evaluate(() => { const S = window.__ps.state, U = window.__ps.upick; U.UPICK.pickMs = 300; S.orchard[1] = { sp: 'apple', at: Date.now() - 1e7, growMs: 300000, cycleMs: 190000, next: Date.now() - 1000 }; S.coins = 777;
  const v = U.spawn(); if (!v) return { err: 'no spawn' }; S.orchard[v.k].dry = Date.now(); S.orchard[v.k].next = Date.now() + 1e9; return { k: v.k }; });
await page.waitForFunction(() => window.__ps.upick.visitors.length === 0, null, { timeout: 40000 });
const raced = await page.evaluate(() => window.__ps.state.coins);
ok('if the fruit is gone by the time they arrive, they take nothing and pay nothing', !race.err && raced === 777, { race, raced });

// ---- only one visitor per ripe tree, and at most UPICK.max at once ----
const cap = await page.evaluate(() => { const S = window.__ps.state, U = window.__ps.upick; for (const k of [0, 1, 2, 3, 5]) S.orchard[k] = { sp: 'apple', at: Date.now() - 1e7, growMs: 300000, cycleMs: 190000, next: Date.now() - 1000 };
  U.UPICK.pickMs = 60000; U.spawn(); U.spawn(); const third = U.spawn(); const ks = U.visitors.map((v) => v.k); return { n: U.visitors.length, third: third === null, distinct: new Set(ks).size === ks.length, max: U.UPICK.max }; });
ok('at most two visitors at once, never two at the same tree', cap.n === 2 && cap.third && cap.distinct, cap);

// ---- it is saved: reload keeps U-Pick and the sign ----
await page.evaluate(() => { window.__ps.upick.off(); window.__ps.state.upickBuilt = true; window.__ps.save?.(); });
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 20000 });
await begin();
const reloaded = await page.evaluate(() => { const S = window.__ps.state; return { built: S.upickBuilt, owned: S.owned.upick, vis: window.__ps.W.upick.visible, spent: S.stats.upickBuys }; });
ok('after a reload U-Pick is still bought and the sign still stands', reloaded.built && reloaded.owned && reloaded.vis, reloaded);

// ---- move the sign ----
await page.evaluate(() => { const W = window.__ps.W, THREE = window.__ps.THREE; window.__ps.openPanel('upick'); document.querySelector('#panel-body [data-act="move-thing"]').click();
  W.ctl.moved = true; W.ctl.glide = null; W.ctl.zoom = 0.7; W.ctl.pol = 0.8; W.ctl.target.set(298, 0.3, 1.5); W.updateCamera(); });
const mv = await page.evaluate(() => { const W = window.__ps.W, THREE = window.__ps.THREE; const tx = 294.6, tz = 2.4; const p = W.project(new THREE.Vector3(tx, 0, tz)); window.__ps.handleTap(p.x, p.y); const S = window.__ps.state; return { x: +W.upick.position.x.toFixed(1), z: +W.upick.position.z.toFixed(1), saved: S.place?.upick }; });
ok('the sign can be moved to a clear spot and the new spot is saved', Math.abs(mv.x - 294.6) < 0.6 && Math.abs(mv.z - 2.4) < 0.6 && !!mv.saved, mv);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__ps && window.__ps.state, null, { timeout: 20000 });
await begin();
const kept = await page.evaluate(() => ({ x: +window.__ps.W.upick.position.x.toFixed(1), z: +window.__ps.W.upick.position.z.toFixed(1) }));
ok('a moved sign stays where you put it after a reload', Math.abs(kept.x - mv.x) < 0.2 && Math.abs(kept.z - mv.z) < 0.2, kept);

// ---- demolish: U-Pick turns off, rebuilding is free ----
const demo = await page.evaluate(() => { const S = window.__ps.state, U = window.__ps.upick; for (const k of [0, 1, 2, 3]) S.orchard[k] = { sp: 'apple', at: Date.now() - 1e7, growMs: 300000, cycleMs: 190000, next: Date.now() - 1000 }; U.UPICK.pickMs = 60000;
  U.spawn(); const had = U.visitors.length; window.__ps.openPanel('upick'); document.querySelector('#panel-body [data-act="demo-thing"]').click(); return { had, confirm: !document.getElementById('confirm').classList.contains('hidden') }; });
ok('demolish asks first', demo.had === 1 && demo.confirm, demo);
await page.evaluate(() => { const b = [...document.querySelectorAll('#confirm button')].find((x) => /Demolish/.test(x.textContent)); b.click(); });
await page.waitForTimeout(200);
const off = await page.evaluate(() => { const S = window.__ps.state, U = window.__ps.upick; const c0 = S.coins; U.nextIn(0); U.tick(); return { built: S.upickBuilt, owned: S.owned.upick, vis: window.__ps.W.upick.visible, on: U.on, visitors: U.visitors.length, spawn: U.spawn() === null, coins: c0, same: S.coins === c0 }; });
ok('demolishing turns U-Pick off (no visitors) but you still own it', !off.built && off.owned && !off.vis && !off.on && off.visitors === 0 && off.spawn && off.same, off);
await page.evaluate(() => { window.__ps.openPanel('build'); });
const rebuildCard = await page.evaluate(() => { const b = document.querySelector('#panel-body [data-act="rebuild-upick"]'); return { has: !!b, free: /Free/i.test(b?.closest('.build-card')?.textContent || ''), noBuy: !document.querySelector('#panel-body [data-act="buy-upick"]') }; });
ok('the Build menu now offers to rebuild the sign for free', rebuildCard.has && rebuildCard.free && rebuildCard.noBuy, rebuildCard);
const coinsBefore = await page.evaluate(() => window.__ps.state.coins);
await page.evaluate(() => document.querySelector('#panel-body [data-act="rebuild-upick"]').click());
await page.waitForTimeout(200);
const re = await page.evaluate(() => { const S = window.__ps.state; return { coins: S.coins, built: S.upickBuilt, vis: window.__ps.W.upick.visible, on: window.__ps.upick.on, x: +window.__ps.W.upick.position.x.toFixed(1) }; });
ok('rebuilding costs nothing and turns U-Pick back on at the gate', re.coins === coinsBefore && re.built && re.vis && re.on && Math.abs(re.x - UPICK.home[0]) < 0.05, re);

ok('no page errors', errors.length === 0, errors);
await browser.close();
server.close();
if (fails.length) { console.error('FAILED', fails); process.exit(1); }
console.log('all U-Pick checks passed');
