<script lang="ts">
  import CardHeader from "./ui/CardHeader.svelte";
  import CheckList from "./ui/CheckList.svelte";
  import NumberField from "./ui/NumberField.svelte";
  import Select from "./ui/Select.svelte";
  import SettingsColumns from "./ui/SettingsColumns.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { channelOptions } from "./ui/channels.ts";
  import { musicDefaults, normalize, type MusicDto } from "#contracts/music.ts";
  import { MAX_MUSIC_LEAVE_SECONDS } from "#lib/constants.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { createSettingsTab } from "./settingsTab.svelte.ts";

  const leavePresets = [
    { value: 0, label: "Выкл" },
    { value: 60, label: "1 мин" },
    { value: 300, label: "5 мин" },
    { value: 900, label: "15 мин" },
  ] as const;

  const dash = useDashboard();
  const resources = $derived(dash.resources);
  const tab = createSettingsTab<MusicDto, MusicDto>({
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
  const value = $derived(tab.value);
  const saved = $derived(tab.saved);
  const loadError = $derived(tab.loadError);
  const channels = $derived(resources?.channels ?? []);
  const voiceChannels = $derived(resources?.voiceChannels ?? []);
  const roles = $derived(resources?.roles ?? []);
</script>

{#if loadError || saved === null}
  <SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload} />
{:else}
  <section class="panel-stack">
    <SettingsColumns>
      {#snippet left()}
        <article class="card settings-card">
          <CardHeader title="Команда /play" muted="Если канал не выбран, команда доступна в любом текстовом канале." />
          <label>
            Канал для команды
            <Select
              value={value.commandChannelId ?? ""}
              ariaLabel="Канал для команды /play"
              onChange={channelId => tab.setValue({ ...value, commandChannelId: channelId || null })}
              options={channelOptions(channels, "Любой канал")}
            />
          </label>
          <div>
            <span class="field-label">Роли с доступом</span>
            <CheckList items={roles} selected={value.allowedRoleIds} label="Роли" onChange={ids => tab.setValue({ ...value, allowedRoleIds: ids })} />
            <p class="hint">Пусто — команда доступна всем участникам.</p>
          </div>
        </article>

        <article class="card settings-card">
          <CardHeader title="Голосовые каналы" muted="Пусто — бот может подключаться к любому голосовому каналу." />
          <CheckList items={voiceChannels} selected={value.voiceChannelIds} channel label="Голосовые каналы" onChange={ids => tab.setValue({ ...value, voiceChannelIds: ids })} />
        </article>
      {/snippet}
      {#snippet right()}
        <article class="card settings-card">
          <CardHeader title="Плейлисты и миксы" muted="Если выключено, из плейлиста будет добавлен только первый трек." />
          <ToggleRow label="Разрешать добавление плейлистов" checked={value.playlistsEnabled} onChange={playlistsEnabled => tab.setValue({ ...value, playlistsEnabled })} />
          {#if value.playlistsEnabled}
            <div>
              <span class="field-label">Кому разрешены плейлисты</span>
              <CheckList items={roles} selected={value.playlistRoleIds} label="Роли для плейлистов" onChange={ids => tab.setValue({ ...value, playlistRoleIds: ids })} />
              <p class="hint">Пусто — все, у кого есть доступ к /play. Администраторы могут всегда.</p>
            </div>
          {/if}
        </article>

        <article class="card settings-card">
          <CardHeader title="Автовыход при бездействии" muted="Нет слушателей, играет тишина или плеер на паузе." />
          <div class="music-leave-row">
            <NumberField
              label="Секунд"
              hint={`(0 — выкл; 30–${MAX_MUSIC_LEAVE_SECONDS})`}
              min={0}
              max={MAX_MUSIC_LEAVE_SECONDS}
              value={value.leaveAfterSeconds}
              onChange={leaveAfterSeconds => tab.setValue({ ...value, leaveAfterSeconds })}
            />
            <div class="music-presets" role="group" aria-label="Быстрый выбор автовыхода">
              {#each leavePresets as preset (preset.value)}
                <button
                  type="button"
                  class={value.leaveAfterSeconds === preset.value ? "chip active" : "chip"}
                  aria-pressed={value.leaveAfterSeconds === preset.value}
                  onclick={() => tab.setValue({ ...value, leaveAfterSeconds: preset.value })}
                >
                  {preset.label}
                </button>
              {/each}
            </div>
          </div>
        </article>
      {/snippet}
    </SettingsColumns>
  </section>
{/if}
