import { resolveLocale, translator } from './i18n';

/**
 * Start-up safety net: if the UI cannot start, show what went wrong instead of an empty
 * window, report it to the Rust side (log file / console) and make the window visible.
 */
export function reportError(error: unknown) {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message}\n${error.stack ?? ''}`
      : String(error);
  console.error(text);
  if ('__TAURI_INTERNALS__' in window) {
    void import('@tauri-apps/api/core').then(({ invoke }) =>
      invoke('frontend_error', { message: text.slice(0, 4000) }).catch(() => {}),
    );
  }
  return text;
}

/** The dark start-up background (mobile) ends once there is something to show. */
export function endBoot() {
  delete document.documentElement.dataset.booting;
}

export function showStartupError(error: unknown) {
  endBoot();
  const text = reportError(error);
  const german = navigator.language.toLowerCase().startsWith('de');
  const main = document.createElement('main');
  main.className = 'startup-error';
  const title = document.createElement('h1');
  title.textContent = german ? 'SysRadio konnte nicht starten' : 'SysRadio could not start';
  const hint = document.createElement('p');
  hint.textContent = german
    ? 'Bitte schick diesen Text an den Entwickler (Issue auf GitHub):'
    : 'Please send this text to the developer (an issue on GitHub):';
  const details = document.createElement('pre');
  details.textContent = text;
  details.tabIndex = 0;
  main.append(title, hint, details);
  document.getElementById('app')?.replaceChildren(main);
  if ('__TAURI_INTERNALS__' in window) {
    void import('@tauri-apps/api/core').then(({ invoke }) =>
      invoke('show_ui', { mini: false }).catch(() => {}),
    );
  }
}

/** Errors after start (outside the start-up path) are reported, not shown. */
export function watchErrors() {
  window.addEventListener('error', (e) => reportError(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason));
}

/**
 * The system WebView is older than SysRadio needs (`webview.ts`): say so and what helps, and
 * let the person open the app anyway. The button has the focus, so OK on a remote works.
 */
export function showOutdatedWebView(version: number, onContinue: () => void) {
  endBoot();
  const t = translator(resolveLocale('auto', navigator.language));
  const main = document.createElement('main');
  main.className = 'startup-notice';
  const title = document.createElement('h1');
  title.textContent = t('webview.title');
  const text = document.createElement('p');
  text.textContent = t('webview.text', version);
  const button = document.createElement('button');
  button.className = 'btn btn-primary';
  button.textContent = t('webview.continue');
  button.addEventListener('click', () => {
    main.remove();
    onContinue();
  });
  main.append(title, text, button);
  document.getElementById('app')?.replaceChildren(main);
  button.focus();
}
