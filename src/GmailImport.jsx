import React, { useEffect, useState } from "react";
import DetectedSubscriptionsPanel from "./DetectedSubscriptionsPanel";
import GmailSubscriptionReport from "./GmailSubscriptionReport";

/*
 * PAYPLAN - "Gmail Import" page
 *
 * Everything Gmail lives here (it used to sit in the top bar):
 *   1. connection status, Connect / Disconnect
 *   2. Scan Gmail, with the result of the last scan
 *   3. the detected subscriptions, ready to add
 *
 * `service` does the actual Gmail work: on your PC it calls your backend
 * (gmailBackendService.js); the Claude-hosted version passes its own.
 */

const LAST_SCAN_KEY = "decivio-gmail-last-scan";

function loadLastScan() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_SCAN_KEY) || "null");
    return saved && Array.isArray(saved.subscriptions) ? saved : null;
  } catch {
    return null;
  }
}

function saveLastScan(scan) {
  try {
    localStorage.setItem(LAST_SCAN_KEY, JSON.stringify(scan));
  } catch {
    // the scan still shows; it just won't be remembered
  }
}

const STATE_TEXT = {
  checking: { text: "Checking…", color: "#94a3b8" },
  connected: { text: "Connected", color: "#4ade80" },
  disconnected: { text: "Not connected", color: "#fbbf24" },
  ask: { text: "Ready: Claude asks you to allow Gmail on your first scan", color: "#a5b4fc" },
  missing: { text: "Gmail isn't connected to your Claude account", color: "#fbbf24" },
  reauth: { text: "Gmail connection expired", color: "#f87171" },
  unavailable: { text: "Gmail isn't available here", color: "#f87171" },
  later: { text: "Coming soon on this website", color: "#fbbf24" },
  error: { text: "Couldn't check the connection", color: "#f87171" }
};

const BUTTON = {
  color: "#ffffff",
  border: "none",
  borderRadius: "8px",
  padding: "11px 16px",
  fontWeight: "600",
  fontSize: "14px"
};

function formatWhen(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function GmailImport({ service, subscriptions = [] }) {
  const [status, setStatus] = useState({ state: service ? "checking" : "unavailable", email: "" });
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const [lastScan, setLastScan] = useState(loadLastScan);
  const [selected, setSelected] = useState([]);

  useEffect(() => {
    if (!service) return undefined;
    let alive = true;
    const redirectMessage = service.readRedirectResult ? service.readRedirectResult() : null;
    if (redirectMessage) setMessage(redirectMessage);
    service.status()
      .then((result) => {
        if (alive) setStatus(result);
      })
      .catch((error) => {
        if (!alive) return;
        setStatus({ state: "error", email: "" });
        setMessage(service.errorMessage(error));
      });
    return () => {
      alive = false;
    };
  }, [service]);

  async function handleConnect() {
    setBusy("connect");
    setMessage("");
    try {
      const result = await service.connect(status);
      if (result && result.message) setMessage(result.message);
      if (result && result.state) setStatus((current) => ({ ...current, state: result.state, email: result.email || current.email }));
    } catch (error) {
      setMessage(service.errorMessage(error));
    } finally {
      setBusy("");
    }
  }

  async function handleDisconnect() {
    setBusy("disconnect");
    setMessage("");
    try {
      await service.disconnect();
      setStatus({ state: "disconnected", email: "" });
      setMessage("Gmail disconnected successfully.");
    } catch (error) {
      setMessage(service.errorMessage(error));
    } finally {
      setBusy("");
    }
  }

  async function handleScan() {
    setBusy("scan");
    setMessage("");
    setProgress("Searching Gmail…");
    try {
      const result = await service.scan((done, total) => setProgress(`Reading emails ${done}/${total}…`));
      const scan = { ...result, at: new Date().toISOString() };
      saveLastScan(scan);
      setLastScan(scan);
      setSelected([]);
      setStatus((current) => ({ ...current, state: "connected" }));
      const found = result.subscriptions.length;
      setMessage(
        `Gmail scan completed successfully! Found ${found} subscription${found === 1 ? "" : "s"} in ${result.scannedEmails} emails` +
          (result.skippedCount ? ` (${result.skippedCount} adverts, OTPs and other emails skipped).` : ".") +
          (result.failedThreads ? ` ${result.failedThreads} email(s) couldn't be read.` : "")
      );
    } catch (error) {
      // The Gmail connection ran out (website version): show Connect Gmail again
      if (error && error.code === "expired") setStatus({ state: "disconnected", email: "" });
      setMessage(service.errorMessage(error));
    } finally {
      setBusy("");
      setProgress("");
    }
  }

  const state = STATE_TEXT[status.state] || STATE_TEXT.error;
  const connected = status.state === "connected";
  const canConnect = service && !busy && ["disconnected", "ask", "missing", "reauth", "error"].includes(status.state);
  const canScan = service && !busy && ["connected", "ask"].includes(status.state);
  const found = lastScan ? lastScan.subscriptions.length : 0;

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Gmail Import</h1>
          <p>Find the subscriptions you pay for in your Gmail and add them in one click.</p>
        </div>
      </div>

      {message && (
        <div
          role="status"
          style={{ position: "sticky", top: "96px", zIndex: 5, marginBottom: "18px", padding: "13px 16px", background: "#1a1a1a", border: "1px solid #333333", borderRadius: "10px", fontSize: "13px", display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center" }}
        >
          <span>{message}</span>
          <button
            type="button"
            onClick={() => setMessage("")}
            style={{ background: "transparent", border: "none", color: "#a5b4fc", cursor: "pointer" }}
          >
            Close
          </button>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "18px" }}>
        <section className="content-card" style={{ marginBottom: 0 }}>
          <h2>1. Gmail Connection</h2>
          <p className="muted" style={{ marginTop: "6px" }}>PayPlan only reads your email. It never sends, deletes or changes anything.</p>

          <div style={{ display: "flex", alignItems: "center", gap: "10px", margin: "18px 0", flexWrap: "wrap" }}>
            <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: state.color, flex: "none" }} />
            <strong style={{ color: state.color }}>{state.text}</strong>
            {connected && status.email && <span className="muted">· {status.email}</span>}
          </div>
          {status.note && <p className="muted" style={{ marginBottom: "14px", fontSize: "13px" }}>{status.note}</p>}

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            {!connected && status.state !== "later" && (
              <button
                type="button"
                onClick={handleConnect}
                disabled={!canConnect}
                style={{ ...BUTTON, background: "#dc7b24", cursor: canConnect ? "pointer" : "default", opacity: canConnect ? 1 : 0.6 }}
              >
                {busy === "connect" ? "Please wait…" : status.state === "reauth" ? "Reconnect Gmail" : "Connect Gmail"}
              </button>
            )}
            {connected && service && service.canDisconnect && (
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={Boolean(busy)}
                style={{ ...BUTTON, background: "#374151", cursor: busy ? "default" : "pointer" }}
              >
                {busy === "disconnect" ? "Please wait…" : "Disconnect Gmail"}
              </button>
            )}
            {connected && service && !service.canDisconnect && (
              <p className="muted" style={{ fontSize: "12px" }}>To disconnect, go to claude.ai → Settings → Connectors.</p>
            )}
          </div>
        </section>

        <section className="content-card" style={{ marginBottom: 0 }}>
          <h2>2. Scan for Subscriptions</h2>
          <p className="muted" style={{ marginTop: "6px" }}>
            Looks for real payment, renewal and subscription emails from the last year. Adverts, newsletters, OTPs and one-time orders are skipped.
          </p>

          {/* Website version before Gmail is set up: no button that can't work */}
          {status.state !== "later" && (
            <button
              type="button"
              onClick={handleScan}
              disabled={!canScan}
              style={{ ...BUTTON, marginTop: "18px", background: "#2563eb", cursor: canScan ? "pointer" : "default", opacity: canScan || progress ? 1 : 0.6 }}
            >
              {progress || "Scan Gmail"}
            </button>
          )}

          <p className="muted" style={{ marginTop: "14px", fontSize: "12px" }}>
            {lastScan
              ? `Last scan ${formatWhen(lastScan.at)}: ${found} subscription${found === 1 ? "" : "s"} found in ${lastScan.scannedEmails} emails${lastScan.skippedCount ? `, ${lastScan.skippedCount} skipped` : ""}.`
              : status.state === "later"
                ? "Scanning switches on here as soon as Gmail is set up for this website."
                : connected || status.state === "ask"
                  ? "No scan yet. Press Scan Gmail to start."
                  : "Connect Gmail first, then scan."}
          </p>
        </section>
      </div>

      {lastScan && lastScan.subscriptions.length > 0 && (
        <GmailSubscriptionReport detected={lastScan.subscriptions} appSubscriptions={subscriptions} onMessage={setMessage} />
      )}

      <section className="content-card" style={{ marginTop: "18px" }}>
        <div className="section-title">
          <div>
            <h2>3. Detected Subscriptions</h2>
            <p>Tick the ones you pay for, then press Add Selected Subscriptions. They go to My Subscriptions with their price, billing cycle and renewal date.</p>
          </div>
        </div>
        {lastScan && lastScan.subscriptions.length > 0 ? (
          <DetectedSubscriptionsPanel
            inline
            detectedSubscriptions={lastScan.subscriptions}
            selectedSubscriptions={selected}
            setSelectedSubscriptions={setSelected}
            onMessage={setMessage}
          />
        ) : (
          <div className="empty-state">
            {lastScan ? "The last scan found no subscriptions." : "Your detected subscriptions will appear here after a scan."}
          </div>
        )}
      </section>
    </>
  );
}
