
import React, { useEffect, useState } from "react";
import App from "./App";
import Auth from "./Auth";
import ProfileSettings from "./ProfileSettings";
import { backendGmailService } from "./gmailBackendService";

const API_URL = "http://localhost:5001";

const DATA_KEYS = [
  "decivio-subscriptions",
  "decivio-monthly-budget",
  "decivio-weekly-usage",
  "decivio-payment-records"
];

const MIGRATION_KEY = "decivio-legacy-data-migrated";

let originalSetItem = null;
let activeToken = null;

// Automatically sync app data with the logged-in user's account.
function enableStorageSync(token) {
  activeToken = token;

  if (originalSetItem) return;

  originalSetItem = Storage.prototype.setItem;

  Storage.prototype.setItem = function (key, value) {
    originalSetItem.call(this, key, value);

    if (
      this !== window.localStorage ||
      !DATA_KEYS.includes(key) ||
      !activeToken
    ) {
      return;
    }

    const currentToken = activeToken;

    try {
      const data =
        key === "decivio-monthly-budget"
          ? Number(value)
          : JSON.parse(value);

      fetch(`${API_URL}/api/data/${key}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${currentToken}`
        },
        body: JSON.stringify({ data })
      }).then(async (response) => {
        if (!response.ok) {
          const result = await response.json();
          console.error("PayPlan sync error:", result.message);
        }
      }).catch((error) => {
        console.error("Could not sync PayPlan data:", error);
      });

    } catch (error) {
      console.error("Could not prepare data for syncing:", error);
    }
  };
}

// Stop syncing when the user logs out.
function disableStorageSync() {
  activeToken = null;

  if (originalSetItem) {
    Storage.prototype.setItem = originalSetItem;
    originalSetItem = null;
  }
}

export default function AuthGate() {
  const [user, setUser] = useState(() => {
    const savedUser = localStorage.getItem("decivio-user");
    const token = localStorage.getItem("decivio-token");

    if (!savedUser || !token) return null;

    try {
      return JSON.parse(savedUser);
    } catch {
      localStorage.removeItem("decivio-user");
      localStorage.removeItem("decivio-token");
      return null;
    }
  });

  const [accountReady, setAccountReady] = useState(() => {
    return !(
      localStorage.getItem("decivio-user") &&
      localStorage.getItem("decivio-token")
    );
  });

  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [profileOpen, setProfileOpen] = useState(false);
  // Message for the Login page: after Logout, or when a login has expired
  const [authNotice, setAuthNotice] = useState(null);

  // Load the logged-in user's information and data.
  useEffect(() => {
    let cancelled = false;

    async function loadAccount() {
      if (!user) {
        setAccountReady(true);
        return;
      }

      setAccountReady(false);
      setError("");

      const token = localStorage.getItem("decivio-token");

      if (!token) {
        setUser(null);
        setAccountReady(true);
        return;
      }

      try {
        const profileResponse = await fetch(
          `${API_URL}/api/auth/me`,
          {
            headers: {
              Authorization: `Bearer ${token}`
            }
          }
        );

        if (!profileResponse.ok) {
          if (profileResponse.status === 401) {
            localStorage.removeItem("decivio-token");
            localStorage.removeItem("decivio-user");
            setAuthNotice({
              type: "info",
              text: "Your session has expired. Please log in again."
            });
            setUser(null);
            setAccountReady(true);
            return;
          }

          throw new Error("Could not verify your account.");
        }

        const profile = await profileResponse.json();

        const legacyData = {};

        DATA_KEYS.forEach((key) => {
          legacyData[key] = localStorage.getItem(key);
        });

        const alreadyMigrated =
          localStorage.getItem(MIGRATION_KEY) === "true";

        for (const key of DATA_KEYS) {
          const response = await fetch(
            `${API_URL}/api/data/${key}`,
            {
              headers: {
                Authorization: `Bearer ${token}`
              }
            }
          );

          if (!response.ok) {
            throw new Error("Could not load your saved account data.");
          }

          const result = await response.json();

          if (result.data !== null && result.data !== undefined) {
            const storedValue =
              key === "decivio-monthly-budget"
                ? String(result.data)
                : JSON.stringify(result.data);

            localStorage.setItem(key, storedValue);

          } else if (!alreadyMigrated && legacyData[key] !== null) {
            let oldData;

            if (key === "decivio-monthly-budget") {
              oldData = Number(legacyData[key]);
            } else {
              oldData = JSON.parse(legacyData[key]);
            }

            const saveResponse = await fetch(
              `${API_URL}/api/data/${key}`,
              {
                method: "PUT",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({ data: oldData })
              }
            );

            if (!saveResponse.ok) {
              throw new Error("Could not migrate your existing data.");
            }

            localStorage.setItem(key, legacyData[key]);

          } else {
            localStorage.removeItem(key);
          }
        }

        if (cancelled) return;

        localStorage.setItem(MIGRATION_KEY, "true");

        localStorage.setItem(
          "decivio-user",
          JSON.stringify(profile.user)
        );

        enableStorageSync(token);

        setUser(profile.user);
        setAccountReady(true);

      } catch (err) {
        if (!cancelled) {
          console.error("Account loading error:", err);
          setError(err.message || "Unable to load your account.");
          setAccountReady(false);
        }
      }
    }

    loadAccount();

    return () => {
      cancelled = true;
    };
  }, [user?.id, retry]);

  function handleLogin(loggedInUser) {
    localStorage.removeItem("decivio-gmail-last-scan");
    setAuthNotice(null);
    setError("");
    setAccountReady(false);
    setUser(loggedInUser);
  }

  function handleLogout() {
    disableStorageSync();

    DATA_KEYS.forEach((key) => {
      localStorage.removeItem(key);
    });

    localStorage.removeItem("decivio-token");
    localStorage.removeItem("decivio-user");
    localStorage.removeItem("decivio-gmail-last-scan");

    setProfileOpen(false);
    setUser(null);
    setError("");
    setAccountReady(true);
    setAuthNotice({
      type: "success",
      text: "You have logged out. See you soon!"
    });
  }

  // Update the displayed user after profile changes.
  function handleUserUpdated(updatedUser) {
    localStorage.setItem(
      "decivio-user",
      JSON.stringify(updatedUser)
    );

    setUser(updatedUser);
  }

  if (!user) {
    return (
      <Auth
        key={authNotice ? authNotice.text : "auth"}
        onLogin={handleLogin}
        notice={authNotice}
      />
    );
  }

  if (error) {
    return (
      <div style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        background: "#000000",
        color: "white",
        padding: "25px",
        textAlign: "center"
      }}>
        <h2>Unable to Load PayPlan</h2>

        <p style={{
          marginTop: "12px",
          marginBottom: "20px",
          color: "#cbd5e1"
        }}>
          {error}
        </p>

        <button
          onClick={() => setRetry((value) => value + 1)}
          style={{
            padding: "12px 22px",
            background: "#6366f1",
            color: "white",
            border: "none",
            borderRadius: "9px",
            cursor: "pointer"
          }}
        >
          Retry
        </button>

        <button
          onClick={handleLogout}
          style={{
            marginTop: "12px",
            padding: "10px 20px",
            background: "transparent",
            color: "#f87171",
            border: "1px solid #f87171",
            borderRadius: "9px",
            cursor: "pointer"
          }}
        >
          Logout
        </button>
      </div>
    );
  }

  if (!accountReady) {
    return (
      <div style={{
        minHeight: "100vh",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        background: "#000000",
        color: "white",
        fontFamily: "Arial, sans-serif"
      }}>
        <div style={{ textAlign: "center" }}>
          <h2>PayPlan</h2>
          <p style={{ marginTop: "12px", color: "#a5b4fc" }}>
            Loading your account and subscriptions...
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <App
        key={user.id}
        gmailService={backendGmailService}
        headerExtra={
          <>
            <div className="profile-avatar">{(user.name || "?").trim().charAt(0).toUpperCase()}</div>
            <div className="profile-name">
              <strong>{user.name}</strong>
              <span>{user.email}</span>
            </div>
            <button className="header-btn" onClick={() => setProfileOpen(true)}>
              Account Settings
            </button>
            <button className="header-btn header-btn-logout" onClick={handleLogout}>
              Logout
            </button>
          </>
        }
      />

      {profileOpen && (
        <ProfileSettings
          onClose={() => setProfileOpen(false)}
          onUserUpdated={handleUserUpdated}
        />
      )}
    </>
  );
}
