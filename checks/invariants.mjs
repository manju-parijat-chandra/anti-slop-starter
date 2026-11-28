// Check: rules that must hold for every plan, not just the cases.
// Sweeps every location, day, weather, event, sell-out and waste combination and checks that
//   - the morning, lunch and evening waves add up to the bake exactly, none below zero
//   - the raw materials per wave add up to the whole day's raw materials
// Sweeps the same-day re-bake over sell-out times, clock times and pantry levels and checks that
//   - it never suggests a negative amount or uses more of an ingredient than the pantry holds
//   - it suggests nothing for items that sold out at or after 11:30, or for waves already over
// Sweeps the 11:00 and 15:00 rolling check-ins over weather now, sell-outs, leftovers, pantry
// levels and locations, and checks that
//   - no batch is negative, none uses more of an ingredient than the pantry holds, and the
//     ingredients match the recipes; closing the day adds the waves up exactly
// Sweeps vendor ordering over lead times, ingredients and amounts, and checks that
//   - the chosen vendor arrives in time whenever any vendor can, and is the cheapest that can
//   - under 2 hours it is the nearest vendor; the saving is never negative; starter is never ordered
// Sweeps kitchen alerts over stock levels and checks that
//   - critical means 0 kg or less than the morning needs; no alert when the day is covered
//   - the units left unblocked never need more of the ingredient than is in stock
// Sweeps the daily briefing in both modes over locations, days, stock levels, deliveries and
// day logs, and checks that
//   - the three standard tasks come first, task ids are unique and links point at real tabs
//   - a critical task appears exactly when an ingredient is critical; the priority really has
//     the largest morning batch; sold + left = baked; every restock line and waste warning has a task
// Sweeps the seasonal forecast over weather factors and checks that
//   - the rain edge <= the projected revenue <= the sun edge
import { fileURLToPath } from "node:url";
import { PRODUCTS, DAYS, WEATHER, EVENTS, WAVES, LOCATIONS, INGREDIENTS, RECIPES, planTomorrow, splitWaves, locationFor, planSameDayRecovery, planRollingShift } from "../site/planner.js";
import { gramsNeeded, kitchenAlerts } from "../site/materials.js";
import { VENDORS, BASE_PRICE_CENTS, recommendVendorOrders, costCents } from "../site/vendors.js";
import { buildDailyBriefing } from "../site/briefing.js";

const LOGS = [
  null,
  { kind: "normal", log: (p) => ({ baked: p.weekday, leftover: Math.floor(p.weekday / 20), soldOutAt: null }) },
  { kind: "sold out early", log: (p) => ({ baked: p.weekday, leftover: 0, soldOutAt: "12:30" }) },
  { kind: "high waste", log: (p) => ({ baked: p.weekday, leftover: Math.ceil(p.weekday / 4), soldOutAt: null }) },
];
const MAX_PROBLEMS = 20;

function sweepPlans(split, problems) {
  let plans = 0;
  for (const location of Object.keys(LOCATIONS))
    for (const day of DAYS)
      for (const weather of Object.keys(WEATHER))
        for (const event of Object.keys(EVENTS))
          for (const scenario of LOGS) {
            const today = scenario ? Object.fromEntries(PRODUCTS.map((p) => [p.id, scenario.log(p)])) : {};
            const plan = planTomorrow({ tomorrow: { day, weather, event, location }, today });
            const shift = locationFor(location, day).waveShift;
            plans += 1;
            const where = `${location}, ${day}, ${weather}, ${event}, ${scenario ? scenario.kind : "no log"}`;
            const waveUnits = Object.fromEntries(WAVES.map((w) => [w.id, {}]));
            for (const item of plan.items) {
              const waves = split(item.id, item.bake, item.boosted, shift);
              const sum = WAVES.reduce((t, w) => t + waves[w.id], 0);
              if (sum !== item.bake) problems.push(`${where}: ${item.name} waves add up to ${sum}, the bake is ${item.bake}.`);
              for (const w of WAVES) {
                if (!(waves[w.id] >= 0)) problems.push(`${where}: ${item.name} ${w.label} wave is ${waves[w.id]}.`);
                waveUnits[w.id][item.id] = waves[w.id];
              }
            }
            const dayG = gramsNeeded(Object.fromEntries(plan.items.map((i) => [i.id, i.bake])));
            const waveG = WAVES.map((w) => gramsNeeded(waveUnits[w.id]));
            for (const ing of INGREDIENTS) {
              const sum = waveG.reduce((t, g) => t + g[ing.id], 0);
              if (sum !== dayG[ing.id]) problems.push(`${where}: ${ing.name} per wave adds up to ${sum} g, the day needs ${dayG[ing.id]} g.`);
            }
            if (problems.length > MAX_PROBLEMS) return plans;
          }
  return plans;
}

const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

function sweepRecovery(recover, problems) {
  let runs = 0;
  const stocks = [null, 0, 0.5, 2, 50];
  for (const location of Object.keys(LOCATIONS))
    for (const soldOut of [7 * 60, 10 * 60 + 30, 11 * 60 + 29, 11 * 60 + 30, 14 * 60])
      for (let now = 6 * 60; now <= 20 * 60; now += 45)
        for (const kgEach of stocks) {
          const today = Object.fromEntries(PRODUCTS.map((p) => [p.id, { baked: p.weekend, leftover: 0, soldOutAt: hhmm(soldOut) }]));
          const stockKg = kgEach === null ? undefined : Object.fromEntries(INGREDIENTS.map((i) => [i.id, kgEach]));
          const r = recover({ today, now: hhmm(now), day: "Saturday", location, stockKg });
          runs += 1;
          const where = `recovery at ${location}, sold out ${hhmm(soldOut)}, now ${hhmm(now)}, stock ${kgEach ?? "unlimited"} kg each`;
          for (const item of r.items) {
            if (item.lunch < 0 || item.evening < 0) problems.push(`${where}: ${item.name} re-bake is negative.`);
            if (soldOut >= 11 * 60 + 30 && item.lunch + item.evening > 0) problems.push(`${where}: ${item.name} sold out at or after 11:30 but a re-bake was suggested.`);
            if (now >= 15 * 60 && item.lunch > 0) problems.push(`${where}: ${item.name} lunch re-bake after 15:00.`);
            if (now >= 19 * 60 && item.evening > 0) problems.push(`${where}: ${item.name} evening re-bake after 19:00.`);
          }
          if (stockKg) {
            for (const ing of INGREDIENTS) {
              if (r.usedGrams[ing.id] > Math.round(stockKg[ing.id] * 1000)) problems.push(`${where}: uses ${r.usedGrams[ing.id]} g of ${ing.name}, the pantry has ${stockKg[ing.id]} kg.`);
            }
          }
          const used = gramsNeeded(Object.fromEntries(r.items.map((i) => [i.id, i.lunch + i.evening])));
          for (const ing of INGREDIENTS) {
            if (used[ing.id] !== r.usedGrams[ing.id]) problems.push(`${where}: ${ing.name} used ${r.usedGrams[ing.id]} g, the recipes say ${used[ing.id]} g.`);
          }
          if (problems.length > MAX_PROBLEMS) return runs;
        }
  return runs;
}

function sweepRolling(rolling, problems) {
  let runs = 0;
  const stocks = [null, 0, 0.3, 2, 50];
  for (const location of Object.keys(LOCATIONS))
    for (const day of ["Wednesday", "Saturday"]) {
      const baseDay = { tomorrow: { day, weather: "sunny", event: "normal", location }, today: {} };
      const plan = planTomorrow(baseDay);
      for (const stage of ["after_morning", "after_lunch"])
        for (const weatherNow of Object.keys(WEATHER))
          for (const shape of ["sold out early", "sold out late", "half left", "a few left", "nothing baked"])
            for (const kgEach of stocks) {
              const done = stage === "after_morning" ? "morning" : "lunch";
              const products = {};
              for (const item of plan.items) {
                const carriedIn = stage === "after_lunch" ? 2 : 0;
                const baked = shape === "nothing baked" ? 0 : item.waves[done];
                const stock = carriedIn + baked;
                const leftover = shape.startsWith("sold out") ? 0 : shape === "half left" ? Math.floor(stock / 2) : Math.min(stock, 1);
                const soldOutAt = shape === "sold out early" ? "09:30" : shape === "sold out late" ? "14:55" : null;
                products[item.id] = { carriedIn, baked, sold: stock - leftover, leftover, soldOutAt: leftover === 0 ? soldOutAt : null };
              }
              const stockKg = kgEach === null ? undefined : Object.fromEntries(INGREDIENTS.map((i) => [i.id, kgEach]));
              const r = rolling(stage, { weatherNow, products }, baseDay, stockKg);
              runs += 1;
              const where = `rolling ${stage} at ${location} on ${day}, ${weatherNow} now, ${shape}, stock ${kgEach ?? "unlimited"} kg each`;
              const units = {};
              for (const it of r.items) {
                if (!Number.isInteger(it.bake) || it.bake < 0) problems.push(`${where}: ${it.name} batch is ${it.bake}.`);
                if (it.bake > it.wanted) problems.push(`${where}: ${it.name} bakes ${it.bake}, more than the ${it.wanted} wanted.`);
                units[it.id] = it.bake;
              }
              const g = gramsNeeded(units);
              for (const ing of INGREDIENTS) {
                if (g[ing.id] !== r.usedGrams[ing.id]) problems.push(`${where}: ${ing.name} pulled ${r.usedGrams[ing.id]} g, the recipes say ${g[ing.id]} g.`);
                if (stockKg && r.usedGrams[ing.id] > Math.round(stockKg[ing.id] * 1000)) problems.push(`${where}: pulls ${r.usedGrams[ing.id]} g of ${ing.name}, the pantry has ${stockKg[ing.id]} kg.`);
              }
              if (problems.length > MAX_PROBLEMS) return runs;
            }
      // Closing the day: three consistent waves add up to the full-day log.
      const m = {}, l = {}, e = {};
      for (const item of plan.items) {
        m[item.id] = { carriedIn: 0, baked: item.waves.morning, sold: Math.max(0, item.waves.morning - 3), leftover: Math.min(3, item.waves.morning), soldOutAt: null };
        l[item.id] = { carriedIn: m[item.id].leftover, baked: item.waves.lunch, sold: m[item.id].leftover + item.waves.lunch, leftover: 0, soldOutAt: "13:00" };
        e[item.id] = { carriedIn: 0, baked: item.waves.evening, sold: Math.max(0, item.waves.evening - 2), leftover: Math.min(2, item.waves.evening), soldOutAt: null };
      }
      const close = rolling("end_of_day", { morning: { products: m }, lunch: { products: l }, evening: { products: e } }, baseDay);
      runs += 1;
      for (const item of plan.items) {
        const d = close.day[item.id];
        const baked = m[item.id].baked + l[item.id].baked + e[item.id].baked;
        if (!d || d.baked !== baked || d.leftover !== e[item.id].leftover) problems.push(`closing the day at ${location} on ${day}: ${item.name} gives ${JSON.stringify(d)}, expected ${baked} baked and ${e[item.id].leftover} left.`);
      }
    }
  return runs;
}

function sweepVendors(router, problems) {
  let runs = 0;
  const nearest = [...VENDORS].sort((a, b) => a.distanceKm - b.distanceKm)[0];
  for (let lead = 0; lead <= 48; lead += 0.25)
    for (const ing of INGREDIENTS)
      for (const kg of [0.1, 2.9, 17.3]) {
        const r = router([{ ingredient: ing.id, kg }], { leadHours: lead, now: "06:00" });
        runs += 1;
        const where = `vendors: ${kg} kg ${ing.name} with ${lead} h lead time`;
        const line = r.lines[0];
        if (!line) { problems.push(`${where}: no order line.`); continue; }
        if (!BASE_PRICE_CENTS[ing.id]) {
          if (line.orderable) problems.push(`${where}: ${ing.name} is made in-house but was ordered.`);
          continue;
        }
        const fits = VENDORS.filter((v) => v.deliveryMinutes <= Math.round(lead * 60));
        const chosen = VENDORS.find((v) => v.id === line.vendor);
        if (!chosen) { problems.push(`${where}: unknown vendor ${line.vendor}.`); continue; }
        if (fits.length && chosen.deliveryMinutes > Math.round(lead * 60)) problems.push(`${where}: ${chosen.name} arrives too late although a vendor could make it.`);
        if (fits.length && fits.some((v) => v.priceFactor < chosen.priceFactor)) problems.push(`${where}: ${chosen.name} is not the cheapest vendor that arrives in time.`);
        if (lead < 2 && fits.length && chosen.id !== nearest.id) problems.push(`${where}: an emergency went to ${chosen.name}, not the nearest vendor.`);
        if (line.savingCents < 0) problems.push(`${where}: negative saving ${line.savingCents} cents.`);
        if (line.costCents !== costCents(ing.id, Math.round(kg * 1000), chosen)) problems.push(`${where}: cost ${line.costCents} cents does not match the price list.`);
        if (problems.length > MAX_PROBLEMS) return runs;
      }
  return runs;
}

function sweepAlerts(problems) {
  let runs = 0;
  for (const day of ["Wednesday", "Saturday"]) {
    const plan = planTomorrow({ tomorrow: { day, weather: "sunny", event: "market" } });
    const dayG = gramsNeeded(Object.fromEntries(plan.items.map((i) => [i.id, i.bake])));
    const morningG = gramsNeeded(Object.fromEntries(plan.items.map((i) => [i.id, i.waves.morning])));
    for (const ing of INGREDIENTS)
      for (const share of [0, 0.01, 0.2, 0.5, 0.99, 1, 1.5]) {
        const kgHave = Math.round(dayG[ing.id] * share) / 1000;
        const stockKg = Object.fromEntries(INGREDIENTS.map((i) => [i.id, 1000]));
        stockKg[ing.id] = kgHave;
        const r = kitchenAlerts(plan, stockKg);
        runs += 1;
        const have = Math.round(kgHave * 1000);
        const where = `alerts: ${ing.name} at ${kgHave} kg on a ${day}`;
        const want = have === 0 || have < morningG[ing.id] ? "critical" : have < dayG[ing.id] ? "warning" : null;
        if (r[`${ing.id}Alert`] !== want) problems.push(`${where}: alert is ${r[`${ing.id}Alert`]}, it should be ${want}.`);
        const a = r.alerts.find((x) => x.ingredient === ing.id);
        if (a) {
          let usedG = 0;
          for (const b of a.blocked) {
            const planned = plan.items.find((i) => i.id === b.id).bake;
            if (b.units < 0 || b.units > planned) problems.push(`${where}: ${b.name} blocked ${b.units} of ${planned}.`);
            usedG += (planned - b.units) * RECIPES[b.id][ing.id];
          }
          if (usedG > have) problems.push(`${where}: the unblocked goods need ${usedG} g, only ${have} g in stock.`);
        }
        if (problems.length > MAX_PROBLEMS) return runs;
      }
  }
  return runs;
}

const TAB_LINKS = [null, "log", "plan", "materials", "analytics", "data"];
const STANDARD_TASKS = { morning: ["oven", "pantry", "front"], closing: ["log", "count", "starter"] };

function sweepBriefings(builder, problems) {
  let runs = 0;
  const full = { breadFlour: 500, seaSalt: 50, starter: 100, pastryFlour: 500, butter: 100, sugar: 100, cinnamon: 10, yeast: 10, almonds: 30 };
  const stocks = [full, { ...full, butter: 0 }, { ...full, almonds: 0.4 }, { ...full, butter: 1, sugar: 0 }];
  const logs = [
    {},
    Object.fromEntries(PRODUCTS.map((p) => [p.id, { baked: p.weekend, leftover: Math.ceil(p.weekend / 4), soldOutAt: null }])),
    Object.fromEntries(PRODUCTS.map((p) => [p.id, { baked: p.weekday, leftover: 0, soldOutAt: "11:15" }])),
  ];
  const deliveries = [[], [{ ingredient: "butter", name: "European Butter", kg: 2, vendorName: "City-Center Express Depot", arriveDate: "2026-11-28", arriveTime: "05:30", status: "incoming" }]];
  for (const mode of ["morning", "closing"])
    for (const location of Object.keys(LOCATIONS))
      for (const day of ["Monday", "Saturday"])
        for (const stockKg of stocks)
          for (const today of logs)
            for (const incoming of deliveries) {
              const dayPlan = { tomorrow: { day, weather: "clear", event: "normal", location }, today };
              const plan = planTomorrow(dayPlan);
              const b = builder(mode, dayPlan, stockKg, incoming, { date: "2026-11-28", today });
              runs += 1;
              const where = `briefing ${mode} at ${location} on ${day}, stock #${stocks.indexOf(stockKg)}, log #${logs.indexOf(today)}, ${incoming.length} deliveries`;
              const ids = b.tasks.map((t) => t.id);
              if (ids.slice(0, 3).join() !== STANDARD_TASKS[mode].join()) problems.push(`${where}: the standard tasks are ${ids.slice(0, 3).join()}.`);
              if (new Set(ids).size !== ids.length) problems.push(`${where}: duplicate task ids ${ids.join()}.`);
              for (const t of b.tasks) if (!TAB_LINKS.includes(t.link)) problems.push(`${where}: task ${t.id} links to "${t.link}".`);
              const alerts = kitchenAlerts(plan, stockKg);
              const critical = alerts.alerts.filter((a) => a.level === "critical");
              if (mode === "morning") {
                const critTasks = b.tasks.filter((t) => t.kind === "dynamic" && t.level === "critical").map((t) => t.id);
                for (const a of critical) if (!critTasks.includes(`alert-${a.ingredient}`)) problems.push(`${where}: ${a.name} is critical but has no task.`);
                if (!critical.length && critTasks.length) problems.push(`${where}: critical tasks ${critTasks.join()} without a critical alert.`);
                const maxMorning = Math.max(...plan.items.map((i) => i.waves.morning));
                if (b.priorityMorningUnits !== maxMorning) problems.push(`${where}: the priority has ${b.priorityMorningUnits} morning units, the largest batch is ${maxMorning}.`);
                if (b.totalBake !== plan.totalBake || b.revenue !== plan.revenue) problems.push(`${where}: headline numbers differ from the plan.`);
              } else {
                if (b.unitsSold + b.leftover !== b.unitsBaked) problems.push(`${where}: sold ${b.unitsSold} + left ${b.leftover} is not baked ${b.unitsBaked}.`);
                if (b.sellThroughPct < 0 || b.sellThroughPct > 100) problems.push(`${where}: sell-through ${b.sellThroughPct}%.`);
                const shortIngs = alerts.alerts.filter((a) => a.shortKg > 0).map((a) => a.ingredient);
                for (const ing of shortIngs) if (!ids.includes(`order-${ing}`)) problems.push(`${where}: ${ing} is short but has no restock task.`);
                const wasteNames = b.wasteWarnings ? b.wasteWarnings.split(", ") : [];
                if (ids.filter((id) => id.startsWith("waste-")).length !== wasteNames.length) problems.push(`${where}: ${wasteNames.length} waste warnings but tasks ${ids.join()}.`);
                if (b.tomorrowPriorityMorningUnits !== Math.max(...plan.items.map((i) => i.waves.morning))) problems.push(`${where}: tomorrow's priority is not the largest morning batch.`);
              }
              if (problems.length > MAX_PROBLEMS) return runs;
            }
  return runs;
}

function sweepBand(problems) {
  let runs = 0;
  for (const location of Object.keys(LOCATIONS))
    for (const day of DAYS)
      for (let factor = 80; factor <= 110; factor += 1) {
        const event = day === "Saturday" ? "market" : "normal";
        const mid = planTomorrow({ tomorrow: { day, weather: "clear", weatherFactor: factor, event, location } }).revenue;
        const low = planTomorrow({ tomorrow: { day, weather: "rain", event, location } }).revenue;
        const high = planTomorrow({ tomorrow: { day, weather: "sunny", event, location } }).revenue;
        runs += 1;
        if (!(low <= mid && mid <= high)) problems.push(`forecast band at ${location}, ${day}, weather x${factor / 100}: ${low} <= ${mid} <= ${high} does not hold.`);
        if (problems.length > MAX_PROBLEMS) return runs;
      }
  return runs;
}

// split, recover: the wave splitter and re-bake planner under test. The self-test passes
// broken ones on purpose.
export function invariants(split = splitWaves, recover = planSameDayRecovery, rolling = planRollingShift, router = recommendVendorOrders, briefer = buildDailyBriefing) {
  const problems = [];
  const plans = sweepPlans(split, problems);
  const recoveries = problems.length > MAX_PROBLEMS ? 0 : sweepRecovery(recover, problems);
  const rollings = problems.length > MAX_PROBLEMS ? 0 : sweepRolling(rolling, problems);
  const orders = problems.length > MAX_PROBLEMS ? 0 : sweepVendors(router, problems);
  const alerts = problems.length > MAX_PROBLEMS ? 0 : sweepAlerts(problems);
  const briefings = problems.length > MAX_PROBLEMS ? 0 : sweepBriefings(briefer, problems);
  const bands = problems.length > MAX_PROBLEMS ? 0 : sweepBand(problems);
  return { plans, recoveries, rollings, orders, alerts, briefings, bands, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = invariants();
  console.log(`Invariants: ${result.plans} plans, ${result.recoveries} re-bakes, ${result.rollings} shift check-ins, ${result.orders} vendor orders, ${result.alerts} stock alerts, ${result.briefings} briefings, ${result.bands} forecast bands swept, ${result.problems.length} problems`);
  for (const p of result.problems) console.log(`  WRONG  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
