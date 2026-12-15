// v0.8.9: player-set priorities for hired workers. Pure helpers (no DOM, no game state) so the rules are easy to test.
// Each worker keeps an ordered list [{ id, on }]. A switched-on item is "prioritised": the worker walks down the switched-on
// items in order when it picks its next task. Switched-off items are simply not prioritised, so with everything off the worker
// behaves exactly as before this feature (random order). Nothing here gates a feature: it only orders work the worker already does.

export const WK_PRIO = {
  m: [   // Market Manager
    { id: 'orders', label: 'Fill orders first', note: 'Fills any order the Bag can complete before stocking, and keeps back what open orders still need. The Orders board keeps its own “Market Manager fills ready orders” switch.' },
    { id: 'variety', label: 'Most variety', note: 'Spreads different products across the stand, one at a time, so no single item takes every spot.' },
    { id: 'priciest', label: 'Most expensive first', note: 'Puts the highest-priced goods on the stand first.' },
    { id: 'make', label: 'Make products first', note: 'Runs the stands before the stock trip, and keeps raw fruit in the Bag while a stand here can turn it into something. Raw goods are only sold when nothing here can make them.' },
    { id: 'low', label: 'Restock low items', note: 'Tops up goods that are running low on the stand before adding anything new.' },
  ],
  g: [   // Gardener
    { id: 'harvest', label: 'Harvest ripe first', note: 'Goes to beds and trees with ripe crops before the others.' },
    { id: 'water', label: 'Water thirsty first', note: 'Goes to beds and trees that need water before the others.' },
    { id: 'replant', label: 'Replant empty beds', note: 'Goes to beds with empty spots (and seeds in the Bag to fill them) before the others.' },
  ],
};
export const LOW_AT = 4;   // “low” on the stand: 1 to 3 left

export const prioDefault = (role) => (WK_PRIO[role] || []).map((o) => ({ id: o.id, on: false }));
// Keeps a saved list valid: drops unknown ids and duplicates, adds options this build has but the save lacks (switched off, at the end).
export function prioNorm(role, list) {
  const known = new Set((WK_PRIO[role] || []).map((o) => o.id)), out = [], seen = new Set();
  for (const it of Array.isArray(list) ? list : []) { if (!it || !known.has(it.id) || seen.has(it.id)) continue; seen.add(it.id); out.push({ id: it.id, on: !!it.on }); }
  for (const o of WK_PRIO[role] || []) if (!seen.has(o.id)) out.push({ id: o.id, on: false });
  return out;
}
export const prioActive = (list) => (list || []).filter((x) => x.on).map((x) => x.id);
export function prioMove(list, from, to) {   // returns a new list with the item at from moved to to
  const out = list.map((x) => ({ ...x })); if (from < 0 || from >= out.length) return out;
  to = Math.max(0, Math.min(out.length - 1, to)); const [it] = out.splice(from, 1); out.splice(to, 0, it); return out;
}
export const prioLabel = (role, id) => (WK_PRIO[role] || []).find((o) => o.id === id)?.label || id;

// ---- Market Manager: task order. Tasks are 'orders' (fill ready orders), 'stand' (one stand to run) and 'stock' (the stock trip).
// Each switched-on option says which task kinds it wants first; the list is compared top-down, ties stay in the shuffled order.
const WANTS = { orders: ['orders'], make: ['stand'], low: ['stock'] };
export function mgrTaskOrder(tasks, active) {   // tasks: [{ kind, ... }] already shuffled → stable-sorted copy
  const opts = active.filter((a) => WANTS[a]);
  const key = (t) => opts.map((a) => (WANTS[a].includes(t.kind) ? 0 : 1));
  return tasks.map((t, i) => ({ t, i, k: key(t) })).sort((a, b) => { for (let j = 0; j < a.k.length; j++) if (a.k[j] !== b.k[j]) return a.k[j] - b.k[j]; return a.i - b.i; }).map((x) => x.t);
}
// ---- Market Manager: what goes on the stand. items: [{ id, have, price, on }] (have = Bag count after holding back orders, on = already on the stand),
// space = free stand spots, order = the shuffled default order. Returns [{ id, q }]. With none of variety / priciest / low switched on,
// this is the old behaviour: each item in turn, as many as fit.
export function stockPlan(items, space, active, order = items.map((x) => x.id)) {
  const rank = new Map(order.map((id, i) => [id, i])), by = active.filter((a) => a === 'variety' || a === 'priciest' || a === 'low');
  const st = items.filter((x) => x.have > 0).map((x) => ({ ...x, add: 0 })); st.sort((a, b) => rank.get(a.id) - rank.get(b.id));
  if (!by.length) { const out = []; for (const x of st) { const q = Math.min(space, x.have); if (q > 0) { out.push({ id: x.id, q }); space -= q; } } return out; }
  const cmp = (a, b) => {
    for (const o of by) {
      const an = a.on + a.add, bn = b.on + b.add;
      if (o === 'priciest' && a.price !== b.price) return b.price - a.price;
      if (o === 'variety' && an !== bn) return an - bn;
      if (o === 'low') { const al = an > 0 && an < LOW_AT, bl = bn > 0 && bn < LOW_AT; if (al !== bl) return al ? -1 : 1; if (al && an !== bn) return an - bn; }
    }
    return rank.get(a.id) - rank.get(b.id);
  };
  while (space > 0) { const c = st.filter((x) => x.have - x.add > 0).sort(cmp)[0]; if (!c) break; c.add++; space--; }
  const out = []; for (const x of st) if (x.add > 0) out.push({ id: x.id, q: x.add });
  return out.sort((a, b) => st.findIndex((x) => x.id === a.id) - st.findIndex((x) => x.id === b.id));
}
// ---- Gardener: order the beds and trees. units: [{ ripe, thirsty, empty, ... }] already shuffled → stable-sorted copy.
const G_FLAG = { harvest: 'ripe', water: 'thirsty', replant: 'empty' };
export function gardenerOrder(units, active) {
  const opts = active.filter((a) => G_FLAG[a]);
  return units.map((u, i) => ({ u, i })).sort((a, b) => { for (const o of opts) { const x = !!a.u[G_FLAG[o]], y = !!b.u[G_FLAG[o]]; if (x !== y) return x ? -1 : 1; } return a.i - b.i; }).map((x) => x.u);
}
