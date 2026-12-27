<script lang="ts">
  let { href = "/" }: { href?: string } = $props();
</script>

<a class="brand" {href}>
  <img src="/bot-logo.avif" alt="" width={32} height={32} />
  <span>GOPlay</span>
</a>
