// Smart Bake Planner: the business rules for tomorrow's bake, today's emergency re-bake and
// the 30-day outlook.
// Every rule here was agreed in the team brief and has a case in cases/cases.json.
// Pure and deterministic: no clock, no randomness, no storage.
//
// Factors are held as whole hundredths and money as whole cents, so the arithmetic is
// exact integer maths and a plan never drifts by a unit or a cent.

export const PRODUCTS = [
  { id: "sourdough", name: "Sourdough Loaves", unit: "loaf", priceCents: 650, costCents: 230, perishable: true, weekday: 60, weekend: 80 },
  { id: "croissant", name: "Croissants", unit: "croissant", priceCents: 320, costCents: 110, perishable: true, weekday: 120, weekend: 160 },
  { id: "cinnamon", name: "Cinnamon Buns", unit: "bun", priceCents: 380, costCents: 130, perishable: true, weekday: 50, weekend: 70 },
  { id: "biscotti", name: "Biscotti Packs", unit: "pack", priceCents: 550, costCents: 190, perishable: false, weekday: 30, weekend: 40 },
];

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const WEEKEND_DAYS = ["Friday", "Saturday", "Sunday"];

export const WEATHER = {
  clear: { label: "Clear", factor: 100 },
  cloudy: { label: "Cloudy", factor: 100 },
  sunny: { label: "Sunny", factor: 110 },
  rain: { label: "Rain", factor: 80 },
  storm: { label: "Storm", factor: 80 },
};

export const EVENTS = {
  normal: { label: "Normal day", factor: 100 },
  holiday: { label: "School holiday", factor: 115 },
  officeRush: { label: "Office rush", factor: 115 },
  market: { label: "Weekend market", factor: 125 },
  festival: { label: "Local festival", factor: 125 },
};

// The bakery's surroundings. Factor in hundredths; "weekend" here is the calendar weekend
// (Saturday and Sunday), because offices are open on Fridays. Wave shifts are percentage
// points added to every product's wave shares.
export const CALENDAR_WEEKEND = ["Saturday", "Sunday"];
export const LOCATIONS = {
  residential: { label: "Quiet neighbourhood / residential", factor: { weekday: 95, weekend: 95 }, waves: { weekday: [0, 0, 0], weekend: [5, 0, -5] } },
  high_street: { label: "Pedestrian high street / market square", factor: { weekday: 100, weekend: 100 }, waves: { weekday: [0, 0, 0], weekend: [0, 0, 0] } },
  office_district: { label: "Business / office district", factor: { weekday: 115, weekend: 75 }, waves: { weekday: [5, 5, -10], weekend: [5, 5, -10] } },
  transit_hub: { label: "Train station / commuter hub", factor: { weekday: 125, weekend: 125 }, waves: { weekday: [5, -10, 5], weekend: [5, -10, 5] } },
};
export const DEFAULT_LOCATION = "high_street";

export function locationFor(location, day) {
  const loc = LOCATIONS[location || DEFAULT_LOCATION];
  if (!loc) throw new Error(`the location must be one of ${Object.keys(LOCATIONS).join(", ")}, got: ${location}`);
  const part = CALENDAR_WEEKEND.includes(day) ? "weekend" : "weekday";
  const [morning, lunch, evening] = loc.waves[part];
  return { id: location || DEFAULT_LOCATION, label: loc.label, factor: loc.factor[part], waveShift: { morning, lunch, evening } };
}

// Raw materials: grams per unit baked.
export const INGREDIENTS = [
  { id: "breadFlour", name: "Bread Flour" },
  { id: "seaSalt", name: "Sea Salt" },
  { id: "starter", name: "Sourdough Starter" },
  { id: "pastryFlour", name: "Pastry Flour" },
  { id: "butter", name: "European Butter" },
  { id: "sugar", name: "Sugar" },
  { id: "cinnamon", name: "Cinnamon" },
  { id: "yeast", name: "Yeast" },
  { id: "almonds", name: "Almonds" },
];
export const RECIPES = {
  sourdough: { breadFlour: 450, seaSalt: 10, starter: 90 },
  croissant: { pastryFlour: 65, butter: 35, sugar: 8, yeast: 2 },
  cinnamon: { pastryFlour: 80, butter: 20, sugar: 18, cinnamon: 4, yeast: 2 },
  biscotti: { pastryFlour: 110, butter: 25, sugar: 45, almonds: 30 },
};

export const SELL_OUT_BOOST = 125; // x1.25 when an item sold out before the cut-off
export const SELL_OUT_CUTOFF = "16:00"; // two hours or more before the 18:00 close
export const WASTE_LIMIT_PCT = 15; // same-day items with more than 15% left over get trimmed
export const WASTE_TRIM = 85; // x0.85
export const ROUND_TO = 5;

// Intraday waves: share of the day's bake (in %) for each shift.
export const WAVES = [
  { id: "morning", label: "Morning", hours: "06–11" },
  { id: "lunch", label: "Lunch", hours: "11–15" },
  { id: "evening", label: "Evening", hours: "15–19" },
];
export const WAVE_SHARES = {
  sourdough: { morning: 50, lunch: 35, evening: 15 },
  croissant: { morning: 55, lunch: 30, evening: 15 },
  cinnamon: { morning: 25, lunch: 45, evening: 30 },
  biscotti: { morning: 25, lunch: 35, evening: 40 },
};
// After an early sell-out, 10 points move from the morning: +5 to lunch, +5 to evening.
export const SELL_OUT_WAVE_SHIFT = { morning: -10, lunch: 5, evening: 5 };
export const WAVE_WINDOWS = { lunch: ["11:00", "15:00"], evening: ["15:00", "19:00"] };
export const MORNING_SELL_OUT = "11:30"; // sold out before this: re-bake for lunch and evening today

// Wave shares for one product: its own shares, plus the location's shift, plus the sell-out shift.
export function waveShares(productId, locationShift, shifted) {
  const base = WAVE_SHARES[productId];
  const share = {};
  for (const w of WAVES) {
    share[w.id] = base[w.id] + (locationShift ? locationShift[w.id] : 0) + (shifted ? SELL_OUT_WAVE_SHIFT[w.id] : 0);
  }
  return share;
}

// Splits a bake into the three waves. Lunch and evening are rounded half up to whole units;
// the morning gets the rest, so the three always add up to the bake exactly.
export function splitWaves(productId, bake, shifted, locationShift) {
  const share = waveShares(productId, locationShift, shifted);
  const lunch = Math.floor((bake * share.lunch + 50) / 100);
  const evening = Math.floor((bake * share.evening + 50) / 100);
  return { morning: bake - lunch - evening, lunch, evening, share };
}

const SCALE = 100 ** 5; // five factors in hundredths

export function money(cents) {
  return cents / 100;
}

export function isWeekend(day) {
  return WEEKEND_DAYS.includes(day);
}

export function dayOfDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))) throw new Error(`a date must look like 2026-11-27, got: ${isoDate}`);
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`not a real date: ${isoDate}`);
  return DAYS[(d.getUTCDay() + 6) % 7];
}

function checkTime(time, where) {
  if (time === null || time === undefined || time === "") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time));
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(`${where}: sell-out time must look like 14:00, got: ${time}`);
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

// Checks one product's evening log and returns a clean copy (or null when not logged).
export function cleanLog(log, productName) {
  if (log === null || log === undefined) return null;
  const { baked, leftover } = log;
  for (const [field, value] of Object.entries({ baked, leftover })) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${productName}: "${field}" must be a whole number of 0 or more, got: ${value}`);
    }
  }
  if (leftover > baked) throw new Error(`${productName}: ${leftover} left over is more than the ${baked} baked.`);
  const soldOutAt = checkTime(log.soldOutAt, productName);
  if (soldOutAt && leftover > 0) throw new Error(`${productName}: cannot be sold out at ${soldOutAt} with ${leftover} left over.`);
  return { baked, leftover, sold: baked - leftover, soldOutAt };
}

function checkTomorrow(tomorrow) {
  if (!tomorrow || typeof tomorrow !== "object") throw new Error("tomorrow's day, weather and event are missing.");
  const { day, weather, event } = tomorrow;
  if (!DAYS.includes(day)) throw new Error(`tomorrow's day must be one of ${DAYS.join(", ")}, got: ${day}`);
  if (!WEATHER[weather]) throw new Error(`tomorrow's weather must be one of ${Object.keys(WEATHER).join(", ")}, got: ${weather}`);
  if (!EVENTS[event]) throw new Error(`tomorrow's event must be one of ${Object.keys(EVENTS).join(", ")}, got: ${event}`);
  const location = tomorrow.location || DEFAULT_LOCATION;
  locationFor(location, day);
  const out = { day, weather, event, location };
  // A seasonal forecast uses an average weather factor (whole hundredths) instead of one condition.
  if (tomorrow.weatherFactor !== undefined) {
    if (!Number.isInteger(tomorrow.weatherFactor) || tomorrow.weatherFactor < 50 || tomorrow.weatherFactor > 150) {
      throw new Error(`a seasonal weather factor must be whole hundredths between 50 and 150, got: ${tomorrow.weatherFactor}`);
    }
    out.weatherFactor = tomorrow.weatherFactor;
  }
  return out;
}

const round5 = (scaled) => ROUND_TO * Math.floor((scaled + (ROUND_TO * SCALE) / 2) / (ROUND_TO * SCALE));
const fmtFactor = (hundredths) => (hundredths / 100).toFixed(2);
const fmtUnits = (scaled) => String(Math.round((scaled / SCALE) * 10) / 10);

// Plans one product. Returns the bake, the money and a plain-English reason.
export function planProduct(product, tomorrow, todayLog) {
  const log = cleanLog(todayLog, product.name);
  const weekend = isWeekend(tomorrow.day);
  const base = weekend ? product.weekend : product.weekday;
  const seasonal = tomorrow.weatherFactor !== undefined;
  const weather = seasonal ? tomorrow.weatherFactor : WEATHER[tomorrow.weather].factor;
  const event = EVENTS[tomorrow.event].factor;
  const loc = locationFor(tomorrow.location, tomorrow.day);

  const boosted = Boolean(log && log.soldOutAt && log.soldOutAt < SELL_OUT_CUTOFF);
  const wastePct = log && log.baked > 0 ? (log.leftover * 100) / log.baked : 0;
  const trimmed = Boolean(product.perishable && log && wastePct > WASTE_LIMIT_PCT);
  const boost = boosted ? SELL_OUT_BOOST : 100;
  const trim = trimmed ? WASTE_TRIM : 100;

  const plain = base * weather * event * loc.factor * 100 * 100; // no boost, no trim
  const scaled = base * weather * event * loc.factor * boost * trim; // expected sales x SCALE
  const bake = round5(scaled);
  const plainBake = round5(plain);

  // Units sold tomorrow cannot exceed the bake; revenue in whole cents, half a cent up.
  const soldScaled = Math.min(bake * SCALE, scaled);
  const revenueCents = Math.floor((soldScaled * product.priceCents + SCALE / 2) / SCALE);
  const bestCaseCents = bake * product.priceCents;
  const netMarginCents = revenueCents - bake * product.costCents;

  const parts = [`${weekend ? "Weekend" : "Weekday"} base ${base}`];
  parts.push(seasonal ? `seasonal weather x${fmtFactor(weather)}` : `${WEATHER[tomorrow.weather].label.toLowerCase()} x${fmtFactor(weather)}`);
  parts.push(`${EVENTS[tomorrow.event].label.toLowerCase()} x${fmtFactor(event)}`);
  parts.push(`${loc.label.toLowerCase()} x${fmtFactor(loc.factor)}`);
  if (boosted) parts.push(`sell-out boost x${fmtFactor(boost)} (sold out at ${log.soldOutAt}, demand was hidden)`);
  if (trimmed) parts.push(`waste trim x${fmtFactor(trim)} (${Math.round(wastePct)}% left today)`);
  let reason = `${parts.join(" · ")} = ${fmtUnits(scaled)} expected, rounded to ${bake}.`;
  if (!product.perishable && log && wastePct > WASTE_LIMIT_PCT) {
    reason += ` ${Math.round(wastePct)}% left today, but biscotti keep for days, so no trim.`;
  }
  if (!log) reason += " No log for today, so no sell-out or waste adjustment.";
  const waves = splitWaves(product.id, bake, boosted, loc.waveShift);

  return {
    waves,
    id: product.id,
    name: product.name,
    bake,
    plainBake,
    expected: Math.round((scaled / SCALE) * 100) / 100,
    boosted,
    trimmed,
    locationFactor: loc.factor / 100,
    wastePct: Math.round(wastePct * 10) / 10,
    revenueCents,
    bestCaseCents,
    netMarginCents,
    reason,
  };
}

// The whole plan for tomorrow, from tomorrow's conditions and today's evening log.
export function planTomorrow(input) {
  const tomorrow = checkTomorrow(input && input.tomorrow);
  const today = (input && input.today) || {};
  const items = PRODUCTS.map((p) => planProduct(p, tomorrow, today[p.id]));
  const sum = (key) => items.reduce((total, item) => total + item[key], 0);
  const result = {
    tomorrow,
    items,
    totalBake: sum("bake"),
    revenue: money(sum("revenueCents")),
    bestCase: money(sum("bestCaseCents")),
    netMargin: money(sum("netMarginCents")),
  };
  for (const item of items) {
    result[`${item.id}Bake`] = item.bake;
    result[`${item.id}Revenue`] = money(item.revenueCents);
    result[`${item.id}BestCase`] = money(item.bestCaseCents);
    result[`${item.id}NetMargin`] = money(item.netMarginCents);
    result[`${item.id}Reason`] = item.reason;
    for (const w of WAVES) result[`${item.id}${w.label}`] = item.waves[w.id];
  }
  for (const w of WAVES) result[`${w.id}Total`] = items.reduce((t, item) => t + item.waves[w.id], 0);
  return result;
}

// What changes when today's log changes: the same plan, before and after.
export function liveUpdate({ tomorrow, before, after }) {
  const was = planTomorrow({ tomorrow, today: before });
  const now = planTomorrow({ tomorrow, today: after });
  const result = { before: was, after: now };
  for (const [key, value] of Object.entries(was)) {
    if (typeof value === "number") {
      result[`${key}Before`] = value;
      result[`${key}After`] = now[key];
    }
  }
  return result;
}

// The same plan for several locations, to compare surroundings (case kind "locations").
export function compareLocations({ tomorrow, today, locations }) {
  const result = {};
  for (const location of locations) {
    const plan = planTomorrow({ tomorrow: { ...tomorrow, location }, today });
    for (const [key, value] of Object.entries(plan)) {
      if (typeof value === "number" || typeof value === "string") result[`${location}.${key}`] = value;
    }
    result[`${location}.locationFactor`] = plan.items[0].locationFactor;
  }
  return result;
}

// ---------- today's emergency re-bake ----------

const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function minutesLeft(now, [start, end]) {
  const from = Math.max(toMinutes(now), toMinutes(start));
  return Math.max(0, Math.min(toMinutes(end) - from, toMinutes(end) - toMinutes(start)));
}

// When an item sold out before 11:30 today, how many to bake right now for today's lunch
// (11:00–15:00) and evening (15:00–19:00) waves:
//   wave units = round(today's bake x wave share x minutes left in the wave / 240)
// capped by the pantry stock; earliest sell-out first, every lunch before any evening.
// Tomorrow already gets the +25% sell-out boost from the normal plan.
export function planSameDayRecovery({ today, now, day, location, stockKg }) {
  const time = checkTime(now, "the time now");
  if (!time) throw new Error("the time now is needed to plan a re-bake, e.g. 11:45.");
  if (!DAYS.includes(day)) throw new Error(`today's day must be one of ${DAYS.join(", ")}, got: ${day}`);
  const loc = locationFor(location, day);
  const remaining = {};
  for (const ing of INGREDIENTS) {
    const v = stockKg ? stockKg[ing.id] : undefined;
    const n = v === undefined || v === null || v === "" ? null : Number(v);
    if (n !== null && (!Number.isFinite(n) || n < 0)) throw new Error(`${ing.name}: stock must be 0 kg or more, got: ${v}`);
    remaining[ing.id] = n === null ? Infinity : Math.round(n * 1000);
  }
  const capped = !stockKg;
  const triggered = PRODUCTS.map((p) => ({ p, log: cleanLog(today && today[p.id], p.name) }))
    .filter(({ log }) => log && log.soldOutAt && log.soldOutAt < MORNING_SELL_OUT)
    .sort((a, b) => a.log.soldOutAt.localeCompare(b.log.soldOutAt));

  const items = Object.fromEntries(PRODUCTS.map((p) => [p.id, { id: p.id, name: p.name, soldOutAt: null, wanted: { lunch: 0, evening: 0 }, lunch: 0, evening: 0, cappedBy: null }]));
  for (const { p, log } of triggered) {
    const share = waveShares(p.id, loc.waveShift, false);
    const item = items[p.id];
    item.soldOutAt = log.soldOutAt;
    for (const wave of ["lunch", "evening"]) {
      const left = minutesLeft(time, WAVE_WINDOWS[wave]);
      item.wanted[wave] = Math.floor((log.baked * share[wave] * left * 2 + 100 * 240) / (2 * 100 * 240));
    }
  }
  const used = Object.fromEntries(INGREDIENTS.map((i) => [i.id, 0]));
  for (const wave of ["lunch", "evening"]) {
    for (const { p } of triggered) {
      const item = items[p.id];
      let n = item.wanted[wave];
      for (const [ing, grams] of Object.entries(RECIPES[p.id])) {
        const max = Math.floor(remaining[ing] / grams);
        if (max < n) {
          n = max;
          item.cappedBy = INGREDIENTS.find((i) => i.id === ing).name;
        }
      }
      for (const [ing, grams] of Object.entries(RECIPES[p.id])) {
        remaining[ing] -= n * grams;
        used[ing] += n * grams;
      }
      item[wave] = n;
    }
  }

  const list = PRODUCTS.map((p) => items[p.id]);
  const result = {
    now: time,
    location: loc.id,
    items: list,
    triggered: triggered.length,
    usedGrams: used,
    noStockGiven: capped,
    rebakeTotal: list.reduce((t, i) => t + i.lunch + i.evening, 0),
    rebakeRevenue: money(list.reduce((t, i) => t + (i.lunch + i.evening) * PRODUCTS.find((p) => p.id === i.id).priceCents, 0)),
  };
  for (const i of list) {
    result[`${i.id}RebakeLunch`] = i.lunch;
    result[`${i.id}RebakeEvening`] = i.evening;
    result[`${i.id}RebakeTotal`] = i.lunch + i.evening;
    result[`${i.id}CappedBy`] = i.cappedBy;
  }
  for (const ing of INGREDIENTS) result[`${ing.id}UsedKg`] = used[ing.id] / 1000;
  return result;
}

// ---------- 30-day outlook ----------

export const FORECAST_LOW_WEATHER = "rain"; // the band's low edge: the same day in the rain
export const FORECAST_HIGH_WEATHER = "sunny"; // the band's high edge: the same day in the sun

// Average weather factor of each calendar month (1–12) over a weather history, in whole
// hundredths, half up: { 12: 97, ... }.
export function monthlyWeatherFactors(weather) {
  const sums = {};
  for (const d of weather) {
    if (!WEATHER[d.condition]) throw new Error(`${d.date}: unknown weather "${d.condition}".`);
    const m = Number(String(d.date).slice(5, 7));
    sums[m] ||= { total: 0, n: 0 };
    sums[m].total += WEATHER[d.condition].factor;
    sums[m].n += 1;
  }
  const out = {};
  for (const [m, { total, n }] of Object.entries(sums)) out[m] = Math.floor((2 * total + n) / (2 * n));
  return out;
}

const SATURDAY_EVENT = "market";

function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// The outlook from `start` for `days` days. Each day: the month's average weather factor from
// the history, a weekend market on Saturdays (else a normal day), the bakery's location, and
// no sell-out or waste adjustment. `firstDay` (optional) replaces day 1 with the real plan for
// tomorrow, made from today's log.
export function forecastDays({ start, days, weather, location, firstDay }) {
  dayOfDate(start);
  if (!Number.isInteger(days) || days < 1 || days > 60) throw new Error(`the forecast length must be 1 to 60 days, got: ${days}`);
  const factors = monthlyWeatherFactors(weather || []);
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const date = addDays(start, i);
    const day = dayOfDate(date);
    const month = Number(date.slice(5, 7));
    let tomorrow;
    let today = {};
    if (i === 0 && firstDay) {
      tomorrow = { ...firstDay.tomorrow, day, location };
      today = firstDay.today || {};
    } else {
      const factor = factors[month];
      if (factor === undefined) throw new Error(`no weather history for month ${month}, so ${date} cannot be forecast.`);
      tomorrow = { day, weather: "clear", weatherFactor: factor, event: day === "Saturday" ? SATURDAY_EVENT : "normal", location };
    }
    const plan = planTomorrow({ tomorrow, today });
    const { weatherFactor, ...plain } = tomorrow;
    const low = planTomorrow({ tomorrow: { ...plain, weather: FORECAST_LOW_WEATHER }, today });
    const high = planTomorrow({ tomorrow: { ...plain, weather: FORECAST_HIGH_WEATHER }, today });
    out.push({
      date,
      day,
      weatherFactor: (tomorrow.weatherFactor ?? WEATHER[tomorrow.weather].factor) / 100,
      weather: tomorrow.weatherFactor !== undefined ? "seasonal" : tomorrow.weather,
      event: tomorrow.event,
      units: plan.totalBake,
      perProduct: Object.fromEntries(plan.items.map((it) => [it.id, it.bake])),
      revenue: plan.revenue,
      low: low.revenue,
      high: high.revenue,
      real: i === 0 && Boolean(firstDay),
    });
  }
  return out;
}

// ---------- shift-by-shift rolling loop ----------
//   night_before   closing log -> tomorrow's full plan, the morning batch and morning ingredients
//   after_morning  11:00 check-in -> today's lunch bake and lunch ingredients
//   after_lunch    15:00 check-in -> today's evening bake and evening ingredients
//   end_of_day     morning + lunch + evening logs -> the full-day log that feeds tomorrow
//
// Each wave log says, per product: carriedIn (on the shelf when the wave began), baked (in this
// wave), sold (in this wave), leftover (on the shelf when it ended; = carriedIn + baked - sold)
// and soldOutAt. The next wave:
//   target = planned wave x weather now / planned weather
//            x 1.25 if the wave before sold out early (before 10:45 / 14:45)
//                   or, after the morning, sold more than 115% of its planned units
//            x 0.85 if a same-day item had too much left (more than 15% of the morning bake /
//                   more than 20% of the lunch stock)
//   bake   = max(0, round(target) - leftover on the shelf), capped by the pantry in menu order.

export const ROLLING_STAGES = ["night_before", "after_morning", "after_lunch", "end_of_day"];
export const ROLLING = {
  after_morning: { done: "morning", next: "lunch", earlyBefore: "10:45", pacePct: 115, wasteOver: 15, wasteOf: "baked" },
  after_lunch: { done: "lunch", next: "evening", earlyBefore: "14:45", pacePct: null, wasteOver: 20, wasteOf: "stock" },
};
export const ROLLING_BOOST = 125;
export const ROLLING_TRIM = 85;

const WAVE_LABEL = { morning: "Morning", lunch: "Lunch", evening: "Evening" };

// A wave log for one product, checked: whole numbers, and the shelf adds up.
export function cleanWaveLog(log, productName) {
  if (log === null || log === undefined) return null;
  const carriedIn = log.carriedIn === undefined || log.carriedIn === null || log.carriedIn === "" ? 0 : log.carriedIn;
  const { baked, sold, leftover } = log;
  for (const [field, value] of Object.entries({ carriedIn, baked, sold, leftover })) {
    if (!Number.isInteger(value) || value < 0) throw new Error(`${productName}: "${field}" must be a whole number of 0 or more, got: ${value}`);
  }
  if (carriedIn + baked - sold !== leftover) {
    throw new Error(`${productName}: ${carriedIn} carried in + ${baked} baked - ${sold} sold should leave ${carriedIn + baked - sold}, not ${leftover}.`);
  }
  const soldOutAt = checkTime(log.soldOutAt, productName);
  if (soldOutAt && leftover > 0) throw new Error(`${productName}: cannot be sold out at ${soldOutAt} with ${leftover} left.`);
  return { carriedIn, baked, sold, leftover, soldOutAt };
}

function asPlan(baseDayPlan) {
  if (baseDayPlan && Array.isArray(baseDayPlan.items)) return baseDayPlan;
  return planTomorrow(baseDayPlan);
}

function capByPantry(bakes, stockKg) {
  const remaining = {};
  for (const ing of INGREDIENTS) {
    const v = stockKg ? stockKg[ing.id] : undefined;
    const n = v === undefined || v === null || v === "" ? null : Number(v);
    if (n !== null && (!Number.isFinite(n) || n < 0)) throw new Error(`${ing.name}: stock must be 0 kg or more, got: ${v}`);
    remaining[ing.id] = n === null ? Infinity : Math.round(n * 1000);
  }
  const used = Object.fromEntries(INGREDIENTS.map((i) => [i.id, 0]));
  const out = {};
  for (const p of PRODUCTS) {
    let n = bakes[p.id];
    let cappedBy = null;
    for (const [ing, grams] of Object.entries(RECIPES[p.id])) {
      const max = Math.floor(remaining[ing] / grams);
      if (max < n) {
        n = max;
        cappedBy = INGREDIENTS.find((i) => i.id === ing).name;
      }
    }
    for (const [ing, grams] of Object.entries(RECIPES[p.id])) {
      remaining[ing] -= n * grams;
      used[ing] += n * grams;
    }
    out[p.id] = { bake: n, cappedBy };
  }
  return { out, used };
}

function gramsFor(units) {
  const g = Object.fromEntries(INGREDIENTS.map((i) => [i.id, 0]));
  for (const p of PRODUCTS) for (const [ing, grams] of Object.entries(RECIPES[p.id])) g[ing] += (units[p.id] || 0) * grams;
  return g;
}

function nextWave(stage, shiftLog, plan, stockKg) {
  const rule = ROLLING[stage];
  const weatherNow = (shiftLog && shiftLog.weatherNow) || plan.tomorrow.weather;
  if (!WEATHER[weatherNow]) throw new Error(`the weather now must be one of ${Object.keys(WEATHER).join(", ")}, got: ${weatherNow}`);
  const wPlan = plan.tomorrow.weatherFactor ?? WEATHER[plan.tomorrow.weather].factor;
  const wNow = WEATHER[weatherNow].factor;
  const logs = (shiftLog && shiftLog.products) || {};
  const label = WAVE_LABEL[rule.next];
  const wanted = {};
  const items = [];
  for (const p of PRODUCTS) {
    const item = plan.items.find((i) => i.id === p.id);
    const planned = item.waves[rule.next];
    const plannedDone = item.waves[rule.done];
    const log = cleanWaveLog(logs[p.id], p.name);
    const early = Boolean(log && log.soldOutAt && log.soldOutAt < rule.earlyBefore);
    const pace = Boolean(log && rule.pacePct !== null && log.sold * 100 > plannedDone * rule.pacePct);
    const base = log ? (rule.wasteOf === "baked" ? log.baked : log.carriedIn + log.baked) : 0;
    const wasteful = Boolean(p.perishable && log && base > 0 && log.leftover * 100 > base * rule.wasteOver);
    const boost = early || pace ? ROLLING_BOOST : 100;
    const trim = wasteful ? ROLLING_TRIM : 100;
    const num = planned * wNow * boost * trim;
    const den = wPlan * 100 * 100;
    const target = Math.floor((2 * num + den) / (2 * den));
    const onShelf = log ? log.leftover : 0;
    wanted[p.id] = Math.max(0, target - onShelf);
    const why = [`planned ${planned}`];
    if (wNow !== wPlan) why.push(`${WEATHER[weatherNow].label.toLowerCase()} now x${(wNow / wPlan).toFixed(2)}`);
    if (early) why.push(`sold out at ${log.soldOutAt} x1.25`);
    else if (pace) why.push(`sold ${log.sold} of ${plannedDone} planned x1.25`);
    if (wasteful) why.push(`${Math.round((log.leftover * 100) / base)}% left x0.85`);
    let reason = `${why.join(" · ")} = ${target}`;
    if (onShelf) reason += `, minus ${onShelf} still on the shelf`;
    items.push({ id: p.id, name: p.name, planned, target, onShelf, boosted: early || pace, trimmed: wasteful, reason });
  }
  const { out, used } = capByPantry(wanted, stockKg);
  const result = { stage, wave: rule.next, weatherNow, items: [], usedGrams: used };
  let total = 0;
  let plannedTotal = 0;
  for (const it of items) {
    const { bake, cappedBy } = out[it.id];
    const full = { ...it, wanted: wanted[it.id], bake, cappedBy, reason: it.reason + ` → bake ${bake}${cappedBy ? ` (limited by ${cappedBy})` : ""}.` };
    result.items.push(full);
    total += bake;
    plannedTotal += it.planned;
    result[`${it.id}${label}Planned`] = it.planned;
    result[`${it.id}${label}Target`] = it.target;
    result[`${it.id}${label}Bake`] = bake;
    result[`${it.id}CappedBy`] = cappedBy;
  }
  result[`${rule.next}BakeTotal`] = total;
  result[`${rule.next}PlannedTotal`] = plannedTotal;
  for (const ing of INGREDIENTS) result[`${ing.id}${label}Kg`] = used[ing.id] / 1000;
  return result;
}

// Combines the three wave logs of one day into the full-day evening log.
export function closeDay(shiftLog) {
  const out = {};
  for (const p of PRODUCTS) {
    const waves = ["morning", "lunch", "evening"].map((w) => cleanWaveLog(shiftLog && shiftLog[w] && shiftLog[w].products && shiftLog[w].products[p.id], `${p.name} (${w})`));
    if (waves.every((w) => !w)) continue;
    const [m, l, e] = waves;
    if (m && l && l.carriedIn !== m.leftover) throw new Error(`${p.name}: lunch carried in ${l.carriedIn}, but the morning left ${m.leftover}.`);
    if (l && e && e.carriedIn !== l.leftover) throw new Error(`${p.name}: the evening carried in ${e.carriedIn}, but lunch left ${l.leftover}.`);
    const baked = waves.reduce((t, w) => t + (w ? w.baked : 0), 0);
    const sold = waves.reduce((t, w) => t + (w ? w.sold : 0), 0);
    const last = e || l || m;
    const first = m || l || e;
    if (first.carriedIn + baked - sold !== last.leftover) throw new Error(`${p.name}: the day's waves do not add up.`);
    out[p.id] = { baked: first.carriedIn + baked, leftover: last.leftover, soldOutAt: last.leftover === 0 && last.soldOutAt ? last.soldOutAt : null, sold };
  }
  return out;
}

// One entry point for the four checkpoints (see above).
export function planRollingShift(stage, shiftLog, baseDayPlan, pantryStock) {
  if (!ROLLING_STAGES.includes(stage)) throw new Error(`the stage must be one of ${ROLLING_STAGES.join(", ")}, got: ${stage}`);
  if (stage === "night_before") {
    const plan = asPlan(baseDayPlan);
    const morning = Object.fromEntries(plan.items.map((i) => [i.id, i.waves.morning]));
    const g = gramsFor(morning);
    const result = { stage, wave: "morning", plan, items: plan.items.map((i) => ({ id: i.id, name: i.name, bake: i.waves.morning, dayBake: i.bake, reason: i.reason })), usedGrams: g };
    result.morningBakeTotal = plan.morningTotal;
    result.dayBakeTotal = plan.totalBake;
    result.dayRevenue = plan.revenue;
    for (const i of plan.items) {
      result[`${i.id}MorningBake`] = i.waves.morning;
      result[`${i.id}DayBake`] = i.bake;
    }
    for (const ing of INGREDIENTS) {
      const need = g[ing.id];
      const v = pantryStock ? Number(pantryStock[ing.id] || 0) : null;
      const have = v === null ? null : Math.round(v * 1000);
      result[`${ing.id}MorningKg`] = need / 1000;
      result[`${ing.id}MorningShortKg`] = have === null || have >= need ? 0 : Math.ceil((need - have) / 100) / 10;
    }
    return result;
  }
  if (stage === "end_of_day") {
    const day = closeDay(shiftLog);
    const result = { stage, day };
    for (const [id, d] of Object.entries(day)) {
      result[`${id}DayBaked`] = d.baked;
      result[`${id}DaySold`] = d.sold;
      result[`${id}DayLeftover`] = d.leftover;
      result[`${id}DaySoldOutAt`] = d.soldOutAt;
    }
    return result;
  }
  return nextWave(stage, shiftLog, asPlan(baseDayPlan), pantryStock);
}
