<script lang="ts">
  import "goemoji/styles.css";
  import { customEmojiUrl, stripVariationSelectors } from "goemoji/discord";
  import type { ServerEmoji } from "./types.ts";

  type UiEmoji = { value: string; label: string; tags: string; category: number; server?: { id: string; animated: boolean } };
  type RawData = { v: number; locale: string; categories: { key: string; label: string }[]; emojis: [string, string, string, number][] };

  let { serverEmojis, onSelect, onEscape }: {
    serverEmojis: ServerEmoji[];
    onSelect: (value: string) => void;
    onEscape: () => void;
  } = $props();

  const SKIN_TONES = ["light", "medium-light", "medium", "medium-dark", "dark"] as const;
  type SkinTone = "none" | (typeof SKIN_TONES)[number];
  const TONE_MODIFIERS: Record<(typeof SKIN_TONES)[number], string> = {
    light: "🏻",
    "medium-light": "🏼",
    medium: "🏽",
    "medium-dark": "🏾",
    dark: "🏿",
  };
  const TONE_LABELS: Record<SkinTone, string> = {
    none: "Без тона",
    light: "Светлый тон",
    "medium-light": "Средне-светлый тон",
    medium: "Средний тон",
    "medium-dark": "Средне-тёмный тон",
    dark: "Тёмный тон",
  };
  const TONE_GLYPHS: Record<SkinTone, string> = {
    none: "👋",
    light: "👋🏻",
    "medium-light": "👋🏼",
    medium: "👋🏽",
    "medium-dark": "👋🏾",
    dark: "👋🏿",
  };
  const CATEGORY_ICONS: Record<string, string> = {
    "smileys-emotion": "😀",
    "people-body": "🧑",
    "animals-nature": "🐻",
    "food-drink": "🍔",
    "travel-places": "🚗",
    activities: "⚽",
    objects: "💡",
    symbols: "🔣",
    flags: "🏳️",
  };
  const MODIFIER_RE = /\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF}/gu;
  const BASE_RE = /\p{Emoji_Modifier_Base}/u;
  const VARIATION_RE = /\uFE0F$/;
  const TONE_KEY = "goemoji:tone";
  const RECENT_KEY = "goplay:emoji-recent";
  const COLUMNS = 9;
  const TONE_OPTIONS: SkinTone[] = ["none", ...SKIN_TONES];

  let raw = $state.raw<RawData | null>(null);
  let error = $state(false);
  let query = $state("");
  let tone = $state<SkinTone>("none");
  let toneOpen = $state(false);
  let activeTab = $state(-1);
  let recent = $state<string[]>([]);
  let searchEl: HTMLInputElement;
  let listEl = $state<HTMLDivElement>();

  $effect(() => {
    let cancelled = false;
    import("goemoji/data/ru.json").then(
      module => {
        if (cancelled) return;
        const data = ((module as unknown as { default?: RawData }).default ?? module) as RawData;
        if (data?.v !== 1 || !Array.isArray(data.emojis)) { error = true; return; }
        raw = data;
      },
      () => { if (!cancelled) error = true; },
    );
    try {
      const savedTone = localStorage.getItem(TONE_KEY);
      if (savedTone === "none" || (SKIN_TONES as readonly string[]).includes(savedTone ?? "")) tone = savedTone as SkinTone;
      const savedRecent = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
      if (Array.isArray(savedRecent)) recent = savedRecent.filter((item): item is string => typeof item === "string");
    } catch { /* ignore */ }
    return () => { cancelled = true; };
  });

  $effect(() => {
    if (raw) requestAnimationFrame(() => searchEl?.focus());
  });

  function hasBase(value: string): boolean {
    return value.split("‍").some(part => BASE_RE.test(part));
  }

  function stripTone(value: string): string {
    return value.split("‍").map(part => part.replace(MODIFIER_RE, "")).join("‍");
  }

  function applyTone(value: string, selected: SkinTone): string {
    const base = stripTone(value);
    if (selected === "none" || !hasBase(base)) return base;
    const modifier = TONE_MODIFIERS[selected];
    return base.split("‍").map((part, _index, parts) => {
      if (!BASE_RE.test(part) || (parts.length > 1 && part === "🤝")) return part;
      return part.replace(VARIATION_RE, "") + modifier;
    }).join("‍");
  }

  const unicode: UiEmoji[] = $derived((raw?.emojis ?? []).map(([value, label, tags, category]) => ({ value, label, tags, category })));
  const serverList: UiEmoji[] = $derived(serverEmojis.map(emoji => ({
    value: emoji.value,
    label: emoji.name,
    tags: `${emoji.name.replace(/[_-]+/g, " ")} ${emoji.name}`.toLowerCase(),
    category: -1,
    server: { id: emoji.id, animated: emoji.animated },
  })));
  const allEmojis: UiEmoji[] = $derived([...unicode, ...serverList]);
  const emojiMap = $derived.by(() => {
    const map = new Map<string, UiEmoji>();
    for (const item of allEmojis) {
      map.set(item.value, item);
      const stripped = stripVariationSelectors(item.value);
      if (stripped && !map.has(stripped)) map.set(stripped, item);
    }
    return map;
  });
  const recentEmojis: UiEmoji[] = $derived(recent.map(value => emojiMap.get(value) ?? emojiMap.get(stripVariationSelectors(value))).filter((item): item is UiEmoji => item !== undefined));

  function score(item: UiEmoji, needle: string): number {
    const label = item.label.toLowerCase();
    if (label === needle) return 100;
    if (label.startsWith(needle)) return 60;
    if (label.includes(needle)) return 40;
    for (const tag of item.tags.toLowerCase().split(" ")) {
      if (!tag) continue;
      if (tag === needle) return 25;
      if (tag.startsWith(needle)) return 15;
      if (tag.includes(needle)) return 8;
    }
    return 0;
  }

  const trimmedQuery = $derived(query.trim().toLowerCase());
  const searchResults: UiEmoji[] = $derived.by(() => {
    if (!trimmedQuery) return [];
    return allEmojis
      .map(item => ({ item, score: score(item, trimmedQuery) }))
      .filter(entry => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map(entry => entry.item);
  });

  type Section = { label?: string; emojis: UiEmoji[] };
  const sections: Section[] = $derived.by(() => {
    if (trimmedQuery) {
      const unicodeResults = searchResults.filter(item => !item.server);
      const serverResults = searchResults.filter(item => item.server);
      const result: Section[] = [];
      if (unicodeResults.length) result.push({ emojis: unicodeResults });
      if (serverResults.length) result.push({ label: "Сервер", emojis: serverResults });
      return result;
    }
    const result: Section[] = [];
    if (serverList.length) result.push({ label: "Сервер", emojis: serverList });
    if (recentEmojis.length) result.push({ label: "Недавние", emojis: recentEmojis });
    const categories = raw?.categories ?? [];
    categories.forEach((category, index) => {
      const items = unicode.filter(item => item.category === index);
      if (items.length) result.push({ label: category.label, emojis: items });
    });
    return result;
  });

  const tabs: { icon: string; title: string; target: number }[] = $derived.by(() => {
    if (trimmedQuery || !raw) return [];
    const result: { icon: string; title: string; target: number }[] = [];
    let sectionIndex = 0;
    if (serverList.length) { result.push({ icon: "🧩", title: "Сервер", target: sectionIndex }); sectionIndex++; }
    if (recentEmojis.length) { result.push({ icon: "🕘", title: "Недавние", target: sectionIndex }); sectionIndex++; }
    sections.slice(sectionIndex).forEach(section => {
      const key = raw!.categories.find(category => category.label === section.label)?.key ?? "";
      result.push({ icon: CATEGORY_ICONS[key] ?? "•", title: section.label ?? "", target: sectionIndex });
      sectionIndex++;
    });
    return result;
  });

  const listSections = $derived.by(() => sections.map((section, index) => ({
    ...section,
    index,
    rows: Array.from({ length: Math.ceil(section.emojis.length / COLUMNS) }, (_, rowIndex) => section.emojis.slice(rowIndex * COLUMNS, rowIndex * COLUMNS + COLUMNS)),
  })));

  function chooseTone(next: SkinTone): void {
    tone = next;
    toneOpen = false;
    try { localStorage.setItem(TONE_KEY, next); } catch { /* ignore */ }
  }

  function addRecent(value: string): void {
    recent = [value, ...recent.filter(item => item !== value)].slice(0, 24);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* ignore */ }
  }

  function pick(item: UiEmoji): void {
    const value = item.server ? item.value : applyTone(item.value, tone);
    addRecent(item.value);
    onSelect(value);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      if (toneOpen) { event.preventDefault(); toneOpen = false; return; }
      event.preventDefault();
      onEscape();
      return;
    }
    if (event.key === "Enter" && document.activeElement === searchEl && searchResults.length) {
      event.preventDefault();
      pick(searchResults[0]!);
    }
  }

  function jumpTo(target: number): void {
    activeTab = target;
    const header = listEl?.querySelector<HTMLElement>(`[data-section="${target}"]`);
    header?.scrollIntoView({ block: "start" });
  }
</script>

<div class="ge-root" role="dialog" tabindex="-1" aria-label="Выбор эмодзи" style={`--ge-columns: ${COLUMNS}; --ge-cell: 34px; --ge-row-height: 36px;`} onkeydown={onKeyDown}>
  <div class="ge-top">
    <input
      bind:this={searchEl}
      class="ge-search"
      value={query}
      placeholder="Поиск эмодзи"
      aria-label="Поиск эмодзи"
      oninput={event => { query = event.currentTarget.value; }}
    />
    <div class="ge-tone-wrap">
      <button type="button" class="ge-tone" aria-label="Тон эмодзи" aria-expanded={toneOpen} title="Тон эмодзи" onclick={() => { toneOpen = !toneOpen; }}>{TONE_GLYPHS[tone]}</button>
      {#if toneOpen}
        <div class="ge-tone-pop" role="menu" aria-label="Тон эмодзи">
          {#each TONE_OPTIONS as option (option)}
            <button type="button" class="ge-tone-item" role="menuitemradio" aria-checked={tone === option} aria-label={TONE_LABELS[option]} title={TONE_LABELS[option]} data-active={tone === option ? "" : undefined} onclick={() => chooseTone(option)}>{TONE_GLYPHS[option]}</button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
  {#if error}
    <p class="emoji-note">Не удалось загрузить эмодзи</p>
  {:else if !raw}
    <p class="emoji-note">Загружаем эмодзи…</p>
  {:else}
    {#if tabs.length}
      <div class="ge-tabs" role="tablist" aria-label="Категории">
        {#each tabs as tab (tab.target)}
          <button type="button" class="ge-tab" role="tab" aria-label={tab.title} title={tab.title} data-active={activeTab === tab.target ? "" : undefined} onclick={() => jumpTo(tab.target)}>{tab.icon}</button>
        {/each}
      </div>
    {/if}
    <div class="ge-list" bind:this={listEl} role="listbox" aria-label="Эмодзи">
      {#if !listSections.length}
        <p class="ge-empty" role="status">Ничего не найдено</p>
      {:else}
        {#each listSections as section (section.index)}
          {#if section.label}
            <div class="ge-header" data-section={section.index}>{section.label}</div>
          {/if}
          {#each section.rows as row, rowIndex (rowIndex)}
            <div class="ge-row">
              {#each row as item (item.value)}
                <button
                  type="button"
                  role="option"
                  aria-selected="false"
                  class="ge-cell"
                  style="border:0;background:none;padding:0;color:inherit;"
                  title={item.label}
                  aria-label={item.label}
                  onclick={() => pick(item)}
                >
                  {#if item.server}
                    <img src={customEmojiUrl(item.server.id, item.server.animated)} alt="" loading="lazy" draggable="false" />
                  {:else}
                    {applyTone(item.value, tone)}
                  {/if}
                </button>
              {/each}
            </div>
          {/each}
        {/each}
      {/if}
    </div>
  {/if}
</div>
