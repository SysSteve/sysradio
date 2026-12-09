import { mount } from 'svelte';
import App from './App.svelte';
import { AppState } from './lib/app.svelte';
import { createPlatform } from './lib/platform';
import { endBoot, showOutdatedWebView, showStartupError, watchErrors } from './lib/startup';
import { outdatedChromium } from './lib/webview';
import './styles/app.css';

async function start() {
  const platform = await createPlatform();
  const audio = new Audio();
  // CORS mode, so the equalizer (Web Audio) may process the stream; the proxy allows the app.
  audio.crossOrigin = 'anonymous';
  const app = new AppState(platform, audio);
  mount(App, { target: document.getElementById('app')!, props: { app } });
  // Safety net: a native call that never answers must not leave the screen empty.
  setTimeout(endBoot, 4000);
  await app.init();
  // The restored state is on screen: the start-up background (public/boot.js) gives way.
  requestAnimationFrame(endBoot);
}

watchErrors();
const outdated = outdatedChromium(navigator.userAgent);
if (outdated === null) start().catch(showStartupError);
else showOutdatedWebView(outdated, () => void start().catch(showStartupError));
