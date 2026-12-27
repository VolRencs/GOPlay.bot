<script lang="ts">
  import { EMBED_LIMITS } from "#contracts/embeds.ts";

  let { value }: { value: string } = $props();

  const used = $derived(value.length);
  const max = EMBED_LIMITS.description;
</script>

<div class={used > max * 0.9 ? "embed-usage is-near" : "embed-usage"} aria-label={`Использовано ${used} из ${max} символов основного текста`}>
  <div class="embed-usage-head"><span>Основной текст</span><output>{used} / {max}</output></div>
  <div class="embed-usage-track"><i style={`width: ${Math.min(100, used / max * 100)}%`}></i></div>
</div>
