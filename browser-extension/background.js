/* Notes which subscription site you are using. Only the site's name and the time are kept, on this computer. */
import { buildCsv, chosenNames, siteFor, tick } from "./lib.js";

async function currentSite(custom) {
  const state = await chrome.idle.queryState(60);
  if (state === "locked") return null;
  const window = await chrome.windows.getLastFocused().catch(() => null);
  if (window?.focused) {
    const [tab] = await chrome.tabs.query({ active: true, windowId: window.id });
    const name = tab && siteFor(tab.url, custom);
    // Watching a video needs no mouse or keys, so a tab playing sound still counts.
    if (name && (state === "active" || tab.audible)) return name;
  }
  // Otherwise a subscription site playing sound in the background (music).
  for (const tab of await chrome.tabs.query({ audible: true })) {
    const name = siteFor(tab.url, custom);
    if (name) return name;
  }
  return null;
}

let queue = Promise.resolve();
function check() {
  queue = queue.then(async () => {
    const data = await chrome.storage.local.get(["usage", "days", "last", "custom"]);
    const site = await currentSite(data.custom || []);
    await chrome.storage.local.set(tick(data, site, Date.now()));
  }).catch((error) => console.warn(error));
}

chrome.tabs.onActivated.addListener(check);
chrome.tabs.onUpdated.addListener((id, change) => { if (change.url || change.audible !== undefined) check(); });
chrome.tabs.onRemoved.addListener(check);
chrome.windows.onFocusChanged.addListener(check);
chrome.idle.onStateChanged.addListener(check);
chrome.alarms.onAlarm.addListener(check);
chrome.alarms.create("check", { periodInMinutes: 1 });
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message !== "check" && message !== "csv") return false;
  check();
  queue.then(async () => {
    if (message === "check") return reply(true);
    const data = await chrome.storage.local.get(["usage", "days", "chosen", "unchosen"]);
    const names = chosenNames(data);
    reply(names.length ? buildCsv(data, names) : "");
  });
  return true;
});
