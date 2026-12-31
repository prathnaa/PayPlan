import React, { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { formatHours } from "./screenTimeAnalysis.js";
import { mergeSync } from "./autoSync.js";
import { analyzeUsage, todayISO } from "./usageLog.js";
import { decideAll } from "./verdicts.js";

const USAGE_KEY = "decivio-weekly-usage";
export const USAGE_EVENT = "payplan-usage-updated";

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
}

/* Calls "reload" with the saved usage whenever the extension adds to it. */
export function useUsageUpdates(reload) {
  useEffect(() => {
    const changed = () => reload(read(USAGE_KEY, {}));
    window.addEventListener(USAGE_EVENT, changed);
    return () => window.removeEventListener(USAGE_EVENT, changed);
  }, [reload]);
}

/* Runs on every page while you are logged in: saves what the extension sends. */
export default function UsageSync({ subscriptions }) {
  useEffect(() => {
    const receive = (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.source !== "payplan-extension" || typeof event.data.csv !== "string") return;
      const records = read(USAGE_KEY, {});
      const next = mergeSync(records, event.data.csv, subscriptions);
      if (next === records) return;
      localStorage.setItem(USAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(USAGE_EVENT));
    };
    window.addEventListener("message", receive);
    window.postMessage({ source: "payplan-page" }, window.location.origin); // "send it now"
    return () => window.removeEventListener("message", receive);
  }, [subscriptions]);
  return null;
}

const COLOURS = { "Highly Recommended": "#22c55e", Consider: "#f59e0b", "Low Value": "#fb923c", "Not Recommended": "#ef4444", "Not enough data": "#94a3b8" };

/* Dashboard card: time used and the verdict for each subscription. */
export function UsageSummary({ subscriptions }) {
  const [records, setRecords] = useState(() => read(USAGE_KEY, {}));
  useUsageUpdates(setRecords);
  const today = todayISO();
  const payments = read("decivio-payment-records", []);
  if (!subscriptions.length) return null;
  return (
    <section className="content-card">
      <div className="section-title">
        <div><h2>Usage and Verdicts</h2><p>Time used in the current billing period</p></div>
        <NavLink to="/usage-analytics" className="text-link">View details →</NavLink>
      </div>
      {decideAll(subscriptions, records, payments, today).map(({ subscription: s, verdict }) => {
        const a = analyzeUsage(s, records, payments, today);
        const now = records.log?.[s.id]?.[today]?.m;
        return (
          <div key={s.id} style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", padding: "14px 0", borderBottom: "1px solid #262626" }}>
            <div>
              <strong>{s.name}</strong>
              <p className="muted" style={{ fontSize: "12px", marginTop: "4px" }}>
                {a.daysWithData ? `${formatHours(a.hours)} used${now === undefined ? "" : `, ${formatHours(now / 60)} today`}` : "No usage recorded yet"}
              </p>
            </div>
            <strong style={{ color: COLOURS[verdict] }}>{verdict}</strong>
          </div>
        );
      })}
    </section>
  );
}
