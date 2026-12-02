import { declaredSiteIcons, pageBrandIcon } from "./site-icon-candidates"

/** Runs in the page world so page handlers and history calls are observable. */
export const pageObserverScript = `(() => {
  if (window.__vesselPageObserver) return;
  window.__vesselPageObserver = true;
  const bridge = window.vesselPageBridge;
  if (!bridge) return;
  let lastIcons = '';
  const reportIcons = () => {
    if (!/^https?:$/.test(location.protocol)) return;
    const icons = document.head ? (${declaredSiteIcons.toString()})(document.head, document.baseURI, query => window.matchMedia?.(query).matches ?? true) : [];
    const brand = (${pageBrandIcon.toString()})();
    const signature = JSON.stringify([icons, brand]);
    if (signature === lastIcons) return;
    lastIcons = signature;
    bridge.report('favicon', { icons, brand });
  };
  reportIcons();
  window.addEventListener('load', reportIcons, { once: true });
  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; reportIcons(); });
  });
  if (document.head) observer.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'rel', 'media', 'content'] });
  const header = document.querySelector('header, nav, [role="banner"]');
  if (header) observer.observe(header, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'href'] });
  const editable = () => {
    let element = document.activeElement;
    while (element && element.shadowRoot && element.shadowRoot.activeElement) element = element.shadowRoot.activeElement;
    return !!element && (element.matches('input:not([type=button]):not([type=submit]),textarea,select,[role=textbox]') || element.isContentEditable);
  };
  const focus = () => bridge.report('focus', editable());
  document.addEventListener('focusin', focus, true);
  document.addEventListener('focusout', () => setTimeout(focus, 0), true);
  window.addEventListener('blur', () => bridge.report('focus', false));
  focus();
  window.addEventListener('keydown', event => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f') return;
    const previousFocus = document.activeElement;
    setTimeout(() => {
      const handled = event.defaultPrevented || document.activeElement !== previousFocus;
      bridge.report('search-handled', handled);
      if (!handled) bridge.report('find', true);
    }, 0);
  }, true);
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name];
    history[name] = function(state, title, url) {
      if (url != null) {
        const target = new URL(String(url), location.href);
        // Preserve native errors and state-only updates without showing a dialog.
        if (target.origin === location.origin && target.href !== location.href && !bridge.navigate(target.href)) return;
      }
      const result = original.apply(this, arguments);
      bridge.report('navigation', location.href);
      return result;
    };
  }
  window.addEventListener('popstate', () => bridge.report('navigation', location.href));
  window.addEventListener('hashchange', () => bridge.report('navigation', location.href));
})()`
