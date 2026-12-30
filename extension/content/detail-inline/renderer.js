// Turns scanner groups + service-worker resolution results into gallery
// elements inserted directly after the text block. Only element creation and
// attribute assignment here: the API returns validated http(s) URLs, and the
// apibay description text is rendered by the site itself (never by us).
(function () {
  const ns = self.LHP;
  if (ns.inlineRenderer) return;

  function createImage(src) {
    const image = document.createElement("img");
    image.className = "lhp-inline-img";
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = "";
    image.src = src;
    return image;
  }

  function renderGroup(group, results, width) {
    const srcs = group.urls.map((url) => results[url]).filter(Boolean);
    if (srcs.length === 0) {
      return null;
    }

    const gallery = document.createElement("div");
    gallery.className = "lhp-inline-gallery";
    gallery.setAttribute("data-lhp-inline-root", "1");
    gallery.style.setProperty("--lhp-inline-width", `${width}px`);

    let liveCount = 0;
    for (const src of srcs) {
      const image = createImage(src);
      liveCount += 1;
      image.addEventListener("error", () => {
        image.remove();
        liveCount -= 1;
        if (liveCount === 0) {
          gallery.remove();
        }
      });
      gallery.appendChild(image);
    }

    gallery.addEventListener("click", (event) => {
      if (event.target.tagName === "IMG") {
        ns.lightbox.open(event.target.currentSrc || event.target.src);
      }
    });

    // afterend on <body> would place the gallery outside the body element;
    // body-direct text (manual pass on a bare page) appends inside it.
    if (group.block === document.body) {
      group.block.appendChild(gallery);
    } else {
      group.block.insertAdjacentElement("afterend", gallery);
    }
    group.block.setAttribute("data-lhp-inline-done", "1");
    return gallery;
  }

  function renderGroups(groups, results, width) {
    return groups
      .map((group) => renderGroup(group, results, width))
      .filter(Boolean);
  }

  ns.inlineRenderer = Object.freeze({ renderGroups });
})();
