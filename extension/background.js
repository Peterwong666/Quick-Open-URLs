// Service worker entry point. Classic (non-module) worker: every layer is a
// classic script that hangs exports off self.LHP, loaded here in dependency
// order. Keep this list as the only wiring a new feature module needs.
importScripts(
  "shared/constants.js",
  "shared/messages.js",
  "shared/settings.js",
  "shared/url-utils.js",
  "shared/site-registry.js",
  "shared/image-refs.js",
  "sw/fetch-utils.js",
  "sw/resolve-cache.js",
  "sw/image-resolver.js",
  "sw/list-preview-session.js",
  "sw/open-selected-urls.js",
  "sw/inline-resolve.js",
  "sw/lifecycle.js"
);
