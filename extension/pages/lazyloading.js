// Lazy-loading redirect target: the tab opens this extension page with the
// real URL after '#', and navigation is deferred until the user focuses the
// tab. External file (not inline) because MV3 extension pages disallow inline
// scripts via their default CSP.
(function () {
  const targetUrl = window.location.hash.substring(1);
  if (targetUrl) {
    document.title = `[${targetUrl}]`;
    window.addEventListener(
      "focus",
      () => {
        window.location.replace(targetUrl);
      },
      { once: true }
    );
  } else {
    document.body.innerText = "无效链接！";
  }
})();
