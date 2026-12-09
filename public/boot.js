// Runs before the first paint (classic script in <head>). In the app on a phone or TV the page
// starts in the player's dark colours instead of white, until main.ts shows the restored state.
// Plain old JavaScript on purpose: it also has to run in an outdated WebView.
(function () {
  if ('__TAURI_INTERNALS__' in window && /Android|iPhone|iPad|iPod/.test(navigator.userAgent)) {
    document.documentElement.setAttribute('data-booting', '');
  }
})();
