#!/usr/bin/env node
// Writes the pre-built sales & weather workbook in site/data/ from the seeded dataset
// (site/history.js + site/dataset.js): 6M sales, 12M weather, tomorrow's plan, pantry, 30D outlook.
// Run after changing the seed in site/history.js:  node tools/build-data.mjs
// checks/data-files.mjs fails if the files and the seed ever disagree.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { seedState } from "../site/history.js";
import { toCsv, toXls } from "../site/excel.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "site", "data");
mkdirSync(dir, { recursive: true });
const state = seedState();
writeFileSync(join(dir, "bakery_sales_weather.csv"), toCsv(state));
writeFileSync(join(dir, "bakery_sales_weather.xls"), toXls(state));
console.log(`Wrote ${state.days.length} days of sales, ${state.weather.length} days of weather, tomorrow's plan and the 30-day outlook to site/data/`);
