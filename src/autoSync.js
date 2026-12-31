/*
 * PAYPLAN - usage sent automatically by the browser extension (no screen code)
 * Only apps that match a subscription are saved. Minutes you typed stay, and a
 * day's minutes never go down.
 */
import { addEntry, matchApp, parseUsageCsv, todayISO } from "./usageLog.js";

export function mergeSync(records, csv, subscriptions, today = todayISO()) {
  if (records.autoSync === false) return records;
  const days = new Map();
  parseUsageCsv(csv, today).rows.forEach((r) => {
    const id = matchApp(r.app, subscriptions, records.appMap);
    if (!id || id === "ignore") return;
    const key = `${id}|${r.date}`;
    days.set(key, { id, date: r.date, m: Math.min(1440, (days.get(key)?.m || 0) + r.minutes) });
  });
  let next = records;
  days.forEach(({ id, date, m }) => {
    const old = next.log?.[id]?.[date];
    if (old && (old.s === "manual" || old.m >= m)) return;
    next = addEntry(next, id, date, m, "csv");
  });
  return next;
}
