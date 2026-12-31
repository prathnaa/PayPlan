/*
 * PAYPLAN - the decision rules (no screen code here)
 *
 * Fixed rules, checked in this order. The first one that fits wins:
 *   1. Not enough data   (fewer than 14 days recorded and no past total)
 *   2. Needed, or works in the background  -> Consider (never told to cancel)
 *   3. Not used at all                     -> Not Recommended
 *   4. Costly per hour AND a similar service is used more -> Not Recommended
 *   5. Cost per hour -> Highly Recommended / Consider / Low Value
 * The rupee limits per category are VALUE_RULES in screenTimeAnalysis.js.
 */
import { VALUE_RULES, formatDay, formatHours, formatMoney } from "./screenTimeAnalysis.js";
import { analyzeUsage, daysBetween, todayISO } from "./usageLog.js";

export const MIN_DAYS = 14;
const MAX_AGE_DAYS = 30; // a past total older than this is not used
const BACKGROUND = /\b(icloud|google one|drive|dropbox|onedrive|cloud|storage|vpn|antivirus|jio|airtel|vodafone|broadband|wifi|fiber|recharge|insurance)\b/i;
const ORDER = ["Not Recommended", "Low Value", "Consider", "Highly Recommended", "Not enough data"];

/* How much is it used? Daily entries first, then a past total from the phone. */
export function usageEvidence(subscription, records = {}, payments = [], today = todayISO()) {
  const a = analyzeUsage(subscription, records, payments, today);
  if (a.daysWithData >= MIN_DAYS) {
    return { perDay: (a.hours * 60) / a.daysWithData, from: `${a.daysWithData} days recorded this billing period` };
  }
  const total = records.totals && records.totals[subscription.id];
  if (total) {
    const span = daysBetween(total.from, total.to) + 1;
    if (span >= MIN_DAYS && daysBetween(total.to, today) <= MAX_AGE_DAYS) {
      return { perDay: total.m / span, from: `your phone's total from ${formatDay(total.from)} to ${formatDay(total.to)}, averaged` };
    }
  }
  return null;
}

function needReason(subscription, records) {
  if (records.needed && records.needed[subscription.id]) return "you marked it as needed";
  if (subscription.category === "Music") return "music often plays with the screen off, so screen time misses it";
  if (BACKGROUND.test(subscription.name || "")) return "it works in the background, so screen time does not show its value";
  return null;
}

export function decideAll(subscriptions, records = {}, payments = [], today = todayISO()) {
  const items = subscriptions.map((s) => ({ s, e: usageEvidence(s, records, payments, today), days: analyzeUsage(s, records, payments, today).daysWithData }));

  const results = items.map(({ s, e, days }) => {
    const rule = VALUE_RULES[s.category] || VALUE_RULES.Other;
    const price = Number(s.price) || 0;
    const period = s.billing === "Yearly" ? 365 : 30;
    const make = (verdict, reason) => ({ subscription: s, verdict, reason });

    if (!e) return make("Not enough data", `${days} of ${MIN_DAYS} days recorded, and no past total from your phone.`);

    const hours = (e.perDay * period) / 60;
    const costPerHour = hours > 0 ? price / hours : null;
    const facts = costPerHour === null
      ? `No use at all in ${e.from}.`
      : `About ${formatHours(hours)} per ${s.billing === "Yearly" ? "year" : "month"}, ${formatMoney(costPerHour)} per hour (based on ${e.from}).`;

    const need = needReason(s, records);
    if (need) return make("Consider", `${facts} Not judged for cancelling because ${need}. Check that you still need it.`);
    if (costPerHour === null) return make("Not Recommended", `${facts} Check it before the next renewal.`);
    if (costPerHour <= rule.good) return make("Highly Recommended", `${facts} Within the ${formatMoney(rule.good)} per hour limit.`);
    if (costPerHour <= rule.fair) return make("Consider", `${facts} Between ${formatMoney(rule.good)} and ${formatMoney(rule.fair)} per hour.`);

    const better = s.category !== "Other" && items.find((o) => o.s !== s && o.s.category === s.category && o.e && o.e.perDay > e.perDay);
    if (better) return make("Not Recommended", `${facts} Above ${formatMoney(rule.fair)} per hour, and you use ${better.s.name} (also ${s.category}) more.`);
    return make("Low Value", `${facts} Above the ${formatMoney(rule.fair)} per hour limit.`);
  });

  return results.sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict));
}
