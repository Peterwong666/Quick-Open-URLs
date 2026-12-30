// Service-worker side of detail-inline:
//  - INLINE_RESOLVE (content -> SW): resolve the plain-text image references
//    found on a page. Auto mode performs the full two-level resolution
//    (image-host pages fetched here, where host permissions apply); manual
//    mode returns direct image links only, because an activeTab gesture does
//    not grant cross-origin fetches to arbitrary hosts. Results are cached in
//    the d: slot family, separate from the list-preview l: slot.
//  - INLINE_ACTIVE (popup/command -> active tab): ask the content side to run
//    a manual pass; when no content script is present (third-party site), the
//    same files are injected under activeTab first.
(function () {
  const ns = self.LHP;
  if (ns.inlineResolve) return;

  const CACHE_PREFIX = "d:";

  // Same file list/order as the manifest content_scripts entry, minus
  // list-preview and bootstrap: the injection is idempotent thanks to each
  // module's namespace guard, and completion is triggered by INLINE_RUN.
  const INJECT_FILES = Object.freeze([
    "shared/constants.js",
    "shared/messages.js",
    "shared/settings.js",
    "shared/url-utils.js",
    "shared/site-registry.js",
    "shared/image-refs.js",
    "content/toast.js",
    "content/detail-inline/scanner.js",
    "content/detail-inline/renderer.js",
    "content/detail-inline/lightbox.js",
    "content/detail-inline/inline-controller.js",
  ]);
  const INJECT_CSS = "content/detail-inline/detail-inline.css";

  function classifyReference(ref) {
    const { directUrls, pageUrls } = ns.imageRefs.collectImageRefs(ref);
    if (directUrls[0] === ref) {
      return "direct";
    }
    if (pageUrls[0] === ref) {
      return "page";
    }
    return null;
  }

  // Bounded-concurrency runner: a description may carry dozens of image-host
  // page links (no count cap by design), so resolving them serially could tie
  // up the worker for minutes. Each item is handed to worker() once.
  async function runWithConcurrency(items, limit, worker) {
    let nextIndex = 0;
    const runners = Array.from(
      { length: Math.min(limit, items.length) },
      async () => {
        while (nextIndex < items.length) {
          const index = nextIndex;
          nextIndex += 1;
          await worker(items[index]);
        }
      }
    );
    await Promise.all(runners);
  }

  async function resolveRefs(refs, mode) {
    const settings = await ns.loadSettings();
    const ttlMs = settings.ttlMinutes * 60_000;
    const results = {};
    const skippedRefs = [];
    const pageJobs = [];

    for (const ref of [...new Set(refs)]) {
      if (!ns.url.isHttp(ref)) {
        continue;
      }
      const kind = classifyReference(ref);
      if (!kind) {
        continue;
      }
      if (mode === "manual" && kind === "page") {
        skippedRefs.push(ref);
        continue;
      }

      const cacheKey = CACHE_PREFIX + ref;
      const cached = ns.resolveCache.read(cacheKey);
      if (cached) {
        if (!cached.noImage && ns.url.isHttp(cached.srcs[0])) {
          results[ref] = cached.srcs[0];
        }
        continue;
      }

      if (kind === "direct") {
        results[ref] = ref;
        ns.resolveCache.write(
          cacheKey,
          { srcs: [ref], noImage: false },
          ttlMs
        );
        continue;
      }

      pageJobs.push({ ref, cacheKey });
    }

    await runWithConcurrency(pageJobs, ns.CONST.CONCURRENCY, async (job) => {
      try {
        const src = await ns.fetchUtils.withRetry(() =>
          ns.resolveImagePage(job.ref)
        );
        // Defense in depth: the extracted src comes from a remote host page,
        // never assign a non-http(s) value to an <img src>.
        if (!ns.url.isHttp(src)) {
          console.warn("内联图床页返回了非 http(s) 直链，已忽略：", job.ref, src);
          return;
        }
        results[job.ref] = src;
        ns.resolveCache.write(
          job.cacheKey,
          { srcs: [src], noImage: false },
          ttlMs
        );
      } catch (error) {
        console.warn("内联图床页解析失败：", job.ref, error);
      }
    });

    return Object.freeze({
      results: Object.freeze(results),
      skippedPage: skippedRefs.length,
      skippedRefs: Object.freeze(skippedRefs),
    });
  }

  async function triggerOnTab(tabId) {
    // Static content scripts (registered sites) answer directly.
    try {
      await chrome.tabs.sendMessage(tabId, { type: ns.MSG.INLINE_RUN });
      return;
    } catch (error) {
      // No receiver: fall through to an activeTab injection.
    }
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [...INJECT_FILES],
    });
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: [INJECT_CSS],
    });
    await chrome.tabs.sendMessage(tabId, { type: ns.MSG.INLINE_RUN });
  }

  async function triggerOnActiveTab() {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab || !tab.id) {
      return;
    }
    try {
      await triggerOnTab(tab.id);
    } catch (error) {
      // chrome:// pages and the Web Store reject injection: silent no-op.
      console.warn("手动内联无法在当前页面运行", error);
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== "object") {
      return false;
    }
    if (message.type === ns.MSG.INLINE_RESOLVE) {
      const refs = Array.isArray(message.refs) ? message.refs : [];
      const mode = message.mode === "manual" ? "manual" : "auto";
      resolveRefs(refs, mode)
        .then(sendResponse)
        .catch((error) => {
          console.warn("INLINE_RESOLVE 失败", error);
          sendResponse({ results: {}, skippedPage: 0, skippedRefs: [] });
        });
      return true; // async sendResponse
    }
    if (message.type === ns.MSG.INLINE_ACTIVE) {
      triggerOnActiveTab();
    }
    return false;
  });

  ns.inlineResolve = Object.freeze({ resolveRefs, triggerOnActiveTab });
})();
