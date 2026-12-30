// Detail-inline scanner: walks a root subtree without ever splitting text
// nodes, classifies the plain-text image URLs in each text node (via the
// shared image-reference regexes) and groups them by nearest block ancestor.
// Each group becomes one gallery inserted right after that block.
(function () {
  const ns = self.LHP;
  if (ns.inlineScanner) return;

  // Text inside links/buttons/forms or extension-created nodes is not plain
  // text the user asked us to inline; done-blocks are skipped on later passes.
  const EXCLUDE_SELECTOR = [
    "script",
    "style",
    "noscript",
    "template",
    "textarea",
    "input",
    "select",
    "option",
    "a",
    "button",
    "[data-lhp-inline-root]",
    "[data-lhp-inline-done]",
  ].join(",");

  const BLOCK_TAGS = new Set([
    "ADDRESS",
    "ARTICLE",
    "ASIDE",
    "BLOCKQUOTE",
    "DETAILS",
    "DIALOG",
    "DD",
    "DIV",
    "DL",
    "DT",
    "FIELDSET",
    "FIGCAPTION",
    "FIGURE",
    "FOOTER",
    "FORM",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "HEADER",
    "HR",
    "LI",
    "MAIN",
    "NAV",
    "OL",
    "P",
    "PRE",
    "SECTION",
    "TABLE",
    "TD",
    "TH",
    "TR",
    "UL",
  ]);
  const BLOCK_DISPLAY_RE =
    /^(block|list-item|table|table-row|table-cell|table-caption|flex|grid|flow-root)$/;

  function nearestBlock(element, root) {
    let current = element;
    while (current && current !== root) {
      if (BLOCK_TAGS.has(current.tagName)) {
        return current;
      }
      const display = getComputedStyle(current).display;
      if (BLOCK_DISPLAY_RE.test(display)) {
        return current;
      }
      current = current.parentElement;
    }
    return root;
  }

  // seenUrls is owned by the controller and persists across observer passes:
  // the first block a URL appears in wins, globally.
  function collect(root, seenUrls) {
    const groups = new Map();
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.trim()) {
            return NodeFilter.FILTER_REJECT;
          }
          const parent = node.parentElement;
          if (!parent || parent.closest(EXCLUDE_SELECTOR)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );

    let textNode;
    while ((textNode = walker.nextNode())) {
      const { directUrls, pageUrls } = ns.imageRefs.collectImageRefs(
        textNode.nodeValue
      );
      // Page links first mirrors the service-worker resolution priority;
      // within a single text node (the normal NFO <pre> case) order is exact.
      const urls = [...pageUrls, ...directUrls];
      if (urls.length === 0) {
        continue;
      }
      const block = nearestBlock(textNode.parentElement, root);
      let blockUrls = groups.get(block);
      if (!blockUrls) {
        blockUrls = [];
        groups.set(block, blockUrls);
      }
      for (const url of urls) {
        if (!seenUrls.has(url)) {
          seenUrls.add(url);
          blockUrls.push(url);
        }
      }
    }

    return [...groups.entries()]
      .filter(([, urls]) => urls.length > 0)
      .map(([block, urls]) =>
        Object.freeze({ block, urls: Object.freeze(urls) })
      );
  }

  ns.inlineScanner = Object.freeze({ collect });
})();
