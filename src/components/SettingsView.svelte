<script lang="ts">
  import type { AppState } from '../lib/app.svelte';
  import { languageNames, type Locale } from '../lib/i18n';
  import type { Language } from '../lib/types';
  import ShortcutEditor from './ShortcutEditor.svelte';

  const SOURCE_URL = 'https://github.com/SysSteve/sysradio';

  let { app }: { app: AppState } = $props();
  const t = $derived(app.t);
  const caps = $derived(app.platform.capabilities);

  let autostart = $state(false);
  let version = $state('');
  $effect(() => {
    if (caps.autostart)
      app.platform.getAutostart().then(
        (v) => (autostart = v),
        () => {},
      );
    app.platform.version().then(
      (v) => (version = v),
      () => {},
    );
  });

  let licenseDialog: HTMLDialogElement | undefined = $state();
  let licenseText = $state('');
  async function showLicenses() {
    licenseDialog?.showModal();
    if (licenseText) return;
    try {
      licenseText = await (await fetch('/third-party-licenses.txt')).text();
    } catch {
      licenseText = '—';
    }
  }

  async function setAutostart(enabled: boolean) {
    try {
      await app.platform.setAutostart(enabled);
      autostart = enabled;
    } catch {
      autostart = !enabled;
    }
  }

  /** Only what this device can do (`available: false` drops the switch). */
  const toggles = $derived(
    (
      [
        {
          id: 'autostart',
          label: t('settings.autostart'),
          available: caps.autostart,
          checked: autostart,
          set: (v: boolean) => setAutostart(v),
        },
        {
          id: 'close-to-tray',
          label: t('settings.closeToTray'),
          // Linux: the tray icon needs an extension on GNOME; say how to get the window back.
          hint: caps.closeToTrayDefault ? undefined : t('settings.closeToTrayGnome'),
          available: caps.tray,
          checked: app.settings.closeToTray,
          set: (v: boolean) => app.setCloseToTray(v),
        },
        {
          id: 'resume',
          label: t('settings.resume'),
          checked: app.settings.resumeOnStart,
          set: (v: boolean) => (app.settings.resumeOnStart = v),
        },
        {
          id: 'on-top',
          label: t('settings.alwaysOnTop'),
          available: caps.alwaysOnTop,
          checked: app.settings.alwaysOnTop,
          set: (v: boolean) => app.setAlwaysOnTop(v),
        },
        {
          id: 'visualizer',
          // Only the desktop has a floating player; elsewhere the spectrum lives on the stage alone.
          label: t(caps.miniWindow ? 'settings.visualizer' : 'settings.visualizerStage'),
          available: caps.spectrum,
          checked: app.settings.visualizer,
          set: (v: boolean) => (app.settings.visualizer = v),
        },
        {
          id: 'festive',
          available: caps.festive,
          label: t('settings.festive'),
          hint: t('settings.festiveHint'),
          checked: app.settings.festive === 'auto',
          set: (v: boolean) => (app.settings.festive = v ? 'auto' : 'off'),
        },
        {
          id: 'auto-update',
          available: caps.updates !== 'none',
          label: t('settings.autoUpdate'),
          checked: app.settings.autoUpdate,
          set: (v: boolean) => (app.settings.autoUpdate = v),
        },
        {
          id: 'song-history',
          label: t('songs.remember'),
          checked: app.settings.songHistory,
          set: (v: boolean) => (app.settings.songHistory = v),
        },
        {
          id: 'announce',
          label: t('settings.announce'),
          checked: app.settings.announceTitles,
          set: (v: boolean) => (app.settings.announceTitles = v),
        },
      ] as {
        id: string;
        label: string;
        hint?: string;
        available?: boolean;
        checked: boolean;
        set: (v: boolean) => void;
      }[]
    ).filter((toggle) => toggle.available !== false),
  );
</script>

<div class="settings">
  <section aria-labelledby="settings-general">
    <h2 id="settings-general">{t('settings.general')}</h2>
    <div class="field">
      <label class="label" for="settings-language">{t('settings.language')}</label>
      <select
        id="settings-language"
        class="select"
        value={app.settings.language}
        onchange={(e) => (app.settings.language = e.currentTarget.value as Language)}
      >
        <option value="auto">{t('settings.languageAuto')}</option>
        {#each Object.entries(languageNames) as [code, name] (code)}
          <option value={code} lang={code as Locale}>{name}</option>
        {/each}
      </select>
    </div>
    <ul class="toggles">
      {#each toggles as toggle (toggle.id)}
        <li>
          <label class="toggle" for="setting-{toggle.id}">
            <input
              id="setting-{toggle.id}"
              type="checkbox"
              role="switch"
              checked={toggle.checked}
              aria-describedby={toggle.hint ? `setting-${toggle.id}-hint` : undefined}
              onchange={(e) => toggle.set(e.currentTarget.checked)}
            />
            <span>{toggle.label}</span>
          </label>
          {#if toggle.hint}
            <p class="hint toggle-hint" id="setting-{toggle.id}-hint">{toggle.hint}</p>
          {/if}
        </li>
      {/each}
    </ul>
  </section>

  {#if caps.keyboardShortcuts}
    <ShortcutEditor {app} />
  {/if}

  <section aria-labelledby="settings-about">
    <h2 id="settings-about">{t('settings.about')}</h2>
    <p>
      <strong>{t('app.name')}</strong>
      {t('app.by')}{version ? ` · ${t('settings.version', version)}` : ''}
    </p>
    <p class="hint">{t('settings.directory')}</p>
    <p class="hint">{t(caps.updates === 'none' ? 'settings.privacyStore' : 'settings.privacy')}</p>
    {#if caps.updates !== 'none'}
      <div class="update-row">
        <button
          class="btn"
          disabled={app.updateStatus === 'checking'}
          onclick={() => app.checkForUpdate(true)}
        >
          {t('update.check')}
        </button>
        <p class="hint" role="status">
          {#if app.updateStatus === 'checking'}{t('update.checking')}
          {:else if app.updateStatus === 'current'}{t('update.upToDate')}
          {:else if app.updateStatus === 'checkFailed'}{t('update.checkFailed')}
          {:else if app.update && ['available', 'downloading', 'installing', 'failed'].includes(app.updateStatus)}{t(
              'update.available',
              app.update.version,
            )}{/if}
        </p>
      </div>
    {/if}
    <p class="hint">{t('settings.openSource')}</p>
    <div class="links">
      <button class="btn" onclick={() => app.platform.openUrl(SOURCE_URL)}
        >{t('settings.sourceCode')}</button
      >
      <button class="btn" onclick={showLicenses}>{t('settings.licenses')}</button>
    </div>
  </section>

  <dialog bind:this={licenseDialog} class="licenses" aria-labelledby="licenses-title">
    <div class="licenses-head">
      <h2 id="licenses-title">{t('settings.licenses')}</h2>
      <button class="btn" onclick={() => licenseDialog?.close()}>{t('settings.close')}</button>
    </div>
    <!-- Focusable so keyboard users can scroll the long text. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre class="license-text" tabindex="0" aria-label={t('settings.licenses')}>{licenseText ||
        t('settings.loading')}</pre>
  </dialog>
</div>

<style>
  .settings {
    display: grid;
    gap: var(--space-5);
    padding: var(--space-4);
  }

  section {
    display: grid;
    gap: var(--space-3);
  }

  h2 {
    font-size: var(--font-size-sm);
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .toggles {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .toggle {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 44px;
    cursor: pointer;
  }

  /* TV: the whole row lights up with the focus, a small switch alone is hard to spot. */
  :global(:root[data-form='tv']) .toggle {
    margin-inline: calc(var(--space-2) * -1);
    padding-inline: var(--space-2);
    border-radius: var(--radius-md);
  }

  :global(:root[data-form='tv']) .toggle:has(:focus-visible) {
    background: var(--surface-2);
  }

  /* The hint lines up with the label text, next to the 44 px switch. */
  .toggle-hint {
    margin: calc(var(--space-1) * -1) 0 var(--space-2) calc(44px + var(--space-3));
  }

  .hint {
    font-size: var(--font-size-sm);
    color: var(--text-muted);
  }

  .update-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .licenses {
    width: min(720px, calc(100vw - 24px));
    height: calc(100vh - 48px);
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-float);
  }

  .licenses[open] {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
  }

  .licenses::backdrop {
    background: rgb(10 6 40 / 0.45);
  }

  .licenses-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--border);
  }

  .license-text {
    margin: 0;
    padding: var(--space-4);
    overflow: auto;
    font-size: 0.75rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
