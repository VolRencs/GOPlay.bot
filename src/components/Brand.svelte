<script lang="ts">
  let { href = "/" }: { href?: string } = $props();
</script>

<a class="brand" {href} aria-label="GOPlay — на главную">
  <img src="/bot-logo.avif" alt="" width={32} height={32} />
  <span>GOPlay</span>
</a>
