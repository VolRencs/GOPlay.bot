<script lang="ts">
  import type { Component } from "svelte";
  import { Smile } from "@lucide/svelte";
  import { stripVariationSelectors } from "goemoji/discord";
  import { listenPopoverDismiss, placeEmojiPopover, portal, type PopoverCoords } from "../popover.ts";
  import type { ServerEmoji } from "../types.ts";

  let { value, onChange, serverEmojis }: {
    value: string;
    onChange: (value: string) => void;
    serverEmojis: ServerEmoji[];
  } = $props();

  type BodyProps = { serverEmojis: ServerEmoji[]; onSelect: (value: string) => void; onEscape: () => void };
  let Body = $state<Component<BodyProps> | null>(null);
  let bodyError = $state(false);
  let bodyLoading = false;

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
    if (!Body && !bodyLoading) {
      bodyError = false;
      bodyLoading = true;
      void import("../EmojiPickerBody.svelte").then(
        module => { Body = module.default; },
        () => { bodyError = true; },
      ).finally(() => { bodyLoading = false; });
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
    return listenPopoverDismiss({
      isInside: target => Boolean(rootEl?.contains(target) || popoverEl?.contains(target)),
      onDismiss: close,
    });
  });
</script>

<div class="role-emoji-field">
  <span class="field-label">Эмодзи</span>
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
          {:else if bodyError}
            <p class="emoji-note">Не удалось загрузить эмодзи</p>
          {:else}
            <p class="emoji-note">Загружаем эмодзи…</p>
          {/if}
        </div>
      {/if}
    </div>
  </div>
  </div>
</div>
