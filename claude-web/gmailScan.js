/*
 * "Scan Gmail" for the Claude-hosted version of PayPlan.
 *
 * Reads the viewer's Gmail through THEIR Gmail connector on claude.ai
 * (read-only tools: search_threads and get_thread), then runs every email
 * through the same parser your backend uses (parser.mjs is generated from
 * server/gmailSubscriptionParser.cjs at build time).
 */

import { GMAIL_SEARCH_QUERY, analyzeEmail, mergeDetections } from "./parser.mjs";

const SERVER = "Gmail";
const MAX_THREADS = 100;
const CONCURRENCY = 4;

// Errors that stop the whole scan: the viewer has to act first.
const STOPPING_CODES = new Set([
  "needs_reauth",
  "server_not_connected",
  "selection_required",
  "server_not_found",
  "not_in_manifest",
  "blocked_by_policy",
  "approval_required",
  "not_granted",
  "capability_disabled",
  "capability_removed",
  "held_export",
  "consent_required",
  "user_changed"
]);

export function scanErrorMessage(error) {
  const code = error && error.code;
  switch (code) {
    case "server_not_connected":
    case "server_not_found":
      return "Gmail isn't connected to your Claude account. Connect it in claude.ai → Settings → Connectors, then press Scan Gmail again.";
    case "needs_reauth":
      return "Your Gmail connection has expired. Reconnect Gmail in claude.ai → Settings → Connectors, then press Scan Gmail again.";
    case "selection_required":
      return "You have more than one Gmail connection. Choose one when Claude asks, then press Scan Gmail again.";
    case "not_in_manifest":
    case "approval_required":
    case "consent_required":
      return "PayPlan needs your permission to read Gmail. Press Scan Gmail again and choose Allow.";
    case "blocked_by_policy":
      return "Reading Gmail isn't available for this page on your account.";
    case "not_granted":
    case "capability_disabled":
    case "capability_removed":
      return "Gmail can't be used in this view. Open PayPlan from claude.ai to scan Gmail.";
    case "held_export":
      return (error.message && String(error.message)) || "Gmail can't be used in this view.";
    case "response_too_large":
      return "Gmail sent back more than this page can take. Try again later.";
    default:
      return "Gmail scan failed" + (error && error.message ? `: ${String(error.message).slice(0, 160)}` : ".");
  }
}

function payloadOf(result) {
  if (result && result.payload && typeof result.payload === "object") return result.payload;
  const block = ((result && result.content) || []).find((b) => b && b.type === "text");
  if (!block) return {};
  try {
    return JSON.parse(block.text);
  } catch {
    return {};
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callWithOneRetry(mcp, tool, input) {
  try {
    return await mcp.callTool(SERVER, tool, input);
  } catch (error) {
    if (!error || !error.retryable) throw error;
    await wait(Math.min(Number(error.retryAfterMs) || 800 + Math.random() * 700, 10000));
    return mcp.callTool(SERVER, tool, input);
  }
}

function plainText(value) {
  return String(value || "")
    .replace(/\r/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\((?:[^)]*)\)/g, "$1")
    .replace(/[*_`#>]+/g, " ")
    .replace(/\|/g, "  ")
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, 20000);
}

function isoDay(message) {
  const ms = Number(message.internalDate);
  const date = Number.isFinite(ms) && ms > 0 ? new Date(ms) : new Date(message.date || Date.now());
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  return safe.toISOString().slice(0, 10);
}

// One message from the Gmail connector -> the shape the parser reads
function normalize(message, threadId) {
  let email = String(message.sender || "").trim();
  let name = "";
  const angled = email.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  if (angled) {
    name = angled[1].trim();
    email = angled[2];
  }
  email = email.toLowerCase();
  const names = Array.isArray(message.addressDisplayNames) ? message.addressDisplayNames : [];
  const match = names.find((n) => n && String(n.emailAddress || "").toLowerCase() === email);
  if (match && match.displayName) name = String(match.displayName);

  return {
    id: message.id,
    threadId,
    fromName: name,
    fromEmail: email,
    fromDomain: email.includes("@") ? email.split("@")[1] : "",
    subject: String(message.subject || ""),
    date: isoDay(message),
    text: plainText(message.plaintextBody || message.snippet || ""),
    labelIds: Array.isArray(message.labelIds) ? message.labelIds : [],
    hasListUnsubscribe: false,
    isBulk: false
  };
}

// Same fields the Detected Subscriptions panel reads on your PC version
// Also used by the website version (web/gmailBrowser.js)
export function toPanelItem(subscription) {
  const latestEmail = subscription.evidence[0] || {};
  return {
    id: subscription.id,
    service: subscription.serviceName,
    amount: subscription.amount,
    currency: subscription.currency || "INR",
    billingCycle: subscription.billingCycle,
    category: subscription.category,
    lastPaymentDate: subscription.lastPaymentDate,
    nextPaymentDate: subscription.nextPaymentDate,
    renewalDate: subscription.renewalDate,
    endDate: subscription.endDate,
    dateSources: {
      nextPaymentDate: subscription.nextPaymentSource,
      renewalDate: subscription.renewalSource
    },
    status: subscription.status,
    plan: subscription.plan || null,
    priceChange: subscription.priceChange || null,
    confidence: subscription.confidenceLevel,
    confidenceScore: subscription.confidence,
    verificationStatus: subscription.verificationStatus,
    paidVia: subscription.paidVia,
    paymentCount: subscription.paymentCount,
    emailCount: subscription.emailCount,
    emailDate: latestEmail.date || null,
    subject: latestEmail.subject || "",
    source: "Gmail"
  };
}

export async function scanGmail(mcp, onProgress = () => {}) {
  // 1. Find matching email threads (adverts and social mail are excluded by the search)
  const ids = [];
  let pageToken;
  do {
    const input = { query: GMAIL_SEARCH_QUERY, pageSize: 50, view: "THREAD_VIEW_IDS_ONLY" };
    if (pageToken) input.pageToken = pageToken;
    const page = payloadOf(await callWithOneRetry(mcp, "search_threads", input));
    for (const thread of page.threads || []) {
      if (thread && thread.id && ids.length < MAX_THREADS) ids.push(thread.id);
    }
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < MAX_THREADS);

  onProgress(0, ids.length);

  // 2. Read each thread (a few at a time) and analyse its newest messages
  const analyzed = [];
  let failedThreads = 0;
  let done = 0;
  let stopError = null;
  let next = 0;

  async function worker() {
    while (!stopError && next < ids.length) {
      const threadId = ids[next];
      next += 1;
      try {
        const thread = payloadOf(
          await callWithOneRetry(mcp, "get_thread", { threadId, messageFormat: "PLAIN_TEXT" })
        );
        for (const message of (thread.messages || []).slice(-5)) {
          if (message && message.id) analyzed.push(analyzeEmail(normalize(message, threadId)));
        }
      } catch (error) {
        if (error && STOPPING_CODES.has(error.code)) stopError = error;
        else failedThreads += 1;
      } finally {
        done += 1;
        onProgress(done, ids.length);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(ids.length, 1)) }, worker));
  if (stopError) throw stopError;

  // 3. One row per service, no duplicates
  const subscriptions = mergeDetections(analyzed).map(toPanelItem);
  const skippedCount = analyzed.filter((a) => !a.isSubscription).length;

  return {
    subscriptions,
    scannedEmails: analyzed.length,
    skippedCount,
    failedThreads
  };
}

/*
 * The same functions the Gmail Import page uses on your PC version
 * (see src/gmailBackendService.js), done through the Claude Gmail connector.
 */
export function createClaudeGmailService() {
  let mcpPromise = null;
  const getMcp = () => {
    if (!mcpPromise) {
      mcpPromise = window.claude && typeof window.claude.use === "function" ? window.claude.use("mcp") : Promise.resolve(null);
    }
    return mcpPromise;
  };

  return {
    canDisconnect: false,

    async status() {
      const mcp = await getMcp();
      if (!mcp) return { state: "unavailable", email: "" };
      try {
        const list = await mcp.listTools(SERVER);
        const server = (list.servers || []).find((s) => s.server === SERVER);
        if (!server) return { state: "missing", email: "" };
        if (server.authStatus === "needs_reauth") return { state: "reauth", email: "" };
        if (server.authStatus === "connected") return { state: "connected", email: "" };
        return { state: "ask", email: "" };
      } catch (error) {
        return { state: error && error.code === "held_export" ? "unavailable" : "ask", email: "" };
      }
    },

    async connect(status) {
      if (status && status.state === "missing") {
        return { message: "Gmail isn't connected to your Claude account. Connect it in claude.ai → Settings → Connectors, then reload this page." };
      }
      if (status && status.state === "reauth") {
        return { message: "Your Gmail connection has expired. Reconnect Gmail in claude.ai → Settings → Connectors, then reload this page." };
      }
      const mcp = await getMcp();
      if (!mcp) throw { code: "not_granted" };
      // A tiny read-only search: Claude asks you to allow Gmail the first time.
      await mcp.callTool(SERVER, "search_threads", { query: "newer_than:1d", pageSize: 1, view: "THREAD_VIEW_IDS_ONLY" });
      return { state: "connected", message: "Gmail connected successfully! Press Scan Gmail to find your subscriptions." };
    },

    async scan(onProgress) {
      const mcp = await getMcp();
      if (!mcp) throw { code: "not_granted" };
      return scanGmail(mcp, onProgress);
    },

    errorMessage: scanErrorMessage
  };
}
