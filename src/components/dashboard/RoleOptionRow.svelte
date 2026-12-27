<script lang="ts">
  import { buttonColorOptionsList, type Role, type ServerEmoji } from "./types.ts";
  import EmojiField from "./ui/EmojiField.svelte";
  import Select from "./ui/Select.svelte";

  type PanelOptionInput = { roleId: string; label: string; emoji: string; buttonColor: string };

  let { option, index, roles, emojis, style, onChange, onRemove, removable }: {
    option: PanelOptionInput;
    index: number;
    roles: Role[];
    emojis: ServerEmoji[];
    style: "buttons" | "select" | "reaction";
    onChange: (change: Partial<PanelOptionInput>) => void;
    onRemove: () => void;
    removable: boolean;
  } = $props();
</script>

<div class="role-option">
  <label>
    Роль
    <Select
      value={option.roleId}
      onChange={roleId => onChange({ roleId })}
      ariaLabel={`Роль ${index + 1}`}
      placeholder={roles.length ? "Выберите роль" : "Нет доступных ролей"}
      options={roles.map(r => ({ value: r.id, label: r.name }))}
    />
  </label>
  {#if style !== "reaction"}
    <label>
      Подпись
      <input value={option.label} maxlength={80} oninput={e => onChange({ label: e.currentTarget.value })} placeholder={style === "buttons" ? "Надпись на кнопке" : "Название пункта"} />
    </label>
  {/if}
  <EmojiField value={option.emoji} onChange={emoji => onChange({ emoji })} serverEmojis={emojis} />
  {#if style === "buttons"}
    <label>
      Цвет кнопки
      <Select value={option.buttonColor} onChange={buttonColor => onChange({ buttonColor })} ariaLabel="Цвет кнопки" options={buttonColorOptionsList} />
    </label>
  {/if}
  <button type="button" class="btn danger" disabled={!removable} onclick={onRemove} aria-label={`Удалить роль ${index + 1}`}>Удалить</button>
</div>
