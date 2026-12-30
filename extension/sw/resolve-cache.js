// In-memory TTL cache of resolved detail images. The service worker can be
// evicted at any time, so this is intentionally not persisted: a fresh SW
// simply re-resolves. Keys are normalized detail URLs; callers that need
// separate slot families (list-preview vs detail-inline) add their own prefix.
(function () {
  const ns = self.LHP;
  if (ns.resolveCache) return;

  const cache = new Map();

  const resolveCache = {
    read(linkUrl) {
      const key = ns.url.normalize(linkUrl);
      const entry = cache.get(key);
      if (!entry) {
        return null;
      }
      if (entry.expiresAt <= Date.now()) {
        cache.delete(key);
        return null;
      }
      return entry;
    },

    write(linkUrl, entry, ttlMs) {
      cache.set(ns.url.normalize(linkUrl), {
        srcs: entry.srcs,
        noImage: entry.noImage,
        expiresAt: Date.now() + ttlMs,
      });
    },

    sweep(now) {
      for (const [key, entry] of cache) {
        if (entry.expiresAt <= now) {
          cache.delete(key);
        }
      }
    },

    // Test/debug only.
    get size() {
      return cache.size;
    },
  };

  ns.resolveCache = Object.freeze(resolveCache);
})();
