/*
 * PAYPLAN - Screen time value check (the maths, no screen code here)
 *
 * For each subscription it works out, from the last payment date:
 *   - how many hours you have used the app since you paid
 *   - the cost per hour you are really paying
 *   - a verdict: justified / borderline / not justified
 *
 * Browsers cannot read your phone's or computer's screen time, so the
 * numbers come from what you type in (from Screen Time on iPhone or
 * Digital Wellbeing on Android).
 */

// The most a subscription should cost per hour of use to be worth it (in ₹).
//   good: at or below this  -> "Money is justified"
//   fair: at or below this  -> "Borderline"
//   above "fair"            -> "Not justified"
// Change these numbers if your idea of "worth it" is different.
export const VALUE_RULES = {
  Entertainment: { good: 40, fair: 100, why: "a cinema ticket costs about ₹100 an hour" },
  Music: { good: 10, fair: 30, why: "music is usually played for many hours" },
  Productivity: { good: 100, fair: 250, why: "work tools are worth more per hour when they save you time" },
  Education: { good: 60, fair: 150, why: "a tuition hour often costs ₹150 or more" },
  Shopping: { good: 50, fair: 150, why: "membership perks should pay back regularly" },
  Other: { good: 50, fair: 150, why: "a general guide for other services" }
};

export const UNITS = {
  perDay: "minutes per day (average)",
  perWeek: "hours per week",
  total: "hours in total since last payment"
};

const CYCLE_DAYS = { Monthly: 30.44, Yearly: 365.25 };
const DAY_MS = 86400000;

function toDay(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toISO(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addMonths(date, months) {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d;
}

export function formatDay(iso) {
  const d = toDay(iso);
  return d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
}

export function formatMoney(value) {
  return "₹" + Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

export function formatHours(hours) {
  if (!Number.isFinite(hours) || hours <= 0) return "0 min";
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/*
 * When was the last payment?
 *   1. the date you typed            -> "set by you"
 *   2. the payment found in Gmail    -> "from Gmail"
 *   3. one billing cycle before the renewal date -> "estimated from renewal date"
 */
export function lastPaymentFor(subscription, entry = {}, today = new Date()) {
  const now = startOfDay(today);
  if (toDay(entry.periodStart)) return { date: entry.periodStart, source: "set by you" };
  if (toDay(subscription.lastPaymentDate)) return { date: subscription.lastPaymentDate, source: "from Gmail" };

  const renewal = toDay(subscription.renewalDate);
  if (renewal) {
    const months = subscription.billing === "Yearly" ? 12 : 1;
    let paid = renewal;
    if (paid > now) paid = addMonths(renewal, -months);
    let guard = 0;
    while (paid > now && guard < 24) {
      paid = addMonths(paid, -months);
      guard += 1;
    }
    return { date: toISO(paid), source: "estimated from renewal date" };
  }
  return { date: null, source: null };
}

function hoursUsed(entry, daysSince) {
  const amount = Number(entry.amount);
  if (!Number.isFinite(amount) || amount < 0 || entry.amount === "" || entry.amount == null) return null;
  if (entry.unit === "perWeek") return (amount * daysSince) / 7;
  if (entry.unit === "total") return amount;
  return (amount * daysSince) / 60; // minutes per day
}

/*
 * The verdict for one subscription.
 * status: "background" | "noDate" | "noData" | "justified" | "borderline" | "notJustified"
 */
export function analyzeSubscription(subscription, entry = {}, today = new Date()) {
  const name = subscription.name || "This subscription";
  const price = Number(subscription.price) || 0;
  const billing = subscription.billing === "Yearly" ? "Yearly" : "Monthly";
  const cycleDays = CYCLE_DAYS[billing];
  const rule = VALUE_RULES[subscription.category] || VALUE_RULES.Other;
  const monthlyCost = billing === "Yearly" ? price / 12 : price;
  const renewalText = subscription.renewalDate ? `before it renews on ${formatDay(subscription.renewalDate)}` : "before it renews";
  const base = { name, price, billing, monthlyCost, rule };

  if (entry.background) {
    return {
      ...base,
      status: "background",
      headline: "Can't be judged by screen time",
      conclusion: `${name} works in the background (like cloud storage, a VPN or a phone plan), so screen time doesn't show its value. Check whether you still need what it gives you.`
    };
  }

  const payment = lastPaymentFor(subscription, entry, today);
  if (!payment.date) {
    return {
      ...base,
      status: "noDate",
      headline: "Add the last payment date",
      conclusion: `Enter when you last paid for ${name} so PayPlan can measure your use since then.`
    };
  }

  const now = startOfDay(today);
  const paidOn = toDay(payment.date);
  const daysSince = Math.max(1, Math.round((now - paidOn) / DAY_MS));
  const hours = hoursUsed(entry, daysSince);
  const info = { ...base, lastPayment: payment.date, lastPaymentSource: payment.source, daysSince };

  if (hours === null) {
    return {
      ...info,
      status: "noData",
      headline: "Add screen time",
      conclusion: `Enter how much you use ${name} to see whether the ${formatMoney(price)} you paid on ${formatDay(payment.date)} is worth it.`
    };
  }

  const hoursPerCycle = (hours * cycleDays) / daysSince;
  const hoursPerMonth = (hours * 30.44) / daysSince;
  const costPerHour = hoursPerCycle > 0 ? price / hoursPerCycle : Infinity;
  const early = daysSince < 3;
  const tooEarly = early ? ` It's only been ${daysSince} day${daysSince === 1 ? "" : "s"} since you paid, so check again in a few days.` : "";
  const since = `since your last payment on ${formatDay(payment.date)} (${daysSince} day${daysSince === 1 ? "" : "s"})`;
  const result = { ...info, hours, hoursPerCycle, hoursPerMonth, costPerHour, early };

  if (hours === 0) {
    return {
      ...result,
      status: "notJustified",
      headline: "Not justified",
      conclusion: `You haven't used ${name} ${since}, but paid ${formatMoney(price)}. Consider cancelling ${renewalText} to save ${formatMoney(price)} per ${billing === "Yearly" ? "year" : "month"}.`
    };
  }

  const usage = `You've used ${name} for about ${formatHours(hours)} ${since}, about ${formatHours(hoursPerMonth)} a month.`;
  const perHour = `That is ${formatMoney(costPerHour)} per hour of use`;

  if (costPerHour <= rule.good) {
    return {
      ...result,
      status: "justified",
      headline: "Money is justified",
      conclusion: `${usage} ${perHour}, within the ${formatMoney(rule.good)}/hour that ${subscription.category || "this kind of"} subscriptions should cost (${rule.why}). Keep it.${tooEarly}`
    };
  }
  if (costPerHour <= rule.fair) {
    return {
      ...result,
      status: "borderline",
      headline: "Borderline",
      conclusion: `${usage} ${perHour}: more than ${formatMoney(rule.good)}/hour but under ${formatMoney(rule.fair)}/hour. Use it more, or look for a cheaper plan ${renewalText}.${tooEarly}`
    };
  }
  return {
    ...result,
    status: "notJustified",
    headline: "Not justified",
    conclusion: `${usage} ${perHour}, above the ${formatMoney(rule.fair)}/hour limit for ${subscription.category || "this kind of"} subscriptions. You're paying more than the use you get: consider cancelling ${renewalText} to save ${formatMoney(price)}.${tooEarly}`
  };
}

// Totals for the summary cards
export function summarize(analyses) {
  const count = (s) => analyses.filter((a) => a.status === s).length;
  const notJustified = analyses.filter((a) => a.status === "notJustified");
  const monthlySaving = notJustified.reduce((sum, a) => sum + a.monthlyCost, 0);
  return {
    justified: count("justified"),
    borderline: count("borderline"),
    notJustified: notJustified.length,
    waiting: count("noData") + count("noDate"),
    background: count("background"),
    monthlySaving,
    yearlySaving: monthlySaving * 12
  };
}
