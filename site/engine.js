// One entry point for every kind of case in cases/cases.json.
// checks/run-cases.mjs calls runCase(input) and compares the result with the confirmed answer.
import { planTomorrow, liveUpdate, compareLocations, planSameDayRecovery, forecastDays, planRollingShift } from "./planner.js";
import { kpis, monthlySales, monthlyWeather } from "./analytics.js";
import { materialsFor, alertsFor } from "./materials.js";
import { recommendVendorOrders } from "./vendors.js";
import { buildDailyBriefing } from "./briefing.js";

export function runCase(input) {
  if (!input || typeof input !== "object") throw new Error("a case input must be an object.");
  switch (input.kind) {
    case "plan":
      return planTomorrow(input);
    case "analytics":
      return kpis(input.days);
    case "liveUpdate":
      return liveUpdate(input);
    case "materials":
      return materialsFor(input);
    case "locations":
      return compareLocations(input);
    case "recovery":
      return planSameDayRecovery(input);
    case "dataset":
      return datasetSummary(input);
    case "vendors":
      return vendorScenarios(input);
    case "alerts":
      return alertsFor(input);
    case "briefing":
      return buildDailyBriefing(input.mode, input.dayPlan, input.stockKg, input.incomingOrders, input.shiftState);
    case "rolling":
      return planRollingShift(input.stage, input.shiftLog, input.baseDay, input.stockKg);
    default:
      throw new Error(`unknown case kind "${input.kind}". Use plan, analytics, liveUpdate, materials, locations, recovery, dataset, rolling, vendors, alerts or briefing.`);
  }
}

// Monthly sales, monthly weather and the seasonal forecast, flattened for the case check.
export function datasetSummary({ sales, weather, forecast }) {
  const result = {};
  const months = monthlySales(sales);
  for (const m of months) for (const [k, v] of Object.entries(m)) result[`sales.${m.month}.${k}`] = v;
  result.salesTotalRevenue = months.reduce((t, m) => t + Math.round(m.revenue * 100), 0) / 100;
  for (const m of monthlyWeather(weather)) for (const [k, v] of Object.entries(m)) result[`weather.${m.month}.${k}`] = v;
  const days = forecastDays({ ...forecast, weather });
  for (const d of days) for (const k of ["units", "revenue", "low", "high"]) result[`forecast.${d.date}.${k}`] = d[k];
  result.forecastTotalRevenue = days.reduce((t, d) => t + Math.round(d.revenue * 100), 0) / 100;
  return result;
}

// The same shortfalls ordered under several urgencies, flattened for the case check.
export function vendorScenarios({ shortfalls, scenarios }) {
  const result = {};
  for (const sc of scenarios) {
    const r = recommendVendorOrders(shortfalls, { leadHours: sc.leadHours, now: sc.now, overrides: sc.overrides });
    for (const [k, v] of Object.entries(r)) if (v === null || typeof v !== "object") result[`${sc.label}.${k}`] = v;
  }
  return result;
}
