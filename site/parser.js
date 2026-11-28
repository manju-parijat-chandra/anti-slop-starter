// Turns a messy closing note into structured, editable tags.
// "Baked 120 Croissants, sold out at 2 pm! Sourdough 60 baked, 12 left. Rainy today,
//  sunny Saturday tomorrow."  ->  croissant baked 120, sold out 14:00; sourdough baked 60,
//  12 left; today rain; tomorrow Saturday, sunny.
// Everything it finds is shown to the baker to check and edit; nothing is used unseen.
import { DAYS } from "./planner.js";

const PRODUCT_WORDS = [
  { id: "sourdough", re: /\b(sour\s*dough|loaf|loaves|breads?)\b/i },
  { id: "croissant", re: /\b(croissants?|croissies?)\b/i },
  { id: "cinnamon", re: /\b(cinnamon(\s+(buns?|rolls?))?|buns?|rolls?)\b/i },
  { id: "biscotti", re: /\b(biscotti|biscottis)\b/i },
];

const WEATHER_WORDS = [
  { id: "storm", re: /\b(storms?|stormy|thunder\w*|gales?)\b/i },
  { id: "rain", re: /\b(rain\w*|showers?|wet|drizzl\w*)\b/i },
  { id: "sunny", re: /\b(sun|sunny|sunshine|hot|warm)\b/i },
  { id: "cloudy", re: /\b(cloud\w*|overcast|grey|gray)\b/i },
  { id: "clear", re: /\b(clear|dry|fine|mild)\b/i },
];

const EVENT_WORDS = [
  { id: "festival", re: /\bfestival|fair\b/i },
  { id: "market", re: /\bmarket\b/i },
  { id: "holiday", re: /\b(school\s+)?holidays?\b/i },
  { id: "officeRush", re: /\boffice(\s+rush)?|commuters?\b/i },
];

// The bakery's surroundings. "Office rush" is an event, so offices only count as a location
// with "district", "area" or "park".
const LOCATION_WORDS = [
  { id: "transit_hub", re: /\b(train\s+station|railway\s+station|station|commuter\s+hub|commuters?\s+hub|transit\s+hub)\b/i },
  { id: "office_district", re: /\b(office|business)\s+(district|area|park|quarter)\b/i },
  { id: "high_street", re: /\b(high\s+street|market\s+square|pedestrian\s+(street|zone))\b/i },
  { id: "residential", re: /\b(residential|quiet\s+neighbou?rhood|housing\s+estate)\b/i },
];

// "2 pm", "2:30pm", "14:00", "14.30", "at 2" -> "HH:MM". Bare hours 1-7 are afternoon.
function parseTime(text) {
  const m = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ampm = (m[3] || "").toLowerCase().replace(/\./g, "");
  if (ampm === "pm" && h < 12) h += 12;
  if (ampm === "am" && h === 12) h = 0;
  if (!ampm && !m[2] && h >= 1 && h <= 7) h += 12;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

const SOLD_OUT = /\b(sold\s*out|sell\s*-?\s*out|ran\s+out|gone|none\s+left|nothing\s+left)\b(?:\s+(?:at|by|around|before)?\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?))?/i;

function firstMatch(list, text) {
  const hit = list.find((w) => w.re.test(text));
  return hit ? hit.id : null;
}

function findDay(text) {
  const m = /\b(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?\b/i.exec(text);
  if (!m) return null;
  const key = m[1].slice(0, 3).toLowerCase();
  return DAYS.find((d) => d.slice(0, 3).toLowerCase() === key) || null;
}

// Facts about one product from one chunk of text.
function readProductChunk(chunk, into) {
  let text = chunk;
  const out = SOLD_OUT.exec(text);
  if (out) {
    into.soldOut = true;
    if (out[2]) into.soldOutAt = parseTime(out[2]);
    text = text.replace(out[0], " ");
  }
  const left = /(\d+)\s*(?:\w+\s+)?(?:left|leftovers?|unsold|remaining|spare|over|wasted|binned)\b|\b(?:left|leftovers?|unsold|remaining|wasted)\s*(?:over\s*)?:?\s*(\d+)/i.exec(text);
  if (left) {
    into.leftover = Number(left[1] || left[2]);
    text = text.replace(left[0], " ");
  }
  const baked = /\b(?:baked|made|bake|did|produced)\s*:?\s*(\d+)|(\d+)\s*(?:\w+\s+)?(?:baked|made)\b/i.exec(text);
  if (baked) {
    into.baked = Number(baked[1] || baked[2]);
    text = text.replace(baked[0], " ");
  } else if (into.baked === undefined) {
    const n = /\b(\d+)\b/.exec(text);
    if (n) into.baked = Number(n[1]);
  }
}

export function parseNote(note) {
  const tags = { products: {}, todayWeather: null, tomorrow: { day: null, weather: null, event: null }, location: null, found: [] };
  const loc = LOCATION_WORDS.find((w) => w.re.test(String(note || "")));
  if (loc) tags.location = loc.id;
  const sentences = String(note || "").split(/[.!?;\n]+/).map((s) => s.trim()).filter(Boolean);

  for (const sentence of sentences) {
    // Split into clauses; a clause without a product carries on with the last one named.
    const clauses = sentence.split(/,|\band\b|\bbut\b|\s-\s|\swith\s/i).map((c) => c.trim()).filter(Boolean);
    let current = null;
    for (const clause of clauses) {
      const isTomorrow = /\btomorrow|tmrw|tmr\b/i.test(clause) || /\btomorrow\b/i.test(sentence) && !/\btoday\b/i.test(clause) && !PRODUCT_WORDS.some((w) => w.re.test(clause));
      const isToday = /\btoday|this morning|tonight\b/i.test(clause);
      const named = PRODUCT_WORDS.filter((w) => w.re.test(clause)).map((w) => w.id);
      if (named.length) current = named[0];

      const weather = firstMatch(WEATHER_WORDS, clause);
      const event = firstMatch(EVENT_WORDS, clause);
      if (isTomorrow) {
        if (weather) tags.tomorrow.weather = weather;
        if (event) tags.tomorrow.event = event;
        const day = findDay(clause);
        if (day) tags.tomorrow.day = day;
        continue;
      }
      if (isToday && weather && !named.length) {
        tags.todayWeather = weather;
        continue;
      }
      if (!named.length && !/\d|sold|sell|ran out|gone|left/i.test(clause)) {
        if (weather && !tags.todayWeather) tags.todayWeather = weather;
        continue;
      }
      if (current) readProductChunk(clause, (tags.products[current] ||= {}));
    }
  }

  for (const [id, p] of Object.entries(tags.products)) {
    if (p.soldOut) p.leftover = 0;
    if (p.soldOut && !p.soldOutAt) tags.found.push(`${id}: sold out, but no time given`);
  }
  return tags;
}
