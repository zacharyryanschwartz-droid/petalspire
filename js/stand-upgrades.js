// Processing stand upgrades for more working spots. Every stand is described by one entry in data.js PROCESS_UPGRADES.
import { PROCESS_UPGRADES, PROCESS_ADDED_SLOTS, PROCESS_UPGRADE_S } from './data.js';

export function createStandUpgrades(g) {
  const def = (k) => (Object.hasOwn(PROCESS_UPGRADES, k ?? '') ? PROCESS_UPGRADES[k] : null);
  const has = (k) => !!def(k);
  const tiers = (k) => def(k)?.added ?? PROCESS_ADDED_SLOTS;
  const max = (k) => tiers(k).length;
  const level = (k) => {
    const v = g.state().procLv?.[k];
    return Number.isInteger(v) && v >= 1 ? Math.min(v, max(k)) : 1;
  };
  const count = (k, lv = level(k)) => def(k).base + tiers(k)[lv - 1];
  const effect = (k, lv) => `${count(k, lv)} ${def(k)?.unit || 'working spots'}`;

  // Keep every saved job. A level missing from an older save means the original number of spots.
  function fit(k) {
    const S = g.state(), d = def(k);
    const a = Array.isArray(S[d.slotKey]) ? S[d.slotKey] : [];
    while (a.length < count(k)) a.push(null);
    while (a.length > count(k) && !a[a.length - 1]) a.pop();
    S[d.slotKey] = a;
  }
  function load() {
    const S = g.state();
    if (!S.procLv || typeof S.procLv !== 'object' || Array.isArray(S.procLv)) delete S.procLv;
    for (const k of Object.keys(PROCESS_UPGRADES)) {
      if (S.procLv && Object.hasOwn(S.procLv, k)) S.procLv[k] = level(k);
      fit(k);
    }
  }
  function reset(k) {
    if (!has(k)) return;
    const S = g.state(), d = def(k);
    if (S.procLv) delete S.procLv[k];
    if (S.upg) delete S.upg[k];
    S[d.slotKey] = Array(d.base).fill(null);
  }
  function apply(k, to) {
    const S = g.state(), d = def(k);
    const lv = Math.min(max(k), Math.max(level(k), Number.isInteger(to) ? to : level(k)));
    (S.procLv ||= {})[k] = lv;
    (S.stats.buildingUps ||= {})[k] = lv;
    fit(k);
    g.changed?.(k);
    if (g.offline()) return;   // the game saves and redraws once the offline catch-up is over
    g.writeSave(); g.hud(); g.redraw();
    const o = g.world()[k];
    if (o?.visible && o.position?.clone) g.world().poof?.(o.position.clone().setY(1.0), '#F5D07A', 18, 1.6);
    g.toast(`✨ ${d.name} upgraded to Lv${lv} · ${effect(k, lv)}`);
  }
  function buy(k) {
    const S = g.state(), d = def(k);
    if (!d || !S[d.built] || g.building[k] || g.consLeft(k) > 0) return false;
    if (S.upg?.[k]) { sync(k); return false; }   // one upgrade at a time
    const lv = level(k);
    if (lv >= max(k) || S.upg?.[k]) return false;
    const cost = d.cost[lv - 1];
    if (!(S.coins >= cost)) { g.toast(`Need ${g.fmtC(Math.max(0, cost - S.coins))} more coins to upgrade the ${d.name}`); return false; }
    S.coins -= cost;
    g.startUpg(k, lv + 1, () => apply(k, lv + 1));
    return true;
  }
  // Complete upgrades whose time is up (also during offline worker catch-up). Only processing stands are touched.
  function sync(only) {
    const S = g.state();
    for (const k of only ? [only] : Object.keys(PROCESS_UPGRADES)) {
      const u = S.upg?.[k];
      if (u && g.now() >= u.start + u.ms) { delete S.upg[k]; apply(k, u.to); }
    }
  }
  const seconds = (k, to) => (def(k)?.times ?? PROCESS_UPGRADE_S)[to - 2];
  function panel(k, body) {
    if (!has(k) || !body) return;
    const S = g.state(), d = def(k);
    if (!S[d.built] || g.consLeft(k) > 0) return;
    const slots = [...body.children].find((e) => e.classList.contains('tslots'));
    if (slots) slots.insertAdjacentHTML('afterend', g.html(k));
    else body.insertAdjacentHTML('beforeend', g.html(k));
    if (k === 'teastand' && S.teas.length > 2) for (const b of body.querySelectorAll('[data-act="brew-tea"]'))
      if (b.textContent.includes('Both teapots are busy')) b.textContent = '🫖 All teapots are busy';
  }
  function place(root) {
    for (const c of root.querySelectorAll('.upg-card')) {
      if (c.parentElement !== root) continue;
      const k = c.dataset.upg || c.dataset.upgt;
      if (!has(k)) continue;
      const slots = [...root.children].find((e) => e.classList.contains('tslots'));
      if (slots) slots.after(c);
    }
  }
  return { def, has, max, level, count, effect, fit, load, reset, apply, buy, sync, seconds, panel, place };
}

// The 3D models keep their two displays. On an upgraded stand, show finished goods first when needed,
// so a finished item in an added spot is still visible in the garden.
export function processDisplay(slots) {
  if (slots.length <= 2) return slots;
  const shown = slots.slice(0, 2);
  for (const s of slots.slice(2)) {
    if (!s) continue;
    let i = shown.findIndex((x) => !x);
    if (i < 0 && s.done) i = shown.findIndex((x) => !x.done);
    if (i >= 0) shown[i] = s;
  }
  return shown;
}
