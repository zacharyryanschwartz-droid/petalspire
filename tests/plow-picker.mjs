// Hand Plow seed picker + Garden Pot seed picker (TestFlight build 22 bugs).
//  1. After picking a plow seed the big "Hand Plow · pick a seed" panel collapses to a small pill so the beds are visible and tappable.
//  2. While the plow seed list is open, the Sickle / Plow rail does not cover any seed chip or Cancel, the panel stays above the
//     ad banner and tab bar, and the last chip can be scrolled to and tapped.
//  3. Tapping an empty Garden Pot opens the seed picker, and only the seed tapped there is planted.
// Runs on the web bundle and on the native (iOS) bundle with a simulated Capacitor bridge, at 375x667 and 390x844.
//   node scripts/bundle-www.mjs && node tests/plow-picker.mjs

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
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const blockNet = (page) => page.route(/appwrite\.io|googleapis|gstatic|googlesyndication|doubleclick/, (r) => r.abort());

// Build a real save with every Home plot, 24 raised beds, a Garden Pot, the Sickle + Plow and lots of seed types.
async function makeSave() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage(); await blockNet(page);
  const seed = { v: 3, coins: 23100, wood: 400, jewels: 8, introDone: true, tut: { done: true }, guideDone: true, lots: { home: true }, standBuilt: true, marketBuilt: true, marketAvail: true, barrel: true,
    beds: ['home-0'], tiles: Array(9).fill(null), barrels: { home: { x: -1.15, z: 4.25, w: 20, at: Date.now(), lv: 2 } } };
  await page.addInitScript((raw) => { if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw); }, JSON.stringify(seed));
  await page.goto(bases.web, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, { timeout: 30000 });
  const raw = await page.evaluate(() => {
    const ps = window.__ps, S = ps.state;
    S.coins = 999999; S.wood = 9999;
    for (const l of ps.HOME_LOTS) { try { ps.buyLot(l); } catch (_) {} S.lots[l] = true; }
    for (const [id] of ps.W.obs) S.obs[id] = 'x';
    for (const l of ps.HOME_LOTS) for (let i = 0; i < 4; i++) { try { ps.buildBed(l + '-' + i); } catch (_) {} }
    const bed = ps.W.tileWorld(4);
    for (const c of [{ x: bed.x + 1.85, z: bed.z }, { x: bed.x - 1.9, z: bed.z - 0.3 }, { x: bed.x + 2.2, z: bed.z - 0.4 }]) { if (!ps.potProblem(c.x, c.z)) { ps.buildPot(c.x, c.z); break; } }
    const counts = { lavender: 9, calendula: 9, chamomile: 9, peppermint: 23, rosemary: 17, yarrow: 9, sunflower: 191, damaskrose: 10, tulsi: 9, elderflower: 17, saffron: 14, bluelotus: 15, ghostorchid: 11, moonflower: 2 };
    for (const [k, v] of Object.entries(counts)) { S.inv['seed_' + k] = v; if (S.unlocked) S.unlocked[k] = true; }
    S.owned.plow = true; S.owned.sickle = true;
    ps.writeSave();
    return JSON.stringify(S);
  });
  await ctx.close();
  return raw;
}
const SAVE = await makeSave();

async function open(kind, w, h) {
  const native = kind === 'native';
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage(); await blockNet(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.addInitScript(({ raw, native }) => {
    if (!localStorage.getItem('petalspire.v03')) localStorage.setItem('petalspire.v03', raw);
    localStorage.setItem('petalspire.waterTest', '1');
    if (!native) return;
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
    const M = (name, methods) => ({ name, methods: methods.map((m) => ({ name: m, rtype: 'promise' })) });
    window.Capacitor = { PluginHeaders: [M('Preferences', ['get', 'set', 'remove', 'keys', 'clear']), M('StatusBar', ['setOverlaysWebView', 'hide', 'show', 'setStyle', 'setBackgroundColor']), M('Browser', ['open', 'close']),
      M('AdMob', ['initialize', 'requestConsentInfo', 'showConsentForm', 'trackingAuthorizationStatus', 'requestTrackingAuthorization', 'prepareRewardVideoAd', 'showRewardVideoAd', 'prepareInterstitial', 'showInterstitial', 'showBanner', 'hideBanner', 'resumeBanner', 'removeBanner', 'addListener', 'removeListener']),
      M('PetalspireStore', ['loadProducts', 'purchase', 'finish', 'restore', 'addListener', 'removeListener'])], Plugins: {},
      nativePromise: (p, m) => Promise.resolve(m === 'addListener' ? 'cb' : p === 'PetalspireStore' && m === 'loadProducts' ? { products: [], requested: 6 } : p === 'AdMob' && m === 'requestConsentInfo' ? { status: 'NOT_REQUIRED' } : p === 'AdMob' && /tracking/.test(m) ? { status: 'authorized' } : {}),
      nativeCallback: () => 'cb1' };
  }, { raw: SAVE, native });
  await page.goto(bases[kind], { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ps && window.__ps.state, { timeout: 45000 });
  await page.waitForFunction(() => !document.getElementById('studio-splash'), null, { timeout: 10000 }).catch(() => {});
  if (native) { const b = await page.$('#btn-start'); if (b && await b.isVisible()) await b.tap().catch(() => {}); }
  await page.evaluate(() => { document.body.classList.remove('on-title'); document.getElementById('title')?.classList.add('hidden'); });
  await page.waitForTimeout(1500);
  // the daily gift popup can arrive a few seconds after the garden appears — wait for it, then close it
  await page.waitForSelector('#daily', { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(300);
  for (let i = 0; i < 6; i++) {
    const d = await page.$('#daily button, #daily:not(.hidden) button, .cozy-modal:not(.hidden) button');
    if (!d || !(await d.isVisible())) break;
    await d.tap({ force: true }).catch(() => {});
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}

const rects = (page) => page.evaluate(() => {
  const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, vis: cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05 && !el.classList.contains('hidden') }; };
  const bar = document.getElementById('buildbar'), pk = document.getElementById('seed-picker');
  // while the plow waits for a seed, the list is the shared card-grid picker (same component as "Plant this pot")
  const pickingNow = pk && !pk.classList.contains('hidden') && pk.dataset.plow === '1';
  const bb = pickingNow ? pk.querySelector('.seed-picker-card') : bar, banner = document.getElementById('ad-banner');
  const adsOn = document.body.classList.contains('ads-on');
  const tab = R(document.getElementById('tabbar'));
  // the banner slot (AdMob on iOS draws a native banner in this slot) — reserve its space even when the slot itself is empty
  const adTop = adsOn ? Math.min(banner && !banner.classList.contains('hidden') && banner.getBoundingClientRect().height ? banner.getBoundingClientRect().top : Infinity, tab.t - 12 - 76) : tab.t;
  return {
    bb: R(bb), bbClass: bb.className, chipsInBar: document.querySelectorAll('#seed-picker:not(.hidden) [data-plowseed]').length,
    chips: [...document.querySelectorAll('#seed-picker:not(.hidden) [data-plowseed]')].map((c) => ({ sp: c.dataset.plowseed, ...R(c) })),
    cancel: R(pickingNow ? pk.querySelector('[data-act="close-picker"]') : document.getElementById('buildbar-cancel')), pickerOpen: !!pickingNow, pickerTitle: pk?.querySelector('h3')?.textContent || '',
    tools: ['#tool-sickle', '#tool-plow'].map((s) => ({ s, ...R(document.querySelector(s)) })),
    dock: R(document.getElementById('tooldock')), tab, adTop, adsOn,
    placing: window.__ps.placing ? { ...window.__ps.placing } : null,
  };
});
const overlaps = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

async function tapSel(page, sel) {
  const el = await page.$(sel);
  if (!el) return false;
  await el.scrollIntoViewIfNeeded().catch(() => {});
  const r = await el.boundingBox();
  if (!r) return false;
  await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
  return true;
}

// screen point of the middle of bed b, and whether the bed is on screen and not under UI
const bedPoints = (page) => page.evaluate(() => {
  const ps = window.__ps, S = ps.state;
  return S.beds.map((id, b) => {
    const pts = []; for (let k = 0; k < 9; k++) { const p = ps.W.project(ps.W.tileWorld(b * 9 + k)); pts.push(p); }
    const x = pts.reduce((s, p) => s + p.x, 0) / 9, y = pts.reduce((s, p) => s + p.y, 0) / 9;
    const empty = S.tiles.slice(b * 9, b * 9 + 9).every((t) => !t);
    return { b, id, x, y, empty, tiles: pts.map((p) => ({ x: p.x, y: p.y })) };
  });
});

async function plowChecks(kind, w, h, shot) {
  const tag = `${kind} ${w}x${h}`;
  const { ctx, page, errors } = await open(kind, w, h);
  if (shot === 'before' && SHOTS) { /* before is captured from main separately */ }
  await tapSel(page, '#tool-plow');
  await page.waitForTimeout(500);
  let s = await rects(page);
  ok(`${tag}: Plow opens the seed list`, s.placing?.what === 'plow' && !s.placing.sp && s.chips.length >= 10, { placing: s.placing, chips: s.chips.length });
  if (shot && SHOTS) await page.screenshot({ path: path.join(SHOTS, 'picker-open-after.png') });
  const toolsShown = s.tools.filter((t) => t.vis && t.w > 0);
  const hit = [];
  for (const t of toolsShown) { for (const c of s.chips) if (overlaps(t, c)) hit.push(`${t.s} covers ${c.sp}`); if (overlaps(t, s.cancel)) hit.push(`${t.s} covers Cancel`); }
  ok(`${tag}: no Sickle / Plow button overlaps a seed chip or Cancel`, hit.length === 0, hit);
  ok(`${tag}: the picker sits above the ad banner and tab bar`, s.bb.b <= s.adTop + 1, { panelBottom: Math.round(s.bb.b), adTop: Math.round(s.adTop), tabTop: Math.round(s.tab.t), adsOn: s.adsOn });
  // a chip may be partly scrolled inside the list, but nothing may spill below the panel toward the ad / tab bar
  const clip = await page.evaluate(() => { const bb = document.querySelector('#seed-picker .seed-picker-card'), l = document.querySelector('#seed-picker .seed-picker-grid'); return { bb: getComputedStyle(bb).overflow, list: l ? getComputedStyle(l).overflowY : '' }; });
  const spilled = s.chips.filter((c) => c.vis && c.t < s.bb.b && c.b > s.bb.b + 1 && !(clip.bb === 'hidden' && /auto|scroll|hidden/.test(clip.list))).map((c) => c.sp);
  const belowPanel = s.chips.filter((c) => c.vis && c.t >= s.bb.b - 1 && !/hidden/.test(clip.bb)).map((c) => c.sp);
  ok(`${tag}: no chip is drawn outside the panel toward the ad / tab bar`, spilled.length === 0 && belowPanel.length === 0, { spilled, belowPanel, clip });

  // scroll the last chip into view inside the list and tap it
  const last = s.chips[s.chips.length - 1].sp;
  await page.evaluate(() => { const l = document.querySelector('#seed-picker .seed-picker-grid'); if (l) l.scrollTop = l.scrollHeight; });
  await page.waitForTimeout(200);
  const lastBox = await page.evaluate((sp) => { const c = document.querySelector(`#seed-picker [data-plowseed="${sp}"]`), bb = document.querySelector('#seed-picker .seed-picker-card').getBoundingClientRect(); const r = c.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { sp, t: r.top, b: r.bottom, panelT: bb.top, panelB: bb.bottom, hit: !!(top && top.closest(`[data-plowseed="${sp}"]`)) }; }, last);
  ok(`${tag}: the last chip (${last}) can be scrolled to and is tappable`, lastBox.hit && lastBox.t >= lastBox.panelT && lastBox.b <= lastBox.panelB + 1, lastBox);
  await tapSel(page, `#seed-picker [data-plowseed="${last}"]`);
  await page.waitForTimeout(1200);
  s = await rects(page);
  ok(`${tag}: tapping the last chip picks that seed`, s.placing?.what === 'plow' && s.placing.sp === last, s.placing);
  await page.waitForFunction(() => { const b = document.getElementById('buildbar'); return !b.classList.contains('hidden') && +getComputedStyle(b).opacity > 0.9 && b.getAnimations().every((a) => a.playState !== 'running'); }, null, { timeout: 5000 }).catch(() => {});
  s = await rects(page);
  const pillSmall = s.bb.vis && s.bb.h <= 64 && s.chipsInBar === 0;
  ok(`${tag}: after picking, the big panel is gone (only a small pill remains)`, pillSmall, { h: Math.round(s.bb.h), chips: s.chipsInBar, cls: s.bbClass });

  // beds uncovered: every on-screen bed tile centre must not be under a UI element (the small pill may cover a tile)
  let beds = await bedPoints(page);
  const cover = await page.evaluate(({ beds, pill }) => {
    const bad = []; let checked = 0, pillHits = 0;
    for (const b of beds) for (const p of b.tiles) {
      if (p.x < 0 || p.y < 0 || p.x > innerWidth || p.y > innerHeight) continue;
      if (pill && p.x >= pill.l && p.x <= pill.r && p.y >= pill.t && p.y <= pill.b) { pillHits++; continue; }
      checked++;
      const el = document.elementFromPoint(p.x, p.y);
      if (!el || el.tagName !== 'CANVAS') bad.push({ b: b.b, el: el ? (el.id || el.className || el.tagName) : null });
    }
    return { checked, pillHits, bad: bad.slice(0, 5), badN: bad.length };
  }, { beds, pill: s.bb.vis ? s.bb : null });
  ok(`${tag}: after picking, nothing covers the beds (except possibly the small pill)`, cover.checked > 0 && cover.badN === 0, cover);
  if (shot && SHOTS) await page.screenshot({ path: path.join(SHOTS, 'after-seed-picked.png') });

  // tap an empty bed -> it is planted with the chosen seed
  // Moonflower has only 2 seeds, so switch to Lavender (9 seeds) to check a whole bed gets the chosen seed
  await tapSel(page, '#buildbar [data-plowchange]'); await page.waitForTimeout(300);
  await tapSel(page, '#seed-picker [data-plowseed="lavender"]'); await page.waitForTimeout(400);
  s = await rects(page);
  beds = await bedPoints(page);
  const target = beds.find((b) => b.empty && b.y > 120 && b.y < s.adTop - 20 && !(s.bb.vis && b.x >= s.bb.l && b.x <= s.bb.r && b.y >= s.bb.t && b.y <= s.bb.b));
  if (target) await page.touchscreen.tap(target.x, target.y);
  await page.waitForTimeout(700);
  const planted = target ? await page.evaluate((b) => window.__ps.state.tiles.slice(b * 9, b * 9 + 9).map((t) => t && t.sp), target.b) : [];
  ok(`${tag}: tapping a bed plants the chosen seed (lavender)`, s.placing?.sp === 'lavender' && !!target && planted.filter((sp) => sp === 'lavender').length === 9, { bed: target?.id, placing: s.placing, planted });
  ok(`${tag}: no page errors`, errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

// the Hand Plow picker and the "Plant this pot" picker must share the same card-grid look
async function matchChecks(kind, w, h) {
  const tag = `${kind} ${w}x${h}`;
  const { ctx, page } = await open(kind, w, h);
  const look = () => page.evaluate(() => {
    const pk = document.getElementById('seed-picker'); if (!pk || pk.classList.contains('hidden')) return null;
    const card = pk.querySelector('.seed-pick'), grid = pk.querySelector('.seed-picker-grid'), h3 = pk.querySelector('.ts-head h3'), panel = pk.querySelector('.seed-picker-card');
    const cs = (el, props) => { const c = getComputedStyle(el); return props.map((p) => c[p]).join('|'); };
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    return {
      title: h3.textContent.trim(),
      card: cs(card, ['borderRadius', 'borderTopColor', 'backgroundColor', 'minHeight', 'fontFamily']),
      name: cs(card.querySelector('b'), ['fontFamily', 'fontSize', 'color']),
      count: cs(card.querySelector('small'), ['fontSize', 'fontWeight']),
      icon: Math.round(card.querySelector('.chip-ico svg, .chip-ico img')?.getBoundingClientRect().width || 0),
      panel: cs(panel, ['borderRadius', 'backgroundColor', 'borderTopColor']),
      titleFont: cs(h3, ['fontFamily', 'fontSize']),
      cols, close: !!pk.querySelector('.close-btn[data-act="close-picker"]'),
      box: (() => { const r = pk.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), Math.round(r.left), Math.round(r.right)]; })(),
    };
  });
  await tapSel(page, '#tool-plow'); await page.waitForTimeout(600);
  const plow = await look();
  if (SHOTS && kind === 'native' && w === 390) await page.screenshot({ path: path.join(SHOTS, 'plow-picker-match.png') });
  await tapSel(page, '#seed-picker [data-act="close-picker"]'); await page.waitForTimeout(500);
  const closed = await page.evaluate(() => ({ placing: window.__ps.placing, picker: !document.getElementById('seed-picker').classList.contains('hidden'), body: document.body.className }));
  ok(`${tag}: the X on the plow picker cancels the plow`, !closed.placing && !closed.picker && !/plow-p/.test(closed.body), closed);
  const pot = await page.evaluate(() => { const ps = window.__ps, p = ps.state.pots[0]; p.plant = null; const r = ps.W.project(ps.W.potWorld(p.id)); return { x: r.x, y: r.y - 8 }; });
  await page.touchscreen.tap(pot.x, pot.y); await page.waitForTimeout(700);
  const potLook = await look();
  if (SHOTS && kind === 'native' && w === 390) await page.screenshot({ path: path.join(SHOTS, 'pot-picker-current.png') });
  const keys = ['card', 'name', 'count', 'icon', 'panel', 'titleFont', 'cols', 'close', 'box'];
  const diff = plow && potLook ? keys.filter((k) => JSON.stringify(plow[k]) !== JSON.stringify(potLook[k])) : ['missing'];
  ok(`${tag}: the plow picker uses the same card grid, title style and X as "Plant this pot"`, diff.length === 0, { diff, plow, pot: potLook });
  ok(`${tag}: the plow picker title fits the plow`, !!plow && /Plant these beds/.test(plow.title) && /Plant this pot/.test(potLook?.title || ''), { plow: plow?.title, pot: potLook?.title });
  await ctx.close();
}

async function changeDoneChecks(kind, w, h) {
  const tag = `${kind} ${w}x${h}`;
  const { ctx, page } = await open(kind, w, h);
  await tapSel(page, '#tool-plow'); await page.waitForTimeout(400);
  await tapSel(page, '#seed-picker [data-plowseed="lavender"]'); await page.waitForTimeout(400);
  await tapSel(page, '#buildbar [data-plowchange]'); await page.waitForTimeout(400);
  let s = await rects(page);
  ok(`${tag}: Change brings the seed list back`, s.placing?.what === 'plow' && !s.placing.sp && s.chipsInBar >= 10, { placing: s.placing, chips: s.chipsInBar });
  await tapSel(page, '#seed-picker [data-plowseed="yarrow"]'); await page.waitForTimeout(400);
  s = await rects(page);
  ok(`${tag}: picking again collapses to the pill with the new seed`, s.placing?.sp === 'yarrow' && s.chipsInBar === 0 && s.bb.h <= 64, { placing: s.placing, h: Math.round(s.bb.h) });
  await tapSel(page, '#buildbar [data-plowdone]'); await page.waitForTimeout(400);
  s = await rects(page);
  const bodyCls = await page.evaluate(() => document.body.className);
  ok(`${tag}: Done leaves plow mode and hides the pill`, !s.placing && !s.bb.vis && !/plow-p/.test(bodyCls), { placing: s.placing, pillVisible: s.bb.vis, bodyCls });
  await ctx.close();
}

async function potChecks(kind, w, h) {
  const tag = `${kind} ${w}x${h}`;
  const { ctx, page, errors } = await open(kind, w, h);
  const potAt = () => page.evaluate(() => { const ps = window.__ps, p = ps.state.pots[0]; const r = ps.W.project(ps.W.potWorld(p.id)); return { id: p.id, x: r.x, y: r.y - 8 }; });
  const potState = () => page.evaluate(() => { const e = document.getElementById('seed-picker'); return { plant: window.__ps.state.pots[0].plant?.sp || null, picker: !!e && !e.classList.contains('hidden'), title: e?.querySelector('h3')?.textContent || '', list: e ? [...e.querySelectorAll('[data-plantpot]')].map((b) => b.dataset.plantpot) : [] }; });
  let p = await potAt();
  await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(600);
  let st = await potState();
  ok(`${tag}: tapping an empty pot opens the seed picker and plants nothing yet`, st.picker && !st.plant && /pot/i.test(st.title), st);
  ok(`${tag}: the pot picker lists the seeds you have`, st.list.length >= 10 && st.list.includes('damaskrose'), st.list);
  if (st.picker) { await tapSel(page, '#seed-picker [data-plantpot="damaskrose"]'); await page.waitForTimeout(500); }
  st = await potState();
  ok(`${tag}: the pot gets exactly the seed tapped (Damask Rose)`, st.plant === 'damaskrose' && !st.picker, st);

  // plow seed preselected, then tap an empty pot: the plow seed must not be planted silently
  await page.evaluate(() => { const S = window.__ps.state; S.pots[0].plant = null; });
  await tapSel(page, '#tool-plow'); await page.waitForTimeout(400);
  await tapSel(page, '#seed-picker [data-plowseed="lavender"]'); await page.waitForTimeout(400);
  p = await potAt();
  await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(600);
  st = await potState();
  const placing = await page.evaluate(() => window.__ps.placing);
  ok(`${tag}: with a plow seed picked, tapping a pot does not plant it silently`, !st.plant, { st, placing });
  ok(`${tag}: no page errors (pot)`, errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

const SIZES = [[375, 667], [390, 844]];
for (const kind of ['web', 'native']) for (const [w, h] of SIZES) {
  const shot = kind === 'native' && w === 390;
  await plowChecks(kind, w, h, shot);
  await changeDoneChecks(kind, w, h);
  await potChecks(kind, w, h);
  await matchChecks(kind, w, h);
}
// 430x932 too (layout only)
await plowChecks('native', 430, 932, false);

await browser.close(); webServer.close(); nativeServer.close();
if (fails.length) { console.error(`\n${fails.length} failed: ${fails.join(', ')}`); process.exit(1); }
console.log('\nAll plow / pot picker tests passed.');
