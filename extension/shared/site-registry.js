// Declarative site support table. Previously the per-site rules were spread
// across the manifest, the content-script link selector and a hostname branch
// in the service worker; they now live next to each other. Behaviour must stay
// byte-for-byte equivalent to the old inline rules:
//  - the union selector string is unchanged,
//  - the tpb.org predicate is hostname + pathname only (the numeric-id
//    validation still happens inside the apibay fetcher).
(function () {
  const ns = (self.LHP = self.LHP || {});
  if (ns.siteRegistry) return;

  const SITES = Object.freeze([
    {
      id: "tpb-party",
      listLinkSelector: 'a[href*="/torrent/"]',
      detail: Object.freeze({
        descriptionSource: "dom-nfo",
        // Content-script auto-inline scans only this element (mirrors the
        // service worker's NFO-only regex scope).
        inlineScope: "div.nfo",
        test(url) {
          return (
            url.hostname === "tpb.party" && /^\/torrent\/\d+/.test(url.pathname)
          );
        },
      }),
    },
    {
      id: "tpb-org",
      listLinkSelector: 'a[href*="description.php?id="]',
      detail: Object.freeze({
        descriptionSource: "apibay",
        // description.php is a client-rendered shell, but the site's own
        // main.js fills <div id="description_text"><label id="descr"> with
        // the apibay text (innerHTML); auto-inline observes that element.
        inlineScope: "#description_text",
        test(url) {
          return (
            url.hostname === "thepiratebay.org" &&
            url.pathname.endsWith("/description.php")
          );
        },
      }),
    },
  ]);

  ns.siteRegistry = Object.freeze({
    sites: SITES,
    listLinkSelector: 'a[href*="/torrent/"], a[href*="description.php?id="]',

    // Returns the matched site for a detail URL, or null. Callers that have no
    // match keep the historical default (fetch the page HTML and read the NFO).
    matchDetail(urlString) {
      let parsed;
      try {
        parsed = new URL(urlString);
      } catch (error) {
        return null;
      }
      return SITES.find((site) => site.detail.test(parsed)) || null;
    },
  });
})();
