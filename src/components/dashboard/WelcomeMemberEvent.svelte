<script lang="ts">
  import { WELCOME_BACKGROUND_MIME_TYPES, type WelcomeImageConfig } from "#lib/welcome.ts";
  import type { WelcomeDto } from "#contracts/welcome.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import Select from "./ui/Select.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import { channelOptions } from "./ui/channels.ts";
  import WelcomeImageEditor from "./WelcomeImageEditor.svelte";
  import WelcomePreview from "./WelcomePreview.svelte";
  import type { UploadProgress } from "./api.ts";
  import type { Channel } from "./types.ts";

  type MemberEventPatch = { enabled?: boolean; channel?: string | null; message?: string; imageEnabled?: boolean; config?: WelcomeImageConfig };

  let { title, event, channels, value, onChange, onUpload, onRemove, bgTimestamp, previewBackground, uploadProgress, removing }: {
    title: string;
    event: "welcome" | "goodbye";
    channels: Channel[];
    value: WelcomeDto;
    onChange: (value: WelcomeDto) => void;
    onUpload: (file: File) => void;
    onRemove: () => void;
    bgTimestamp: number;
    previewBackground: string | null;
    uploadProgress: UploadProgress | null;
    removing: boolean;
  } = $props();

  const megabyteFormat = new Intl.NumberFormat("ru-RU", { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });
  const kilobyteFormat = new Intl.NumberFormat("ru-RU", { style: "unit", unit: "kilobyte", maximumFractionDigits: 0 });
  const formatBytes = (bytes: number) => bytes <= 0
    ? "0 Б"
    : bytes >= 1024 * 1024
      ? megabyteFormat.format(bytes / (1024 * 1024))
      : kilobyteFormat.format(Math.max(1, Math.round(bytes / 1024)));

  const goodbye = $derived(event === "goodbye");
  const enabled = $derived(goodbye ? value.goodbyeEnabled : value.enabled);
  const channel = $derived(goodbye ? value.goodbyeChannelId : value.channelId);
  const message = $derived(goodbye ? value.goodbyeMessage : value.message);
  const imageEnabled = $derived(value.imageEnabled);
  const rawBackground = $derived(value.backgroundPath);
  const background = $derived(previewBackground ?? (rawBackground ? `${rawBackground}?v=${bgTimestamp}` : null));
  const config = $derived(value.imageConfig);
  const uploading = $derived(uploadProgress !== null);

  function set(patch: MemberEventPatch): void {
    onChange(goodbye
      ? { ...value, goodbyeEnabled: patch.enabled ?? enabled, goodbyeChannelId: patch.channel === undefined ? channel : patch.channel, goodbyeMessage: patch.message ?? message }
      : { ...value, enabled: patch.enabled ?? enabled, channelId: patch.channel === undefined ? channel : patch.channel, message: patch.message ?? message, imageEnabled: patch.imageEnabled ?? imageEnabled, imageConfig: patch.config ?? value.imageConfig });
  }
</script>

<section class="card settings-card">
  <CardHeader title={title}>
    {#snippet action()}
      <label class="switch">
        <input type="checkbox" aria-label={goodbye ? "Включить прощание" : "Включить приветствие"} checked={enabled} onchange={e => set({ enabled: e.currentTarget.checked })} />
        <span></span>
      </label>
    {/snippet}
  </CardHeader>
  <div class="event-grid">
    <div class="settings-stack">
      <label>Канал<Select value={channel ?? ""} onChange={v => set({ channel: v || null })} ariaLabel="Канал события" options={channelOptions(channels, "Выберите канал")} /></label>
      <label>Текст сообщения<textarea rows={4} maxlength={2000} value={message} oninput={e => set({ message: e.currentTarget.value })}></textarea></label>
      {#if !goodbye}
        <ToggleRow label="Отправлять персональную картинку" checked={imageEnabled} onChange={imageEnabled => set({ imageEnabled })} />
        {#if imageEnabled}
          <div>
            <span class="field-label">Фон картинки</span>
            <div class="file-actions">
              <label class={uploading ? "file-pick is-busy" : "file-pick"}>
                <input
                  type="file"
                  accept={WELCOME_BACKGROUND_MIME_TYPES.join(",")}
                  disabled={uploading || removing}
                  onchange={e => { const input = e.currentTarget as HTMLInputElement; const file = input.files?.[0]; if (file) onUpload(file); input.value = ""; }}
                />
                <span class="btn secondary small">{uploading ? "Загрузка…" : "Выбрать файл"}</span>
              </label>
              {#if rawBackground || previewBackground}
                <button type="button" class="btn danger small" disabled={uploading || removing} onclick={onRemove}>{removing ? "Удаляем…" : "Удалить фон"}</button>
              {/if}
            </div>
            {#if uploadProgress}
              <div class="upload-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadProgress.percent}>
                <div class="upload-progress-bar"><span style={`width: ${uploadProgress.percent}%`}></span></div>
                <small>Загрузка… {uploadProgress.percent}%{uploadProgress.total ? ` · ${formatBytes(uploadProgress.loaded)} из ${formatBytes(uploadProgress.total)}` : ""}</small>
              </div>
            {/if}
          </div>
          <WelcomeImageEditor value={config} onChange={config => set({ config })} />
        {/if}
      {/if}
    </div>
    {#if !goodbye}
      <WelcomePreview {message} {config} {background} enabled={imageEnabled} onChange={config => set({ config })} />
    {/if}
  </div>
</section>
