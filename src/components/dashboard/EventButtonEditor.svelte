<script lang="ts">
  import { buttonColorOptionsList, type ServerEmoji } from "./types.ts";
  import EmojiField from "./ui/EmojiField.svelte";
  import Select from "./ui/Select.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";

  let { title, label, emoji, style, enabled, emojis, onChange }: {
    title: string;
    label: string;
    emoji: string;
    style: string;
    enabled: boolean;
    emojis: ServerEmoji[];
    onChange: (change: { label?: string; emoji?: string; style?: string; enabled?: boolean }) => void;
  } = $props();
</script>

<div class="event-button-editor">
  <strong>{title}</strong>
  <label>
    Подпись
    <input value={label} maxlength={80} oninput={e => onChange({ label: e.currentTarget.value })} />
  </label>
  <EmojiField value={emoji} onChange={emoji => onChange({ emoji })} serverEmojis={emojis} />
  <label>
    Цвет
    <Select value={style} onChange={style => onChange({ style })} ariaLabel="Цвет кнопки" options={buttonColorOptionsList} />
  </label>
  <ToggleRow label="Кнопка видна" checked={enabled} onChange={enabled => onChange({ enabled })} />
</div>
