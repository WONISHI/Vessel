import darkReaderSource from "@resources/vendor/darkreader/darkreader.js?raw"

/** Builds an idempotent page-theme update for an isolated WebView document. */
export function guestAppearanceScript(dark: boolean, animate = false, includeRuntime = true) {
  const update = !dark ? "document.documentElement.dataset.vesselGuestTheme = 'light'; window.__vesselDarkReader?.disable();" : `
    document.documentElement.dataset.vesselGuestTheme = 'dark';
    if (!window.__vesselDarkReader) {
      const exports = {};
      const module = { exports };
      ${includeRuntime ? darkReaderSource : ""}
      window.__vesselDarkReader = exports;
      window.__vesselDarkReader.setFetchMethod(window.fetch.bind(window));
    }
    window.__vesselDarkReader.enable({
      brightness: 100,
      contrast: 100,
      sepia: 0,
      darkSchemeBackgroundColor: '#22272E',
      darkSchemeTextColor: '#CDD9E5'
    });
  `
  if (!animate) return `(() => { ${update} })();`
  return `(() => {
    const root = document.documentElement;
    const apply = () => { ${update} };
    if (root.dataset.vesselGuestTheme === '${dark ? "dark" : "light"}') return;
    if (!root.dataset.vesselGuestTheme || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { apply(); return; }
    let style = document.getElementById('vessel-guest-theme-transition');
    if (!style) {
      style = document.createElement('style'); style.id = 'vessel-guest-theme-transition'; style.className = 'darkreader';
      style.textContent = 'html[data-vessel-theme-animating]::view-transition-group(root){animation:none}html[data-vessel-theme-animating]::view-transition-old(root){animation:none;mix-blend-mode:normal;z-index:1}html[data-vessel-theme-animating]::view-transition-new(root){mix-blend-mode:normal;z-index:2;will-change:clip-path;animation:vessel-guest-theme-reveal 520ms cubic-bezier(.16,1,.3,1) both}@keyframes vessel-guest-theme-reveal{from{clip-path:inset(0 0 100% 0)}to{clip-path:inset(0)}}';
      document.head.append(style);
    }
    root.dataset.vesselThemeAnimating = 'true';
    const transition = document.startViewTransition(async () => { apply(); await new Promise(resolve => setTimeout(resolve, 32)); });
    transition.ready.catch(() => {});
    return transition.finished.catch(() => {}).finally(() => { delete root.dataset.vesselThemeAnimating; });
  })();`
}
