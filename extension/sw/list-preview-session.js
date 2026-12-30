// list-preview service-worker layer: per-tab sessions, the lhp-session port
// batch protocol, 3-worker concurrency with a final retry pass, badge text,
// stop notifications and the popup-facing RUN_ACTIVE/GET_STATUS messages.
(function () {
  const ns = self.LHP;
  if (ns.listPreviewSession) return;

  const C = ns.CONST;
  const MSG = ns.MSG;

  // tabId -> session
  const sessions = new Map();

  // Best-effort port post: the content script may have navigated away or
  // closed the tab, so a failed delivery must never abort processing.
  function postToSession(session, payload) {
    try {
      session.port.postMessage(payload);
    } catch (error) {
      console.warn("port message not delivered:", payload.type, error.message);
    }
  }

  // Best-effort tab message (RUN trigger from commands/popup).
  async function postToTab(tabId, payload) {
    try {
      await chrome.tabs.sendMessage(tabId, payload);
    } catch (error) {
      console.warn("tab message not delivered:", payload.type, error.message);
    }
  }

  async function runOnActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id != null) {
      await postToTab(tab.id, { type: MSG.RUN });
    }
  }

  async function resolveOne(session, linkUrl) {
    const ttlMs = session.settings.ttlMinutes * 60_000;
    const imagesPerLink = session.settings.imagesPerLink;
    let result = null; // { srcs, noImage }
    try {
      const cached = ns.resolveCache.read("l:" + linkUrl);
      result = cached
        ? {
            srcs: cached.srcs.slice(0, imagesPerLink),
            noImage: cached.noImage,
          }
        : await ns.resolveDetail(linkUrl, imagesPerLink);
      if (!cached) {
        ns.resolveCache.write(
          "l:" + linkUrl,
          { srcs: result.srcs, noImage: result.noImage },
          ttlMs
        );
      }
      session.failures.delete(linkUrl);
    } catch (error) {
      session.failures.add(linkUrl);
      console.warn("detail failed:", linkUrl, error);
    }
    session.done += 1;
    // Keep noImage symmetric with failures: add on no-image, remove otherwise
    // (a reprocessed link may have flipped state after an SW restart).
    if (result?.noImage) {
      session.noImage.add(linkUrl);
    } else {
      session.noImage.delete(linkUrl);
    }
    postToSession(session, {
      type: MSG.PROGRESS,
      link: linkUrl,
      srcs: result?.srcs || [],
      noImage: result?.noImage || false,
      done: session.done,
      total: session.total,
    });
    return result != null;
  }

  // Badge calls fail once the tab has closed; never let that abort a batch.
  async function setBadge(session, text, color) {
    try {
      if (color) {
        await chrome.action.setBadgeBackgroundColor({
          color,
          tabId: session.tabId,
        });
      }
      await chrome.action.setBadgeText({ text, tabId: session.tabId });
    } catch (error) {
      console.warn("badge not set:", error.message);
    }
  }

  // One batch = up to CONCURRENCY workers pulling from a shared cursor.
  async function processBatch(session, links) {
    await setBadge(session, `0/${links.length}`, "#555555");

    let cursor = 0;
    const worker = async () => {
      while (cursor < links.length && !session.cancelled) {
        const index = cursor;
        cursor += 1;
        await resolveOne(session, links[index]);
        if (!session.cancelled) {
          await setBadge(
            session,
            `${Math.min(cursor, links.length)}/${links.length}`
          );
        }
      }
    };

    await Promise.all(
      Array.from(
        { length: Math.min(C.CONCURRENCY, links.length) },
        worker
      )
    );
  }

  // One final fresh pass over everything that failed during normal batches;
  // transient timeouts (e.g. a slow image host) often succeed here, while
  // genuinely deleted images fail again and stay marked as failed.
  async function retryFailures(session) {
    if (session.failures.size === 0) {
      return;
    }
    const links = [...session.failures];
    session.done -= links.length; // retries count back into the in-progress total
    await processBatch(session, links);
  }

  async function finishSession(session) {
    const failedCount = session.failures.size;
    session.state = "done";
    session.finishedAt = Date.now();
    await setBadge(
      session,
      failedCount ? `!${failedCount}` : "✓",
      failedCount ? "#b34020" : "#1f7a3d"
    );
    postToSession(session, {
      type: MSG.ALL_DONE,
      total: session.total,
      done: session.done,
      failed: [...session.failures],
      noImage: [...session.noImage],
    });
  }

  async function stopSession(session) {
    // The list already finished: closing the tab must not look like an
    // interruption ("stopped at 100/100"), so just clean up.
    if (session.state === "done") {
      sessions.delete(session.tabId);
      return;
    }
    session.cancelled = true;
    sessions.delete(session.tabId);
    // The tab is already gone at this point, so badge calls may throw "No
    // tab"; the stop notification below must still be sent.
    try {
      await chrome.action.setBadgeText({ text: "⏹", tabId: session.tabId });
      await chrome.action.setBadgeBackgroundColor({
        color: "#7a6a1f",
        tabId: session.tabId,
      });
    } catch (error) {
      console.warn("stop badge not set:", error.message);
    }
    try {
      // Encode progress in the ID: getAll() does not reliably expose message
      // contents on every platform (e.g. macOS native notification center).
      const notificationId = `lhp-stop-${session.tabId}-${session.done}-${session.total}`;
      await chrome.notifications.create(notificationId, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "列表缩略图预览",
        message: `已停止后台处理（已完成 ${session.done}/${session.total}）`,
      });
    } catch (error) {
      console.warn("stop notification failed:", error.message);
    }
  }

  function startSession(
    tabId,
    port,
    total,
    settings,
    initialDone = 0,
    initialFailures = [],
    initialNoImage = []
  ) {
    const existing = sessions.get(tabId);
    if (existing) {
      // Re-trigger (new run) or reconnect replaces the old session; cancel its
      // in-flight workers and clear any pending disconnect grace timer.
      existing.cancelled = true;
      clearTimeout(existing.graceTimer);
    }
    const session = {
      tabId,
      port,
      settings,
      total,
      done: initialDone,
      failures: new Set(initialFailures),
      noImage: new Set(initialNoImage),
      state: "running",
      cancelled: false,
      finishedAt: null,
      graceTimer: null,
    };
    sessions.set(tabId, session);
    return session;
  }

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== C.PORT_NAME) {
      return;
    }
    const tabId = port.sender.tab?.id;
    if (tabId == null) {
      return;
    }

    port.onMessage.addListener((message) => {
      if (message.type === MSG.START) {
        const session = startSession(
          tabId,
          port,
          message.total,
          message.settings
        );
        postToSession(session, { type: MSG.STARTED });
        return;
      }
      if (message.type === MSG.RESUME) {
        // Restarted SW: initialize with the links already acknowledged (and
        // the known failures) so final totals stay correct.
        const session = startSession(
          tabId,
          port,
          message.total,
          message.settings,
          message.done || 0,
          Array.isArray(message.failed) ? message.failed : [],
          Array.isArray(message.noImage) ? message.noImage : []
        );
        postToSession(session, { type: MSG.STARTED });
        return;
      }

      const session = sessions.get(tabId);
      if (!session || session.port !== port || session.cancelled) {
        return;
      }

      if (message.type === MSG.BATCH) {
        processBatch(session, message.links)
          .then(async () => {
            if (session.cancelled) {
              return;
            }
            postToSession(session, {
              type: MSG.BATCH_DONE,
              batchNo: message.batchNo,
              done: session.done,
              total: session.total,
            });
            if (message.last) {
              await retryFailures(session);
              if (!session.cancelled) {
                await finishSession(session);
              }
            }
          })
          .catch((error) => console.warn("batch failed:", error));
      }
    });

    port.onDisconnect.addListener(() => {
      const session = sessions.get(tabId);
      if (!session || session.port !== port) {
        return; // already replaced by a reconnect/new run
      }
      // Give a fast reconnect after an SW restart a short window to reattach.
      // A real close/navigation-away (nothing reconnects) reaches the stop.
      session.graceTimer = setTimeout(() => {
        stopSession(session).catch((error) =>
          console.warn("stop failed:", error)
        );
      }, C.DISCONNECT_GRACE_MS);
    });
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === MSG.RUN_ACTIVE) {
      runOnActiveTab();
      sendResponse({ ok: true });
      return false;
    }
    if (message.type === MSG.GET_STATUS) {
      // The popup opens over the active tab; report that tab's session.
      chrome.tabs
        .query({ active: true, currentWindow: true })
        .then(([tab]) => {
          const session = tab ? sessions.get(tab.id) : null;
          sendResponse(
            session
              ? {
                  state: session.state,
                  done: session.done,
                  total: session.total,
                  failures: [...session.failures],
                  noImage: [...session.noImage],
                  finishedAt: session.finishedAt,
                }
              : {
                  state: "idle",
                  done: 0,
                  total: 0,
                  failures: [],
                  noImage: [],
                  finishedAt: null,
                }
          );
        })
        .catch((error) => console.warn("status query failed:", error));
      return true;
    }
    return false;
  });

  ns.listPreviewSession = Object.freeze({ runOnActiveTab });
})();
