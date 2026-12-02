(function () {
  var LOCKED = true;
  var MSG =
    'App access temporarily paused. Payment and license entry are disabled while we fix the system.';
  var BLOCKED =
    /\/api\/(?:licenses\/(?:claim|verify|release|[^/]*activate)|payments\/)/i;

  window.__LUMO_ACCESS_LOCKED = LOCKED;
  window.__LUMO_MAINTENANCE_ERROR = MSG;

  if (!LOCKED) return;

  var nativeFetch = window.fetch && window.fetch.bind(window);
  if (nativeFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      if (
        BLOCKED.test(url) &&
        method !== 'GET' &&
        method !== 'HEAD' &&
        method !== 'OPTIONS'
      ) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: false, error: MSG }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return nativeFetch(input, init);
    };
  }

  var style = document.createElement('style');
  style.textContent =
    '.lumo-maint-banner{position:fixed;left:50%;bottom:calc(12px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483646;max-width:min(520px,calc(100vw - 24px));padding:12px 16px;border-radius:12px;background:rgba(127,29,29,.92);border:1px solid rgba(248,113,113,.45);color:#fee2e2;font:600 0.85rem/1.4 Space Grotesk,system-ui,sans-serif;text-align:center;box-shadow:0 12px 32px rgba(0,0,0,.45);pointer-events:none}' +
    'button.lumo-maint-disabled,[data-lumo-maint-disabled="1"]{opacity:.45!important;pointer-events:none!important;cursor:not-allowed!important}';
  document.documentElement.appendChild(style);

  var banner = document.createElement('div');
  banner.className = 'lumo-maint-banner';
  banner.setAttribute('role', 'status');
  banner.textContent = MSG;

  function shouldDisableButton(el) {
    if (!el || el.tagName !== 'BUTTON') return false;
    var label = (
      el.textContent ||
      el.getAttribute('aria-label') ||
      el.getAttribute('title') ||
      ''
    ).toLowerCase();
    if (/paid|prepaid|payment|license|activate|claim|verify/.test(label)) return true;
    if (el.closest('.license-key, .license-panel, [data-license], .payment-step, [data-payment]'))
      return true;
    return false;
  }

  function patchButtons(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var inputs = scope.querySelectorAll
      ? scope.querySelectorAll('input[type="password"], input[name*="license" i], input[placeholder*="license" i]')
      : [];
    inputs.forEach(function (inp) {
      inp.setAttribute('disabled', 'disabled');
      inp.setAttribute('aria-disabled', 'true');
    });
    var buttons = scope.querySelectorAll ? scope.querySelectorAll('button') : [];
    buttons.forEach(function (btn) {
      if (!shouldDisableButton(btn)) return;
      btn.classList.add('lumo-maint-disabled');
      btn.setAttribute('data-lumo-maint-disabled', '1');
      btn.setAttribute('disabled', 'disabled');
      btn.setAttribute('aria-disabled', 'true');
    });
  }

  function mount() {
    if (!document.body.contains(banner)) document.body.appendChild(banner);
    patchButtons(document);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }

  var observer = new MutationObserver(function () {
    patchButtons(document);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();