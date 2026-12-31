import React, { useEffect, useState } from "react";
import App from "../src/App";
import Auth from "../src/Auth";
import ProfileSettings from "../src/ProfileSettings";
import { closeAccountData, connectClaude, onStorageChange, openAccountData, writeValue } from "./storage";
import { claudeAccountService, endSession, restoreSession } from "./accounts";
import { SITE, createGmailService } from "./site";

/*
 * The wrapper for the Claude-hosted version and the website version. It plays
 * the part AuthGate.jsx plays on your PC: Register / Login / Logout with
 * PayPlan accounts, each account's data saved separately, and the Gmail
 * Import page. What differs between the two (where data is saved, how Gmail
 * is read) comes from site.js: claude-web/site.js or web/site.js.
 */

const gmailService = createGmailService();

// A Claude page can't show the browser's "Are you sure?" box, so a delete
// happens at once and offers Undo instead.
let armedUndo = null;
let showToast = () => {};
window.confirm = (text) => {
  const t = String(text || "");
  armedUndo = {
    at: Date.now(),
    label: /payment record/i.test(t) ? "Payment record removed." : /delete/i.test(t) ? "Subscription deleted." : "Done."
  };
  return true;
};
window.alert = (text) => showToast(String(text || ""));

const SAVE_TEXT = {
  loading: "Loading…",
  saved: "✓ Saved",
  saving: "Saving…",
  offline: "Not saved",
  unreachable: "Not saved",
  error: "Save failed"
};

const SAVE_HELP = {
  offline: SITE.offlineHelp,
  unreachable: "Your saved data couldn't be loaded just now, so nothing is saved this visit (to protect what you saved before). Reload the page to try again.",
  error: "A change couldn't be saved. Check your connection; your next change will try again."
};

const NO_STORAGE = SITE.noStorage;

export default function ArtifactGate() {
  const [phase, setPhase] = useState("starting");
  const [account, setAccount] = useState(null);
  const [notice, setNotice] = useState(null);
  const [saveState, setSaveState] = useState("loading");
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState(null);
  const [appKey, setAppKey] = useState(0);
  const [profileOpen, setProfileOpen] = useState(false);

  showToast = setMessage;

  function onSaveStatus(state) {
    setSaveState(state);
    if (SAVE_HELP[state]) setMessage(SAVE_HELP[state]);
  }

  async function enterApp(user) {
    setSaveState("loading");
    await openAccountData(user.id, onSaveStatus);
    setAccount(user);
    setAppKey((k) => k + 1);
    setPhase("app");
  }

  // Start: connect to Claude storage, then reopen a login that is still valid
  useEffect(() => {
    let alive = true;
    (async () => {
      const info = await connectClaude();
      if (!alive) return;
      if (!info.db || !info.uid) {
        setNotice({ type: "info", text: NO_STORAGE });
        setPhase("auth");
        return;
      }
      try {
        const result = await restoreSession();
        if (!alive) return;
        if (result.user) {
          await enterApp(result.user);
          return;
        }
        if (result.expired) setNotice({ type: "info", text: "Your session has expired. Please log in again." });
      } catch {
        setNotice({ type: "error", text: "Couldn't reach your saved accounts just now. Reload the page to try again." });
      }
      if (alive) setPhase("auth");
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Undo for deletes
  useEffect(() => {
    return onStorageChange((key, value, previous) => {
      if (armedUndo && Date.now() - armedUndo.at < 2500 && previous !== null) {
        setUndo({ key, previous, label: armedUndo.label });
        armedUndo = null;
      }
    });
  }, []);
  useEffect(() => {
    if (!undo) return undefined;
    const timer = setTimeout(() => setUndo(null), 12000);
    return () => clearTimeout(timer);
  }, [undo]);

  async function handleLogin(user) {
    setNotice(null);
    setMessage("");
    await enterApp(user);
  }

  async function handleLogout() {
    // Forget this person's Gmail connection, so the next account can't use it
    if (gmailService.reset) gmailService.reset();
    setProfileOpen(false);
    setUndo(null);
    setMessage("");
    await closeAccountData();
    await endSession();
    setAccount(null);
    setNotice({ type: "success", text: "You have logged out. See you soon!" });
    setPhase("auth");
  }

  function handleUndo() {
    if (!undo) return;
    writeValue(undo.key, undo.previous);
    setUndo(null);
    setAppKey((k) => k + 1);
  }

  if (phase === "starting") {
    return (
      <div style={{ minHeight: "100vh", display: "flex", justifyContent: "center", alignItems: "center", background: "#000000", color: "white", fontFamily: "Inter, Arial, sans-serif" }}>
        <div style={{ textAlign: "center" }}>
          <h2>PayPlan</h2>
          <p style={{ marginTop: "12px", color: "#a5b4fc" }}>Loading your account...</p>
        </div>
      </div>
    );
  }

  if (phase === "auth") {
    return (
      <Auth
        key={notice ? notice.text : "auth"}
        authService={claudeAccountService}
        onLogin={handleLogin}
        notice={notice}
      />
    );
  }

  const saveColor = saveState === "saved" ? "#86efac" : saveState === "saving" || saveState === "loading" ? "#cbd5e1" : "#fca5a5";

  return (
    <>
      <App
        key={appKey}
        gmailService={gmailService}
        headerExtra={
          <>
            <div className="profile-avatar">{(account.name || "?").trim().charAt(0).toUpperCase()}</div>
            <div className="profile-name">
              <strong>
                {account.name}
                <span
                  title={SAVE_HELP[saveState] || SITE.savedTip}
                  style={{ display: "inline", marginLeft: "8px", fontSize: "10px", fontWeight: 600, color: saveColor }}
                >
                  {SAVE_TEXT[saveState]}
                </span>
              </strong>
              <span>{account.email}</span>
            </div>
            <button className="header-btn" onClick={() => setProfileOpen(true)}>
              Account Settings
            </button>
            <button className="header-btn header-btn-logout" onClick={handleLogout}>
              Logout
            </button>
            {SITE.showShare && <claude-share></claude-share>}
          </>
        }
      />

      {profileOpen && (
        <ProfileSettings
          service={claudeAccountService}
          onClose={() => setProfileOpen(false)}
          onUserUpdated={(user) => setAccount(user)}
        />
      )}

      {message && (
        <div
          role="status"
          style={{
            position: "fixed",
            top: "96px",
            right: "20px",
            zIndex: 10000,
            background: "#1a1a1a",
            color: "#ffffff",
            border: "1px solid #333333",
            borderRadius: "9px",
            padding: "12px 16px",
            maxWidth: "320px",
            fontSize: "13px"
          }}
        >
          {message}
          <button
            onClick={() => setMessage("")}
            style={{ marginLeft: "12px", background: "transparent", border: "none", color: "#a5b4fc", cursor: "pointer" }}
          >
            Close
          </button>
        </div>
      )}

      {undo && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: "24px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 10001,
            background: "#1a1a1a",
            color: "#ffffff",
            border: "1px solid #333333",
            borderRadius: "10px",
            padding: "12px 16px",
            fontSize: "14px",
            display: "flex",
            gap: "16px",
            alignItems: "center"
          }}
        >
          {undo.label}
          <button
            onClick={handleUndo}
            style={{ color: "#ffffff", border: "none", borderRadius: "8px", padding: "6px 12px", fontWeight: "600", background: "#6366f1", cursor: "pointer" }}
          >
            Undo
          </button>
        </div>
      )}
    </>
  );
}
