import { redirect } from "next/navigation.js";
import { Bot } from "lucide-react";
import { AppLink } from "#components/brand.tsx";
import { SiteHeader } from "#components/site-header.tsx";
import { PageHeader } from "#components/page-header.tsx";
import { accessFrom } from "#lib/access.ts";
import { configuredGuilds, resolveSession, type DashboardGuild } from "#lib/guild-access.ts";
import { DiscordRateLimitError } from "#lib/discord-api.ts";
import { discordInviteUrl } from "#lib/constants.ts";
import { guildIconUrl } from "#lib/format.ts";
import { logger } from "#lib/logger.ts";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  let resolved: Awaited<ReturnType<typeof resolveSession>> = null;
  try { resolved = await resolveSession(); }
  catch (error) { logger.warn("[DASHBOARD] Не удалось получить сессию", error); }
  if (!resolved) redirect("/login");
  const access = await accessFrom(resolved);

  let guilds: DashboardGuild[] = [];
  let loadError = "";
  if (access.allowed) {
    try { guilds = await configuredGuilds(resolved.requestHeaders, resolved.discordAccount?.id); }
    catch (error) {
      loadError = error instanceof DiscordRateLimitError
        ? "Discord временно ограничил запросы. Обновите страницу через несколько секунд."
        : "Не удалось получить список серверов. Обновите страницу.";
    }
  }

  return <main className="container page">
    <SiteHeader access={access} />
    <PageHeader
      eyebrow="GOPLAY · DASHBOARD"
      title="Ваши серверы"
      description="Выберите сервер, чтобы настроить бота."
      actions={<>
        {guilds.length > 0 && <span className="pill pill-accent">Серверов: {guilds.length}</span>}
        <a className="btn secondary" href={discordInviteUrl()}><Bot size={18}/>Добавить бота</a>
      </>}
    />
    {!access.allowed && <p className="error-note" role="alert">⚠ У этого аккаунта нет доступа к панели.</p>}
    {loadError && <p className="error-note" role="alert">⚠ {loadError} <a href="/dashboard" className="btn secondary small">Повторить</a></p>}
    {access.allowed && !loadError && (guilds.length ? (
      <section className="guild-grid">
        {guilds.map(guild => {
          const icon = guildIconUrl(guild.id, guild.icon);
          return <AppLink className="guild-card" href={`/dashboard/${guild.id}`} key={guild.id}>
            <div className="guild-avatar">{icon ? <img src={icon} alt=""/> : guild.name[0]}</div>
            <div className="guild-card-copy">
              <h2>{guild.name}</h2>
              <span className="muted">Настроить сервер</span>
            </div>
            <span className="guild-card-arrow" aria-hidden="true">→</span>
          </AppLink>;
        })}
      </section>
    ) : (
      <article className="card empty-state">
        <span className="tile"><Bot size={20}/></span>
        <h2>Серверов пока нет</h2>
        <p>Добавьте бота на сервер, где у вас есть право «Управление сервером», и он появится здесь.</p>
        <a className="btn" href={discordInviteUrl()}><Bot size={18}/>Добавить бота</a>
      </article>
    ))}
  </main>;
}
