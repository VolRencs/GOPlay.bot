<script lang="ts">
  import CardHeader from "./ui/CardHeader.svelte";
  import StatCard from "./ui/StatCard.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import { formatNumber, formatTime } from "../../lib/format.ts";
  import { appealStatusMeta, eventStatusMeta, punishmentLabel } from "../../lib/labels.ts";
  import type { ProfileData } from "#contracts/dashboard.ts";
  import type { AchievementSeriesProgressDto, RankCardId } from "#contracts/achievements.ts";
  import { achievementSeries } from "#lib/achievements/catalog.ts";
  import { RANK_CARD_DESIGNS } from "#lib/rank/designs.ts";
  import { page } from "$app/state";

  let { profile }: { profile: ProfileData } = $props();
  const formState = $derived(page.form as { saved?: string; error?: string } | null);

  function formatProgress(key: AchievementSeriesProgressDto["key"], progress: number): string {
    const series = achievementSeries(key);
    if (series.unit === "seconds") {
      if (progress >= 3600) return `${Math.floor(progress / 3600)} ч`;
      if (progress >= 60) return `${Math.floor(progress / 60)} мин`;
      return `${progress} с`;
    }
    if (series.unit === "level") return `ур. ${formatNumber(progress)}`;
    return formatNumber(progress);
  }

  function progressPercent(entry: AchievementSeriesProgressDto): number {
    const next = entry.tiers.find(tier => tier.unlockedAt === null);
    if (!next) return 100;
    return Math.min(100, Math.round(entry.progress / next.target * 100));
  }

  const unlockedSet = $derived(new Set<RankCardId>(profile.unlockedCards));
  const achievements = $derived(profile.achievements.map(guild => ({
    ...guild,
    series: guild.series.map(entry => ({ ...entry, definition: achievementSeries(entry.key) })),
  })));
  const cardOptions = $derived(RANK_CARD_DESIGNS.map(design => ({ design, unlocked: unlockedSet.has(design.id) })));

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

  <article class="card settings-card">
    <CardHeader title="Достижения" muted="Прогресс достижений по серверам. Карточки открываются навсегда за максимальный уровень серии." />
    {#if profile.achievements.length}
      <div class="profile-list">
        {#each achievements as guild (guild.guildId)}
          <div class="achievement-guild">
            <h3>{guild.guildName}</h3>
            {#each guild.series as entry (entry.key)}
              <div class="achievement-row">
                <div class="achievement-row-main">
                  <strong>{entry.definition.emoji} {entry.definition.title.ru}</strong>
                  <small>{formatProgress(entry.key, entry.progress)} · {entry.definition.description.ru}</small>
                  <div class="achievement-progress" aria-label={`Прогресс ${entry.definition.title.ru}`}>
                    <i style={`width: ${progressPercent(entry)}%`}></i>
                  </div>
                  <div class="achievement-tier-badges">
                    {#each entry.tiers as tier (tier.tier)}
                      <span class={tier.unlockedAt !== null ? "is-unlocked" : ""}>
                        {tier.unlockedAt !== null ? "✓" : "•"} {formatProgress(entry.key, tier.target)}
                      </span>
                    {/each}
                  </div>
                </div>
                <div class="achievement-row-side">Ур. {entry.tier}/{entry.maxTier}</div>
              </div>
            {/each}
          </div>
        {/each}
      </div>
    {:else}
      <p class="muted">Достижений пока нет — начните общаться, слушать музыку и участвовать в событиях на серверах с включённой системой достижений.</p>
    {/if}
  </article>

  <article class="card settings-card">
    <CardHeader title="Стиль карточки /rank" muted="Открытые дизайны можно выбрать для команды /rank." />
    {#if formState?.saved}<p class="notice" role="status">✓ {formState.saved}</p>{/if}
    {#if formState?.error}<p class="error-note" role="alert">⚠ {formState.error}</p>{/if}
    <form method="post" action="?/setRankCard" class="rank-card-form">
      <div class="rank-card-grid">
        {#each cardOptions as option (option.design.id)}
          <label class={`rank-card-option${!option.unlocked ? " is-locked" : ""}`}>
            <input type="radio" name="card" value={option.design.id} checked={profile.rankCard === option.design.id} disabled={!option.unlocked} />
            <span
              class="rank-card-preview"
              style={`background: linear-gradient(135deg, ${option.design.palette.bgTop}, ${option.design.palette.bgBottom}); color: ${option.design.palette.text}; border-color: ${option.design.palette.accent}`}
            >
              <i style={`background: ${option.design.palette.accent}`}></i>
              <b>{option.design.title.ru}</b>
              {#if !option.unlocked}<em>🔒</em>{/if}
            </span>
            <span class="rank-card-copy">
              <strong>{option.design.title.ru}</strong>
              <small>{option.unlocked ? option.design.description.ru : option.design.requirement.ru}</small>
            </span>
          </label>
        {/each}
      </div>
      <button type="submit" class="btn">Сохранить стиль карточки</button>
    </form>
  </article>
</section>
