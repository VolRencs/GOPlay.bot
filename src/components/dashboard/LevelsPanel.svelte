<script lang="ts">
  import { Trash2 } from "@lucide/svelte";
  import { MAX_LEVEL, MAX_REWARDS, xpForLevel, type NotifyMode } from "#lib/levels.ts";
  import { levelDefaultsDto, levelRangesDto, normalize, type LevelRewardDto, type LevelSettingsDto, type LevelsDto } from "#contracts/levels.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import CheckList from "./ui/CheckList.svelte";
  import NumberField from "./ui/NumberField.svelte";
  import RangeField from "./ui/RangeField.svelte";
  import Select from "./ui/Select.svelte";
  import SettingsColumns from "./ui/SettingsColumns.svelte";
  import StatusPill from "./ui/StatusPill.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { channelOptions } from "./types.ts";
  import { confirmAction } from "./ui/confirm.svelte.ts";
  import RewardLevelInput from "./RewardLevelInput.svelte";
  import { formatNumber } from "../../lib/format.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { createSettingsTab } from "./settingsTab.svelte.ts";

  const notifyOptions: { value: NotifyMode; label: string }[] = [
    { value: "channel", label: "В выбранный канал" },
    { value: "dm", label: "В личные сообщения" },
    { value: "off", label: "Не уведомлять" },
  ];
  const curveLevels = [1, 2, 3, 5, 10] as const;

  function nextRewardLevel(rewards: LevelRewardDto[]): number | null {
    const used = new Set(rewards.map(reward => reward.level));
    for (let level = 1; level <= MAX_LEVEL; level++) if (!used.has(level)) return level;
    return null;
  }
  const sortRewards = (rewards: LevelRewardDto[]): LevelRewardDto[] => rewards.toSorted((a, b) => a.level - b.level);

  const dash = useDashboard();
  const resources = $derived(dash.resources);
  const tab = createSettingsTab<LevelsDto, LevelsDto>({
    initial: { settings: { ...levelDefaultsDto, ignoredChannelIds: [], ignoredRoleIds: [] }, rewards: [] },
    fromGet: normalize,
    toBody: normalize,
    afterSave: normalize,
    loadError: "Не удалось загрузить настройки уровней.",
    saveError: "Не удалось сохранить настройки уровней.",
    savedMessage: "Настройки уровней сохранены.",
    settingsKey: "levels",
    sortArrays: true,
  });
  const value = $derived(tab.value.settings);
  const saved = $derived(tab.saved);
  const loadError = $derived(tab.loadError);
  const channels = $derived(resources?.channels ?? []);
  const channelChoices = $derived([...channels, ...(resources?.voiceChannels ?? [])]);
  const roles = $derived(resources?.roles ?? []);
  const rewards = $derived(sortRewards(tab.value.rewards));
  const onChange = (settings: LevelSettingsDto) => tab.setValue({ ...tab.value, settings });
  const onRewardsChange = (next: LevelRewardDto[]) => tab.setValue({ ...tab.value, rewards: sortRewards(next) });
  const set = (change: Partial<LevelSettingsDto>) => onChange({ ...value, ...change });
  const needsChannel = $derived(value.notifyMode === "channel");
  const addLevel = $derived(nextRewardLevel(rewards));
  const addRole = $derived(roles.find(role => !rewards.some(reward => reward.roleId === role.id)) ?? roles[0]);
  const curve = $derived(curveLevels.map(level => {
    const total = xpForLevel(level, value.baseXp, value.growthPercent);
    const previous = xpForLevel(level - 1, value.baseXp, value.growthPercent);
    return { level, total, step: total - previous };
  }));

  const setRewardLevel = (reward: LevelRewardDto, level: number): boolean => {
    if (level !== reward.level && rewards.some(entry => entry.level === level)) return false;
    onRewardsChange(rewards.map(entry => entry === reward ? { ...entry, level } : entry));
    return true;
  };
</script>

<SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload}>
  <section class="panel-stack">
    <article class={value.enabled ? "card settings-card level-hero" : "card settings-card level-hero is-off"}>
      <CardHeader title="Система уровней">
        {#snippet note()}
          <StatusPill tone={value.enabled ? "pill-ok" : ""}>{value.enabled ? "Включена" : "Выключена"}</StatusPill>
        {/snippet}
        {#snippet action()}
          <label class="switch">
            <input type="checkbox" aria-label="Включить систему уровней" checked={value.enabled} onchange={e => set({ enabled: e.currentTarget.checked })} />
            <span></span>
          </label>
        {/snippet}
      </CardHeader>
      <div class="level-metrics">
        <div class="level-metric"><span>За сообщение</span><strong>{value.xpPerMessage ? `+${formatNumber(value.xpPerMessage)} XP` : "Выкл"}</strong></div>
        <div class="level-metric"><span>За голос</span><strong>{value.xpPerVoiceMinute ? `+${formatNumber(value.xpPerVoiceMinute)} XP/мин` : "Выкл"}</strong></div>
        <div class="level-metric"><span>Порог 1 уровня</span><strong>{formatNumber(value.baseXp)} XP</strong></div>
        <div class="level-metric"><span>Награды</span><strong>{rewards.length}</strong></div>
      </div>
      {#if !value.enabled}<p class="level-note">Опыт не начисляется, пока система выключена. Настройки можно подготовить заранее.</p>{/if}
    </article>

    <SettingsColumns>
      {#snippet left()}
        <article class="card settings-card">
          <CardHeader title="Сообщения" muted="Опыт за активность в текстовых каналах." />
          <div class="settings-field-grid">
            <NumberField label="XP за сообщение" hint="(0 — выключить)" value={value.xpPerMessage} min={levelRangesDto.xpPerMessage.min} max={levelRangesDto.xpPerMessage.max} onChange={xpPerMessage => set({ xpPerMessage })} />
            <NumberField label="Минимальная длина" hint="(символов)" value={value.minMessageLength} min={levelRangesDto.minMessageLength.min} max={levelRangesDto.minMessageLength.max} onChange={minMessageLength => set({ minMessageLength })} />
            <NumberField label="Пауза между сообщениями" hint="(секунды)" value={value.messageCooldownSeconds} min={levelRangesDto.messageCooldownSeconds.min} max={levelRangesDto.messageCooldownSeconds.max} onChange={messageCooldownSeconds => set({ messageCooldownSeconds })} />
          </div>
        </article>

        <article class="card settings-card">
          <CardHeader title="Порог уровней" muted="Сколько XP нужно для каждого уровня." />
          <div class="settings-field-grid">
            <NumberField label="XP для 1 уровня" value={value.baseXp} min={levelRangesDto.baseXp.min} max={levelRangesDto.baseXp.max} onChange={baseXp => set({ baseXp })} />
            <RangeField
              label="Рост порога"
              value={value.growthPercent}
              min={levelRangesDto.growthPercent.min}
              max={levelRangesDto.growthPercent.max}
              formatValue={growth => `${growth}%`}
              minLabel="0% — одинаково"
              maxLabel="100%"
              onChange={growthPercent => set({ growthPercent })}
            />
          </div>
          <div class="level-curve" role="table" aria-label="Пороги уровней">
            <div class="level-curve-head" role="row"><span role="columnheader">Уровень</span><span role="columnheader">Всего XP</span><span role="columnheader">Прирост</span></div>
            {#each curve as row (row.level)}
              <div class="level-curve-row" role="row">
                <span class="level-curve-level" role="cell">{row.level}</span>
                <span role="cell">{formatNumber(row.total)} XP</span>
                <span class="muted" role="cell">+{formatNumber(row.step)}</span>
              </div>
            {/each}
          </div>
          <p class="hint">«Всего XP» — суммарный опыт для уровня, «Прирост» — сколько нужно на сам уровень.</p>
        </article>
      {/snippet}
      {#snippet right()}
        <article class="card settings-card">
          <CardHeader title="Голос" muted="Опыт за время в голосовых каналах." />
          <div class="settings-field-grid">
            <NumberField label="XP за минуту" hint="(0 — выключить)" value={value.xpPerVoiceMinute} min={levelRangesDto.xpPerVoiceMinute.min} max={levelRangesDto.xpPerVoiceMinute.max} onChange={xpPerVoiceMinute => set({ xpPerVoiceMinute })} />
          </div>
          <p class="hint">Опыт начисляется, если в канале есть ещё хотя бы один участник. AFK-каналы, mute и deaf не учитываются.</p>
        </article>

        <article class="card settings-card">
          <CardHeader title="Уведомления" muted="Сообщение о новом уровне." />
          <div class="settings-field-grid">
            <label>
              Куда отправлять
              <Select value={value.notifyMode} onChange={mode => set({ notifyMode: mode as NotifyMode })} ariaLabel="Куда отправлять уведомления об уровне" options={notifyOptions} />
            </label>
            {#if needsChannel}
              <label>
                Канал
                <Select value={value.notifyChannelId ?? ""} onChange={channelId => set({ notifyChannelId: channelId || null })} ariaLabel="Канал уведомлений об уровне" options={channelOptions(channels, "Выберите канал")} />
              </label>
            {/if}
          </div>
          {#if value.enabled && needsChannel && !value.notifyChannelId}<p class="hint level-warning">Выберите канал — без него настройки не сохранятся.</p>{/if}
          <p class="hint">Пользователь получает поздравление с новым уровнем выбранным способом.</p>
        </article>

        <article class="card settings-card">
          <CardHeader title="Где опыт не начисляется" muted="Исключения для сообщений и голоса." />
          <div class="settings-field-grid">
            <div>
              <span class="field-label">Каналы</span>
              <CheckList items={channelChoices} selected={value.ignoredChannelIds} channel label="Каналы" onChange={ignoredChannelIds => set({ ignoredChannelIds })} />
              <p class="hint">Если ничего не выбрано, опыт начисляется во всех каналах.</p>
            </div>
            <div>
              <span class="field-label">Роли</span>
              <CheckList items={roles} selected={value.ignoredRoleIds} label="Роли" onChange={ignoredRoleIds => set({ ignoredRoleIds })} />
              <p class="hint">Если ничего не выбрано, опыт получают все участники.</p>
            </div>
          </div>
        </article>
      {/snippet}
    </SettingsColumns>

    <article class="card settings-card">
      <CardHeader title="Роли за уровни" muted="Награда выдаётся только при точном достижении уровня; следующая заменяет предыдущую." />
      {#if rewards.length > 0}
        <div class="reward-rows">
          {#each rewards as reward (reward.level)}
            <div class="reward-row">
              <label>Уровень
                <RewardLevelInput level={reward.level} onCommit={level => setRewardLevel(reward, level)} />
              </label>
              <label>Роль
                <Select
                  value={reward.roleId}
                  placeholder="Выберите роль"
                  ariaLabel={`Роль за ${reward.level} уровень`}
                  onChange={roleId => onRewardsChange(rewards.map(entry => entry === reward ? { ...entry, roleId } : entry))}
                  options={roles.map(role => ({ value: role.id, label: role.name }))}
                />
              </label>
              <div class="reward-remove">
                <button type="button" class="btn danger small icon-only" onclick={() => void confirmAction("Удалить награду за этот уровень?", "Удалить", "danger").then(ok => ok && onRewardsChange(rewards.filter(entry => entry !== reward)))} aria-label={`Удалить награду за уровень ${reward.level}`}><Trash2 size={14} /></button>
              </div>
            </div>
          {/each}
        </div>
      {:else}
        <p class="hint">Награды не настроены. Добавьте роль, которую бот будет выдавать за достижение уровня.</p>
      {/if}
      <div class="row-actions">
        {#if rewards.length < MAX_REWARDS && addLevel !== null}
          <button type="button" class="btn secondary" disabled={!roles.length} onclick={() => onRewardsChange([...rewards, { level: addLevel, roleId: addRole?.id ?? "" }])}>Добавить награду</button>
        {/if}
        {#if !roles.length}<p class="hint">Нет ролей, которые бот может выдавать: поднимите его роль выше нужных в Discord.</p>{/if}
      </div>
    </article>
  </section>
</SettingsGate>
