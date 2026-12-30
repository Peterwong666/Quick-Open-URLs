// Hover popup for list-preview: one reused .lhp-popup element showing the
// resolved images (loading text / no-image WAR logo otherwise), positioned
// against the hovered anchor and clamped to the viewport.
(function () {
  const ns = self.LHP;
  if (ns.hoverPopup) return;

  const C = ns.CONST;
  const { state } = ns.listPreview;

  let hoverTimer = null;
  let popup = null;

  function ensurePopup() {
    if (popup) {
      return popup;
    }
    popup = document.createElement("div");
    popup.className = "lhp-popup";
    popup.style.display = "none";
    document.body.appendChild(popup);
    return popup;
  }

  function renderPopup(anchor) {
    const el = ensurePopup();
    // The width setting drives the CSS max-width; height is never forced.
    el.style.setProperty("--lhp-max-width", `${state.settings.thumbWidth}px`);
    el.replaceChildren();
    const href = ns.url.normalize(anchor.href);

    if (state.noImageLinks.has(href)) {
      const logo = document.createElement("img");
      logo.className = "lhp-noimage";
      logo.src = chrome.runtime.getURL("icons/no-image.svg");
      logo.alt = "该详情页无图片";
      el.appendChild(logo);
      return el;
    }

    const srcs = (state.previews.get(href) || []).filter(ns.url.isHttp);

    if (srcs.length === 0) {
      const loading = document.createElement("div");
      loading.className = "lhp-loading";
      loading.textContent = "缩略图生成中…";
      el.appendChild(loading);
      return el;
    }

    const row = document.createElement("div");
    row.className = "lhp-row";
    for (const src of srcs) {
      const image = document.createElement("img");
      image.src = src;
      image.alt = "";
      // No forced ratio: the image renders at its intrinsic aspect ratio,
      // capped to the configured width by CSS. A deleted direct link must not
      // render as a broken-image icon.
      image.addEventListener("error", () => image.remove());
      row.appendChild(image);
    }
    el.appendChild(row);
    return el;
  }

  function positionPopup(el, anchor) {
    const rect = anchor.getBoundingClientRect();
    el.style.visibility = "hidden";
    el.style.display = "block";

    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const maxLeft = window.innerWidth - width - C.VIEWPORT_MARGIN_PX;
    const left = Math.max(
      C.VIEWPORT_MARGIN_PX,
      Math.min(rect.left, maxLeft)
    );

    let top = rect.bottom + C.POPUP_GAP_PX;
    if (top + height > window.innerHeight - C.VIEWPORT_MARGIN_PX) {
      const above = rect.top - height - C.POPUP_GAP_PX;
      top = above >= C.VIEWPORT_MARGIN_PX ? above : C.VIEWPORT_MARGIN_PX;
    }

    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.visibility = "visible";
  }

  function showPopup(anchor) {
    const el = renderPopup(anchor);
    positionPopup(el, anchor);
  }

  function hidePopup() {
    if (popup) {
      popup.style.display = "none";
    }
  }

  /* ---------------- Hover handling ---------------- */

  const selector = ns.siteRegistry.listLinkSelector;

  document.addEventListener("mouseover", (event) => {
    const anchor = event.target.closest(selector);
    if (!anchor || !state.tracked.has(ns.url.normalize(anchor.href))) {
      return;
    }
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => showPopup(anchor), C.HOVER_DELAY_MS);
  });

  document.addEventListener("mouseout", (event) => {
    const anchor = event.target.closest(selector);
    if (!anchor) {
      return;
    }
    const related = event.relatedTarget;
    if (related && anchor.contains(related)) {
      return;
    }
    clearTimeout(hoverTimer);
    hidePopup();
  });

  ns.hoverPopup = Object.freeze({ hidePopup });
})();
