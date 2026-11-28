// Check: the downloadable sales & weather database.
// The files in site/data/ must match the seeded history exactly, and importing them
// back must give the same history. A spreadsheet that disagrees with the app is wrong.
// The workbook must also hold 12 months of weather, 6 months of sales and a 30-day outlook.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { seedState } from "../site/history.js";
import { toCsv, toXls, parseCsv, parseXls, sheets, SHEET_PAST, SHEET_WEATHER, SHEET_OUTLOOK } from "../site/excel.js";
import { WEATHER_DAYS, SALES_DAYS, FORECAST_DAYS } from "../site/dataset.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const normalise = (text) => text.replace(/\r\n/g, "\n");

export function dataFiles() {
  const problems = [];
  const seed = seedState();
  const book = sheets(seed);
  const salesDays = new Set(book[SHEET_PAST].slice(1).map((r) => r[0])).size;
  const sizes = [
    [SHEET_WEATHER, book[SHEET_WEATHER].length - 1, WEATHER_DAYS, "days of weather"],
    [SHEET_PAST, salesDays, SALES_DAYS, "days of sales"],
    [SHEET_OUTLOOK, book[SHEET_OUTLOOK].length - 1, FORECAST_DAYS, "forecast days"],
  ];
  for (const [sheet, got, want, what] of sizes) {
    if (got !== want) problems.push(`the ${sheet} sheet has ${got} ${what}, it should have ${want}.`);
  }
  const files = [
    { name: "bakery_sales_weather.csv", build: toCsv, parse: parseCsv },
    { name: "bakery_sales_weather.xls", build: toXls, parse: parseXls },
  ];
  for (const f of files) {
    let text;
    try {
      text = readFileSync(join(root, "site", "data", f.name), "utf8");
    } catch {
      problems.push(`site/data/${f.name} is missing. Run: node tools/build-data.mjs`);
      continue;
    }
    if (normalise(text) !== f.build(seed)) {
      problems.push(`site/data/${f.name} does not match the seeded history. Run: node tools/build-data.mjs`);
    }
    try {
      const back = f.parse(text);
      if (JSON.stringify(back) !== JSON.stringify(seed)) {
        problems.push(`site/data/${f.name} does not import back to the same history.`);
      }
    } catch (error) {
      problems.push(`site/data/${f.name} cannot be imported: ${error.message}`);
    }
  }
  return { files: files.length, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = dataFiles();
  console.log(`Data files: ${result.files} files, ${result.problems.length} problems`);
  for (const p of result.problems) console.log(`  WRONG  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
