// Daily briefing & checklist: a short, plain summary for the start or the end of the day, and the
// tasks that go with it. Pure and deterministic: every number comes from the planner, the pantry
// alerts, the purchase orders and the day's log; nothing here makes a new business rule.
//   #1 priority      the product with the most units in the morning wave (ties: menu order),
//                    because it has to come out of the oven first
//   early sell-out   sold out before 16:00 (the planner's sell-out cut-off)
//   waste warning    a same-day item with more than 15% left (the planner's waste limit)
//   overnight order  shortfalls routed with the lead time from closing (19:30) to opening (06:00)
import { PRODUCTS, WEATHER, EVENTS, LOCATIONS, SELL_OUT_CUTOFF, WASTE_LIMIT_PCT, planTomorrow, cleanLog, money } from "./planner.js";
import { kitchenAlerts } from "./materials.js";
import { recommendVendorOrders } from "./vendors.js";

export const BRIEFING_MODES = ["morning", "closing"];
export const OPENS_AT = "06:00";
export const CLOSES_AT = "19:30";

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const kgText = (kg) => `${kg.toFixed(kg < 1 ? 3 : 2).replace(/0+$/, "").replace(/\.$/, "")} kg`;
const euro = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const eur = (v) => euro.format(v);

function asPlan(dayPlan) {
  if (dayPlan && Array.isArray(dayPlan.items)) return dayPlan;
  return planTomorrow(dayPlan);
}

function priorityOf(plan) {
  return plan.items.reduce((best, item) => (item.waves.morning > best.waves.morning ? item : best), plan.items[0]);
}

function alertsFrom(pantryAlerts, plan) {
  if (pantryAlerts && Array.isArray(pantryAlerts.alerts)) return pantryAlerts;
  return kitchenAlerts(plan, pantryAlerts || {});
}

const task = (id, text, detail, link, kind = "standard", level = null) => ({ id, text, detail, link, kind, level });

function morningBriefing(plan, alerts, incomingOrders, shiftState) {
  const top = priorityOf(plan);
  const date = shiftState && shiftState.date;
  const incoming = (incomingOrders || []).filter((o) => o && o.status === "incoming");
  const beforeOpening = incoming.filter((o) => !date || o.arriveDate < date || (o.arriveDate === date && minutes(o.arriveTime) <= minutes(OPENS_AT)));
  const laterToday = incoming.filter((o) => date && o.arriveDate === date && minutes(o.arriveTime) > minutes(OPENS_AT));
  const critical = alerts.alerts.filter((a) => a.level === "critical");
  const warnings = alerts.alerts.filter((a) => a.level === "warning");
  const t = plan.tomorrow;

  const headline = [
    `Bake ${plan.totalBake} items today for a projected ${eur(plan.revenue)} (best case ${eur(plan.bestCase)}).`,
    `${t.day}: ${WEATHER[t.weather].label.toLowerCase()}${t.weatherFactor ? " (seasonal)" : ""}, ${EVENTS[t.event].label.toLowerCase()}, ${LOCATIONS[t.location].label.toLowerCase()}.`,
    `Morning rush priority: ${top.name.toLowerCase()} — ${top.waves.morning} of the ${plan.morningTotal} morning items.`,
  ];
  if (critical.length) headline.push(`🚨 ${critical.map((a) => a.message).join("; ")}.`);
  if (warnings.length) headline.push(`⚠️ ${warnings.map((a) => a.message).join("; ")}.`);
  if (beforeOpening.length) headline.push(`🚚 Before opening: ${beforeOpening.map((o) => `${kgText(o.kg)} ${o.name.toLowerCase()} from ${o.vendorName} at ${o.arriveTime}`).join("; ")}.`);
  if (laterToday.length) headline.push(`🚚 Later today: ${laterToday.map((o) => `${kgText(o.kg)} ${o.name.toLowerCase()} at ${o.arriveTime}`).join("; ")}.`);
  if (!critical.length && !warnings.length) headline.push("✓ The pantry covers today's full bake.");

  const batch = plan.items.map((i) => `${i.waves.morning} ${i.name.toLowerCase()}`).join(", ");
  const flagged = [...critical, ...warnings].map((a) => `${a.level === "critical" ? "🔴" : "🟠"} ${a.name}`).join(", ");
  const tasks = [
    task("oven", "Preheat the ovens and set the morning batch targets", batch, "plan"),
    task("pantry", "Verify critical pantry stock and incoming deliveries", flagged ? `Flagged: ${flagged}` : "All ingredients cover today", "materials", "standard", critical.length ? "critical" : warnings.length ? "warning" : null),
    task("front", `Morning display and coffee station ready before the ${OPENS_AT} doors open`, "", null),
  ];
  for (const a of critical) tasks.push(task(`alert-${a.ingredient}`, `Before baking: get ${a.name} — ${a.message.replace(`${a.name} `, "")}`, `Short ${kgText(a.shortKg)} for the day`, "materials", "dynamic", "critical"));
  for (const a of warnings) tasks.push(task(`alert-${a.ingredient}`, `Order ${a.name} for later today — ${a.message.replace(`${a.name} `, "")}`, `Short ${kgText(a.shortKg)} for the day`, "materials", "dynamic", "warning"));
  for (const o of beforeOpening) tasks.push(task(`delivery-${o.ingredient}`, `Receive ${kgText(o.kg)} ${o.name.toLowerCase()} from ${o.vendorName} at ${o.arriveTime}`, "Mark it received in Tab 3", "materials", "dynamic"));

  return {
    mode: "morning",
    title: "🌅 Morning opening briefing",
    headline,
    tasks,
    totalBake: plan.totalBake,
    revenue: plan.revenue,
    morningTotal: plan.morningTotal,
    priority: top.name,
    priorityMorningUnits: top.waves.morning,
    criticalCount: critical.length,
    warningCount: warnings.length,
    deliveriesBeforeOpening: beforeOpening.length,
    hasCriticalTask: tasks.some((x) => x.kind === "dynamic" && x.level === "critical"),
  };
}

function closingBriefing(plan, alerts, shiftState) {
  const today = (shiftState && shiftState.today) || {};
  let baked = 0;
  let leftover = 0;
  const waste = [];
  const early = [];
  for (const p of PRODUCTS) {
    const log = cleanLog(today[p.id], p.name);
    if (!log) continue;
    baked += log.baked;
    leftover += log.leftover;
    const pct = log.baked ? (log.leftover * 100) / log.baked : 0;
    if (p.perishable && pct > WASTE_LIMIT_PCT) waste.push({ p, log, pct });
    if (log.soldOutAt && log.soldOutAt < SELL_OUT_CUTOFF) early.push({ p, log });
  }
  const sold = baked - leftover;
  const sellThroughPct = baked ? Math.round((sold * 1000) / baked) / 10 : 0;
  const top = priorityOf(plan);
  const lead = (1440 - minutes(CLOSES_AT) + minutes(OPENS_AT)) / 60;
  const shortfalls = alerts.alerts.filter((a) => a.shortKg > 0).map((a) => ({ ingredient: a.ingredient, kg: a.shortKg }));
  const orders = recommendVendorOrders(shortfalls, { leadHours: lead, now: CLOSES_AT });
  const lines = orders.lines;

  const headline = [
    `Today: ${sold} of ${baked} items sold (${sellThroughPct}% sell-through), ${leftover} left at closing.`,
  ];
  if (early.length) headline.push(`🔥 Sold out early: ${early.map(({ p, log }) => `${p.name.toLowerCase()} at ${log.soldOutAt}`).join(", ")} — tomorrow's plan adds the +25% boost.`);
  if (waste.length) headline.push(`🗑️ Waste warning: ${waste.map(({ p, log, pct }) => `${log.leftover} ${p.name.toLowerCase()} left (${Math.round(pct)}%)`).join(", ")} — tomorrow's batch is trimmed ×0.85.`);
  headline.push(`Tomorrow: ${plan.totalBake} items, ${eur(plan.revenue)} projected; #1 priority ${top.name.toLowerCase()} (${top.waves.morning} in the morning wave).`);
  headline.push(
    lines.length
      ? `🚚 Overnight restock: ${lines.map((l) => (l.orderable ? `${kgText(l.kg)} ${l.name.toLowerCase()} from ${l.vendorName} (${eur(l.costCents / 100)}, arrives ${l.arrives})` : `${l.name.toLowerCase()}: ${l.note}`)).join("; ")}.`
      : "✓ No overnight restock needed: the pantry covers tomorrow.",
  );

  const recs = lines.map((l) => (l.orderable ? `${kgText(l.kg)} ${l.name} → ${l.vendorName}` : `${l.name}: made in-house`)).join("; ");
  const tasks = [
    task("log", "Log closing sales, leftovers and sell-out times in the 1-minute log", "", "log"),
    task("count", "Count the physical pantry stock and approve the overnight restock orders", recs || "Nothing to restock", "materials", "standard", lines.length ? "warning" : null),
    task("starter", "Feed the overnight sourdough starter and review tomorrow's morning wave", `#1: ${top.waves.morning} ${top.name.toLowerCase()}`, "plan"),
  ];
  for (const l of lines) {
    if (l.orderable) tasks.push(task(`order-${l.ingredient}`, `Order ${kgText(l.kg)} ${l.name} from ${l.vendorName}`, `${eur(l.costCents / 100)}, arrives ${l.arrives}`, "materials", "dynamic", "warning"));
    else tasks.push(task(`order-${l.ingredient}`, `${l.name}: ${l.note}`, `Short ${kgText(l.kg)}`, null, "dynamic", "warning"));
  }
  for (const { p, log, pct } of waste) tasks.push(task(`waste-${p.id}`, `Record or donate ${log.leftover} leftover ${p.name.toLowerCase()} (${Math.round(pct)}% left)`, "", null, "dynamic", "warning"));

  const result = {
    mode: "closing",
    title: "🌙 Post-shift closing briefing",
    headline,
    tasks,
    unitsBaked: baked,
    unitsSold: sold,
    leftover,
    sellThroughPct,
    wasteWarnings: waste.map(({ p }) => p.name).join(", "),
    earlySellOuts: early.map(({ p }) => p.name).join(", "),
    tomorrowTotalBake: plan.totalBake,
    tomorrowRevenue: plan.revenue,
    tomorrowPriority: top.name,
    tomorrowPriorityMorningUnits: top.waves.morning,
    restockCount: lines.length,
    restockCost: money(lines.filter((l) => l.orderable).reduce((t, l) => t + l.costCents, 0)),
  };
  for (const l of lines) {
    result[`${l.ingredient}RestockKg`] = l.kg;
    if (!l.orderable) continue;
    result[`${l.ingredient}RestockVendor`] = l.vendorName;
    result[`${l.ingredient}RestockCost`] = l.costCents / 100;
    result[`${l.ingredient}RestockArrives`] = l.arrives;
  }
  return result;
}

// mode: "morning" (opening, 05:30) or "closing" (post-shift, 19:30)
// dayPlan: a plan from planTomorrow (or its input): today's plan in the morning, tomorrow's at closing
// pantryAlerts: kitchenAlerts(...) for that plan, or the pantry stock in kg to compute them from
// incomingOrders: purchase orders ({ ingredient, name, kg, vendorName, arriveDate, arriveTime, status })
// shiftState: { date } in the morning; { date, today: the day's closing log } at closing
export function buildDailyBriefing(mode, dayPlan, pantryAlerts, incomingOrders, shiftState) {
  if (!BRIEFING_MODES.includes(mode)) throw new Error(`the briefing mode must be morning or closing, got: ${mode}`);
  const plan = asPlan(dayPlan);
  const alerts = alertsFrom(pantryAlerts, plan);
  const briefing = mode === "morning" ? morningBriefing(plan, alerts, incomingOrders, shiftState) : closingBriefing(plan, alerts, shiftState);
  briefing.taskIds = briefing.tasks.map((x) => x.id).join(",");
  briefing.taskCount = briefing.tasks.length;
  return briefing;
}
