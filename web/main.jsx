import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../src/index.css";
import { installMemoryStorage } from "./storage";
import { createBrowserDb, openBrowserStorage } from "./browserDb";
import ArtifactGate from "./ArtifactGate";
import { takePhoneUsage } from "./phoneUsage";

/*
 * The website version. It runs the same wrapper as the Claude-hosted version
 * (ArtifactGate.jsx), but gives it a store kept in this browser instead of
 * Claude storage. Each PayPlan account's data stays separate.
 */

takePhoneUsage(window.location, window.history, window.sessionStorage);

const browserStorage = openBrowserStorage();
if (browserStorage) {
  const db = createBrowserDb(browserStorage);
  const user = { id: async () => "this-device" };
  window.claude = { use: async (name) => (name === "db" ? db : name === "user" ? user : null) };
}

// The app's screens must read each account's own copy, kept in memory.
const realStorage = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();
installMemoryStorage();
const separated = (() => {
  try {
    return window.localStorage !== realStorage;
  } catch {
    return false;
  }
})();

const root = createRoot(document.getElementById("root"));
if (separated) {
  root.render(
    <StrictMode>
      <ArtifactGate />
    </StrictMode>
  );
} else {
  // Without this, two accounts on one phone could see each other's data.
  root.render(
    <p style={{ fontFamily: "system-ui, sans-serif", padding: "24px", color: "#fca5a5" }}>
      PayPlan can't keep accounts separate in this browser. Please open it in an up-to-date Chrome or Safari.
    </p>
  );
}
