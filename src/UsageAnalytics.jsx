import React, { useEffect, useState } from "react";
import { formatDay, formatHours, formatMoney } from "./screenTimeAnalysis.js";
import { addDays, addEntry, analyzeUsage, applyImport, matchApp, parseUsageCsv, removeEntry, todayISO } from "./usageLog.js";
import { decideAll } from "./verdicts.js";
import { useUsageUpdates } from "./UsageSync";

/*
 * PAYPLAN - "Usage Analytics" page: actual usage per subscription.
 * Numbers come only from what you type or import. Nothing is estimated.
 */

const USAGE_KEY = "decivio-weekly-usage";
const PAYMENT_KEY = "decivio-payment-records";
const BUDGET_KEY = "decivio-monthly-budget";
const PHONE_KEY = "payplan-phone-usage"; // left by the website when the Android app opens it
const COLOURS = { "Highly Recommended": "#22c55e", Consider: "#f59e0b", "Low Value": "#fb923c", "Not Recommended": "#ef4444", "Not enough data": "#94a3b8" };

const INPUT = { padding: "11px", background: "#141414", color: "white", border: "1px solid #333333", borderRadius: "8px", fontSize: "13px", width: "100%" };
const LABEL = { display: "flex", flexDirection: "column", gap: "7px", color: "#cbd5e1", fontSize: "12px", flex: 1, minWidth: "160px" };
const ROW = { display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "flex-end", marginTop: "12px" };
const BOX = { padding: "18px", marginBottom: "14px", background: "#0a0a0a", border: "1px solid #333333", borderRadius: "12px" };
const BUTTON = { padding: "11px 16px", background: "#6366f1", color: "white", border: "none", borderRadius: "8px", cursor: "pointer", fontSize: "13px", fontWeight: 700 };

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
}

function Tile({ title, value, note, icon }) {
  return (
    <div className="stat-card">
      <div className="stat-top"><span>{title}</span><div className="stat-icon">{icon}</div></div>
      <h2>{value}</h2>
      <p>{note}</p>
    </div>
  );
}

function Fact({ label, value }) {
  return (
    <div style={{ minWidth: "130px" }}>
      <p className="muted" style={{ fontSize: "11px" }}>{label}</p>
      <h3 style={{ marginTop: "4px", fontSize: "15px" }}>{value}</h3>
    </div>
  );
}

function DailyChart({ records, subscriptions, today }) {
  const days = Array.from({ length: 30 }, (_, i) => addDays(today, i - 29));
  const totals = days.map((d) => subscriptions.reduce((sum, s) => sum + (records.log?.[s.id]?.[d]?.m || 0), 0));
  const max = Math.max(...totals, 1);
  return (
    <div role="img" aria-label="Minutes used per day over the last 30 days">
      <div style={{ display: "flex", alignItems: "flex-end", gap: "3px", height: "140px" }}>
        {days.map((d, i) => (
          <div key={d} title={`${formatDay(d)}: ${formatHours(totals[i] / 60)}`} style={{ flex: 1, height: `${(totals[i] / max) * 100}%`, minHeight: "2px", background: totals[i] ? "#818cf8" : "#262626", borderRadius: "3px 3px 0 0" }} />
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#94a3b8", marginTop: "6px" }}>
        <span>{formatDay(days[0])}</span><span>Busiest day: {formatHours(Math.max(...totals) / 60)}</span><span>Today</span>
      </div>
    </div>
  );
}

export default function UsageAnalytics({ subscriptions }) {
  const [today] = useState(() => todayISO());
  const [records, setRecords] = useState(() => read(USAGE_KEY, {}));
  const [payments] = useState(() => read(PAYMENT_KEY, []));
  const [form, setForm] = useState({ id: "", date: today, minutes: "" });
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState("");
  useUsageUpdates(setRecords);

  useEffect(() => { localStorage.setItem(USAGE_KEY, JSON.stringify(records)); }, [records]);

  // Usage sent by the Android app: save what matches, ask about the rest.
  useEffect(() => {
    let text = null;
    try { text = sessionStorage.getItem(PHONE_KEY); } catch { return; }
    if (!text || !subscriptions.length) return;
    sessionStorage.removeItem(PHONE_KEY);
    const parsed = parseUsageCsv(text, today);
    const matches = {};
    [...parsed.rows, ...parsed.totals].forEach((r) => { matches[r.app.toLowerCase()] = matchApp(r.app, subscriptions, records.appMap); });
    const result = applyImport(records, parsed, matches);
    setRecords(result.records);
    if (Object.values(matches).includes("")) {
      setPreview({ ...parsed, matches });
      setMessage("Usage received. Some apps did not match a subscription: choose them below, then press Import.");
    } else {
      setMessage("Usage received. Your results are below.");
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const items = subscriptions.map((s) => ({ s, a: analyzeUsage(s, records, payments, today) }));
  const measured = items.filter((i) => i.a.daysWithData > 0).sort((a, b) => b.a.hours - a.a.hours);
  const totalHours = measured.reduce((sum, i) => sum + i.a.hours, 0);
  const monthly = subscriptions.reduce((sum, s) => sum + (s.billing === "Yearly" ? Number(s.price) / 12 : Number(s.price)), 0);
  const renewals = items.filter((i) => i.a.daysLeft !== null && i.a.daysLeft >= 0 && i.a.daysLeft <= 14).sort((a, b) => a.a.daysLeft - b.a.daysLeft);
  const verdicts = decideAll(subscriptions, records, payments, today);
  const budget = Number(read(BUDGET_KEY, 0)) || 0;
  const formId = form.id || String(subscriptions[0]?.id ?? "");

  function saveDay(event) {
    event.preventDefault();
    const minutes = Number(form.minutes);
    if (!formId || !form.date || form.date > today || form.minutes === "" || !(minutes >= 0 && minutes <= 1440)) {
      setMessage("Choose a subscription, a date up to today, and minutes from 0 to 1440.");
      return;
    }
    setRecords((current) => addEntry(current, formId, form.date, minutes, "manual"));
    setForm({ ...form, id: formId, minutes: "" });
    setMessage("Saved.");
  }

  async function chooseFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 500000) { setMessage("That file is too large. Use a CSV under 500 KB."); return; }
    const parsed = parseUsageCsv(await file.text(), today);
    const matches = {};
    [...parsed.rows, ...parsed.totals].forEach((r) => { matches[r.app.toLowerCase()] = matchApp(r.app, subscriptions, records.appMap); });
    setPreview({ ...parsed, matches });
    setMessage("");
  }

  function importRows() {
    const result = applyImport(records, preview, preview.matches);
    setRecords(result.records);
    setPreview(null);
    setMessage(`Imported ${result.days} day(s) of usage and ${result.totals} past total(s).`);
  }

  function setNeeded(id, on) {
    setRecords((current) => ({ ...current, needed: { ...current.needed, [id]: on } }));
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([`date,app,minutes\n${today},Netflix,45\n${today},Spotify,30\n`], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "payplan-usage-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function deleteAll() {
    if (!window.confirm("Delete all usage you typed or imported on this page? Your subscriptions stay.")) return;
    setRecords((current) => ({ ...current, log: {}, appMap: {}, totals: {}, autoSync: false }));
    setMessage("All usage data was deleted.");
  }

  const recent = Object.entries(records.log?.[formId] || {}).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7);

  return (
    <>
      <div className="page-heading"><div><h1>Usage Analytics</h1><p>What you pay compared with what you actually use. Only usage you enter or import is counted.</p></div></div>

      <div className="stats-grid">
        <Tile title="Monthly Spend" value={formatMoney(monthly)} note={`${subscriptions.length} subscription(s), yearly plans divided by 12`} icon="₹" />
        <Tile title="Recorded Usage" value={formatHours(totalHours)} note="In each current billing period" icon="◷" />
        <Tile title="Most Used" value={measured[0]?.s.name || "—"} note={measured[0] ? formatHours(measured[0].a.hours) : "No usage recorded yet"} icon="✓" />
        <Tile title="Least Used" value={measured.length > 1 ? measured[measured.length - 1].s.name : "—"} note={measured.length > 1 ? formatHours(measured[measured.length - 1].a.hours) : "Needs usage for two subscriptions"} icon="!" />
      </div>

      {message && <section className="content-card" role="status"><p>{message}</p></section>}
      {!subscriptions.length && sessionStorage.getItem(PHONE_KEY) && <section className="content-card"><p>Your usage has arrived. Add your subscriptions, then come back to this page.</p></section>}

      {!subscriptions.length ? (
        <section className="content-card"><div className="empty-state">Add a subscription, or import from Gmail, to start tracking usage.</div></section>
      ) : (
        <>
          <section className="content-card">
            <div className="section-title"><div><h2>Keep or Cancel?</h2><p>Fixed rules using cost per hour. You decide: nothing is cancelled for you.</p></div></div>
            {budget > 0 && monthly > budget && <p style={{ color: "#f87171", marginBottom: "12px" }}>You are {formatMoney(monthly - budget)} over your monthly budget. Review from the top.</p>}
            {verdicts.map(({ subscription: s, verdict, reason }) => (
              <div key={s.id} style={{ ...BOX, borderLeft: `4px solid ${COLOURS[verdict]}` }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                  <h3>{s.name}</h3>
                  <strong style={{ color: COLOURS[verdict] }}>{verdict}</strong>
                </div>
                <p className="muted" style={{ marginTop: "8px", fontSize: "13px" }}>{reason}</p>
                <label style={{ display: "inline-flex", gap: "8px", alignItems: "center", marginTop: "10px", fontSize: "12px" }}>
                  <input type="checkbox" checked={Boolean(records.needed?.[s.id])} onChange={(e) => setNeeded(s.id, e.target.checked)} style={{ width: "auto" }} />
                  I need this
                </label>
              </div>
            ))}
          </section>

          <section className="content-card">
            <div className="section-title"><div><h2>Add a Day's Usage</h2><p>Copy the minutes from Digital Wellbeing (Android) or Screen Time (iPhone). Saving the same day again replaces it.</p></div></div>
            <form onSubmit={saveDay} style={ROW}>
              <label style={LABEL}>Subscription
                <select style={INPUT} value={formId} onChange={(e) => setForm({ ...form, id: e.target.value })}>
                  {subscriptions.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
                </select>
              </label>
              <label style={LABEL}>Date<input style={INPUT} type="date" max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
              <label style={LABEL}>Minutes used<input style={INPUT} type="number" min="0" max="1440" inputMode="numeric" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} /></label>
              <button type="submit" style={BUTTON}>Save day</button>
            </form>
            {recent.length > 0 && (
              <div style={{ marginTop: "14px" }}>
                <p className="muted" style={{ fontSize: "12px" }}>Latest days for this subscription:</p>
                {recent.map(([date, entry]) => (
                  <span key={date} style={{ display: "inline-block", margin: "6px 8px 0 0", padding: "6px 10px", background: "#1f1f1f", borderRadius: "20px", fontSize: "12px" }}>
                    {formatDay(date)}: {entry.m} min ({entry.s === "csv" ? "CSV" : "typed"})
                    <button type="button" aria-label={`Delete ${formatDay(date)}`} onClick={() => setRecords((c) => removeEntry(c, formId, date))} style={{ marginLeft: "8px", background: "none", border: "none", color: "#f87171", cursor: "pointer" }}>✕</button>
                  </span>
                ))}
              </div>
            )}
          </section>

          <section className="content-card">
            <div className="section-title"><div><h2>Import a CSV File</h2><p>Use the file from the PayPlan Usage app, or your own with date, app, minutes. Dates like 2026-12-30 or 30/12/2026.</p></div></div>
            <div style={ROW}>
              <input type="file" accept=".csv,text/csv,text/comma-separated-values" onChange={chooseFile} aria-label="Choose a usage CSV file" />
              <button type="button" style={{ ...BUTTON, background: "#333333" }} onClick={downloadTemplate}>Download sample CSV</button>
            </div>
            {preview && (
              <div style={{ marginTop: "16px" }}>
                <p>{preview.rows.length} day(s) and {preview.totals.length} past total(s) read{preview.errors.length ? `, ${preview.errors.length} line(s) skipped` : ""}.</p>
                {preview.errors.slice(0, 5).map((e) => <p key={e} style={{ color: "#f87171", fontSize: "12px" }}>{e}</p>)}
                {Object.keys(preview.matches).map((app) => (
                  <label key={app} style={{ ...LABEL, marginTop: "10px" }}>App “{[...preview.rows, ...preview.totals].find((r) => r.app.toLowerCase() === app)?.app}” belongs to
                    <select style={INPUT} value={preview.matches[app]} onChange={(e) => setPreview({ ...preview, matches: { ...preview.matches, [app]: e.target.value } })}>
                      <option value="">Choose… (not imported)</option>
                      <option value="ignore">Ignore this app</option>
                      {subscriptions.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
                    </select>
                  </label>
                ))}
                <div style={ROW}>
                  <button type="button" style={BUTTON} onClick={importRows} disabled={!preview.rows.length && !preview.totals.length}>Import</button>
                  <button type="button" style={{ ...BUTTON, background: "#333333" }} onClick={() => setPreview(null)}>Cancel</button>
                </div>
              </div>
            )}
          </section>

          <section className="content-card">
            <div className="section-title"><div><h2>Daily Usage, Last 30 Days</h2><p>All subscriptions together. Grey bars have no usage recorded.</p></div></div>
            <DailyChart records={records} subscriptions={subscriptions} today={today} />
          </section>

          <section className="content-card">
            <div className="section-title"><div><h2>Subscription by Subscription</h2><p>Figures cover the current billing period.</p></div></div>
            {items.map(({ s, a }) => (
              <div key={s.id} style={BOX}>
                <h3>{s.name}</h3>
                <p className="muted" style={{ fontSize: "12px" }}>
                  {formatMoney(s.price)} / {s.billing === "Yearly" ? "year" : "month"} · {a.period ? `${formatDay(a.period.start)} to ${formatDay(a.period.renews)} (payment date ${a.period.source})` : "No payment or renewal date: edit the subscription to add one"}
                </p>
                <div style={{ height: "9px", background: "#262626", borderRadius: "20px", overflow: "hidden", margin: "12px 0" }}>
                  <div style={{ width: `${totalHours ? (a.hours / totalHours) * 100 : 0}%`, height: "100%", background: "#818cf8" }} />
                </div>
                <div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
                  <Fact label="Days used" value={a.daysWithData ? a.daysUsed : "No data"} />
                  <Fact label="Total usage" value={a.daysWithData ? formatHours(a.hours) : "No data"} />
                  <Fact label="Average per recorded day" value={a.averageMinutes === null ? "No data" : formatHours(a.averageMinutes / 60)} />
                  <Fact label="Last used" value={a.lastUsed ? formatDay(a.lastUsed) : "No data"} />
                  <Fact label="Cost per hour" value={a.costPerHour === null ? "—" : formatMoney(a.costPerHour)} />
                  <Fact label="Cost per day used" value={a.costPerUsedDay === null ? "—" : formatMoney(a.costPerUsedDay)} />
                  <Fact label="Days to renewal" value={a.daysLeft === null ? "—" : a.daysLeft < 0 ? "Date passed" : a.daysLeft} />
                  <Fact label="Spent (Payment Tracker)" value={a.totalSpent === null ? "Nothing recorded" : formatMoney(a.totalSpent)} />
                </div>
              </div>
            ))}
          </section>

          <section className="content-card">
            <h2>Renewing in the Next 14 Days</h2>
            {renewals.length ? renewals.map(({ s, a }) => (
              <p key={s.id} style={{ marginTop: "10px" }}>{s.name}: {a.daysLeft === 0 ? "today" : `in ${a.daysLeft} day(s)`} · {formatMoney(s.price)}</p>
            )) : <p className="muted" style={{ marginTop: "10px" }}>Nothing renews in the next 14 days.</p>}
          </section>

          <section className="content-card">
            <h2>Your Usage Data</h2>
            <p className="muted" style={{ margin: "10px 0" }}>It is saved with your account. You can delete it at any time.</p>
            <button type="button" style={{ ...BUTTON, background: "#7f1d1d" }} onClick={deleteAll}>Delete all usage data</button>
            {records.autoSync === false && (
              <button type="button" style={{ ...BUTTON, marginLeft: "10px" }} onClick={() => setRecords((current) => ({ ...current, autoSync: true }))}>Turn automatic sync back on</button>
            )}
          </section>
        </>
      )}
    </>
  );
}
