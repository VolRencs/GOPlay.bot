<script module lang="ts">
  import { parseEmojiData, type EmojiData } from "goemoji";

  let cachedData: EmojiData | null = null;
  let dataPromise: Promise<EmojiData> | null = null;

  function loadEmojiData(): Promise<EmojiData> {
    dataPromise ??= import("goemoji/data/ru.json").then(parseEmojiData);
    dataPromise.catch(() => { dataPromise = null; });
    return dataPromise;
  }
</script>

<script lang="ts">
  import "goemoji/styles.css";
  import { EmojiPicker, type Emoji } from "goemoji";
  import type { ServerEmoji } from "./types.ts";

  let { serverEmojis, onSelect, onEscape }: {
    serverEmojis: ServerEmoji[];
    onSelect: (value: string) => void;
    onEscape: () => void;
  } = $props();

  let data = $state<EmojiData | null>(cachedData);
  let error = $state(false);

  $effect(() => {
    if (data) return;
    let active = true;
    void loadEmojiData().then(
      parsed => { cachedData = parsed; if (active) data = parsed; },
      () => { if (active) error = true; },
    );
    return () => { active = false; };
  });

  function select(selected: Emoji): void {
    onSelect(selected.value);
  }
</script>

{#if error}
  <p class="emoji-note">Не удалось загрузить эмодзи</p>
{:else if !data}
  <p class="emoji-note">Загружаем эмодзи…</p>
{:else}
  <EmojiPicker
    {data}
    {serverEmojis}
    columns={9}
    locale="ru"
    recentKey="goplay:emoji-recent"
    onSelect={select}
    {onEscape}
  />
{/if}
