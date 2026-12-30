// Small URL/predicate helpers used from every context.
(function () {
  const ns = (self.LHP = self.LHP || {});
  if (ns.url) return;

  ns.url = Object.freeze({
    // Detail links are compared/keyed without fragments or trailing slashes.
    normalize(url) {
      return url.split("#")[0].replace(/\/+$/, "");
    },

    unique(values) {
      return [...new Set(values)];
    },

    // Only accept http(s) strings from resolved messages; anything else is
    // dropped (e.g. javascript: URLs from untrusted description text).
    isHttp(value) {
      if (typeof value !== "string") {
        return false;
      }
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch (error) {
        return false;
      }
    },
  });
})();
