// Central message/port type names. A single source of truth prevents the
// feature modules from accidentally colliding on string literals.
(function () {
  const ns = (self.LHP = self.LHP || {});
  if (ns.MSG) return;

  ns.MSG = Object.freeze({
    // list-preview: one-shot runtime messages
    RUN: "RUN",
    RUN_ACTIVE: "RUN_ACTIVE",
    GET_STATUS: "GET_STATUS",
    // list-preview: lhp-session port protocol
    START: "START",
    BATCH: "BATCH",
    RESUME: "RESUME",
    STARTED: "STARTED",
    BATCH_DONE: "BATCH_DONE",
    PROGRESS: "PROGRESS",
    ALL_DONE: "ALL_DONE",
    // detail-inline: content asks the SW to resolve refs (one-shot);
    // INLINE_RUN = SW tells content to run a manual pass;
    // INLINE_ACTIVE = popup asks the SW to trigger a pass on the active tab.
    INLINE_RESOLVE: "INLINE_RESOLVE",
    INLINE_RUN: "INLINE_RUN",
    INLINE_ACTIVE: "INLINE_ACTIVE",
  });
})();
