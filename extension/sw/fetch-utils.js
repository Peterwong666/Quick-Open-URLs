// Service-worker-side HTTP helpers: plain-text fetch with an abort timeout and
// one retry after a short delay.
(function () {
  const ns = self.LHP;
  if (ns.fetchUtils) return;

  async function fetchText(url) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      ns.CONST.FETCH_TIMEOUT_MS
    );
    try {
      const resp = await fetch(url, {
        credentials: "include",
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} for ${url}`);
      }
      return await resp.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async function withRetry(task) {
    try {
      return await task();
    } catch (firstError) {
      await new Promise((resolve) =>
        setTimeout(resolve, ns.CONST.RETRY_DELAY_MS)
      );
      return await task();
    }
  }

  ns.fetchUtils = Object.freeze({ fetchText, withRetry });
})();
