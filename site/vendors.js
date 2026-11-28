// Suppliers and smart ordering: which vendor to order a shortfall from, by urgency.
// Rule: the cheapest vendor whose delivery arrives within the lead time. Under 2 hours only the
// City-Center depot can make it, so emergencies go to the nearest vendor automatically; with a
// day or more, the co-op's bulk price wins. If no vendor can make it, the fastest is chosen and
// the line is flagged "arrives late". Money is in whole cents, half up.
import { INGREDIENTS } from "./planner.js";

export const VENDORS = [
  { id: "city_express", name: "City-Center Express Depot", distanceKm: 1.8, deliveryMinutes: 45, priceFactor: 135, note: "+35% rush premium" },
  { id: "regional_metro", name: "Regional Metro Bakery Supply", distanceKm: 14, deliveryMinutes: 240, priceFactor: 100, note: "standard price" },
  { id: "franconia_coop", name: "Franconia Bulk Mill & Dairy Co-op", distanceKm: 48, deliveryMinutes: 1440, priceFactor: 80, note: "-20% bulk discount" },
];

// Standard (Regional Metro) price in cents per kg. Sourdough starter is made in-house.
export const BASE_PRICE_CENTS = { breadFlour: 85, seaSalt: 120, pastryFlour: 110, butter: 850, sugar: 120, cinnamon: 1800, yeast: 600, almonds: 1200 };
export const IN_HOUSE = { starter: "Feed more starter: it is made in-house, not ordered." };

export const EMERGENCY_UNDER_HOURS = 2;
export const PLANNED_FROM_HOURS = 18;
const REFERENCE_VENDOR = "city_express"; // savings are shown against rush city pricing

export function urgencyOf(leadHours) {
  if (leadHours < EMERGENCY_UNDER_HOURS) return "emergency";
  if (leadHours >= PLANNED_FROM_HOURS) return "planned";
  return "standard";
}

// Cost of `grams` of an ingredient at a vendor, in cents (half up).
export function costCents(ingredientId, grams, vendor) {
  const perKg = BASE_PRICE_CENTS[ingredientId];
  const num = grams * perKg * vendor.priceFactor;
  const den = 1000 * 100;
  return Math.floor((2 * num + den) / (2 * den));
}

const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
function clock(minutes) {
  const days = Math.floor(minutes / 1440);
  const m = minutes % 1440;
  const hhmm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return days === 0 ? hhmm : `${hhmm} (+${days} day${days > 1 ? "s" : ""})`;
}

function checkVendors(list) {
  if (!Array.isArray(list) || list.length === 0) throw new Error("the vendor list is empty.");
  for (const v of list) {
    if (!v || !v.id || !v.name) throw new Error("every vendor needs an id and a name.");
    if (!Number.isInteger(v.deliveryMinutes) || v.deliveryMinutes < 0) throw new Error(`${v.name}: delivery time must be whole minutes, got: ${v.deliveryMinutes}`);
    if (!Number.isInteger(v.priceFactor) || v.priceFactor <= 0) throw new Error(`${v.name}: the price factor must be whole percent, got: ${v.priceFactor}`);
    if (!(Number(v.distanceKm) >= 0)) throw new Error(`${v.name}: distance must be 0 km or more.`);
  }
  return list;
}

// shortfalls:   [{ ingredient: "butter", kg: 2.9 }, ...]
// urgencyMode:  { leadHours, now: "HH:MM", overrides: { butter: "regional_metro" } }
// customVendors (optional): a vendor list in the same shape as VENDORS.
export function recommendVendorOrders(shortfalls, urgencyMode, customVendors) {
  const vendors = checkVendors(customVendors || VENDORS);
  const { leadHours, now = "00:00", overrides = {} } = urgencyMode || {};
  if (!(Number(leadHours) >= 0)) throw new Error(`the lead time must be 0 hours or more, got: ${leadHours}`);
  if (!/^\d{2}:\d{2}$/.test(now)) throw new Error(`the time now must look like 05:00, got: ${now}`);
  const leadMinutes = Math.round(Number(leadHours) * 60);
  const mode = urgencyOf(Number(leadHours));
  const reference = vendors.find((v) => v.id === REFERENCE_VENDOR) || vendors.reduce((a, b) => (b.deliveryMinutes < a.deliveryMinutes ? b : a));
  const lines = [];
  for (const s of shortfalls || []) {
    const ing = INGREDIENTS.find((i) => i.id === s.ingredient);
    if (!ing) throw new Error(`unknown ingredient "${s.ingredient}".`);
    const grams = Math.round(Number(s.kg) * 1000);
    if (!(grams > 0)) continue;
    if (IN_HOUSE[ing.id]) {
      lines.push({ ingredient: ing.id, name: ing.name, kg: grams / 1000, orderable: false, note: IN_HOUSE[ing.id] });
      continue;
    }
    const fits = vendors.filter((v) => v.deliveryMinutes <= leadMinutes);
    const byPrice = (a, b) => a.priceFactor - b.priceFactor || a.distanceKm - b.distanceKm;
    const best = fits.length ? [...fits].sort(byPrice)[0] : [...vendors].sort((a, b) => a.deliveryMinutes - b.deliveryMinutes)[0];
    const chosen = overrides[ing.id] ? vendors.find((v) => v.id === overrides[ing.id]) : best;
    if (!chosen) throw new Error(`unknown vendor "${overrides[ing.id]}" for ${ing.name}.`);
    const cost = costCents(ing.id, grams, chosen);
    const refCost = costCents(ing.id, grams, reference);
    lines.push({
      ingredient: ing.id,
      name: ing.name,
      kg: grams / 1000,
      orderable: true,
      vendor: chosen.id,
      vendorName: chosen.name,
      recommended: best.id,
      overridden: chosen.id !== best.id,
      arrivesMinutes: toMinutes(now) + chosen.deliveryMinutes,
      arrives: clock(toMinutes(now) + chosen.deliveryMinutes),
      late: chosen.deliveryMinutes > leadMinutes,
      costCents: cost,
      savingCents: refCost - cost,
    });
  }
  const orderable = lines.filter((l) => l.orderable);
  const result = {
    mode,
    leadHours: Number(leadHours),
    lines,
    totalCost: orderable.reduce((t, l) => t + l.costCents, 0) / 100,
    totalSaving: orderable.reduce((t, l) => t + l.savingCents, 0) / 100,
  };
  for (const l of lines) {
    if (!l.orderable) {
      result[`${l.ingredient}Vendor`] = null;
      continue;
    }
    result[`${l.ingredient}Vendor`] = l.vendorName;
    result[`${l.ingredient}Cost`] = l.costCents / 100;
    result[`${l.ingredient}Saving`] = l.savingCents / 100;
    result[`${l.ingredient}Arrives`] = l.arrives;
    result[`${l.ingredient}Late`] = l.late;
  }
  return result;
}
