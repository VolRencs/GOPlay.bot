<script lang="ts">
  import { avatarSizeBounds, clampAvatarSize, WELCOME_DESIGN, WELCOME_IMAGE_LIMITS, type WelcomeImageConfig } from "#lib/welcome.ts";
  import ColorRow from "./ui/ColorRow.svelte";
  import NumberField from "./ui/NumberField.svelte";

  let { value, onChange }: { value: WelcomeImageConfig; onChange: (value: WelcomeImageConfig) => void } = $props();

  const avatarRatio = $derived(value.avatarWidth / value.avatarHeight);
  const avatarBounds = $derived(avatarSizeBounds(avatarRatio));
  const setAvatarSize = (next: WelcomeImageConfig) => {
    const size = clampAvatarSize(next.avatarWidth, avatarRatio);
    onChange({ ...next, avatarWidth: size.width, avatarHeight: size.height });
  };
  const setField = (field: keyof WelcomeImageConfig, next: number) => onChange({ ...value, [field]: next });
</script>

<div class="image-editor">
  <h3>Редактор картинки</h3>
  <div class="editor-group">
    <span class="field-label">Текст на картинке</span>
    <label>Ник<input value={value.title} maxlength={WELCOME_IMAGE_LIMITS.titleMax} oninput={e => onChange({ ...value, title: e.currentTarget.value })} /></label>
    <label>Нижний текст<input value={value.subtitle} maxlength={WELCOME_IMAGE_LIMITS.subtitleMax} oninput={e => onChange({ ...value, subtitle: e.currentTarget.value })} /></label>
    <div class="image-editor-colors">
      <ColorRow label="Цвет ника" color={value.titleColor} onChange={titleColor => onChange({ ...value, titleColor })} presets={false} />
      <ColorRow label="Цвет нижнего текста" color={value.subtitleColor} onChange={subtitleColor => onChange({ ...value, subtitleColor })} presets={false} />
    </div>
  </div>
  <div class="editor-group">
    <span class="field-label">Положение и размер аватара</span>
    <div class="coordinate-grid">
      <NumberField label="Размер" min={avatarBounds.min} max={avatarBounds.max} value={value.avatarWidth} onChange={next => setAvatarSize({ ...value, avatarWidth: next })} />
      <NumberField label="Слева (px)" min={0} max={WELCOME_DESIGN.width} value={value.avatarX} onChange={next => setField("avatarX", next)} />
      <NumberField label="Сверху (px)" min={0} max={WELCOME_DESIGN.height} value={value.avatarY} onChange={next => setField("avatarY", next)} />
    </div>
  </div>
  <div class="editor-group">
    <span class="field-label">Положение и размер ника</span>
    <div class="coordinate-grid">
      <NumberField label="Слева (px)" min={0} max={WELCOME_DESIGN.width} value={value.titleX} onChange={next => setField("titleX", next)} />
      <NumberField label="Сверху (px)" min={0} max={WELCOME_DESIGN.height} value={value.titleY} onChange={next => setField("titleY", next)} />
      <NumberField label="Размер шрифта" min={WELCOME_IMAGE_LIMITS.titleSize.min} max={WELCOME_IMAGE_LIMITS.titleSize.max} value={value.titleSize} onChange={next => setField("titleSize", next)} />
    </div>
  </div>
  <div class="editor-group">
    <span class="field-label">Положение и размер нижнего текста</span>
    <div class="coordinate-grid">
      <NumberField label="Слева (px)" min={0} max={WELCOME_DESIGN.width} value={value.subtitleX} onChange={next => setField("subtitleX", next)} />
      <NumberField label="Сверху (px)" min={0} max={WELCOME_DESIGN.height} value={value.subtitleY} onChange={next => setField("subtitleY", next)} />
      <NumberField label="Размер шрифта" min={WELCOME_IMAGE_LIMITS.subtitleSize.min} max={WELCOME_IMAGE_LIMITS.subtitleSize.max} value={value.subtitleSize} onChange={next => setField("subtitleSize", next)} />
    </div>
  </div>
</div>
