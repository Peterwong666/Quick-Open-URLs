// open-selected-urls feature (ported from the standalone Quick-Open-URLs
// extension): extract every URL in the current selection and open them in
// background tabs, with dedup / reverse / random / lazy-loading rewrite /
// tab groups. Chrome has no contextualIdentities or chrome.search, so those
// branches of the original were dropped during the port.
(function () {
  const ns = self.LHP;
  if (ns.openUrls) return;

  const NO_TAB_GROUP_ID = -1;
  const NEW_TAB_GROUP_ID = -2;
  const GROUP_TITLE = "快速打开组";

  function hasValidSchema(url) {
    try {
      new URL(url);
      return true;
    } catch (error) {
      return false;
    }
  }

  function getSchema(url) {
    return hasValidSchema(url)
      ? new URL(url).protocol.replace(":", "")
      : "";
  }

  function canLazyLoad(url) {
    return ns.CONST.NO_LAZY_LOAD_SCHEMES.indexOf(getSchema(url)) === -1;
  }

  // Fisher-Yates on a fresh copy; the input array is never mutated.
  function shuffleArray(arr) {
    const result = [...arr];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function splitInputLines(text, deduplicate) {
    const lines = text
      .split(/\r\n?|\n/)
      .filter((line) => line.trim() !== "");
    return deduplicate ? [...new Set(lines)] : lines;
  }

  // Extract every URL from a single line of text (Gruber-derived regex,
  // unchanged from the original extension).
  function extractURLsFromText(text) {
    const urlregex =
      /\b((?:[a-z][\w-]+:(?:\/{1,3}|[a-z0-9%])|www\d{0,3}[.]|[a-z0-9.-]+[.][a-z]{2,4}\/)(?:[^\s()<>]+|\(([^\s()<>]+|(\([^\s()<>]+\)))*\))+(?:\(([^\s()<>]+|(\([^\s()<>]+\)))*\)|[^\s`!()[\]{};:'".,<>?«»“”‘’]))/gi;
    const matches = [];
    let match;
    while ((match = urlregex.exec(text)) !== null) {
      matches.push(match[0]);
    }
    return matches;
  }

  // Only web URLs may reach tabs.create: data:/javascript:/file: and friends
  // can execute script or spoof UI when opened directly.
  function isOpenableUrl(url) {
    const schema = getSchema(url);
    return schema === "http" || schema === "https";
  }

  async function groupCreatedTabs(createdTabs, tabGroupId) {
    if (tabGroupId == null || tabGroupId === NO_TAB_GROUP_ID) {
      return;
    }
    const tabIds = createdTabs
      .map((tab) => tab.id)
      .filter((id) => id !== undefined);
    if (tabIds.length === 0) {
      return;
    }
    try {
      if (tabGroupId === NEW_TAB_GROUP_ID) {
        const groupId = await chrome.tabs.group({ tabIds });
        await chrome.tabGroups.update(groupId, { title: GROUP_TITLE });
      } else {
        await chrome.tabs.group({ tabIds, groupId });
      }
    } catch (error) {
      console.error("分组失败", error);
    }
  }

  // Opens the URLs and returns the created tabs (empty when none found).
  async function openUrlsFromText(selectedText, settings) {
    // Text containing newlines is treated as a URL list (one per non-empty
    // line); a single line is scanned with the URL regex.
    let lines = [];
    if (selectedText.includes("\n")) {
      lines = splitInputLines(selectedText, settings.deduplicate);
    } else {
      const extracted = extractURLsFromText(selectedText);
      lines = settings.deduplicate ? [...new Set(extracted)] : extracted;
    }

    if (lines.length === 0) {
      return [];
    }

    if (settings.reverse) {
      lines = [...lines].reverse();
    }
    if (settings.random) {
      lines = shuffleArray(lines);
    }

    const createdTabs = [];
    for (const rawLine of lines) {
      let url = rawLine.trim();
      if (url === "") {
        continue;
      }

      // Bare "host/path" lines get an http:// scheme; tabs.create requires one.
      if (!hasValidSchema(url)) {
        url = "http://" + url;
      }
      if (!isOpenableUrl(url)) {
        continue;
      }

      // Defer the real navigation until the user focuses the tab: the tab
      // loads this extension page, which replaces itself on first focus.
      if (settings.lazyLoading) {
        url = chrome.runtime.getURL("pages/lazyloading.html#") + url;
      }

      try {
        const tab = await chrome.tabs.create({ url, active: false });
        createdTabs.push(tab);
      } catch (error) {
        console.error("创建标签失败", url, error);
      }
    }

    await groupCreatedTabs(createdTabs, settings.tabGroupId);
    return createdTabs;
  }

  // Read the selection in the active tab. The command/popup invocation carries
  // an activeTab user gesture, so this temporary injection needs no host
  // permission for the site.
  async function getSelectedText() {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab || !tab.id) {
      return null;
    }
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => window.getSelection().toString(),
      });
      return results[0]?.result || null;
    } catch (error) {
      // chrome://, the Web Store and other non-injectible pages reject the
      // injection. The gesture is a silent no-op there; letting the rejection
      // bubble would kill the service worker mid session.
      console.warn("无法在当前页面读取选区", error);
      return null;
    }
  }

  // Command/popup entry point: load the feature's settings section and open
  // the selection. An empty selection is a silent no-op (no popup by design).
  async function run() {
    const stored = await chrome.storage.local.get("settings");
    const settings = ns.mergeSettings(stored.settings).openUrls;
    const selectedText = await getSelectedText();
    if (!selectedText || selectedText.trim() === "") {
      return;
    }
    await openUrlsFromText(selectedText, settings);
  }

  ns.openUrls = Object.freeze({
    openUrlsFromText,
    splitInputLines,
    extractURLsFromText,
    shuffleArray,
    canLazyLoad,
  });
  ns.openSelectedUrls = Object.freeze({ run });
})();
