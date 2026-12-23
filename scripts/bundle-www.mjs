// Copy the game into www/ for Capacitor. GitHub Pages keeps serving the repo root.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const www = join(root, 'www');
rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const name of ['style.css', 'js', 'vendor', 'assets', 'audio']) {
  cpSync(join(root, name), join(www, name), { recursive: true });
}

// Capacitor's native bridge (injected by iOS) has no registerPlugin; @capacitor/core adds it. Without this file every
// plugin lookup (PetalspireStore, AdMob, Preferences, StatusBar, Browser) returns nothing in the app.
// Apple Guideline 5.6: the app must ship no hidden debug/cheat features. js/main.js keeps the automated-test hooks
// (window.__ps: grant coins/wood/jewels, skip time, load saves, force pack/wheel results...) for local web tests, but the
// blocks between the @@native-strip markers are removed from the copy that goes into the app. Missing markers fail the build.
{
  const mainPath = join(www, 'js/main.js');
  const src = readFileSync(mainPath, 'utf8');
  const re = /^\/\/ @@native-strip-start[^\n]*\n[\s\S]*?^\/\/ @@native-strip-end[^\n]*\n/gm;
  const blocks = src.match(re) || [];
  if (blocks.length !== 2) throw new Error('expected 2 @@native-strip blocks in js/main.js, found ' + blocks.length);
  const out = src.replace(re, '');
  if (/@@native-strip/.test(out)) throw new Error('unbalanced @@native-strip markers in js/main.js');
  writeFileSync(mainPath, out);
  execFileSync(process.execPath, ['--check', mainPath]);
}
// The automated-test overrides (force charm rolls, hold customers, force pack loot / swap / decoration / wheel results, hold the
// hero card, mock referrals) are module-private and were only reachable through window.__ps, which is stripped above. Remove them
// and their "test hook" comments from the app copy too, so the bundle has no dormant test code. Each pattern must match exactly once.
{
  const mainPath = join(www, 'js/main.js');
  let out = readFileSync(mainPath, 'utf8');
  const edits = [
    ["let charmRoll = null;   // test hook: force the chance-based charms (true = always, false = never)\n", ''],
    ['(charmRoll ?? Math.random() < v)', '(Math.random() < v)'],
    ["const testHold = { sales: false, front: false };   // test hook: keep parked customers browsing (for screenshots of a full lot)\n", ''],
    ['(testHold.sales && !(testHold.front && custs[0] === c) ? setTimeout(pay, 500) : purchase(c))', 'purchase(c)'],
    ['(testHold.sales ? setTimeout(pay, 500) : opurchase(c))', 'opurchase(c)'],
    ["let forcedLoot = null;   // test hook: the next pack's loot\n", ''],
    ['const loot = forcedLoot || rollPackLoot(); forcedLoot = null;', 'const loot = rollPackLoot();'],
    ['const d8 = forcedDeco || (Math.random() < DECO8_PACK.chance ? pickDeco(Object.keys(DECO8_PACK.w), DECO8_PACK.w) : null); forcedDeco = null;', 'const d8 = Math.random() < DECO8_PACK.chance ? pickDeco(Object.keys(DECO8_PACK.w), DECO8_PACK.w) : null;'],
    ["let swapForced = null;   // test hook: the next swap's card\n", ''],
    ['const id = swapForced || drawFrom(swapPool(isPlantCard(old.id)), rnd); swapForced = null;', 'const id = drawFrom(swapPool(isPlantCard(old.id)), rnd);'],
    ['let heroOpen = null, heroHoldMs = 0;   // heroHoldMs: test hook so slow headless screenshots can catch the peak', 'let heroOpen = null;'],
    ['heroHoldMs || H.hold', 'H.hold'],
    ["var V8_PANELS = null, forcedDeco = null;   // forcedDeco: test hook — the next pack's bonus decoration card", 'var V8_PANELS = null;'],
    ["let forcedWheel = null, wheelPending = null;   // forcedWheel: test hook — the next spin lands on this prize; wheelPending: a card win whose reveal has not opened yet", "let wheelPending = null;   // a card win whose reveal has not opened yet"],
    ["  if (force == null) { force = forcedWheel; forcedWheel = null; }\n", ''],
    ['window.__refMock || REF', 'REF'],
    ['function buyPack(forced) {', 'function buyPack() {'],
    ['  if (forced) forced.forEach((f, k) => f && (ids[k] = f));\n', ''],
    ["again: !forced, loot", 'again: true, loot'],
    ['function spinWheel(force) {', 'function spinWheel() {'],
    ['const i = force != null ? force : wheelPick();', 'const i = wheelPick();'],
    ["   // start-up finished (the bundled app has no test hooks, so tests wait on this instead)", '   // start-up finished'],
  ];
  for (const [from, to] of edits) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`test-override cleanup: expected 1 match, found ${n}: ${from.slice(0, 80)}`);
    out = out.replace(from, () => to);
  }
  writeFileSync(mainPath, out);
  execFileSync(process.execPath, ['--check', mainPath]);
}
// Apple Guideline 5.6 again: the source keeps navigator.webdriver checks so local Playwright runs take test shortcuts (skip the
// First steps guide, the studio splash, timers, the Daily Gift...). A real device never sets navigator.webdriver, but those
// branches still ship and read as behaviour that changes under automation. In the app copy every check becomes the real-device
// value (false), so the bundle always takes the normal player path, and the comments about automated browsers go with them.
{
  const files = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) { if (e.name !== 'vendor') walk(f); } else if (/\.(js|html)$/.test(e.name)) files.push(f); } };
  walk(www);
  // Exact snippets, each must match once. Comment edits run on the original text (before the replacement) so they can name
  // navigator.webdriver (one of the 13 source occurrences sits in a comment removed here); dead-branch edits run after it.
  const commentEdits = [
    [' Skipped for automated runs (navigator.webdriver).', ''],
    [' Automated test\n// browsers skip it too, so older tests still run.', ''],
    ['// Automated test browsers skip the bud stop.\n', ''],
    ['function applyBarrelLv(lot, to, paid) {   // v0.64: runs when the upgrade timer ends (or at once in automated tests)', 'function applyBarrelLv(lot, to, paid) {   // v0.64: runs when the upgrade timer ends'],
    ['function applyBuildingLv(k, to) {   // v0.64: runs when the upgrade timer ends (or at once in automated tests)', 'function applyBuildingLv(k, to) {   // v0.64: runs when the upgrade timer ends'],
    ['// Automated test browsers build instantly, so older tests still run.\n', ''],
    ['// Automated browsers upgrade instantly, like construction.\n', ''],
    [' Automated browsers skip it.', ''],
    ['// Automated test browsers see none of these, so older tests are untouched.\n', ''],
    [' (not in automated tests)', ''],
    ['   // automated test browsers: delivered at once ', ''],
  ];
  const deadEdits = [
    ['function startCons(k) {\n  const sec = CONS.s[k]; if (!sec) return;\n  if (false) return;\n', 'function startCons(k) {\n  const sec = CONS.s[k]; if (!sec) return;\n'],
    ["  if (false) { sp.remove(); return; }\n", ''],
    ['  if (false) return;\n  const st = dailyStatus();', '  const st = dailyStatus();'],
  ];
  const mainPath = join(www, 'js/main.js');
  const edit = (edits, label) => {
    let t = readFileSync(mainPath, 'utf8');
    for (const [from, to] of edits) {
      const n = t.split(from).length - 1;
      if (n !== 1) throw new Error('webdriver cleanup (' + label + '): expected 1 match, found ' + n + ': ' + JSON.stringify(from.slice(0, 80)));
      t = t.replace(from, () => to);
    }
    writeFileSync(mainPath, t);
  };
  edit(commentEdits, 'comments');
  let replaced = 0;
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const n = (src.match(/navigator\.webdriver/g) || []).length;
    if (!n) continue;
    replaced += n;
    writeFileSync(f, src.replace(/navigator\.webdriver/g, 'false'));
  }
  if (replaced !== 12) throw new Error('webdriver cleanup: expected 12 navigator.webdriver checks in www (13 in the source, one in a comment removed above), replaced ' + replaced);
  edit(deadEdits, 'dead branches');
  // Tidy the constants the replacement left behind, so the bundle reads like ordinary player code.
  edit([
    ['try { if (!false) initTracker(', 'try { initTracker('],
    ['S.tut = S.introDone || false ? { done: true } : { step: 0 };', 'S.tut = S.introDone ? { done: true } : { step: 0 };'],
    ['const budGate = () => !false;', 'const budGate = () => true;'],
    ['const upgTimed = () => !false;', 'const upgTimed = () => true;'],
    ['  if (!panel || false) return;', '  if (!panel) return;'],
    ['const monetOn = () => !false;', 'const monetOn = () => true;'],
    ['const truckTimed = () => vanOn() && !false;', 'const truckTimed = () => vanOn();'],
    ['wheelFast = !!false,', 'wheelFast = false,'],
    ['const refApi = () => REF || (false ? null : (REF = createReferral(', 'const refApi = () => REF || (REF = createReferral('],
  ], 'tidy');
  {
    // the referral line lost one closing parenthesis with its removed ternary
    let t = readFileSync(mainPath, 'utf8');
    const line = t.split('\n').find((l) => l.startsWith('const refApi = '));
    if (!line || !line.endsWith("));")) throw new Error('webdriver cleanup: unexpected refApi line: ' + line);
    writeFileSync(mainPath, t.replace(line, () => line.slice(0, -2) + ';'));
  }
  execFileSync(process.execPath, ['--check', join(www, 'js/main.js')]);
}
// Nothing test-only may ship in the app bundle.
{
  const files = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(js|html|css)$/.test(e.name) && !f.includes('/vendor/')) files.push(f); } };
  walk(www);
  const banned = [[/window\.__ps\b/, 'window.__ps debug hooks'], [/Debug hooks/, '"Debug hooks" comment'], [/petalspire\.[A-Za-z]+Test\b/, 'test-only localStorage switch'], [/treeMin|splash=hold|__v8NoLevel/, 'test-only URL/flag switch'], [/@@native-strip/, 'strip marker'], [/test hook/i, '"test hook" comment'], [/\b(charmRoll|testHold|forcedLoot|swapForced|heroHoldMs|forcedDeco|forcedWheel)\b|__refMock/, 'test override variable'], [/\bcheats?\b|\bdebug(ger)?\b/i, 'debug/cheat wording'], [/webdriver/i, 'automation check (webdriver)'], [/PAYMENTS_MODE/, 'unused PAYMENTS_MODE'], [/\bsimulated\b/i, '"simulated" wording']];
  for (const f of files) { const t = readFileSync(f, 'utf8'); for (const [rx, what] of banned) if (rx.test(t)) throw new Error(f.slice(www.length + 1) + ' still contains ' + what); }
}

const coreSrc = join(root, 'node_modules/@capacitor/core/dist/index.js');
if (!existsSync(coreSrc)) throw new Error('@capacitor/core is not installed (npm ci)');
cpSync(coreSrc, join(www, 'vendor/capacitor-core.js'));

// Only prototype-only bits are hidden in the app. The Jewel Shop packs, No More Ads, bundles and the Starter popup are
// real StoreKit products now (js/store.js shows them only once the App Store returns prices), so they must NOT be hidden here.
// #ad-break is only the web placeholder ad overlay (js/ads.js); on iOS ads are shown by AdMob natively, so hiding it hides no real ad.
const nativeCss = `html.native-app #ad-break{display:none!important}`;
for (const sel of ['.jewel-grid', '.noads-card', '.shop-offers', '.starter-modal']) {
  if (nativeCss.includes(sel)) throw new Error(`native CSS must not hide ${sel} (real in-app purchases)`);
}
let html = readFileSync(join(root, 'index.html'), 'utf8');
const boot = `<style>${nativeCss}</style>\n<script>window.__PETALSPIRE_NATIVE__=true;document.documentElement.classList.add('native-app');</script>\n<script type="module" src="js/native-boot.js"></script>`;
if (!html.includes('src="js/main.js"')) throw new Error('index.html no longer loads js/main.js');
html = html.replace('<script type="module" src="js/main.js"></script>', boot);
writeFileSync(join(www, 'index.html'), html);
if (!html.includes('__PETALSPIRE_NATIVE__')) throw new Error('native flag was not injected');
const bootJs = readFileSync(join(www, 'js/native-boot.js'), 'utf8');
if (!/^import '\.\.\/vendor\/capacitor-core\.js';/m.test(bootJs)) throw new Error('js/native-boot.js must import ../vendor/capacitor-core.js first');
if (!readFileSync(join(www, 'vendor/capacitor-core.js'), 'utf8').includes('cap.registerPlugin = registerPlugin')) throw new Error('vendor/capacitor-core.js does not define registerPlugin');
console.log('bundled www/ (with @capacitor/core)');
