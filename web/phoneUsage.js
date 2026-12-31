/*
 * The PayPlan Usage Android app opens this website with your usage after the #
 * ("#phone=..."). That part of an address is never sent to a server. We keep it
 * for this tab only and take it out of the address bar; the Usage Analytics
 * page picks it up after you log in.
 */
export function takePhoneUsage(location, history, session) {
  if (!location.hash.startsWith("#phone=")) return false;
  try {
    session.setItem("payplan-phone-usage", decodeURIComponent(location.hash.slice("#phone=".length)));
  } catch {
    return false;
  }
  history.replaceState(null, "", `${location.pathname}${location.search}#/usage-analytics`);
  return true;
}
