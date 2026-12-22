"use client";

import { useEffect, useId, useState } from "react";
import { Trash2 } from "lucide-react";
import { MAX_LEVEL, MAX_REWARDS, xpForLevel, type NotifyMode } from "#lib/levels.ts";
import { levelDefaultsDto, levelRangesDto, normalize, type LevelRewardDto, type LevelSettingsDto, type LevelsDto } from "#contracts/levels.ts";
import { CardHeader, CheckList, NumberField, RangeField, Select, SettingsColumns, StatusPill, channelOptions, confirmAction, settingsGate } from "./ui.tsx";
import { formatNumber } from "../../lib/format.ts";
import { useDashboard } from "./DashboardContext.tsx";
import { useSettingsTab } from "./useSettingsTab.ts";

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

function RewardLevelInput({ level, onCommit }: { level: number; onCommit: (level: number) => boolean }) {
  const [text, setText] = useState(String(level));
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();
  useEffect(() => { setText(String(level)); setInvalid(false); }, [level]);
  const commit = () => {
    const next = Number(text);
    if (!Number.isInteger(next) || next < 1 || next > MAX_LEVEL || !onCommit(next)) {
      setInvalid(true);
      setText(String(level));
      return;
    }
    setInvalid(false);
  };
  return <>
    <input type="number" min={1} max={MAX_LEVEL} aria-label="Уровень награды" aria-invalid={invalid || undefined}
      aria-describedby={invalid ? errorId : undefined} value={text}
      onChange={event => setText(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={event => {
        if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        else if (event.key === "Escape") { event.preventDefault(); setText(String(level)); setInvalid(false); event.currentTarget.blur(); }
      }}/>
    {invalid && <span id={errorId} className="hint error-note" role="alert">Уровень уже занят или вне диапазона.</span>}
  </>;
}

export function LevelsPanel() {
  const { resources } = useDashboard();
  const { value: levels, setValue, saved, loadError, reload } = useSettingsTab<LevelsDto, LevelsDto>({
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
  if (loadError || saved === null) return settingsGate(loadError, saved !== null, reload);
  const channels = resources?.channels ?? [];
  const roles = resources?.roles ?? [];
  const value = levels.settings;
  const rewards = sortRewards(levels.rewards);
  const onChange = (settings: LevelSettingsDto) => setValue({ ...levels, settings });
  const onRewardsChange = (next: LevelRewardDto[]) => setValue({ ...levels, rewards: sortRewards(next) });
  const set = (change: Partial<LevelSettingsDto>) => onChange({ ...value, ...change });
  const needsChannel = value.notifyMode === "channel";
  const addLevel = nextRewardLevel(rewards);
  const addRole = roles.find(role => !rewards.some(reward => reward.roleId === role.id)) ?? roles[0];
  const curve = curveLevels.map(level => {
    const total = xpForLevel(level, value.baseXp, value.growthPercent);
    const previous = xpForLevel(level - 1, value.baseXp, value.growthPercent);
    return { level, total, step: total - previous };
  });

  const setRewardLevel = (reward: LevelRewardDto, level: number): boolean => {
    if (level !== reward.level && rewards.some(entry => entry.level === level)) return false;
    onRewardsChange(rewards.map(entry => entry === reward ? { ...entry, level } : entry));
    return true;
  };

  return (
    <section className="panel-stack">
      <article className={value.enabled ? "card settings-card level-hero" : "card settings-card level-hero is-off"}>
        <CardHeader
          title="Система уровней"
          note={<StatusPill tone={value.enabled ? "pill-ok" : ""}>{value.enabled ? "Включена" : "Выключена"}</StatusPill>}
          action={<label className="switch">
            <input type="checkbox" aria-label="Включить систему уровней" checked={value.enabled} onChange={e => set({ enabled: e.target.checked })}/>
            <span/>
          </label>}/>
        <div className="level-metrics">
          <div className="level-metric"><span>За сообщение</span><strong>{value.xpPerMessage ? `+${formatNumber(value.xpPerMessage)} XP` : "Выкл"}</strong></div>
          <div className="level-metric"><span>За голос</span><strong>{value.xpPerVoiceMinute ? `+${formatNumber(value.xpPerVoiceMinute)} XP/мин` : "Выкл"}</strong></div>
          <div className="level-metric"><span>Порог 1 уровня</span><strong>{formatNumber(value.baseXp)} XP</strong></div>
          <div className="level-metric"><span>Награды</span><strong>{rewards.length}</strong></div>
        </div>
        {!value.enabled && <p className="level-note">Опыт не начисляется, пока система выключена. Настройки можно подготовить заранее.</p>}
      </article>

      <SettingsColumns
        left={<>
          <article className="card settings-card">
            <CardHeader title="Сообщения" muted="Опыт за активность в текстовых каналах."/>
            <div className="settings-field-grid">
              <NumberField label="XP за сообщение" hint="(0 — выключить)" value={value.xpPerMessage} min={levelRangesDto.xpPerMessage.min} max={levelRangesDto.xpPerMessage.max} onChange={xpPerMessage => set({ xpPerMessage })}/>
              <NumberField label="Минимальная длина" hint="(символов)" value={value.minMessageLength} min={levelRangesDto.minMessageLength.min} max={levelRangesDto.minMessageLength.max} onChange={minMessageLength => set({ minMessageLength })}/>
              <NumberField label="Пауза между сообщениями" hint="(секунды)" value={value.messageCooldownSeconds} min={levelRangesDto.messageCooldownSeconds.min} max={levelRangesDto.messageCooldownSeconds.max} onChange={messageCooldownSeconds => set({ messageCooldownSeconds })}/>
            </div>
          </article>

          <article className="card settings-card">
            <CardHeader title="Порог уровней" muted="Сколько XP нужно для каждого уровня."/>
            <div className="settings-field-grid">
              <NumberField label="XP для 1 уровня" value={value.baseXp} min={levelRangesDto.baseXp.min} max={levelRangesDto.baseXp.max} onChange={baseXp => set({ baseXp })}/>
              <RangeField label="Рост порога" value={value.growthPercent} min={levelRangesDto.growthPercent.min} max={levelRangesDto.growthPercent.max}
                formatValue={growth => `${growth}%`} minLabel="0% — одинаково" maxLabel="100%"
                onChange={growthPercent => set({ growthPercent })}/>
            </div>
            <div className="level-curve" role="table" aria-label="Пороги уровней">
              <div className="level-curve-head" role="row"><span role="columnheader">Уровень</span><span role="columnheader">Всего XP</span><span role="columnheader">Прирост</span></div>
              {curve.map(row => (
                <div className="level-curve-row" role="row" key={row.level}>
                  <span className="level-curve-level" role="cell">{row.level}</span>
                  <span role="cell">{formatNumber(row.total)} XP</span>
                  <span className="muted" role="cell">+{formatNumber(row.step)}</span>
                </div>
              ))}
            </div>
            <p className="hint">«Всего XP» — суммарный опыт для уровня, «Прирост» — сколько нужно на сам уровень.</p>
          </article>
        </>}
        right={<>
          <article className="card settings-card">
            <CardHeader title="Голос" muted="Опыт за время в голосовых каналах."/>
            <div className="settings-field-grid">
              <NumberField label="XP за минуту" hint="(0 — выключить)" value={value.xpPerVoiceMinute} min={levelRangesDto.xpPerVoiceMinute.min} max={levelRangesDto.xpPerVoiceMinute.max} onChange={xpPerVoiceMinute => set({ xpPerVoiceMinute })}/>
            </div>
            <p className="hint">Опыт начисляется, если в канале есть ещё хотя бы один участник. AFK-каналы, mute и deaf не учитываются.</p>
          </article>

          <article className="card settings-card">
            <CardHeader title="Уведомления" muted="Сообщение о новом уровне."/>
            <div className="settings-field-grid">
              <label>
                Куда отправлять
                <Select value={value.notifyMode} onChange={mode => set({ notifyMode: mode as NotifyMode })} ariaLabel="Куда отправлять уведомления об уровне"
                  options={notifyOptions}/>
              </label>
              {needsChannel && (
                <label>
                  Канал
                  <Select value={value.notifyChannelId ?? ""} onChange={channelId => set({ notifyChannelId: channelId || null })} ariaLabel="Канал уведомлений об уровне"
                    options={channelOptions(channels, "Выберите канал")}/>
                </label>
              )}
            </div>
            {value.enabled && needsChannel && !value.notifyChannelId && <p className="hint level-warning">Выберите канал — без него настройки не сохранятся.</p>}
            <p className="hint">Пользователь получает поздравление с новым уровнем выбранным способом.</p>
          </article>

          <article className="card settings-card">
            <CardHeader title="Где опыт не начисляется" muted="Исключения для сообщений и голоса."/>
            <div className="settings-field-grid">
              <div>
                <span className="field-label">Каналы</span>
                <CheckList items={channels} selected={value.ignoredChannelIds} channel label="Каналы" onChange={ignoredChannelIds => set({ ignoredChannelIds })}/>
                <p className="hint">Если ничего не выбрано, опыт начисляется во всех каналах.</p>
              </div>
              <div>
                <span className="field-label">Роли</span>
                <CheckList items={roles} selected={value.ignoredRoleIds} label="Роли" onChange={ignoredRoleIds => set({ ignoredRoleIds })}/>
                <p className="hint">Если ничего не выбрано, опыт получают все участники.</p>
              </div>
            </div>
          </article>
        </>}
      />

      <article className="card settings-card">
        <CardHeader title="Роли за уровни" muted="Награда выдаётся только при точном достижении уровня; следующая заменяет предыдущую."/>
        {rewards.length > 0 ? (
          <div className="reward-rows">
            {rewards.map(reward => (
              <div className="reward-row" key={reward.level}>
                <label>Уровень
                  <RewardLevelInput level={reward.level} onCommit={level => setRewardLevel(reward, level)}/>
                </label>
                <label>Роль
                  <Select value={reward.roleId} placeholder="Выберите роль" ariaLabel={`Роль за ${reward.level} уровень`}
                    onChange={roleId => onRewardsChange(rewards.map(entry => entry === reward ? { ...entry, roleId } : entry))}
                    options={roles.map(role => ({ value: role.id, label: role.name }))}/>
                </label>
                <div className="reward-remove">
                  <button type="button" className="btn danger small icon-only" onClick={() => void confirmAction("Удалить награду за этот уровень?", "Удалить", "danger").then(ok => ok && onRewardsChange(rewards.filter(entry => entry !== reward)))} aria-label={`Удалить награду за уровень ${reward.level}`}><Trash2 size={14}/></button>
                </div>
              </div>
            ))}
          </div>
        ) : <p className="hint">Награды не настроены. Добавьте роль, которую бот будет выдавать за достижение уровня.</p>}
        <div className="row-actions">
          {rewards.length < MAX_REWARDS && addLevel !== null && (
            <button type="button" className="btn secondary" disabled={!roles.length}
              onClick={() => onRewardsChange([...rewards, { level: addLevel, roleId: addRole?.id ?? "" }])}>Добавить награду</button>
          )}
          {!roles.length && <p className="hint">Нет ролей, которые бот может выдавать: поднимите его роль выше нужных в Discord.</p>}
        </div>
      </article>
    </section>
  );
}
