<script lang="ts">
  import "goemoji/styles.css";
  import { EmojiPicker, useEmojiData, type Emoji } from "goemoji";
  import type { ServerEmoji } from "./types.ts";

  let { serverEmojis, onSelect, onEscape }: {
    serverEmojis: ServerEmoji[];
    onSelect: (value: string) => void;
    onEscape: () => void;
  } = $props();

  const emoji = useEmojiData(() => import("goemoji/data/ru.json"));

  function select(selected: Emoji): void {
    onSelect(selected.value);
  }
</script>

{#if emoji.error}
  <p class="emoji-note">Не удалось загрузить эмодзи</p>
{:else if emoji.loading || !emoji.data}
  <p class="emoji-note">Загружаем эмодзи…</p>
{:else}
  <EmojiPicker
    data={emoji.data}
    {serverEmojis}
    columns={9}
    locale="ru"
    recentKey="goplay:emoji-recent"
    onSelect={select}
    {onEscape}
  />
{/if}
