/*
 * Safari cannot tell an extension that you have walked away, so the page does:
 * it reports only while you are using it (touched in the last minute with the
 * window in front) or while it is playing video or sound.
 */
(() => {
  const api = globalThis.browser || globalThis.chrome;
  let lastInput = Date.now();
  ["mousemove", "mousedown", "keydown", "scroll", "touchstart"].forEach((type) => {
    addEventListener(type, () => { lastInput = Date.now(); }, { capture: true, passive: true });
  });
  setInterval(() => {
    const playing = [...document.querySelectorAll("video, audio")].some((m) => !m.paused && !m.ended && !m.muted);
    const using = document.visibilityState === "visible" && document.hasFocus() && Date.now() - lastInput < 60000;
    if (playing || using) api.runtime.sendMessage({ beat: location.href }).catch(() => {});
  }, 15000);
})();
