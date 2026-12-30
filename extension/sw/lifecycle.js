// Service-worker lifecycle wiring: install defaults, cache sweep alarm and
// command dispatch. Feature modules register their own chrome.* listeners;
// this file only owns cross-cutting startup and routes keyboard commands.
(function () {
  const ns = self.LHP;
  if (ns.lifecycle) return;

  const C = ns.CONST;

  chrome.runtime.onInstalled.addListener(async () => {
    const stored = await chrome.storage.local.get("settings");
    if (!stored.settings) {
      await chrome.storage.local.set({ settings: ns.DEFAULT_SETTINGS });
    }
    await chrome.alarms.create(C.SWEEP_ALARM, { periodInMinutes: 1 });
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== C.SWEEP_ALARM) {
      return;
    }
    ns.resolveCache.sweep(Date.now());
  });

  chrome.commands.onCommand.addListener(async (command) => {
    if (command === "generate-previews") {
      await ns.listPreviewSession.runOnActiveTab();
    } else if (command === "open-selected-urls") {
      await ns.openSelectedUrls.run();
    } else if (command === "inline-detail-images") {
      await ns.inlineResolve.triggerOnActiveTab();
    }
  });
})();
