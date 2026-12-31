/*
 * "Scan Gmail" for the website version of PayPlan, with no server.
 *
 * Your browser asks Google for a read-only Gmail key (Google's own sign-in
 * window), then reads matching emails straight from Gmail and runs each one
 * through the same parser your backend uses (parser.mjs is made from
 * server/gmailSubscriptionParser.cjs at build time).
 *   - read-only: gmail.readonly, so nothing can be sent, changed or deleted
 *   - the key stays in this page's memory only and lasts about one hour
 *   - logging out of PayPlan forgets it, so the next account can't use it
 */

import { GMAIL_SEARCH_QUERY, analyzeGmailMessage, mergeDetections } from "./parser.mjs";
import { toPanelItem } from "./gmailScan";
import { GOOGLE_CLIENT_ID } from "./googleConfig";

const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const MAX_EMAILS = 150;
const CONCURRENCY = 5;

let token = null; // { value, expiresAt }
let email = "";
let googlePromise = null;

function codeError(code, detail) {
  const error = new Error(detail || code);
  error.code = code;
  return error;
}

function loadGoogle() {
  if (window.google && window.google.accounts && window.google.accounts.oauth2) {
    return Promise.resolve(window.google);
  }
  if (!googlePromise) {
    googlePromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = () =>
        window.google && window.google.accounts && window.google.accounts.oauth2
          ? resolve(window.google)
          : reject(codeError("google_unavailable"));
      script.onerror = () => {
        googlePromise = null;
        reject(codeError("google_unavailable"));
      };
      document.head.appendChild(script);
    });
  }
  return googlePromise;
}

function requestToken(google) {
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (response) => {
        if (response.error) {
          reject(codeError(response.error === "access_denied" ? "access_denied" : "google_error", response.error_description || response.error));
          return;
        }
        if (!google.accounts.oauth2.hasGrantedAllScopes(response, SCOPE)) {
          reject(codeError("scope_missing"));
          return;
        }
        resolve(response);
      },
      error_callback: (error) => {
        const type = error && error.type;
        reject(codeError(type === "popup_closed" ? "popup_closed" : type === "popup_failed_to_open" ? "popup_blocked" : "google_error", error && error.message));
      }
    });
    client.requestAccessToken({ prompt: "" });
  });
}

function hasValidToken() {
  return Boolean(token && Date.now() < token.expiresAt);
}

async function gmailGet(path) {
  if (!hasValidToken()) {
    token = null;
    throw codeError("expired");
  }
  let response;
  try {
    response = await fetch(API + path, { headers: { Authorization: `Bearer ${token.value}` } });
  } catch {
    throw codeError("network");
  }
  if (response.status === 401) {
    token = null;
    throw codeError("expired");
  }
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      detail = (body && body.error && body.error.message) || "";
    } catch {
      // keep the status only
    }
    const error = codeError(response.status === 403 ? "forbidden" : "gmail_error", detail);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function withRetry(task, retries = 3) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      const status = Number(error && error.status) || 0;
      if (!(status === 429 || status >= 500) || attempt >= retries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
    }
  }
}

function forget() {
  const old = token;
  token = null;
  email = "";
  if (old && window.google && window.google.accounts && window.google.accounts.oauth2) {
    try {
      window.google.accounts.oauth2.revoke(old.value, () => {});
    } catch {
      // the key runs out by itself within the hour
    }
  }
}

export function errorMessage(error) {
  switch (error && error.code) {
    case "popup_closed":
      return "The Google window closed before Gmail was allowed. If it said \"Access blocked\" or \"access_denied\", this Gmail address is not yet a test user of this app: ask the app owner to add it. Otherwise press Connect Gmail and try again.";
    case "popup_blocked":
      return "Your browser blocked the Google window. Allow pop-ups for this site, then press Connect Gmail again.";
    case "access_denied":
    case "scope_missing":
      return "Gmail access was not allowed. Press Connect Gmail and tick the read-only Gmail permission. If Google blocks you, the app owner must add your address as a test user.";
    case "expired":
      return "Your Gmail connection has ended (it lasts about one hour). Press Connect Gmail again, then Scan Gmail.";
    case "google_unavailable":
      return "Google's sign-in couldn't load. Check your internet connection and try again.";
    case "network":
      return "Gmail couldn't be reached. Check your internet connection and try again.";
    case "forbidden":
      return /not been used|disabled/i.test(error.message || "")
        ? "The Gmail API is switched off in this website's Google Cloud project."
        : "Gmail refused to share your emails" + (error.message && error.message !== "forbidden" ? `: ${String(error.message).slice(0, 160)}` : ".");
    default:
      return "Gmail scan failed" + (error && error.message ? `: ${String(error.message).slice(0, 160)}` : ".");
  }
}

export function createBrowserGmailService() {
  return {
    canDisconnect: true,

    async status() {
      loadGoogle().catch(() => {}); // get Google's window ready before Connect is pressed
      return hasValidToken() ? { state: "connected", email } : { state: "disconnected", email: "" };
    },

    async connect() {
      const google = await loadGoogle();
      const response = await requestToken(google);
      token = { value: response.access_token, expiresAt: Date.now() + (Number(response.expires_in || 3600) - 60) * 1000 };
      try {
        const profile = await gmailGet("/profile");
        email = profile.emailAddress || "";
      } catch {
        email = "";
      }
      return { state: "connected", email, message: "Gmail connected successfully! Press Scan Gmail to find your subscriptions." };
    },

    async disconnect() {
      forget();
    },

    reset() {
      forget();
    },

    async scan(onProgress = () => {}) {
      if (!hasValidToken()) throw codeError("expired");

      // 1. Find matching emails, newest first (adverts and social mail are left out by the search)
      const ids = [];
      let pageToken;
      do {
        const params = new URLSearchParams({ q: GMAIL_SEARCH_QUERY, maxResults: String(Math.min(100, MAX_EMAILS - ids.length)) });
        if (pageToken) params.set("pageToken", pageToken);
        const page = await withRetry(() => gmailGet(`/messages?${params.toString()}`));
        for (const message of page.messages || []) {
          if (ids.length < MAX_EMAILS) ids.push(message.id);
        }
        pageToken = page.nextPageToken;
      } while (pageToken && ids.length < MAX_EMAILS);
      onProgress(0, ids.length);

      // 2. Read each email (a few at a time) and analyse it
      const analyzed = [];
      let failed = 0;
      let done = 0;
      let next = 0;
      let stop = null;
      async function worker() {
        while (!stop && next < ids.length) {
          const id = ids[next];
          next += 1;
          try {
            const message = await withRetry(() => gmailGet(`/messages/${encodeURIComponent(id)}?format=full`));
            analyzed.push(analyzeGmailMessage(message));
          } catch (error) {
            if (error && error.code === "expired") stop = error;
            else failed += 1;
          } finally {
            done += 1;
            onProgress(done, ids.length);
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(ids.length, 1)) }, worker));
      if (stop) throw stop;

      // 3. One row per service, no duplicates
      return {
        subscriptions: mergeDetections(analyzed).map(toPanelItem),
        scannedEmails: ids.length,
        skippedCount: analyzed.filter((a) => !a.isSubscription).length,
        failedThreads: failed
      };
    },

    errorMessage
  };
}

export const gmailReady = Boolean(GOOGLE_CLIENT_ID);
