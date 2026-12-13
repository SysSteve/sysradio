<script lang="ts">
  import RadioIcon from '@lucide/svelte/icons/radio';

  let {
    favicon,
    logoUrl,
    size = 40,
    tone = 'default',
  }: {
    favicon: string | null | undefined;
    logoUrl: (favicon: string) => string;
    size?: number;
    tone?: 'default' | 'hero';
  } = $props();

  const RETRY_DELAY_MS = 3000;

  let failed = $state(false);
  let retried = $state(false);
  const baseSrc = $derived(favicon ? logoUrl(favicon) : '');
  // The extra parameter keeps the browser from reusing the failed result; the proxy ignores it.
  const src = $derived(retried ? `${baseSrc}${baseSrc.includes('?') ? '&' : '?'}retry=1` : baseSrc);
  let timer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    // A new station gets a fresh chance to show its logo.
    void baseSrc;
    failed = false;
    retried = false;
    return () => clearTimeout(timer);
  });

  function onError() {
    // A busy proxy or a slow host often succeeds a moment later: one more try, then the placeholder.
    if (retried) {
      failed = true;
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => (retried = true), RETRY_DELAY_MS);
  }
</script>

<!-- Decorative: the station name is always written next to the logo. -->
<span class="logo {tone}" style:--size="{size}px" aria-hidden="true">
  {#if src && !failed}
    <img {src} alt="" width={size} height={size} loading="lazy" onerror={onError} />
  {:else}
    <RadioIcon size={Math.round(size * 0.5)} />
  {/if}
</span>

<style>
  .logo {
    display: grid;
    place-items: center;
    flex: none;
    /* A parent may set --logo-size (the TV player's large logo). */
    width: var(--logo-size, var(--size));
    height: var(--logo-size, var(--size));
    overflow: hidden;
    border-radius: var(--radius-md);
    background: var(--brand-soft);
    color: var(--brand);
  }

  .logo.hero {
    border-radius: var(--radius-lg);
    background: rgb(255 255 255 / 0.14);
    color: var(--on-hero);
    outline: 1px solid rgb(255 255 255 / 0.18);
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #fff;
  }
</style>
