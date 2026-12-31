// Run from the project folder:  node --test tests/usageLog.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { decideAll } from "../src/verdicts.js";
import { addEntry, analyzeUsage, applyImport, matchApp, parseUsageCsv, readDate } from "../src/usageLog.js";

const netflix = { id: 1, name: "Netflix Premium", price: 649, billing: "Monthly", renewalDate: "2027-01-10", lastPaymentDate: "2026-12-10" };

test("only real entries inside the billing period count", () => {
  let r = {};
  for (let d = 11; d <= 20; d += 1) r = addEntry(r, 1, `2026-12-${d}`, 90, "manual");
  r = addEntry(r, 1, "2026-12-05", 500, "manual"); // before the payment
  r = addEntry(r, 1, "2026-12-21", 0, "manual");
  const a = analyzeUsage(netflix, r, [], "2026-12-30");
  assert.equal(a.daysUsed, 10);
  assert.equal(a.hours, 15);
  assert.equal(Math.round(a.costPerHour), 43);
  assert.equal(Math.round(a.costPerUsedDay), 65);
  assert.equal(a.daysLeft, 11);
  assert.equal(a.totalSpent, null);
});

test("no data is not shown as zero cost", () => {
  const a = analyzeUsage(netflix, {}, [], "2026-12-30");
  assert.equal(a.daysWithData, 0);
  assert.equal(a.costPerHour, null);
  assert.equal(a.averageMinutes, null);
});

test("CSV: both date styles, repeated rows added, bad rows reported", () => {
  const { rows, errors } = parseUsageCsv('date,app,minutes\n2026-12-01,Netflix,30\n01/12/2026,netflix,15\n2026-02-30,X,1\n2026-12-02,"A, B",5\n2027-05-01,X,1\n2026-12-02,X,9999\n2026-12-02,X,\n', "2026-12-30");
  assert.deepEqual(rows.map((x) => [x.app, x.minutes]), [["Netflix", 45], ["A, B", 5]]);
  assert.equal(errors.length, 4);
  assert.equal(parseUsageCsv("a,b\n1,2").errors.length, 1);
  assert.equal(readDate("31/04/2026"), null);
});

test("app matching, with your own choice winning", () => {
  const subs = [netflix, { id: 2, name: "YouTube Premium" }, { id: 3, name: "Amazon Prime" }];
  assert.equal(matchApp("Netflix", subs), "1");
  assert.equal(matchApp("YouTube", subs), "2");
  assert.equal(matchApp("Prime Video", subs), "");
  assert.equal(matchApp("Prime Video", subs, { "prime video": "3" }), "3");
  assert.equal(matchApp("Netflix", subs, { netflix: "ignore" }), "ignore");
});

const one = (subs, records) => decideAll(subs, records, [], "2026-12-30");
const total = (m) => ({ from: "2026-10-01", to: "2026-12-30", m }); // 91 days

test("verdict rules, in order", () => {
  const netflixSub = { id: 1, name: "Netflix", price: 649, billing: "Monthly", category: "Entertainment" };
  const verdict = (records, sub = netflixSub) => one([sub], records)[0].verdict;
  assert.equal(verdict({}), "Not enough data");
  assert.equal(verdict({ totals: { 1: total(0) } }), "Not Recommended");
  assert.equal(verdict({ totals: { 1: total(91 * 60) } }), "Highly Recommended"); // 30 h a month
  assert.equal(verdict({ totals: { 1: total(91 * 30) } }), "Consider"); // 15 h, about 43 an hour
  assert.equal(verdict({ totals: { 1: total(91 * 6) } }), "Low Value"); // 3 h
  assert.equal(verdict({ totals: { 1: total(0) }, needed: { 1: true } }), "Consider");
  assert.equal(verdict({ totals: { 1: total(0) } }, { ...netflixSub, category: "Music" }), "Consider");
  assert.equal(verdict({ totals: { 1: { from: "2026-12-25", to: "2026-12-30", m: 0 } } }), "Not enough data");
  assert.equal(verdict({ totals: { 1: { from: "2026-06-01", to: "2026-09-01", m: 0 } } }), "Not enough data"); // too old
});

test("costly and overlapping is Not Recommended; yearly price uses a year of hours", () => {
  const subs = [{ id: 1, name: "A", price: 649, billing: "Monthly", category: "Entertainment" }, { id: 2, name: "B", price: 1499, billing: "Yearly", category: "Entertainment" }];
  const result = Object.fromEntries(one(subs, { totals: { 1: total(91 * 6), 2: total(91 * 30) } }).map((r) => [r.subscription.name, r.verdict]));
  assert.equal(result.A, "Not Recommended");
  assert.equal(result.B, "Highly Recommended");
});

test("past totals are read from the file and two apps are added together", () => {
  const parsed = parseUsageCsv("date,app,minutes,from\n2026-12-29,YouTube,10,\n2026-12-29,YT Music,5,\n2026-12-30,YouTube,5000,2026-10-01\n2026-12-30,YT Music,100,2026-10-01\n2026-12-30,X,5,2027-01-01\n", "2026-12-30");
  assert.equal(parsed.totals.length, 2);
  assert.equal(parsed.errors.length, 1);
  const done = applyImport({}, parsed, { youtube: "7", "yt music": "7" });
  assert.equal(done.records.log["7"]["2026-12-29"].m, 15);
  assert.deepEqual(done.records.totals["7"], { from: "2026-10-01", to: "2026-12-30", m: 5100 });
});
