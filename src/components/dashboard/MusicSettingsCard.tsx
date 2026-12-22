"use client";

import { CardHeader, CheckList, NumberField, Select, SettingsColumns, ToggleRow, channelOptions, settingsGate } from "./ui.tsx";
import { musicDefaults, normalize, type MusicDto } from "#contracts/music.ts";
import { MAX_MUSIC_LEAVE_SECONDS } from "#lib/constants.ts";
import { useDashboard } from "./DashboardContext.tsx";
import { useSettingsTab } from "./useSettingsTab.ts";

const leavePresets = [
  { value: 0, label: "Выкл" },
  { value: 60, label: "1 мин" },
  { value: 300, label: "5 мин" },
  { value: 900, label: "15 мин" },
] as const;

export function MusicSettingsCard() {
  const { resources } = useDashboard();
  const { value, setValue, saved, loadError, reload } = useSettingsTab<MusicDto, MusicDto>({
    initial: musicDefaults,
    fromGet: normalize,
    toBody: value => value,
    afterSave: normalize,
    loadError: "Не удалось загрузить настройки музыки.",
    saveError: "Не удалось сохранить настройки музыки.",
    savedMessage: "Настройки музыки сохранены.",
    settingsKey: "music",
    sortArrays: true,
  });
  if (loadError || saved === null) return settingsGate(loadError, saved !== null, reload);
  const channels = resources?.channels ?? [];
  const voiceChannels = resources?.voiceChannels ?? [];
  const roles = resources?.roles ?? [];
  return (
    <section className="panel-stack">
      <SettingsColumns
        left={<>
          <article className="card settings-card">
            <CardHeader title="Команда /play" muted="Если канал не выбран, команда доступна в любом текстовом канале."/>
            <label>
              Канал для команды
              <Select value={value.commandChannelId ?? ""} ariaLabel="Канал для команды /play"
                onChange={channelId => setValue({ ...value, commandChannelId: channelId || null })}
                options={channelOptions(channels, "Любой канал")}/>
            </label>
            <div>
              <span className="field-label">Роли с доступом</span>
              <CheckList items={roles} selected={value.allowedRoleIds} label="Роли"
                onChange={ids => setValue({ ...value, allowedRoleIds: ids })}/>
              <p className="hint">Пусто — команда доступна всем участникам.</p>
            </div>
          </article>

          <article className="card settings-card">
            <CardHeader title="Голосовые каналы" muted="Пусто — бот может подключаться к любому голосовому каналу."/>
            <CheckList items={voiceChannels} selected={value.voiceChannelIds} channel label="Голосовые каналы"
              onChange={ids => setValue({ ...value, voiceChannelIds: ids })}/>
          </article>
        </>}
        right={<>
          <article className="card settings-card">
            <CardHeader title="Плейлисты и миксы" muted="Если выключено, из плейлиста будет добавлен только первый трек."/>
            <ToggleRow label="Разрешать добавление плейлистов" checked={value.playlistsEnabled} onChange={playlistsEnabled => setValue({ ...value, playlistsEnabled })}/>
            {value.playlistsEnabled && (
              <div>
                <span className="field-label">Кому разрешены плейлисты</span>
                <CheckList items={roles} selected={value.playlistRoleIds} label="Роли для плейлистов"
                  onChange={ids => setValue({ ...value, playlistRoleIds: ids })}/>
                <p className="hint">Пусто — все, у кого есть доступ к /play. Администраторы могут всегда.</p>
              </div>
            )}
          </article>

          <article className="card settings-card">
            <CardHeader title="Автовыход при бездействии" muted="Нет слушателей, играет тишина или плеер на паузе."/>
            <div className="music-leave-row">
              <NumberField label="Секунд" hint={`(0 — выкл; 30–${MAX_MUSIC_LEAVE_SECONDS})`} min={0} max={MAX_MUSIC_LEAVE_SECONDS}
                value={value.leaveAfterSeconds}
                onChange={leaveAfterSeconds => setValue({ ...value, leaveAfterSeconds })}/>
              <div className="music-presets" role="group" aria-label="Быстрый выбор автовыхода">
                {leavePresets.map(preset => (
                  <button type="button" key={preset.value}
                    className={value.leaveAfterSeconds === preset.value ? "chip active" : "chip"}
                    aria-pressed={value.leaveAfterSeconds === preset.value}
                    onClick={() => setValue({ ...value, leaveAfterSeconds: preset.value })}>
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </article>
        </>}
      />
    </section>
  );
}
