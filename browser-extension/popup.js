import { SITE, SITES, buildCsv, cleanAddress, dayOf } from "./lib.js";

const $ = (id) => document.getElementById(id);
const time = (seconds) => {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

let data = {};
let chosen = new Set();

async function draw() {
  data = await chrome.storage.local.get(["usage", "days", "custom", "chosen", "unchosen"]);
  const used = data.usage || {};
  const names = [...new Set([...(data.custom || []), ...SITES].map(([name]) => name))];
  // Sites you have used are ticked unless you unticked them.
  const unchosen = new Set(data.unchosen || []);
  chosen = new Set([...(data.chosen || []), ...Object.keys(used).filter((n) => !unchosen.has(n))]);
  const total = (name) => Object.values(used[name] || {}).reduce((a, b) => a + b, 0);
  names.sort((a, b) => total(b) - total(a) || a.localeCompare(b));
  $("list").replaceChildren(...names.map((name) => {
    const row = document.createElement("label");
    row.className = "row";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = chosen.has(name);
    box.addEventListener("change", async () => {
      if (box.checked) { chosen.add(name); unchosen.delete(name); }
      else { chosen.delete(name); unchosen.add(name); }
      await chrome.storage.local.set({ chosen: [...chosen], unchosen: [...unchosen] });
    });
    const title = document.createElement("span");
    title.textContent = name;
    const spent = document.createElement("span");
    spent.textContent = `${time(total(name))} (today ${time(used[name]?.[dayOf(Date.now())] || 0)})`;
    row.append(box, title, spent);
    return row;
  }));
}

$("show").addEventListener("click", async () => {
  if (!chosen.size) { $("message").textContent = "Tick at least one subscription first."; return; }
  await chrome.tabs.create({ url: `${SITE}#phone=${encodeURIComponent(buildCsv(data, [...chosen]))}` });
});

$("add").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("name").value.trim();
  const address = cleanAddress($("address").value);
  if (!name || !/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/.test(address)) { $("message").textContent = "Enter a name and an address like example.com"; return; }
  await chrome.storage.local.set({ custom: [...(data.custom || []), [name, address]], chosen: [...chosen, name] });
  event.target.reset();
  $("message").textContent = `Added ${name}.`;
  draw();
});

$("delete").addEventListener("click", async () => {
  if (!window.confirm("Delete all the usage this extension recorded?")) return;
  await chrome.storage.local.remove(["usage", "days", "last"]);
  $("message").textContent = "Usage deleted.";
  draw();
});

// Count the time up to this moment before showing it.
chrome.runtime.sendMessage("check").catch(() => {}).then(draw);
