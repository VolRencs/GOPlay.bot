<script lang="ts">
  import type { Snippet } from "svelte";

  let { eyebrow, title, description, icon, back, actions }: {
    eyebrow?: string;
    title: string;
    description?: string;
    icon?: Snippet;
    back?: { href: string; label: string };
    actions?: Snippet;
  } = $props();
</script>

<header class="page-header">
  {#if back}<a class="back-link" href={back.href}>← {back.label}</a>{/if}
  <div class="page-header-row">
    {#if icon}<div class="page-icon">{@render icon()}</div>{/if}
    <div class="page-header-copy">
      {#if eyebrow}<p class="eyebrow">{eyebrow}</p>{/if}
      <h1>{title}</h1>
      {#if description}<p class="page-description">{description}</p>{/if}
    </div>
    {#if actions}<div class="page-header-actions">{@render actions()}</div>{/if}
  </div>
</header>
