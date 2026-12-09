import { describe, expect, it } from 'vitest';
import { chromiumVersion, outdatedChromium } from './webview';

const FIRE_TV =
  'Mozilla/5.0 (Linux; Android 9; AFTKA Build/PS7633; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/98.0.4758.101 Mobile Safari/537.36';
const PIXEL =
  'Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/146.0.7680.0 Mobile Safari/537.36';
const MAC_WKWEBVIEW =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const WEBVIEW2 =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36 Edg/146.0.0.0';

describe('WebView version', () => {
  it('reads the Chromium major version', () => {
    expect(chromiumVersion(FIRE_TV)).toBe(98);
    expect(chromiumVersion(PIXEL)).toBe(146);
    expect(chromiumVersion(MAC_WKWEBVIEW)).toBeNull();
  });

  it('flags only a Chromium older than 105', () => {
    expect(outdatedChromium(FIRE_TV)).toBe(98);
    expect(outdatedChromium(PIXEL)).toBeNull();
    expect(outdatedChromium(WEBVIEW2)).toBeNull();
    expect(outdatedChromium(MAC_WKWEBVIEW)).toBeNull();
    expect(outdatedChromium(FIRE_TV.replace('Chrome/98', 'Chrome/105'))).toBeNull();
    expect(outdatedChromium(FIRE_TV.replace('Chrome/98', 'Chrome/104'))).toBe(104);
  });
});
