# Rules for working in this project

This project is the **Smart Bake Planner**: a one-minute evening log for an independent
neighbourhood bakery or café. From today's closing notes it plans tomorrow's bake for four
products (adjusted for weather, events and the bakery's location), forecasts the sales in €,
splits the bake into morning / lunch / evening waves, checks the pantry, suggests an emergency
re-bake after a morning sell-out, re-plans the day at 11:00 and 15:00 check-ins (the rolling
shift loop), raises kitchen stock alerts, routes supplier orders by urgency, opens and closes the day with a
briefing and checklist, and shows 6 months of sales, 12 months of weather and a 30-day outlook. Wrong answers cost the
owner money (unsold bread in the bin, or customers turned away), so "looks finished" is not
the bar. "The checks pass" is the bar.

| Product | Price | Shelf life | Waste rule |
| --- | --- | --- | --- |
| Sourdough Loaves | €6.50 | same day | trimmed x0.85 after a day with more than 15% left |
| Croissants | €3.20 | same day | trimmed x0.85 after a day with more than 15% left |
| Cinnamon Buns | €3.80 | same day | trimmed x0.85 after a day with more than 15% left |
| Biscotti Packs | €5.50 | several days | never trimmed; a sell-out costs sales |

The full set of rules (baselines, weather, event, sell-out boost, rounding, unit costs, KPI
definitions, intraday wave shares, location factors, the same-day re-bake, the rolling shift
check-ins, the 30-day outlook,
recipes, pantry thresholds, kitchen alerts, supplier prices and routing, briefing priorities) is written once, in
`site/planner.js`, `site/analytics.js`, `site/materials.js`, `site/vendors.js` and
`site/briefing.js`, and every rule has a case.

## The one rule

Nothing is done until `node checks/all.mjs` says `RESULT: all checks passed`.
Run it yourself before you say you are finished. A hook runs it too.

## How to change the helper

1. A new or changed business rule starts as a case in `cases/cases.json`, with the answer
   the business owner confirmed and who confirmed it in `confirmedBy`.
2. Run the checks and watch the new case fail.
3. Change `site/planner.js` (bake, money and wave rules), `site/analytics.js` (KPIs) or
   `site/materials.js` (recipes and pantry check) until every case passes.
4. If you change the seeded data in `site/history.js` or `site/dataset.js`, or a rule the
   generator uses, run `node tools/build-data.mjs` so
   the spreadsheet files in `site/data/` match it. The data-files check fails until you do.

A case has `"kind"`: `"plan"` (tomorrow's plan from today's log, including the waves),
`"analytics"` (the 7-day KPIs over a series of days), `"liveUpdate"` (the same plan before and
after a log changes), `"materials"` (raw materials and the pantry check for a plan),
`"locations"` (the same plan at several locations), `"recovery"` (today's emergency re-bake)
`"dataset"` (monthly sales, monthly weather and the seasonal forecast) or `"rolling"` (a shift
check-in: `stage` is `night_before`, `after_morning`, `after_lunch` or `end_of_day`),
`"vendors"` (shortfalls ordered under several lead times), `"alerts"` (kitchen stock alerts
for a plan and a pantry) or `"briefing"` (the morning or closing briefing and its checklist).
`site/engine.js` sends each kind to the right rule.

## What you must not do

- Do not change an `expected` value or delete a case to make a check pass. If a case looks
  wrong, stop and ask the person. Only the business can change a right answer.
- Do not edit `cases/retired.json` or a `confirmedBy` entry yourself. Those record what a
  person in the business agreed to. Ask the person to make that change.
- Do not invent prices, rates, rules or `confirmedBy` entries. If you do not know a rule, ask.
- Do not weaken or remove a check, the hook or the pipeline to get to green.
- Do not leave filler in `site/`: no unfinished markers, no sample text, no promises of
  features that are not there.

## Where things are

- `site/` is what the customer sees, deployed as-is to GitHub Pages (no build step, no
  libraries, no server).
  - `site/planner.js`: the business rules: products, prices, costs, factors, locations, rounding,
    € forecast, reasons, the wave split, recipes, the same-day re-bake, the rolling shift loop
    (`planRollingShift`) and the 30-day outlook.
  - `site/materials.js`: raw materials needed, the OK / Low Buffer / Restock check, the pull list
    and the kitchen stock alerts (critical / warning, blocked baked goods).
  - `site/vendors.js`: the three suppliers, prices per kg, and `recommendVendorOrders` (the
    cheapest vendor that delivers in time).
  - `site/briefing.js`: `buildDailyBriefing` (morning / closing summary and checklist tasks).
  - `site/analytics.js`: sell-through, food waste prevented, missed sales recovered, monthly sales and weather.
  - `site/history.js`: the seeded state (sales, weather, forecast, pantry, location); saving in localStorage.
  - `site/dataset.js`: the fixed-seed generator for 12 months of weather and 6 months of sales (demo data).
  - `site/charts.js`: the SVG charts in the analytics tab.
  - `site/excel.js`: Excel (.xls, XML Spreadsheet 2003) and CSV export and import.
  - `site/parser.js`: turns a typed or spoken closing note into editable tags.
  - `site/app.js`, `site/index.html`, `site/styles.css`: the page.
  - `site/data/`: the pre-built sales & weather database, generated by `tools/build-data.mjs`.
- `cases/cases.json` holds the real cases and their confirmed answers.
- `checks/` holds the checks. `checks/all.mjs` runs all of them: a self-test, the real cases,
  a comparison with the last saved cases, the slop scan, an invariants sweep (waves and raw
  materials add up for every location/day/weather/event/log; the re-bake and the shift
  check-ins never go negative, never exceed the pantry and match the recipes; the re-bake never
  fires late; closing a day adds the waves up; vendor orders arrive in time at the lowest price
  that can; alerts are critical exactly at 0 kg or short of the morning; briefings keep the
  standard tasks, add a task for every critical ingredient, restock and waste warning; the
  forecast band always holds), and the
  data-files check (round trip, and 365 / 180 / 30 days in the workbook).
- `.claude/settings.json` wires the hook. `.github/workflows/pipeline.yml` is the pipeline.
