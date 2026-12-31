import React, { useState } from "react";
import { UNITS, analyzeSubscription, lastPaymentFor, summarize, formatDay, formatHours, formatMoney } from "./screenTimeAnalysis";

/*
 * PAYPLAN - "Screen Time & Value Check" (shown on the Usage Tracker page)
 *
 * For each subscription you enter its screen time (from Screen Time on
 * iPhone or Digital Wellbeing on Android). PayPlan measures your use since
 * the last payment date and says whether the money is justified.
 *
 * Entries are saved inside the Usage Tracker's own record
 * ("decivio-weekly-usage") under keys like "screen:<subscription id>", so
 * they sync to your account exactly like the weekly usage does.
 */

const STATUS_STYLE = {
  justified: { color: "#4ade80", icon: "✓" },
  borderline: { color: "#fbbf24", icon: "!" },
  notJustified: { color: "#f87171", icon: "✕" },
  background: { color: "#a5b4fc", icon: "◌" },
  noData: { color: "#94a3b8", icon: "…" },
  noDate: { color: "#94a3b8", icon: "…" }
};

const INPUT = {
  padding: "11px",
  background: "#141414",
  color: "white",
  border: "1px solid #333333",
  borderRadius: "8px",
  fontSize: "13px",
  width: "100%"
};

const LABEL = {
  display: "flex",
  flexDirection: "column",
  gap: "7px",
  color: "#cbd5e1",
  fontSize: "12px"
};

function Tile({ title, value, note, icon }) {
  return (
    <div className="stat-card">
      <div className="stat-top"><span>{title}</span><div className="stat-icon">{icon}</div></div>
      <h2>{value}</h2>
      <p>{note}</p>
    </div>
  );
}

function Mini({ label, value, color }) {
  return (
    <div style={{ flex: "1", minWidth: "120px" }}>
      <p className="muted" style={{ fontSize: "11px" }}>{label}</p>
      <h3 style={{ marginTop: "4px", color: color || "white" }}>{value}</h3>
    </div>
  );
}

// Green up to the "good" limit, amber up to "fair", red after; the marker shows your cost per hour.
function ValueBar({ costPerHour, rule }) {
  const max = rule.fair * 1.5;
  const position = Number.isFinite(costPerHour) ? Math.min(costPerHour / max, 1) * 100 : 100;
  const goodEnd = (rule.good / max) * 100;
  const fairEnd = (rule.fair / max) * 100;
  return (
    <div style={{ marginTop: "14px" }}>
      <div style={{ position: "relative", height: "10px", borderRadius: "20px", overflow: "hidden", display: "flex" }}>
        <div style={{ width: `${goodEnd}%`, background: "#14532d" }} />
        <div style={{ width: `${fairEnd - goodEnd}%`, background: "#713f12" }} />
        <div style={{ flex: 1, background: "#7f1d1d" }} />
      </div>
      <div style={{ position: "relative", height: "14px" }}>
        <div style={{ position: "absolute", left: `calc(${position}% - 6px)`, top: "-12px", width: "12px", height: "12px", borderRadius: "50%", background: "white", border: "2px solid #000" }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#94a3b8" }}>
        <span>₹0/h</span>
        <span>worth it ≤ {formatMoney(rule.good)}/h</span>
        <span>too costly &gt; {formatMoney(rule.fair)}/h</span>
      </div>
    </div>
  );
}

export default function ScreenTimeValue({ subscriptions, records, setRecords }) {
  // Read today's date once when the page opens
  const [today] = useState(() => new Date());

  const items = subscriptions.map((subscription) => {
    const key = `screen:${subscription.id}`;
    const entry = records[key] && typeof records[key] === "object" ? records[key] : {};
    return { subscription, key, entry, analysis: analyzeSubscription(subscription, entry, today) };
  });
  const summary = summarize(items.map((i) => i.analysis));

  function update(key, patch) {
    setRecords((current) => {
      const previous = current[key] && typeof current[key] === "object" ? current[key] : {};
      return { ...current, [key]: { unit: "perDay", ...previous, ...patch, updatedAt: new Date().toISOString() } };
    });
  }

  return (
    <>
      <section className="content-card">
        <div className="section-title">
          <div>
            <h2>Screen Time &amp; Value Check</h2>
            <p>Enter how much you use each app. PayPlan measures your use since the last payment and tells you if the money is justified.</p>
          </div>
        </div>
        <details style={{ marginTop: "6px" }}>
          <summary style={{ cursor: "pointer", color: "#a5b4fc", fontSize: "13px" }}>Where do I find my screen time?</summary>
          <div className="muted" style={{ marginTop: "10px", lineHeight: 1.7 }}>
            <p><strong>iPhone / iPad:</strong> Settings → Screen Time → See All App &amp; Website Activity → choose Week → tap the app. Use its <em>daily average</em>.</p>
            <p><strong>Android:</strong> Settings → Digital Wellbeing &amp; parental controls → Dashboard → tap the app. Use its daily or weekly time.</p>
            <p><strong>Mac:</strong> System Settings → Screen Time → App &amp; Website Activity.</p>
            <p>Websites can't read your screen time, so PayPlan asks you to type it in. Use the same device you watch or work on most.</p>
          </div>
        </details>
      </section>

      <div className="stats-grid">
        <Tile title="Money Justified" value={summary.justified} note="Good value for what you use" icon="✓" />
        <Tile title="Borderline" value={summary.borderline} note="Use more or find a cheaper plan" icon="!" />
        <Tile title="Not Justified" value={summary.notJustified} note="Costs more than the use you get" icon="✕" />
        <Tile
          title="Possible Saving"
          value={formatMoney(summary.monthlySaving)}
          note={`per month (${formatMoney(summary.yearlySaving)} a year) if you cancel the not-justified ones`}
          icon="₹"
        />
      </div>

      <section className="content-card">
        <div className="section-title">
          <div>
            <h2>Your Apps Since Their Last Payment</h2>
            <p>{summary.waiting ? `${summary.waiting} subscription(s) still need screen time or a payment date.` : "Every subscription has been checked."}</p>
          </div>
        </div>

        {items.length ? items.map(({ subscription, key, entry, analysis }) => {
          const style = STATUS_STYLE[analysis.status] || STATUS_STYLE.noData;
          const payment = lastPaymentFor(subscription, entry, today);
          const measured = ["justified", "borderline", "notJustified"].includes(analysis.status) && analysis.hours !== undefined;
          const idBase = `screen-${String(subscription.id).replace(/[^A-Za-z0-9_-]/g, "")}`;

          return (
            <div key={subscription.id} style={{ padding: "18px", marginBottom: "14px", background: "#0a0a0a", border: "1px solid #333333", borderRadius: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "15px" }}>
                <div>
                  <h3 style={{ marginBottom: "5px" }}>{subscription.name}</h3>
                  <p className="muted">{subscription.category} · {formatMoney(subscription.price)} / {subscription.billing === "Yearly" ? "year" : "month"}</p>
                </div>
                <span style={{ padding: "7px 11px", borderRadius: "20px", background: `${style.color}20`, color: style.color, fontSize: "11px", fontWeight: "700" }}>
                  {style.icon} {analysis.headline}
                </span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "12px", alignItems: "end" }}>
                <label style={LABEL} htmlFor={`${idBase}-amount`}>
                  Screen time
                  <input
                    id={`${idBase}-amount`}
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    placeholder="e.g. 45"
                    disabled={Boolean(entry.background)}
                    value={entry.amount ?? ""}
                    onChange={(e) => update(key, { amount: e.target.value })}
                    style={INPUT}
                  />
                </label>
                <label style={LABEL} htmlFor={`${idBase}-unit`}>
                  Measured as
                  <select
                    id={`${idBase}-unit`}
                    disabled={Boolean(entry.background)}
                    value={entry.unit || "perDay"}
                    onChange={(e) => update(key, { unit: e.target.value })}
                    style={INPUT}
                  >
                    {Object.entries(UNITS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label style={LABEL} htmlFor={`${idBase}-paid`}>
                  Last payment date
                  <input
                    id={`${idBase}-paid`}
                    type="date"
                    value={payment.date || ""}
                    onChange={(e) => update(key, { periodStart: e.target.value })}
                    style={INPUT}
                  />
                </label>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginTop: "10px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#cbd5e1", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={Boolean(entry.background)}
                    onChange={(e) => update(key, { background: e.target.checked })}
                  />
                  Works in the background (cloud storage, VPN, phone plan)
                </label>
                <span className="muted" style={{ fontSize: "11px" }}>
                  {payment.date ? `Last payment ${payment.source}` : "No payment date yet"}
                  {entry.periodStart && (
                    <button
                      type="button"
                      onClick={() => update(key, { periodStart: "" })}
                      style={{ marginLeft: "8px", background: "transparent", border: "none", color: "#a5b4fc", cursor: "pointer", fontSize: "11px" }}
                    >
                      Reset
                    </button>
                  )}
                </span>
              </div>

              {measured && (
                <>
                  <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginTop: "16px" }}>
                    <Mini label={`Used since ${formatDay(analysis.lastPayment)}`} value={formatHours(analysis.hours)} />
                    <Mini label="At this rate, per month" value={formatHours(analysis.hoursPerMonth)} />
                    <Mini
                      label="Cost per hour of use"
                      value={Number.isFinite(analysis.costPerHour) ? `${formatMoney(analysis.costPerHour)}/h` : "Not used"}
                      color={style.color}
                    />
                  </div>
                  <ValueBar costPerHour={analysis.costPerHour} rule={analysis.rule} />
                </>
              )}

              <p style={{
                marginTop: "14px",
                padding: "12px 14px",
                borderRadius: "10px",
                background: `${style.color}12`,
                borderLeft: `3px solid ${style.color}`,
                color: "#e2e8f0",
                fontSize: "13px",
                lineHeight: 1.6
              }}>
                <strong style={{ color: style.color }}>Conclusion: </strong>{analysis.conclusion}
              </p>
            </div>
          );
        }) : <div className="empty-state">No subscriptions yet. Add one, or import from Gmail, to check its value.</div>}

        <p className="muted" style={{ marginTop: "8px", fontSize: "12px" }}>
          How the verdict works: cost per hour = what you pay per billing period ÷ the hours you use it in that period.
          Fair limits per hour: Entertainment ₹40 (borderline up to ₹100), Music ₹10 (up to ₹30), Productivity ₹100 (up to ₹250),
          Education ₹60 (up to ₹150), Shopping and Other ₹50 (up to ₹150).
        </p>
      </section>
    </>
  );
}
