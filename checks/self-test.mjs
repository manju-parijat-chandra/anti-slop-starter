// Check: the checks themselves.
// A check that cannot fail is not a check. Before trusting a green result, this proves
// that a helper giving no answers is caught, and that known slop is flagged.
import { fileURLToPath } from "node:url";
import { runCases } from "./run-cases.mjs";
import { findSlop } from "./slop-scan.mjs";
import { invariants } from "./invariants.mjs";
import { recommendVendorOrders } from "../site/vendors.js";
import { buildDailyBriefing } from "../site/briefing.js";
import { planSameDayRecovery, planRollingShift } from "../site/planner.js";

export function selfTest() {
  const problems = [];

  const withBrokenHelper = runCases(() => ({}));
  if (withBrokenHelper.total > 0 && withBrokenHelper.passed > 0) {
    problems.push(
      `a helper that returns no answers still passed ${withBrokenHelper.passed} of ${withBrokenHelper.total} cases. The case check has been weakened.`,
    );
  }
  if (findSlop("Lorem ipsum dolor sit amet").length === 0) {
    problems.push("the slop scan no longer flags filler text. The slop scan has been weakened.");
  }
  if (findSlop("Tomorrow's bake plan in one minute.").length > 0) {
    problems.push("the slop scan flags ordinary text. It would cry wolf.");
  }
  const withBrokenSplit = invariants((id, bake) => ({ morning: bake, lunch: 1, evening: 0 }));
  if (withBrokenSplit.problems.length === 0) {
    problems.push("a wave split that does not add up to the bake was not caught. The invariants check has been weakened.");
  }
  const greedyRebake = (input) => {
    const r = planSameDayRecovery(input);
    for (const item of r.items) item.lunch += 5;
    for (const k of Object.keys(r.usedGrams)) r.usedGrams[k] += 1;
    return r;
  };
  if (invariants(undefined, greedyRebake).problems.length === 0) {
    problems.push("a re-bake that ignores the sell-out time and the pantry was not caught. The invariants check has been weakened.");
  }
  const pantryBlindShift = (stage, log, base, stock) => {
    const r = planRollingShift(stage, log, base, stock);
    if (r.items) for (const it of r.items) it.bake += 3;
    return r;
  };
  if (invariants(undefined, undefined, pantryBlindShift).problems.length === 0) {
    problems.push("a shift check-in that bakes more than it pulls from the pantry was not caught. The invariants check has been weakened.");
  }
  const alwaysCity = (shortfalls, mode) => recommendVendorOrders(shortfalls, { ...mode, overrides: Object.fromEntries((shortfalls || []).map((s) => [s.ingredient, "city_express"])) });
  if (invariants(undefined, undefined, undefined, alwaysCity).problems.length === 0) {
    problems.push("a router that always orders from the most expensive vendor was not caught. The invariants check has been weakened.");
  }
  const quietBriefing = (...args) => {
    const b = buildDailyBriefing(...args);
    b.tasks = b.tasks.filter((t) => t.kind !== "dynamic");
    return b;
  };
  if (invariants(undefined, undefined, undefined, undefined, quietBriefing).problems.length === 0) {
    problems.push("a briefing that leaves out the critical stock tasks was not caught. The invariants check has been weakened.");
  }
  return { problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = selfTest();
  console.log(result.problems.length === 0 ? "Self-test: the checks can still fail" : "Self-test: FAILED");
  for (const p of result.problems) console.log(`  BROKEN ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
