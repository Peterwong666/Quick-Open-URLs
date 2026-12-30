// Detail-inline controller: decides when to scan (auto on registered detail
// pages, manual everywhere via command/popup), debounces DOM mutations and
// asks the service worker to resolve plain-text image references. Auto mode
// scans only the registry scope (div.nfo / #description_text); manual mode
// scans the whole body and only direct image links come back (image-host
// pages need a cross-origin fetch the activeTab gesture does not grant).
(function () {
  const ns = self.LHP;
  if (ns.detailInline) return;

  const { INLINE_DEBOUNCE_MS } = ns.CONST;
  let settings = { ...ns.DEFAULT_SETTINGS };

  let started = false;
  let mode = null; // "auto" | "manual"
  let scopeSelector = null;
  let seenUrls = new Set();
  let observer = null;
  let debounceTimer = null;
  let scanInFlight = false;
  let scanQueued = false;
  let mutating = false;

  async function refreshSettings() {
    const stored = await chrome.storage.local.get("settings");
    settings = ns.mergeSettings(stored.settings);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      settings = ns.mergeSettings(changes.settings.newValue);
    }
  });

  function currentRoot() {
    if (mode === "manual") {
      return document.body;
    }
    return scopeSelector ? document.querySelector(scopeSelector) : null;
  }

  async function scan() {
    // Toggling the feature off in the options page must stop passes on
    // already-open detail pages too. Manual passes bypass the gate by design.
    if (mode === "auto" && !settings.detailInline.enabled) {
      return;
    }
    const root = currentRoot();
    if (!root) {
      return;
    }
    const groups = ns.inlineScanner.collect(root, seenUrls);
    if (groups.length === 0) {
      return;
    }
    const refs = [...new Set(groups.flatMap((group) => group.urls))];

    let response;
    try {
      response = await chrome.runtime.sendMessage({
        type: ns.MSG.INLINE_RESOLVE,
        mode,
        pageUrl: location.href,
        refs,
      });
    } catch (error) {
      // Service worker restarted / no receiver: the next mutation or manual
      // trigger retries. URLs stay in seenUrls, so a failed pass is retried
      // only when genuinely new text appears.
      console.warn("内联解析请求失败", error);
      return;
    }
    if (!response || !response.results) {
      return;
    }

    // Release refs that were neither resolved nor deliberately skipped so a
    // later mutation or a second manual trigger can retry transient failures.
    const resolved = new Set(Object.keys(response.results));
    const skipped = new Set(response.skippedRefs || []);
    for (const ref of refs) {
      if (!resolved.has(ref) && !skipped.has(ref)) {
        seenUrls.delete(ref);
      }
    }

    mutating = true;
    try {
      ns.inlineRenderer.renderGroups(
        groups,
        response.results,
        settings.detailInline.width
      );
    } finally {
      // Defer clearing so the MutationObserver batch from our own insertion
      // is delivered while the guard is still up.
      setTimeout(() => {
        mutating = false;
      }, 0);
    }

    if (mode === "manual" && response.skippedPage > 0) {
      ns.toast.show(
        `已跳过 ${response.skippedPage} 个图床页链接（手动模式仅内联图片直链）`
      );
    }
  }

  function drainScan() {
    if (scanInFlight) {
      scanQueued = true;
      return;
    }
    scanInFlight = true;
    scan()
      .catch((error) => console.warn("内联扫描失败", error))
      .finally(() => {
        scanInFlight = false;
        if (scanQueued) {
          scanQueued = false;
          scheduleScan();
        }
      });
  }

  function scheduleScan() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(drainScan, INLINE_DEBOUNCE_MS);
  }

  function isSelfMutation(record) {
    return [...record.addedNodes].some(
      (node) =>
        node.nodeType === Node.ELEMENT_NODE &&
        node.closest &&
        node.closest("[data-lhp-inline-root]")
    );
  }

  function onMutations(records) {
    if (mutating) {
      return;
    }
    if (records.length > 0 && records.every(isSelfMutation)) {
      return;
    }
    scheduleScan();
  }

  function start(nextMode, nextScopeSelector) {
    if (!started) {
      started = true;
      observer = new MutationObserver(onMutations);
      // Observe the body in both modes: the tpb.org scope (#description_text)
      // is populated asynchronously by the site's own main.js.
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    mode = nextMode;
    scopeSelector = nextScopeSelector;
    scheduleScan();
  }

  // Auto entry point from bootstrap.js on registered detail pages.
  async function startAuto() {
    await refreshSettings();
    const site = ns.siteRegistry.matchDetail(location.href);
    if (!site || !settings.detailInline.enabled) {
      return;
    }
    start("auto", site.detail.inlineScope);
  }

  // Manual entry point from the command / popup button (INLINE_RUN).
  function runManual() {
    if (!started) {
      start("manual", null);
    } else {
      mode = "manual";
      scopeSelector = null;
      scheduleScan();
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.type === ns.MSG.INLINE_RUN) {
      runManual();
    }
  });

  ns.detailInline = Object.freeze({
    startAuto,
    runManual,
    // Test/debug hook: run one scan immediately instead of waiting for debounce.
    scanNow: () => drainScan(),
  });
})();
