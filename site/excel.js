// Excel / CSV export and import, with no libraries.
// .xls is written as Excel 2003 XML Spreadsheet (five real worksheets); Excel and
// LibreOffice open it directly. .csv holds the same five sheets as labelled sections.
import { PRODUCTS, WEATHER, EVENTS, DAYS, WAVES, LOCATIONS, DEFAULT_LOCATION, dayOfDate, planTomorrow, forecastDays, money } from "./planner.js";
import { FORECAST_DAYS } from "./dataset.js";
import { checkState } from "./history.js";
import { INGREDIENTS, STATUS, pantryCheck } from "./materials.js";

export const SHEET_PAST = "Past_Sales_&_Weather";
export const SHEET_FORECAST = "Weather_&_Sales_Forecast";
export const SHEET_MATERIALS = "Raw_Materials_&_Pantry";
export const SHEET_WEATHER = "Weather_12M";
export const SHEET_OUTLOOK = "Forecast_30D";

const PAST_HEADER = ["date", "weekday", "weather", "temp_c", "event", "location", "product_id", "product", "baked", "sold", "leftover", "sold_out_at", "revenue_eur"];
const FORECAST_HEADER = ["date", "weekday", "weather", "temp_c", "event", "product_id", "product", "planned_bake", "expected_sales", "projected_revenue_eur", "best_case_eur", "net_margin_eur", "planned_morning_06_11", "planned_lunch_11_15", "planned_evening_15_19", "reason"];
const WEATHER_HEADER = ["date", "season", "condition", "temp_c", "precip_mm", "weather_multiplier"];
const OUTLOOK_HEADER = ["date", "weekday", "weather_basis", "weather_multiplier", "event", "location", ...PRODUCTS.map((p) => `${p.id}_units`), "total_units", "projected_revenue_eur", "low_if_rain_eur", "high_if_sunny_eur"];
const MATERIALS_HEADER = ["ingredient_id", "ingredient", "need_kg_all_day", "need_kg_morning", "need_kg_lunch", "need_kg_evening", "stock_kg", "status", "restock_kg"];

export function forecastPlan(state) {
  const today = state.days[state.days.length - 1];
  const f = state.forecast;
  return planTomorrow({ tomorrow: { day: f.day || dayOfDate(f.date), weather: f.weather, event: f.event, location: state.location || DEFAULT_LOCATION }, today: today.products });
}

// The 30-day outlook: day 1 is tomorrow's real plan, days 2–30 the seasonal forecast.
export function outlook(state, days = FORECAST_DAYS) {
  const today = state.days[state.days.length - 1];
  const f = state.forecast;
  return forecastDays({
    start: f.date,
    days,
    weather: state.weather || [],
    location: state.location || DEFAULT_LOCATION,
    firstDay: { tomorrow: { weather: f.weather, event: f.event }, today: today.products },
  });
}

// The five sheets as rows of cells (numbers stay numbers).
export function sheets(state) {
  const past = [PAST_HEADER];
  for (const d of state.days) {
    for (const p of PRODUCTS) {
      const log = d.products[p.id];
      if (!log) continue;
      const sold = log.baked - log.leftover;
      past.push([d.date, dayOfDate(d.date), d.weather, d.tempC ?? "", d.event, state.location || DEFAULT_LOCATION, p.id, p.name, log.baked, sold, log.leftover, log.soldOutAt || "", money(sold * p.priceCents)]);
    }
  }
  const plan = forecastPlan(state);
  const f = state.forecast;
  const forecast = [FORECAST_HEADER];
  for (const item of plan.items) {
    forecast.push([f.date, f.day || dayOfDate(f.date), f.weather, f.tempC ?? "", f.event, item.id, item.name, item.bake, item.expected, money(item.revenueCents), money(item.bestCaseCents), money(item.netMarginCents), ...WAVES.map((w) => item.waves[w.id]), item.reason]);
  }
  const check = pantryCheck(plan, state.pantry);
  const materials = [MATERIALS_HEADER];
  for (const row of check.rows) {
    materials.push([row.id, row.name, row.needKg, ...WAVES.map((w) => row.waveKg[w.id]), state.pantry ? row.stockKg : "", state.pantry ? STATUS[row.status].label : "", state.pantry ? row.restockKg : ""]);
  }
  const weather = [WEATHER_HEADER];
  for (const w of state.weather || []) weather.push([w.date, w.season, w.condition, w.tempC, w.precipMm, WEATHER[w.condition].factor / 100]);
  const ahead = [OUTLOOK_HEADER];
  if (state.weather && state.weather.length) {
    for (const d of outlook(state)) {
      ahead.push([d.date, d.day, d.real ? `tomorrow's forecast: ${d.weather}` : "seasonal average", d.weatherFactor, d.event, state.location || DEFAULT_LOCATION, ...PRODUCTS.map((p) => d.perProduct[p.id]), d.units, d.revenue, d.low, d.high]);
    }
  }
  return { [SHEET_PAST]: past, [SHEET_FORECAST]: forecast, [SHEET_MATERIALS]: materials, [SHEET_WEATHER]: weather, [SHEET_OUTLOOK]: ahead };
}

const csvCell = (v) => {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(state) {
  const all = sheets(state);
  const lines = [];
  for (const [name, rows] of Object.entries(all)) {
    if (lines.length) lines.push("");
    lines.push(`[${name}]`);
    for (const row of rows) lines.push(row.map(csvCell).join(","));
  }
  // The byte-order mark makes Excel read the file as UTF-8 (so € and · show correctly).
  return "﻿" + lines.join("\n") + "\n";
}

const xmlEscape = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function toXls(state) {
  const all = sheets(state);
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?mso-application progid="Excel.Sheet"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    ' <Styles><Style ss:ID="h"><Font ss:Bold="1"/><Interior ss:Color="#FAF6F0" ss:Pattern="Solid"/></Style></Styles>',
  ];
  for (const [name, rows] of Object.entries(all)) {
    out.push(` <Worksheet ss:Name="${xmlEscape(name)}">`, "  <Table>");
    rows.forEach((row, r) => {
      const cells = row.map((v) => {
        const type = typeof v === "number" ? "Number" : "String";
        const style = r === 0 ? ' ss:StyleID="h"' : "";
        return `<Cell${style}><Data ss:Type="${type}">${xmlEscape(v)}</Data></Cell>`;
      });
      out.push(`   <Row>${cells.join("")}</Row>`);
    });
    out.push("  </Table>", " </Worksheet>");
  }
  out.push("</Workbook>");
  return out.join("\n") + "\n";
}

// ---------- import ----------

function parseCsvLine(line) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === ";") { cells.push(cell); cell = ""; }
    else cell += ch;
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

// CSV: either our two-section file, or one plain table of past sales.
export function parseCsv(text) {
  const sections = {};
  let current = SHEET_PAST;
  for (const raw of String(text).replace(/^﻿/, "").split(/\r?\n/)) {
    if (raw.trim() === "") continue;
    const marker = /^\[(.+)\]\s*,*$/.exec(raw.trim());
    if (marker) { current = marker[1]; continue; }
    (sections[current] ||= []).push(parseCsvLine(raw));
  }
  return fromSheets(sections);
}

const xmlUnescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

// .xls written by this app (Excel 2003 XML). Binary .xls/.xlsx are refused with a message.
export function parseXls(text) {
  const s = String(text);
  if (!/<Workbook[\s>]/.test(s)) {
    throw new Error("this file is not an Excel XML spreadsheet. In Excel, use Save As > CSV, then import the CSV.");
  }
  const sections = {};
  for (const ws of s.matchAll(/<(?:ss:)?Worksheet[^>]*?ss:Name="([^"]*)"[^>]*>([\s\S]*?)<\/(?:ss:)?Worksheet>/g)) {
    const rows = [];
    for (const row of ws[2].matchAll(/<(?:ss:)?Row[^>]*>([\s\S]*?)<\/(?:ss:)?Row>/g)) {
      const cells = [...row[1].matchAll(/<(?:ss:)?Data[^>]*>([\s\S]*?)<\/(?:ss:)?Data>/g)].map((m) => xmlUnescape(m[1].replace(/<[^>]+>/g, "")).trim());
      rows.push(cells);
    }
    sections[xmlUnescape(ws[1])] = rows;
  }
  return fromSheets(sections);
}

function productFor(value) {
  const v = String(value).toLowerCase();
  return PRODUCTS.find((p) => p.id === v || p.name.toLowerCase() === v);
}

function fromSheets(sections) {
  const past = sections[SHEET_PAST];
  if (!past || past.length < 2) throw new Error(`no "${SHEET_PAST}" sheet with rows was found.`);
  const header = past[0].map((h) => h.toLowerCase());
  const col = (name) => header.indexOf(name);
  for (const need of ["date", "weather", "event", "baked", "leftover"]) {
    if (col(need) < 0) throw new Error(`the "${SHEET_PAST}" sheet has no "${need}" column.`);
  }
  const productCol = col("product_id") >= 0 ? col("product_id") : col("product");
  if (productCol < 0) throw new Error(`the "${SHEET_PAST}" sheet has no "product_id" or "product" column.`);

  const byDate = new Map();
  let location = null;
  past.slice(1).forEach((row, i) => {
    const where = `${SHEET_PAST} row ${i + 2}`;
    const product = productFor(row[productCol]);
    if (!product) throw new Error(`${where}: unknown product "${row[productCol]}".`);
    const date = row[col("date")];
    const weather = String(row[col("weather")]).toLowerCase();
    const eventRaw = String(row[col("event")]);
    const event = Object.keys(EVENTS).find((k) => k.toLowerCase() === eventRaw.toLowerCase());
    if (!WEATHER[weather]) throw new Error(`${where}: unknown weather "${row[col("weather")]}".`);
    if (!event) throw new Error(`${where}: unknown event "${eventRaw}".`);
    const day = byDate.get(date) || { date, weather, event, tempC: col("temp_c") >= 0 ? row[col("temp_c")] : null, products: {} };
    const soldOutAt = col("sold_out_at") >= 0 && row[col("sold_out_at")] ? row[col("sold_out_at")] : null;
    day.products[product.id] = { baked: Number(row[col("baked")]), leftover: Number(row[col("leftover")]), soldOutAt };
    if (col("location") >= 0 && LOCATIONS[row[col("location")]]) location = row[col("location")];
    byDate.set(date, day);
  });

  let forecast = {};
  const fc = sections[SHEET_FORECAST];
  if (fc && fc.length >= 2) {
    const h = fc[0].map((x) => x.toLowerCase());
    const r = fc[1];
    forecast = { weather: String(r[h.indexOf("weather")] || "").toLowerCase(), tempC: r[h.indexOf("temp_c")], event: r[h.indexOf("event")] };
    const day = r[h.indexOf("weekday")];
    if (DAYS.includes(day)) forecast.day = day;
  }

  let pantry = null;
  const mat = sections[SHEET_MATERIALS];
  if (mat && mat.length >= 2) {
    const h = mat[0].map((x) => x.toLowerCase());
    const idCol = h.indexOf("ingredient_id");
    const stockCol = h.indexOf("stock_kg");
    if (idCol >= 0 && stockCol >= 0) {
      pantry = {};
      for (const r of mat.slice(1)) {
        const ing = INGREDIENTS.find((i) => i.id === r[idCol]);
        if (ing && r[stockCol] !== "") pantry[ing.id] = Number(r[stockCol]);
      }
    }
  }
  let weather = null;
  const ws = sections[SHEET_WEATHER];
  if (ws && ws.length >= 2) {
    const h = ws[0].map((x) => x.toLowerCase());
    const c = (n) => h.indexOf(n);
    for (const need of ["date", "condition", "temp_c"]) {
      if (c(need) < 0) throw new Error(`the "${SHEET_WEATHER}" sheet has no "${need}" column.`);
    }
    weather = ws.slice(1).map((r) => ({ date: r[c("date")], condition: String(r[c("condition")]).toLowerCase(), tempC: r[c("temp_c")], precipMm: c("precip_mm") >= 0 ? r[c("precip_mm")] : 0 }));
  }
  return checkState({ days: [...byDate.values()], forecast, pantry, weather, location });
}
