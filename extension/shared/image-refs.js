// Pure image-reference parsing shared by the service worker resolver and
// (later) the detail-inline DOM scanner. The regexes are moved verbatim from
// background.js — do not "tidy" them, tests pin their exact behaviour.
(function () {
  const ns = (self.LHP = self.LHP || {});
  if (ns.imageRefs) return;

  // Every image reference on a detail page lives inside the NFO block's plain
  // text: <div class="nfo"><pre>...URLs...</pre></div>. Scanning only that text
  // keeps ads/tracker junk out of the candidate set. A missing NFO is treated
  // as terminal no-image (callers must not fall back to the whole page).
  const NFO_PRE_RE =
    /<div[^>]*class=["'][^"']*\bnfo\b[^"']*["'][^>]*>[\s\S]*?<pre[^>]*>([\s\S]*?)<\/pre>/i;
  const META_OG_IMAGE_RE = /<meta\b[^>]*\bproperty=["']og:image["'][^>]*>/i;
  const META_CONTENT_RE = /\bcontent=["']([^"']+)["']/i;
  // Direct image links need no second fetch (the content script loads them via
  // <img>, zero host permissions). Domain-agnostic on purpose: new CDNs work
  // without an extension update.
  const DIRECT_IMAGE_RE =
    /https?:\/\/[^\s<>"'`[\]()]+?\.(?:jpe?g|png|webp|gif)(?:\?[^\s<>"'`[\]()]*)?/gi;
  // Host page links: Chevereto (/image/xxx) or Zamfi (/img-xxx[.html]). On
  // Zamfi hosts the .html suffix is mandatory (without it the page 404s). The
  // trailing boundary rejects a prefix of a direct-image path, e.g.
  // [img]https://h/image/791/Name.jpg[/img] must not match "/image/791".
  const IMAGE_PAGE_RE =
    /https?:\/\/[a-z0-9.-]+\/(?:image\/[A-Za-z0-9_-]+|img-[A-Za-z0-9]+(?:\.html)?)(?![\w./-])/g;
  const ZAMFI_PAGE_PATH_RE = /\/img-[A-Za-z0-9]+$/;
  // Whole tag + src, so class-based host detection (Zamfi's centred_resized) works.
  const IMG_TAG_RE = /<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi;
  const IMG_ASSET_RE = /icon|logo|spinner|loading|pixel|sprite|\.gif(\?|$)/i;
  // Chevereto medium/thumbnail derivatives, e.g. <hash>.md.jpg
  const THUMBNAIL_RE = /[.-](?:md|th)\./i;
  // The new thepiratebay.org template renders description.php as a JS shell;
  // the description text is only available from this JSON API (t.php?id=<n>).
  const TPB_API_BASE = "https://apibay.org";

  function extractNfoText(html) {
    const match = html.match(NFO_PRE_RE);
    return match ? match[1] : null;
  }

  // Image references inside description/NFO text: direct image URLs (zero
  // extra fetch) and host page links resolved in a second step. Both lists are
  // de-duplicated; callers decide which to walk first.
  function collectImageRefs(text) {
    return {
      directUrls: ns.url.unique(text.match(DIRECT_IMAGE_RE) || []),
      pageUrls: ns.url.unique(text.match(IMAGE_PAGE_RE) || []),
    };
  }

  // og:image, independent of meta attribute order (property/content).
  function readOgImage(html) {
    const tag = html.match(META_OG_IMAGE_RE);
    if (!tag) {
      return null;
    }
    const content = tag[0].match(META_CONTENT_RE);
    return content ? content[1] : null;
  }

  // Pick the content image from a host page without og:image (Zamfi). Prefer
  // the Zamfi content image (class*=centr or /upload/big/ path), then any
  // full-size image over Chevereto .md/.th derivatives.
  function firstContentImage(html, pageUrl) {
    const candidates = [];
    let tagMatch;
    while ((tagMatch = IMG_TAG_RE.exec(html)) !== null) {
      const src = tagMatch[1];
      const isZamfiContent =
        /class=["'][^"']*centr/i.test(tagMatch[0]) ||
        /\/upload\/(?:big|image)\//.test(src);
      // Asset filter applies to decorative images only; a Zamfi content image
      // is accepted even if it happens to be a .gif.
      if (!isZamfiContent && IMG_ASSET_RE.test(src)) {
        continue;
      }
      candidates.push({ src, isZamfiContent });
    }
    const pick =
      candidates.find((candidate) => candidate.isZamfiContent) ||
      candidates.find((candidate) => !THUMBNAIL_RE.test(candidate.src)) ||
      candidates[0];
    if (!pick) {
      throw new Error(`no content image found in ${pageUrl}`);
    }
    return new URL(pick.src, pageUrl).href;
  }

  ns.imageRefs = Object.freeze({
    NFO_PRE_RE,
    DIRECT_IMAGE_RE,
    IMAGE_PAGE_RE,
    ZAMFI_PAGE_PATH_RE,
    TPB_API_BASE,
    extractNfoText,
    collectImageRefs,
    readOgImage,
    firstContentImage,
  });
})();
