<script lang="ts">
  import { tick } from 'svelte';
  import type { AppState } from '../lib/app.svelte';

  let { app }: { app: AppState } = $props();

  // Notices disappear after a while; undo stays possible until then.
  $effect(() => {
    if (!app.notice) return;
    const timer = setTimeout(() => (app.notice = null), 8000);
    return () => clearTimeout(timer);
  });
</script>

<div role="status">
  {#if app.notice}
    <p class="notice">
      <span>{app.notice.text}</span>
      {#if app.notice.undo}
        <button
          class="btn-link"
          onclick={async () => {
            const id = app.notice?.focusId;
            app.notice?.undo?.();
            app.notice = null;
            // The button goes away with the notice: on the TV the focus goes to the restored tile.
            if (id && app.platform.capabilities.form === 'tv') {
              await tick();
              const tile = document.querySelector<HTMLElement>(
                `[data-id="${CSS.escape(id)}"] .tile-button`,
              );
              (tile ?? document.getElementById('tab-favorites'))?.focus();
            }
          }}>{app.t('favorites.undo')}</button
        >
      {/if}
    </p>
  {/if}
</div>
