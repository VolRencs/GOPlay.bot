<script lang="ts">
  import "../../styles/pages.css";
  import { ShieldCheck } from "@lucide/svelte";
  import { authClient } from "#lib/auth-client.ts";
  import Brand from "#components/Brand.svelte";
  import { createAsyncAction } from "#components/dashboard/actions.svelte.ts";

  const action = createAsyncAction();
  let error = $state("");

  async function signIn() {
    error = "";
    await action.run(async () => {
      try {
        const result = await authClient.signIn.social({ provider: "discord", callbackURL: "/dashboard", scopes: ["identify", "guilds"] });
        if (result.error) error = "Не удалось начать вход через Discord.";
      } catch {
        error = "Не удалось связаться с Discord. Попробуйте ещё раз.";
      }
    });
  }
</script>

<svelte:head>
  <title>Вход · GOPlay</title>
</svelte:head>

<main class="auth-page">
  <section class="card auth-card">
    <Brand />
    <span class="tile"><ShieldCheck size={24} /></span>
    <h1>Вход в Dashboard</h1>
    <p class="muted">Авторизуйтесь через Discord, чтобы настроить серверы, которыми вы управляете.</p>
    {#if error}<p class="error-note" role="alert">⚠ {error}</p>{/if}
    <button type="button" class="btn" disabled={action.busy} onclick={() => void signIn()}>{action.busy ? "Открываем Discord…" : "Продолжить с Discord"}</button>
  </section>
</main>
