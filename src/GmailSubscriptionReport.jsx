import React, { useEffect, useState } from "react";
import { toAppSubscription } from "./DetectedSubscriptionsPanel";
import { analyzeSubscription, formatDay, formatMoney } from "./screenTimeAnalysis";

/*
 * PAYPLAN - "Your subscription report" (on the Gmail Import page, after a scan)
 *
 * Answers two questions from one Gmail scan:
 *   1. What am I paying for right now?  current subscriptions (cancelled and
 *      lapsed ones left out), what they cost per month, and the next charge
 *   2. Am I using them enough?  for each one, type your screen time (from
 *      Screen Time on iPhone or Digital Wellbeing on Android) and PayPlan says
 *      whether the money is justified. Gmail shows what you pay, not how long
 *      you use an app, so the hours come from you.
 *
 * Screen time is saved exactly where the Usage Tracker's "Screen Time & Value
 * Check" keeps it ("decivio-weekly-usage", key "screen:<subscription id>"),
 * so both pages show the same numbers.
 */

const USAGE_KEY = "decivio-weekly-usage";
const DAY_MS = 86400000;

const UNIT_LABEL = {
  perDay: "minutes a day",
  perWeek: "hours a week",
  total: "hours since you last paid"
};

const VERDICT_COLOR = {
  justified: "#4ade80",
  borderline: "#fbbf24",
  notJustified: "#f87171",
  background: "#a5b4fc",
  noData: "#94a3b8",
  noDate: "#94a3b8"
};

const STATUS_COLOR = {
  Active: "#4ade80",
  Trial: "#38bdf8",
  "Payment failed": "#f97316",
  Unknown: "#94a3b8"
};

function todayStart() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function parseDay(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function daysUntil(iso) {
  const day = parseDay(iso);
  return day ? Math.round((day - todayStart()) / DAY_MS) : null;
}

function toISO(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

// The next charge: the date in the emails, or last payment + one billing cycle
export function nextChargeFor(item) {
  const stated = item.nextPaymentDate || item.renewalDate;
  if (stated) return { date: stated, estimated: false };
  const paid = parseDay(item.lastPaymentDate);
  // An unknown cycle is treated as monthly, like the price shown above it
  const months = { Weekly: 0, Monthly: 1, Quarterly: 3, Yearly: 12 }[item.billingCycle] ?? 1;
  if (!paid || months === undefined) return { date: null, estimated: false };
  const next = new Date(paid);
  let guard = 0;
  do {
    if (months === 0) next.setDate(next.getDate() + 7);
    else {
      const day = paid.getDate();
      next.setDate(1);
      next.setMonth(next.getMonth() + months);
      next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
    }
    guard += 1;
  } while (next < todayStart() && guard < 120);
  return { date: toISO(next), estimated: true };
}

function whenText(days) {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

function nameKey(name) {
  return String(name || "").trim().toLowerCase();
}

function readRecords() {
  try {
    return JSON.parse(localStorage.getItem(USAGE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

// Current = still being paid for. Left out:
//   - cancelled ones
//   - a failed payment over a month ago with nothing paid since
//   - payment emails that stopped (the next date had to be guessed past missing payments)
//   - a charge date more than a week ago with no newer payment
export function splitCurrent(items) {
  const current = [];
  const ended = [];
  items.forEach((item) => {
    const next = item.nextPaymentDate || item.renewalDate;
    const overdue = next ? daysUntil(next) : null;
    const lastSeen = item.emailDate || item.lastPaymentDate;
    const guessedPastGaps = item.dateSources && item.dateSources.nextPaymentDate === "estimated";
    if (item.status === "Cancelled") ended.push({ item, why: "Cancelled" });
    else if (item.status === "Payment failed" && lastSeen && daysUntil(lastSeen) < -30) {
      ended.push({ item, why: `Payment failed on ${formatDay(lastSeen)}, nothing paid since` });
    } else if (guessedPastGaps && item.lastPaymentDate) {
      ended.push({ item, why: `No payment email since ${formatDay(item.lastPaymentDate)}` });
    } else if (overdue !== null && overdue < -7) ended.push({ item, why: `No payment since ${formatDay(next)}` });
    else current.push(item);
  });
  return { current, ended };
}

function monthlyRupees(item) {
  const app = toAppSubscription(item);
  return app.billing === "Yearly" ? app.price / 12 : app.price;
}

function priceText(item) {
  const app = toAppSubscription(item);
  if (!app.price) return "Price not found";
  // Show the price as the emails state it, plus the monthly figure
  if (item.billingCycle === "Quarterly") return `${formatMoney(app.price * 3)} every 3 months (${formatMoney(app.price)} a month)`;
  if (item.billingCycle === "Weekly") return `${formatMoney((app.price * 12) / 52)} a week (${formatMoney(app.price)} a month)`;
  return app.billing === "Yearly"
    ? `${formatMoney(app.price)} / year (${formatMoney(app.price / 12)} a month)`
    : `${formatMoney(app.price)} / month`;
}

function Fact({ label, value }) {
  return (
    <div style={{ minWidth: 0 }}>
      <p className="muted" style={{ fontSize: "12px" }}>{label}</p>
      <p style={{ marginTop: "3px", fontSize: "14px", color: "#f1f2ff" }}>{value}</p>
    </div>
  );
}

export default function GmailSubscriptionReport({ detected, appSubscriptions = [], onMessage = () => {} }) {
  const [records, setRecords] = useState(readRecords);

  useEffect(() => {
    try {
      localStorage.setItem(USAGE_KEY, JSON.stringify(records));
    } catch {
      // keep going: the verdict still shows, it just isn't remembered
    }
  }, [records]);

  const { current, ended } = splitCurrent(detected || []);
  const byName = new Map(appSubscriptions.map((s) => [nameKey(s.name), s]));

  const rows = current.map((item) => {
    const app = byName.get(nameKey(item.service)) || null;
    const entry = app ? records[`screen:${app.id}`] || {} : {};
    const analysis = app ? analyzeSubscription(app, entry) : null;
    return { item, app, entry, analysis, monthly: monthlyRupees(item) };
  });

  const monthlyTotal = rows.reduce((sum, r) => sum + r.monthly, 0);
  const trialMonthly = rows.filter((r) => r.item.status === "Trial").reduce((sum, r) => sum + r.monthly, 0);
  const upcoming = rows
    .map((r) => {
      const charge = nextChargeFor(r.item);
      return { ...r, next: charge.date, estimated: charge.estimated };
    })
    .filter((r) => r.next && daysUntil(r.next) >= 0)
    .sort((a, b) => a.next.localeCompare(b.next));
  const nextCharge = upcoming[0];
  const judged = rows.filter((r) => r.analysis && ["justified", "borderline", "notJustified"].includes(r.analysis.status));
  const notWorth = judged.filter((r) => r.analysis.status === "notJustified");
  const saving = notWorth.reduce((sum, r) => sum + r.analysis.monthlyCost, 0);
  const notAdded = rows.filter((r) => !r.app);

  function addToPayPlan(items) {
    const names = new Set(appSubscriptions.map((s) => nameKey(s.name)));
    const fresh = items.filter((item) => !names.has(nameKey(item.service)));
    if (!fresh.length) return;
    window.dispatchEvent(
      new CustomEvent("decivio-import-subscriptions", { detail: fresh.map((item, i) => toAppSubscription(item, i)) })
    );
    onMessage(`${fresh.length} subscription${fresh.length === 1 ? "" : "s"} added. Now enter your screen time below to see if each is worth the money.`);
  }

  function setUsage(app, value) {
    const key = `screen:${app.id}`;
    setRecords((all) => {
      const entry = all[key] || {};
      return { ...all, [key]: { ...entry, unit: entry.unit || "perDay", amount: value } };
    });
  }

  if (!detected || detected.length === 0) return null;

  return (
    <section className="content-card" style={{ marginTop: "18px" }}>
      <div className="section-title">
        <div>
          <h2>Your subscription report</h2>
          <p>
            From your last Gmail scan: what you pay for right now, and whether you use it enough. Gmail shows what you pay, not how long you use an app, so
            add your screen time (Screen Time on iPhone, Digital Wellbeing on Android) to get a verdict.
          </p>
        </div>
      </div>

      <div className="stats-grid" style={{ marginTop: "16px" }}>
        <div className="stat-card">
          <div className="stat-top"><span>Current subscriptions</span><div className="stat-icon">▣</div></div>
          <h2>{rows.length}</h2>
          <p>{ended.length ? `${ended.length} cancelled or ended not counted` : "Found in your Gmail"}</p>
        </div>
        <div className="stat-card">
          <div className="stat-top"><span>Monthly cost</span><div className="stat-icon">₹</div></div>
          <h2>{formatMoney(monthlyTotal)}</h2>
          <p>{trialMonthly ? `Includes ${formatMoney(trialMonthly)} after free trials end` : "All current subscriptions"}</p>
        </div>
        <div className="stat-card">
          <div className="stat-top"><span>Next charge</span><div className="stat-icon">◷</div></div>
          <h2 style={{ fontSize: "20px" }}>{nextCharge ? nextCharge.item.service : "None found"}</h2>
          <p>
            {nextCharge
              ? `${nextCharge.estimated ? "About " : ""}${formatDay(nextCharge.next)} · ${whenText(daysUntil(nextCharge.next))}${nextCharge.item.amount ? ` · ${formatMoney(toAppSubscription(nextCharge.item).price)}` : ""}`
              : "No upcoming date in the emails"}
          </p>
        </div>
        <div className="stat-card">
          <div className="stat-top"><span>Worth the money?</span><div className="stat-icon">✓</div></div>
          <h2>{judged.length ? `${judged.length - notWorth.length} of ${judged.length}` : "—"}</h2>
          <p>{judged.length ? (saving ? `Save ${formatMoney(saving)}/month by cancelling the rest` : "Every checked one is worth it") : "Add screen time below to check"}</p>
        </div>
      </div>

      {notAdded.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "center", justifyContent: "space-between", margin: "4px 0 10px" }}>
          <p className="muted" style={{ fontSize: "13px" }}>
            {notAdded.length} of these {notAdded.length === 1 ? "isn't" : "aren't"} in My Subscriptions yet. Add {notAdded.length === 1 ? "it" : "them"} to track usage.
          </p>
          <button type="button" className="primary-btn" onClick={() => addToPayPlan(notAdded.map((r) => r.item))}>
            Add {notAdded.length === 1 ? "it" : `all ${notAdded.length}`} to PayPlan
          </button>
        </div>
      )}

      <div style={{ display: "grid", gap: "12px", marginTop: "8px" }}>
        {rows.map(({ item, app, entry, analysis }) => {
          const charge = nextChargeFor(item);
          const next = charge.date;
          const left = daysUntil(next);
          const verdictColor = analysis ? VERDICT_COLOR[analysis.status] || "#94a3b8" : "#94a3b8";
          return (
            <article key={item.id || item.service} style={{ border: "1px solid #262626", borderRadius: "12px", padding: "16px", background: "#0d0d0d" }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", justifyContent: "space-between" }}>
                <h3 style={{ fontSize: "17px" }}>
                  {item.service}
                  {item.plan && item.plan !== item.service && <span style={{ fontSize: "13px", fontWeight: 500, color: "#94a3b8" }}> · {item.plan}</span>}
                </h3>
                <span style={{ fontSize: "12px", fontWeight: 700, color: STATUS_COLOR[item.status] || "#94a3b8", border: `1px solid ${STATUS_COLOR[item.status] || "#94a3b8"}`, borderRadius: "999px", padding: "3px 10px" }}>
                  {item.status || "Active"}
                </span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px 16px", marginTop: "12px" }}>
                <Fact label="Price" value={priceText(item)} />
                <Fact label={item.status === "Trial" ? "Trial ends / first charge" : "Next charge"} value={next ? `${charge.estimated ? "About " : ""}${formatDay(next)}${left !== null && left >= 0 ? ` (${whenText(left)})` : ""}${charge.estimated ? ", estimated" : ""}` : "Not in the emails"} />
                <Fact label="Last paid" value={item.lastPaymentDate ? formatDay(item.lastPaymentDate) : item.status === "Trial" ? "Free trial" : "Not in the emails"} />
                <Fact label="Payments found in Gmail" value={`${item.paymentCount || 0} payment${item.paymentCount === 1 ? "" : "s"} · ${item.emailCount || 1} email${item.emailCount === 1 ? "" : "s"}`} />
              </div>

              {item.priceChange && item.priceChange.date && (
                <p style={{ marginTop: "10px", fontSize: "13px", color: "#fbbf24" }}>
                  Price goes up to {formatMoney(item.priceChange.amount)}/{item.priceChange.cycle === "Yearly" ? "year" : "month"} on {formatDay(item.priceChange.date)}.
                </p>
              )}

              <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px solid #1f1f1f" }}>
                {!app ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", justifyContent: "space-between" }}>
                    <p className="muted" style={{ fontSize: "13px" }}>Usage: add it to PayPlan first, then enter your screen time.</p>
                    <button type="button" className="header-btn" onClick={() => addToPayPlan([item])}>Add to PayPlan</button>
                  </div>
                ) : entry.background ? (
                  <p style={{ fontSize: "13px", color: verdictColor }}>{analysis.headline}: {analysis.conclusion}</p>
                ) : (
                  <>
                    <label style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", fontSize: "13px", color: "#cbd5e1" }}>
                      <span>Screen time, {UNIT_LABEL[entry.unit || "perDay"]}:</span>
                      <input
                        type="number"
                        min="0"
                        inputMode="numeric"
                        aria-label={`${item.service} screen time, ${UNIT_LABEL[entry.unit || "perDay"]}`}
                        value={entry.amount ?? ""}
                        placeholder="e.g. 30"
                        onChange={(e) => setUsage(app, e.target.value)}
                        style={{ width: "110px", padding: "10px", background: "#141414", color: "white", border: "1px solid #333333", borderRadius: "8px", fontSize: "16px" }}
                      />
                    </label>
                    <p style={{ marginTop: "10px", fontSize: "13px", lineHeight: 1.55 }}>
                      <strong style={{ color: verdictColor }}>{analysis.headline}.</strong>{" "}
                      <span style={{ color: "#cbd5e1" }}>{analysis.conclusion}</span>
                    </p>
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {ended.length > 0 && (
        <p className="muted" style={{ marginTop: "14px", fontSize: "13px" }}>
          Not counted: {ended.map(({ item, why }) => `${item.service} (${why})`).join(", ")}.
        </p>
      )}
    </section>
  );
}
