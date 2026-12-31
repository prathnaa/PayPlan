/*
 * PAYPLAN - Gmail calls to YOUR backend (http://localhost:5001)
 *
 * Used by the "Gmail Import" page on your PC version. The Claude-hosted
 * version passes its own service with the same functions instead.
 *
 *   status()      -> { state: "connected" | "disconnected", email }
 *   connect()     -> sends you to Google to allow read-only Gmail access
 *   disconnect()  -> removes the connection
 *   scan()        -> { subscriptions, scannedEmails, skippedCount, failedThreads }
 */

const API_URL = "http://localhost:5001";

async function request(path, options = {}) {
  const token = localStorage.getItem("decivio-token");
  if (!token) throw new Error("Please login again.");

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` }
  });

  let result = {};
  try {
    result = await response.json();
  } catch {
    result = {};
  }

  if (!response.ok) {
    throw new Error(result.message || "Gmail request failed. Is the backend running (npm run server)?");
  }
  return result;
}

export const backendGmailService = {
  canDisconnect: true,

  async status() {
    const result = await request("/api/gmail/status");
    return {
      state: result.connected ? "connected" : "disconnected",
      email: result.connection?.gmail_email || ""
    };
  },

  async connect() {
    const result = await request("/api/gmail/connect");
    window.location.href = result.authorizationUrl;
    return { redirecting: true };
  },

  async disconnect() {
    await request("/api/gmail/disconnect", { method: "DELETE" });
  },

  async scan() {
    const result = await request("/api/gmail/scan", { method: "POST" });
    return {
      subscriptions: result.subscriptions || [],
      scannedEmails: result.scannedEmails || 0,
      skippedCount: result.skippedCount || 0,
      failedThreads: result.failedEmails || 0
    };
  },

  errorMessage(error) {
    if (error instanceof TypeError) return "Can't reach the backend. Start it with npm run server, then try again.";
    return (error && error.message) || "Something went wrong with Gmail.";
  },

  // After Google sends you back (?gmail=connected), show a message once.
  readRedirectResult() {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("gmail");
    if (!result) return null;
    params.delete("gmail");
    const query = params.toString();
    window.history.replaceState({}, document.title, window.location.pathname + (query ? `?${query}` : ""));
    if (result === "connected") return "Gmail connected successfully! Press Scan Gmail to find your subscriptions.";
    if (result === "denied") return "Gmail permission was not granted.";
    return "Gmail connection failed. Please try again.";
  }
};
