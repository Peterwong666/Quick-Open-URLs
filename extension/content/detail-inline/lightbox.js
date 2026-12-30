// Click-to-enlarge lightbox: a single page-level overlay reused for every
// image. Escape, backdrop click and body scroll-lock restore are handled here
// so galleries only render the inline thumbnails.
(function () {
  const ns = self.LHP;
  if (ns.lightbox) return;

  let overlay = null;
  let previousOverflow = "";

  function close() {
    if (!overlay) {
      return;
    }
    overlay.remove();
    overlay = null;
    document.body.style.overflow = previousOverflow;
  }

  function open(src) {
    if (overlay) {
      overlay.querySelector("img").src = src;
      return;
    }
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    overlay = document.createElement("div");
    overlay.className = "lhp-lightbox";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const image = document.createElement("img");
    image.className = "lhp-lightbox-img";
    image.alt = "";
    image.src = src;
    overlay.appendChild(image);

    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        close();
      }
    });

    document.body.appendChild(overlay);
  }

  // Registered exactly once per page: binding inside open() would stack a new
  // document-level listener on every open/close cycle that ends via backdrop.
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      close();
    }
  });

  ns.lightbox = Object.freeze({ open, close });
})();
