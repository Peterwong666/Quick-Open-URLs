// Two-level resolver: detail page description text -> image references ->
// (for image-host page links) direct image URLs. Moved verbatim from the
// monolithic background.js; the only structural change is that the apibay
// decision now reads the shared site registry while keeping the exact same
// branch semantics (no registry match = fetch HTML and read the NFO).
(function () {
  const ns = self.LHP;
  if (ns.resolveDetail) return;

  const {
    TPB_API_BASE,
    ZAMFI_PAGE_PATH_RE,
    extractNfoText,
    collectImageRefs,
    readOgImage,
    firstContentImage,
  } = ns.imageRefs;
  const { fetchText, withRetry } = ns.fetchUtils;

  // Description text of a /description.php?id=<id> link on the new
  // thepiratebay.org template. Throws on a malformed id, non-JSON response or a
  // missing descr field so callers mark the link failed and retry it.
  async function fetchTpbDescriptionText(linkUrl) {
    const id = new URL(linkUrl).searchParams.get("id");
    if (!id || !/^\d+$/.test(id)) {
      throw new Error(`invalid description.php id in ${linkUrl}`);
    }
    const json = await fetchText(`${TPB_API_BASE}/t.php?id=${id}`);
    let data;
    try {
      data = JSON.parse(json);
    } catch (error) {
      throw new Error(`invalid JSON from t.php?id=${id}: ${error.message}`);
    }
    if (
      data === null ||
      typeof data !== "object" ||
      typeof data.descr !== "string"
    ) {
      throw new Error(`missing descr in t.php?id=${id}`);
    }
    return data.descr;
  }

  async function resolveImagePage(pageUrl) {
    // Zamfi hosts reject the bare /img-<hash> path with 404; the .html suffix
    // is the canonical form.
    const normalizedPageUrl = ZAMFI_PAGE_PATH_RE.test(pageUrl)
      ? `${pageUrl}.html`
      : pageUrl;
    const html = await fetchText(normalizedPageUrl);
    const ogSrc = readOgImage(html);
    // Chevereto hosts expose the direct image via og:image; Zamfi hosts do
    // not, so fall back to the content <img>. Resolve against the page URL so
    // relative or protocol-relative values become absolute.
    const rawSrc = ogSrc || firstContentImage(html, normalizedPageUrl);
    return new URL(rawSrc, normalizedPageUrl).href;
  }

  // Fetch the plain-text description/NFO of a detail URL. thepiratebay.org's
  // description.php is a client-side shell, so its text comes from the apibay
  // JSON API; other sites are fetched as HTML and read inside the NFO block.
  // Returns null when the page has no NFO block; throws on fetch failures.
  async function resolveDescriptionText(linkUrl) {
    const site = ns.siteRegistry.matchDetail(linkUrl);
    // Hostname AND path via the registry: another site's links must never be
    // routed into apibay (numeric id namespaces would not line up).
    if (site?.detail.descriptionSource === "apibay") {
      return withRetry(() => fetchTpbDescriptionText(linkUrl));
    }
    const html = await withRetry(() => fetchText(linkUrl));
    return extractNfoText(html);
  }

  // Resolve direct image URLs out of description text. Host pages are walked
  // first (each may fail independently), direct links fill the remaining
  // slots; limit=Infinity returns everything (detail-inline). Throws when no
  // reference resolves to an image.
  async function resolveImagesFromText(text, { limit = Infinity } = {}) {
    const { directUrls, pageUrls } = collectImageRefs(text);
    const srcs = [];
    // Walk every host page until the budget is filled, so a deleted first
    // link does not hide a live later one.
    for (const pageUrl of pageUrls) {
      if (srcs.length >= limit) {
        break;
      }
      try {
        srcs.push(await withRetry(() => resolveImagePage(pageUrl)));
      } catch (error) {
        console.warn("image page failed:", pageUrl, error);
      }
    }
    // Direct links fill any slots the host pages did not (zero extra fetch).
    for (const directUrl of directUrls) {
      if (srcs.length >= limit) {
        break;
      }
      srcs.push(directUrl);
    }
    if (srcs.length === 0) {
      throw new Error("no images resolved from description text");
    }
    return Object.freeze(srcs);
  }

  // Returns { srcs, noImage }. noImage is terminal: the detail page loaded but
  // its description/NFO contains no image reference at all (distinct from a
  // failed fetch).
  async function resolveDetail(linkUrl, imagesPerLink) {
    const descriptionText = await resolveDescriptionText(linkUrl);
    if (descriptionText === null) {
      return Object.freeze({ srcs: Object.freeze([]), noImage: true });
    }
    const { directUrls, pageUrls } = collectImageRefs(descriptionText);
    if (directUrls.length === 0 && pageUrls.length === 0) {
      return Object.freeze({ srcs: Object.freeze([]), noImage: true });
    }
    const srcs = await resolveImagesFromText(descriptionText, {
      limit: imagesPerLink,
    });
    return Object.freeze({ srcs: Object.freeze([...srcs]), noImage: false });
  }

  ns.resolveDetail = resolveDetail;
  ns.resolveDescriptionText = resolveDescriptionText;
  ns.resolveImagesFromText = resolveImagesFromText;
  ns.resolveImagePage = resolveImagePage;
  ns.fetchTpbDescriptionText = fetchTpbDescriptionText;
})();
