// Shared constants for every context (service worker, content scripts and
// extension pages). Files are classic scripts that hang their exports off the
// self.LHP namespace, so the same file works via importScripts, manifest js
// arrays and chrome.scripting.executeScript without a build step.
(function () {
  const ns = (self.LHP = self.LHP || {});
  if (ns.CONST) return;

  ns.CONST = Object.freeze({
    PORT_NAME: "lhp-session",
    SWEEP_ALARM: "lhp-sweep",
    CONCURRENCY: 3,
    FETCH_TIMEOUT_MS: 12_000,
    RETRY_DELAY_MS: 1000,
    DISCONNECT_GRACE_MS: 3000,
    HOVER_DELAY_MS: 120,
    // List auto-start: stop waiting for asynchronously rendered result links.
    LIST_AUTO_WAIT_MS: 15_000,
    POPUP_GAP_PX: 8,
    VIEWPORT_MARGIN_PX: 12,
    RECONNECT_DELAY_MS: 1000,
    MAX_RECONNECTS: 5,
    // Detail-inline: debounce window for DOM mutations (the tpb.org shell
    // fills #descr asynchronously).
    INLINE_DEBOUNCE_MS: 300,
    PRECONNECT_HOSTS: Object.freeze([
      "https://trafficimage.club",
      "https://xxxwebdlxxx.org",
    ]),
    // Schemes the lazy-loading redirect page must not wrap (browsing to a
    // chrome/file/extension URL through an extension page is blocked).
    NO_LAZY_LOAD_SCHEMES: Object.freeze([
      "file",
      "view-source",
      "moz-extension",
      "chrome",
      "chrome-extension",
      "edge",
      "extension",
    ]),
  });
})();
