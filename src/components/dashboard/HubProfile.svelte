<script lang="ts">
  import CardHeader from "./ui/CardHeader.svelte";
  import StatCard from "./ui/StatCard.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import { formatNumber, formatTime } from "../../lib/format.ts";
  import { appealStatusMeta, eventStatusMeta, punishmentLabel } from "../../lib/labels.ts";
  import type { ProfileData } from "#contracts/dashboard.ts";

  let { profile }: { profile: ProfileData } = $props();

  const totalXp = $derived(profile.levels.reduce((sum, row) => sum + row.xp, 0));
  const totalMessages = $derived(profile.levels.reduce((sum, row) => sum + row.messages, 0));
  const totalActivity = $derived(profile.activity.reduce((sum, row) => sum + row.messages, 0));
  const eventMeta = (status: string) => eventStatusMeta[status] ?? { label: { ru: status, en: status }, tone: "" };
  const appealMeta = (status: string) => appealStatusMeta[status] ?? { label: { ru: status, en: status }, tone: "" };
</script>

<section class="panel-stack">
  <div class="stat-cards">
    <StatCard label="Серверов с уровнями" value={profile.levels.length} hint="где начисляется опыт" />
    <StatCard label="Общий опыт" value={formatNumber(totalXp)} hint={`${formatNumber(totalMessages)} сообщений`} />
    <StatCard label="Активность" value={formatNumber(totalActivity)} hint="сообщений в статистике" />
    <StatCard label="Апелляции" value={profile.appeals.length} hint={`${profile.moderation.length} записей модерации`} />
  </div>

  <article class="card settings-card">
    <CardHeader title="Уровни на серверах" muted="Ваш опыт, уровень и место в топе." />
    {#if profile.levels.length}
      <div class="profile-list">
        {#each profile.levels as row (row.guildId)}
          <div class="profile-row">
            <div class="profile-row-main">
              <strong>{row.guildName}</strong>
              <small>{formatNumber(row.messages)} сообщений · {formatNumber(row.voiceSeconds)} сек. в голосе</small>
            </div>
            <div class="profile-row-side">
              <strong>Ур. {row.level}</strong>
              <small>{formatNumber(row.xp)} XP · #{row.rank}</small>
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <p class="muted">Пока нет данных об уровнях — они появятся, когда вы начнёте общаться на серверах с включённой системой уровней.</p>
    {/if}
  </article>

  {#if profile.activity.length}
    <article class="card settings-card">
      <CardHeader title="Активность сообщений" muted="Суммарно по серверам, где ведётся статистика." />
      <div class="profile-list">
        {#each profile.activity as row (row.guildId)}
          <div class="profile-row">
            <div class="profile-row-main"><strong>{row.guildName}</strong></div>
            <div class="profile-row-side">{formatNumber(row.messages)} сообщений</div>
          </div>
        {/each}
      </div>
    </article>
  {/if}

  <article class="card settings-card">
    <CardHeader title="События" muted="События, в которых вы участвуете или стоите в очереди." />
    {#if profile.events.length}
      <div class="profile-list">
        {#each profile.events as row (row.id)}
          {const meta = $derived(eventMeta(row.status))}
          <div class="profile-row">
            <div class="profile-row-main">
              <strong>{row.title}</strong>
              <small>{row.guildName} · {formatTime(row.scheduledAt)}{row.waitlist ? " · в очереди" : ""}</small>
            </div>
            <div class="profile-row-side"><StatusPill tone={meta.tone}>{meta.label.ru}</StatusPill></div>
          </div>
        {/each}
      </div>
    {:else}
      <p class="muted">Вы пока не записаны ни на одно событие.</p>
    {/if}
  </article>

  <article class="card settings-card">
    <CardHeader title="История модерации" muted="Только ваши записи на серверах с ботом." />
    {#if profile.moderation.length}
      <div class="profile-list">
        {#each profile.moderation as row (row.id)}
          <div class="profile-row">
            <div class="profile-row-main">
              <strong>{punishmentLabel("ru", row.type)} · {row.guildName}</strong>
              <small>{row.reason ?? "Без причины"} · {formatTime(row.createdAt)}</small>
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <p class="muted">Записей модерации нет.</p>
    {/if}
  </article>

  <article class="card settings-card">
    <CardHeader title="Апелляции" muted="Статусы ваших обращений и ответы модераторов." />
    {#if profile.appeals.length}
      <div class="profile-list">
        {#each profile.appeals as row (row.id)}
          {const meta = $derived(appealMeta(row.status))}
          <div class="profile-row">
            <div class="profile-row-main">
              <strong>#{row.number} · {row.guildName}</strong>
              <small>{row.reason}</small>
              {#if row.moderatorComment}<small>Ответ: {row.moderatorComment}</small>{/if}
              <small>{formatTime(row.updatedAt)}</small>
            </div>
            <div class="profile-row-side"><StatusPill tone={meta.tone}>{meta.label.ru}</StatusPill></div>
          </div>
        {/each}
      </div>
    {:else}
      <p class="muted">Апелляций пока нет.</p>
    {/if}
  </article>
</section>
