import React, { useState } from "react";

/*
 * PAYPLAN - "Detected Subscriptions" panel (shown after Scan Gmail)
 *
 * Shows, for every subscription found in Gmail:
 *   amount + billing cycle, next payment date, renewal date, last payment,
 *   category, status (Active / Trial / Cancelled / Payment failed),
 *   a "Verified payment" badge and the confidence.
 *
 * "Add Selected Subscriptions" keeps the renewal date, picks a matching
 * category, turns other currencies into rupees, and skips services that are
 * already in My Subscriptions (and says so).
 */

// Approximate rupee value of 1 unit of another currency. Only used when an
// email shows a price in another currency. Change these if you like; you can
// also edit any price later in My Subscriptions.
const RUPEES_PER_UNIT = {
  INR: 1,
  USD: 85,
  EUR: 92,
  GBP: 108,
  AUD: 56,
  CAD: 61,
  SGD: 64,
  AED: 23,
  JPY: 0.57
};

// Gmail categories -> the categories your Add/Edit form offers
const APP_CATEGORY = {
  Entertainment: "Entertainment",
  Gaming: "Entertainment",
  "Books & Reading": "Entertainment",
  "Social & Dating": "Entertainment",
  Music: "Music",
  Productivity: "Productivity",
  "Cloud Storage": "Productivity",
  "AI Tools": "Productivity",
  Design: "Productivity",
  "Developer Tools": "Productivity",
  "VPN & Security": "Productivity",
  Education: "Education",
  "Food & Delivery": "Shopping",
  Lifestyle: "Shopping",
  "Health & Fitness": "Other",
  Telecom: "Other",
  Other: "Other"
};

const STATUS_COLORS = {
  Active: "#22c55e",
  Trial: "#38bdf8",
  Cancelled: "#ef4444",
  "Payment failed": "#f59e0b",
  Refunded: "#94a3b8"
};

const VERIFICATION_TEXT = {
  Verified: { text: "✓ Verified payment", color: "#22c55e" },
  Likely: { text: "Likely subscription", color: "#a5b4fc" },
  "Needs review": { text: "Needs review", color: "#f59e0b" }
};

function formatDate(isoDate) {
  if (!isoDate) return "Not found";
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function formatMoney(amount, currency = "INR") {
  if (amount === null || amount === undefined) return "Not found";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

function dateSourceText(source) {
  if (!source) return "";
  if (source === "calculated" || source === "estimated") return " (estimated)";
  return " (from email)";
}

function toRupees(amount, currency) {
  if (amount === null || amount === undefined) return 0;
  const rate = RUPEES_PER_UNIT[currency] || 1;
  return Math.round(Number(amount) * rate * 100) / 100;
}

// Your app stores Monthly or Yearly. Weekly / Quarterly become a monthly price.
function toAppBilling(billingCycle, rupees) {
  if (billingCycle === "Yearly") return { billing: "Yearly", price: rupees, note: "" };
  if (billingCycle === "Quarterly") {
    return { billing: "Monthly", price: Math.round((rupees / 3) * 100) / 100, note: "Quarterly price added as a monthly amount" };
  }
  if (billingCycle === "Weekly") {
    return { billing: "Monthly", price: Math.round(((rupees * 52) / 12) * 100) / 100, note: "Weekly price added as a monthly amount" };
  }
  if (billingCycle === "Monthly") return { billing: "Monthly", price: rupees, note: "" };
  return { billing: "Monthly", price: rupees, note: "Billing cycle not found: added as Monthly, please check it" };
}

// One detected item -> one subscription in the shape My Subscriptions uses
// Also used by the subscription report (GmailSubscriptionReport.jsx)
export function toAppSubscription(item, index = 0) {
  const currency = item.currency || "INR";
  const rupees = toRupees(item.amount, currency);
  const { billing, price } = toAppBilling(item.billingCycle, rupees);

  return {
    id: Date.now() + index,
    name: item.service,
    price,
    category: APP_CATEGORY[item.category] || "Other",
    billing,
    usage: "Often",
    renewalDate: item.renewalDate || item.nextPaymentDate || "",
    source: "Gmail",
    gmailId: item.id,
    originalAmount: item.amount ?? null,
    originalCurrency: currency,
    emailBillingCycle: item.billingCycle || "Unknown",
    lastPaymentDate: item.lastPaymentDate || null,
    verificationStatus: item.verificationStatus || null
  };
}

function readExistingNames() {
  try {
    const saved = JSON.parse(localStorage.getItem("decivio-subscriptions") || "[]");
    return new Set(
      (Array.isArray(saved) ? saved : [])
        .map((s) => String(s?.name || "").trim().toLowerCase())
        .filter(Boolean)
    );
  } catch {
    return new Set();
  }
}

function Badge({ color, children }) {
  return (
    <span style={{
      display: "inline-block",
      padding: "2px 8px",
      marginRight: "6px",
      borderRadius: "999px",
      fontSize: "11px",
      fontWeight: "bold",
      color,
      border: `1px solid ${color}`
    }}>
      {children}
    </span>
  );
}

function Row({ label, value }) {
  return (
    <p style={{ margin: "4px 0", fontSize: "13px" }}>
      <span style={{ color: "#94a3b8" }}>{label}: </span>{value}
    </p>
  );
}

export default function DetectedSubscriptionsPanel({
  detectedSubscriptions,
  selectedSubscriptions,
  setSelectedSubscriptions,
  onClose,
  onMessage,
  inline = false
}) {
  // Names added from this panel just now (the saved list updates a moment later)
  const [justAdded, setJustAdded] = useState([]);
  const existingNames = readExistingNames();
  justAdded.forEach((name) => existingNames.add(name));

  function toggle(id, checked) {
    setSelectedSubscriptions((previous) =>
      checked ? [...previous, id] : previous.filter((value) => value !== id)
    );
  }

  function addSelected() {
    const selected = detectedSubscriptions.filter((item) =>
      selectedSubscriptions.includes(item.id)
    );

    if (selected.length === 0) {
      alert("Please select at least one subscription.");
      return;
    }

    const names = readExistingNames();
    justAdded.forEach((name) => names.add(name));
    const toAdd = [];
    const skipped = [];

    selected.forEach((item) => {
      const key = String(item.service || "").trim().toLowerCase();
      if (!key || names.has(key)) {
        skipped.push(item.service);
      } else {
        names.add(key);
        toAdd.push(item);
      }
    });

    const converted = toAdd.map((item, index) => toAppSubscription(item, index));

    if (converted.length > 0) {
      window.dispatchEvent(
        new CustomEvent("decivio-import-subscriptions", { detail: converted })
      );
      setJustAdded((previous) => [
        ...previous,
        ...toAdd.map((item) => String(item.service).trim().toLowerCase())
      ]);
    }

    const parts = [];
    if (converted.length > 0) {
      parts.push(`${converted.length} subscription${converted.length === 1 ? "" : "s"} added successfully!`);
    }
    if (skipped.length > 0) {
      parts.push(`Already in your list, so not added again: ${skipped.join(", ")}.`);
    }
    onMessage(parts.join(" "));
    setSelectedSubscriptions([]);
  }

  // inline: shown inside the Gmail Import page. Otherwise: a floating panel.
  const containerStyle = inline
    ? { color: "white" }
    : {
        position: "fixed",
        top: "140px",
        right: "20px",
        width: "400px",
        maxHeight: "65vh",
        overflowY: "auto",
        zIndex: 9997,
        background: "#111111",
        color: "white",
        padding: "18px",
        borderRadius: "12px",
        border: "1px solid #333333"
      };

  return (
    <div style={containerStyle}>
      {!inline && (
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h3 style={{ margin: 0 }}>Detected Subscriptions</h3>
        <button
          onClick={onClose}
          aria-label="Close detected subscriptions"
          style={{
            background: "transparent",
            color: "white",
            border: "none",
            fontSize: "24px",
            cursor: "pointer"
          }}
        >
          ✕
        </button>
      </div>

      )}

      {!inline && (
        <p style={{ color: "#a5b4fc", fontSize: "13px" }}>
          Review the subscriptions found in Gmail, tick the ones to add, then press the button below.
        </p>
      )}

      <div style={inline ? { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "12px" } : undefined}>
      {detectedSubscriptions.map((item) => {
        const currency = item.currency || "INR";
        const inList = existingNames.has(String(item.service || "").trim().toLowerCase());
        const verification = VERIFICATION_TEXT[item.verificationStatus];
        const billingNote = toAppBilling(item.billingCycle, 0).note;
        const sources = item.dateSources || {};

        return (
          <div key={item.id} style={{
            padding: "12px",
            marginTop: "10px",
            background: "#1a1a1a",
            borderRadius: "8px",
            opacity: inList ? 0.7 : 1
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
              <strong style={{ fontSize: "15px" }}>{item.service}</strong>
              {item.plan && item.plan !== item.service && <span style={{ color: "#94a3b8", fontSize: "12px" }}> · {item.plan}</span>}
              <span style={{ fontWeight: "bold" }}>
                {formatMoney(item.amount, currency)}
                <span style={{ color: "#94a3b8", fontWeight: "normal" }}> / {item.billingCycle || "Unknown"}</span>
              </span>
            </div>

            <div style={{ margin: "8px 0" }}>
              {item.status && <Badge color={STATUS_COLORS[item.status] || "#94a3b8"}>{item.status}</Badge>}
              {verification && <Badge color={verification.color}>{verification.text}</Badge>}
            </div>

            {currency !== "INR" && item.amount != null && (
              <Row label="In rupees (approx.)" value={formatMoney(toRupees(item.amount, currency), "INR")} />
            )}
            {item.status === "Cancelled" ? (
              <Row label="Access ends" value={formatDate(item.endDate)} />
            ) : (
              <>
                <Row label="Next payment" value={formatDate(item.nextPaymentDate) + dateSourceText(sources.nextPaymentDate)} />
                <Row label="Renews on" value={formatDate(item.renewalDate) + dateSourceText(sources.renewalDate)} />
              </>
            )}
            {item.lastPaymentDate && <Row label="Last paid" value={formatDate(item.lastPaymentDate)} />}
            <Row label="Category" value={APP_CATEGORY[item.category] || "Other"} />
            <Row label="Confidence" value={`${item.confidence}${item.confidenceScore != null ? ` (${item.confidenceScore}/100)` : ""}`} />
            {item.paidVia && <Row label="Paid via" value={item.paidVia} />}
            {billingNote && <p style={{ margin: "4px 0", fontSize: "12px", color: "#fbbf24" }}>{billingNote}</p>}

            <label style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "8px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={selectedSubscriptions.includes(item.id)}
                onChange={(e) => toggle(item.id, e.target.checked)}
              />
              {inList ? "Already in My Subscriptions" : "Add this subscription"}
            </label>
          </div>
        );
      })}
      </div>

      <button
        onClick={addSelected}
        disabled={selectedSubscriptions.length === 0}
        style={{
          width: "100%",
          marginTop: "15px",
          padding: "12px",
          background: "#2563eb",
          color: "white",
          border: "none",
          borderRadius: "8px",
          cursor: selectedSubscriptions.length === 0 ? "default" : "pointer",
          opacity: selectedSubscriptions.length === 0 ? 0.6 : 1,
          fontWeight: "bold"
        }}
      >
        Add Selected Subscriptions ({selectedSubscriptions.length})
      </button>
    </div>
  );
}
