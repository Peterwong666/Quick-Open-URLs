// Page-level toast shared by content-script features. One element, one timer:
// a new message replaces the previous one and restarts the 4s visibility.
(function () {
  const ns = self.LHP;
  if (ns.toast) return;

  const TOAST_VISIBLE_MS = 4000;
  let toastTimer = null;

  function show(text, level) {
    let toast = document.querySelector(".lhp-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "lhp-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = text;
    toast.dataset.level = level;
    toast.classList.add("lhp-toast-visible");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("lhp-toast-visible");
    }, TOAST_VISIBLE_MS);
  }

  ns.toast = Object.freeze({ show });
})();
