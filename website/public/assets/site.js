// Picks the download button for the visitor's system. Nothing is stored or sent anywhere.

const BUTTONS = {
  windows: { href: '/download/windows', label: 'Download for Windows' },
  macos: { href: '/download/macos', label: 'Download for macOS' },
  linux: { href: '#linux', label: 'Download for Linux' },
  android: { href: '/download/android', label: 'Download for Android' },
  ios: { href: '#iphone', label: 'SysRadio on iPhone' },
};

/**
 * Best guess at the visitor's system, or null when unsure (the button then stays "Download").
 * @param {{ userAgent?: string, platform?: string, maxTouchPoints?: number }} input
 * @returns {'windows' | 'macos' | 'linux' | 'android' | 'ios' | null}
 */
export function detectPlatform({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}) {
  const text = `${platform} ${userAgent}`;
  if (/iPhone|iPad|iPod/i.test(text)) return 'ios';
  // iPadOS asks for the desktop site: a Mac that has a touch screen.
  if (/Mac/i.test(text) && maxTouchPoints > 1) return 'ios';
  // Before Linux: Android and Fire TV user agents also say "Linux".
  if (/Android|\bAFT\w*|\bSilk\//i.test(text)) return 'android';
  // Before Linux: ChromeOS user agents also say "Linux".
  if (/\bCrOS\b|Chrome OS/.test(text)) return null;
  // Consoles and headsets run Windows but cannot use the installer.
  if (/Xbox|HoloLens|Windows Phone/i.test(text)) return null;
  if (/\bWindows\b|\bWin(32|64)\b/.test(text)) return 'windows';
  if (/Mac/i.test(text)) return 'macos';
  if (/Linux|X11/i.test(text)) return 'linux';
  return null;
}

function applyButton() {
  const button = document.getElementById('hero-download');
  if (!button) return;
  const choice =
    BUTTONS[
      detectPlatform({
        userAgent: navigator.userAgent,
        platform: navigator.userAgentData?.platform || navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      })
    ];
  if (!choice) return;
  button.setAttribute('href', choice.href);
  // Keep an inline icon: change only the label.
  (button.querySelector('[data-label]') ?? button).textContent = choice.label;
}

if (typeof document !== 'undefined') applyButton();
