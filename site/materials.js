// Raw materials: the recipe per unit, what tomorrow's bake needs, and the pantry check.
// Every amount is held in whole grams, so totals are exact.
//   OK                      stock covers the need with 20% or more to spare
//   Low Buffer              stock covers the need, with less than 20% to spare
//   Order / Restock Needed  stock is below the need; order the shortfall, rounded up to 0.1 kg
import { PRODUCTS, WAVES, INGREDIENTS, RECIPES, planTomorrow } from "./planner.js";

export { INGREDIENTS, RECIPES };

export const BUFFER_PCT = 20;

export const STATUS = {
  ok: { label: "OK", tone: "good" },
  low: { label: "Low Buffer", tone: "warn" },
  restock: { label: "Order / Restock Needed", tone: "bad" },
};

// Grams of each ingredient for a set of units per product ({ sourdough: 110, ... }).
export function gramsNeeded(units) {
  const grams = Object.fromEntries(INGREDIENTS.map((i) => [i.id, 0]));
  for (const p of PRODUCTS) {
    const n = units[p.id] || 0;
    if (!Number.isInteger(n) || n < 0) throw new Error(`${p.name}: units must be a whole number of 0 or more, got: ${n}`);
    for (const [ing, g] of Object.entries(RECIPES[p.id])) grams[ing] += n * g;
  }
  return grams;
}

export function stockGrams(stockKg, ingredient) {
  const v = stockKg ? stockKg[ingredient.id] : undefined;
  if (v === undefined || v === null || v === "") return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${ingredient.name}: stock must be 0 kg or more, got: ${v}`);
  return Math.round(n * 1000);
}

export function checkOne(needG, haveG) {
  if (haveG < needG) return { status: "restock", restockKg: Math.ceil((needG - haveG) / 100) / 10 };
  if (haveG * 100 < needG * (100 + BUFFER_PCT)) return { status: "low", restockKg: 0 };
  return { status: "ok", restockKg: 0 };
}

// The pantry check for a plan from planTomorrow(): whole-day need, need per wave, status.
// usedGrams (optional): grams already taken from the stock today, e.g. by an emergency re-bake.
export function pantryCheck(plan, stockKg, usedGrams) {
  const day = gramsNeeded(Object.fromEntries(plan.items.map((i) => [i.id, i.bake])));
  const perWave = Object.fromEntries(
    WAVES.map((w) => [w.id, gramsNeeded(Object.fromEntries(plan.items.map((i) => [i.id, i.waves[w.id]])))]),
  );
  const rows = INGREDIENTS.map((ing) => {
    const haveG = Math.max(0, stockGrams(stockKg, ing) - ((usedGrams && usedGrams[ing.id]) || 0));
    const { status, restockKg } = checkOne(day[ing.id], haveG);
    return {
      id: ing.id,
      name: ing.name,
      needKg: day[ing.id] / 1000,
      waveKg: Object.fromEntries(WAVES.map((w) => [w.id, perWave[w.id][ing.id] / 1000])),
      stockKg: haveG / 1000,
      status,
      restockKg,
    };
  });
  const result = {
    rows,
    restockCount: rows.filter((r) => r.status === "restock").length,
    lowCount: rows.filter((r) => r.status === "low").length,
  };
  for (const r of rows) {
    result[`${r.id}NeedKg`] = r.needKg;
    result[`${r.id}Status`] = r.status;
    result[`${r.id}RestockKg`] = r.restockKg;
  }
  return result;
}

// Case entry: plan tomorrow, then check the pantry against it.
export function materialsFor({ tomorrow, today, stockKg }) {
  return pantryCheck(planTomorrow({ tomorrow, today }), stockKg);
}

// The ingredients to pull from the pantry for one batch (grams from a shift check-in), with
// what is in stock and any shortfall (rounded up to 0.1 kg).
export function pullList(usedGrams, stockKg) {
  return INGREDIENTS.filter((ing) => usedGrams[ing.id] > 0).map((ing) => {
    const haveG = stockGrams(stockKg, ing);
    const needG = usedGrams[ing.id];
    return { id: ing.id, name: ing.name, kg: needG / 1000, stockKg: haveG / 1000, shortKg: haveG >= needG ? 0 : Math.ceil((needG - haveG) / 100) / 10 };
  });
}

// ---------- kitchen stock alerts ----------
//   critical  an ingredient is at 0 kg, or cannot cover tomorrow's morning wave
//   warning   it covers the morning wave but not the whole day
// Blocked baked goods: the ingredient's stock is shared out over tomorrow's plan in menu order;
// whatever cannot be baked from it is blocked. incomingGrams (optional): stock arriving in time.
export const ALERT_LEVELS = { critical: { label: "Critical", rank: 2 }, warning: { label: "Warning", rank: 1 } };

export function kitchenAlerts(plan, stockKg, incomingGrams) {
  const day = gramsNeeded(Object.fromEntries(plan.items.map((i) => [i.id, i.bake])));
  const morning = gramsNeeded(Object.fromEntries(plan.items.map((i) => [i.id, i.waves.morning])));
  const alerts = [];
  const result = {};
  for (const ing of INGREDIENTS) {
    const have = stockGrams(stockKg, ing) + ((incomingGrams && incomingGrams[ing.id]) || 0);
    let level = null;
    if (have === 0 || have < morning[ing.id]) level = "critical";
    else if (have < day[ing.id]) level = "warning";
    result[`${ing.id}Alert`] = level;
    if (!level) continue;
    let left = have;
    const blocked = [];
    for (const p of PRODUCTS) {
      const grams = RECIPES[p.id][ing.id];
      if (!grams) continue;
      const planned = plan.items.find((i) => i.id === p.id).bake;
      const can = Math.min(planned, Math.floor(left / grams));
      left -= can * grams;
      blocked.push({ id: p.id, name: p.name, units: planned - can });
      result[`${ing.id}Blocks.${p.id}`] = planned - can;
    }
    const shortKg = have >= day[ing.id] ? 0 : Math.ceil((day[ing.id] - have) / 100) / 10;
    result[`${ing.id}ShortKg`] = shortKg;
    const hit = blocked.filter((b) => b.units > 0).map((b) => `${b.units} ${b.name.toLowerCase()}`);
    const what = have === 0 ? "out of stock" : level === "critical" ? "too low for the morning" : "too low for the full day";
    alerts.push({
      ingredient: ing.id,
      name: ing.name,
      level,
      haveKg: have / 1000,
      needKg: day[ing.id] / 1000,
      morningNeedKg: morning[ing.id] / 1000,
      shortKg,
      blocked,
      message: `${ing.name} ${what}${hit.length ? ` — blocks ${hit.join(", ")}` : ""}`,
    });
  }
  alerts.sort((a, b) => ALERT_LEVELS[b.level].rank - ALERT_LEVELS[a.level].rank);
  result.alerts = alerts;
  result.alertCount = alerts.length;
  result.topLevel = alerts.length ? alerts[0].level : null;
  return result;
}

// Case entry: plan tomorrow, then raise the kitchen alerts for it.
export function alertsFor({ tomorrow, today, stockKg }) {
  return kitchenAlerts(planTomorrow({ tomorrow, today }), stockKg);
}
