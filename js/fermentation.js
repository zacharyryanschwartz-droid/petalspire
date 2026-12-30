// ---------------- Orchard cider + the Fermentation Stand ----------------
// The Orchard Oil Press presses apples into cider; the Orchard-only Fermentation Stand turns cider into hard cider.
// Every price, time and cost below is a PROPOSAL: Zac approves prices and timing before this ships.
import { ITEMS, PRESS, TREES, PLANT_TIERS, SELL_ORDER } from './data.js';

export const CIDER = {
  slots: 2,   // pressed in the Orchard Oil Press's own 2 presses (slot counts are left to the stand-slots work)
  recipes: [
    // n = fruit per jug, s = press time (s), sell = Orchard Stand price
    { id: 'applecider', name: 'Apple Cider', src: 'apple', in: 'fruit_apple', n: 4, s: 45, sell: 34, color: '#E8B44A' },
    { id: 'crystalcider', name: 'Crystal Apple Cider', src: 'crystalapple', in: 'fruit_crystalapple', n: 2, s: 160, sell: 320, color: '#CFEAFF', glow: 3 },
  ],
};
export const FERMENT = {
  slots: 2,
  coins: 1200,   // Build-menu price (paid when placed)
  wood: 25,      // Wood to build it
  buildS: 3600,  // construction time (s), like the Tea Stand
  recipes: [
    // n = jugs of cider per bottle, s = ferment time (s), sell = Orchard Stand price
    { id: 'applehard', name: 'Hard Apple Cider', src: 'apple', in: 'cider_applecider', n: 1, s: 240, sell: 68, color: '#D9A441' },
    { id: 'crystalhard', name: 'Hard Crystal Apple Cider', src: 'crystalapple', in: 'cider_crystalcider', n: 1, s: 720, sell: 640, color: '#BFE3FF', glow: 3 },
  ],
};

const ordOf = (id) => PLANT_TIERS[TREES[id].tier].order;
for (const r of CIDER.recipes) {
  r.item = 'cider_' + r.id; r.only = 'orchard'; r.kind = 'cider'; r.icon = 'ciderjug'; r.raw = r.n * ITEMS[r.in].sell; r.o = ordOf(r.src);
  ITEMS[r.item] = { name: r.name, sell: r.sell, icon: ['ciderjug', r.color], craft: true, glow: r.glow || TREES[r.src].glow || 0 };
  if (!PRESS.recipes.includes(r)) PRESS.recipes.push(r);   // the Orchard Oil Press lists cider next to its oils
}
for (const r of FERMENT.recipes) {
  r.item = 'hard_' + r.id; r.kind = 'hard'; r.icon = 'hardbottle'; r.raw = r.n * ITEMS[r.in].sell; r.o = ordOf(r.src);
  ITEMS[r.item] = { name: r.name, sell: r.sell, icon: ['hardbottle', r.color], craft: true, glow: r.glow || TREES[r.src].glow || 0 };
}
const isCiderId = (id) => typeof id === 'string' && (id.startsWith('cider_') || id.startsWith('hard_'));
// SELL_ORDER is built when data.js loads, before these items exist: add them, then re-sort the same way
const kindRank = (id) => ['oil_', 'press_', 'jar_', 'hard_', 'cider_', 'prod_', 'tea_', 'tinc_', 'hydro_', 'dried_', 'fruit_', 'crop_', 'flower_', 'bag', 'seed_', 'fseed_'].findIndex((p) => id.startsWith(p));
for (const id of Object.keys(ITEMS)) if (isCiderId(id) && !SELL_ORDER.includes(id)) SELL_ORDER.push(id);
SELL_ORDER.sort((a, b) => kindRank(a) - kindRank(b) || ITEMS[b].sell - ITEMS[a].sell || (a.startsWith('tinc_g') ? -1 : 1));
export const isCider = isCiderId;
