/*
 * What is special about the website version (the public web address):
 * accounts and data are saved in this browser on this device, and Gmail
 * scanning reads Gmail straight from the browser (web/gmailBrowser.js).
 * (The Claude-hosted version has its own copy: claude-web/site.js.)
 */

export const SITE = {
  savedTip: "Saved in this browser on this device.",
  offlineHelp: "This browser isn't letting PayPlan save, so changes are lost when you leave.",
  noStorage:
    "This browser isn't letting PayPlan save accounts (private or incognito browsing can block it). Open PayPlan in a normal Chrome or Safari window.",
  showShare: false
};

import { createBrowserGmailService, gmailReady } from "./gmailBrowser";

const GMAIL_NOTE =
  "Gmail Import is almost ready: it is waiting for this website's Google sign-in setup. Until then, add subscriptions with + Add Subscription.";

// Gmail is read straight from your browser once a Google Client ID is set in
// web/googleConfig.js; until then the page explains it is waiting for setup.
export function createGmailService() {
  if (gmailReady) return createBrowserGmailService();
  return {
    canDisconnect: false,
    async status() {
      return { state: "later", email: "", note: GMAIL_NOTE };
    },
    async connect() {
      return { message: GMAIL_NOTE };
    },
    async scan() {
      throw new Error(GMAIL_NOTE);
    },
    errorMessage() {
      return GMAIL_NOTE;
    }
  };
}
