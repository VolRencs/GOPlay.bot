<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, note, muted, action }: {
    title: string | Snippet;
    note?: string | Snippet | undefined;
    muted?: string | undefined;
    action?: Snippet | undefined;
  } = $props();
</script>

<div class="section-title">
  <div>
    <h2>
      {#if typeof title === "string"}{title}{:else}{@render title()}{/if}
      {#if note != null}
        <span class="toolbar-note">{#if typeof note === "string"}{note}{:else}{@render note()}{/if}</span>
      {/if}
    </h2>
    {#if muted != null}<p class="muted">{muted}</p>{/if}
  </div>
  {#if action}{@render action()}{/if}
</div>
