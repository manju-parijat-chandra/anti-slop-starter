// The demo dataset generator: 12 months of daily weather and 6 months of daily sales for a
// high-street bakery, ending with the 14 hand-written days in history.js. These are
// demonstration figures, not a real bakery's records, and the page says so.
//
// Deterministic: a fixed seed, so every run (in the browser, in tools/build-data.mjs and in
// the checks) produces exactly the same data.
//   Weather: temperature follows the seasons (+-3 °C noise); rain chance winter 45%,
//            spring 35%, summer 25%, autumn 45%; rain 1–14 mm, 15 mm or more is a storm;
//            a dry day is sunny half the time from 15 °C, otherwise clear or cloudy.
//   Sales:   each day bakes the planner's plan from the day before (Saturdays: weekend
//            market); demand = expected x a random 0.85–1.15; an item whose demand beats the
//            bake sells out at 06:00 + 13 h x bake / demand.
import { DEFAULT_LOCATION, dayOfDate, planTomorrow } from "./planner.js";

export const SEED = 20261127;
export const WEATHER_DAYS = 365;
export const SALES_DAYS = 180;
export const FORECAST_DAYS = 30;

export const SEASONS = { 12: "winter", 1: "winter", 2: "winter", 3: "spring", 4: "spring", 5: "spring", 6: "summer", 7: "summer", 8: "summer", 9: "autumn", 10: "autumn", 11: "autumn" };
const RAIN_CHANCE = { winter: 0.45, spring: 0.35, summer: 0.25, autumn: 0.45 };

// mulberry32: a small, well-known seeded random number generator.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function seasonOf(isoDate) {
  return SEASONS[Number(isoDate.slice(5, 7))];
}

const round1 = (x) => Math.round(x * 10) / 10;

// 365 days of weather ending on `lastDate`. `fixed` maps a date to { weather, tempC } for
// days whose condition and temperature are already known (the hand-written days).
export function generateWeather(lastDate, fixed = {}) {
  const rnd = random(SEED);
  const out = [];
  for (let i = WEATHER_DAYS - 1; i >= 0; i -= 1) {
    const date = addDays(lastDate, -i);
    const start = Date.UTC(Number(date.slice(0, 4)), 0, 1);
    const dayOfYear = Math.round((Date.parse(`${date}T00:00:00Z`) - start) / 86400000);
    const season = seasonOf(date);
    const temp = round1(10.5 + 8.5 * Math.sin((2 * Math.PI * (dayOfYear - 110)) / 365) + (rnd() * 6 - 3));
    const wet = rnd() < RAIN_CHANCE[season];
    const stormy = rnd() < 0.07;
    const amount = rnd();
    const sunnyPick = rnd();
    let condition;
    let precipMm = 0;
    let tempC = temp;
    const known = fixed[date];
    if (known) {
      condition = known.weather;
      tempC = known.tempC;
      if (condition === "rain") precipMm = round1(1 + amount * 13);
      if (condition === "storm") precipMm = round1(15 + amount * 15);
    } else if (wet) {
      precipMm = stormy ? round1(15 + amount * 15) : round1(1 + amount * 13);
      condition = precipMm >= 15 ? "storm" : "rain";
    } else if (temp >= 15 && sunnyPick < 0.5) {
      condition = "sunny";
    } else {
      condition = sunnyPick < 0.75 ? "clear" : "cloudy";
    }
    out.push({ date, season, condition, tempC, precipMm });
  }
  return out;
}

const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// 180 days of sales ending with `knownDays` (kept exactly), generated from the weather.
export function generateSales(weather, knownDays) {
  const rnd = random(SEED + 1);
  const byDate = Object.fromEntries(weather.map((w) => [w.date, w]));
  const lastDate = knownDays[knownDays.length - 1].date;
  const firstKnown = knownDays[0].date;
  const days = [];
  let previous = {};
  for (let i = SALES_DAYS - 1; i >= 0; i -= 1) {
    const date = addDays(lastDate, -i);
    if (date >= firstKnown) break;
    const w = byDate[date];
    if (!w) throw new Error(`no weather for ${date}.`);
    const day = dayOfDate(date);
    const event = day === "Saturday" ? "market" : "normal";
    const plan = planTomorrow({ tomorrow: { day, weather: w.condition, event, location: DEFAULT_LOCATION }, today: previous });
    const products = {};
    for (const item of plan.items) {
      const demand = item.expected * (0.85 + rnd() * 0.3);
      const sold = Math.min(item.bake, Math.round(demand));
      const soldOut = demand > item.bake && sold === item.bake;
      const at = soldOut ? Math.min(19 * 60, 6 * 60 + Math.round((780 * item.bake) / demand / 5) * 5) : null;
      products[item.id] = { baked: item.bake, leftover: item.bake - sold, soldOutAt: at === null ? null : hhmm(at) };
    }
    days.push({ date, weather: w.condition, tempC: w.tempC, event, products });
    previous = products;
  }
  return [...days, ...knownDays];
}

