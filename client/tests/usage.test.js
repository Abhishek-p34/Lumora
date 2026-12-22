import test from "node:test";
import assert from "node:assert/strict";
import { quietNow, weekTotals } from "../src/services/usage.js";

test("overnight quiet periods stop at the selected end time", () => {
  const settings = { quiet: true, quietStart: "22:00", quietEnd: "07:00" };
  assert.equal(quietNow(settings, "22:00"), true);
  assert.equal(quietNow(settings, "01:20"), true);
  assert.equal(quietNow(settings, "07:00"), false);
});

test("weekly totals include empty days and cross the year boundary", () => {
  const rows = [{ day: "2026-12-31", seconds: 23 }, { day: "2026-12-31", seconds: 37 }];
  const week = weekTotals(rows, new Date(2027, 0, 1));
  assert.equal(week.length, 7);
  assert.equal(week.at(-2).seconds, 60);
  assert.equal(week.at(-1).seconds, 0);
});
