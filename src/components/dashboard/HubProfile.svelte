<script lang="ts">
  import CardHeader from "./ui/CardHeader.svelte";
  import StatCard from "./ui/StatCard.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import { formatNumber, formatTime } from "../../lib/format.ts";
  import { appealStatusMeta, eventStatusMeta, punishmentLabel } from "../../lib/labels.ts";
  import type { ProfileData } from "#contracts/dashboard.ts";
  import type { AchievementSeriesKey, AchievementSeriesProgressDto, RankCardId } from "#contracts/achievements.ts";
  import { ACHIEVEMENT_SERIES, achievementSeries } from "#lib/achievements/catalog.ts";
  import { RANK_CARD_DESIGNS, type RankCardDesign } from "#lib/rank/designs.ts";
  import RankCardPreview from "./ui/RankCardPreview.svelte";
  import { apiJson } from "./api.ts";
  import { untrack } from "svelte";

  let { profile }: { profile: ProfileData } = $props();
  let selectedCard = $state<RankCardId>(untrack(() => profile.rankCard));
  let savedCard = $state<RankCardId>(untrack(() => profile.rankCard));
  let applyError = $state("");
  let savingCard = $state(false);
  let applyRequest = 0;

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
  const achievementGuilds = $derived(achievements.map(guild => ({
    ...guild,
    unlockedCount: guild.series.reduce((sum, entry) => sum + entry.tiers.filter(tier => tier.unlockedAt !== null).length, 0),
    totalCount: guild.series.reduce((sum, entry) => sum + entry.tiers.length, 0),
    maxedCount: guild.series.filter(entry => entry.tier >= entry.maxTier).length,
  })));
  const seriesBest = $derived.by(() => {
    const best = new Map<AchievementSeriesKey, (typeof achievements)[number]["series"][number]>();
    for (const guild of achievements) {
      for (const entry of guild.series) {
        const current = best.get(entry.key);
        if (!current || entry.tier > current.tier || (entry.tier === current.tier && progressPercent(entry) > progressPercent(current))) {
          best.set(entry.key, entry);
        }
      }
    }
    return best;
  });
  function cardUnlockProgress(design: RankCardDesign): number | null {
    if (design.requiresAllSeries) {
      if (!achievements.length) return 0;
      const best = Math.max(...achievementGuilds.map(guild => guild.maxedCount));
      return Math.round(best / ACHIEVEMENT_SERIES.length * 100);
    }
    if (!design.requiredSeries) return null;
    const entry = seriesBest.get(design.requiredSeries);
    return entry ? progressPercent(entry) : 0;
  }
  function cardUnlockCaption(design: RankCardDesign): string {
    if (design.requiresAllSeries) {
      const best = achievementGuilds.length ? Math.max(...achievementGuilds.map(guild => guild.maxedCount)) : 0;
      return `${best}/${ACHIEVEMENT_SERIES.length} серий`;
    }
    if (!design.requiredSeries) return "";
    const entry = seriesBest.get(design.requiredSeries);
    const maxTier = achievementSeries(design.requiredSeries).tiers.at(-1)?.tier ?? 0;
    return entry ? `Серия ${entry.tier}/${entry.maxTier}` : `Серия 0/${maxTier}`;
  }
  const cardOptions = $derived(RANK_CARD_DESIGNS.map(design => {
    const unlocked = unlockedSet.has(design.id);
    return {
      design,
      unlocked,
      progress: unlocked ? null : cardUnlockProgress(design),
      progressLabel: unlocked ? "" : cardUnlockCaption(design),
    };
  }));
  const cardGroups = $derived([
    { title: "Базовые", items: cardOptions.filter(option => option.design.kind === "base") },
    { title: "За достижения", items: cardOptions.filter(option => option.design.kind === "achievement") },
    { title: "Легендарная", items: cardOptions.filter(option => option.design.kind === "legend") },
  ].filter(group => group.items.length > 0));

  async function selectCard(card: RankCardId): Promise<void> {
    if (!unlockedSet.has(card) || card === selectedCard) return;
    const requestId = ++applyRequest;
    selectedCard = card;
    applyError = "";
    savingCard = true;
    const sent = await apiJson<{ card: RankCardId }>("/api/profile/rank-card", "POST", { card }, "Не удалось сохранить стиль карточки.");
    if (sent.ok) {
      savedCard = sent.data.card;
      if (requestId === applyRequest) {
        selectedCard = sent.data.card;
        savingCard = false;
      }
      return;
    }
    if (requestId !== applyRequest) return;
    savingCard = false;
    selectedCard = savedCard;
    applyError = sent.error;
  }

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
    <CardHeader title="Достижения" muted="Компактный прогресс по серверам: серия, уровень и текущий прогресс." />
    {#if achievementGuilds.length}
      <div class="achievement-compact-list">
        {#each achievementGuilds as guild (guild.guildId)}
          <section class="achievement-guild-card">
            <header class="achievement-guild-head">
              <h3>{guild.guildName}</h3>
              <span>{guild.unlockedCount}/{guild.totalCount} · макс. {guild.maxedCount}/{guild.series.length}</span>
            </header>
            <div class="achievement-chip-grid">
              {#each guild.series as entry (entry.key)}
                <div
                  class={["achievement-chip", { "is-complete": entry.tier >= entry.maxTier }]}
                  title={`${entry.definition.title.ru}: ${entry.definition.description.ru}`}
                >
                  <span class="achievement-chip-emoji" aria-hidden="true">{entry.definition.emoji}</span>
                  <span class="achievement-chip-copy">
                    <span class="achievement-chip-top">
                      <strong>{entry.definition.title.ru}</strong>
                      <small>{entry.tier}/{entry.maxTier}</small>
                    </span>
                    <span
                      class="achievement-progress"
                      role="progressbar"
                      aria-label={`Прогресс ${entry.definition.title.ru}`}
                      aria-valuemin="0"
                      aria-valuemax="100"
                      aria-valuenow={progressPercent(entry)}
                    >
                      <i style={`width: ${progressPercent(entry)}%`}></i>
                    </span>
                    <small class="achievement-chip-value">{formatProgress(entry.key, entry.progress)}{entry.tier >= entry.maxTier ? " · максимум" : ""}</small>
                  </span>
                </div>
              {/each}
            </div>
          </section>
        {/each}
      </div>
    {:else}
      <p class="muted">Достижений пока нет — начните общаться, слушать музыку и участвовать в событиях на серверах с включённой системой достижений.</p>
    {/if}
  </article>

  <article class="card settings-card">
    <CardHeader title="Стиль карточки /rank" muted="Выберите стиль — он применится сразу." />
    {#if applyError}<p class="error-note" role="alert">⚠ {applyError}</p>{/if}
    <div class="rank-card-form" aria-busy={savingCard}>
      {#each cardGroups as group (group.title)}
        <fieldset class="rank-card-group">
          <legend>{group.title}</legend>
          <div class="rank-card-grid">
            {#each group.items as option (option.design.id)}
              <label class={["rank-card-option", { "is-locked": !option.unlocked, "is-selected": selectedCard === option.design.id }]}>
                <input
                  type="radio"
                  name="rank-card"
                  value={option.design.id}
                  checked={selectedCard === option.design.id}
                  disabled={!option.unlocked}
                  onchange={() => void selectCard(option.design.id)}
                />
                <RankCardPreview design={option.design} locked={!option.unlocked} selected={selectedCard === option.design.id} />
                <span class="rank-card-copy">
                  <strong>{option.design.title.ru}</strong>
                  <small>{option.unlocked ? option.design.description.ru : option.design.requirement.ru}</small>
                  {#if !option.unlocked && option.progress !== null}
                    <span class="rank-card-unlock">
                      <span class="rank-card-unlock-track"><i style={`width: ${option.progress}%`}></i></span>
                      <em>{option.progressLabel}</em>
                    </span>
                  {/if}
                </span>
              </label>
            {/each}
          </div>
        </fieldset>
      {/each}
    </div>
  </article>
</section>
