/* Runs only on the PayPlan website: hands it your usage, now and every 15 seconds. */
(() => {
  const api = globalThis.browser || globalThis.chrome;
  async function send() {
    try {
      const csv = await api.runtime.sendMessage("csv");
      if (csv) window.postMessage({ source: "payplan-extension", csv }, location.origin);
    } catch {
      // the extension was reloaded: refresh the page to reconnect
    }
  }
  window.addEventListener("message", (event) => {
    if (event.source === window && event.data?.source === "payplan-page") send();
  });
  setInterval(send, 15000);
  send();
})();
