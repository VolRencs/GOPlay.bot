<script lang="ts">
  import type { Component } from "svelte";
  import { Smile } from "@lucide/svelte";
  import { stripVariationSelectors } from "goemoji/discord";
  import { portal } from "../../portal.ts";
  import { placeEmojiPopover, type PopoverCoords } from "../popover.ts";
  import type { ServerEmoji } from "../types.ts";

  let { value, onChange, serverEmojis }: {
    value: string;
    onChange: (value: string) => void;
    serverEmojis: ServerEmoji[];
  } = $props();

  type BodyProps = { serverEmojis: ServerEmoji[]; onSelect: (value: string) => void; onEscape: () => void };
  let Body = $state<Component<BodyProps> | null>(null);

  let rootEl: HTMLDivElement;
  let anchorEl: HTMLButtonElement;
  let popoverEl: HTMLDivElement | undefined = $state();
  let open = $state(false);
  let coords = $state<PopoverCoords | null>(null);

  function close(): void {
    open = false;
    coords = null;
  }

  function openPopover(): void {
    const rect = anchorEl?.getBoundingClientRect();
    if (!rect) return;
    coords = placeEmojiPopover(rect);
    open = true;
    if (!Body) {
      void import("../EmojiPickerBody.svelte").then(module => { Body = module.default; });
    }
  }

  function select(emoji: string): void {
    onChange(stripVariationSelectors(emoji));
    close();
    anchorEl?.focus();
  }

  function dismiss(): void {
    close();
    anchorEl?.focus();
  }

  $effect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootEl?.contains(target) && !popoverEl?.contains(target)) close();
    };
    const onScrollOrResize = (event: Event) => {
      if (popoverEl?.contains(event.target as Node)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  });
</script>

<div class="emoji-picker" bind:this={rootEl}>
  <div class="emoji-current">
    <div class="emoji-input-wrap">
      <input value={value} maxlength={96} oninput={e => onChange(e.currentTarget.value)} placeholder="Выберите эмодзи" aria-label="Эмодзи" />
      <button type="button" bind:this={anchorEl} class="emoji-trigger" onclick={() => open ? close() : openPopover()} aria-expanded={open} aria-label="Выбрать эмодзи" title="Выбрать эмодзи">
        <Smile size={16} />
      </button>
      {#if open && coords}
        <div
          {@attach portal}
          bind:this={popoverEl}
          class="emoji-popover emoji-popover-floating"
          style={`left: ${coords.left}px; width: ${coords.width}px; ${coords.top !== undefined ? `top: ${coords.top}px` : `bottom: ${coords.bottom}px`}`}
        >
          {#if Body}
            <Body {serverEmojis} onSelect={select} onEscape={dismiss} />
          {:else}
            <p class="emoji-note">Загружаем эмодзи…</p>
          {/if}
        </div>
      {/if}
    </div>
  </div>
</div>
