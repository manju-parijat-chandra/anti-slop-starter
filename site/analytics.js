// Past • Present • Forecast analytics.
// The KPIs replay the planner on every day of the window: what would it have planned from
// the evening before, and what did that change?
//   Sell-through rate       = units sold / units baked over the window
//   Food waste prevented    = units the waste trim removed from the plan x unit cost
//   Missed sales recovered  = on days with a sell-out boost, units sold above the
//                             un-boosted plan x price
import { PRODUCTS, WEATHER, dayOfDate, cleanLog, planProduct, money, SELL_OUT_CUTOFF } from "./planner.js";

export const KPI_WINDOW_DAYS = 7;

function checkDay(day, index) {
  if (!day || typeof day !== "object") throw new Error(`day ${index + 1} is not a day record.`);
  dayOfDate(day.date);
  if (!day.products || typeof day.products !== "object") throw new Error(`${day.date}: the product figures are missing.`);
  return day;
}

// Totals for one recorded day: units baked, sold, left over and the money taken.
export function daySummary(day) {
  let baked = 0;
  let sold = 0;
  let leftover = 0;
  let revenueCents = 0;
  let wasteCostCents = 0;
  const soldOut = [];
  for (const p of PRODUCTS) {
    const log = cleanLog(day.products[p.id], `${day.date} ${p.name}`);
    if (!log) continue;
    baked += log.baked;
    sold += log.sold;
    leftover += log.leftover;
    revenueCents += log.sold * p.priceCents;
    wasteCostCents += log.leftover * p.costCents;
    if (log.soldOutAt) soldOut.push({ id: p.id, name: p.name, at: log.soldOutAt, sold: log.sold, early: log.soldOutAt < SELL_OUT_CUTOFF });
  }
  return { date: day.date, day: dayOfDate(day.date), baked, sold, leftover, revenue: money(revenueCents), wasteCost: money(wasteCostCents), soldOut };
}

// The KPIs over the last seven days of the series. The day before the window is used only
// as the evening log that the first day's plan starts from.
export function kpis(days) {
  if (!Array.isArray(days) || days.length < 2) throw new Error("the KPIs need at least two days of records.");
  days.forEach(checkDay);
  const start = Math.max(1, days.length - KPI_WINDOW_DAYS);

  let baked = 0;
  let sold = 0;
  let wasteUnits = 0;
  let wasteCents = 0;
  let recoveredUnits = 0;
  let recoveredCents = 0;

  for (let i = start; i < days.length; i += 1) {
    const day = days[i];
    const before = days[i - 1];
    const tomorrow = { day: dayOfDate(day.date), weather: day.weather, event: day.event };
    for (const p of PRODUCTS) {
      const actual = cleanLog(day.products[p.id], `${day.date} ${p.name}`);
      if (actual) {
        baked += actual.baked;
        sold += actual.sold;
      }
      const plan = planProduct(p, tomorrow, before.products[p.id]);
      if (plan.trimmed) {
        const units = plan.plainBake - plan.bake;
        wasteUnits += units;
        wasteCents += units * p.costCents;
      }
      if (plan.boosted && actual) {
        const units = Math.max(0, actual.sold - plan.plainBake);
        recoveredUnits += units;
        recoveredCents += units * p.priceCents;
      }
    }
  }

  return {
    daysCounted: days.length - start,
    unitsBaked: baked,
    unitsSold: sold,
    sellThroughPct: baked > 0 ? Math.round((sold * 1000) / baked) / 10 : 0,
    wastePreventedUnits: wasteUnits,
    wastePreventedEur: money(wasteCents),
    missedSalesRecoveredUnits: recoveredUnits,
    missedSalesRecoveredEur: money(recoveredCents),
  };
}

// Display estimate for the chart only (not a business answer): an item that sold out
// before the cut-off is assumed to have had the same hidden demand the boost assumes.
export function estimatedUnmet(day) {
  let units = 0;
  for (const p of PRODUCTS) {
    const log = cleanLog(day.products[p.id], `${day.date} ${p.name}`);
    if (log && log.soldOutAt && log.soldOutAt < SELL_OUT_CUTOFF) units += Math.round(log.sold * 0.25);
  }
  return units;
}

// Average units sold per product over the last `n` days.
export function averageSold(days, n = KPI_WINDOW_DAYS) {
  const window = days.slice(-n);
  const out = {};
  for (const p of PRODUCTS) {
    const logs = window.map((d) => cleanLog(d.products[p.id], `${d.date} ${p.name}`)).filter(Boolean);
    out[p.id] = logs.length ? Math.round((logs.reduce((t, l) => t + l.sold, 0) / logs.length) * 10) / 10 : 0;
  }
  return out;
}

// ---------- months ----------

const monthOf = (isoDate) => String(isoDate).slice(0, 7);

// Sales per calendar month: revenue, units, waste % (left over / baked, 1 decimal) and the
// average revenue per trading day.
export function monthlySales(days) {
  const months = new Map();
  for (const d of days) {
    const s = daySummary(d);
    const key = monthOf(d.date);
    const m = months.get(key) || { month: key, days: 0, revenueCents: 0, baked: 0, sold: 0, leftover: 0 };
    m.days += 1;
    m.revenueCents += Math.round(s.revenue * 100);
    m.baked += s.baked;
    m.sold += s.sold;
    m.leftover += s.leftover;
    months.set(key, m);
  }
  return [...months.values()].map((m) => ({
    month: m.month,
    days: m.days,
    revenue: m.revenueCents / 100,
    baked: m.baked,
    sold: m.sold,
    leftover: m.leftover,
    wastePct: m.baked ? Math.round((m.leftover * 1000) / m.baked) / 10 : 0,
    avgDailyRevenue: Math.round(m.revenueCents / m.days) / 100,
  }));
}

// Weather per calendar month: average temperature (1 decimal), rain or storm days, total
// precipitation and the average weather factor.
export function monthlyWeather(weather) {
  const months = new Map();
  for (const d of weather) {
    if (!WEATHER[d.condition]) throw new Error(`${d.date}: unknown weather "${d.condition}".`);
    const key = monthOf(d.date);
    const m = months.get(key) || { month: key, days: 0, temp10: 0, rainDays: 0, precip10: 0, factor: 0 };
    m.days += 1;
    m.temp10 += Math.round(Number(d.tempC) * 10);
    m.precip10 += Math.round(Number(d.precipMm) * 10);
    if (d.condition === "rain" || d.condition === "storm") m.rainDays += 1;
    m.factor += WEATHER[d.condition].factor;
    months.set(key, m);
  }
  return [...months.values()].map((m) => ({
    month: m.month,
    days: m.days,
    avgTempC: Math.round(m.temp10 / m.days) / 10,
    rainDays: m.rainDays,
    precipMm: m.precip10 / 10,
    avgFactor: Math.floor((2 * m.factor + m.days) / (2 * m.days)) / 100,
  }));
}
