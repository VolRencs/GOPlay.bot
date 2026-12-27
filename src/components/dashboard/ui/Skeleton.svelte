<script lang="ts">
  let { className = "" }: { className?: string } = $props();
</script>

<span class={`skeleton ${className}`.trim()} aria-hidden="true"></span>
