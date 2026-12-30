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
  import type { ServerEmoji } from "#contracts/dashboard.ts";

  let { serverEmojis, onSelect, onEscape }: {
    serverEmojis: ServerEmoji[];
    onSelect: (value: string) => void;
    onEscape: () => void;
  } = $props();

  let data = $state<EmojiData | null>(cachedData);
  let error = $state(false);
  let retryToken = $state(0);

  $effect(() => {
    void retryToken;
    if (data) return;
    let active = true;
    error = false;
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
  <div class="emoji-note">
    <span>Не удалось загрузить эмодзи</span>
    <button type="button" class="btn secondary small" onclick={() => { retryToken++; }}>Повторить</button>
  </div>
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
