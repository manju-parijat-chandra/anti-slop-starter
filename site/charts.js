// The analytics charts, drawn as plain SVG (no libraries). Each chart gets one hover/focus
// target per column and a tooltip. Two measures with different units are never put on one
// axis: they get two aligned panels that share the time axis.

export const COLORS = { sold: "#34A87F", waste: "#D4892A", unmet: "#9A70C2", plan: "#ECE6DA", temp: "#9A70C2", band: "rgba(212, 137, 42, 0.22)", grid: "rgba(236, 230, 218, 0.08)", ring: "#1C221F" };

const euro0 = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const euro = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ’${ym.slice(2, 4)}`;
const dayLabel = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function niceMax(v, steps = 4) {
  const raw = Math.max(v, 1) / steps;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  return { max: step * steps, step };
}

function gridY(y0, h, max, step, left, right, fmt) {
  let out = "";
  for (let v = 0; v <= max + 1e-9; v += step) {
    const y = y0 + h - (v / max) * h;
    out += `<line x1="${left}" x2="${right}" y1="${y}" y2="${y}" stroke="${COLORS.grid}"/><text x="${left - 6}" y="${y + 4}" text-anchor="end">${fmt(v)}</text>`;
  }
  return out;
}

// Wires hover/focus on every .col group to the tooltip.
export function bindTooltip(svg, tooltip, html) {
  const wrap = svg.parentElement;
  const show = (el) => {
    tooltip.innerHTML = html(Number(el.dataset.i));
    tooltip.hidden = false;
    const box = wrap.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const left = Math.min(r.left - box.left + r.width / 2 + 8, box.width - tooltip.offsetWidth - 8);
    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = "36px";
  };
  svg.querySelectorAll(".col").forEach((el) => {
    el.addEventListener("mouseenter", () => show(el));
    el.addEventListener("focus", () => show(el));
    el.addEventListener("mouseleave", () => (tooltip.hidden = true));
    el.addEventListener("blur", () => (tooltip.hidden = true));
  });
}

const hit = (i, x, w, top, h) => `<g class="col" tabindex="0" data-i="${i}"><rect class="hit" x="${x}" y="${top}" width="${w}" height="${h}" rx="8" fill="transparent"/>`;

// Chart 2: revenue per month (bars, top panel) and waste % (line, bottom panel).
export function renderMonthly(svg, tooltip, months) {
  const W = 820, left = 56, right = 14, top1 = 44, h1 = 170, top2 = top1 + h1 + 44, h2 = 90, H = top2 + h2 + 34;
  const colW = (W - left - right) / months.length;
  const rev = niceMax(Math.max(...months.map((m) => m.revenue)));
  const waste = niceMax(Math.max(8, ...months.map((m) => m.wastePct)), 2);
  let s = `<text x="${left}" y="14" class="lbl">Revenue per month (€)</text>`;
  s += gridY(top1, h1, rev.max, rev.step, left, W - right, (v) => euro0.format(v).replace("€", "€ "));
  s += `<text x="${left}" y="${top2 - 12}" class="lbl">Food waste (% of baked)</text>`;
  s += gridY(top2, h2, waste.max, waste.step, left, W - right, (v) => `${v}%`);
  const pts = [];
  months.forEach((m, i) => {
    const cx = left + colW * i + colW / 2;
    const bw = Math.min(56, colW * 0.55);
    const y = top1 + h1 - (m.revenue / rev.max) * h1;
    const wy = top2 + h2 - (m.wastePct / waste.max) * h2;
    pts.push([cx, wy]);
    s += hit(i, left + colW * i + 2, colW - 4, top1 - 6, top2 + h2 - top1 + 26);
    s += `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${top1 + h1 - y}" rx="4" fill="${COLORS.sold}"/>`;
    s += `<text x="${cx}" y="${y - 6}" text-anchor="middle" class="lbl">${euro0.format(m.revenue / 1000).replace(/\.\d+/, "")}k</text>`;
    s += `<text x="${cx}" y="${top2 + h2 + 18}" text-anchor="middle">${monthLabel(m.month)}</text></g>`;
  });
  s += `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${COLORS.waste}" stroke-width="2"/>`;
  s += pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="5" fill="${COLORS.waste}" stroke="${COLORS.ring}" stroke-width="2"/><text x="${x}" y="${y - 10}" text-anchor="middle">${months[i].wastePct}%</text>`).join("");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = s;
  svg.setAttribute("aria-label", months.map((m) => `${monthLabel(m.month)}: revenue ${euro0.format(m.revenue)}, waste ${m.wastePct}%`).join("; "));
  bindTooltip(svg, tooltip, (i) => {
    const m = months[i];
    return `<b>${monthLabel(m.month)}</b> · ${m.days} trading days<br>Revenue: ${euro.format(m.revenue)}<br>Per day: ${euro.format(m.avgDailyRevenue)}<br>Baked ${m.baked.toLocaleString("en-IE")}, sold ${m.sold.toLocaleString("en-IE")}<br>Waste: ${m.leftover} items (${m.wastePct}%)`;
  });
}

// Chart 3: average temperature and rain days per month (top), average daily revenue for the
// months with sales (bottom).
export function renderWeather(svg, tooltip, weatherMonths, salesMonths) {
  const W = 820, left = 56, right = 14, top1 = 40, h1 = 140, top2 = top1 + h1 + 50, h2 = 110, H = top2 + h2 + 34;
  const sales = Object.fromEntries(salesMonths.map((m) => [m.month, m]));
  const colW = (W - left - right) / weatherMonths.length;
  const tMin = Math.min(0, Math.floor(Math.min(...weatherMonths.map((m) => m.avgTempC)) / 5) * 5);
  const tMax = Math.ceil(Math.max(...weatherMonths.map((m) => m.avgTempC)) / 5) * 5;
  const ty = (t) => top1 + h1 - ((t - tMin) / (tMax - tMin || 1)) * h1;
  const rev = niceMax(Math.max(1, ...salesMonths.map((m) => m.avgDailyRevenue)), 3);
  let s = `<text x="${left}" y="14" class="lbl">Average temperature (°C) · rain days</text>`;
  for (let t = tMin; t <= tMax; t += 5) s += `<line x1="${left}" x2="${W - right}" y1="${ty(t)}" y2="${ty(t)}" stroke="${COLORS.grid}"/><text x="${left - 6}" y="${ty(t) + 4}" text-anchor="end">${t}°</text>`;
  s += `<text x="${left}" y="${top2 - 14}" class="lbl">Average revenue per trading day (€)</text>`;
  s += gridY(top2, h2, rev.max, rev.step, left, W - right, (v) => euro0.format(v));
  const pts = [];
  weatherMonths.forEach((m, i) => {
    const cx = left + colW * i + colW / 2;
    const bw = Math.min(40, colW * 0.55);
    pts.push([cx, ty(m.avgTempC)]);
    s += hit(i, left + colW * i + 1, colW - 2, top1 - 6, top2 + h2 - top1 + 26);
    s += `<text x="${cx}" y="${top1 + h1 + 16}" text-anchor="middle">☔${m.rainDays}</text>`;
    const sm = sales[m.month];
    if (sm) {
      const y = top2 + h2 - (sm.avgDailyRevenue / rev.max) * h2;
      s += `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${top2 + h2 - y}" rx="4" fill="${COLORS.sold}"/>`;
    } else {
      s += `<text x="${cx}" y="${top2 + h2 - 6}" text-anchor="middle" class="muted">–</text>`;
    }
    s += `<text x="${cx}" y="${top2 + h2 + 18}" text-anchor="middle">${monthLabel(m.month)}</text></g>`;
  });
  s += `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${COLORS.temp}" stroke-width="2"/>`;
  s += pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${COLORS.temp}" stroke="${COLORS.ring}" stroke-width="2"/><text x="${x}" y="${y - 9}" text-anchor="middle">${Math.round(weatherMonths[i].avgTempC)}°</text>`).join("");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = s;
  svg.setAttribute("aria-label", weatherMonths.map((m) => `${monthLabel(m.month)}: ${m.avgTempC} °C, ${m.rainDays} rain days${sales[m.month] ? `, ${euro0.format(sales[m.month].avgDailyRevenue)} per day` : ""}`).join("; "));
  bindTooltip(svg, tooltip, (i) => {
    const m = weatherMonths[i];
    const sm = sales[m.month];
    return `<b>${monthLabel(m.month)}</b> · ${m.days} days of weather<br>Avg temperature: ${m.avgTempC} °C<br>Rain or storm days: ${m.rainDays} (${m.precipMm} mm)<br>Avg weather factor: ×${m.avgFactor.toFixed(2)}<br>${sm ? `Avg revenue per day: ${euro.format(sm.avgDailyRevenue)}` : "No sales history for this month"}`;
  });
}

// Chart 4: projected revenue per day with the rain..sun band; weekend days marked.
export function renderOutlook(svg, tooltip, days) {
  const W = 820, left = 56, right = 14, top = 36, h = 220, H = top + h + 48;
  const colW = (W - left - right) / days.length;
  const max = niceMax(Math.max(...days.map((d) => d.high)));
  const y = (v) => top + h - (v / max.max) * h;
  const x = (i) => left + colW * i + colW / 2;
  let s = `<text x="${left}" y="14" class="lbl">Projected revenue per day (€), band = the same day in rain … in sun</text>`;
  s += gridY(top, h, max.max, max.step, left, W - right, (v) => euro0.format(v));
  const upper = days.map((d, i) => `${x(i)},${y(d.high)}`);
  const lower = days.map((d, i) => `${x(i)},${y(d.low)}`).reverse();
  s += `<polygon points="${[...upper, ...lower].join(" ")}" fill="${COLORS.band}" stroke="none"/>`;
  s += `<polyline points="${days.map((d, i) => `${x(i)},${y(d.revenue)}`).join(" ")}" fill="none" stroke="${COLORS.plan}" stroke-width="2"/>`;
  const every = days.length > 14 ? 3 : 1;
  days.forEach((d, i) => {
    const weekend = d.day === "Saturday" || d.day === "Sunday";
    s += hit(i, left + colW * i, colW, top - 6, h + 40);
    s += `<circle cx="${x(i)}" cy="${y(d.revenue)}" r="${weekend ? 6 : 3.5}" fill="${weekend ? COLORS.waste : COLORS.plan}" stroke="${COLORS.ring}" stroke-width="2"/>`;
    if (i % every === 0 || i === days.length - 1) s += `<text x="${x(i)}" y="${top + h + 18}" text-anchor="middle">${dayLabel(d.date)}</text>`;
    if (d.day === "Saturday") s += `<text x="${x(i)}" y="${top + h + 34}" text-anchor="middle">Sat</text>`;
    s += "</g>";
  });
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = s;
  const total = days.reduce((t, d) => t + Math.round(d.revenue * 100), 0) / 100;
  svg.setAttribute("aria-label", `Projected revenue for the next ${days.length} days: ${euro0.format(total)} in total`);
  bindTooltip(svg, tooltip, (i) => {
    const d = days[i];
    return `<b>${esc(d.day)} ${dayLabel(d.date)}</b>${d.real ? " · tomorrow's plan" : " · seasonal forecast"}<br>Bake: ${d.units} items<br>Projected: ${euro.format(d.revenue)}<br>Rain … sun: ${euro.format(d.low)} … ${euro.format(d.high)}<br>Weather ×${d.weatherFactor.toFixed(2)}${d.event === "market" ? " · weekend market" : ""}`;
  });
  return total;
}
