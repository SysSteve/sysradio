<script lang="ts"></script>

<!--
  A small flat Christmas tree with two presents (decorative, own illustration).
  Colours come from the design tokens; the two lights glimmer softly unless motion is reduced.
-->
<svg
  class="tree"
  data-testid="festive-tree"
  viewBox="0 0 40 48"
  width="34"
  height="41"
  aria-hidden="true"
  focusable="false"
>
  <rect x="18" y="35" width="4" height="7" rx="1" fill="var(--sleeve-line)" />
  <g
    fill="var(--festive-tree)"
    stroke="var(--festive-tree)"
    stroke-width="3"
    stroke-linejoin="round"
  >
    <path d="M20 9 L11 20 H29 Z" />
    <path d="M20 15 L8 28 H32 Z" />
    <path d="M20 22 L5 36 H35 Z" />
  </g>
  <polygon
    points="20.0,1.4 21.1,4.5 24.4,4.6 21.8,6.6 22.7,9.7 20.0,7.9 17.3,9.7 18.2,6.6 15.6,4.6 18.9,4.5"
    fill="var(--festive-gold)"
    stroke="var(--festive-gold)"
    stroke-width="0.8"
    stroke-linejoin="round"
  />
  <circle class="light a" cx="17" cy="22" r="1.6" fill="var(--festive-gold)" />
  <circle class="light b" cx="24" cy="30" r="1.6" fill="var(--festive-gift)" />
  <circle cx="13" cy="33" r="1.5" fill="var(--viz-1)" />
  <circle cx="26" cy="23" r="1.3" fill="var(--viz-2)" />
  <rect x="1" y="38" width="11" height="9" rx="2" fill="var(--festive-gift)" />
  <rect x="5.8" y="38" width="1.4" height="9" fill="var(--on-sleeve)" opacity="0.8" />
  <rect x="26" y="41" width="12" height="6" rx="2" fill="var(--viz-2)" />
  <rect x="31.3" y="41" width="1.4" height="6" fill="var(--on-sleeve)" opacity="0.8" />
</svg>

<style>
  .tree {
    display: block;
    opacity: 0.88;
  }

  .light {
    animation: glimmer 3.6s ease-in-out infinite;
  }

  .light.b {
    animation-delay: -1.8s;
  }

  @keyframes glimmer {
    50% {
      opacity: 0.45;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .light {
      animation: none;
    }
  }
</style>
