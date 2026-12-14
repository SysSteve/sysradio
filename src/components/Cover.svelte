<script lang="ts">
  import RadioIcon from '@lucide/svelte/icons/radio';
  import { contrastRatio } from '../lib/color';
  import type { LogoPalette } from '../lib/logo-palette';

  let {
    favicon,
    logoUrl,
    palette,
    size,
    dim = 'none',
  }: {
    favicon: string | null | undefined;
    logoUrl: (favicon: string) => string;
    /** Edge colour and original size of the logo; null while unknown. */
    palette: LogoPalette | null;
    /** Edge length: a number is px, a string any CSS length. */
    size: number | string;
    /** `stage`: dim light plates strongly (full-screen player). */
    dim?: 'none' | 'stage';
  } = $props();

  let failed = $state(false);
  const src = $derived(favicon ? logoUrl(favicon) : '');
  const natural = $derived(palette?.natural ?? 0);
  // Up to 6x, small pixel logos stay crisp; the plate is never filled edge to edge.
  const imgSize = $derived(natural > 0 ? `min(${natural * 6}px, 72%)` : '72%');
  const light = $derived(!!palette?.edge && contrastRatio(palette.edge, '#ffffff') < 1.6);

  $effect(() => {
    void src;
    failed = false;
  });
</script>

<!-- Decorative: the station name is always written next to the cover. -->
<span
  class="cover"
  class:light
  class:stage={dim === 'stage'}
  style:--cover-size={typeof size === 'number' ? `${size}px` : size}
  style:--plate={palette?.edge ?? 'var(--surface-2)'}
  aria-hidden="true"
>
  {#if src && !failed}
    <img
      {src}
      alt=""
      style:width={imgSize}
      style:height={imgSize}
      crossorigin="anonymous"
      class:pixelated={natural > 0 && natural <= 64}
      onerror={() => (failed = true)}
    />
  {:else}
    <span class="placeholder"><RadioIcon size="40%" /></span>
  {/if}
</span>

<style>
  .cover {
    display: grid;
    place-items: center;
    flex: none;
    width: var(--cover-size);
    height: var(--cover-size);
    overflow: hidden;
    border-radius: var(--cover-radius, var(--radius-lg));
    background: var(--plate);
    color: var(--text-muted);
  }

  .placeholder {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    background: var(--surface-2);
  }

  img {
    object-fit: contain;
  }

  img.pixelated {
    image-rendering: pixelated;
  }

  /* A white plate glares on a dark screen. */
  @media (prefers-color-scheme: dark) {
    .light {
      filter: brightness(0.85);
    }
  }

  .light.stage {
    filter: brightness(0.55);
  }
</style>
