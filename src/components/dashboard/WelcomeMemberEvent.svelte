<script lang="ts">
  import { avatarSizeBounds, clampAvatarSize, WELCOME_BACKGROUND_MIME_TYPES, WELCOME_DESIGN, WELCOME_IMAGE_LIMITS, type WelcomeImageConfig } from "#lib/welcome.ts";
  import { formatBytes } from "#lib/format.ts";
  import type { WelcomeDto } from "#contracts/welcome.ts";
  import CardHeader from "./ui/CardHeader.svelte";
  import ColorRow from "./ui/ColorRow.svelte";
  import NumberField from "./ui/NumberField.svelte";
  import Select from "./ui/Select.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import { channelOptions } from "./types.ts";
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

  const goodbye = $derived(event === "goodbye");
  const enabled = $derived(goodbye ? value.goodbyeEnabled : value.enabled);
  const channel = $derived(goodbye ? value.goodbyeChannelId : value.channelId);
  const message = $derived(goodbye ? value.goodbyeMessage : value.message);
  const imageEnabled = $derived(value.imageEnabled);
  const rawBackground = $derived(value.backgroundPath);
  const background = $derived(previewBackground ?? (rawBackground ? `${rawBackground}?v=${bgTimestamp}` : null));
  const config = $derived(value.imageConfig);
  const uploading = $derived(uploadProgress !== null);

  const avatarRatio = $derived(config.avatarWidth / config.avatarHeight);
  const avatarBounds = $derived(avatarSizeBounds(avatarRatio));

  function set(patch: MemberEventPatch): void {
    onChange(goodbye
      ? { ...value, goodbyeEnabled: patch.enabled ?? enabled, goodbyeChannelId: patch.channel === undefined ? channel : patch.channel, goodbyeMessage: patch.message ?? message }
      : { ...value, enabled: patch.enabled ?? enabled, channelId: patch.channel === undefined ? channel : patch.channel, message: patch.message ?? message, imageEnabled: patch.imageEnabled ?? imageEnabled, imageConfig: patch.config ?? value.imageConfig });
  }
  const setAvatarSize = (next: WelcomeImageConfig) => {
    const size = clampAvatarSize(next.avatarWidth, avatarRatio);
    set({ config: { ...next, avatarWidth: size.width, avatarHeight: size.height } });
  };
  const setField = (field: keyof WelcomeImageConfig, next: number) => set({ config: { ...config, [field]: next } });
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
          <div class="image-editor">
            <h3>Редактор картинки</h3>
            <div class="editor-group">
              <span class="field-label">Текст на картинке</span>
              <label>Ник<input value={config.title} maxlength={WELCOME_IMAGE_LIMITS.titleMax} oninput={e => set({ config: { ...config, title: e.currentTarget.value } })} /></label>
              <label>Нижний текст<input value={config.subtitle} maxlength={WELCOME_IMAGE_LIMITS.subtitleMax} oninput={e => set({ config: { ...config, subtitle: e.currentTarget.value } })} /></label>
              <div class="image-editor-colors">
                <ColorRow label="Цвет ника" color={config.titleColor} onChange={titleColor => set({ config: { ...config, titleColor } })} presets={false} />
                <ColorRow label="Цвет нижнего текста" color={config.subtitleColor} onChange={subtitleColor => set({ config: { ...config, subtitleColor } })} presets={false} />
              </div>
            </div>
            <div class="editor-group">
              <span class="field-label">Положение и размер аватара</span>
              <div class="coordinate-grid">
                <NumberField label="Размер" min={avatarBounds.min} max={avatarBounds.max} value={config.avatarWidth} onChange={next => setAvatarSize({ ...config, avatarWidth: next })} />
                <NumberField label="Слева (px)" min={0} max={WELCOME_DESIGN.width} value={config.avatarX} onChange={next => setField("avatarX", next)} />
                <NumberField label="Сверху (px)" min={0} max={WELCOME_DESIGN.height} value={config.avatarY} onChange={next => setField("avatarY", next)} />
              </div>
            </div>
            <div class="editor-group">
              <span class="field-label">Положение и размер ника</span>
              <div class="coordinate-grid">
                <NumberField label="Слева (px)" min={0} max={WELCOME_DESIGN.width} value={config.titleX} onChange={next => setField("titleX", next)} />
                <NumberField label="Сверху (px)" min={0} max={WELCOME_DESIGN.height} value={config.titleY} onChange={next => setField("titleY", next)} />
                <NumberField label="Размер шрифта" min={WELCOME_IMAGE_LIMITS.titleSize.min} max={WELCOME_IMAGE_LIMITS.titleSize.max} value={config.titleSize} onChange={next => setField("titleSize", next)} />
              </div>
            </div>
            <div class="editor-group">
              <span class="field-label">Положение и размер нижнего текста</span>
              <div class="coordinate-grid">
                <NumberField label="Слева (px)" min={0} max={WELCOME_DESIGN.width} value={config.subtitleX} onChange={next => setField("subtitleX", next)} />
                <NumberField label="Сверху (px)" min={0} max={WELCOME_DESIGN.height} value={config.subtitleY} onChange={next => setField("subtitleY", next)} />
                <NumberField label="Размер шрифта" min={WELCOME_IMAGE_LIMITS.subtitleSize.min} max={WELCOME_IMAGE_LIMITS.subtitleSize.max} value={config.subtitleSize} onChange={next => setField("subtitleSize", next)} />
              </div>
            </div>
          </div>
        {/if}
      {/if}
    </div>
    {#if !goodbye}
      <WelcomePreview {message} {config} {background} enabled={imageEnabled} onChange={config => set({ config })} />
    {/if}
  </div>
</section>
