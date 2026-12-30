// list-preview content layer: collect ALL list links, drive the background
// worker batch by batch over a long-lived port (with SW-restart resume), and
// keep the resolved-URL/anchor state the hover popup reads.
(function () {
  const ns = self.LHP;
  if (ns.listPreview) return;

  const C = ns.CONST;
  const MSG = ns.MSG;

  // Single mutable state bag so the hover-popup module loaded next sees live
  // values (settings is reassigned in place on load/storage changes).
  const state = {
    settings: { ...ns.DEFAULT_SETTINGS },
    // detailUrl -> direct image URLs
    previews: new Map(),
    // detailUrl -> anchor element
    tracked: new Map(),
    // image direct URLs already handed to the browser cache
    preloaded: new Set(),
    // detail URLs whose latest attempt failed (sent back on RESUME)
    failedLinks: new Set(),
    // detail URLs confirmed to genuinely contain no preview image
    noImageLinks: new Set(),
  };

  let port = null;
  let allLinks = [];
  let cursor = 0; // next batch starts here; only advances on BATCH_DONE
  let batchNo = 0;
  let isRunning = false;
  let reconnectAttempts = 0;
  let autoObserver = null;
  let autoTimer = null;
  let autoWaitFinished = false;

  async function loadSettings() {
    try {
      const stored = await chrome.storage.local.get("settings");
      state.settings = ns.mergeSettings(stored.settings);
    } catch (error) {
      console.warn("列表预览设置加载失败，使用默认设置", error);
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      state.settings = ns.mergeSettings(changes.settings.newValue);
    }
  });

  // Resolve image hosts early so the first preview fetch skips DNS/connect time.
  function ensurePreconnect() {
    for (const host of C.PRECONNECT_HOSTS) {
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = host;
      document.head.appendChild(link);
    }
  }

  function collectAllLinks() {
    const anchors = document.querySelectorAll(ns.siteRegistry.listLinkSelector);
    const links = [];
    const seen = new Set();
    for (const anchor of anchors) {
      const href = ns.url.normalize(anchor.href);
      if (!state.tracked.has(href)) {
        state.tracked.set(href, anchor);
      }
      if (!seen.has(href)) {
        seen.add(href);
        links.push(href);
      }
    }
    return links;
  }

  /* ---------------- Batch protocol ---------------- */

  function sendNextBatch() {
    if (!isRunning || cursor >= allLinks.length) {
      return;
    }
    const size = state.settings.linkCount;
    const links = allLinks.slice(cursor, cursor + size);
    batchNo += 1;
    try {
      port.postMessage({
        type: MSG.BATCH,
        links,
        batchNo,
        last: cursor + links.length >= allLinks.length,
      });
    } catch (error) {
      console.warn("batch not sent:", error);
    }
  }

  function connectPort(isResume) {
    port = chrome.runtime.connect({ name: C.PORT_NAME });

    port.onMessage.addListener((message) => {
      if (message.type === MSG.STARTED) {
        reconnectAttempts = 0;
        if (!isResume) {
          cursor = 0;
          batchNo = 0;
        }
        sendNextBatch();
      } else if (message.type === MSG.BATCH_DONE) {
        cursor += state.settings.linkCount;
        const groups = Math.ceil(allLinks.length / state.settings.linkCount);
        if (groups > 1 && cursor < allLinks.length) {
          ns.toast.show(
            `第 ${message.batchNo} 组完成（共 ${groups} 组），继续处理…`,
            "info"
          );
        }
        sendNextBatch();
      } else if (message.type === MSG.PROGRESS) {
        applyProgress(message);
      } else if (message.type === MSG.ALL_DONE) {
        isRunning = false;
        showFinal(message);
      }
    });

    port.onDisconnect.addListener(() => {
      port = null;
      if (!isRunning) {
        return;
      }
      // The service worker was restarted (or briefly cycled): reattach and
      // resume from the unacknowledged batch. Closing the tab tears everything
      // down too, so this code path never runs for a real close.
      if (reconnectAttempts >= C.MAX_RECONNECTS) {
        isRunning = false;
        ns.toast.show(
          "后台服务多次重连失败，已停止。请重新点击「生成缩略图」。",
          "error"
        );
        return;
      }
      reconnectAttempts += 1;
      setTimeout(() => {
        if (!isRunning) {
          return;
        }
        connectPort(true);
        try {
          // cursor links were acknowledged before the restart; hand them (and
          // the known failures) over so the new SW starts with correct counters.
          port.postMessage({
            type: MSG.RESUME,
            total: allLinks.length,
            done: cursor,
            failed: [...state.failedLinks],
            noImage: [...state.noImageLinks],
            settings: state.settings,
          });
        } catch (error) {
          // The new port died immediately: its own onDisconnect will retry.
          console.warn("resume not sent:", error.message);
        }
      }, C.RECONNECT_DELAY_MS);
    });
  }

  function startGeneration() {
    // Ignore duplicate triggers mid-run (Alt+P + popup): they would open a
    // second port and restart the whole list.
    if (isRunning) {
      return;
    }
    allLinks = collectAllLinks();
    if (allLinks.length === 0) {
      ns.toast.show("当前页面未找到列表链接", "error");
      return;
    }
    autoWaitFinished = true;
    stopAutoWait();
    isRunning = true;
    reconnectAttempts = 0;
    state.failedLinks.clear();
    state.noImageLinks.clear();
    connectPort(false);
    port.postMessage({
      type: MSG.START,
      total: allLinks.length,
      settings: state.settings,
    });
    ns.toast.show(
      `开始处理 ${allLinks.length} 个链接（每组 ${state.settings.linkCount} 个）…`,
      "info"
    );
  }

  // Lightweight preload: hand the direct URL to the browser's image cache
  // without inserting into the DOM (no decode cost). On hover the <img> reads
  // from cache.
  function preloadSrcs(srcs) {
    for (const src of srcs) {
      if (!state.preloaded.has(src)) {
        state.preloaded.add(src);
        const image = new Image();
        image.src = src;
      }
    }
  }

  /* ---------------- Background messages ---------------- */

  function applyProgress(message) {
    const href = ns.url.normalize(message.link);
    const validSrcs = Array.isArray(message.srcs)
      ? message.srcs.filter(ns.url.isHttp)
      : [];
    const anchor = state.tracked.get(href);
    if (message.noImage) {
      state.previews.delete(href);
      state.noImageLinks.add(href);
      state.failedLinks.delete(href);
      if (anchor) {
        anchor.classList.add("lhp-noimage-link");
        anchor.classList.remove("lhp-ready", "lhp-failed");
        anchor.title = "该详情页没有图片";
      }
      return;
    }
    if (validSrcs.length > 0) {
      state.previews.set(href, validSrcs);
      state.failedLinks.delete(href);
      state.noImageLinks.delete(href);
      preloadSrcs(validSrcs);
      if (anchor) {
        anchor.classList.add("lhp-ready");
        anchor.classList.remove("lhp-failed", "lhp-noimage-link");
        anchor.removeAttribute("title");
      }
    } else {
      state.failedLinks.add(href);
      if (anchor) {
        anchor.classList.add("lhp-failed");
        anchor.classList.remove("lhp-ready", "lhp-noimage-link");
      }
    }
  }

  function showFinal(message) {
    const noImage = Array.isArray(message.noImage) ? message.noImage : [];
    const failedCount = message.failed.length;
    const okCount = message.done - failedCount - noImage.length;
    for (const failedLink of message.failed) {
      const anchor = state.tracked.get(ns.url.normalize(failedLink));
      if (anchor) {
        anchor.title = "图片可能已失效，请点击链接查看";
      }
    }
    if (failedCount === 0) {
      if (noImage.length === 0) {
        ns.toast.show(`✓ 已成功生成 ${okCount} 个链接的缩略图`, "success");
      } else {
        ns.toast.show(
          `✓ 已完成 ${okCount + noImage.length} 个链接（其中 ${noImage.length} 个详情页无图片）`,
          "success"
        );
      }
    } else {
      ns.toast.show(
        `全部完成：有图 ${okCount} 个，无图 ${noImage.length} 个，失败 ${failedCount} 个（悬停 ⚠ 查看）`,
        "error"
      );
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === MSG.RUN) {
      startGeneration();
    }
  });

  function stopAutoWait() {
    if (autoObserver) {
      autoObserver.disconnect();
      autoObserver = null;
    }
    clearTimeout(autoTimer);
    autoTimer = null;
  }

  function tryAutoStart() {
    if (autoWaitFinished) {
      return;
    }
    if (!document.querySelector(ns.siteRegistry.listLinkSelector)) {
      return;
    }
    startGeneration();
  }

  function startAuto() {
    // The manifest only injects this script on the two supported hosts.
    // Registered detail pages are excluded; other pages only start once a
    // matching result link actually exists.
    if (autoWaitFinished || ns.siteRegistry.matchDetail(location.href)) {
      return;
    }

    tryAutoStart();
    if (autoWaitFinished) {
      return;
    }

    autoObserver = new MutationObserver(tryAutoStart);
    autoObserver.observe(document.body, { childList: true, subtree: true });
    autoTimer = setTimeout(() => {
      autoWaitFinished = true;
      stopAutoWait();
    }, C.LIST_AUTO_WAIT_MS);
  }

  async function init() {
    ensurePreconnect();
    await loadSettings();
    startAuto();
  }

  ns.listPreview = Object.freeze({ init, startGeneration, state });
})();
