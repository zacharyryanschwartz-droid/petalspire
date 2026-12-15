// Petalspire v0.9: the Vegetable Garden and the Farm — two places on the Map after The Orchard.
// Self-contained: field state (S.fields), the 3D scenes, taps, the per-place Market, Bag (with "Ship with the van"),
// the processing stations, the Gardener and Market Manager. Neither place has a selling stand: goods ride the delivery
// van to Home or the Orchard and sell at those stands. Crops are data (CROPS in data.js), so adding one is a data entry.
import * as THREE from 'three';
import { CROPS, CROP_IDS, cropsAt, cropItem, cropSeed, FIELDS, FIELD_IDS, STATIONS, STATION_IDS, GREENHOUSE, SCARECROW, ITEMS, PLANT_TIERS, TIER_ORDER, SPECIES, rollSeeds, WORKER, sellsAt } from './data.js';
import { ROAD } from './layout.js';

export const FIELD_Z = -3;
// default spots for beds / rows (relative to the place's x), stations and pieces
const BED_AT = [[-1.8, -0.6], [1.8, -0.6], [-5.4, -0.6], [5.4, -0.6], [-1.8, -4.2], [1.8, -4.2], [-5.4, -4.2], [5.4, -4.2]];
const ROW_AT = Array.from({ length: 8 }, (_, r) => [-0.5, 0.6 - r * 1.4]);
const OBJ_AT = {
  veg: { kitchen: [-4.6, 2.5], scarecrow: [4.2, 2.4], greenhouse: [9.6, -2.4] },
  farm: { kettle: [-6.6, 2.6], wheel: [-6.9, -1.4], baler: [5.6, 2.6], mill: [6.6, -1.4], windmill: [7.2, -5.6], tractor: [1.8, 2.8] },
};
const STARTER = new Set(['kitchen', 'windmill', 'baler', 'mill', 'kettle', 'wheel', 'tractor']);   // come with the place: move only
const OBJ_NAME = { kitchen: 'Kitchen Stand', windmill: 'Windmill', baler: 'Hay Baler', mill: 'Press Mill', kettle: 'Popcorn Kettle', wheel: 'Spinning Wheel', tractor: 'Tractor', scarecrow: 'Scarecrow', greenhouse: 'Greenhouse' };
const OBJ_R = { kitchen: 1.3, windmill: 1.5, baler: 1.2, mill: 1.2, kettle: 1.1, wheel: 1.0, tractor: 1.2, scarecrow: 0.8, greenhouse: 2.2 };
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
  function blank(loc) {
    const F = FIELDS[loc], objs = {};
    for (const [k, p] of Object.entries(OBJ_AT[loc])) if (STARTER.has(k)) objs[k] = { x: X(loc) + p[0], z: p[1] };
    const at = loc === 'veg' ? BED_AT : ROW_AT;
    return { units: at.slice(0, F.start).map(([x, z]) => ({ x: X(loc) + x, z })), spots: {}, objs, slots: {}, harvests: 0, gardener: 0, manager: 0, made: 0 };
  }
  function install() {
    if (!S.fields || typeof S.fields !== 'object') S.fields = {};
    for (const loc of FIELD_IDS) {
      const f = S.fields[loc];
      if (!f && owned(loc)) S.fields[loc] = blank(loc);
      if (S.fields[loc]) { const g = S.fields[loc]; g.spots ||= {}; g.objs ||= {}; g.slots ||= {}; g.units ||= []; g.harvests ||= 0;
        for (const k of Object.keys(g.spots)) if (!g.spots[k] || !CROPS[g.spots[k].sp]) delete g.spots[k];
        for (const [k, p] of Object.entries(OBJ_AT[loc])) if (STARTER.has(k) && !g.objs[k]) g.objs[k] = { x: X(loc) + p[0], z: p[1] }; }
    }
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
  const seedHave = (loc, sp) => bag(loc)[cropSeed(sp)] || 0;

  // ---------- actions ----------
  function plant(loc, key, sp, quiet) {
    const f = F(loc); if (f.spots[key]) return false; const sid = cropSeed(sp);
    if ((bag(loc)[sid] || 0) < 1) { if (!quiet) ctx.toast(`No ${CROPS[sp].name} seeds here · buy them in this Market`); return false; }
    bag(loc)[sid] -= 1; f.spots[key] = { sp, at: now(), w: 0, g: growMs(loc, sp) };
    S.stats.fieldPlanted = (S.stats.fieldPlanted || 0) + 1; return true;
  }
  function water(loc, key) {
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
    const item = CROPS[s.sp].make.item; bag(loc)[item] = (bag(loc)[item] || 0) + 1; sl[i] = null; F(loc).made++; S.stats.fieldMade = (S.stats.fieldMade || 0) + 1; return item;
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
    f.units.push({ x: X(loc) + at[0], z: at[1] }); return true;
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
    f.units.splice(ui, 1); const nu = {}; for (const [k, v] of Object.entries(f.spots)) { const [u, j] = k.split(':').map(Number); nu[(u > ui ? u - 1 : u) + ':' + j] = v; } f.spots = nu;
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
    S.coins -= WORKER.hire; F(loc)[who] = now() + WORKER.shiftH * 3600e3; return true;
  }
  function workStep(loc) {
    const f = F(loc); let did = 0;
    if (hired(loc, 'gardener')) {
      for (const [k, p] of Object.entries(f.spots)) { const s = stage(p); if (s === 0) { water(loc, k); did++; } else if (s === 3) { const sp = p.sp, r = harvest(loc, k); if (r) { did++; if (seedHave(loc, sp) > 0) plant(loc, k, sp, true); } } }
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
  function tree(x, z, s) { const g = new THREE.Group(); g.add(cyl(0.12 * s, 0.16 * s, 1.1 * s, '#8E6A4E', 0, 0.55 * s, 0, 6));
    const c = ['#8DBB8E', '#9CC39A', '#7FAF84', '#A9CDA6'][Math.floor(rnd() * 4)]; g.add(ball(0.9 * s, c, 0, 1.6 * s, 0)); g.add(ball(0.6 * s, c, 0.4 * s, 1.3 * s, 0.3 * s)); g.position.set(x, 0, z); return g; }
  function terrain(loc) {
    const g = new THREE.Group(), x0 = X(loc);
    const pg = new THREE.PlaneGeometry(150, 150, 60, 60); pg.rotateX(-Math.PI / 2);
    const pos = pg.attributes.position, col = new Float32Array(pos.count * 3), a = new THREE.Color(loc === 'farm' ? '#B5CF8E' : '#A9CC8E'), b = new THREE.Color(loc === 'farm' ? '#D8D49A' : '#C4DA98'), t = new THREE.Color();
    for (let i = 0; i < pos.count; i++) { const px = pos.getX(i), pz = pos.getZ(i), n = 0.5 + 0.25 * Math.sin(px * 0.21 + pz * 0.13) + 0.25 * Math.sin(px * 0.07 - pz * 0.19);
      const out = Math.max(0, Math.hypot(px, pz + 4) - 26); pos.setY(i, Math.min(5, out * out * 0.006) - 0.02); t.copy(a).lerp(b, n); col.set([t.r, t.g, t.b], i * 3); }
    pg.setAttribute('color', new THREE.BufferAttribute(col, 3)); pg.computeVertexNormals();
    const gm = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })); gm.position.set(x0, 0, FIELD_Z); gm.receiveShadow = true; gm.userData.kind = 'ground'; g.add(gm);
    const rw = ROAD.z1 - ROAD.z0, rz = (ROAD.z0 + ROAD.z1) / 2;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(140, rw), mat('#C9B9A0', { flatShading: false })); road.rotation.x = -Math.PI / 2; road.position.set(x0, 0.02, rz); g.add(road);
    for (let i = 0; i < 40; i++) { const d = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.12), mat('#F5E6B8')); d.rotation.x = -Math.PI / 2; d.position.set(x0 - 40 + i * 2, 0.03, rz); g.add(d); }
    // fence along the road and a gravel lane
    for (let i = 0; i < 15; i++) { const px = x0 - 14 + i * 2; g.add(box(0.12, 0.8, 0.12, loc === 'veg' ? '#FFF9F0' : '#8E6A4E', px, 0.4, ROAD.z0 - 0.5)); if (i < 14) for (const y of [0.35, 0.62]) g.add(box(2, 0.07, 0.06, loc === 'veg' ? '#FFF9F0' : '#A47A55', px + 1, y, ROAD.z0 - 0.5)); }
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), mat('#E3CFA2')); lane.rotation.x = -Math.PI / 2; lane.position.set(x0, 0.015, 3.9); g.add(lane);
    for (let k = 0; k < 46; k++) { const ang = rnd() * Math.PI * 2, d = 17 + rnd() * 18, tx = x0 + Math.cos(ang) * d * 1.2, tz = FIELD_Z + Math.sin(ang) * d - 4; if (tz > 3.4 && tz < 9.8) continue; g.add(tree(tx, tz, 0.8 + rnd() * 0.7)); }
    if (loc === 'farm') {   // a barn and a silo behind the rows
      const barn = new THREE.Group(); barn.add(box(4, 2.4, 3, '#E9A9A0', 0, 1.2, 0)); const roof = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 3.2, 3, 1, false), mat('#3D5A40')); roof.rotation.z = Math.PI / 2; roof.rotation.y = Math.PI / 2; roof.position.set(0, 2.6, 0); roof.scale.set(1, 1, 0.55); barn.add(roof);
      barn.add(box(1.4, 1.6, 0.05, '#FFF9F0', 0, 0.8, 1.53)); barn.position.set(x0 - 9.5, 0, -8.5); g.add(barn);
      g.add(cyl(0.9, 0.9, 4.2, '#C8E0E8', x0 - 6.6, 2.1, -9.4, 12)); g.add(mesh(new THREE.ConeGeometry(1.0, 0.9, 12), mat('#3D5A40'), x0 - 6.6, 4.6, -9.4));
    } else {   // a picket fence around the garden and a little tool shed
      for (const [x1, z1, x2, z2] of [[-8, -7, 8, -7], [-8, -7, -8, 1.6], [8, -7, 8, 1.6]]) { const n = Math.round(Math.hypot(x2 - x1, z2 - z1) / 0.6); for (let i = 0; i <= n; i++) g.add(box(0.1, 0.6, 0.06, '#FFF9F0', x0 + x1 + (x2 - x1) * i / n, 0.3, z1 + (z2 - z1) * i / n)); }
      const sh = new THREE.Group(); sh.add(box(1.8, 1.6, 1.4, '#B7D4B5', 0, 0.8, 0)); sh.add(box(2.1, 0.14, 1.7, '#F7C5C5', 0, 1.68, 0)); sh.add(box(0.6, 1.0, 0.05, '#8E6A4E', 0, 0.5, 0.71)); sh.position.set(x0 - 9.6, 0, -5.2); g.add(sh);
    }
    return g;
  }
  // field units: a raised bed (Vegetable Garden) or a long ploughed row (Farm)
  function unitMesh(loc) {
    const g = new THREE.Group();
    if (loc === 'veg') { g.add(box(3.5, 0.34, 3.5, '#A97C50', 0, 0.17, 0)); g.add(box(3.2, 0.06, 3.2, '#7A5A3E', 0, 0.35, 0)); }
    else { g.add(box(ROW_N * ROW_STEP + 0.4, 0.14, 0.9, '#9A7452', 0, 0.07, 0)); for (const dz of [-0.24, 0, 0.24]) g.add(box(ROW_N * ROW_STEP + 0.3, 0.04, 0.06, '#7A5A3E', 0, 0.16, dz)); }
    return g;
  }
  function label(text, y) { try { const s = W.textSprite(text, { h: 0.34 }); s.position.y = y; return s; } catch (_) { return new THREE.Group(); } }
  function objMesh(k) {
    const g = new THREE.Group();
    if (k === 'kitchen') { g.add(box(2.2, 0.9, 0.9, '#FFF9F0', 0, 0.45, 0)); g.add(box(2.3, 0.08, 1.0, '#A97C50', 0, 0.94, 0)); for (const x of [-1.05, 1.05]) g.add(cyl(0.05, 0.05, 1.5, '#8E6A4E', x, 1.6, 0.42, 6));
      for (let i = 0; i < 6; i++) g.add(box(0.4, 0.06, 1.2, i % 2 ? '#FFF9F0' : '#F7C5C5', -1.0 + i * 0.4, 2.3, 0.15)); g.add(cyl(0.22, 0.18, 0.3, '#B7D4B5', -0.5, 1.13, 0, 10)); g.add(cyl(0.16, 0.16, 0.24, '#F5D07A', 0.4, 1.1, 0, 10)); g.add(label('Kitchen Stand', 2.9)); }
    if (k === 'windmill') { g.add(cyl(0.7, 1.1, 3.6, '#FFF9F0', 0, 1.8, 0, 8)); g.add(mesh(new THREE.ConeGeometry(0.95, 0.9, 8), mat('#3D5A40'), 0, 4.05, 0)); g.add(box(0.5, 0.9, 0.05, '#8E6A4E', 0, 0.45, 1.0));
      const hub = new THREE.Group(); hub.position.set(0, 3.5, 0.9); for (let i = 0; i < 4; i++) { const s = box(0.34, 1.7, 0.04, '#F5D07A', 0, 0.95, 0); const a = new THREE.Group(); a.rotation.z = i * Math.PI / 2; a.add(s); hub.add(a); } hub.add(ball(0.14, '#8E6A4E', 0, 0, 0)); hub.userData.spin = 1.2; g.add(hub); g.add(label('Windmill', 5.0)); }
    if (k === 'baler') { g.add(box(1.6, 0.8, 0.9, '#F5D07A', 0, 0.55, 0)); for (const x of [-0.6, 0.6]) for (const z of [-0.45, 0.45]) { const w = cyl(0.22, 0.22, 0.1, '#3D5A40', x, 0.22, z, 10); w.rotation.x = Math.PI / 2; g.add(w); }
      g.add(box(0.9, 0.55, 0.6, '#E3C878', 1.3, 0.28, 0)); g.add(box(0.06, 0.56, 0.62, '#B5651D', 1.1, 0.28, 0)); g.add(box(0.06, 0.56, 0.62, '#B5651D', 1.5, 0.28, 0)); g.add(label('Hay Baler', 1.6)); }
    if (k === 'mill') { g.add(box(1.6, 0.5, 1.2, '#A97C50', 0, 0.25, 0)); g.add(cyl(0.55, 0.55, 0.3, '#E9DFCF', 0, 0.65, 0, 14)); g.add(cyl(0.45, 0.45, 0.26, '#D8CFC0', 0, 0.93, 0, 14));
      for (const x of [-0.75, 0.75]) g.add(box(0.12, 1.4, 0.12, '#8E6A4E', x, 1.0, 0)); g.add(box(1.7, 0.12, 0.14, '#8E6A4E', 0, 1.7, 0)); g.add(cyl(0.16, 0.14, 0.34, '#F5D07A', 0.55, 0.67, 0.45, 8)); g.add(label('Press Mill', 2.3)); }
    if (k === 'kettle') { g.add(box(1.3, 0.7, 0.8, '#B7D4B5', 0, 0.5, 0)); for (const x of [-0.5, 0.5]) { const w = cyl(0.22, 0.22, 0.08, '#8E6A4E', x, 0.22, 0.44, 10); w.rotation.x = Math.PI / 2; g.add(w); }
      g.add(cyl(0.38, 0.3, 0.42, '#C8E0E8', 0, 1.06, 0, 12)); for (let i = 0; i < 5; i++) g.add(ball(0.08, '#FFF6D8', -0.2 + i * 0.1, 1.32, (i % 2) * 0.1 - 0.05)); for (const x of [-0.6, 0.6]) g.add(cyl(0.04, 0.04, 1.3, '#FFF9F0', x, 1.3, 0, 6));
      for (let i = 0; i < 4; i++) g.add(box(0.33, 0.05, 1.0, i % 2 ? '#FFF9F0' : '#F7C5C5', -0.5 + i * 0.33, 1.95, 0)); g.add(label('Popcorn Kettle', 2.5)); }
    if (k === 'wheel') { g.add(box(1.2, 0.12, 0.5, '#A97C50', 0, 0.3, 0)); for (const x of [-0.45, 0.45]) g.add(box(0.1, 0.6, 0.1, '#8E6A4E', x, 0.15, 0)); g.add(box(0.08, 0.9, 0.08, '#8E6A4E', 0.2, 0.75, 0));
      const wh = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 16), mat('#8E6A4E')); wh.position.set(0.2, 1.1, 0.1); wh.userData.spin = 0.8; g.add(wh); for (let i = 0; i < 4; i++) { const sp = box(0.03, 0.82, 0.03, '#A97C50', 0, 0, 0); sp.rotation.z = i * Math.PI / 4; wh.add(sp); }
      g.add(ball(0.18, '#FFFFFF', -0.35, 0.55, 0)); g.add(box(1.5, 0.08, 1.0, '#B7D4B5', 0, 1.9, 0)); for (const x of [-0.7, 0.7]) g.add(box(0.08, 1.9, 0.08, '#8E6A4E', x, 0.95, -0.4)); g.add(label('Spinning Wheel', 2.4)); }
    if (k === 'tractor') { g.add(box(1.2, 0.55, 0.8, '#F5D07A', 0.15, 0.62, 0)); g.add(box(0.6, 0.6, 0.75, '#F5D07A', -0.4, 1.1, 0)); g.add(box(0.62, 0.06, 0.8, '#3D5A40', -0.4, 1.44, 0)); g.add(cyl(0.05, 0.05, 0.5, '#3D5A40', 0.5, 1.1, 0.2, 6));
      for (const z of [-0.45, 0.45]) { const r = cyl(0.42, 0.42, 0.22, '#3D5A40', -0.4, 0.42, z, 12); r.rotation.x = Math.PI / 2; g.add(r); const f = cyl(0.24, 0.24, 0.16, '#3D5A40', 0.6, 0.24, z, 10); f.rotation.x = Math.PI / 2; g.add(f); } }
    if (k === 'scarecrow') { g.add(cyl(0.05, 0.05, 1.7, '#8E6A4E', 0, 0.85, 0, 6)); g.add(box(1.2, 0.06, 0.06, '#8E6A4E', 0, 1.25, 0)); g.add(box(0.6, 0.6, 0.3, '#F7C5C5', 0, 1.1, 0)); g.add(ball(0.22, '#E3C878', 0, 1.6, 0));
      g.add(mesh(new THREE.ConeGeometry(0.3, 0.3, 8), mat('#A97C50'), 0, 1.86, 0)); g.add(cyl(0.36, 0.36, 0.03, '#A97C50', 0, 1.73, 0, 10)); for (const x of [-0.62, 0.62]) g.add(ball(0.08, '#E3C878', x, 1.22, 0)); }
    if (k === 'greenhouse') { const gl = { transparent: true, opacity: 0.38, flatShading: false }; g.add(box(3.6, 1.6, 2.6, '#C8E0E8', 0, 0.8, 0, gl));
      const r1 = box(3.7, 0.05, 1.6, '#C8E0E8', 0, 1.9, -0.62, gl); r1.rotation.x = 0.5; g.add(r1); const r2 = box(3.7, 0.05, 1.6, '#C8E0E8', 0, 1.9, 0.62, gl); r2.rotation.x = -0.5; g.add(r2);
      for (const x of [-1.8, -0.6, 0.6, 1.8]) for (const z of [-1.3, 1.3]) g.add(box(0.06, 1.6, 0.06, '#FFF9F0', x, 0.8, z)); g.add(box(3.7, 0.06, 0.06, '#FFF9F0', 0, 2.25, 0));
      for (let i = 0; i < 6; i++) g.add(ball(0.22, '#8FBF7A', -1.2 + (i % 3) * 1.2, 0.3, i < 3 ? -0.6 : 0.6)); g.add(label('Greenhouse', 2.8)); }
    return g;
  }
  // crop models: shape × stage (0 planted · 1 sprout · 2 growing · 3 ripe)
  function cropMesh(sp, st) {
    const c = CROPS[sp], g = new THREE.Group(), L = c.color, Fc = c.fruitC, glow = c.glow || 0, fo = glow ? { emissive: Fc, emissiveIntensity: 0.18 * glow } : {};
    if (st === 0) { g.add(ball(0.14, '#8A6545', 0, 0.06, 0)); g.add(ball(0.05, '#9CC49A', 0, 0.16, 0)); return g; }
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
    for (const loc of FIELD_IDS) { const r = roots[loc] = new THREE.Group(); r.add(terrain(loc)); W.scene.add(r); dyn[loc] = { group: new THREE.Group(), crops: new Map(), sig: '', spin: [] }; r.add(dyn[loc].group); }
    W.frameHooks.push((dt) => { const loc = here(); if (loc) for (const o of dyn[loc].spin) o.rotation.z += o.userData.spin * dt; });   // windmill sails, spinning wheel
  }
  const dropM = () => mat('#A8D2E0', { emissive: '#A8D2E0', emissiveIntensity: 0.25 });
  // rebuild the place's units/pieces when they change; crops refresh by stage
  function sync(loc) {
    const d = dyn[loc]; if (!d) return; const f = F(loc); roots[loc].visible = true;
    if (!f) { d.group.clear(); d.sig = ''; return; }
    const sig = JSON.stringify([f.units, f.objs]);
    if (sig !== d.sig) { d.sig = sig; d.group.clear(); d.crops.clear();
      f.units.forEach((u) => { const m = unitMesh(loc); m.position.set(u.x, 0, u.z); d.group.add(m); });
      for (const [k, o] of Object.entries(f.objs)) { const m = objMesh(k); m.position.set(o.x, 0, o.z); m.userData.obj = k; d.group.add(m); }
      d.spin = []; d.group.traverse((o) => { if (o.userData.spin) d.spin.push(o); }); }
    const t = now(); const live = new Set();
    for (const s of allSpots(loc)) { const p = f.spots[s.key]; if (!p) continue; live.add(s.key); const st = stage(p, t), key2 = p.sp + st + (st === 0 ? 'd' : '');
      let e = d.crops.get(s.key); if (e && e.k === key2 && e.x === s.x && e.z === s.z) continue; if (e) d.group.remove(e.g);
      const g = new THREE.Group(); g.add(cropMesh(p.sp, st)); g.position.set(s.x, loc === 'veg' ? 0.38 : 0.16, s.z);
      if (st === 0) { const dr = ball(0.07, '#A8D2E0', 0, 0.55, 0); dr.material = dropM(); g.add(dr); }   // needs water: tap it
      if (st === 3) g.add(ball(0.05, '#F5D07A', 0.1, CROPS[p.sp].shape === 'sunflower' || CROPS[p.sp].shape === 'corn' ? 1.6 : 0.8, 0, { emissive: '#F5D07A', emissiveIntensity: 0.6 }));
      d.group.add(g); d.crops.set(s.key, { g, k: key2, x: s.x, z: s.z }); }
    for (const [k, e] of d.crops) if (!live.has(k)) { d.group.remove(e.g); d.crops.delete(k); }
  }
  // the tractor drives along a row when a whole row is planted (Farm look)
  function tractorRun(loc, ui) {
    const f = F(loc), u = f.units[ui], d = dyn[loc]; if (!u || !d) return; const tr = d.group.children.find((o) => o.userData.obj === 'tractor'); if (!tr) return;
    const home = { x: f.objs.tractor.x, z: f.objs.tractor.z }, x0 = u.x - ROW_N * ROW_STEP / 2 - 0.8, x1 = u.x + ROW_N * ROW_STEP / 2 + 0.8; let t = 0;
    const hook = (dt) => { t += dt; const k = Math.min(1, t / 2.2); tr.position.set(x0 + (x1 - x0) * k, 0, u.z - 0.75); if (k >= 1) { tr.position.set(home.x, 0, home.z); W.frameHooks.splice(W.frameHooks.indexOf(hook), 1); } };
    W.frameHooks.push(hook);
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
    if (moving) { const m = moving; moving = null; hideMoveChip(); if (moveTo(loc, m, x, z)) { ctx.save(); sync(loc); ctx.toast(`Moved · ${m.obj ? OBJ_NAME[m.obj] : FIELDS[loc].unit}`); } return true; }
    const n = nearest(loc, x, z); if (!n) { closePicker(); return false; }
    if (long && (n.spot || n.unit != null)) { const ui = n.spot ? n.spot.ui : n.unit; ctx.openPanel('funit', { loc, ui }); return true; }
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
  function tap(sx, sy, long) { const loc = here(); if (!loc) return false; const g = groundXZ(sx, sy); if (!g) return true; tapAt(loc, g[0], g[1], long); return true; }
  // the seed picker: a compact strip at the bottom; picking plants and closes it, so the beds stay in view
  function openPicker(loc, s) {
    closePicker(); const have = cropsAt(loc).filter((sp) => seedHave(loc, sp) > 0);
    const el = document.createElement('div'); el.id = 'fpick'; el.className = 'fpick';
    const fill = loc === 'farm' ? 'Plant the whole row (tractor)' : 'Plant the whole bed';
    el.innerHTML = have.length ? `<div class="fpick-row">${have.map((sp) => `<button class="fpick-seed" data-fpick="${sp}">${ctx.itemSvg(cropSeed(sp))}<b>${CROPS[sp].name}</b><small>×${seedHave(loc, sp)}</small></button>`).join('')}</div>
      <label class="fpick-fill"><input type="checkbox" data-ffill ${(S.fieldFill ?? (loc === 'farm')) ? 'checked' : ''}/> ${fill}</label><button class="fpick-x" data-fpick-x aria-label="Close">×</button>`
      : `<div class="fpick-empty">No seeds here yet · <button class="btn btn-primary sm" data-fpick-mkt>Buy seeds in this Market</button></div><button class="fpick-x" data-fpick-x aria-label="Close">×</button>`;
    picker = { loc, s, el }; document.getElementById('ui').appendChild(el); ctx.fillIcons(el);
    el.addEventListener('click', (e) => { e.stopPropagation();
      if (e.target.closest('[data-fpick-x]')) return closePicker();
      if (e.target.closest('[data-fpick-mkt]')) { closePicker(); return ctx.openPanel('fmarket'); }
      const ff = e.target.closest('[data-ffill]'); if (ff) { S.fieldFill = ff.checked; return; }
      const b = e.target.closest('[data-fpick]'); if (!b) return; const sp = b.dataset.fpick, fillAll = el.querySelector('[data-ffill]')?.checked; closePicker();
      let n = 0; if (fillAll) { for (let k = 0; k < unitN(loc); k++) if (plant(loc, s.ui + ':' + k, sp, n > 0)) n++; } else if (plant(loc, s.key, sp)) n = 1;
      if (n) { ctx.toast(`Planted ${n} ${CROPS[sp].name} · tap each one to water it`); if (fillAll && loc === 'farm') tractorRun(loc, s.ui); }
      ctx.save(); ctx.hud(); sync(loc); });
  }
  function closePicker() { picker?.el.remove(); picker = null; }
  function showMoveChip(text) { hideMoveChip(); const el = document.createElement('div'); el.id = 'fmove'; el.className = 'fmove'; el.innerHTML = `<span>${text}</span><button data-fmove-x>Cancel</button>`; el.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); moving = null; hideMoveChip(); }); document.getElementById('ui').appendChild(el); }
  function hideMoveChip() { document.getElementById('fmove')?.remove(); }
  function startMove(loc, what) { moving = what; ctx.closePanel(); showMoveChip(`Tap where the ${what.obj ? OBJ_NAME[what.obj] : FIELDS[loc].unit} should go`); }

  // ---------- panels ----------
  const coin = ctx.coin, wood = ctx.woodTag;
  const price = (p) => `${coin(p.coins)}${p.wood ? ' + ' + wood(p.wood) : ''}`;
  const tierLbl = (t) => PLANT_TIERS[t].label;
  function marketHTML(loc) {
    const f = F(loc), Fd = FIELDS[loc], rows = [];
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
    rows.push('</div><div class="sec-title">Helpers · 1 hour each</div><div class="list">');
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
    const rec = CROP_IDS.filter((sp) => CROPS[sp].make?.st === st && CROPS[sp].loc === loc).map((sp) => { const m = CROPS[sp].make, inId = cropItem(sp), have = bag(loc)[inId] || 0, known = unlocked(sp) || have > 0;
      if (!known) return `<div class="row locked"><div class="ico">${ctx.itemSvg(m.item)}</div><div class="meta"><b>${ITEMS[m.item].name}</b><small>Needs the ${CROPS[sp].name} card</small></div></div>`;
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
  function pieceHTML(loc, k) {
    const starter = STARTER.has(k);
    return `<p class="muted" style="margin:2px 4px 8px">${k === 'greenhouse' ? 'Crops planted in the Vegetable Garden grow 25% faster.' : k === 'scarecrow' ? 'A cheerful scarecrow keeping watch over the beds.' : k === 'tractor' ? 'Drives down a row whenever you plant the whole row.' : ''}</p>
      <div class="ts-actions"><button class="btn btn-primary" data-fmove-obj="${k}">Move</button>${starter ? '' : `<button class="btn btn-blush" data-fremove="${k}">${k === 'scarecrow' ? 'Put away (back to the Bag)' : `Demolish (refund ${Math.round(GREENHOUSE.coins / 2)} coins)`}</button>`}</div>${starter ? '<p class="muted" style="margin-top:8px">It came with this place, so it can be moved but not demolished.</p>' : ''}`;
  }
  function unitHTML(loc, ui) {
    const f = F(loc), extra = ui >= FIELDS[loc].start, n = Object.keys(f.spots).filter((k) => +k.split(':')[0] === ui).length;
    return `<p class="muted" style="margin:2px 4px 8px">${n} of ${unitN(loc)} spots planted. Tap an empty spot to plant, a plant with a water drop to water it, and a ripe one to harvest.</p>
      <div class="ts-actions"><button class="btn btn-primary" data-fmove-unit="${ui}">Move this ${FIELDS[loc].unit}</button>${extra ? `<button class="btn btn-blush" data-funit-remove="${ui}">Demolish (half price back)</button>` : ''}</div>${extra ? '' : '<p class="muted" style="margin-top:8px">A starter ' + FIELDS[loc].unit + ': it can be moved but not demolished.</p>'}`;
  }
  const panels = {
    fmarket: () => { const loc = here() || 'veg'; return { t: `Market · ${FIELDS[loc].short}`, b: marketHTML(loc) }; },
    fbag: () => { const loc = here() || 'veg'; return { t: `${FIELDS[loc].short} Bag`, b: bagHTML(loc) }; },
    fmake: () => { const loc = here() || 'veg'; return { t: `Make · ${FIELDS[loc].short}`, b: makeHTML(loc) }; },
    fstation: () => { const a = ctx.panelArg(); return { t: STATIONS[a.st].name, b: stationHTML(a.loc, a.st) }; },
    fpiece: () => { const a = ctx.panelArg(); return { t: OBJ_NAME[a.k], b: pieceHTML(a.loc, a.k) }; },
    funit: () => { const a = ctx.panelArg(); return { t: `${FIELDS[a.loc].unit === 'bed' ? 'Raised bed' : 'Row'} ${a.ui + 1}`, b: unitHTML(a.loc, a.ui) }; },
  };
  function onPanelClick(e) {
    const loc = here(); if (!loc) return false; const q = (s) => e.target.closest(s); let b, ok = false;
    if ((b = q('[data-fbuy]'))) { ok = buySeeds(loc, b.dataset.fbuy, +b.dataset.n); if (ok) ctx.sfx('buy'); }
    else if ((b = q('[data-fodds]'))) { const t = b.dataset.fodds; ctx.toast(`${PLANT_TIERS[t].label} cards: ${ctx.tierOdds(t).toFixed(2)}% of each pack card`); return true; }
    else if (q('[data-fpacks]')) { ctx.openPanel('market', 'packs'); return true; }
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
    else if ((b = q('[data-fmove-obj]'))) { startMove(loc, { obj: b.dataset.fmoveObj }); return true; }
    else if ((b = q('[data-fmove-unit]'))) { startMove(loc, { unit: +b.dataset.fmoveUnit }); return true; }
    else if ((b = q('[data-fremove]'))) { ok = remove(loc, b.dataset.fremove); if (ok) { ctx.closePanel(); ctx.toast(b.dataset.fremove === 'scarecrow' ? 'The Scarecrow is in your Bag' : 'Greenhouse demolished'); } }
    else if ((b = q('[data-funit-remove]'))) { ok = removeUnit(loc, +b.dataset.funitRemove); if (ok) ctx.closePanel(); }
    else return false;
    if (ok) { ctx.save(); ctx.hud(); sync(loc); } ctx.renderPanel(); return true;
  }
  // ---------- ticks ----------
  let lastWork = 0;
  function tick() {
    const t = now();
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
  return { install, buildScenes, sync, tap, tapAt, tick, panels, onPanelClick, onBought, closePicker, here, owned,
    api: { plant, water, harvest, startMake, collect, collectAll, buySeeds, buyUnit, buyPiece, remove, moveTo, hire, workStep, stage, allSpots, spotXZ, F, growMs, nearest } };
}
