/*
 * PAYPLAN - actual usage log (the maths, no screen code here)
 *
 * Only real entries are counted. A day with no entry is "no data", not zero.
 * Saved inside the Usage Tracker's record ("decivio-weekly-usage"):
 *   records.log    = { subscriptionId: { "2026-12-01": { m: minutes, s: "manual" | "csv" } } }
 *   records.appMap = { "app name from a report": subscriptionId or "ignore" }
 *   records.totals = { subscriptionId: { from, to, m: minutes } }  (past totals from the phone)
 *   records.needed = { subscriptionId: true }
 */
import { lastPaymentFor } from "./screenTimeAnalysis.js";

const DAY_MS = 86400000;

export function todayISO(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function parseDay(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, days) {
  const d = parseDay(iso);
  d.setDate(d.getDate() + days);
  return todayISO(d);
}

export function daysBetween(a, b) {
  return Math.round((parseDay(b) - parseDay(a)) / DAY_MS);
}

function addCycle(iso, billing) {
  const d = parseDay(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + (billing === "Yearly" ? 12 : 1));
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return todayISO(d);
}

export function isRealDate(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && todayISO(parseDay(iso)) === iso;
}

/* The billing period that is running now: from the last payment up to the day before renewal. */
export function billingPeriod(subscription, records = {}, today = todayISO()) {
  const entry = records[`screen:${subscription.id}`] || {};
  const paid = lastPaymentFor(subscription, entry, parseDay(today));
  if (!paid.date) return null;
  const renews = subscription.renewalDate && subscription.renewalDate > paid.date
    ? subscription.renewalDate
    : addCycle(paid.date, subscription.billing);
  return { start: paid.date, renews, source: paid.source };
}

export function analyzeUsage(subscription, records = {}, payments = [], today = todayISO()) {
  const days = (records.log && records.log[subscription.id]) || {};
  const period = billingPeriod(subscription, records, today);
  const inPeriod = period
    ? Object.keys(days).filter((d) => d >= period.start && d < period.renews && d <= today)
    : [];
  const minutes = inPeriod.reduce((sum, d) => sum + days[d].m, 0);
  const daysUsed = inPeriod.filter((d) => days[d].m > 0).length;
  const usedDates = Object.keys(days).filter((d) => days[d].m > 0).sort();
  const price = Number(subscription.price) || 0;
  const paid = payments.filter((p) => String(p.subscriptionId) === String(subscription.id));
  const hours = minutes / 60;
  return {
    period,
    daysWithData: inPeriod.length,
    daysUsed,
    hours,
    averageMinutes: inPeriod.length ? minutes / inPeriod.length : null,
    lastUsed: usedDates.length ? usedDates[usedDates.length - 1] : null,
    costPerHour: inPeriod.length && hours > 0 ? price / hours : null,
    costPerUsedDay: daysUsed ? price / daysUsed : null,
    daysLeft: subscription.renewalDate ? daysBetween(today, subscription.renewalDate) : null,
    totalSpent: paid.length ? paid.reduce((sum, p) => sum + (Number(p.amount) || 0), 0) : null
  };
}

/* ---------- CSV import ---------- */

function splitLine(line, separator) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cell += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === separator) { cells.push(cell.trim()); cell = ""; }
    else cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

/* Accepts YYYY-MM-DD or DD/MM/YYYY (DD-MM-YYYY). */
export function readDate(text) {
  let iso = String(text).trim();
  const dmy = iso.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) iso = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  return isRealDate(iso) ? iso : null;
}

/*
 * Returns { rows: [{date, app, minutes}], totals: [{from, to, app, minutes}], errors: ["Line 3: ..."] }
 * A line with a "from" date is a total for all the days from "from" to "date".
 */
export function parseUsageCsv(text, today = todayISO()) {
  const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/);
  const header = lines[0] || "";
  const separator = header.includes(";") && !header.includes(",") ? ";" : ",";
  const names = splitLine(header, separator).map((h) => h.toLowerCase());
  const at = { date: names.indexOf("date"), app: names.indexOf("app"), minutes: names.indexOf("minutes"), from: names.indexOf("from") };
  if (at.date < 0 || at.app < 0 || at.minutes < 0) {
    return { rows: [], totals: [], errors: ["The first line must be: date,app,minutes"] };
  }
  const totals = new Map();
  const past = [];
  const errors = [];
  lines.slice(1).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = splitLine(line, separator);
    const date = readDate(cells[at.date] || "");
    const app = cells[at.app] || "";
    const minutes = cells[at.minutes] === "" ? NaN : Number(cells[at.minutes]);
    const fromText = at.from >= 0 ? cells[at.from] || "" : "";
    const from = fromText ? readDate(fromText) : null;
    if (!date) errors.push(`Line ${i + 2}: the date is not valid`);
    else if (date > today) errors.push(`Line ${i + 2}: the date is in the future`);
    else if (!app) errors.push(`Line ${i + 2}: the app name is empty`);
    else if (fromText && (!from || from > date)) errors.push(`Line ${i + 2}: the "from" date is not valid`);
    else if (!(minutes >= 0 && minutes <= 1440 * (from ? daysBetween(from, date) + 1 : 1))) errors.push(`Line ${i + 2}: too many or too few minutes`);
    else if (from) past.push({ from, to: date, app, minutes });
    else {
      const key = `${date}|${app.toLowerCase()}`;
      const row = totals.get(key) || { date, app, minutes: 0 };
      row.minutes = Math.min(1440, row.minutes + minutes);
      totals.set(key, row);
    }
  });
  return { rows: [...totals.values()], totals: past, errors };
}

/* Which subscription does an app belong to? A choice you made wins; otherwise the names must match. */
export function matchApp(app, subscriptions, appMap = {}) {
  const key = app.toLowerCase();
  if (appMap[key] === "ignore") return "ignore";
  if (appMap[key] !== undefined && subscriptions.some((s) => String(s.id) === String(appMap[key]))) return String(appMap[key]);
  const clean = (t) => String(t).toLowerCase()
    .replace(/\b(premium|plus|pro|plan|membership|subscription|individual|family|student)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
  const wanted = clean(app);
  if (!wanted) return "";
  const found = subscriptions.filter((s) => clean(s.name) === wanted);
  return found.length === 1 ? String(found[0].id) : "";
}

export function addEntry(records, subscriptionId, date, minutes, source) {
  const log = records.log || {};
  return { ...records, log: { ...log, [subscriptionId]: { ...log[subscriptionId], [date]: { m: minutes, s: source } } } };
}

/* Saves an import. "matches" maps a lower-case app name to a subscription id, "ignore" or "". */
export function applyImport(records, parsed, matches) {
  const appMap = { ...records.appMap };
  const days = new Map();
  const past = new Map();
  const target = (app) => {
    const key = app.toLowerCase();
    const id = matches[key];
    if (id) appMap[key] = id;
    return id && id !== "ignore" ? id : null;
  };
  // Two apps can belong to one subscription, so their minutes are added.
  parsed.rows.forEach((r) => {
    const id = target(r.app);
    if (!id) return;
    const key = `${id}|${r.date}`;
    days.set(key, { id, date: r.date, m: Math.min(1440, (days.get(key)?.m || 0) + r.minutes) });
  });
  (parsed.totals || []).forEach((r) => {
    const id = target(r.app);
    if (!id) return;
    const old = past.get(id);
    past.set(id, old
      ? { from: r.from < old.from ? r.from : old.from, to: r.to > old.to ? r.to : old.to, m: old.m + r.minutes }
      : { from: r.from, to: r.to, m: r.minutes });
  });
  let next = { ...records, appMap, totals: { ...records.totals, ...Object.fromEntries(past) } };
  days.forEach((d) => { next = addEntry(next, d.id, d.date, d.m, "csv"); });
  return { records: next, days: days.size, totals: past.size };
}

export function removeEntry(records, subscriptionId, date) {
  const days = { ...((records.log || {})[subscriptionId]) };
  delete days[date];
  return { ...records, log: { ...records.log, [subscriptionId]: days } };
}
