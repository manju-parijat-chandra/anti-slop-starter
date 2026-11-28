# Smart Bake Planner: pitch notes

## The business

Independent neighbourhood bakeries and cafés that bake four everyday products each morning:

| Product | Price | Shelf life |
| --- | --- | --- |
| Sourdough Loaves | €6.50 | same day: a high waste penalty when more than 15% is left |
| Croissants | €3.20 | same day: a high waste penalty when more than 15% is left |
| Cinnamon Buns | €3.80 | same day: a high waste penalty when more than 15% is left |
| Biscotti Packs | €5.50 | several days: little waste, but selling out early loses sales |

**Who we spoke to:** no bakery owner yet. The rules come from our team's brief. Every case
says so in `confirmedBy`, and a bakery owner still has to check the baselines, unit costs and
factors (see the end of this document).

## The admin job

Every evening at closing, the owner decides how much to bake tomorrow. Today they do it in
their head or on paper: they look at what is left, remember what sold out, check the weather,
and guess. Two things go wrong:

- **Waste:** same-day bread and pastries that do not sell go in the bin.
- **Hidden demand:** when croissants sell out at 2 pm, the sales count says "120" even
  though more customers wanted them. Baking 120 again repeats the sell-out.

## The helper

**In one sentence:** type or say tonight's closing notes, and get tomorrow's bake quantities,
the projected sales in €, and the reason for every number in under a minute.

- **Evening log:** a free-text note ("Baked 120 croissants, sold out at 2 pm! Sourdough 60
  baked, 12 left. Rainy today, sunny Saturday tomorrow.") becomes editable tags. There are three
  one-click demo scenarios, and voice input in browsers that support it.
- **Tomorrow's plan:** units to bake per product, projected revenue, best case and net margin,
  with a "Why this number?" card for each product.
- **Daily briefing & checklist:** above the tabs, a morning opening briefing (what to bake, €
  projected, weather and location, the #1 morning priority, shortages, deliveries before
  opening) and a post-shift closing briefing (sell-through, early sell-outs, waste, tomorrow's
  priority, overnight restock). Each comes with a checklist: three standard bakery tasks plus
  live ones (a 🔴 task for every out-of-stock ingredient, deliveries, orders, leftovers), with
  quick links to the right tab and a saved progress bar.
- **Kitchen stock alert:** a banner pinned under the tabs (and a 🔔 count) as soon as an
  ingredient is at 0 kg or short of tomorrow's morning (critical) or full day (warning), naming
  the baked goods it blocks, e.g. "European Butter out of stock — blocks 275 croissants, 95
  cinnamon buns, 55 biscotti packs". One click to order; snooze for an hour or dismiss.
- **Smart supplier ordering:** each shortfall goes to the cheapest of three suppliers that can
  deliver in time: City-Center Express (1.8 km, 45 min, +35%) for emergencies, Regional Metro
  (14 km, 4 h) for the same day, Franconia Bulk Co-op (48 km, 24 h, −20%) when planned a day
  ahead, with arrival time, € cost and the saving against rush prices. Switch the vendor per
  line, place the order, mark it received; orders arriving before opening count in the pantry.
- **Shift-by-shift rolling loop:** the plan keeps up with the day. 🌙 Night before: tomorrow's
  plan, the morning batch and its ingredients. 🌅 11:00: log the morning; lunch is boosted
  ×1.25 after a sell-out before 10:45 or a pace above 115%, trimmed ×0.85 when a same-day item
  had more than 15% left, scaled for the weather now, minus what is still on the shelf, capped
  by the pantry. ☀️ 15:00: the same for the evening (sell-out before 14:45; more than 20% of the
  lunch stock left). 📊 Closing: the three waves add up to the day's log, which plans tomorrow.
  A "Next shift action" card shows the batch and the ingredients to pull, and syncs Tab 2 & 3.
- **Location factor:** the bakery's surroundings change the plan: residential ×0.95 (more
  weekend breakfast), high street ×1.00, office district ×1.15 on weekdays and ×0.75 at the
  weekend (heavier morning and lunch), train station ×1.25 (heavier morning and evening).
- **Same-day recovery:** when an item sells out before 11:30, an alert card says how many to
  bake right now for lunch and the evening, for the part of each wave still to come, within the
  pantry stock (earliest sell-out first).
- **6 months of sales, 12 months of weather, 30-day outlook:** monthly revenue and waste,
  temperature and rain against revenue per day, and a 30-day revenue curve with a rain … sun band.
- **Five tabs:** Shift log & recovery · Tomorrow & waves · Raw materials · Analytics · Excel database.
- **Intraday waves:** each product's bake split into Morning 06–11, Lunch 11–15 and Evening
  15–19, adding up exactly to the day's bake. After an early sell-out, 10 points move from the
  morning to lunch and evening. A shift toggle shows the bake for the whole day or one shift.
- **Raw materials & pantry check:** ingredients needed for the day or one shift, from the
  recipe per unit, compared with editable pantry stock: OK, Low Buffer (less than 20% spare) or
  Order / Restock Needed (+ the shortfall). Included in the Excel/CSV export as a third sheet.
- **Past • Present • Forecast:** 7-day KPIs (sell-through, food waste prevented, missed sales
  recovered, tomorrow's revenue), a 9-column chart (7 past days, today live, tomorrow), a
  product table, and Excel/CSV export and import of the sales & weather database.

How the plan is worked out (agreed in the team brief, one case each):

```
bake = round to nearest 5 ( base x weather x event x sell-out boost x waste trim )
base:    weekday (Mon–Thu) / weekend (Fri–Sun) per product
weather: clear/cloudy 1.00 · sunny 1.10 · rain/storm 0.80
event:   normal 1.00 · school holiday / office rush 1.15 · weekend market / festival 1.25
boost:   x1.25 if the item sold out before 16:00 today
trim:    x0.85 if a same-day item had more than 15% left today
```

**Live version:** the GitHub Pages link of this repository (shown on the "Go live" job of the
Pipeline run).

## How we know it works

- **19 real cases** in `cases/cases.json`, run on every change by `node checks/all.mjs`
  and by the pipeline: baseline Tuesday, rainy Wednesday, a 14:00 sell-out, the
  sourdough waste trim, a weekend rush, the 7-day KPIs, the € forecast, the live update,
  the raw materials for the Saturday market (butter short, starter low), the intraday waves,
  train station vs. office district on a Saturday, the 10:30 croissant re-bake (capped by
  butter), the monthly / weather / 30-day maths, the 11:00 check-in after a croissant rush
  (lunch 86 items, 5.675 kg pastry flour) and the 15:00 check-in on a rainy afternoon with 30%
  left (evening cut from 54 to 20 items), 2.9 kg butter routed by urgency (City-Center €33.28 in
  an emergency, Regional €24.65 the same day, Franconia €19.72 overnight, €13.56 saved), and a
  0 kg butter alert blocking 275 croissants, 95 cinnamon buns and 55 biscotti, the morning
  briefing (535 items, €2,258.50, croissants first with 124, a critical butter task and a yeast
  delivery) and the closing briefing (93.8% sell-through, overnight butter order €37.40).
  Confirmed by: our team's brief. **Not yet confirmed by a bakery owner.**
- The expected answers were worked out by hand from the rules before the code existed. All
  8 failed first (the old painting helper was still wired in), then passed once the planner
  was written.
- An invariants check sweeps 2,800 plans (every location, day, weather, event and kind of
  log), 1,900 re-bakes, 2,008 shift check-ins, 5,211 vendor orders, 126 stock alerts, 384 briefings and 868 forecast bands. It proves the waves always add up to the bake,
  the raw materials per wave add up to the day, a re-bake never goes negative, never uses more
  than the pantry holds and never fires for late sell-outs or finished waves, and the rain edge
  ≤ forecast ≤ sun edge, and that no shift check-in bakes a negative batch or pulls more than
  the pantry holds. The self-test proves it catches a broken split, a greedy re-bake and a
  check-in that ignores the pantry, a router that always orders from the dearest vendor, and a
  briefing that hides the critical stock tasks.
- Another check makes sure the downloadable spreadsheet in `site/data/` matches the app's
  history and imports back to exactly the same data. It failed until the files were generated.
- One thing we caught while building: in the browser, the product comparison table reused a
  style name from the section badges and its numbers rendered as dark circles. The checks
  could not see that, so we now look at every screen ourselves as well.
- The link to our green pipeline run: (add the run URL after the next push).

## What it does not do yet

- **No real bakery has confirmed the numbers.** The weekday/weekend baselines (e.g.
  croissants 120/160), the unit costs used for net margin (sourdough €2.30, croissant €1.10,
  cinnamon bun €1.30, biscotti €1.90) and the factors are our team's assumptions.
- The recipes, the wave shares (sourdough 50/35/15, croissant 55/30/15, cinnamon 25/45/30,
  biscotti 25/35/40), the location factors and wave shifts, the re-bake rule and the demo
  pantry stock are also team assumptions.
- 6 months of sales and 12 months of weather are generated demo data (fixed seed), ending
  with the 14 hand-written days. The charts say so.
- The 30-day outlook uses month-average weather and a market every Saturday; it knows no
  holidays or closing days.
- The emergency re-bake and the shift check-ins do not know oven capacity or staff; they
  only check the pantry. The 10:45 / 14:45 cut-offs, the 115% pace and the 15% / 20% trims
  are team assumptions.
- Shift check-ins live in this browser for the current day; the workbook keeps the closing log.
- The briefing is generated from the app's rules, not by an AI model. The #1 priority is the
  largest morning batch, a team assumption.
- Supplier prices (€/kg: bread flour 0.85, salt 1.20, pastry flour 1.10, butter 8.50, sugar 1.20,
  cinnamon 18.00, yeast 6.00, almonds 12.00) and the three suppliers are demo assumptions.
  Purchase orders are only recorded in the browser; nothing is sent to a supplier, and there are
  no delivery fees, pack sizes or supplier opening hours.
- Pantry stock is not reduced after a bake day; the baker updates it by hand.
- "Unmet demand" in the chart is a display estimate (25% of sales on days an item sold out
  before 16:00). No case checks it.
- Logs are saved only in the browser that entered them. Export to keep a copy; there is no
  sync between devices.
- The note reader understands English notes in the usual shapes ("60 baked, 12 left", "sold
  out at 2 pm"). Anything it does not recognise is left for the baker to fill in. Bare hours
  1–7 are read as afternoon.
- Import reads the app's own .xls (Excel XML) and CSV files. A binary .xlsx must be saved as
  CSV in Excel first.
- Weather is entered by the baker. There is no live weather feed.
