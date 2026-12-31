/* PAYPLAN browser extension - the rules, with no browser code, so they can be tested. */

export const SITE = "https://arsh-a-shaikh.github.io/";
const MAX_GAP = 120; // seconds; a longer gap means the computer slept

// [name shown, address]. The more exact address must come first.
export const SITES = [
  ["YouTube Music", "music.youtube.com"], ["YouTube", "youtube.com"], ["Netflix", "netflix.com"],
  ["Amazon Prime", "primevideo.com"], ["JioHotstar", "hotstar.com"], ["JioHotstar", "jiohotstar.com"],
  ["SonyLIV", "sonyliv.com"], ["ZEE5", "zee5.com"], ["Spotify", "open.spotify.com"],
  ["Apple Music", "music.apple.com"], ["JioSaavn", "jiosaavn.com"], ["ChatGPT", "chatgpt.com"],
  ["Claude", "claude.ai"], ["Canva", "canva.com"], ["Notion", "notion.so"], ["Figma", "figma.com"],
  ["Microsoft 365", "office.com"], ["Coursera", "coursera.org"], ["Udemy", "udemy.com"],
  ["Duolingo", "duolingo.com"], ["LinkedIn Learning", "linkedin.com/learning"]
];

export function cleanAddress(text) {
  return String(text).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
}

/* Which subscription site is this address? null if none. */
export function siteFor(url, custom = []) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.replace(/^www\./, "");
  for (const [name, address] of [...custom, ...SITES]) {
    const [domain, ...rest] = address.split("/");
    const path = rest.length ? `/${rest.join("/")}` : "";
    if ((host === domain || host.endsWith(`.${domain}`)) && u.pathname.startsWith(path)) return name;
  }
  return null;
}

export function dayOf(ms) {
  const d = new Date(ms);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

/* Adds the time since the last check to the site that was open, then remembers the site open now. */
export function tick(data, siteNow, now) {
  const usage = { ...data.usage };
  const days = { ...data.days, [dayOf(now)]: true };
  const last = data.last;
  if (last && last.name) {
    const seconds = Math.min(MAX_GAP, Math.max(0, (now - last.time) / 1000));
    const byDay = { ...usage[last.name] };
    byDay[dayOf(now)] = (byDay[dayOf(now)] || 0) + seconds;
    usage[last.name] = byDay;
  }
  return { ...data, usage, days, last: { name: siteNow, time: now } };
}

/* One line per chosen site for every day the tracker was running. */
export function buildCsv(data, names) {
  const lines = ["date,app,minutes,from"];
  Object.keys(data.days || {}).sort().forEach((day) => {
    names.forEach((name) => {
      const minutes = Math.min(1440, Math.round((data.usage?.[name]?.[day] || 0) / 60));
      lines.push(`${day},"${name.replace(/"/g, '""')}",${minutes},`);
    });
  });
  return lines.join("\n") + "\n";
}

/* Safari: each report is worth 15 seconds. Two tabs reporting together count once. */
export function beat(data, name, now) {
  const day = dayOf(now);
  const days = { ...data.days, [day]: true };
  if (data.lastBeat && now - data.lastBeat < 14000) return { ...data, days };
  const byDay = { ...data.usage?.[name] };
  byDay[day] = (byDay[day] || 0) + 15;
  return { ...data, days, usage: { ...data.usage, [name]: byDay }, lastBeat: now };
}

/* The sites to report: the ticked ones, plus used ones you have not unticked. */
export function chosenNames(data) {
  const unchosen = new Set(data.unchosen || []);
  return [...new Set([...(data.chosen || []), ...Object.keys(data.usage || {}).filter((n) => !unchosen.has(n))])];
}
