// OpenMix PWA installer helper — registers /sw.js and surfaces a 1-tap Install button in Chrome
(() => {
  // Never show browser install banner inside native WebView2 / Android WebView wrappers
  const isNativeWebView = !!(window.chrome?.webview || navigator.userAgent.includes('; wv)'));
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isNativeWebView || isStandalone) return;

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  let deferredPrompt = null;
  let btn = null;

  function ensureInstallPill() {
    if (btn || sessionStorage.getItem('om-pwa-dismissed') === '1') return;
    btn = document.createElement('div');
    btn.id = 'om-pwa-install';
    btn.style.cssText = [
      'position:fixed', 'right:14px', 'bottom:max(14px,env(safe-area-inset-bottom))', 'z-index:9999',
      'display:flex', 'align-items:center', 'gap:8px',
      'background:rgba(12,14,22,0.94)', 'border:1.5px solid #00e5ff', 'color:#fff',
      'padding:8px 12px', 'border-radius:999px', 'font:800 12px/1 system-ui,-apple-system,sans-serif',
      'letter-spacing:.08em', 'box-shadow:0 8px 28px rgba(0,0,0,.65)', 'backdrop-filter:blur(10px)'
    ].join(';');
    btn.innerHTML = `<button id="om-pwa-go" style="border:0;background:linear-gradient(135deg,#00e5ff,#39ff9e);color:#04120c;font:900 11px/1 system-ui,sans-serif;letter-spacing:.08em;padding:7px 12px;border-radius:999px;cursor:pointer">⬇ INSTALL APP</button><button id="om-pwa-x" aria-label="Dismiss" style="border:0;background:transparent;color:#9aa4be;font:700 15px/1 system-ui,sans-serif;padding:2px 4px;cursor:pointer">✕</button>`;
    document.body.appendChild(btn);
    btn.querySelector('#om-pwa-x').onclick = () => {
      sessionStorage.setItem('om-pwa-dismissed', '1');
      btn?.remove();
      btn = null;
    };
    btn.querySelector('#om-pwa-go').onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try { await deferredPrompt.userChoice; } catch { }
      deferredPrompt = null;
      btn?.remove();
      btn = null;
    };
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    ensureInstallPill();
  });

  window.addEventListener('appinstalled', () => {
    btn?.remove();
    btn = null;
  });
})();
