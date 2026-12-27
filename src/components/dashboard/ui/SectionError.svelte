<script lang="ts">
  let { message, onRetry }: { message: string; onRetry: () => void } = $props();
</script>

<div class="card settings-card" role="alert">
  <p class="error-note">⚠ {message}</p>
  <button type="button" class="btn secondary" onclick={onRetry}>Повторить</button>
</div>
