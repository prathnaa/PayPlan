/*
 * What is special about the Claude-hosted version: data is saved in the
 * viewer's private Claude storage, and Gmail is read through their claude.ai
 * Gmail connector. (The website version has its own copy: web/site.js.)
 */
export { createClaudeGmailService as createGmailService } from "./gmailScan";

export const SITE = {
  savedTip: "Saved privately to your Claude storage.",
  offlineHelp: "Your Claude storage isn't available, so changes are lost when you leave.",
  noStorage:
    "PayPlan accounts are kept in your Claude storage, which isn't available here. Open PayPlan from claude.ai while signed in.",
  showShare: true
};
