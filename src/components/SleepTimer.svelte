<script lang="ts">
  import Moon from '@lucide/svelte/icons/moon';
  import type { AppState } from '../lib/app.svelte';
  import { portal } from '../lib/portal';
  import { tooltip } from '../lib/tooltip';

  /**
   * Moon pill with a small panel of radio buttons: off, 15 … 180 minutes. Meant for the pills of
   * the sleeve (class `pills` around it, see app.css); `labelled` writes its name next to the moon.
   */
  let { app, labelled = false }: { app: AppState; labelled?: boolean } = $props();
  const t = $derived(app.t);
  const OPTIONS = [15, 30, 60, 90, 120, 180];
  /** Widest the panel gets (min-width 170 plus padding), for keeping it inside the window. */
  const PANEL_WIDTH = 190;

  let open = $state(false);
  /** Fixed position next to the button: the player clips everything that sticks out. */
  let place = $state({ top: 0, left: 0 });
  /** The button's vertical extent: the panel opens below it, or above when there is no room. */
  let anchor = { top: 0, bottom: 0 };
  let root: HTMLDivElement | undefined = $state();
  let button: HTMLButtonElement | undefined = $state();
  let panel: HTMLFieldSetElement | undefined = $state();
  const left = $derived(app.sleepMinutesLeft);
  const label = $derived(left === null ? t('sleep.label') : t('sleep.remaining', left));
  /** Minutes of the running timer, rounded to the option it was started with. */
  let chosen = $state<number | null>(null);

  function choose(minutes: number | null) {
    chosen = minutes;
    app.setSleepTimer(minutes);
    open = false;
    button?.focus();
  }

  $effect(() => {
    if (left === null) chosen = null;
  });

  // With seven options the panel can be taller than the room below the button (TV, short windows).
  $effect(() => {
    if (!panel) return;
    const height = panel.offsetHeight;
    if (place.top + height <= window.innerHeight - 8) return;
    const above = Math.round(anchor.top - 6 - height);
    place.top = above >= 8 ? above : Math.max(8, window.innerHeight - 8 - height);
  });

  $effect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!root?.contains(target) && !panel?.contains(target)) open = false;
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        open = false;
        button?.focus();
      }
    };
    const close = () => (open = false);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', close);
    };
  });
</script>

<div class="sleep" bind:this={root}>
  <button
    bind:this={button}
    class="pill"
    class:active={left !== null}
    aria-label={label}
    aria-expanded={open}
    aria-controls="sleep-panel"
    use:tooltip={{ text: label }}
    onclick={() => {
      if (!open && button) {
        const rect = button.getBoundingClientRect();
        anchor = { top: rect.top, bottom: rect.bottom };
        place = {
          top: Math.round(rect.bottom + 6),
          // Under the pill, kept inside the window (the pill may sit anywhere in the row).
          left: Math.max(8, Math.min(Math.round(rect.left), window.innerWidth - 8 - PANEL_WIDTH)),
        };
      }
      open = !open;
    }}
  >
    <Moon size={18} aria-hidden="true" />
    {#if left !== null}
      <span class="pill-text timer-text" aria-hidden="true">{t('sleep.short', left)}</span>
      <span class="badge" aria-hidden="true">{left}</span>
    {:else if labelled}
      <span class="pill-text" aria-hidden="true">{t('sleep.shortLabel')}</span>
    {/if}
  </button>
  {#if open}
    <fieldset
      bind:this={panel}
      use:portal
      id="sleep-panel"
      class="panel"
      data-back-closes
      style:top="{place.top}px"
      style:left="{place.left}px"
    >
      <legend>{t('sleep.label')}</legend>
      <label class="option">
        <input type="radio" name="sleep" checked={chosen === null} onchange={() => choose(null)} />
        {t('sleep.off')}
      </label>
      {#each OPTIONS as minutes (minutes)}
        <label class="option">
          <input
            type="radio"
            name="sleep"
            checked={chosen === minutes}
            onchange={() => choose(minutes)}
          />
          {t('sleep.minutes', minutes)}
        </label>
      {/each}
    </fieldset>
  {/if}
</div>

<style>
  .sleep {
    position: relative;
  }

  .panel {
    position: fixed;
    z-index: 900;
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    display: grid;
    min-width: 170px;
    margin: 0;
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-float);
  }

  /* Inside the panel instead of on its border (float takes the legend out of the border). */
  legend {
    float: left;
    width: 100%;
    padding: var(--space-1) var(--space-2) var(--space-2);
    font-size: var(--font-size-sm);
    font-weight: 700;
    color: var(--text-muted);
  }

  .option {
    clear: both;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 36px;
    padding: 0 var(--space-2);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  :global(:root:is([data-form='phone'], [data-form='tv'])) .option {
    min-height: var(--size-touch);
  }

  @media (hover: hover) {
    .option:hover {
      background: var(--surface-2);
    }
  }

  .option input {
    margin: 0;
    accent-color: var(--brand);
  }
</style>
