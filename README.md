# Smart Bake Planner

A one-minute evening log for an independent neighbourhood bakery or café. From today's closing
notes it plans tomorrow's bake for four products, adjusted for weather, events and the bakery's
surroundings, forecasts the sales in €, splits the bake into morning, lunch and evening waves,
checks the pantry, re-plans the day shift by shift (11:00 and 15:00 check-ins), suggests an
emergency re-bake when something sells out in the morning, raises a kitchen alert when an
ingredient runs out, orders it from the nearest or cheapest supplier by urgency, opens and closes the day with a
briefing and checklist, and shows 6 months of sales, 12 months of weather and a 30-day outlook.

It runs entirely in the browser on GitHub Pages: no server, no libraries, no external scripts.
Every change runs the checks, and only a change that passes them goes live.

## What is in the box

| Part | Where | What it does |
| --- | --- | --- |
| The rules | `site/planner.js`, `site/analytics.js`, `site/materials.js`, `site/vendors.js`, `site/briefing.js` | Bake quantities, location factor, € forecast, intraday waves, same-day re-bake, 30-day outlook, KPIs, recipes, the pantry check, kitchen alerts, supplier routing and the daily briefing. |
| The page | `site/index.html`, `site/app.js`, `site/charts.js`, `site/styles.css` | Five tabs (below); the charts are plain SVG. |
| The data | `site/history.js`, `site/dataset.js`, `site/data/` | 6 months of sales and 12 months of weather (demo data from a fixed-seed generator, ending with 14 hand-written days), demo pantry stock; the same workbook as `.xls` and `.csv`. |
| The cases | `cases/cases.json` | 19 cases with the answer that was confirmed and who confirmed it. |
| The checks | `checks/` | Run every case, sweep plans, re-bakes, shift check-ins, vendor orders, stock alerts, briefings and forecast bands for invariants, check the data files, scan the site for filler, catch a changed answer, and test themselves. |
| The pipeline | `.github/workflows/pipeline.yml` | Runs the checks on every change. Deploys `site/` only when they pass. |
| The hook | `.claude/settings.json` | Makes Claude Code run the checks after every edit and before it says "done". |
| The rules for Claude | `CLAUDE.md` | What Claude must and must not do in this project. |

## Daily briefing & checklist

Above the tabs, a collapsible briefing with a switch:

- 🌅 **Morning opening (05:30):** items to bake and € projected, weather / event / location,
  the #1 morning priority (the largest morning batch), pantry shortages and deliveries arriving
  before opening.
- 🌙 **Post-shift closing (19:30):** today's sell-through, early sell-outs (before 16:00) and
  waste warnings (same-day items over 15% left), tomorrow's #1 priority, and the overnight
  restock orders (routed with the lead time from 19:30 to 06:00).

Each mode has a checklist of three standard tasks plus live ones from the current state (a 🔴
task for every critical ingredient, a delivery to receive, an order to approve, leftovers to
record). Quick-link buttons jump to the right tab; ticks are saved in the browser per day and
mode, with a progress bar and a reset button.

## The five tabs

The tabs work with the keyboard (arrow keys, Home, End) and with links: `#log`, `#plan`,
`#materials`, `#analytics`, `#data`.

1. **Shift log & recovery:** a four-step loop through the day:
   - 🌙 **Night before:** type or say the closing note ("Baked 120 croissants, sold out at 2 pm!
     Sourdough 60 baked, 12 left. Rainy today, sunny Saturday tomorrow."). You get tomorrow's
     full plan, the morning batch and the morning ingredients (with anything to order).
   - 🌅 **After morning (11:00):** log the morning wave. You get the lunch batch to bake now and
     the ingredients to pull, within the pantry stock.
   - ☀️ **After lunch (15:00):** log the lunch wave (morning leftovers are carried in). You get
     the evening batch and its ingredients.
   - 📊 **Closing summary:** log the evening; the three waves add up to today's closing log,
     which plans tomorrow.

   A **Next shift action** card under the note shows the batch, the ingredients and a button
   that syncs Tab 2 and Tab 3 (pantry after the pull, same wave shown). Six demo scenarios are one
   click away, including "11:00: morning croissant rush" and "15:00: rainy lunch slowdown". At
   the night-before step, the emergency re-bake card covers anything that sold out before 11:30.
2. **Tomorrow's bake & intraday waves:** the bakery's surroundings (residential, high street,
   office district, train station), the weather / event / location multipliers, units and €
   per product, a "Why this number?" card, and the Morning 06–11 / Lunch 11–15 / Evening 15–19
   split with an All day / per-shift toggle.
3. **Raw materials & pantry check:** ingredients for the day or one shift, editable stock, and
   OK / Low Buffer / Order / Restock Needed per ingredient (after any emergency re-bake or
   pulled batch). **Supplier orders** below it: every shortfall routed to the cheapest supplier
   that delivers in time (under 2 h that is the nearest one), with arrival time, € cost and the
   saving against rush city prices; switch the vendor per line, place the purchase order, and
   mark it received when it arrives.

   | Supplier | Distance | Delivers in | Price |
   | --- | --- | --- | --- |
   | City-Center Express Depot | 1.8 km | 45 min | +35% rush premium |
   | Regional Metro Bakery Supply | 14 km | 4 h | standard |
   | Franconia Bulk Mill & Dairy Co-op | 48 km | 24 h | −20% bulk discount |

   **Kitchen stock alert:** whenever an ingredient is at 0 kg or short of tomorrow's morning
   (critical) or full day (warning), a banner under the tabs names it and the baked goods it
   blocks, with "Order now from the best vendor →", snooze and dismiss. The 🔔 bell shows the count.
4. **Analytics:** 7-day KPIs; past 7 days → today → tomorrow; monthly revenue and waste
   (3/6 months); temperature and rain vs. revenue per day (6/12 months); the 30-day revenue
   outlook with a rain … sun band (7/14/30 days). Every chart has hover and keyboard tooltips.
5. **Excel database:** export and import the workbook, and preview each of its five sheets:
   Past_Sales_&_Weather, Weather_&_Sales_Forecast, Raw_Materials_&_Pantry, Weather_12M,
   Forecast_30D.

## Run the checks

You need Node.js 20 or newer. Nothing to install.

```
node checks/all.mjs
```

The last line must be `RESULT: all checks passed`.

## Run the page locally

The page uses JavaScript modules, so open it through a local web server, not as a file:

```
cd site
python -m http.server 8000
```

Then open http://localhost:8000.

## Go live on GitHub Pages

1. Open **Settings**, then **Pages**. Under **Source**, choose **GitHub Actions**.
2. Open **Actions**, then **Pipeline**, and click **Run workflow**.
3. When **Go live** is green, open the link shown on that job.

If **Go live** stays grey, the site is switched off (step 1). If **Pages** offers no
**GitHub Actions** source, the repository is private: make it public in **Settings**.

## Change a rule

1. Add a case to `cases/cases.json` with the answer the business confirmed and who confirmed it
   in `confirmedBy`. A case has a `kind`: `plan`, `analytics`, `liveUpdate`, `materials`,
   `locations`, `recovery`, `dataset`, `rolling`, `vendors`, `alerts` or `briefing`.
2. Run `node checks/all.mjs` and watch the new case fail.
3. Change the rule in `site/planner.js`, `site/analytics.js` or `site/materials.js` until every
   case passes.
4. If you changed the seeded data in `site/history.js` or `site/dataset.js` (or a rule the
   generator uses), run `node tools/build-data.mjs` to rebuild the files in `site/data/`.

To see the safety net work, change `SELL_OUT_BOOST = 125` to `152` in `site/planner.js` and run
the checks: 8 of the 19 cases turn red, and the pipeline would refuse to deploy. Change it back.

## What the checks refuse

| Line in the output | What it means | What to do |
| --- | --- | --- |
| `WRONG` | A case or an invariant gives a different answer from the confirmed one, or the data files disagree with the app. | Fix the rule (or rebuild the data), not the case. |
| `MOVED` | A confirmed answer changed with no new confirmation, or a case vanished. | Put it back, or say who confirmed the change. |
| `SLOP` | Filler or an unfinished marker is on a page a customer sees. | Finish the text or remove it. |
| `BROKEN` | A check was weakened or crashed. | Repair the check. A check that cannot fail proves nothing. |

## What it does not do

- No bakery owner has confirmed the numbers yet: baselines, unit costs, recipes, wave shares,
  location factors, the re-bake rule and pantry levels are the team's demo assumptions (see `PITCH.md`).
- The 6 months of sales and 12 months of weather are generated demo data, not records.
- Purchase orders are recorded in this browser only; nothing is sent to a supplier. Prices are
  demo prices per kg, with no delivery fees, pack sizes or opening hours.
- Shift check-ins are kept in this browser for the current day only; they are not in the
  Excel workbook. Only the closing log they add up to is.
- The 30-day outlook knows no holidays or closing days (it plans Christmas Day like any Friday)
  and uses month averages for the weather.
- Logs and pantry stock are saved only in the browser that entered them. Export to keep a copy.
- Pantry stock is not reduced automatically after a bake day; the baker updates it.
- Weather is entered by the baker; there is no live weather feed.
- Import reads the app's own `.xls` (Excel XML) and `.csv` files. Save a binary `.xlsx` as CSV first.

## Licence

MIT. See `LICENSE`.
