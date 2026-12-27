<script lang="ts">
  let { label, value, hint }: { label: string; value: string | number; hint?: string } = $props();
</script>

<article class="card stat-card">
  <span>{label}</span>
  <strong>{value}</strong>
  {#if hint != null}<small>{hint}</small>{/if}
</article>
