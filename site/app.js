// Smart Bake Planner: the page. All rules live in planner.js, analytics.js and materials.js;
// this file only reads input, calls them and draws the results.
import { PRODUCTS, WEATHER, EVENTS, DAYS, WAVES, LOCATIONS, DEFAULT_LOCATION, MORNING_SELL_OUT, WASTE_LIMIT_PCT, dayOfDate, planTomorrow, cleanLog, locationFor, planSameDayRecovery, planRollingShift, cleanWaveLog } from "./planner.js";
import { INGREDIENTS, STATUS, pantryCheck, pullList, kitchenAlerts } from "./materials.js";
import { VENDORS, recommendVendorOrders } from "./vendors.js";
import { buildDailyBriefing } from "./briefing.js";
import { kpis, averageSold, monthlySales, monthlyWeather } from "./analytics.js";
import { renderMonthly, renderWeather, renderOutlook } from "./charts.js";
import { loadState, saveState, clearState, seedState, nextDate, checkPantry } from "./history.js";
import { parseNote } from "./parser.js";
import { toCsv, toXls, parseCsv, parseXls, outlook, sheets } from "./excel.js";

const $ = (id) => document.getElementById(id);
const euro = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const euro0 = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const shortDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const WEATHER_ICON = { clear: "🌤️", cloudy: "☁️", sunny: "☀️", rain: "🌧️", storm: "⛈️" };
const EVENT_ICON = { normal: "", holiday: "🎒", officeRush: "💼", market: "🎪", festival: "🎉" };
const PLURAL = { loaf: "loaves" };
const unitWord = (p, n) => (n === 1 ? p.unit : PLURAL[p.unit] || `${p.unit}s`);
const kg = (v) => `${v.toLocaleString("en-IE", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} kg`;
let shift = "all"; // all | morning | lunch | evening
const COLORS = { sold: "#34A87F", waste: "#D4892A", unmet: "#9A70C2", plan: "#ECE6DA" };

const SHIFT_PRESETS = {
  rush: { stage: "after_morning", note: "Morning check-in: croissants 88 baked, sold out at 10:15! Sourdough 40 baked, 10 left. Cinnamon buns 17 baked, 2 left. Biscotti 10 baked, 3 left. Sunny now." },
  slow: { stage: "after_lunch", note: "Lunch check-in: croissants 50 baked, 15 left. Sourdough 16 baked, 9 left. Cinnamon buns 30 baked, 10 left. Biscotti 12 baked, 5 left. Raining now." },
};
const STAGE_WAVE = { after_morning: "morning", after_lunch: "lunch", end_of_day: "evening" };
const STAGE_TEXT = {
  night_before: { label: "Type or say your closing notes", hint: "Closing time: log today, and get tomorrow's full plan plus the morning batch to prepare tonight." },
  after_morning: { label: "11:00 check-in: how did the morning go?", hint: "Log the morning wave (06:00–11:00): baked, left on the shelf, sold-out time, weather now. You get the lunch batch to bake now." },
  after_lunch: { label: "15:00 check-in: how did lunch go?", hint: "Log the lunch wave (11:00–15:00). Morning leftovers are carried in. You get the evening batch to bake now." },
  end_of_day: { label: "Closing: how did the evening go?", hint: "Log the evening wave (15:00–19:00). The three waves add up to today's closing log, which plans tomorrow." },
};
const SHIFT_KEY = "smart-bake-planner/v2/shifts";
const ORDER_KEY = "smart-bake-planner/v2/orders";
const ALERT_KEY = "smart-bake-planner/v2/alert-quiet";
const OPENS_AT = "06:00";
const CHECK_KEY = "smart-bake-planner/v2/checklist";
const BRIEF_KEY = "smart-bake-planner/v2/briefing-mode";

const PRESETS = {
  morning: "Croissants 120 baked, sold out at 10:30 this morning! Sourdough 80 baked, 4 left. Cinnamon buns 70 baked, 3 left. Biscotti 40 baked, 2 left. Cloudy today, clear Saturday tomorrow.",
  friday: "Baked 160 croissants, sold out at 2 pm! Sourdough 80 baked, 6 left. Cinnamon buns 70 baked, 5 left. Biscotti 40 baked, 4 left. Sunny today. Tomorrow is Saturday, sunny with the weekend market.",
  rainy: "Quiet Monday. Sourdough 60 baked, 5 left. Croissants 120 baked, 9 left. Cinnamon buns 50 baked, 4 left. Biscotti 30 baked, 3 left. Cloudy today, heavy rain tomorrow (Tuesday).",
  waste: "Sourdough 60 baked, 14 left - far too many. Croissants 120 baked, 8 left. Cinnamon buns 50 baked, 6 left. Biscotti 30 baked, 7 left. Clear today, dry Thursday tomorrow, office rush.",
};

const storage = (() => {
  try {
    const s = window.localStorage;
    s.getItem("smart-bake-planner/probe");
    return s;
  } catch {
    return null;
  }
})();

let state = loadState(storage);
let draft = draftFromState();
let savedPlan = safePlan(draft);
let lastGood = null;
let lastRecovery = null;
let lastPull = null;
let stage = "night_before";
let leadChoice = "auto";
let vendorOverrides = {};
let lastOrderPlan = null;
let orders = loadJSON(ORDER_KEY, []);
let quiet = loadJSON(ALERT_KEY, {});
let checks = loadJSON(CHECK_KEY, {});
let briefMode = loadJSON(BRIEF_KEY, null) || (Number(new Date().getHours()) < 14 ? "morning" : "closing");
let shifts = null;
let currentTab = "log";
const view = { months: 6, weather: 12, outlook: 30 };
const SEED_JSON = JSON.stringify(seedState());
const TABS = ["log", "plan", "materials", "analytics", "data"];
const VIEW_TITLES = { log: "Shift log & recovery", plan: "Tomorrow's bake & waves", materials: "Raw materials & suppliers", analytics: "Analytics: sales, weather & outlook", data: "Excel database" };

// ---------- draft (what the evening log currently says) ----------

function draftFromState() {
  const today = state.days[state.days.length - 1];
  const products = {};
  for (const p of PRODUCTS) {
    const log = today.products[p.id];
    products[p.id] = log ? { baked: log.baked, leftover: log.leftover, soldOutAt: log.soldOutAt || "" } : { baked: "", leftover: "", soldOutAt: "" };
  }
  const f = state.forecast;
  return {
    products,
    todayWeather: today.weather,
    tomorrow: { day: f.day || dayOfDate(f.date), weather: f.weather, event: f.event, tempC: f.tempC ?? "" },
  };
}

function draftLogs(d) {
  const out = {};
  for (const p of PRODUCTS) {
    const x = d.products[p.id];
    if (x.baked === "" && x.leftover === "" && !x.soldOutAt) continue;
    out[p.id] = { baked: x.baked === "" ? NaN : Number(x.baked), leftover: x.leftover === "" ? 0 : Number(x.leftover), soldOutAt: x.soldOutAt || null };
  }
  return out;
}

function tomorrowOf(d) {
  return { day: d.tomorrow.day, weather: d.tomorrow.weather, event: d.tomorrow.event, location: state.location || DEFAULT_LOCATION };
}

function safePlan(d) {
  try {
    return planTomorrow({ tomorrow: tomorrowOf(d), today: draftLogs(d) });
  } catch {
    return null;
  }
}

// History with today's record replaced by the live log.
function effectiveState() {
  const today = state.days[state.days.length - 1];
  const products = {};
  for (const [id, log] of Object.entries(draftLogs(draft))) {
    const clean = cleanLog(log, PRODUCTS.find((p) => p.id === id).name);
    products[id] = { baked: clean.baked, leftover: clean.leftover, soldOutAt: clean.soldOutAt };
  }
  const calendarDay = dayOfDate(state.forecast.date);
  const temp = draft.tomorrow.tempC === "" ? null : Number(draft.tomorrow.tempC);
  const forecast = { date: state.forecast.date, weather: draft.tomorrow.weather, tempC: Number.isFinite(temp) ? temp : null, event: draft.tomorrow.event };
  if (draft.tomorrow.day !== calendarDay) forecast.day = draft.tomorrow.day;
  const weather = (state.weather || []).map((w) => (w.date === today.date ? { ...w, condition: draft.todayWeather } : w));
  return {
    days: [...state.days.slice(0, -1), { ...today, weather: draft.todayWeather, products }],
    forecast,
    pantry: state.pantry,
    weather,
    location: state.location || DEFAULT_LOCATION,
  };
}

// ---------- view 1: tags ----------

function options(select, entries) {
  select.innerHTML = entries.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join("");
}

function buildTags() {
  $("tags").tBodies[0].innerHTML = PRODUCTS.map(
    (p) => `<tr>
      <th scope="row">${esc(p.name)}<small>${p.perishable ? "same-day" : "keeps for days"} · ${euro.format(p.priceCents / 100)}</small></th>
      <td><input type="number" min="0" step="1" inputmode="numeric" id="baked-${p.id}" aria-label="${esc(p.name)} baked" /></td>
      <td><input type="number" min="0" step="1" inputmode="numeric" id="leftover-${p.id}" aria-label="${esc(p.name)} left over" /></td>
      <td><input type="time" id="soldout-${p.id}" aria-label="${esc(p.name)} sold out at" /></td>
    </tr>`,
  ).join("");
  options($("today-weather"), Object.entries(WEATHER).map(([k, v]) => [k, v.label]));
  options($("tomorrow-weather"), Object.entries(WEATHER).map(([k, v]) => [k, `${v.label} ×${(v.factor / 100).toFixed(2)}`]));
  options($("tomorrow-event"), Object.entries(EVENTS).map(([k, v]) => [k, `${v.label} ×${(v.factor / 100).toFixed(2)}`]));
  options($("tomorrow-day"), DAYS.map((d) => [d, d]));
  options($("chart-product"), [["all", "All products"], ...PRODUCTS.map((p) => [p.id, p.name])]);

  for (const p of PRODUCTS) {
    for (const [field, key] of [["baked", "baked"], ["leftover", "leftover"], ["soldout", "soldOutAt"]]) {
      $(`${field}-${p.id}`).addEventListener("input", (e) => {
        e.target.classList.remove("from-note");
        draft.products[p.id][key] = e.target.value;
        if (key === "soldOutAt" && e.target.value) {
          draft.products[p.id].leftover = 0;
          $(`leftover-${p.id}`).value = 0;
        }
        render();
      });
    }
  }
  const bind = (id, apply) =>
    $(id).addEventListener("input", (e) => {
      e.target.classList.remove("from-note");
      apply(e.target.value);
      render();
    });
  bind("today-weather", (v) => (draft.todayWeather = v));
  bind("tomorrow-day", (v) => (draft.tomorrow.day = v));
  bind("tomorrow-weather", (v) => (draft.tomorrow.weather = v));
  bind("tomorrow-event", (v) => (draft.tomorrow.event = v));
  bind("tomorrow-temp", (v) => (draft.tomorrow.tempC = v));
}

function fillTags(marked = new Set()) {
  for (const p of PRODUCTS) {
    const x = draft.products[p.id];
    for (const [field, value] of [["baked", x.baked], ["leftover", x.leftover], ["soldout", x.soldOutAt || ""]]) {
      const input = $(`${field}-${p.id}`);
      input.value = value;
      input.classList.toggle("from-note", marked.has(`${field}-${p.id}`));
    }
  }
  const sets = [["today-weather", draft.todayWeather], ["tomorrow-day", draft.tomorrow.day], ["tomorrow-weather", draft.tomorrow.weather], ["tomorrow-event", draft.tomorrow.event], ["tomorrow-temp", draft.tomorrow.tempC]];
  for (const [id, value] of sets) {
    $(id).value = value;
    $(id).classList.toggle("from-note", marked.has(id));
  }
}

function readNote() {
  $("save-msg").textContent = "";
  if (stage !== "night_before") {
    const text = $("note").value.trim();
    if (text) readWaveNote(parseNote(text));
    return;
  }
  const text = $("note").value.trim();
  const msg = $("parse-msg");
  if (!text) {
    msg.textContent = "Type a closing note first, or pick a scenario.";
    msg.className = "parse-msg warn";
    return;
  }
  const tags = parseNote(text);
  const marked = new Set();
  const read = [];
  const warnings = [];
  for (const p of PRODUCTS) {
    const t = tags.products[p.id];
    if (!t) continue;
    const x = draft.products[p.id];
    const bits = [];
    if (t.baked !== undefined) { x.baked = t.baked; marked.add(`baked-${p.id}`); bits.push(`${t.baked} baked`); }
    if (t.soldOut) {
      x.leftover = 0;
      x.soldOutAt = t.soldOutAt || "";
      marked.add(`leftover-${p.id}`);
      marked.add(`soldout-${p.id}`);
      bits.push(t.soldOutAt ? `sold out ${t.soldOutAt}` : "sold out");
      if (!t.soldOutAt) warnings.push(`add the time ${p.name.toLowerCase()} sold out`);
    } else {
      if (t.leftover !== undefined) { x.leftover = t.leftover; marked.add(`leftover-${p.id}`); bits.push(`${t.leftover} left`); }
      if (x.soldOutAt) { x.soldOutAt = ""; marked.add(`soldout-${p.id}`); }
    }
    read.push(`${p.name.toLowerCase()} (${bits.join(", ")})`);
  }
  if (tags.todayWeather) { draft.todayWeather = tags.todayWeather; marked.add("today-weather"); }
  if (tags.location) {
    state.location = tags.location;
    saveState(storage, state);
    $("location").value = tags.location;
    $("location").classList.add("from-note");
  }
  const tm = tags.tomorrow;
  const saidTomorrow = tm.day || tm.weather || tm.event;
  if (tm.day) { draft.tomorrow.day = tm.day; marked.add("tomorrow-day"); }
  if (tm.weather) { draft.tomorrow.weather = tm.weather; marked.add("tomorrow-weather"); }
  if (saidTomorrow) {
    draft.tomorrow.event = tm.event || "normal";
    marked.add("tomorrow-event");
  }
  const untouched = PRODUCTS.filter((p) => !tags.products[p.id]).map((p) => p.name.toLowerCase());
  const parts = [];
  if (read.length) parts.push(`Read: ${read.join("; ")}.`);
  if (tags.todayWeather) parts.push(`Today ${WEATHER[tags.todayWeather].label.toLowerCase()}.`);
  if (tags.location) parts.push(`Location: ${LOCATIONS[tags.location].label.toLowerCase()}.`);
  if (saidTomorrow) {
    parts.push(`Tomorrow: ${[tm.day, tm.weather && WEATHER[tm.weather].label.toLowerCase(), EVENTS[draft.tomorrow.event].label.toLowerCase()].filter(Boolean).join(", ")}.`);
  }
  if (untouched.length && read.length) warnings.push(`not in the note, kept as before: ${untouched.join(", ")}`);
  if (!read.length && !saidTomorrow && !tags.todayWeather) warnings.push("nothing recognised. Name a product with numbers, for example \"croissants 120 baked, 8 left\"");
  msg.textContent = [...parts, ...warnings.map((w) => `Please check: ${w}.`)].join(" ");
  msg.className = warnings.length ? "parse-msg warn" : "parse-msg";
  fillTags(marked);
  render();
}

// ---------- view 2: plan ----------

function renderPlan(plan, eff) {
  const t = plan.tomorrow;
  const calendar = dayOfDate(state.forecast.date);
  $("plan-when").textContent = `For ${shortDate(state.forecast.date)}${t.day !== calendar ? `, planned as a ${t.day}` : ""}`;
  $("day-hint").textContent = t.day !== calendar ? `The calendar says ${calendar}; the plan uses ${t.day} as you set it.` : "";
  const upside = plan.bestCase - plan.revenue;
  const loc = locationFor(t.location, t.day);
  const chip = (label, value, note) => `<span class="mult"><small>${esc(label)}</small><b>×${value}</b>${note ? `<small>${esc(note)}</small>` : ""}</span>`;
  const shiftText = (sh) => (sh.morning || sh.lunch || sh.evening ? `waves ${["morning", "lunch", "evening"].map((w) => `${sh[w] > 0 ? "+" : ""}${sh[w]}`).join("/")} pts` : "no wave shift");
  $("multipliers").innerHTML = [
    chip("Weather", (WEATHER[t.weather].factor / 100).toFixed(2), WEATHER[t.weather].label),
    chip("Event", (EVENTS[t.event].factor / 100).toFixed(2), EVENTS[t.event].label),
    chip("Location", (loc.factor / 100).toFixed(2), `${t.day}: ${shiftText(loc.waveShift)}`),
  ].join("");
  $("plan-badges").innerHTML = `
    <div class="badge dark"><span>Conditions</span><b>${WEATHER_ICON[t.weather]} ${esc(WEATHER[t.weather].label)}${EVENT_ICON[t.event] ? ` · ${EVENT_ICON[t.event]}` : ""}</b><small>${esc(EVENTS[t.event].label)} · ${["Friday", "Saturday", "Sunday"].includes(t.day) ? "weekend" : "weekday"} base${eff.forecast.tempC !== null ? ` · ${eff.forecast.tempC} °C` : ""}</small></div>
    <div class="badge"><span>${shift === "all" ? "Total to bake" : `${waveOf(shift).label} wave ${waveOf(shift).hours}`}</span><b>${shift === "all" ? plan.totalBake : plan[`${shift}Total`]} items</b>${shift === "all" ? "" : `<small>of ${plan.totalBake} for the day</small>`}</div>
    <div class="badge good"><span>Projected revenue</span><b>${euro.format(plan.revenue)}</b></div>
    <div class="badge"><span>Best case (all sold)</span><b>${euro.format(plan.bestCase)}</b><small>+${euro.format(upside)} upside</small></div>
    <div class="badge"><span>Net margin after costs</span><b>${euro.format(plan.netMargin)}</b></div>`;

  $("products").innerHTML = plan.items
    .map((item) => {
      const p = PRODUCTS.find((x) => x.id === item.id);
      const before = savedPlan && savedPlan.items.find((x) => x.id === item.id);
      const diff = before ? item.bake - before.bake : 0;
      const delta = diff === 0 ? "" : `<p class="delta ${diff > 0 ? "up" : "down"}">${diff > 0 ? "▲" : "▼"} ${Math.abs(diff)} vs. the saved log</p>`;
      const tags = `${item.boosted ? '<span class="tag boost">Sell-out boost +25%</span>' : ""}${item.trimmed ? '<span class="tag trim">Waste trim −15%</span>' : ""}`;
      return `<article class="product">
        <header><h3>${esc(item.name)}</h3><span class="shelf">${p.perishable ? `Same-day · trimmed if over ${WASTE_LIMIT_PCT}% is left` : "Keeps for days · never trimmed"}</span></header>
        ${bigNumber(item, p)}
        ${delta}
        ${wavePills(item)}
        <div style="padding:0.5rem 1.1rem 0">${tags}</div>
        <div class="money">
          <div><span>Projected</span><b>${euro.format(item.revenueCents / 100)}</b></div>
          <div><span>Best case</span><b>${euro.format(item.bestCaseCents / 100)}</b></div>
          <div><span>Net margin</span><b>${euro.format(item.netMarginCents / 100)}</b></div>
        </div>
        <div class="why"><h4>Why this number?</h4><p>${esc(item.reason)}</p></div>
      </article>`;
    })
    .join("");
}

function waveOf(id) {
  return WAVES.find((w) => w.id === id);
}

function bigNumber(item, p) {
  if (shift === "all") return `<div class="big"><b>${item.bake}</b><span>${esc(unitWord(p, item.bake))} to bake</span></div>`;
  const n = item.waves[shift];
  const w = waveOf(shift);
  return `<div class="big"><b>${n}</b><span>${esc(unitWord(p, n))} for the ${w.label.toLowerCase()} wave (${w.hours})</span></div><p class="of-day">of ${item.bake} for the whole day</p>`;
}

function wavePills(item) {
  const pills = WAVES.map(
    (w) => `<span class="wave${shift === w.id ? " on" : ""}" title="${w.label} ${w.hours}: ${item.waves.share[w.id]}% of the bake"><small>${w.label}</small><small>${w.hours}</small><b>${item.waves[w.id]}</b></span>`,
  ).join("");
  const note = item.boosted ? '<p class="wave-note">Sold out early today: 10 points moved from the morning to lunch and evening.</p>' : "";
  return `<div class="waves" aria-label="Intraday waves">${pills}</div>${note}`;
}

function syncShiftButtons() {
  document.querySelectorAll("[data-shift]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.shift === shift)));
}

// ---------- view 3: raw materials & pantry ----------

function buildPantry() {
  $("pantry").tBodies[0].innerHTML = INGREDIENTS.map(
    (ing) => `<tr id="row-${ing.id}">
      <th scope="row">${esc(ing.name)}</th>
      <td class="n" data-col="shift"></td>
      <td class="n day-col" data-col="day"></td>
      <td class="n"><input type="number" min="0" step="0.1" inputmode="decimal" id="stock-${ing.id}" aria-label="${esc(ing.name)} stock in kg" /></td>
      <td data-col="status"></td>
    </tr>`,
  ).join("");
  for (const ing of INGREDIENTS) {
    const input = $(`stock-${ing.id}`);
    input.addEventListener("input", () => {
      state.pantry = { ...(state.pantry || {}), [ing.id]: input.value };
      renderMaterialsOnly();
    });
    input.addEventListener("change", () => {
      try {
        state.pantry = checkPantry(state.pantry);
        saveState(storage, state);
        flash("pantry-msg", "Pantry stock saved in this browser.");
      } catch (problem) {
        flash("pantry-msg", problem.message);
      }
    });
  }
}

function fillPantry() {
  for (const ing of INGREDIENTS) $(`stock-${ing.id}`).value = state.pantry ? state.pantry[ing.id] : "";
}

function clockNow() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function renderRecovery() {
  const box = $("recovery");
  const card = $("recovery-card");
  const today = state.days[state.days.length - 1];
  let r;
  try {
    r = planSameDayRecovery({ today: draftLogs(draft), now: $("now-time").value || clockNow(), day: dayOfDate(today.date), location: state.location || DEFAULT_LOCATION, stockKg: state.pantry });
  } catch (problem) {
    lastRecovery = null;
    card.classList.remove("alert");
    box.innerHTML = `<p class="hint">${esc(problem.message)}</p>`;
    return;
  }
  lastRecovery = r.rebakeTotal > 0 ? r : null;
  card.classList.toggle("alert", r.triggered > 0);
  if (!r.triggered) {
    box.innerHTML = `<p class="calm">✓ Nothing sold out before ${MORNING_SELL_OUT} today, so no emergency re-bake is needed. Tomorrow's plan already reacts to later sell-outs.</p>`;
    return;
  }
  const rows = r.items
    .filter((i) => i.soldOutAt)
    .map((i) => {
      const p = PRODUCTS.find((x) => x.id === i.id);
      const capped = i.cappedBy ? `<span class="stock bad">✕ limited by ${esc(i.cappedBy)} (wanted ${i.wanted.lunch} + ${i.wanted.evening})</span>` : "";
      return `<tr><th scope="row">${esc(i.name)}<small>sold out at ${esc(i.soldOutAt)}</small></th><td class="n big-n">${i.lunch}</td><td class="n big-n">${i.evening}</td><td class="n">${euro.format(((i.lunch + i.evening) * p.priceCents) / 100)}</td><td>${capped}</td></tr>`;
    })
    .join("");
  const used = Object.entries(r.usedGrams).filter(([, g]) => g > 0).map(([id, g]) => `${INGREDIENTS.find((x) => x.id === id).name} ${kg(g / 1000)}`).join(" · ");
  box.innerHTML = r.rebakeTotal > 0 || rows
    ? `<div class="table-scroll"><table class="compare rebake"><thead><tr><th scope="col">Bake now</th><th scope="col" class="n">Lunch 11–15</th><th scope="col" class="n">Evening 15–19</th><th scope="col" class="n">Extra sales</th><th scope="col">Pantry</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><th scope="row">Total</th><td class="n" colspan="2">${r.rebakeTotal} items</td><td class="n">${euro.format(r.rebakeRevenue)}</td><td></td></tr></tfoot></table></div>
      <p class="hint">At ${esc(r.now)}: each wave is re-baked at today's planned share of the bake, for the part of the wave still to come${r.noStockGiven ? "" : ", within the pantry stock"}. ${used ? `Uses ${esc(used)}.` : ""} Tomorrow's plan already includes the +25% sell-out boost.</p>`
    : "";
}

function renderMaterials(plan) {
  let check;
  try {
    const incoming = incomingOnTime();
    const used = Object.fromEntries(INGREDIENTS.map((i) => [i.id, (lastRecovery ? lastRecovery.usedGrams[i.id] : 0) + (lastPull ? lastPull.usedGrams[i.id] : 0) - incoming[i.id]]));
    check = pantryCheck(plan, state.pantry, used);
    const notes = [];
    if (lastRecovery) notes.push(`today's suggested emergency re-bake (${lastRecovery.rebakeTotal} items)`);
    if (lastPull) notes.push(`the ${lastPull.wave} batch pulled at the ${lastPull.at} check-in (${lastPull.total} items)`);
    if (Object.values(incoming).some((g) => g > 0)) notes.push("purchase orders arriving before opening");
    $("pantry-rebake").textContent = notes.length ? `Stock shown after ${notes.join(" and ")}. The Excel export lists the stock as entered.` : "";
  } catch (problem) {
    $("pantry-msg").textContent = problem.message;
    return;
  }
  const incomingNow = incomingOnTime();
  const w = shift === "all" ? null : waveOf(shift);
  $("need-head").textContent = w ? `Needed: ${w.label} ${w.hours}` : "Needed tomorrow";
  $("pantry").classList.toggle("all-day", !w);
  for (const row of check.rows) {
    const tr = $(`row-${row.id}`);
    tr.querySelector('[data-col="shift"]').textContent = kg(w ? row.waveKg[w.id] : row.needKg);
    tr.querySelector('[data-col="day"]').textContent = kg(row.needKg);
    const st = STATUS[row.status];
    const icon = row.status === "ok" ? "✓" : row.status === "low" ? "!" : "✕";
    tr.querySelector('[data-col="status"]').innerHTML = `<span class="stock ${st.tone}">${icon} ${esc(st.label)}${row.restockKg ? ` (+${kg(row.restockKg)})` : ""}</span>${incomingNow[row.id] ? `<small class="why-line">incl. ${kg(incomingNow[row.id] / 1000)} on order, arriving before opening</small>` : ""}`;
  }
  const parts = [];
  if (check.restockCount) parts.push(`<span class="stock bad">✕ ${check.restockCount} to order</span>`);
  if (check.lowCount) parts.push(`<span class="stock warn">! ${check.lowCount} low buffer</span>`);
  if (!parts.length) parts.push('<span class="stock good">✓ The pantry covers tomorrow</span>');
  $("pantry-summary").innerHTML = parts.join(" ");
  renderVendors(check);
  renderAlerts(plan);
  renderBriefing(plan);
}

// ---------- purchase orders & kitchen alerts ----------

function loadJSON(key, fallback) {
  try {
    const raw = storage && storage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function saveJSON(key, value) {
  if (storage) storage.setItem(key, JSON.stringify(value));
}

const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const atOpening = () => `${state.forecast.date} ${OPENS_AT}`;

// Hours from now (today's date, the clock) until the bakery opens tomorrow.
function leadToOpening() {
  return (1440 - minutesOf(clockNow()) + minutesOf(OPENS_AT)) / 60;
}

function leadHours() {
  return leadChoice === "auto" ? Math.round(leadToOpening() * 4) / 4 : Number(leadChoice);
}

// Grams per ingredient from purchase orders still incoming that arrive before tomorrow's opening.
function incomingOnTime() {
  const g = Object.fromEntries(INGREDIENTS.map((i) => [i.id, 0]));
  for (const o of orders) {
    if (o.status === "incoming" && `${o.arriveDate} ${o.arriveTime}` <= atOpening()) g[o.ingredient] += Math.round(o.kg * 1000);
  }
  return g;
}

function renderVendors(check) {
  const shortfalls = check.rows.filter((r) => r.restockKg > 0).map((r) => ({ ingredient: r.id, kg: r.restockKg }));
  const lead = leadHours();
  document.querySelectorAll("[data-lead]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lead === leadChoice)));
  let rec;
  try {
    rec = recommendVendorOrders(shortfalls, { leadHours: lead, now: clockNow(), overrides: vendorOverrides });
  } catch (problem) {
    $("vendor-hint").textContent = problem.message;
    return;
  }
  lastOrderPlan = rec;
  const modeText = { emergency: "🚨 Emergency: the nearest vendor that can deliver in time", standard: "Same day: the cheapest vendor that delivers in time", planned: "Planned ahead: the cheapest vendor" }[rec.mode];
  $("vendor-hint").textContent = `Lead time ${lead} h (now ${clockNow()}${leadChoice === "auto" ? `, until opening at ${OPENS_AT} tomorrow` : ""}). ${modeText}. Savings are against the City-Center rush price.`;
  const orderable = rec.lines.filter((l) => l.orderable);
  if (!rec.lines.length) {
    $("vendor-table").innerHTML = '<tbody><tr><td>✓ Nothing to order: the pantry (with incoming orders) covers tomorrow.</td></tr></tbody>';
  } else {
    const rows = rec.lines
      .map((l) => {
        if (!l.orderable) return `<tr><th scope="row">${esc(l.name)}</th><td class="n">${kg(l.kg)}</td><td colspan="4">${esc(l.note)}</td></tr>`;
        const select = `<select data-vendor-for="${l.ingredient}" aria-label="Switch vendor for ${esc(l.name)}">${VENDORS.map((v) => `<option value="${v.id}"${v.id === l.vendor ? " selected" : ""}>${esc(v.name)} · ${v.distanceKm} km · ${v.deliveryMinutes >= 60 ? `${v.deliveryMinutes / 60} h` : `${v.deliveryMinutes} min`}${v.id === l.recommended ? " (recommended)" : ""}</option>`).join("")}</select>`;
        return `<tr><th scope="row">${esc(l.name)}</th><td class="n">${kg(l.kg)}</td><td>${select}${l.overridden ? '<small class="why-line">switched by you</small>' : ""}</td><td>${esc(l.arrives)}${l.late ? ' <span class="stock bad">✕ arrives late</span>' : ' <span class="stock good">✓ in time</span>'}${!l.late && l.arrivesMinutes - minutesOf(clockNow()) > leadToOpening() * 60 ? ' <span class="stock warn after-open">! after tomorrow’s 06:00 opening</span>' : ""}</td><td class="n"><b>${euro.format(l.costCents / 100)}</b></td><td class="n">${l.savingCents ? euro.format(l.savingCents / 100) : "–"}</td></tr>`;
      })
      .join("");
    $("vendor-table").innerHTML = `<thead><tr><th scope="col">Ingredient</th><th scope="col" class="n">Order</th><th scope="col">Vendor</th><th scope="col">Arrives</th><th scope="col" class="n">Cost</th><th scope="col" class="n">Saved vs. rush</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><th scope="row">Total</th><td></td><td></td><td></td><td class="n">${euro.format(rec.totalCost)}</td><td class="n">${rec.totalSaving ? euro.format(rec.totalSaving) : "–"}</td></tr></tfoot>`;
    $("vendor-table").querySelectorAll("[data-vendor-for]").forEach((sel) =>
      sel.addEventListener("input", () => {
        vendorOverrides[sel.dataset.vendorFor] = sel.value;
        renderMaterialsOnly();
      }),
    );
  }
  $("place-order").disabled = orderable.length === 0;
  $("vendor-list").textContent = VENDORS.map((v) => `${v.name}: ${v.distanceKm} km, delivers in ${v.deliveryMinutes >= 60 ? `${v.deliveryMinutes / 60} h` : `${v.deliveryMinutes} min`}, ${v.note}`).join(" · ");
  renderOrders();
}

function renderOrders() {
  if (!orders.length) {
    $("orders").innerHTML = '<tbody><tr><td class="hint">No purchase orders yet.</td></tr></tbody>';
    return;
  }
  const rows = orders
    .slice()
    .reverse()
    .map((o) => {
      const onTime = `${o.arriveDate} ${o.arriveTime}` <= atOpening();
      const status = o.status === "received" ? '<span class="stock good">✓ received</span>' : onTime ? '<span class="stock warn">⏳ incoming, before opening</span>' : '<span class="stock bad">⏳ incoming, after opening</span>';
      const action = o.status === "incoming" ? `<button type="button" class="btn ghost small" data-receive="${o.id}">Received</button>` : "";
      return `<tr><th scope="row">${esc(o.name)}</th><td class="n">${kg(o.kg)}</td><td>${esc(o.vendorName)}</td><td>${esc(shortDate(o.arriveDate))} ${esc(o.arriveTime)}</td><td class="n">${euro.format(o.costCents / 100)}</td><td>${status}</td><td>${action}</td></tr>`;
    })
    .join("");
  $("orders").innerHTML = `<thead><tr><th scope="col">Ingredient</th><th scope="col" class="n">kg</th><th scope="col">Vendor</th><th scope="col">Arrives</th><th scope="col" class="n">Cost</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead><tbody>${rows}</tbody>`;
  $("orders").querySelectorAll("[data-receive]").forEach((b) =>
    b.addEventListener("click", () => {
      const o = orders.find((x) => x.id === b.dataset.receive);
      o.status = "received";
      state.pantry = { ...state.pantry, [o.ingredient]: Math.round((Number(state.pantry[o.ingredient] || 0) + o.kg) * 1000) / 1000 };
      saveState(storage, state);
      saveJSON(ORDER_KEY, orders);
      fillPantry();
      flash("order-msg", `${o.name}: ${kg(o.kg)} added to the pantry.`);
      render();
    }),
  );
}

function placeOrder() {
  if (!lastOrderPlan) return;
  const today = state.days[state.days.length - 1].date;
  const placed = [];
  for (const l of lastOrderPlan.lines.filter((x) => x.orderable)) {
    const days = Math.floor(l.arrivesMinutes / 1440);
    const m = l.arrivesMinutes % 1440;
    orders.push({
      id: `${Date.now()}-${l.ingredient}`,
      placedOn: today,
      placedAt: clockNow(),
      ingredient: l.ingredient,
      name: l.name,
      kg: l.kg,
      vendor: l.vendor,
      vendorName: l.vendorName,
      costCents: l.costCents,
      arriveDate: days ? addDaysIso(today, days) : today,
      arriveTime: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
      status: "incoming",
    });
    placed.push(`${kg(l.kg)} ${l.name.toLowerCase()} from ${l.vendorName}`);
  }
  saveJSON(ORDER_KEY, orders);
  vendorOverrides = {};
  flash("order-msg", `Ordered: ${placed.join("; ")}. Total ${euro.format(lastOrderPlan.totalCost)}.`);
  render();
}

function addDaysIso(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Stock as it stands now: after today's pulls, plus orders arriving before opening.
function stockNow() {
  const out = {};
  for (const i of INGREDIENTS) {
    const used = (lastRecovery ? lastRecovery.usedGrams[i.id] : 0) + (lastPull ? lastPull.usedGrams[i.id] : 0);
    out[i.id] = Math.max(0, Math.round(Number((state.pantry && state.pantry[i.id]) || 0) * 1000) - used) / 1000;
  }
  return out;
}

let lastAlerts = null;
function renderAlerts(plan) {
  const r = kitchenAlerts(plan, stockNow(), incomingOnTime());
  lastAlerts = r;
  const banner = $("alert-banner");
  const count = $("bell-count");
  const bell = $("bell");
  count.textContent = r.alertCount ? String(r.alertCount) : "";
  bell.classList.toggle("ringing", r.topLevel === "critical");
  bell.setAttribute("aria-label", r.alertCount ? `Kitchen stock alerts: ${r.alertCount}` : "Kitchen stock alerts: none");
  const signature = r.alerts.map((a) => `${a.ingredient}:${a.level}:${a.shortKg}`).join("|");
  const snoozed = quiet.until && Date.now() < quiet.until;
  const dismissed = quiet.signature && quiet.signature === signature;
  banner.hidden = !r.alertCount || snoozed || dismissed;
  banner.dataset.level = r.topLevel || "";
  banner.dataset.signature = signature;
  if (!r.alertCount) return;
  const top = r.alerts[0];
  $("alert-badge").textContent = top.level === "critical" ? "🚨 KITCHEN STOCK ALERT" : "⚠️ KITCHEN STOCK WARNING";
  $("alert-title").textContent = top.message;
  const rest = r.alerts.slice(1).map((a) => `${a.level === "critical" ? "🚨" : "⚠️"} ${a.message}`);
  const recipes = [...new Set(r.alerts.flatMap((a) => a.blocked.filter((b) => b.units > 0).map((b) => b.name)))];
  $("alert-more").textContent = [recipes.length ? `Affected recipes: ${recipes.join(", ")}.` : "", ...rest].filter(Boolean).join("  ·  ");
}

// ---------- daily briefing & checklist ----------

// What each checklist button does, in the baker's words.
function taskAction(t) {
  if (t.link === "log") return { label: "Log Closing →", go: "log" };
  if (t.link === "plan") return { label: "Review Waves →", go: "plan" };
  if (t.link === "materials" && (t.id === "count" || t.id.startsWith("order-") || (t.id.startsWith("alert-") && t.level))) return { label: "Order Stock →", go: "orders" };
  if (t.link === "materials") return { label: "Check Pantry →", go: "materials" };
  return null;
}

function renderBriefing(plan) {
  const today = state.days[state.days.length - 1].date;
  const date = briefMode === "morning" ? state.forecast.date : today;
  const alerts = kitchenAlerts(plan, stockNow(), incomingOnTime());
  let b;
  try {
    const logs = {};
    for (const [id, log] of Object.entries(draftLogs(draft))) logs[id] = log;
    b = buildDailyBriefing(briefMode, plan, alerts, orders, { date, today: logs });
  } catch (problem) {
    $("briefing-lines").innerHTML = `<li>${esc(problem.message)}</li>`;
    return;
  }
  document.querySelectorAll("[data-brief]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.brief === briefMode)));
  $("briefing-title").textContent = `${b.title} · ${shortDate(date)}`;
  $("briefing-when").textContent = briefMode === "morning" ? `Before the ovens go on: the plan for ${shortDate(date)}, the pantry and deliveries.` : `After closing on ${shortDate(today)}: how the day went and what tomorrow needs.`;
  $("briefing-lines").innerHTML = b.headline.map((line) => `<li>${esc(line)}</li>`).join("");
  const key = `${date}|${briefMode}`;
  const done = checks[key] || {};
  $("checklist").innerHTML = b.tasks
    .map((t) => {
      const id = `chk-${t.id}`;
      const action = taskAction(t);
      const link = action ? `<button type="button" class="btn ghost small" data-go="${action.go}">${action.label}</button>` : "";
      return `<li class="task ${t.kind}${t.level ? ` ${t.level}` : ""}${done[t.id] ? " done" : ""}"><input type="checkbox" id="${id}" data-task="${t.id}"${done[t.id] ? " checked" : ""} /><label for="${id}">${esc(t.text)}${t.detail ? `<small>${esc(t.detail)}</small>` : ""}</label>${link}</li>`;
    })
    .join("");
  const n = b.tasks.filter((t) => done[t.id]).length;
  $("check-count").textContent = `${n} of ${b.tasks.length} tasks complete`;
  $("check-bar").style.width = `${b.tasks.length ? Math.round((n * 100) / b.tasks.length) : 0}%`;
  $("briefing-progress").textContent = `${n}/${b.tasks.length}${b.tasks.some((t) => t.level === "critical" && !done[t.id]) ? " · 🚨" : ""}`;
  $("side-tracker").innerHTML = `<div class="tracker-head"><span>Next steps</span><b>${n}/${b.tasks.length}</b></div><ul>${b.tasks
    .map((t) => `<li class="${done[t.id] ? "done" : ""}${t.level === "critical" ? " critical" : ""}"><button type="button" data-track="${t.id}">${done[t.id] ? "✓" : t.level === "critical" ? "!" : "○"} ${esc(t.text)}</button></li>`)
    .join("")}</ul>`;
  $("side-tracker").querySelectorAll("[data-track]").forEach((btn) =>
    btn.addEventListener("click", () => {
      $("briefing").open = true;
      const box = $(`chk-${btn.dataset.track}`);
      box.scrollIntoView({ behavior: "smooth", block: "center" });
      box.focus({ preventScroll: true });
    }),
  );
  $("checklist").querySelectorAll("[data-task]").forEach((box) =>
    box.addEventListener("change", () => {
      checks[key] = { ...(checks[key] || {}), [box.dataset.task]: box.checked };
      saveJSON(CHECK_KEY, checks);
      renderBriefing(plan);
    }),
  );
  $("checklist").querySelectorAll("[data-go]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (btn.dataset.go === "orders") {
        goToOrders();
        return;
      }
      if (btn.dataset.go === "log" && briefMode === "closing") {
        stage = "night_before";
        renderShift();
      }
      showTab(btn.dataset.go);
      $(btn.dataset.go).scrollIntoView({ behavior: "smooth", block: "start" });
    }),
  );
}

function goToOrders() {
  showTab("materials");
  $("vendors").scrollIntoView({ behavior: "smooth", block: "start" });
  $("vendors").focus({ preventScroll: true });
}

function renderMaterialsOnly() {
  if (lastGood) renderMaterials(lastGood.plan);
}

// ---------- view 4: dashboard ----------

function renderKpis(k, plan) {
  const cards = [
    { label: "Sell-through rate", value: `${k.sellThroughPct.toFixed(1)}%`, note: `${k.unitsSold.toLocaleString("en-IE")} of ${k.unitsBaked.toLocaleString("en-IE")} items sold in ${k.daysCounted} days`, color: COLORS.sold },
    { label: "Food waste prevented", value: euro.format(k.wastePreventedEur), note: `${k.wastePreventedUnits} items not baked after high-waste days`, color: COLORS.waste },
    { label: "Missed sales recovered", value: euro.format(k.missedSalesRecoveredEur), note: `${k.missedSalesRecoveredUnits} extra items sold after sell-out boosts`, color: COLORS.unmet },
    { label: "Tomorrow's projected revenue", value: euro.format(plan.revenue), note: `best case ${euro.format(plan.bestCase)} · margin ${euro.format(plan.netMargin)}`, color: COLORS.plan },
  ];
  $("kpis").innerHTML = cards.map((c) => `<div class="kpi" style="--accent:${c.color}"><span>${c.label}</span><b>${c.value}</b><small>${esc(c.note)}</small></div>`).join("");
}

function figures(day, ids) {
  let sold = 0, waste = 0, unmet = 0, revenueCents = 0;
  for (const p of PRODUCTS) {
    if (!ids.includes(p.id)) continue;
    const log = day.products[p.id];
    if (!log) continue;
    const s = log.baked - log.leftover;
    sold += s;
    waste += log.leftover;
    revenueCents += s * p.priceCents;
    if (log.soldOutAt && log.soldOutAt < "16:00") unmet += Math.round(s * 0.25);
  }
  return { sold, waste, unmet, revenue: revenueCents / 100 };
}

function renderChart(eff, plan) {
  const filter = $("chart-product").value || "all";
  const ids = filter === "all" ? PRODUCTS.map((p) => p.id) : [filter];
  const days = eff.days.slice(-8);
  const cols = days.map((d, i) => ({ kind: i === days.length - 1 ? "today" : "past", date: d.date, weather: d.weather, event: d.event, ...figures(d, ids) }));
  const items = plan.items.filter((x) => ids.includes(x.id));
  cols.push({
    kind: "forecast", date: eff.forecast.date, weather: plan.tomorrow.weather, event: plan.tomorrow.event,
    bake: items.reduce((t, x) => t + x.bake, 0), expected: items.reduce((t, x) => t + x.expected, 0), revenue: items.reduce((t, x) => t + x.revenueCents, 0) / 100,
  });

  const W = 820, H = 330, top = 58, bottom = 46, left = 44, right = 12;
  const innerH = H - top - bottom;
  const maxVal = Math.max(...cols.map((c) => (c.kind === "forecast" ? c.bake : c.sold + c.waste + c.unmet)), 1);
  const step = [5, 10, 20, 25, 50, 100, 200, 250].find((s) => maxVal / s <= 5) || 500;
  const yMax = Math.ceil(maxVal / step) * step;
  const y = (v) => top + innerH - (v / yMax) * innerH;
  const colW = (W - left - right) / cols.length;
  const barW = Math.min(64, colW * 0.52);

  let svg = `<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#3A2A14"/><line x1="0" y1="0" x2="0" y2="7" stroke="${COLORS.waste}" stroke-width="3"/></pattern></defs>`;
  for (let v = 0; v <= yMax; v += step) {
    svg += `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(236, 230, 218, 0.08)" stroke-width="1"/><text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  // Section labels: past | today | forecast
  const pastEnd = left + colW * 7;
  svg += `<text x="${left + 4}" y="16" class="lbl">PAST · 7 DAYS</text>`;
  svg += `<rect x="${pastEnd + 2}" y="22" width="${colW - 4}" height="${H - 22 - 4}" rx="10" fill="rgba(236, 230, 218, 0.05)"/>`;
  svg += `<text x="${pastEnd + colW / 2}" y="16" text-anchor="middle" class="lbl">TODAY (LIVE)</text>`;
  svg += `<rect x="${pastEnd + colW + 2}" y="22" width="${colW - 4}" height="${H - 22 - 4}" rx="10" fill="rgba(212, 137, 42, 0.08)" stroke="${COLORS.waste}" stroke-dasharray="4 4"/>`;
  svg += `<text x="${pastEnd + colW * 1.5}" y="16" text-anchor="middle" class="lbl">FORECAST</text>`;

  cols.forEach((c, i) => {
    const cx = left + colW * i + colW / 2;
    const x = cx - barW / 2;
    let g = `<g class="col" tabindex="0" data-i="${i}"><rect class="hit" x="${left + colW * i + 2}" y="22" width="${colW - 4}" height="${H - 26}" rx="10" fill="transparent"/>`;
    let topY;
    if (c.kind === "forecast") {
      topY = y(c.bake);
      g += `<rect x="${x}" y="${topY}" width="${barW}" height="${y(0) - topY}" rx="4" fill="url(#hatch)" stroke="${COLORS.plan}" stroke-width="1.5"/>`;
      g += `<text x="${cx}" y="${topY - 22}" text-anchor="middle" class="lbl">${c.bake}</text>`;
      g += `<text x="${cx}" y="${topY - 8}" text-anchor="middle">${euro0.format(c.revenue)}</text>`;
    } else {
      let cum = 0;
      let base = y(0);
      for (const [key, val] of [["sold", c.sold], ["waste", c.waste], ["unmet", c.unmet]]) {
        if (val <= 0) continue;
        const segTop = y(cum + val);
        const h = y(cum) - segTop;
        cum += val;
        const fill = key === "unmet" ? "none" : COLORS[key];
        const stroke = key === "unmet" ? ` stroke="${COLORS.unmet}" stroke-width="2" stroke-dasharray="4 3"` : "";
        g += `<rect x="${x + (key === "unmet" ? 1 : 0)}" y="${segTop + (key === "unmet" ? 1 : 0)}" width="${barW - (key === "unmet" ? 2 : 0)}" height="${Math.max(0, h - 2)}" rx="4" fill="${fill}"${stroke}/>`;
        base = segTop;
      }
      topY = base;
      g += `<text x="${cx}" y="${topY - 8}" text-anchor="middle" class="lbl">${euro0.format(c.revenue)}</text>`;
    }
    const dateLabel = shortDate(c.date);
    g += `<text x="${cx}" y="${H - 26}" text-anchor="middle" class="${c.kind === "past" ? "" : "lbl"}">${esc(dateLabel)}</text>`;
    g += `<text x="${cx}" y="${H - 10}" text-anchor="middle">${WEATHER_ICON[c.weather]}${EVENT_ICON[c.event] ? " " + EVENT_ICON[c.event] : ""}</text>`;
    g += "</g>";
    svg += g;
  });

  const chart = $("chart");
  chart.setAttribute("viewBox", `0 0 ${W} ${H}`);
  chart.innerHTML = svg;
  chart.setAttribute("aria-label", cols.map((c) => (c.kind === "forecast" ? `Forecast ${shortDate(c.date)}: bake ${c.bake}, projected ${euro.format(c.revenue)}` : `${shortDate(c.date)}: ${c.sold} sold, ${c.waste} left over`)).join("; "));

  $("legend").innerHTML = [
    ["Sold", `background:${COLORS.sold}`],
    ["Left over (waste)", `background:${COLORS.waste}`],
    ["Uncovered demand (estimate)", `border:2px dashed ${COLORS.unmet}`],
    ["Planned bake (forecast)", `background:repeating-linear-gradient(45deg,#3A2A14 0 3px,${COLORS.waste} 3px 5px);border:1.5px solid ${COLORS.plan}`],
  ].map(([label, style]) => `<span><i style="${style}"></i>${label}</span>`).join("");

  const tip = $("tooltip");
  const show = (el) => {
    const c = cols[Number(el.dataset.i)];
    const head = `<b>${esc(shortDate(c.date))}</b> · ${c.kind === "forecast" ? "forecast" : c.kind === "today" ? "today (live)" : "past"}<br>${esc(WEATHER[c.weather].label)}, ${esc(EVENTS[c.event].label.toLowerCase())}`;
    tip.innerHTML =
      c.kind === "forecast"
        ? `${head}<br>Planned bake: ${c.bake}<br>Expected sales: ${Math.round(c.expected * 10) / 10}<br>Projected revenue: ${euro.format(c.revenue)}`
        : `${head}<br>Sold: ${c.sold}<br>Left over: ${c.waste}<br>Unmet (estimate): ${c.unmet}<br>Revenue: ${euro.format(c.revenue)}`;
    tip.hidden = false;
    const wrap = chart.parentElement.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const leftPx = Math.min(r.left - wrap.left + r.width / 2 + 8, wrap.width - tip.offsetWidth - 8);
    tip.style.left = `${Math.max(8, leftPx)}px`;
    tip.style.top = "40px";
  };
  chart.querySelectorAll(".col").forEach((el) => {
    el.addEventListener("mouseenter", () => show(el));
    el.addEventListener("focus", () => show(el));
    el.addEventListener("mouseleave", () => (tip.hidden = true));
    el.addEventListener("blur", () => (tip.hidden = true));
  });
}

function renderTable(eff, plan) {
  const today = eff.days[eff.days.length - 1];
  const avg = averageSold(eff.days);
  $("compare").tBodies[0].innerHTML = plan.items
    .map((item) => {
      const p = PRODUCTS.find((x) => x.id === item.id);
      const log = today.products[p.id];
      let status = '<span class="status">Not logged</span>';
      if (log && log.soldOutAt) status = `<span class="status out">Sold out at ${esc(log.soldOutAt)}</span>`;
      else if (log) {
        const pct = log.baked ? Math.round((log.leftover * 100) / log.baked) : 0;
        const high = pct > WASTE_LIMIT_PCT;
        status = `<span class="status ${high ? "waste" : ""}">${log.leftover} left (${pct}%)${high && p.perishable ? " · will trim" : ""}</span>`;
      }
      return `<tr><th scope="row">${esc(p.name)}</th><td class="n">${avg[p.id]}</td><td>${status}</td><td class="n">${item.bake}</td><td class="n">${euro.format(item.revenueCents / 100)}</td></tr>`;
    })
    .join("");
  const t = plan.tomorrow;
  $("compare").tFoot.innerHTML = `<tr><th scope="row">Total</th><td></td><td>Tomorrow: ${WEATHER_ICON[t.weather]} ${esc(WEATHER[t.weather].label)}, ${esc(EVENTS[t.event].label.toLowerCase())}</td><td class="n">${plan.totalBake}</td><td class="n">${euro.format(plan.revenue)}</td></tr>`;
}

function renderHeader() {
  const first = state.days[0].date;
  const last = state.days[state.days.length - 1].date;
  const isSeed = JSON.stringify(state) === SEED_JSON;
  $("data-note").textContent = isSeed
    ? `Demo data: ${state.days.length} days of sales (${shortDate(first)} – ${shortDate(last)} 2026) and ${state.weather ? state.weather.length : 0} days of weather. The last 14 days are hand-written, the rest generated; none of it is a real bakery's sales. Your logs stay in this browser.`
    : `History: ${state.days.length} days of sales (${shortDate(first)} – ${shortDate(last)}) and ${state.weather ? state.weather.length : 0} days of weather, saved in this browser.`;
  $("demo-tip").textContent = $("data-note").textContent;
  $("log-date").textContent = `Logging ${shortDate(last)} · planning ${shortDate(state.forecast.date)}`;
}

// ---------- tab 1: shift-by-shift rolling log ----------

const todayDate = () => state.days[state.days.length - 1].date;

function loadShifts() {
  try {
    const raw = storage && storage.getItem(SHIFT_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (saved && saved.date === todayDate()) return saved;
  } catch {
    // A damaged copy of today's check-ins starts fresh.
  }
  return { date: todayDate() };
}

function saveShifts() {
  if (storage) storage.setItem(SHIFT_KEY, JSON.stringify(shifts));
}

// What last night's plan said for today: today's conditions, yesterday's closing log.
function todayBase() {
  const today = state.days[state.days.length - 1];
  const yesterday = state.days[state.days.length - 2];
  return { tomorrow: { day: dayOfDate(today.date), weather: today.weather, event: today.event, location: state.location || DEFAULT_LOCATION }, today: yesterday ? yesterday.products : {} };
}

function waveInput(wave) {
  const w = shifts[wave];
  if (!w) return null;
  const products = {};
  for (const p of PRODUCTS) {
    const x = w.products[p.id];
    if (!x || x.leftover === "" || x.baked === "") continue;
    const onShelf = Number(x.carriedIn || 0) + Number(x.baked);
    if (Number(x.leftover) > onShelf) throw new Error(`${p.name}: ${x.leftover} left over is more than the ${onShelf} on the shelf (carried in + baked).`);
    products[p.id] = { carriedIn: Number(x.carriedIn || 0), baked: Number(x.baked), sold: Number(x.carriedIn || 0) + Number(x.baked) - Number(x.leftover), leftover: Number(x.leftover), soldOutAt: x.soldOutAt || null };
  }
  return { weatherNow: w.weatherNow, products };
}

function rollingFor(st) {
  if (st === "night_before") return planRollingShift("night_before", null, { tomorrow: tomorrowOf(draft), today: draftLogs(draft) }, state.pantry);
  if (st === "end_of_day") return planRollingShift("end_of_day", { morning: waveInput("morning"), lunch: waveInput("lunch"), evening: waveInput("evening") }, todayBase(), state.pantry);
  return planRollingShift(st, waveInput(STAGE_WAVE[st]), todayBase(), state.pantry);
}

// Defaults for a wave form: carried in from the wave before, baked as advised (or planned).
function waveDefaults(wave) {
  const plan = planTomorrow(todayBase());
  const prev = { lunch: "morning", evening: "lunch" }[wave];
  const prevLog = prev ? waveInput(prev) : null;
  let advice = null;
  try {
    if (wave === "lunch" && prevLog) advice = planRollingShift("after_morning", prevLog, todayBase(), state.pantry);
    if (wave === "evening" && prevLog) advice = planRollingShift("after_lunch", prevLog, todayBase(), state.pantry);
  } catch {
    advice = null;
  }
  const products = {};
  for (const item of plan.items) {
    const carried = prevLog && prevLog.products[item.id] ? prevLog.products[item.id].leftover : 0;
    const advised = advice ? advice.items.find((i) => i.id === item.id).bake : item.waves[wave];
    products[item.id] = { carriedIn: carried, baked: advised, leftover: "", soldOutAt: "" };
  }
  return { weatherNow: (prevLog && prevLog.weatherNow) || state.days[state.days.length - 1].weather, products };
}

function ensureWave(wave) {
  if (!shifts[wave]) shifts[wave] = waveDefaults(wave);
  return shifts[wave];
}

function buildWaveForm() {
  options($("weather-now"), Object.entries(WEATHER).map(([k, v]) => [k, `${v.label} ×${(v.factor / 100).toFixed(2)}`]));
  $("wave-log").tBodies[0].innerHTML = PRODUCTS.map(
    (p) => `<tr>
      <th scope="row">${esc(p.name)}</th>
      <td><input type="number" min="0" step="1" inputmode="numeric" id="wv-carriedIn-${p.id}" aria-label="${esc(p.name)} carried in" /></td>
      <td><input type="number" min="0" step="1" inputmode="numeric" id="wv-baked-${p.id}" aria-label="${esc(p.name)} baked in this wave" /></td>
      <td><input type="number" min="0" step="1" inputmode="numeric" id="wv-leftover-${p.id}" aria-label="${esc(p.name)} left at the end of the wave" /></td>
      <td><input type="time" id="wv-soldOutAt-${p.id}" aria-label="${esc(p.name)} sold out at" /></td>
      <td class="n" id="wv-sold-${p.id}"></td>
    </tr>`,
  ).join("");
  for (const p of PRODUCTS) {
    for (const field of ["carriedIn", "baked", "leftover", "soldOutAt"]) {
      $(`wv-${field}-${p.id}`).addEventListener("input", (e) => {
        e.target.classList.remove("from-note");
        const w = ensureWave(STAGE_WAVE[stage]);
        w.products[p.id] = { ...w.products[p.id], [field]: e.target.value };
        if (field === "soldOutAt" && e.target.value) {
          w.products[p.id].leftover = 0;
          $(`wv-leftover-${p.id}`).value = 0;
        }
        saveShifts();
        renderShift();
      });
    }
  }
  $("weather-now").addEventListener("input", (e) => {
    ensureWave(STAGE_WAVE[stage]).weatherNow = e.target.value;
    saveShifts();
    renderShift();
  });
}

function fillWaveForm(marked = new Set()) {
  const wave = STAGE_WAVE[stage];
  if (!wave) return;
  const w = ensureWave(wave);
  for (const p of PRODUCTS) {
    const x = w.products[p.id] || { carriedIn: 0, baked: "", leftover: "", soldOutAt: "" };
    for (const field of ["carriedIn", "baked", "leftover", "soldOutAt"]) {
      const input = $(`wv-${field}-${p.id}`);
      input.value = x[field] ?? "";
      input.classList.toggle("from-note", marked.has(`${field}-${p.id}`));
    }
  }
  $("weather-now").value = w.weatherNow;
  $("weather-now").classList.toggle("from-note", marked.has("weather-now"));
}

function readWaveNote(tags) {
  const wave = STAGE_WAVE[stage];
  const w = ensureWave(wave);
  const marked = new Set();
  const read = [];
  for (const p of PRODUCTS) {
    const t = tags.products[p.id];
    if (!t) continue;
    const x = { ...w.products[p.id] };
    const bits = [];
    if (t.baked !== undefined) { x.baked = t.baked; marked.add(`baked-${p.id}`); bits.push(`${t.baked} baked`); }
    if (t.soldOut) {
      x.leftover = 0;
      x.soldOutAt = t.soldOutAt || "";
      marked.add(`leftover-${p.id}`);
      marked.add(`soldOutAt-${p.id}`);
      bits.push(t.soldOutAt ? `sold out ${t.soldOutAt}` : "sold out (add the time)");
    } else if (t.leftover !== undefined) {
      x.leftover = t.leftover;
      x.soldOutAt = "";
      marked.add(`leftover-${p.id}`);
      bits.push(`${t.leftover} left`);
    }
    w.products[p.id] = x;
    read.push(`${p.name.toLowerCase()} (${bits.join(", ")})`);
  }
  if (tags.todayWeather) { w.weatherNow = tags.todayWeather; marked.add("weather-now"); }
  saveShifts();
  fillWaveForm(marked);
  const msg = $("parse-msg");
  msg.textContent = read.length || tags.todayWeather
    ? `Read for the ${wave} wave: ${read.join("; ")}${tags.todayWeather ? `. Weather now: ${WEATHER[tags.todayWeather].label.toLowerCase()}` : ""}.`
    : "Nothing recognised. Name a product with numbers, for example \"croissants 88 baked, sold out at 10:15\".";
  msg.className = read.length ? "parse-msg" : "parse-msg warn";
  renderShift();
}

function pullTable(usedGrams, showShort) {
  const rows = pullList(usedGrams, state.pantry);
  if (!rows.length) return '<p class="hint">Nothing to pull from the pantry for this batch.</p>';
  return `<table class="compare pull"><thead><tr><th scope="col">Pull from the pantry now</th><th scope="col" class="n">kg</th><th scope="col" class="n">In stock</th>${showShort ? '<th scope="col">Order</th>' : ""}</tr></thead><tbody>${rows
    .map((r) => `<tr><th scope="row">${esc(r.name)}</th><td class="n"><b>${kg(r.kg)}</b></td><td class="n">${kg(r.stockKg)}</td>${showShort ? `<td>${r.shortKg ? `<span class="stock bad">✕ +${kg(r.shortKg)}</span>` : '<span class="stock good">✓ OK</span>'}</td>` : ""}</tr>`)
    .join("")}</tbody></table>`;
}

function renderShift() {
  document.querySelectorAll("[data-stage]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.stage === stage)));
  $("stage-hint").textContent = STAGE_TEXT[stage].hint;
  $("note-label").textContent = STAGE_TEXT[stage].label;
  const evening = stage === "night_before";
  $("evening-block").hidden = !evening;
  $("recovery-card").hidden = !evening;
  $("wave-block").hidden = evening;
  const card = $("next-shift");
  const err = $("wave-error");
  err.hidden = true;
  if (!evening) {
    const wave = STAGE_WAVE[stage];
    $("wave-title").textContent = `Check and edit the ${wave} wave (${WAVES.find((w) => w.id === wave).hours})`;
    const plan = planTomorrow(todayBase());
    const planned = plan.items.map((i) => `${i.name.toLowerCase()} ${i.waves[wave]}`).join(", ");
    $("wave-plan-hint").textContent = `Today's plan (${dayOfDate(todayDate())}) for this wave: ${planned}.`;
    const w = ensureWave(wave);
    for (const p of PRODUCTS) {
      const x = w.products[p.id];
      const sold = x && x.leftover !== "" && x.baked !== "" ? Number(x.carriedIn || 0) + Number(x.baked) - Number(x.leftover) : "";
      $(`wv-sold-${p.id}`).textContent = sold === "" ? "–" : sold;
    }
  }
  let r;
  try {
    r = rollingFor(stage);
  } catch (problem) {
    card.innerHTML = "";
    if (evening) return;
    err.textContent = problem.message;
    err.hidden = false;
    return;
  }
  card.innerHTML = nextShiftCard(r);
  const sync = $("sync-shift");
  if (sync) sync.addEventListener("click", () => syncShift(r));
}

function nextShiftCard(r) {
  if (r.stage === "end_of_day") {
    const rows = PRODUCTS.filter((p) => r.day[p.id])
      .map((p) => {
        const d = r.day[p.id];
        return `<tr><th scope="row">${esc(p.name)}</th><td class="n">${d.baked}</td><td class="n">${d.sold}</td><td class="n">${d.leftover}</td><td>${d.soldOutAt ? `sold out ${esc(d.soldOutAt)}` : ""}</td></tr>`;
      })
      .join("");
    if (!rows) return '<div class="next-head"><h3>📊 Full-day closing summary</h3></div><p class="hint">No wave has been logged today yet. Log the morning, lunch and evening waves, or use the evening log (🌙) directly.</p>';
    return `<div class="next-head"><h3>📊 Full-day closing summary</h3><span class="hint">morning + lunch + evening</span></div>
      <div class="table-scroll"><table class="compare"><thead><tr><th scope="col">Product</th><th scope="col" class="n">Baked</th><th scope="col" class="n">Sold</th><th scope="col" class="n">Left at closing</th><th scope="col">Sell-out</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="next-actions"><button type="button" class="btn primary" id="sync-shift">Use as today's closing log &amp; plan tomorrow →</button></div>`;
  }
  const isNight = r.stage === "night_before";
  const waveInfo = WAVES.find((w) => w.id === r.wave);
  const when = isNight ? `Tomorrow (${shortDate(state.forecast.date)}) · morning ${waveInfo.hours}` : `Today · ${waveInfo.label.toLowerCase()} ${waveInfo.hours} · bake now`;
  const total = isNight ? r.morningBakeTotal : r[`${r.wave}BakeTotal`];
  const rows = r.items
    .map((it) => {
      const extra = isNight ? `of ${it.dayBake} for the day` : `planned ${it.planned} → ${it.target}${it.onShelf ? `, ${it.onShelf} on the shelf` : ""}`;
      const tags = isNight ? "" : `${it.boosted ? '<span class="tag boost">▲ ×1.25</span>' : ""}${it.trimmed ? '<span class="tag trim">▼ ×0.85</span>' : ""}${it.cappedBy ? `<span class="stock bad">✕ limited by ${esc(it.cappedBy)}</span>` : ""}`;
      return `<tr><th scope="row">${esc(it.name)}<small>${esc(extra)}</small></th><td class="n big-n">${it.bake}</td><td>${tags}<small class="why-line">${esc(isNight ? "" : it.reason)}</small></td></tr>`;
    })
    .join("");
  const syncLabel = isNight ? "Sync to Tab 2 &amp; Tab 3 (tomorrow's morning wave)" : `Pull these ingredients &amp; sync Tab 2 &amp; Tab 3 (${waveInfo.label.toLowerCase()} wave)`;
  return `<div class="next-head"><h3>➡️ Next shift action: ${esc(waveInfo.label)} batch</h3><span class="hint">${esc(when)} · ${total} items</span></div>
    <div class="next-grid">
      <div class="table-scroll"><table class="compare rebake"><thead><tr><th scope="col">Product</th><th scope="col" class="n">Bake</th><th scope="col">Why</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div>${pullTable(r.usedGrams, isNight)}</div>
    </div>
    <div class="next-actions"><button type="button" class="btn primary" id="sync-shift">${syncLabel}</button><span class="save-msg" id="sync-msg"></span></div>`;
}

function syncShift(r) {
  if (r.stage === "end_of_day") {
    for (const p of PRODUCTS) {
      const d = r.day[p.id];
      if (d) draft.products[p.id] = { baked: d.baked, leftover: d.leftover, soldOutAt: d.soldOutAt || "" };
    }
    fillTags();
    stage = "night_before";
    render();
    flash("parse-msg", "Today's closing log now holds the three waves added up. Check it, then save; tomorrow's plan in Tab 2 has been updated.");
    return;
  }
  shift = r.wave;
  if (r.stage !== "night_before") {
    lastPull = { wave: r.wave, at: r.stage === "after_morning" ? "11:00" : "15:00", usedGrams: r.usedGrams, total: r[`${r.wave}BakeTotal`] };
  }
  syncShiftButtons();
  render();
  flash("sync-msg", r.stage === "night_before" ? "Tab 2 and Tab 3 now show tomorrow's morning wave." : `Tab 3 now counts the stock after this pull; Tab 2 and Tab 3 show the ${r.wave} wave.`);
}

// ---------- headline strip ----------

function renderStrip(plan, k) {
  const t = plan.tomorrow;
  const loc = LOCATIONS[t.location] ? LOCATIONS[t.location].label : "";
  $("view-sub").textContent = `Planning ${shortDate(state.forecast.date)} · ${WEATHER_ICON[t.weather]} ${WEATHER[t.weather].label} · ${EVENTS[t.event].label} · ${loc}`;
  const a = lastAlerts || { alertCount: 0, alerts: [] };
  const cards = [
    { go: "plan", tone: "amber", icon: "🥐", label: "Bake target", value: plan.totalBake.toLocaleString("en-IE"), note: `items for ${shortDate(state.forecast.date)}` },
    { go: "plan", tone: "amber", icon: "€", label: "Projected sales", value: euro.format(plan.revenue), note: `best case ${euro.format(plan.bestCase)}` },
    { go: "plan", tone: "green", icon: "🌅", label: "Morning batch", value: plan.morningTotal.toLocaleString("en-IE"), note: "first wave, 06:00–11:00" },
    { go: "analytics", tone: "green", icon: "↗", label: "Sell-through", value: `${k.sellThroughPct.toFixed(1)}%`, note: "last 7 days" },
    { go: "analytics", tone: "green", icon: "♻", label: "Waste prevented", value: euro.format(k.wastePreventedEur), note: `${k.wastePreventedUnits} items not baked` },
    a.alertCount
      ? { go: "materials", tone: a.topLevel === "critical" ? "red" : "amber", icon: "⚠", label: "Stock alerts", value: String(a.alertCount), note: a.alerts[0].name + (a.topLevel === "critical" ? " critical" : " running low") }
      : { go: "materials", tone: "green", icon: "✓", label: "Stock alerts", value: "0", note: "pantry covers tomorrow" },
  ];
  $("kpi-strip").innerHTML = cards
    .map((c) => `<button type="button" class="strip-card ${c.tone}" data-strip="${c.go}"><span class="strip-label"><i aria-hidden="true">${c.icon}</i>${esc(c.label)}</span><b>${esc(c.value)}</b><small>${esc(c.note)}</small></button>`)
    .join("");
  $("kpi-strip").querySelectorAll("[data-strip]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.strip)));
}

// ---------- tab 4: analytics ----------

function renderAnalytics(eff) {
  const months = monthlySales(eff.days);
  const shown = months.slice(-view.months);
  if (shown.length) renderMonthly($("chart-months"), $("tooltip-months"), shown);
  $("months-note").textContent = `${eff.days.length} days of sales from ${shortDate(eff.days[0].date)} to ${shortDate(eff.days[eff.days.length - 1].date)}. The months before the last 14 days are generated demo data.`;
  if (eff.weather && eff.weather.length) {
    const wm = monthlyWeather(eff.weather).slice(-view.weather - 1);
    const lastFull = wm.length > view.weather ? wm.slice(1) : wm;
    renderWeather($("chart-weather"), $("tooltip-weather"), lastFull, months);
    $("weather-note").textContent = `${eff.weather.length} days of weather (generated demo data). Revenue bars only exist for months with sales history; ☔ = days with rain or storm.`;
    const days = outlook(eff).slice(0, view.outlook);
    const total = renderOutlook($("chart-outlook"), $("tooltip-outlook"), days);
    $("outlook-note").textContent = `Next ${days.length} days: ${euro.format(total)} projected. Day 1 is tomorrow's plan; after that each day uses the month's average weather from the last 12 months, a weekend market on Saturdays, and no holidays.`;
  } else {
    $("weather-note").textContent = "No weather history in this data, so the weather chart and the 30-day outlook are empty. Import a workbook with a Weather_12M sheet.";
    $("chart-weather").innerHTML = "";
    $("chart-outlook").innerHTML = "";
  }
  document.querySelectorAll("[data-months]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.months) === view.months)));
  document.querySelectorAll("[data-weather]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.weather) === view.weather)));
  document.querySelectorAll("[data-outlook]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.outlook) === view.outlook)));
}

// ---------- tab 5: workbook preview ----------

const PREVIEW_ROWS = 12;
function renderPreview() {
  const book = sheets(exportState());
  const select = $("sheet-select");
  const names = Object.keys(book);
  if (select.options.length !== names.length) options(select, names.map((n) => [n, n]));
  const name = names.includes(select.value) ? select.value : names[0];
  const rows = book[name];
  $("sheet-count").textContent = `${name}: ${rows.length - 1} rows, ${rows[0].length} columns. Showing the first ${Math.min(PREVIEW_ROWS, rows.length - 1)}.`;
  const head = `<thead><tr>${rows[0].map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead>`;
  const body = rows.slice(1, PREVIEW_ROWS + 1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("");
  $("sheet-preview").innerHTML = `${head}<tbody>${body}</tbody>`;
}

// ---------- tabs ----------

// keepUrl: show the tab without writing its #hash (on a plain first visit, a hash written
// during loading makes the browser jump past the briefing to that section).
function showTab(id, focusPanel, keepUrl) {
  if (!TABS.includes(id)) id = "log";
  currentTab = id;
  $("view-title").textContent = VIEW_TITLES[id];
  for (const t of TABS) {
    const tab = $(`tab-${t}`);
    const on = t === id;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    $(t).hidden = !on;
  }
  if (!keepUrl && location.hash !== `#${id}`) history.replaceState(null, "", `#${id}`);
  if (id === "data") renderPreview();
  if (focusPanel) $(id).focus();
}

// ---------- render ----------

function markInvalid(message) {
  for (const p of PRODUCTS) {
    const bad = message && message.startsWith(p.name);
    $(`baked-${p.id}`).setAttribute("aria-invalid", bad ? "true" : "false");
    $(`leftover-${p.id}`).setAttribute("aria-invalid", bad ? "true" : "false");
  }
}

function render() {
  const error = $("error");
  try {
    const eff = effectiveState();
    const plan = planTomorrow({ tomorrow: tomorrowOf(draft), today: draftLogs(draft) });
    const k = kpis(eff.days);
    error.hidden = true;
    markInvalid(null);
    lastGood = { eff, plan };
    $("pill-revenue").textContent = euro0.format(plan.revenue);
    renderRecovery();
    renderShift();
    renderPlan(plan, eff);
    renderMaterials(plan);
    renderKpis(k, plan);
    renderChart(eff, plan);
    renderTable(eff, plan);
    renderAnalytics(eff);
    renderStrip(plan, k);
    if (currentTab === "data") renderPreview();
  } catch (problem) {
    error.textContent = `${problem.message} The plan below shows the last valid log.`;
    error.hidden = false;
    markInvalid(problem.message);
  }
  renderHeader();
}

// ---------- actions ----------

function flash(id, text) {
  $(id).textContent = text;
}

$("read-note").addEventListener("click", readNote);
$("note").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) readNote();
});
document.querySelectorAll("[data-preset]").forEach((b) =>
  b.addEventListener("click", () => {
    stage = "night_before";
    $("note").value = PRESETS[b.dataset.preset];
    if (b.dataset.preset === "morning") $("now-time").value = "10:45";
    readNote();
  }),
);
$("chart-product").addEventListener("input", () => lastGood && renderChart(lastGood.eff, lastGood.plan));
for (const [attr, key] of [["months", "months"], ["weather", "weather"], ["outlook", "outlook"]]) {
  document.querySelectorAll(`[data-${attr}]`).forEach((b) =>
    b.addEventListener("click", () => {
      view[key] = Number(b.dataset[attr]);
      if (lastGood) renderAnalytics(lastGood.eff);
    }),
  );
}
$("sheet-select").addEventListener("input", renderPreview);
document.querySelectorAll("[data-lead]").forEach((b) =>
  b.addEventListener("click", () => {
    leadChoice = b.dataset.lead;
    vendorOverrides = {};
    renderMaterialsOnly();
  }),
);
$("place-order").addEventListener("click", placeOrder);
$("briefing").addEventListener("toggle", () => {
  $("briefing-toggle").textContent = $("briefing").open ? "Minimize briefing" : "Expand briefing";
});
document.querySelectorAll("[data-brief]").forEach((b) =>
  b.addEventListener("click", () => {
    briefMode = b.dataset.brief;
    saveJSON(BRIEF_KEY, briefMode);
    renderMaterialsOnly();
  }),
);
$("check-reset").addEventListener("click", () => {
  const date = briefMode === "morning" ? state.forecast.date : state.days[state.days.length - 1].date;
  delete checks[`${date}|${briefMode}`];
  saveJSON(CHECK_KEY, checks);
  renderMaterialsOnly();
});
$("alert-order").addEventListener("click", () => {
  if (leadChoice !== "auto") leadChoice = "auto";
  goToOrders();
});
$("alert-snooze").addEventListener("click", () => {
  quiet = { until: Date.now() + 60 * 60 * 1000 };
  saveJSON(ALERT_KEY, quiet);
  $("alert-banner").hidden = true;
});
$("alert-dismiss").addEventListener("click", () => {
  quiet = { signature: $("alert-banner").dataset.signature };
  saveJSON(ALERT_KEY, quiet);
  $("alert-banner").hidden = true;
});
$("bell").addEventListener("click", () => {
  quiet = {};
  saveJSON(ALERT_KEY, quiet);
  if (!$("bell-count").textContent) {
    flash("pantry-msg", "No kitchen stock alerts: the pantry covers tomorrow's morning and the whole day.");
    showTab("materials");
    return;
  }
  renderMaterialsOnly();
  $("alert-banner").hidden = false;
});
document.querySelectorAll("[data-stage]").forEach((b) =>
  b.addEventListener("click", () => {
    stage = b.dataset.stage;
    $("parse-msg").textContent = "";
    fillWaveForm();
    renderShift();
  }),
);
document.querySelectorAll("[data-shift-preset]").forEach((b) =>
  b.addEventListener("click", () => {
    const preset = SHIFT_PRESETS[b.dataset.shiftPreset];
    stage = preset.stage;
    fillWaveForm();
    $("note").value = preset.note;
    readNote();
  }),
);
$("clear-shifts").addEventListener("click", () => {
  shifts = { date: todayDate() };
  lastPull = null;
  saveShifts();
  fillWaveForm();
  render();
  flash("parse-msg", "Today's check-ins were cleared.");
});
$("now-time").addEventListener("input", render);
$("location").addEventListener("input", (e) => {
  e.target.classList.remove("from-note");
  state.location = e.target.value;
  saveState(storage, state);
  render();
});
document.querySelectorAll("[role=tab]").forEach((tab) => {
  tab.addEventListener("click", () => showTab(tab.dataset.tab));
  tab.addEventListener("keydown", (e) => {
    const i = TABS.indexOf(tab.dataset.tab);
    const next = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const id = TABS[(next + TABS.length) % TABS.length];
    showTab(id);
    $(`tab-${id}`).focus();
  });
});
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
document.querySelectorAll("[data-shift]").forEach((b) =>
  b.addEventListener("click", () => {
    shift = b.dataset.shift;
    syncShiftButtons();
    render();
  }),
);

$("save").addEventListener("click", () => {
  try {
    const eff = effectiveState();
    planTomorrow({ tomorrow: tomorrowOf(draft), today: draftLogs(draft) });
    state = eff;
    saveState(storage, state);
    savedPlan = safePlan(draft);
    flash("save-msg", storage ? `Saved the log for ${shortDate(state.days[state.days.length - 1].date)}.` : "Saved for this visit only: this browser blocks storage.");
    render();
  } catch (problem) {
    flash("save-msg", "");
    $("error").textContent = `Not saved: ${problem.message}`;
    $("error").hidden = false;
  }
});

$("next-day").addEventListener("click", () => {
  try {
    const eff = effectiveState();
    const plan = planTomorrow({ tomorrow: tomorrowOf(draft), today: draftLogs(draft) });
    const products = {};
    for (const item of plan.items) products[item.id] = { baked: item.bake, leftover: 0, soldOutAt: null };
    const newDay = { date: eff.forecast.date, weather: eff.forecast.weather, tempC: eff.forecast.tempC, event: eff.forecast.event, products };
    const weather = [...(eff.weather || [])];
    if (!weather.some((w) => w.date === newDay.date)) {
      const lastTemp = weather.length ? weather[weather.length - 1].tempC : 10;
      weather.push({ date: newDay.date, season: weather.length ? weather[weather.length - 1].season : "", condition: newDay.weather, tempC: newDay.tempC ?? lastTemp, precipMm: 0 });
    }
    state = { days: [...eff.days, newDay], forecast: { date: nextDate(newDay.date), weather: "clear", tempC: null, event: "normal" }, pantry: state.pantry, weather, location: state.location };
    saveState(storage, state);
    draft = draftFromState();
    shifts = loadShifts();
    lastPull = null;
    savedPlan = safePlan(draft);
    fillTags();
    $("note").value = "";
    $("parse-msg").textContent = "";
    flash("save-msg", `Started ${shortDate(newDay.date)}, filled in with the planned bake. Enter what was really baked and left at closing.`);
    render();
  } catch (problem) {
    $("error").textContent = `Fix today's log first: ${problem.message}`;
    $("error").hidden = false;
  }
});

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportState() {
  try {
    return effectiveState();
  } catch {
    return state;
  }
}
$("export-xls").addEventListener("click", () => {
  const s = exportState();
  download(`bakery_sales_weather_${s.days[s.days.length - 1].date}.xls`, toXls(s), "application/vnd.ms-excel");
  flash("excel-msg", "Downloaded the Excel file with all five sheets.");
});
$("export-csv").addEventListener("click", () => {
  const s = exportState();
  download(`bakery_sales_weather_${s.days[s.days.length - 1].date}.csv`, toCsv(s), "text/csv;charset=utf-8");
  flash("excel-msg", "Downloaded the CSV file with all five sections.");
});
$("import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    const imported = /\.csv$/i.test(file.name) ? parseCsv(text) : parseXls(text);
    const keptPantry = !imported.pantry;
    state = { ...imported, pantry: imported.pantry || state.pantry, weather: imported.weather || state.weather, location: imported.location || state.location };
    saveState(storage, state);
    draft = draftFromState();
    shifts = loadShifts();
    lastPull = null;
    savedPlan = safePlan(draft);
    fillTags();
    fillPantry();
    $("location").value = state.location || DEFAULT_LOCATION;
    flash("excel-msg", `Imported ${state.days.length} days from ${file.name}.${keptPantry ? " The file has no pantry sheet, so the pantry stock was kept." : ""}`);
    render();
  } catch (problem) {
    flash("excel-msg", `Could not import ${file.name}: ${problem.message}`);
  }
});
$("reset").addEventListener("click", () => {
  clearState(storage);
  state = seedState();
  draft = draftFromState();
  shifts = loadShifts();
  lastPull = null;
  savedPlan = safePlan(draft);
  fillTags();
  fillPantry();
  $("location").value = state.location || DEFAULT_LOCATION;
  $("location").classList.remove("from-note");
  $("note").value = "";
  $("parse-msg").textContent = "";
  flash("excel-msg", "Back to the demo history and demo pantry.");
  render();
});

// Voice input, only where the browser supports it.
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Speech) {
  const mic = $("mic");
  const rec = new Speech();
  rec.lang = "en-GB";
  rec.interimResults = false;
  let listening = false;
  mic.hidden = false;
  rec.addEventListener("result", (e) => {
    const said = [...e.results].map((r) => r[0].transcript).join(" ");
    $("note").value = `${$("note").value} ${said}`.trim();
    readNote();
  });
  rec.addEventListener("end", () => {
    listening = false;
    mic.setAttribute("aria-pressed", "false");
    mic.textContent = "🎤 Speak";
  });
  rec.addEventListener("error", (e) => {
    $("parse-msg").textContent = `Voice input stopped: ${e.error}. You can type the note instead.`;
    $("parse-msg").className = "parse-msg warn";
  });
  mic.addEventListener("click", () => {
    if (listening) return rec.stop();
    listening = true;
    mic.setAttribute("aria-pressed", "true");
    mic.textContent = "■ Stop";
    rec.start();
  });
}

options($("location"), Object.entries(LOCATIONS).map(([k, v]) => [k, `${v.label}`]));
$("location").value = state.location || DEFAULT_LOCATION;
$("now-time").value = clockNow();
shifts = loadShifts();
buildTags();
fillTags();
buildWaveForm();
buildPantry();
fillPantry();
syncShiftButtons();
render();
if (location.hash) showTab(location.hash.slice(1));
else showTab("log", false, true);
