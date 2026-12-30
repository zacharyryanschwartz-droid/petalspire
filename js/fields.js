// Petalspire v0.9: the Vegetable Garden and the Farm — two places on the Map after The Orchard.
// Self-contained: field state (S.fields), the 3D scenes, taps, the per-place Market, Bag (with "Ship with the van"),
// the processing stations, the Gardener and Market Manager. Neither place has a selling stand: goods ride the delivery
// van to Home or the Orchard and sell at those stands. Crops are data (CROPS in data.js), so adding one is a data entry.
import * as THREE from 'three';
import { CROPS, CROP_IDS, cropsAt, cropItem, cropSeed, FIELDS, FIELD_IDS, STATIONS, STATION_IDS, GREENHOUSE, SCARECROW, ITEMS, PLANT_TIERS, TIER_ORDER, SPECIES, rollSeeds, WORKER, sellsAt, BARREL_LV, WATER_REGEN_S, WATER_TRUCK, FEATURES, STARTER_FILL } from './data.js';
import { ROAD } from './layout.js';
import { buildScenery, bedMesh, rowMesh, cottageMesh } from './field-scenery.js';

export const FIELD_Z = -3;
// default spots for beds / rows (relative to the place's x), stations and pieces
// v0.9.1: beds sit either side of a dirt path (x = 0). OLD_* are where saves from the first build put them (see migrate()).
const BED_AT = [[-2.6, -0.6], [2.6, -0.6], [-6.4, -0.6], [6.4, -0.6], [-2.6, -4.6], [2.6, -4.6], [-6.4, -4.6], [6.4, -4.6]];
const OLD_BED_AT = [[-1.8, -0.6], [1.8, -0.6], [-5.4, -0.6], [5.4, -0.6], [-1.8, -4.2], [1.8, -4.2], [-5.4, -4.2], [5.4, -4.2]];
// v1.0.4: the Farm field is two columns of 9 rows either side of the centre lane (18 rows), filled front to back. OLD_ROW_AT is the single
// column of 8 that earlier builds used (see migrate()).
const ROW_COL = 5.1, ROW_PITCH = 1.3, ROW_Z0 = 0.1;
const ROW_AT = (() => { const a = []; for (let r = 0; r < 9; r++) for (const c of [-1, 1]) a.push([c * ROW_COL, ROW_Z0 - r * ROW_PITCH]); return a; })();
const OLD_ROW_AT = Array.from({ length: 8 }, (_, r) => [-0.5, 0.6 - r * 1.4]);
const OBJ_AT = {
  veg: { kitchen: [-4.5, 3.1], scarecrow: [4.9, 3.0], greenhouse: [7.8, -8.6] },
  oldveg: { kitchen: [-4.6, 2.5], scarecrow: [4.2, 2.4], greenhouse: [9.6, -2.4] },
  farm: { kettle: [-7.0, 2.6], wheel: [-4.6, 2.6], tractor: [-2.4, 2.7], baler: [2.7, 2.6], mill: [5.0, 2.6], windmill: [7.5, 2.4] },   // the working yard, in front of the rows
  oldfarm: { kettle: [-6.6, 2.6], wheel: [-6.9, -1.4], baler: [5.6, 2.6], mill: [6.6, -1.4], windmill: [7.2, -5.6], tractor: [1.8, 2.8] },
};
const STARTER = new Set(['kitchen', 'windmill', 'baler', 'mill', 'kettle', 'wheel', 'tractor', 'barrel']);   // come with the place: move only   // come with the place: move only
const OBJ_NAME = { kitchen: 'Kitchen', windmill: 'Windmill', baler: 'Hay Baler', mill: 'Press Mill', kettle: 'Popcorn Kettle', wheel: 'Spinning Wheel', tractor: 'Tractor', scarecrow: 'Scarecrow', greenhouse: 'Greenhouse', barrel: 'Rain Barrel' };
const OBJ_R = { kitchen: 1.3, windmill: 1.5, baler: 1.2, mill: 1.2, kettle: 1.1, wheel: 1.0, tractor: 1.2, scarecrow: 0.8, greenhouse: 2.2, barrel: 0.7 };
const BARREL_AT = { veg: [5.6, 3.2], farm: [0.3, 2.7] };
const VAN_AT = { veg: 3.4, farm: 3.6 };
const BED_TILE = 1.08, ROW_STEP = 0.95, ROW_N = 8;
const BOUNDS = { x: 12.5, z0: -12, z1: 3.6 };

export function createFields(ctx) {
  const { S, W } = ctx;
  const now = () => ctx.now();
  const X = (loc) => FIELDS[loc].x;
  const owned = (loc) => !!S.lots?.[loc];
  const here = () => (FIELDS[S.loc] && owned(S.loc) ? S.loc : null);
  const bag = (loc) => ctx.bagOf(loc);

  // ---------- state ----------
  // every Farm row has a stable id (u1, u2 …) that stays with it when rows are moved or demolished
  function rowIds(g) { const used = new Set(g.units.map((u) => u.id).filter(Boolean)); let m = g.unitSeq || 0; for (const u of g.units) if (!u.id) { do { m++; } while (used.has('u' + m)); u.id = 'u' + m; used.add(u.id); } g.unitSeq = m; }
  function blank(loc) {
    const F = FIELDS[loc], objs = {};
    for (const [k, p] of Object.entries(OBJ_AT[loc])) if (STARTER.has(k)) objs[k] = { x: X(loc) + p[0], z: p[1] };
    const at = loc === 'veg' ? BED_AT : ROW_AT;
    const b = { units: at.slice(0, F.start).map(([x, z]) => ({ x: X(loc) + x, z })), spots: {}, objs, slots: {}, harvests: 0, gardener: 0, manager: 0, made: 0 };
    giveBarrel(loc, b);
    if (loc === 'farm') rowIds(b); return b;
  }
  function install() {
    if (!S.fields || typeof S.fields !== 'object') S.fields = {};
    for (const loc of FIELD_IDS) {
      const f = S.fields[loc];
      if (!f && owned(loc)) S.fields[loc] = blank(loc);
      if (S.fields[loc]) { const g = S.fields[loc]; g.spots ||= {}; g.objs ||= {}; g.slots ||= {}; g.units ||= []; g.harvests ||= 0;
        for (const k of Object.keys(g.spots)) if (!g.spots[k] || !CROPS[g.spots[k].sp]) delete g.spots[k];
        for (const [k, p] of Object.entries(OBJ_AT[loc])) if (STARTER.has(k) && !g.objs[k]) g.objs[k] = { x: X(loc) + p[0], z: p[1] };
        migrate(loc, g); giveBarrel(loc, g); }
    }
  }
  // Old saves: the first build had a 'Kitchen Stand' (striped awning + counter) beside the beds. There is no selling stand at either place
  // (the van delivers), so it is now the plain 'Kitchen' cottage: same station, same id, same slots, same position unless it was still at its
  // old spot. Anything a stray stand-like piece held goes to this place's Bag, so nothing is lost. Beds and pieces still at the old default
  // spots move to the new tidy layout (their crops go with them).
  const LEGACY_STAND = /(^|_)(stand|bulk|shed|market)$|^bulk|stand$/;
  function migrate(loc, g) {
    const near = (o, p) => o && Math.abs(o.x - (X(loc) + p[0])) < 0.02 && Math.abs(o.z - p[1]) < 0.02;
    if (loc === 'veg') {
      g.units.forEach((u) => { const i = OLD_BED_AT.findIndex((p) => near(u, p)); if (i >= 0 && !g.units.some((v) => v !== u && near(v, BED_AT[i]))) { u.x = X(loc) + BED_AT[i][0]; u.z = BED_AT[i][1]; } });
      for (const k of ['kitchen', 'scarecrow', 'greenhouse']) { if (near(g.objs[k], OBJ_AT.oldveg[k])) { g.objs[k].x = X(loc) + OBJ_AT.veg[k][0]; g.objs[k].z = OBJ_AT.veg[k][1]; } }
    }
    if (loc === 'farm') {   // old saves: the single column of rows and the old station spots move to the new field layout, crops and all (spots are keyed by row index)
      g.units.forEach((u) => { const i = OLD_ROW_AT.findIndex((p) => near(u, p)); if (i >= 0 && !g.units.some((v) => v !== u && near(v, ROW_AT[i]))) { u.x = X(loc) + ROW_AT[i][0]; u.z = ROW_AT[i][1]; } });
      for (const k of Object.keys(OBJ_AT.oldfarm)) if (near(g.objs[k], OBJ_AT.oldfarm[k])) { g.objs[k].x = X(loc) + OBJ_AT.farm[k][0]; g.objs[k].z = OBJ_AT.farm[k][1]; }
      rowIds(g);
    }
    let moved = 0; const b = bag(loc);
    const take = (o) => { if (!o || typeof o !== 'object') return; for (const key of ['stock', 'items', 'goods', 'shelf', 'inv', 'bag']) { const m = o[key]; if (m && typeof m === 'object') { for (const [id, n] of Object.entries(m)) if (typeof n === 'number' && n > 0) { b[id] = (b[id] || 0) + n; moved += n; } delete o[key]; } } };
    for (const k of Object.keys(g.objs)) if (k !== 'kitchen' && LEGACY_STAND.test(k)) { take(g.objs[k]); delete g.objs[k]; }
    for (const k of ['stand', 'standStock', 'bulk']) if (g[k]) { take(g[k]); if (typeof g[k] === 'object') for (const [id, n] of Object.entries(g[k])) if (typeof n === 'number' && n > 0) { b[id] = (b[id] || 0) + n; moved += n; } delete g[k]; }
    if (moved) g.standMoved = (g.standMoved || 0) + moved;
  }
  const F = (loc) => S.fields[loc];
  const stationsAt = (loc) => STATION_IDS.filter((s) => STATIONS[s].loc === loc);
  const slotsOf = (loc, st) => { const f = F(loc); const a = f.slots[st] ||= []; while (a.length < STATIONS[st].slots) a.push(null); return a; };

  // spots: veg bed = 3×3, farm row = 1×8. key = "unit:k"
  const unitN = (loc) => (loc === 'veg' ? 9 : ROW_N);
  function spotXZ(loc, ui, k) {
    const u = F(loc).units[ui];
    if (loc === 'veg') return [u.x + ((k % 3) - 1) * BED_TILE, u.z + (Math.floor(k / 3) - 1) * BED_TILE];
    return [u.x + (k - (ROW_N - 1) / 2) * ROW_STEP, u.z];
  }
  function allSpots(loc) { const out = []; const f = F(loc); f.units.forEach((u, ui) => { for (let k = 0; k < unitN(loc); k++) { const [x, z] = spotXZ(loc, ui, k); out.push({ key: ui + ':' + k, ui, k, x, z }); } }); return out; }
  // growth: a planted crop waits for its watering (per plant); then it grows growS seconds and is ripe
  const growMs = (loc, sp) => { const c = CROPS[sp], base = (c.species ? SPECIES[sp].growS : c.growS) * 1000; return Math.round(base * (loc === 'veg' && F(loc).objs.greenhouse ? GREENHOUSE.speed : 1)); };
  function stage(p, t = now()) { if (!p) return -1; if (!p.w) return 0; const k = (t - p.w) / p.g; return k >= 1 ? 3 : k >= 0.4 ? 2 : 1; }
  const unlocked = (sp) => !!S.unlocked?.[sp];
  // v1.0.6: a station recipe is known once its crop is unlocked (card found, or a basic crop that came with the place), or the
  // player holds some of that crop or has made / holds its product. Locked ones show as a mystery, so nothing upcoming is spoiled.
  function recipeKnown(loc, sp) {
    if (unlocked(sp) || (bag(loc)[cropItem(sp)] || 0) > 0) return true;
    const it = CROPS[sp].make?.item; if (it && (bag(loc)[it] || 0) > 0) return true;
    const f = F(loc); for (const sl of Object.values(f.slots || {})) if ((sl || []).some((s) => s && s.sp === sp)) return true;
    return !!(it && f.madeItems?.[it]);
  }
  const seedHave = (loc, sp) => bag(loc)[cropSeed(sp)] || 0;

  // ---------- actions ----------
  function plant(loc, key, sp, quiet) {
    const f = F(loc); if (f.spots[key]) return false; const sid = cropSeed(sp);
    if ((bag(loc)[sid] || 0) < 1) { if (!quiet) ctx.toast(`No ${CROPS[sp].name} seeds here · buy them in this Market`); return false; }
    bag(loc)[sid] -= 1; f.spots[key] = { sp, at: now(), w: 0, g: growMs(loc, sp) };
    S.stats.fieldPlanted = (S.stats.fieldPlanted || 0) + 1; return true;
  }
  // v1.0.6: water is per place. Each place's Rain Barrel holds only that place's water. Irrigation spends it (1 water a plant); hand watering and the Gardener stay free, per plant, as before.
  const bLv = (f) => { const v = Math.round(+f.water?.lv); return v >= 1 ? Math.min(v, BARREL_LV.length) : 1; };
  const bCap = (f) => BARREL_LV[bLv(f) - 1].cap + (S.bonus?.can ? 5 : 0);
  const regenMs = () => (S.bonus?.can ? WATER_REGEN_S / 2 : WATER_REGEN_S) * 1000;
  function giveBarrel(loc, f) {
    if (f.barrelGiven) return; f.barrelGiven = true;   // once per save, old saves included
    f.water ||= { w: STARTER_FILL, at: now(), lv: 1 };
    if (!f.objs.barrel) { const spot = freeBarrelSpot(loc, f); f.objs.barrel = { x: spot[0], z: spot[1] }; }
    f.irrig ||= [];
  }
  function freeBarrelSpot(loc, f) {
    const cands = [BARREL_AT[loc], [-BARREL_AT[loc][0], BARREL_AT[loc][1]], [BARREL_AT[loc][0] - 1.2, BARREL_AT[loc][1]], [0, 3.3], [-8.5, -9.5], [8.5, -9.5]];
    for (const [dx, dz] of cands) { const x = X(loc) + dx, z = dz;
      const onUnit = f.units.some((u) => (loc === 'veg' ? Math.abs(u.x - x) < 2.5 && Math.abs(u.z - z) < 2.5 : Math.abs(u.x - x) < ROW_N * ROW_STEP / 2 + 0.9 && Math.abs(u.z - z) < 1.1));
      const onObj = Object.values(f.objs).some((o) => Math.hypot(o.x - x, o.z - z) < 1.8);
      if (!onUnit && !onObj) return [x, z]; }
    return [X(loc) + cands[0][0], cands[0][1]];
  }
  function regen(loc, t = now()) {
    const f = F(loc); if (!f?.water) return; const b = f.water, max = bCap(f);
    if (b.w >= max) { b.at = t; return; }
    const n = Math.floor((t - (b.at || t)) / regenMs()); if (n > 0) { b.w = Math.min(max, b.w + n); b.at += n * regenMs(); if (b.w >= max) b.at = t; }
  }
  const barrelWater = (loc) => { const f = F(loc); if (!f?.water) return 0; regen(loc); return f.water.w; };
  function takeWater(loc) { const f = F(loc); if (!f?.water || !(f.water.w > 0)) return false; const b = f.water; if (b.w >= bCap(f)) b.at = now(); b.w--; return true; }
  function irrigate(loc) {
    const f = F(loc); if (!f?.irrig?.length || !f.water) return 0; let n = 0;
    for (const ui of f.irrig) for (let k = 0; k < unitN(loc); k++) { const key = ui + ':' + k, p = f.spots[key]; if (stage(p) !== 0) continue; if (!takeWater(loc)) return n; water(loc, key, true); n++; }
    return n;
  }
  function buyIrrigation(loc) {
    const f = F(loc); if (!f.objs.barrel) { ctx.toast('This place has no rain barrel'); return false; }
    f.irrig ||= []; const nx = f.units.findIndex((u, ui) => !f.irrig.includes(ui));
    if (nx < 0) { ctx.toast('Every ' + FIELDS[loc].unit + ' here is irrigated'); return false; }
    const price = FEATURES.irrigation.price; if (S.coins < price) { ctx.toast('Irrigation costs ' + price + ' coins'); return false; }
    S.coins -= price; f.irrig.push(nx);
    S.discovered.irrigation = S.unlocked.irrigation = S.owned.irrigation = true; const c = S.cards.irrigation || (S.cards.irrigation = { n: 0, lv: 1 }); c.n += 1;
    irrigate(loc); ctx.toast('Irrigation hooked up to ' + FIELDS[loc].unit + ' ' + (nx + 1)); return true;
  }
  function unhook(loc, ui) { const f = F(loc); const k = (f.irrig || []).indexOf(ui); if (k < 0) return false; f.irrig.splice(k, 1); return true; }
  function upgradeBarrel(loc) {
    const f = F(loc), b = f.water; if (!b) return false; const lv = bLv(f); if (lv >= BARREL_LV.length) return false; const c = BARREL_LV[lv];
    if (S.coins < (c.coins || 0) || S.wood < (c.wood || 0) || S.scrap < (c.scrap || 0)) { ctx.toast('Not enough for a bigger barrel yet'); return false; }
    S.coins -= c.coins || 0; S.wood -= c.wood || 0; S.scrap -= c.scrap || 0; b.lv = lv + 1; ctx.toast('Rain Barrel Lv' + (lv + 1)); return true;
  }
  function fillBarrel(loc) {
    const f = F(loc); if (!f?.water) return false; regen(loc); const b = f.water;
    if (b.w >= bCap(f)) { ctx.toast('The rain barrel is already full'); return false; }
    if (S.coins < WATER_TRUCK.perBarrel) { ctx.toast('The water truck charges ' + WATER_TRUCK.perBarrel + ' coins'); return false; }
    S.coins -= WATER_TRUCK.perBarrel; b.w = bCap(f); b.at = now(); irrigate(loc); ctx.toast('Water truck filled the ' + FIELDS[loc].short + ' rain barrel'); return true;
  }
  function water(loc, key, auto = false) {
    const p = F(loc).spots[key]; if (!p || p.w) return false;
    p.w = now(); p.g = growMs(loc, p.sp); S.stats.watered = (S.stats.watered || 0) + 1; return true;
  }
  function harvest(loc, key) {
    const f = F(loc), p = f.spots[key]; if (stage(p) !== 3) return null; const c = CROPS[p.sp];
    let got, seeds = 0;
    if (c.species) { const d = SPECIES[p.sp]; got = d.seedsFixed + Math.floor(Math.random() * ((d.seedBonus || 0) + 1)); bag(loc)[cropItem(p.sp)] = (bag(loc)[cropItem(p.sp)] || 0) + got; }
    else { const [a, b] = c.yield; got = a + Math.floor(Math.random() * (b - a + 1)); bag(loc)[cropItem(p.sp)] = (bag(loc)[cropItem(p.sp)] || 0) + got;
      seeds = rollSeeds(c.tier); bag(loc)[cropSeed(p.sp)] = (bag(loc)[cropSeed(p.sp)] || 0) + seeds; }
    delete f.spots[key]; f.harvests++; S.stats.harvests = (S.stats.harvests || 0) + 1; S.stats.fieldHarvests = (S.stats.fieldHarvests || 0) + 1;
    return { sp: p.sp, got, seeds };
  }
  function startMake(loc, st, sp) {
    const c = CROPS[sp], m = c?.make; if (!m || m.st !== st) return false; const sl = slotsOf(loc, st), i = sl.indexOf(null);
    if (i < 0) { ctx.toast('Every slot is busy · collect or wait'); return false; }
    const inId = cropItem(sp); if ((bag(loc)[inId] || 0) < m.n) { ctx.toast(`Needs ${m.n} ${ITEMS[inId].name}`); return false; }
    bag(loc)[inId] -= m.n; sl[i] = { sp, at: now(), ms: m.s * 1000 }; return true;
  }
  function collect(loc, st, i) {
    const sl = slotsOf(loc, st), s = sl[i]; if (!s || now() - s.at < s.ms) return null;
    const item = CROPS[s.sp].make.item; bag(loc)[item] = (bag(loc)[item] || 0) + 1; (F(loc).madeItems ||= {})[item] = 1; sl[i] = null; F(loc).made++; S.stats.fieldMade = (S.stats.fieldMade || 0) + 1; return item;
  }
  function collectAll(loc, st) { let n = 0; slotsOf(loc, st).forEach((_, i) => { if (collect(loc, st, i)) n++; }); return n; }
  function buySeeds(loc, sp, n) {
    const c = CROPS[sp]; const price = (c.species ? SPECIES[sp].seedPrice : c.seedPrice) * n;
    if (!unlocked(sp)) { ctx.toast('Find this card in a Card Pack first'); return false; }
    if (S.coins < price) { ctx.toast(`You need ${price - S.coins} more coins`); return false; }
    S.coins -= price; bag(loc)[cropSeed(sp)] = (bag(loc)[cropSeed(sp)] || 0) + n; return true;
  }
  const unitPrice = (loc) => FIELDS[loc].unitPrice(F(loc).units.length);
  function buyUnit(loc) {
    const f = F(loc), Fd = FIELDS[loc]; if (f.units.length >= Fd.max) return false; const pr = unitPrice(loc);
    if (!ctx.canPay(pr)) { ctx.toast(`You need ${ctx.missingText(pr)}`); return false; }
    S.coins -= pr.coins; S.wood -= pr.wood || 0; const at = (loc === 'veg' ? BED_AT : ROW_AT).find(([x, z]) => !f.units.some((u) => Math.abs(u.x - (X(loc) + x)) < 0.5 && Math.abs(u.z - z) < 0.5)) || [0, -8];
    f.units.push({ x: X(loc) + at[0], z: at[1] }); if (loc === 'farm') rowIds(f); return true;
  }
  function buyPiece(loc, k) {
    const f = F(loc); if (f.objs[k]) return false; const pr = k === 'greenhouse' ? GREENHOUSE : SCARECROW;
    if (!ctx.canPay(pr)) { ctx.toast(`You need ${ctx.missingText({ coins: pr.coins, wood: pr.wood || 0 })}`); return false; }
    S.coins -= pr.coins; S.wood -= pr.wood || 0; const p = OBJ_AT[loc][k]; f.objs[k] = { x: X(loc) + p[0], z: p[1] };
    if (k === 'greenhouse') for (const s of Object.values(f.spots)) if (!s.w) s.g = growMs(loc, s.sp);
    return true;
  }
  // demolish / put away: never a starter piece. The greenhouse refunds half its coins; a scarecrow goes back to the Bag
  function remove(loc, k) {
    const f = F(loc); if (STARTER.has(k) || !f.objs[k]) return false;
    delete f.objs[k];
    if (k === 'greenhouse') S.coins += Math.round(GREENHOUSE.coins / 2);
    if (k === 'scarecrow') f.scarecrowInv = (f.scarecrowInv || 0) + 1;
    return true;
  }
  function placeScarecrow(loc) { const f = F(loc); if (!(f.scarecrowInv > 0) || f.objs.scarecrow) return false; f.scarecrowInv--; const p = OBJ_AT[loc].scarecrow; f.objs.scarecrow = { x: X(loc) + p[0], z: p[1] }; return true; }
  // an extra bed/row (not one of the starters) can be demolished once it is empty: half its price back
  function removeUnit(loc, ui) {
    const f = F(loc); if (ui < FIELDS[loc].start || ui >= f.units.length) return false;
    if (Object.keys(f.spots).some((k) => +k.split(':')[0] === ui)) { ctx.toast(`Harvest this ${FIELDS[loc].unit} first`); return false; }
    hold.clear(); linger.clear(); f.units.splice(ui, 1); if (f.irrig) f.irrig = f.irrig.filter((u) => u !== ui).map((u) => (u > ui ? u - 1 : u)); const nu = {}; for (const [k, v] of Object.entries(f.spots)) { const [u, j] = k.split(':').map(Number); nu[(u > ui ? u - 1 : u) + ':' + j] = v; } f.spots = nu;
    S.coins += Math.round(FIELDS[loc].unitPrice(f.units.length).coins / 2); return true;
  }
  const clampXZ = (loc, x, z) => [Math.max(X(loc) - BOUNDS.x, Math.min(X(loc) + BOUNDS.x, x)), Math.max(BOUNDS.z0, Math.min(BOUNDS.z1, z))];
  function moveTo(loc, what, x, z) {
    const f = F(loc); [x, z] = clampXZ(loc, x, z);
    if (what.unit != null) { const u = f.units[what.unit]; if (!u) return false; u.x = x; u.z = z; }
    else { const o = f.objs[what.obj]; if (!o) return false; o.x = x; o.z = z; }
    return true;
  }
  // workers (one hour each, like Home and the Orchard): the Gardener waters, harvests and replants; the Market Manager
  // runs every station here (starts batches from the Bag and collects them). Paid with coins, no hidden extras.
  const hired = (loc, who) => (F(loc)?.[who] || 0) > now();
  function hire(loc, who) {
    if (hired(loc, who)) return false; if (S.coins < WORKER.hire) { ctx.toast(`You need ${WORKER.hire - S.coins} more coins`); return false; }
    S.coins -= WORKER.hire; F(loc)[who] = now() + (ctx.shiftH ? ctx.shiftH() : WORKER.shiftH) * 3600e3; return true;   // Gardener's Pocket Watch lengthens field hires too, like Home and the Orchard
  }
  function workStep(loc) {
    const f = F(loc); let did = 0;
    if (hired(loc, 'gardener')) {
      for (const [k, p] of Object.entries(f.spots)) { const s = stage(p); if (s === 0) { water(loc, k, true); did++; } else if (s === 3) { const sp = p.sp, r = harvest(loc, k); if (r) { did++; if (seedHave(loc, sp) > 0) plant(loc, k, sp, true); } } }
    }
    if (hired(loc, 'manager')) for (const st of stationsAt(loc)) {
      did += collectAll(loc, st);
      for (const sp of CROP_IDS.filter((c) => CROPS[c].make?.st === st).sort((a, b) => (bag(loc)[cropItem(b)] || 0) - (bag(loc)[cropItem(a)] || 0))) {
        while (slotsOf(loc, st).includes(null) && (bag(loc)[cropItem(sp)] || 0) >= CROPS[sp].make.n) { startMake(loc, st, sp); did++; }
      }
    }
    return did;
  }

  // ---------- 3D ----------
  const mats = new Map();
  const mat = (c, o = {}) => { const k = c + JSON.stringify(o); if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true, ...o })); return mats.get(k); };
  const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; };
  const box = (w, h, d, c, x, y, z, o) => mesh(new THREE.BoxGeometry(w, h, d), mat(c, o), x, y, z);
  const cyl = (r0, r1, h, c, x, y, z, seg = 8, o) => mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat(c, o), x, y, z);
  const ball = (r, c, x, y, z, o) => mesh(new THREE.IcosahedronGeometry(r, 0), mat(c, o), x, y, z);
  const roots = {}, dyn = {};
  let rs = 7; const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
  function terrain(loc) {
    const g = new THREE.Group(), x0 = X(loc);
    const pg = new THREE.PlaneGeometry(150, 150, 60, 60); pg.rotateX(-Math.PI / 2);
    const pos = pg.attributes.position, col = new Float32Array(pos.count * 3), a = new THREE.Color(loc === 'farm' ? '#A2C98E' : '#94C48F'), b = new THREE.Color(loc === 'farm' ? '#C2D79B' : '#AED69E'), t = new THREE.Color();
    for (let i = 0; i < pos.count; i++) { const px = pos.getX(i), pz = pos.getZ(i), n = 0.5 + 0.25 * Math.sin(px * 0.21 + pz * 0.13) + 0.25 * Math.sin(px * 0.07 - pz * 0.19);
      const out = Math.max(0, Math.hypot(px, pz + 4) - 26); pos.setY(i, Math.min(5, out * out * 0.006) - 0.02); t.copy(a).lerp(b, n); col.set([t.r, t.g, t.b], i * 3); }
    pg.setAttribute('color', new THREE.BufferAttribute(col, 3)); pg.computeVertexNormals();
    const gm = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })); gm.position.set(x0, 0, FIELD_Z); gm.receiveShadow = true; gm.userData.kind = 'ground'; g.add(gm);
    const rw = ROAD.z1 - ROAD.z0, rz = (ROAD.z0 + ROAD.z1) / 2;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(140, rw), mat('#C9B9A0', { flatShading: false })); road.rotation.x = -Math.PI / 2; road.position.set(x0, 0.02, rz); g.add(road);
    for (let i = 0; i < 40; i++) { const d = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.12), mat('#F5E6B8')); d.rotation.x = -Math.PI / 2; d.position.set(x0 - 40 + i * 2, 0.03, rz); g.add(d); }
    // fence along the road and a gravel lane
    for (let i = 0; i < 15; i++) { const px = x0 - 14 + i * 2; g.add(box(0.12, 0.8, 0.12, loc === 'veg' ? '#FFF9F0' : '#8E6A4E', px, 0.4, ROAD.z0 - 0.5)); if (i < 14) for (const y of [0.35, 0.62]) g.add(box(2, 0.07, 0.06, loc === 'veg' ? '#FFF9F0' : '#A47A55', px + 1, y, ROAD.z0 - 0.5)); }
    g.add(buildScenery(loc, x0, ROAD.z0));   // trees, wooden fence, dirt paths, flowers, props, barn / shed (js/field-scenery.js)
    return g;
  }
  // field units: a raised bed (Vegetable Garden) or a long ploughed row (Farm)
  function unitMesh(loc) { return loc === 'veg' ? bedMesh() : rowMesh(ROW_N * ROW_STEP); }
  function label(text, y) { try { const s = W.textSprite(text, { h: 0.34 }); s.position.y = y; return s; } catch (_) { return new THREE.Group(); } }
  function objMesh(k) {
    const g = new THREE.Group();
    if (k === 'kitchen') g.add(cottageMesh());
    if (k === 'windmill') { g.add(cyl(0.7, 1.1, 3.6, '#FFF9F0', 0, 1.8, 0, 8)); g.add(mesh(new THREE.ConeGeometry(0.95, 0.9, 8), mat('#3D5A40'), 0, 4.05, 0)); g.add(box(0.5, 0.9, 0.05, '#8E6A4E', 0, 0.45, 1.0));
      const hub = new THREE.Group(); hub.position.set(0, 3.5, 0.9); for (let i = 0; i < 4; i++) { const s = box(0.34, 1.7, 0.04, '#F5D07A', 0, 0.95, 0); const a = new THREE.Group(); a.rotation.z = i * Math.PI / 2; a.add(s); hub.add(a); } hub.add(ball(0.14, '#8E6A4E', 0, 0, 0)); hub.userData.spin = 1.2; g.add(hub); }
    if (k === 'baler') { g.add(box(1.6, 0.8, 0.9, '#F5D07A', 0, 0.55, 0)); for (const x of [-0.6, 0.6]) for (const z of [-0.45, 0.45]) { const w = cyl(0.22, 0.22, 0.1, '#3D5A40', x, 0.22, z, 10); w.rotation.x = Math.PI / 2; g.add(w); }
      g.add(box(0.9, 0.55, 0.6, '#E3C878', 1.3, 0.28, 0)); g.add(box(0.06, 0.56, 0.62, '#B5651D', 1.1, 0.28, 0)); g.add(box(0.06, 0.56, 0.62, '#B5651D', 1.5, 0.28, 0)); }
    if (k === 'mill') { g.add(box(1.6, 0.5, 1.2, '#A97C50', 0, 0.25, 0)); g.add(cyl(0.55, 0.55, 0.3, '#E9DFCF', 0, 0.65, 0, 14)); g.add(cyl(0.45, 0.45, 0.26, '#D8CFC0', 0, 0.93, 0, 14));
      for (const x of [-0.75, 0.75]) g.add(box(0.12, 1.4, 0.12, '#8E6A4E', x, 1.0, 0)); g.add(box(1.7, 0.12, 0.14, '#8E6A4E', 0, 1.7, 0)); g.add(cyl(0.16, 0.14, 0.34, '#F5D07A', 0.55, 0.67, 0.45, 8)); }
    if (k === 'kettle') { g.add(box(1.3, 0.7, 0.8, '#B7D4B5', 0, 0.5, 0)); for (const x of [-0.5, 0.5]) { const w = cyl(0.22, 0.22, 0.08, '#8E6A4E', x, 0.22, 0.44, 10); w.rotation.x = Math.PI / 2; g.add(w); }
      g.add(cyl(0.38, 0.3, 0.42, '#C8E0E8', 0, 1.06, 0, 12)); for (let i = 0; i < 5; i++) g.add(ball(0.08, '#FFF6D8', -0.2 + i * 0.1, 1.32, (i % 2) * 0.1 - 0.05)); for (const x of [-0.6, 0.6]) g.add(cyl(0.04, 0.04, 1.3, '#FFF9F0', x, 1.3, 0, 6));
      for (let i = 0; i < 4; i++) g.add(box(0.33, 0.05, 1.0, i % 2 ? '#FFF9F0' : '#F7C5C5', -0.5 + i * 0.33, 1.95, 0)); }
    if (k === 'wheel') { g.add(box(1.2, 0.12, 0.5, '#A97C50', 0, 0.3, 0)); for (const x of [-0.45, 0.45]) g.add(box(0.1, 0.6, 0.1, '#8E6A4E', x, 0.15, 0)); g.add(box(0.08, 0.9, 0.08, '#8E6A4E', 0.2, 0.75, 0));
      const wh = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 16), mat('#8E6A4E')); wh.position.set(0.2, 1.1, 0.1); wh.userData.spin = 0.8; g.add(wh); for (let i = 0; i < 4; i++) { const sp = box(0.03, 0.82, 0.03, '#A97C50', 0, 0, 0); sp.rotation.z = i * Math.PI / 4; wh.add(sp); }
      g.add(ball(0.18, '#FFFFFF', -0.35, 0.55, 0)); g.add(box(1.5, 0.08, 1.0, '#B7D4B5', 0, 1.9, 0)); for (const x of [-0.7, 0.7]) g.add(box(0.08, 1.9, 0.08, '#8E6A4E', x, 0.95, -0.4)); }
    if (k === 'tractor') { g.add(box(1.2, 0.55, 0.8, '#F5D07A', 0.15, 0.62, 0)); g.add(box(0.6, 0.6, 0.75, '#F5D07A', -0.4, 1.1, 0)); g.add(box(0.62, 0.06, 0.8, '#3D5A40', -0.4, 1.44, 0)); g.add(cyl(0.05, 0.05, 0.5, '#3D5A40', 0.5, 1.1, 0.2, 6));
      for (const z of [-0.45, 0.45]) { const r = cyl(0.42, 0.42, 0.22, '#3D5A40', -0.4, 0.42, z, 12); r.rotation.x = Math.PI / 2; g.add(r); const f = cyl(0.24, 0.24, 0.16, '#3D5A40', 0.6, 0.24, z, 10); f.rotation.x = Math.PI / 2; g.add(f); }
      // rear implement: three plow shares and a planter hopper with seed tubes (it ploughs, plants and harvests the Farm rows)
      g.add(box(0.08, 0.08, 0.95, '#8E6A4E', -0.95, 0.55, 0)); g.add(box(0.7, 0.06, 0.06, '#8E6A4E', -1.2, 0.5, 0.3)); g.add(box(0.7, 0.06, 0.06, '#8E6A4E', -1.2, 0.5, -0.3));
      for (const z of [-0.3, 0, 0.3]) { const sh = mesh(new THREE.ConeGeometry(0.1, 0.4, 4), mat('#B9B2A6'), -1.45, 0.2, z); sh.rotation.z = Math.PI / 2; g.add(sh); }
      g.add(box(0.5, 0.3, 0.84, '#B7D4B5', -1.9, 0.78, 0)); g.add(box(0.54, 0.05, 0.88, '#3D5A40', -1.9, 0.95, 0));
      for (const z of [-0.3, 0, 0.3]) g.add(cyl(0.025, 0.025, 0.5, '#8E6A4E', -1.9, 0.42, z, 6)); }
    if (k === 'barrel') { g.add(cyl(0.42, 0.5, 0.95, '#A97C50', 0, 0.475, 0, 12)); for (const y of [0.2, 0.76]) g.add(cyl(0.5, 0.5, 0.07, '#5E5046', 0, y, 0, 12));
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.03, 12), mat('#7FB6CC', { flatShading: false })); w.position.y = 0.94; w.userData.water = 1; g.add(w); }
    if (k === 'scarecrow') { g.add(cyl(0.05, 0.05, 1.7, '#8E6A4E', 0, 0.85, 0, 6)); g.add(box(1.2, 0.06, 0.06, '#8E6A4E', 0, 1.25, 0)); g.add(box(0.6, 0.6, 0.3, '#F7C5C5', 0, 1.1, 0)); g.add(ball(0.22, '#E3C878', 0, 1.6, 0));
      g.add(mesh(new THREE.ConeGeometry(0.3, 0.3, 8), mat('#A97C50'), 0, 1.86, 0)); g.add(cyl(0.36, 0.36, 0.03, '#A97C50', 0, 1.73, 0, 10)); for (const x of [-0.62, 0.62]) g.add(ball(0.08, '#E3C878', x, 1.22, 0)); }
    if (k === 'greenhouse') { const gl = { transparent: true, opacity: 0.38, flatShading: false }; g.add(box(3.6, 1.6, 2.6, '#C8E0E8', 0, 0.8, 0, gl));
      const r1 = box(3.7, 0.05, 1.6, '#C8E0E8', 0, 1.9, -0.62, gl); r1.rotation.x = 0.5; g.add(r1); const r2 = box(3.7, 0.05, 1.6, '#C8E0E8', 0, 1.9, 0.62, gl); r2.rotation.x = -0.5; g.add(r2);
      for (const x of [-1.8, -0.6, 0.6, 1.8]) for (const z of [-1.3, 1.3]) g.add(box(0.06, 1.6, 0.06, '#FFF9F0', x, 0.8, z)); g.add(box(3.7, 0.06, 0.06, '#FFF9F0', 0, 2.25, 0));
      for (let i = 0; i < 6; i++) g.add(ball(0.22, '#8FBF7A', -1.2 + (i % 3) * 1.2, 0.3, i < 3 ? -0.6 : 0.6)); }
    return g;
  }
  // v1.0.6: the delivery van, parked on the road by the gate (there is no stand here: the van takes goods to Home or the Orchard)
  function vanMesh() {
    const g = new THREE.Group();
    g.add(box(1.7, 1.0, 1.06, '#FFF3E2', -0.35, 0.92, 0), box(1.72, 0.12, 1.08, '#B7D4B5', -0.35, 0.72, 0), box(0.8, 0.78, 1.04, '#F7C5C5', 0.86, 0.78, 0));
    g.add(box(0.06, 0.34, 0.84, '#CFE6EE', 1.24, 0.95, 0));
    for (const z of [0.55, -0.55]) g.add(box(0.9, 0.3, 0.02, '#F5D07A', -0.35, 1.1, z));
    for (const z of [0.3, -0.3]) g.add(box(0.04, 0.14, 0.16, '#FFF6D8', 1.27, 0.62, z));
    for (const x of [-0.85, 0.8]) for (const z of [0.5, -0.5]) { const w = cyl(0.25, 0.25, 0.16, '#3D5A40', x, 0.25, z, 12); w.rotation.x = Math.PI / 2; g.add(w); }
    g.userData.van = true; return g;
  }
  const vans = {};
  const vanXZ = (loc) => [X(loc) + VAN_AT[loc], (ROAD.near + ROAD.far) / 2];
  // crop models: shape × stage (0 planted · 1 sprout · 2 growing · 3 ripe)
  function cropMesh(sp, st) {
    const c = CROPS[sp], g = new THREE.Group(), L = c.color, Fc = c.fruitC, glow = c.glow || 0, fo = glow ? { emissive: Fc, emissiveIntensity: 0.18 * glow } : {};
    if (st === 0) { g.add(ball(0.14, '#6B4A33', 0, 0.05, 0)); for (const a of [0.4, 2.5, 4.6]) { const l = ball(0.07, '#8FC27E', Math.cos(a) * 0.08, 0.14, Math.sin(a) * 0.08); l.scale.set(1, 0.45, 0.7); l.rotation.y = -a; g.add(l); } return g; }
    if (st === 1) { for (const a of [0, Math.PI]) { const l = ball(0.1, '#9CC49A', Math.cos(a) * 0.08, 0.14, Math.sin(a) * 0.08); l.scale.set(1, 0.4, 0.6); g.add(l); } g.add(cyl(0.015, 0.015, 0.14, '#5E825F', 0, 0.07, 0, 4)); return g; }
    const ripe = st === 3, s = ripe ? 1 : 0.65, big = c.big || 1;
    switch (c.shape) {
      case 'leafy': for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, l = ball(0.17, i % 2 && Fc !== L ? Fc : L, Math.cos(a) * 0.13, 0.14, Math.sin(a) * 0.13); l.scale.set(1, 0.7, 0.8); g.add(l); } g.add(ball(0.14, L, 0, 0.22, 0)); break;
      case 'root': for (let i = 0; i < 4; i++) { const l = mesh(new THREE.ConeGeometry(0.05, 0.42, 5), mat('#7FB069'), Math.cos(i * 1.6) * 0.07, 0.24, Math.sin(i * 1.6) * 0.07); l.rotation.z = Math.cos(i * 1.6) * 0.3; g.add(l); } if (ripe) g.add(ball(0.12, Fc, 0, 0.05, 0)); break;
      case 'vine': g.add(cyl(0.015, 0.015, 0.9, '#A47A55', 0, 0.45, 0, 4)); for (let i = 0; i < 4; i++) g.add(ball(0.13, L, Math.cos(i * 2) * 0.12, 0.2 + i * 0.17, Math.sin(i * 2) * 0.12)); if (ripe) for (let i = 0; i < 4; i++) g.add(ball(0.07, Fc, Math.cos(i * 2 + 1) * 0.15, 0.28 + i * 0.15, Math.sin(i * 2 + 1) * 0.15, fo)); break;
      case 'ground': for (let i = 0; i < 4; i++) { const l = ball(0.2, L, Math.cos(i * 1.57) * 0.22, 0.1, Math.sin(i * 1.57) * 0.22); l.scale.set(1, 0.35, 1); g.add(l); } if (ripe) { const p = ball(0.2 * big, Fc, 0.05, 0.18 * big, 0.08, fo); p.scale.set(1.2, 0.85, 1.2); g.add(p); } break;
      case 'bush': g.add(ball(0.26, L, 0, 0.3, 0)); g.add(ball(0.18, L, 0.12, 0.22, 0.1)); if (ripe) for (let i = 0; i < 6; i++) g.add(ball(0.05, Fc, Math.cos(i) * 0.24, 0.24 + (i % 3) * 0.08, Math.sin(i) * 0.24, fo)); break;
      case 'herb': for (let i = 0; i < 7; i++) { const l = ball(0.1, Fc === L ? L : L, Math.cos(i * 2.3) * 0.12, 0.12 + i * 0.05, Math.sin(i * 2.3) * 0.12); l.scale.set(1, 0.5, 0.8); g.add(l); } break;
      case 'berry': for (let i = 0; i < 5; i++) { const l = ball(0.13, L, Math.cos(i * 1.26) * 0.14, 0.09, Math.sin(i * 1.26) * 0.14); l.scale.set(1, 0.45, 1); g.add(l); } if (ripe) for (let i = 0; i < 4; i++) { const b = mesh(new THREE.ConeGeometry(0.06, 0.1, 6), mat(Fc, fo), Math.cos(i * 1.6 + 0.5) * 0.2, 0.06, Math.sin(i * 1.6 + 0.5) * 0.2); b.rotation.x = Math.PI; g.add(b); } break;
      case 'melon': for (let i = 0; i < 4; i++) { const l = ball(0.18, L, Math.cos(i * 1.57 + 0.6) * 0.22, 0.08, Math.sin(i * 1.57 + 0.6) * 0.22); l.scale.set(1, 0.35, 1); g.add(l); } if (ripe) { const m = ball(0.22, Fc, 0, 0.16, 0, fo); m.scale.set(1.35, 0.85, 1); g.add(m); } break;
      case 'grain': for (let i = 0; i < 6; i++) { const a = i * 1.05, x = Math.cos(a) * 0.09, z = Math.sin(a) * 0.09; g.add(cyl(0.012, 0.012, 0.6, ripe ? '#C9B262' : '#8FB069', x, 0.3, z, 4)); g.add(ball(0.045, ripe ? Fc : '#A9C77A', x, 0.64, z, ripe ? fo : {})); } break;
      case 'corn': g.add(cyl(0.03, 0.04, 1.2, '#7FB069', 0, 0.6, 0, 5)); for (let i = 0; i < 3; i++) { const l = box(0.06, 0.02, 0.5, '#8FBF6A', 0, 0.4 + i * 0.25, 0); l.rotation.y = i * 2.1; l.rotation.x = 0.5; g.add(l); } if (ripe) { const cb = cyl(0.06, 0.05, 0.26, Fc, 0.08, 0.7, 0, 6, fo); cb.rotation.z = -0.3; g.add(cb); } break;
      case 'cotton': g.add(cyl(0.02, 0.02, 0.6, '#8A6545', 0, 0.3, 0, 4)); for (let i = 0; i < 4; i++) g.add(ball(ripe ? 0.09 : 0.05, ripe ? Fc : '#9CC49A', Math.cos(i * 1.6) * 0.12, 0.42 + (i % 2) * 0.12, Math.sin(i * 1.6) * 0.12, ripe ? fo : {})); break;
      case 'sunflower': { g.add(cyl(0.03, 0.04, 1.3, '#6E9A4A', 0, 0.65, 0, 5)); const hd = new THREE.Group(); hd.position.set(0, 1.3, 0.04); hd.rotation.x = 0.4; for (let i = 0; i < 10; i++) { const p = box(0.07, 0.02, 0.16, Fc, Math.cos(i * 0.628) * 0.17, 0, Math.sin(i * 0.628) * 0.17); p.rotation.y = -i * 0.628; hd.add(p); } hd.add(cyl(0.12, 0.12, 0.05, '#8A5A2E', 0, 0.01, 0, 10)); if (ripe) g.add(hd); break; }
      default: g.add(ball(0.2, L, 0, 0.2, 0));
    }
    g.scale.setScalar(s); return g;
  }
  function buildScenes() {
    for (const loc of FIELD_IDS) { const r = roots[loc] = new THREE.Group(); r.add(terrain(loc)); W.scene.add(r);
      const v = vanMesh(), [vx, vz] = vanXZ(loc); v.position.set(vx, 0, vz); v.rotation.y = Math.PI; r.add(v); vans[loc] = v; dyn[loc] = { group: new THREE.Group(), crops: new Map(), sig: '', spin: [] }; r.add(dyn[loc].group); }
    const fog = W.scene.fog, fog0 = fog ? { near: fog.near, far: fog.far } : null;
    W.frameHooks.push((dt) => { const loc = here(); if (fog0) { fog.near = loc ? 80 : fog0.near; fog.far = loc ? 230 : fog0.far; }   // the heavy beige haze is off here so the garden reads clearly
      if (loc) for (const o of dyn[loc].spin) o.rotation.z += o.userData.spin * dt;
      driveStep(dt); toolStep(dt); });   // windmill sails, spinning wheel
  }
  const dropM = () => mat('#A8D2E0', { emissive: '#A8D2E0', emissiveIntensity: 0.25 });
  // rebuild the place's units/pieces when they change; crops refresh by stage
  function ghostPlots(f) {   // Farm: every row spot not yet bought shows as a staked-out plot (tap it to open the Market)
    const out = [], len = ROW_N * ROW_STEP;
    for (const [x, z] of ROW_AT) { const gx = X('farm') + x; if (f.units.some((u) => Math.abs(u.x - gx) < 0.5 && Math.abs(u.z - z) < 0.5)) continue;
      const g = new THREE.Group(); g.position.set(gx, 0, z); g.userData.ghost = true;
      g.add(box(len + 0.1, 0.03, 0.95, '#B99A6E', 0, 0.035, 0, { transparent: true, opacity: 0.42, depthWrite: false }));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.07, 0.3, 0.07, '#A97C50', sx * (len / 2 + 0.05), 0.15, sz * 0.5));
      out.push(g); }
    return out;
  }
  const ghostAt = (loc, x, z) => { if (loc !== 'farm') return false; const f = F(loc), len = ROW_N * ROW_STEP / 2 + 0.3; return ROW_AT.some(([ax, az]) => { const gx = X(loc) + ax; return Math.abs(gx - x) < len && Math.abs(az - z) < 0.55 && !f.units.some((u) => Math.abs(u.x - gx) < 0.5 && Math.abs(u.z - az) < 0.5); }); };
  function sync(loc) {
    const d = dyn[loc]; if (!d) return; const f = F(loc); roots[loc].visible = true;
    if (!f) { d.group.clear(); d.sig = ''; return; }
    const sig = JSON.stringify([f.units, f.objs, f.irrig]);
    if (sig !== d.sig) { d.sig = sig; d.group.clear(); d.crops.clear(); d.targets = null; d.tkey = '';
      f.units.forEach((u) => { const m = unitMesh(loc); m.position.set(u.x, 0, u.z); d.group.add(m); });
      if (loc === 'farm') for (const gp of ghostPlots(f)) d.group.add(gp);
      for (const [k, o] of Object.entries(f.objs)) { const m = objMesh(k); m.position.set(o.x, 0, o.z); m.userData.obj = k; d.group.add(m); }
      // drip lines from this place's barrel to each irrigated bed / row, with a small blue drip marker on the unit
      if (f.objs.barrel) for (const ui of f.irrig || []) { const u = f.units[ui]; if (!u) continue; const a = f.objs.barrel;
        const len = Math.hypot(u.x - a.x, u.z - a.z); const line = box(len, 0.05, 0.12, '#6FB2D6', (a.x + u.x) / 2, 0.07, (a.z + u.z) / 2); line.rotation.y = -Math.atan2(u.z - a.z, u.x - a.x); line.userData.irrigLine = ui; d.group.add(line);
        const mk = ball(0.13, '#7FB6CC', u.x + (loc === 'veg' ? 1.55 : 0), 0.42, u.z + (loc === 'veg' ? 1.55 : 0.42)); mk.userData.irrigMark = ui; d.group.add(mk); }
      d.spin = []; d.group.traverse((o) => { if (o.userData.spin) d.spin.push(o); }); }
    const t = now(), T = performance.now(); const live = new Set();
    for (const s of allSpots(loc)) { let p = f.spots[s.key], st, spn;
      if (p) { const h = hold.get(s.key); if (h) { if (h > T) continue; hold.delete(s.key); } st = stage(p, t); spn = p.sp; }
      else { const L = linger.get(s.key); if (!L) continue; if (L.until <= T) { linger.delete(s.key); continue; } st = 3; spn = L.sp; }   // the tractor has not reached this ripe crop yet
      live.add(s.key); const key2 = spn + st + (st === 0 ? 'd' : '');
      let e = d.crops.get(s.key); if (e && e.k === key2 && e.x === s.x && e.z === s.z) continue; if (e) d.group.remove(e.g);
      const g = new THREE.Group(); g.add(cropMesh(spn, st)); g.position.set(s.x, loc === 'veg' ? 0.37 : 0.3, s.z); g.scale.setScalar(loc === 'veg' ? 1.25 : 1.15);
      if (st === 0) { const dr = ball(0.07, '#A8D2E0', 0, 0.55, 0); dr.material = dropM(); g.add(dr); }   // needs water: tap it
      if (st === 3) g.add(ball(0.05, '#F5D07A', 0.1, CROPS[spn].shape === 'sunflower' || CROPS[spn].shape === 'corn' ? 1.6 : 0.8, 0, { emissive: '#F5D07A', emissiveIntensity: 0.6 }));
      d.group.add(g); d.crops.set(s.key, { g, k: key2, x: s.x, z: s.z }); }
    for (const [k, e] of d.crops) if (!live.has(k)) { d.group.remove(e.g); d.crops.delete(k); }
    syncTargets(loc, d, f);
  }

  // ---------- the Farm tractor ----------
  // It replaces the hand Plow and Sickle on the Farm: one pass ploughs and plants a row (or the whole field), another cuts every ripe crop.
  // All the game data changes the moment the job starts (so a save mid-drive is always whole); the drive is the show: crops appear behind
  // the planter and ripe ones vanish just ahead of the nose. Watering stays per plant, by hand or by the Gardener.
  const hold = new Map(), linger = new Map();   // spot key -> performance.now() when a new crop may show / { sp, until } for a ripe crop about to be cut
  let tool = null, anim = null;                 // tool: { kind: 'plant', sp } | { kind: 'harvest' } while the tractor waits for a row tap
  const SPD = 5.5, FREE = 11, CAP_S = 12;
  const rowEmpty = (loc, ui) => { let n = 0; for (let k = 0; k < ROW_N; k++) if (!F(loc).spots[ui + ':' + k]) n++; return n; };
  const rowRipe = (loc, ui) => { let n = 0; for (let k = 0; k < ROW_N; k++) if (stage(F(loc).spots[ui + ':' + k]) === 3) n++; return n; };
  const fieldRows = (loc) => F(loc).units.map((u, i) => i).sort((a, b) => { const A = F(loc).units[a], B = F(loc).units[b]; return (B.z - A.z) || (A.x - B.x); });   // front to back, left then right
  const sumTxt = (m) => Object.entries(m).map(([sp, n]) => CROPS[sp].name + ' ×' + n).join(', ');
  function tractorPlant(loc, sp, scope) {
    if (loc !== 'farm') return false; if (anim) { ctx.toast('The tractor is still working…'); return false; }
    const f = F(loc), rows = scope === 'field' ? fieldRows(loc) : [scope];
    if (!f.units[rows[0]]) return false;
    if (!seedHave(loc, sp)) { ctx.toast('No ' + CROPS[sp].name + ' seeds here · buy them in this Market'); return false; }
    if (!rows.some((ui) => rowEmpty(loc, ui))) { ctx.toast(scope === 'field' ? 'Every row is already planted' : 'This row is already planted'); return false; }
    const passes = []; let n = 0, dry = false;
    for (const ui of rows) { const keys = [];
      for (let k = 0; k < ROW_N; k++) { const key = ui + ':' + k; if (f.spots[key]) continue; if (plant(loc, key, sp, true)) { keys.push({ key, k }); n++; } else dry = true; }
      if (keys.length) passes.push({ ui, kind: 'plant', keys }); }
    ctx.save(); ctx.hud(); ctx.sfx('plant');
    ctx.toast('Tractor planted ' + n + ' ' + CROPS[sp].name + (dry ? ' · out of seeds' : '') + ' · tap each plant to water it');
    drive(loc, passes); sync(loc); return true;
  }
  function tractorHarvest(loc, scope) {
    if (loc !== 'farm') return false; if (anim) { ctx.toast('The tractor is still working…'); return false; }
    const f = F(loc), rows = scope === 'field' ? fieldRows(loc) : [scope];
    if (!f.units[rows[0]]) return false;
    if (!rows.some((ui) => rowRipe(loc, ui))) { ctx.toast(scope === 'field' ? 'Nothing is ripe yet · water your crops and wait' : 'Nothing is ripe in this row yet'); return false; }
    const passes = [], got = {}; let seeds = 0, crops = 0;
    for (const ui of rows) { const keys = [];
      for (let k = 0; k < ROW_N; k++) { const key = ui + ':' + k, r = harvest(loc, key); if (r) { keys.push({ key, k, sp: r.sp }); got[r.sp] = (got[r.sp] || 0) + r.got; seeds += r.seeds; crops++; } }
      if (keys.length) passes.push({ ui, kind: 'harvest', keys }); }
    ctx.save(); ctx.hud(); ctx.sfx('harvest');
    ctx.toast('Tractor cut ' + crops + ' · ' + sumTxt(got) + (seeds ? ' · +' + seeds + ' seeds' : '') + ' · in the Farm Bag');
    drive(loc, passes); sync(loc); return true;
  }
  function drive(loc, passes) {
    const d = dyn[loc], f = F(loc), tr = d && d.group.children.find((o) => o.userData.obj === 'tractor');
    if (!tr || !f.objs.tractor || !passes.length) return;   // no tractor on the field: the crops just appear / vanish
    const home = { x: f.objs.tractor.x, z: f.objs.tractor.z }; let pos = { x: tr.position.x, z: tr.position.z }, t = 0; const segs = [], evs = [];
    const leg = (to, speed) => { const len = Math.hypot(to.x - pos.x, to.z - pos.z); if (len < 1e-3) return null; const s = { t0: t, t1: t + len / speed, a: pos, b: to }; segs.push(s); t = s.t1; pos = to; return s; };
    for (const ps of passes) { const u = f.units[ps.ui]; if (!u) continue; const half = ROW_N * ROW_STEP / 2 + 0.7;
      const e0 = { x: u.x - half, z: u.z }, e1 = { x: u.x + half, z: u.z }, n0 = Math.hypot(pos.x - e0.x, pos.z - e0.z) <= Math.hypot(pos.x - e1.x, pos.z - e1.z), A = n0 ? e0 : e1, B = n0 ? e1 : e0;
      leg(A, FREE); const s = leg(B, SPD);
      for (const k of ps.keys) { const [sx, sz] = spotXZ(loc, ps.ui, k.k), fr = Math.abs(sx - A.x) / Math.abs(B.x - A.x), off = (ps.kind === 'plant' ? 1.9 : -0.9) / SPD;   // planted behind the hopper · cut just ahead of the nose
        evs.push({ t: Math.max(0, s.t0 + fr * (s.t1 - s.t0) + off), key: k.key, x: sx, z: sz, kind: ps.kind, sp: k.sp }); }
      leg(A, FREE); }
    leg(home, FREE);
    const sc = t > CAP_S ? CAP_S / t : 1, T0 = performance.now();
    for (const e of evs) { const at = T0 + e.t * sc * 1000; if (e.kind === 'plant') hold.set(e.key, at); else linger.set(e.key, { sp: e.sp, until: at }); }
    anim = { loc, segs, evs: evs.sort((a, b) => a.t - b.t), sc, T0, total: t, i: 0, sy: 0, home };
  }
  function driveStep(dt) {
    const a = anim; if (!a) return; const loc = a.loc, d = dyn[loc];
    const tr = d && d.group.children.find((o) => o.userData.obj === 'tractor');
    const tt = (performance.now() - a.T0) / 1000 / a.sc;
    if (here() !== loc || !tr || tt >= a.total) { anim = null; hold.clear(); linger.clear(); if (tr && F(loc)?.objs.tractor) { const o = F(loc).objs.tractor; tr.position.set(o.x, 0, o.z); tr.rotation.y = 0; } if (here() === loc) { sync(loc); syncDock(); renderTool(); } return; }
    const s = a.segs.find((q) => tt >= q.t0 && tt <= q.t1) || a.segs[a.segs.length - 1], k = s.t1 > s.t0 ? Math.min(1, Math.max(0, (tt - s.t0) / (s.t1 - s.t0))) : 1;
    tr.position.set(s.a.x + (s.b.x - s.a.x) * k, 0.1, s.a.z + (s.b.z - s.a.z) * k); tr.rotation.y = Math.atan2(-(s.b.z - s.a.z), s.b.x - s.a.x);
    while (a.i < a.evs.length && a.evs[a.i].t <= tt) { const e = a.evs[a.i++]; try { W.poof(new THREE.Vector3(e.x, 0.45, e.z), e.kind === 'plant' ? '#8A6545' : '#F5D07A', e.kind === 'plant' ? 5 : 7, 0.5); } catch (_) {} }
    a.sy += dt; if (a.sy > 0.08) { a.sy = 0; sync(loc); }
  }
  // green / gold frames on the rows the tractor can work on while a tool is out
  function syncTargets(loc, d, f) {
    const key = tool && loc === 'farm' ? tool.kind + ':' + f.units.map((u, ui) => u.x.toFixed(1) + ',' + u.z.toFixed(1) + (tool.kind === 'plant' ? rowEmpty(loc, ui) : rowRipe(loc, ui) ? 1 : 0)).join('|') : '';
    if (key === (d.tkey || '')) return; d.tkey = key; if (d.targets) { d.group.remove(d.targets); d.targets = null; } if (!key) return;
    const g = new THREE.Group(), len = ROW_N * ROW_STEP + 0.5;
    f.units.forEach((u, ui) => { if (!(tool.kind === 'plant' ? rowEmpty(loc, ui) : rowRipe(loc, ui))) return;
      g.add(box(len, 0.05, 1.08, tool.kind === 'plant' ? '#8FD08A' : '#F5D07A', u.x, 0.36, u.z, { transparent: true, opacity: 0.42, depthWrite: false, emissive: tool.kind === 'plant' ? '#8FD08A' : '#F5D07A', emissiveIntensity: 0.3 })); });
    d.targets = g; d.group.add(g);
  }
  const DOCK_ART = {
    plant: '<svg viewBox="0 0 38 40" aria-hidden="true"><rect x="12" y="12" width="17" height="9" rx="2.5" fill="#F5D07A" stroke="#3D5A40" stroke-width="1.6"/><rect x="12" y="5" width="8" height="9" rx="2" fill="#F5D07A" stroke="#3D5A40" stroke-width="1.6"/><circle cx="15" cy="24" r="5" fill="#3D5A40"/><circle cx="29" cy="25" r="3.4" fill="#3D5A40"/><path d="M3 20h8M3 24h8" stroke="#8E6A4E" stroke-width="2" stroke-linecap="round"/><path d="M2 33h34" stroke="#8E6A4E" stroke-width="2.4" stroke-linecap="round"/><g fill="#7FB069"><ellipse cx="9" cy="31" rx="2.4" ry="1.6"/><ellipse cx="19" cy="31" rx="2.4" ry="1.6"/><ellipse cx="29" cy="31" rx="2.4" ry="1.6"/></g></svg>',
    harvest: '<svg viewBox="0 0 38 40" aria-hidden="true"><rect x="12" y="12" width="17" height="9" rx="2.5" fill="#F5D07A" stroke="#3D5A40" stroke-width="1.6"/><rect x="12" y="5" width="8" height="9" rx="2" fill="#F5D07A" stroke="#3D5A40" stroke-width="1.6"/><circle cx="15" cy="24" r="5" fill="#3D5A40"/><circle cx="29" cy="25" r="3.4" fill="#3D5A40"/><path d="M31 26h5" stroke="#8E6A4E" stroke-width="2.2" stroke-linecap="round"/><path d="M2 36h34" stroke="#8E6A4E" stroke-width="2.4" stroke-linecap="round"/><g stroke="#C9A24A" stroke-width="1.6" stroke-linecap="round"><path d="M6 35V29M14 35V29M22 35V29"/></g><g fill="#F5D07A" stroke="#C9A24A" stroke-width=".8"><ellipse cx="6" cy="28" rx="1.6" ry="2.6"/><ellipse cx="14" cy="28" rx="1.6" ry="2.6"/><ellipse cx="22" cy="28" rx="1.6" ry="2.6"/></g></svg>',
  };
  function syncDock() {
    const show = here() === 'farm' && !tool && !picker && !moving; let el = document.getElementById('fdock');
    if (!show) { if (el) el.classList.add('hidden'); return; }
    if (!el) { el = document.createElement('div'); el.id = 'fdock'; el.className = 'tooldock fdock';
      el.innerHTML = '<button type="button" class="tool" data-fdock="plant" aria-label="Tractor: plow and plant a row or the whole field"><span class="tool-art">' + DOCK_ART.plant + '</span><b>Plant</b></button><button type="button" class="tool" data-fdock="harvest" aria-label="Tractor: harvest a row or the whole field"><span class="tool-art">' + DOCK_ART.harvest + '</span><b>Harvest</b></button>';
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-fdock]'); if (b) { e.stopPropagation(); dockAct(b.dataset.fdock); } });
      document.getElementById('ui').appendChild(el); }
    el.classList.remove('hidden');
  }
  function dockAct(what) { const loc = here(); if (loc !== 'farm') return; if (anim) { ctx.toast('The tractor is still working…'); return; } if (what === 'plant') openPicker(loc, null); else startHarvest(loc); }
  function startHarvest(loc) {
    if (!allRipe(loc)) { ctx.toast('Nothing is ripe yet · water your crops and wait'); return false; }
    closePicker(); tool = { kind: 'harvest' }; renderTool(); sync(loc); return true;
  }
  const allRipe = (loc) => F(loc).units.reduce((n, u, ui) => n + rowRipe(loc, ui), 0);
  function endTool() { tool = null; renderTool(); const loc = here(); if (loc) sync(loc); syncDock(); }
  let toolHtml = '';
  function renderTool() {
    const loc = here(); let el = document.getElementById('ftool');
    if (!tool || loc !== 'farm') { if (el) el.remove(); toolHtml = ''; document.body.classList.remove('ftool-on'); return; }
    const html = tool.kind === 'plant'
      ? '<span class="ft-ico">' + ctx.itemSvg(cropSeed(tool.sp)) + '</span><span class="ft-txt">Tractor planting <b>' + CROPS[tool.sp].name + '</b> ×' + seedHave(loc, tool.sp) + ' · tap a row</span><span class="ft-btns"><button type="button" class="plow-pill-btn" data-ft="field">Whole field</button><button type="button" class="plow-pill-btn" data-ft="change">Change</button><button type="button" class="plow-pill-btn done" data-ft="done">Done</button></span>'
      : '<span class="ft-ico">' + DOCK_ART.harvest + '</span><span class="ft-txt">Tractor harvesting · tap a row · <b>' + allRipe(loc) + ' ripe</b></span><span class="ft-btns"><button type="button" class="plow-pill-btn" data-ft="field">Whole field</button><button type="button" class="plow-pill-btn done" data-ft="done">Done</button></span>';
    if (!el) { el = document.createElement('div'); el.id = 'ftool'; el.className = 'buildbar ftool';
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-ft]'); if (!b) return; e.stopPropagation(); const l = here(); if (l !== 'farm' || !tool) return;
        if (b.dataset.ft === 'done') endTool();
        else if (b.dataset.ft === 'change') { tool = null; renderTool(); openPicker(l, null); }
        else if (b.dataset.ft === 'field') { if (tool.kind === 'plant') tractorPlant(l, tool.sp, 'field'); else tractorHarvest(l, 'field'); afterJob(l); } });
      document.getElementById('ui').appendChild(el); }
    if (html !== toolHtml) { toolHtml = html; el.innerHTML = html; }
    document.body.classList.add('ftool-on'); syncDock();
  }
  // after a job in tool mode: keep going while there is something left to do, otherwise put the tractor away
  function afterJob(loc) {
    if (!tool) return;
    if (tool.kind === 'plant' && !seedHave(loc, tool.sp)) { ctx.toast('Out of ' + CROPS[tool.sp].name + ' seeds · the tractor is parked'); endTool(); return; }
    if (tool.kind === 'harvest' && !allRipe(loc)) { endTool(); return; }
    renderTool(); sync(loc);
  }
  function tractorTap(loc, ui) {
    if (anim) { ctx.toast('The tractor is still working…'); return; }
    const ok = tool.kind === 'plant' ? tractorPlant(loc, tool.sp, ui) : tractorHarvest(loc, ui); if (ok) afterJob(loc);
  }
  let toolClock = 0;
  function toolStep(dt) {   // dock + pill upkeep; leaving the Farm puts the tractor away
    toolClock += dt; if (toolClock < 0.25) return; toolClock = 0;
    if (tool && here() !== 'farm') { tool = null; renderTool(); }
    if (tool) renderTool(); syncDock();
  }

  // ---------- taps ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.2), hit = new THREE.Vector3();
  function groundXZ(sx, sy) { const r = W.renderer.domElement.getBoundingClientRect(); ndc.set(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, W.camera); return ray.ray.intersectPlane(plane, hit) ? [hit.x, hit.z] : null; }
  let moving = null, picker = null;
  function nearest(loc, x, z) {
    const f = F(loc); let best = null, bd = 1e9;
    for (const s of allSpots(loc)) { const dd = Math.hypot(s.x - x, s.z - z); if (dd < (loc === 'veg' ? 0.56 : 0.5) && dd < bd) { bd = dd; best = { spot: s }; } }
    if (best) return best;
    for (const [k, o] of Object.entries(f.objs)) { const dd = Math.hypot(o.x - x, o.z - z); if (dd < OBJ_R[k] && dd < bd) { bd = dd; best = { obj: k }; } }
    if (best) return best;
    f.units.forEach((u, ui) => { const hw = loc === 'veg' ? 1.8 : ROW_N * ROW_STEP / 2 + 0.3, hd = loc === 'veg' ? 1.8 : 0.5; if (Math.abs(u.x - x) < hw && Math.abs(u.z - z) < hd) best = { unit: ui }; });
    return best;
  }
  function tapAt(loc, x, z, long) {
    { const [vx, vz] = vanXZ(loc); if (Math.abs(x - vx) < 1.5 && Math.abs(z - vz) < 0.9) { if (moving) { moving = null; hideMoveChip(); } closePicker(); ctx.openPanel('fbag'); return true; } }
    if (moving) { const m = moving; moving = null; hideMoveChip(); if (moveTo(loc, m, x, z)) { ctx.save(); sync(loc); ctx.toast(`Moved · ${m.obj ? OBJ_NAME[m.obj] : FIELDS[loc].unit}`); } return true; }
    const n = nearest(loc, x, z); if (!n) { closePicker(); if (ghostAt(loc, x, z)) { ctx.toast('An empty plot · buy a row in this Market'); ctx.openPanel('fmarket'); return true; } return false; }
    if (long && (n.spot || n.unit != null)) { const ui = n.spot ? n.spot.ui : n.unit; ctx.openPanel('funit', { loc, ui }); return true; }
    if (tool && loc === 'farm' && (n.spot || n.unit != null)) { tractorTap(loc, n.spot ? n.spot.ui : n.unit); return true; }
    if (n.obj) { closePicker(); if (STATIONS[n.obj]) ctx.openPanel('fstation', { loc, st: n.obj }); else ctx.openPanel('fpiece', { loc, k: n.obj }); return true; }
    if (n.unit != null) { ctx.openPanel('funit', { loc, ui: n.unit }); return true; }
    const s = n.spot, p = F(loc).spots[s.key], st = stage(p), at = new THREE.Vector3(s.x, 0.9, s.z);
    if (!p) { openPicker(loc, s); return true; }
    closePicker();
    if (st === 0) { water(loc, s.key); ctx.pop(at, '<i data-icon="water"></i> Watered'); ctx.sfx('water'); }
    else if (st === 3) { const r = harvest(loc, s.key); if (r) { ctx.pop(at, `+${r.got} ${ITEMS[cropItem(r.sp)].name}${r.seeds ? ` · +${r.seeds} seeds` : ''}`); ctx.sfx('harvest'); } }
    else ctx.toast(`${CROPS[p.sp].name} · ripe in ${ctx.fmtTime(p.w + p.g - now())}`);
    ctx.save(); ctx.hud(); sync(loc); return true;
  }
  // A tap on the field opens a panel on pointerup; the click that the same touch then fires lands on whatever panel
  // button is under the finger (e.g. the Rain Barrel's Move), so that one click is swallowed. A new touch is a real choice.
  let tapPanelGuard = false;
  document.addEventListener('pointerdown', () => { tapPanelGuard = false; }, true);
  function tap(sx, sy, long) {
    const loc = here(); if (!loc) return false; const g = groundXZ(sx, sy); if (!g) return true;
    const before = ctx.panelOpen();
    tapAt(loc, g[0], g[1], long);
    tapPanelGuard = !before && !!ctx.panelOpen();
    return true;
  }
  // the seed picker: the same card grid as "Plant this pot" (built in main.js), filtered to the crops of this place
  function openPicker(loc, s) {
    closePicker(); const have = cropsAt(loc).filter((sp) => seedHave(loc, sp) > 0), farm = loc === 'farm';
    picker = { loc, s }; syncDock();
    ctx.seedGrid.open({
      title: farm ? 'Plow & plant' : 'Plant this bed', sub: farm ? (s ? 'Row ' + (s.ui + 1) + ' · the tractor ploughs and plants it' : 'Pick a seed for the tractor') : 'Pick a seed',
      cards: have.map((sp) => ({ id: sp, name: CROPS[sp].name, icon: cropSeed(sp), have: seedHave(loc, sp) })),
      fill: have.length ? { label: farm ? 'Plant the whole field (every empty row)' : 'Plant the whole bed', checked: farm ? !!S.fieldAll : !!(S.fieldFill ?? false), onChange: (v) => { if (farm) S.fieldAll = v; else S.fieldFill = v; } } : null,
      empty: { text: 'No seeds here yet', button: 'Buy seeds in this Market', onClick: () => ctx.openPanel('fmarket') },
      onClose: () => { picker = null; syncDock(); },
      onPick: (sp, fillAll) => {
        if (farm) { if (fillAll || s) tractorPlant(loc, sp, fillAll ? 'field' : s.ui); else { tool = { kind: 'plant', sp }; renderTool(); sync(loc); } return; }
        let n = 0; if (fillAll) { for (let k = 0; k < unitN(loc); k++) if (plant(loc, s.ui + ':' + k, sp, n > 0)) n++; } else if (plant(loc, s.key, sp)) n = 1;
        if (n) ctx.toast('Planted ' + n + ' ' + CROPS[sp].name + ' · tap each one to water it');
        ctx.save(); ctx.hud(); sync(loc);
      },
    });
  }
  function closePicker() { if (picker) { picker = null; ctx.seedGrid.close(); syncDock(); } }
  function showMoveChip(text) { hideMoveChip(); const el = document.createElement('div'); el.id = 'fmove'; el.className = 'fmove'; el.innerHTML = `<span>${text}</span><button data-fmove-x>Cancel</button>`; el.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); moving = null; hideMoveChip(); }); document.getElementById('ui').appendChild(el); }
  function hideMoveChip() { document.getElementById('fmove')?.remove(); }
  function startMove(loc, what) { moving = what; ctx.closePanel(); showMoveChip(`Tap where the ${what.obj ? OBJ_NAME[what.obj] : FIELDS[loc].unit} should go`); }

  // ---------- panels ----------
  const coin = ctx.coin, wood = ctx.woodTag;
  const price = (p) => `${coin(p.coins)}${p.wood ? ' + ' + wood(p.wood) : ''}`;
  const tierLbl = (t) => PLANT_TIERS[t].label;
  function marketHTML(loc) {
    const f = F(loc), Fd = FIELDS[loc], rows = [];
    rows.push('<div class="seg market-seg" data-fmkt-seg><button type="button" class="on" data-fsupplies>Supplies</button><button type="button" data-fpacks>Card Packs</button><button type="button" class="jewel-tab" data-fjewels><i data-icon="jewel"></i>Jewel Shop</button></div>');   // v1.0.5: Card Packs and the Jewel Shop are one tap away here too (same tabs as the Home Market)
    rows.push(`<p class="muted" style="margin:2px 4px 8px">Seeds and supplies for ${Fd.name}. Purchases go straight into the ${Fd.short} Bag. There is no stand here: ship your harvest with the van to Home or the Orchard and sell it there.</p>`);
    rows.push('<div class="sec-title">Seeds</div><div class="list">');
    for (const t of TIER_ORDER) for (const sp of cropsAt(loc).filter((k) => CROPS[k].tier === t)) { const c = CROPS[sp], d = c.species ? SPECIES[sp] : c, pr = d.seedPrice, gs = d.growS;
      if (unlocked(sp)) rows.push(`<div class="row" data-fmkt-row="${sp}"><div class="ico">${ctx.itemSvg(cropSeed(sp))}</div><div class="meta"><b>${c.name} seeds</b><small>${tierLbl(t)} · grows in ${ctx.fmtTime(gs * 1000)} · have ${seedHave(loc, sp)}</small></div><div class="acts"><button class="btn sm" data-fbuy="${sp}" data-n="1" ${S.coins >= pr ? '' : 'disabled'}>${coin(pr)}</button><button class="btn btn-primary sm" data-fbuy="${sp}" data-n="${unitN(loc)}" ${S.coins >= pr * unitN(loc) ? '' : 'disabled'}>×${unitN(loc)} · ${coin(pr * unitN(loc))}</button></div></div>`);
      else rows.push(`<div class="row locked" data-fmkt-locked="${sp}"><div class="ico">${ctx.itemSvg(cropSeed(sp))}</div><div class="meta"><b>${c.name}</b><small>${tierLbl(t)} · find its card in a Card Pack <button class="info-i" data-fodds="${t}" aria-label="Odds">i</button></small></div></div>`); }
    rows.push('</div><div class="ts-actions" style="margin:8px 0 4px"><button class="btn btn-gold" data-fpacks>Open Card Packs</button></div>');
    rows.push('<div class="sec-title">Land and upgrades</div><div class="list">');
    if (f.units.length < Fd.max) { const pr = unitPrice(loc); rows.push(`<div class="row"><div class="ico"><i data-icon="build" style="width:34px;height:34px"></i></div><div class="meta"><b>Add a ${Fd.unit} (${f.units.length}/${Fd.max})</b><small>${loc === 'veg' ? '9 spots in a raised bed' : '8 spots in a long row'}</small></div><div class="acts"><button class="btn btn-primary sm" data-funit-buy ${ctx.canPay(pr) ? '' : 'disabled'}>${price(pr)}</button></div></div>`); }
    if (loc === 'veg') {
      rows.push(f.objs.greenhouse ? '<div class="row"><div class="meta"><b>Greenhouse</b><small>Built · crops here grow 25% faster</small></div></div>' : `<div class="row" data-fgh-row><div class="meta"><b>Greenhouse</b><small>Crops planted here grow 25% faster</small></div><div class="acts"><button class="btn btn-primary sm" data-fpiece-buy="greenhouse" ${ctx.canPay(GREENHOUSE) ? '' : 'disabled'}>${price(GREENHOUSE)}</button></div></div>`);
      rows.push(f.objs.scarecrow ? '<div class="row"><div class="meta"><b>Scarecrow</b><small>Standing in the garden · tap it to move or put it away</small></div></div>' : f.scarecrowInv > 0 ? '<div class="row"><div class="meta"><b>Scarecrow</b><small>In your Bag</small></div><div class="acts"><button class="btn btn-primary sm" data-fscare-place>Place it</button></div></div>' : `<div class="row"><div class="meta"><b>Scarecrow</b><small>A cheerful decoration for the garden</small></div><div class="acts"><button class="btn btn-primary sm" data-fpiece-buy="scarecrow" ${S.coins >= SCARECROW.coins ? '' : 'disabled'}>${coin(SCARECROW.coins)}</button></div></div>`);
    }
    { const irr = f.irrig || [], nx = f.units.findIndex((u, ui) => !irr.includes(ui)), price = FEATURES.irrigation.price, unit = FIELDS[loc].unit;
      rows.push('</div><div class="sec-title">Water</div><div class="list">');
      if (f.water) { regen(loc); rows.push('<div class="row" data-fwater-row><div class="ico"><i data-icon="water" style="width:34px;height:34px"></i></div><div class="meta"><b>Rain Barrel · Lv' + bLv(f) + '</b><small>' + f.water.w + '/' + bCap(f) + ' water · this place\'s own water · tap the barrel to upgrade</small></div></div>');
        rows.push('<div class="row" data-ftruck-row><div class="ico"><i data-icon="water" style="width:34px;height:34px"></i></div><div class="meta"><b>Fill Rain Barrel</b><small>A water truck fills this barrel to full · ' + WATER_TRUCK.perBarrel + ' coins</small></div><div class="acts"><button class="btn btn-primary sm" data-fbarrel-fill ' + (f.water.w >= bCap(f) || S.coins < WATER_TRUCK.perBarrel ? 'disabled' : '') + '>' + coin(WATER_TRUCK.perBarrel) + '</button></div></div>'); }
      rows.push('<div class="row" data-firrig-mkt><div class="ico"><i data-icon="water" style="width:34px;height:34px"></i></div><div class="meta"><b>Irrigation</b><small>One ' + unit + ' per purchase · ' + irr.length + '/' + f.units.length + ' irrigated · waters each thirsty plant in that ' + unit + ' from the Rain Barrel</small></div><div class="acts">' + (nx >= 0 ? '<button class="btn btn-primary sm" data-firrig-buy ' + (S.coins < price ? 'disabled' : '') + '>' + coin(price) + '</button>' : '<small>All irrigated</small>') + '</div></div>');
    }
    rows.push('</div><div class="sec-title">Helpers · ' + WORKER.shiftH + ' hours each</div><div class="list">');
    for (const [who, nm, what] of [['gardener', 'Gardener', 'Waters, harvests and replants every crop here'], ['manager', 'Market Manager', 'Runs every station here: starts batches and collects them']]) {
      const on = hired(loc, who); rows.push(`<div class="row" data-fhire-row="${who}"><div class="meta"><b>${nm}</b><small>${on ? `Working · ${ctx.fmtTime(f[who] - now())} left` : what}</small></div><div class="acts">${on ? '' : `<button class="btn btn-primary sm" data-fhire="${who}" ${S.coins >= WORKER.hire ? '' : 'disabled'}>Hire · ${coin(WORKER.hire)}</button>`}</div></div>`); }
    rows.push('</div>');
    return rows.join('');
  }
  const goodsOf = (loc) => Object.keys(bag(loc)).filter((id) => bag(loc)[id] > 0 && ITEMS[id]);
  const shippable = (id) => !id.startsWith('fseed_') && ITEMS[id] && !(ITEMS[id].fseed);
  function bagHTML(loc) {
    const Fd = FIELDS[loc], ids = goodsOf(loc).sort((a, b) => (ITEMS[b].sell || 0) - (ITEMS[a].sell || 0));
    const cells = ids.map((id) => `<div class="inv" data-fbag-item="${id}">${ctx.itemSvg(id)}<b>${ITEMS[id].name}</b><small>×${bag(loc)[id]}</small></div>`).join('');
    const dests0 = ['home', ...(owned('orchard') ? ['orchard'] : [])], to0 = dests0.includes(S.shipTo) ? S.shipTo : 'home';
    const ship = ids.filter((id) => shippable(id) && sellsAt(id, to0)), dests = ['home', ...(owned('orchard') ? ['orchard'] : [])], to = dests.includes(S.shipTo) ? S.shipTo : 'home';
    const dn = (d) => (d === 'orchard' ? 'the Orchard' : 'Home');
    return `<div class="bag-loc" data-bag-loc="${loc}"><i data-icon="bag"></i><span><b>${Fd.short} Bag</b><small>Goods here stay at ${Fd.name} until you ship them · Coins, Wood, Scrap, Jewels and cards are shared</small></span></div>
      <div class="inv-grid">${cells || '<p class="muted">Nothing here yet · plant, harvest and make goods.</p>'}</div>
      ${F(loc).scarecrowInv > 0 && !F(loc).objs.scarecrow ? '<div class="ts-actions" style="margin-top:8px"><button class="btn btn-primary" data-fscare-place>Place your Scarecrow</button></div>' : ''}
      <div class="sec-title">🚚 Ship with the van</div>
      <p class="muted" style="margin:0 4px 6px">There is no stand here. The delivery van takes your goods to a stand, free. Seeds stay here.</p>
      <div class="seg ship-to">${dests.map((d) => `<button data-fship-to="${d}" class="${d === to ? 'on' : ''}">To ${dn(d)}</button>`).join('')}</div>
      ${ship.length ? `<div class="ts-actions" style="margin:8px 0"><button class="btn btn-gold" data-fship-all>Ship everything to ${dn(to)}</button></div><div class="list">${ship.map((id) => `<div class="row" data-fship-row="${id}"><div class="ico">${ctx.itemSvg(id)}</div><div class="meta"><b>${ITEMS[id].name} ×${bag(loc)[id]}</b><small>Sells for ${ITEMS[id].sell} each at ${dn(to)}</small></div><div class="acts"><button class="btn sm" data-fship="${id}" data-n="1">Ship 1</button><button class="btn btn-primary sm" data-fship="${id}" data-n="all">Ship all</button></div></div>`).join('')}</div>` : '<p class="muted">Nothing to ship yet.</p>'}`;
  }
  function stationHTML(loc, st) {
    const S0 = STATIONS[st], sl = slotsOf(loc, st), t = now();
    const slots = sl.map((s, i) => { if (!s) return `<div class="row"><div class="meta"><b>Slot ${i + 1}</b><small>Empty</small></div></div>`; const m = CROPS[s.sp].make, k = Math.min(1, (t - s.at) / s.ms), done = k >= 1;
      return `<div class="row" data-fslot="${i}"><div class="ico">${ctx.itemSvg(m.item)}</div><div class="meta"><b>${ITEMS[m.item].name}</b><small>${done ? 'Ready' : `${S0.doing} · ${ctx.fmtTime(s.ms - (t - s.at))} left`}</small><div class="progress slim"><b style="width:${(k * 100).toFixed(1)}%"></b></div></div><div class="acts">${done ? `<button class="btn btn-primary sm" data-fcollect="${i}">Collect</button>` : ''}</div></div>`; }).join('');
    const rec = CROP_IDS.filter((sp) => CROPS[sp].make?.st === st && CROPS[sp].loc === loc).map((sp) => { const m = CROPS[sp].make, inId = cropItem(sp), have = bag(loc)[inId] || 0, known = recipeKnown(loc, sp);
      if (!known) return `<div class="row locked mystery-recipe" data-frecipe-mystery="${PLANT_TIERS[CROPS[sp].tier].label}"><div class="ico mystery-ico">?</div><div class="meta"><b>Mystery recipe</b><small>Find its ${PLANT_TIERS[CROPS[sp].tier].label} card in a Card Pack to reveal it</small></div></div>`;
      return `<div class="row" data-frecipe="${sp}"><div class="ico">${ctx.itemSvg(m.item)}</div><div class="meta"><b>${ITEMS[m.item].name}</b><small>${m.n} ${ITEMS[inId].name} (have ${have}) → sells for ${ITEMS[m.item].sell} · ${ctx.fmtTime((m.s) * 1000)}</small></div><div class="acts"><button class="btn btn-primary sm" data-fmake="${sp}" ${have >= m.n && sl.includes(null) ? '' : 'disabled'}>${S0.verb}</button></div></div>`; }).join('');
    const ready = sl.some((s) => s && t - s.at >= s.ms);
    return `<p class="muted" style="margin:2px 4px 8px">${S0.blurb} Goods go into the ${FIELDS[loc].short} Bag · ship them to sell.</p>
      <div class="sec-title">Working</div><div class="list">${slots}</div>${ready ? '<div class="ts-actions" style="margin:8px 0"><button class="btn btn-gold" data-fcollect-all>Collect all</button></div>' : ''}
      <div class="sec-title">Make</div><div class="list">${rec || '<p class="muted">No recipes yet.</p>'}</div>
      <div class="ts-actions" style="margin-top:10px"><button class="btn sm" data-fmove-obj="${st}">Move</button></div>`;
  }
  function makeHTML(loc) {
    return `<p class="muted" style="margin:2px 4px 8px">Turn your harvest into goods worth more. Tap a station here or in the ${FIELDS[loc].short}.</p><div class="list">${stationsAt(loc).map((st) => { const sl = slotsOf(loc, st), busy = sl.filter(Boolean).length, ready = sl.filter((s) => s && now() - s.at >= s.ms).length;
      return `<div class="row" data-fopen-st="${st}"><div class="meta"><b>${STATIONS[st].name}</b><small>${STATIONS[st].blurb}${busy ? ` · ${busy}/${sl.length} busy` : ''}${ready ? ` · <b>${ready} ready</b>` : ''}</small></div><div class="acts"><button class="btn btn-primary sm" data-fopen-st="${st}">Open</button></div></div>`; }).join('')}</div>`;
  }
  function barrelHTML(loc) {
    const f = F(loc); regen(loc); const b = f.water, lv = bLv(f), max = bCap(f), irr = f.irrig || [];
    const unit = FIELDS[loc].unit, nx = f.units.findIndex((u, ui) => !irr.includes(ui)), price = FEATURES.irrigation.price;
    let up = '';
    if (lv < BARREL_LV.length) { const c = BARREL_LV[lv]; const ok = S.coins >= (c.coins || 0) && S.wood >= (c.wood || 0) && S.scrap >= (c.scrap || 0);
      up = '<div class="upg-card" data-fbarrel-upg><div class="upg-lv">Lv' + lv + '</div><div class="upg-meta"><b>Bigger barrel · Lv' + lv + ' → Lv' + (lv + 1) + '</b><small>Now: holds ' + max + '</small><small class="upg-next">Next: holds ' + (BARREL_LV[lv].cap + (S.bonus?.can ? 5 : 0)) + ' water</small></div><button class="btn btn-gold sm" data-fbarrel-up ' + (ok ? '' : 'disabled') + '>' + coin(c.coins || 0) + (c.wood ? ' + ' + wood(c.wood) : '') + '</button></div>'; }
    else up = '<div class="upg-card max"><div class="upg-lv">Lv' + lv + '</div><div class="upg-meta"><b>Rain Barrel · Max size</b><small>Holds ' + max + ' water</small></div></div>';
    return '<p class="barrel-line' + (b.w >= max ? ' full' : '') + '"><i data-icon="water"></i> <b>' + b.w + '/' + max + ' water</b></p>'
      + '<p class="muted">The ' + FIELDS[loc].short + ' collects and uses its own water. It refills 1 water every ' + Math.round(regenMs() / 1000) + ' s (up to ' + max + '), even while the game is closed. Irrigation uses this barrel to water each thirsty plant in a hooked-up ' + unit + '.</p>'
      + '<div class="sec-title">Irrigation · ' + irr.length + '/' + f.units.length + ' ' + unit + 's</div>'
      + (irr.length ? '<div class="list">' + irr.map((ui) => '<div class="row" data-firrig-row="' + ui + '"><div class="ico"><i data-icon="water"></i></div><div class="meta"><b>' + (unit === 'bed' ? 'Bed ' : 'Row ') + (ui + 1) + '</b><small>Irrigated from this barrel · waters each thirsty plant there</small></div><div class="acts"><button class="btn sm" data-funhook="' + ui + '">Unhook</button></div></div>').join('') + '</div>' : '<p class="muted">No irrigated ' + unit + 's yet · buy Irrigation in this Market, one ' + unit + ' per purchase.</p>')
      + (nx >= 0 ? '<div class="ts-actions" style="margin:8px 0"><button class="btn btn-primary" data-firrig-buy ' + (S.coins < price ? 'disabled' : '') + '><i data-icon="water"></i> Irrigation for ' + unit + ' ' + (nx + 1) + ' · ' + coin(price) + '</button></div>' : '')
      + up
      + '<div class="ts-actions" style="margin-top:8px"><button class="btn btn-primary" data-fbarrel-fill ' + (b.w >= max || S.coins < WATER_TRUCK.perBarrel ? 'disabled' : '') + '>Water truck · fill · ' + coin(WATER_TRUCK.perBarrel) + '</button><button class="btn btn-primary" data-fmove-obj="barrel">Move</button></div>'
      + '<p class="muted" style="margin-top:8px">It came with this place, so it can be moved but not demolished.</p>';
  }
  function pieceHTML(loc, k) {
    const starter = STARTER.has(k);
    return `<p class="muted" style="margin:2px 4px 8px">${k === 'greenhouse' ? 'Crops planted in the Vegetable Garden grow 25% faster.' : k === 'scarecrow' ? 'A cheerful scarecrow keeping watch over the beds.' : k === 'tractor' ? 'Ploughs, plants and harvests your rows. Use Plant and Harvest on the right, or the buttons below.' : ''}</p>
      ${k === 'tractor' ? '<div class="ts-actions" style="margin-bottom:8px"><button class="btn btn-gold" data-ftr="plant">Plow &amp; plant</button><button class="btn btn-primary" data-ftr="harvest">Harvest</button></div>' : ''}
      <div class="ts-actions"><button class="btn btn-primary" data-fmove-obj="${k}">Move</button>${starter ? '' : `<button class="btn btn-blush" data-fremove="${k}">${k === 'scarecrow' ? 'Put away (back to the Bag)' : `Demolish (refund ${Math.round(GREENHOUSE.coins / 2)} coins)`}</button>`}</div>${starter ? '<p class="muted" style="margin-top:8px">It came with this place, so it can be moved but not demolished.</p>' : ''}`;
  }
  function unitHTML(loc, ui) {
    const f = F(loc), extra = ui >= FIELDS[loc].start, n = Object.keys(f.spots).filter((k) => +k.split(':')[0] === ui).length;
    return `<p class="muted" style="margin:2px 4px 8px">${n} of ${unitN(loc)} spots planted. ${loc === 'farm' ? 'Tap the row to plow &amp; plant it with the tractor. Tap a plant with a water drop to water it, a ripe one to pick it, or use the tractor Harvest.' : 'Tap an empty spot to plant, a plant with a water drop to water it, and a ripe one to harvest.'}</p>
      <div class="ts-actions"><button class="btn btn-primary" data-fmove-unit="${ui}">Move this ${FIELDS[loc].unit}</button>${extra ? `<button class="btn btn-blush" data-funit-remove="${ui}">Demolish (half price back)</button>` : ''}</div>${extra ? '' : '<p class="muted" style="margin-top:8px">A starter ' + FIELDS[loc].unit + ': it can be moved but not demolished.</p>'}`;
  }
  const panels = {
    fmarket: () => { const loc = here() || 'veg'; return { t: `Market · ${FIELDS[loc].short}`, b: marketHTML(loc) }; },
    fbag: () => { const loc = here() || 'veg'; return { t: `${FIELDS[loc].short} Bag`, b: bagHTML(loc) }; },
    fmake: () => { const loc = here() || 'veg'; return { t: `Make · ${FIELDS[loc].short}`, b: makeHTML(loc) }; },
    fstation: () => { const a = ctx.panelArg(); return { t: STATIONS[a.st].name, b: stationHTML(a.loc, a.st) }; },
    fpiece: () => { const a = ctx.panelArg(); return a.k === 'barrel' ? { t: 'Rain Barrel', b: barrelHTML(a.loc) } : { t: OBJ_NAME[a.k], b: pieceHTML(a.loc, a.k) }; },
    funit: () => { const a = ctx.panelArg(); return { t: `${FIELDS[a.loc].unit === 'bed' ? 'Raised bed' : 'Row'} ${a.ui + 1}`, b: unitHTML(a.loc, a.ui) }; },
  };
  function onPanelClick(e) {
    if (tapPanelGuard) { tapPanelGuard = false; return true; }   // ghost click from the tap that opened this panel
    const loc = here(); if (!loc) return false; const q = (s) => e.target.closest(s); let b, ok = false;
    if ((b = q('[data-fbuy]'))) { ok = buySeeds(loc, b.dataset.fbuy, +b.dataset.n); if (ok) ctx.sfx('buy'); }
    else if ((b = q('[data-fodds]'))) { const t = b.dataset.fodds; ctx.toast(`${PLANT_TIERS[t].label} cards: ${ctx.tierOdds(t).toFixed(2)}% of each pack card`); return true; }
    else if (q('[data-fpacks]')) { ctx.openPanel('market', 'packs'); return true; }
    else if (q('[data-fjewels]')) { ctx.openPanel('jewels'); return true; }
    else if (q('[data-fsupplies]')) return true;
    else if (q('[data-firrig-buy]')) ok = buyIrrigation(loc);
    else if ((b = q('[data-funhook]'))) ok = unhook(loc, +b.dataset.funhook);
    else if (q('[data-fbarrel-up]')) ok = upgradeBarrel(loc);
    else if (q('[data-fbarrel-fill]')) ok = fillBarrel(loc);
    else if (q('[data-funit-buy]')) ok = buyUnit(loc);
    else if ((b = q('[data-fpiece-buy]'))) ok = buyPiece(loc, b.dataset.fpieceBuy);
    else if (q('[data-fscare-place]')) ok = placeScarecrow(loc);
    else if ((b = q('[data-fhire]'))) ok = hire(loc, b.dataset.fhire);
    else if ((b = q('[data-fship-to]'))) { S.shipTo = b.dataset.fshipTo; ok = true; }
    else if (q('[data-fship-all]')) { const to = S.shipTo === 'orchard' && owned('orchard') ? 'orchard' : 'home'; let n = 0; for (const id of goodsOf(loc).filter((id) => shippable(id) && sellsAt(id, to))) n += ctx.shipGoods(loc, to, id, 'all') || 0; ok = n > 0; }
    else if ((b = q('[data-fship]'))) { const to = S.shipTo === 'orchard' && owned('orchard') ? 'orchard' : 'home'; ok = !!ctx.shipGoods(loc, to, b.dataset.fship, b.dataset.n); }
    else if ((b = q('[data-fmake]'))) { const a = ctx.panelArg(); ok = startMake(loc, a.st, b.dataset.fmake); }
    else if ((b = q('[data-fcollect]'))) { const a = ctx.panelArg(), it = collect(loc, a.st, +b.dataset.fcollect); if (it) { ctx.toast(`+1 ${ITEMS[it].name} · in the ${FIELDS[loc].short} Bag`); ok = true; } }
    else if (q('[data-fcollect-all]')) { const a = ctx.panelArg(), n = collectAll(loc, a.st); if (n) { ctx.toast(`Collected ${n}`); ok = true; } }
    else if ((b = q('[data-fopen-st]'))) { ctx.openPanel('fstation', { loc, st: b.dataset.fopenSt }); return true; }
    else if ((b = q('[data-ftr]'))) { ctx.closePanel(); dockAct(b.dataset.ftr); return true; }
    else if ((b = q('[data-fmove-obj]'))) { startMove(loc, { obj: b.dataset.fmoveObj }); return true; }
    else if ((b = q('[data-fmove-unit]'))) { startMove(loc, { unit: +b.dataset.fmoveUnit }); return true; }
    else if ((b = q('[data-fremove]'))) { ok = remove(loc, b.dataset.fremove); if (ok) { ctx.closePanel(); ctx.toast(b.dataset.fremove === 'scarecrow' ? 'The Scarecrow is in your Bag' : 'Greenhouse demolished'); } }
    else if ((b = q('[data-funit-remove]'))) { ok = removeUnit(loc, +b.dataset.funitRemove); if (ok) ctx.closePanel(); }
    else return false;
    if (ok) { ctx.save(); ctx.hud(); sync(loc); } ctx.renderPanel(); return true;
  }
  // ---------- offline catch-up ----------
  // While the game was closed, field irrigation and hired helpers did nothing until the player came back. Replay the closed time on the
  // virtual clock, like Home and the Orchard: irrigation pours are dated when the water was there (Home irrigation backdates too), and the
  // Gardener / Market Manager work in WORKER.catchStepS steps until their shift ends (same limits as catchUpWorkers: nothing under 15 s,
  // at most 2000 steps). Runs once per load, before the first live tick, and saves straight away so a reload cannot replay it.
  function catchUp(from, to = Date.now()) {
    if (!from || !(to > from) || !ctx.setClock) return 0;
    const locs = FIELD_IDS.filter((l) => F(l)); if (!locs.length) return 0;
    const workers = to - from >= 15000, step = (workers ? WORKER.catchStepS : WATER_REGEN_S) * 1000;
    let steps = 0;
    try {
      for (let t = from; ; t += step) {
        const at = Math.min(t, to); ctx.setClock(at);
        for (const loc of locs) {
          const f = F(loc); regen(loc, at); irrigate(loc);
          if (workers && t > from) {
            const ends = ['gardener', 'manager'].map((who) => f[who] || 0).filter((e) => e > at - step);   // shifts still running during this step
            if (ends.length) { ctx.setClock(Math.min(at, Math.max(...ends) - 1)); workStep(loc); ctx.setClock(at); }   // one pass per step, as the live tick does
          }
        }
        steps++; if (at >= to || steps > 2000) break;
      }
    } finally { ctx.setClock(null); }
    ctx.save();   // persist the replay (and the new savedAt) so a reload cannot run it again
    return steps;
  }
  // ---------- ticks ----------
  let lastWork = 0;
  function tick() {
    const t = now();
    for (const loc of FIELD_IDS) if (F(loc)) { regen(loc); irrigate(loc); }
    if (t - lastWork > (WORKER.stepS || 5) * 1000) { lastWork = t; let did = 0; for (const loc of FIELD_IDS) if (F(loc)) did += workStep(loc); if (did) ctx.save(); }
    const loc = here(); if (loc) sync(loc);
  }
  // ---------- buying a place ----------
  function onBought(loc) {
    S.fields[loc] = S.fields[loc] || blank(loc);
    for (const sp of cropsAt(loc).filter((k) => CROPS[k].tier === 'basic')) { S.unlocked[sp] = S.discovered[sp] = true; if (!S.cards[sp]) S.cards[sp] = { n: 1, lv: 1 }; }
    // a few starter seeds of each basic crop, so the first beds can be planted at once
    for (const sp of cropsAt(loc).filter((k) => CROPS[k].tier === 'basic')) bag(loc)[cropSeed(sp)] = (bag(loc)[cropSeed(sp)] || 0) + unitN(loc);
    sync(loc);
  }
  return { install, buildScenes, sync, tap, tapAt, tick, catchUp, panels, onPanelClick, onBought, closePicker, here, owned,
    api: { barrelWater, buyIrrigation, irrigate, fillBarrel, vanXZ, plant, water, harvest, startMake, collect, collectAll, buySeeds, buyUnit, buyPiece, remove, moveTo, hire, workStep, stage, allSpots, spotXZ, F, growMs, nearest,
      tractor: { plant: tractorPlant, harvest: tractorHarvest, startHarvest, busy: () => !!anim, tool: () => tool, end: endTool, setTool: (t) => { tool = t; renderTool(); const l = here(); if (l) sync(l); }, dock: syncDock, ROW_AT, rowEmpty, rowRipe } } };
}
