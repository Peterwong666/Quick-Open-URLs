// Content-script entry point, loaded last in the manifest js array. Every
// feature module has registered its own listeners by now; this only starts
// what needs the DOM (scripts run at document_idle).
(function () {
  const ns = self.LHP;
  if (ns.bootstrap) return;
  ns.bootstrap = true;

  ns.listPreview.init();
  // Resolves to a silent no-op off registered detail pages / when disabled.
  ns.detailInline
    .startAuto()
    .catch((error) => console.warn("自动内联启动失败", error));
})();
