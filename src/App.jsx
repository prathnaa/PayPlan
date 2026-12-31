
import React, { useState, useEffect } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  NavLink,
  useLocation,
  useNavigate,
} from "react-router-dom";
import "./App.css";
import ScreenTimeValue from "./ScreenTimeValue";
import UsageAnalytics from "./UsageAnalytics";
import UsageSync, { UsageSummary, useUsageUpdates } from "./UsageSync";
import GmailImport from "./GmailImport";
import { PayPlanMark } from "./PayPlanLogo";

const STORAGE_KEY = "decivio-subscriptions";
const BUDGET_STORAGE_KEY = "decivio-monthly-budget";
const USAGE_STORAGE_KEY = "decivio-weekly-usage";
const PAYMENT_STORAGE_KEY = "decivio-payment-records";
const DEFAULT_BUDGET = 0;

const initialSubscriptions = [];
  

function loadSubscriptions() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : initialSubscriptions;
  } catch {
    return initialSubscriptions;
  }
}

function loadBudget() {
  try {
    const saved = localStorage.getItem(BUDGET_STORAGE_KEY);
    const value = saved === null ? DEFAULT_BUDGET : Number(saved);
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_BUDGET;
  } catch {
    return DEFAULT_BUDGET;
  }
}

function loadPayments() {
  try {
    const saved = JSON.parse(localStorage.getItem(PAYMENT_STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function money(value) {
  return "₹" + Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  });
}

function getDaysLeft(dateString) {
  if (!dateString) return null;
  const [year, month, day] = dateString.split("-").map(Number);
  const renewal = new Date(year, month - 1, day);
  const today = new Date();
  renewal.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  return Math.round((renewal - today) / 86400000);
}

function formatDate(dateString) {
  if (!dateString) return "Not set";
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function monthlyCost(subscription) {
  return Number(subscription.price) *
    (subscription.billing === "Yearly" ? 1 / 12 : 1);
}

function getHealthScore(subscription, subscriptions) {
  let score = 100;
  if (subscription.usage === "Rarely") score -= 35;
  if (subscription.usage === "Never") score -= 65;

  const averageCost = subscriptions.length
    ? subscriptions.reduce((sum, s) => sum + monthlyCost(s), 0) / subscriptions.length
    : 0;

  const cost = monthlyCost(subscription);

  if (averageCost > 0 && cost > averageCost * 2.5) score -= 20;
  else if (averageCost > 0 && cost > averageCost * 1.5) score -= 10;

  return Math.max(0, Math.min(100, score));
}

function getHealthStatus(score) {
  if (score >= 75) return "Keep";
  if (score >= 45) return "Review";
  return "Consider Cancelling";
}

function getCurrentWeek() {
  const today = new Date();
  const day = today.getDay();
  const difference = day === 0 ? -6 : 1 - day;
  const monday = new Date(today);
  monday.setDate(today.getDate() + difference);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const key = [
    monday.getFullYear(),
    String(monday.getMonth() + 1).padStart(2, "0"),
    String(monday.getDate()).padStart(2, "0"),
  ].join("-");

  return { monday, sunday, key };
}

function AppLayout({
  subscriptions, budget, onSaveBudget, formOpen, editing,
  onAdd, onEdit, onDelete, onSave, onCloseForm, gmailService, headerExtra,
}) {
  const location = useLocation();
  const navigate = useNavigate();

  // On phones, tables turn into cards (see App.css). Each cell gets its
  // column name as a small label, e.g. "Next renewal", for that view.
  useEffect(() => {
    const labelCells = () => {
      document.querySelectorAll(".page-content table").forEach((table) => {
        const heads = [...((table.tHead && table.tHead.rows[0] && table.tHead.rows[0].cells) || [])].map((cell) => {
          const text = cell.textContent.trim();
          return text.charAt(0) + text.slice(1).toLowerCase();
        });
        table.querySelectorAll("tbody tr").forEach((row) => {
          [...row.cells].forEach((cell, index) => {
            if (heads[index] && cell.dataset.l !== heads[index]) cell.dataset.l = heads[index];
          });
        });
      });
    };
    labelCells();
    const observer = new MutationObserver(labelCells);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const pageNames = {
    "/": "Dashboard",
    "/subscriptions": "My Subscriptions",
    "/gmail": "Gmail Import",
    "/renewals": "Renewal Tracker",
    "/analytics": "Spending Analytics",
    "/recommendations": "Smart Recommendations",
    "/health-score": "Subscription Health Score",
    "/waste-detector": "Subscription Waste Detector",
    "/budget": "Budget Planner",
    "/usage-tracker": "Usage Tracker",
    "/usage-analytics": "Usage Analytics",
    "/payments": "Payment Tracker",
    "/compare": "Compare Plans",
    "/settings": "Settings",
  };

  function handleAdd() {
    navigate("/subscriptions");
    onAdd();
  }

  const navClass = ({ isActive }) => "nav-link " + (isActive ? "active" : "");

  return (
    <div className="app-layout">
      <UsageSync subscriptions={subscriptions} />
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon"><PayPlanMark title="PayPlan" /></div>
          <div><h2>Pay<em className="brand-accent">Plan</em></h2><span>SUBSCRIPTION PLANNER</span></div>
        </div>

        <p className="nav-heading">MAIN MENU</p>

        <nav className="navigation">
          <NavLink to="/" end className={navClass}><span className="nav-icon">▦</span> Dashboard</NavLink>
          <NavLink to="/subscriptions" className={navClass}><span className="nav-icon">▣</span> My Subscriptions</NavLink>
          <NavLink to="/gmail" className={navClass}><span className="nav-icon">✉</span> Gmail Import</NavLink>
          <NavLink to="/renewals" className={navClass}><span className="nav-icon">◷</span> Renewal Tracker</NavLink>
          <NavLink to="/analytics" className={navClass}><span className="nav-icon">▤</span> Spending Analytics</NavLink>
          <NavLink to="/recommendations" className={navClass}><span className="nav-icon">✧</span> Recommendations</NavLink>
          <NavLink to="/health-score" className={navClass}><span className="nav-icon">♥</span> Health Score</NavLink>
          <NavLink to="/waste-detector" className={navClass}><span className="nav-icon">⌕</span> Waste Detector</NavLink>
          <NavLink to="/budget" className={navClass}><span className="nav-icon">₹</span> Budget Planner</NavLink>
          <NavLink to="/usage-tracker" className={navClass}><span className="nav-icon">◉</span> Usage Tracker</NavLink>
          <NavLink to="/usage-analytics" className={navClass}><span className="nav-icon">▥</span> Usage Analytics</NavLink>
          <NavLink to="/payments" className={navClass}><span className="nav-icon">₹</span> Payment Tracker</NavLink>
          <NavLink to="/compare" className={navClass}><span className="nav-icon">⇄</span> Compare Plans</NavLink>
          {/* Phones hide the sidebar bottom, so Settings is repeated here and shown only on small screens */}
          <NavLink to="/settings" className={(state) => navClass(state) + " nav-link-phone"}><span className="nav-icon">⚙</span> Settings</NavLink>
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <span>✦</span>
            <h4>Manage Smarter</h4>
            <p>Track your subscriptions and discover opportunities to save money.</p>
          </div>
          <NavLink to="/settings" className={navClass}><span className="nav-icon">⚙</span> Settings</NavLink>
          <div className="sidebar-footer">PAYPLAN © 2026</div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div>
            <p className="topbar-small">PAYPLAN · SUBSCRIPTION PLANNER</p>
            <h2>{pageNames[location.pathname] || "Dashboard"}</h2>
          </div>
          <div className="profile">
            <button className="primary-btn" onClick={handleAdd}>+ Add Subscription</button>
            {headerExtra}
          </div>
        </header>

        <div className="page-content">
          <Routes>
            <Route path="/" element={<Dashboard subscriptions={subscriptions} budget={budget} />} />
            <Route path="/subscriptions" element={
              <Subscriptions
                subscriptions={subscriptions}
                formOpen={formOpen}
                editing={editing}
                onAdd={onAdd}
                onEdit={onEdit}
                onDelete={onDelete}
                onSave={onSave}
                onCloseForm={onCloseForm}
              />
            } />
            <Route path="/renewals" element={<Renewals subscriptions={subscriptions} />} />
            <Route path="/analytics" element={<Analytics subscriptions={subscriptions} />} />
            <Route path="/recommendations" element={<Recommendations subscriptions={subscriptions} />} />
            <Route path="/health-score" element={<HealthScore subscriptions={subscriptions} />} />
            <Route path="/waste-detector" element={<WasteDetector subscriptions={subscriptions} />} />
            <Route path="/budget" element={<BudgetPlanner subscriptions={subscriptions} budget={budget} onSaveBudget={onSaveBudget} />} />
            <Route path="/usage-tracker" element={<UsageTracker subscriptions={subscriptions} />} />
            <Route path="/usage-analytics" element={<UsageAnalytics subscriptions={subscriptions} />} />
            <Route path="/gmail" element={<GmailImport service={gmailService} subscriptions={subscriptions} />} />
            <Route path="/payments" element={<PaymentTracker subscriptions={subscriptions} />} />
            <Route path="/compare" element={<Compare subscriptions={subscriptions} />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}

function StatCard({ title, value, note, icon }) {
  return (
    <div className="stat-card">
      <div className="stat-top"><span>{title}</span><div className="stat-icon">{icon}</div></div>
      <h2>{value}</h2>
      <p>{note}</p>
    </div>
  );
}

function SubscriptionTable({ subscriptions, actions }) {
  if (!subscriptions.length) {
    return <div className="empty-state">No subscriptions found. Add your first subscription!</div>;
  }

  return (
    <div className="table-wrap">
      <table>
        <thead><tr>
          <th>SERVICE</th><th>CATEGORY</th><th>PRICE</th><th>BILLING</th><th>USAGE</th><th>NEXT RENEWAL</th>
          {actions && <th>ACTIONS</th>}
        </tr></thead>
        <tbody>
          {subscriptions.map((s) => (
            <tr key={s.id}>
              <td><strong>{s.name}</strong></td>
              <td>{s.category}</td>
              <td>{money(s.price)}</td>
              <td>{s.billing}</td>
              <td><span className="usage-badge">{s.usage}</span></td>
              <td>{formatDate(s.renewalDate)}</td>
              {actions && <td>
                <button className="primary-btn" style={{ padding: "7px 10px", marginRight: "6px" }} onClick={() => actions.edit(s)}>Edit</button>
                <button className="delete-btn" onClick={() => actions.remove(s.id)}>Delete</button>
              </td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Dashboard({ subscriptions, budget }) {
  const monthly = subscriptions.reduce((sum, s) => sum + monthlyCost(s), 0);
  const yearly = monthly * 12;
  const budgetUsed = budget > 0 ? (monthly / budget) * 100 : 0;
  const remaining = budget - monthly;

  const upcoming = [...subscriptions].filter((s) => {
    const days = getDaysLeft(s.renewalDate);
    return days !== null && days >= 0 && days <= 7;
  }).sort((a, b) => a.renewalDate.localeCompare(b.renewalDate));

  return (
    <>
      <section className="welcome-banner">
        <div>
          <p className="eyebrow">WELCOME TO PAYPLAN</p>
          <h1>Take Control of Your Subscriptions</h1>
          <p>Track spending, manage renewals and make smarter subscription decisions.</p>
        </div>
        <div className="welcome-art" aria-hidden="true"><PayPlanMark className="logo-watermark" /></div>
      </section>

      <div className="stats-grid">
        <StatCard title="Total Subscriptions" value={subscriptions.length} note="Currently tracked" icon="▣" />
        <StatCard title="Monthly Spending" value={money(monthly)} note="Estimated monthly cost" icon="₹" />
        <StatCard title="Yearly Spending" value={money(yearly)} note="Estimated annual cost" icon="▤" />
        <StatCard title="Upcoming Renewals" value={upcoming.length} note="Within the next 7 days" icon="◷" />
      </div>

      <UsageSummary subscriptions={subscriptions} />

      <section className="content-card">
        <div className="section-title">
          <div><h2>Monthly Budget Overview</h2><p>Your spending compared with your monthly budget</p></div>
          <NavLink to="/budget" className="text-link">Manage budget →</NavLink>
        </div>
        <div style={{ padding: "22px", borderRadius: "14px", background: "#0a0a0a", border: "1px solid #333333" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", marginBottom: "14px" }}>
            <div><p className="muted">Monthly budget</p><h2 style={{ marginTop: "5px" }}>{money(budget)}</h2></div>
            <div style={{ textAlign: "right" }}><p className="muted">Monthly spending</p><h2 style={{ marginTop: "5px" }}>{money(monthly)}</h2></div>
          </div>
          <div style={{ height: "12px", background: "#262626", borderRadius: "20px", overflow: "hidden" }}>
            <div style={{ width: `${Math.min(budgetUsed, 100)}%`, height: "100%", background: budgetUsed >= 100 ? "#ef4444" : budgetUsed >= 80 ? "#f59e0b" : "#22c55e", borderRadius: "20px" }} />
          </div>
          <p style={{ marginTop: "12px", fontSize: "13px", color: remaining < 0 ? "#f87171" : "#a7f3d0" }}>
            {remaining >= 0 ? `${money(remaining)} remaining · ${Math.round(budgetUsed)}% of budget used` : `${money(Math.abs(remaining))} over budget · ${Math.round(budgetUsed)}% of budget used`}
          </p>
        </div>
      </section>

      <section className="content-card">
        <div className="section-title">
          <div><h2>Your Subscriptions</h2><p>A quick overview of your active services</p></div>
          <NavLink to="/subscriptions" className="text-link">View all →</NavLink>
        </div>
        <SubscriptionTable subscriptions={subscriptions.slice(0, 5)} />
      </section>

      <section className="content-card">
        <div className="section-title">
          <div><h2>Upcoming Renewals</h2><p>Subscriptions renewing within the next 7 days</p></div>
          <NavLink to="/renewals" className="text-link">View tracker →</NavLink>
        </div>
        {upcoming.length ? upcoming.map((s) => (
          <div className="renewal-row" key={s.id}>
            <div className="renewal-icon">◷</div>
            <div className="renewal-info"><strong>{s.name}</strong><span>{formatDate(s.renewalDate)}</span></div>
            <strong>{money(s.price)}</strong>
          </div>
        )) : <div className="empty-state">No renewals in the next 7 days.</div>}
      </section>

      <section className="quick-grid">
        <NavLink to="/analytics" className="quick-card"><span>▤</span><div><h3>Spending Analytics</h3><p>Understand your subscription expenses</p></div><b>→</b></NavLink>
        <NavLink to="/recommendations" className="quick-card"><span>✧</span><div><h3>Smart Recommendations</h3><p>Discover possible savings</p></div><b>→</b></NavLink>
        <NavLink to="/health-score" className="quick-card"><span>♥</span><div><h3>Subscription Health Score</h3><p>Check the health of your subscriptions</p></div><b>→</b></NavLink>
        <NavLink to="/waste-detector" className="quick-card"><span>⌕</span><div><h3>Waste Detector</h3><p>Find subscriptions that may waste money</p></div><b>→</b></NavLink>
        <NavLink to="/budget" className="quick-card"><span>₹</span><div><h3>Budget Planner</h3><p>Plan and control monthly subscription spending</p></div><b>→</b></NavLink>
        <NavLink to="/usage-tracker" className="quick-card"><span>◉</span><div><h3>Usage Tracker</h3><p>Track how often you use each service</p></div><b>→</b></NavLink>
        <NavLink to="/payments" className="quick-card"><span>₹</span><div><h3>Payment Tracker</h3><p>Record payments and monitor pending bills</p></div><b>→</b></NavLink>
        <NavLink to="/gmail" className="quick-card"><span>✉</span><div><h3>Gmail Import</h3><p>Find subscriptions in your inbox and add them</p></div><b>→</b></NavLink>
      </section>
    </>
  );
}

function Subscriptions({ subscriptions, formOpen, editing, onAdd, onEdit, onDelete, onSave, onCloseForm }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const categories = ["All", ...new Set(subscriptions.map((s) => s.category))];

  const filtered = subscriptions.filter((s) =>
    s.name.toLowerCase().includes(search.toLowerCase()) &&
    (category === "All" || category === s.category)
  );

  return (
    <>
      <div className="page-heading">
        <div><h1>My Subscriptions</h1><p>Manage, edit and track all your subscriptions in one place.</p></div>
        <button className="primary-btn" onClick={onAdd}>+ Add New Subscription</button>
      </div>

      {formOpen && <SubscriptionForm key={editing ? editing.id : "new"} editing={editing} onSave={onSave} onClose={onCloseForm} />}

      <section className="content-card">
        <div className="section-title"><div><h2>All Subscriptions</h2><p>{subscriptions.length} subscriptions in your account</p></div></div>
        <div style={{ display: "flex", gap: "12px", marginBottom: "20px", flexWrap: "wrap" }}>
          <input className="search" style={{ padding: "11px", background: "#0a0a0a", color: "white", border: "1px solid #333333", borderRadius: "8px", fontSize: "11px", minWidth: "200px" }} placeholder="Search subscriptions..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ padding: "11px", background: "#0a0a0a", color: "white", border: "1px solid #333333", borderRadius: "8px", fontSize: "11px" }}>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <SubscriptionTable subscriptions={filtered} actions={{ edit: onEdit, remove: onDelete }} />
      </section>
    </>
  );
}

function SubscriptionForm({ editing, onSave, onClose }) {
  const [form, setForm] = useState({
    name: editing?.name || "",
    price: editing?.price || "",
    category: editing?.category || "Entertainment",
    billing: editing?.billing || "Monthly",
    usage: editing?.usage || "Often",
    renewalDate: editing?.renewalDate || "",
  });

  function change(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  function submit(e) {
    e.preventDefault();
    if (!form.name.trim() || Number(form.price) <= 0) return;
    onSave({ ...form, price: Number(form.price), id: editing?.id || Date.now() });
  }

  return (
    <section className="content-card form-card">
      <div className="section-title"><div><h2>{editing ? "Edit Subscription" : "Add New Subscription"}</h2><p>Enter your subscription details below.</p></div></div>
      <form className="subscription-form" onSubmit={submit}>
        <label>Service Name<input name="name" value={form.name} onChange={change} placeholder="e.g. Netflix" required /></label>
        <label>Price (₹)<input name="price" type="number" min="1" value={form.price} onChange={change} placeholder="Enter price" required /></label>
        <label>Category<select name="category" value={form.category} onChange={change}><option>Entertainment</option><option>Music</option><option>Productivity</option><option>Education</option><option>Shopping</option><option>Other</option></select></label>
        <label>Billing Cycle<select name="billing" value={form.billing} onChange={change}><option>Monthly</option><option>Yearly</option></select></label>
        <label>Usage<select name="usage" value={form.usage} onChange={change}><option>Often</option><option>Rarely</option><option>Never</option></select></label>
        <label>Next Renewal Date<input name="renewalDate" type="date" value={form.renewalDate} onChange={change} /></label>
        <button type="submit" className="primary-btn">{editing ? "Save Changes" : "Add Subscription"}</button>
        <button type="button" className="delete-btn" onClick={onClose}>Cancel</button>
      </form>
    </section>
  );
}

function Renewals({ subscriptions }) {
  const [permission, setPermission] = useState(() =>
    typeof window !== "undefined" && "Notification" in window ? window.Notification.permission : "unsupported"
  );
  const [message, setMessage] = useState("");

  const upcoming = [...subscriptions].filter((s) => s.renewalDate).sort((a, b) => a.renewalDate.localeCompare(b.renewalDate));
  const alerts = upcoming.filter((s) => {
    const days = getDaysLeft(s.renewalDate);
    return days !== null && days >= 0 && days <= 7;
  });
  const overdue = upcoming.filter((s) => getDaysLeft(s.renewalDate) < 0);
  const dueToday = upcoming.filter((s) => getDaysLeft(s.renewalDate) === 0);

  function sendUpcomingNotifications() {
    if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
    let sent = [];
    try { sent = JSON.parse(localStorage.getItem("decivio-reminders-sent") || "[]"); } catch { sent = []; }
    const updatedSent = [...sent];

    alerts.forEach((s) => {
      const key = `${s.id}-${s.renewalDate}`;
      if (updatedSent.includes(key)) return;
      const days = getDaysLeft(s.renewalDate);
      try {
        new Notification("PayPlan Renewal Reminder", {
          body: `${s.name} renews ${days === 0 ? "today" : `in ${days} days`}. Amount: ${money(s.price)}`,
        });
        updatedSent.push(key);
      } catch (error) {
        console.error("Notification could not be displayed:", error);
      }
    });
    localStorage.setItem("decivio-reminders-sent", JSON.stringify(updatedSent));
  }

  useEffect(() => {
    if (permission === "granted") sendUpcomingNotifications();
  }, [permission, subscriptions]);

  async function enableNotifications() {
    if (!("Notification" in window)) {
      setMessage("Your browser does not support notifications.");
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      setMessage(result === "granted" ? "Browser notifications enabled successfully." : "Notification permission was not granted.");
    } catch {
      setMessage("Could not enable browser notifications.");
    }
  }

  function statusText(days) {
    if (days < 0) return `Overdue by ${Math.abs(days)} day(s)`;
    if (days === 0) return "Due today";
    if (days === 1) return "Tomorrow";
    return `${days} days left`;
  }

  return (
    <>
      <div className="page-heading"><div><h1>Renewal Tracker</h1><p>Stay informed about upcoming subscription payments.</p></div><button className="primary-btn" onClick={enableNotifications}>{permission === "granted" ? "✓ Notifications Enabled" : "Enable Notifications"}</button></div>
      {message && <section className="content-card"><p className="muted">{message}</p></section>}
      <div className="stats-grid">
        <StatCard title="Next 7 Days" value={alerts.length} note="Upcoming renewals" icon="◷" />
        <StatCard title="Overdue" value={overdue.length} note="Past renewal dates" icon="!" />
        <StatCard title="Due Today" value={dueToday.length} note="Renewals due today" icon="₹" />
        <StatCard title="Total Tracked" value={upcoming.length} note="Subscriptions with dates" icon="▣" />
      </div>
      <section className="content-card">
        <div className="section-title"><div><h2>Upcoming Renewal Alerts</h2><p>Subscriptions renewing within the next 7 days</p></div></div>
        {alerts.length ? alerts.map((s) => (
          <div className="renewal-row" key={s.id}><div className="renewal-icon">◷</div><div className="renewal-info"><strong>{s.name}</strong><span>{formatDate(s.renewalDate)}</span></div><span className="review-label">{statusText(getDaysLeft(s.renewalDate))}</span><strong>{money(s.price)}</strong></div>
        )) : <div className="empty-state">No renewals in the next 7 days.</div>}
      </section>
      <section className="content-card">
        <div className="section-title"><div><h2>All Renewal Dates</h2><p>Your complete renewal schedule</p></div></div>
        {upcoming.length ? upcoming.map((s) => {
          const days = getDaysLeft(s.renewalDate);
          return <div className="renewal-row" key={s.id}><div className="renewal-icon">▣</div><div className="renewal-info"><strong>{s.name}</strong><span>{formatDate(s.renewalDate)}</span></div><span className="review-label">{statusText(days)}</span><strong>{money(s.price)}</strong></div>;
        }) : <div className="empty-state">No renewal dates available. Add a renewal date to your subscriptions.</div>}
      </section>
      <section className="content-card"><h2>About Automatic Reminders</h2><p className="muted">PayPlan checks upcoming renewal dates when you open the Renewal Tracker. Browser notifications require your permission. They are not guaranteed to run when the browser is closed.</p></section>
    </>
  );
}

function Analytics({ subscriptions }) {
  const monthly = subscriptions.reduce((sum, s) => sum + monthlyCost(s), 0);
  const yearly = monthly * 12;
  const categories = [...new Set(subscriptions.map((s) => s.category))];

  return (
    <>
      <div className="page-heading"><div><h1>Spending Analytics</h1><p>Understand where your subscription money goes.</p></div></div>
      <div className="stats-grid">
        <StatCard title="Monthly Spending" value={money(monthly)} note="Across all subscriptions" icon="₹" />
        <StatCard title="Yearly Spending" value={money(yearly)} note="Estimated annual cost" icon="▤" />
        <StatCard title="Average Monthly Cost" value={money(subscriptions.length ? monthly / subscriptions.length : 0)} note="Per subscription" icon="◈" />
        <StatCard title="Categories" value={categories.length} note="Different spending categories" icon="▦" />
      </div>
      <section className="content-card">
        <div className="section-title"><div><h2>Category-wise Spending</h2><p>Monthly equivalent spending by category</p></div></div>
        {categories.length ? categories.map((category) => {
          const amount = subscriptions.filter((s) => s.category === category).reduce((sum, s) => sum + monthlyCost(s), 0);
          const percent = monthly ? (amount / monthly) * 100 : 0;
          return <div className="bar-row" key={category}><div><strong>{category}</strong><span>{money(amount)} / month</span></div><div className="bar-track"><div className="bar-fill" style={{ width: `${percent}%` }} /></div></div>;
        }) : <div className="empty-state">Add subscriptions to view analytics.</div>}
      </section>
    </>
  );
}

function Recommendations({ subscriptions }) {
  const rarelyUsed = subscriptions.filter((s) => s.usage === "Rarely" || s.usage === "Never");
  const savings = rarelyUsed.reduce((sum, s) => sum + monthlyCost(s), 0);

  return (
    <>
      <div className="page-heading"><div><h1>Smart Recommendations</h1><p>Find opportunities to reduce unnecessary spending.</p></div></div>
      <div className="stats-grid">
        <StatCard title="Low Usage Services" value={rarelyUsed.length} note="Rarely or never used" icon="!" />
        <StatCard title="Potential Monthly Savings" value={money(savings)} note="If all low-use services are cancelled" icon="₹" />
      </div>
      <section className="content-card">
        <div className="section-title"><div><h2>Our Suggestions</h2><p>Based on the usage information you entered</p></div></div>
        {rarelyUsed.length ? rarelyUsed.map((s) => (
          <div className="recommendation-row" key={s.id}><div className="recommendation-icon">✧</div><div><strong>{s.name}</strong><p>Usage: {s.usage}</p></div><span className="review-label">Review this service</span><strong>{money(s.price)}</strong></div>
        )) : <div className="empty-state">No low-usage subscriptions found. Keep your usage details updated.</div>}
        <p className="muted" style={{ marginTop: "18px" }}>These are suggestions only. PayPlan will not cancel any subscription automatically.</p>
      </section>
    </>
  );
}

function HealthScore({ subscriptions }) {
  const scores = subscriptions.map((s) => ({ ...s, health: getHealthScore(s, subscriptions) }));
  const averageScore = scores.length ? Math.round(scores.reduce((sum, s) => sum + s.health, 0) / scores.length) : 0;
  const keepCount = scores.filter((s) => s.health >= 75).length;
  const reviewCount = scores.filter((s) => s.health >= 45 && s.health < 75).length;
  const cancelCount = scores.filter((s) => s.health < 45).length;

  function scoreColor(score) {
    if (score >= 75) return "#22c55e";
    if (score >= 45) return "#f59e0b";
    return "#ef4444";
  }

  return (
    <>
      <div className="page-heading"><div><h1>Subscription Health Score</h1><p>Understand which subscriptions are worth keeping and which need attention.</p></div></div>
      <div className="stats-grid">
        <StatCard title="Overall Health Score" value={`${averageScore}/100`} note="Average score of your subscriptions" icon="♥" />
        <StatCard title="Healthy Subscriptions" value={keepCount} note="Recommended to keep" icon="✓" />
        <StatCard title="Need Review" value={reviewCount} note="Check your usage and cost" icon="!" />
        <StatCard title="Low Health" value={cancelCount} note="Consider cancelling" icon="×" />
      </div>
      <section className="content-card">
        <div className="section-title"><div><h2>Your Subscription Health</h2><p>Scores are calculated using usage frequency and monthly cost.</p></div></div>
        {scores.length ? scores.map((s) => {
          const status = getHealthStatus(s.health);
          const color = scoreColor(s.health);
          const average = subscriptions.reduce((sum, item) => sum + monthlyCost(item), 0) / (subscriptions.length || 1);
          return (
            <div key={s.id} style={{ padding: "18px", marginBottom: "14px", border: "1px solid #333333", borderRadius: "12px", background: "#0a0a0a" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "12px" }}>
                <div><h3 style={{ marginBottom: "5px" }}>{s.name}</h3><p className="muted">{s.category} · {s.usage} usage · {money(monthlyCost(s))}/month</p></div>
                <div style={{ textAlign: "right" }}><h2 style={{ color, marginBottom: "4px" }}>{s.health}/100</h2><span style={{ color, fontSize: "12px", fontWeight: "700" }}>{status}</span></div>
              </div>
              <div style={{ height: "9px", background: "#262626", borderRadius: "20px", overflow: "hidden" }}><div style={{ width: `${s.health}%`, height: "100%", background: color, borderRadius: "20px" }} /></div>
              <p className="muted" style={{ marginTop: "12px" }}>
                {s.usage === "Often" ? "Good usage. You are making regular use of this subscription." : s.usage === "Rarely" ? "You rarely use this service. Consider whether the cost is worthwhile." : "You never use this service. Consider cancelling it if you no longer need it."}
                {monthlyCost(s) > average * 1.5 ? " Its monthly cost is also higher than your average subscription cost." : ""}
              </p>
            </div>
          );
        }) : <div className="empty-state">Add subscriptions to calculate your health scores.</div>}
      </section>
      <section className="content-card">
        <h2>How the Health Score Works</h2>
        <p className="muted" style={{ marginTop: "12px" }}>Every subscription starts with 100 points. Rare usage reduces the score by 35 points, while never using a service reduces it by 65 points. A subscription costing significantly more than your average monthly subscription cost may lose another 10 or 20 points.</p>
        <div style={{ marginTop: "18px" }}>
          <p style={{ marginBottom: "10px" }}><strong style={{ color: "#22c55e" }}>75–100: Keep</strong> — Healthy subscription with good value indicators.</p>
          <p style={{ marginBottom: "10px" }}><strong style={{ color: "#f59e0b" }}>45–74: Review</strong> — Review the usage and cost before renewing.</p>
          <p><strong style={{ color: "#ef4444" }}>0–44: Consider Cancelling</strong> — Low usage or high cost suggests you should reconsider it.</p>
        </div>
        <p className="muted" style={{ marginTop: "18px" }}>This score is an estimate based on the information you enter. It is a decision-support tool, not financial advice. PayPlan never cancels subscriptions automatically.</p>
      </section>
    </>
  );
}

function WasteDetector({ subscriptions }) {
  const monthlyTotal = subscriptions.reduce((sum, s) => sum + monthlyCost(s), 0);
  const averageCost = subscriptions.length ? monthlyTotal / subscriptions.length : 0;

  const flagged = subscriptions.map((s) => {
    const cost = monthlyCost(s);
    const reasons = [];
    if (s.usage === "Rarely") reasons.push("Rarely used");
    if (s.usage === "Never") reasons.push("Never used");
    if (averageCost > 0 && cost > averageCost * 1.5) reasons.push("Costs more than 1.5× your average");
    return { ...s, monthlyEquivalent: cost, reasons };
  }).filter((s) => s.reasons.length > 0);

  const potentialMonthlySavings = flagged.reduce((sum, s) => sum + s.monthlyEquivalent, 0);
  const lowUsageCount = subscriptions.filter((s) => s.usage === "Rarely" || s.usage === "Never").length;
  const expensiveCount = subscriptions.filter((s) => averageCost > 0 && monthlyCost(s) > averageCost * 1.5).length;

  return (
    <>
      <div className="page-heading"><div><h1>Subscription Waste Detector</h1><p>Discover subscriptions that may be costing you money without providing enough value.</p></div></div>
      <div className="stats-grid">
        <StatCard title="Subscriptions Flagged" value={flagged.length} note="Services that need attention" icon="!" />
        <StatCard title="Low Usage Services" value={lowUsageCount} note="Rarely or never used" icon="◷" />
        <StatCard title="Expensive Services" value={expensiveCount} note="Above 1.5× average cost" icon="₹" />
        <StatCard title="Potential Monthly Savings" value={money(potentialMonthlySavings)} note="If all flagged services are cancelled" icon="↘" />
      </div>
      <section className="content-card">
        <div className="section-title"><div><h2>Your Potential Savings</h2><p>Estimated savings if you cancel every flagged subscription.</p></div></div>
        <div style={{ padding: "24px", borderRadius: "14px", background: "linear-gradient(120deg, #172b43, #173b39)", border: "1px solid #315d5a" }}>
          <p style={{ color: "#a7c9c3", fontSize: "13px", marginBottom: "8px" }}>POTENTIAL YEARLY SAVINGS</p>
          <h1 style={{ fontSize: "clamp(28px, 5vw, 42px)", color: "#4ade80", marginBottom: "8px" }}>{money(potentialMonthlySavings * 12)}</h1>
          <p style={{ color: "#c3d7d2", fontSize: "13px" }}>Approximately {money(potentialMonthlySavings)} per month</p>
        </div>
        <p className="muted" style={{ marginTop: "14px" }}>Savings are estimates based on the monthly equivalent price of flagged services. A subscription may be flagged for more than one reason, but its cost is counted only once. Review each service before making a cancellation decision.</p>
      </section>
      <section className="content-card">
        <div className="section-title"><div><h2>Subscriptions Needing Attention</h2><p>Review the reasons each service has been flagged.</p></div></div>
        {flagged.length ? flagged.map((s) => (
          <div key={s.id} style={{ padding: "18px", marginBottom: "14px", background: "#0a0a0a", border: "1px solid #333333", borderRadius: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "12px" }}>
              <div><h3 style={{ marginBottom: "5px" }}>{s.name}</h3><p className="muted">{s.category} · {s.usage} usage</p></div>
              <div style={{ textAlign: "right" }}><h3>{money(s.monthlyEquivalent)}</h3><p className="muted">per month</p></div>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {s.reasons.map((reason) => <span key={reason} style={{ padding: "7px 11px", borderRadius: "20px", background: "#382b21", color: "#fbbf24", fontSize: "11px", fontWeight: "700" }}>⚠ {reason}</span>)}
            </div>
            <p className="muted" style={{ marginTop: "12px" }}>Potential yearly cost: {money(s.monthlyEquivalent * 12)}</p>
          </div>
        )) : <div className="empty-state">Great! No subscriptions have been flagged. Keep your usage information updated to monitor possible waste.</div>}
      </section>
      <section className="content-card">
        <h2>How Waste Detection Works</h2>
        <div style={{ marginTop: "14px" }}>
          <p className="muted" style={{ marginBottom: "12px" }}><strong style={{ color: "#fbbf24" }}>1. Low Usage:</strong> A subscription is flagged if you mark its usage as Rarely or Never.</p>
          <p className="muted" style={{ marginBottom: "12px" }}><strong style={{ color: "#fbbf24" }}>2. High Cost:</strong> A subscription is flagged if its monthly equivalent cost is more than 1.5 times your average subscription cost.</p>
          <p className="muted"><strong style={{ color: "#4ade80" }}>3. Savings Estimate:</strong> The tool adds the monthly equivalent costs of flagged subscriptions and estimates annual savings by multiplying by 12.</p>
        </div>
        <p className="muted" style={{ marginTop: "18px" }}>This is a decision-support estimate based on the usage and prices you entered. A high price alone does not mean a subscription is wasteful. PayPlan will never cancel a subscription automatically.</p>
      </section>
    </>
  );
}

function BudgetPlanner({ subscriptions, budget, onSaveBudget }) {
  const [budgetInput, setBudgetInput] = useState(String(budget));
  const [message, setMessage] = useState("");

  useEffect(() => setBudgetInput(String(budget)), [budget]);

  const monthlySpending = subscriptions.reduce((sum, s) => sum + monthlyCost(s), 0);
  const yearlySpending = monthlySpending * 12;
  const remaining = budget - monthlySpending;
  const percentage = budget > 0 ? (monthlySpending / budget) * 100 : 0;
  const isOverBudget = monthlySpending > budget;
  const isApproaching = !isOverBudget && percentage >= 80;
  const status = isOverBudget ? "Over Budget" : isApproaching ? "Approaching Limit" : "Within Budget";
  const statusColor = isOverBudget ? "#ef4444" : isApproaching ? "#f59e0b" : "#22c55e";

  function saveBudget(e) {
    e.preventDefault();
    const value = Number(budgetInput);
    if (!Number.isFinite(value) || value <= 0) {
      setMessage("Please enter a valid budget greater than ₹0.");
      return;
    }
    onSaveBudget(value);
    setMessage("Your monthly budget has been saved successfully!");
  }

  return (
    <>
      <div className="page-heading"><div><h1>Subscription Budget Planner</h1><p>Set a monthly spending limit and keep your subscription expenses under control.</p></div></div>
      <div className="stats-grid">
        <StatCard title="Monthly Budget" value={money(budget)} note="Your spending limit" icon="₹" />
        <StatCard title="Monthly Spending" value={money(monthlySpending)} note="Current monthly equivalent" icon="▤" />
        <StatCard title={remaining >= 0 ? "Remaining Budget" : "Amount Over Budget"} value={money(Math.abs(remaining))} note={remaining >= 0 ? "Available to spend" : "Above your spending limit"} icon={remaining >= 0 ? "✓" : "!"} />
        <StatCard title="Budget Used" value={`${Math.round(percentage)}%`} note="Percentage of your monthly budget" icon="◈" />
      </div>
      <section className="content-card">
        <div className="section-title"><div><h2>Set Your Monthly Budget</h2><p>Choose the maximum amount you want to spend on subscriptions each month.</p></div></div>
        <form onSubmit={saveBudget} style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "end" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "9px", flex: "1", minWidth: "220px", color: "#cbd5e1", fontSize: "13px" }}>
            Monthly Budget Amount (₹)
            <input type="number" min="1" step="1" value={budgetInput} onChange={(e) => setBudgetInput(e.target.value)} placeholder="Enter your monthly budget" required style={{ padding: "13px", background: "#0a0a0a", color: "white", border: "1px solid #333333", borderRadius: "8px", fontSize: "14px", width: "100%" }} />
          </label>
          <button type="submit" className="primary-btn">Save Budget</button>
        </form>
        {message && <p style={{ marginTop: "14px", color: message.includes("successfully") ? "#4ade80" : "#f87171", fontSize: "13px" }}>{message}</p>}
      </section>
      <section className="content-card">
        <div className="section-title">
          <div><h2>Your Budget Status</h2><p>Live comparison of your monthly spending and budget.</p></div>
          <span style={{ padding: "8px 13px", borderRadius: "20px", background: `${statusColor}22`, color: statusColor, fontWeight: "700", fontSize: "12px" }}>{status}</span>
        </div>
        <div style={{ padding: "24px", background: "#0a0a0a", border: "1px solid #333333", borderRadius: "14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", marginBottom: "14px" }}>
            <div><p className="muted">Total monthly spending</p><h1 style={{ fontSize: "30px", marginTop: "6px" }}>{money(monthlySpending)}</h1></div>
            <div style={{ textAlign: "right" }}><p className="muted">Monthly budget</p><h2 style={{ marginTop: "6px" }}>{money(budget)}</h2></div>
          </div>
          <div style={{ height: "15px", background: "#262626", borderRadius: "20px", overflow: "hidden" }}><div style={{ width: `${Math.min(percentage, 100)}%`, height: "100%", background: statusColor, borderRadius: "20px", transition: "width 0.3s ease" }} /></div>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginTop: "12px" }}>
            <span className="muted">{Math.round(percentage)}% used</span>
            <span style={{ color: statusColor, fontWeight: "700", fontSize: "13px" }}>{remaining >= 0 ? `${money(remaining)} remaining` : `${money(Math.abs(remaining))} over budget`}</span>
          </div>
        </div>
        <div style={{ marginTop: "18px", padding: "17px", borderRadius: "12px", background: isOverBudget ? "#3b2028" : isApproaching ? "#382e1d" : "#17352c", border: `1px solid ${statusColor}66` }}>
          <h3 style={{ color: statusColor, marginBottom: "7px" }}>{isOverBudget ? "You have exceeded your budget!" : isApproaching ? "You are approaching your budget limit." : "You are within your monthly budget!"}</h3>
          <p style={{ color: "#cbd5e1", fontSize: "13px", lineHeight: "1.6" }}>{isOverBudget ? `Your subscriptions exceed your monthly budget by ${money(Math.abs(remaining))}. Review your subscriptions to reduce spending.` : isApproaching ? `You have used ${Math.round(percentage)}% of your budget. Only ${money(remaining)} remains. Keep an eye on new subscriptions.` : `You still have ${money(remaining)} available this month. Your subscription spending is under control.`}</p>
        </div>
      </section>
      <section className="content-card">
        <div className="section-title"><div><h2>Subscription Spending Breakdown</h2><p>Each subscription's monthly equivalent cost.</p></div></div>
        {subscriptions.length ? subscriptions.map((s) => {
          const cost = monthlyCost(s);
          const share = monthlySpending > 0 ? (cost / monthlySpending) * 100 : 0;
          return <div key={s.id} style={{ padding: "15px 0", borderBottom: "1px solid #262626" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", marginBottom: "9px" }}>
              <div><strong>{s.name}</strong><p className="muted" style={{ marginTop: "4px" }}>{s.billing} billing · {s.category}</p></div>
              <strong>{money(cost)}/month</strong>
            </div>
            <div style={{ height: "7px", background: "#262626", borderRadius: "20px", overflow: "hidden" }}><div style={{ width: `${share}%`, height: "100%", background: "#818cf8", borderRadius: "20px" }} /></div>
          </div>;
        }) : <div className="empty-state">Add subscriptions to see your spending breakdown.</div>}
      </section>
      <section className="content-card">
        <h2>Monthly and Yearly Spending</h2>
        <div className="stats-grid" style={{ marginTop: "18px" }}>
          <StatCard title="Monthly Equivalent" value={money(monthlySpending)} note="Current subscription spending" icon="₹" />
          <StatCard title="Estimated Yearly Spending" value={money(yearlySpending)} note="Monthly spending multiplied by 12" icon="▤" />
        </div>
        <p className="muted" style={{ marginTop: "12px" }}>Yearly spending is an estimate based on your current monthly equivalent subscription costs. Yearly subscriptions are divided by 12 for this comparison.</p>
      </section>
      <section className="content-card">
        <h2>How Budget Planner Works</h2>
        <p className="muted" style={{ marginTop: "12px", lineHeight: "1.7" }}>Set your preferred monthly subscription budget. PayPlan compares it with the monthly equivalent cost of all your tracked subscriptions.</p>
        <p className="muted" style={{ marginTop: "10px" }}><strong style={{ color: "#22c55e" }}>Below 80%:</strong> Within Budget</p>
        <p className="muted" style={{ marginTop: "8px" }}><strong style={{ color: "#f59e0b" }}>80% to 100%:</strong> Approaching Limit</p>
        <p className="muted" style={{ marginTop: "8px" }}><strong style={{ color: "#ef4444" }}>Above 100%:</strong> Over Budget</p>
        <p className="muted" style={{ marginTop: "14px" }}>Your budget is saved separately in your browser. PayPlan does not make payments or cancel subscriptions automatically.</p>
      </section>
    </>
  );
}

function UsageTracker({ subscriptions }) {
  const [records, setRecords] = useState(() => {
    try { return JSON.parse(localStorage.getItem(USAGE_STORAGE_KEY) || "{}"); }
    catch { return {}; }
  });

  const week = getCurrentWeek();
  useUsageUpdates(setRecords);

  useEffect(() => {
    try { localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(records)); }
    catch (error) { console.error("Could not save weekly usage records:", error); }
  }, [records]);

  const weekEndString = [
    week.sunday.getFullYear(),
    String(week.sunday.getMonth() + 1).padStart(2, "0"),
    String(week.sunday.getDate()).padStart(2, "0"),
  ].join("-");

  const weekLabel = `${formatDate(week.key)} – ${formatDate(weekEndString)}`;

  const trackedItems = subscriptions.map((subscription) => {
    const recordKey = `${subscription.id}_${week.key}`;
    const days = records[recordKey];
    return { ...subscription, recordKey, days: days === undefined ? null : Number(days) };
  });

  const completed = trackedItems.filter((item) => item.days !== null);
  const trackedCount = completed.length;
  const averageDays = trackedCount ? completed.reduce((sum, item) => sum + item.days, 0) / trackedCount : 0;
  const highUsage = completed.filter((item) => item.days >= 5).length;
  const lowUsage = completed.filter((item) => item.days <= 2).length;
  const completion = subscriptions.length ? (trackedCount / subscriptions.length) * 100 : 0;

  function updateUsage(recordKey, value) {
    setRecords((current) => ({ ...current, [recordKey]: Number(value) }));
  }

  function usageStatus(days) {
    if (days === null) return { label: "Not tracked", color: "#94a3b8" };
    if (days <= 2) return { label: "Low usage", color: "#f87171" };
    if (days <= 4) return { label: "Moderate usage", color: "#fbbf24" };
    return { label: "High usage", color: "#4ade80" };
  }

  return (
    <>
      <div className="page-heading"><div><h1>Weekly Usage Tracker</h1><p>Record how many days you use each subscription and understand which services give you value.</p></div></div>
      <section className="content-card">
        <div className="section-title">
          <div><h2>This Week's Tracking Period</h2><p>Current week: Monday to Sunday</p></div>
          <span style={{ padding: "9px 13px", borderRadius: "20px", background: "#24234a", color: "#a5b4fc", fontSize: "12px", fontWeight: "700" }}>{weekLabel}</span>
        </div>
        <p className="muted">Manually select how many days you used each subscription during this week. Your entries are saved automatically.</p>
      </section>
      <ScreenTimeValue subscriptions={subscriptions} records={records} setRecords={setRecords} />
      <div className="stats-grid">
        <StatCard title="Tracked Subscriptions" value={`${trackedCount}/${subscriptions.length}`} note="Services recorded this week" icon="▣" />
        <StatCard title="Average Usage" value={`${averageDays.toFixed(1)} days`} note="Average days used per tracked service" icon="◷" />
        <StatCard title="High Usage" value={highUsage} note="Used 5 to 7 days" icon="✓" />
        <StatCard title="Low Usage" value={lowUsage} note="Used 0 to 2 days" icon="!" />
      </div>
      <section className="content-card">
        <div className="section-title"><div><h2>Weekly Tracking Progress</h2><p>Percentage of subscriptions for which you have entered usage.</p></div><strong style={{ color: "#a5b4fc", fontSize: "20px" }}>{Math.round(completion)}%</strong></div>
        <div style={{ height: "12px", background: "#262626", borderRadius: "20px", overflow: "hidden" }}><div style={{ width: `${completion}%`, height: "100%", background: "linear-gradient(90deg, #818cf8, #22c55e)", borderRadius: "20px", transition: "width 0.3s ease" }} /></div>
        <p className="muted" style={{ marginTop: "10px" }}>{trackedCount} of {subscriptions.length} subscriptions tracked this week.</p>
      </section>
      <section className="content-card">
        <div className="section-title"><div><h2>Record Subscription Usage</h2><p>Select the number of days you used each service this week.</p></div></div>
        {trackedItems.length ? trackedItems.map((item) => {
          const status = usageStatus(item.days);
          const percentage = item.days === null ? 0 : (item.days / 7) * 100;
          return (
            <div key={item.id} style={{ padding: "18px", marginBottom: "14px", background: "#0a0a0a", border: "1px solid #333333", borderRadius: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "15px" }}>
                <div><h3 style={{ marginBottom: "5px" }}>{item.name}</h3><p className="muted">{item.category} · {money(monthlyCost(item))}/month</p></div>
                <span style={{ padding: "7px 11px", borderRadius: "20px", background: `${status.color}20`, color: status.color, fontSize: "11px", fontWeight: "700" }}>{status.label}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: "7px", flex: "1", minWidth: "180px", color: "#cbd5e1", fontSize: "12px" }}>
                  Days used this week
                  <select value={item.days === null ? "" : String(item.days)} onChange={(e) => updateUsage(item.recordKey, e.target.value)} style={{ padding: "11px", background: "#141414", color: "white", border: "1px solid #333333", borderRadius: "8px", fontSize: "13px", width: "100%" }}>
                    <option value="" disabled>Select days used</option>
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((day) => <option key={day} value={day}>{day} {day === 1 ? "day" : "days"}</option>)}
                  </select>
                </label>
                <div style={{ minWidth: "100px", textAlign: "right" }}><p className="muted" style={{ fontSize: "11px" }}>Weekly usage</p><h2 style={{ color: status.color, marginTop: "5px" }}>{item.days === null ? "—" : `${Math.round(percentage)}%`}</h2></div>
              </div>
              <div style={{ height: "9px", background: "#262626", borderRadius: "20px", overflow: "hidden", marginTop: "15px" }}><div style={{ width: `${percentage}%`, height: "100%", background: status.color, borderRadius: "20px", transition: "width 0.3s ease" }} /></div>
              <p className="muted" style={{ fontSize: "11px", marginTop: "8px" }}>{item.days === null ? "Enter your usage to start tracking this service." : `${item.days} out of 7 days used this week.`}</p>
            </div>
          );
        }) : <div className="empty-state">No subscriptions available. Add a subscription first to start tracking usage.</div>}
      </section>
      <section className="content-card">
        <div className="section-title"><div><h2>Weekly Usage Overview</h2><p>Compare how frequently you use your subscriptions.</p></div></div>
        {completed.length ? completed.map((item) => {
          const percentage = (item.days / 7) * 100;
          const status = usageStatus(item.days);
          return <div className="bar-row" key={item.id}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}><strong>{item.name}</strong><span style={{ color: status.color }}>{item.days}/7 days · {Math.round(percentage)}%</span></div>
            <div className="bar-track"><div className="bar-fill" style={{ width: `${percentage}%`, background: status.color }} /></div>
          </div>;
        }) : <div className="empty-state">Your weekly chart will appear here after you record usage.</div>}
      </section>
      <section className="content-card">
        <h2>How Usage Tracker Works</h2>
        <div style={{ marginTop: "15px" }}>
          <p className="muted" style={{ marginBottom: "12px" }}><strong style={{ color: "#f87171" }}>0–2 days: Low Usage</strong> — Consider whether you are getting enough value from the subscription.</p>
          <p className="muted" style={{ marginBottom: "12px" }}><strong style={{ color: "#fbbf24" }}>3–4 days: Moderate Usage</strong> — You use this service regularly, but there may be room to get more value.</p>
          <p className="muted"><strong style={{ color: "#4ade80" }}>5–7 days: High Usage</strong> — You use this service frequently.</p>
        </div>
        <p className="muted" style={{ marginTop: "18px" }}>Usage is entered manually; PayPlan does not automatically detect activity inside other apps. Your weekly records are saved separately in your browser, and each new week gets a fresh tracking record.</p>
      </section>
    </>
  );
}

// NEW FEATURE: SUBSCRIPTION PAYMENT TRACKER
function PaymentTracker({ subscriptions }) {
  const [payments, setPayments] = useState(loadPayments);
  const [selectedId, setSelectedId] = useState(null);
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify(payments));
    } catch (error) {
      console.error("Could not save payment records:", error);
    }
  }, [payments]);

  function currentPayment(subscription) {
    return payments.find((p) =>
      String(p.subscriptionId) === String(subscription.id) &&
      p.cycleDate === subscription.renewalDate
    );
  }

  function getPaymentStatus(subscription) {
    if (currentPayment(subscription)) {
      return { label: "Paid", color: "#4ade80" };
    }
    if (!subscription.renewalDate) {
      return { label: "Date not set", color: "#94a3b8" };
    }
    const days = getDaysLeft(subscription.renewalDate);
    if (days < 0) return { label: "Overdue", color: "#f87171" };
    return { label: "Pending", color: "#fbbf24" };
  }

  const paidItems = subscriptions.filter((s) => getPaymentStatus(s).label === "Paid");
  const pendingItems = subscriptions.filter((s) => getPaymentStatus(s).label === "Pending");
  const overdueItems = subscriptions.filter((s) => getPaymentStatus(s).label === "Overdue");

  const paidTotal = paidItems.reduce((sum, s) => {
    const record = currentPayment(s);
    return sum + Number(record?.amount || s.price);
  }, 0);

  const pendingTotal = pendingItems.reduce((sum, s) => sum + Number(s.price), 0);
  const overdueTotal = overdueItems.reduce((sum, s) => sum + Number(s.price), 0);

  function openPaymentForm(subscription) {
    setSelectedId(subscription.id);
    setPaymentAmount(String(subscription.price));
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setPaymentMethod("UPI");
    setMessage("");
  }

  function savePayment(e) {
    e.preventDefault();
    const subscription = subscriptions.find((s) => String(s.id) === String(selectedId));
    if (!subscription) return;

    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setMessage("Please enter a valid payment amount.");
      return;
    }
    if (!paymentDate) {
      setMessage("Please select the payment date.");
      return;
    }

    const record = {
      id: Date.now(),
      subscriptionId: subscription.id,
      subscriptionName: subscription.name,
      cycleDate: subscription.renewalDate || paymentDate.slice(0, 7),
      amount,
      paidDate: paymentDate,
      method: paymentMethod,
    };

    setPayments((current) => [...current, record]);
    setSelectedId(null);
    setMessage(`${subscription.name} payment recorded successfully.`);
  }

  function undoPayment(subscription) {
    const record = currentPayment(subscription);
    if (!record) return;
    if (window.confirm(`Remove the payment record for ${subscription.name}?`)) {
      setPayments((current) => current.filter((p) => p.id !== record.id));
    }
  }

  const history = [...payments].sort((a, b) => b.paidDate.localeCompare(a.paidDate));

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Subscription Payment Tracker</h1>
          <p>Record subscription payments, monitor pending bills and view your payment history.</p>
        </div>
      </div>

      {message && (
        <section className="content-card">
          <p style={{ color: "#4ade80", fontSize: "13px" }}>{message}</p>
        </section>
      )}

      <div className="stats-grid">
        <StatCard title="Total Paid" value={money(paidTotal)} note={`${paidItems.length} subscriptions marked paid`} icon="✓" />
        <StatCard title="Pending Payments" value={money(pendingTotal)} note={`${pendingItems.length} upcoming payments`} icon="◷" />
        <StatCard title="Overdue Payments" value={money(overdueTotal)} note={`${overdueItems.length} overdue subscriptions`} icon="!" />
        <StatCard title="Payment Records" value={payments.length} note="Total recorded transactions" icon="▤" />
      </div>

      <section className="content-card">
        <div className="section-title">
          <div>
            <h2>Subscription Payment Status</h2>
            <p>Payment status is based on the next renewal date saved for each subscription.</p>
          </div>
        </div>

        {subscriptions.length ? subscriptions.map((s) => {
          const status = getPaymentStatus(s);
          const record = currentPayment(s);
          const days = getDaysLeft(s.renewalDate);

          return (
            <div key={s.id} style={{
              padding: "18px",
              marginBottom: "14px",
              background: "#0a0a0a",
              border: "1px solid #333333",
              borderRadius: "12px",
            }}>
              <div style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap",
              }}>
                <div>
                  <h3 style={{ marginBottom: "5px" }}>{s.name}</h3>
                  <p className="muted">{s.category} · {s.billing} billing</p>
                  <p className="muted" style={{ marginTop: "5px" }}>
                    Renewal date: {formatDate(s.renewalDate)}
                  </p>
                </div>

                <div style={{ textAlign: "right" }}>
                  <h2 style={{ marginBottom: "7px" }}>{money(record?.amount || s.price)}</h2>
                  <span style={{
                    padding: "7px 12px",
                    borderRadius: "20px",
                    background: `${status.color}20`,
                    color: status.color,
                    fontSize: "11px",
                    fontWeight: "700",
                  }}>
                    {status.label}
                  </span>
                </div>
              </div>

              {record && (
                <p className="muted" style={{ marginTop: "12px" }}>
                  Paid on {formatDate(record.paidDate)} · {record.method}
                </p>
              )}

              {!record && s.renewalDate && (
                <p className="muted" style={{ marginTop: "12px" }}>
                  {days < 0
                    ? `Payment overdue by ${Math.abs(days)} day(s).`
                    : days === 0
                      ? "Payment is due today."
                      : `Payment due in ${days} day(s).`}
                </p>
              )}

              <div style={{ display: "flex", gap: "9px", flexWrap: "wrap", marginTop: "15px" }}>
                {!record ? (
                  <button className="primary-btn" onClick={() => openPaymentForm(s)}>
                    + Mark as Paid
                  </button>
                ) : (
                  <button className="delete-btn" onClick={() => undoPayment(s)}>
                    Undo Payment
                  </button>
                )}
              </div>

              {selectedId === s.id && (
                <form onSubmit={savePayment} style={{
                  marginTop: "18px",
                  padding: "17px",
                  background: "#141414",
                  border: "1px solid #333333",
                  borderRadius: "10px",
                }}>
                  <h3 style={{ marginBottom: "15px" }}>Record Payment — {s.name}</h3>

                  <div style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                    gap: "13px",
                  }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: "7px", color: "#cbd5e1", fontSize: "12px" }}>
                      Amount Paid (₹)
                      <input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} required style={{ padding: "11px", background: "#0a0a0a", color: "white", border: "1px solid #333333", borderRadius: "8px" }} />
                    </label>

                    <label style={{ display: "flex", flexDirection: "column", gap: "7px", color: "#cbd5e1", fontSize: "12px" }}>
                      Payment Date
                      <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} required style={{ padding: "11px", background: "#0a0a0a", color: "white", border: "1px solid #333333", borderRadius: "8px" }} />
                    </label>

                    <label style={{ display: "flex", flexDirection: "column", gap: "7px", color: "#cbd5e1", fontSize: "12px" }}>
                      Payment Method
                      <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} style={{ padding: "11px", background: "#0a0a0a", color: "white", border: "1px solid #333333", borderRadius: "8px" }}>
                        <option>UPI</option>
                        <option>Credit Card</option>
                        <option>Debit Card</option>
                        <option>Net Banking</option>
                        <option>Wallet</option>
                        <option>Cash</option>
                        <option>Other</option>
                      </select>
                    </label>
                  </div>

                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "16px" }}>
                    <button type="submit" className="primary-btn">Save Payment</button>
                    <button type="button" className="delete-btn" onClick={() => setSelectedId(null)}>Cancel</button>
                  </div>
                </form>
              )}
            </div>
          );
        }) : (
          <div className="empty-state">Add subscriptions first to start tracking payments.</div>
        )}
      </section>

      <section className="content-card">
        <div className="section-title">
          <div>
            <h2>Payment History</h2>
            <p>All payments recorded in PayPlan.</p>
          </div>
        </div>

        {history.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>SERVICE</th>
                  <th>AMOUNT</th>
                  <th>PAYMENT DATE</th>
                  <th>METHOD</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {history.map((payment) => (
                  <tr key={payment.id}>
                    <td><strong>{payment.subscriptionName}</strong></td>
                    <td>{money(payment.amount)}</td>
                    <td>{formatDate(payment.paidDate)}</td>
                    <td>{payment.method}</td>
                    <td><span style={{ color: "#4ade80", fontWeight: "700" }}>Paid</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">No payments recorded yet. Use the Mark as Paid button to add your first payment.</div>
        )}
      </section>

      <section className="content-card">
        <h2>How Payment Tracker Works</h2>
        <p className="muted" style={{ marginTop: "12px", lineHeight: "1.7" }}>
          PayPlan compares each subscription's next renewal date with the payment records you enter. A payment is marked as paid when you record it for that renewal cycle. Unpaid subscriptions with future renewal dates are Pending; unpaid subscriptions with past renewal dates are Overdue.
        </p>
        <p className="muted" style={{ marginTop: "12px" }}>
          When a subscription renews, update its next renewal date in My Subscriptions. The previous payment remains in your history. Payment information is entered manually; PayPlan does not connect to your bank, verify transactions, or make payments.
        </p>
      </section>
    </>
  );
}

function Compare({ subscriptions }) {
  const [firstId, setFirstId] = useState("");
  const [secondId, setSecondId] = useState("");
  const first = subscriptions.find((s) => String(s.id) === firstId);
  const second = subscriptions.find((s) => String(s.id) === secondId);

  return (
    <>
      <div className="page-heading"><div><h1>Compare Plans</h1><p>Compare two subscriptions to understand their costs and usage.</p></div></div>
      <section className="content-card">
        <div className="section-title"><div><h2>Select Subscriptions</h2><p>Choose two services to compare.</p></div></div>
        <div className="compare-selects">
          <label>First Subscription<select value={firstId} onChange={(e) => setFirstId(e.target.value)}><option value="">Select subscription</option>{subscriptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Second Subscription<select value={secondId} onChange={(e) => setSecondId(e.target.value)}><option value="">Select subscription</option>{subscriptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>
        {first && second && first.id !== second.id ? (
          <div className="compare-grid">
            {[first, second].map((s) => <div className="compare-card" key={s.id}><h2>{s.name}</h2><h1>{money(s.price)}</h1><p>Category: {s.category}</p><p>Billing: {s.billing}</p><p>Usage: {s.usage}</p><p>Monthly equivalent: {money(monthlyCost(s))}</p><p>Renewal: {formatDate(s.renewalDate)}</p></div>)}
          </div>
        ) : <p className="empty-state">Select two different subscriptions to compare them.</p>}
      </section>
      <section className="content-card"><div className="section-title"><div><h2>All Subscription Costs</h2><p>Overview of every tracked service</p></div></div><SubscriptionTable subscriptions={subscriptions} /></section>
    </>
  );
}

function Settings() {
  return (
    <>
      <div className="page-heading"><div><h1>Settings</h1><p>Manage your PayPlan application information.</p></div></div>
      <section className="content-card">
        <h2>Application Settings</h2>
        <div className="settings-row"><strong>Application Name</strong><span>PayPlan Subscription Planner</span></div>
        <div className="settings-row"><strong>Version</strong><span>1.0</span></div>
        <div className="settings-row"><strong>Data Storage</strong><span>Browser Local Storage</span></div>
        <div className="settings-row"><strong>Renewal Reminders</strong><span>Available in Renewal Tracker</span></div>
        <div className="settings-row"><strong>Budget Planner</strong><span>Monthly budget saved in your browser</span></div>
        <div className="settings-row"><strong>Usage Tracker</strong><span>Weekly usage records saved in your browser</span></div>
        <div className="settings-row"><strong>Payment Tracker</strong><span>Payment records saved in your browser</span></div>
      </section>
    </>
  );
}

// gmailService: how Gmail is reached (your backend on PC, or Claude when hosted there)
// headerExtra: your name, Account Settings and Logout, shown in the header
function App({ gmailService, headerExtra }) {
  const [subscriptions, setSubscriptions] = useState(loadSubscriptions);
  const [budget, setBudget] = useState(loadBudget);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(subscriptions));
  }, [subscriptions]);
  useEffect(() => {
  function handleGmailImport(event) {
    const importedSubscriptions = event.detail || [];

    if (!Array.isArray(importedSubscriptions) || importedSubscriptions.length === 0) {
      return;
    }

    setSubscriptions((current) => {
      const existingNames = new Set(
        current.map((s) => s.name.trim().toLowerCase())
      );

      const newSubscriptions = importedSubscriptions.filter((item) => {
        const name = item.name?.trim().toLowerCase();

        if (!name || existingNames.has(name)) {
          return false;
        }

        existingNames.add(name);
        return true;
      });

      return [...current, ...newSubscriptions];
    });
  }

  window.addEventListener("decivio-import-subscriptions", handleGmailImport);

  return () => {
    window.removeEventListener("decivio-import-subscriptions", handleGmailImport);
  };
}, []);

  

  useEffect(() => {
    localStorage.setItem(BUDGET_STORAGE_KEY, String(budget));
  }, [budget]);

  function openAdd() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(subscription) {
    setEditing(subscription);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
  }

  function saveSubscription(item) {
    if (editing) {
      setSubscriptions((current) => current.map((s) => s.id === item.id ? { ...s, ...item } : s));
    } else {
      setSubscriptions((current) => [...current, item]);
    }
    closeForm();
  }

  function deleteSubscription(id) {
    if (window.confirm("Are you sure you want to delete this subscription?")) {
      setSubscriptions((current) => current.filter((s) => s.id !== id));
    }
  }

  return (
    <BrowserRouter>
      <AppLayout
        subscriptions={subscriptions}
        budget={budget}
        onSaveBudget={setBudget}
        formOpen={formOpen}
        editing={editing}
        onAdd={openAdd}
        onEdit={openEdit}
        onDelete={deleteSubscription}
        onSave={saveSubscription}
        onCloseForm={closeForm}
        gmailService={gmailService}
        headerExtra={headerExtra}
      />
    </BrowserRouter>
  );
}

export default App;
