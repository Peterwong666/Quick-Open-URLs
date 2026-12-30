// Settings schema shared by the service worker, content scripts and options
// page. Everything lives under the single chrome.storage.local "settings" key
// (feature modules add their own nested sections; reads always merge defaults
// so older stored objects stay valid).
(function () {
  const ns = (self.LHP = self.LHP || {});
  if (ns.DEFAULT_SETTINGS) return;

  const DEFAULT_OPEN_URLS = Object.freeze({
    lazyLoading: false,
    random: false,
    reverse: false,
    deduplicate: true,
    // -1 = no group, -2 = create a new group; any other value joins that group.
    tabGroupId: -1,
  });

  const DEFAULT_DETAIL_INLINE = Object.freeze({
    enabled: true,
    width: 720,
  });

  ns.DEFAULT_SETTINGS = Object.freeze({
    linkCount: 10,
    imagesPerLink: 2,
    thumbWidth: 660,
    ttlMinutes: 5,
    openUrls: DEFAULT_OPEN_URLS,
    detailInline: DEFAULT_DETAIL_INLINE,
  });

  ns.SETTING_LIMITS = Object.freeze({
    linkCount: { min: 1, max: 50 },
    imagesPerLink: { min: 1, max: 4 },
    thumbWidth: { min: 80, max: 2000 },
    ttlMinutes: { min: 1, max: 120 },
    detailInlineWidth: { min: 80, max: 2000 },
  });

  ns.clampNumber = function clampNumber(value, min, max) {
    return Math.min(max, Math.max(min, value));
  };

  // Nested feature sections are merged with their own defaults so an older
  // stored object (or a partial section from one options tab) stays valid;
  // unknown top-level sections are preserved on read and on write-back.
  ns.mergeSettings = function mergeSettings(stored) {
    const saved = stored || {};
    return {
      ...ns.DEFAULT_SETTINGS,
      ...saved,
      openUrls: {
        ...DEFAULT_OPEN_URLS,
        ...(saved.openUrls || {}),
      },
      detailInline: {
        ...DEFAULT_DETAIL_INLINE,
        ...(saved.detailInline || {}),
      },
    };
  };

  ns.loadSettings = async function loadSettings() {
    const stored = await chrome.storage.local.get("settings");
    return ns.mergeSettings(stored.settings);
  };
})();
