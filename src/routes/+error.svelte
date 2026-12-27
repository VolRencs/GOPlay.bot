<script lang="ts">
  import { refreshAll } from "$app/navigation";
  import { page } from "$app/state";
  import { Bot, RotateCcw } from "@lucide/svelte";
</script>

<main class="container page">
  {#if page.status === 404}
    <article class="card empty-state not-found-card">
      <span class="tile"><Bot size={20} /></span>
      <h1>Страница не найдена</h1>
      <p>Возможно, ссылка устарела или у вас нет доступа к этому разделу.</p>
      <a class="btn" href="/dashboard">Вернуться в панель</a>
    </article>
  {:else}
    <article class="card empty-state not-found-card" role="alert">
      <span class="tile"><RotateCcw size={20} /></span>
      <h1>Что-то пошло не так</h1>
      <p>Не удалось открыть страницу. Попробуйте обновить её — данные и настройки не пострадали.</p>
      <button type="button" class="btn" onclick={() => void refreshAll()}>Попробовать снова</button>
    </article>
  {/if}
</main>
