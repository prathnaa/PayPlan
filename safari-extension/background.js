/* Adds 15 seconds for each report from a subscription site. Kept only on this computer. */
import { beat, buildCsv, chosenNames, siteFor } from "./lib.js";

const api = globalThis.browser || globalThis.chrome;
let queue = Promise.resolve();

api.runtime.onMessage.addListener((message, sender, reply) => {
  if (message === "csv") {
    queue.then(async () => {
      const data = await api.storage.local.get(["usage", "days", "chosen", "unchosen"]);
      const names = chosenNames(data);
      reply(names.length ? buildCsv(data, names) : "");
    });
    return true;
  }
  const name = message && message.beat && siteFor(message.beat);
  if (!name) return false;
  queue = queue.then(async () => {
    const data = await api.storage.local.get(["usage", "days", "lastBeat"]);
    await api.storage.local.set(beat(data, name, Date.now()));
  }).catch((error) => console.warn(error));
  return false;
});
